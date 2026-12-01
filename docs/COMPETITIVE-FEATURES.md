# Competidores: funciones, precios, quejas y backlog de funciones «súper útiles»

**Proyecto:** Asesoría Fiscal Digital (asesoriafiscaldigital.es)
**Fecha de la investigación:** 30/11/2026 (todas las consultas web son de ese día; «acc.» = fecha de acceso)
**Ámbito:** autónomos, profesionales y microempresas en España (territorio común). Fuera de ámbito, por `docs/BUSINESS-SCOPE.md`: Amazon/marketplaces, venta internacional, OSS/IOSS, representación fiscal, EPR, GPSR. Cuando un competidor ofrece algo de eso (p. ej. la facturación internacional de Xolo Global) se anota y **no** entra en nuestro backlog (se deriva a European Commerce Compliance).
**Relación con otros documentos:** complementa a `docs/COMPETITIVE-ANALYSIS.md` (mapa de mercado, SEO, referentes de EE. UU. y Reino Unido). Aquí se añaden competidores que faltaban (Contasimple, Anfix, Billin/TeamSystem, Qonto, la app gratuita de la AEAT), el desglose de funciones, la evidencia de reseñas, el análisis de brechas y un backlog con economía unitaria. No toca código.

---

## 0. Resumen ejecutivo

1. **El hueco sigue abierto.** Ninguna oferta española combina a la vez (a) saber cada día cuánto dinero es tuyo y cuánto de Hacienda, (b) que una persona presente los modelos con garantía económica por sus errores y (c) precio mensual sin permanencia visible. Cada competidor cubre una o dos.
2. **Las quejas se repiten** y son más de servicio que de producto: respuesta lenta o con bot como primera barrera, cobros y renovaciones sorpresa, errores cuyo coste paga el cliente, fiabilidad del software y continuidad del asesor (§5).
3. **El calendario normativo ha cambiado esta semana.** La AEAT publica (página actualizada el 25/11/2026) que los obligados deben tener los sistemas de facturación adaptados **antes del 6/10/2028**, con base en el Real Decreto-ley 43/2026 (BOE 25/11/2026). Quita urgencia a «ser VeriFactu» como argumento de venta y a construir un emisor de facturas propio (§2).
4. **El mismo RDL 43/2026 crea para 2027** un régimen especial de declaración anual del IVA para pequeños empresarios (hasta 85.000 €) y baja el pago fraccionado del IRPF al 19 % para quien facture menos de 250.000 €. Cambia qué significa «presentar tus trimestrales» y abre una función de decisiones de alto valor (F4). Mi lectura del BOE se hizo sobre un extracto: hay que contrastarla con el texto íntegro antes de modelar nada (§2.2).
5. **Recomendación de precios:** mantener Gratis / Digital 9,90 € / Pro 19,90 € y sustituir «Con asesor desde 39,90 €» por **Asesor Esencial 29,90 €** y **Asesor Plus 49,90 €**, sin permanencia, con renta y garantía de exactitud. Con los supuestos de §8, el Esencial deja unos 21 € de contribución al mes con uso medio y aguanta unas 4,5 h de asesor por cliente y año con un 50 % de margen. **El factor que decide la rentabilidad son las horas de asesor, no la IA ni la infraestructura.**
6. **Camino crítico no técnico:** presentar modelos en nombre de terceros exige colaboración social (p. ej. vía un colegio profesional con convenio) o apoderamiento del cliente, y un seguro de responsabilidad civil para respaldar la garantía. Hay que arrancar esos trámites ya (§9).

### Las 10 funciones prioritarias (detalle en §7)

| # | Función | Por qué |
|---|---|---|
| 1 | **F1** Panel «tu dinero vs. Hacienda» + calendario con importes y aviso de regularización de la cuota | Nadie en España lo tiene como pantalla principal; coste de servir casi nulo; ya tenemos el motor |
| 2 | **F3** «¿Por qué esta cifra?» con cita de norma en cada casilla y gasto | Responde a la queja de «solo pasan el borrador»; coste casi nulo; el motor ya guarda fuentes |
| 3 | **F4** Asistente de decisiones 2027 (RDL 43/2026: régimen anual de IVA, método de cuota al 19 %, módulos, autónomo o SL) | Novedad legal con plazos cortos (diciembre y marzo); sirve a SEO y a producto |
| 4 | **F9** Importador y migración desde Quipu, Holded, Cuéntica, Billin, CSV y libros de la AEAT | Quita el miedo a cambiar; queja documentada de migración en Holded |
| 5 | **F2** Bandeja de facturas inteligente (lectura con IA, reenvío por correo, duplicados, semáforo de deducibilidad con motivo) | Función esperada; el coste por documento es de céntimos con modelos pequeños |
| 6 | **F6** Escudo AEAT (avisos, apoderamiento de notificaciones, requerimientos explicados con plazos) | El miedo n.º 1 del autónomo; hoy solo se ofrece en planes caros |
| 7 | **F8** Asistente fiscal con fuentes, contexto del cliente y escalado a una persona | Ya previsto; se vende como «ayuda», no como barrera |
| 8 | **F16** Conector directo con Qonto/Finom (sin agregador) | Primer banco conectado sin cuota fija de agregador |
| 9 | **F5** Presentación con garantía de exactitud y SLA humano publicado | Es lo que justifica el plan con asesor; cola legal larga |
| 10 | **F12** Firma de hoja de encargo y autorizaciones | Habilita F5, F6 y F10 |

Fuera del top 10 por esfuerzo o encaje: banco por PSD2 con conciliación completa (F7), alta guiada (F10), renta incluida (F11), constitución de SL (F15), emisor VeriFactu propio (F13) y nóminas (F14). El motivo de cada uno está en §7.

---

## 1. Método, fiabilidad y correcciones

**Leyenda de evidencia.**
- **[O]** Página oficial del propio competidor, leída directamente el 30/11/2026.
- **[T]** Tercero (comparador, blog, prensa). Muchos comparadores son competidores o afiliados: cifras a recomprobar antes de publicarlas.
- **[B]** Extracto de buscador sin abrir la fuente: es lo más débil.
- **n/m** No mencionado en la página. **No** significa que el producto no lo tenga.
- **?** No verificado.

**Precios.** Salvo indicación, son €/mes **sin IVA**, como los publica casi todo el sector. Se indica la base de IVA cuando la página la da. Las promociones (Black Friday, primeros meses) se anotan aparte.

**Reseñas.** Trustpilot se leyó en la ficha pública de cada empresa el 30/11/2026. Trustpilot no verifica el contenido, y varias empresas figuran sin invitaciones recientes a opinar, así que las muestras pueden no ser representativas. Las valoraciones de App Store salen de la API pública de búsqueda de iTunes (tienda ES) el mismo día. **Las valoraciones de Google Play no se han verificado.** No se reproducen citas literales.

**Competidores o fuentes que no pude verificar bien**
- **Holded:** su web oficial devolvió «Header overflow» en dos intentos. Sus precios salen de comparadores [T/B].
- **Sage (Active, Contaplus):** la web oficial devolvió 403. Hay cifras contradictorias en extractos de buscador (12,50 € con promoción, 25 € y 45 €) [B]. No encontré ningún precio actual de Contaplus. No uso cifras de Sage.
- **Bancos tradicionales (BBVA, Santander, CaixaBank) y Revolut Business:** la búsqueda solo devolvió guías y calendarios fiscales editoriales, ninguna herramienta fiscal propia para autónomos [B]. Revolut Business no se investigó a fondo. **No verificado.**
- **«Fiscaliza»:** no encontré ninguna aplicación con ese nombre. Descartada como competidor identificable.
- **Abaq:** su web oficial no devolvió contenido. El precio es de [T] (billeo.es, vía `docs/COMPETITIVE-ANALYSIS.md`).

**Correcciones a `docs/COMPETITIVE-ANALYSIS.md`** (para que el coordinador decida si las incorpora)
1. **Taxfix, precios oficiales:** la página oficial dice **49,90 / 69,90 / 99,90 €/mes** (Pro/Premium/Total) y **41,60 / 58,25 / 83,25 €/mes con plan anual**, sin IVA y sin permanencia; si te vuelves a dar de alta antes de 4 meses debes pagar los meses atrasados [O, R3]. El documento anterior cita 39,90 / 59,90 / 99,90 de comparadores.
2. **Cuéntica en Trustpilot:** la ficha tiene **4,9/5 con 199 opiniones** (solo 2 en los últimos 12 meses) [O, R13]. Un blog afirmaba 3,7 con un 32 % de 1 estrella: esa cifra contradice la ficha y la descarto.
3. **VeriFactu:** el aplazamiento a 2028 ya **no** es solo prensa: figura en el RDL 43/2026 y en la nota de la AEAT (§2.1). La sección 0 del análisis anterior («a 30/11/2026 no está en vigor») queda desfasada.
4. **Quipu en Trustpilot** se confirma (4,3 con 311 opiniones). En App Store (ES) tiene **3,07 con 73 valoraciones** [R14].

---

## 2. Contexto normativo que condiciona el producto

