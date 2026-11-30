# Estrategia SEO de asesoriafiscaldigital.es

Fecha: 30/11/2026. Marca: Asesoría Fiscal Digital. Mercado: España, en español.

Este documento desarrolla las secciones 8, 17 y 18 de `docs/MASTER-PROMPT.md` con datos de DinoRANK y respeta la delimitación de `docs/BUSINESS-SCOPE.md`. No sustituye a `docs/COMPETITIVE-ANALYSIS.md`, que sigue siendo la referencia de competidores y precios.

## 0. Fuentes y cómo leer las cifras

- **[DR]** = dato de DinoRANK (ES/es), consultado el 30/11/2026. Es volumen mensual medio aproximado. DinoRANK agrupa variantes con el mismo volumen ("modelo 303" y "303 modelo" valen 49.500 cada una), así que **no se suman variantes**.
- **[DR-gap]** = herramienta *content gap* de DinoRANK contra taxdown.es (mes 2026-10).
- **[DR-vis]** = visibilidad de declarando.es en DinoRANK (600 keywords devueltas; tráfico estimado de 60.282 visitas en 2026-11).
- **[DR-tfidf]** = análisis TF-IDF de DinoRANK sobre el top 10 de Google.
- **[H]** = estimación o hipótesis propia, sin dato.
- DinoRANK no da una métrica de dificultad orgánica (KD). El campo `competencia` es competencia de anuncios. Por eso la columna **Dificultad** es una **estimación [H]** basada en quién ocupa el top 5 (AEAT, Seguridad Social y bancos = alta; blogs de software y gestorías = media; páginas pequeñas o foros = baja).
- Qué **no** se pudo usar: la herramienta de LLMs de DinoRANK exige un proyecto creado en la cuenta (no se creó para no generar recursos); canibalizaciones, auditoría, tracking y Search Console requieren un sitio publicado. La visibilidad de asesoriafiscaldigital.es y de asesoriafiscalecommerce.es sale vacía: ninguno de los dos dominios posiciona todavía.

## 1. Hallazgos que cambian decisiones

1. **"calculadora sueldo neto" tiene 135.000 búsquedas/mes [DR]**, con variantes de 5.400–6.600. Es, de lejos, la keyword más grande de todo el catálogo y ya tenemos la herramienta (`/calculadora-sueldo-neto/`). El top 5 son Cinco Días, BBVA, Bankinter, InfoJobs y Santander: difícil, pero es una calculadora pura y la nuestra calcula por comunidad autónoma.
2. **"calculadora iva" tiene 49.500 [DR]** (y "calculadora del iva"/"iva calculadora" 60.500), pero la intención es **sumar o quitar el IVA a un importe**, no el IVA trimestral. Nuestra `/calculadora-iva/` hoy es un simulador del modelo 303. Hay que separar las dos cosas (ver 2.3).
3. **Modelos de Hacienda: volumen enorme y SERP dominada por la AEAT.** modelo 303: 49.500; modelo 111: 27.100; modelo 347: 27.100; modelo 130: 22.200; modelo 390: 14.800; modelo 115: 12.100; modelo 200: 8.100; modelo 131: 4.400 [DR]. Las posiciones 2–5 las ocupan Wolters Kluwer, BBVA, Talenom, Cuéntica, Declarando e Infoautónomos. Declarando es **2.º para "modelo 390"** [DR-vis]: se puede entrar con una buena página por modelo.
4. **"asesoría fiscal online" solo tiene 390 búsquedas [DR]** (más 210 en otra grafía). El dominio de concordancia exacta antiguo no daba mucho; el nuevo nombre "asesoría fiscal digital" no aparece con volumen propio. Sí hay volumen en "asesoría fiscal" (27.100 [DR]; 14.800 según [DR-gap]) y "gestoría autónomos" (1.900 [DR-gap]), aunque la SERP de "asesoría fiscal" es casi toda local.
5. **El alta de autónomo es el cluster comercial más caro**: "darse de alta como autónomo" 8.100 con CPC de 4,6–8,2 € [DR]. Declarando posiciona 7.º–9.º con `/alta-como-autonomo` y 4.º con `/alta-autonomo-online` (1.900) [DR-vis]. **"alta iae" 2.400** (TaxDown 3.º) [DR-gap]. **"baja autónomo" 3.600** y "darse de baja autónomo" 1.900 [DR].
6. **Las calculadoras resisten las respuestas de IA de Google.** De 561 keywords con 300 o más búsquedas y datos de SERP, el 49 % muestra AI Overview [DR, campo `vistaia`]. Lo muestran las guías informativas ("darse de alta como autónomo", "irpf autónomos", "gastos autónomos deducibles", "tarifa plana autónomos"); no lo muestran "modelo 303", "modelo 130", "modelo 111", "modelo 347", "baja autónomo" ni las calculadoras. Conclusión: herramientas y páginas de modelo primero; guías después, escritas para ser citadas.
7. **Competencia real en calculadoras de autónomo**: para "calculadora sueldo neto autónomo" el top lo ocupan Taxfix (1.968 palabras), Infoautónomos (808), invoo, sueldonetoautonomo.es (1.766), Xolo y MuayTax [DR-tfidf]. Ninguna explica cada cifra con fuente oficial. Ese es nuestro hueco.
8. **Estacionalidad que marca el calendario editorial**: cuota de autónomos (pico en enero; "cuota autonomos 2025" llegó a 18.100), 390 y 347 (enero–febrero), renta (abril–junio), trimestrales (abril, julio, octubre, enero). "cuota autónomos 2027" todavía no tiene datos en DinoRANK [DR]; se espera que el volumen de "2026" pase a "2027" en diciembre–enero [H].

## 2. Mapa de keywords de las páginas existentes

### 2.1 Regla de títulos

