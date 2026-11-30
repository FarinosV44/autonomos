# Backoffice interno (/admin)

Panel interno de solo lectura para el equipo, al estilo de la administración de DECA profesional (menú lateral por grupos,
buscador superior, tarjetas de indicadores, tablas densas con filtros, exportación CSV y fichas de detalle), hecho con los
tokens y componentes de esta marca. No es una ruta pública: quien no es administrador recibe **la misma 404** que cualquier
ruta inexistente.

## Secciones

| Ruta | Qué muestra |
| --- | --- |
| `/admin/` | Resumen: usuarios totales, altas 7 y 30 días, usuarios por plan, suscripciones activas, MRR estimado (de `src/content/pricing.ts`), facturas registradas, altas recientes |
| `/admin/usuarios/` | Tabla con búsqueda (correo, nombre o uuid), filtro por plan, paginación por clave (sin OFFSET) y exportación CSV |
| `/admin/usuarios/<uuid>/` | Ficha: cuenta, plan y suscripción, contadores de actividad, consentimientos. Sin NIF, importes ni contrapartes |
| `/admin/suscripciones/` | Tabla `subscriptions` con filtros; avisa de que el cobro está desactivado mientras `BILLING_ENABLED` no sea `true` |
| `/admin/contenido/` | Páginas públicas, guías, glosario y calculadoras del catálogo (el mismo del sitemap), con avisos de longitud de título y descripción |
| `/admin/sistema/` | `ENGINE_VERSION`, `CALENDAR_VERSION`, versiones de parámetros, entorno y variables (solo si están definidas, nunca su valor) |
| `/admin/auditoria/` | Registro de accesos del propio backoffice |

Versión 1 sin acciones de escritura (no se editan datos de usuarios ni se cambian planes): menos superficie y nada que auditar
más allá de las lecturas. La nota interna queda para una segunda versión.

## Cómo se concede el acceso

Una persona es administradora si se cumple **todo** esto (`src/server/admin/access.ts`):

1. Tiene sesión de Supabase con el correo confirmado.
2. Existe una fila **activa** en `public.staff` con `role = 'admin'` (se reutiliza la tabla de personal que ya existía; el
   cliente solo puede leer su propia fila y no tiene `INSERT`/`UPDATE`/`DELETE`, así que nadie se concede el rol).
3. Si la variable `ADMIN_EMAILS` está definida, su correo figura en ella (lista separada por comas; requisito **adicional**, nunca
   sustituye al punto 2). Si se define con un valor sin ningún correo válido, nadie entra.
4. Su sesión es de nivel `aal2` (MFA). En producción es obligatorio; solo en desarrollo (`NODE_ENV` distinto de `production` y
   `SITE_ENV` distinto de `production`) se puede relajar con `ADMIN_REQUIRE_MFA=false`.

Sin Supabase configurado (local o CI) o sin `SUPABASE_SERVICE_ROLE_KEY`, `/admin` responde 404 (falla cerrado).

### Darte de alta como admin

1. Crea tu cuenta normal en `/registro/` y confirma el correo.
2. Aplica las migraciones en el proyecto Supabase (la de este módulo es `20261201000000_admin_backoffice.sql`).
3. En el editor SQL de Supabase (con tu usuario de proyecto, no desde la aplicación):

```sql
insert into public.staff (user_id, role, display_name)
select id, 'admin', 'Tu nombre' from auth.users where email = 'tu@correo.es';
```

4. Opcional: define `ADMIN_EMAILS=tu@correo.es` en el entorno del servidor.
5. Para darte de baja: `update public.staff set active = false where user_id = '<uuid>';`

### Activar el MFA (obligatorio en producción)

La verificación en dos pasos (TOTP) se gestiona con Supabase Auth, sin servicios externos:

1. Con tu cuenta ya dada de alta como admin, entra en `/app/ajustes/seguridad/` (Ajustes → Seguridad), pulsa «Activar verificación en dos pasos», escanea el QR (o escribe la clave) con una aplicación de autenticación y confirma con el código de 6 dígitos.
2. A partir de ahí, al entrar con contraseña, `/acceso/` te lleva a `/acceso/mfa/`, donde pides el código; al verificarlo la sesión pasa a `aal2` y vas al destino (`/acceso/?next=/admin/` te deja en el backoffice). Sin ese paso `/admin` da 404.
3. Desactivarlo exige un código vigente. El MFA es opcional para clientes normales; solo es obligatorio para `/admin`.
4. Antes de usarlo en producción, comprobar en el proyecto Supabase que MFA TOTP está habilitado (Authentication → Multi-factor).

