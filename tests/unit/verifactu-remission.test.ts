/**
 * Remisión VERI*FACTU con dobles (nada sale a la red): sobre SOAP, lectura de respuestas y SOAP Fault, emparejamiento por
 * IDFactura, reintentos con espera, TiempoEsperaEnvio, duplicados y que un registro con resultado no se vuelve a enviar.
 *
 * Las respuestas de negocio están construidas según RespuestaSuministro.xsd (la especificación v1.0.3 no trae un ejemplo de
 * respuesta de alta); el SOAP Fault es el ejemplo de la especificación (apartado 6.3, código 4104).
 */
import { describe, expect, it } from "vitest";
import { buildRegistroAlta, buildRegistroAnulacion, chainLinkOf, isoDateToAeat, registroXml, type Registro, type SistemaInformatico } from "@/lib/verifactu";
import { AEAT_VERIFACTU_ENDPOINTS, TransportError, type TransportRequest, type TransportResponse } from "@/server/verifactu/aeat-client";
import { backoffSeconds, outcomeOf, submitPendingRecordsWith, type ClaimedRecord, type ClaimResult, type RemissionDeps, type RemissionOutcome, type RemissionStore } from "@/server/verifactu/remission";
import { interpretResponse, parseXml, soapEnvelope } from "@/server/verifactu/soap";

const OWNER = "aaaaaaaa-0000-0000-0000-0000000000a1";
const NIF = "89890001K";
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
const GEN = new Date("2026-12-03T10:00:00+01:00");

/** Cadena de registros reales del núcleo: n altas y, opcionalmente, la anulación de la primera. */
function chain(n: number, withVoid = false): Registro[] {
  const out: Registro[] = [];
  for (let i = 1; i <= n; i++) {
    out.push(
      buildRegistroAlta(
        {
          emisor: { nif: NIF, nombreRazon: "Emisor & Cía <Pruebas>" },
          numSerieFactura: `A-${i}`,
          fechaExpedicion: "2026-12-02",
          tipoFactura: "F1",
          descripcionOperacion: "Servicios",
          destinatarios: [{ nombreRazon: "Cliente SL", nif: "12345678Z" }],
          desglose: [{ tipo: "S1", tipoImpositivo: 21, baseCents: 10_000 * i, cuotaCents: 2_100 * i }],
        },
        { previous: out.length ? chainLinkOf(out[out.length - 1]) : null, generatedAt: GEN, sistemaInformatico: SIF },
      ),
    );
  }
  if (withVoid) out.push(buildRegistroAnulacion({ emisorNif: NIF, numSerieFactura: "A-1", fechaExpedicion: "2026-12-02" }, { previous: chainLinkOf(out[out.length - 1]), generatedAt: GEN, sistemaInformatico: SIF }));
  return out;
}

function claimed(regs: Registro[], prior: (i: number) => string = () => "pending"): ClaimedRecord[] {
  return regs.map((r, i) => ({
    id: `rec-${i + 1}`,
    kind: r.kind,
    chainSeq: i + 1,
    numSerie: r.kind === "alta" ? r.IDFactura.NumSerieFactura : r.IDFactura.NumSerieFacturaAnulada,
    fechaExpedicion: "2026-12-02",
    xml: registroXml(r),
    priorStatus: prior(i),
    attempts: 1,
  }));
}

// ---------------------------------------------------------------------------------------------------------------------------
// Respuestas de ejemplo
// ---------------------------------------------------------------------------------------------------------------------------

type Line = { op?: "Alta" | "Anulacion"; num: string; estado: "Correcto" | "AceptadoConErrores" | "Incorrecto"; codigo?: string; desc?: string; dup?: string };