El layout aplica la plantilla `%s · Asesoría Fiscal Digital` (26 caracteres más), y casi todos los títulos pasarían de 60. Recomendación: en páginas de herramienta y modelo, título absoluto (sin sufijo); la marca va en `og:site_name` y en el `WebSite` del JSON-LD. Los títulos propuestos abajo ya tienen 60 caracteres o menos sin sufijo. Las meta descriptions, 155 o menos.

### 2.2 Tabla resumen

| URL | Keyword principal | Vol. [DR] | Dificultad [H] | Intención |
|---|---|---|---|---|
| `/calculadora-sueldo-neto/` | calculadora sueldo neto | 135.000 | Alta (bancos, Cinco Días) | Herramienta |
| `/calculadora-iva/` | calculadora iva | 49.500 | Media (calculariva.es, Santander, anfix) | Herramienta |
| `/modelos/modelo-130/` | modelo 130 | 22.200 | Alta (AEAT), media en pos. 3–10 | Informativa/tarea |
| `/simulador-irpf/` | simulador irpf | 4.400 | Alta (AEAT, Cinco Días, BBVA) | Herramienta |
| `/cuota-autonomos/` | cuota autónomos 2026 / calculadora cuota autónomos | 2.400 / 1.900 | Alta (Seguridad Social), media resto | Herramienta |
| `/calculadora-autonomos/` | calculadora autónomo / calculadora sueldo neto autónomo | 1.900 / 590 | Media | Herramienta |
| `/coste-trabajador/` | calculadora coste empresa trabajador | 880 | Media (factorial, personio) | Herramienta |
| `/calculadora-alquiler/` | calculadora impuestos alquiler vivienda | 480 | Baja | Herramienta |
| `/autonomo-o-sociedad-limitada/` | autónomo o sociedad limitada | 480 | Media (Infoautónomos, BBVA, Holded) | Informativa/decisión |
| `/cuanto-facturar-autonomo/` | cuánto tiene que facturar un autónomo para ganar 2000 | 140 (+260 la de 5.000 €) | Baja | Herramienta |
| `/cuanto-reservar-para-hacienda/` | cuánto reservar para Hacienda autónomo | sin dato [H: <100] | Baja | Herramienta (diferencial) |
| `/calendario-fiscal/` | calendario fiscal autónomos | no consultado [H] | Media | Consulta |

### 2.3 Ficha por página

**`/calculadora-sueldo-neto/`** (asalariados)

- Principal: calculadora sueldo neto (135.000). Secundarias: calculadora sueldo neto 2026 (4.400), calculadora sueldo bruto a neto (2.900), calculadora sueldo mensual neto (6.600), calculadora sueldo neto madrid (590), calculadora sueldo neto cataluña (590), calculadora sueldo neto 15 pagas (390) [DR].
- Title: `Calculadora de sueldo neto 2026, de bruto a neto por CCAA`
- Meta: `Pasa tu sueldo bruto a neto en 2026 con el IRPF de tu comunidad, las cotizaciones y 12, 14 o 15 pagas. Gratis, sin registro y con fuentes oficiales.`
- H1: Calculadora de sueldo neto 2026
- Contenido a añadir: opción de 15 pagas (hay búsqueda propia); tabla "sueldo neto de 20.000, 25.000, 30.000, 40.000 € brutos" calculada con el motor; sección por comunidad con enlace a las páginas autonómicas (sección 3.2); FAQ sobre retención en nómina ("simulador retenciones irpf 2025", 480 [DR]) y sobre por qué cambia el neto en enero.
- No usar "autónomo" en el título: esa intención es de `/calculadora-autonomos/`. Enlace cruzado en ambos sentidos.

**`/calculadora-iva/`** (cambio de enfoque)

- Principal: calculadora iva (49.500). Secundarias: calculadora de iva (6.600), calculadora iva 21 (2.900), calculadora precio sin iva (1.000), calculadora sin iva (720), iva incluido calculadora (390) [DR].
- Problema: hoy es un simulador del 303 y no responde a la intención dominante (añadir o quitar IVA al 21, 10 o 4 %).
- Propuesta: convertir `/calculadora-iva/` en calculadora simple (importe, tipo, sumar o quitar) con el IVA y la retención opcionales. El simulador trimestral pasa a `/modelos/modelo-303/` (ver 3.1). El sitio no está publicado: no hace falta redirección.
- Title: `Calculadora de IVA 2026 para sumar o quitar el 21, 10 y 4 %`
- Meta: `Calcula el IVA de cualquier importe: añade o quita el 21 %, 10 % o 4 % y obtén base, cuota y total al instante. Gratis y con los tipos vigentes en España.`
- H1: Calculadora de IVA
- Contenido: tabla de tipos de IVA por producto y servicio con referencia al art. 90 y 91 de la Ley 37/1992; fórmula de "quitar el IVA" (dividir entre 1,21) con ejemplo; FAQ "qué lleva IVA reducido". TF-IDF de la familia factura [DR-tfidf]: base imponible, tipo de IVA aplicable, importe, total, retención, factura.
- Ojo con la frontera: los tipos de IVA de otros países de la UE y el IVA en ventas a otros países son de European Commerce Compliance (sección 6).

**`/modelos/modelo-130/`**

