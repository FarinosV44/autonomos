/**
 * Núcleo VERI*FACTU (src/lib/verifactu): huella con los ejemplos OFICIALES de la AEAT («Detalle de las especificaciones técnicas
 * para generación de la huella o hash», v0.1.2, apartado 6), encadenamiento, anulación, formatos, XML y URL del QR (ejemplos del
 * documento del QR v0.5.0, apartados 4 y 8). NIF de prueba: 89890001K es el de los ejemplos de la AEAT; los demás son NIF
 * sintéticos con control correcto (ningún dato real).
 */
import { describe, expect, it } from "vitest";
import {
  altaHashInput,
  anulacionHashInput,
  buildRegistroAlta,
  buildRegistroAnulacion,
  centsToAmount,
  chainLinkOf,
  fechaHoraHuso,
  hashInputOf,
  isoDateToAeat,
  numSerieFactura,
  qrUrl,
  qrUrlFromParams,
  rateToXml,
  regFactuSistemaFacturacionXml,
  registroXml,
  sha256Upper,
  verifyHuella,
  VerifactuError,
  type AltaInput,
  type SistemaInformatico,
} from "@/lib/verifactu";

const SIF: SistemaInformatico = {
  NombreRazon: "Productor de Pruebas SL",
  NIF: "00000000T",
  NombreSistemaInformatico: "Asesoria Fiscal Digital",
  IdSistemaInformatico: "AF",
  Version: "1.0.0",
  NumeroInstalacion: "test-0001",
  TipoUsoPosibleSoloVerifactu: "S",
  TipoUsoPosibleMultiOT: "S",
  IndicadorMultiplesOT: "S",
};

const ALTA: AltaInput = {
  emisor: { nif: "89890001K", nombreRazon: "Emisor de Prueba" },
  numSerieFactura: "A-2026-0001",
  fechaExpedicion: "2026-12-02",
  tipoFactura: "F1",
  descripcionOperacion: "Servicios de asesoría",
  destinatarios: [{ nombreRazon: "Cliente de Prueba SL", nif: "12345678Z" }],
  desglose: [{ tipo: "S1", tipoImpositivo: 21, baseCents: 100_000, cuotaCents: 21_000 }],
};
const T1 = new Date("2026-12-03T09:15:30.250Z"); // 10:15:30 en Madrid (CET, +01:00)

const code = (fn: () => unknown) => {
  try {
    fn();
  } catch (e) {
    return e instanceof VerifactuError ? e.code : `other:${String(e)}`;
  }
  return "no error";
};

