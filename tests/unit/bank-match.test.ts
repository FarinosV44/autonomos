/**
 * Emparejamiento de movimientos con facturas pendientes: puntuaciones calculadas a mano (ver la tabla de pesos en
 * src/lib/bank/match.ts: importe 40, número 35/20, NIF 20, nombre 12/6, fecha hasta 10, −15 si es anterior a la emisión).
 */
import { describe, expect, it } from "vitest";
import { MAX_CANDIDATES_PER_AMOUNT, MAX_SCORED_PAIRS, proposeMatches, proposeMatchesDetailed, type MatchInvoice, type MatchMovement } from "@/lib/bank/match";

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const inv = (n: number, p: Partial<MatchInvoice>): MatchInvoice => ({
  id: id(n), direction: "issued", number: null, issueDate: "2026-10-20", dueDate: null, counterpartyName: null, counterpartyTaxId: null, totalCents: 0, ...p,
});
const mov = (n: number, valueDate: string, amountCents: number, concept: string): MatchMovement => ({ id: id(100 + n), valueDate, amountCents, concept });
const nb = (s: string) => s.replace(/ /g, " ");

// Los cuatro movimientos del extracto sintético (tests/fixtures/bank) y sus cuatro facturas.
const I1 = inv(1, { number: "F-2026-0012", dueDate: "2026-11-03", counterpartyName: "Reformas Lopez SL", totalCents: 121_000 });
const I2 = inv(2, { number: "2026/0007", issueDate: "2026-10-25", dueDate: "2026-11-25", counterpartyName: "Estudio Marina", totalCents: 60_500 });
const I3 = inv(3, { direction: "received", number: "G-77", issueDate: "2026-10-30", dueDate: "2026-11-12", counterpartyName: "Proveedor de Software SL", counterpartyTaxId: "B12345674", totalCents: 36_300 });
const I4 = inv(4, { direction: "received", number: "P-1", issueDate: "2026-11-05", counterpartyName: "Papelería Central", totalCents: 1_595 });
const M1 = mov(1, "2026-11-03", 121_000, "TRANSFERENCIA DE REFORMAS LOPEZ SL FACTURA F-2026-0012");
const M2 = mov(2, "2026-11-07", -1_595, "COMPRA TARJ. PAPELERIA CENTRAL");
const M3 = mov(3, "2026-11-12", -36_300, "RECIBO PROVEEDOR DE SOFTWARE SL B12345674 FRA G-77");
const M4 = mov(4, "2026-11-20", 60_500, "TRANSF. ESTUDIO MARINA PAGO FRA 2026/0007");