- Principal: modelo 130 (22.200). Secundarias: modelo 130 autónomos (2.400), presentar modelo 130 (1.300), qué es el modelo 130 (1.000), modelo 130 para qué sirve (1.000), cómo rellenar el modelo 130 (320), cuándo se presenta el modelo 130 (320), casilla 13 modelo 130 (260), cómo se calcula el modelo 130 (170), modelo 130 negativo (110), modelo 130 sin actividad (110), gastos deducibles modelo 130 (70) [DR].
- Title: `Modelo 130: qué es, plazos y calculadora casilla a casilla`
- Meta: `Calcula tu modelo 130 del trimestre casilla a casilla: rendimiento, 20 %, retenciones y minoración. Plazos, quién lo presenta y qué pasa si sale negativo.`
- H1: Modelo 130 con calculadora casilla a casilla
- Contenido. El top 7 [DR-tfidf] mezcla la ficha de la AEAT (368–1.878 palabras) con guías de 1.234–3.098 palabras (BBVA, Áster, fube.es, que ya tiene simulador). Hacen falta estas H2: qué es el modelo 130; quién está obligado y quién no (más del 70 % de ingresos con retención, art. 109 RIRPF); plazos (20 de abril, julio y octubre, 30 de enero); cómo se calcula; casillas principales, con la 13 aparte por su volumen propio; qué pasa si sale negativo o no hay actividad; relación con la renta; 130 frente a 131. Términos TF-IDF a cubrir: estimación directa, empresarios y profesionales, pagos fraccionados a cuenta, actividades económicas, autoliquidación, ejercicio, retenciones, régimen simplificado, estimación objetiva.
- Territorios forales: "modelo 130 navarra" (260), "bizkaia" (90) y "gipuzkoa" (90) [DR]. Si el motor no los soporta, decirlo en la página y enlazar a la hacienda foral; no prometer el cálculo.

**`/simulador-irpf/`**

- Principal: simulador irpf (4.400). Secundarias: simulador renta irpf (720), simulador declaración renta (3.600), simulador renta sencillo (1.600), simulador irpf 2026 (110), simulador irpf navarra (170) [DR]. "calculadora irpf" (60.500) es una cabeza genérica dominada por la AEAT y bancos; se trabaja como secundaria [H: dificultad muy alta].
- Title: `Simulador IRPF 2026 de la renta por comunidad autónoma`
- Meta: `Simula tu declaración de la renta: sueldo, actividad como autónomo, ahorro y deducciones de tu comunidad. Resultado a pagar o a devolver, sin registro.`
- H1: Simulador de IRPF y declaración de la renta
- Contenido: tabla de tramos estatal y autonómicos 2026 (con fuente BOE); diferencia con Renta WEB Open ("renta web open simulador", 4.400 [DR], navegacional hacia la AEAT, no la atacamos de frente); FAQ "quién tiene que hacer la declaración" (390); bloque "si eres autónomo" con enlace a `/calculadora-autonomos/`.

**`/cuota-autonomos/`**

- Principal: cuota autónomos 2026 (2.400) y calculadora cuota autónomos (1.900). Secundarias: cuota autónomos (8.100), cuota autónomo (6.600), tarifa plana autónomos (2.900, ver 3.1), cuánto paga un autónomo al mes (1.600), cambio base cotización autónomos (1.300), tabla cuota autónomos (880), cuota autónomos primer año (880), tramos cuota autónomos (210), cuota autónomo societario (320) [DR].
- URL perenne. **No** crear `/cuota-autonomos-2027/`: se cambia el año del título cuando el motor tenga los parámetros oficiales de 2027.
- Title: `Cuota de autónomos 2026 con tabla de tramos y calculadora`
- Meta: `Calcula tu cuota de autónomos según tus rendimientos netos: tramo, base de cotización, tarifa plana y regularización. Tabla oficial de la Seguridad Social.`
- H1: Calculadora de la cuota de autónomos 2026
- Contenido (TF-IDF [DR-tfidf] de "cuota autónomos 2026"): tabla de rendimientos y bases de cotización; cuota a pagar; base de cotización; cuota mensual; mecanismo de equidad intergeneracional (MEI); contingencias comunes y profesionales; regularización; salario mínimo interprofesional; cambio de base (hasta seis veces al año, con fechas de efecto); autónomo societario (base mínima propia); tarifa plana de 80 €. Las páginas que mejor posicionan (asesoratepymes, agencianegociadora, grupoasegi) tienen 1.700–2.800 palabras y un caso práctico con nombre y ciudad; nuestro ejemplo ya lo tiene. Añadir: "cuánto paga un autónomo al mes en España" con tres casos (1.000, 2.000 y 3.000 € de rendimiento) y "cuándo se paga la cuota" (170).

**`/calculadora-autonomos/`**

- Principal: calculadora autónomo (1.900) y calculadora sueldo neto autónomo (590 + 390 en plural). Secundarias: calculadora irpf autónomos (1.000), calcular irpf autónomo (720), irpf autónomos (1.900, ver guía 3.3), qué impuestos paga un autónomo (480), cuánto paga un autónomo en España (1.600) [DR].
- Title: `Calculadora de autónomos 2026 con sueldo neto, cuota e IRPF`
- Meta: `Calcula tu sueldo neto como autónomo en 2026: cuota por ingresos reales, IRPF de tu comunidad, IVA y cuánto apartar cada mes. Gratis y sin registro.`
- H1: Calculadora de sueldo neto para autónomos
- Contenido (TF-IDF [DR-tfidf]): sueldo neto, sueldo bruto, facturación, gastos deducibles, cuota, tarifa plana, nuevos autónomos, IRPF, renta, anual/mensual, discapacidad (sale como término frecuente: aceptarla como dato del formulario si el motor lo soporta). Añadir tabla "cuánto me queda si facturo 2.000, 3.000 o 5.000 € al mes", sección de retención en factura (7 % los tres primeros años o 15 %; "irpf autónomos 7 % o 15", 140 [DR]) y FAQ sobre la diferencia con un asalariado con enlace a `/calculadora-sueldo-neto/`.

**`/autonomo-o-sociedad-limitada/`**

- Principal: autónomo o sociedad limitada (480). Secundarias: sociedad limitada o autónomo (390), qué es mejor autónomo o sociedad limitada (70), SLU o autónomo (50) [DR].
- Title: `Autónomo o sociedad limitada: calcula cuándo compensa la SL`
- Meta: `Compara lo que te queda como autónomo y con una SL: IRPF, Impuesto sobre Sociedades, cuota de autónomo societario, sueldo y dividendos. Con tus cifras.`
- H1: ¿Autónomo o sociedad limitada? Compara cuánto te queda
- Contenido: los competidores (Infoautónomos, BBVA, Holded, TaxDown con 4.520 palabras, Sage con 3.720) son texto sin calculadora. TF-IDF [DR-tfidf]: sociedad limitada, registro mercantil, responsabilidad limitada, emprendedor de responsabilidad limitada (ERL), SLU, capital, socios, impuesto de sociedades, darte de alta, tarifa plana. Añadir: punto de corte orientativo con nuestro motor (a partir de qué beneficio compensa), costes de constitución y de mantenimiento, ERL y SLU, y pasos para pasar de autónomo a SL. CTA al servicio de constitución.

