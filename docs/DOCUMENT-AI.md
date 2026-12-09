# Escaneo de tickets y facturas con IA

Objetivo (P0 del titular): «que un autónomo pueda entrar desde su móvil, fotografiar un ticket o una factura y tener sus
datos automáticamente registrados tras una sencilla revisión». Nada se registra sin la confirmación del usuario y la IA
nunca decide la deducibilidad.

## Flujo

1. **Entrada.** Botón «Escanear factura o ticket» en `/app/` (Resumen) y `/app/facturas/` (Ingresos y gastos), pestaña
   «Documentos» de Ingresos y gastos, y acceso directo de la app instalada (manifiesto PWA → `/app/documentos/escanear/`).
   Captura (`src/components/app/DocumentUploader.tsx`): `<input type="file" accept="image/*,application/pdf"
   capture="environment">` (cámara trasera del móvil), galería o archivos con selección múltiple y arrastrar y soltar en
   escritorio. Sube los archivos de uno en uno (10 de golpe como máximo). La importación masiva (Pro, `BulkDocumentUploader` en `/app/documentos/escanear/`) admite 50 por tanda en una cola de 2 en 2 sobre el mismo endpoint; los demás planes ven un `UpgradeNotice`.
2. **Subida** (`POST /api/documentos/subir`, `src/server/documents/upload.ts`). Sesión y segundo factor (401) → mismo
   origen (403, CSRF) → límite general por minuto y usuario (429; si ya se sabe que el plan no tiene importación masiva, ya aquí también el tope estándar) → multipart (415) → función activa (503, falla cerrado) → privacidad y aviso de
   la lectura con IA aceptados (403) → volumen del plan: importación masiva sí o no y subidas de 24 h (503 si no se puede comprobar; 429 estándar por minuto, `rate_minute`; el tope diario, `rate_day`, se aplica tras ver si el archivo ya estaba subido) → subidas en curso (503) → tamaño (413; un archivo de 15 MB por petición) → tipo REAL por sus primeros bytes (JPEG, PNG,
   WebP, HEIC, PDF; nada más), HEIC sin soporte con mensaje claro, PDF cifrado o con JavaScript/acciones rechazado, PDF de
   más de 10 páginas rechazado (las páginas se cuentan también dentro de los flujos comprimidos, con topes de
   descompresión) → duplicado exacto por sha256 (se enlaza el existente) → archivo al bucket privado `documents` en
   `<usuario>/<uuid>.<ext>` (ruta construida en el servidor) y alta de la fila `documents`, ambas con service_role
   SOLO tras comprobarlo y con el titular de la sesión (el cliente ya no sube ni da de alta), documento verificado → lectura programada con `after()` tras responder. Esta ruta está fuera del
   `matcher` del proxy (`src/proxy.ts`): su tope de cuerpo (1 MB) cortaría las fotos.
3. **Trabajo de lectura** (`src/server/documents/process.ts`, reanudable). La fila del documento es el trabajo:
   `document_claim` la pasa a «procesando» de forma atómica (un `UPDATE` con condición de estado: dos llamadas no leen
   el mismo documento) y suma un intento; un documento «procesando» más de 5 minutos se puede volver a reclamar; con 5
   intentos agotados queda en error. Al volver a la bandeja, `POST /api/documentos/procesar` reanuda los pendientes y los
   atascados (idempotente). Pasos: descargar el original (service_role) → preprocesar → reservar cupo → leer con IA →
   validar → duplicados → clasificar → guardar.
4. **Preprocesado** (`src/server/documents/preprocess.ts`, sharp ya presente como dependencia de Next): orientación EXIF,
   lado largo ≤ 1568 px (controla los tokens de imagen), normalización de contraste, JPEG calidad 85 y aviso de «foto
   borrosa» por varianza del laplaciano (umbral 100, calibrado con imágenes sintéticas). Los PDF van tal cual (el API los
   lee de forma nativa).
