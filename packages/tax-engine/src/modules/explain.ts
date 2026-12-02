/**
 * «¿Por qué esta cifra?»: explicación de cada paso del desglose de un cálculo.
 *
 * Los textos se redactan una sola vez y se versionan con el motor (no se generan en tiempo real):
 * cada regla del desglose (`ruleId`) tiene qué es, la fórmula, de qué cifras depende y el
 * precepto que la ampara. Función pura y determinista; sirve igual en servidor y navegador.
 */
import { SOURCES, type SourceId } from "../sources";
import type { CalculationResult, LegalSource, TraceStep } from "../types";

interface RuleDoc {
  /** Qué es esta cifra, en lenguaje llano. */
  what: string;
  /** Cómo se obtiene. Las casillas se citan por su número. */
  formula: string;
  /** Pasos del mismo desglose de los que depende (por `ruleId`; `*` al final admite cualquier sufijo). */
  inputs?: string[];
  /** Fuente y, si procede, el precepto concreto. */
  sources: Array<[SourceId, string?]>;
}

const IRPF_130 = "Art. 110.1.a) del Reglamento del IRPF (pago fraccionado en estimación directa)";
const INSTR_130 = "Instrucciones de cumplimentación del modelo 130";
const INSTR_303 = "Instrucciones de cumplimentación del modelo 303";
const LIVA_DEVENGO = "Art. 75 (devengo) y arts. 90 y 91 (tipos impositivos)";
const LIVA_DECLARACION = "Art. 164 (declaración-liquidación del IVA)";
const COTIZACION = "Tipos de cotización del ejercicio: ley de presupuestos y orden anual de cotización de la Seguridad Social";