describe("emparejamiento", () => {
  it("puntúa a mano los cuatro casos del extracto sintético", () => {
    const p = proposeMatches([M1, M2, M3, M4], [I1, I2, I3, I4]);
    const by = Object.fromEntries(p.map((x) => [x.movementId, x]));
    // M1: 40 importe + 35 número + 12 nombre (reformas, lopez; «sl» no cuenta) + 10 fecha igual al vencimiento = 97.
    expect(by[M1.id]).toMatchObject({ invoiceId: I1.id, score: 97, confidence: "alta", ambiguous: false });
    // M2: 40 + 12 nombre (papeleria, central) + 3 (sin vencimiento: 2 días tras la emisión) = 55; sin número (P-1 es corto).
    expect(by[M2.id]).toMatchObject({ invoiceId: I4.id, score: 55, confidence: "media" });
    // M3: 40 + 35 número (g 77) + 20 NIF + 12 nombre + 10 fecha = 117 → tope 100.
    expect(by[M3.id]).toMatchObject({ invoiceId: I3.id, score: 100, confidence: "alta" });
    // M4: 40 + 35 (2026 0007) + 12 nombre + 7 (5 días antes del vencimiento) = 94.
    expect(by[M4.id]).toMatchObject({ invoiceId: I2.id, score: 94, confidence: "alta" });
    expect(p).toHaveLength(4);
  });

  it("cada propuesta lleva motivos legibles, en el orden en que suman", () => {
    const p = proposeMatches([M1, M4], [I1, I2]);
    expect(p.find((x) => x.movementId === M1.id)!.reasons.map(nb)).toEqual([
      "Importe exacto: 1.210,00 €",
      "El concepto incluye el número de factura F-2026-0012",
      "El concepto incluye el nombre «Reformas Lopez SL»",
      "Fecha valor igual al vencimiento (03/11/2026)",
    ]);
    expect(p.find((x) => x.movementId === M4.id)!.reasons.map(nb)).toContain("Fecha valor 5 días antes del vencimiento (25/11/2026)");
    const p3 = proposeMatches([M3], [I3])[0];
    expect(p3.reasons.map(nb)).toContain("El concepto incluye el NIF B12345674");
  });

  it("el importe debe ser exacto y el sentido, el correcto: un cobro solo casa con emitidas y un pago solo con recibidas", () => {
    expect(proposeMatches([mov(1, "2026-11-03", 121_001, "F-2026-0012")], [I1])).toEqual([]);
    expect(proposeMatches([mov(1, "2026-11-03", -121_000, "F-2026-0012")], [I1])).toEqual([]); // cargo contra emitida
    expect(proposeMatches([mov(1, "2026-11-12", 36_300, "G-77")], [I3])).toEqual([]); // abono contra recibida
  });

  it("sin concepto ni fecha cercana, el importe solo llega a 40: propuesta de confianza baja (y -15 si es anterior a la emisión, se descarta)", () => {
    const a = inv(7, { totalCents: 5_000, issueDate: "2026-06-01", dueDate: "2026-06-30" });
    const far = proposeMatches([mov(1, "2026-09-15", 5_000, "INGRESO")], [a]);
    expect(far).toHaveLength(1);
    expect(far[0]).toMatchObject({ score: 40, confidence: "baja" });
    // Movimiento 40 días antes de la emisión: 40 − 15 = 25 < 40, ni se propone.
    const early = inv(8, { totalCents: 5_000, issueDate: "2026-12-01", dueDate: "2026-12-30" });
    expect(proposeMatches([mov(2, "2026-10-20", 5_000, "INGRESO")], [early])).toEqual([]);
  });

  it("un número corto o contenido en otro más largo no cuenta (F-123 no es F-1234)", () => {
    const a = inv(9, { number: "F-123", totalCents: 7_000, dueDate: "2026-11-30" });
    const p = proposeMatches([mov(1, "2026-11-30", 7_000, "PAGO FACTURA F-1234")], [a]);
    expect(p[0].score).toBe(50); // 40 + 10 de fecha, sin número
    const exact = proposeMatches([mov(1, "2026-11-30", 7_000, "PAGO FACTURA F-123.")], [a]);
    expect(exact[0].score).toBe(85); // 40 + 35 + 10
  });

  it("solo la parte numérica del número (≥ 4 cifras) vale 20", () => {
    const a = inv(9, { number: "A-0456", totalCents: 7_000, dueDate: "2026-11-30" });
    const p = proposeMatches([mov(1, "2026-11-30", 7_000, "FRA 0456 GRACIAS")], [a]);
    expect(p[0].score).toBe(70); // 40 + 20 + 10
    expect(p[0].reasons.join(" ")).toContain("parte numérica");
  });

  it("la serie y el número juntos también se reconocen", () => {
    const a = inv(9, { series: "A", number: "0456", totalCents: 7_000, dueDate: "2026-11-30" });
    const p = proposeMatches([mov(1, "2026-11-30", 7_000, "PAGO A0456")], [a]);
    expect(p[0].score).toBe(85);
  });

  it("nombre parcial (la mitad o más de varias palabras) vale 6; una sola palabra sin acierto, nada", () => {
    const a = inv(9, { totalCents: 9_900, dueDate: "2026-11-30", counterpartyName: "Construcciones Garcia Hermanos" });
    // 2 de 3 palabras (construcciones, garcia): 40 + 6 + 10.
    expect(proposeMatches([mov(1, "2026-11-30", 9_900, "CONSTRUCCIONES GARCIA")], [a])[0].score).toBe(56);
    // 1 de 3: no llega a la mitad.
    expect(proposeMatches([mov(1, "2026-11-30", 9_900, "GARCIA")], [a])[0].score).toBe(50);
  });

  it("un nombre truncado por el banco (≥ 5 letras que empiezan igual) cuenta", () => {
    const a = inv(9, { totalCents: 9_900, dueDate: "2026-11-30", counterpartyName: "Reformas Lopez" });
    expect(proposeMatches([mov(1, "2026-11-30", 9_900, "TRANSF REFORM LOPEZ")], [a])[0].score).toBe(62); // 40 + 12 + 10
  });

  it("cercanía de fecha: ≤3 días 10, ≤10 días 7, ≤30 días 4, más lejos 0", () => {
    const base = { totalCents: 1_000, dueDate: "2026-11-15" };
    const score = (date: string) => proposeMatches([mov(1, date, 1_000, "X")], [inv(1, base)])[0].score;
    expect(score("2026-11-18")).toBe(50);
    expect(score("2026-11-12")).toBe(50);
    expect(score("2026-11-25")).toBe(47);
    expect(score("2026-11-05")).toBe(47);
    expect(score("2026-12-15")).toBe(44);
    expect(score("2026-12-20")).toBe(40);
  });

  it("dos movimientos para una factura: la mejor puntuación se la queda y el otro no recibe propuesta", () => {
    const a = inv(1, { number: "F-900", totalCents: 4_000, dueDate: "2026-11-20", counterpartyName: "Cliente Uno" });
    const good = mov(1, "2026-11-20", 4_000, "CLIENTE UNO FRA F-900");
    const poor = mov(2, "2026-11-25", 4_000, "INGRESO");
    const p = proposeMatches([poor, good], [a]);
    expect(p).toHaveLength(1);
    expect(p[0].movementId).toBe(good.id);
    expect(p[0].ambiguous).toBe(false); // 40+35+12+10 = 97 frente a 47 del otro (5 días tras el vencimiento: 40 + 7)
  });

  it("ambigüedad: dos facturas del mismo importe a 5 puntos o menos; nunca de confianza alta, con alternativas", () => {
    const a = inv(1, { number: "A-1", totalCents: 10_000, dueDate: "2026-12-01", counterpartyName: "Cliente Uno SL" });
    const b = inv(2, { number: "B-1", totalCents: 10_000, dueDate: "2026-12-02", counterpartyName: "Cliente Dos SL" });
    const p = proposeMatches([mov(1, "2026-12-01", 10_000, "TRANSFERENCIA CLIENTE UNO")], [a, b]);
    // A: 40 + 12 (cliente, uno) + 10 = 62; B: 40 + 6 (solo «cliente» de «cliente dos») + 10 (1 día del vencimiento) = 56: diferencia 6, no es ambigua.
    expect(p[0]).toMatchObject({ invoiceId: a.id, score: 62, confidence: "media", ambiguous: false });
    expect(p[0].alternatives).toEqual([{ invoiceId: b.id, score: 56 }]);
    const q = proposeMatches([mov(1, "2026-12-01", 10_000, "INGRESO")], [a, b]);
    // A: 40 + 10 = 50; B: 40 + 10 = 50 → ambigua.
    expect(q[0]).toMatchObject({ score: 50, ambiguous: true, confidence: "baja" });
    expect(q[0].reasons.at(-1)).toMatch(/otra opción/);
    expect(q[0].alternatives).toHaveLength(1);
  });

  it("una propuesta de puntuación alta que es ambigua baja a media y desempata de forma estable", () => {
    // Dos clientes distintos con el mismo número de factura y el mismo importe: 40 + 35 + 10 = 85 cada una.
    const a = inv(1, { number: "F-555", totalCents: 10_000, dueDate: "2026-12-01", issueDate: "2026-11-01" });
    const b = inv(2, { number: "F-555", totalCents: 10_000, dueDate: "2026-12-01", issueDate: "2026-11-02" });
    const m = mov(1, "2026-12-01", 10_000, "PAGO F-555");
    for (const invoices of [[a, b], [b, a]]) {
      const p = proposeMatches([m], invoices);
      expect(p).toHaveLength(1);
      expect(p[0]).toMatchObject({ invoiceId: a.id, score: 85, ambiguous: true, confidence: "media" }); // gana la de emisión más antigua
      expect(p[0].alternatives).toEqual([{ invoiceId: b.id, score: 85 }]);
    }
  });

  it("es determinista: el orden de entrada no cambia el resultado", () => {
    const ms = [M1, M2, M3, M4];
    const is = [I1, I2, I3, I4];
    const a = proposeMatches(ms, is);
    const b = proposeMatches([...ms].reverse(), [...is].reverse());
    expect(b).toEqual(a);
    expect(proposeMatches(ms, is)).toEqual(a);
    expect(a.map((p) => p.movementId)).toEqual([M1.id, M2.id, M3.id, M4.id]); // por fecha valor
  });

  it("facturas con importe cero o no entero se ignoran", () => {
    expect(proposeMatches([mov(1, "2026-11-03", 100, "X")], [inv(1, { totalCents: 0 }), inv(2, { totalCents: 1.5 })])).toEqual([]);
  });

  it("una rectificativa (total negativo) casa con el movimiento del signo contrario", () => {
    // Rectificativa emitida de −50,00 €: lo que falta es devolver dinero, así que el movimiento esperado es un cargo de 50,00 €.
    const r = inv(1, { totalCents: -5_000, dueDate: "2026-11-03" });
    expect(proposeMatches([mov(1, "2026-11-03", -5_000, "DEVOLUCION")], [r])[0].score).toBe(50);
    expect(proposeMatches([mov(1, "2026-11-03", 5_000, "DEVOLUCION")], [r])).toEqual([]);
  });
});