**`/cuanto-facturar-autonomo/`**

- Principal: cuánto tiene que facturar un autónomo para ganar 2000 € (140). Secundarias: … para ganar 5000 € (260), 3000 € (90), 4000 € (90) [DR].
- Title: `Cuánto facturar como autónomo para ganar 2.000 € netos`
- Meta: `Calcula cuánto facturar para cobrar el neto que quieres tras gastos, cuota, IRPF e IVA. Ejemplos para ganar de 1.000 a 5.000 € al mes.`
- H1: Cuánto tienes que facturar para ganar lo que quieres
- Contenido: tabla con 1.000, 1.500, 2.000, 3.000, 4.000 y 5.000 € netos (cada fila con su cálculo y enlace que precarga la calculadora). No crear una URL por importe: el volumen no lo justifica y serían páginas casi iguales.

**`/cuanto-reservar-para-hacienda/`**

- Sin volumen medible [H]. Es la herramienta que lleva al producto (hucha fiscal). SEO secundario; el valor es de conversión. Enlazar desde 130, 303 y calculadora de autónomos.
- Title: `Cuánto dinero reservar para Hacienda si eres autónomo`
- Meta: `Calcula cuánto de lo que tienes en la cuenta es tuyo de verdad: IVA pendiente e IRPF que aún no has pagado según lo facturado este año.`

**`/coste-trabajador/`**

- Principal: calculadora coste empresa trabajador (880). Secundarias: coste empresa trabajador (720), calcular coste empresa trabajador (880), cuánto cuesta a la empresa un trabajador que cobra 1000 euros (390) / 2.000 € (390) / 1.500 € (210), cuánto se paga de seguridad social por un sueldo de 1000 euros (720) [DR].
- Title: `Coste de un trabajador para la empresa en 2026 (calculadora)`
- Meta: `Calcula lo que cuesta un trabajador a la empresa en 2026: salario bruto más contingencias comunes, desempleo, FOGASA, FP, MEI y accidentes. Con ejemplos.`
- Contenido: tabla de ejemplos con 1.000, 1.200, 1.500 y 2.000 € al mes (cada uno tiene búsqueda propia de 210–720 [DR]); FAQ "cuánto cuesta dar de alta a un trabajador 4 horas" (210). Público: microempresas y autónomos con empleados.

**`/calculadora-alquiler/`**

- Principal: calculadora impuestos alquiler vivienda (480) y calcular impuestos alquiler vivienda (480). Secundarias: impuestos alquiler vivienda (320), cómo declarar el alquiler de un piso (140, TaxDown 7.º [DR-gap]).
- Title: `Impuestos por alquilar un piso en 2026, calculadora de IRPF`
- Meta: `Calcula el IRPF por alquilar tu vivienda: gastos deducibles, amortización del 3 % y reducción del 50 al 90 % de la Ley de Vivienda. Con ejemplo resuelto.`
- Dificultad baja: el top tiene voguimmo, bankinter (rentabilidad, otra intención) y calculadoraleyvivienda.com. Buena candidata a top 3 [H].

**`/calendario-fiscal/`**

- Keyword sin consultar en DinoRANK (no se gastó la consulta); por BUSINESS-SCOPE "calendario fiscal autónomos" es nuestra y el calendario de ECC debe quedarse con OSS, IOSS, 349 e Intrastat.
- Title: `Calendario fiscal 2027 para autónomos con todos los plazos` (cambiar a 2027 en diciembre).
- Añadir `Event` no; sí un `Dataset` con las fechas y el `.ics` descargable (sección 4).

**Home, `/herramientas/`, `/servicios/`, `/precios/`**

- Home. Principal: asesoría fiscal online para autónomos. Secundarias: asesoría fiscal online (390), gestoría online autónomos (590), asesoría fiscal autónomos (140), gestoría autónomos (1.900 [DR-gap]). Title: `Asesoría fiscal online para autónomos y microempresas`. La home no debe competir por "asesoría fiscal" a secas (27.100, SERP local de despachos).
- `/herramientas/`. Principal: calculadoras para autónomos [H, sin consultar]. Title: `Calculadoras fiscales gratis para autónomos y particulares`.
- `/servicios/`. Principales: gestor declaración de la renta (1.000), gestores declaración renta (1.300) [DR-gap]; alta de autónomo con gestor. Mejor una landing por servicio (3.4) que una sola página.
- `/precios/`. Navegacional y comparativa ("gestoría online autónomos precio" [H]). Title: `Precios de gestoría online para autónomos, sin permanencia`.

## 3. Páginas nuevas, por prioridad

Orden = volumen × posibilidad real de entrar en el top 5 × cercanía a la contratación. Todas dentro del ámbito de BUSINESS-SCOPE.

### 3.1 Prioridad 1 (las siguientes 6–8 semanas)