function response(o: { csv?: string; wait?: string; estado?: string; lines: Line[] }): string {
  const lines = o.lines
    .map(
      (l) =>
        `<tikR:RespuestaLinea><tikR:IDFactura><tik:IDEmisorFactura>${NIF}</tik:IDEmisorFactura><tik:NumSerieFactura>${l.num}</tik:NumSerieFactura><tik:FechaExpedicionFactura>02-12-2026</tik:FechaExpedicionFactura></tikR:IDFactura>` +
        `<tikR:Operacion><tik:TipoOperacion>${l.op ?? "Alta"}</tik:TipoOperacion></tikR:Operacion><tikR:EstadoRegistro>${l.estado}</tikR:EstadoRegistro>` +
        (l.codigo ? `<tikR:CodigoErrorRegistro>${l.codigo}</tikR:CodigoErrorRegistro>` : "") +
        (l.desc ? `<tikR:DescripcionErrorRegistro>${l.desc}</tikR:DescripcionErrorRegistro>` : "") +
        (l.dup ? `<tikR:RegistroDuplicado><tik:IdPeticionRegistroDuplicado>2026120300001</tik:IdPeticionRegistroDuplicado><tik:EstadoRegistroDuplicado>${l.dup}</tik:EstadoRegistroDuplicado></tikR:RegistroDuplicado>` : "") +
        `</tikR:RespuestaLinea>`,
    )
    .join("");
  return (
    `<?xml version="1.0" encoding="UTF-8"?><env:Envelope xmlns:env="http://schemas.xmlsoap.org/soap/envelope/"><env:Header/><env:Body>` +
    `<tikR:RespuestaRegFactuSistemaFacturacion xmlns:tikR="https://www2.agenciatributaria.gob.es/static_files/common/internet/dep/aplicaciones/es/aeat/tike/cont/ws/RespuestaSuministro.xsd" xmlns:tik="https://www2.agenciatributaria.gob.es/static_files/common/internet/dep/aplicaciones/es/aeat/tike/cont/ws/SuministroInformacion.xsd">` +
    (o.csv ? `<tikR:CSV>${o.csv}</tikR:CSV>` : "") +
    `<tikR:DatosPresentacion><tik:NIFPresentador>${NIF}</tik:NIFPresentador><tik:TimestampPresentacion>2026-12-03T10:00:05+01:00</tik:TimestampPresentacion></tikR:DatosPresentacion>` +
    `<tikR:Cabecera><tik:ObligadoEmision><tik:NombreRazon>Emisor</tik:NombreRazon><tik:NIF>${NIF}</tik:NIF></tik:ObligadoEmision></tikR:Cabecera>` +
    `<tikR:TiempoEsperaEnvio>${o.wait ?? "60"}</tikR:TiempoEsperaEnvio><tikR:EstadoEnvio>${o.estado ?? "Correcto"}</tikR:EstadoEnvio>${lines}` +
    `</tikR:RespuestaRegFactuSistemaFacturacion></env:Body></env:Envelope>`
  );
}

/** Ejemplo de SOAP Fault de la especificación (v1.0.3, apartado 6.3). */
const FAULT_4104 = `<?xml version="1.0" encoding="UTF-8"?>
<env:Envelope xmlns:env="http://schemas.xmlsoap.org/soap/envelope/">
  <env:Body>
     <env:Fault>
       <faultcode>env:Client</faultcode>
       <faultstring>Codigo[4104].El NIF del titular en la cabecera no está identificado.
                        NIF:iii. NOMBRE_RAZON:xxx
      </faultstring>
       <detail>
          <callstack>WSExcepcion [faultcode=null, detailMap=null, version=0,........</callstack>
       </detail>
     </env:Fault>
  </env:Body>
</env:Envelope>`;

const FAULT_4108 = FAULT_4104.replace("Codigo[4104].El NIF del titular en la cabecera no está identificado.", "Codigo[4108].Error técnico al obtener el certificado.").replace("env:Client", "env:Server");

// ---------------------------------------------------------------------------------------------------------------------------
// Dobles
// ---------------------------------------------------------------------------------------------------------------------------

interface Harness {
  deps: RemissionDeps;
  outcomes: Map<string, RemissionOutcome[]>;
  releases: number[];
  requests: TransportRequest[];
  sleeps: number[];
}

