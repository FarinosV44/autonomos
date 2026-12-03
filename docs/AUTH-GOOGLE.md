# Acceso con Google («Continuar con Google»)

Supabase Auth hace de intermediario (OAuth 2.0 con PKCE). La app solo necesita configurar el proveedor y activar una bandera.
Hasta que la bandera esté a `true`, **el botón no se muestra** (ni en /acceso/ ni en /registro/) y el resto del acceso funciona igual.

## Flujo

1. `/acceso/` o `/registro/` → «Continuar con Google» → `supabase.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: <origen>/auth/callback/?next=<destino> } })` (PKCE: el verificador queda en una cookie del navegador).
2. Navegador → `<proyecto>.supabase.co/auth/v1/authorize` → Google → `<proyecto>.supabase.co/auth/v1/callback` → de vuelta a `/auth/callback/?code=…&next=…`.
3. `src/app/auth/callback/route.ts` (dinámica, `Cache-Control: no-store`): canjea el código (`exchangeCodeForSession`), valida `next` con `safeNext` (solo rutas internas), y decide el destino (`src/lib/auth/callback.ts`):
   - error o cancelación del proveedor, o código inválido → `/acceso/?error=google_cancelado | google | enlace` (mensaje en español);
   - factor TOTP verificado y sesión aal1 → `/acceso/mfa/?next=…`;
   - perfil sin terminar la incorporación (cuenta nueva) y destino `/app/` o `/app/bienvenida/` → `/app/bienvenida/`; cualquier otro destino se respeta tal cual (en especial `/app/nueva-contrasena/` de una recuperación);
   - resto → `next` (por defecto `/app/`).
4. **Aceptación de las condiciones**: el alta con Google nace sin aceptación (el perfil lo crea el trigger sin `privacy_accepted_at`). El aviso de protección de datos de primera capa se muestra junto al botón de Google en /acceso/ y /registro/. Al entrar, el layout de `/app` (`requirePrivacyAccepted`) redirige a `/aceptar-condiciones/` (CSP estricta, exige sesión) mientras el perfil no tenga aceptación; allí se marca la casilla única y se registra con la RPC `accept_privacy_policy(p_version)` (migración `20261201000500`: SECURITY DEFINER, solo `authenticated`, solo la versión vigente, solo si aún no consta, con aal2 si hay segundo factor). Si no se acepta: cerrar sesión o escribir para pedir la baja. No hay cookie ni escritura con clave de servicio en el callback.

## Qué configurar (lo hace el titular, no el código)

### 1. Google Cloud Console
1. APIs y servicios → **Pantalla de consentimiento de OAuth**: tipo «Externo», nombre «Asesoría Fiscal Digital», correo de asistencia, dominio autorizado `asesoriafiscaldigital.es`, enlaces a `https://asesoriafiscaldigital.es/legal/privacidad/` y `/legal/aviso-legal/`. Ámbitos: solo los básicos (`openid`, `email`, `profile`; no se piden más). Publicar la app («En producción») para que no quede limitada a usuarios de prueba.
2. Credenciales → **Crear credenciales → ID de cliente de OAuth** → tipo «Aplicación web».
   - **URI de redireccionamiento autorizados**: `https://<ref-del-proyecto>.supabase.co/auth/v1/callback` (la URL exacta aparece en Supabase al configurar el proveedor).
   - Orígenes JavaScript autorizados: no hacen falta (el flujo es de servidor a servidor).
3. Copiar el **ID de cliente** y el **secreto**.

### 2. Supabase Dashboard
- **Authentication → Providers → Google**: activar, pegar ID de cliente y secreto. Dejar desactivado «Skip nonce checks».
- **Authentication → URL Configuration**:
  - **Site URL**: `https://asesoriafiscaldigital.es`
  - **Redirect URLs** (lista de permitidas):
    - `https://asesoriafiscaldigital.es/auth/callback`
    - `https://asesoriafiscaldigital.es/auth/callback/**`

  **No añadir `localhost` a esta lista en el proyecto de producción.** Para desarrollo, usar un proyecto de Supabase **separado** (con su propio cliente de Google, o con un segundo URI de redirección) cuya lista sea `http://localhost:3217/auth/callback` y `http://localhost:3217/auth/callback/**`.

  La app envía `redirectTo=<origen>/auth/callback/?next=<ruta>`; las variantes con `/**` cubren la barra final y el parámetro `next`. Si una URL no está en la lista, Supabase ignora `redirectTo` y vuelve a la Site URL (síntoma: el usuario aterriza en la portada con `?code=`). Hay que probarlo con un proyecto real: **no verificado**.
