# Spanish tax parameters: official sources (fiscal years 2025, 2026, 2027)

Researched on **2026-11-30**. The primary sources are the consolidated texts on BOE (`boe.es/buscar/act.php`), BOE diario texts and AEAT sede pages. Where a value comes from a secondary source, the table says so. Unconfirmed values are marked **UNVERIFIED**.

> **Context that affects every 2026/2027 value:** There is no PGE 2026. The 2023 PGE (Ley 31/2022) has been automatically extended (prorrogada) since 1-1-2026. The Cortes were dissolved by RD 806/2026 of 5 Oct, with general elections on 29-11-2026 and the new Chambers constituted on 23-12-2026. Most of the 2026-2027 changes listed below come from **Reales Decretos-leyes** published in Nov 2026: RDL 38/2026 (BOE 18-11-2026) and RDL 43/2026 (BOE 25-11-2026). Both are **in force but still need convalidación** (art. 86 CE, within 30 working days, by the Diputación Permanente while the Cortes are dissolved). A precedent shows the risk: RDL 16/2025 was **derogated** by the Congress on 27-01-2026 (non-convalidated). Treat RDL 38/2026 and RDL 43/2026 as `status: published_pending_convalidation`.

## 0. Values I could NOT verify (UNVERIFIED list)

1. **Tarifa plana amount for 2026 (80 €/month).** RDL 13/2022 DT 5ª fixes 80 € only for 2023-2025 and leaves later years to the PGE of each year. No 2026 PGE was passed, and neither RDL 3/2026 nor Orden PJC/297/2026 mentions an amount. Secondary sources say the TGSS keeps charging 80 € (some say 80 € + MEI, about 88.6 €). The legal basis for 2026 is **UNVERIFIED**.
2. **RETA tramos/bases for 2027.** Nothing has been published. The Ministerio's Oct 2025 proposal (2026-2028 increases) was not adopted. Only the MEI rate for 2027 (1.00%) is fixed by law.
3. **Escalas autonómicas for 2026.** The AEAT manual only covers 2025. For Madrid, Andalucía and Cataluña I found no evidence of a change for 2026 (**UNVERIFIED**). For Comunitat Valenciana, secondary sources mention a "Ley 5/2026" lowering all rates (first rate 8.8%?, top rate 29.35%?). Those rates are **UNVERIFIED**.
4. **SMI 2027.** The new IRPF DA 61ª for 2027 (RDL 38/2026) uses 18,004 € as its threshold, which suggests an SMI 2027 target. No RD fixing the SMI for 2027 was found (**UNVERIFIED**).
5. **Official Calendario del contribuyente 2027.** It is not published yet. The 2027 dates in §4 are **derived** by applying the regulatory deadlines plus the next-business-day rule.
6. **Renta 2026 campaign dates (spring 2027).** Not yet set by Orden HAC (**UNVERIFIED**). Historically they run from early April to 30 June.
7. **Exact Modelo 303 casilla numbers.** Only the structure is given. Check casillas against the current Orden HAP/2373/2014 annex (as amended) before coding.
8. **Directive 2020/285 infringement.** The status of the EU infringement case (reported as Commission v Spain, C-504/26, May 2026) comes from secondary press only (**UNVERIFIED**).
9. **Convalidación** status of RDL 3/2026, RDL 5/2026, RDL 38/2026 and RDL 43/2026 was not checked one by one.

---

## 1. RETA (autónomos): cotización por ingresos reales

### 1.1 Legal basis
| Item | Norm | Source |
|---|---|---|
| Sistema de cotización por rendimientos | LGSS (RDLeg 8/2015) art. 308; RDL 13/2022 | https://www.boe.es/buscar/act.php?id=BOE-A-2015-11724 |
| 2025 tables | **Orden PJC/178/2025**, de 25 feb (BOE-A-2025-3780), art. 15; RDL 1/2025 | https://www.boe.es/diario_boe/txt.php?id=BOE-A-2025-3780 |
| 2026 tables | **Orden PJC/297/2026**, de 30 mar (BOE 31-03-2026, BOE-A-2026-7296), effects 1-1-2026; **RDL 3/2026**, de 3 feb, art. 3 (it replaced the derogated RDL 16/2025) | https://www.boe.es/diario_boe/txt.php?id=BOE-A-2026-7296 , https://www.boe.es/buscar/act.php?id=BOE-A-2026-2548 |

**2026 vs 2025:** The tramos and bases mínimas are **frozen** at their 2025 values. Only the base máxima of tramos 11 and 12 changes, from 4,909.50 to **5,101.20** (the new general tope máximo). The pluriactividad refund threshold for 2026 is 17,323.68 € (Orden PJC/297/2026 art. 15.8).

