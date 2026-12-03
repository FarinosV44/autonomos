# VERI*FACTU — núcleo (fase 1)

Estado a 03/12/2026. **Este documento describe código, no un cumplimiento.** La fase 1 genera y guarda registros de facturación encadenados; **no envía nada a la AEAT, no hay pantalla de emisión y no hay declaración responsable**. Nada de esto permite todavía decir que la aplicación es un sistema VERI*FACTU.

Decisiones del dueño: sistema de facturación VERI*FACTU propio; remisión firmada con el certificado electrónico de **cada cliente** (fase 2); productor del software: Praetoria Tecnológica (declaración responsable, fase 3).

## Fuentes oficiales (consultadas el 03/12/2026)

| Fuente | Versión / fecha | Qué se ha tomado | Estado |
|---|---|---|---|
| AEAT, «Detalle de las especificaciones técnicas para generación de la huella o hash de los registros de facturación» — https://www.agenciatributaria.es/static_files/AEAT_Desarrolladores/EEDD/IVA/VERI-FACTU/Veri-Factu_especificaciones_huella_hash_registros.pdf | v0.1.2, 27/08/2024 | Algoritmo SHA-256; campos y orden de alta (8) y anulación (5); formato `nombre=valor` con `&`; valores sin espacios al principio y al final; campo ausente como `nombre=`; UTF-8; salida hex en mayúsculas de 64; **tres ejemplos oficiales** (usados como vectores de prueba) | Verificado (texto leído y vectores reproducidos) |
| AEAT, «Detalle de las especificaciones técnicas del código QR de la factura y de la URL del servicio de cotejo» — https://www.agenciatributaria.es/static_files/AEAT_Desarrolladores/EEDD/IVA/VERI-FACTU/DetalleEspecificacTecnCodigoQRfactura.pdf | v0.5.0, 10/12/2025 | URL de pruebas (`https://prewww2.aeat.es/wlpl/TIKE-CONT/ValidarQR`) y producción (`https://www2.agenciatributaria.gob.es/wlpl/TIKE-CONT/ValidarQR`, y `ValidarQRNoVerifactu`); 4 parámetros `nif`, `numserie`, `fecha` (dd-mm-aaaa), `importe` (punto); URL encoding UTF-8 (`&` → `%26`); solo ASCII 32-126; `formato=json` nunca en el QR; ISO/IEC 18004:2015, nivel M, 30-40 mm, «QR tributario:» y «VERI*FACTU» | Verificado, salvo el ejemplo Java de codificación (es una imagen en el PDF: no se ha podido leer) |
| Esquemas XSD — `https://www2.agenciatributaria.gob.es/static_files/common/internet/dep/aplicaciones/es/aeat/tike/cont/ws/SuministroLR.xsd` y `.../SuministroInformacion.xsd` | Descargados el 03/12/2026 | Orden de elementos de `RegistroFacturacionAltaType` y `RegistroFacturacionAnulacionType`, tipos (`fecha`, `ImporteSgn12.2Type`, `Tipo2.2Type`, `NIFType`, `TextMax*`), listas (TipoFactura, CalificacionOperacion, OperacionExenta, ClaveRegimen, TipoHuella) | Verificado: el XML generado (dos altas F1/F2 y una anulación con caracteres especiales) **valida contra los XSD oficiales** con el validador de .NET (System.Xml.Schema), y un XML alterado falla. No se valida en CI (no hay validador XSD en Node sin dependencias) |
| AEAT, «Sistemas Informáticos de Facturación y Sistemas VERI*FACTU. Validaciones» — https://www.agenciatributaria.es/static_files/AEAT_Desarrolladores/EEDD/IVA/VERI-FACTU/Validaciones_Errores_Veri-Factu.pdf | v1.2.2, 08/04/2026 | NumSerieFactura (ASCII 32-126 sin `" ' < > =`), fecha de expedición ≥ 28/10/2024 y ≤ hoy, destinatarios obligatorios en F1 y prohibidos en F2, tope de F2 (3.000 €), tipos admitidos con S1, cuota = base × tipo ± 10 €, E2/E3 no con clave 01, **CuotaTotal = Σ cuotas e ImporteTotal = Σ (base + cuota)**, huella anterior hex mayúsculas, «PrimerRegistro» único por SIF y NIF | Verificado (texto leído) |
| Real Decreto 1007/2023 (Reglamento SIF) — https://www.boe.es/buscar/act.php?id=BOE-A-2023-24840 | Texto consolidado actualizado el 25/11/2026 | Integridad e inalterabilidad (art. 8.2.a), trazabilidad por encadenamiento (art. 8.2.b), huella (art. 12), declaración responsable del productor (art. 13.1). Plazos: remite al RD 238/2026 (DF 4.ª) | Verificado en el BOE consolidado; fechas de obligación **no verificadas aquí** (ver `docs/PROGRESS.md`) |
| Orden HAC/1177/2024 — https://www.boe.es/buscar/act.php?id=BOE-A-2024-22138 | BOE 28/10/2024 | Encadenamiento: una cadena de altas y anulaciones por obligado (art. 7, error máximo de un minuto en la hora), alta y anulación en XML UTF-8 (arts. 10 y 11), huella (art. 13), QR (arts. 20 y 21), remisión (art. 16), firma no aplicable a VERI*FACTU (art. 3) | Verificado en lo citado; los anexos (diseños de registro) están como imagen: se ha usado el XSD |