| # | URL | Tipo | Keyword principal [DR] | Por qué |
|---|---|---|---|---|
| 1 | `/modelos/modelo-303/` | Simulador + guía | modelo 303 (49.500); presentar modelo 303 (2.900); qué es el modelo 303 (1.300); modelo 303 pdf (1.600) | Reutiliza el simulador actual de `/calculadora-iva/`. Pico en enero (4T) |
| 2 | `/calculadora-factura/` | Calculadora | calculador de iva e irpf (2.400); calculadora iva irpf (1.900); factura con irpf (720); ejemplo factura autónomo (720); factura con retención (320) | Top ocupado por contasimple, autonomoinfo (226 palabras), billage. Asequible |
| 3 | `/modelos/` | Hub | modelos de Hacienda autónomos [H] | Enlaza todos los modelos y el calendario |
| 4 | `/modelos/modelo-111/` | Guía + calculadora de retenciones | modelo 111 (27.100); qué es el modelo 111 (2.400); presentar modelo 111 (2.400) | Lo necesitan autónomos con empleados o que pagan a profesionales |
| 5 | `/modelos/modelo-390/` | Guía + generador desde los 303 | modelo 390 (14.800); modelo 390 aeat (2.400); cómo rellenar modelo 390 (260) | Declarando es 2.º. Plazo 30 de enero: publicar antes del 1 de enero |
| 6 | `/modelos/modelo-347/` | Guía + comprobador del umbral de 3.005,06 € | modelo 347 (27.100); para qué sirve (1.600); plazo (1.300) | Plazo en febrero |
| 7 | `/modelos/modelo-115/` | Guía + calculadora de retención del alquiler | modelo 115 (12.100); para qué sirve (880) | Autónomos con local alquilado |
| 8 | `/alta-autonomo/` | Guía pilar + servicio | darse de alta como autónomo (8.100, CPC 4,6–8,2 €); alta autónomo online (1.900); cuánto se tarda en darse de alta (110) | Cluster más caro. Declarando 4.º–9.º |
| 9 | `/tarifa-plana-autonomos/` | Comprobador de requisitos | tarifa plana autónomos (2.900); pérdida bonificación tarifa plana (390); cuota autónomos 50 euros (1.000) | Declarando 4.º en "pérdida bonificación" |

Sobre `/calculadora-iva/` y `/modelos/modelo-303/`: una página para cada intención y enlace entre ellas. Así se evita la canibalización entre "calculadora iva trimestral" y "modelo 303".

### 3.2 Prioridad 2 (programáticas con contenido distinto de verdad)

**Por modelo (resto del catálogo).** `/modelos/modelo-036/` (modelo 036 y 037, 1.300 [DR-vis]), `/modelos/modelo-131/` (4.400), `/modelos/modelo-100/` ("qué es el modelo 100", 210), `/modelos/modelo-200/` (8.100; microempresas SL), `/modelos/modelo-349/` (ver sección 6: solo servicios de profesionales). Cada página con plazos reales del `packages/tax-engine` (calendario), casillas, quién está obligado y un caso resuelto.

**Por trimestre.** Una sección dentro de cada modelo ("4T 2026: plazo hasta el 30 de enero de 2027") en lugar de URLs nuevas. Los volúmenes de "modelo 303 cuarto trimestre" (30) no justifican páginas propias [DR].

**Por comunidad autónoma** (`/calculadora-sueldo-neto/madrid/`, `/simulador-irpf/andalucia/`…). Justificado porque los tramos autonómicos cambian el resultado: "calculadora sueldo neto madrid" 590, "cataluña" 590 [DR]; resto de comunidades [H: 50–400]. Quince comunidades de régimen común más Ceuta y Melilla; País Vasco y Navarra solo si el motor soporta su IRPF foral, si no, página explicativa sin calculadora y `noindex` hasta que lo soporte. Cada página: tramos de esa comunidad con su ley, deducciones autonómicas principales, tres ejemplos de sueldo calculados. No repetir texto entre comunidades.

**Por profesión** (`/autonomos/[profesion]/`). Volúmenes pequeños por página ("cuánto gana un camionero autónomo" 90, "repartidor autónomo con furgoneta" 70, "electricista autónomo" 40, "peluquero autónomo" 40 [DR]) pero acumulan [H]. Empezar con 10 que tengan fiscalidad distinta: informáticos y desarrolladores (retención 15 %, clientes extranjeros de servicios), diseñadores, transportistas (módulos, gasóleo profesional), abogados (mutualidad alternativa), arquitectos, profesores particulares (exención de IVA en enseñanza), electricistas y fontaneros (inversión del sujeto pasivo en obras), fotógrafos, creadores de contenido (ingresos de plataformas, IVA en servicios a empresas de la UE: solo la parte nacional y el 349 de servicios), profesionales sanitarios (exención de IVA). **Excluidos** por BUSINESS-SCOPE: vendedores de Amazon, comercio electrónico con ventas internacionales y marketplaces.

**Por importe de coste laboral.** `/coste-trabajador/1000-euros/` etc. solo para 1.000, 1.200, 1.500 y 2.000 € (210–720 [DR] cada una). Más allá, una tabla dentro de la página principal.

### 3.3 Guías y blog, por clusters (pilar → satélites)

Cada pilar enlaza a sus satélites y a su calculadora; cada satélite enlaza al pilar con el anchor exacto de la keyword del pilar y a una sola calculadora.

