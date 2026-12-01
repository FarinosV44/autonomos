# Estado del proyecto — asesoriafiscaldigital.es

Documento vivo para retomar el trabajo tras una interrupción. Encargo completo en `docs/MASTER-PROMPT.md` (roadmap en fases 0–7).

## Hecho

- **Fase 0 — Investigación**: `docs/COMPETITIVE-ANALYSIS.md`, `docs/REUSE-AND-LICENSE-AUDIT.md`, `docs/research/TAX-PARAMETERS-SOURCES.md`.
- **Motor fiscal** (`packages/tax-engine`, commit 60a8de9): determinista, versionado, `decimal.js`, con fuentes oficiales. IRPF, cuota de autónomos, ingresos netos, modelos 130 y 303.
- **Fase 1 — Plataforma pública** (pendiente de commit a 2026-11-30):
  - Web Next.js: home, calculadoras, calendario fiscal (.ics), precios, servicios, MCP, desarrolladores, seguridad, metodología, textos legales.
  - Registro único de calculadoras compartido por web, API REST v1 (`/api/v1/tools/*`, OpenAPI) y servidor MCP (`/api/mcp`).
  - Autenticación Supabase y área privada inicial (`src/app/app`).
  - Esquema inicial con RLS, almacenamiento privado, auditoría y registro idempotente de webhooks de Stripe (`supabase/migrations/20261130000000_core.sql`).
  - Contacto (`/contacto/`, pie, aviso legal, JSON-LD, OpenAPI): comercial@praetoriatecnologica.es, tel. 960 382 362 (centralita Praetoria Abogados), WhatsApp 687 128 139. Datos en `src/content/site.ts`.
  - SEO técnico: robots, sitemap, manifest PWA, iconos, imagen Open Graph.
  - Pruebas: 57 unitarias (vitest) y 34 end-to-end (Playwright, escritorio + móvil, axe WCAG 2.2 AA) en verde.

## Modelos 111 y 115 y tarifa plana (2026-11-30, rama worktree-agent-a76f802065744c2ea; motor 0.4.0 tras fusionar con los libros)

- Nuevas: `/modelos/modelo-111/` (retenciones de nóminas y profesionales, 15 % / 7 % y demás supuestos del art. 95.1 RIRPF, Ceuta y Melilla), `/modelos/modelo-115/` (19 % sobre el alquiler sin IVA, supuestos sin retención del art. 75.3.g) y `/tarifa-plana-autonomos/` (comprobador del art. 38 ter Ley 20/2007). Parámetros 2025.1.3 / 2026.1.2 (bloque `retenciones` y campos de tarifa plana); calendario sin cambios.
- Pendiente de confirmar en norma publicada: los 80 € (y 160 €) de la tarifa plana para altas de 2026 (la DT 5.ª del RDL 13/2022 fija 2023-2025 y remite a la Ley de Presupuestos desde 2026). La web lo avisa.
- La tarifa plana se compara con la cuota ordinaria de `calculateReta` sin MEI en las dos cifras (el MEI no está bonificado; art. 127 bis.2 LGSS, verificado en el BOE por la revisión independiente). `calculateReta` aplica la tarifa plana de 80 € sin sumar el MEI: simplificación que no se ha tocado.
- Aparcado: `calculateReta` excluye a los autónomos societarios de la tarifa plana (el art. 38 ter.9 los incluye); casillas 01-05 del 115 contrastadas solo con guías; el SMI del segundo periodo (años siguientes) aún no se conoce.

## Modelos 036 y 131 y enlaces entrantes (2026-11-30, rama worktree-agent-a8d39d64b7603b00b; motor 0.5.0)

- `/modelos/modelo-036/` (guía, sin calculadora): quién lo presenta, plazos de alta (antes de empezar), modificación y baja (un mes; seis meses por fallecimiento), tabla de casillas por trámite y qué decides en el alta. **El modelo 037 ya no existe**: lo suprimió la Orden HAC/1526/2024 (BOE 09/01/2025, en vigor desde el 03/02/2025); la simplificación se ofrece dentro del 036. Sin comprobador interactivo: las casillas por página solo están contrastadas con la guía práctica de la AEAT para modificación y baja, y no queremos un asistente que decida qué páginas rellenar con datos a medias.
- `/modelos/modelo-131/` (calculadora, REST y MCP `calculate_model_131`): 2 %, 3 % o 4 % del rendimiento neto de módulos según las unidades de personal asalariado (0 / 0,01 a 1 / más de 1; art. 110.1.b RIRPF y art. 101.11.b LIRPF), 2 % de ventas sin datos-base y de ingresos agrícolas, reducción del 60 % en Ceuta y Melilla, minoración 100/75/50/25 €, retenciones, negativos previos (casilla 11) y tipo de declaración (ingreso / a deducir / negativa). Motor 0.5.0 (calculadora pública nueva), parámetros 2025.1.5 / 2026.1.4 (bloque `modelo131`), calendario sin cambios (el 131 ya estaba en `buildCalendar` con `irpfRegime: "modulos"`; `upcomingDeadlines("131")` lo usa).
- Fuera del 131 (limitaciones declaradas): el rendimiento neto de módulos (casilla 01) se introduce ya calculado; una actividad con datos-base más ventas sin datos-base y agrícolas; casilla 12 (vivienda habitual, DT 18.ª) a cero; temporada solo como importe ya calculado.
- Enlaces entrantes: hub `/modelos/` (tarjetas de 036 y 131, texto con pilares y glosario), `/calendario-fiscal/`, guías de alta y baja, `/calculadora-autonomos/`, modelos 111, 115, 130 y 303, calculadoras de factura y de reserva, pilares de impuestos y gastos (listas «relacionados»), glosario (`regimen-de-modulos`, `epigrafe-iae`). Las FAQ de las herramientas ya admiten enlaces `[ancla](/ruta/)`.
- Pendiente de confirmar (no verificado en fuente oficial; se retiraron de la guía 036 el plazo de «diez días hábiles» para documentación y el cambio del periodo de liquidación, que solo afecta a grandes empresas y Administraciones, art. 10.2.l y 10.4.c RGAT): condiciones de uso del 036 simplificado (anexo 4 de la guía de la AEAT, solo se enlaza); página exacta de las casillas 110/111/151/152 del 036; que el rendimiento neto «a efectos del pago fraccionado» incluya siempre la reducción general de la orden de módulos (las instrucciones de la AEAT hablan de «reducciones establecidas por disposiciones de carácter general»); orden de módulos 2026 citada (HAC/1425/2025) tomada del glosario existente; el tratamiento exacto de las actividades de temporada.
- La Palma (DA 57.ª LIRPF, RDL 13/2025 y RDL 23/2026): el 131 acepta `laPalma` (-60 %, solo 4T 2025 y 3T-4T 2026). ~~Seguimiento pendiente: 130, 111 y 115~~ **hecho** (sección «La Palma en el 130, el 111 y el 115», motor 0.5.1). La minoración del art. 110.3.c es única entre el 130 y el 131 (entrada `minorationUsedInModelo130`).
- Observación para otra unidad: `modelo-130` cita «art. 99.6 LIRPF» y el texto consolidado del BOE numera el deber de pagos fraccionados en el art. 99.7.

## La Palma en el 130, el 111 y el 115 (2026-11-30, motor 0.5.1, parámetros 2025.1.6 / 2026.1.5)