### 2.1 VeriFactu: nueva fecha y qué implica
- La AEAT publica una nota (página actualizada el 25/11/2026) que dice que los obligados «deben asegurar que sus SIF cumplen antes del **6 de octubre de 2028**», con base en el **Real Decreto-ley 43/2026, de 24 de noviembre** [O, R15].
- El BOE de 25/11/2026 publica ese RDL (BOE-A-2026-24701), en vigor desde el 26/11/2026. Su disposición final primera remite el plazo de adaptación de los usuarios a la fecha fijada en el Real Decreto 238/2026 (factura electrónica). Los productores y comercializadores deben ofrecer sus productos «plenamente adaptados» en el plazo máximo de nueve meses desde una orden ministerial (disposición final tercera). La fecha literal «6 de octubre de 2028» **no aparece** en el extracto que leí del BOE; está en la nota de la AEAT [R16].
- Los plazos anteriores eran 1/1/2027 (sociedades) y 1/7/2027 (resto), por el RDL 15/2025 (confirmado en el análisis previo).
- **Convalidación:** el extracto del BOE no menciona convalidación parlamentaria. `docs/PROGRESS.md` la da por pendiente. No verificado.
- **Consecuencia comercial:** «somos VeriFactu» deja de tener urgencia hasta 2028. Los competidores ya lo venden como dato de partida (Quipu, Cuéntica, Anfix, Billin, Qonto, Xolo). No compensa construir un emisor propio ahora (F13).
- **Consecuencia legal si algún día emitimos facturas:** seríamos productor de un sistema informático de facturación, con declaración responsable y sanciones (según un extracto de buscador [B]: 150.000 € por ejercicio y tipo de sistema, y 1.000 € por sistema comercializado sin certificar; **verificar** en las FAQ de la AEAT antes de decidir). Hoy `/app/facturas` es un registro manual de facturas, no un emisor. **Si ese registro pudiera considerarse un SIF es una pregunta para el abogado; no está verificada.**

### 2.2 RDL 43/2026: medidas tributarias para autónomos (lectura de un extracto del BOE)
Según el extracto del texto [R16]:
- **IRPF:** pago fraccionado del 19 % desde 1/1/2027 para estimación directa con cifra de negocios neta inferior a 250.000 €, con opción por un cálculo basado en la cuota; exención de pagos fraccionados con facturación anterior inferior a 85.000 € si se cumplen condiciones; subida de 5 puntos del porcentaje de gastos de difícil justificación para 2026 (tope de 3.000 € al año).
- **IVA:** nuevo régimen especial de **declaración anual** para pequeños empresarios y profesionales con facturación del año anterior de hasta 85.000 €, con **tres pagos a cuenta en abril, julio y octubre** calculados sobre el resultado del año anterior; opción en marzo de 2027, con efectos de 2027.
- **Opciones censales:** la opción por el método de cuota se ejerce en la declaración censal de diciembre; para 2027 se admite en marzo de 2027.
- **Impacto en producto:** para el autónomo pequeño, el trimestral 303 puede dejar de existir desde 2027. El valor pasa a ser **decidir bien** (qué régimen elegir y cuándo) y **reservar** bien. El repositorio ya recoge parte de esto (`packages/fiscal-knowledge/src/index.ts`, `src/content/tools.ts`), pero cualquier regla nueva exige subir `ENGINE_VERSION` o `CALENDAR_VERSION` (CLAUDE.md). **Cifras y condiciones: contrastar con el BOE íntegro antes de implementarlas.**

### 2.3 La AEAT regala un emisor de facturas
La AEAT ofrece una aplicación gratuita «VERI*FACTU» (página actualizada el 19/11/2026): emite facturas, envía el registro a Hacienda y genera QR y PDF; no admite facturas simplificadas ni tiques, ni varios destinatarios, ni los regímenes 03, 05, 06 y 09, y **no permite exportar** los registros; se accede con certificado, DNIe o Cl@ve Móvil, y con apoderamiento específico (IZ862 e IZ863) si se actúa por otra persona [O, R18]. Para el autónomo que emite pocas facturas, el emisor gratuito existe. Un software de facturación de 8 a 15 €/mes tiene que justificarse por algo más (gastos, banco, impuestos, asesor).

### 2.4 Quién puede presentar modelos por un tercero
- **Colaboración social:** hace falta convenio con la AEAT. Para profesionales, **pertenecer a un colegio o asociación profesional con acuerdo firmado**, tener certificado electrónico y darse de alta en el censo de colaboradores sociales. La representación cubre solo la presentación telemática [O, R21]. El tipo 1 incluye colegios de abogados, de gestores y asociaciones de asesores fiscales [O, R20].
- **Apoderamiento:** quien no es colaborador social puede presentar por terceros mediante el **Registro de apoderamientos** [O, R21].
- **Notificaciones (DEHú):** para acceder a las del cliente hace falta apoderamiento en el trámite **GENERALNOT**, confirmado por el apoderado [O, R22]. La afirmación de un blog de que GENERALNOT no cubre las notificaciones de la Seguridad Social **no está verificada**.
- **Implicación:** el abogado ejerciente del equipo puede ser la vía (convenio del colegio), pero **que su colegio tenga convenio vigente de tipo 1 y que el alta en el censo se pueda hacer así es una comprobación pendiente.** El alta en el RETA por Import@ss y su representación (Sistema RED): **no verificado.**

---

## 3. Precios (30/11/2026, € sin IVA salvo indicación)

| Competidor | Plan | €/mes | Notas clave | Evidencia |
|---|---|---|---|---|
| **TaxDown** (autónomos) | STANDARD | 29,90 | Alta, trimestrales de IRPF e IVA, renta, IA 24 h y chat <24 h. **Permanencia mínima de 3 meses.** Base de IVA no indicada | [O] R2 |
| | PREMIUM | 59,90 | + gestor personal, WhatsApp prioritario, requerimientos incluidos, planificación | [O] R2 |
| | Renta (no autónomos) | 35 / 45 / 65 €/año | PRO / LIVE / FULL; sin planes para régimen foral | [O] R2 |
| **Declarando** | «Sin impuestos» Básico/Pro/Premium | 29,90 / 39,90 / 49,90 | Software + asesor; precios con plan anual; prueba de 7 días y devolución en 14 | [O] R1 |
| | «Con impuestos» Básico/Pro/Premium | 49,90 / 69,90 / 99,90 | Presentación incluida; la página es ambigua entre precio anual y mensual | [O] R1 (ambiguo) |
| **Taxfix** | Pro / Premium / Total | 49,90 / 69,90 / 99,90 | Anual: 41,60 / 58,25 / 83,25. Sin permanencia (reincorporarse antes de 4 meses exige pagar atrasos) | [O] R3 |
| **Xolo** | Lite / Local / Global / Premium | 15 / 39 / 59 / 99 | Lite **no presenta** impuestos. Renta como extra de +6 €/mes en Local y Global. Alta gratis si te quedas 6 meses. Solo mensual | [O] R9 |
| **Infoautónomos** | Asesoría para emprendedores | «desde 24,95» | IVA no incluido. No detalla planes ni renta | [O] R10 |
| **Abaq** | Único | 39 | Facturado por trimestres; no incluye renta | [T] R30 vía análisis previo |
| **Ayuda T Pymes** | Entrada / Plus | 29,95 / 59,95 | Renta solo en Plus; permanencia mínima de 3 meses | [T] R29 |
| **Billeo** | Por volumen | 65 / 80 / 150 | Sin permanencia; renta aparte desde 40 € | [T] R29, R30 (competidor) |
| **Quipu** | Starter / Solution / Premium | 17 / 30 / 59 | Anual: 134,40 / 240 / 470,40 €/año (10 meses de 12). **Asesoría opcional desde 80 €/mes.** Base de IVA no indicada | [O] R4 |
| **Cuéntica** | Facturación / Gestión / Fiscalidad | 9 / 19 / 29 | Sin permanencia, 15 días de prueba, 2 meses gratis en anual | [O] R5 |
| | Fiscalidad Tutelada | 59 | El equipo revisa la contabilidad trimestral y **presenta** | [O] R5 |
| **Contasimple** | Básico / Profesional / Ultimate | 0 / 12,95 / 19,95 | Etiquetas contradictorias en la página (10,95 y 15,95 con pago anual) | [O] R6 (ambiguo) |
| **Anfix** | Básico / Avanzado / Profesional | 5,99 / 14,99 / 29,99 | Con pago anual 4,99 / 12,49 / 24,99. Empresarial 69,99 y Premium 99,99 | [O] R7 |
| **Billin (TeamSystem Facturas)** | Básico / Pro / Ilimitado | 8 / 17 / 28 | Con pago anual 6,6 / 14 / 23 | [O] R8 |
| **Holded** | Plus / Básico | 15 / 29 | Promoción habitual del 50 % tres meses. Nóminas desde 5 €/empleado. **Web oficial no leída** | [B/T] R12 |
| **Qonto** (cuenta) | Starter / Basic / Smart / Premium | 0 / 9 / 19 / 39 | VeriFactu y lectura de recibos en todos los planes; sin presentación de impuestos | [O] R11 |
| **AEAT** | App VeriFactu | 0 | Solo emisión; sin gastos, sin exportación | [O] R18 |

**Lectura.**
- **Gestoría con presentación:** ancla de mercado de **29,90 a 49,90 €**, y casi todos esconden algo: permanencia (TaxDown 3 meses, Ayuda T Pymes 3 meses), compromiso anual (Declarando), renta aparte (Xolo, Abaq, Billeo) o preaviso de 30 días (Xolo).
- **Software:** de **5 a 30 €**. Cuéntica Gestión (19 € con banco PSD2) y Quipu Solution (30 €) marcan el listón de «software con banco».
- **El suelo creíble para un servicio con persona** está en 25–30 €/mes (Infoautónomos «desde 24,95», TaxDown 29,90, Ayuda T Pymes 29,95).

