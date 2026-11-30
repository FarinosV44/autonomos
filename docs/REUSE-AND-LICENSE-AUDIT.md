# Auditoría de reutilización de código propio y licencias open source

Fecha: 2026-11-30 · Alcance: SaaS de asesoría fiscal online para autónomos (Next.js 16 app router con `proxy.ts`, React 19, Tailwind 4, Supabase Postgres/Auth/RLS/Storage, zod 4, Vitest, Playwright, Stripe, Resend, Anthropic SDK).

Repos auditados (clones superficiales `--depth 1`, solo lectura): `mobility-european-work`, `patrimonIA`, `Farvertrans-Deca` (DECA), `praetoria-web`, `asesoriafiscalecommerce.es` y, como referencia menor, `hacienda-`.

Copias literales para adaptar (sin secretos, con la marca retirada): `docs/research/reuse-snippets/<repo>/<ruta-original>`.

---

## 1. Resumen ejecutivo

| Prioridad | Módulo | Origen recomendado | Por qué |
|---|---|---|---|
| 1 | Clientes Supabase SSR + guardia en `proxy.ts` | `mobility-european-work` | Ya en Next 16 con `proxy.ts`, `@supabase/ssr` 0.12, `getUser()` (no `getSession()`), `connection()` para Cache Components |
| 2 | Roles/permisos + MFA TOTP (aal2) para staff | `mobility-european-work` | Matriz rol→acción única, espejo en RLS (`app_private.aal2()`), TOTP con Supabase MFA nativo, tests unitarios |
| 3 | Patrón RLS y test de aislamiento | `mobility-european-work` (script transaccional) + `praetoria-web` (SQL con `storage.objects`) | Se ejecutan en una transacción que siempre hace rollback; prueban aal1/aal2, tenant, empresa, append-only |
| 4 | Webhook Stripe idempotente | `patrimonIA` | Ledger `stripe_webhook_events` + función atómica `reclamar_evento_stripe` (procesar / ya_procesado / en_curso), cuerpo crudo, tests |
| 5 | Cabeceras de seguridad / CSP | `patrimonIA` (constructor con Supabase) + `Farvertrans-Deca` (fuentes Stripe.js) | CSP por directivas, testeada; DECA documenta los orígenes mínimos de Stripe |
| 6 | Subida de documentos | `mobility-european-work` (validación por magic bytes, cuarentena, URL firmada de 60 s) + `praetoria-web` (políticas de `storage.objects` por carpeta) | Encaja con justificantes/facturas del autónomo |
| 7 | Lectura de documentos con IA | `Farvertrans-Deca/lib/deca-scan/*` y `praetoria-web/src/seguros/lib/ia/*` | Proveedor intercambiable Anthropic/OpenAI/mock, JSON schema estricto, coste por llamada, sniffing de ficheros |
| 8 | Calendario fiscal AEAT | `asesoriafiscalecommerce.es/src/rules/calendar.ts` | Plazos 303/130/111/349/390…, traslado a día hábil con festivos nacionales y Pascua, exportación iCal |

Lo que **no** conviene reutilizar: la autenticación de DECA (sesiones HMAC propias + TOTP/WebAuthn caseros sobre Prisma, no Supabase Auth), la de `praetoria-web` (better-auth + `pg`) y el panel de `asesoriafiscalecommerce.es` (Basic Auth con contraseña compartida y comparación no constante).

---

## 2. Riesgo de secretos

- Se buscaron ficheros `.env*`, `*.pem`, `*.key`, `credentials*.json` y patrones de claves (`sk_live_`, `sk_test_`, `whsec_`, `re_`, `sk-ant-`, `sk-proj-`, JWT de Supabase, claves privadas, `AKIA`, `ghp_`) en todos los repos: **no hay coincidencias**.
- Solo existen plantillas: `asesoriafiscalecommerce.es/.env.example`, `Farvertrans-Deca/.env.example`, `Farvertrans-Deca/.env.prod.example`, `mobility-european-work/.env.example`, `patrimonIA/.env.example` y `praetoria-web/portal/.env.example`. Sus valores son marcadores (`YOUR-…`, `CHANGE-ME…`, `CAMBIAR…`) o datos no sensibles (nombres de modelo, flags). Llevan direcciones de correo de remitente reales de esos proyectos: no se han copiado.
- `mobility-european-work/supabase/prod-ca-2021.crt` es el certificado raíz **público** de Supabase: no es un secreto.
- Límite de la revisión: los clones tienen profundidad 1, así que **no se ha auditado el historial git**. `patrimonIA` ya ejecuta gitleaks en CI; conviene copiar ese job (ver §4.13).
- Ninguno de los repos tiene fichero `LICENSE`: es código propietario del mismo titular, así que se puede reutilizar internamente sin obligaciones de licencia.

