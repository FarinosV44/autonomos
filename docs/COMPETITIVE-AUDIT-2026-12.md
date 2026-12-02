# Auditoría competitiva actualizada — 02/12/2026

Complementa a `docs/COMPETITIVE-ANALYSIS.md` y `docs/COMPETITIVE-FEATURES.md` (30/11/2026): solo recoge cambios, correcciones, competidores nuevos y la lista de funciones para implementar ya. Todo lo propuesto cumple `docs/BUSINESS-SCOPE.md`.

**Leyenda de evidencia:** **[V]** página oficial leída el 02/12/2026 · **[T]** tercero (comparador, prensa, blog) · **[S]** solo extracto de buscador · **[I]** inferencia · **[30/11]** dato del análisis anterior no vuelto a comprobar.

## 0. Resumen ejecutivo

1. **Sin cambios de precio relevantes desde el 30/11.** Declarando, TaxDown, Xolo, Cuéntica y Quipu mantienen planes. Quipu cambia el Black Friday por un 50 % durante 3 meses y destaca «Genius AI» [V].
2. **Amenaza nueva: apps de IA a 7–19 €/mes** que se parecen mucho a Digital (9,90 €) y Pro (19,90 €): Trimestral, Gestolio, Cuentas Claras, migestor y TributAI (§2). Venden lectura de facturas con IA, asistente, avisos y 303/130. En nuestra matriz la lectura con IA y el asistente siguen apagados hasta activar `DOCUMENT_AI_ENABLED` y `ASSISTANT_ENABLED`: **antes de abrir cobros hay que encenderlas**.
3. **Holded tiene ya servidor MCP oficial** (solo lectura por defecto). Nuestro MCP público sigue siendo único en cálculos fiscales; el MCP privado pasa a ser cuestión de paridad.
4. **Ventana de contenido diciembre–enero:** TaxDown sin actualizar su hub de autónomos desde el 23/12/2025 [V]; la guía del 4T de Quipu da el 30/01 sin tratar el sábado [V]; Declarando no tiene nada de cierre de año [V]. Casi nadie tiene herramientas, solo artículos.
5. **Hueco con fecha límite:** nuestras hojas de presentación cubren solo 303, 130, 111 y 115 (`src/lib/presentation-sheet.ts`). Quipu, Cuéntica y Contasimple rellenan también 390, 347, 190 y 180, que vencen el 01/02/2027 y el 01/03/2027 [I].

## 1. Cambios respecto al 30/11

| Dato | Antes | Hoy | Fuente |
|---|---|---|---|
| Taxfix, precios | 39,90 / 59,90 / 99,90 | 49,90 / 69,90 / 99,90 €/mes sin IVA; anual 41,60 / 58,25 / 83,25. Sin permanencia; reembolso en 15 días | [V] https://taxfix.com/es-es/gestoria-online-autonomos-packs-y-precios/ |
| Taxfix, funciones | n/m | Recordatorios, previsión de impuestos en tiempo real (Pro), banco, escaneo, libros automáticos, facturación VeriFactu. Sin IA | [V] misma URL |
| Quipu | Black Friday 60 % | 50 % durante 3 meses; modelos 111, 115, 130, 180, 190, 347, 349, 303 y 390; tesorería en Premium | [V] https://getquipu.com/es/plan-de-precios |
| Genius AI (Quipu) | «asistente» | No accede a datos personales ni contables | [S] https://getquipu.com/es/genius-ai |
| Holded y MCP | «solo Qonto» | MCP oficial `https://mcp.holded.com/mcp`, Claude y ChatGPT; contabilidad e impuestos solo lectura | [V] https://help.holded.com/en/articles/15646468-connect-holded-with-ia |
| Contasimple | ambiguo | Básico 0 €, Profesional 12,95 €, Ultimate 19,95 € | [V] https://www.contasimple.com/precios |
| Anfix | 5,99 / 14,99 / 29,99 | Anual 4,99 / 12,49 / 24,99; VeriFactu en todos | [V] https://www.anfix.com/precios |
| Declarando (Trustpilot) | 4,3 / 4.119 | 4,3 / 4.127; 25 % de 1 estrella; quejas de soporte lento | [V] https://es.trustpilot.com/review/declarando.es |
| VeriFactu y factura electrónica | — | Declarando (04/11) e Infoautónomos (26/11): 06/10/2027 (> 8 M€) y 06/10/2028 (resto); Billin sigue con 2027 | [V/T] |

**Contexto normativo a contrastar en el BOE antes de publicar:** módulos 2027 (Orden HAC/1161/2026: cuantías y reducción del 5 %; renuncia o revocación del 06/11 al 31/12/2026) [T]; conflicto de fuentes sobre los límites de módulos (150.000/75.000 € según TeamSystem frente a la prórroga 250.000/125.000 € según Infoautónomos y nuestra lectura de la DT 32.ª del RDL 43/2026); cuota 2027 sin tablas aprobadas y MEI al 1 % [T]; convalidación del RDL 43/2026 **no verificada**; Bizum: informan los bancos (RD 253/2025), no el autónomo [S].

## 2. Competidores nuevos

