/**
 * Registros de facturación de ALTA y de ANULACIÓN de un sistema VERI*FACTU (Orden HAC/1177/2024, arts. 7, 10, 11 y 13; esquema
 * SuministroInformacion.xsd de la AEAT, tipos RegistroFacturacionAltaType y RegistroFacturacionAnulacionType).
 *
 * Funciones puras y deterministas: con la misma entrada (incluido el instante de generación, que se recibe) dan el mismo registro y
 * la misma huella. No calculan impuestos: base y cuota llegan ya calculadas en céntimos (src/lib/invoice-row.ts); aquí solo se
 * validan contra las reglas de la AEAT y se suman las líneas para CuotaTotal e ImporteTotal (Validaciones v1.2.2, apartados 16 y
 * 17: CuotaTotal = Σ cuotas; ImporteTotal = Σ (base + cuota). La retención de IRPF NO resta del ImporteTotal).
 *
 * Alcance de esta fase (lo demás se rechaza con un error explícito): facturas F1 y F2, IVA (Impuesto 01), destinatarios con NIF
 * español, líneas S1 / exentas E1-E6 / no sujetas N1-N2, sin recargo de equivalencia, sin rectificativas (R1-R5), sin F3, sin
 * subsanaciones ni rechazos previos, sin terceros, sin destinatarios extranjeros (IDOtro).
 */
import { altaHashInput, anulacionHashInput, sha256Upper } from "./hash";
import {
  VerifactuError,
  centsToAmount,
  cleanHash,
  cleanNif,
  cleanNumSerie,
  cleanText,
  fechaHoraHuso,
  isoDateToAeat,
  localIsoDate,
  rateToXml,
  DEFAULT_TIME_ZONE,
} from "./format";

/** Fecha mínima de expedición que admite la AEAT (entrada en vigor de la Orden HAC/1177/2024; Validaciones 3.1.3.1). */
export const MIN_ISSUE_DATE = "2024-10-28";
/** Tope de la suma de bases y cuotas de una factura simplificada F2 (Validaciones 15.8; la AEAT tolera +10 €, aquí no). */
export const SIMPLIFIED_MAX_CENTS = 300_000;
/** Margen que la AEAT tolera entre la cuota declarada y base × tipo (Validaciones 15.6, ±10,00 €). */
export const QUOTA_TOLERANCE_CENTS = 1_000;
/** Tipos de IVA que admite la AEAT con CalificacionOperacion S1 (Validaciones 15.1). Algunos solo en ciertas fechas: no se comprueba aquí. */
export const S1_RATES = [0, 2, 4, 5, 7.5, 10, 21] as const;

/** Claves de régimen del IVA (lista L8A; XSD IdOperacionesTrascendenciaTributariaType). */
export const CLAVES_REGIMEN = ["01", "02", "03", "04", "05", "06", "07", "08", "09", "10", "11", "14", "15", "17", "18", "19", "20", "21"] as const;
export type ClaveRegimen = (typeof CLAVES_REGIMEN)[number];
export type CausaExencion = "E1" | "E2" | "E3" | "E4" | "E5" | "E6";

/** Una línea del desglose, con importes en céntimos ya calculados. */
export type DesgloseLinea =
  | { tipo: "S1"; tipoImpositivo: number; baseCents: number; cuotaCents: number; claveRegimen?: ClaveRegimen }
  | { tipo: "exenta"; causa: CausaExencion; baseCents: number; claveRegimen?: ClaveRegimen }
  | { tipo: "N1" | "N2"; baseCents: number; claveRegimen?: ClaveRegimen };

/** Productor y sistema informático (bloque SistemaInformatico). Datos del productor: configuración, nunca inventados. */
export interface SistemaInformatico {
  NombreRazon: string;
  NIF: string;
  NombreSistemaInformatico: string;
  IdSistemaInformatico: string;
  Version: string;
  NumeroInstalacion: string;
  TipoUsoPosibleSoloVerifactu: "S" | "N";
  TipoUsoPosibleMultiOT: "S" | "N";
  IndicadorMultiplesOT: "S" | "N";
}

/** Eslabón anterior de la cadena (bloque Encadenamiento/RegistroAnterior). null = primer registro de la cadena. */
export interface ChainLink {
  IDEmisorFactura: string;
  NumSerieFactura: string;
  /** dd-mm-aaaa */
  FechaExpedicionFactura: string;
  Huella: string;
}