- Qué cubre la DA 57.ª LIRPF (texto del BOE: RDL 23/2026, art. 1, y RDL 13/2025, art. 2): ap. 1, la deducción del art. 68.4.1.º (residentes) y «las referencias [...] a Ceuta y Melilla en dicho artículo, en el artículo 101 de esta ley y en su respectivo desarrollo reglamentario lo son también a la isla de La Palma»; ap. 2, en 2024, 2025 y 2026 solo «para determinar el tipo de retención e ingreso a cuenta [...] satisfechos [...] a partir de la entrada en vigor» del RDL del año y «el tipo del pago fraccionado [...] cuyo plazo de presentación no se hubiera iniciado» en esa fecha. Entradas en vigor: 27/11/2025 (RDL 13/2025, BOE 26/11) y 10/09/2026 (RDL 23/2026, BOE 09/09). La AEAT lo confirma para el 3T y 4T de 2026 (BOLINFORM RDL 23/2026) y en las instrucciones del 130 (casilla 04 al 8 %).
- Modelado: **130** (art. 110.1.a y 110.2 RIRPF: 20 % pasa a 8 %; nuevos campos `ceutaMelilla` y `laPalma`; el 130 no tenía reducción de Ceuta y Melilla), **111** (art. 95.1 RIRPF: 15 %/7 % pasan a 6 %/2,8 % en facturas de profesionales) y **115** (art. 100 RIRPF y art. 101.8 LIRPF: 19 % pasa a 7,6 %). Sin acumulación con Ceuta y Melilla; avisos fuera de la ventana. Parámetro compartido `laPalma` (`fromQuarter` para el 130/131 y `entryInForce` para 111/115), que sustituye a `modelo131.laPalmaFromQuarter`.
- Retenciones: la reducción depende de la **fecha de pago** (no del trimestre). En el trimestre que contiene la fecha (4T 2025, 3T 2026) se indica lo pagado antes (111: `generalPaidBeforeLaPalma`, `newActivityPaidBeforeLaPalma`; 115: `monthsPaidBeforeLaPalma`), que mantiene el tipo normal; por defecto 0 (todo después) con aviso.
- Fuera de alcance, declarado en los avisos: la retención de las nóminas (casilla 03 del 111, art. 82 RIRPF y regularización de la DA) la sigue calculando el programa de nóminas; el 130 con actividades mixtas o agrícolas (limitación previa); el pago fraccionado del art. 110.5 (RDL 43/2026, 2027).
- **Seguimiento para el área privada**: `src/server/account.ts` (`summarize`) calcula el 130 sin ninguna reducción y `ProfileRow` no tiene indicador de Ceuta, Melilla ni La Palma. Para usuarios con derecho a la deducción el 130 y la reserva saldrían sobrestimados. Haría falta un campo de perfil (p. ej. `irpf_deduction_zone`: ninguna / ceuta_melilla / la_palma) con migración; no se ha tocado el esquema.
- No verificado: el tratamiento exacto de la casilla 05 del 130 (restar lo realmente ingresado al 20 %) se deduce de las instrucciones de la AEAT, que no lo detallan para La Palma; la mecánica para el profesional (residente en la isla con la actividad efectivamente realizada allí, art. 58 RIRPF) no se valida en la calculadora, depende de que lo marque el usuario.

## Delimitación del negocio (2026-11-30)

- Dominio definitivo asesoriafiscaldigital.es; reparto con European Commerce Compliance en `docs/BUSINESS-SCOPE.md`; instrucciones permanentes en `CLAUDE.md`.
- Eliminado el servicio de comercio electrónico; derivación contextual con `SisterReferral` (servicios y panel si `intra_eu`).
- Estrategia SEO con DinoRANK en preparación: `docs/SEO-STRATEGY.md`.

## Último estado (2026-11-30 14:40)

- Commit local bd59102 con toda la fase 1 + delimitación + endurecimiento. NO subido: el push a GitHub está bloqueado mientras el repo FarinosV44/autonomos sea público (Hostinger falla porque main solo tiene el motor).
- Siguiente: quick wins SEO restantes (calculadora IVA simple + /modelos/modelo-303/, 390 y 347 antes de enero, factura con IVA e IRPF, alta/baja autónomo, llms.txt) y fase 2 (Stripe en modo prueba).

## Cobros (2026-11-30)

- Código de Stripe hecho (commit 0dc3cdc): Checkout, portal, webhook idempotente, condiciones de contratación, precios con «próximamente». Cobro cerrado hasta BILLING_ENABLED=true.
- Factura PRAETORIA TECNOLÓGICA SL (datos legales a tomar de la cuenta de Stripe).
- Pendiente del usuario: autorizar el conector de Stripe (o ejecutar scripts/stripe-setup.mjs con una clave live), crear el proyecto Supabase (bloqueado por permisos), hacer privado el repo para poder subir a main.

## Quick wins SEO (2026-11-30, integrados en main tras revisión independiente; motor 0.2.1)

- Motor 0.2.0 (parámetros 2025.1.2 / 2026.1.1): `calculateVat`, `calculateInvoice`, `calculateModelo390`, `checkModelo347` (umbral del 347 en parámetros). Disponibles en web, API y MCP.
- `/calculadora-iva/` es ya la calculadora simple (sumar/quitar 21/10/4 %); el simulador trimestral está en `/modelos/modelo-303/`.
- Nuevas: `/modelos/` (hub), `/modelos/modelo-390/`, `/modelos/modelo-347/`, `/calculadora-factura/`, guías `/alta-autonomo/` y `/baja-autonomo/` (servicio «contratación próximamente»). Plazos desde el calendario del motor (revalidación diaria).
- Catálogo único `src/content/catalog.ts` → sitemap, `/llms.txt`, `/llms-full.txt` y Markdown por ruta (solo `<ruta>.md`, sin negociación por Accept).
- `robots.txt` como ruta de texto con Content-Signal (search=yes, ai-input=yes, ai-train=no) para buscadores y bots de IA; staging sigue cerrado.
- MCP server card en `/.well-known/mcp/server-card.json`, enlazada desde `/mcp/` y `/developers/`.
- Datos estructurados: WebApplication, FAQPage, BreadcrumbList, Dataset (tipos de IVA, calendario), Article (guías), CollectionPage (/modelos/).
- Pendiente de decisión del titular: bloquear o no bots solo de entrenamiento (GPTBot, Google-Extended, CCBot, Applebot-Extended); hoy solo reciben la señal ai-train=no.

## Fase 3 — libros fiscales y exportaciones (integrado en main; motor 0.3.0, hoy 0.4.0 tras integrar 111/115/tarifa plana)