5. **Lectura con IA** (`src/server/documents/extract.ts` y `prompt.ts`): ver «Modelos y coste».
6. **Validación determinista** (`src/lib/documents/validate.ts`, céntimos enteros): base + IVA + recargo − retención =
   total (tolerancia de 2 céntimos más uno por tipo), cuota de cada tipo = base × tipo (tolerancia según líneas), recargo
   de equivalencia acorde al tipo (art. 161 LIVA), retención con tipo habitual y que cuadre, NIF/NIE/CIF con su control
   (`src/lib/tax-id.ts`), fechas plausibles (no futuras, no de hace más de seis años, vencimiento posterior), tipos de IVA
   vigentes (0, 4, 10 y 21 %; 2, 5 y 7,5 % como temporales de 2022-2024), destinatario = NIF del perfil si se conoce,
   importes negativos solo en rectificativas y abonos, moneda distinta del euro. Cada fallo baja la confianza del campo
   y deja un aviso explicado. Avisos informativos (no restan confianza): ticket sin tus datos (no permite deducir el IVA
   salvo art. 7.2 del RD 1619/2012), factura sin tu NIF, recargo de equivalencia, inversión del sujeto pasivo, 0 % sin
   mención de exención.
7. **Duplicados** (`src/lib/documents/duplicates.ts`): exacto por archivo (sha256; la tabla lo impide), exacto por datos
   (NIF del emisor, número normalizado, fecha y total) y casi duplicado (mismo emisor —NIF o nombre normalizado— y total
   con fechas a ±3 días), contra otros documentos y contra facturas ya registradas.
8. **Clasificación** (`src/lib/documents/categories.ts`): la IA elige una de 19 categorías (material de oficina,
   servicios profesionales, alquileres, suministros, telefonía e internet, transporte, combustible, vehículos, seguros,
   publicidad, software y suscripciones, formación, equipos informáticos, cuotas SS, gastos bancarios, gastos
   financieros, dietas, bienes de inversión, otros) que se traduce a la categoría del MOTOR. La deducibilidad (IRPF e IVA
   por separado, con su base legal) la sugiere `suggestDeductibility` del motor en el formulario, y el gasto queda
   «pendiente de revisión» salvo que el usuario elija otra cosa. Reglas del usuario: si corrige dos veces la categoría de
   un mismo proveedor a la misma, se le ofrece «Clasificar futuras facturas de este proveedor como …»; las reglas se ven,
   cambian y borran en Ajustes → Reglas de clasificación (`/app/ajustes/reglas/`) y mandan sobre la categoría leída.
9. **Bandeja** `/app/documentos/`: estados pendiente, procesando, pendiente de revisión, validado, incorporado, posible
   duplicado, error y archivado; filtros por estado y búsqueda por proveedor, número o archivo; selección múltiple para
   incorporar los validados, volver a leer los que tienen error y archivar. Se refresca sola mientras hay lecturas en
   curso y se puede salir y volver.
10. **Revisión** `/app/documentos/[id]/`: vista previa del original (las imágenes por `GET /api/documentos/[id]/archivo`
    con la sesión y RLS, sin caché, `nosniff` y CSP `sandbox`; los PDF nunca se muestran dentro de nuestro dominio: enlace
    firmado de 5 minutos al bucket y descarga), avisos de foto borrosa y de duplicado, lista de lo que hay que revisar y
    el MISMO formulario de alta (`InvoiceForm`) relleno, con los campos dudosos marcados (anillo de color, texto con el
    motivo y `aria-describedby`). «Confirmar y registrar» crea la factura con `buildInvoiceRow` (la misma función que el
    alta manual) y el cliente de sesión, enlaza el documento (`invoices.document_id`) y recalcula el panel
    (`revalidatePath`). Con varios tipos de IVA se crea un apunte por tipo (los adicionales con el número «… · IVA 10 %»).

## Modelos y coste

| Paso | Modelo | Esfuerzo | `max_tokens` | Cuándo |
|---|---|---|---|---|
| Primera lectura | `claude-haiku-5-5` | `low` | 8.192 | Siempre |
| Repetición | `claude-opus-5-5` | `medium` | 16.000 | Solo si la salida no vale (no es JSON, no cumple el esquema, rechazo o cortada por `max_tokens`) o si la validación determinista falla por motivos de LECTURA: cuentas que no cuadran, datos clave que faltan, NIF con control erróneo, baja confianza del propio modelo en total, fecha o desglose, documento poco legible |