---

## 4. Matriz de funciones

Leyenda: **sí** = confirmado en página oficial [O]; **sí(T)** = según un tercero; **no** = la página lista el plan y no lo incluye; **n/m** = no mencionado (no se sabe).

| Función | TaxDown | Declarando | Taxfix | Xolo | Infoautón. | Quipu | Cuéntica | Contasimple | Anfix | Billin/TS | Qonto | AEAT app | **Nosotros hoy** |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Presentación de trimestrales | sí | sí | sí | sí (Local+) | sí | no (asesoría +80 €) | Tutelada | no | no | n/m | no | no | **no** |
| Renta incluida | sí | sí (Premium con asesor) | sí | extra +6 € | n/m | n/m | n/m | n/m | no | no | no | no | **no** |
| Facturación | sí(T) | sí | sí | sí | sí | sí | sí | sí | sí | sí | sí | sí (limitada) | registro manual |
| Facturas VeriFactu | n/m | sí | n/m | sí | n/m | sí | sí | n/m (una reseña dice «preparado») | sí | sí | sí | sí | no (§2.1) |
| Lectura de tickets/facturas (OCR) | n/m | sí (todos los planes) | n/m (escaneo de recibos) | gestión documental | n/m | sí (30/250/350 al mes) | n/m (buzón de correo) | 5 de prueba | sí (60–1.500 al año) | sí (5/50/250 al mes) | sí | no | construido, apagado hasta `DOCUMENT_AI_ENABLED=true` (docs/DOCUMENT-AI.md) |
| Banco conectado | n/m | desde Pro | n/m | n/m | n/m | desde Solution | desde Gestión (PSD2) | complemento de pago | sí | sí (2/4 cuentas) | es el banco | no | no |
| Conciliación | n/m | desde Pro | n/m | n/m | n/m | Solution/Premium | sí | n/m | sí | sí | n/m | no | no |
| Previsión de impuestos en vivo | n/m | sí | n/m | sí (tax forecast) | n/m | sí | n/m | n/m | n/m | n/m | n/m | no | **sí** (303 y 130 con tus facturas; reserva fiscal) |
| Calendario fiscal personal | n/m | n/m | n/m | n/m | n/m | n/m | sí (Fiscalidad) | n/m | n/m | n/m | n/m | no | **sí** (.ics) |
| Alertas | n/m | n/m | n/m | n/m | n/m | n/m | n/m | n/m | n/m | n/m | n/m | no | calendario |
| Asistente con IA | sí (Luz, 24 h) | chat con IA como primer contacto | n/m | n/m | n/m | Genius AI | n/m | n/m | n/m | n/m | agente + MCP (Starter y equipos) | no | «próximamente»; MCP público |
| App móvil | sí (iOS 4,68) | sí | sí (iOS 2,83) | n/m | n/m | sí (iOS 3,07) | n/m | n/m | n/m | sí | sí (iOS 4,68) | web | PWA |
| Chat con asesor | sí (<24 h) | sí (<24/2/1 h según plan) | sí | sí (Premium <24 h) | asesor asignado | email/chat/teléfono según plan | n/m | n/m | n/m | n/m | n/m | no | no |
| Notificaciones AEAT/DEHú | requerimientos (Premium) | Premium (lo gestiona el asesor) | n/m | n/m | n/m | n/m | n/m | n/m | n/m | n/m | n/m | no | no |
| Nóminas / laboral | no | no | Total (hasta 3) | n/m | n/m | importador de nóminas | n/m | n/m | Profesional+ (BETA) | n/m | no | no | no |
| Constitución de SL | n/m | n/m | sí(T) | n/m | n/m | n/m | n/m | n/m | n/m | n/m | no | no | no (servicio puntual previsto) |
| Alta de autónomo | sí | sí (7 d / 48 h) | sí | sí (de pago en Lite) | sí (PAE, 48 h) | gratis(T) | n/m | n/m | n/m | n/m | no | no | guía gratuita |
| Firma de documentos | n/m | n/m | n/m | n/m | n/m | n/m | n/m | n/m | n/m | n/m | n/m | no | no |
| API / integraciones | n/m | n/m | n/m | n/m | n/m | sí (Stripe, Zapier) | sí (API) | n/m | n/m | API (beta) | API + MCP | no | **API REST + MCP** |
| Garantías | antisanciones y ahorro mínimo (según plan, análisis previo) | antisanciones (facturas) y ahorro mínimo | n/m | n/m | n/m | n/m | n/m | n/m | n/m | n/m | n/m | – | previsto |

Fuentes por columna: R1–R11 y R18; App Store: R14; garantías de TaxDown y Declarando: R1 y `docs/COMPETITIVE-ANALYSIS.md`. Las celdas «n/m» deben entenderse como **no encontrado en la página**; un registro de prueba (mystery shopping) las resolvería. Funciones fuera de ámbito, no anotadas: facturación multidivisa e IVA intracomunitario (Xolo Global).

---

## 5. Qué odian y qué aman los usuarios

### 5.1 Valoraciones (30/11/2026)

| Empresa | Trustpilot | Opiniones | 1★ | Dato adicional |
|---|---|---|---|---|
| TaxDown | 4,3 | 9.937 | 12 % | App Store (renta) **4,68** con 16.916 valoraciones |
| Declarando | 4,3 | 4.119 | **25 %** | 68 % de 5★. Polarizada |
| Holded | 4,2 | 2.463 | 8 % | App Store **4,54** con 611 |
| Xolo | 4,0 | 530 | 17 % | El perfil mezcla países |
| Quipu | 4,3 | 311 | 11 % | App Store **3,07** con 73 |
| Contasimple | **3,5** | 137 | **33 %** | Muchas quejas recientes de rendimiento |
| Billin (TS Facturas) | 3,5–3,7 | 89 | 19 % | Solo 5 opiniones en 12 meses |
| Anfix | 4,5 | 60 | 12 % | Solo 1 en 12 meses |
| Cuéntica | 4,9 | 199 | 1 % | Solo 2 en 12 meses |
| Infoautónomos | 4,5–4,7 | 745 | 8 % | La página muestra dos cifras |
| Qonto | n/m | n/m | n/m | App Store **4,68** con 1.374 |
| Abaq | n/m | n/m | n/m | App Store **4,59** con 39 |
| Taxfix | 4,1 | 1.222 | 14 % | App Store **2,83** con 23. Trustpilot de `docs/COMPETITIVE-ANALYSIS.md` (mismo día) |
| App de la AEAT | – | – | – | App Store **3,18** con 1.777 |

Fuentes: R13 (Trustpilot) y R14 (App Store).

### 5.2 Dolores con evidencia

| # | Dolor | Evidencia (resumen de reseñas; sin citas literales) | Quién | Qué hacer nosotros |
|---|---|---|---|---|
| 1 | **Respuesta lenta, chatbot como primera barrera, poca ayuda en casos complejos** | Declarando: respuestas lentas, ayuda limitada en lo complejo, frustración con el chatbot de IA. TaxDown: trato impersonal y lento. Holded: soporte lento, basado en chat y sin teléfono. Xolo: correo genérico y lento en lo complejo | Declarando, TaxDown, Holded, Xolo [R13] | SLA humano medido y público (F5); la IA cita fuentes y deriva (F8) |
| 2 | **Sorpresas de precio: cobros extra, renovaciones, preavisos y cobros tras la baja** | Declarando: cambios de plan y cargos inesperados. Xolo: preaviso de 30 días y cobros tras la baja. Contasimple: renovación automática tras cancelar. Anfix: subida de precio sin aviso y reembolso anual denegado. Holded: precio de renovación discutido y funciones cobradas aparte. Infoautónomos: queja de un plan caro vendido sin explicar. Cuéntica Tutelada: hay que pagar los meses anteriores del año | 7 empresas [R13] | Precio mensual, baja en un clic, lista pública de «qué no incluye» (§8) |
| 3 | **Errores cuyo coste paga el cliente** | TaxDown: declaraciones con errores que acaban en reclamación de la AEAT y dudas sobre si aportan algo más que el borrador. Cuéntica (1 reseña): facturas borradas y declaración presentada mal, con cobro adicional por corregirla | TaxDown, Cuéntica [R13]; Taxfix en análisis previo | **Garantía de exactitud** con proceso público (F5) |
| 4 | **Fiabilidad del software** | Contasimple: errores, lentitud al guardar y caídas tras una actualización; interfaz anticuada. Billin: fallos y caídas recurrentes. Anfix: la sincronización bancaria «nunca funcionó bien». Quipu: problemas puntuales de acceso | Contasimple, Billin, Anfix, Quipu [R13] | Pocas funciones, muy probadas; página de estado; las pruebas e2e ya existentes |
| 5 | **Ventas con subvención (Kit Digital) que acaban en cobros** | Billin: varios usuarios dicen haber sido engañados en ventas ligadas al Kit Digital y cobrados al denegarse la ayuda. Guiafiscal cuenta Kit Digital como tema más frecuente (16 de 40) en una muestra de quejas de Declarando [T] | Billin, Declarando [R13, R29] | No vender con subvención sin condiciones claras; **no** es un hueco de producto |
| 6 | **Falta de continuidad y seguimiento** | Declarando: poca continuidad en el seguimiento personal. Infoautónomos: el contacto se apaga tras contratar y las herramientas se perciben confusas | Declarando, Infoautónomos [R13] | Asesor estable y ficha viva del cliente |
| 7 | **Migrar es doloroso** | Holded: al pasar de autónomo a sociedad no se podían importar clientes ni inventario | Holded [R13] | Importador (F9) y migración de autónomo a SL sin perder datos |
| 8 | **Casos internacionales y multiactividad** | Xolo: soporte flojo en fiscalidad internacional. Quipu: multidivisa limitada | Xolo, Quipu [R13] | **Fuera de ámbito** (derivar a ECC); la multiactividad nacional sí, en Asesor Plus |
| 9 | **Planes que prometen y luego exigen subir de plan** | Declarando: funciones prometidas que exigen un plan superior (análisis previo) | Declarando [análisis previo] | Tabla de planes con límites a la vista |