export interface DetalleDesgloseXml {
  Impuesto: "01";
  ClaveRegimen: ClaveRegimen;
  CalificacionOperacion?: "S1" | "N1" | "N2";
  OperacionExenta?: CausaExencion;
  TipoImpositivo?: string;
  BaseImponibleOimporteNoSujeto: string;
  CuotaRepercutida?: string;
}

/** Registro de alta con todos sus campos en el formato exacto del XML (cadenas), ya con la huella. */
export interface RegistroAlta {
  kind: "alta";
  IDVersion: "1.0";
  IDFactura: { IDEmisorFactura: string; NumSerieFactura: string; FechaExpedicionFactura: string };
  NombreRazonEmisor: string;
  TipoFactura: "F1" | "F2";
  /** dd-mm-aaaa; solo si la operación es de una fecha distinta de la expedición (RD 1619/2012, art. 6.1.i). */
  FechaOperacion?: string;
  DescripcionOperacion: string;
  Destinatarios: { NombreRazon: string; NIF: string }[];
  Desglose: DetalleDesgloseXml[];
  CuotaTotal: string;
  ImporteTotal: string;
  Encadenamiento: { PrimerRegistro: "S" } | { RegistroAnterior: ChainLink };
  SistemaInformatico: SistemaInformatico;
  FechaHoraHusoGenRegistro: string;
  TipoHuella: "01";
  Huella: string;
}

export interface RegistroAnulacion {
  kind: "anulacion";
  IDVersion: "1.0";
  IDFactura: { IDEmisorFacturaAnulada: string; NumSerieFacturaAnulada: string; FechaExpedicionFacturaAnulada: string };
  Encadenamiento: { PrimerRegistro: "S" } | { RegistroAnterior: ChainLink };
  SistemaInformatico: SistemaInformatico;
  FechaHoraHusoGenRegistro: string;
  TipoHuella: "01";
  Huella: string;
}

export type Registro = RegistroAlta | RegistroAnulacion;

export interface AltaInput {
  emisor: { nif: string; nombreRazon: string };
  /** Serie y número tal como irán en NumSerieFactura (ver numSerieFactura en format.ts). */
  numSerieFactura: string;
  /** Fecha de expedición, aaaa-mm-dd. */
  fechaExpedicion: string;
  tipoFactura: "F1" | "F2";
  /** Fecha de la operación, aaaa-mm-dd, si es distinta de la de expedición (si es igual o falta, no se incluye). */
  fechaOperacion?: string | null;
  descripcionOperacion: string;
  destinatarios: { nombreRazon: string; nif: string }[];
  desglose: DesgloseLinea[];
}

export interface AnulacionInput {
  emisorNif: string;
  numSerieFactura: string;
  /** aaaa-mm-dd */
  fechaExpedicion: string;
}

export interface ChainContext {
  /** Último registro de la cadena del emisor; null si este es el primero. */
  previous: ChainLink | null;
  /** Instante de generación del registro (reloj inyectado). */
  generatedAt: Date;
  sistemaInformatico: SistemaInformatico;
  timeZone?: string;
}

const SI_NO = new Set(["S", "N"]);

export function validateSistemaInformatico(s: SistemaInformatico): SistemaInformatico {
  const out: SistemaInformatico = {
    NombreRazon: cleanText(s.NombreRazon, 120, "SistemaInformatico.NombreRazon"),
    NIF: cleanNif(s.NIF, "SistemaInformatico.NIF"),
    NombreSistemaInformatico: cleanText(s.NombreSistemaInformatico, 30, "SistemaInformatico.NombreSistemaInformatico"),
    IdSistemaInformatico: cleanText(s.IdSistemaInformatico, 2, "SistemaInformatico.IdSistemaInformatico"),
    Version: cleanText(s.Version, 50, "SistemaInformatico.Version"),
    NumeroInstalacion: cleanText(s.NumeroInstalacion, 100, "SistemaInformatico.NumeroInstalacion"),
    TipoUsoPosibleSoloVerifactu: s.TipoUsoPosibleSoloVerifactu,
    TipoUsoPosibleMultiOT: s.TipoUsoPosibleMultiOT,
    IndicadorMultiplesOT: s.IndicadorMultiplesOT,
  };
  // Dos posiciones, cada una letra mayúscula (sin Ñ) o cifra (Validaciones 3.1.5).
  if (!/^[A-Z0-9]{2}$/.test(out.IdSistemaInformatico)) throw new VerifactuError("invalid_sif", "SistemaInformatico.IdSistemaInformatico");
  for (const k of ["TipoUsoPosibleSoloVerifactu", "TipoUsoPosibleMultiOT", "IndicadorMultiplesOT"] as const) {
    if (!SI_NO.has(out[k])) throw new VerifactuError("invalid_sif", `SistemaInformatico.${k}`);
  }
  return out;
}