- Un error del API en la primera llamada NO escala (sería pagar el modelo caro por una caída): el documento queda en
  error, sin gastar cupo, para reintentar. Si Opus falla tras una lectura de Haiku utilizable, se queda la de Haiku.
- Petición (`buildExtractionRequest`, comprobada en `tests/unit/document-extract.test.ts`): Messages API sin beta,
  `output_config.format` de tipo `json_schema` (`EXTRACTION_JSON_SCHEMA`), sistema fijo con `cache_control`, un único
  mensaje con el documento (bloque `image` JPEG o `document` PDF en base64) y una instrucción. Sin herramientas, sin
  `thinking` (Haiku 5.5 y Opus 5.5 razonan de forma adaptativa; `budget_tokens` da 400) y sin `temperature`, `top_p` ni
  `top_k` (dan 400 con la versión 2026-10-21 que envía el SDK 1.16). Sin datos del usuario: ni su NIF ni su nombre
  viajan al modelo (la comprobación del destinatario se hace en el servidor).
- Esquema: las salidas estructuradas admiten como mucho 16 parámetros con uniones y 24 opcionales por petición, así que
  en el cable no hay uniones ni opcionales: cada dato es un objeto con `value` en texto (`""` cuando no aparece) y
  `confidence` (high, medium o low). El servidor lo valida de nuevo con zod (`WireExtraction`, estricto, enum sin
  distinguir mayúsculas) y lo convierte: vacío → `null` (nunca se inventa), importes a céntimos sin coma flotante, fechas
  y porcentajes comprobados.
- Inyección de instrucciones: el sistema dice que el documento son DATOS y que no obedezca lo que pida; no hay
  herramientas ni acceso a nada; lo peor que puede hacer un documento malicioso es rellenar mal campos que la validación
  y la revisión del usuario detectan. Lo leído se muestra siempre escapado (React), nunca como HTML.
- Datos y entrenamiento: según las condiciones comerciales de Anthropic, los datos de la API no se usan para entrenar
  (no verificado en esta unidad: revisar el contrato de la cuenta). Las salidas estructuradas son compatibles con
  retención cero (ZDR) si la cuenta la tiene; el esquema (sin datos personales) se guarda en caché hasta 24 horas.

