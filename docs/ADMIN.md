# Backoffice interno (/admin)

Panel interno de solo lectura para el equipo, al estilo de la administración de DECA profesional (menú lateral por grupos,
buscador superior, tarjetas de indicadores, tablas densas con filtros, exportación CSV y fichas de detalle), hecho con los
tokens y componentes de esta marca. No es una ruta pública: quien no es administrador recibe **la misma 404** que cualquier
ruta inexistente.

## Secciones

| Ruta | Qué muestra |
| --- | --- |
| `/admin/` | Resumen: usuarios totales, altas 7 y 30 días, usuarios por plan, suscripciones activas, MRR estimado (de `src/content/pricing.ts`), facturas registradas, altas recientes |
| `/admin/usuarios/` | Tabla con búsqueda (correo, nombre o uuid), filtro por plan, insignia «Cortesía», filtro «Solo con cortesía activa» (lista las excepciones con cortesía, hasta 200, sin paginar), paginación por clave (sin OFFSET) y exportación CSV |
| `/admin/usuarios/<uuid>/` | Ficha: cuenta, plan efectivo y su origen (Suscripción, Cortesía hasta… o Gratis), suscripción, panel **Cortesía** (conceder, ampliar, retirar, regalar paquetes), contadores de actividad, consentimientos. Sin NIF, importes ni contrapartes |
| `/admin/consultas/` | Consultas de soporte (tabla `cases`) abiertas por el cliente o por el asistente fiscal: listado con filtro por estado y búsqueda, ficha con la conversación y respuesta del admin. El correo **no se envía**: la respuesta queda como `case_message` con estado «pendiente de enviar por correo» y el cliente la ve en su área privada; el admin puede marcarla como enviada tras escribirle él |
| `/admin/suscripciones/` | Tabla `subscriptions` con filtros; avisa de que el cobro está desactivado mientras `BILLING_ENABLED` no sea `true` |
| `/admin/planes/` | **Planes y precios** (estilo «Planes y suscripciones» de DECA): KPI de suscripciones y MRR con el precio mostrado; un formulario por plan (precio mostrado mensual/anual y límites) con «volver a los valores del código»; excepciones por usuario (plan concedido sin suscripción, límites propios, caducidad, nota interna) y condición de **fundador** con precio fijado. Cambia lo que se muestra y lo que el servidor hace cumplir **sin desplegar**; **no cambia lo que Stripe cobra** (eso es `scripts/stripe-setup.mjs`). Cada escritura va por una función SQL solo `service_role` y deja su fila en `admin_audit_log` en la misma transacción (migración `20261201001200`, sin aplicar). La ficha del usuario enlaza a su excepción. Ver `docs/PRICING.md` |
| `/admin/contenido/` | Páginas públicas, guías, glosario y calculadoras del catálogo (el mismo del sitemap), con avisos de longitud de título y descripción |
| `/admin/sistema/` | `ENGINE_VERSION`, `CALENDAR_VERSION`, versiones de parámetros, entorno y variables (solo si están definidas, nunca su valor) |
| `/admin/auditoria/` | Registro de accesos del propio backoffice |

Sin acciones de escritura sobre usuarios ni datos fiscales. **Excepciones: responder una consulta, configurar planes y excepciones en `/admin/planes/` y gestionar la cortesía de un usuario en su ficha (ver «Cortesías»)** (mismas garantías: origen propio, `requireAdmin()`, validación, función SQL solo `service_role`, auditoría en la misma transacción, sin datos fiscales). La de consultas, con estas garantías (y marcarla como enviada por correo), con estas garantías:
- Server action con comprobación de `Origin`, `requireAdmin()` en el servidor y validación (id uuid, texto 1–10.000 caracteres, estado entre `waiting_client`, `in_progress` y `closed`).
- La escritura es la función SQL `admin_reply_case` (solo `service_role`, `EXECUTE` revocado a `anon`/`authenticated`): comprueba que quien responde es `staff` admin activo, que el expediente no está cerrado y guarda el mensaje con `email_status = pending`. Un cliente no tiene `INSERT` sobre `email_status`, así que no puede falsearlo.
- Auditoría en `admin_audit_log`: `cases.list`, `case.view`, `case.reply` (solo nº de caracteres y estado, nunca el texto; lo inserta la propia función SQL `admin_reply_case` en la misma transacción que el mensaje: o quedan las dos filas o ninguna) y `case.email_marked`. Si no se puede escribir el registro, la acción falla.
- Migración `20261201001000_admin_cases.sql` (columnas `case_messages.email_status` y `emailed_at`, y las funciones `admin_list_cases`, `admin_case_detail`, `admin_reply_case`, `admin_mark_message_emailed`).
- El envío por correo queda para una fase posterior (requiere proveedor de correo y decisión del titular).