- **Qué hay:** `/app/libros/` (libro registro de ingresos y de gastos por ejercicio y trimestre, totales 1T-4T, tablas accesibles, estados vacíos, enlace «Libros fiscales») y descarga CSV en `GET /api/libros/{ingresos|gastos}?year=&quarter=` (UTF-8 con BOM, «;», coma decimal, fechas dd/mm/aaaa, anti-inyección de fórmulas, `Cache-Control: private, no-store`, 401 sin sesión, límite por usuario, 422 si el libro estaría incompleto).
- **Una sola fuente de cifras:** `buildLedger` (`packages/tax-engine/src/modules/ledger.ts`, céntimos por factura) alimenta el libro, el modelo 130 y el 303 del panel (`summarize` en `src/server/account.ts`): coinciden al céntimo. El 303 del panel usa la cuota registrada en cada factura (entrada interna `calculateModelo303FromInvoices`, fuera de la API pública y del MCP; la pública no cambia).
- **Formato:** nombres de columna del diseño de registro de la AEAT (`LSI.xlsx`, hojas EXPEDIDAS_INGRESOS y RECIBIDAS_GASTOS; «Formatos de los Libros Registro de IVA e IRPF», especificaciones 2025-2026, V.18.02.2026, Orden HAC/773/2019).
- **Avisos en lugar de errores:** tipo de IVA no reconocido (p. ej. 5 %) o 0 % con cuota → fuera del 303 con aviso (siguen en libro y 130); filas con importes o fechas fuera de rango → omitidas con aviso (el libro y su CSV no se entregan incompletos); importes > 8 M€ → acotados con aviso; más de 20 000 facturas → aviso (panel) o error 422 (CSV).
- **Límites conocidos:** no es el fichero de importación de la AEAT (exige XLSX con todas las columnas: actividad, clave de operación, calificación, bienes de inversión…); una línea por factura (sin `vat_breakdown`, criterio de caja ni conceptos I01/G01); «tipo de factura» F1/F2/R4 inferido (NIF de la contraparte y rectificativa); 390 sin cambios (el panel no lo alimenta).
- **No verificado:** texto de la Orden HAC/773/2019 en el BOE (solo el documento de la AEAT que la cita); página y descarga con sesión real de Supabase (el e2e solo cubre el rechazo sin sesión; el resto, pruebas unitarias con consultas simuladas); axe sobre `/app/libros/`; build y e2e tras la última revisión (disco).

## Fase 6 — pilares y glosario (2026-11-30, rama worktree-agent-adee38756854c2979, pendiente de integrar)

- Páginas: `/gastos-deducibles-autonomos/`, `/autonomos/impuestos/`, `/glosario/` y 15 entradas `/glosario/[termino]/`.
  Cifras generales tomadas del motor (`getParams`); la disposición adicional 67.ª solo se muestra mientras el motor use
  un porcentaje distinto del base. Texto único sobre IVA de uso mixto en `src/content/vat-mixed-use.ts` (pilar y FAQ del 303).
- Fuentes consultadas en el BOE y la AEAT el 30/11/2026; cada página muestra la fecha de consulta.
- Sin verificar: convalidación del Real Decreto-ley 43/2026 (las páginas dicen "pendiente de convalidación") y deducción
  proporcional de IVA en bienes o servicios de uso mixto (se remite a un asesor; no se afirma práctica administrativa).
- Pendiente: enlaces entrantes desde `/modelos/`, `/alta-autonomo/` y las herramientas; páginas satélite (cómo emitir una
  factura rectificativa, epígrafes por actividad) que hoy solo tienen definición en el glosario.

## En curso

- Revisión independiente de la fase 1 hecha (código: 9 hallazgos; seguridad: 13). Corregidos en la app:
  búsqueda SL acotada (DoS), redirección abierta tras login (`src/lib/safe-next.ts`), 130 con pagos anteriores,
  uso mixto con porcentaje, importes en formato español (`src/lib/es-number.ts`), plazos a final de año y hora de Madrid,
  ejercicio sin parámetros con aviso, abonos/edad sin error 500, filtro owner_id, cuerpo con tope en streaming,
  limitador IPv6 /64 y tamaño acotado, redirección MCP sin Host, consentimiento fijado en servidor, 131 4T al 30 ene,
  textos de la home sin prometer funciones aún no disponibles.
- Hecho: endurecimiento RLS de la migración (43 tests RLS). Segunda revisión de código hecha y sus hallazgos corregidos (reserva en ventana de pago, cuota redondeada una vez, abonos simétricos, versiones 0.1.1 / 2026.11-c3).
- Pendiente: segunda auditoría de seguridad y commit. Repo GitHub PÚBLICO (la cuenta local no es admin): no subir más hasta que el titular lo haga privado.
- Antes: endurecimiento RLS de la migración (personal revocado, facturas confirmadas inmutables, columnas de servidor,
  claves API, enlaces entre clientes, auditoría append-only, consentimiento).

## CSP con nonce, fase 1 (2026-11-30)

- Hecho: política ESTRICTA (`script-src 'self' 'nonce-…' 'strict-dynamic'`, sin `unsafe-inline` en scripts) en `/app/`, `/admin/`, `/acceso/`, `/registro/`, `/recuperar/` y `/precios/`. El resto del sitio (estático, cacheable) conserva la política laxa de `next.config.ts`.
- Piezas: `src/lib/security/csp.ts` (política, nonce y tabla de rutas estrictas), `src/proxy.ts` (nonce por petición, borra CSP/nonce que envíe el cliente, la CSP del proxy sustituye a la de next.config: una sola cabecera), `SiteLink` (los enlaces desde páginas públicas a rutas estrictas son `<a>`, no `next/link`, para que el navegador pida el documento y reciba la política estricta). `style-src` queda con `'unsafe-inline'` SIN nonce (un nonce lo anularía y rompería los estilos en línea). JSON-LD sin cambios.
- Además: `script-src-attr 'none'`, `form-action` a Stripe, `Cross-Origin-Opener-Policy: same-origin`, Permissions-Policy con camera, payment, usb y browsing-topics vacíos.
- Pruebas: unitarias (`tests/unit/csp.test.ts`, incluye el extractor de nonce de Next) y e2e (`tests/e2e/csp.spec.ts`, incluye humo sobre todo el sitemap).
- Fase 2 APARCADA (política estricta en todo el sitio): las 56 rutas estáticas pasarían a render dinámico por petición y se perdería la caché de página (más CPU en Hostinger, peor TTFB). Decidir si compensa antes de abordarla.
- RIESGO: las cachés compartidas (CDN, proxy inverso de Hostinger) NO deben almacenar el HTML de las rutas estrictas: el nonce está en el HTML y se reutilizaría. Hoy esas páginas salen con `Cache-Control: private, no-store`; comprobarlo al poner un CDN delante.
- ALCANCE: la fase 1 solo protege frente a inyección de script en las rutas estrictas; las páginas públicas (laxas, con 'unsafe-inline') siguen siendo el eslabón débil hasta la fase 2. La CSP laxa se fija al compilar (lee SITE_ENV y NEXT_PUBLIC_SUPABASE_URL en el build): cambiar SITE_ENV o la URL de Supabase exige recompilar. La estricta se calcula por petición.
- Endurecimiento tras la revisión: las comprobaciones de ruta del proxy cuentan la ruta en bruto y la decodificada (/%61cceso/), sin mayúsculas y sin barras repetidas (falla cerrado); la 404 global (`src/app/not-found.tsx`) es ESTÁTICA (una API dinámica ahí volvería dinámico todo el sitio, porque Next incluye el not-found raíz en todas las páginas) y las 404 bajo rutas estrictas salen de páginas `[...rest]` dinámicas que llaman a `notFound()` (en `/app`, `/acceso`, `/registro`, `/recuperar`, `/precios` y `/admin`) para recibir el nonce; `RichText` usa `SiteLink`; un test recorre todo el contenido y comprueba que ningún enlace interno apunte a una ruta estricta; `SiteLink` resuelve hrefs absolutos del propio sitio; un test unitario (`tests/unit/strict-links.test.ts`) impide usar `<Link>` hacia rutas estrictas fuera de ellas; `base-uri 'none'` (nada usa `<base>`); eliminada la cabecera x-nonce. Nota: las rutas codificadas hacia páginas estáticas (/%61lta-autonomo/) dan 500 en Next (bucle del router, ocurre también sin nuestros cambios); no sirven HTML (Next lee la CSP de la petición).