function harness(o: { claims: ClaimResult[]; replies: Array<TransportResponse | Error>; credentials?: boolean; name?: string | null }): Harness {
  const outcomes = new Map<string, RemissionOutcome[]>();
  const releases: number[] = [];
  const requests: TransportRequest[] = [];
  const sleeps: number[] = [];
  const claims = [...o.claims];
  const replies = [...o.replies];
  const store: RemissionStore = {
    issuerName: async () => (o.name === undefined ? "Emisor & Cía <Pruebas>" : o.name),
    claim: async () => claims.shift() ?? { kind: "empty" },
    saveOutcome: async (id, out) => void outcomes.set(id, [...(outcomes.get(id) ?? []), out]),
    release: async (_owner, _nif, wait) => void releases.push(wait),
  };
  return {
    outcomes,
    releases,
    requests,
    sleeps,
    deps: {
      store,
      credentials: async () => (o.credentials === false ? null : { nif: NIF, keyPem: "CLAVE-DE-PRUEBA", certPem: "CERT-DE-PRUEBA" }),
      transport: async (req) => {
        requests.push(req);
        const r = replies.shift();
        if (!r) throw new TransportError("no_more_replies");
        if (r instanceof Error) throw r;
        return r;
      },
      environment: "preproduction",
      now: () => new Date("2026-12-03T10:00:00Z"),
      sleep: async (ms) => void sleeps.push(ms),
    },
  };
}

const ok = (body: string, status = 200): TransportResponse => ({ status, body });
const last = (h: Harness, id: string) => h.outcomes.get(id)?.at(-1);

// ---------------------------------------------------------------------------------------------------------------------------

describe("sobre SOAP", () => {
  it("SOAP 1.1 con cabecera del obligado y los registros insertados INTACTOS, en orden", () => {
    const regs = chain(2, true);
    const xmls = regs.map(registroXml);
    const env = soapEnvelope({ nombreRazon: "Emisor & Cía <Pruebas>", nif: NIF }, xmls);
    expect(env.startsWith('<?xml version="1.0" encoding="UTF-8"?><soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/"><soapenv:Header/><soapenv:Body><sum:RegFactuSistemaFacturacion ')).toBe(true);
    expect(env.match(/<\?xml/g)).toHaveLength(1);
    let from = 0;
    for (const x of xmls) {
      const at = env.indexOf(`<sum:RegistroFactura>${x}</sum:RegistroFactura>`, from);
      expect(at).toBeGreaterThan(from);
      from = at;
    }
    expect(env).toContain("<sum:Cabecera><sf:ObligadoEmision><sf:NombreRazon>Emisor &amp; Cía &lt;Pruebas&gt;</sf:NombreRazon><sf:NIF>89890001K</sf:NIF></sf:ObligadoEmision></sum:Cabecera>");
    // Bien formado y con la estructura del WSDL (document/literal).
    const doc = parseXml(env);
    const body = doc.children[0].children.find((c) => c.name === "Body")!;
    expect(body.children.map((c) => c.name)).toEqual(["RegFactuSistemaFacturacion"]);
    expect(body.children[0].children.map((c) => c.name)).toEqual(["Cabecera", "RegistroFactura", "RegistroFactura", "RegistroFactura"]);
    // Instantánea del inicio y del final (los registros, comprobados arriba, llevan huellas que dependen de los datos).
    expect(env.slice(0, env.indexOf("<sum:RegistroFactura>"))).toMatchInlineSnapshot(
      `"<?xml version="1.0" encoding="UTF-8"?><soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/"><soapenv:Header/><soapenv:Body><sum:RegFactuSistemaFacturacion xmlns:sum="https://www2.agenciatributaria.gob.es/static_files/common/internet/dep/aplicaciones/es/aeat/tike/cont/ws/SuministroLR.xsd" xmlns:sf="https://www2.agenciatributaria.gob.es/static_files/common/internet/dep/aplicaciones/es/aeat/tike/cont/ws/SuministroInformacion.xsd"><sum:Cabecera><sf:ObligadoEmision><sf:NombreRazon>Emisor &amp; Cía &lt;Pruebas&gt;</sf:NombreRazon><sf:NIF>89890001K</sf:NIF></sf:ObligadoEmision></sum:Cabecera>"`,
    );
    expect(env.slice(env.lastIndexOf("</sum:RegistroFactura>"))).toMatchInlineSnapshot(`"</sum:RegistroFactura></sum:RegFactuSistemaFacturacion></soapenv:Body></soapenv:Envelope>"`);
  });

  it("de 1 a 1000 registros", () => {
    expect(() => soapEnvelope({ nombreRazon: "X", nif: NIF }, [])).toThrow();
    expect(() => soapEnvelope({ nombreRazon: "X", nif: NIF }, Array(1001).fill("<x/>"))).toThrow();
  });

  it("las direcciones son las del WSDL oficial (certificado de persona o representante, no «sello»)", () => {
    expect(AEAT_VERIFACTU_ENDPOINTS).toEqual({
      preproduction: "https://prewww1.aeat.es/wlpl/TIKE-CONT/ws/SistemaFacturacion/VerifactuSOAP",
      production: "https://www1.agenciatributaria.gob.es/wlpl/TIKE-CONT/ws/SistemaFacturacion/VerifactuSOAP",
    });
  });
});