describe("límites de coste", () => {
  const SAME = { totalCents: 12_100, dueDate: "2026-11-03", counterpartyName: "Cliente Ejemplo SL", counterpartyTaxId: "B12345674" };
  const bulkInvoices = (n: number, amount = 12_100) => Array.from({ length: n }, (_, i) => inv(i + 1, { ...SAME, totalCents: amount, number: `F-${i + 1}` }));
  const bulkMovements = (n: number, amount = 12_100) => Array.from({ length: n }, (_, i) => mov(i + 1, "2026-11-03", amount, "TRANSFERENCIA CLIENTE EJEMPLO SL"));

  it("el peor caso (600 movimientos × 5.000 facturas del mismo importe) acaba en menos de 1 s y no puntúa nada", () => {
    const invoices = bulkInvoices(5_000);
    const movements = bulkMovements(600);
    const t0 = performance.now();
    const r = proposeMatchesDetailed(movements, invoices);
    const ms = performance.now() - t0;
    expect(ms).toBeLessThan(1_000);
    expect(r.proposals).toEqual([]);
    expect(r.skippedTooMany).toHaveLength(600);
    expect(r.skippedBudget).toEqual([]);
  });

  it("con exactamente el tope de candidatos por importe sí se puntúa; con uno más, no", () => {
    expect(MAX_CANDIDATES_PER_AMOUNT).toBe(20);
    const at = proposeMatchesDetailed(bulkMovements(1), bulkInvoices(MAX_CANDIDATES_PER_AMOUNT));
    expect(at.skippedTooMany).toEqual([]);
    expect(at.proposals).toHaveLength(1);
    const over = proposeMatchesDetailed(bulkMovements(1), bulkInvoices(MAX_CANDIDATES_PER_AMOUNT + 1));
    expect(over.skippedTooMany).toEqual([mov(1, "2026-11-03", 12_100, "").id]);
    expect(over.proposals).toEqual([]);
    // El tope es por importe: otros importes del mismo extracto siguen emparejándose.
    const mixed = proposeMatchesDetailed([mov(1, "2026-11-03", 12_100, "X"), mov(2, "2026-11-03", 5_000, "FRA F-9")], [...bulkInvoices(30), inv(900, { number: "F-9", totalCents: 5_000 })]);
    expect(mixed.proposals.map((p) => p.movementId)).toEqual([mov(2, "", 0, "").id]);
    expect(mixed.skippedTooMany).toEqual([mov(1, "", 0, "").id]);
  });

  it("tope total de parejas puntuadas: lo que sobra se avisa, de forma determinista y sin depender del orden de entrada", () => {
    // Un importe distinto por movimiento, cada uno con 20 candidatas: 1.100 × 20 = 22.000 parejas > tope.
    const n = Math.floor(MAX_SCORED_PAIRS / MAX_CANDIDATES_PER_AMOUNT) + 100;
    const invoices: MatchInvoice[] = [];
    for (let a = 0; a < n; a++) for (let k = 0; k < MAX_CANDIDATES_PER_AMOUNT; k++) invoices.push(inv(a * 100 + k + 1, { ...SAME, totalCents: 1_000 + a, number: `F-${a}-${k}` }));
    const movements = Array.from({ length: n }, (_, a) => mov(a + 1, `2026-11-${String(1 + (a % 28)).padStart(2, "0")}`, 1_000 + a, "TRANSFERENCIA CLIENTE EJEMPLO SL"));
    const t0 = performance.now();
    const r = proposeMatchesDetailed(movements, invoices);
    expect(performance.now() - t0).toBeLessThan(1_000);
    expect(r.skippedBudget).toHaveLength(100);
    expect(r.skippedTooMany).toEqual([]);
    expect(r.proposals.length + r.skippedBudget.length).toBe(n);
    const rev = proposeMatchesDetailed([...movements].reverse(), [...invoices].reverse());
    expect(rev.skippedBudget).toEqual(r.skippedBudget);
    expect(rev.proposals.map((p) => p.movementId)).toEqual(r.proposals.map((p) => p.movementId));
  });

  it("proposeMatches devuelve solo las propuestas (misma lista que proposeMatchesDetailed)", () => {
    expect(proposeMatches([M1, M2, M3, M4], [I1, I2, I3, I4])).toEqual(proposeMatchesDetailed([M1, M2, M3, M4], [I1, I2, I3, I4]).proposals);
  });
});