## Aparcado (requiere decisión o entorno)

- CSP con nonce en TODO el sitio (fase 2 del endurecimiento; ver «CSP con nonce, fase 1» arriba). Coste: las 56 rutas estáticas pasarían a dinámicas y se perdería la caché; sin XSS detectado, por eso queda aparcada.
- Ajustes del proyecto Supabase no versionados: longitud mínima de contraseña, protección de contraseñas filtradas,
  cambio de contraseña seguro, confirmación de email, URLs de redirección, MFA del personal.
- Cabecera X-Forwarded-For del proxy de Hostinger: confirmar antes de producción.

## En marcha (2026-11-30, tanda 3, ramas aisladas)

- SEO prioridad 1: 111, 115 y tarifa plana — INTEGRADO en main (motor 0.4.0) tras dos revisiones.
- Fase 3: /app/libros/ y exportación CSV — INTEGRADO en main (5fb7f9d) tras dos revisiones independientes.
- Fase 6: pilares de gastos deducibles e impuestos del autónomo y glosario (15 términos) — INTEGRADO en main tras dos revisiones.
- Marca: logotipo F geométrica en verde (f06aba4). Hostinger: falta poner Node 22 en la configuración de compilación.

## Siguiente

- Fase 2 — Plataforma SaaS (suscripciones Stripe en modo prueba, onboarding, área privada completa).
- Fase 3 — Gestión documental (digitalización de facturas).
- Fases 4–7 según el roadmap del encargo.

## Notas de entorno

- El puerto 3100 lo usa otra aplicación del usuario: no tocarlo. Esta app usa el 3217 (`E2E_PORT`).
- Sin servicios de pago ni despliegues sin autorización expresa.

## Acabado visual de la landing, cabecera y formularios (2026-11-30, rama worktree-agent-a85cf3f94619dc7e3)

- Landing: hero con fotografía (Unsplash) y fichas con datos del motor y del calendario, franja de confianza, «¿Cuál es tu situación?» (`src/content/situations.ts`), funciones explicadas (qué hace, para quién, ejemplo), pymes, precio asequible desde `PLANS`, «Próximamente» honesto, FAQ y llamada final. Título «Asesoría fiscal online para autónomos y pymes».
- Cabecera: barra de contacto solo en escritorio y desplegable «Más» (lg+). El menú móvil no cambia (cuatro entradas). Enlaces a /acceso/, /registro/, /precios/ y /app/ con `<a>` simple (`src/components/ui/Anchor.tsx`).
- Formularios: `src/components/ui/Form.tsx` (etiqueta, ayuda, error en línea con aria-describedby/aria-invalid, carga y éxito); acceso, registro y recuperar con `AuthShell`; contacto con redactor de mensaje (correo o WhatsApp, sin envío por servidor); calculadoras con campos y tarjeta de formulario nuevos (lógica intacta).
- Imágenes y licencias en `docs/ASSETS.md` (3 fotos, 126 KB en total).

## Ola de funciones de la competencia, sin IA (2026-12-01, rama worktree-agent-ad378c2d46fa0a05c, motor 0.6.1; sin integrar)

- Detalle por función en `docs/COMPETITIVE-FEATURES.md` §7 («Estado de implementación»). Hecho: F1 panel «Tu dinero frente a Hacienda», F3 «¿Por qué esta cifra?», F9 importador CSV, guardar simulaciones, informes (pantalla imprimible y CSV), alertas en la app y en .ics (VALARM) y F10 ligera (lista pública de alta, baja y cambios).
- Motor 0.6.1: 0.6.0 añade lo siguiente sin cambiar ninguna regla existente; **0.6.1 corrige un error previo**: `calculateTaxReserve.safeToSpend` sumaba las retenciones (salía neto − devengado + 2·retenciones) y ahora es neto − retenciones − 130 ya adelantados − IRPF por apartar (test en `tests/unit/tax-engine-panel.test.ts`). Funciones: `calculateMoneySplit`, `calculateRetaRegularization`, `retaMonthlyFee`, `retaBaseRange`, `explainStep`/`explainResult` (qué es, fórmula, cifras y precepto de cada paso del desglose) y `toIcs` con avisos opcionales. `CALENDAR_VERSION` sin cambios.
- Migración nueva **sin aplicar** (no hay proyecto Supabase): `supabase/migrations/20261201000100_panel_alertas_simulaciones.sql` (renombrada para no chocar con la de /admin: `profiles.reta_base_monthly`, tabla `deadline_alerts` con RLS por titular, función `save_deadline_alerts` SECURITY INVOKER porque un upsert directo exigiría UPDATE sobre columnas no concedidas, topes de 30 alertas y 100 simulaciones por usuario, y se revoca INSERT/UPDATE de `simulations` a authenticated: el alta va por la acción de servidor con service_role tras recalcular con el motor). `simulations` ya existía en la migración core. Pruebas con PGlite en `tests/unit/rls-alerts.test.ts`.
- Rutas nuevas: `/app/importar/`, `/app/informes/`, `/app/simulaciones/`, `/app/alertas/`, `GET /api/informes/resumen`, `GET /api/calendario/avisos.ics` y la guía pública `/alta-baja-cambios-autonomo/`. El menú público no cambia.
- Plantillas del importador: solo el formato de los libros de la AEAT (el que exportamos) está contrastado. Quipu indica en su web que sigue el formato AEAT; Holded, Cuéntica y Billin usan nombres de columna habituales **no verificados con una exportación real** (la propia pantalla lo avisa y deja corregir el mapeo). Pendiente: conseguir exportaciones reales (cuentas de prueba) y añadir XLSX.
- Decisiones: el «dinero estimado» sale de las facturas confirmadas (supone todo cobrado y pagado; no hay conexión bancaria); el 130 del trimestre es parte del IRPF a apartar; la cuota de autónomos se muestra aparte y no se resta del IRPF. El aviso de regularización compara la base elegida (campo en Ajustes) con la horquilla del tramo del rendimiento proyectado (art. 308 LGSS; las horquillas de tramos contiguos se solapan).
- Límites de plan (`src/server/billing/features.ts`): informes y avisos Pro; panel, «¿Por qué esta cifra?» e importador Digital; simulaciones gratis. **Solo se aplican con `BILLING_ENABLED=true` (PRICING_APPROVED)**; con los cobros cerrados todo está abierto. Se comprueban en páginas, acciones de servidor y APIs.
- Regularización del RETA: los meses se cuentan desde el inicio de la actividad si es de este año (`activity_start_date`, nuevo campo en Ajustes) y no se calcula con la tarifa plana vigente (`flat_rate_until`); la cuota mostrada con tarifa plana es la fija. Sigue sin ajustarse por fecha de inicio la proyección de la reserva fiscal (comportamiento previo).
- PWA instalable: `public/sw.js` (precachea solo `/offline/` y sus estáticos, sin credenciales; navegación red primero con `/offline/` de respaldo; nunca guarda ni sirve desde caché /app, /api, /admin, /acceso, /registro, /recuperar, /auth ni /precios), página estática `/offline/`, registro desde un componente empaquetado (`PwaRegister`, sin script en línea; la CSP estricta con nonce lo permite, comprobado en e2e sobre /acceso/), botón «Instalar app» (beforeinstallprompt; instrucciones «Compartir → Añadir a pantalla de inicio» en iOS) en el pie y en la barra de /app, apple-touch-icon y metadatos de iOS, `id`, categorías y atajos en el manifiesto. Sin capturas de pantalla en el manifiesto (no hay imágenes). Menú de cabecera sin cambios.
- No verificado: la web y los formularios con una sesión real de Supabase (el e2e solo cubre el rechazo sin sesión; el resto son pruebas unitarias, de render y con clientes simulados); contenido de las explicaciones revisado por un profesional; las páginas privadas con axe.