- Authentication → Providers → Email: el enlace de confirmación del registro con correo usa el mismo `/auth/callback/` en el modo Supabase; con `RESEND_API_KEY`, la app envía su propio enlace a `/auth/confirm/` (docs/EMAIL.md, apartado 3).
- **Authentication → Providers → Email → «Confirm email» debe estar ACTIVADO (obligatorio).** Sin confirmación, quien registra el correo de otra persona con una contraseña propia conserva acceso cuando la víctima entra después con Google (la identidad se vincula a esa cuenta). Con la confirmación, la cuenta del atacante queda sin verificar y Supabase, al vincular Google, la confirma y sustituye el metadato; el trigger `on_auth_user_identity_change` borra entonces la aceptación del perfil para que la persona que ahora controla la cuenta tenga que aceptar ella.
- **Límites de correo conservadores**: Authentication → Rate Limits. Mantener los valores bajos por defecto (correos por hora, intentos de OTP y de inicio de sesión por IP) y no subirlos «para probar»; el reenvío de «Revisa tu correo» ya tiene espera de 60 s en el cliente, pero el límite real es el de Supabase.
- **CAPTCHA (recomendado, no implementado ahora)**: activar Authentication → Attack Protection → CAPTCHA (Cloudflare Turnstile o hCaptcha) para registro, inicio de sesión y recuperación. Exige pasar el token en `signUp`, `signInWithPassword` y `resetPasswordForEmail` y permitir su dominio en la CSP (`script-src`, `frame-src`, `connect-src`): trabajo aparte.
- **Vinculación automática de identidades (riesgo conocido)**: Supabase vincula por correo verificado. Con Gmail el correo es del propietario de la cuenta de Google, pero en dominios que no son de Gmail (Google Workspace, correos propios) quien controla el dominio puede obtener una identidad de Google con ese correo, y la cuenta existente se vincularía a ella. Recomendación: que quien guarde datos sensibles active el segundo factor (disponible en /app/ajustes/seguridad/ y que se exige también tras entrar con Google); valorar a futuro limitar Google a cuentas nuevas o pedir la contraseña antes de vincular.

### 3. Variable de entorno (Hostinger / `.env` local)
```
NEXT_PUBLIC_AUTH_GOOGLE_ENABLED=true
```
- Cualquier otro valor (o ausente) oculta el botón. Se lee en el servidor en cada petición de /acceso/ y /registro/ (páginas dinámicas), así que basta definirla en el entorno de ejecución y reiniciar; no hace falta recompilar.
- Siguen haciendo falta `NEXT_PUBLIC_SUPABASE_URL` y `NEXT_PUBLIC_SUPABASE_ANON_KEY` (estas sí van incrustadas en la compilación) (el acceso con Google no necesita `SUPABASE_SERVICE_ROLE_KEY`).
- Orden recomendado: configurar Google y Supabase → probar en el proyecto de desarrollo (`http://localhost:3217`) → activar la bandera en producción.

## Seguridad
- Sin redirección abierta: `next` pasa por `safeNext` en el callback (pruebas con `https://…`, `//…`, `/\…`, `javascript:`).
- El callback no registra la URL ni el código; la respuesta es `no-store` y el `Referrer-Policy` global del sitio limita el Referer al origen. El código de intercambio es de un solo uso y PKCE impide usarlo sin el verificador del navegador.
- **CSP sin cambios.** `signInWithOAuth` navega con `window.location.assign` (no es un envío de formulario): ni `form-action` ni `connect-src` se aplican. `form-action` sigue siendo `'self'` más Stripe y `connect-src` solo el origen de Supabase. Comprobado en e2e (la navegación a `/auth/v1/authorize` sale con la CSP estricta sin violaciones; `tests/e2e/auth-google.spec.ts`) y con una prueba unitaria que fija que la CSP no menciona Google.
- MFA: un acceso con Google no se salta el segundo factor (la sesión nace en aal1 y la guarda del servidor y la RLS exigen aal2).

## Botón
Sigue las directrices de marca de Google (botón claro: fondo blanco, borde `#747775`, texto `#1F1F1F`, «G» de cuatro colores, texto «Continuar con Google»). Se usa la tipografía del sitio en lugar de Roboto porque la CSP no permite fuentes externas, y 44 px de alto mínimo para cumplir el tamaño de objetivo táctil.

## Pruebas
- Unitarias: `tests/unit/auth-callback.test.ts` (canje, errores, `next`, MFA, alta nueva, consentimiento) y `tests/unit/auth-google.test.ts` (bandera, inicio del flujo, mensajes, CSP, componentes).
- E2E: `tests/e2e/auth-google.spec.ts`. El bloque del callback corre siempre; el de las pantallas necesita una compilación con `NEXT_PUBLIC_SUPABASE_URL` y `NEXT_PUBLIC_SUPABASE_ANON_KEY` (valores falsos valen) y `E2E_AUTH_SERVERS=1`, que arranca los servidores `E2E_PORT+1` (bandera ON; 3218 por defecto) y `E2E_PORT+2` (OFF; 3219) y simula GoTrue con `page.route` (navegador) y con `tests/e2e/mock-gotrue.mjs` en 127.0.0.1:54321 (acciones del servidor: alta, reenvío y recuperación, `tests/e2e/acceso-correo.spec.ts`).