## Cortesías (ficha de usuario)

Plan de pago gratis concedido por el equipo, al estilo de «Cambio administrativo (cortesía)» de DECA profesional. Es la columna `plan_override` (+ `expires_at`) de `user_plan_overrides`; el motivo es la `note` (el titular no la lee: sin `GRANT` de columna). **No crea suscripción, no cobra y nunca toca Stripe**; el panel lo dice. Código: `src/server/admin/courtesy-form.ts` (lógica pura), `courtesy.ts` (escritura), `usuarios/[id]/actions.ts` (acciones) y `src/components/admin/CourtesyPanel.tsx`.

- **Conceder**: plan de pago (Digital, Pro o Con asesor; nunca «Gratis»), duración (1, 3 o 6 meses, 1 año, sin fin o una fecha), **motivo obligatorio** (3 a 300 caracteres) y una casilla de confirmación que **exige el servidor** (sin JavaScript de cliente). Las fechas de cada atajo se calculan en el servidor y se ven antes de enviar. La cortesía termina a las 23:59:59 (hora de Madrid) del día calculado; 31 ene + 1 mes = 28 feb.
- **Ampliar**: con una cortesía activa y con fecha, los atajos de meses y año **suman desde su fecha de fin**, no desde hoy (la interfaz lo explica y enseña la fecha resultante). «Sin fin» y «Hasta el» sustituyen a la fecha actual. Una cortesía caducada no se amplía: cuenta desde hoy.
- **Retirar**: motivo obligatorio. Pone `plan_override` a null y **conserva límites propios, fundador y precios fijados**. Si la cortesía estaba viva, quita `expires_at` para que esos límites no caduquen con ella; si ya había caducado, lo deja (lo que caducó no se resucita). La `note` pasa a «Cortesía retirada: motivo».
- **Una sola fecha para toda la excepción**: `expires_at` es común al plan concedido, los límites propios y el fundador; al caducar, `resolveEntitlements` descarta la fila entera. Por eso, si la excepción tiene límites o fundador y la fecha cambia, el formulario exige otra casilla de aceptación (`ack_extras`). Separar las dos fechas exigiría una migración (columna propia para la cortesía): propuesta pendiente.
- **Suscripción de pago activa**: el panel avisa de que la cortesía se suma a lo que paga. Para el acceso prevalece el plan **más alto** entre suscripción y cortesía (`resolveEntitlements`, la función de la app); una cortesía igual o inferior no cambia nada mientras pague. Stripe no se toca.
- **Plan efectivo de la ficha** = `loadEntitlements(admin.db, id, true)`, la misma función que «Plan y suscripción» (con los cobros abiertos); su origen sale de `planOrigin`.
- **Paquetes regalados**: desde la ficha, con motivo y confirmación, sin Stripe. Usa la función `grant_addon_purchase` existente con `p_session = 'courtesy_<uuid>'` (uuid que genera el formulario: reenviarlo no duplica) y `p_payment_intent = null`; así se reconoce como cortesía (`isCourtesyPurchase`) y `revoke_addon_purchase` (por payment intent) nunca lo toca. No hizo falta migración.
- **Seguridad**: origen propio → `requireAdmin()` (admin activo con aal2 reciente; 404 o desafío si no) → validación (uuid, plan en lista cerrada, fecha real y futura de menos de 10 años, motivo, confirmación) → escritura con service_role. El estado visto (`updated_at` oculto en el formulario) se compara con el actual: si la excepción cambió entre tanto, se rechaza.
- **Auditoría** (`admin_audit_log`): la concesión y la retirada pasan por `admin_set_user_override` (fila `plan.override_set` atómica) y añaden `user.courtesy_grant` / `user.courtesy_revoke` con el **antes y el después**, el plan, la fecha, el motivo y el admin (`meta` ≤ 2 KB: por eso el motivo tiene tope 300). El regalo escribe `user.courtesy_pack_gift` **antes** de conceder (si no se puede auditar, no se regala) y `user.courtesy_pack_failed` si la concesión falla. Si falla solo la fila de detalle, el panel avisa de que queda la básica.
- **Lado del cliente** (`/app/plan/`): «Tienes el plan X por cortesía, hasta el dd/mm/aaaa» (o «sin fecha de fin»), sin motivo ni quién la dio; no se le ofrece contratar los planes que su cortesía ya incluye (los superiores sí).
- Pruebas: `tests/unit/admin-courtesy.test.ts` (fechas, validación, ampliación, retirada conservando límites y fundador, auditoría, regalo idempotente, guarda real con aal1/sin rol/origen ajeno, plan efectivo = entitlements, sin Stripe) y `tests/e2e/admin-cortesia.spec.ts` (vista previa `/vista-previa/cortesia/`, solo con `UI_PREVIEW=1`: axe WCAG 2.2 AA y sin desbordes).