## Backoffice interno /admin (2026-11-30, rama worktree-agent-aa75e1da49fe86996)

- Hecho: panel de solo lectura al estilo de DECA profesional (menú lateral por grupos, buscador, KPI, tablas con filtros, CSV, ficha de usuario). Secciones: Resumen, Usuarios, Suscripciones y cobros, Contenido y SEO, Estado del sistema, Auditoría. Detalle, seguridad y alta de admins en `docs/ADMIN.md`.
- Acceso: fila activa en `public.staff` con `role = 'admin'` (se reutiliza la tabla existente) + `ADMIN_EMAILS` opcional + MFA `aal2`. Todo lo demás da la misma 404 (sin redirección a /acceso/). Sin Supabase, falla cerrado.
- Migración nueva (NO aplicada, no hay proyecto Supabase): `20261201000000_admin_backoffice.sql` (`admin_audit_log` solo inserción y cuatro funciones de lectura solo para `service_role`).
- Pruebas nuevas: `admin-access`, `admin-rls`, `admin-helpers` (vitest) y `admin.spec.ts` (e2e). El proxy ya no redirige a /acceso/ en /admin.
- MFA TOTP hecho en la misma rama: `/acceso/mfa/` (desafío tras el login si hay factor y la sesión es aal1; destino validado con `safeNext`) y `/app/ajustes/seguridad/` (activar con QR SVG en data URL + clave manual, desactivar con código). Lógica en `src/lib/mfa.ts`. `img-src` ya permitía `data:`, CSP sin cambios. Sin verificar con Supabase real (flujo probado con GoTrue simulado en el navegador; MFA TOTP debe estar habilitado en el proyecto).

## Correcciones de la auditoría de seguridad del backoffice y MFA (2026-11-30)

- MFA de clientes aplicado en el SERVIDOR: proxy (/app), layout, acciones, API de libros y RLS restrictiva en la migración `20261201000300` (aal2 si hay factor verificado). El aal sale de `getClaims()`.
- /admin: factor previo al rol (alta de admin: primero 2FA, luego rol), TOTP ≤ 12 h, 404 idéntica para el anónimo (reescritura del proxy), /admin fuera de robots, CSV solo con Sec-Fetch-Site same-origin/none, `ADMIN_REQUIRE_MFA=false` solo con Supabase local y NODE_ENV=development.
- Contraseña de emergencia del backoffice (`ADMIN_BACKUP_PASSWORD`, ≥ 16 car.; `ADMIN_BACKUP_HMAC_KEY`): ver docs/ADMIN.md. Límite 5/15 min en BD, cookie firmada, auditada.
- Residuo documentado: la 404 de un usuario con sesión no admin conserva nombres de segmento en el flujo RSC; `?q=` del listado puede quedar en logs del proxy.

## Acceso con Google y pantallas de acceso al estilo DECA (2026-12-01, rama worktree-agent-a683fc4ee16d1a5a0; sin integrar)

- «Continuar con Google» (Supabase OAuth + PKCE) en /acceso/ y /registro/, con separador «o con tu correo». **Oculto salvo `NEXT_PUBLIC_AUTH_GOOGLE_ENABLED=true`** (se lee en servidor en cada petición). Configuración exacta de Google Cloud, Supabase y URLs en `docs/AUTH-GOOGLE.md`.
- `/auth/callback/` reescrito (`src/lib/auth/callback.ts` + `route.ts`): dinámico y `no-store`, canje del código, `next` con `safeNext`, desafío MFA si hay TOTP verificado y sesión aal1, cuenta nueva → `/app/bienvenida/`, errores → `/acceso/?error=google|google_cancelado|enlace` con mensaje en español (solo códigos conocidos). Sirve también a los enlaces de correo.
- Registro: casilla única de aceptación (condiciones de contratación, aviso legal y política de privacidad) y aviso RGPD de primera capa (`DataProtectionNotice`, también junto al botón de Google en /acceso/), pantalla «Revisa tu correo» (`VerifyEmailScreen`). **Aceptación con Google**: el alta nace sin `privacy_accepted_at`; el layout de /app redirige a `/aceptar-condiciones/` (CSP estricta) hasta que se registre con la RPC `accept_privacy_policy` (migración `20261201000500`); sin cookie ni clave de servicio en el callback. Un trigger borra la aceptación si el correo se confirma y el metadato del alta ya no la lleva (vinculación de identidad). El callback solo desvía a la bienvenida desde `/app/` o `/app/bienvenida/` y distingue «cancelado» (access_denied sin error_code).
- **CSP del flujo OAuth sin cambios; único cambio en `csp.ts`: `/aceptar-condiciones` pasa a la lista de rutas con política ESTRICTA (más restrictivo, nada se relaja)** (la redirección a Google/Supabase es una navegación del navegador, no un formulario ni un `fetch`); lo fija una prueba unitaria y el e2e comprueba que no hay violaciones.
- Pruebas: `auth-callback` y `auth-google` (vitest), `auth-google.spec.ts` (e2e; el bloque de pantallas exige `E2E_AUTH_SERVERS=1` y compilación con Supabase configurado).
- No verificado: el flujo completo con un proyecto Supabase y un cliente de Google reales (el e2e simula GoTrue y comprueba los parámetros de /authorize); que Supabase acepte `redirectTo` con `?next=` con las URL de la lista (documentadas con y sin `/**`); revisión jurídica del texto de la casilla y del aviso (responsable = marca mientras no haya razón social).

## Decisiones 2027 (F4) y renta del autónomo (F11-lite) (2026-12-01, rama worktree-agent-af8c52834f19d5082; sin integrar; motor 0.7.0)

- Motor: `modules/decisiones.ts` (`calculateDecisions2027`, `RDL_43_2026` con cifras y fechas, `DECISIONS_VERSION`), `modules/renta.ts` (`calculateRentaAutonomo`), `hardToJustifyExpenses` compartido con `autonomo.ts`, fuente `RDL_43_2026`, textos de «¿Por qué esta cifra?» (`DEC.*`, `RENTA.*` y los pasos del IRPF). ENGINE_VERSION 0.6.1 → 0.7.1; calendario y parámetros sin cambios. Registradas en `CALCULATORS` (REST y MCP por el patrón existente).
- Web: `/decisiones-autonomo-2027/` (pública, en catálogo, sitemap, llms.txt, llms-full y `.md`), `/renta-autonomo/` (guía en `GUIDES`), `/app/renta/` y `/app/decisiones/` (`requireSessionUser`, plan Digital y Pro con `PRICING_APPROVED`, prefill en `src/server/prefill.ts`). Enlaces desde pie, hub de calculadoras, guías de gastos e impuestos y /app/impuestos/. Menú público y NAV de /app sin cambios. `pricing.ts`: una línea nueva en Digital y otra en Pro (ya disponibles).
- Sin migraciones.
- Pruebas: valores calculados a mano en `tests/unit/tax-engine-decisiones.test.ts` y `prefill-renta-decisiones.test.ts`; e2e en `tests/e2e/decisiones-renta.spec.ts` (REST = MCP, Markdown, axe).
- **No verificado:** convalidación del RDL; los últimos 17.666 caracteres de la página del BOE; páginas /app con sesión real de Supabase (solo pruebas unitarias del prefill y e2e de redirección); axe sobre /app/renta/ y /app/decisiones/; revisión profesional de las recomendaciones.
- Seguimiento: añadir `/app/renta/` y `/app/decisiones/` al NAV del layout (no se tocó para no chocar con /app/asistente); parámetros de 2027 cuando se publiquen.