export const RULE_DOCS: Record<string, RuleDoc> = {
  /* ---------------- Modelo 130 ---------------- */
  "M130.C01": {
    what: "Todo lo que has facturado desde el 1 de enero hasta el último día del trimestre, sin IVA.",
    formula: "Suma de las bases imponibles de tus facturas emitidas del año hasta el cierre del trimestre.",
    sources: [["RIRPF", IRPF_130], ["AEAT_130", INSTR_130]],
  },
  "M130.C02": {
    what: "Los gastos de tu actividad que Hacienda admite, acumulados desde enero, sin IVA.",
    formula: "Suma de las bases de tus gastos deducibles (solo la parte que corresponde a la actividad) hasta el cierre del trimestre.",
    sources: [["LIRPF", "Art. 28 (rendimiento neto de actividades económicas)"], ["RIRPF", IRPF_130], ["AEAT_130", INSTR_130]],
  },
  "M130.C03": {
    what: "Tu beneficio acumulado del año.",
    formula: "Casilla 01 − casilla 02.",
    inputs: ["M130.C01", "M130.C02"],
    sources: [["RIRPF", IRPF_130], ["AEAT_130", INSTR_130]],
  },
  "M130.C04": {
    what: "La parte de tu beneficio que adelantas a Hacienda a cuenta de la renta.",
    formula: "Casilla 03 × 20 % (8 % si tienes derecho a la reducción de Ceuta y Melilla o de La Palma).",
    inputs: ["M130.C03"],
    sources: [["RIRPF", IRPF_130 + " y art. 110.2"], ["AEAT_130", INSTR_130]],
  },
  "M130.C05": {
    what: "Lo que ya ingresaste en el 130 de los trimestres anteriores de este año, que se resta para no pagarlo dos veces.",
    formula: "Suma de los importes a ingresar de los 130 de trimestres anteriores del mismo año.",
    sources: [["RIRPF", IRPF_130], ["AEAT_130", INSTR_130]],
  },
  "M130.C06": {
    what: "Las retenciones que tus clientes ya han pagado a Hacienda en tu nombre (las que ves en tus facturas emitidas).",
    formula: "Suma de las retenciones de IRPF de tus facturas emitidas del año hasta el cierre del trimestre.",
    sources: [["RIRPF", IRPF_130], ["AEAT_130", INSTR_130]],
  },
  "M130.C07": {
    what: "El pago fraccionado antes de aplicar minoraciones.",
    formula: "Casilla 04 − casilla 05 − casilla 06.",
    inputs: ["M130.C04", "M130.C05", "M130.C06"],
    sources: [["RIRPF", IRPF_130], ["AEAT_130", INSTR_130]],
  },
  "M130.C13": {
    what: "Una reducción para quienes tuvieron rendimientos bajos el año anterior.",
    formula: "Importe fijo según el rendimiento neto del año anterior (tabla del art. 110.3.c) del Reglamento).",
    sources: [["RIRPF", "Art. 110.3.c) (minoración por rendimientos bajos)"], ["AEAT_130", INSTR_130]],
  },
  "M130.C15": {
    what: "Resultados negativos de trimestres anteriores que se descuentan ahora.",
    formula: "Importe negativo de trimestres anteriores del mismo año, pendiente de deducir.",
    sources: [["RIRPF", IRPF_130], ["AEAT_130", INSTR_130]],
  },
  "M130.C19": {
    what: "Lo que pagas con el 130 este trimestre. Si es negativo, no pagas nada y el importe se descuenta en los siguientes.",
    formula: "Casilla 07 − minoración (casilla 13) − resultados negativos anteriores (casilla 15).",
    inputs: ["M130.C07", "M130.C13", "M130.C15"],
    sources: [["RIRPF", IRPF_130], ["AEAT_130", INSTR_130]],
  },

  /* ---------------- Modelo 303 ---------------- */
  "M303.DEVENGADO.*": {
    what: "El IVA que has repercutido a tus clientes con este tipo: no es tuyo, lo ingresas a Hacienda.",
    formula: "Suma de las cuotas de IVA de tus facturas emitidas del trimestre con este tipo (la cuota que figura en cada factura).",
    sources: [["LIVA", LIVA_DEVENGO], ["AEAT_303", INSTR_303]],
  },
  "M303.C27": {
    what: "Todo el IVA que has repercutido en el trimestre.",
    formula: "Suma de las cuotas devengadas de todos los tipos.",
    inputs: ["M303.DEVENGADO.*"],
    sources: [["LIVA", LIVA_DEVENGO], ["AEAT_303", INSTR_303]],
  },
  "M303.DEDUCIBLE.*": {
    what: "El IVA que has pagado en tus gastos con este tipo y que puedes descontar.",
    formula: "Suma de las cuotas de IVA de tus gastos del trimestre con este tipo, solo en la parte deducible (si un gasto es en parte personal, solo cuenta su porcentaje de actividad).",
    sources: [["LIVA", "Arts. 92 a 114 (deducciones)"], ["AEAT_303", INSTR_303]],
  },
  "M303.BIENES_INVERSION": {
    what: "IVA de bienes de inversión que se deduce aparte.",
    formula: "Cuota de IVA soportado en bienes de inversión indicada.",
    sources: [["LIVA", "Arts. 92 a 114 (deducciones)"], ["AEAT_303", INSTR_303]],
  },
  "M303.C45": {
    what: "Todo el IVA que puedes descontar este trimestre.",
    formula: "Suma de las cuotas deducibles (y de bienes de inversión).",
    inputs: ["M303.DEDUCIBLE.*", "M303.BIENES_INVERSION"],
    sources: [["LIVA", "Arts. 92 a 114 (deducciones)"], ["AEAT_303", INSTR_303]],
  },
  "M303.C46": {
    what: "La diferencia entre el IVA que cobraste y el que puedes descontar.",
    formula: "Casilla 27 − casilla 45.",
    inputs: ["M303.C27", "M303.C45"],
    sources: [["LIVA", LIVA_DECLARACION], ["AEAT_303", INSTR_303]],
  },
  "M303.C78": {
    what: "Saldos a favor de trimestres anteriores que se aplican ahora.",
    formula: "El menor entre la casilla 46 y las cuotas pendientes de compensar.",
    inputs: ["M303.C46"],
    sources: [["LIVA", "Art. 99 (compensación)"], ["AEAT_303", INSTR_303]],
  },
  "M303.C71": {
    what: "Lo que pagas (positivo) o dejas a compensar (negativo) con el 303 de este trimestre.",
    formula: "Casilla 46 − cuotas compensadas (casilla 78).",
    inputs: ["M303.C46", "M303.C78"],
    sources: [["LIVA", LIVA_DECLARACION + "; arts. 99 y 115 (compensación y devolución)"], ["AEAT_303", INSTR_303]],
  },

  /* ---------------- Modelos anuales (390, 347, 190 y 180) ---------------- */
  "M390A.DEVENGADO.*": {
    what: "El IVA que repercutiste a tus clientes en el año con este tipo.",
    formula: "Suma de las cuotas devengadas de tus cuatro 303 con este tipo.",
    sources: [["LIVA", "Arts. 75 y 164 (devengo y obligaciones)"], ["AEAT_390_INSTR", "Régimen ordinario"]],
  },
  "M390A.C34": {
    what: "Todo el IVA devengado del año.",
    formula: "Suma de las cuotas devengadas de todos los tipos (casilla 27 de cada 303).",
    inputs: ["M390A.DEVENGADO.*"],
    sources: [["AEAT_390_INSTR", "Casillas 33 y 34"]],
  },
  "M390A.C47": {
    what: "Total de cuotas de IVA y recargo de equivalencia devengadas.",
    formula: "Casilla 34 (no hay recargo de equivalencia en el panel).",
    inputs: ["M390A.C34"],
    sources: [["AEAT_390_INSTR", "Casilla 47"]],
  },
  "M390A.DEDUCIBLE.*": {
    what: "El IVA que pagaste en tus gastos del año con este tipo y que pudiste deducir.",
    formula: "Suma de las cuotas deducibles de tus cuatro 303 con este tipo (en gastos de uso mixto, solo la parte deducible).",
    sources: [["LIVA", "Arts. 92 a 114 (deducciones)"], ["AEAT_390_INSTR", "IVA deducible"]],
  },
  "M390A.C64": {
    what: "Todo el IVA que dedujiste en el año.",
    formula: "Cuotas deducibles de operaciones corrientes (casilla 49) más las de bienes de inversión (casilla 51).",
    inputs: ["M390A.DEDUCIBLE.*"],
    sources: [["AEAT_390_INSTR", "Casillas 48 a 51"]],
  },
  "M390A.C65": {
    what: "La diferencia entre el IVA devengado y el deducible del año: el resultado del régimen general.",
    formula: "Casilla 47 − total a deducir. Es la suma de la casilla 46 de tus cuatro 303.",
    inputs: ["M390A.C34", "M390A.C64"],
    sources: [["AEAT_390_INSTR", "Casilla 65"]],
  },
  "M390A.C85": {
    what: "Cuotas de años anteriores que aplicaste a compensar este año.",
    formula: "Lo indicado (suma de la casilla 78 de tus 303), sin pasar del resultado del año.",
    inputs: ["M390A.C65"],
    sources: [["AEAT_390_INSTR", "Casilla 85"], ["LIVA", "Art. 99 (compensación)"]],
  },
  "M390A.C86": {
    what: "Resultado de la liquidación anual: informativo, no se paga nada con el 390.",
    formula: "Casilla 84 + casilla 659 − casilla 85 (aquí sin régimen simplificado ni IVA de importación diferido).",
    inputs: ["M390A.C65", "M390A.C85"],
    sources: [["AEAT_390_INSTR", "Casilla 86"]],
  },
  "M347A.ANUAL.*": {
    what: "Lo que has facturado a esa persona (o te ha facturado ella) en el año, con IVA.",
    formula: "Suma de base e IVA de tus facturas confirmadas con esa contraparte, ventas y compras por separado, sin las que llevan retención.",
    sources: [["RGAT", "Arts. 33.1 y 34.2.a"], ["AEAT_347"]],
  },
  "M347A.UMBRAL": {
    what: "El importe a partir del cual hay que declarar a una contraparte.",
    formula: "Se declara si el total del año con ella supera 3.005,06 € (IVA incluido).",
    sources: [["RGAT", "Arts. 32.c y 33.1"], ["AEAT_347"]],
  },
  "M347A.DECLARABLES": {
    what: "Cuántas contrapartes entrarían en el 347.",
    formula: "Las que superan el umbral y tienen un NIF válido.",
    inputs: ["M347A.ANUAL.*", "M347A.UMBRAL"],
    sources: [["RGAT", "Arts. 33 y 34"]],
  },
  "M190A.PERCEPTORES": {
    what: "Cuántos profesionales distintos cobraron con retención en el año.",
    formula: "Perceptores distintos por NIF (sin NIF, por nombre) entre las facturas con retención pagadas en el año.",
    sources: [["AEAT_190_DR"], ["RIRPF", "Arts. 75, 76 y 95.1"]],
  },
  "M190A.BASE": {
    what: "Lo que pagaste a profesionales en el año con retención, sin IVA.",
    formula: "Suma de las bases de las facturas con retención de los cuatro 111, por fecha de pago.",
    sources: [["AEAT_190_DR"], ["RIRPF", "Art. 78.1 (cuándo nace la obligación de retener)"]],
  },
  "M190A.RETENCIONES": {
    what: "Lo que retuviste a profesionales en el año.",
    formula: "Suma de las retenciones de las facturas, igual que la casilla 09 de tus cuatro 111.",
    inputs: ["M190A.BASE"],
    sources: [["AEAT_190_DR"], ["RIRPF", "Art. 95.1 (tipos)"]],
  },
  "M180A.PERCEPTORES": {
    what: "Cuántos arrendadores distintos cobraron con retención en el año.",
    formula: "Arrendadores distintos por NIF (sin NIF, por nombre) entre las facturas de alquiler con retención pagadas en el año.",
    sources: [["AEAT_180_DR"], ["ORDEN_115_180"]],
  },
  "M180A.BASE": {
    what: "Lo que pagaste de alquiler con retención en el año, sin IVA.",
    formula: "Suma de las bases de las facturas de alquiler con retención de los cuatro 115, por fecha de pago.",
    sources: [["AEAT_180_DR"], ["RIRPF", "Art. 100 (base de la retención)"]],
  },
  "M180A.RETENCIONES": {
    what: "Lo que retuviste por alquiler en el año.",
    formula: "Suma de las retenciones de las facturas, igual que la casilla 03 de tus cuatro 115.",
    inputs: ["M180A.BASE"],
    sources: [["AEAT_180_DR"], ["RIRPF", "Art. 100"]],
  },

  /* ---------------- Reserva fiscal ---------------- */
  "RES.NETO_HOY": {
    what: "Tu beneficio acumulado del año hasta hoy.",
    formula: "Ingresos − gastos deducibles − cuota de autónomos pagada (si se ha indicado).",
    sources: [["LIRPF", "Art. 28 (rendimiento neto de actividades económicas)"]],
  },
  "RES.PROYECCION": {
    what: "Lo que ganarías en el año si mantienes el ritmo actual.",
    formula: "Beneficio acumulado × 12 / meses transcurridos.",
    inputs: ["RES.NETO_HOY"],
    sources: [["LIRPF", "Arts. 28 y 30 (rendimiento de actividades económicas)"]],
  },
  "RES.IRPF_ANUAL": {
    what: "El IRPF que saldría de toda tu renta del año con ese beneficio, tras aplicar los mínimos personales y familiares.",
    formula: "Escala estatal más autonómica sobre (proyección − gastos de difícil justificación − mínimos personales y familiares).",
    inputs: ["RES.PROYECCION"],
    sources: [["LIRPF", "Arts. 56 a 61 (mínimos), 63 y 74 (escalas estatal y autonómica)"], ["RIRPF", "Art. 30 (gastos de difícil justificación en estimación directa simplificada)"]],
  },
  "RES.IRPF_DEVENGADO": {
    what: "La parte de ese IRPF que corresponde a lo que ya has ganado.",
    formula: "IRPF anual proyectado ÷ (12 / meses transcurridos).",
    inputs: ["RES.IRPF_ANUAL"],
    sources: [["LIRPF", "Arts. 63 y 74 (escalas)"]],
  },
  "RES.IRPF_RESERVA": {
    what: "El IRPF que todavía tienes que apartar: lo devengado menos lo que ya se ha adelantado.",
    formula: "IRPF devengado − retenciones de tus clientes − pagos fraccionados (130) ya vencidos; nunca menos de cero.",
    inputs: ["RES.IRPF_DEVENGADO"],
    sources: [["RIRPF", IRPF_130], ["LIRPF", "Art. 99 (retenciones y pagos a cuenta)"]],
  },
  "RES.IVA": {
    what: "El IVA que has cobrado y todavía no has ingresado, una vez descontado el IVA de tus gastos.",
    formula: "IVA repercutido pendiente − IVA soportado deducible pendiente; nunca menos de cero.",
    sources: [["LIVA", "Arts. 75, 90 y 91 (devengo y tipos), 92 a 114 (deducciones) y 164 (declaración-liquidación)"]],
  },
  "RES.TOTAL": {
    what: "Lo que no es tuyo y deberías tener apartado hoy.",
    formula: "IRPF pendiente + IVA pendiente.",
    inputs: ["RES.IRPF_RESERVA", "RES.IVA"],
    sources: [["LIRPF"], ["LIVA"]],
  },

  /* ---------------- Cuota de autónomos ---------------- */
  "RETA.RENDIMIENTO": {
    what: "Lo que prevés ganar en el año antes de pagar la propia cuota de autónomos.",
    formula: "Ingresos − gastos de la actividad (sin la cuota de autónomos).",
    sources: [["LGSS", "Art. 308 (cotización por rendimientos reales)"], ["RDL_13_2022"]],
  },
  "RETA.GASTOS_GENERICOS": {
    what: "Una reducción automática que la Seguridad Social aplica a tu rendimiento.",
    formula: "Rendimiento neto × porcentaje de gastos genéricos del ejercicio.",
    inputs: ["RETA.RENDIMIENTO"],
    sources: [["LGSS", "Art. 308 (rendimientos computables)"], ["RDL_13_2022"]],
  },
  "RETA.MENSUAL": {
    what: "Con lo que se te sitúa en la tabla de tramos.",
    formula: "(Rendimiento neto − gastos genéricos) ÷ 12.",
    inputs: ["RETA.RENDIMIENTO", "RETA.GASTOS_GENERICOS"],
    sources: [["LGSS", "Art. 308 (rendimientos computables)"], ["RDL_13_2022"]],
  },
  "RETA.TRAMO": {
    what: "El tramo de la tabla oficial en el que cae tu rendimiento mensual.",
    formula: "Se busca el tramo cuyo intervalo contiene el rendimiento mensual.",
    inputs: ["RETA.MENSUAL"],
    sources: [["RDL_13_2022", "Tabla de tramos de rendimientos y bases de cotización"], ["SS_AUTONOMOS"]],
  },
  "RETA.BASE": {
    what: "La base sobre la que se calcula tu cuota (dentro del mínimo y el máximo del tramo).",
    formula: "Base mínima del tramo salvo que elijas otra dentro de su horquilla.",
    inputs: ["RETA.TRAMO"],
    sources: [["RDL_13_2022", "Tabla de tramos de rendimientos y bases de cotización"], ["SS_AUTONOMOS"]],
  },
  "RETA.CUOTA": {
    what: "Lo que pagas cada mes a la Seguridad Social.",
    formula: "Base de cotización × tipo total de cotización del ejercicio.",
    inputs: ["RETA.BASE"],
    sources: [["LGSS", "Art. 308 (base de cotización por rendimientos reales)"], ["SS_AUTONOMOS", COTIZACION]],
  },
  "RETA.TARIFA_PLANA": {
    what: "La cuota reducida de los primeros meses.",
    formula: "Importe fijo mensual de la tarifa plana.",
    sources: [["LETA", "Art. 38 ter (cuota reducida por inicio de actividad)"], ["SS_AUTONOMOS"]],
  },

  /* ---------------- Panel «tu dinero frente a Hacienda» ---------------- */
  "SPLIT.COBRADO": {
    what: "Lo que has facturado según las facturas emitidas que has registrado, con su IVA y ya sin las retenciones.",
    formula: "Suma del total de tus facturas emitidas confirmadas del año.",
    sources: [["AEAT_LIBROS"]],
  },
  "SPLIT.PENDIENTE_COBRO": {
    what: "Facturas emitidas que has marcado como pendientes de cobro: el dinero aún no está en tu cuenta.",
    formula: "Suma del total de las facturas emitidas del año con estado «pendiente de cobro».",
    sources: [["AEAT_LIBROS"]],
  },
  "SPLIT.IVA_NO_COBRADO": {
    what: "El IVA de las facturas que aún no te han pagado. Hacienda lo reclama igualmente: el IVA se devenga al emitir la factura, no al cobrarla.",
    formula: "Suma del IVA de las facturas emitidas del año con estado «pendiente de cobro».",
    sources: [["LIVA", "Art. 75 (devengo en el momento de prestar el servicio o entregar el bien) y art. 80.Cuatro (modificación de la base imponible por impago)"], ["AEAT_303"]],
  },
  "SPLIT.PAGADO": {
    what: "Lo que has pagado en gastos, con su IVA.",
    formula: "Suma del total de tus facturas de gastos confirmadas del año.",
    sources: [["AEAT_LIBROS"]],
  },
  "SPLIT.PENDIENTE_PAGO": {
    what: "Facturas de gastos que has marcado como pendientes de pago: el dinero sigue en tu cuenta, pero ya es de tus proveedores.",
    formula: "Suma del total (con IVA y sin la retención) de las facturas de gastos del año con estado «pendiente de pago».",
    sources: [["AEAT_LIBROS"]],
  },
  "SPLIT.IVA_INGRESADO": {
    what: "El IVA de trimestres cuyo plazo ya pasó: se supone que lo ingresaste y ya no está en tu cuenta.",
    formula: "Suma de los resultados a ingresar de los 303 de trimestres vencidos.",
    sources: [["LIVA", LIVA_DECLARACION], ["AEAT_303"]],
  },
  "SPLIT.130_INGRESADO": {
    what: "Los pagos del 130 de trimestres cuyo plazo ya pasó: se supone que los ingresaste.",
    formula: "Suma de los importes a ingresar de los 130 de trimestres vencidos.",
    sources: [["RIRPF", IRPF_130], ["AEAT_130"]],
  },
  "SPLIT.DINERO": {
    what: "El dinero que tendrías si lo registrado estuviera cobrado y pagado (salvo lo que marcaste como pendiente de cobro) y hubieras ingresado lo vencido.",
    formula: "Facturado − pendiente de cobro − pagado + gastos pendientes de pago − IVA ya ingresado − 130 ya ingresados − retenciones (111 y 115) ya ingresadas.",
    inputs: ["SPLIT.COBRADO", "SPLIT.PENDIENTE_COBRO", "SPLIT.PAGADO", "SPLIT.PENDIENTE_PAGO", "SPLIT.IVA_INGRESADO", "SPLIT.130_INGRESADO", "SPLIT.RETENCIONES_INGRESADAS"],
    sources: [["AEAT_LIBROS"]],
  },
  "SPLIT.RETENCIONES_INGRESADAS": {
    what: "Las retenciones de los modelos 111 y 115 de trimestres cuyo plazo ya pasó: se supone que las ingresaste.",
    formula: "Suma de los resultados a ingresar de los 111 y 115 de trimestres vencidos.",
    sources: [["RIRPF", "Arts. 76, 78 y 100 (obligados a retener, devengo y retención del alquiler)"], ["AEAT_111"], ["AEAT_115"]],
  },
  "SPLIT.RETENCIONES": {
    what: "Las retenciones que has practicado a profesionales y arrendadores y aún no has ingresado. No las pagaste al proveedor: están en tu cuenta, pero son de Hacienda.",
    formula: "Suma de los resultados a ingresar de los 111 y 115 del trimestre en curso y, si no venció, del anterior.",
    sources: [["RIRPF", "Arts. 76, 78 y 100 (obligados a retener, devengo y retención del alquiler)"], ["AEAT_111"], ["AEAT_115"]],
  },
  "SPLIT.IVA": {
    what: "El IVA pendiente de ingresar: lo cobraste a tus clientes, pero no es tuyo.",
    formula: "IVA repercutido pendiente − IVA soportado deducible pendiente (trimestre en curso y, si aún no venció, el anterior).",
    sources: [["LIVA", "Arts. 75, 90 y 91 (devengo y tipos), 92 a 114 (deducciones) y 164 (declaración-liquidación)"], ["AEAT_303"]],
  },
  "SPLIT.IRPF_130": {
    what: "El adelanto de IRPF que ingresas en el próximo 130.",
    formula: "Resultado del modelo 130 del trimestre en curso.",
    sources: [["RIRPF", IRPF_130], ["AEAT_130"]],
  },
  "SPLIT.IRPF_RENTA": {
    what: "El IRPF que no cubre el 130 y que se ajustará cuando presentes la renta.",
    formula: "IRPF pendiente de la reserva − 130 del trimestre (nunca menos de cero).",
    inputs: ["SPLIT.IRPF_130"],
    sources: [["LIRPF", "Arts. 63 y 74"], ["RIRPF", IRPF_130]],
  },
  "SPLIT.HACIENDA": {
    what: "Todo lo que, de lo que tienes, es de Hacienda.",
    formula: "IVA + IRPF del trimestre + IRPF de la renta + retenciones practicadas (111 y 115).",
    inputs: ["SPLIT.IVA", "SPLIT.IRPF_130", "SPLIT.IRPF_RENTA", "SPLIT.RETENCIONES"],
    sources: [["LIVA"], ["LIRPF"]],
  },
  "SPLIT.TUYO": {
    what: "Lo que queda para ti una vez apartado lo de Hacienda.",
    formula: "Dinero estimado − total que es de Hacienda − gastos pendientes de pago a proveedores.",
    inputs: ["SPLIT.DINERO", "SPLIT.HACIENDA", "SPLIT.PENDIENTE_PAGO"],
    sources: [["LIVA"], ["LIRPF"]],
  },
  "SPLIT.TUYO_TRAS_CUOTA": {
    what: "Lo tuyo después de reservar la próxima cuota de autónomos.",
    formula: "Lo que es tuyo − cuota mensual de autónomos de la base elegida.",
    inputs: ["SPLIT.TUYO"],
    sources: [["LGSS", "Art. 308"], ["SS_AUTONOMOS", COTIZACION]],
  },

  /* ---------------- Liquidez real: saldo frente a reserva fiscal ---------------- */
  "LIQ.SALDO": {
    what: "El saldo de tu cuenta que has indicado. No lo leemos del banco: es el que tú nos dices, a la fecha que nos dices.",
    formula: "Importe y fecha introducidos por ti.",
    sources: [["AEAT_LIBROS"]],
  },
  "LIQ.RESERVA": {
    what: "Lo que de ese saldo es de Hacienda: IVA pendiente de ingresar, IRPF (130 y renta) y retenciones que descontaste a profesionales y arrendadores.",
    formula: "Total que es de Hacienda en «Tu dinero frente a Hacienda» + retenciones de gastos aún sin pagar.",
    inputs: ["SPLIT.HACIENDA", "LIQ.RETENCION_PENDIENTE"],
    sources: [["LIVA", "Arts. 75, 90 y 91 (devengo y tipos) y 164 (declaración-liquidación)"], ["LIRPF"], ["RIRPF", "Arts. 76, 78 y 100 (obligados a retener, devengo y retención del alquiler)"]],
  },
  "LIQ.RETENCION_PENDIENTE": {
    what: "La retención de las facturas de profesionales o de alquiler que aún no has pagado. No se la pagas al proveedor, pero la ingresarás a Hacienda en el 111 o 115 del trimestre en que pagues.",
    formula: "Suma de la retención de los gastos pendientes de pago y sin fecha de pago.",
    sources: [["RIRPF", "Art. 78.1 (la obligación de retener nace al pagar)"]],
  },
  "LIQ.PAGOS_PENDIENTES": {
    what: "Lo que debes a tus proveedores en facturas de gastos que aún no has pagado: está en tu cuenta, pero no es tuyo.",
    formula: "Suma del total (con IVA y sin la retención) de las facturas de gastos marcadas como pendientes de pago.",
    inputs: ["SPLIT.PENDIENTE_PAGO"],
    sources: [["AEAT_LIBROS"]],
  },
  "LIQ.LIBRE": {
    what: "El dinero de tu cuenta que de verdad es tuyo: lo que queda al apartar lo de Hacienda y lo de tus proveedores.",
    formula: "Saldo − reserva fiscal − pagos pendientes a proveedores.",
    inputs: ["LIQ.SALDO", "LIQ.RESERVA", "LIQ.PAGOS_PENDIENTES"],
    sources: [["LIVA"], ["LIRPF"]],
  },
  "LIQ.TRAS_CUOTA": {
    what: "Lo libre después de reservar la próxima cuota de autónomos.",
    formula: "Dinero libre − cuota mensual de autónomos de la base elegida.",
    inputs: ["LIQ.LIBRE"],
    sources: [["LGSS", "Art. 308"], ["SS_AUTONOMOS", COTIZACION]],
  },
  "LIQ.LIBRE_AL_COBRAR": {
    what: "Lo libre que tendrás cuando tus clientes paguen las facturas emitidas que aún no has cobrado. Su IVA ya está dentro de la reserva fiscal.",
    formula: "Dinero libre + total (con IVA) de las facturas emitidas pendientes de cobro.",
    inputs: ["LIQ.LIBRE"],
    sources: [["LIVA", "Art. 75 (devengo en el momento de prestar el servicio o entregar el bien) y art. 80.Cuatro (modificación de la base imponible por impago)"]],
  },
  "LIQ.DIFERENCIA": {
    what: "Cuánto se aleja el saldo real del dinero que estimamos con tus facturas. Una diferencia grande suele indicar algún cobro, gasto o movimiento sin registrar.",
    formula: "Saldo indicado − dinero estimado según tus facturas.",
    inputs: ["LIQ.SALDO", "SPLIT.DINERO"],
    sources: [["AEAT_LIBROS"]],
  },

  /* ---------------- Regularización de la cuota de autónomos ---------------- */
  "REG.PROYECCION": {
    what: "Lo que ganarías en el año, antes de pagar la cuota de autónomos, si mantienes el ritmo.",
    formula: "(Ingresos − gastos sin la cuota) × 12 / meses transcurridos.",
    sources: [["LGSS", "Art. 308"], ["RDL_13_2022"]],
  },
  "REG.BASE_ELEGIDA": {
    what: "La base de cotización mensual con la que estás pagando ahora.",
    formula: "Dato de tu ficha (Ajustes).",
    sources: [["LGSS", "Art. 308"]],
  },
  "REG.TRAMO_ESPERADO": {
    what: "La horquilla de bases que corresponde al tramo de tu rendimiento proyectado.",
    formula: "Base mínima y máxima del tramo de la tabla en el que cae el rendimiento mensual proyectado.",
    inputs: ["RETA.TRAMO"],
    sources: [["RDL_13_2022", "Tabla de tramos de rendimientos y bases de cotización"], ["SS_AUTONOMOS"]],
  },
  "REG.DIFERENCIA_BASE": {
    what: "Cuánto te separa tu base de la horquilla que te corresponde.",
    formula: "Base mínima del tramo − tu base (si cotizas por debajo), o base máxima − tu base (si cotizas por encima).",
    inputs: ["REG.BASE_ELEGIDA", "REG.TRAMO_ESPERADO"],
    sources: [["LGSS", "Art. 308"]],
  },
  "REG.DIFERENCIA_ANUAL": {
    what: "Lo que se te reclamaría o devolvería al regularizar el año, con tus datos de hoy.",
    formula: "Diferencia de base × tipo total de cotización × 12 meses.",
    inputs: ["REG.DIFERENCIA_BASE"],
    sources: [["LGSS", "Art. 308 (regularización con los rendimientos comunicados por la AEAT)"], ["RDL_13_2022"], ["SS_AUTONOMOS", COTIZACION]],
  },

  /* ---------------- Tu renta de autónomo (modelo 100) ---------------- */
  "RENTA.INGRESOS": {
    what: "Todo lo que has facturado en el año por tu actividad, sin IVA.",
    formula: "Suma de las bases imponibles de tus facturas emitidas del ejercicio.",
    sources: [["LIRPF", "Art. 28 (rendimiento neto de actividades económicas)"]],
  },
  "RENTA.GASTOS": {
    what: "Los gastos de tu actividad que Hacienda admite, sin IVA y sin la cuota de autónomos.",
    formula: "Suma de las bases de tus gastos deducibles (solo la parte afecta a la actividad).",
    sources: [["LIRPF", "Arts. 28 y 30"], ["RIRPF", "Arts. 28 a 30"]],
  },
  "RENTA.CUOTA_RETA": {
    what: "Lo que pagaste de cuota de autónomos en el año: es un gasto deducible del titular de la actividad.",
    formula: "Suma de las cuotas mensuales del RETA pagadas en el ejercicio.",
    sources: [["LIRPF", "Art. 28 (gastos de la actividad; el art. 30.2.1.ª solo excluye las mutualidades de previsión social)"], ["AEAT_MANUAL_RENTA", "Gastos del titular de la actividad: cuota del RETA"]],
  },
  "RENTA.DIFICIL_JUSTIFICACION": {
    what: "Una deducción a tanto alzado por gastos que no puedes justificar con factura, solo en estimación directa simplificada.",
    formula: "Porcentaje del ejercicio × (ingresos − gastos − cuota de autónomos), con el tope anual del ejercicio. En 2026 el porcentaje sube cinco puntos y el tope a 3.000 €.",
    inputs: ["RENTA.INGRESOS", "RENTA.GASTOS", "RENTA.CUOTA_RETA"],
    sources: [["RIRPF", "Art. 30.2.4.ª (provisiones y gastos de difícil justificación)"], ["RDL_43_2026", "Art. 2.Dos (DA 67.ª LIRPF, 2026)"]],
  },
  "RENTA.RENDIMIENTO_NETO": {
    what: "El beneficio fiscal de tu actividad en el año: lo que se suma a tu renta.",
    formula: "Ingresos − gastos − cuota de autónomos − gastos de difícil justificación.",
    inputs: ["RENTA.INGRESOS", "RENTA.GASTOS", "RENTA.CUOTA_RETA", "RENTA.DIFICIL_JUSTIFICACION"],
    sources: [["LIRPF", "Art. 28"], ["RIRPF", "Arts. 28 a 30"]],
  },
  "RENTA.DEDUCCIONES": {
    what: "Deducciones en la cuota que tú indicas (estatales o autonómicas). El motor no las calcula.",
    formula: "Importe indicado, limitado a la cuota íntegra.",
    sources: [["LIRPF", "Arts. 67 a 70 y normativa autonómica"]],
  },
  "RENTA.CUOTA_LIQUIDA": {
    what: "El impuesto que te corresponde por toda la renta del año, antes de restar lo ya adelantado.",
    formula: "Cuota íntegra total − deducciones en la cuota.",
    sources: [["LIRPF", "Arts. 62 a 70 (cuotas íntegra y líquida)"]],
  },
  "RENTA.RETENCIONES_ACTIVIDAD": {
    what: "Las retenciones que tus clientes practicaron en tus facturas y que ya ingresaron a Hacienda en tu nombre.",
    formula: "Suma de las retenciones de IRPF de tus facturas emitidas del ejercicio.",
    sources: [["LIRPF", "Art. 99 (retenciones e ingresos a cuenta)"], ["RIRPF", "Art. 95"]],
  },
  "RENTA.RETENCIONES_TRABAJO": {
    what: "Las retenciones de tu nómina, si tienes otros rendimientos del trabajo.",
    formula: "Retenciones que figuran en tu certificado de retenciones.",
    sources: [["LIRPF", "Art. 99"]],
  },
  "RENTA.PAGOS_130": {
    what: "Los pagos fraccionados (modelo 130) que adelantaste durante el año, incluido el del cuarto trimestre que se ingresa en enero.",
    formula: "Suma de los importes ingresados en los modelos 130 del ejercicio.",
    sources: [["RIRPF", IRPF_130], ["AEAT_130", INSTR_130]],
  },
  "RENTA.RESULTADO": {
    what: "Lo que sale a pagar (positivo) o a devolver (negativo) en la declaración de la renta.",
    formula: "Cuota líquida − retenciones de la actividad − retenciones del trabajo − pagos fraccionados.",
    inputs: ["RENTA.CUOTA_LIQUIDA", "RENTA.RETENCIONES_ACTIVIDAD", "RENTA.RETENCIONES_TRABAJO", "RENTA.PAGOS_130"],
    sources: [["LIRPF", "Art. 79 (cuota diferencial)"]],
  },
  "IRPF.ACTIVIDAD.NETO": {
    what: "El rendimiento neto de la actividad que entra en la base de tu renta.",
    formula: "Rendimiento neto calculado más arriba, antes de la reducción para rentas bajas.",
    sources: [["LIRPF", "Art. 28"]],
  },
  "IRPF.ACTIVIDAD.REDUCCION": {
    what: "Una reducción para quien tiene poca renta total y actividad económica.",
    formula: "Importe fijo que baja según tu renta total hasta desaparecer, sin dejar el rendimiento en negativo.",
    sources: [["LIRPF", "Art. 32.2.3.º"]],
  },
  "IRPF.TRABAJO.*": {
    what: "Cifra de los rendimientos del trabajo (nómina) que se suman a la renta.",
    formula: "Sueldo bruto − Seguridad Social − otros gastos (2.000 €) − reducción por obtención de rendimientos del trabajo.",
    sources: [["LIRPF", "Arts. 19 y 20"]],
  },
  "IRPF.BASE_GENERAL": {
    what: "Todas tus rentas del trabajo y de la actividad sumadas.",
    formula: "Rendimiento neto del trabajo + rendimiento neto de la actividad + otras rentas generales.",
    sources: [["LIRPF", "Arts. 45 a 48 (base imponible general)"]],
  },
  "IRPF.PLAN_PENSIONES": {
    what: "La reducción por tus aportaciones a planes de pensiones, con su límite anual.",
    formula: "Menor de: lo aportado y el límite del ejercicio (el menor del 30 % de tus rendimientos del trabajo y de actividades y 1.500 € más los incrementos de 8.500 € y 4.250 €, con máximo conjunto de 8.500 €). El exceso se puede reducir en los cinco ejercicios siguientes.",
    sources: [["LIRPF", "Arts. 51 y 52 (reducciones y límites de las aportaciones a sistemas de previsión social)"]],
  },
  "IRPF.BASE_LIQUIDABLE_GENERAL": {
    what: "La base sobre la que se aplica la escala del impuesto.",
    formula: "Base general − reducciones.",
    sources: [["LIRPF", "Art. 50"]],
  },
  "IRPF.MINIMO": {
    what: "La parte de tu renta que no tributa porque se reserva para tu mínimo vital y familiar.",
    formula: "Mínimo del contribuyente + aumentos por edad y por descendientes.",
    sources: [["LIRPF", "Arts. 56 a 61"]],
  },
  "IRPF.CUOTA_ESTATAL": {
    what: "La parte estatal del impuesto sobre tu base general.",
    formula: "Escala estatal sobre la base liquidable − escala estatal sobre el mínimo personal y familiar.",
    sources: [["LIRPF", "Arts. 63 y 64"]],
  },
  "IRPF.CUOTA_AUTONOMICA": {
    what: "La parte autonómica del impuesto sobre tu base general.",
    formula: "Escala de tu comunidad sobre la base liquidable − escala de tu comunidad sobre el mínimo.",
    sources: [["LIRPF", "Arts. 72 a 74"]],
  },
  "IRPF.CUOTA_AHORRO": {
    what: "El impuesto sobre tus rentas del ahorro (dividendos, intereses y ganancias).",
    formula: "Escala del ahorro sobre la base del ahorro − escala sobre la parte del mínimo no usada.",
    sources: [["LIRPF", "Art. 66 (escala del ahorro)"]],
  },
  "IRPF.CUOTA_TOTAL": {
    what: "El impuesto total que te corresponde antes de deducciones y de restar lo adelantado.",
    formula: "Cuota estatal + cuota autonómica + cuota del ahorro.",
    inputs: ["IRPF.CUOTA_ESTATAL", "IRPF.CUOTA_AUTONOMICA", "IRPF.CUOTA_AHORRO"],
    sources: [["LIRPF", "Arts. 62 a 66"]],
  },

  /* ---------------- Asistente de decisiones 2027 (RDL 43/2026) ---------------- */
  "DEC.BASE.CIFRA_NEGOCIOS": {
    what: "La cifra de negocios de 2026, elevada al año si empezaste durante ese año: decide el umbral de 85.000 € del IVA anual y los límites de módulos. Los umbrales de 85.000 € y 250.000 € del IRPF usan el ejercicio de referencia (2025).",
    formula: "Ingresos de 2026 × 12 ÷ meses de actividad en 2026.",
    sources: [["RDL_43_2026", "Art. 2 (arts. 101.11, 109.2 y 110.5) y art. 3 (art. 163 novovicies LIVA)"]],
  },
  "DEC.BASE.RENDIMIENTO_REFERENCIA": {
    what: "Tu beneficio fiscal de 2025, el ejercicio de referencia de los pagos fraccionados de 2027 (el último con plazo de declaración vencido antes de abril de 2027), con el 5 % de difícil justificación (tope 2.000 €).",
    formula: "Ingresos − gastos − cuota de autónomos − gastos de difícil justificación.",
    sources: [["RDL_43_2026", "Art. 2.Dos (DA 67.ª LIRPF)"], ["RIRPF", "Art. 30"]],
  },
  "DEC.BASE.RENDIMIENTO_2027": {
    what: "Tu beneficio fiscal previsto en 2027. La subida de cinco puntos de difícil justificación solo vale para 2026, así que vuelve al 5 % con tope de 2.000 €.",
    formula: "Ingresos y gastos de 2026 ajustados a la variación indicada − cuota de autónomos − gastos de difícil justificación al 5 %.",
    sources: [["RDL_43_2026", "Art. 2.Dos (DA 67.ª LIRPF, solo 2026)"], ["RIRPF", "Art. 30"]],
  },
  "DEC.BASE.CUOTA_IRPF_2027": {
    what: "El IRPF que saldría en 2027 con ese beneficio, con las escalas de 2026 (las de 2027 no están publicadas).",
    formula: "Escala estatal más autonómica sobre el rendimiento neto − mínimo personal y familiar.",
    sources: [["LIRPF", "Arts. 56 a 74"]],
  },
  "DEC.IVA.CUOTA_REFERENCIA": {
    what: "La cuota de IVA de 2026: el IVA que repercutiste menos el IVA soportado deducible. Es la base de los pagos a cuenta del régimen anual.",
    formula: "IVA repercutido de 2026 − IVA soportado deducible de 2026 (suma de los 303 del año).",
    sources: [["RDL_43_2026", "Art. 3 (art. 163 duotricies LIVA)"]],
  },
  "DEC.IVA.PAGO_A_CUENTA": {
    what: "Cada uno de los tres pagos a cuenta del régimen anual, que se cargan por domiciliación el 20 de abril, julio y octubre.",
    formula: "Cuota de IVA del año anterior ÷ 4 (cero si no es positiva o si es tu primer año de actividad).",
    inputs: ["DEC.IVA.CUOTA_REFERENCIA"],
    sources: [["RDL_43_2026", "Art. 3 (art. 163 duotricies LIVA y art. 61 octodecies RIVA)"]],
  },
  "DEC.IVA.SALDO_ENERO": {
    what: "Lo que resta de pagar (o devolver) en la declaración anual tras los tres pagos a cuenta.",
    formula: "Cuota de IVA prevista de 2027 − tres pagos a cuenta.",
    inputs: ["DEC.IVA.PAGO_A_CUENTA"],
    sources: [["RDL_43_2026", "Art. 3 (art. 61 octodecies.4 RIVA)"]],
  },
  "DEC.IRPF.PAGO_REGLA_GENERAL": {
    what: "Cuánto adelantarías de IRPF en 2027 con el pago fraccionado general: 19 % si tu cifra de negocios es inferior a 250.000 €, 20 % si no.",
    formula: "Porcentaje × (ingresos − gastos − cuota de autónomos), menos las retenciones que soportas; nunca menos de cero.",
    sources: [["RDL_43_2026", "Art. 2.Uno (art. 101.11.a LIRPF)"], ["RIRPF", IRPF_130]],
  },
  "DEC.IRPF.CUOTA_DIFERENCIAL_2025": {
    what: "El resultado estimado de tu renta de 2025, el ejercicio de referencia. Si sale a devolver, puedes quedar exento de pagos fraccionados o optar por el método de cuota.",
    formula: "Cuota íntegra de 2025 − retenciones − pagos fraccionados de 2025.",
    sources: [["RDL_43_2026", "Art. 2.Cuatro y Cinco (arts. 109.2 y 110.5 RIRPF)"], ["LIRPF", "Art. 79"]],
  },
  "DEC.IRPF.TIPO_MEDIO": {
    what: "El porcentaje medio que pagas de IRPF sobre tu base general en 2025: sale de la cuota entre la base, sumando la parte estatal y la autonómica.",
    formula: "(Cuota íntegra estatal + autonómica) ÷ base liquidable general.",
    sources: [["LIRPF", "Arts. 63.2 y 74.2 (tipos medios de gravamen)"]],
  },
  "DEC.IRPF.PAGO_METODO_CUOTA": {
    what: "Lo que adelantarías en 2027 por el método de cuota: cuatro pagos iguales que fija y domicilia la AEAT.",
    formula: "Cada pago = 25 % × (rendimiento neto de 2025 × tipo medio de 2025). El texto no descuenta retenciones.",
    inputs: ["DEC.BASE.RENDIMIENTO_REFERENCIA", "DEC.IRPF.TIPO_MEDIO"],
    sources: [["RDL_43_2026", "Art. 2.Cinco (art. 110.5 RIRPF)"]],
  },
  "DEC.MOD.IRPF_MODULOS": {
    what: "El IRPF de 2027 si tributas por módulos con el rendimiento neto que has indicado.",
    formula: "Escala del IRPF sobre el rendimiento neto de módulos − mínimo personal y familiar.",
    sources: [["LIRPF", "Art. 31 (estimación objetiva)"], ["RDL_43_2026", "Art. 2.Tres (DT 32.ª LIRPF)"]],
  },
  "DEC.MOD.IRPF_DIRECTA": {
    what: "El IRPF de 2027 si tributas en estimación directa simplificada.",
    formula: "Escala del IRPF sobre el rendimiento neto de 2027 en directa simplificada − mínimo personal y familiar.",
    sources: [["LIRPF", "Art. 28"], ["RIRPF", "Art. 30"]],
  },
  "DEC.SL.NETO_AUTONOMO": {
    what: "Lo que te queda al año como autónomo después de la cuota y el IRPF.",
    formula: "Beneficio − cuota de autónomos − IRPF.",
    sources: [["LIRPF"], ["LGSS", "Art. 308"]],
  },
  "DEC.SL.NETO_SL": {
    what: "Lo que te queda con una SL: sueldo y dividendos netos más el beneficio que dejas en la sociedad.",
    formula: "Sueldo − cuota − IRPF + dividendos netos + beneficio retenido, tras el Impuesto sobre Sociedades y los costes de la SL.",
    sources: [["LIS"], ["LEY_7_2024"], ["LIRPF"]],
  },

  /* ---------------- Amortización por bien ---------------- */
  "AMORT.COSTE": {
    what: "Lo que te ha costado el bien a efectos fiscales: el valor sobre el que se amortiza.",
    formula: "Base imponible de la factura + IVA soportado que no puedes deducir. El IVA que sí deduces no forma parte del coste.",
    sources: [["LIS", "Art. 12.1 (amortización del inmovilizado) y art. 13 (valor de adquisición)"], ["LIRPF", "Art. 28.1 (rendimiento neto según las normas del Impuesto sobre Sociedades)"]],
  },
  "AMORT.COEFICIENTE": {
    what: "El porcentaje de la base que se deduce cada año si el bien estuvo todo el año en funcionamiento.",
    formula: "Coeficiente lineal máximo de la tabla para ese tipo de bien (o el que hayas elegido, sin pasar del máximo). En estimación directa simplificada, la tabla simplificada de la Orden de 27/03/1998; en la normal, la tabla del art. 12.1.a de la Ley del IS. Con el coeficiente ×2 de los elementos nuevos de empresas de reducida dimensión, el doble.",
    sources: [["ORDEN_AMORT_1998", "Apartado primero"], ["AEAT_TABLA_AMORT"], ["RIRPF", "Art. 30, regla 1.ª"], ["LIS", "Art. 12.1.a (tabla general) y art. 103 (coeficiente ×2)"]],
  },
  "AMORT.LIBERTAD": {
    what: "Un bien nuevo de 300 € o menos por unidad se puede deducir entero en el año en que lo pones en funcionamiento.",
    formula: "Se deduce el 100 % del coste en el año de puesta en funcionamiento, con un tope de 25.000 € al año entre todos los bienes que lo usan. Es solo para inmovilizado material nuevo.",
    sources: [["LIS", "Art. 12.3.e (libertad de amortización de elementos nuevos de valor unitario no superior a 300 €, hasta 25.000 € por período impositivo)"]],
  },
  "AMORT.DIAS": {
    what: "Los días del año en que el bien estuvo en funcionamiento. El primer año se cuentan desde la puesta en funcionamiento (ese día incluido) hasta el 31 de diciembre.",
    formula: "Días en funcionamiento del año ÷ días del año (365 o 366).",
    sources: [["LIS", "Art. 12.1 (amortización por la depreciación efectiva del período)"], ["RIRPF", "Art. 30, regla 1.ª (amortización lineal)"]],
  },
  "AMORT.EJERCICIO": {
    what: "La amortización de este ejercicio de todo el bien, antes de aplicar la parte que usas en la actividad.",
    formula: "Coste × coeficiente × días en funcionamiento ÷ días del año, sin pasar de lo que quede por amortizar. En la libertad de amortización, todo el coste.",
    inputs: ["AMORT.COSTE", "AMORT.COEFICIENTE", "AMORT.LIBERTAD", "AMORT.DIAS"],
    sources: [["RIRPF", "Art. 30, regla 1.ª"], ["ORDEN_AMORT_1998"], ["LIS", "Art. 12.1 y 12.3.e"]],
  },
  "AMORT.AFECTO": {
    what: "La parte de la amortización que corresponde a la actividad: la que puedes deducir.",
    formula: "Amortización del bien × porcentaje de afectación (uso en la actividad).",
    inputs: ["AMORT.EJERCICIO"],
    sources: [["RIRPF", "Art. 22 (elementos patrimoniales afectos; uso privado accesorio) y art. 22.4"], ["LIRPF", "Art. 29 (elementos patrimoniales afectos a la actividad)"]],
  },
  "AMORT.PENDIENTE": {
    what: "Lo que queda por amortizar del bien al cierre del ejercicio.",
    formula: "Coste − amortización acumulada hasta el cierre del ejercicio.",
    inputs: ["AMORT.COSTE", "AMORT.EJERCICIO"],
    sources: [["LIS", "Art. 12.1"]],
  },
  "AMORT.LIBERTAD_USADA": {
    what: "Cuánto del tope anual de 25.000 € de la libertad de amortización has consumido este año.",
    formula: "Suma del coste de los bienes del año a los que se aplica la libertad de amortización.",
    sources: [["LIS", "Art. 12.3.e (límite de 25.000 € referido al período impositivo)"]],
  },
  "AMORT.TOTAL": {
    what: "La amortización de todos tus bienes que se suma a los gastos deducibles del año: entra en el pago fraccionado (modelo 130, acumulado) y en la renta.",
    formula: "Suma de la amortización deducible de cada bien en el ejercicio.",
    inputs: ["AMORT.EJERCICIO", "AMORT.AFECTO"],
    sources: [["LIRPF", "Art. 28 (rendimiento neto)"], ["RIRPF", "Art. 30, regla 1.ª y art. 110 (el 130 parte del rendimiento neto acumulado)"]],
  },
};