function validateLink(link: ChainLink): ChainLink {
  return {
    IDEmisorFactura: cleanNif(link.IDEmisorFactura, "RegistroAnterior.IDEmisorFactura"),
    NumSerieFactura: cleanNumSerie(link.NumSerieFactura, "RegistroAnterior.NumSerieFactura"),
    FechaExpedicionFactura: link.FechaExpedicionFactura,
    Huella: cleanHash(link.Huella, "RegistroAnterior.Huella"),
  };
}

function encadenamiento(previous: ChainLink | null): RegistroAlta["Encadenamiento"] {
  if (!previous) return { PrimerRegistro: "S" };
  if (!/^\d{2}-\d{2}-\d{4}$/.test(previous.FechaExpedicionFactura)) throw new VerifactuError("invalid_date", "RegistroAnterior.FechaExpedicionFactura");
  return { RegistroAnterior: validateLink(previous) };
}

const prevHash = (e: RegistroAlta["Encadenamiento"]) => ("RegistroAnterior" in e ? e.RegistroAnterior.Huella : null);

function checkIssueDate(iso: string, generatedAt: Date, timeZone: string, field: string): string {
  const aeat = isoDateToAeat(iso, field);
  if (iso < MIN_ISSUE_DATE) throw new VerifactuError("date_before_verifactu", field);
  if (iso > localIsoDate(generatedAt, timeZone)) throw new VerifactuError("date_in_future", field);
  return aeat;
}

/**
 * FechaOperacion (XSD SuministroInformacion: tipo fecha, opcional, entre TipoFactura y DescripcionOperacion). Solo si difiere de la
 * expedición. No puede ser posterior al día de generación del registro (las claves de régimen que lo admitirían no se emiten aquí).
 * No entra en la huella.
 */
function fechaOperacion(input: AltaInput, generatedAt: Date, timeZone: string): { FechaOperacion?: string } {
  const iso = input.fechaOperacion?.trim();
  if (!iso || iso === input.fechaExpedicion) return {};
  const aeat = isoDateToAeat(iso, "FechaOperacion");
  if (iso > localIsoDate(generatedAt, timeZone)) throw new VerifactuError("date_in_future", "FechaOperacion");
  return { FechaOperacion: aeat };
}

function detalle(l: DesgloseLinea, i: number): { xml: DetalleDesgloseXml; base: number; cuota: number } {
  const f = `Desglose[${i}]`;
  const clave = l.claveRegimen ?? "01";
  if (!(CLAVES_REGIMEN as readonly string[]).includes(clave)) throw new VerifactuError("invalid_breakdown", `${f}.ClaveRegimen`);
  const base = centsToAmount(l.baseCents, `${f}.BaseImponibleOimporteNoSujeto`);
  if (l.baseCents < 0) throw new VerifactuError("negative_amount_requires_rectification", `${f}.BaseImponibleOimporteNoSujeto`);
  if (l.tipo === "S1") {
    if (!(S1_RATES as readonly number[]).includes(l.tipoImpositivo)) throw new VerifactuError("invalid_rate", `${f}.TipoImpositivo`);
    const cuota = centsToAmount(l.cuotaCents, `${f}.CuotaRepercutida`);
    if (l.cuotaCents < 0) throw new VerifactuError("negative_amount_requires_rectification", `${f}.CuotaRepercutida`);
    // Coherencia con la regla de la AEAT (no se recalcula nada: la cuota viene de invoice-row).
    if (Math.abs(l.baseCents * l.tipoImpositivo - l.cuotaCents * 100) > QUOTA_TOLERANCE_CENTS * 100) throw new VerifactuError("inconsistent_quota", `${f}.CuotaRepercutida`);
    return {
      xml: { Impuesto: "01", ClaveRegimen: clave, CalificacionOperacion: "S1", TipoImpositivo: rateToXml(l.tipoImpositivo), BaseImponibleOimporteNoSujeto: base, CuotaRepercutida: cuota },
      base: l.baseCents,
      cuota: l.cuotaCents,
    };
  }
  if (l.tipo === "exenta") {
    if (!["E1", "E2", "E3", "E4", "E5", "E6"].includes(l.causa)) throw new VerifactuError("invalid_breakdown", `${f}.OperacionExenta`);
    // Con ClaveRegimen 01 no se admiten E2 ni E3 (Validaciones 15.5).
    if (clave === "01" && (l.causa === "E2" || l.causa === "E3")) throw new VerifactuError("invalid_breakdown", `${f}.OperacionExenta`);
    return { xml: { Impuesto: "01", ClaveRegimen: clave, OperacionExenta: l.causa, BaseImponibleOimporteNoSujeto: base }, base: l.baseCents, cuota: 0 };
  }
  if (l.tipo === "N1" || l.tipo === "N2") {
    return { xml: { Impuesto: "01", ClaveRegimen: clave, CalificacionOperacion: l.tipo, BaseImponibleOimporteNoSujeto: base }, base: l.baseCents, cuota: 0 };
  }
  throw new VerifactuError("invalid_breakdown", f);
}