Para desarrollar en local sin MFA: `ADMIN_REQUIRE_MFA=false` con `next dev` (nunca surte efecto en producción).

## Seguridad

- **Puerta en el servidor** (`src/server/admin/guard.ts`, `requireAdmin()`): la llaman el layout, **cada página** y la
  exportación (layout y página se renderizan en paralelo; una comprobación solo en el layout no protege la página).
- **Sin pistas**: el proxy no redirige a `/acceso/` en `/admin` (delataría que existe) y los metadatos de layout y páginas salen vacíos para un no-admin (`adminMetadata`); si no, el título «… · Backoffice» iría en
  el HTML y el flujo RSC de la 404. Residuo conocido: el flujo RSC de la 404 nombra los segmentos de la ruta pedida y la exportación
  CSV responde 404 con cuerpo vacío (un handler no puede pintar la página 404); no revelan datos, solo que la ruta existe en el código,
  que además es público. Un test e2e compara la 404 de `/admin/usuarios/` con la de una ruta inexistente.
- **Lecturas entre usuarios**: solo con el cliente `service_role`, creado **después** de superar la puerta y sin salir nunca del
  servidor. Las lecturas son funciones SQL (`admin_overview`, `admin_list_users`, `admin_user_detail`,
  `admin_list_subscriptions`) con `EXECUTE` solo para `service_role` y una comprobación interna del rol del JWT. Ni anon, ni un
  cliente, ni siquiera un admin con MFA desde el navegador pueden llamarlas.
- **Mínimo dato**: ninguna función devuelve NIF, importes, contrapartes ni conceptos de facturas.
- **Auditoría** (`admin_audit_log`): cada vista y cada exportación deja una fila (admin, acción, ruta, objetivo, metadatos
  sin datos personales: del texto buscado solo se guarda su longitud). Solo inserción, también para `service_role`; sin
  políticas de cliente. Si no se puede escribir el registro, la página falla en lugar de mostrar datos sin rastro.
- **CSV**: tope de 5.000 filas, neutraliza fórmulas (`src/lib/csv.ts`) y queda auditado con el nº de filas.
- **CSP estricta con nonce** (ya existente para `/admin/`): páginas dinámicas, sin scripts en línea; los enlaces internos usan
  `SiteLink` (`<a>`), y los que van al sitio público, `<a target="_blank" rel="noopener noreferrer">`. `noindex` por cabecera
  (`X-Robots-Tag`) y `Disallow: /admin/` en robots.txt.
- Cualquier ruta `/admin/...` que no sea una página real (`src/app/admin/[...rest]/page.tsx`) da 404 sin comprobar sesión.

## Pruebas

- `tests/unit/admin-access.test.ts`: decisión de acceso, `ADMIN_EMAILS`, MFA y `requireAdmin` con Supabase simulado (falla
  cerrado y `service_role` solo se crea tras la comprobación).
- `tests/unit/admin-rls.test.ts`: la migración sobre PGlite (nadie lee el registro, nadie se concede el rol, las funciones solo
  las ejecuta `service_role`, paginación por clave, sin datos fiscales).
- `tests/unit/admin-helpers.test.ts`: parámetros, cursor, MRR, menú, inventario de contenido, CSV, estado del sistema.
- `tests/unit/mfa.test.ts` y `tests/e2e/mfa.spec.ts`: inscripción, desafío y destinos sin redirección abierta.
- `tests/e2e/admin.spec.ts`: sin sesión, todas las rutas dan 404 sin redirigir, con nonce, `noindex` y sin pistas.
- No hay una página de administrador renderizada en el e2e: sin Supabase no hay forma legítima de iniciar sesión como admin y no
  se añade ninguna puerta trasera de pruebas. La interfaz se revisó a mano con datos simulados (escritorio y móvil, axe sin
  violaciones WCAG 2.2 AA); el equipo debe repetirlo con Supabase real cuando exista el proyecto.