1. **Pilar `/autonomos/impuestos/` "Qué impuestos paga un autónomo"** (480 [DR]; "irpf autónomos" 1.900 con AI Overview). Satélites: IRPF autónomos y tramos (590), retención 7 % o 15 % (140), IVA trimestral autónomos (170 [DR-gap], TaxDown 2.º), declaración trimestral autónomos (590 [DR-gap], TaxDown 2.º), autoliquidación complementaria (260 [DR-gap]), qué pasa si no presento el 303 [H].
2. **Pilar `/gastos-deducibles-autonomos/`** (gastos autónomos deducibles 880; gastos deducibles autónomos 390 [DR]; AI Overview presente). Satélites con formato "¿es deducible…?": coche, móvil, comidas, gasolina, ordenador, suministros si trabajas en casa (90), formación (50), cuota de autónomos en el 130 (50) [DR]. Cada uno con el artículo de la LIRPF o del RIRPF aplicable y enlace a la calculadora de autónomos.
3. **Pilar `/alta-autonomo/`** (3.1). Satélites: alta IAE (2.400, TaxDown 3.º [DR-gap]), epígrafes IAE y CNAE por profesión, compatibilizar paro y autónomo (720, Declarando 3.º [DR-vis]), darse de alta en Hacienda sin ser autónomo (110), cuánto puedo facturar sin darme de alta (30), pluriactividad (1.000, TaxDown 4.º [DR-gap]) con simulador de pluriactividad, autónomo colaborador (390 "tiene derecho a paro").
4. **Pilar `/baja-autonomo/`** (baja autónomo 3.600; darse de baja 1.900 [DR]). Ojo: la SERP mezcla la baja en el RETA con la baja por enfermedad (aparecen polizamedica, unitecoprofesional). Separar: `/baja-autonomo/` (cese de actividad, modelo 036/037, RETA) y un satélite `/baja-autonomo/incapacidad-temporal/`.
5. **Pilar `/facturas/`** (en el ámbito: digitalización de facturas). Datos de Declarando [DR-vis]: modelo factura 3.600 (3.º), cómo hacer una factura 1.900, factura electrónica obligatoria autónomos 1.000 (1.º), hacer facturas online 1.000, factura proforma 9.900 (glosario), plantillas presupuesto Excel 1.300, factura rectificativa 390, cómo se calcula la base imponible 320. VeriFactu autónomos 2.900 (ver COMPETITIVE-ANALYSIS 7.6). Satélites: plantilla de factura de autónomo, factura con IRPF, factura rectificativa, VeriFactu, factura electrónica (Ley Crea y Crece), plantilla de presupuesto.
6. **Pilar `/declaracion-renta-autonomos/`** (320 [DR-vis]; estacional abril–junio). Satélites: rendimientos de actividades económicas, deducciones estatales (390 [DR-gap]), certificado de imputaciones (480 [DR-gap]), qué pasa si haces mal la renta (50), cómo declarar el alquiler (140). Servicio: gestor declaración de la renta (1.000–1.300).
7. **Cluster Hacienda y requerimientos** (`/requerimientos-hacienda/`, ya previsto en MASTER-PROMPT). Sin datos de DinoRANK en esta tanda [H]; consultar antes de escribir. Alta conversión hacia el servicio jurídico.
8. **Glosario `/glosario/`**. Declarando saca mucho tráfico de aquí [DR-vis]: saldo deudor y acreedor (1.300, 1.º), fecha de devengo (1.000), prescripción de deudas con Hacienda (1.600), libros contables obligatorios (390). Entradas cortas, con definición en la primera frase (buenas para citas en IA) y enlace al pilar. No meter términos de comercio internacional ("qué es el VAT", OSS): son de ECC.

Temas de los 150 del mapa editorial de MASTER-PROMPT §18 que salen reforzados por los datos: "cuánto paga un autónomo al mes" (1.600), "cuánto tiene que facturar un autónomo para ganar 2.000 €" (140), "cuándo compensa una SL" (480), "cuánto dinero reservar para Hacienda" [H]. **Retirado**: "Qué impuestos paga un vendedor de Amazon" (BUSINESS-SCOPE).

### 3.4 Landings comerciales

| URL | Keyword [DR] | Nota |
|---|---|---|
| `/gestoria-autonomos/` | gestoría autónomos 1.900 [DR-gap]; gestoría online autónomos 590; gestoría online para autónomos 210 | TaxDown 8.º. El top 3 son gestorías pequeñas con dominio exacto (COMPETITIVE-ANALYSIS 7.1) |
| `/asesoria-fiscal-autonomos/` | asesoría fiscal autónomos 140 (TaxDown 3.º); asesoramiento fiscal para autónomos 50 | Puede ir unida a la anterior si el contenido es el mismo; si no, una canibaliza a la otra. Decidir una sola URL [H] |
| `/declaracion-renta/` (servicio) | gestor declaración de la renta 1.000; gestores declaración renta 1.300 | TaxDown 2.º con `/asesoria-gestoria/renta/` |
| `/alta-autonomo/` (servicio dentro del pilar) | ver 3.1 | CPC de 4,6–8,2 €: la intención comercial justifica el CTA arriba |

No crear landings "asesoría fiscal + ciudad" sin oficina o asesor real en esa ciudad: la SERP es de despachos locales con ficha de Google y sería contenido vacío.

## 4. Técnico y datos estructurados

Lo que ya existe: `BreadcrumbList`, `WebApplication` con `Offer` a 0 € y `FAQPage` en cada herramienta (`src/components/tools/ToolPage.tsx`); `Organization`, `WebSite` y `FAQPage` en la home; canonical por página; sitemap con las herramientas; robots que bloquea todo fuera de producción.

Recomendaciones según lo encontrado:

1. **Títulos sin sufijo de marca en herramientas y modelos** (2.1). Hoy superarían 60 caracteres.
2. **Marca y datos del sitio**: hecho (2026-11-30): `SITE.brand` es "Asesoría Fiscal Digital".
3. **`WebApplication`**: añadir `applicationCategory: "FinanceApplication"`, `operatingSystem: "Web"`, `inLanguage: "es-ES"`, `dateModified` (de `updatedAt`) y `isAccessibleForFree: true`. Es el tipo correcto para calculadoras; no hace falta `SoftwareApplication` aparte. Para la app privada (suscripción) sí un `SoftwareApplication` en `/precios/` con sus `Offer` reales.
4. **`FAQPage`**: mantenerlo. Desde 2023 Google solo muestra el resultado enriquecido de FAQ a webs de gobierno y salud, así que no habrá estrellas ni desplegables en la SERP; sirve para la lectura por buscadores de IA. Las preguntas deben coincidir con las de la página, palabra por palabra.
5. **`HowTo`**: no usarlo. Google retiró ese resultado enriquecido en 2023. Para "cómo rellenar el modelo 130" o "cómo darse de alta", pasos numerados en HTML (`<ol>`) bastan.
6. **`Article`** en guías, con `author` como `Person` real y `reviewedBy` solo si hay revisión profesional real (MASTER-PROMPT §17: no inventar autores). `datePublished` y `dateModified` visibles en la página.
7. **`Dataset`** para la tabla de tramos de la cuota de autónomos, las tablas de IRPF por comunidad y el calendario fiscal (con `distribution` hacia el `.ics` y, si se publica, el JSON de la API). Encaja con la API fiscal y el servidor MCP del producto.
8. **`DefinedTerm`/`DefinedTermSet`** en el glosario.
9. **`Service`** con `provider` y `offers` en cada landing de servicio (alta, renta, trimestrales). `AccountingService`/`LocalBusiness` solo cuando haya domicilio publicado (hoy está pendiente en `SITE.provider`).
10. **Sitemap**: añadir `lastModified` también a las páginas fijas; incluir `/modelos/` y las nuevas secciones; quitar `changeFrequency`/`priority` (Google los ignora). Excluir del sitemap páginas con `noindex`.
11. **Fechas visibles y año en el H1**: "Actualizado el …, ejercicio 2026". Ya está en el modelo de datos (`updatedAt`); comprobar que se pinta.
12. **Enlazado interno**: bloque "Herramientas relacionadas" con anchors de keyword, no "ver más"; migas en todas las páginas de `/modelos/` y `/autonomos/`.
13. **Core Web Vitals**: las calculadoras deben pintar el resultado por defecto en el HTML del servidor (ya se calculan con valores por defecto): así Google ve un ejemplo resuelto y el LCP no depende del JavaScript.