describe("huella: ejemplos oficiales de la AEAT (v0.1.2, apartado 6)", () => {
  it("caso 1: primer registro de alta (Huella vacía)", () => {
    const input = altaHashInput({
      IDEmisorFactura: "89890001K",
      NumSerieFactura: "12345678/G33",
      FechaExpedicionFactura: "01-01-2024",
      TipoFactura: "F1",
      CuotaTotal: "12.35",
      ImporteTotal: "123.45",
      HuellaAnterior: null,
      FechaHoraHusoGenRegistro: "2024-01-01T19:20:30+01:00",
    });
    expect(input).toBe(
      "IDEmisorFactura=89890001K&NumSerieFactura=12345678/G33&FechaExpedicionFactura=01-01-2024&TipoFactura=F1&CuotaTotal=12.35&ImporteTotal=123.45&Huella=&FechaHoraHusoGenRegistro=2024-01-01T19:20:30+01:00",
    );
    expect(sha256Upper(input)).toBe("3C464DAF61ACB827C65FDA19F352A4E3BDC2C640E9E9FC4CC058073F38F12F60");
  });

  it("caso 2: alta encadenada con la huella del caso 1", () => {
    const input = altaHashInput({
      IDEmisorFactura: "89890001K",
      NumSerieFactura: "12345679/G34",
      FechaExpedicionFactura: "01-01-2024",
      TipoFactura: "F1",
      CuotaTotal: "12.35",
      ImporteTotal: "123.45",
      HuellaAnterior: "3C464DAF61ACB827C65FDA19F352A4E3BDC2C640E9E9FC4CC058073F38F12F60",
      FechaHoraHusoGenRegistro: "2024-01-01T19:20:35+01:00",
    });
    expect(sha256Upper(input)).toBe("F7B94CFD8924EDFF273501B01EE5153E4CE8F259766F88CF6ACB8935802A2B97");
  });

  it("caso 3: anulación encadenada con la huella del caso 2", () => {
    const input = anulacionHashInput({
      IDEmisorFacturaAnulada: "89890001K",
      NumSerieFacturaAnulada: "12345679/G34",
      FechaExpedicionFacturaAnulada: "01-01-2024",
      HuellaAnterior: "F7B94CFD8924EDFF273501B01EE5153E4CE8F259766F88CF6ACB8935802A2B97",
      FechaHoraHusoGenRegistro: "2024-01-01T19:20:40+01:00",
    });
    expect(input).toBe(
      "IDEmisorFacturaAnulada=89890001K&NumSerieFacturaAnulada=12345679/G34&FechaExpedicionFacturaAnulada=01-01-2024&Huella=F7B94CFD8924EDFF273501B01EE5153E4CE8F259766F88CF6ACB8935802A2B97&FechaHoraHusoGenRegistro=2024-01-01T19:20:40+01:00",
    );
    expect(sha256Upper(input)).toBe("177547C0D57AC74748561D054A9CEC14B4C4EA23D1BEFD6F2E69E3A388F90C68");
  });

  it("quita los espacios al principio y al final de cada valor (apartado 3)", () => {
    const a = altaHashInput({ IDEmisorFactura: " 89890001K ", NumSerieFactura: " 12345678 / G33 ", FechaExpedicionFactura: "01-01-2024", TipoFactura: "F1", CuotaTotal: "1.00", ImporteTotal: "2.00", HuellaAnterior: "", FechaHoraHusoGenRegistro: "2024-01-01T19:20:30+01:00" });
    expect(a.startsWith("IDEmisorFactura=89890001K&NumSerieFactura=12345678 / G33&")).toBe(true);
    expect(a).toContain("&Huella=&");
  });

  it("la salida es hexadecimal en mayúsculas de 64 caracteres y depende del UTF-8 de la cadena", () => {
    expect(sha256Upper("ñ")).toMatch(/^[0-9A-F]{64}$/);
    expect(sha256Upper("ñ")).not.toBe(sha256Upper("n"));
  });
});