## Cómo se concede el acceso

Una persona es administradora si se cumple **todo** esto (`src/server/admin/access.ts`):

1. Tiene sesión de Supabase con el correo confirmado.
2. Existe una fila **activa** en `public.staff` con `role = 'admin'` (se reutiliza la tabla de personal que ya existía; el
   cliente solo puede leer su propia fila y no tiene `INSERT`/`UPDATE`/`DELETE`, así que nadie se concede el rol).
3. Si la variable `ADMIN_EMAILS` está definida, su correo figura en ella (lista separada por comas; requisito **adicional**, nunca
   sustituye al punto 2). Si se define con un valor sin ningún correo válido, nadie entra.
4. **Tenía ya un factor TOTP verificado antes de que se le concediera el rol** (`created_at` del factor ≤ `staff.created_at`). Un
   factor inscrito después podría haberlo puesto alguien que solo conoce la contraseña.
5. **Segundo factor reciente**: sesión `aal2` con un TOTP superado hace ≤ 12 h (se lee del `amr` del JWT verificado con
   `getClaims()`), **o** una cookie válida de la contraseña de emergencia para ese mismo usuario. Pasadas 12 h, nuevo desafío.

El `aal` y el `amr` salen siempre de `getClaims()` (JWT verificado), nunca de la cookie sin verificar. Sin Supabase configurado
(local o CI) o sin `SUPABASE_SERVICE_ROLE_KEY`, `/admin` responde 404 (falla cerrado).

### Darte de alta como admin (el orden importa)

1. Crea tu cuenta normal en `/registro/` y confirma el correo.
2. **Primero activa el 2FA**: entra en `/app/ajustes/seguridad/`, escanea el QR y confirma con un código (ver abajo).
3. Aplica las migraciones en el proyecto Supabase (`20261201000000_admin_backoffice.sql` y `20261201000300_mfa_enforcement_admin_backup.sql`).
4. **Después** concede el rol, en el editor SQL de Supabase (con tu usuario de proyecto, no desde la aplicación):

```sql
insert into public.staff (user_id, role, display_name)
select id, 'admin', 'Tu nombre' from auth.users where email = 'tu@correo.es';
```

   Si lo haces al revés (rol primero, factor después), el factor es posterior al rol y `/admin` da 404. Para repararlo: desactiva
   el rol (`update public.staff set active = false ...`), borra la fila y vuelve a insertarla.
5. Opcional: define `ADMIN_EMAILS=tu@correo.es` en el entorno del servidor.
6. Para darte de baja: `update public.staff set active = false where user_id = '<uuid>';`

### Activar el MFA (obligatorio en producción)

La verificación en dos pasos (TOTP) se gestiona con Supabase Auth, sin servicios externos:

1. En `/app/ajustes/seguridad/` (Ajustes → Seguridad) pulsa «Activar verificación en dos pasos», escanea el QR (o escribe la clave) con una aplicación de autenticación y confirma con el código de 6 dígitos.
2. A partir de ahí, al entrar con contraseña, `/acceso/` te lleva a `/acceso/mfa/`, donde pides el código; al verificarlo la sesión pasa a `aal2` y vas al destino (`/acceso/?next=/admin/` te deja en el backoffice). Sin ese paso, o pasadas 12 h, `/admin` te manda al desafío.
3. Desactivarlo exige un código vigente.
4. Antes de usarlo en producción, comprobar en el proyecto Supabase que MFA TOTP está habilitado (Authentication → Multi-factor).

**El MFA se aplica en el servidor, no solo en el navegador**, para cualquier cliente con un factor verificado: el proxy (`/app`),
el layout, las acciones, la API de libros (401) y la propia base de datos (política RLS restrictiva `mfa_required` en las tablas de
cliente y en el bucket de documentos: sin JWT `aal2` no se lee ni se escribe nada propio).

Para desarrollar en local sin MFA: `ADMIN_REQUIRE_MFA=false`, que **solo** funciona si `NODE_ENV=development`, `SITE_ENV` no es
`production` y `NEXT_PUBLIC_SUPABASE_URL` apunta a `localhost`/`127.0.0.1` (Supabase local). Con un proyecto real no se puede relajar.

### Contraseña de emergencia (cuando no puedes usar el TOTP)

Como la «contraseña de respaldo» de DECA profesional: una vía fuera de banda para el paso del segundo factor **de /admin**
(nunca del inicio de sesión normal ni de `/app`). Hay que tener sesión válida de un staff admin activo que cumpla el resto de requisitos
(salvo el segundo factor reciente).

- **Variables** (solo servidor; nunca en el cliente, registros ni bundle):
  - `ADMIN_BACKUP_PASSWORD`: la contraseña, **mínimo 16 caracteres**. Si falta o es más corta, la opción no aparece.
  - `ADMIN_BACKUP_HMAC_KEY`: clave aleatoria de ≥ 32 caracteres (p. ej. `openssl rand -base64 48`) con la que se comparan las
    contraseñas (HMAC + `timingSafeEqual`) y se firma la cookie. Si no se define, se deriva de `SUPABASE_SERVICE_ROLE_KEY`.
  - Guarda la contraseña fuera de línea (gestor de contraseñas del titular). Rotarla invalida todas las cookies emitidas.
- **Uso**: en `/acceso/mfa/?next=/admin/` aparece el enlace «¿No puedes usar el código? Usar contraseña de emergencia» (solo si el destino es /admin
  y la sesión es de un staff admin que solo necesita el segundo factor).
- **Límite**: 5 intentos fallidos cada 15 min por usuario (`admin_backup_attempts`, solo `service_role`; el intento se reserva antes de
  comparar, así que las peticiones en paralelo no lo esquivan). Cada éxito, fallo y bloqueo queda en `admin_audit_log`
  (`admin.backup.ok|fail|locked`); si no se puede escribir el registro, no se concede nada.
- **Cookie**: `afd_admin_bk`, `HttpOnly`, `Secure`, `SameSite=Strict`, `Path=/admin`, firmada (HMAC) con el user_id, la caducidad (4 h; nunca > 12 h)
  y una huella de la contraseña vigente. Solo vale para ese usuario y no afecta a `/app`.
- La server action comprueba además que el `Origin` sea el propio sitio.

## Seguridad

- **Puerta en el servidor** (`src/server/admin/guard.ts`, `requireAdmin()`): la llaman el layout, **cada página** y la
  exportación (layout y página se renderizan en paralelo; una comprobación solo en el layout no protege la página).
- **Sin pistas**: el proxy no redirige a `/acceso/` en `/admin` y **reescribe toda petición a `/admin/...` sin sesión (cualquier método)
  a una 404 fija fuera de /admin** (`/nf-404/`, para que el flujo RSC no nombre las carpetas hermanas), así que un anónimo recibe exactamente la misma 404, con el mismo HTML y el mismo árbol
  RSC, en cualquier ruta (incluida la exportación CSV); un test e2e lo compara byte a byte. Los metadatos de layout y páginas salen vacíos
  para un no-admin (`adminMetadata`). `/admin/` ya no figura en robots.txt (listarlo delataría la ruta); basta el `noindex` por cabecera.
  **Residuo conocido**: un usuario **con sesión** que no es admin recibe una 404 visualmente idéntica, pero su flujo RSC nombra los
  segmentos de la ruta pedida (`(protected)`, `usuarios`…) y la exportación CSV, un handler, responde 404 con cuerpo vacío. No revela datos,
  solo que la ruta existe en un código que además es público; evitarlo exigiría que el proxy consultase `staff` en cada petición.
  Solo a un admin ya verificado al que le falta el segundo factor se le redirige a `/acceso/mfa/`.