describe("lectura de respuestas", () => {
  it("respuesta de negocio: CSV, TiempoEsperaEnvio, estado global y líneas", () => {
    const r = interpretResponse(response({ csv: "A1B2C3D4E5F6G7H8", wait: "75", estado: "ParcialmenteCorrecto", lines: [{ num: "A-1", estado: "Correcto" }, { num: "A-2", estado: "Incorrecto", codigo: "1104", desc: "El valor del campo NumSerieFactura es incorrecto." }] }));
    expect(r).toMatchObject({ kind: "response", csv: "A1B2C3D4E5F6G7H8", waitSeconds: 75, estadoEnvio: "ParcialmenteCorrecto" });
    expect(r.kind === "response" && r.lineas[1]).toEqual({ nif: NIF, numSerie: "A-2", fecha: "02-12-2026", operacion: "Alta", estado: "Incorrecto", codigo: "1104", descripcion: "El valor del campo NumSerieFactura es incorrecto.", duplicado: undefined });
  });

  it("SOAP Fault de la especificación: código 4104 y faultcode Client", () => {
    expect(interpretResponse(FAULT_4104)).toMatchObject({ kind: "fault", faultcode: "Client", code: "4104" });
  });

  it("lo que no es la respuesta esperada no se toma por buena; DOCTYPE rechazado (sin entidades externas)", () => {
    expect(interpretResponse("<html><body>Bad gateway</body></html>")).toEqual({ kind: "unreadable" });
    expect(interpretResponse("")).toEqual({ kind: "unreadable" });
    expect(interpretResponse(`<?xml version="1.0"?><!DOCTYPE x [<!ENTITY e SYSTEM "file:///etc/passwd">]><x>&e;</x>`)).toEqual({ kind: "unreadable" });
    expect(interpretResponse(response({ lines: [{ num: "A-1", estado: "Raro" as "Correcto" }] }))).toEqual({ kind: "unreadable" });
    // TiempoEsperaEnvio no numérico: null (se usará 60 s).
    expect(interpretResponse(response({ wait: "abc", lines: [] }))).toMatchObject({ kind: "response", waitSeconds: null });
  });

  it("resultado por registro, con duplicados", () => {
    const base = { nif: NIF, numSerie: "A-1", fecha: "02-12-2026", operacion: "Alta" };
    expect(outcomeOf({ ...base, estado: "Correcto" }, "CSV1", false)).toEqual({ status: "accepted", csv: "CSV1", code: null, description: null });
    expect(outcomeOf({ ...base, estado: "AceptadoConErrores", codigo: "2004", descripcion: "x" }, "CSV1", false)).toMatchObject({ status: "accepted_with_errors", code: "2004" });
    const dup = { ...base, estado: "Incorrecto" as const, codigo: "3000", descripcion: "Registro de facturación duplicado.", duplicado: { estado: "Correcta" } };
    // BAJO (b): un 3000 sin CSV es «aceptado sin confirmar», nunca aceptado sin más ni rechazado para siempre.
    expect(outcomeOf(dup, "CSV2", true)).toMatchObject({ status: "accepted_unconfirmed", csv: null, code: "3000" });
    expect(outcomeOf({ ...dup, duplicado: { estado: "AceptadaConErrores", codigo: "2004" } }, "CSV2", true)).toMatchObject({ status: "accepted_unconfirmed", csv: null, code: "2004" });
    expect(outcomeOf(dup, "CSV2", false)).toMatchObject({ status: "accepted_unconfirmed", csv: null, code: "3000_no_prior" });
    expect(outcomeOf({ ...dup, duplicado: { estado: "Anulada" } }, "CSV2", true)).toMatchObject({ status: "rejected" });
  });
});