### 4.1 Búsqueda con IA y llms.txt

- **AI Overviews**: el 49 % de las keywords grandes las tienen [DR]. En las guías, primera frase de cada sección con la respuesta directa y un dato (importe, plazo, artículo de la ley). Es lo que se cita.
- **`/llms.txt`** con: qué es el sitio y para quién (autónomos y microempresas en España), lista de calculadoras con una línea de descripción, modelos, metodología y fuentes, servidor MCP y API. Seguir el patrón de ECC citado en BUSINESS-SCOPE: un único catálogo que alimenta sitemap, `llms.txt`, Markdown por ruta y MCP.
- **Markdown por ruta** (`/cuota-autonomos.md` o `Accept: text/markdown`): versión limpia de cada herramienta con fórmula, parámetros y ejemplo.
- **robots**: decidir con el titular qué bots de IA se permiten (GPTBot, ClaudeBot, PerplexityBot, Google-Extended). Recomendación: permitir rastreo para búsqueda y citas; añadir la cabecera Content-Signal que ya usa ECC.
- **El servidor MCP es una ventaja propia**: ningún competidor analizado ofrece cálculos fiscales consultables por agentes. Enlazar `/mcp/` y `/developers/` desde `llms.txt` y desde el pie.
- **Seguimiento**: la herramienta de LLMs de DinoRANK necesita un proyecto. Cuando el sitio esté publicado, crear el proyecto (si el titular acepta el coste) con prompts como "mejor calculadora cuota autónomos", "cuánto paga un autónomo en España", "asesoría fiscal online para autónomos barata".

## 5. Riesgos de canibalización entre nuestras páginas

DinoRANK no puede medir canibalización sin Search Console; esto es análisis propio sobre el mapa de keywords.

| Riesgo | Páginas | Solución |
|---|---|---|
| "calculadora iva" frente a "iva trimestral / 303" | `/calculadora-iva/` y `/modelos/modelo-303/` | Una intención por URL (2.3 y 3.1) |
| "sueldo neto" asalariado frente a autónomo | `/calculadora-sueldo-neto/` y `/calculadora-autonomos/` | "autónomo" solo en la segunda; enlace cruzado |
| "cuota autónomos" frente a "calculadora autónomos" | `/cuota-autonomos/` y `/calculadora-autonomos/` | La primera es cotización; la segunda, neto total. La primera no usa "sueldo neto" en title ni H1 |
| "irpf autónomos" | `/calculadora-autonomos/`, `/simulador-irpf/`, pilar de impuestos | La calculadora se queda con "calculadora irpf autónomos"; el simulador, con la renta anual; el pilar, con la keyword informativa |
| Guía y herramienta del mismo modelo | p. ej. "qué es el modelo 130" en un artículo del blog | Prohibido: todo lo del modelo vive en `/modelos/modelo-130/` |
| Páginas por año | `/cuota-autonomos-2027/` | URL perenne, año en el título |
| Gestoría y asesoría para autónomos | `/gestoria-autonomos/` y `/asesoria-fiscal-autonomos/` | Una URL principal; la otra keyword como secundaria |
| Alta: guía y servicio | `/alta-autonomo/` y `/servicios/` | El servicio vive dentro del pilar; `/servicios/` enlaza a él |
| Tarifa plana | `/cuota-autonomos/` y `/tarifa-plana-autonomos/` | La cuota menciona la tarifa plana en una sección corta y enlaza |

## 6. Delimitación con asesoriafiscalecommerce.es

Regla de BUSINESS-SCOPE: nuestro es el autónomo, profesional o microempresa en España con obligaciones domésticas. De European Commerce Compliance (ECC) es la venta online internacional, los marketplaces y las empresas extranjeras.

DinoRANK no devuelve keywords posicionadas para asesoriafiscalecommerce.es (visibilidad vacía a 30/11/2026), así que no hay canibalización real que medir todavía. La delimitación se hace por temas y con lo que BUSINESS-SCOPE describe del repositorio de ECC.

### 6.1 Keywords que no trabajamos (son de ECC)

Amazon FBA y paneuropeo, vender en Amazon/Shopify/Etsy/eBay/TikTok Shop/Miravia como tema principal, OSS e IOSS (modelo 369), registro de IVA en otros países, representación fiscal, recuperación de IVA extranjero (modelo 360), EPR, GPSR, LUCID, Intrastat, IVA de ventas a distancia en la UE, tipos de IVA de otros países, calculadoras de IVA UE y de margen de marketplace, "qué es el VAT", empresas extranjeras que venden en España, "crear una tienda online" (Declarando lo trabaja, 1.900 [DR-vis]; para nosotros es fuera de ámbito).