### 1.2 Tramos (rendimiento neto mensual) and bases: identical in 2025 and 2026 except where noted
| Tabla | Tramo | Rendimientos netos €/mes | Base mín. | Base máx. 2025 | Base máx. 2026 | Cuota mín. 2025 (31.4%) | Cuota mín. 2026 (31.5%) | Cuota máx. 2025 | Cuota máx. 2026 |
|---|---|---|---|---|---|---|---|---|---|
| Reducida | 1 | ≤ 670 | 653.59 | 718.94 | 718.94 | 205.23 | 205.88 | 225.75 | 226.47 |
| Reducida | 2 | > 670 y ≤ 900 | 718.95 | 900.00 | 900.00 | 225.75 | 226.47 | 282.60 | 283.50 |
| Reducida | 3 | > 900 y < 1,166.70 | 849.67 | 1,166.70 | 1,166.70 | 266.80 | 267.65 | 366.34 | 367.51 |
| General | 1 | ≥ 1,166.70 y ≤ 1,300 | 950.98 | 1,300.00 | 1,300.00 | 298.61 | 299.56 | 408.20 | 409.50 |
| General | 2 | > 1,300 y ≤ 1,500 | 960.78 | 1,500.00 | 1,500.00 | 301.68 | 302.65 | 471.00 | 472.50 |
| General | 3 | > 1,500 y ≤ 1,700 | 960.78 | 1,700.00 | 1,700.00 | 301.68 | 302.65 | 533.80 | 535.50 |
| General | 4 | > 1,700 y ≤ 1,850 | 1,143.79 | 1,850.00 | 1,850.00 | 359.15 | 360.29 | 580.90 | 582.75 |
| General | 5 | > 1,850 y ≤ 2,030 | 1,209.15 | 2,030.00 | 2,030.00 | 379.67 | 380.88 | 637.42 | 639.45 |
| General | 6 | > 2,030 y ≤ 2,330 | 1,274.51 | 2,330.00 | 2,330.00 | 400.20 | 401.47 | 731.62 | 733.95 |
| General | 7 | > 2,330 y ≤ 2,760 | 1,356.21 | 2,760.00 | 2,760.00 | 425.85 | 427.21 | 866.64 | 869.40 |
| General | 8 | > 2,760 y ≤ 3,190 | 1,437.91 | 3,190.00 | 3,190.00 | 451.50 | 452.94 | 1,001.66 | 1,004.85 |
| General | 9 | > 3,190 y ≤ 3,620 | 1,519.61 | 3,620.00 | 3,620.00 | 477.16 | 478.68 | 1,136.68 | 1,140.30 |
| General | 10 | > 3,620 y ≤ 4,050 | 1,601.31 | 4,050.00 | 4,050.00 | 502.81 | 504.41 | 1,271.70 | 1,275.75 |
| General | 11 | > 4,050 y ≤ 6,000 | 1,732.03 | **4,909.50** | **5,101.20** | 543.86 | 545.59 | 1,541.58 | 1,606.88 |
| General | 12 | > 6,000 | 1,928.10 | **4,909.50** | **5,101.20** | 605.42 | 607.35 | 1,541.58 | 1,606.88 |

The bases and thresholds are quoted from the Orden texts. The cuotas are computed as base × total tipo, rounded to 2 decimals. TGSS rounding may differ by ±0.01.

### 1.3 Tipos de cotización RETA
| Concepto | 2025 | 2026 | 2027 | Norm |
|---|---|---|---|---|
| Contingencias comunes | 28.30% | 28.30% | UNVERIFIED (no Orden yet) | Orden PJC/178/2025 art. 15.2.a; Orden PJC/297/2026 art. 15.2.a |
| Contingencias profesionales | 1.30% (IT 0.66 + IMS 0.64) | 1.30% | UNVERIFIED | same, art. 15.2.b |
| Cese de actividad | 0.90% | 0.90% | UNVERIFIED | art. 37.5.a of each Orden |
| Formación profesional | 0.10% | 0.10% | UNVERIFIED | art. 37.6 of each Orden |
| MEI (equidad intergeneracional) | 0.80% | 0.90% | **1.00%** (fixed by law) | LGSS DT 43ª (scale 2023-2029: 0.6/0.7/0.8/0.9/1.0/1.1/1.2) |
| **Total** | **31.40%** | **31.50%** | ≥ 31.60% if the other rates stay the same (UNVERIFIED) | |

Other rules in the Ordenes: if IT is covered in another régimen, a reduction coefficient of 0.055 applies to the CC cuota; anyone without AT/EP cover pays an extra 0.10%.