### Revisión independiente de F4 y F11-lite (2026-12-01, motor 0.7.1, parámetros 2025.1.7 / 2026.1.6, DECISIONS_VERSION 2026.12-d2)

- **Ejercicio de referencia de los pagos fraccionados de 2027 = 2025.** Los arts. 101.11.a LIRPF, 109.2 y 110.5 RIRPF (leídos en el BOE) usan «el último período impositivo cuyo plazo de presentación de declaración hubiera finalizado con anterioridad al inicio del plazo de presentación del primer pago fraccionado del año» (abril de 2027): 2025. El asistente calcula la exención y el método de cuota con 2025 (parámetros de 2025, 5 %/2.000 €), acepta las cifras de 2025 (`referenceRevenue2025`, `referenceExpenses2025`) y, si no las hay, usa las de 2026 como aproximación y lo avisa. Sin actividad en 2025: 19 % sin exención por cuota diferencial ni método de cuota. El IVA anual y los límites de módulos usan 2026 (año anterior) elevado al año.
- Base del 130 con difícil justificación (como `includeHardToJustify`); comparación módulos/directa con proyección simplificada propia; SL de 2027 con 5 %/2.000 € (`hardToJustifyRate`/`hardToJustifyCap` opcionales en autónomo y autónomo-SL); IVA exento no aplicable; plazos con `basis` (rdl, calendario, pendiente) y 30/01/2028 trasladado al 31.
- Renta: planes de pensiones separados (individual, planes de empleo de autónomos +4.250 €, contribuciones empresariales +8.500 €, máximo conjunto 8.500 €, art. 52.1.b LIRPF; parámetros nuevos) con aviso del arrastre de cinco años (art. 52.2); aviso y resultado alternativo de la DA 67.ª (RDL pendiente) solo en 2026; /app/renta/ no sirve en módulos.
- Citas verificadas en el BOE: art. 30.2.1.ª solo excluye mutualidades (la cuota del RETA es gasto por la regla general y el manual de Renta); art. 52.1 y 52.2. **No verificado:** art. 96.2 y 96.3 (umbral de 1.000 €): la página consolidada del BOE se corta en el art. 61; se cita según la indicación del revisor.
- Nota: no se pudo ejecutar `next build` ni playwright en esta revisión por falta de disco; tsc y vitest, en verde.

## Rediseño del área privada /app (2026-12-01, rama worktree-agent-a8ee88afd27ae94f9)

- **Queja del titular:** «todo se desborda, textos pobres, selector sin nivel premium». Referencia: DECA profesional (solo lectura), con los tokens de esta marca.
- **Kit nuevo** en `src/components/app/ui` (importable desde `@/components/app/ui`): `PremiumSelect` (combobox WAI-ARIA, lista flotante en portal, teclado completo, buscador en listas largas, valor en input oculto: sirve en formularios GET y Server Actions; `submitOnChange`), `FilterBar` + `SearchField` + chips, `DataTable` (cabecera fija, región enfocable, tarjetas en móvil, vacío/carga), `PageHeader`, `Card`, `StatCard/StatGrid`, `Pill`, `Alert`, `EmptyState`, `Skeleton`, `RouteTabs`, `AppIcon`, `AppLink` (next/link entre pantallas de /app, SiteLink hacia el resto), `formatMoney` (miles siempre: «5.560,80 €»).
- **Menú:** una sola fuente, `src/components/app/nav-config.ts` (`APP_NAV`). Para añadir «Asistente» o «Renta» basta una línea (hay un comentario con el ejemplo). Resumen, Ingresos y gastos (Importar como pestaña), Impuestos, Libros e informes (Informes y Simulaciones como pestañas), Avisos, Ajustes. «IA e integraciones» ya no sale en el menú (la ruta sigue; se llega desde Ajustes). Barra lateral fija con estado activo, menú móvil con Esc y foco, enlace «Saltar al contenido», `loading.tsx` con esqueleto.
- **Resumen:** un solo bloque «Qué te falta para cerrar el trimestre» (`CloseQuarterBlock`, `closeQuarterItems`) + el panel de dinero; quitados el grid repetido de 4 cifras y la lista duplicada de pendientes (el beneficio del año pasa a la tarjeta del gráfico, que ahora tiene tabla alternativa para lectores de pantalla).
- **Impuestos:** fuera los 6 pasos fijos inventados («Simulación … Justificante recibido»); se explica que son simulaciones.
- **Ingresos y gastos:** `?filtro=revisar` (y `deducible`, `no-deducible`, `?tipo=ingreso|gasto`, `?q=`) filtra de verdad (`src/lib/invoice-filter.ts`, con pruebas) y muestra chips; el formulario va en un desplegable (`?nueva=1#nueva-factura` lo abre).
- **Cifras:** el área privada usa separador de miles siempre; `ResultDetails`/`WhyFigure` aceptan `grouped` (por defecto como antes: las calculadoras públicas no cambian). En tablas, cifras proporcionales alineadas a la derecha: la variante tabular de Schibsted Grotesk separa demasiado la coma (ver `.cifra-tab` en globals.css).
- **Pruebas:** `tests/unit/app-ui-kit.test.ts` (13). Conducción real en navegador con Supabase simulado (script fuera del repo): teclado del selector, filtro, menú móvil, axe WCAG 2.2 AA en las 13 pantallas a 1440 y 390 px.
- **No verificado / pendiente:** flujo con sesión real de Supabase (solo simulada); acciones de servidor (guardar factura, importar, avisos, ajustes) no se han ejecutado contra un backend; el desplegable de movimientos se abre solo con `?nueva=1` o sin facturas; ResultDetails (compartido con la web pública) conserva su aspecto anterior salvo `grouped`.

## Mapa de keywords y guías satélite (2026-12-01, rama worktree-agent-a05880685afc3dd99; sin integrar)