/** Construye y firma con su huella un registro de ALTA. Lanza VerifactuError si algún dato no cumple. */
export function buildRegistroAlta(input: AltaInput, ctx: ChainContext): RegistroAlta {
  const tz = ctx.timeZone ?? DEFAULT_TIME_ZONE;
  const generated = fechaHoraHuso(ctx.generatedAt, tz);
  if (input.tipoFactura !== "F1" && input.tipoFactura !== "F2") throw new VerifactuError("invalid_invoice_type", "TipoFactura");
  const nif = cleanNif(input.emisor.nif, "IDEmisorFactura");
  const numSerie = cleanNumSerie(input.numSerieFactura);
  const fecha = checkIssueDate(input.fechaExpedicion, ctx.generatedAt, tz, "FechaExpedicionFactura");

  if (!Array.isArray(input.desglose) || input.desglose.length < 1 || input.desglose.length > 12) throw new VerifactuError("invalid_breakdown", "Desglose");
  const lines = input.desglose.map(detalle);
  const cuotaCents = lines.reduce((s, l) => s + l.cuota, 0);
  const importeCents = lines.reduce((s, l) => s + l.base + l.cuota, 0);

  const destinatarios = (input.destinatarios ?? []).map((d, i) => ({
    NombreRazon: cleanText(d.nombreRazon, 120, `Destinatarios[${i}].NombreRazon`),
    NIF: cleanNif(d.nif, `Destinatarios[${i}].NIF`),
  }));
  if (destinatarios.length > 1000) throw new VerifactuError("invalid_breakdown", "Destinatarios");
  // F1 exige al menos un destinatario; F2 no admite ninguno (Validaciones 13).
  if (input.tipoFactura === "F1" && destinatarios.length === 0) throw new VerifactuError("recipient_required", "Destinatarios");
  if (input.tipoFactura === "F2" && destinatarios.length > 0) throw new VerifactuError("recipient_not_allowed", "Destinatarios");
  if (input.tipoFactura === "F2" && importeCents > SIMPLIFIED_MAX_CENTS) throw new VerifactuError("simplified_over_limit", "ImporteTotal");

  const base = {
    IDVersion: "1.0" as const,
    IDFactura: { IDEmisorFactura: nif, NumSerieFactura: numSerie, FechaExpedicionFactura: fecha },
    NombreRazonEmisor: cleanText(input.emisor.nombreRazon, 120, "NombreRazonEmisor"),
    TipoFactura: input.tipoFactura,
    ...fechaOperacion(input, ctx.generatedAt, tz),
    DescripcionOperacion: cleanText(input.descripcionOperacion, 500, "DescripcionOperacion"),
    Destinatarios: destinatarios,
    Desglose: lines.map((l) => l.xml),
    CuotaTotal: centsToAmount(cuotaCents, "CuotaTotal"),
    ImporteTotal: centsToAmount(importeCents, "ImporteTotal"),
    Encadenamiento: encadenamiento(ctx.previous),
    SistemaInformatico: validateSistemaInformatico(ctx.sistemaInformatico),
    FechaHoraHusoGenRegistro: generated,
    TipoHuella: "01" as const,
  };
  const Huella = sha256Upper(altaHashInput(altaHashFields({ ...base, Huella: "" })));
  return { kind: "alta", ...base, Huella };
}