describe("registro de alta y cadena", () => {
  it("el primero lleva PrimerRegistro = S, Huella anterior vacía y una huella que corresponde a sus campos", () => {
    const r = buildRegistroAlta(ALTA, { previous: null, generatedAt: T1, sistemaInformatico: SIF });
    expect(r.Encadenamiento).toEqual({ PrimerRegistro: "S" });
    expect(r.CuotaTotal).toBe("210.00");
    expect(r.ImporteTotal).toBe("1210.00");
    expect(r.FechaHoraHusoGenRegistro).toBe("2026-12-03T10:15:30+01:00");
    expect(hashInputOf(r)).toBe(
      "IDEmisorFactura=89890001K&NumSerieFactura=A-2026-0001&FechaExpedicionFactura=02-12-2026&TipoFactura=F1&CuotaTotal=210.00&ImporteTotal=1210.00&Huella=&FechaHoraHusoGenRegistro=2026-12-03T10:15:30+01:00",
    );
    expect(r.Huella).toBe(sha256Upper(hashInputOf(r)));
    expect(verifyHuella(r)).toBe(true);
  });

  it("el registro N depende del N-1: cambiar la huella anterior cambia la del siguiente", () => {
    const r1 = buildRegistroAlta(ALTA, { previous: null, generatedAt: T1, sistemaInformatico: SIF });
    const t2 = new Date(T1.getTime() + 5_000);
    const r2 = buildRegistroAlta({ ...ALTA, numSerieFactura: "A-2026-0002" }, { previous: chainLinkOf(r1), generatedAt: t2, sistemaInformatico: SIF });
    expect(r2.Encadenamiento).toEqual({ RegistroAnterior: { IDEmisorFactura: "89890001K", NumSerieFactura: "A-2026-0001", FechaExpedicionFactura: "02-12-2026", Huella: r1.Huella } });
    expect(hashInputOf(r2)).toContain(`&Huella=${r1.Huella}&`);
    const forged = { ...chainLinkOf(r1), Huella: "0".repeat(64) };
    const r2b = buildRegistroAlta({ ...ALTA, numSerieFactura: "A-2026-0002" }, { previous: forged, generatedAt: t2, sistemaInformatico: SIF });
    expect(r2b.Huella).not.toBe(r2.Huella);
  });

  it("es determinista: misma entrada e instante → mismo registro", () => {
    const a = buildRegistroAlta(ALTA, { previous: null, generatedAt: T1, sistemaInformatico: SIF });
    const b = buildRegistroAlta(structuredClone(ALTA), { previous: null, generatedAt: new Date(T1), sistemaInformatico: { ...SIF } });
    expect(b).toEqual(a);
    expect(registroXml(b)).toBe(registroXml(a));
  });

  it("detecta la alteración de un campo que forma parte de la huella", () => {
    const r = buildRegistroAlta(ALTA, { previous: null, generatedAt: T1, sistemaInformatico: SIF });
    expect(verifyHuella({ ...r, ImporteTotal: "1.00" })).toBe(false);
  });

  it("ImporteTotal es base + cuota: la retención de IRPF no se resta (Validaciones 17)", () => {
    // Factura de 1.000 € + 21 % IVA con 15 % de retención: total a cobrar 1.060 €, pero ImporteTotal = 1.210,00.
    const r = buildRegistroAlta(ALTA, { previous: null, generatedAt: T1, sistemaInformatico: SIF });
    expect(r.ImporteTotal).toBe("1210.00");
  });

  it("varias líneas, exentas y no sujetas: suma de céntimos sin redondeos intermedios", () => {
    const r = buildRegistroAlta(
      {
        ...ALTA,
        desglose: [
          { tipo: "S1", tipoImpositivo: 21, baseCents: 3_333, cuotaCents: 700 },
          { tipo: "S1", tipoImpositivo: 10, baseCents: 1, cuotaCents: 0 },
          { tipo: "exenta", causa: "E1", baseCents: 5_005 },
          { tipo: "N1", baseCents: 99 },
        ],
      },
      { previous: null, generatedAt: T1, sistemaInformatico: SIF },
    );
    expect(r.CuotaTotal).toBe("7.00");
    expect(r.ImporteTotal).toBe("91.38"); // 33,33 + 7,00 + 0,01 + 50,05 + 0,99
    expect(r.Desglose[2]).toEqual({ Impuesto: "01", ClaveRegimen: "01", OperacionExenta: "E1", BaseImponibleOimporteNoSujeto: "50.05" });
    expect(r.Desglose[3]).toEqual({ Impuesto: "01", ClaveRegimen: "01", CalificacionOperacion: "N1", BaseImponibleOimporteNoSujeto: "0.99" });
  });

  it("rechaza lo que la AEAT rechazaría o esta fase no cubre", () => {
    const ctx = { previous: null, generatedAt: T1, sistemaInformatico: SIF };
    expect(code(() => buildRegistroAlta({ ...ALTA, destinatarios: [] }, ctx))).toBe("recipient_required");
    expect(code(() => buildRegistroAlta({ ...ALTA, tipoFactura: "F2" }, ctx))).toBe("recipient_not_allowed");
    expect(code(() => buildRegistroAlta({ ...ALTA, tipoFactura: "F2", destinatarios: [], desglose: [{ tipo: "S1", tipoImpositivo: 21, baseCents: 248_000, cuotaCents: 52_080 }] }, ctx))).toBe("simplified_over_limit");
    expect(code(() => buildRegistroAlta({ ...ALTA, tipoFactura: "R1" as "F1" }, ctx))).toBe("invalid_invoice_type");
    expect(code(() => buildRegistroAlta({ ...ALTA, fechaExpedicion: "2026-12-04" }, ctx))).toBe("date_in_future");
    expect(code(() => buildRegistroAlta({ ...ALTA, fechaExpedicion: "2024-10-27" }, ctx))).toBe("date_before_verifactu");
    expect(code(() => buildRegistroAlta({ ...ALTA, fechaExpedicion: "2026-02-30" }, ctx))).toBe("invalid_date");
    expect(code(() => buildRegistroAlta({ ...ALTA, desglose: [{ tipo: "S1", tipoImpositivo: 21, baseCents: 100_000, cuotaCents: 18_000 }] }, ctx))).toBe("inconsistent_quota");
    expect(code(() => buildRegistroAlta({ ...ALTA, desglose: [{ tipo: "S1", tipoImpositivo: 20, baseCents: 100, cuotaCents: 20 }] }, ctx))).toBe("invalid_rate");
    expect(code(() => buildRegistroAlta({ ...ALTA, desglose: [{ tipo: "S1", tipoImpositivo: 21, baseCents: -100, cuotaCents: -21 }] }, ctx))).toBe("negative_amount_requires_rectification");
    expect(code(() => buildRegistroAlta({ ...ALTA, desglose: [{ tipo: "exenta", causa: "E2", baseCents: 100 }] }, ctx))).toBe("invalid_breakdown");
    expect(code(() => buildRegistroAlta({ ...ALTA, desglose: [] }, ctx))).toBe("invalid_breakdown");
    expect(code(() => buildRegistroAlta({ ...ALTA, emisor: { ...ALTA.emisor, nif: "89890001A" } }, ctx))).toBe("invalid_nif");
    expect(code(() => buildRegistroAlta({ ...ALTA, numSerieFactura: "A=1" }, ctx))).toBe("invalid_num_serie");
    expect(code(() => buildRegistroAlta({ ...ALTA, numSerieFactura: "Nº 1" }, ctx))).toBe("invalid_num_serie");
    expect(code(() => buildRegistroAlta({ ...ALTA, numSerieFactura: "x".repeat(61) }, ctx))).toBe("text_too_long");
    expect(code(() => buildRegistroAlta({ ...ALTA, descripcionOperacion: "  " }, ctx))).toBe("text_required");
    expect(code(() => buildRegistroAlta({ ...ALTA, descripcionOperacion: "a\u0001b" }, ctx))).toBe("invalid_text");
    expect(code(() => buildRegistroAlta(ALTA, { ...ctx, previous: { IDEmisorFactura: "89890001K", NumSerieFactura: "A-1", FechaExpedicionFactura: "01-12-2026", Huella: "abc" } }))).toBe("invalid_hash");
    expect(code(() => buildRegistroAlta(ALTA, { ...ctx, sistemaInformatico: { ...SIF, IdSistemaInformatico: "Ñ1" } }))).toBe("invalid_sif");
    expect(code(() => buildRegistroAlta(ALTA, { ...ctx, generatedAt: new Date(Number.NaN) }))).toBe("invalid_instant");
  });
});