### 1.4 How rendimientos are computed for cotización (LGSS art. 308.1.c, regla 2ª)
| Rule | Value | Source |
|---|---|---|
| Deducción por gastos genéricos | **7%** of the computable rendimiento | LGSS art. 308.1.c) 2ª (consolidated) |
| Autónomos under art. 305.2.b) (socios/administradores of sociedades mercantiles with control) and 305.2.e) (socios of sociedades laborales and similar) | **3%** (being in alta in those categories for 90 days in the period is enough) | same |
| TRADE | No special percentage: the general 7% applies. The 3% applies only to 305.2.b and 305.2.e | same |
| Base for estimación directa | "rendimiento neto, incrementado en el importe de las cuotas de la Seguridad Social y aportaciones a mutualidades alternativas del titular" (quoted). The 7%/3% is then applied (regla 2ª). Annualised rendimiento ÷ 12 → tramo | LGSS art. 308.1.c) 1ª |

Source: https://www.boe.es/buscar/act.php?id=BOE-A-2015-11724 (art. 308)

### 1.5 Tarifa plana (cuota reducida, Ley 20/2007 LETA art. 38 ter)
| Item | Value | Norm |
|---|---|---|
| Eligibility | Alta inicial, or no alta in the RETA during the previous 2 years (3 years if the person already had the reduction) | LETA art. 38 ter.1 and .4 |
| Period 1 | 12 full calendar months of cuota reducida covering CC+CP. Exempt from cese and FP | art. 38 ter.1 |
| Period 2 (extension) | 12 more months if the annual rendimiento neto is **< SMI anual** (2025: 16,576 €; 2026: 17,094 €). Must be requested before period 2 starts, with a declaración responsable | art. 38 ter.2-3 |
| Discapacidad ≥33%, VVG, terrorism | 24 + 36 months | art. 38 ter.10 |
| Amount 2023-2025 | **80 €/month** (special cases: 80 € for 24 months, then 160 €) | RDL 13/2022 DT 5ª, https://www.boe.es/buscar/act.php?id=BOE-A-2022-12482 |
| Amount 2026 | **UNVERIFIED** (see §0.1). The law leaves it to the PGE, and none was approved | |
| Excluded | Relatives up to 2nd degree of the autónomo who join the RETA; institutos de vida consagrada | art. 38 ter.11 |
| Benefits | Calculated on the base mínima of tramo 1 of the tabla general | art. 38 ter.5 |

Source: https://www.boe.es/buscar/act.php?id=BOE-A-2007-13409

### 1.6 RETA 2027
| Item | Status |
|---|---|
| Tramos/bases 2027 | **No norma**. The Oct-2025 ministerial proposal (2026-2028 path) was not adopted. Until a new Orden/RDL is published, nothing is fixed |
| MEI 2027 = 1.00% | **Norma publicada** (LGSS DT 43ª) |

---

## 2. IRPF

### 2.1 Escala general estatal (LIRPF art. 63.1.1º): unchanged for 2025, 2026 and 2027
| Base liquidable hasta | Cuota íntegra | Resto hasta | Tipo |
|---|---|---|---|
| 0.00 | 0.00 | 12,450.00 | 9.50% |
| 12,450.00 | 1,182.75 | 7,750.00 | 12.00% |
| 20,200.00 | 2,112.75 | 15,000.00 | 15.00% |
| 35,200.00 | 4,362.75 | 24,800.00 | 18.50% |
| 60,000.00 | 8,950.75 | 240,000.00 | 22.50% |
| 300,000.00 | 62,950.75 | en adelante | 24.50% |

Source: https://www.boe.es/buscar/act.php?id=BOE-A-2006-20764 (art. 63). The cuota is minorated by applying the same scale to the mínimo personal y familiar (art. 63.1.2º).

### 2.2 Escalas autonómicas, ejercicio 2025 (AEAT Manual Renta 2025)
Base URL: `https://sede.agenciatributaria.gob.es/Sede/ayuda/manuales-videos-folletos/manuales-practicos/irpf-2025/c15-calculo-impuesto-determinacion-cuotas-integras/gravamen-base-liquidable-general/gravamen-autonomico/<ccaa>.html`

**Comunidad de Madrid** (DLeg 1/2010 Madrid, art. 1). Page: `comunidad-madrid.html`
| Hasta | Cuota | Resto | Tipo |
|---|---|---|---|
| 0 | 0 | 13,362.22 | 8.50% |
| 13,362.22 | 1,135.79 | 5,642.41 | 10.70% |
| 19,004.63 | 1,739.53 | 16,421.05 | 12.80% |
| 35,425.68 | 3,841.42 | 21,894.72 | 17.40% |
| 57,320.40 | 7,651.10 | en adelante | 20.50% |