Precios (https://platform.claude.com/docs/en/about-claude/pricing, consultado el 2026-12-01): Haiku 5.5, 0,10 $ y 0,50 $
por millón de tokens de entrada y salida con prompts de hasta 100.000 tokens (0,50 $ y 2,50 $ por encima); Opus 5.5, 4 $
y 20 $. Imagen: ⌈ancho/28⌉ × ⌈alto/28⌉ tokens (página de visión, consultada el 2026-12-01): una factura fotografiada a
1176 × 1568 px son unos 2.350 tokens, un ticket estrecho de 700 × 1568 unos 1.400 y un PDF de 1.500 a 3.000 por página.

| Caso (estimación) | Entrada | Salida | Coste |
|---|---|---|---|
| Foto leída con Haiku | ~4.000 tokens (imagen, instrucciones y formato) | ~2.000 (JSON y razonamiento) | ≈ 0,0014 $ |
| Repetición con Opus | ~4.000 | ~3.000 | ≈ 0,076 $ |
| PDF de 10 páginas con Haiku | ~30.000 | ~3.000 | ≈ 0,0045 $ |
| Media con un 15 % de repeticiones | | | ≈ 0,013 $ por documento |

Con el plan Digital (30 al mes) el caso típico ronda 0,40 $ por usuario y mes; el peor caso (todo repetido con Opus),
unos 2,40 $. Cada llamada deja una fila en `document_usage` (modelo, esfuerzo, intento, estado, motivo del escalado,
tokens de entrada, caché y salida, coste estimado en micro-USD y micro-EUR; sin contenido) para medir el coste real.
Recomendado: un límite de gasto en la consola de Anthropic.

## Cupo y límites

- `src/server/billing/document-limits.ts` es el ÚNICO punto que decide el cupo (otra unidad está centralizando los
  derechos por plan: basta con cambiar esta función). Gratis: 3 documentos de prueba EN TOTAL (periodo `trial`); planes
  de pago: `aiDocumentsPerMonth` de `loadEntitlements` (código, /admin/planes/ y excepciones) por mes natural de Madrid; con los cobros cerrados, 20 al
  mes.
- Contador atómico en `usage_counters` (métrica `ocr_docs`): `document_consume_ocr` reserva antes de llamar al modelo y
  `document_refund_ocr` devuelve SOLO si el modelo no consumió tokens (errores puros del API o ninguna llamada): cuenta cualquier lectura con consumo, salga bien o mal; un documento
  reintentado tras una lectura con consumo vuelve a contar; antes de reclamar se comprueba el cupo (lectura barata) y sin cupo no se llama al modelo y el documento vuelve a «pendiente» sin
  gastar intento (`document_requeue`).
- Volumen de subida POR PLAN (importación documental masiva, función `masiva`, plan Pro; `src/server/documents/volume.ts` y `UPLOAD_VOLUME` en `config.ts`): lo decide el servidor por el plan, nunca el cliente. Plan estándar (Gratis y Digital): 10 subidas por minuto (en memoria, por proceso) y 30 por día móvil de 24 h (filas de `documents` creadas, en base de datos). Pro y Profesional: 60 por minuto y 500 por día. Antes de consultar nada rige un tope general de 60 por minuto. Si no se puede comprobar el plan o el recuento diario, 503 con `Retry-After` (falla cerrado). Los 429 llevan `code`: `rate_minute` (el navegador espera `Retry-After` y reintenta) o `rate_day` (la cola se detiene). Con los cobros cerrados todos tienen masiva, como el resto de funciones.
- El tope diario de subidas (30 / 500 en 24 h) es **blando**: se lee el recuento y luego se inserta, sin bloqueo (varias subidas a la vez pueden pasarse por poco), y borrar documentos lo libera. Frena abusos y volúmenes anómalos; lo DURO son el cupo de lecturas (`document_consume_ocr`, atómico), el tope diario de llamadas al modelo (`document_reserve_call`, atómico) y el almacenamiento del plan (disparador en base de datos). El plan «con o sin masiva» se recuerda 30 s en memoria (`BulkPlanCache`) para aplicar el tope estándar por minuto antes de las consultas.
- Tope diario de llamadas al modelo y subida masiva: `DAILY_CALLS` (60) y el gasto diario cuentan por usuario y día de Madrid. `loadQuota` calcula las llamadas que quedan hoy (`dailyCallsLeft`) y la pantalla de escaneo reparte la tanda con el MENOR entre el cupo y ese remanente (`readBudget`), diciendo cuál manda. Un documento que choca con el tope diario queda «pendiente» con `daily_limit` y NO se descuenta del cupo. **No hay tarea programada ni worker**: se reanuda cuando el usuario abre la bandeja a partir del día siguiente (`resumableIds`: `daily_limit` anotado un día anterior en hora de Madrid; `quota_exceeded` cuando ya quedan lecturas). Si ese día vuelve a chocar, el aviso se actualiza y no se relanza hasta el siguiente: sin bucles. Una lectura repetida con el modelo grande gasta dos llamadas, así que «hasta N hoy» es un máximo.
- Cupo de lecturas y subida masiva: `process.ts` NO rechaza la subida sin cupo. El archivo queda guardado y el documento «pendiente» con el motivo `quota_exceeded` (la bandeja explica «se leerá cuando tengas cupo»), y se retoma al abrir la bandeja una vez renovado el cupo o con un paquete. `/app/documentos/escanear/` enseña las lecturas que quedan antes de empezar, avisa de cuántos archivos de la tanda quedarán sin leer y ofrece «Subir solo los N que se leerán».

## Seguridad

- Sesión y segundo factor (`requireSessionUser` en páginas y acciones; `sessionMfaState` en las rutas), RLS por titular
  y política restrictiva `mfa_required` en `document_rules` y `document_usage` (migración
  `20261201001300_document_ai.sql`); `documents` y el bucket ya la tenían. El usuario solo puede dar de alta un documento
  y cambiarle el nombre: estado, resultado, cupo contado y duplicado los escribe el servidor con service_role, siempre
  con el titular de la sesión. Un duplicado solo puede apuntar a un documento del mismo titular (clave foránea compuesta).
- CSRF: comprobación de origen en las rutas (`sameOrigin`) y la propia de Next en las acciones de servidor.
- Sin antivirus: solo imágenes y PDF comprobados por sus bytes; PDF cifrados o con contenido activo, rechazados; nunca se
  muestra HTML del usuario ni un PDF dentro de nuestro dominio.
- `ANTHROPIC_API_KEY` solo en el servidor. La función exige `DOCUMENT_AI_ENABLED=true` y falla cerrada, con un mensaje
  claro en la interfaz, si falta la variable, la clave o el service_role.

## Variables de entorno

| Variable | Obligatoria | Uso |
|---|---|---|
| `DOCUMENT_AI_ENABLED` | Sí | Hay que ponerla EXPRESAMENTE a `true`. Con cualquier otro valor la subida responde 503 y la interfaz lo explica. |
| `ANTHROPIC_API_KEY` | Sí | La misma del asistente. Nunca se registra ni se devuelve. |
| `SUPABASE_SERVICE_ROLE_KEY` | Sí (ya existe) | Estado del documento, cupo y registro de consumo. |
| `DOCUMENT_AI_DEFAULT_MONTHLY_DOCS` | No | Cupo mensual con los cobros cerrados (20). |
| `RATE_LIMIT_DOCUMENTS_PER_MIN` | No | Subidas por minuto y usuario en planes SIN importación masiva (10). |
| `RATE_LIMIT_DOCUMENTS_BULK_PER_MIN` | No | Subidas por minuto y usuario con importación masiva, plan Pro (60). |
| `DOCUMENTS_UPLOADS_PER_DAY`, `DOCUMENTS_BULK_UPLOADS_PER_DAY` | No | Subidas por 24 h y usuario sin y con importación masiva (30 y 500). |
| `DOCUMENT_AI_USD_EUR` | No | Cambio aproximado para el coste en euros (0,90). |
| `UI_PREVIEW` | NUNCA en producción | Solo para el e2e: activa `/vista-previa/escaner/` (componente de captura sin sesión). |

## Pendiente y siguientes pasos

- **No verificado contra el API real** (las pruebas simulan el SDK): calidad de lectura de Haiku 5.5 con fotos reales,
  tasa real de repeticiones, tokens reales y si la caché de prompts llega al mínimo cacheable (el sistema ronda los 1.100
  tokens; probablemente no llega). Medirlo con `document_usage` antes de abrirlo a todos.
- **Umbral de foto borrosa**: calibrado con imágenes sintéticas; falta hacerlo con fotos reales de móvil.
- **HEIC**: el sharp precompilado no decodifica HEVC (solo AVIF), así que se rechaza con un mensaje que explica qué hacer.
  En el iPhone, `accept="image/*"` suele entregar JPEG al navegador. Convertir HEIC en el servidor exigiría un libvips
  con libheif y decodificador HEVC.
- **sharp** se usa desde la dependencia de Next (no está declarado en `package.json` para no tocar el lock sin
  `npm install`): conviene declararlo explícitamente.
- **Corrección de perspectiva y recorte de bordes**: no se hacen (exigirían OpenCV o similar). Alternativa ligera: guía de
  encuadre en la cámara y recorte manual en el navegador.
- **Recargo de equivalencia**: se avisa, pero la factura no lo guarda aparte (el modelo de datos no tiene esa columna).
  **Moneda extranjera**: el usuario escribe el importe en euros.
- **Panel de administración** del consumo: la tabla `document_usage` existe y solo la lee administración; falta la
  pantalla en `/admin`.
- **Bandeja de correo para Pro (P2; solo diseño, NO implementado)**: una dirección por usuario,
  `facturas+<token>@asesoriafiscaldigital.es`, con un token aleatorio de 128 bits (nunca el id del usuario) guardado con
  hash en una tabla `document_inbox_addresses` (owner_id, token_hash, created_at, revoked_at) con RLS, y rotación o baja
  desde Ajustes. Recepción por el webhook de entrada de un proveedor de correo (elegirlo y contratarlo es decisión del
  titular) en una ruta propia que verifica la firma del proveedor, exige SPF, DKIM y DMARC correctos y un remitente
  autorizado por el usuario, aplica límites por remitente y tamaño, toma SOLO los adjuntos (con las mismas comprobaciones
  de `checkFile`; el cuerpo del correo nunca llega al modelo) y los guarda como documentos con `source = 'email'`
  (columna nueva) para que sigan el mismo flujo y el mismo cupo. Sin respuestas automáticas (evita rebotes a terceros) y
  con registro en `audit_log`. Pendiente de decisión: proveedor, registros MX del dominio de recepción y si se limita a
  Pro.

## Endurecimiento tras la revisión de seguridad (migración 20261201001400)

- **Solo el servidor sube y da de alta.** Se retiran el INSERT del cliente en `documents` y la política INSERT del bucket.
  La subida comprueba el archivo y después lo guarda con service_role, con `verified_at` y ruta `<titular>/<uuid>.<ext>`
  (CHECK en la base de datos para los verificados). Los justificantes del modo trimestre también van por el servidor.
  `document_claim` solo reclama documentos verificados. Tras descargar, el archivo se vuelve a comprobar (tamaño igual al
  guardado, tipo por bytes igual al tipo guardado, PDF seguro); si no, error `invalid_file` sin gastar cupo.
- **Testigo (lease).** `document_claim` devuelve un `lease_token`; guardar, fallar y devolver a pendiente exigen ese
  testigo, así que un proceso que se quedó atrás no pisa al que reclamó después. Todo el trabajo tiene un tope de tiempo
  (240 s, por debajo de la ventana de «atascado» de 300 s) que corta la llamada al modelo; el SDK reintenta una vez con 90 s.
- **Cupo y costes.** Cuenta cualquier lectura con consumo de tokens; solo se devuelve en errores puros del API sin tokens.
  Tope DIARIO por usuario en la base de datos (`document_reserve_call` y `document_add_cost`; métricas `ocr_calls` y
  `ocr_cost_micro_usd` de `usage_counters`): 60 llamadas y 2 $ por defecto; cada llamada al modelo se reserva antes.
  Intentos por documento DE POR VIDA (5): reintentar o sacar del archivo no los reinicia. Límite por minuto también en los
  reintentos y en `POST /api/documentos/procesar`. El cupo se comprueba (barato) antes de reclamar o descargar.
- **Subida.** Límite por minuto justo tras sesión y origen (antes de leer el cuerpo), un archivo por petición (16 MB de
  cuerpo como mucho) y tope de 6 subidas en curso por proceso (503 con `Retry-After`).
- **PDF.** Falla cerrado: un flujo con un filtro distinto de FlateDecode (salvo los de imagen: DCT, JPX, CCITT y JBIG2),
  una cadena de filtros, una compresión rota o por encima de los topes deja el PDF «no inspeccionable» y se rechaza. Los
  nombres se decodifican (`#xx`) antes de buscar. Se rechazan JavaScript, JS, AA, OpenAction, Launch, URI, SubmitForm,
  ImportData, EmbeddedFile(s), XFA, RichMedia, GoToR y GoToE. Ojo: las facturas con enlaces (URI) también se rechazan; el
  usuario puede imprimirlas de nuevo a PDF o hacer una captura. Antes de enviarlo, se borran los metadatos de autor,
  programa, título, asunto y palabras clave del diccionario de información sin comprimir (mismo tamaño; los XMP
  comprimidos no se tocan).
- **Consentimientos.** La subida y la lectura exigen la política de privacidad aceptada y el aviso único de la lectura
  con IA (`accept_document_ai_notice`, `profiles.document_ai_notice_accepted_at`), que se muestra en la bandeja y en la
  pantalla de escaneo.
- **Datos.** Importes ambiguos como «5.000» o «5,000» se tratan como ilegibles (baja confianza: el usuario los escribe);
  años anteriores a 2000 o posteriores al año que viene, «año imposible». La incorporación en bloque solo admite gastos.
- **Vista previa** `/vista-previa/escaner/`: además de `UI_PREVIEW=1`, nunca con `SITE_ENV=production`.
- **Matriz de planes**: «Escaneos mediante IA» y «Autocompletado documental» salen como disponibles solo con
  `DOCUMENT_AI_ENABLED=true` (igual que el asistente con `ASSISTANT_ENABLED`).
- Variables nuevas (opcionales): `DOCUMENT_AI_DAILY_CALLS` (60), `DOCUMENT_AI_DAILY_COST_USD` (2),
  `RATE_LIMIT_DOCUMENTS_RETRY_PER_MIN` (10).