También quedan fuera, aunque no sean de ECC: no residentes y modelo 210 (590 [DR-gap]), ley Beckham (1.000 [DR-gap]) y contenido en inglés para extranjeros. Son de otro público.

### 6.2 Términos frontera y quién se queda cada uno

| Término | Dueño | Criterio |
|---|---|---|
| calculadora iva (21/10/4 %) | Nosotros | IVA nacional. ECC no debe atacar la genérica; sus calculadoras llevan "UE" o país |
| IVA trimestral, modelo 303, modelo 390 | Nosotros | Autoliquidación nacional. Si ECC los cita, que enlace a nuestra página del modelo |
| modelo 349 | Compartido con reglas | Nosotros: profesionales que prestan servicios a empresas de la UE (obligación informativa). ECC: venta de bienes, Intrastat y operativa de comercio. Nuestra página enlaza a ECC solo en el apartado "si vendes productos" |
| alta en el ROI / NIF-IVA | Igual que el 349 | Nosotros, para profesionales de servicios; ECC, para vendedores |
| autónomo que vende online solo en España | Nosotros | Un sector más en `/autonomos/[profesion]/`, sin ángulo marketplace |
| asesoría fiscal autónomos / gestoría autónomos | Nosotros | Pendiente que ECC retoque su página `asesoria-fiscal-ecommerce` (BUSINESS-SCOPE, solape 1) |
| calendario fiscal autónomos | Nosotros | El de ECC solo OSS, IOSS, 349 e Intrastat (BUSINESS-SCOPE, solape 2) |
| factura electrónica, VeriFactu | Nosotros | Obligación doméstica de facturación. ECC puede tratar la facturación de marketplaces |
| factura a cliente extranjero (inversión del sujeto pasivo en servicios) | Nosotros | Caso habitual de freelancers. Si son ventas de bienes a consumidores de otros países, derivar |
| creadores de contenido con ingresos de plataformas | Nosotros | Parte nacional (IRPF, IVA, 349 de servicios). Si venden productos o merchandising a otros países, derivar |
| dropshipping, ventas a consumidores de la UE por encima de 10.000 € | ECC | Umbral del art. 73 de la Ley 37/1992 |

### 6.3 Dónde poner enlaces contextuales a ECC

Solo donde el lector tiene esa necesidad, con `utm_source=asesoriafiscaldigital&utm_medium=referral&utm_campaign=cross-sell` y el componente `SisterReferral`:

1. `/modelos/modelo-349/`, en el apartado de entregas de bienes.
2. `/modelos/modelo-303/`, en la FAQ "¿qué pasa si vendo a clientes de otros países de la UE?".
3. `/calculadora-iva/`, una línea bajo la tabla de tipos: "para tipos de otros países de la UE…".
4. Página de profesión "creadores de contenido" y la de un futuro "autónomo que vende online en España", en la sección "si empiezas a vender fuera de España".
5. Pilar de gastos o IVA, solo en la respuesta a preguntas sobre compras o ventas fuera de España.
6. `/servicios/`: la derivación explicada en lugar de un servicio propio de comercio electrónico.

Nunca en el pie global, en la home ni en calculadoras que no tratan operaciones exteriores.

## 7. Quick wins (top 10, por impacto)

1. **Reenfocar `/calculadora-iva/` a la calculadora simple de IVA** (49.500 [DR]) y mover el simulador trimestral a `/modelos/modelo-303/` (49.500). Dos keywords de 49.500 con una sola herramienta que ya existe.
2. **Reforzar `/calculadora-sueldo-neto/`** (135.000 [DR]): título y meta de 2.3, 15 pagas, tabla de sueldos tipo y enlaces a páginas autonómicas (Madrid 590, Cataluña 590).
3. **Títulos absolutos sin sufijo de marca** en herramientas (hoy pasarían de 60 caracteres) y aplicar los títulos y metas de la sección 2.
4. **Publicar `/modelos/modelo-390/` y `/modelos/modelo-347/` antes del 1 de enero** (14.800 y 27.100 [DR]; plazos en enero y febrero). Declarando es 2.º en el 390.
5. **Calculadora de factura con IVA e IRPF** (2.400 + 1.900 [DR]): el motor ya tiene IVA y retención; el top tiene páginas de 226–577 palabras.
6. **Completar `/modelos/modelo-130/`** con las H2 y términos TF-IDF de 2.3 (casilla 13, negativo, sin actividad, 130 frente a 131).
7. **Cuota de autónomos lista para 2027**: preparar el cambio de año en título, H1 y tabla en cuanto el motor tenga los parámetros oficiales; añadir MEI, regularización y tres casos de "cuánto paga un autónomo al mes" (1.600 [DR]).
8. **Pilar `/alta-autonomo/` con el servicio dentro** (8.100 [DR], CPC hasta 8,15 €) y satélite "alta IAE" (2.400 [DR-gap]).
9. **`WebApplication` completo, `Dataset` en tablas y calendario, y `llms.txt` + Markdown por ruta** (sección 4). Poco trabajo y prepara las citas en buscadores de IA.
10. **`/baja-autonomo/`** (3.600 [DR]) separando la baja en el RETA de la incapacidad temporal: la SERP las mezcla y la tiene la Seguridad Social más páginas medianas (BBVA, billage).

## 8. Pendiente de consultar en DinoRANK

No se pidió para ahorrar consultas: requerimientos de Hacienda, calendario fiscal autónomos, VeriFactu 2027 (actualizar el dato de COMPETITIVE-ANALYSIS), plantilla factura autónomo, epígrafes IAE por profesión, keywords por comunidad distintas de Madrid y Cataluña. Repetir el *content gap* contra declarando.es, getquipu.com e infoautonomos.com (en esta sesión devolvió error 502; solo funcionó contra taxdown.es). Tras el lanzamiento: canibalizaciones y auditoría con Search Console conectada.