**Comunitat Valenciana** (Ley 13/1997 CV, art. 2). Page: `comunitat-valenciana.html`
| Hasta | Cuota | Resto | Tipo |
|---|---|---|---|
| 0 | 0 | 12,000 | 9.00% |
| 12,000 | 1,080.00 | 10,000 | 12.00% |
| 22,000 | 2,280.00 | 10,000 | 15.00% |
| 32,000 | 3,780.00 | 10,000 | 17.50% |
| 42,000 | 5,530.00 | 10,000 | 20.00% |
| 52,000 | 7,530.00 | 10,000 | 22.50% |
| 62,000 | 9,780.00 | 10,000 | 25.00% |
| 72,000 | 12,280.00 | 28,000 | 26.50% |
| 100,000 | 19,700.00 | 50,000 | 27.50% |
| 150,000 | 33,450.00 | 50,000 | 28.50% |
| 200,000 | 47,700.00 | en adelante | 29.50% |

**Cataluña** (DLeg 1/2024 Cataluña, art. 611-1). Page: `comunidad-autonoma-cataluna.html`
| Hasta | Cuota | Resto | Tipo |
|---|---|---|---|
| 0 | 0 | 12,500 | 9.50% |
| 12,500 | 1,187.50 | 9,500 | 12.50% |
| 22,000 | 2,375.00 | 11,000 | 16.00% |
| 33,000 | 4,135.00 | 20,000 | 19.00% |
| 53,000 | 7,935.00 | 37,000 | 21.50% |
| 90,000 | 15,890.00 | 30,000 | 23.50% |
| 120,000 | 22,940.00 | 55,000 | 24.50% |
| 175,000 | 36,415.00 | en adelante | 25.50% |

**Andalucía** (Ley 5/2021 Andalucía, art. 23). Page: `comunidad-autonoma-andalucia.html`
| Hasta | Cuota | Resto | Tipo |
|---|---|---|---|
| 0 | 0 | 13,000 | 9.50% |
| 13,000 | 1,235.00 | 8,100 | 12.00% |
| 21,100 | 2,207.00 | 14,100 | 15.00% |
| 35,200 | 4,322.00 | 24,800 | 18.50% |
| 60,000 | 8,910.00 | en adelante | 22.50% |

**2026 autonómicas:** see §0.3 (UNVERIFIED; CV reportedly changed).

### 2.3 Escala del ahorro (from 1-1-2025, Ley 7/2024 DF 7ª)
| Base ahorro hasta | Estatal (art. 66) | Autonómica (art. 76) | Total |
|---|---|---|---|
| 0 - 6,000 | 9.5% | 9.5% | 19% |
| 6,000 - 50,000 | 10.5% | 10.5% | 21% |
| 50,000 - 200,000 | 11.5% | 11.5% | 23% |
| 200,000 - 300,000 | 13.5% | 13.5% | 27% |
| > 300,000 | **15%** | **15%** | **30%** |

Cuotas acumuladas (each half): 570 at 6k; 5,190 at 50k; 22,440 at 200k; 35,940 at 300k. Source: LIRPF arts. 66 and 76 (consolidated).

### 2.4 Mínimo personal y familiar (LIRPF arts. 57-60): unchanged 2025-2027 (state values; some CCAA set their own)
| Concepto | € |
|---|---|
| Contribuyente | 5,550; +1,150 if >65; +1,400 more if >75 |
| Descendientes (<25 or with discapacidad, living with the taxpayer, rentas ≤ 8,000) | 1st 2,400; 2nd 2,700; 3rd 4,000; 4th and later 4,500; +2,800 per child < 3 years |
| Ascendientes (>65 or with discapacidad, living with the taxpayer, rentas ≤ 8,000) | 1,150; +1,400 if >75 |
| Discapacidad of the contribuyente | 3,000 (≥33%); 9,000 (≥65%); +3,000 gastos de asistencia (help from others / reduced mobility / ≥65%) |
| Discapacidad of ascendiente/descendiente | 3,000 / 9,000; +3,000 asistencia |

### 2.5 Reducción por rendimientos del trabajo (art. 20; RDL 4/2024, effects 2024, still in force in 2025-2026)
| RNT (rendimiento neto del trabajo) | Reducción |
|---|---|
| ≤ 14,852 | 7,302 |
| 14,852 - 17,673.52 | 7,302 − 1.75 × (RNT − 14,852) |
| 17,673.52 - 19,747.5 | 2,364.34 − 1.14 × (RNT − 17,673.52) |
| ≥ 19,747.5, or other rentas > 6,500 | 0 |