- Mapa keyword → URL con datos de DinoRANK del 01/12/2026 en `docs/SEO-KEYWORD-MAP.md` (29 clusters, intención, SERP, prioridad, estado y decisiones de canibalización).
- Guías nuevas (`src/content/guides-seo.ts`, cifras del motor y plazos de su calendario): `/autonomos/irpf/`, `/autonomos/declaracion-trimestral/`, `/autonomos/base-de-cotizacion/`, `/autonomos/autonomo-societario/`, `/autonomos/pasar-a-sociedad-limitada/`, `/factura-electronica-obligatoria/` y `/gestoria-autonomos/`. Índice nuevo `/autonomos/` (grupos en `AUTONOMOS_HUB_GROUPS`, `src/content/catalog.ts`), enlazado desde el pie; las guías de `/autonomos/*` tienen ese índice en las migas.
- Reforzado: modelo 390 (pasos de presentación y FAQ), home (la keyword «asesoría fiscal online para autónomos y pymes» entra en el H1 sin cambiar el aspecto), título de la prescripción de deudas, enlaces internos desde el pilar de impuestos, alta, cuota y autónomo o SL.
- Técnico: sitemap, `llms.txt`, `llms-full.txt` y Markdown salen del catálogo, así que incluyen todo lo nuevo; `/autonomos.md` lista las guías. Prueba de páginas huérfanas (toda guía está en `/autonomos/` y cada guía nueva recibe un enlace de otra). Ningún enlace a `/precios/` (ruta estricta) desde el contenido.
- Pruebas: `tests/unit/seo-keyword-map.test.ts` y `tests/e2e/seo-guides.spec.ts`; inventario de guías actualizado en `hubs.test.ts` y H1 de la home en `public.spec.ts`.
- Fuentes contrastadas el 01/12/2026: BOE del RDL 43/2026 (DF 1.ª, VeriFactu ligado al plazo b de la DF 4.ª del RD 238/2026) y del RD 238/2026 (12 y 24 meses desde la orden ministerial; más de 8 millones), nota de la AEAT («antes del 6 de octubre de 2028») y procedimiento G412 del modelo 390. **No verificado contra el BOE en esta sesión** (texto de memoria normativa consolidada): presunciones de control efectivo del art. 305.2.b LGSS, fechas de efecto de los cambios de base, retención del 35/19 % del administrador y recargos del art. 27 LGT.
- Revisión independiente (code-reviewer) aplicada: fechas de factura electrónica con la Orden HAC/1028/2026 (en vigor el 06/10/2026 según la AEAT, contrastado: 06/10/2027 más de 8 M€ y 06/10/2028 resto), Ley 25/2013 no obliga a personas físicas, precios de mercado alineados con COMPETITIVE-FEATURES §3, aviso de precios propuestos, multa del art. 198 LGT si la declaración tardía sale a cero, art. 27 LGT contrastado en el BOE. **Limitación del motor detectada**: `compareAutonomoVsSl` calcula la cuota del administrador solo con el sueldo, sin los dividendos que el art. 308 LGSS computa a socios con participación significativa; la guía lo advierte. Corregirlo exige una unidad propia con subida de ENGINE_VERSION.
- Pendiente (P2 del mapa): `/autonomos/alta-iae/`, `/autonomos/pluriactividad/`, `/declaracion-renta-autonomos/` (antes de marzo), glosario «factura proforma». Herramientas con cifras escritas a mano que conviene pasar al motor: textos de `/cuota-autonomos/` (31,4/31,5 %, 653,59 €) y de `/autonomo-o-sociedad-limitada/` (17–22 %).

## Asistente fiscal F8 (2026-12-01, rama worktree-agent-a66c7a021eae1d05b; sin integrar)

- `/app/asistente/` con Claude (`claude-opus-5-5`, esfuerzo `low`/`medium` fijado por conversación, max_tokens 16.000, respaldo en servidor, caché de prompts con prefijo congelado). Detalle, coste por mensaje y flujo de datos en `docs/ASSISTANT.md`.
- Correcciones de la revisión de seguridad: el cupo no se devuelve si ya hubo gasto o cancelación (se registra el consumo parcial y lo recibido se guarda como truncado); ocultación de datos ampliada (+34/0034, separadores, DNI/NIE con espacio, CIF en minúsculas, IBAN y CCC con cualquier agrupación); herramientas solo del contenido devuelto tras un respaldo; política de privacidad y aviso del asistente exigidos en servidor; encendido solo con `ASSISTANT_ENABLED=true`; límite atómico de 3 expedientes al día por cliente (migración `20261201000700_cases_daily_limit.sql`, NO aplicada) y alta con `open_client_case`.
- Herramientas en servidor: `calcular` (registro del motor, entrada validada con zod), `buscar_contenido` (nuestras páginas), `mis_datos` (agregados de `summarize()` del usuario de la sesión), `calendario` y `hablar_con_asesor` (abre `cases`).
- Migración `20261201000600_assistant.sql` (NO aplicada): conversaciones y mensajes (el titular lee y borra; altas con service_role), `assistant_usage` sin contenido, cupo mensual atómico en `usage_counters` y política MFA restrictiva.
- Precios: «Asistente fiscal con fuentes» pasa de `upcoming` a `features` (Digital) y el plan Gratis incluye «Asistente fiscal con fuentes (10 preguntas al mes)»; la portada deja solo «Lectura automática de facturas» como próximamente. Función `asistente` desde el plan gratuito con su cupo (10/mes con cobros; 30/mes por defecto sin cobros).
- **Pendiente del titular:** `npm install` en el repo principal (`@anthropic-ai/sdk` ^1.15.0 añadido a package.json), `ANTHROPIC_API_KEY` y `ASSISTANT_ENABLED=true` en el entorno, aplicar las migraciones 000600 y 000700, añadir Anthropic (encargado y transferencia a EE. UU.) a la política de privacidad, y decidir quién atiende los expedientes del asistente (el backoffice aún no los lista).
- Sin verificar: llamadas reales al API (todo probado con cliente simulado).

## Tu año fiscal, Modo trimestre, Consultas del backoffice y dividendos en el RETA (2026-12-01, rama worktree-agent-af78ee18a3e6a25e2; sin integrar; motor 0.8.0)

- **Motor 0.8.0** (`packages/tax-engine`):
  - `obligationsForProfile` (`modules/obligations.ts`): qué modelos tocan (303/390, 130 o 131, 111/190, 115/180, 347, 349, 100, 200/202), con el porqué, la regla con artículo, las fuentes y los plazos del calendario del motor (`periodDeadlines`, nuevo en `calendar.ts`); retención en factura (7 % en el ejercicio de inicio y los dos siguientes, 15 % después, solo actividad profesional que factura a empresas) y base de RETA sugerida con `computeReta`. Pruebas: `tests/unit/tax-engine-obligations.test.ts` (fechas e importes hechos a mano).
  - **`compareAutonomoVsSl` suma los dividendos a la base del RETA del administrador** (art. 308.1.c regla 1.ª LGSS: «la totalidad de los rendimientos íntegros, dinerarios o en especie, derivados de la participación en los fondos propios», con control efectivo del art. 305.2.b). Interruptor `includeDividendsInRetaBase` (por defecto `true`; al desactivarlo avisa en `warnings` y en las hipótesis). El beneficio retenido no computa hasta repartirse. Nuevo campo `retaComputableIncome`. Guías (`guides-seo.ts`) y ficha de la calculadora (`tools.ts`) actualizadas. Pruebas: `tests/unit/sl-reta-dividends.test.ts` (49.665 € computables → tramo 3.620-4.050 → 504,41 €/mes; solo sueldo → 315 €/mes).
  - Verificación jurídica: texto del art. 308 en cuestioneslaborales.es (lectura del BOE consolidado); la lectura es la de la regla 1.ª citada. No verificado con la Seguridad Social ni con consulta vinculante: el equipo fiscal debe confirmar el caso de participación menor del 33 % (25 % si administrador), que el motor no distingue (se asume socio único con control).
  - `ENGINE_VERSION` 0.7.1 → 0.8.0 (los tests que fijan la versión se han actualizado).
