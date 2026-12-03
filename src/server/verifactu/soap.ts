/**
 * Sobre SOAP 1.1 del servicio RegFactuSistemaFacturacion de la AEAT y lectura de su respuesta. Sin red ni base de datos.
 *
 * Fuentes (03/12/2026): WSDL SistemaFacturacion.wsdl (estilo document/literal, soapAction ""), RespuestaSuministro.xsd y
 * «Sistemas Informáticos de Facturación. Remisión voluntaria / bajo requerimiento» v1.0.3 (28/07/2025), apartados 3, 5.1, 6 y
 * 6.4.4.1; códigos de error en errores.properties. Detalle y URLs en docs/VERIFACTU.md.
 */
import { regFactuSistemaFacturacionXml } from "@/lib/verifactu";

export const SOAP_ENV_NS = "http://schemas.xmlsoap.org/soap/envelope/";

/** Sobre con el cuerpo RegFactuSistemaFacturacion (cabecera del obligado y de 1 a 1000 registros, insertados tal cual). */
export function soapEnvelope(obligado: { nombreRazon: string; nif: string }, registros: string[]): string {
  const body = regFactuSistemaFacturacionXml(obligado, registros).replace(/^<\?xml[^>]*\?>/, "");
  return `<?xml version="1.0" encoding="UTF-8"?><soapenv:Envelope xmlns:soapenv="${SOAP_ENV_NS}"><soapenv:Header/><soapenv:Body>${body}</soapenv:Body></soapenv:Envelope>`;
}

// ---------------------------------------------------------------------------------------------------------------------------
// Lector XML mínimo para la respuesta: elementos (sin prefijo), texto, sin atributos. Rechaza DOCTYPE y entidades propias
// (nada de expansión de entidades externas). Basta para un documento SOAP de respuesta; no valida contra el XSD.
// ---------------------------------------------------------------------------------------------------------------------------

export interface XmlNode {
  name: string;
  children: XmlNode[];
  text: string;
}

const ENTITIES: Record<string, string> = { lt: "<", gt: ">", amp: "&", quot: '"', apos: "'" };

function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-fA-F]+|#[0-9]+|[a-z]+);/g, (m, e: string) => {
    if (e[0] === "#") {
      const code = e[1] === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : m;
    }
    if (e in ENTITIES) return ENTITIES[e];
    throw new Error("xml: entidad desconocida");
  });
}

const localName = (qname: string) => qname.slice(qname.indexOf(":") + 1);

export function parseXml(xml: string): XmlNode {
  if (/<!DOCTYPE|<!ENTITY/i.test(xml)) throw new Error("xml: DOCTYPE no admitido");
  const root: XmlNode = { name: "#document", children: [], text: "" };
  const stack: XmlNode[] = [root];
  let i = 0;
  while (i < xml.length) {
    const lt = xml.indexOf("<", i);
    if (lt < 0) {
      stack[stack.length - 1].text += decodeEntities(xml.slice(i));
      break;
    }
    if (lt > i) stack[stack.length - 1].text += decodeEntities(xml.slice(i, lt));
    if (xml.startsWith("<?", lt)) {
      const end = xml.indexOf("?>", lt);
      if (end < 0) throw new Error("xml: instrucción sin cerrar");
      i = end + 2;
    } else if (xml.startsWith("<!--", lt)) {
      const end = xml.indexOf("-->", lt);
      if (end < 0) throw new Error("xml: comentario sin cerrar");
      i = end + 3;
    } else if (xml.startsWith("<![CDATA[", lt)) {
      const end = xml.indexOf("]]>", lt);
      if (end < 0) throw new Error("xml: CDATA sin cerrar");
      stack[stack.length - 1].text += xml.slice(lt + 9, end);
      i = end + 3;
    } else if (xml[lt + 1] === "/") {
      const end = xml.indexOf(">", lt);
      if (end < 0) throw new Error("xml: etiqueta sin cerrar");
      const name = localName(xml.slice(lt + 2, end).trim());
      const open = stack.pop();
      if (!open || open === root || open.name !== name) throw new Error("xml: etiquetas cruzadas");
      i = end + 1;
    } else {
      const end = xml.indexOf(">", lt);
      if (end < 0) throw new Error("xml: etiqueta sin cerrar");
      const raw = xml.slice(lt + 1, end);
      const selfClosing = raw.endsWith("/");
      const qname = raw.replace(/\/$/, "").trim().split(/\s+/, 1)[0];
      if (!qname) throw new Error("xml: etiqueta vacía");
      const node: XmlNode = { name: localName(qname), children: [], text: "" };
      stack[stack.length - 1].children.push(node);
      if (!selfClosing) stack.push(node);
      if (stack.length > 64) throw new Error("xml: demasiado anidado");
      i = end + 1;
    }
  }
  if (stack.length !== 1) throw new Error("xml: documento incompleto");
  return root;
}