/** Construye un registro de ANULACIÓN de una factura ya registrada. */
export function buildRegistroAnulacion(input: AnulacionInput, ctx: ChainContext): RegistroAnulacion {
  const tz = ctx.timeZone ?? DEFAULT_TIME_ZONE;
  const generated = fechaHoraHuso(ctx.generatedAt, tz);
  const base = {
    IDVersion: "1.0" as const,
    IDFactura: {
      IDEmisorFacturaAnulada: cleanNif(input.emisorNif, "IDEmisorFacturaAnulada"),
      NumSerieFacturaAnulada: cleanNumSerie(input.numSerieFactura, "NumSerieFacturaAnulada"),
      FechaExpedicionFacturaAnulada: checkIssueDate(input.fechaExpedicion, ctx.generatedAt, tz, "FechaExpedicionFacturaAnulada"),
    },
    Encadenamiento: encadenamiento(ctx.previous),
    SistemaInformatico: validateSistemaInformatico(ctx.sistemaInformatico),
    FechaHoraHusoGenRegistro: generated,
    TipoHuella: "01" as const,
  };
  const Huella = sha256Upper(anulacionHashInput(anulacionHashFields({ ...base, Huella: "" })));
  return { kind: "anulacion", ...base, Huella };
}

function altaHashFields(r: Omit<RegistroAlta, "kind">) {
  return {
    IDEmisorFactura: r.IDFactura.IDEmisorFactura,
    NumSerieFactura: r.IDFactura.NumSerieFactura,
    FechaExpedicionFactura: r.IDFactura.FechaExpedicionFactura,
    TipoFactura: r.TipoFactura,
    CuotaTotal: r.CuotaTotal,
    ImporteTotal: r.ImporteTotal,
    HuellaAnterior: prevHash(r.Encadenamiento),
    FechaHoraHusoGenRegistro: r.FechaHoraHusoGenRegistro,
  };
}

function anulacionHashFields(r: Omit<RegistroAnulacion, "kind">) {
  return {
    IDEmisorFacturaAnulada: r.IDFactura.IDEmisorFacturaAnulada,
    NumSerieFacturaAnulada: r.IDFactura.NumSerieFacturaAnulada,
    FechaExpedicionFacturaAnulada: r.IDFactura.FechaExpedicionFacturaAnulada,
    HuellaAnterior: prevHash(r.Encadenamiento),
    FechaHoraHusoGenRegistro: r.FechaHoraHusoGenRegistro,
  };
}

/** Cadena exacta sobre la que se calculó la huella del registro (se guarda para auditoría y la base de datos la comprueba). */
export function hashInputOf(r: Registro): string {
  return r.kind === "alta" ? altaHashInput(altaHashFields(r)) : anulacionHashInput(anulacionHashFields(r));
}

/** ¿La huella del registro corresponde a sus datos? (detecta cualquier alteración posterior de los campos que la forman). */
export function verifyHuella(r: Registro): boolean {
  return sha256Upper(hashInputOf(r)) === r.Huella;
}

/** Eslabón que este registro deja para el siguiente de la cadena (Orden HAC/1177/2024, art. 7). */
export function chainLinkOf(r: Registro): ChainLink {
  return r.kind === "alta"
    ? { IDEmisorFactura: r.IDFactura.IDEmisorFactura, NumSerieFactura: r.IDFactura.NumSerieFactura, FechaExpedicionFactura: r.IDFactura.FechaExpedicionFactura, Huella: r.Huella }
    : {
        IDEmisorFactura: r.IDFactura.IDEmisorFacturaAnulada,
        NumSerieFactura: r.IDFactura.NumSerieFacturaAnulada,
        FechaExpedicionFactura: r.IDFactura.FechaExpedicionFacturaAnulada,
        Huella: r.Huella,
      };
}

/** Huella anterior del registro (null si es el primero de la cadena). */
export function previousHashOf(r: Registro): string | null {
  return prevHash(r.Encadenamiento);
}