---

## 3. Inventario por repositorio

### 3.1 `mobility-european-work`: la mejor base (Next 16.4.6, React 19.3, zod 4, `proxy.ts`, Supabase SSR)

Calidad alta, muy documentada (decisiones D-xxx en comentarios) y con 77 ficheros de test unitario y 16 e2e (Playwright: a11y, consentimiento, i18n, layout).

| Área | Ficheros | Notas |
|---|---|---|
| Supabase SSR | `src/lib/supabase/config.ts`, `server.ts` (`createSessionClient`, `createServiceClient`), `proxy.ts` (`adminProxy`, `portalProxy`) | `await connection()` antes de leer cookies (Cache Components). El cliente service-role solo se usa en módulos `server-only` |
| Guardia en el proxy | `src/proxy.ts` → `src/lib/supabase/proxy.ts` | Refresca la sesión, redirige con 307 a `/acceso` y añade `X-Robots-Tag: noindex` y `Cache-Control: private, no-store`. Es solo la primera barrera: `requireAdmin()` vuelve a comprobar en cada página y acción |
| Login, MFA TOTP | `src/app/admin/actions.ts` (signIn, startEnrollment, verifyMfa, signOut), `src/components/admin/mfa-form.tsx`, `src/app/admin/mfa/page.tsx` | Errores genéricos (sin enumeración de cuentas), auditoría `auth.password_ok` / `auth.mfa_ok`, y se dan de baja los factores no verificados antes de inscribir uno nuevo |
| Portal cliente | `src/app/portal/actions.ts`, `src/lib/portal/{session,invitations,provision,onboarding}.ts` | Invitaciones con `token_hash`, alta de cliente. Es el análogo directo del «portal del autónomo» |
| Roles y permisos | `src/lib/admin/permissions.ts`, `principal.ts`, `session.ts` | `can(principal, action, resource)` falla cerrado; `changeRole` devuelve la entrada de auditoría; regla de «último superadmin». Tests: `tests/unit/admin-permissions.test.ts`, `admin-session.test.ts`, `mfa-exempt.test.ts`, `admin-proxy.test.ts` |
| Patrón RLS | `supabase/migrations/20261023000000_admin_core.sql` (+ 30 migraciones) | Esquema `app_private` con helpers `security definer set search_path = ''` (`aal2()`, `is_staff()`, `case_visible()`); sesiones solo con `SELECT`; escrituras con service role tras `assertCan()`; `audit_log` append-only por trigger |
| Test RLS | `scripts/db-rls-check.ts` + `scripts/lib/db.ts` | Transacción con rollback, `set local role authenticated` y `request.jwt.claims` con `aal`. Unas 80 comprobaciones (tenant, empresa, colaborador, aal1/aal2, columnas ocultas, append-only, constraints) |
| Documentos | `src/lib/documents/upload.ts` (magic bytes, EICAR, 10 MB, SHA-256), `src/lib/admin/documents.ts` (bucket privado, cuarentena, `createSignedUrl(path, 60)`), `src/app/api/documents/route.ts` | Test: `tests/unit/upload-validation.test.ts`, `case-documents.test.ts` |
| Email (Resend) | `src/lib/email/send.ts`, `templates.ts` | `fetch` a la API REST con `Idempotency-Key`, 3 reintentos con backoff en 5xx/408/429, sin direcciones en los logs |
| Antiabuso | `src/lib/security/client-ip.ts` (XFF contado desde la derecha con `TRUSTED_PROXY_HOPS`, IPv6 a /64), `form-token.ts` (HMAC del momento de apertura del formulario), `src/lib/leads/rate-limit.ts` (ventana fija en memoria con claves hasheadas) | El limitador en memoria solo vale para un proceso; para varias instancias usar el de patrimonIA (Postgres) |
| Cabeceras/CSP | `next.config.ts` | CSP solo en producción, `frame-ancestors` diferenciado para `/embed/`, HSTS, `serverActions.bodySizeLimit: "64kb"`, `experimental.cpus` (límite de hilos del builder de Hostinger) |
| SEO | `src/lib/seo.ts` (breadcrumb, FAQ, Organization JSON-LD), `src/components/seo/json-ld.tsx` (escapa `<`), `src/app/sitemap.ts` + `src/lib/sitemap-entries.ts` (solo URLs indexables, hreflang), `src/lib/robots-txt.ts` (`Content-Signal`, cerrado hasta habilitar), `src/lib/agent/llms.ts` + `src/app/llms.txt/route.ts`, `src/lib/og.ts` + `src/app/og/[lang]/[key]/route.tsx`, `src/lib/indexnow.ts`, `src/app/api/md/[[...path]]` (Markdown para agentes) | Tests: `seo*.test.ts`, `og.test.ts`, `json-ld.test.tsx`, `indexnow.test.ts` |
| Consentimiento | `src/lib/consent.ts`, `src/components/consent/consent-banner.tsx`, `cookie-settings-button.tsx`, `src/components/analytics/google-analytics.tsx` | Cookie versionada de 180 días; GA solo se carga tras consentir (LSSI art. 22.2). Tests: `consent.test.ts` y e2e `consent.spec.ts` |
| PDF | `src/lib/pdf/writer.ts` (escritor PDF 1.4 sin dependencias, Helvetica WinAnsi con €/ñ), `src/lib/commercial/proposal-pdf.ts` | Sirve para presupuestos u hojas de encargo sencillas. Para facturas con tablas complejas, mejor `@react-pdf/renderer` (DECA) |
| Notificaciones | `src/lib/notifications/{reminders,run}.ts`, `scripts/reminders.ts`, `supabase/migrations/20261023140000_notification_log.sql` | Recordatorios por email con registro. No tiene web push |
| CI | `.github/workflows/ci.yml` | lint, typecheck (`next typegen && tsc`), vitest, build y e2e con artefacto de fallo |
| Operación | `scripts/admin-provision.ts`, `scripts/migrate.ts`, `scripts/preflight*.ts`, `src/lib/preflight.ts` | Alta del primer superadmin y comprobaciones previas al despliegue |