describe("envío de los pendientes", () => {
  it("todo correcto: un envío en orden de cadena, todos aceptados con el CSV y espera la que diga la AEAT", async () => {
    const regs = chain(2, true);
    const recs = claimed(regs);
    const h = harness({
      claims: [{ kind: "records", records: recs }, { kind: "wait" }],
      replies: [ok(response({ csv: "CSVPRUEBA0000001", wait: "75", lines: [{ num: "A-1", estado: "Correcto" }, { num: "A-2", estado: "Correcto" }, { op: "Anulacion", num: "A-1", estado: "Correcto" }] }))],
    });
    expect(await submitPendingRecordsWith(h.deps, OWNER)).toEqual({ sent: 3, accepted: 3, rejected: 0, errors: 0, unconfirmed: 0 });
    expect(h.requests).toHaveLength(1);
    expect(h.requests[0]).toMatchObject({ url: AEAT_VERIFACTU_ENDPOINTS.preproduction, keyPem: "CLAVE-DE-PRUEBA", certPem: "CERT-DE-PRUEBA" });
    expect(h.requests[0].body).toContain(recs[2].xml);
    expect([...h.outcomes.values()].map((o) => o.at(-1))).toEqual(Array(3).fill({ status: "accepted", csv: "CSVPRUEBA0000001", code: null, description: null }));
    expect(h.releases).toEqual([75]);
  });

  it("parcialmente correcto: acepta, acepta con errores y rechaza cada uno con su código; la anulación no se confunde con el alta", async () => {
    const recs = claimed(chain(2, true));
    const h = harness({
      claims: [{ kind: "records", records: recs }],
      replies: [ok(response({ csv: "CSV2", estado: "ParcialmenteCorrecto", lines: [{ op: "Anulacion", num: "A-1", estado: "Incorrecto", codigo: "3002", desc: "No existe el registro de facturación." }, { num: "A-2", estado: "AceptadoConErrores", codigo: "2004", desc: "Hora" }, { num: "A-1", estado: "Correcto" }] }))],
    });
    expect(await submitPendingRecordsWith(h.deps, OWNER)).toEqual({ sent: 3, accepted: 2, rejected: 1, errors: 0, unconfirmed: 0 });
    expect(last(h, "rec-1")).toMatchObject({ status: "accepted", csv: "CSV2" });
    expect(last(h, "rec-2")).toMatchObject({ status: "accepted_with_errors", code: "2004", description: "Hora" });
    expect(last(h, "rec-3")).toEqual({ status: "rejected", csv: null, code: "3002", description: "No existe el registro de facturación." });
    expect(h.releases).toEqual([60]);
  });

  it("TiempoEsperaEnvio: si la cadena aún debe esperar, no se envía nada", async () => {
    const h = harness({ claims: [{ kind: "wait" }], replies: [] });
    expect(await submitPendingRecordsWith(h.deps, OWNER)).toEqual({ sent: 0, accepted: 0, rejected: 0, errors: 0, unconfirmed: 0 });
    expect(h.requests).toHaveLength(0);
    expect(h.releases).toEqual([]);
  });

  it("con 1000 o más pendientes se envía el lote siguiente sin esperar; si no, se para tras la respuesta", async () => {
    const recs = claimed(chain(1));
    const reply = () => ok(response({ csv: "C", wait: "60", lines: [{ num: "A-1", estado: "Correcto" }] }));
    const h = harness({ claims: [{ kind: "records", records: recs }, { kind: "records", records: recs.map((r) => ({ ...r, id: "rec-b" })) }, { kind: "wait" }], replies: [reply(), reply()] });
    expect(await submitPendingRecordsWith(h.deps, OWNER)).toMatchObject({ sent: 2, accepted: 2 });
    expect(h.requests).toHaveLength(2);
    expect(h.releases).toEqual([60, 60]);
  });

  it("errores de red y 5xx: reintentos con espera creciente y luego respuesta buena", async () => {
    const recs = claimed(chain(1));
    const h = harness({
      claims: [{ kind: "records", records: recs }],
      replies: [new TransportError("econnreset"), ok("<html>Service Unavailable</html>", 503), ok(response({ csv: "C3", lines: [{ num: "A-1", estado: "Correcto" }] }))],
    });
    expect(await submitPendingRecordsWith(h.deps, OWNER)).toEqual({ sent: 1, accepted: 1, rejected: 0, errors: 0, unconfirmed: 0 });
    expect(h.requests).toHaveLength(3);
    expect(h.sleeps).toEqual([2000, 4000]);
  });

  it("un «duplicado» ya aceptado en la AEAT queda «aceptado sin confirmar» (sin CSV): ni aceptado sin más ni rechazado", async () => {
    const recs = claimed(chain(1));
    const dupReply = ok(response({ estado: "Incorrecto", lines: [{ num: "A-1", estado: "Incorrecto", codigo: "3000", desc: "Registro de facturación duplicado.", dup: "Correcta" }] }));
    // Reintento dentro de la misma pasada: el primer intento pudo llegar.
    const h = harness({ claims: [{ kind: "records", records: recs }], replies: [new TransportError("timeout"), dupReply] });
    expect(await submitPendingRecordsWith(h.deps, OWNER)).toMatchObject({ accepted: 0, unconfirmed: 1, rejected: 0 });
    expect(last(h, "rec-1")).toMatchObject({ status: "accepted_unconfirmed", code: "3000", csv: null });
    // Envío anterior sin respuesta (estado 'sent' al tomarlo).
    const h2 = harness({ claims: [{ kind: "records", records: claimed(chain(1), () => "sent") }], replies: [dupReply] });
    expect(await submitPendingRecordsWith(h2.deps, OWNER)).toMatchObject({ accepted: 0, unconfirmed: 1, rejected: 0 });
    // Sin envío previo conocido: tampoco se rechaza para siempre; queda marcado para revisarlo.
    const h3 = harness({ claims: [{ kind: "records", records: claimed(chain(1)) }], replies: [dupReply] });
    expect(await submitPendingRecordsWith(h3.deps, OWNER)).toMatchObject({ accepted: 0, unconfirmed: 1, rejected: 0 });
    expect(last(h3, "rec-1")).toMatchObject({ status: "accepted_unconfirmed", code: "3000_no_prior", csv: null });
  });

  it("sin respuesta tras todos los intentos: los registros se quedan 'sent' (no se sabe si llegaron) y la cadena espera", async () => {
    const recs = claimed(chain(2));
    const h = harness({ claims: [{ kind: "records", records: recs }], replies: [new TransportError("timeout"), new TransportError("timeout"), new TransportError("timeout")] });
    expect(await submitPendingRecordsWith(h.deps, OWNER)).toEqual({ sent: 2, accepted: 0, rejected: 0, errors: 2, unconfirmed: 0 });
    expect(h.requests).toHaveLength(3);
    expect(last(h, "rec-1")).toMatchObject({ status: "sent", code: "timeout" });
    expect(h.releases).toEqual([backoffSeconds(1)]);
  });

  it("SOAP Fault: nada consta en la AEAT; vuelven a 'pending' con el código; espera larga si no es técnico, corta si lo es", async () => {
    const h = harness({ claims: [{ kind: "records", records: claimed(chain(1)) }], replies: [ok(FAULT_4104, 500)] });
    expect(await submitPendingRecordsWith(h.deps, OWNER)).toEqual({ sent: 1, accepted: 0, rejected: 0, errors: 1, unconfirmed: 0 });
    expect(h.requests).toHaveLength(1);
    expect(last(h, "rec-1")).toMatchObject({ status: "pending", code: "4104" });
    expect(h.releases).toEqual([6 * 3600]);
    const t = harness({ claims: [{ kind: "records", records: claimed(chain(1)) }], replies: [ok(FAULT_4108, 500)] });
    await submitPendingRecordsWith(t.deps, OWNER);
    expect(last(t, "rec-1")).toMatchObject({ status: "pending", code: "4108" });
    expect(t.releases).toEqual([backoffSeconds(1)]);
  });

  it("BAJO (b): respuesta HTTP ilegible (4xx sin SOAP): sin reintentos inmediatos, se quedan 'sent' (no se sabe si llegaron)", async () => {
    const h = harness({ claims: [{ kind: "records", records: claimed(chain(1)) }], replies: [ok("Forbidden", 403)] });
    expect(await submitPendingRecordsWith(h.deps, OWNER)).toMatchObject({ errors: 1 });
    expect(h.requests).toHaveLength(1);
    expect(last(h, "rec-1")).toMatchObject({ status: "sent", code: "http_403" });
    expect(h.releases).toEqual([6 * 3600]);
  });

  it("un registro que la respuesta no menciona queda 'sent' para aclararlo después", async () => {
    const h = harness({ claims: [{ kind: "records", records: claimed(chain(2)) }], replies: [ok(response({ csv: "C", lines: [{ num: "A-1", estado: "Correcto" }] }))] });
    expect(await submitPendingRecordsWith(h.deps, OWNER)).toEqual({ sent: 2, accepted: 1, rejected: 0, errors: 1, unconfirmed: 0 });
    expect(last(h, "rec-2")).toMatchObject({ status: "sent", code: "no_line" });
  });

  it("sin certificado (o caducado o indescifrable) o sin nombre del obligado no se envía nada", async () => {
    const a = harness({ claims: [{ kind: "records", records: claimed(chain(1)) }], replies: [], credentials: false });
    expect(await submitPendingRecordsWith(a.deps, OWNER)).toEqual({ sent: 0, accepted: 0, rejected: 0, errors: 0, unconfirmed: 0 });
    const b = harness({ claims: [{ kind: "records", records: claimed(chain(1)) }], replies: [], name: null });
    expect(await submitPendingRecordsWith(b.deps, OWNER)).toEqual({ sent: 0, accepted: 0, rejected: 0, errors: 0, unconfirmed: 0 });
    expect(a.requests.length + b.requests.length).toBe(0);
  });

  it("producción solo si se elige; la fecha de la respuesta se empareja en dd-mm-aaaa", async () => {
    expect(isoDateToAeat("2026-12-02")).toBe("02-12-2026");
    const h = harness({ claims: [{ kind: "records", records: claimed(chain(1)) }], replies: [ok(response({ csv: "C", lines: [{ num: "A-1", estado: "Correcto" }] }))] });
    await submitPendingRecordsWith({ ...h.deps, environment: "production" }, OWNER);
    expect(h.requests[0].url).toBe(AEAT_VERIFACTU_ENDPOINTS.production);
  });
});