**No verificado:** el «Diseño de registro» en hoja de cálculo (la URL conocida devuelve 404); el ejemplo Java de codificación de la URL del QR; el comportamiento real del servicio de cotejo y de recepción (fase 2, preproducción); el tratamiento de la AEAT de un espacio codificado como `%20` en `numserie` (Java usa `+`; ambos se decodifican igual en un servidor Java estándar, sin probar contra la AEAT).

## Qué hay (código)

### Núcleo puro: `src/lib/verifactu/`

Sin red, sin base de datos, sin reloj (el instante se recibe). Determinista. Versión `VERIFACTU_CORE_VERSION` (1.0.0): súbela si cambia la huella, el XML o el QR.

- `format.ts`: céntimos → importe con dos decimales (`123.40`, `-5.00`; la AEAT admite uno o dos decimales en la huella, aquí siempre dos, igual en XML, huella y QR); fecha dd-mm-aaaa; `FechaHoraHusoGenRegistro` con el desfase real de Europe/Madrid (+01:00 / +02:00, sin milisegundos); NIF con control (`src/lib/tax-id.ts`); NumSerieFactura (`serie-número`, como en el CSV del libro).
- `hash.ts`: cadenas de entrada de alta y anulación y SHA-256 (Node `crypto`).
- `record.ts`: `buildRegistroAlta` y `buildRegistroAnulacion` (con huella), `chainLinkOf` (eslabón para el siguiente), `verifyHuella`, `hashInputOf`. Suma CuotaTotal e ImporteTotal de las líneas en céntimos enteros; **no calcula impuestos** (base y cuota vienen de `src/lib/invoice-row.ts`). **La retención de IRPF no resta del ImporteTotal** (Validaciones, apartado 17), así que `ImporteTotal ≠ invoices.total_cents` cuando hay retención.
- `xml.ts`: `registroXml` (elemento `RegistroAlta` / `RegistroAnulacion` con su espacio de nombres, lo que se guarda) y `regFactuSistemaFacturacionXml` (cuerpo del envío con la cabecera del obligado; sin sobre SOAP). Sin firma XAdES.
- `qr.ts`: URL del QR (producción y preproducción) y requisitos de presentación. **No genera la imagen.**

Alcance de esta fase (lo demás se rechaza con un error explícito): F1 y F2; IVA; destinatarios con NIF español; líneas S1 (tipos 0, 2, 4, 5, 7,5, 10 y 21; las ventanas de fechas de 2, 5 y 7,5 no se comprueban), exentas E1-E6 y no sujetas N1-N2; clave de régimen 01 por defecto. Fuera: rectificativas (R1-R5), F3, recargo de equivalencia, IGIC/IPSI, destinatarios extranjeros (IDOtro), subsanaciones, rechazos previos, terceros, registros de evento.

### Base de datos: `supabase/migrations/20261203000100_verifactu_registros.sql` (sin aplicar a ninguna base remota)

- `verifactu_chains`: cabeza de la cadena por NIF emisor (último eslabón). Un NIF lo usa un solo titular (`issuer_taken`); si la cuenta se borra, la cadena se conserva y la continúa quien vuelva a darse de alta con ese NIF.
- `verifactu_records`: alta o anulación con huella, huella anterior, secuencia, cadena de entrada de la huella, fecha-hora-huso (texto exacto y `timestamptz`), XML, versión del núcleo y estado de remisión (`pending` hasta la fase 2). **Inmutable** (disparadores para todos los roles): sin DELETE ni TRUNCATE; UPDATE solo de `remission_*` (service_role) y del paso a null de `owner_id`/`invoice_id` al borrar la cuenta (los registros se conservan).
- `verifactu_append_record` (solo service_role): bloquea la cabeza y hace **comparar y cambiar** (secuencia y huella anterior esperadas; si no, `chain_conflict`, 40001). Vuelve a comprobar en SQL, independientemente del servidor, que la cadena de entrada es la de la especificación para los campos de la factura y que su SHA-256 es la huella; titular, NIF del perfil, factura emitida y confirmada, serie-número, fecha e importes iguales a los de la factura; hora de generación a ±5 min del reloj de la base y no anterior al eslabón previo. En un alta rellena `invoices.vf_*`; en una anulación pasa la factura a `void`. Índices únicos: secuencia, huella anterior, un solo primer registro por NIF, un alta y una anulación por factura.
- `invoice_number_sequences` + `reserve_invoice_number` (solo service_role): siguiente número por titular, serie y año con bloqueo de fila.
- `invoices_issued_number_uidx`: serie + número + año únicos en emitidas no anuladas (una anulada libera el número).
- `invoices_log_corrections` ya no anota las columnas `vf_*`.
- RLS: el titular lee lo suyo con la política restrictiva `mfa_required`; ningún cliente escribe. Exportación RGPD: las tres tablas entran en la exportación (`src/server/privacy/export-spec.ts`).