describe("registro de anulación", () => {
  it("encadena con el alta anterior y su huella usa los cinco campos de anulación", () => {
    const alta = buildRegistroAlta(ALTA, { previous: null, generatedAt: T1, sistemaInformatico: SIF });
    const t = new Date(T1.getTime() + 60_000);
    const an = buildRegistroAnulacion({ emisorNif: "89890001K", numSerieFactura: "A-2026-0001", fechaExpedicion: "2026-12-02" }, { previous: chainLinkOf(alta), generatedAt: t, sistemaInformatico: SIF });
    expect(hashInputOf(an)).toBe(
      `IDEmisorFacturaAnulada=89890001K&NumSerieFacturaAnulada=A-2026-0001&FechaExpedicionFacturaAnulada=02-12-2026&Huella=${alta.Huella}&FechaHoraHusoGenRegistro=2026-12-03T10:16:30+01:00`,
    );
    expect(verifyHuella(an)).toBe(true);
    // El siguiente registro encadena con la anulación (una sola cadena de altas y anulaciones por obligado; Orden, art. 7).
    expect(chainLinkOf(an)).toEqual({ IDEmisorFactura: "89890001K", NumSerieFactura: "A-2026-0001", FechaExpedicionFactura: "02-12-2026", Huella: an.Huella });
  });
});