**SMI-related deducción en cuota** (LIRPF DA 61ª, a separate measure, labour/statutory income only; capped at the cuota attributable to the trabajo income):
| Year | Full deducción if rend. íntegros ≤ | Amount | Phase-out | Zero at | Norm |
|---|---|---|---|---|---|
| 2025 | 16,576 | 340 € | −0.2 × (RIT − 16,576) | 18,276 | Ley 5/2025 DF 3ª |
| 2026 | 17,094 | 590.89 € | −0.2 × (RIT − 17,094) | 20,048.45 | RDL 5/2026 art. 28 (BOE-A-2026-3810) |
| 2027 | 18,004 | 1,033.58 € | −0.2 × (RIT − 18,004) | 23,171.89 | RDL 38/2026 art. 5 (BOE-A-2026-24120), pending convalidación. RIRPF art. 85.3 adds a matching reduction in retenciones from 2027 |

### 2.6 Reducciones for actividades económicas (art. 32.2)
| Case | Value |
|---|---|
| 32.2.1º (TRADE / single non-related client, ED, plus other requirements in 32.2.2º) | 2,000 €, plus: if RN act. < 19,747.5 and other rentas ≤ 6,500 → RN ≤ 14,047.5: **6,498**; 14,047.5-19,747.5: 6,498 − 1.14 × (RN − 14,047.5). Discapacidad: 3,500 / 7,750. In EDS it cannot be combined with the gastos de difícil justificación |
| 32.2.3º (general low income, when 32.2.2º is not met) | Total rentas no exentas < 12,000: ≤ 8,000 → **1,620**; 8,000.01-12,000 → 1,620 − 0.405 × (rentas − 8,000) |
| Result cannot be negative | 32.2.4º |

### 2.7 Estimación directa simplificada: provisiones + gastos de difícil justificación
| Year | % | Cap | Norm |
|---|---|---|---|
| 2023 | 7% | 2,000 € | LIRPF DA 56ª |
| 2024 | 5% | 2,000 € | RIRPF art. 30.2ª |
| **2025** | **5%** | **2,000 €** | RIRPF art. 30.2ª (no special DA for 2025 found in the consolidated LIRPF) |
| **2026** | **10%** (5% + 5 points) | **3,000 €** | **LIRPF DA 67ª, added by RDL 43/2026 art. 2.Dos** (effects 1-1-2026, BOE 25-11-2026). It also applies to the 4T-2026 pago fraccionado. Pending convalidación |
| 2027 | 5% / 2,000 € (base rule) | | RIRPF art. 30.2ª |

LIRPF art. 30.2.4ª sets the 2,000 € legal ceiling for the base rule. RDL 43/2026 also raised the módulos limits to 250,000 / 125,000 € (LIRPF DT 32ª) and the IVA simplificado limit to 250,000 € (LIVA DT 13ª) for 2016-**2027**.

### 2.8 Retenciones sobre actividades profesionales (LIRPF art. 101.5.a; RIRPF art. 95.1)
| Case | Rate |
|---|---|
| General | **15%** |
| Start of activity: year of inicio + the 2 following years, if there was no professional activity in the previous year (requires a communication to the payer) | **7%** |
| Recaudadores municipales, mediadores de seguros, delegados SELAE, artists (IAE groups 851-869, 01/02/03/05 sec. 3ª) | 7% |
| Ceuta/Melilla (art. 68.4) | −60% |

### 2.9 Modelo 130: pago fraccionado (estimación directa)
| Rule | 2025-2026 | 2027 (RDL 43/2026, pending convalidación) | Norm |
|---|---|---|---|
| Rate on rendimiento neto acumulado YTD | **20%** | 20% in general; **19%** if INCN of the previous year (ED, non-agricultural activities) < 250,000 € | RIRPF art. 110.1.a; LIRPF art. 101.11.a (new from 2027) |
| Minus | pagos fraccionados of earlier quarters (computed **without** the minoración of 110.3.c); retenciones YTD (professionals, art. 110.3.a) | same | RIRPF art. 110.1.a and 110.3.a |
| Minoración (art. 110.3.c), by RN act. of the **previous year** | ≤ 9,000: 100 €; 9,000.01-10,000: 75 €; 10,000.01-11,000: 50 €; 11,000.01-12,000: 25 €; > 12,000: 0. Any excess carries forward to later quarters of the same year | same | RIRPF art. 110.3.c |
| Vivienda habitual financing (DT 18ª LIRPF) | 2% of RN, max 660.14 €/quarter, if rend. íntegros previsibles < 33,007.2 | same | art. 110.3.d |
| Exemption (professionals) | Not required if **≥ 70%** of the previous year's activity income had retención | same, plus a new exemption: INCN < 85,000 **and** negative cuota diferencial ≥ the pagos made | RIRPF art. 109.2 (new text from 1-1-2027) |
| Optional "tipo medio" method (2027) | n/a | Each payment = 25% × RN × (state + autonómico tipo medio of the previous year). Requires INCN < 250,000 and a negative cuota diferencial. Opt in during December via censal; for 2027 the option window is **March 2027**. Paid by automatic direct debit; AEAT publishes the amount | RIRPF art. 110.5, DT 22ª (RDL 43/2026) |
| Módulos | 4% (3% with 1 employee, 2% with none) | same | |

