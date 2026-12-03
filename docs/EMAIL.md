# Correos automáticos

Dos familias de correos con el mismo diseño (plantilla base en `src/server/email/layout.ts`: tablas compatibles con Gmail, Outlook y Apple Mail, botón VML para Outlook, preheader, modo oscuro razonable, texto plano alternativo y escape de todo dato variable; colores marino `#0c1c3d` y cuadra `#1f6f5c` sobre papel `#f6f7f5`, logotipo PNG en `/icons/email-96`):

1. **Correos de la app**, enviados por la API HTTP de Resend (`src/server/email/resend.ts`, sin SDK).
2. **Correos de Supabase Auth** (confirmar alta, recuperar contraseña, enlace mágico, cambio de correo, invitación, reautenticación), enviados por Supabase a través del SMTP de Resend con las plantillas de `supabase/templates/`.

## 1. Correos de la app

| Tipo (`email_log.kind`) | Cuándo | Límite / idempotencia |
| --- | --- | --- |
| `welcome` | Primera aceptación de las condiciones (`/aceptar-condiciones/`) o primera visita a `/app` de una cuenta creada hace menos de 7 días | Una vez por titular (clave única) |
| `login_alert` | Sesión nueva (JWT con `session_id` nuevo y `amr` de los últimos 15 min), con contraseña, Google o enlace | Una por sesión; como mucho una cada 10 min por titular; no se envía si hay una bienvenida reciente |
| `password_changed` | La contraseña se cambia en una acción del servidor (`changePassword`) y solo se avisa si Supabase Auth confirma el cambio | Una por cambio; tope diario 10 |
| `mfa_enabled` / `mfa_disabled` | Activada: el navegador completa el desafío y el servidor avisa si Auth refleja un factor TOTP verificado reciente. Desactivada: la retirada se hace en una acción del servidor (`disableTwoFactor`: factor TOTP verificado del titular + código vigente) y solo se avisa si sale bien | Una por factor; tope diario 10 |
| `verifactu_certificate_saved` / `_removed` | Al guardar o borrar el certificado (acción del servidor, que ya exige TOTP nuevo y límite por minuto) | Una por evento |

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

## 2. Plantillas de Supabase Auth

Archivos `supabase/templates/{confirmation,recovery,magic_link,email_change,invite,reauthentication}.html`, generados desde `src/server/email/auth-templates.ts` (una prueba comprueba que coinciden). No llevan comentarios condicionales ni botón VML de Outlook: el motor de plantillas de Supabase (Go) puede quitar los comentarios; el botón es un enlace normal. Para regenerarlos tras un cambio de diseño:

```sh
UPDATE_EMAIL_TEMPLATES=1 npx vitest run tests/unit/email-auth-templates.test.ts
```

Variables de Supabase usadas (documentación oficial: <https://supabase.com/docs/guides/auth/auth-email-templates>): `{{ .ConfirmationURL }}` (enlace de confirmación), `{{ .Token }}` (código de 6 dígitos, en reautenticación), `{{ .Email }}` (correo de la cuenta) y `{{ .NewEmail }}` (solo en el cambio de correo). También existen `{{ .TokenHash }}`, `{{ .SiteURL }}`, `{{ .RedirectTo }}` y `{{ .Data }}`, que no se usan.

### Panel de Supabase (pasos manuales)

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