describe("facturas recurrentes del mismo cliente", () => {
  // Iguala mensual de 121 €: la de octubre vence el 03/11 y la de noviembre el 03/12; el cliente paga la de octubre tarde, el 01/12.
  const base = { totalCents: 12_100, counterpartyName: "Estudio Marina SL", counterpartyTaxId: "B12345674" };
  const oct = inv(1, { ...base, number: "2026-0010", issueDate: "2026-10-01", dueDate: "2026-11-03" });
  const nov = inv(2, { ...base, number: "2026-0011", issueDate: "2026-11-01", dueDate: "2026-12-03" });
  const pago = mov(1, "2026-12-01", 12_100, "TRANSFERENCIA DE ESTUDIO MARINA SL B12345674 IGUALA");

  it("si dos facturas del mismo cliente solo se distinguen por la fecha, la propuesta es ambigua aunque la diferencia supere 5 puntos", () => {
    for (const invoices of [[oct, nov], [nov, oct]]) {
      const [p] = proposeMatches([pago], invoices);
      // nov: 40 + 20 (NIF) + 12 (nombre) + 10 (2 días del vencimiento) = 82; oct: 40 + 20 + 12 + 4 (28 días) = 76.
      expect(p).toMatchObject({ invoiceId: nov.id, score: 82, ambiguous: true });
      expect(p.confidence).not.toBe("alta");
      expect(p.alternatives).toEqual([{ invoiceId: oct.id, score: 76 }]);
      expect(p.reasons.at(-1)).toMatch(/mismo cliente/);
    }
  });

  it("si el concepto trae el número de una de ellas, deja de ser ambigua", () => {
    const [p] = proposeMatches([{ ...pago, concept: `${pago.concept} FRA 2026-0010` }], [oct, nov]);
    expect(p).toMatchObject({ invoiceId: oct.id, ambiguous: false });
  });

  it("con clientes distintos, una diferencia de fecha de más de 5 puntos no es ambigua", () => {
    const other = inv(3, { ...base, counterpartyName: "Otro Cliente Distinto SL", counterpartyTaxId: "A58818501", number: "2026-0011", issueDate: "2026-11-01", dueDate: "2026-12-03" });
    const [p] = proposeMatches([pago], [oct, other]);
    expect(p).toMatchObject({ invoiceId: oct.id, ambiguous: false });
  });
});
