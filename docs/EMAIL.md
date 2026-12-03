# Correos automáticos

Dos familias de correos con el mismo diseño (plantilla base en `src/server/email/layout.ts`: tablas compatibles con Gmail, Outlook y Apple Mail, botón VML para Outlook, preheader, modo oscuro razonable, texto plano alternativo y escape de todo dato variable; colores marino `#0c1c3d` y cuadra `#1f6f5c` sobre papel `#f6f7f5`, logotipo PNG en `/icons/email-96`):

1. **Correos de la app**, enviados por la API HTTP de Resend (`src/server/email/resend.ts`, sin SDK).
2. **Correos de acceso** (confirmar el alta y crear una contraseña nueva): con `RESEND_API_KEY` los envía **la app** por Resend con su plantilla, sin SMTP ni plantillas en el panel de Supabase (apartado 3). Sin clave, los envía Supabase como antes.
3. **Resto de correos de Supabase Auth** (enlace mágico, cambio de correo, invitación, reautenticación; la app hoy no los usa), y los de acceso en el modo Supabase: enviados por Supabase (su SMTP por defecto o el de Resend) con las plantillas de `supabase/templates/`.

## 1. Correos de la app

| Tipo (`email_log.kind`) | Cuándo | Límite / idempotencia |
| --- | --- | --- |
| `welcome` | Primera aceptación de las condiciones (`/aceptar-condiciones/`) o primera visita a `/app` de una cuenta creada hace menos de 7 días | Una vez por titular (clave única) |
| `login_alert` | Sesión nueva (JWT con `session_id` nuevo y `amr` de los últimos 15 min), con contraseña, Google o enlace | Una por sesión; como mucho una cada 10 min por titular; no se envía si hay una bienvenida reciente |
| `password_changed` | La contraseña se cambia en una acción del servidor (`changePassword`) y solo se avisa si Supabase Auth confirma el cambio | Una por cambio; tope diario 10 |
| `mfa_enabled` / `mfa_disabled` | Activada: el navegador completa el desafío y el servidor avisa si Auth refleja un factor TOTP verificado reciente. Desactivada: la retirada se hace en una acción del servidor (`disableTwoFactor`: factor TOTP verificado del titular + código vigente) y solo se avisa si sale bien | Una por factor; tope diario 10 |
| `verifactu_certificate_saved` / `_removed` | Al guardar o borrar el certificado (acción del servidor, que ya exige TOTP nuevo y límite por minuto) | Una por evento |
| `auth_signup` / `auth_recovery` | Alta (y «Reenviar el correo») y «¿Has olvidado tu contraseña?», solo en el modo Resend (apartado 3) | Por IP, por correo y tope global de 100/h en memoria (apartado 3); tope diario 10 por titular y tipo |