### 5.3 Qué valoran
Facilidad de uso (casi todos), asesores concretos con nombre y cercanía (Declarando, Infoautónomos), soporte rápido (Quipu, Holded, Cuéntica, Xolo), lector de gastos (Quipu, Billin), acompañamiento en los primeros meses (Xolo, Anfix) y un alta de autónomo sin fricción (Infoautónomos, Xolo) [R13]. **Es lo que no hay que perder:** la sencillez y las personas con nombre.

---

## 6. Lo que tenemos y brechas

**Estado hoy** (de `src/content/pricing.ts`, `docs/PROGRESS.md` y `src/app/app/*`; no he ejecutado la aplicación):
- Calculadoras públicas (más de 20), calendario fiscal en .ics, API REST, servidor MCP, glosario y guías con fuentes.
- Área privada: registro **manual** de facturas, cifras del 303 y del 130, reserva fiscal, libros de ingresos y gastos con descarga CSV, página de integraciones de IA.
- **Anunciado, no disponible:** lectura automática de facturas y asistente fiscal con fuentes (los dos con IA, fuera de esta ola). ~~Informes, alertas y guardar simulaciones~~ **hechos** (ver «Estado de implementación» en §7). Stripe cerrado hasta `BILLING_ENABLED=true`. Servicio profesional y presentación **sin habilitar**.
- **Incoherencia detectada:** `pricing.ts` sigue listando «Libros registro exportables» como «próximamente» (plan Digital), pero `docs/PROGRESS.md` los da por integrados (fase 3). Hay que alinear una de las dos fuentes antes de abrir cobros.

**Brechas frente al mercado (ordenadas por daño comercial)**
1. **No presentamos modelos** (todos los planes «con impuestos» de los competidores sí). Sin esto no se vende el plan con asesor.
2. **Sin lectura automática de facturas** (Quipu, Declarando, Anfix, Billin y Qonto la tienen).
3. **Sin banco conectado** (Cuéntica, Quipu, Anfix, Declarando y Billin).
4. **Sin humano en el circuito** (chat con asesor, SLA).
5. **Sin facturación propia.** Deliberado: ver §2.1 y §2.3. No es una brecha que convenga cerrar ya.
6. **Sin app móvil nativa.** Hay PWA. TaxDown, Qonto y Holded tienen valoraciones de 4,5 o más en App Store, así que la expectativa es alta. La captura con cámara dentro de la PWA basta de momento.

**Ventajas que ya tenemos y casi nadie tiene:** motor fiscal determinista con fuentes y versiones (base de F3), API y MCP públicos (Qonto es el único competidor que he visto con un MCP, y no es de fiscalidad), calendario personal, reserva fiscal como concepto central y libros en el formato de la AEAT.

---

## 7. Backlog priorizado

**Método de puntuación** (escala 1–5): **Valor = 2×Impacto + 2×Diferenciación + Encaje con el ámbito**; **Coste = Esfuerzo + Coste de servir** (1 = barato, 5 = caro). **Prioridad = Valor / Coste.** Todas las funciones pasan el filtro de ámbito (BUSINESS-SCOPE); «Encaje» baja si exige una operativa que no controlamos (RETA, laboral). Las puntuaciones son juicio propio, no datos medidos: sirven para ordenar y discutir.

| Orden | ID | Función | Imp. | Dif. | Enc. | Esf. | Serv. | Prioridad |
|---|---|---|---|---|---|---|---|---|
| 1 | F1 | Panel «tu dinero vs. Hacienda» + calendario con importes | 5 | 4 | 5 | 2 | 1 | 7,7 |
| 1 | F3 | «¿Por qué esta cifra?» | 4 | 5 | 5 | 2 | 1 | 7,7 |
| 3 | F4 | Asistente de decisiones 2027 (RDL 43/2026) | 4 | 4 | 5 | 2 | 1 | 7,0 |
| 4 | F9 | Importador y migración | 3 | 3 | 5 | 2 | 1 | 5,7 |
| 5 | F2 | Bandeja de facturas inteligente | 5 | 3 | 5 | 3 | 1 | 5,3 |
| 6 | F6 | Escudo AEAT | 5 | 4 | 5 | 3 | 3 | 3,8 |
| 7 | F8 | Asistente fiscal con fuentes | 4 | 3 | 5 | 3 | 2 | 3,8 |
| 8 | F16 | Conector Qonto/Finom por API | 2 | 3 | 4 | 3 | 1 | 3,5 |
| 9 | F5 | Presentación con garantía y SLA | 5 | 4 | 5 | 4 | 3 | 3,3 |
| 10 | F12 | Firma de encargo y autorizaciones | 3 | 1 | 5 | 2 | 2 | 3,3 |
| 11 | F7 | Banco por PSD2 y conciliación | 4 | 2 | 5 | 4 | 2 | 2,8 |
| 11 | F10 | Alta/baja y cambios censales guiados | 4 | 2 | 5 | 3 | 3 | 2,8 |
| 13 | F11 | Renta del autónomo incluida | 4 | 2 | 5 | 4 | 3 | 2,4 |
| 14 | F15 | Constitución de SL (servicio puntual) | 3 | 2 | 4 | 3 | 3 | 2,3 |
| 15 | F13 | Emisor VeriFactu propio | 3 | 1 | 4 | 5 | 2 | 1,7 |
| 16 | F14 | Nóminas y gestión laboral | 3 | 2 | 4 | 5 | 4 | 1,6 |

**Matiz de camino crítico:** F5 puntúa 9.º, pero es **la función que justifica el plan con asesor** y tiene los plazos más largos (convenio, seguro, hoja de encargo). Se empieza **en paralelo** con las funciones de software: el trabajo no técnico (§9) no compite con el desarrollo.

### Estado de implementación (ola sin IA, rama worktree-agent-ad378c2d46fa0a05c, motor 0.6.1)

| ID | Estado | Qué hay |
|---|---|---|
| F1 | **Hecho** | Panel «Tu dinero frente a Hacienda» en /app: IVA, 130 del trimestre e IRPF de la renta frente a lo tuyo, próximos plazos con importe estimado (303 y 130; el resto sale «sin importe estimado») y aviso de regularización de la cuota del RETA con la base elegida en Ajustes. Cálculo en el motor (`calculateMoneySplit`, `calculateRetaRegularization`). Sin custodia de fondos. Pendiente del RDL 43/2026 (pagos a cuenta de 2027). |
| F3 | **Hecho** | «¿Por qué esta cifra?» (details/summary, sin scripts) en cada cifra del 303, el 130, la reserva, la cuota y el panel, con qué es, fórmula, cifras de las que depende y precepto. Textos en `packages/tax-engine/src/modules/explain.ts`, versionados con el motor. No cubre aún el 111, el 115 ni los gastos rechazados o parciales de una factura concreta. |
| F9 | **Hecho (con reserva)** | /app/importar/: CSV con mapeo de columnas, plantillas AEAT, Quipu, Holded, Cuéntica y Billin, vista previa con errores por fila, duplicados (en el archivo y contra lo registrado), mismo camino que el alta manual. **Solo el formato AEAT está contrastado**; las otras cuatro plantillas usan nombres de columna habituales sin verificar con una exportación real. Sin XLSX (solo CSV). |
| F10 | **Versión ligera** | Lista interactiva pública /alta-baja-cambios-autonomo/ (alta, modificaciones censales y baja; 036 y RETA; plazos y fuentes). No arma el 036 ni presenta nada. |
| — | **Hecho** | Guardar simulaciones (tabla `simulations` ya existente), informes trimestral y anual imprimibles con CSV, alertas personalizadas dentro de la app y con VALARM en un .ics propio. |
| F2, F8 | Fuera de esta ola | Llevan IA. |
| F5, F7, F13, F14, F16 | Fuera de esta ola | Exigen trámites legales o servicios de pago. |
| F4 | **Hecho (sin IA)** | Ver «Estado F4 y F11-lite» al final: asistente público y versión con tus datos. |
| F11 | **Versión ligera** | /app/renta/ y guía /renta-autonomo/. Sin borrador de la AEAT, sin deducciones autonómicas ni presentación. |
| F6, F12, F15 | No abordados | Siguen en el backlog. |

