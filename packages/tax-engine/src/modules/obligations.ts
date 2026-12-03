/**
 * «Tu año fiscal»: qué modelos te tocan según tu perfil, por qué (regla y fuente), cuándo y qué base de RETA
 * sugerir. Determinista y sin datos personales: recibe solo los hechos fiscales del perfil. Los plazos salen del
 * calendario del motor (CALENDAR_VERSION), nunca de una tabla aparte.
 */
import { z } from "zod";
import { ENGINE_VERSION, Trace, rulesetVersion } from "../core";
import { getParams } from "../params";
import { FiscalYearSchema, RegionSchema } from "../schemas";
import { src } from "../sources";
import type { LegalSource } from "../types";
import { CALENDAR_VERSION, periodDeadlines, type Deadline } from "./calendar";
import { computeReta } from "./reta";

const IsoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Fecha AAAA-MM-DD");

export const ObligationsProfileSchema = z.object({
  fiscalYear: FiscalYearSchema,
  region: RegionSchema.default("otra"),
  entity: z.enum(["autonomo", "sociedad"]).default("autonomo"),
  /** Sección del IAE: profesional (sección 2.ª, retención en factura) o empresarial (sección 1.ª). Sin indicar = no sabemos qué epígrafe tiene. */
  activityKind: z.enum(["profesional", "empresarial"]).optional(),
  activityStartDate: IsoDate.optional(),
  /** Facturas a empresas o a otros profesionales (no a particulares). */
  invoicesToCompanies: z.boolean().default(false),
  /** Más del 70 % de los ingresos de la actividad del año anterior llevaron retención. */
  withholdingOver70: z.boolean().default(false),
  rentsPremises: z.boolean().default(false),
  /** Paga nóminas o factura de profesionales con retención. */
  hasEmployees: z.boolean().default(false),
  intraEu: z.boolean().default(false),
  vatRegime: z.enum(["general", "recargo_equivalencia", "exento", "criterio_caja"]).default("general"),
  estimation: z.enum(["directa_simplificada", "directa_normal", "modulos"]).default("directa_simplificada"),
  flatRate: z.boolean().default(false),
  /** Con algún cliente o proveedor superas 3.005,06 € al año (IVA incluido). */
  operations3005: z.boolean().default(false),
  /** Rendimiento neto mensual previsto, antes de la cuota de autónomos. */
  expectedNetMonthly: z.number().min(0).max(1_000_000).optional(),
});
export type ObligationsProfile = z.input<typeof ObligationsProfileSchema>;

export type ObligationModel = "303" | "390" | "130" | "131" | "111" | "190" | "115" | "180" | "347" | "349" | "100" | "200" | "202";

export interface Obligation {
  /** Identificador estable: un modelo o un par trimestral + resumen anual («303», «111»). */
  key: string;
  /** Modelos que cubre (trimestral y su resumen anual). */
  models: string[];
  title: string;
  /** yes: te toca; maybe: depende de cifras que aún no conocemos; no: no te toca (con el motivo). */
  applies: "yes" | "maybe" | "no";
  periodicity: "trimestral" | "anual";
  /** Por qué te toca o no, en lenguaje llano. */
  why: string;
  /** Regla jurídica aplicada, con artículo. */
  rule: string;
  sources: LegalSource[];
  /** Plazos de los periodos del ejercicio (calendario del motor). Vacío si no te toca. */
  deadlines: Deadline[];
}

export interface WithholdingAdvice {
  applies: boolean;
  /** Tipo de retención que te aplican tus clientes en factura (7 o 15), o null. */
  rate: 7 | 15 | null;
  why: string;
  sources: LegalSource[];
}

export interface RetaSuggestion {
  basis: "expected_income" | "minimum";
  monthlyComputableIncome: number;
  bracket: number;
  contributionBase: number;
  monthlyFee: number;
  annualFee: number;
  flatRateApplied: boolean;
  why: string;
  sources: LegalSource[];
}