- **Lecturas entre usuarios**: solo con el cliente `service_role`, creado **después** de superar la puerta y sin salir nunca del
  servidor. Las lecturas son funciones SQL (`admin_overview`, `admin_list_users`, `admin_user_detail`,
  `admin_list_subscriptions`) con `EXECUTE` solo para `service_role` y una comprobación interna del rol del JWT. Ni anon, ni un
  cliente, ni siquiera un admin con MFA desde el navegador pueden llamarlas.
- **Mínimo dato**: ninguna función devuelve NIF, importes, contrapartes ni conceptos de facturas.
- **Auditoría** (`admin_audit_log`): cada vista y cada exportación deja una fila (admin, acción, ruta, objetivo, metadatos
  sin datos personales: del texto buscado solo se guarda su longitud). Solo inserción, también para `service_role`; sin
  políticas de cliente. Si no se puede escribir el registro, la página falla en lugar de mostrar datos sin rastro.
- **CSV**: tope de 5.000 filas, neutraliza fórmulas (`src/lib/csv.ts`), queda auditado con el nº de filas y solo se entrega si `Sec-Fetch-Site` es
  `same-origin` o `none` (otro sitio o un cliente sin esa cabecera reciben 404). Los filtros viajan en la URL (`?q=`): **pueden aparecer en los
  registros de acceso del servidor web / proxy inverso** (la auditoría de la app solo guarda la longitud); no pongas correos completos en la búsqueda si
  esos registros salen del servidor, o configura el proxy para no registrar la cadena de consulta de `/admin/`.
- **CSP estricta con nonce** (ya existente para `/admin/`): páginas dinámicas, sin scripts en línea; los enlaces internos usan
  `SiteLink` (`<a>`), y los que van al sitio público, `<a target="_blank" rel="noopener noreferrer">`. `noindex` por cabecera
  (`X-Robots-Tag`).
- Cualquier ruta `/admin/...` que no sea una página real (`src/app/admin/[...rest]/page.tsx`) da 404 sin comprobar sesión.

## Pruebas

- `tests/unit/admin-backup.test.ts`, `admin-export.test.ts`, `mfa-rls.test.ts`: contraseña de emergencia (comparación, bloqueo, cookie), exportación y RLS del MFA.
- `tests/unit/admin-access.test.ts`: decisión de acceso, `ADMIN_EMAILS`, MFA y `requireAdmin` con Supabase simulado (falla
  cerrado y `service_role` solo se crea tras la comprobación).
- `tests/unit/admin-rls.test.ts`: la migración sobre PGlite (nadie lee el registro, nadie se concede el rol, las funciones solo
  las ejecuta `service_role`, paginación por clave, sin datos fiscales).
- `tests/unit/admin-cases-rls.test.ts` y `tests/unit/admin-cases.test.ts`: funciones de Consultas solo ejecutables por `service_role`, respuesta con correo pendiente, el cliente no falsea el estado del correo, orden de comprobaciones y auditoría de las acciones.
- `tests/unit/admin-helpers.test.ts`: parámetros, cursor, MRR, menú, inventario de contenido, CSV, estado del sistema.
- `tests/unit/mfa.test.ts` y `tests/e2e/mfa.spec.ts`: inscripción, desafío y destinos sin redirección abierta.
- `tests/e2e/admin.spec.ts`: sin sesión, todas las rutas dan 404 sin redirigir, con nonce, `noindex` y sin pistas.
- No hay una página de administrador renderizada en el e2e: sin Supabase no hay forma legítima de iniciar sesión como admin y no
  se añade ninguna puerta trasera de pruebas. La interfaz se revisó a mano con datos simulados (escritorio y móvil, axe sin
  violaciones WCAG 2.2 AA); el equipo debe repetirlo con Supabase real cuando exista el proyecto.