### 3.2 `patrimonIA`: Stripe, rate limiting en Postgres y tests RLS reales (Next 15.5, zod 3, `middleware.ts`)

229 ficheros de test unitario (casi todo el código tiene su `.test.ts` al lado) y ningún e2e. Para usarlo hay que migrar `middleware.ts` a `proxy.ts` y zod 3 a zod 4.

| Área | Ficheros | Notas |
|---|---|---|
| Stripe | `app/api/stripe/{checkout,portal,setup-payment-method,account,webhook}/route.ts`, `lib/billing/{stripe,webhookLedger,webhookSync,subscriptionSync,usageLimit,operationLedger}.ts`, `supabase/migrations/20260831120000_stripe_webhook_events.sql` | Firma sobre el cuerpo crudo; ledger atómico (las filas atascadas en `processing` más de 15 min se pueden reclamar); 409 si el evento está en curso y 500 si falla, para que Stripe reintente. Tests: `webhook/route.test.ts`, `webhookLedger.test.ts`, `webhookSync.test.ts` |
| Rate limiting | `lib/http/rateLimit.ts`, `rateLimitConfig.ts`, `supabase/migrations/20260831130000_rate_limits.sql` | Ventana fija y slots de concurrencia **en Postgres** (funciona con varios procesos). Solo service role. **Defecto:** `extraerIp()` toma el primer valor de XFF, que el cliente puede falsificar; sustituirlo por `client-ip.ts` de mobility |
| Cabeceras | `lib/http/securityHeaders.ts` (+ test), `next.config.ts` | CSP con origen Supabase y `wss:`, Permissions-Policy amplia, cabeceras extra para enlaces de capacidad |
| Auth | `lib/supabase/{client,server,middleware,serviceRole}.ts`, `app/auth/callback/route.ts` (anti open-redirect con `rutaInternaOFallback`), `lib/http/publicOrigin.ts`, `app/login`, `app/registro`, `app/recuperar-password`, `app/restablecer-password`, `lib/auth/{validation,errors,oauth}.ts` | Flujo completo de usuario final: signup, reset y OAuth con Google. Sin MFA |
| RLS | 45 migraciones; `scripts/test-rls-isolation.mjs` (25 comprobaciones con dos cuentas reales y la anon key), `scripts/test-insurance-rls.mjs`, `scripts/test-security-hardening.mjs` | Complementa el script transaccional de mobility: este prueba a través de la API REST, como lo haría un atacante |
| Storage | `lib/documents/{upload,validation,paths}.ts`, `lib/images/*`, migraciones `item_images_y_storage`, `item_documents` | Rutas por usuario y límites de bucket |
| IA | `lib/identification/providers/{anthropic,openai,mock,cache,usageLog}.ts`, `getProvider.ts`, `schema.ts` | Patrón proveedor + mock + caché + registro de uso. El modelo por defecto está desfasado: revisar |
| PDF | `lib/insurance/export/pdf.ts` (`pdf-lib`) | — |
| Cuenta | `app/api/account/delete/route.ts`, `lib/account/eliminarCuenta.ts`, `scripts/test-account-deletion.mjs` | Derecho de supresión (RGPD) |
| Backup | `scripts/restore-drill.mjs` | Simulacro sobre Supabase local: `pg_dump -Fc`, restauración y verificación de recuento, checksum, huérfanos, RLS activa y buckets privados |
| CI | `.github/workflows/ci.yml`, `.github/dependabot.yml`, `scripts/audit-check.mjs` + `.audit-allowlist.json` | gitleaks, acciones fijadas a SHA, puerta de vulnerabilidades de `npm audit` |
| Observabilidad | `lib/observability/log.ts`, `lib/http/correlationId.ts`, `lib/ops/killSwitches.ts` | — |