---

## 3. IVA

### 3.1 Tipos (Ley 37/1992 LIVA)
| Item | Value | Norm |
|---|---|---|
| General | 21% | art. 90.Uno |
| Reducido | 10% | art. 91.Uno |
| Superreducido | 4% | art. 91.Dos |
| Recargo de equivalencia | 5.2% (general) / 1.4% (10% goods) / 0.5% (4% goods) / 1.75% (tobacco) | art. 161 |

Source: https://www.boe.es/buscar/act.php?id=BOE-A-1992-28740 . Temporary reduced rates (energy/food 2022-2024) have expired and do not apply to 2025-2026 (not shown in the consolidated text).

### 3.2 Modelo 303 (structure)
Quarterly or monthly self-assessment. Sections: (1) IVA devengado, with base and cuota per rate (4/10/21) and recargo de equivalencia; adquisiciones intracomunitarias; ISP (inversión del sujeto pasivo); modificaciones. (2) IVA deducible: interior operations (corrientes / bienes de inversión), importaciones, intracomunitarias, rectificaciones, compensaciones REAGP, regularización bienes de inversión. (3) Resultado: régimen general minus deducible; % atribuible Estado (territorio común = 100%); cuotas a compensar from earlier periods; result to pay, to compensate, or (last period / REDEME registered) to refund. Casilla numbers: **UNVERIFIED** (§0.7). Model approved by Orden HAP/2373/2014 (as amended). 4T: the 303 is filed together with the 390 resumen anual.