### Olas sugeridas
- **Ola 0 (empezar ya, sin código):** trámites de F5 (convenio de colaboración o apoderamiento, seguro de responsabilidad civil, hoja de encargo), decisión sobre el proveedor de lectura con IA y revisión del encaje RGPD, alta del proveedor de pagos en modo prueba.
- **Ola 1 (software barato, alto valor):** F1, F3, F4, F9, F2.
- **Ola 2 (humano y confianza):** F12, F6, F8, F5 (con un cupo pequeño de clientes).
- **Ola 3 (banco y servicios):** F16 y F7, F10, F11 (campaña de renta), F15.
- **No ahora:** F13 y F14.

### Fichas

**F1. Panel «tu dinero vs. Hacienda» + calendario con importes (Ola 1).** Pantalla principal del área privada con el saldo estimado dividido en tres partes: IVA que no es tuyo, IRPF y cuota de autónomos a provisionar, y dinero disponible, calculado por el motor con las facturas registradas (hoy el panel ya calcula el 303 y el 130 del trimestre y una reserva). Se añade la línea temporal: cada modelo con importe estimado, fecha, estado (simulación, borrador, revisado, presentado) y justificante, más el aviso de regularización de la cuota del RETA con los rendimientos reales. Debe reflejar el régimen que aplique al usuario desde 2027 (pagos a cuenta de abril, julio y octubre si opta por la declaración anual del IVA). La fase 1 es solo cálculo y visualización: **no se custodian fondos.** Dependencias: motor al día con el RDL 43/2026 (subir `ENGINE_VERSION` o `CALENDAR_VERSION`); ninguna de pago. «Apartar el dinero» en una subcuenta real exigiría un partner con licencia (entidad de pago o de crédito) y queda fuera de este backlog.

**F3. «¿Por qué esta cifra?» (Ola 1).** Botón en cada línea del 303, el 130, el 111 y el 115, y en cada gasto rechazado o parcial, que abre una explicación en lenguaje llano con la referencia a la norma (LIVA, LIRPF, reglamentos) y la fecha de la fuente, tomadas del registro de fuentes del motor; muestra también las facturas que componen la cifra (trazabilidad exigida por el encargo). Responde a la queja de «solo pasan el borrador» y es difícil de copiar sin un motor con fuentes. Dependencias: ninguna de pago. Requiere revisión humana del texto de cada explicación: no se genera por IA en tiempo real para cifras, se redacta una vez y se versiona junto con el motor.

**F4. Asistente de decisiones 2027 (Ola 1, con plazos).** Cuestionario corto con los datos del usuario que le dice, con cifras, qué le conviene en cada decisión: opción por el método de cuota para el pago fraccionado (declaración censal de diciembre), opción por el régimen de declaración anual del IVA (marzo de 2027), módulos o estimación directa, y simulador de autónomo o sociedad (ya existe una herramienta pública). Se presenta como alerta con fecha en el calendario («te quedan 12 días para decidir»). Es a la vez contenido SEO de alto interés y una razón para abrir cuenta. Dependencias: lectura **íntegra** del BOE y confirmación de la convalidación antes de publicar cifras (aquí solo hay un extracto, ver §2.2); el abogado revisa el aviso legal; sin servicios de pago.

**F9. Importador y migración (Ola 1).** Subida de CSV o XLSX exportados por Quipu, Holded, Cuéntica, Billin, Contasimple y Anfix, y de libros registro con el formato de la AEAT, con mapeo guiado y vista previa antes de confirmar, avisos de lo que no se pudo importar e informe final. Ayuda a ganar clientes de competidores con quejas de fiabilidad y precio, y a quienes dejan una gestoría. Dependencias: ejemplos reales de las exportaciones de cada herramienta (pedir cuentas de prueba; **no verificado** que cada una permita exportarlo todo); sin servicios de pago.

**F2. Bandeja de facturas inteligente (Ola 1).** El usuario sube una foto o un PDF, o reenvía un correo a una dirección propia. Un modelo de visión extrae emisor, NIF, fecha, número, base, tipo, cuota, retención y total, con nivel de confianza por campo; detecta duplicados y rectificativas; y propone categoría y deducibilidad con semáforo (verde, ámbar, rojo) y **motivo** (alimenta F3). Nunca se marca como deducible un gasto dudoso (regla del encargo). Con un modelo pequeño primero y uno mayor solo para los casos de baja confianza, el coste estimado es de unos 0,002 € por documento (§8). El reenvío por WhatsApp queda para después (API de pago de Meta, **precio no verificado**). Dependencias de pago: API de modelos (por uso); el almacenamiento ya está en Supabase. **Legal:** contrato de encargado del tratamiento y transferencias internacionales. La página de precios de Anthropic muestra enrutamiento global o US; la residencia exclusiva en la UE no aparece (los endpoints regionales de Bedrock y Vertex sí existen, con un 10 % de recargo) [R23]. **Decisión del titular antes de enviar datos reales a un proveedor.**

**F6. Escudo AEAT (Ola 2).** Tres piezas: (1) guía para activar los avisos de la sede por correo y SMS; (2) para clientes con asesor, apoderamiento **GENERALNOT** para que una persona del equipo vea las notificaciones y las suba al expediente; (3) subida del requerimiento o la notificación en PDF y una explicación en lenguaje llano con plazo, documentos que piden y fecha límite en el calendario, con escalado a un abogado. Entre los competidores, solo Premium (Declarando, TaxDown). Dependencias: apoderamiento por cliente (§2.4); consentimiento y base legal para tratar datos de la AEAT; abogado que asume los escritos. **No he encontrado una API pública para leer la DEHú de un tercero**: se trataría de acceso manual con apoderamiento (que exista una vía automatizable no está verificado). Coste de servir medio-alto por horas humanas: incluir un número de requerimientos al año en Asesor Plus.

**F8. Asistente fiscal con fuentes (Ola 2).** Asistente con recuperación sobre fuentes oficiales y nuestras guías, que usa el motor para los cálculos, ve el contexto autorizado del cliente, cita norma y fecha, reconoce la incertidumbre y **ofrece escalar a una persona** con un clic (en los planes con asesor, la respuesta humana sale con el SLA). Se identifica siempre como IA y se comunica como apoyo, no como primera barrera: es la queja n.º 1. Dependencias de pago: API de modelos. Con un modelo pequeño (70 %) y uno mayor (30 %), el coste medio es de unos 0,0045 € por mensaje (§8); los límites por plan existentes (150/600/1.000) son sostenibles. Seguridad: defensa ante inyección de instrucciones en documentos subidos (encargo §14).

**F16. Conector Qonto/Finom por API (Ola 3).** Alternativa al agregador PSD2 para el banco, para quienes ya tienen cuenta en un neobanco con API. Qonto anuncia API y sincronización de cuentas externas en todos sus planes de autónomos [O, R11]; los términos de uso, la autorización del cliente y si la API permite que un tercero lea los movimientos del cliente por OAuth son **no verificados**. Permite un primer banco conectado sin cuota fija de agregador. Si no hay vía, se pasa a F7.

**F5. Presentación con garantía de exactitud y SLA (Ola 0 trámites, Ola 2 producto).** Flujo con los estados del encargo: simulación, borrador generado, declaración revisada, autorizada por el cliente, presentada, justificante oficial recibido. Nunca se muestra «presentada» sin justificante. Garantía pública: si el error es nuestro, asumimos recargo e intereses, con proceso y plazo publicados y exclusión clara de errores por datos mal facilitados. SLA humano con medición real en la web (por ejemplo, primera respuesta en 4 h laborables como objetivo a validar con la capacidad real). Dependencias: convenio de colaboración social o apoderamiento (§2.4); seguro de responsabilidad civil profesional dimensionado y condiciones de la garantía redactadas por el abogado; hoja de encargo; certificado electrónico; asesor con capacidad (§8). **Servicio no activable sin esos trámites** (CLAUDE.md y encargo §15).

**F12. Firma de encargo y autorizaciones (Ola 2).** Firma electrónica de la hoja de encargo, el apoderamiento y los consentimientos de datos, con registro de prueba (sello de tiempo, huella del documento, IP y consentimiento versionado). Para empezar basta una firma electrónica simple propia; si hace falta una firma avanzada o con un tercero, hay proveedores de pago (**precios no verificados**). El abogado decide el nivel exigible por documento. Habilita F5, F6 y F10.

**F7. Banco por PSD2 y conciliación (Ola 3).** Conexión con el banco del cliente mediante un agregador autorizado, categorización que aprende de las correcciones y emparejamiento automático ticket–movimiento con un clic de confirmación. Cuéntica (desde 19 €), Quipu (desde 30 €), Anfix y Billin ya lo tienen, así que es paridad y no diferenciación, pero la reserva fiscal y el semáforo de gastos mejoran mucho con ello. Coste: un extracto de buscador sitúa GoCardless Bank Account Data en 50 requisiciones gratuitas al mes y, después, 100 €/mes más 0,25 € por requisición y mes [B, R27]; **no se pudo confirmar en la página oficial**, y GoCardless está en proceso de adquisición por Mollie, así que las condiciones pueden cambiar. Enable Banking ha pasado a precio por presupuesto desde abril de 2026 [B]. Dependencias: proveedor de pago; contrato de encargado; reautorización periódica del usuario (periodicidad vigente: no verificada).