describe("formatos", () => {
  it("importes en céntimos → punto decimal y dos decimales, con signo", () => {
    expect(centsToAmount(0)).toBe("0.00");
    expect(centsToAmount(1)).toBe("0.01");
    expect(centsToAmount(-5)).toBe("-0.05");
    expect(centsToAmount(12_345)).toBe("123.45");
    expect(centsToAmount(-123_456_789)).toBe("-1234567.89");
    expect(centsToAmount(99_999_999_999_999)).toBe("999999999999.99");
    expect(code(() => centsToAmount(100_000_000_000_000))).toBe("amount_out_of_range");
    expect(code(() => centsToAmount(1.5))).toBe("invalid_amount");
  });
  it("tipos impositivos y fechas", () => {
    expect(rateToXml(21)).toBe("21.00");
    expect(rateToXml(7.5)).toBe("7.50");
    expect(rateToXml(0)).toBe("0.00");
    expect(code(() => rateToXml(-1))).toBe("invalid_rate");
    expect(isoDateToAeat("2026-02-28")).toBe("28-02-2026");
    expect(code(() => isoDateToAeat("2026-2-28"))).toBe("invalid_date");
  });
  it("fecha, hora y huso de Madrid: invierno, verano y cambio de hora; sin milisegundos", () => {
    expect(fechaHoraHuso(new Date("2026-01-15T23:30:00Z"))).toBe("2026-01-16T00:30:00+01:00");
    expect(fechaHoraHuso(new Date("2026-07-01T10:00:00.999Z"))).toBe("2026-07-01T12:00:00+02:00");
    expect(fechaHoraHuso(new Date("2026-03-29T00:59:59Z"))).toBe("2026-03-29T01:59:59+01:00");
    expect(fechaHoraHuso(new Date("2026-03-29T01:00:00Z"))).toBe("2026-03-29T03:00:00+02:00");
    expect(fechaHoraHuso(new Date("2026-10-25T00:30:00Z"))).toBe("2026-10-25T02:30:00+02:00");
    expect(fechaHoraHuso(new Date("2026-10-25T01:30:00Z"))).toBe("2026-10-25T02:30:00+01:00");
    expect(fechaHoraHuso(new Date("2026-06-01T12:00:00Z"), "Atlantic/Canary")).toBe("2026-06-01T13:00:00+01:00");
  });
  it("NumSerieFactura desde serie y número", () => {
    expect(numSerieFactura("A", "2026-0001")).toBe("A-2026-0001");
    expect(numSerieFactura(null, " 17 ")).toBe("17");
    expect(numSerieFactura("  ", "17")).toBe("17");
    // El número puede llevar «-» (2026-0001); la serie no: «A-B» + «1» y «A» + «B-1» darían el mismo NumSerieFactura.
    expect(numSerieFactura("A", "B-1")).toBe("A-B-1");
    expect(code(() => numSerieFactura("A-B", "1"))).toBe("invalid_series");
  });
});