- **Todo se decide en el servidor** con el usuario verificado (`getUser`) y las claims del JWT verificado (`getClaims`; la frescura del inicio de sesión usa `sessionAuthTimes(amr).lastAt`, solo factores primarios). Contraseña nueva y retirada del 2FA se hacen en acciones del servidor (`src/app/app/ajustes/seguridad/actions.ts`, lógica en `src/server/email/security-ops.ts`).
- **Topes**: además de las ventanas, `email_log_claim` impone un tope de 24 h por titular y tipo (20 por defecto, nunca más de 50).
- **Tras responder**: los envíos van en `after()` de `next/server`; un fallo nunca rompe ni retrasa el flujo del usuario. Un intento por petición con plazo de red de 8 s; si falla, la fila queda `failed` y la siguiente ocasión (p. ej. la siguiente visita para la bienvenida) lo reintenta, hasta 3 veces, con la misma cabecera `Idempotency-Key` (`afd-<id de la reserva>`) y el mismo contenido (fecha de la reserva).
- **Sin `RESEND_API_KEY` no se envía nada** y se registra `email_disabled` (solo el tipo). Sin `SUPABASE_SERVICE_ROLE_KEY` tampoco (no se puede garantizar «una sola vez»).
- **Registro `email_log`** (migración `20261204000100_email_log.sql`, **sin aplicar**): titular, tipo, clave de idempotencia, estado (`pending`, `sent`, `failed`, `suppressed`), intentos, id de Resend y fechas. Nunca destinatario, asunto ni contenido. RLS: el titular lee lo suyo (con segundo factor si lo tiene); solo `service_role` reserva (`email_log_claim`, atómica con bloqueo por titular) y anota el resultado. Está en la exportación RGPD (`correos_enviados`), se borra con la cuenta y se conserva 12 meses: cada reserva purga un lote de filas vencidas y `email_log_purge()` (solo `service_role`) purga todo lo vencido si se quiere programar.
- **Aviso de inicio de sesión**: fecha y hora en Europe/Madrid, método, y navegador y sistema aproximados deducidos del User-Agent (solo textos fijos de una lista, nunca el User-Agent en bruto). **Sin IP.** Enlaces a Ajustes → Seguridad y a «Cambiar mi contraseña» (`/recuperar/`).
- **Registros técnicos** (`console.info` JSON): `email_sent`, `email_failed`, `email_disabled`, `email_duplicate`, `email_suppressed`… con el tipo y, si hay, el id de Resend o el código HTTP. Nunca la dirección, el asunto, el contenido ni la clave.
- **Vista previa** sin sesión (solo con `UI_PREVIEW=1` y nunca en producción): `/vista-previa/correos/<tipo>/` (añade `?formato=texto` para el texto plano) y `/vista-previa/correos/auth-<plantilla>/`.

### Variables de entorno (hPanel → Avanzado → Variables de entorno de la app Node)

| Variable | Valor | Notas |
| --- | --- | --- |
| `RESEND_API_KEY` | Clave de Resend con permiso **Sending access** y restringida al dominio `asesoriafiscaldigital.es` | Secreto. Nunca en el repositorio. Sin ella no se envía nada. |
| `EMAIL_FROM` | `Asesoría Fiscal Digital <notificaciones@asesoriafiscaldigital.es>` | Opcional (es el valor por defecto). El dominio debe estar verificado en Resend (SPF y DKIM; DMARC recomendado). |
| `EMAIL_REPLY_TO` | `comercial@asesoriafiscaldigital.es` | Opcional (es el valor por defecto). |
| `SUPABASE_SERVICE_ROLE_KEY` | (ya existe) | Necesaria para el registro de envíos. |
| `NEXT_PUBLIC_SITE_URL` | `https://asesoriafiscaldigital.es` | (ya existe) Base de enlaces y logotipo. |

Antes de activar: aplicar la migración `20261204000100_email_log.sql` (orden expresa), verificar el dominio en Resend y probar en staging con una cuenta propia.

## 3. Correos de acceso sin SMTP de Supabase (alta y contraseña nueva)

Código: `src/server/auth/email-access.ts` (lógica, sin Next), `src/server/auth/access-live.ts` (dependencias reales y `accessEmailMode()`), acciones `src/app/(public)/registro/actions.ts` (`signUpWithEmail`, también para «Reenviar el correo») y `src/app/(public)/recuperar/actions.ts` (`requestPasswordReset`), página `src/app/(public)/auth/confirm/page.tsx` con `src/components/auth/ConfirmLinkButton.tsx` (lógica en `src/lib/auth/confirm.ts`). Las páginas `/registro/` y `/recuperar/` deciden el modo en el servidor y se lo pasan al formulario (`emailDelivery`).

**Modo Resend** (`accessEmailMode() === "app"`: hay `RESEND_API_KEY`, `SUPABASE_SERVICE_ROLE_KEY` y Supabase configurado):