**F10. Alta, baja y cambios censales guiados (Ola 3).** Asistente que arma el 036 con los datos del usuario, la elección de epígrafe, el régimen y la tarifa plana, y deja la presentación en manos del cliente (o del asesor si tiene plan). El alta suele ser gratuita con los planes con asesor del mercado [T, R29] y es el cluster de mayor CPC (4,6–8,2 €, DinoRANK en el análisis previo), así que sirve de gancho. Dependencias: apoderamiento y, para el RETA por Import@ss, la representación en la Seguridad Social (**no verificada**). El 036 se publica solo como guía hasta que las casillas por página estén contrastadas (`docs/PROGRESS.md`).

**F11. Renta del autónomo incluida (Ola 3).** Borrador del IRPF a partir de los datos del año ya registrados, con comprobación de deducciones y presentación por el equipo en los planes con asesor. Es estacional (abril–junio) y el área más fuerte de TaxDown (App Store 4,68), así que el objetivo es **paridad** para el autónomo que ya tiene sus datos con nosotros, no competir en la renta del asalariado. Dependencias: F5; no he verificado una API pública para importar datos fiscales de la AEAT.

**F15. Constitución de SL (Ola 3, servicio puntual).** Simulador autónomo/SL (existe) más un servicio con precio cerrado cuando el simulador lo recomienda, con el abogado y la notaría en un paquete a presupuesto. No es suscripción. Dependencias: habilitación profesional y precios de notaría y registro (**no verificados**).

**F13. Emisor de facturas VeriFactu propio (no ahora).** Ver §2.1 y §2.3. Coste legal y técnico alto (declaración responsable, QR, encadenado, remisión, evolución de las especificaciones) y valor decreciente con la app gratuita de la AEAT y el plazo de 2028. Alternativa barata: registrar facturas emitidas con cualquier sistema (importación F9) y un **comprobador gratuito** de «¿tu software cumple?» como pieza SEO.

**F14. Nóminas y gestión laboral (no ahora).** Segmento pequeño (autónomos con 1–3 empleados), responsabilidad laboral alta y horas humanas. Taxfix Total (99,90 €) lo incluye hasta 3 empleados [O, R3]; Anfix tiene «Laboral» en BETA [O, R7]. Mejor un partner o derivar; mientras tanto, la calculadora de coste de contratar (existe) y los modelos 111 y 190 en Asesor Plus.

---

## 8. Precios y economía unitaria

### 8.1 Supuestos (propios salvo donde se cita)

| Supuesto | Valor | Origen |
|---|---|---|
| Cambio | 1 USD = 0,92 € | **Supuesto** |
| Pasarela de pago | 1,5 % + 0,25 € por tarjeta estándar del EEE; Stripe Billing 0,7 % del volumen | Verificado en R24 (acc. 30/11/2026); el 0,7 % de Billing puede no aplicar según contrato |
| Base de cálculo del pago | Precio sin IVA × 1,21 (el cliente paga el IVA, que se ingresa aparte) | **Supuesto** |
| Modelos de IA | Haiku 5.5: 0,10 / 0,50 USD por millón de tokens (entrada/salida). Sonnet 5.5: 2 / 10. Lectura de caché de Sonnet 5.5: 0,10. Los modelos 4.7 y posteriores generan ≈ 30 % más tokens para el mismo texto | Verificado en R23 (acc. 30/11/2026) |
| Tokens por documento (visión) | 1.600 de imagen + 800 de instrucciones de entrada; 400 de salida; ×1,3 por el tokenizador | **Supuesto** |
| Mezcla de lectura de documentos | 85 % con Haiku, 15 % reintentados con Sonnet → 0,0021 € por documento | Cálculo propio |
| Mensaje del asistente | 6.000 tokens de contexto (la mitad en caché) y 500 de salida; 70 % Haiku y 30 % Sonnet → ≈ 0,0045 € de media (Haiku 0,0007 €, Sonnet 0,0135 €) | Cálculo propio sobre supuestos |
| Infraestructura | Supabase Pro desde 25 USD/mes (8 GB de disco, 100 GB de archivos y 250 GB de transferencia incluidos). Total fijo de **150 €/mes** (hospedaje, correo, monitorización, copias) → 0,15 €/usuario con 1.000 usuarios | Supabase verificado en R25; el total fijo es un **supuesto** |
| Banco PSD2 | 0,25 € por cuenta y mes (más 100 €/mes fijos si se supera el nivel gratuito, no incluidos en la tabla) | Extracto no confirmado (R27) |
| Coste de soporte no asesor | 20 €/h con coste laboral cargado | **Supuesto** |
| Coste de asesor | 26 €/h cargado (≈ 45.000 €/año ÷ 1.700 h productivas) | **Supuesto** |
| Tiempo de asesor por cliente Esencial | 170 min/año (4 revisiones de 25 min + 40 min de renta + 30 min de consultas) en uso medio; 330 min/año en uso intensivo | **Supuesto, el más sensible** |
| «Uso medio» / «uso intensivo» | 40 % / 100 % de los límites de cada plan | **Supuesto** |

### 8.2 Contribución por cliente y mes (antes de adquisición, estructura fija, seguro y garantía)

| Plan | Precio | Coste uso medio | **Contribución** | Margen | Coste uso intensivo | Contribución | Margen |
|---|---|---|---|---|---|---|---|
| Digital | 9,90 | 1,23 | **8,67** | 88 % | 2,07 | 7,83 | 79 % |
| Pro | 19,90 | 2,80 | **17,10** | 86 % | 5,34 | 14,56 | 73 % |
| Asesor Esencial (propuesto) | 29,90 | 9,07 | **20,83** | 70 % | 17,19 | 12,71 | 42 % |
| Asesor Esencial a precio rebajado | 24,90 | 8,93 | 15,97 | 64 % | 17,06 | 7,84 | 31 % |
| Asesor Plus (propuesto) | 49,90 | 13,52 | **36,38** | 73 % | 25,81 | 24,09 | 48 % |

El Plus se calcula con el mismo método, 1,5 veces las horas de asesor del Esencial (255 y 495 min al año) y los límites de 300 documentos y 1.000 mensajes del plan «Con asesor» actual. Es una estimación más gruesa que las demás filas.

**Desglose del Esencial a 29,90 € con uso medio:** pasarela 1,05 + lectura de documentos 0,13 + IA 1,09 + banco 0,25 + infraestructura 0,15 + soporte 0,27 + **asesor 6,14** = 9,07 €.

**Qué dicen los números**
- **El asesor es el 68 % del coste** del plan Esencial con uso medio y el 69 % con uso intensivo. La IA y la infraestructura apenas mueven el resultado. Por eso la IA debe ahorrar tiempo de asesor, no sustituirlo.
- **Sensibilidad:** con el Esencial a 29,90 € y el resto de costes en uso intensivo (5,27 €), el margen se anula con unas **11,4 h de asesor por cliente y año** y baja al 50 % con unas **4,5 h al año**. A 24,90 € los límites son 9,1 h y 3,4 h. **Medir las horas reales desde el primer cliente es obligatorio.**
- **Usar solo el modelo mayor para todo el asistente** costaría unos 2,0 € al mes en el plan Digital si se agotan los 150 mensajes (el 20 % del precio), frente a 0,68 € con la mezcla propuesta. Conviene el modelo pequeño por defecto.
- **Gratis:** unos 0,04–0,15 € por usuario y mes (10 mensajes del asistente más almacenamiento); con 10.000 usuarios gratuitos serían unos 400–1.500 € al mes si se mantienen los límites.

### 8.3 Adquisición y punto de equilibrio (muy aproximado)
- **La adquisición de pago no sale en Digital.** Con un coste por clic de 5,72 € para «gestoría autónomos online» (DinoRANK, análisis previo) y una conversión **supuesta** del 3 % de visita a cliente, el CAC es de ≈ 190 €: casi igual que el valor de vida del Digital (≈ 8,67 € ÷ 4 % de baja mensual **supuesta** = 217 €) y muy por encima del tercio habitual. El crecimiento tiene que venir de herramientas gratuitas, SEO y derivación. Esto cuadra con la estrategia existente.
- **Valor de vida (bajas supuestas del 4 %, 3,5 % y 2,5 % mensual):** Digital ≈ 217 €, Pro ≈ 489 €, Esencial ≈ 833 €.
- **Punto de equilibrio ilustrativo:** con una mezcla del 55 % Digital, 25 % Pro y 20 % Esencial, la contribución media es de ≈ 13,2 € por cliente y mes. Con 5.000 €/mes de costes fijos **supuestos** (seguro, herramientas, parte del soporte y marketing mínimo) hacen falta ≈ 380 clientes de pago; con 8.000 €, ≈ 600.
- **Capacidad:** a 2,8 h de asesor por cliente y año, una persona a tiempo completo (≈ 1.700 h) atiende ≈ 600 clientes del plan Esencial. Con los picos (enero, abril–junio, julio, octubre) hay que **limitar las plazas** y abrir lista de espera antes que degradar el SLA.

### 8.4 Recomendación de precios (hipótesis a validar; `PRICING_APPROVED` sigue cerrado)

| Plan | Mensual | Anual | Cambio frente a `pricing.ts` |
|---|---|---|---|
| Gratis | 0 | 0 | Sin cambios |
| Digital | 9,90 | 99 | Sin cambios; añade el «por qué» (F3), los libros y las decisiones 2027 (F4) |
| Pro | 19,90 | 199 | Sin cambio de precio; el contenido pasa a banco conectado (F16 o F7), alertas AEAT (F6) y lectura de 150 documentos |
| **Asesor Esencial** | **29,90** | **299** | **Nuevo.** Sustituye a «Con asesor desde 39,90». Incluye trimestrales y anual, renta individual, alta gratis, chat humano con SLA y garantía de exactitud. Límites: una actividad, hasta 60 facturas por trimestre y sin empleados. Sin permanencia |
| **Asesor Plus** | **49,90** | **499** | **Nuevo.** Varias actividades o tipos de IVA, hasta 3 empleados con modelos 111 y 190 (no nóminas), requerimientos incluidos (dos al año) y llamada trimestral |

