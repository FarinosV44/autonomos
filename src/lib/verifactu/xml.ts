/**
 * XML de los registros, en el orden de elementos de los esquemas de la AEAT (SuministroLR.xsd y SuministroInformacion.xsd,
 * descargados el 03/12/2026). Sin firma: en un sistema VERI*FACTU la firma del registro no es exigible (Orden HAC/1177/2024,
 * art. 3; el elemento ds:Signature es opcional en el XSD). Sin sobre SOAP: eso es del cliente de remisión (fase 2).
 */
import type { ChainLink, Registro, RegistroAlta, RegistroAnulacion, SistemaInformatico } from "./record";
import { cleanNif, cleanText } from "./format";

export const NS_SUMINISTRO_LR =
  "https://www2.agenciatributaria.gob.es/static_files/common/internet/dep/aplicaciones/es/aeat/tike/cont/ws/SuministroLR.xsd";
export const NS_SUMINISTRO_INFORMACION =
  "https://www2.agenciatributaria.gob.es/static_files/common/internet/dep/aplicaciones/es/aeat/tike/cont/ws/SuministroInformacion.xsd";

/** Escapa el contenido de texto de un elemento XML. */
export function escapeXml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");
}

const el = (name: string, value: string) => `<sf:${name}>${escapeXml(value)}</sf:${name}>`;
const group = (name: string, inner: string[]) => `<sf:${name}>${inner.join("")}</sf:${name}>`;

function sistemaInformatico(s: SistemaInformatico): string {
  return group("SistemaInformatico", [
    el("NombreRazon", s.NombreRazon),
    el("NIF", s.NIF),
    el("NombreSistemaInformatico", s.NombreSistemaInformatico),
    el("IdSistemaInformatico", s.IdSistemaInformatico),
    el("Version", s.Version),
    el("NumeroInstalacion", s.NumeroInstalacion),
    el("TipoUsoPosibleSoloVerifactu", s.TipoUsoPosibleSoloVerifactu),
    el("TipoUsoPosibleMultiOT", s.TipoUsoPosibleMultiOT),
    el("IndicadorMultiplesOT", s.IndicadorMultiplesOT),
  ]);
}

function encadenamiento(e: { PrimerRegistro: "S" } | { RegistroAnterior: ChainLink }): string {
  if ("PrimerRegistro" in e) return group("Encadenamiento", [el("PrimerRegistro", "S")]);
  const a = e.RegistroAnterior;
  return group("Encadenamiento", [
    group("RegistroAnterior", [el("IDEmisorFactura", a.IDEmisorFactura), el("NumSerieFactura", a.NumSerieFactura), el("FechaExpedicionFactura", a.FechaExpedicionFactura), el("Huella", a.Huella)]),
  ]);
}

function alta(r: RegistroAlta): string[] {
  return [
    el("IDVersion", r.IDVersion),
    group("IDFactura", [el("IDEmisorFactura", r.IDFactura.IDEmisorFactura), el("NumSerieFactura", r.IDFactura.NumSerieFactura), el("FechaExpedicionFactura", r.IDFactura.FechaExpedicionFactura)]),
    el("NombreRazonEmisor", r.NombreRazonEmisor),
    el("TipoFactura", r.TipoFactura),
    ...(r.FechaOperacion ? [el("FechaOperacion", r.FechaOperacion)] : []),
    el("DescripcionOperacion", r.DescripcionOperacion),
    ...(r.Destinatarios.length ? [group("Destinatarios", r.Destinatarios.map((d) => group("IDDestinatario", [el("NombreRazon", d.NombreRazon), el("NIF", d.NIF)])))] : []),
    group(
      "Desglose",
      r.Desglose.map((d) =>
        group("DetalleDesglose", [
          el("Impuesto", d.Impuesto),
          el("ClaveRegimen", d.ClaveRegimen),
          d.OperacionExenta ? el("OperacionExenta", d.OperacionExenta) : el("CalificacionOperacion", d.CalificacionOperacion!),
          ...(d.TipoImpositivo !== undefined ? [el("TipoImpositivo", d.TipoImpositivo)] : []),
          el("BaseImponibleOimporteNoSujeto", d.BaseImponibleOimporteNoSujeto),
          ...(d.CuotaRepercutida !== undefined ? [el("CuotaRepercutida", d.CuotaRepercutida)] : []),
        ]),
      ),
    ),
    el("CuotaTotal", r.CuotaTotal),
    el("ImporteTotal", r.ImporteTotal),
    encadenamiento(r.Encadenamiento),
    sistemaInformatico(r.SistemaInformatico),
    el("FechaHoraHusoGenRegistro", r.FechaHoraHusoGenRegistro),
    el("TipoHuella", r.TipoHuella),
    el("Huella", r.Huella),
  ];
}

function anulacion(r: RegistroAnulacion): string[] {
  return [
    el("IDVersion", r.IDVersion),
    group("IDFactura", [
      el("IDEmisorFacturaAnulada", r.IDFactura.IDEmisorFacturaAnulada),
      el("NumSerieFacturaAnulada", r.IDFactura.NumSerieFacturaAnulada),
      el("FechaExpedicionFacturaAnulada", r.IDFactura.FechaExpedicionFacturaAnulada),
    ]),
    encadenamiento(r.Encadenamiento),
    sistemaInformatico(r.SistemaInformatico),
    el("FechaHoraHusoGenRegistro", r.FechaHoraHusoGenRegistro),
    el("TipoHuella", r.TipoHuella),
    el("Huella", r.Huella),
  ];
}

/**
 * Elemento `RegistroAlta` o `RegistroAnulacion` autocontenido (declara su espacio de nombres), sin declaración XML. Es lo que se
 * guarda en la base de datos y lo que se inserta tal cual dentro de `RegistroFactura` al remitir.
 */
export function registroXml(r: Registro): string {
  const name = r.kind === "alta" ? "RegistroAlta" : "RegistroAnulacion";
  const inner = r.kind === "alta" ? alta(r) : anulacion(r);
  return `<sf:${name} xmlns:sf="${NS_SUMINISTRO_INFORMACION}">${inner.join("")}</sf:${name}>`;
}

/** Documento `RegFactuSistemaFacturacion` (cuerpo del envío) con la cabecera del obligado y de 1 a 1.000 registros ya generados. */
export function regFactuSistemaFacturacionXml(obligado: { nombreRazon: string; nif: string }, registros: string[]): string {
  if (registros.length < 1 || registros.length > 1000) throw new RangeError("RegFactuSistemaFacturacion admite de 1 a 1000 registros");
  const cabecera = `<sum:Cabecera><sf:ObligadoEmision>${el("NombreRazon", cleanText(obligado.nombreRazon, 120, "ObligadoEmision.NombreRazon"))}${el("NIF", cleanNif(obligado.nif, "ObligadoEmision.NIF"))}</sf:ObligadoEmision></sum:Cabecera>`;
  return (
    `<?xml version="1.0" encoding="UTF-8"?>` +
    `<sum:RegFactuSistemaFacturacion xmlns:sum="${NS_SUMINISTRO_LR}" xmlns:sf="${NS_SUMINISTRO_INFORMACION}">` +
    cabecera +
    registros.map((x) => `<sum:RegistroFactura>${x}</sum:RegistroFactura>`).join("") +
    `</sum:RegFactuSistemaFacturacion>`
  );
}