1. Alta: `supabase.auth.admin.generateLink({ type: "signup", email, password, options: { data: { privacy_accepted, privacy_policy_version }, redirectTo } })` con service role. **No envía correo**; crea el usuario sin confirmar (o, si ya existe sin confirmar, renueva el token y actualiza los metadatos) y devuelve `properties.hashed_token`.
   - Correo ya confirmado (`email_exists`) → **la misma respuesta** y nada enviado (sin aviso «ya tienes cuenta»: sin titular conocido no hay tope en `email_log`).
   - GoTrue solo valida la contraseña cuando el correo es nuevo (`mail.go`); por eso `weak_password` y `validation_failed` se tratan **igual que un alta correcta** (misma respuesta y tiempo, sin correo). Para que nadie se quede sin correo, la política local (`validateNewPassword`: 10 caracteres como mínimo y 72 bytes UTF-8 como máximo) debe ser **igual o más estricta** que la del panel: Authentication → Providers → Email con longitud mínima ≤ 10 y «Password requirements» sin clases obligatorias, y sin la protección de contraseñas filtradas (o se acepta que esas altas no reciban correo). **Supuesto no verificado**: no he podido leer la configuración del panel.
   - Pre-registro: si el correo tenía una cuenta **sin confirmar** (quizá creada por otra persona), se fija con `auth.admin.updateUserById(id, { password })` la contraseña de este registro antes de enviar. Nunca se toca una cuenta confirmada. Riesgo residual: entre dos registros sin confirmar gana la contraseña del último, y el enlace lo confirma quien controla el buzón.
2. Contraseña nueva: `generateLink({ type: "recovery", email })`. Correo desconocido → `user_not_found`: misma respuesta, nada enviado.
3. Correo con nuestra plantilla (`renderAccessEmail` en `src/server/email/auth-templates.ts`: el diseño de `confirmation.html` / `recovery.html`) y el enlace propio `https://<sitio>/auth/confirm/?token_hash=…&type=signup|recovery&next=…` (`next` = `/app/bienvenida/` o `/app/nueva-contrasena/`, saneado con `safeNext`). Se envía **después de responder** (`after()`), registrado en `email_log` (`auth_signup` / `auth_recovery`, migración `20261204000200_email_log_auth_kinds.sql`, **sin aplicar**). Si `email_log` no responde (p. ej. migración sin aplicar), el correo sale igualmente (`failOpenStore`, evento `email_log_unavailable`); en ese caso el tope diario no aplica y lo sustituye el **tope global**, que se comprueba antes de llamar a Supabase.
4. `/auth/confirm/` es una **página intermedia** (CSP estricta con nonce, `noindex`) que **no verifica nada al cargar**: solo admite `type` = `signup` o `recovery` y un `token_hash` con caracteres seguros, y muestra un botón («Confirmar mi cuenta» / «Continuar para cambiar la contraseña»). Al pulsarlo, el **navegador** llama a `supabase.auth.verifyOtp({ type, token_hash })` con el cliente de `@supabase/ssr` (la sesión queda en cookies), comprueba el nivel de garantía (si falta el segundo factor → `/acceso/mfa/?next=…`) y navega a `next`; la incorporación la resuelve `/app/`. Errores → «El enlace ha caducado o ya se ha usado» con enlace para pedir otro. Así: los analizadores de enlaces (Safe Links y similares) no gastan el enlace; nadie inicia la sesión de otro con solo hacerle abrir una URL; y el límite de Supabase para `/verify` (30 cada 5 min **por IP**) cuenta por la IP de cada persona, no la del servidor.

**No enumeración**: validación igual que el formulario (correo, contraseña de 10 a 72 bytes, casilla de condiciones `consent === true`), mismas respuestas exista o no la cuenta y un tiempo mínimo de respuesta de 1,2 s (`ACCESS_MIN_RESPONSE_MS`).

**Límites** (en memoria, por proceso, antes de llamar a Supabase):

| Limitador (`src/server/http.ts`) | Clave | Límite |
| --- | --- | --- |
| `authEmailIp` | IP; IPv6 agrupada por **/48** | 10 cada 15 min |
| `authEmailAddress` | operación + correo normalizado **solo para la clave** (minúsculas, sin `+alias`; en gmail/googlemail, sin puntos) | 5 cada 15 min |
| `authEmailAddressNoIp` | igual, cuando no hay IP fiable (`unknown` / `invalid`): no se usa una clave de IP compartida que bloquearía a todos | 3 cada 15 min |
| `authEmailGlobal` | todos los envíos de acceso | 100 por hora (`RATE_LIMIT_AUTH_EMAIL_PER_HOUR`); si se supera, **falla cerrado**: misma respuesta, sin llamar a Supabase y sin correo, evento `auth_access_global_limit` |

