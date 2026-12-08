import type { LegalSource } from "./types";

/** Registro único de fuentes normativas citadas por las reglas. */
export const SOURCES = {
  LIRPF: {
    id: "LIRPF",
    title: "Ley 35/2006, del Impuesto sobre la Renta de las Personas Físicas",
    url: "https://www.boe.es/buscar/act.php?id=BOE-A-2006-20764",
  },
  RIRPF: {
    id: "RIRPF",
    title: "Real Decreto 439/2007, Reglamento del IRPF",
    url: "https://www.boe.es/buscar/act.php?id=BOE-A-2007-6820",
  },
  LIVA: {
    id: "LIVA",
    title: "Ley 37/1992, del Impuesto sobre el Valor Añadido",
    url: "https://www.boe.es/buscar/act.php?id=BOE-A-1992-28740",
  },
  LIS: {
    id: "LIS",
    title: "Ley 27/2014, del Impuesto sobre Sociedades",
    url: "https://www.boe.es/buscar/act.php?id=BOE-A-2014-12328",
  },
  LEY_7_2024: {
    id: "LEY_7_2024",
    title: "Ley 7/2024 (tipos reducidos del Impuesto sobre Sociedades para microempresas y empresas de reducida dimensión)",
    url: "https://www.boe.es/buscar/act.php?id=BOE-A-2024-26693",
  },
  LGSS: {
    id: "LGSS",
    title: "Real Decreto Legislativo 8/2015, Ley General de la Seguridad Social",
    url: "https://www.boe.es/buscar/act.php?id=BOE-A-2015-11724",
  },
  RDL_13_2022: {
    id: "RDL_13_2022",
    title: "Real Decreto-ley 13/2022, nuevo sistema de cotización por ingresos reales de los autónomos",
    url: "https://www.boe.es/buscar/act.php?id=BOE-A-2022-12482",
  },
  SS_AUTONOMOS: {
    id: "SS_AUTONOMOS",
    title: "Seguridad Social: bases y tipos de cotización de autónomos",
    url: "https://www.seg-social.es/wps/portal/wss/internet/Trabajadores/CotizacionRecaudacionTrabajadores/36537",
  },
  SS_GENERAL: {
    id: "SS_GENERAL",
    title: "Seguridad Social: bases y tipos de cotización del Régimen General",
    url: "https://www.seg-social.es/wps/portal/wss/internet/Trabajadores/CotizacionRecaudacionTrabajadores/36537",
  },
  RDL_43_2026: {
    id: "RDL_43_2026",
    title: "Real Decreto-ley 43/2026, de 24 de noviembre (BOE núm. 293, de 25/11/2026): medidas tributarias para autónomos, régimen anual del IVA y pagos fraccionados del IRPF. Pendiente de convalidación por el Congreso",
    url: "https://www.boe.es/buscar/act.php?id=BOE-A-2026-24701",
  },
  AEAT_130: {
    id: "AEAT_130",
    title: "Agencia Tributaria: Modelo 130, pago fraccionado IRPF (estimación directa)",
    url: "https://sede.agenciatributaria.gob.es/Sede/procedimientoini/G601.shtml",
  },
  AEAT_131: {
    id: "AEAT_131",
    title: "Agencia Tributaria: Modelo 131, pago fraccionado del IRPF en estimación objetiva, instrucciones",
    url: "https://sede.agenciatributaria.gob.es/Sede/impuestos-tasas/impuesto-sobre-renta-personas-fisicas/modelo-131-irpf______sionales-estimacion-objetiva-fraccionado_/instrucciones.html",
  },
  ORDEN_130_131: {
    id: "ORDEN_130_131",
    title: "Orden EHA/672/2007, de 19 de marzo, por la que se aprueban los modelos 130 y 131 de pagos fraccionados del IRPF",
    url: "https://www.boe.es/eli/es/o/2007/03/19/eha672/con",
  },
  AEAT_303: {
    id: "AEAT_303",
    title: "Agencia Tributaria: Modelo 303, autoliquidación de IVA",
    url: "https://sede.agenciatributaria.gob.es/Sede/procedimientoini/G414.shtml",
  },
  AEAT_390: {
    id: "AEAT_390",
    title: "Agencia Tributaria: Modelo 390, declaración resumen anual del IVA",
    url: "https://sede.agenciatributaria.gob.es/Sede/procedimientoini/G412.shtml",
  },
  AEAT_390_INSTR: {
    id: "AEAT_390_INSTR",
    title: "Agencia Tributaria: Modelo 390, instrucciones para cumplimentar el modelo (ejercicio 2025, las últimas publicadas el 02/12/2026)",
    url: "https://sede.agenciatributaria.gob.es/static_files/Sede/Procedimiento_ayuda/G412/Instrucciones_modelo_390-2025.pdf",
  },
  AEAT_190_DR: {
    id: "AEAT_190_DR",
    title: "Agencia Tributaria: Modelo 190, diseños lógicos de registro (ejercicio 2025): claves y subclaves de percepción",
    url: "https://sede.agenciatributaria.gob.es/static_files/Sede/Disenyo_registro/DR_100_199/archivos_25/DISENOS_LOGICOS_190_2025.pdf",
  },
  AEAT_180_DR: {
    id: "AEAT_180_DR",
    title: "Agencia Tributaria: Modelo 180, diseño de registro (versión vigente, ejercicio 2021): modalidad y situación del inmueble",
    url: "https://www3.agenciatributaria.gob.es/static_files/Sede/Disenyo_registro/DR_100_199/archivos/180.pdf",
  },
  BOE_FIESTAS_2027: {
    id: "BOE_FIESTAS_2027",
    title: "Resolución de 8 de octubre de 2026, de la Dirección General de Trabajo, por la que se publica la relación de fiestas laborales para el año 2027 (BOE-A-2026-21254, de 13/10/2026)",
    url: "https://www.boe.es/diario_boe/txt.php?id=BOE-A-2026-21254",
  },
  AEAT_347: {
    id: "AEAT_347",
    title: "Agencia Tributaria: Modelo 347, declaración anual de operaciones con terceras personas",
    url: "https://sede.agenciatributaria.gob.es/Sede/procedimientoini/GI27.shtml",
  },
  RGAT: {
    id: "RGAT",
    title: "Real Decreto 1065/2007, Reglamento General de gestión e inspección tributaria",
    url: "https://www.boe.es/eli/es/rd/2007/07/27/1065/con",
    reference: "Arts. 31 a 35 (declaración anual de operaciones con terceras personas)",
  },
  AEAT_111: {
    id: "AEAT_111",
    title: "Agencia Tributaria: Modelo 111, retenciones e ingresos a cuenta (rendimientos del trabajo y de actividades económicas), instrucciones",
    url: "https://sede.agenciatributaria.gob.es/Sede/todas-gestiones/impuestos-tasas/pagos-cuenta/modelo-111-reten_____moniales-imputaciones-renta-autoliquidacion_/instrucciones.html",
  },
  AEAT_115: {
    id: "AEAT_115",
    title: "Agencia Tributaria: Modelo 115, retenciones e ingresos a cuenta sobre rendimientos de arrendamientos de inmuebles urbanos",
    url: "https://sede.agenciatributaria.gob.es/Sede/procedimientos/GH02.shtml",
  },
  ORDEN_115_180: {
    id: "ORDEN_115_180",
    title: "Orden de 20 de noviembre de 2000, por la que se aprueban los modelos 115 y 180 (retenciones por arrendamientos de inmuebles urbanos)",
    url: "https://www.boe.es/buscar/act.php?id=BOE-A-2000-21430",
  },
  LETA: {
    id: "LETA",
    title: "Ley 20/2007, del Estatuto del trabajo autónomo",
    url: "https://www.boe.es/buscar/act.php?id=BOE-A-2007-13409",
    reference: "Art. 38 ter (reducciones en la cotización por inicio de una actividad por cuenta propia)",
  },
  AEAT_CALENDARIO: {
    id: "AEAT_CALENDARIO",
    title: "Agencia Tributaria: calendario del contribuyente",
    url: "https://sede.agenciatributaria.gob.es/Sede/calendario-contribuyente.html",
  },
  AEAT_MANUAL_RENTA: {
    id: "AEAT_MANUAL_RENTA",
    title: "Agencia Tributaria: Manual práctico de Renta",
    url: "https://sede.agenciatributaria.gob.es/Sede/ayuda/manuales-videos-folletos/manuales-practicos.html",
  },
  LEY_12_2023: {
    id: "LEY_12_2023",
    title: "Ley 12/2023, por el derecho a la vivienda (reducciones por alquiler de vivienda)",
    url: "https://www.boe.es/buscar/act.php?id=BOE-A-2023-12203",
  },
  MADRID_TR: {
    id: "MADRID_TR",
    title: "Decreto Legislativo 1/2010, texto refundido de tributos cedidos de la Comunidad de Madrid",
    url: "https://www.boe.es/buscar/act.php?id=BOE-A-2010-17307",
  },
  CAT_IRPF: {
    id: "CAT_IRPF",
    title: "Ley 31/2002 de Cataluña y leyes de medidas posteriores (escala autonómica IRPF)",
    url: "https://atc.gencat.cat/es/tributs/irpf/",
  },
  CV_IRPF: {
    id: "CV_IRPF",
    title: "Ley 13/1997 de la Generalitat Valenciana (tramo autonómico IRPF)",
    url: "https://www.boe.es/buscar/act.php?id=BOE-A-1998-3836",
  },
  AEAT_LIBROS: {
    id: "AEAT_LIBROS",
    title: "Agencia Tributaria: Formatos de los Libros Registro de IVA e IRPF (Orden HAC/773/2019), especificaciones 2025-2026",
    url: "https://sede.agenciatributaria.gob.es/static_files/Sede/Tema/IVA/Fact_registro/Libros_registro/Formato_Electronico_Comun_Libros_Registro_IVA_IRPF.pdf",
  },
  ORDEN_AMORT_1998: {
    id: "ORDEN_AMORT_1998",
    title: "Orden de 27 de marzo de 1998 por la que se aprueba la Tabla de Amortización Simplificada del IRPF (estimación directa simplificada), BOE núm. 75, de 28/03/1998",
    url: "https://www.boe.es/buscar/act.php?id=BOE-A-1998-7200",
  },
  AEAT_TABLA_AMORT: {
    id: "AEAT_TABLA_AMORT",
    title: "Agencia Tributaria: tabla de amortización simplificada (estimación directa simplificada)",
    url: "https://sede.agenciatributaria.gob.es/Sede/ayuda/manuales-videos-folletos/manuales-practicos/folleto-actividades-economicas/3-impuesto-sobre-renta-personas-fisicas/3_5-estimacion-directa-simplificada/3_5_4-tabla-amortizacion-simplificada.html",
  },
  ORDEN_PJC_297_2026: {
    id: "ORDEN_PJC_297_2026",
    title: "Orden PJC/297/2026, de 30 de marzo, normas de cotización a la Seguridad Social para 2026 (art. 18.8: reintegro en pluriactividad)",
    url: "https://www.boe.es/buscar/act.php?id=BOE-A-2026-7296",
  },
  RGC_2064_1995: {
    id: "RGC_2064_1995",
    title: "Real Decreto 2064/1995, Reglamento general sobre cotización y liquidación de la Seguridad Social (art. 48)",
    url: "https://www.boe.es/buscar/act.php?id=BOE-A-1996-1579",
  },
  LGSS_IT: {
    id: "LGSS_IT",
    title: "Real Decreto Legislativo 8/2015, Ley General de la Seguridad Social (texto consolidado, última actualización publicada el 25/11/2026): incapacidad temporal",
    url: "https://www.boe.es/buscar/act.php?id=BOE-A-2015-11724",
    reference:
      "Art. 169.1.a (365 días prorrogables otros 180), art. 172 (180 días cotizados en los cinco años anteriores si es enfermedad común; ninguno si es accidente o enfermedad profesional), art. 173.1 (nacimiento del subsidio), art. 174.1 (extinción a los 545 días), art. 309.2 (cuotas a cargo de la mutua o del SEPE pasados 60 días de baja) y art. 318.h (base reguladora del RETA)",
  },
  RDL_31_2026: {
    id: "RDL_31_2026",
    title: "Real Decreto-ley 31/2026, de 20 de octubre (BOE núm. 261, de 21/10/2026), para la mejora de la acción protectora de la Seguridad Social; convalidado (Resolución de 18 de noviembre de 2026)",
    url: "https://www.boe.es/buscar/act.php?id=BOE-A-2026-21872",
    reference: "Art. 1.13: añade la letra h) al art. 318 LGSS (base reguladora de la incapacidad temporal en el RETA). Disposición final cuarta: en vigor el 21/10/2026",
  },
  RD_1273_2003: {
    id: "RD_1273_2003",
    title: "Real Decreto 1273/2003, de 10 de octubre, cobertura de las contingencias profesionales de los trabajadores del RETA y prestación por incapacidad temporal",
    url: "https://www.boe.es/buscar/act.php?id=BOE-A-2003-19458",
    reference:
      "Art. 10 (nacimiento: desde el cuarto día, o desde el día siguiente al de la baja si es accidente de trabajo o enfermedad profesional), art. 11 (60 % del día 4 al 20 y 75 % desde el 21; 75 % desde el día siguiente en contingencias profesionales) y art. 12 (estar al corriente en el pago de cuotas)",
  },
  LIRPF_PRESTACIONES: {
    id: "LIRPF_PRESTACIONES",
    title: "Ley 35/2006, del Impuesto sobre la Renta de las Personas Físicas: prestaciones de la Seguridad Social",
    url: "https://www.boe.es/buscar/act.php?id=BOE-A-2006-20764",
    reference: "Art. 17.2.a).1.ª (las prestaciones públicas por incapacidad, accidente o enfermedad son rendimientos del trabajo)",
  },
  AND_IRPF: {
    id: "AND_IRPF",
    title: "Ley 5/2021 de Andalucía, de Tributos Cedidos",
    url: "https://www.boe.es/buscar/act.php?id=BOE-A-2021-17463",
  },
} as const satisfies Record<string, LegalSource>;

export type SourceId = keyof typeof SOURCES;

export function src(...ids: SourceId[]): LegalSource[] {
  return ids.map((id) => SOURCES[id]);
}