export interface StepExplanation {
  ruleId: string;
  label: string;
  value: number | string;
  unit?: TraceStep["unit"];
  /** Qué es esta cifra. */
  what: string;
  /** Cómo se obtiene. */
  formula: string;
  /** Cifras del mismo cálculo de las que depende. */
  inputs: TraceStep[];
  /** Fuentes con el precepto concreto. */
  sources: LegalSource[];
}

function lookup(ruleId: string): RuleDoc | undefined {
  if (RULE_DOCS[ruleId]) return RULE_DOCS[ruleId];
  const cut = ruleId.lastIndexOf(".");
  return cut > 0 ? RULE_DOCS[`${ruleId.slice(0, cut)}.*`] : undefined;
}

function pick(steps: TraceStep[], pattern: string): TraceStep[] {
  if (pattern.endsWith("*")) return steps.filter((s) => s.ruleId.startsWith(pattern.slice(0, -1)));
  const found = steps.find((s) => s.ruleId === pattern);
  return found ? [found] : [];
}

/** Explicación de un paso del desglose, o `null` si la regla no está documentada. */
export function explainStep(result: Pick<CalculationResult<unknown>, "breakdown">, step: TraceStep): StepExplanation | null {
  const doc = lookup(step.ruleId);
  if (!doc) return null;
  const inputs = (doc.inputs ?? []).flatMap((p) => pick(result.breakdown, p)).filter((s) => s !== step);
  return {
    ruleId: step.ruleId,
    label: step.label,
    value: step.value,
    ...(step.unit ? { unit: step.unit } : {}),
    what: doc.what,
    formula: doc.formula,
    inputs,
    sources: doc.sources.map(([id, reference]) => (reference ? { ...SOURCES[id], reference } : { ...SOURCES[id] })),
  };
}

/** Explicación de todos los pasos del desglose, en el mismo orden (`null` donde no hay texto). */
export function explainResult(result: Pick<CalculationResult<unknown>, "breakdown">): Array<StepExplanation | null> {
  return result.breakdown.map((s) => explainStep(result, s));
}