### 3.3 `Farvertrans-Deca`: el más maduro, pero sobre otra arquitectura (Next 15.5, Prisma y auth propia)

431 tests unitarios y 264 e2e. Postgres en Supabase, pero el acceso a datos va por **Prisma** y la sesión es propia (cookie HMAC más tabla `UserSession`), no Supabase Auth ni RLS. Se reutilizan piezas sueltas, no la arquitectura.

| Área | Ficheros | Valor para el nuevo SaaS |
|---|---|---|
| Cabeceras/CSP | `lib/security/headers.ts` | **Alto.** Orígenes mínimos de Stripe.js/Payment Element, GA4 y hCaptcha documentados; cabeceras para descargas por token |
| CSRF | `lib/security/csrf.ts` | Medio. Comprobación de `Origin` / `Sec-Fetch-Site` en mutaciones `/api/*` (las server actions de Next ya lo hacen) |
| Antiabuso | `lib/abuse/{limiter,challenge,inflight-gate,memory-limit}.ts` | Política de 3 niveles (permitir / challenge / bloquear) |
| Stripe | `app/api/billing/webhook/route.ts`, `lib/billing/webhook.ts` (890 líneas), `checkout-session.ts`, `portal.ts`, `tax.ts`, `sepa*.ts`, `reconcile.ts`, `scripts/stripe-enable-tax.ts` | Referencia para Stripe Tax, SEPA y conciliación. Limita el cuerpo a 1 MB antes de verificar. La idempotencia queda en cada handler (menos limpia que el ledger de patrimonIA) |
| PDF | `lib/pdf/{render,deca-document,fonts,qr}.tsx` (`@react-pdf/renderer`, Inter OFL), `scripts/copy-pdf-worker.mjs` | Buena base para generar facturas o informes trimestrales en PDF |
| IA documental | `lib/deca-scan/{provider,service,file-safety,image-normalise,prompt,schema,wire,quota,metrics,eval-score}.ts`, `scripts/deca-scan-eval/*` | **Alto.** Lectura de documentos con Anthropic (salida JSON schema) u OpenAI (Responses `store:false`), mock para tests, envía la capa de texto del PDF si es fiable o páginas como imagen si es escaneado, re-codifica imágenes (quita EXIF/GPS), cuota y coste, banco de evaluación. Es el patrón para leer facturas y tickets |
| Web push | `lib/push/{web-push,notify,subscription,vapid-keys}.ts`, `scripts/vapid-generate.ts`, `app/api/push-subscriptions/route.ts` | Implementación RFC 8291/8292 solo con `node:crypto`, para evitar el paquete `web-push` (MPL-2.0) |
| Email | `lib/mailer.ts`, `lib/email/templates/*`, `lib/email/unsubscribe.ts` | Plantillas transaccionales y baja de envíos comerciales |
| Cifrado en reposo | `lib/crypto/at-rest.ts`, `lib/auth/totp-secret-crypto.ts` | AES-256-GCM con clave derivada por dominio |
| Admin | `app/admin/(protected)/*`, `lib/admin/{guard,audit-log,export-writer,anonymize}.ts`, `components/admin/*` | Referencia de UX (búsqueda, exportación CSV, auditoría, errores por correlationId) |
| SEO/OG | `app/sitemap.ts`, `app/robots.txt/route.ts`, `app/llms.txt/route.ts`, `app/og/*/route.tsx`, `lib/og/*`, `lib/content/structured-data.ts`, `scripts/seo-audit.mjs`, `scripts/indexnow.mjs` | — |
| Consentimiento | `lib/analytics/{consent,consent-shared,gtag,redact-url}.ts`, `components/analytics/*` | Redacta las URL antes de enviarlas a GA |
| Deploy | `Dockerfile` (standalone, usuario sin privilegios, healthcheck), `docker-compose.prod.yml`, `server.cjs`, `scripts/standalone-postbuild.mjs`, `scripts/deploy-check.mjs`, `.github/workflows/deploy-drift.yml` | Válido para Docker en Hostinger VPS. Quitar la parte de Prisma |
| Backup | `scripts/backup.mjs` (pg_dump más bucket, cifrado con `age`, manifiesto SHA-256, falla cerrado), `scripts/restore.mjs`, `scripts/restore-storage.mjs`, `lib/backup/*`, `.github/workflows/backup.yml` (diario, subida S3/R2, abre una issue si falla) | **Alto**, casi directo para Supabase |
| CI y crons | `.github/workflows/{ci,maintenance,webhooks,signup-recovery}.yml`, `lib/security/cron-secret.ts` | Crons por GitHub Actions protegidos con un secreto |

