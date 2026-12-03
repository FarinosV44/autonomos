/**
 * Huella («hash») de los registros de facturación. AEAT, «Detalle de las especificaciones técnicas para generación de la huella o
 * hash de los registros de facturación», v0.1.2 (27/08/2024), apartados 2, 3 y 5:
 *  - algoritmo SHA-256 (lista L12; `TipoHuella` = 01);
 *  - entrada: `nombreCampo=valor` unidos por «&», en el orden fijo de cada tipo de registro, con los valores tal como van en el
 *    XML pero sin espacios al principio y al final; un campo vacío o ausente se escribe como `nombre=` (primer registro: `Huella=`);
 *  - la cadena se codifica en UTF-8; la salida es hexadecimal en MAYÚSCULAS, 64 caracteres.
 * Los ejemplos oficiales del apartado 6 son las pruebas de tests/unit/verifactu-hash.test.ts.
 */
import { createHash } from "node:crypto";

export interface AltaHashFields {
  IDEmisorFactura: string;
  NumSerieFactura: string;
  FechaExpedicionFactura: string;
  TipoFactura: string;
  CuotaTotal: string;
  ImporteTotal: string;
  /** Huella del registro anterior; null o vacío en el primer registro de la cadena. */
  HuellaAnterior: string | null;
  FechaHoraHusoGenRegistro: string;
}

export interface AnulacionHashFields {
  IDEmisorFacturaAnulada: string;
  NumSerieFacturaAnulada: string;
  FechaExpedicionFacturaAnulada: string;
  HuellaAnterior: string | null;
  FechaHoraHusoGenRegistro: string;
}

const pair = (name: string, value: string | null | undefined) => `${name}=${String(value ?? "").trim()}`;

/** Cadena de entrada de la huella de un registro de ALTA (apartado 3.a: ocho campos en este orden). */
export function altaHashInput(f: AltaHashFields): string {
  return [
    pair("IDEmisorFactura", f.IDEmisorFactura),
    pair("NumSerieFactura", f.NumSerieFactura),
    pair("FechaExpedicionFactura", f.FechaExpedicionFactura),
    pair("TipoFactura", f.TipoFactura),
    pair("CuotaTotal", f.CuotaTotal),
    pair("ImporteTotal", f.ImporteTotal),
    pair("Huella", f.HuellaAnterior),
    pair("FechaHoraHusoGenRegistro", f.FechaHoraHusoGenRegistro),
  ].join("&");
}

/** Cadena de entrada de la huella de un registro de ANULACIÓN (apartado 3.b: cinco campos en este orden). */
export function anulacionHashInput(f: AnulacionHashFields): string {
  return [
    pair("IDEmisorFacturaAnulada", f.IDEmisorFacturaAnulada),
    pair("NumSerieFacturaAnulada", f.NumSerieFacturaAnulada),
    pair("FechaExpedicionFacturaAnulada", f.FechaExpedicionFacturaAnulada),
    pair("Huella", f.HuellaAnterior),
    pair("FechaHoraHusoGenRegistro", f.FechaHoraHusoGenRegistro),
  ].join("&");
}

/** SHA-256 de la cadena en UTF-8, en hexadecimal y mayúsculas (apartado 5). */
export function sha256Upper(input: string): string {
  return createHash("sha256").update(input, "utf8").digest("hex").toUpperCase();
}