**Por qué estos números**
- **Digital a 9,90 €** queda por debajo de Billin Pro (17 €), Anfix Avanzado (14,99 €) y Contasimple Profesional (12,95 €), con 30 lecturas al mes, reserva y «por qué». Es defendible si F2 y F3 llegan. **Hoy no lo es:** sin lectura automática, el plan se parece a un registro manual. No abrir el cobro hasta F2.
- **Pro a 19,90 €** iguala el listón de Cuéntica Gestión (19 €, con PSD2) y baja de Quipu Solution (30 €).
- **Esencial a 29,90 €** iguala a TaxDown Standard (29,90 € con permanencia de 3 meses) y a Ayuda T Pymes (29,95 €), y baja de Declarando (49,90 €), Taxfix (49,90 €), Xolo (39 €, sin renta) y Abaq (39 €, sin renta). **Gana por contenido y reglas** (renta incluida, sin permanencia, garantía), no por ser el más barato. **No recomiendo bajar a 24,90 € hasta tener horas reales:** con uso intensivo el margen es del 31 %.
- **Reglas de precio transparente** (ataca la queja n.º 2): cobro mensual, baja en un clic con efecto a fin de periodo y sin preaviso, precios con y sin IVA, **lista pública de «qué no incluye» con precio cerrado**, congelación del precio durante 12 meses (ya existe el «precio de lanzamiento») y ninguna subida de plan automática.
- **Servicios puntuales (hipótesis a validar):** requerimiento suelto de 49 a 149 € (TaxDown cobra 50–239 € según el análisis previo); renta suelta de 29 a 49 € (TaxDown 35–65 €/año [R2]); constitución de SL a presupuesto.
- **Alta de autónomo:** gratuita con cualquier plan con asesor (norma del mercado [T, R29]) y guiada gratis en la web.
- **Límites del asistente:** mantener los de `pricing.ts`, con el modelo pequeño por defecto. Los 600 mensajes de Pro son sostenibles (≈ 2,7 € si se agotaran con la mezcla propuesta).

---

## 9. Dependencias de pago y requisitos legales

Nada de esto se activa sin orden expresa del titular (CLAUDE.md).

| Dependencia | ¿De pago? | Detalle | Estado |
|---|---|---|---|
| Colaboración social o apoderamiento | Gestión; posible cuota colegial | Convenio vía colegio con acuerdo (tipo 1) y alta en el censo, o apoderamiento por cliente [R20–R22] | **Pendiente**; confirmar con el colegio del letrado |
| Seguro de responsabilidad civil profesional | Sí | Condición de la garantía de exactitud | **Pendiente**; pedir presupuesto |
| Hoja de encargo y condiciones de la garantía | Honorarios jurídicos | Redactadas por el abogado, sin atribuirle titulación que no tenga (encargo §15) | **Pendiente** |
| Certificado electrónico | Posible coste | Necesario para presentar [R21] | **Pendiente** |
| Modelo de lectura de documentos y asistente | Sí (por uso) | R23; ver §8 | Contrato de encargado y transferencias internacionales: **decidir** |
| Agregador bancario PSD2 | Sí (cuota fija más variable) | R27 no confirmado; riesgo por la compra de GoCardless por Mollie | Pedir presupuesto |
| Pasarela de pago (Stripe) | Comisión por transacción | R24 | Código hecho, cobro cerrado |
| Base de datos y archivos (Supabase Pro) | Sí | R25 | **Proyecto Supabase pendiente** según `docs/PROGRESS.md` |
| Firma electrónica con tercero | Posible | F12; precios no verificados | A decidir |
| API de mensajería (WhatsApp, SMS) | Sí (por mensaje) | F2 y F6; precios no verificados | Dejar para después |
| VeriFactu (solo si emitimos facturas) | Declaración responsable y riesgo de sanción | §2.1 | **No emitir**; consultar al abogado el encaje de `/app/facturas` |
| RGPD | Evaluación de impacto si procede | Datos bancarios y de identificación, requerimientos de la AEAT | **Pendiente**; no entrenar con datos de clientes (encargo §14) |
| Aislamiento de datos entre marcas | – | Datos separados de ECC (BUSINESS-SCOPE) | Vigente |

---

## 10. Amenazas y qué vigilar

1. **Los grandes ya tienen IA y banco.** TaxDown (asistente «Luz» según su web [B]; 4,68 en App Store con 16.916 valoraciones) y Declarando (IA 24 h) llevan ventaja de marca y de adquisición. Ante ellos no competimos en tamaño sino en reglas (precio claro, garantía, explicación).
2. **Neobancos que absorben la contabilidad.** Qonto incluye VeriFactu, lectura de recibos y API en todos sus planes, y un agente de IA con MCP en Starter y en los planes de equipos [O, R11]; solo le falta presentar impuestos. Un movimiento de Qonto o Finom hacia la presentación cambiaría el mercado.
3. **Startups financiadas.** Kabilio (IA para asesorías; ronda de 10 M€ según prensa [T, R31]), Laborai, bcount y Kompanion venden sobre todo a asesorías. Si pasan al autónomo directo suben el listón de la IA en el servicio. Vigilar.
4. **Productos de la propia AEAT.** App gratuita de VeriFactu y renta web: comoditizan la emisión de facturas y la renta del asalariado. Nuestro valor tiene que estar en lo que la AEAT no hace: explicar, reservar, decidir y los gastos.
5. **El RDL 43/2026 puede quitar trimestrales.** Si el régimen anual del IVA se populariza entre los autónomos pequeños, desaparece una parte del servicio actual («te presento el 303»). Hay que reposicionar hacia «te ayudo a decidir y te lo preparo». También puede **no** convalidarse: no apostar por fechas sin ver el BOE.
6. **Apps de pago único.** Aparecen utilidades como AutonoTools (59,99 € de por vida o 29,99 €/año [T, R32]) que presionan el valor de las calculadoras. Las nuestras ya son gratuitas: coherente.
7. **Capacidad humana y estacionalidad.** El punto débil de todo el sector (queja n.º 1). Limitar plazas y medir.
8. **Garantía de exactitud mal calibrada.** Un error grande o una racha pueden costar más que el margen de varios meses. Tope por cliente y año, definición estricta de «error nuestro» y seguro.
9. **Riesgo de marca y SEO.** «Asesoría fiscal online» es genérico (análisis previo). No crear nada de comercio electrónico internacional: derivar a ECC (BUSINESS-SCOPE).
10. **Reseñas de terceros.** Varias comparativas pertenecen a competidores o afiliados (Billeo, guiafiscal): no usarlas como cifra pública sin comprobar.

---

## 11. Lo que no he podido verificar

- Web oficial de Holded, Sage y Abaq (error o 403): sus precios son de terceros o no se usan.
- Valoraciones de Google Play de cualquier empresa.
- Texto completo del RDL 43/2026 y su convalidación: leí extractos del BOE (BOE-A-2026-24701) y la nota de la AEAT.
- Importes de sanción de VeriFactu (extracto de buscador).
- Condiciones y precios vigentes de GoCardless, Enable Banking, Tink, Fintecture y Salt Edge para España: no pude abrir sus páginas oficiales de precios.
- Precios de firma electrónica con tercero, WhatsApp Business y SMS.
- Si el convenio del colegio de abogados permite este modelo de negocio, y la representación en la Seguridad Social para altas por Import@ss.
- Las funciones «n/m» de §4: se resolverían con un registro real en cada producto.
- La viabilidad de F16 con Qonto o Finom.
- El impacto exacto de la nueva ley en el motor (`ENGINE_VERSION` y `CALENDAR_VERSION`).
- El asistente «Luz» de TaxDown (solo marketing, extracto de buscador) y la oferta de Finom (precios por extractos contradictorios).

---

## 12. Referencias (todas consultadas el 30/11/2026)

**Precios y funciones, página oficial [O]**
- R1 Declarando: <https://declarando.es/precios>
- R2 TaxDown: <https://taxdown.es/precios>
- R3 Taxfix: <https://taxfix.com/es-es/gestoria-online-autonomos-packs-y-precios/>
- R4 Quipu: <https://getquipu.com/es/plan-de-precios>
- R5 Cuéntica: <https://cuentica.com/precios/>
- R6 Contasimple: <https://www.contasimple.com/precios>
- R7 Anfix: <https://www.anfix.com/precios>
- R8 Billin (TeamSystem Facturas): <https://www.billin.net/precios/>
- R9 Xolo: <https://www.xolo.io/es-en/pricing>
- R10 Infoautónomos: <https://www.infoautonomos.com/asesoria/autonomos/>
- R11 Qonto: <https://qonto.com/es/pricing>