| Producto | Qué hace | Precio | Fuente |
|---|---|---|---|
| Trimestral | OCR e IA, panel fiscal, 303/130/111, amortizaciones, RETA, CSV, avisos 30/15/7 días, modo lectura para gestores | 9,99 €/mes o 99 €/año | [V] https://trimestral-app.com/ |
| Gestolio | Facturas, gastos, IVA e IRPF, asistente de IA, calendario con alertas | Gratis limitado; Pro 7 €/mes IVA incl. | [V] https://www.gestolio.com/ |
| Cuentas Claras | IA en facturas, «once revisiones automáticas antes de presentar», 303/130, forales | 0 € en beta | [V] https://cuentasclarasapp.es/ |
| migestor | IA prepara 303/130 y asesora colegiada presenta; garantía de 3.000 € | 19 €/mes | [V] https://migestor.ai/ (lanzamiento no confirmado) |
| TributAI | Asistente, 303/130/111/115/390/190; no presenta | 49 / 99 / 149 €/mes IVA incl. | [V] https://tributai.es/ |
| OnlyTax | Gestoría para creadores; «radiografía fiscal» | desde 49 €/mes + IVA | [V] https://onlytax.es/ |

No verificados: Txerpa (precios 404), FacturaDirecta (no carga), Abaq (sin detalle).

**Lectura:** el suelo con IA baja a 7–10 €. Digital solo se defiende con lectura de facturas y asistente activos. Diferenciales que nadie tiene: motor con fuentes y versiones, «¿por qué esta cifra?», conciliación N43, decisiones 2027 con datos y MCP.

## 3. Funciones priorizadas (implementables en días)

| # | Función | Esfuerzo | Quién lo tiene | Por qué |
|---|---|---|---|---|
| 1 | **Cierre de año 2026 personalizado** (lista con datos de la cuenta + versión pública) | S | Billeo, Infoautónomos (sin personalizar) | SEO estacional, conversión; urgente hasta el 31/12 |
| 2 | **Hojas de presentación 390, 347, 190 y 180 desde el libro** | M | Quipu, Cuéntica, Contasimple, TributAI | Paridad y retención; vencen 01/02 y 01/03/2027 |
| 3 | **Calculadora de plazos de notificaciones y requerimientos** (.ics) | S | Nadie con calculadora (TaxDown y Declarando solo artículos) | Miedo n.º 1; cluster SEO pendiente |
| 4 | **Calendario de caja a 90 días** (Pro) | M | Quipu Premium, Taxfix Pro | Retención; fila «Predicción de tesorería» |
| 5 | **Radiografía fiscal pública** (sin registro) | S/M | OnlyTax | Conversión; reutiliza `obligationsForProfile` |
| 6 | **Pack y enlace de solo lectura para tu gestor** | S/M | Trimestral | Amplía mercado a quien ya tiene gestor |
| 7 | **MCP privado de solo lectura** | M/L | Holded, Qonto | Paridad y diferenciación; promesa del plan Pro |
| 8 | **Más comprobaciones en la revisión del trimestre** (NIF, duplicados, justificante, retención, IVA anómalo, fechas, umbral del 347) | S | Cuentas Claras | Retención y confianza |
| 9 | **Subida masiva y `share_target` de la PWA** | S/M | Cuéntica, migestor, Quipu | Retención sin servicio de correo |
| 10 | **Calculadora pública de amortización y compra de fin de año** | S | Nadie con calculadora | SEO estacional y embudo a Pro |

Descartadas por ahora: avisos por correo (servicio nuevo), kilometraje, forales (motor foral), detección de morosos, garantía de exactitud (seguro y trámites).

**Riesgo propio:** las hojas aceptan solo los ejercicios 2025 y 2026 y faltan parámetros de 2027 (MEI, SMI, cuota). Revisar el comportamiento a partir del 01/01/2027.

## 4. Blog: huecos de diciembre 2026 y enero 2027

Plazos [I, contrastar con el calendario AEAT 2027]: 111/115/123 del 4T el 20/01/2027; 303, 130, 131, 349 y 390 el lunes 01/02/2027; 190, 180 y 193 el 01/02/2027; 347 el 01/03/2027.

Huecos priorizados: cierre de año; renuncia o revocación de módulos (hasta el 31/12); IVA anual de 85.000 €; pago fraccionado del 19 % y método de cuota; 130 del 4T con el 10 % de difícil justificación; cuota 2027; 390/190/180 con el plazo real; 347; VeriFactu con fechas de 2028; Bizum; notificaciones y DEHú; renta 2026; cuota cero autonómica. Sin contenido de Amazon, marketplaces, OSS ni IVA internacional.

DinoRANK no estuvo disponible en esta ejecución: faltan volúmenes nuevos y *content gap*.

## 5. No verificado

DinoRANK; precios de Txerpa, FacturaDirecta, Abaq y Holded; valoraciones de Google Play y App Store; convalidación del RDL 43/2026 y límites de módulos 2027; plazos 2027 (deducciones de terceros); plazos de alegaciones y recursos (solo los 10 días de la DEHú); `share_target` en iOS; datos de migestor, Qonto y Finom; estimaciones de esfuerzo.