Además, tope diario de 10 por titular y tipo en `email_log_claim`.

**IP del cliente (supuesto sobre Hostinger)**: `clientIp` (`packages/shared/src/client-ip.ts`) toma el valor más a la derecha de `X-Forwarded-For` (o la cabecera de `TRUSTED_IP_HEADER`, con `TRUSTED_PROXY_HOPS` saltos), suponiendo que el proxy de Hostinger delante de la app Node la fija y sobrescribe lo que mande el cliente. **No verificado** en producción. Si no llega, todas las peticiones quedan sin IP fiable y se aplican el límite estricto por correo y el tope global (evento `auth_access_no_ip`).

**Modo Supabase** (sin `RESEND_API_KEY` o sin `SUPABASE_SERVICE_ROLE_KEY`): igual que antes, **desde el navegador** (`auth.signUp`, `auth.resend({ type: "signup" })`, `auth.resetPasswordForEmail`, con vuelta a `/auth/callback/?next=…`), así el límite de Supabase cuenta por la IP de cada persona. Envía Supabase con su SMTP y sus plantillas (apartado 4). Las acciones del servidor responden «no disponible» sin llamar a nada.

**Qué queda en Supabase** (panel): nada obligatorio para estos dos correos en el modo Resend (ni SMTP ni plantillas). Sigue haciendo falta: «Confirm email» activado (docs/AUTH-GOOGLE.md); la política de contraseñas descrita arriba; Site URL y Redirect URLs como hoy (el enlace propio no pasa por la lista de redirecciones; `/auth/callback/` sigue para Google y el modo Supabase). Límites de Supabase Auth: <https://supabase.com/docs/guides/auth/rate-limits> (consultado el 2026-12-03).

**Fuentes** (consultadas el 2026-12-03): `generateLink` <https://supabase.com/docs/reference/javascript/auth-admin-generatelink> («Generates email links and OTPs to be sent via a custom email provider»; tipos `GenerateLinkProperties.hashed_token` en `@supabase/auth-js` 2.119.2); comportamiento del servidor (no envía correo, `email_exists`, contraseña validada solo con correos nuevos, `user_not_found`, alta de un correo sin confirmar) en el código de Supabase Auth <https://github.com/supabase/auth/blob/master/internal/api/mail.go>; punto de canje `/auth/confirm?token_hash=…&type=…&next=…` con `verifyOtp` en <https://supabase.com/docs/guides/auth/passwords>; `verifyOtp` <https://supabase.com/docs/reference/javascript/auth-verifyotp>; `updateUserById` <https://supabase.com/docs/reference/javascript/auth-admin-updateuserbyid>.

**No verificado** contra un proyecto real: el envío por Resend de punta a punta, la política de contraseñas del panel, que `generateLink` de alta no confirme la cuenta si el proyecto tuviera la confirmación desactivada, y la cabecera de IP de Hostinger.

## 4. Plantillas de Supabase Auth

Archivos `supabase/templates/{confirmation,recovery,magic_link,email_change,invite,reauthentication}.html`, generados desde `src/server/email/auth-templates.ts` (una prueba comprueba que coinciden). No llevan comentarios condicionales ni botón VML de Outlook: el motor de plantillas de Supabase (Go) puede quitar los comentarios; el botón es un enlace normal. Para regenerarlos tras un cambio de diseño:

```sh
UPDATE_EMAIL_TEMPLATES=1 npx vitest run tests/unit/email-auth-templates.test.ts
```