### 3.4 `praetoria-web`: portal jurídico (Next 16, better-auth + `pg`, Supabase Storage)

44 tests unitarios o de base de datos y 31 e2e.

| Área | Ficheros | Notas |
|---|---|---|
| RLS con Supabase Auth | `supabase/migrations/20261103170000_portal_intakes.sql`, `20261103171500_portal_private_helpers.sql`, `supabase/tests/aislamiento_portal.sql` | **Políticas sobre `storage.objects` por carpeta** (`<intake_id>/<uuid>-<nombre>`), bucket privado con `allowed_mime_types` y `file_size_limit`, y sin políticas de UPDATE/DELETE. Test SQL transaccional que se puede pegar en el editor SQL |
| Aislamiento con roles Postgres | `portal/db/migrations/0001…0018`, `portal/tests/db/aislamiento.test.ts`, `portal/db/rollback/*` | Tres roles (app sin bypass, auth, admin). Incluye migraciones de rollback |
| IA | `src/portal/lib/{ia,ia-proveedores,ia-modelos,salvaguardas}.ts`, `src/seguros/lib/ia/{proveedor,extraccion,importacion}.ts`, `src/seguros/lib/pdf-texto.ts` | Extracción de pólizas desde PDF con bloque `document`, reintento si el modelo no usa la herramienta, coste por modelo y prompt caching |
| Dinero | `src/seguros/lib/dinero.ts` | Parseo de importes «1.234,56» a céntimos con `BigInt`, sin coma flotante |
| Storage | `src/portal/lib/storage.ts`, `archivos.ts` | `@supabase/storage-js` en servidor; descargas por ruta con comprobación de permisos |
| Push/avisos | `src/portal/lib/push-core.ts`, `src/seguros/lib/avisos/*`, `src/app/api/push/route.ts` | Usa el paquete `web-push` (MPL-2.0) |
| Backup | `portal/scripts/copia.sh`, `restauracion-prueba.sh`, `seguros/scripts/copia*.ts` | — |
| SEO | `src/lib/seo.ts`, `src/components/JsonLd.tsx`, `src/app/{sitemap.ts,robots.txt,llms.txt,rss.xml}`, `scripts/seo/*` (redirecciones de una migración desde WordPress) | — |
| Consentimiento | `src/lib/consentimiento.ts`, `src/components/CookieConsent.tsx`, e2e `consentimiento*.spec.ts` | — |
| Contenido fiscal | `src/lib/cuestionario-hacienda.ts`, `src/components/HaciendaTriage.tsx` | Triage de requerimientos de Hacienda (referencia de producto) |