export const child = (n: XmlNode | undefined, name: string) => n?.children.find((c) => c.name === name);
export const childText = (n: XmlNode | undefined, name: string) => child(n, name)?.text.trim();
function findDeep(n: XmlNode, name: string): XmlNode | undefined {
  for (const c of n.children) {
    if (c.name === name) return c;
    const d = findDeep(c, name);
    if (d) return d;
  }
  return undefined;
}

// ---------------------------------------------------------------------------------------------------------------------------
// Interpretación
// ---------------------------------------------------------------------------------------------------------------------------

export type EstadoRegistro = "Correcto" | "AceptadoConErrores" | "Incorrecto";

export interface RespuestaLinea {
  /** IDFactura de la respuesta (en las anulaciones, los datos de la factura anulada). */
  nif: string;
  numSerie: string;
  /** dd-mm-aaaa */
  fecha: string;
  operacion: "Alta" | "Anulacion" | string;
  estado: EstadoRegistro;
  codigo?: string;
  descripcion?: string;
  duplicado?: { estado: string; codigo?: string; descripcion?: string };
}

export type AeatResponse =
  | {
      kind: "response";
      csv?: string;
      /** TiempoEsperaEnvio en segundos; null si no viene o no es un número. */
      waitSeconds: number | null;
      estadoEnvio: "Correcto" | "ParcialmenteCorrecto" | "Incorrecto" | string;
      lineas: RespuestaLinea[];
    }
  | { kind: "fault"; faultcode: string; code?: string; message: string }
  | { kind: "unreadable" };

const ESTADOS: readonly EstadoRegistro[] = ["Correcto", "AceptadoConErrores", "Incorrecto"];

/** Lee la respuesta del servicio: respuesta de negocio, SOAP Fault (envío rechazado entero) o algo ilegible. */
export function interpretResponse(xml: string): AeatResponse {
  let doc: XmlNode;
  try {
    doc = parseXml(xml);
  } catch {
    return { kind: "unreadable" };
  }
  const envelope = child(doc, "Envelope");
  const body = child(envelope, "Body");
  if (!body) return { kind: "unreadable" };
  const fault = child(body, "Fault");
  if (fault) {
    const message = (childText(fault, "faultstring") ?? "").replace(/\s+/g, " ").slice(0, 500);
    const code = /Codigo\s*\[\s*(\d{1,6})\s*\]/i.exec(message)?.[1];
    return { kind: "fault", faultcode: localName(childText(fault, "faultcode") ?? ""), code, message };
  }
  const r = child(body, "RespuestaRegFactuSistemaFacturacion") ?? findDeep(body, "RespuestaRegFactuSistemaFacturacion");
  if (!r) return { kind: "unreadable" };
  const waitRaw = childText(r, "TiempoEsperaEnvio");
  const waitSeconds = waitRaw && /^\d{1,4}$/.test(waitRaw) ? Number(waitRaw) : null;
  const lineas: RespuestaLinea[] = [];
  for (const l of r.children.filter((c) => c.name === "RespuestaLinea")) {
    const id = child(l, "IDFactura");
    const estado = childText(l, "EstadoRegistro") as EstadoRegistro | undefined;
    if (!id || !estado || !ESTADOS.includes(estado)) return { kind: "unreadable" };
    const dup = child(l, "RegistroDuplicado");
    lineas.push({
      nif: childText(id, "IDEmisorFactura") ?? "",
      numSerie: childText(id, "NumSerieFactura") ?? "",
      fecha: childText(id, "FechaExpedicionFactura") ?? "",
      operacion: childText(child(l, "Operacion"), "TipoOperacion") ?? "",
      estado,
      codigo: childText(l, "CodigoErrorRegistro") || undefined,
      descripcion: childText(l, "DescripcionErrorRegistro")?.replace(/\s+/g, " ").slice(0, 500) || undefined,
      duplicado: dup
        ? { estado: childText(dup, "EstadoRegistroDuplicado") ?? "", codigo: childText(dup, "CodigoErrorRegistro") || undefined, descripcion: childText(dup, "DescripcionErrorRegistro") || undefined }
        : undefined,
    });
  }
  const csv = childText(r, "CSV");
  return { kind: "response", csv: csv && /^[0-9A-Za-z]{1,40}$/.test(csv) ? csv : undefined, waitSeconds, estadoEnvio: childText(r, "EstadoEnvio") ?? "", lineas };
}

/**
 * Códigos de SOAP Fault que son errores técnicos de la AEAT (errores.properties, «rechazo del envío completo»): se reintenta
 * más tarde. Los demás (esquema, cabecera, certificado sin permiso…) no se arreglan reintentando: se espera más.
 */
export const TRANSIENT_FAULT_CODES: ReadonlySet<string> = new Set(["4108", "4110", "4111", "4128", "3500", "3501", "4134"]);