### 3.3 SME VAT franchise (Directive (EU) 2020/285)
| Item | Status at 2026-11-30 |
|---|---|
| Transposition deadline | 1-1-2025 |
| Spain | **NOT transposed.** The consolidated LIVA (updated to 25-11-2026) contains **no** franchise régimen. RDL 43/2026 does **not** implement it |
| What RDL 43/2026 does instead (from 1-1-2027) | **"Régimen especial de declaración anual para pequeños empresarios y profesionales"** (LIVA arts. 163 novovicies-duotricies; RIVA art. 61 octodecies, DT 7ª). Who: personas físicas / ESPJ (entidades en atribución de rentas) whose members are all individuals, volumen de operaciones prior year ≤ **85,000 €**. Effect: **annual** liquidation period, with 3 pagos a cuenta (Apr/Jul/Oct, each = 1/4 of the prior year's annual cuota) charged by **automatic direct debit on 20 Apr / 20 Jul / 20 Oct**. Final settlement in the annual return (30 January). VAT is still charged and deducted as normal. Incompatible with simplificado, REGE, criterio de caja (an opt-out window exists), REDEME and cuenta corriente tributaria. Opt-in for 2027: **March 2027**; afterwards in December or at the start of activity. Renouncing binds for 3 years. Status: **norma publicada (RDL), pending convalidación** |
| Infringement | Commission action reported (C-504/26). **UNVERIFIED** |

---

## 4. Calendario fiscal

### 4.1 2026 (AEAT Calendario del contribuyente 2026)
Source: https://sede.agenciatributaria.gob.es/Sede/ayuda/calendario-contribuyente/calendario-contribuyente-2026/plazos-presentacion-autoliquidaciones-domiciliacion-bancaria.html

| Modelo | Period | Presentación | Domiciliación |
|---|---|---|---|
| 303, 130 | 4T 2025 | 1-30 Jan 2026 | 1-27 Jan |
| 111, 115 | 4T 2025 | 1-20 Jan 2026 | 1-15 Jan |
| 303, 130, 111, 115 | 1T 2026 | 1-20 Apr 2026 | 1-15 Apr |
| same | 2T 2026 | 1-20 Jul 2026 | 1-15 Jul |
| same | 3T 2026 | 1-20 Oct 2026 | 1-15 Oct |
| 390 (resumen IVA 2025) | annual | until 30 Jan 2026 | n/a |
| 190, 180 (resúmenes 2025) | annual | until **2 Feb 2026** (31 Jan fell on a Saturday) | n/a |
| 347 (2025) | annual | until **2 Mar 2026** (28 Feb fell on a Saturday) | n/a |
| Renta 2025 (modelo 100) | annual | **8 Apr - 30 Jun 2026** | until 25 Jun |
| IS 200 (calendar-year companies) | annual | 1-27 Jul 2026 | 1-22 Jul |

Renta dates: https://sede.agenciatributaria.gob.es/Sede/todas-noticias/2026/marzo/18/campana-renta-2025.html (Orden HAC/277/2026).

### 4.2 2027 (DERIVED, official calendar not yet published; next-business-day rule applied)
| Modelo | Period | Statutory window | Derived 2027 deadline |
|---|---|---|---|
| 303, 130 | 4T 2026 | 1-30 Jan | **1 Feb 2027** (30 Jan is a Saturday) |
| 111, 115 | 4T 2026 | 1-20 Jan | 20 Jan 2027 |
| 390 | 2026 | 1-30 Jan | 1 Feb 2027 |
| 190, 180 | 2026 | 1-31 Jan | 1 Feb 2027 (31 Jan is a Sunday) |
| 347 | 2026 | February | 1 Mar 2027 (28 Feb is a Sunday) |
| 303, 130, 111, 115 | 1T / 2T / 3T 2027 | 1-20 Apr / Jul / Oct | 20 Apr, 20 Jul, 20 Oct 2027 |
| 303/130/111/115 | 4T 2027 | Jan 2028 | 130/303: 31 Jan 2028 (30 Jan is a Sunday); 111/115: 20 Jan 2028 |
| New IVA annual régimen | option | March 2027 | pagos a cuenta charged 20 Apr, 20 Jul, 20 Oct 2027 |
| New 130 tipo-medio option | option | March 2027 | |
| Renuncias módulos / simplificado for 2027 | | 26 Nov - 31 Dec 2026 | RDL 43/2026 DT única |
| Renta 2026 | | UNVERIFIED | |

---

## 5. Impuesto sobre Sociedades (Ley 27/2014 art. 29; DT 44ª added by Ley 7/2024)
| Entity | 2025 | 2026 | 2027 | 2028 | 2029+ |
|---|---|---|---|---|---|
| General | 25% | 25% | 25% | 25% | 25% |
| Microempresa (INCN prior year < 1 M€): first 50,000 € of base / rest | 21% / 22% | 19% / 21% | 17% / 20% | 17% / 20% | 17% / 20% |
| ERD (art. 101, INCN < 10 M€), not micro | 24% | 23% | 22% | 21% | 20% |
| Entidades de nueva creación (first year with positive base + the next) | 15% | 15% | 15% | 15% | 15% |
| Entidad patrimonial | 25% (the reduced rates do not apply) | | | | |

Source: https://www.boe.es/buscar/act.php?id=BOE-A-2014-12328 (art. 29.1 permanent text: 17/20 micro, 20 ERD, 15 nueva creación; DT 44ª: 2025-2028 transitional rates). The 50,000 € tramo is prorated for periods shorter than a year.

---

## 6. VERI\*FACTU / RSIF (RD 1007/2023)
| Step | Deadline | Status |
|---|---|---|
| RD 1007/2023 (original) | 1-7-2025 | superseded |
| RD 254/2025 | IS taxpayers 1-1-2026; others 1-7-2026 | superseded |
| RDL 15/2025, de 2 dic | IS taxpayers 1-1-2027; others 1-7-2027 | superseded (cited as precedent in RDL 43/2026) |
| **RDL 43/2026, de 24 nov (DF 1ª, new DF 4ª RD 1007/2023)** | **All obligados (art. 3.1)**: adapted systems required when the **24-month period of RD 238/2026 DF 4ª.1.b)** ends. That period counts from the entry into force of the e-invoicing Orden. **Orden HAC/1028/2026** (BOE 5-10-2026) is reported to have entered into force on **6-10-2026**, giving **6-10-2028** (derived) | **Current rule**: published, in force since 26-11-2026, pending convalidación |
| Software producers (art. 3.2) | 9 months from the Orden of DF 3ª RD 1007/2023 (Orden HAC/1177/2024) | unchanged wording |
| Related: B2B e-invoicing (RD 238/2026, BOE 31-3-2026) | VO > 8 M€: 12 months after the Orden (≈ 6-10-2027); rest: 24 months (≈ 6-10-2028). Both derived | published |

Sources: https://www.boe.es/diario_boe/txt.php?id=BOE-A-2026-24701 ; https://www.boe.es/buscar/act.php?id=BOE-A-2026-7295 ; Orden HAC/1028/2026 entry into force per AEAT: https://sede.agenciatributaria.gob.es/Sede/iva/novedades-iva/novedades-normativa-2026/orden-hac-1028-2026-2-electronica.html