- **Tu año fiscal** (`/app/bienvenida/` y `/app/ano-fiscal/`, editable en Ajustes): `ProfileForm` ampliado (fecha de alta, epígrafe IAE con buscador, factura a empresas, más del 70 % con retención, régimen de IVA, estimación, comunidad, empleados, local, UE, rendimiento mensual previsto, tarifa plana). `src/content/iae-epigrafes.ts`: lista orientativa con fuentes (sección 2.ª contrastada con el BOE; sección 1.ª pendiente de contraste epígrafe a epígrafe). `saveProfile` deriva `irpf_regime` de método de estimación + «más del 70 %». Mapeo perfil→motor en `src/lib/year-plan.ts`. Migración `20261201000900_year_profile.sql` (`bills_companies`, `estimation_mode`, `expected_net_monthly`; GRANT por columna; las políticas RLS de titular y `mfa_required` de `profiles` ya las cubren).
- **Modo trimestre** (`/app/trimestre/`, dentro de «Impuestos» por `also` en `nav-config.ts`): lista calculada con los datos (gastos por revisar, borradores, emitidas sin cobrar, huecos de numeración con `src/lib/quarter-close.ts`, libros cuadrados, modelos del trimestre con importe del panel y plazo del motor) y «Ya lo he presentado»: guarda en `tax_filings` (estado `filed`, `receipt_csv`, fecha, justificante opcional en el bucket privado `documents`, ≤ 900 KB por el límite de 1 MB de las server actions). El estado `filed` solo lo fija el servidor (service_role tras sesión + MFA + comprobar que el modelo toca). No presenta nada ante la AEAT. Migración `20261201001100_tax_filings_131.sql` (admite el 131 en `tax_filings`). Pruebas: `quarter-close.test.ts`, `quarter-filing-action.test.ts`, bloque de `tax_filings` en `admin-cases-rls.test.ts`.
- **Consultas en /admin** (`/admin/consultas/`): listado, ficha y respuesta; ver `docs/ADMIN.md`. Migración `20261201001000_admin_cases.sql`. Correo NO implementado («pendiente de enviar por correo»).
- **Para integrar**: aplicar en orden `20261201000900`, `20261201001000` y `20261201001100`. Si el agente de «fichas de presentación» toca `tax_filings` o su restricción de modelos, reconciliar con `20261201001100` y con el formato de `period` (`1T`…`4T`) que usa el Modo trimestre.
- **Pendiente**: envío de correo de las respuestas; subida del justificante por encima de 900 KB (exige subir `bodySizeLimit` de server actions y `proxyClientMaxBodySize`); 347 solo se marca «depende» (se comprobará con el libro a fin de año); sin e2e con sesión real (no hay Supabase local).

### Correcciones de la revisión independiente (2026-12-01, misma rama; motor sigue en 0.8.0, se reconcilia a 0.9.0 al integrar)

- `obligationsForProfile`: retención en factura solo para personas físicas y con redacción condicional si no hay epígrafe (`activityKind` ahora opcional); exoneración del 130 solo en actividad profesional, con cita del art. 109.2 RIRPF (en el motor y en `saveProfile`, que avisa en vez de descartar la casilla); 390 separado del 303 (en módulos «depende»); 202 «depende»; 349 «depende» (solo trimestres con operaciones); exento/recargo con servicios de la UE: 303 «depende» con aviso de autoliquidación (art. 84 LIVA); sociedad: 111 «depende» por el sueldo del administrador; aviso de «falta la fecha de alta» corregido.
- `relevantDeadlines` respeta `vat_regime` (303/390 solo en general o criterio de caja); los selects de `avisos.ics` y alertas incluyen `vat_regime`.
- Modo trimestre: solo se marca un trimestre ya terminado y con fecha posterior a su cierre; la subida del justificante solo retira lo que subió esa petición y, si choca el unique (`owner_id`, `sha256`), reutiliza el documento existente; no se estima el 303 con criterio de caja ni en módulos (se explica); «libros cuadrados» compara el libro con la suma independiente de las facturas emitidas (base, IVA, retenciones).
- Migración 000900: backfill (módulos → `estimation_mode`; `exento_130` → `bills_companies`) sin tocar `irpf_regime`. Migración 001000: `admin_reply_case` escribe la auditoría en la misma transacción (nuevo parámetro `p_admin_email`).
- `DECISIONS_VERSION` 2026.12-d3; el prefill de «renta» ya no trata la directa normal como simplificada.

## Google Tag Manager con consentimiento de cookies (2026-12-01, rama worktree-agent-a3f4ea1f1343ea4f0; sin integrar)

- **Qué hay**: contenedor GTM-TWMZ6G7B en las páginas públicas, SOLO tras consentimiento (LSSI art. 22.2, RGPD, guía AEPD 2023). Aviso de primera capa, montado antes del contenido (primero en el Tabulador, sin robar el foco al cargar) («Aceptar» y «Rechazar» idénticos, «Configurar», enlace a `/legal/cookies/`), panel con categorías (necesarias siempre activas; analítica y publicidad apagadas) y enlace «Configurar cookies» en el pie y en la política de cookies. Elección en la cookie propia `afd_consent` (versión + fecha, 12 meses; subir `CONSENT_VERSION` obliga a preguntar de nuevo).
- **Consent Mode v2 (básico)**: `src/lib/consent/google.ts` define `dataLayer`/`gtag` y encola el `default` denegado (con `wait_for_update: 500`) ANTES de cargar nada; `gtm.js` solo se pide si el visitante concede analítica o publicidad. Rechazar = ninguna petición a Google. Al retirar el consentimiento se actualiza a denegado y se borran las cookies de Google de esa categoría. Sin scripts en línea (todo sale del bundle: con CSP estricta lo permite `'strict-dynamic'`).
- **Sin `<noscript><iframe>` de GTM**: cargaría sin consentimiento y obligaría a `frame-src`. No se añade; sin JavaScript tampoco hay aviso ni analítica, lo que es lo correcto.
- **Alcance (decisión)**: NO se carga GTM ni se muestra el aviso en `/app/**`, `/admin/**`, `/acceso`, `/registro`, `/recuperar`, `/aceptar-condiciones` ni `/auth` (datos financieros y flujos de autenticación: sus URL e identificadores no deben llegar a terceros; sin analítica no hay nada que consentir). Lo decide `isAnalyticsExcludedPath` (`src/lib/security/csp.ts`, mismas variantes codificadas que las rutas estrictas) y se aplica en el cliente y en la CSP: esas rutas no abren ningún origen de Google. `/precios/` es estricta pero pública: sí lleva GTM.
- **CSP**: `buildCsp({ analytics })` añade `https://www.googletagmanager.com` a `script-src` (inocuo con `strict-dynamic`), `connect-src` (google-analytics.com, *.google-analytics.com, *.analytics.google.com, googletagmanager.com) e `img-src` (googletagmanager.com, *.google-analytics.com). La laxa de `next.config.ts` lo lleva siempre; la estricta del proxy, salvo en rutas excluidas. Etiquetas personalizadas en línea del contenedor (HTML personalizado) quedarían bloqueadas en `/precios/`: configurar el contenedor con plantillas, no con HTML en línea.
- **Pendiente del titular**: completar `/legal/cookies/` con las cookies exactas según las etiquetas que se configuren en GTM (hay un TODO en el código) y revisar con asesoría jurídica (proveedor, transferencia internacional). Cualquier etiqueta nueva que cambie los fines exige subir `CONSENT_VERSION`. El texto de la política sigue marcado «pendiente de revisión jurídica».
- **Pruebas**: `tests/unit/consent.test.ts`, `tests/unit/csp.test.ts` (bloque analytics), `tests/e2e/consent.spec.ts` (sin peticiones a Google antes de elegir, tras Rechazar y en rutas privadas; gtm.js tras Aceptar, también bajo CSP estricta en `/precios/`; axe del aviso y del panel; teclado; páginas públicas siguen estáticas) y `tests/e2e/csp.spec.ts`.
- **Observación previa, no tocada**: la portada desborda ~4 px en móvil por una decoración absoluta del hero (`-inset-3 translate-x-3`).