describe("XML", () => {
  it("sigue el orden de elementos del XSD (RegistroFacturacionAltaType) y declara su espacio de nombres", () => {
    const r = buildRegistroAlta(ALTA, { previous: null, generatedAt: T1, sistemaInformatico: SIF });
    const x = registroXml(r);
    expect(x.startsWith('<sf:RegistroAlta xmlns:sf="https://www2.agenciatributaria.gob.es/static_files/common/internet/dep/aplicaciones/es/aeat/tike/cont/ws/SuministroInformacion.xsd">')).toBe(true);
    const top = [...x.matchAll(/<sf:(\w+)>/g)].map((m) => m[1]);
    const order = ["IDVersion", "IDFactura", "NombreRazonEmisor", "TipoFactura", "DescripcionOperacion", "Destinatarios", "Desglose", "CuotaTotal", "ImporteTotal", "Encadenamiento", "SistemaInformatico", "FechaHoraHusoGenRegistro", "TipoHuella", "Huella"];
    const positions = order.map((n) => top.indexOf(n));
    expect(positions.every((p) => p >= 0)).toBe(true);
    expect([...positions].sort((a, b) => a - b)).toEqual(positions);
    expect(x).toContain("<sf:DetalleDesglose><sf:Impuesto>01</sf:Impuesto><sf:ClaveRegimen>01</sf:ClaveRegimen><sf:CalificacionOperacion>S1</sf:CalificacionOperacion><sf:TipoImpositivo>21.00</sf:TipoImpositivo><sf:BaseImponibleOimporteNoSujeto>1000.00</sf:BaseImponibleOimporteNoSujeto><sf:CuotaRepercutida>210.00</sf:CuotaRepercutida></sf:DetalleDesglose>");
    expect(x).toContain("<sf:Encadenamiento><sf:PrimerRegistro>S</sf:PrimerRegistro></sf:Encadenamiento>");
    expect(x).toContain(`<sf:TipoHuella>01</sf:TipoHuella><sf:Huella>${r.Huella}</sf:Huella></sf:RegistroAlta>`);
  });

  it("FechaOperacion: solo si difiere de la expedición, entre TipoFactura y DescripcionOperacion (XSD), sin cambiar la huella; nunca futura", () => {
    const sinOp = buildRegistroAlta(ALTA, { previous: null, generatedAt: T1, sistemaInformatico: SIF });
    const igual = buildRegistroAlta({ ...ALTA, fechaOperacion: ALTA.fechaExpedicion }, { previous: null, generatedAt: T1, sistemaInformatico: SIF });
    expect(registroXml(igual)).toBe(registroXml(sinOp));
    const prev = new Date(Date.parse(`${ALTA.fechaExpedicion}T12:00:00Z`) - 3 * 86_400_000).toISOString().slice(0, 10);
    const conOp = buildRegistroAlta({ ...ALTA, fechaOperacion: prev }, { previous: null, generatedAt: T1, sistemaInformatico: SIF });
    const aeat = `${prev.slice(8, 10)}-${prev.slice(5, 7)}-${prev.slice(0, 4)}`;
    expect(registroXml(conOp)).toContain(`<sf:TipoFactura>F1</sf:TipoFactura><sf:FechaOperacion>${aeat}</sf:FechaOperacion><sf:DescripcionOperacion>`);
    expect(conOp.Huella).toBe(sinOp.Huella);
    expect(code(() => buildRegistroAlta({ ...ALTA, fechaOperacion: "2999-01-01" }, { previous: null, generatedAt: T1, sistemaInformatico: SIF }))).toBe("date_in_future");
    expect(code(() => buildRegistroAlta({ ...ALTA, fechaOperacion: "2026-02-30" }, { previous: null, generatedAt: T1, sistemaInformatico: SIF }))).toBe("invalid_date");
  });

  it("escapa los caracteres especiales en el XML pero la huella usa el valor sin escapar", () => {
    const r = buildRegistroAlta(
      { ...ALTA, numSerieFactura: "A&B/2026 1", descripcionOperacion: `Diseño & "web" <b>'x'</b>`, destinatarios: [{ nombreRazon: "O'Brien & Hijos", nif: "12345678Z" }] },
      { previous: null, generatedAt: T1, sistemaInformatico: SIF },
    );
    const x = registroXml(r);
    expect(x).toContain("<sf:NumSerieFactura>A&amp;B/2026 1</sf:NumSerieFactura>");
    expect(x).toContain("<sf:DescripcionOperacion>Diseño &amp; &quot;web&quot; &lt;b&gt;&apos;x&apos;&lt;/b&gt;</sf:DescripcionOperacion>");
    expect(x).toContain("<sf:NombreRazon>O&apos;Brien &amp; Hijos</sf:NombreRazon>");
    expect(hashInputOf(r)).toContain("&NumSerieFactura=A&B/2026 1&");
    expect(x).not.toMatch(/&(?!amp;|lt;|gt;|quot;|apos;)/);
  });

  it("anulación: solo los elementos de RegistroFacturacionAnulacionType, en orden", () => {
    const alta = buildRegistroAlta(ALTA, { previous: null, generatedAt: T1, sistemaInformatico: SIF });
    const an = buildRegistroAnulacion({ emisorNif: "89890001K", numSerieFactura: "A-2026-0001", fechaExpedicion: "2026-12-02" }, { previous: chainLinkOf(alta), generatedAt: T1, sistemaInformatico: SIF });
    const x = registroXml(an);
    expect(x).toMatch(
      /^<sf:RegistroAnulacion xmlns:sf="[^"]+"><sf:IDVersion>1\.0<\/sf:IDVersion><sf:IDFactura><sf:IDEmisorFacturaAnulada>89890001K<\/sf:IDEmisorFacturaAnulada><sf:NumSerieFacturaAnulada>A-2026-0001<\/sf:NumSerieFacturaAnulada><sf:FechaExpedicionFacturaAnulada>02-12-2026<\/sf:FechaExpedicionFacturaAnulada><\/sf:IDFactura><sf:Encadenamiento><sf:RegistroAnterior><sf:IDEmisorFactura>89890001K<\/sf:IDEmisorFactura><sf:NumSerieFactura>A-2026-0001<\/sf:NumSerieFactura><sf:FechaExpedicionFactura>02-12-2026<\/sf:FechaExpedicionFactura><sf:Huella>[0-9A-F]{64}<\/sf:Huella><\/sf:RegistroAnterior><\/sf:Encadenamiento><sf:SistemaInformatico>.*<\/sf:SistemaInformatico><sf:FechaHoraHusoGenRegistro>2026-12-03T10:15:30\+01:00<\/sf:FechaHoraHusoGenRegistro><sf:TipoHuella>01<\/sf:TipoHuella><sf:Huella>[0-9A-F]{64}<\/sf:Huella><\/sf:RegistroAnulacion>$/,
    );
  });

  it("RegFactuSistemaFacturacion: cabecera del obligado y registros dentro de RegistroFactura", () => {
    const r = buildRegistroAlta(ALTA, { previous: null, generatedAt: T1, sistemaInformatico: SIF });
    const doc = regFactuSistemaFacturacionXml({ nombreRazon: "Emisor de Prueba", nif: "89890001K" }, [registroXml(r)]);
    expect(doc).toMatch(/^<\?xml version="1\.0" encoding="UTF-8"\?><sum:RegFactuSistemaFacturacion xmlns:sum="[^"]+SuministroLR\.xsd" xmlns:sf="[^"]+SuministroInformacion\.xsd"><sum:Cabecera><sf:ObligadoEmision><sf:NombreRazon>Emisor de Prueba<\/sf:NombreRazon><sf:NIF>89890001K<\/sf:NIF><\/sf:ObligadoEmision><\/sum:Cabecera><sum:RegistroFactura><sf:RegistroAlta /);
    expect(() => regFactuSistemaFacturacionXml({ nombreRazon: "x", nif: "89890001K" }, [])).toThrow(RangeError);
  });
});