Variables de Supabase usadas (documentación oficial: <https://supabase.com/docs/guides/auth/auth-email-templates>): `{{ .ConfirmationURL }}` (enlace de confirmación), `{{ .Token }}` (código de 6 dígitos, en reautenticación), `{{ .Email }}` (correo de la cuenta) y `{{ .NewEmail }}` (solo en el cambio de correo). También existen `{{ .TokenHash }}`, `{{ .SiteURL }}`, `{{ .RedirectTo }}` y `{{ .Data }}`, que no se usan.

### Panel de Supabase (pasos manuales, opcionales)

Con `RESEND_API_KEY` en el servidor, el alta y la contraseña nueva ya salen por la app (apartado 3) y estos pasos **no son necesarios** para ellos. Solo sirven para el modo Supabase (sin clave) y para los demás correos de Supabase Auth.

1. **Authentication → Emails → SMTP Settings** → activar «Enable custom SMTP» (guía de Resend: <https://resend.com/docs/send-with-supabase-smtp>):
   - Host: `smtp.resend.com`
   - Port: `465`
   - Username: `resend`
   - Password: la clave API de Resend (puede ser otra clave de solo envío distinta de la de la app, para poder revocarlas por separado)
   - Sender email: `notificaciones@asesoriafiscaldigital.es`
   - Sender name: `Asesoría Fiscal Digital`
2. **Authentication → Emails → Templates**: pegar el contenido de cada archivo con este asunto:

| Plantilla en el panel | Archivo | Asunto |
| --- | --- | --- |
| Confirm sign up | `confirmation.html` | Confirma tu correo en Asesoría Fiscal Digital |
| Invite user | `invite.html` | Te han invitado a Asesoría Fiscal Digital |
| Magic link | `magic_link.html` | Tu enlace para entrar en Asesoría Fiscal Digital |
| Change email address | `email_change.html` | Confirma el cambio de correo |
| Reset password | `recovery.html` | Crea una contraseña nueva |
| Reauthentication | `reauthentication.html` | Tu código de confirmación |

3. **Security notifications** de Supabase (contraseña cambiada, método de verificación añadido o retirado…): dejarlas **desactivadas**; la app ya envía esos avisos y saldrían duplicados.
4. Comprobar en **Authentication → URL Configuration** que el Site URL es `https://asesoriafiscaldigital.es` y que `https://asesoriafiscaldigital.es/auth/callback/` está entre las Redirect URLs (ya lo usa el alta).

### Desarrollo local con la CLI de Supabase

El repositorio no tiene `supabase/config.toml`. Si se crea con `supabase init`, añadir (sintaxis de <https://supabase.com/docs/guides/local-development/customizing-email-templates>; aplicar con `supabase stop && supabase start`):

```toml
[auth.email.template.confirmation]
subject = "Confirma tu correo en Asesoría Fiscal Digital"
content_path = "./supabase/templates/confirmation.html"

[auth.email.template.recovery]
subject = "Crea una contraseña nueva"
content_path = "./supabase/templates/recovery.html"

[auth.email.template.magic_link]
subject = "Tu enlace para entrar en Asesoría Fiscal Digital"
content_path = "./supabase/templates/magic_link.html"

[auth.email.template.email_change]
subject = "Confirma el cambio de correo"
content_path = "./supabase/templates/email_change.html"

[auth.email.template.invite]
subject = "Te han invitado a Asesoría Fiscal Digital"
content_path = "./supabase/templates/invite.html"

[auth.email.template.reauthentication]
subject = "Tu código de confirmación"
content_path = "./supabase/templates/reauthentication.html"
```

En local los correos los recoge el buzón de pruebas de la CLI; no hace falta SMTP.

## Privacidad

Resend es encargado del tratamiento: recibe la dirección, el nombre si lo hay y el contenido del mensaje. Según su DPA (<https://resend.com/legal/dpa>, consultado el 2026-12-03), el contratante es Plus Five Five, Inc. (que opera como Resend, San Francisco, EE. UU.); las transferencias desde el EEE se amparan en las cláusulas contractuales tipo (Decisión 2021/914) y la empresa declara su adhesión al EU-U.S. Data Privacy Framework (apartado 11.1). Recogido en la política de privacidad (`/legal/privacidad/#correos`). **Pendiente del titular:** aceptar el DPA de Resend en su panel y valorar con asesoría jurídica si el cambio de la política exige subir `PRIVACY_POLICY_VERSION` (está ligada a la función SQL `accept_privacy_policy`).