---

## 7. Cotización trabajadores por cuenta ajena (Régimen General) and SMI

### 7.1 Tipos (Orden PJC/178/2025 and Orden PJC/297/2026)
| Concepto | Empresa 2025 | Trabajador 2025 | Empresa 2026 | Trabajador 2026 |
|---|---|---|---|---|
| Contingencias comunes | 23.60% | 4.70% | 23.60% | 4.70% |
| Desempleo, indefinido | 5.50% | 1.55% | 5.50% | 1.55% |
| Desempleo, duración determinada | 6.70% | 1.60% | 6.70% | 1.60% |
| FOGASA | 0.20% | n/a | 0.20% | n/a |
| Formación profesional | 0.60% | 0.10% | 0.60% | 0.10% |
| MEI | 0.67% | 0.13% | 0.75% | 0.15% |
| AT/EP | tarifa de primas (by CNAE), paid by the company | n/a | tarifa (LGSS DA 61ª, per RDL 3/2026 DF 1ª) | n/a |
| **Total company, indefinido, excl. AT/EP** | **30.57%** | **6.48%** | **30.65%** | **6.50%** |
| MEI 2027 (LGSS DT 43ª) | | | 0.83% (2027) | 0.17% (2027) |

### 7.2 Bases and topes
| Item | 2025 | 2026 |
|---|---|---|
| Tope máximo / base máx. all groups | 4,909.50 €/mes | **5,101.20 €/mes** |
| Base mín. grupo 1 | 1,929.00 | 1,989.30 |
| Base mín. grupo 2 / 3 | UNVERIFIED (not extracted) | 1,649.70 / 1,435.20 |
| Base mín. grupos 4-7 (= tope mínimo, SMI × 7/6) | 1,381.20 | 1,424.40 |
| Cotización adicional de solidaridad | 0.92% (4,909.51-5,400.45); 1.00% (to 7,364.25); 1.17% (above) | **1.15%** (5,101.21-5,611.32; 0.96 empresa / 0.19 trabajador); **1.25%** (to 7,651.80; 1.04/0.21); **1.46%** (above; 1.22/0.24) |

### 7.3 SMI
| Year | Monthly (14 pagas) | Annual | Daily | Norm |
|---|---|---|---|---|
| 2025 | 1,184 € | 16,576 € | 39.47 € (UNVERIFIED) | RD 87/2025 (annual figure confirmed in the RDL 5/2026 preamble) |
| 2026 | **1,221 €** | **17,094 €** | 40.70 € | **RD 126/2026**, de 18 feb (BOE 19-2-2026, BOE-A-2026-3815), effects 1-1-2026 |
| 2027 | UNVERIFIED | UNVERIFIED (18,004 implied by DA 61ª IRPF) | | |

---

### Primary sources (BOE consolidated or diario)
- LGSS: https://www.boe.es/buscar/act.php?id=BOE-A-2015-11724
- LETA (Ley 20/2007): https://www.boe.es/buscar/act.php?id=BOE-A-2007-13409
- RDL 13/2022: https://www.boe.es/buscar/act.php?id=BOE-A-2022-12482
- Orden PJC/178/2025: https://www.boe.es/diario_boe/txt.php?id=BOE-A-2025-3780
- Orden PJC/297/2026: https://www.boe.es/diario_boe/txt.php?id=BOE-A-2026-7296
- RDL 3/2026: https://www.boe.es/buscar/act.php?id=BOE-A-2026-2548
- RDL 5/2026: https://www.boe.es/diario_boe/txt.php?id=BOE-A-2026-3810
- RDL 38/2026: https://www.boe.es/diario_boe/txt.php?id=BOE-A-2026-24120
- RDL 43/2026: https://www.boe.es/diario_boe/txt.php?id=BOE-A-2026-24701
- Ley 5/2025: https://www.boe.es/diario_boe/txt.php?id=BOE-A-2025-15424
- LIRPF: https://www.boe.es/buscar/act.php?id=BOE-A-2006-20764
- RIRPF: https://www.boe.es/buscar/act.php?id=BOE-A-2007-6820
- LIVA: https://www.boe.es/buscar/act.php?id=BOE-A-1992-28740
- LIS: https://www.boe.es/buscar/act.php?id=BOE-A-2014-12328
- RD 238/2026: https://www.boe.es/buscar/act.php?id=BOE-A-2026-7295
- RD 126/2026 (SMI): https://www.boe.es/eli/es/rd/2026/02/18/126 (values via secondary sources plus the RDL 5/2026 preamble)