**Terceros y buscadores [T/B]**
- R12 Holded (precios): <https://finom.co/es-es/blog/holded-precios/> [B]
- R29 Guiafiscal, comparativa de gestorías online (actualizada el 25/11/2026): <https://guiafiscal.es/comparativas/mejor-gestoria-online/> [T]
- R30 Billeo (competidor), tarifas: <https://www.billeo.es/tarifas/autonomos> [B]
- R31 Kabilio y otras startups: <https://emprendedores.es/startups/kabilio-ronda-financiacion/> [B]
- R32 AutonoTools: <https://wwwhatsnew.com/2026/04/28/autonotools-review-app-ios-fiscal-autonomos-espana-offline-2026/> [B]

**Reseñas**
- R13 Trustpilot (ES): <https://es.trustpilot.com/review/taxdown.es>, <https://es.trustpilot.com/review/declarando.es>, <https://es.trustpilot.com/review/getquipu.com>, <https://es.trustpilot.com/review/cuentica.com>, <https://es.trustpilot.com/review/contasimple.com>, <https://es.trustpilot.com/review/anfix.com>, <https://es.trustpilot.com/review/infoautonomos.com>, <https://es.trustpilot.com/review/billin.net>, <https://es.trustpilot.com/review/xolo.io>, <https://es.trustpilot.com/review/holded.com>
- R14 App Store ES (API de búsqueda de iTunes): <https://itunes.apple.com/search?term=taxdown&country=es&entity=software>, y las equivalentes para holded, quipu, abaq, taxfix y qonto

**Normativa y Administración**
- R15 AEAT, nota de ampliación del plazo de adaptación de los SIF: <https://sede.agenciatributaria.gob.es/Sede/en_gb/iva/sistemas-informaticos-facturacion-verifactu/nota-informativa-ampliacion-plazo-adaptacion-facturacion.html>
- R16 BOE-A-2026-24701 (RDL 43/2026): <https://www.boe.es/buscar/act.php?id=BOE-A-2026-24701>
- R17 Xataka (5/10/2026, anuncio previo del aplazamiento): <https://www.xataka.com/legislacion-y-derechos/hacienda-vuelve-a-retrasar-verifactu-da-a-empresas-autonomos-octubre-2028-para-adaptarse>
- R18 AEAT, aplicación gratuita VERI*FACTU: <https://sede.agenciatributaria.gob.es/Sede/ayuda/consultas-informaticas/presentacion-declaraciones-ayuda-tecnica/aplicacion-gratuita-verifactu-aeat.html>
- R20 AEAT, tipos de acuerdo de colaboración social: <https://sede.agenciatributaria.gob.es/Sede/colaborar-agencia-tributaria/colaboracion-social-presentacion-declaraciones/tipos-acuerdo-colaboracion-social.html>
- R21 AEAT, preguntas frecuentes sobre colaboración social: <https://sede.agenciatributaria.gob.es/Sede/colaborar-agencia-tributaria/colaboracion-social-presentacion-declaraciones/preguntas-frecuentes-sobre-colaboracion-social.html>
- R22 AEAT, acceso a la DEHú mediante apoderamiento: <https://sede.agenciatributaria.gob.es/Sede/ayuda/consultas-informaticas/notificaciones-electronicas-ayuda-tecnica/acceso-dehu-mediante-apoderamiento.html>

**Costes de servir**
- R23 Anthropic, precios de la API: <https://platform.claude.com/docs/en/about-claude/pricing>
- R24 Stripe, precios (ES): <https://stripe.com/es/pricing>
- R25 Supabase: <https://supabase.com/pricing>
- R26 Mindee (referencia de OCR dedicado: Starter a 44 al mes con facturación anual de 529 al año, sin nivel gratuito, créditos extra desde 0,05 USD; moneda no confirmada): <https://www.mindee.com/pricing>
- R27 GoCardless Bank Account Data: <https://gocardless.com/bank-account-data> [B; la página oficial no mostró precios]

**Interno:** `docs/BUSINESS-SCOPE.md`, `docs/COMPETITIVE-ANALYSIS.md`, `docs/PROGRESS.md`, `docs/MASTER-PROMPT.md` (§11–16), `src/content/pricing.ts`, `src/content/tools.ts`, `src/app/app/*`.

### Estado F4 y F11-lite (2026-12-01, rama worktree-agent-af8c52834f19d5082, motor 0.7.0)

- **F4 hecho, sin IA.** Calculadora `decisiones-2027` (REST `/api/v1/tools/decisiones-2027`, MCP `compare_decisions_2027`; `calculateDecisions2027`, `DECISIONS_VERSION` 2026.12-d1). Cuatro decisiones: IVA anual o trimestral, pagos fraccionados del IRPF 2027 (19 %, exención, método de cuota), módulos o directa simplificada (solo si el usuario aporta su rendimiento neto de módulos) y autónomo o SL (reutiliza `compareAutonomoVsSl`). Salida: recomendación con cifras, plazos con días restantes (reloj inyectado), supuestos, limitaciones, lo pendiente y CTA «Hablar con un asesor». Pública `/decisiones-autonomo-2027/` (en el navegador) y privada `/app/decisiones/` (plan Pro con cobro activo), rellenada desde el libro.
- **RDL 43/2026 leído en el BOE-A-2026-24701 (01/12/2026): la página del BOE, salvo los últimos 17.666 caracteres.** Verificado en el articulado: IVA anual (arts. 163 novovicies a 163 duotricies LIVA, 61 octodecies RIVA, DT 7.ª: 85.000 €, tres pagos a cuenta del 25 % de la cuota del año anterior el 20/04, 20/07 y 20/10, opción en marzo de 2027, renuncia mínima de tres años, exclusiones); pago fraccionado 19 % con cifra de negocios < 250.000 € (art. 101.11 LIRPF); exención del art. 109.2 RIRPF (< 85.000 € y cuota diferencial negativa ≥ pagos; 70 % con retención); método de cuota del art. 110.5 (cuatro pagos del 25 % de rendimiento neto × tipo medio; opción en marzo de 2027, DT 22.ª); DA 67.ª LIRPF (+5 puntos de difícil justificación solo en 2026, tope 3.000 €); DT única (renuncia a módulos hasta el 31/12/2026); límites de módulos prorrogados (DT 32.ª); art. 4 (pagos a cuenta del IVA anual no aplazables). Entrada en vigor 26/11/2026.
- **Pendiente de confirmar:** convalidación por el Congreso (no encontrada; el asistente y las páginas lo muestran como «pendiente de convalidación»); modelo y plazo de la declaración anual del IVA (se cita el art. 71 RIVA, «treinta primeros días de enero», marcado «pendiente»); si el recargo de equivalencia es compatible; discrepancia articulado/preámbulo en el método de cuota («cuota del último ejercicio» frente a rendimiento × tipo medio: se aplica el articulado y se avisa); permanencia de la renuncia a módulos; parámetros de 2027 (se usan los de 2026, con difícil justificación al 5 % y 2.000 € en 2027).
- **F11-lite:** `calculateRentaAutonomo` (REST `renta-autonomo`, MCP `estimate_renta_autonomo`), `/app/renta/` (plan Digital con cobro activo), guía `/renta-autonomo/`. Reutiliza `computeIrpf` y `hardToJustifyExpenses`; sin deducciones autonómicas (el motor no las modela por comunidad): la persona introduce el importe. Cuotas del RETA, nómina y planes de pensiones se introducen a mano.

### Revisión independiente de F4 y F11-lite (2026-12-01, motor 0.7.1, parámetros 2025.1.7 / 2026.1.6, DECISIONS_VERSION 2026.12-d2)

- **Ejercicio de referencia de los pagos fraccionados de 2027 = 2025.** Los arts. 101.11.a LIRPF, 109.2 y 110.5 RIRPF (leídos en el BOE) usan «el último período impositivo cuyo plazo de presentación de declaración hubiera finalizado con anterioridad al inicio del plazo de presentación del primer pago fraccionado del año» (abril de 2027): 2025. El asistente calcula la exención y el método de cuota con 2025 (parámetros de 2025, 5 %/2.000 €), acepta las cifras de 2025 (`referenceRevenue2025`, `referenceExpenses2025`) y, si no las hay, usa las de 2026 como aproximación y lo avisa. Sin actividad en 2025: 19 % sin exención por cuota diferencial ni método de cuota. El IVA anual y los límites de módulos usan 2026 (año anterior) elevado al año.
- Base del 130 con difícil justificación (como `includeHardToJustify`); comparación módulos/directa con proyección simplificada propia; SL de 2027 con 5 %/2.000 € (`hardToJustifyRate`/`hardToJustifyCap` opcionales en autónomo y autónomo-SL); IVA exento no aplicable; plazos con `basis` (rdl, calendario, pendiente) y 30/01/2028 trasladado al 31.
- Renta: planes de pensiones separados (individual, planes de empleo de autónomos +4.250 €, contribuciones empresariales +8.500 €, máximo conjunto 8.500 €, art. 52.1.b LIRPF; parámetros nuevos) con aviso del arrastre de cinco años (art. 52.2); aviso y resultado alternativo de la DA 67.ª (RDL pendiente) solo en 2026; /app/renta/ no sirve en módulos.
- Citas verificadas en el BOE: art. 30.2.1.ª solo excluye mutualidades (la cuota del RETA es gasto por la regla general y el manual de Renta); art. 52.1 y 52.2. **No verificado:** art. 96.2 y 96.3 (umbral de 1.000 €): la página consolidada del BOE se corta en el art. 61; se cita según la indicación del revisor.
- Nota: no se pudo ejecutar `next build` ni playwright en esta revisión por falta de disco; tsc y vitest, en verde.