### 3.5 `asesoriafiscalecommerce.es`: dominio fiscal y SEO (Next 16, zod 4, sin BD)

10 tests unitarios y 1 e2e.

| Área | Ficheros | Notas |
|---|---|---|
| **Calendario fiscal** | `src/rules/calendar.ts` (+ `tests/unit/calendar.test.ts`) | Plazos AEAT de autónomo y sociedad, traslado a día hábil con festivos nacionales y Pascua, versionado (`CALENDAR_VERSION`), exportación iCal. Ampliar con 130/131, 115, 180/190 y renta |
| Tipos de IVA UE | `src/rules/vat-rates.ts` | Con fecha de revisión |
| Motor de reglas | `src/rules/engine.ts`, `quick-tools.ts` | Reglas versionadas con estado de revisión jurídica (`pending` / `approved`): buen patrón para un SaaS fiscal |
| SEO para agentes | `src/lib/seo.ts`, `src/app/{sitemap.ts,robots.txt,llms.txt,llms-full.txt}`, `src/app/api/md/[...path]`, `src/app/api/mcp/route.ts`, `src/lib/agent/*`, `.well-known/mcp/server-card.json` | — |
| Consentimiento | `src/components/layout/{consent-banner,analytics-loader}.tsx`, `src/lib/analytics.ts` | — |
| **No reutilizar** | `src/proxy.ts` (Basic Auth con `===`), `src/lib/leads/store.ts` (leads en ficheros) | Sustituir por Supabase Auth con MFA |

### 3.6 `hacienda-`

Embudo HTML y plugin de WordPress para quien recibe notificaciones de la AEAT, TGSS o INSS. Sirve solo como referencia de contenido y UX para captar autónomos con requerimientos. No contiene código reutilizable para la app.

---

## 4. Recomendación por módulo

1. **Supabase SSR (servidor, cliente y proxy):** `mobility-european-work/src/lib/supabase/*`. Adaptar: rutas `/app` (cliente autónomo) y `/admin` (asesores), y `open` / `openPrefixes` para `/acceso`, `/registro`, `/recuperar` y `/auth/callback`. Añadir `client.ts` (navegador) de patrimonIA.
2. **Signup, reset y OAuth:** páginas de patrimonIA (`app/registro`, `recuperar-password`, `restablecer-password`, `auth/callback/route.ts` con `rutaInternaOFallback`). Pasarlas a server actions con zod 4 y errores genéricos, como en mobility.
3. **MFA TOTP para asesores y admins:** `mobility-european-work/src/app/admin/actions.ts` + `mfa-form.tsx` + `requireAdmin()`. Para que la RLS exija aal2 al staff, copiar `app_private.aal2()`. Valorar si `mfa_exempt` (recuperación de emergencia) merece la complejidad.
4. **Roles y permisos:** `permissions.ts`. Adaptar los roles (p. ej. `superadmin`, `asesor`, `gestor`, `soporte`, `cliente_titular`, `cliente_colaborador`), las acciones (`declaracion.*`, `documento.*`, `factura.*`, `suscripcion.*`) y el recurso (`tenantId` / `clienteId`).
5. **RLS:** helpers `security definer set search_path = ''` en un esquema `app_private`; sesiones solo con `SELECT` cuando escribe el servidor; trigger append-only en auditoría; GRANT explícito en la misma migración (lección L-002 de patrimonIA).
6. **Tests RLS:** `scripts/db-rls-check.ts` (Vitest o tsx contra Supabase local en CI) más el estilo SQL de `praetoria-web/supabase/tests/aislamiento_portal.sql` para `storage.objects`.
7. **Stripe:** ledger de patrimonIA (migración SQL, `webhookLedger.ts`, `route.ts`), más el límite de cuerpo de 1 MB de DECA. Para Stripe Tax y SEPA, consultar `Farvertrans-Deca/lib/billing/{tax,sepa}.ts`.
8. **Documentos:** `upload.ts` (magic bytes, ampliar a WEBP/HEIC como DECA `file-safety.ts`) + bucket privado con políticas por carpeta `<cliente_id>/…` (praetoria) + URL firmadas de 60 s (mobility) + cuarentena.
9. **IA documental:** patrón `DocumentExtractionProvider` de DECA (`lib/deca-scan/provider.ts`) con el SDK de Anthropic y JSON schema. Registrar modelo, tokens y coste. Banco de evaluación con documentos sintéticos (`scripts/deca-scan-eval`). Usar siempre documentos ficticios en tests.
10. **Email:** `mobility-european-work/src/lib/email/send.ts` (o el SDK `resend`, manteniendo `Idempotency-Key` y la retirada de direcciones en logs).
11. **Push:** `Farvertrans-Deca/lib/push/*` (sin dependencia MPL) o el paquete `web-push` (MPL-2.0, aceptable como dependencia sin modificar).
12. **SEO:** `seo.ts`, `json-ld.tsx`, `robots-txt.ts`, `llms.ts` y OG de mobility. Sitemap simplificado sin i18n.
13. **CI:** combinar mobility (lint, typecheck, vitest, build, e2e) con patrimonIA (gitleaks, acciones fijadas a SHA, `npm audit`, dependabot). Añadir un job de RLS contra `supabase start`.
14. **Deploy:** Hostinger Node (patrón de mobility: `next build --webpack`, `experimental.cpus`) o Docker (`Farvertrans-Deca/Dockerfile` sin Prisma).
15. **Backup y restauración:** `Farvertrans-Deca/scripts/backup.mjs` + `restore*.mjs` + `.github/workflows/backup.yml`, y el simulacro `patrimonIA/scripts/restore-drill.mjs`.
16. **Rate limiting:** Postgres (patrimonIA) con la IP de `mobility/src/lib/security/client-ip.ts`.
17. **Dinero:** céntimos enteros (`praetoria-web/src/seguros/lib/dinero.ts`) o `decimal.js` para cálculos de IRPF e IVA con prorrata.