describe("URL del QR", () => {
  it("ejemplo de URL encoding del documento de la AEAT (apartado 4): «&» de la serie como %26", () => {
    expect(qrUrlFromParams({ nif: "89890001K", numserie: "12345678&G33", fecha: "01-01-2024", importe: "241.4" }, "preproduction")).toBe(
      "https://prewww2.aeat.es/wlpl/TIKE-CONT/ValidarQR?nif=89890001K&numserie=12345678%26G33&fecha=01-01-2024&importe=241.4",
    );
  });
  it("ejemplos del apartado 8 (pruebas y producción; verificable y no verificable)", () => {
    const p = { nif: "89890001K", numserie: "12345678-G33", fecha: "01-09-2024", importe: "241.4" };
    expect(qrUrlFromParams(p, "preproduction")).toBe("https://prewww2.aeat.es/wlpl/TIKE-CONT/ValidarQR?nif=89890001K&numserie=12345678-G33&fecha=01-09-2024&importe=241.4");
    expect(qrUrlFromParams(p, "preproduction", false)).toBe("https://prewww2.aeat.es/wlpl/TIKE-CONT/ValidarQRNoVerifactu?nif=89890001K&numserie=12345678-G33&fecha=01-09-2024&importe=241.4");
    expect(qrUrlFromParams(p, "production")).toBe("https://www2.agenciatributaria.gob.es/wlpl/TIKE-CONT/ValidarQR?nif=89890001K&numserie=12345678-G33&fecha=01-09-2024&importe=241.4");
    expect(qrUrlFromParams(p, "production", false)).toBe("https://www2.agenciatributaria.gob.es/wlpl/TIKE-CONT/ValidarQRNoVerifactu?nif=89890001K&numserie=12345678-G33&fecha=01-09-2024&importe=241.4");
  });
  it("desde un registro de alta: importe total del registro y caracteres especiales codificados", () => {
    const r = buildRegistroAlta({ ...ALTA, numSerieFactura: "A&B/2026 1+#?" }, { previous: null, generatedAt: T1, sistemaInformatico: SIF });
    expect(qrUrl(r, "production")).toBe("https://www2.agenciatributaria.gob.es/wlpl/TIKE-CONT/ValidarQR?nif=89890001K&numserie=A%26B%2F2026%201%2B%23%3F&fecha=02-12-2026&importe=1210.00");
  });
  it("rechaza parámetros fuera de formato", () => {
    const p = { nif: "89890001K", numserie: "A-1", fecha: "01-09-2024", importe: "1.00" };
    expect(code(() => qrUrlFromParams({ ...p, numserie: "Nº1" }, "production"))).toBe("invalid_num_serie");
    expect(code(() => qrUrlFromParams({ ...p, fecha: "2024-09-01" }, "production"))).toBe("invalid_date");
    expect(code(() => qrUrlFromParams({ ...p, importe: "1,00" }, "production"))).toBe("invalid_amount");
  });
});