export interface ObligationsResult {
  engineVersion: string;
  calendarVersion: string;
  rulesetVersion: string;
  fiscalYear: number;
  obligations: Obligation[];
  withholding: WithholdingAdvice;
  reta: RetaSuggestion | null;
  warnings: string[];
  assumptions: string[];
  sources: LegalSource[];
}

const withRef = (s: LegalSource, reference: string): LegalSource => ({ ...s, reference });
const startYear = (d: string | undefined) => (d ? Number(d.slice(0, 4)) : null);

/** Plazos de los periodos del ejercicio cuyos modelos pertenecen a `models`. */
function pick(all: Deadline[], models: string[]): Deadline[] {
  return all.filter((d) => models.includes(d.model)).sort((a, b) => a.date.localeCompare(b.date) || a.model.localeCompare(b.model));
}

export function obligationsForProfile(raw: ObligationsProfile): ObligationsResult {
  const i = ObligationsProfileSchema.parse(raw);
  const p = getParams(i.fiscalYear);
  const warnings: string[] = [];
  const assumptions: string[] = [
    "Residente fiscal en España, sin actividades en el extranjero ni grupos de IVA, y con un único epígrafe principal.",
    "Los plazos son los del calendario del motor (último día hábil nacional); no incluyen festivos autonómicos ni locales.",
  ];
  const isAutonomo = i.entity === "autonomo";
  const vatApplies = i.vatRegime === "general" || i.vatRegime === "criterio_caja";
  const modulos = i.estimation === "modulos";
  // Exoneración del 130: solo actividades PROFESIONALES con al menos el 70 % de los ingresos con retención (art. 109.2 RIRPF).
  const exempt130 = i.withholdingOver70 && i.invoicesToCompanies && !modulos && i.activityKind === "profesional";
  const euServices = i.intraEu && !vatApplies;

  // Calendario del motor para este perfil: se calcula una vez con todas las obligaciones activas y se filtra por modelo.
  const irpfRegime = modulos ? ("modulos" as const) : exempt130 ? ("exento_130" as const) : ("directa" as const);
  const all = periodDeadlines(i.fiscalYear, {
    year: i.fiscalYear,
    entity: i.entity,
    irpfRegime,
    vat: vatApplies || euServices,
    employees: i.hasEmployees || !isAutonomo,
    rentsPremises: i.rentsPremises,
    intraEu: i.intraEu,
    operations3005: true,
  });

  const out: Obligation[] = [];
  const add = (o: Omit<Obligation, "deadlines"> & { deadlines?: Deadline[] }) => out.push({ ...o, deadlines: o.applies === "no" ? [] : (o.deadlines ?? pick(all, o.models)) });

  // IVA: 303 trimestral y 390 resumen anual.
  const euNote = " Aunque no liquides IVA por tu actividad, si recibes servicios de empresas de otros países de la UE debes autoliquidar ese IVA (inversión del sujeto pasivo, art. 84 LIVA) en el 303 de los trimestres en que los recibas.";
  if (vatApplies) {
    add({
      key: "303",
      models: ["303"],
      title: "IVA: modelo 303",
      applies: "yes",
      periodicity: "trimestral",
      why:
        i.vatRegime === "criterio_caja"
          ? "Facturas con IVA: ingresas la diferencia entre el IVA que repercutes y el que soportas. Con el criterio de caja el IVA que repercutes se devenga cuando cobras (con el límite del 31 de diciembre del año siguiente)."
          : "Facturas con IVA: cada trimestre ingresas la diferencia entre el IVA que has repercutido a tus clientes y el IVA deducible de tus gastos.",
      rule: "Régimen general del IVA: autoliquidación trimestral (art. 71 RIVA).",
      sources: [withRef(src("LIVA")[0], "Régimen general y art. 163 decies (criterio de caja)"), ...src("AEAT_303")],
    });
    add({
      key: "390",
      models: ["390"],
      title: "Resumen anual del IVA: modelo 390",
      applies: modulos ? "maybe" : "yes",
      periodicity: "anual",
      why: modulos
        ? "En módulos lo habitual es el régimen simplificado del IVA: el 303 del 4T ya recoge los datos anuales y puedes estar exonerado del 390. Comprueba con tu gestor si te corresponde."
        : "En enero presentas el resumen anual del IVA, que debe cuadrar con tus cuatro 303.",
      rule: "Declaración-resumen anual del IVA (art. 71.7 RIVA), con las exoneraciones previstas en la propia norma.",
      sources: [withRef(src("LIVA")[0], "Declaración-resumen anual"), ...src("AEAT_390")],
    });
  } else {
    const recargo = i.vatRegime === "recargo_equivalencia";
    add({
      key: "303",
      models: ["303"],
      title: "IVA: modelo 303",
      applies: euServices ? "maybe" : "no",
      periodicity: "trimestral",
      why:
        (recargo
          ? "En el recargo de equivalencia (comerciantes minoristas) el IVA de lo que compras ya incluye el recargo y no liquidas IVA por esas ventas. Si además tienes otra actividad fuera del recargo, por esa sí presentas el 303."
          : "Con una actividad exenta de IVA no repercutes IVA ni deduces el que pagas en tus compras, así que no presentas el 303. Si realizas alguna operación sujeta y no exenta, esa sí se declara.") + (euServices ? euNote : ""),
      rule: recargo ? "Régimen especial del recargo de equivalencia (arts. 148 a 163 LIVA)." : "Operaciones exentas sin derecho a deducción (art. 20 LIVA).",
      sources: [withRef(src("LIVA")[0], recargo ? "Arts. 148 a 163 (recargo de equivalencia)" : "Art. 20 (exenciones en operaciones interiores)")],
    });
    add({
      key: "390",
      models: ["390"],
      title: "Resumen anual del IVA: modelo 390",
      applies: "no",
      periodicity: "anual",
      why: "Sin 303 ordinario no hay resumen anual del IVA.",
      rule: "Declaración-resumen anual del IVA (art. 71.7 RIVA).",
      sources: [withRef(src("LIVA")[0], "Declaración-resumen anual")],
    });
  }

  // IRPF trimestral: 130 (directa), 131 (módulos) o ninguno si más del 70 % lleva retención.
  if (isAutonomo) {
    if (modulos) {
      add({
        key: "131",
        models: ["131"],
        title: "Pago fraccionado del IRPF en módulos: modelo 131",
        applies: "yes",
        periodicity: "trimestral",
        why: "Tributas en estimación objetiva (módulos): cada trimestre adelantas un porcentaje del rendimiento neto de módulos (2 %, 3 % o 4 % según tu personal asalariado), menos retenciones.",
        rule: "Pagos fraccionados en estimación objetiva (art. 110.1.b RIRPF).",
        sources: [withRef(src("RIRPF")[0], "Art. 110.1.b"), ...src("AEAT_131", "ORDEN_130_131")],
      });
    } else if (exempt130) {
      add({
        key: "130",
        models: ["130"],
        title: "Pago fraccionado del IRPF: modelo 130",
        applies: "no",
        periodicity: "trimestral",
        why: "No presentas el 130 porque al menos el 70 % de tus ingresos de la actividad profesional llevan retención: tus clientes ya adelantan el IRPF por ti.",
        rule: "Exoneración de los pagos fraccionados en actividades profesionales cuando en el año anterior al menos el 70 % de los ingresos de la actividad tuvo retención o ingreso a cuenta (art. 109.2 RIRPF).",
        sources: [withRef(src("RIRPF")[0], "Art. 109.2"), ...src("AEAT_130")],
      });
    } else {
      add({
        key: "130",
        models: ["130"],
        title: "Pago fraccionado del IRPF: modelo 130",
        applies: "yes",
        periodicity: "trimestral",
        why:
          i.estimation === "directa_normal"
            ? "Tributas en estimación directa normal: cada trimestre adelantas el 20 % de tu rendimiento neto acumulado del año, menos retenciones y pagos anteriores."
            : "Tributas en estimación directa simplificada: cada trimestre adelantas el 20 % de tu rendimiento neto acumulado del año, menos retenciones y pagos anteriores.",
        rule: "Pagos fraccionados en estimación directa: 20 % del rendimiento neto acumulado (art. 110.1.a RIRPF).",
        sources: [withRef(src("RIRPF")[0], "Art. 110.1.a"), ...src("AEAT_130", "ORDEN_130_131")],
      });
    }
  }

  // Retenciones que TÚ practicas.
  add({
    key: "111",
    models: ["111", "190"],
    title: "Retenciones de trabajadores y profesionales: modelo 111 y resumen 190",
    applies: i.hasEmployees ? "yes" : !isAutonomo ? "maybe" : "no",
    periodicity: "trimestral",
    why: i.hasEmployees
      ? "Pagas nóminas o facturas de profesionales con retención: ingresas cada trimestre lo que has retenido (15 % general, 7 % si el profesional está en inicio de actividad) y en enero presentas el resumen anual (190)."
      : !isAutonomo
        ? "Si la sociedad paga un sueldo al administrador (o a otros trabajadores) o factura de profesionales con retención, retiene IRPF y presenta el 111 cada trimestre y el 190 en enero. Si el administrador no cobra, no hay 111."
        : "No pagas nóminas ni facturas de profesionales con retención. Si contratas a alguien o pagas a un profesional con retención, pasarás a presentar el 111 el trimestre siguiente.",
    rule: "Obligación de retener e ingresar a cuenta sobre rendimientos del trabajo y de actividades profesionales (arts. 99 y 101 LIRPF; arts. 75 y 95 RIRPF).",
    sources: [withRef(src("RIRPF")[0], "Arts. 75 y siguientes, retenciones"), ...src("AEAT_111")],
  });
  add({
    key: "115",
    models: ["115", "180"],
    title: "Retenciones por alquiler de local: modelo 115 y resumen 180",
    applies: i.rentsPremises ? "yes" : "no",
    periodicity: "trimestral",
    why: i.rentsPremises
      ? "Alquilas un local o una oficina para tu actividad: retienes el 19 % de la renta (sin IVA) al arrendador y lo ingresas cada trimestre; en enero presentas el resumen anual (180)."
      : "No alquilas un local para tu actividad. Trabajar desde casa o en un coworking sin contrato de arrendamiento no genera el 115.",
    rule: "Retención del 19 % sobre arrendamientos de inmuebles urbanos (art. 101.8 LIRPF; art. 75.2 RIRPF); sin retención hasta 900 € anuales por arrendador.",
    sources: [withRef(src("RIRPF")[0], "Art. 75.2.a y 101"), ...src("AEAT_115", "ORDEN_115_180")],
  });

  // Operaciones con terceros y UE.
  add({
    key: "347",
    models: ["347"],
    title: "Operaciones con terceros: modelo 347",
    applies: i.operations3005 ? "yes" : "maybe",
    periodicity: "anual",
    why: i.operations3005
      ? "Con algún cliente o proveedor superas 3.005,06 € al año (IVA incluido): lo declaras en febrero con el desglose por trimestres."
      : "Se presenta solo si con algún cliente o proveedor superas 3.005,06 € al año (IVA incluido). Sale de tus facturas: lo comprobamos cuando cierras el año.",
    rule: "Declaración anual de operaciones con terceras personas superiores a 3.005,06 € (art. 33 RGAT).",
    sources: [withRef(src("RGAT")[0], "Art. 33"), ...src("AEAT_347")],
  });
  if (i.intraEu) {
    add({
      key: "349",
      models: ["349"],
      title: "Operaciones intracomunitarias: modelo 349",
      applies: "maybe",
      periodicity: "trimestral",
      why: "Prestas o recibes servicios de empresas de otros países de la UE: solo presentas el 349 de los trimestres en que hayas tenido esas operaciones. Si lo que haces es vender bienes a consumidores de otros países, es otro asunto (comercio electrónico internacional) que tratamos con European Commerce Compliance.",
      rule: "Declaración recapitulativa de operaciones intracomunitarias (art. 78 RIVA).",
      sources: [withRef(src("LIVA")[0], "Operaciones intracomunitarias"), ...src("AEAT_CALENDARIO")],
    });
  }

  // Renta.
  add({
    key: "100",
    models: ["100"],
    title: "Declaración de la renta: modelo 100",
    applies: isAutonomo ? "yes" : "no",
    periodicity: "anual",
    why: isAutonomo ? "Como autónomo declaras la renta cada año: se regulariza todo lo que has adelantado con el 130 o el 131 y las retenciones de tus clientes." : "Las sociedades no presentan el IRPF: presentan el Impuesto sobre Sociedades.",
    rule: "Los contribuyentes con rendimientos de actividades económicas deben declarar (art. 96 LIRPF).",
    sources: [withRef(src("LIRPF")[0], "Art. 96"), ...src("AEAT_MANUAL_RENTA")],
  });

  if (!isAutonomo) {
    add({
      key: "200",
      models: ["200"],
      title: "Impuesto sobre Sociedades: modelo 200",
      applies: "yes",
      periodicity: "anual",
      why: "Una sociedad presenta el Impuesto sobre Sociedades en julio del año siguiente.",
      rule: "Declaración del Impuesto sobre Sociedades (art. 124 LIS).",
      sources: [withRef(src("LIS")[0], "Art. 124"), ...src("AEAT_CALENDARIO")],
    });
    add({
      key: "202",
      models: ["202"],
      title: "Pagos fraccionados del Impuesto sobre Sociedades: modelo 202",
      applies: "maybe",
      periodicity: "trimestral",
      why: "Se presenta en abril, octubre y diciembre solo si el último impuesto declarado tuvo cuota a ingresar; no hay pago fraccionado el primer ejercicio ni si la cuota fue cero.",
      rule: "Pagos fraccionados a cuenta del Impuesto sobre Sociedades (art. 40 LIS).",
      sources: [withRef(src("LIS")[0], "Art. 40"), ...src("AEAT_CALENDARIO")],
    });
  }

  // Retención en las facturas que emites.
  const start = startYear(i.activityStartDate);
  const newActivity = start !== null && i.fiscalYear >= start && i.fiscalYear <= start + 2;
  let withholding: WithholdingAdvice;
  const kind = i.activityKind ?? "profesional";
  if (!isAutonomo) {
    withholding = {
      applies: false,
      rate: null,
      why: "Las sociedades no sufren retención de IRPF en sus facturas: la retención a cuenta del IRPF es de personas físicas.",
      sources: [withRef(src("RIRPF")[0], "Art. 95")],
    };
  } else if (!i.invoicesToCompanies) {
    withholding = {
      applies: false,
      rate: null,
      why: "Facturas a particulares: no te retienen IRPF. Si más adelante facturas a empresas o a otros profesionales, lo harán.",
      sources: [withRef(src("RIRPF")[0], "Art. 95")],
    };
  } else if (kind !== "profesional") {
    withholding = {
      applies: false,
      rate: null,
      why: "Tu actividad es empresarial (sección 1.ª del IAE): en general tus clientes no te retienen IRPF en factura. Revísalo si tu epígrafe es profesional o artístico.",
      sources: [withRef(src("RIRPF")[0], "Art. 95")],
    };
  } else if (modulos) {
    withholding = {
      applies: false,
      rate: null,
      why: "En módulos la retención en factura solo se aplica a ciertas actividades; si tu epígrafe es profesional, comprueba con tu gestor si tus clientes deben retener.",
      sources: [withRef(src("RIRPF")[0], "Art. 95")],
    };
  } else {
    const lead =
      i.activityKind === undefined
        ? "Si tu actividad es profesional (sección 2.ª del IAE; no nos has indicado tu epígrafe) y facturas a empresas, te retienen el IRPF en factura. "
        : "Eres profesional y facturas a empresas: te retienen el IRPF en factura. ";
    withholding = {
      applies: true,
      rate: newActivity ? 7 : 15,
      why:
        lead +
        (newActivity
          ? `Estás en el ejercicio de inicio o en los dos siguientes, así que puedes pedir el tipo reducido del ${p.irpf.professionalWithholdingNewRate} % (comunicándoselo por escrito a tu cliente); el general es el ${p.irpf.professionalWithholdingRate} %.`
          : `El tipo es el ${p.irpf.professionalWithholdingRate} % sobre la base de cada factura (el del ${p.irpf.professionalWithholdingNewRate} % es solo para el inicio de actividad y los dos años siguientes).`),
      sources: [withRef(src("RIRPF")[0], "Art. 95.1, tipos de retención de actividades profesionales")],
    };
  }
  if (withholding.applies && !i.activityStartDate) warnings.push("Falta la fecha de alta: sin ella no sabemos si te corresponde la retención reducida del 7 %.");

  // Sugerencia de base del RETA.
  let reta: RetaSuggestion | null = null;
  if (isAutonomo) {
    const known = i.expectedNetMonthly !== undefined;
    const c = computeReta({ fiscalYear: i.fiscalYear, annualNetIncomeBeforeSocialSecurity: known ? i.expectedNetMonthly! * 12 : 0, flatRate: i.flatRate }, new Trace());
    const v = c.values;
    reta = {
      basis: known ? "expected_income" : "minimum",
      monthlyComputableIncome: Math.round(v.monthly.toNumber() * 100) / 100,
      bracket: v.index + 1,
      contributionBase: v.base.toNumber(),
      monthlyFee: v.monthlyFee.toNumber(),
      annualFee: v.monthlyFee.times(12).toNumber(),
      flatRateApplied: v.flatRateApplied,
      why: known
        ? `Con un rendimiento neto previsto de ${i.expectedNetMonthly} € al mes (antes de la cuota) y la deducción del ${p.reta.genericExpensesRate} % por gastos genéricos, caes en el tramo ${v.index + 1} de la tabla: la base mínima del tramo es ${v.base.toNumber()} € al mes. Puedes elegir una base mayor dentro del tramo.`
        : `No nos has dicho cuánto esperas ganar, así que mostramos la base mínima de la tabla (${v.base.toNumber()} € al mes). Indica tu rendimiento neto mensual previsto para ajustarla.`,
      sources: [withRef(src("LGSS")[0], "Art. 308"), ...src("RDL_13_2022", "SS_AUTONOMOS")],
    };
    if (i.flatRate) warnings.push("Con la tarifa plana pagas una cuota fija mientras dure, pero tu base de cotización sigue la tabla: cuando acabe pasarás a la cuota de tu tramo.");
  }
  if (modulos && vatApplies) assumptions.push("En módulos suele aplicarse también el régimen simplificado del IVA: el 303 se presenta igualmente, pero su cálculo es por módulos (esta herramienta calcula el régimen general).");
  if (i.estimation === "directa_normal") assumptions.push("En estimación directa normal llevas contabilidad ajustada al Código de Comercio; el modelo 130 se calcula igual que en la simplificada.");
  if (i.vatRegime === "recargo_equivalencia") warnings.push("En recargo de equivalencia no presentas el 303 por esas ventas, pero sí por cualquier otra actividad que tengas.");

  const seen = new Set<string>();
  const sources = [...out.flatMap((o) => o.sources), ...withholding.sources, ...(reta?.sources ?? []), ...src("AEAT_CALENDARIO")].filter((s) => {
    const k = `${s.id}|${s.reference ?? ""}`;
    return seen.has(k) ? false : (seen.add(k), true);
  });

  return {
    engineVersion: ENGINE_VERSION,
    calendarVersion: CALENDAR_VERSION,
    rulesetVersion: rulesetVersion(p),
    fiscalYear: i.fiscalYear,
    obligations: out,
    withholding,
    reta,
    warnings,
    assumptions,
    sources,
  };
}