### Servidor: `src/server/verifactu/`

- `register.ts`: `registerIssuedInvoice` (alta) y `voidRegisteredInvoice` (anulación). El titular sale de la sesión; la factura debe ser suya, emitida, confirmada y con número. Bucle de comparar y cambiar con reintentos (5 por defecto, `chain_busy` si se agotan); idempotente (si ya hay registro, lo devuelve). IVA 0 % exige decir si es exenta (E1-E6), no sujeta (N1/N2) o tipo cero. Reloj inyectable.
- `store.ts`: almacén con el cliente de service_role (traduce los errores de la base de datos; registra solo un código corto, nunca datos).
- `config.ts`: datos del productor y del sistema desde el entorno (`VERIFACTU_PRODUCER_NAME`, `VERIFACTU_PRODUCER_NIF`, `VERIFACTU_SYSTEM_NAME`, `VERIFACTU_SYSTEM_ID`, `VERIFACTU_SYSTEM_VERSION`, `VERIFACTU_INSTALLATION_NUMBER`, `VERIFACTU_ENV`). **Sin valores por defecto inventados**: si falta alguno, `sif_not_configured`.

Nada llama todavía a estas funciones desde una ruta o una pantalla.

### Pruebas

- `tests/unit/verifactu-core.test.ts`: los tres ejemplos oficiales de huella, cadena N ← N-1, anulación, redondeos y formatos, cambio de hora, caracteres especiales en XML, huella y URL, ejemplos oficiales de URL del QR, orden de elementos del XSD.
- `tests/unit/verifactu-register.test.ts`: servidor con dobles (emisiones simultáneas, reintentos, idempotencia, validaciones, almacén y configuración).
- `tests/unit/rls-verifactu.test.ts`: migración real en PGlite (servidor contra SQL, conflicto de cadena real, rechazo de huellas o datos falsos, inmutabilidad, RLS, borrado de cuenta, numeración).

## Decisiones abiertas

- **NumeroInstalacion** en un servicio con muchos obligados (¿uno por cliente?) y los indicadores `TipoUsoPosibleMultiOT` / `IndicadorMultiplesOT`: a fijar con la declaración responsable.
- Un NIF solo puede tener un titular. Falta **probar que el NIF es del titular** (con su certificado, fase 2) antes de abrir la emisión.
- La reserva de números no mira las facturas ya registradas a mano: si el número reservado ya existe, el índice único lo rechaza y queda un hueco.
- Los registros sin titular tras un borrado de cuenta no tienen purga a los seis años (las `retained_*` sí): pendiente con `docs/PRIVACY-RIGHTS.md`.

## Imagen del QR (propuesta, sin integrar)

`qrcode-generator` (npm, MIT, sin dependencias, de Kazuhiko Arase; 2.0.4, última modificación 07/08/2025): genera la matriz con nivel de corrección M y salida SVG, suficiente para el PDF. Alternativas: `qrcode` (MIT, 1.5.4, arrastra `yargs` y `pngjs`) y `uqr` (MIT, sin dependencias, 0.1.3, menos usada). Pendiente de auditoría de licencias y de la fase del PDF.

## Fase 2 (pendiente)

1. Certificado electrónico de cada cliente: subida, cifrado en reposo (clave fuera de la base de datos), caducidad y revocación; comprobación de que el NIF del certificado es el del perfil.
2. Cliente SOAP con TLS mutuo hacia la **preproducción** de la AEAT (`RegFactuSistemaFacturacion`), control de flujo (espera de 60 s y máximo de registros por envío, art. 16), reintentos por hora, `remission_status` y respuestas («Aceptado con errores», rechazos, subsanaciones).
3. UI de emisión: alta de factura con número reservado, registro, PDF con el QR («QR tributario:», «VERI*FACTU», 30-40 mm, nivel M) y anulación; rectificativas.
4. Declaración responsable del productor (fase 3) y revisión jurídica previa.