---

## 5. Referencias open source: licencias (verificadas en GitHub el 2026-11-30)

| Proyecto | Licencia | ¿Compatible con un SaaS comercial cerrado? | Obligaciones | Recomendación |
|---|---|---|---|---|
| ERPNext | GPL-3.0 | Sí si solo se ejecuta como servicio (la GPL no obliga en uso por red), pero copiar código al nuestro lo convierte en derivado GPL en cuanto se distribuya | Fuente y GPL si se distribuye | **Solo referencia** (modelo de datos contable o fiscal español). No copiar código |
| Frappe Framework | MIT | Sí | Mantener aviso de copyright | Referencia (Python, otro stack) |
| Akaunting | BSL 1.1 (Additional Use Grant que **prohíbe** usarlo como «Accounting Service» para terceros, el marca blanca y más de 2 usuarios, 1 empresa o 1.000 facturas; pasa a GPLv3 a los 4 años de cada versión) | **No** | — | **Evitar** (ni como base ni copiando código) |
| Dolibarr | GPL-3.0+ | Igual que ERPNext | Igual que ERPNext | **Solo referencia**. Hay un módulo Verifactu para Dolibarr (garacil/verifactu, GPL-3.0) |
| Invoice Ninja v5 | Elastic License 2.0 | **No** como servicio alojado («may not provide the software to third parties as a hosted or managed service») | — | **Evitar** |
| Firefly III | AGPL-3.0 | Solo si publicamos el código de nuestro servicio a sus usuarios (la AGPL obliga también en uso por red) | Fuente completa a los usuarios del servicio | **Evitar** código; mirar la UX como mucho |
| Odoo Community | LGPL-3.0 | Usarlo sin modificar es posible; modificar sus módulos obliga a liberar esos cambios | Fuente de las modificaciones LGPL | **Solo referencia** (l10n_es: modelos AEAT, plan contable) |
| Paperless-ngx | GPL-3.0 | Como servicio separado (contenedor) no se distribuye; no integrarlo en nuestro código | GPL si se distribuye | **Solo referencia** o como herramienta interna aparte. Para OCR, mejor Tesseract o la IA directamente |
| PaddleOCR | Apache-2.0 | Sí | Aviso de licencia y NOTICE; indicar cambios | **Usar como librería** si hace falta OCR local (Python, requiere un servicio aparte) |
| Tesseract | Apache-2.0 | Sí | Igual que PaddleOCR | **Usar como librería o binario** (fallback OCR) |
| tesseract.js | Apache-2.0 | Sí | Igual que PaddleOCR | **Usar como librería** (OCR en navegador o Node para tickets antes de la IA) |
| decimal.js | MIT | Sí | Aviso de copyright | **Usar como librería** para cálculos fiscales |
| josemmo/Facturae-PHP | MIT | Sí | Aviso de copyright | **Referencia** (es PHP): portar la estructura XML Facturae 3.2.x y la firma XAdES a TS si hace falta factura electrónica B2G (FACe) |
| josemmo/Verifactu-PHP | MIT | Sí | Aviso de copyright | **Referencia** principal para VERI\*FACTU (huella encadenada, XML y envío a la AEAT). Portar a TS citando el origen |
| mdiago/VeriFactu (C#) | AGPL-3.0 | No sin liberar el código | AGPL | **Evitar** |
| invopop/gobl.es.verifactu (Go) | AGPL-3.0 | No sin liberar el código | AGPL | **Evitar** |
| squareetlabs/LaravelVerifactu, mybooking-es/verifactu-rb | MIT | Sí | Aviso de copyright | Referencia secundaria |
| EduardoRuizM/verifactu-api-nodejs, Eseperio/verifactu-php, jdgOpenCode/verifactu | **Sin licencia declarada** (todos los derechos reservados) | No | — | **Evitar** copiar código; consultar solo la documentación pública |
| GeiserX/awesome-spain | CC0-1.0 | — | — | Lista útil de software español (AEAT, SII, Facturae…) |

Notas:
- La fuente normativa de VERI\*FACTU y Facturae son las especificaciones oficiales de la AEAT y de facturae.gob.es (XSD/WSDL), que se usan libremente. Las librerías se usan solo para contrastar la implementación.
- La GPL no obliga a liberar código si el software solo se ofrece como SaaS y no se distribuye; aun así, **copiar código GPL o AGPL en nuestro repo** crea un riesgo innecesario (futuras apps de escritorio o móvil, venta del software, auditorías de due diligence). Política recomendada, la misma que DECA (D-003): solo dependencias permisivas (MIT, Apache-2.0, BSD, ISC); MPL-2.0 aceptable como dependencia sin modificar; GPL, AGPL, BSL y ELv2 solo como referencia de lectura.
- Añadir a CI una comprobación de licencias de dependencias (p. ej. `license-checker` con lista de permitidas).

---

## 6. Snippets copiados (`docs/research/reuse-snippets/`)

| Fichero | Qué adaptar |
|---|---|
| `mobility-european-work/src/lib/supabase/{config,server,proxy}.ts` | Áreas, rutas de login, `open` / `openPrefixes`; usar la publishable key si se migra de anon key |
| `mobility-european-work/src/lib/admin/{permissions,principal,session}.ts` | Roles, acciones, secciones del sidebar; quitar `external_collaborator` y `case_assignments` si no aplican; rutas de redirección |
| `mobility-european-work/src/app/admin/actions.ts` | Login y MFA TOTP con Supabase; tabla `memberships` y auditoría |
| `mobility-european-work/scripts/db-rls-check.ts` + `scripts/lib/db.ts` | Sustituir tablas e identidades por las del SaaS (clientes, declaraciones, documentos); mantener transacción, rollback, `as(user, aal)` y comprobaciones de append-only |
| `mobility-european-work/src/lib/documents/upload.ts` | Categorías (factura emitida, factura recibida, ticket, modelo AEAT, certificado), límites, tipos (añadir WEBP, rechazar HEIC o convertirlo) |
| `patrimonIA/app/api/stripe/webhook/route.ts`, `lib/billing/webhookLedger.ts`, `supabase/migrations/20260831120000_stripe_webhook_events.sql` | Eventos que nos importan; `webhookSync` y observabilidad propios; nombres en inglés si el repo lo usa; añadir el límite de cuerpo de 1 MB |
| `patrimonIA/lib/http/securityHeaders.ts` | Añadir orígenes de Stripe.js (ver DECA `lib/security/headers.ts`) y GA tras consentimiento; quitar `cabecerasDossierPublico` o reutilizarla para descargas por token |
| `asesoriafiscalecommerce.es/src/rules/calendar.ts` | Ampliar modelos de autónomo (130/131, 111, 115, 303, 390, 190, 180, 100), estimación directa o módulos, festivos de cada año; mantener el versionado y los tests |

No se ha copiado ningún `.env`, dato real ni secreto. En `calendar.ts` se ha sustituido la marca y el dominio del UID/PRODID de iCal por `EXAMPLE` / `example.invalid`.
