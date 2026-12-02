import { PARAMS_2026 } from "./2026";
import type { TaxParameters } from "./types";

/**
 * Parámetros 2027: PROVISIONALES. Se parte de los de 2026 y no se inventa ningún valor nuevo.
 *
 * Decisión (02/12/2026): el 01/01/2027 la aplicación no puede romperse ni dejar de calcular el 1T de 2027, y casi todas las reglas
 * que usan los modelos 303, 130, 111, 115, 390, 347, 190 y 180 no cambian por año (tipos de IVA, 20 % del 130, retenciones del
 * 15 %, 7 % y 19 %, umbral de 3.005,06 € del 347 fijado en el RGAT). Lo que sí depende del año y NO está aprobado se queda como en 2026
 * y el resultado lo advierte («provisional»): cuota de autónomos, SMI y MEI. Escalas del IRPF: sin cambios publicados.
 *
 * Diferencias deliberadas con 2026:
 *  - Gastos de difícil justificación: la DA 67.ª de la Ley del IRPF (10 % y 3.000 €) es solo para 2026; en 2027 vuelven los valores base de 2025 (5 % y 2.000 €).
 *  - La Palma: la DA 57.ª se aplica por un real decreto-ley de cada año; no hay ninguno para 2027, así que no se aplica ninguna reducción.
 *
 * Contrastado el 02/12/2026: la Orden de cotización de 2027 y el SMI de 2027 no figuran como aprobados en el BOE; el calendario laboral
 * de 2027 sí (Resolución de 8 de octubre de 2026, BOE-A-2026-21254; no cambia ningún plazo de los modelos de esta fase).
 */
export const PARAMS_2027: TaxParameters = {
  ...PARAMS_2026,
  year: 2027,
  version: "2027.0.0-provisional",
  status: "provisional",
  updatedAt: "2026-12-02",
  notes: [
    "PARÁMETROS DE 2027 PENDIENTES DE PUBLICACIÓN: se usan los de 2026 como estimación provisional.",
    "RETA 2027: la orden de cotización de 2027 no está publicada; se mantienen los tramos y las bases de 2026 (Orden PJC/297/2026). El MEI sube al 1,0 % en 2027 según el calendario del RDL 2/2023 (fuentes secundarias; texto de la disposición no contrastado en el BOE): NO aplicado, se mantiene el 0,9 % de 2026.",
    "SMI 2027: no aprobado; se mantiene el de 2026 (1.221 €/mes en 14 pagas, RD 126/2026).",
    "Escalas del IRPF y escalas autonómicas 2027: sin modificación publicada; se mantienen las de 2026.",
    "Gastos de difícil justificación 2027: 5 % con límite de 2.000 € (la DA 67.ª LIRPF de 10 % y 3.000 € solo rige en 2026).",
    "Impuesto sobre Sociedades 2027: NO provisional, fijado por la ley (art. 29.1 de la LIS: microempresas 17 %/20 %; DT 44.ª.3: entidades de reducida dimensión 22 %).",
    "La Palma 2027: sin real decreto-ley del ejercicio, no se aplica ninguna reducción.",
    "Tarifa plana 2027: sin Ley de Presupuestos que la fije; se mantienen 80 €/mes (pendiente de confirmar).",
  ],
  // Impuesto sobre Sociedades: SÍ está fijado para 2027 (BOE, texto consolidado de la Ley 27/2014, consultado el 02/12/2026):
  //  - Microempresas (INCN anterior < 1 M€): 17 % hasta 50.000 € y 20 % el resto, escala permanente del art. 29.1 (la DT 44.ª
  //    solo da una escala distinta para los periodos que se inician en 2025 y 2026).
  //  - Entidades de reducida dimensión (art. 101): 22 % en los periodos que se inicien en 2027 (DT 44.ª, apartado 3, añadida por la
  //    disposición final 8.8 de la Ley 7/2024, BOE-A-2024-26694).
  //  - General 25 % y nueva creación 15 %: art. 29.1, sin cambios.
  corporate: {
    ...PARAMS_2026.corporate,
    micro: { firstTranche: 50000, firstRate: 17, restRate: 20 },
    smallCompany: 22,
  },
  irpf: {
    ...PARAMS_2026.irpf,
    edsHardToJustifyRate: 5,
    edsHardToJustifyCap: 2000,
  },
  // Sin reducción: el primer trimestre «que alcanza» la reducción no existe y la fecha de entrada en vigor queda fuera del ejercicio.
  laPalma: { fromQuarter: 5, entryInForce: "2099-12-31" },
};
