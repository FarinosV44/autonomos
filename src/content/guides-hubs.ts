/**
 * Pilares de contenido «Gastos deducibles de autónomos» y «Qué impuestos paga un autónomo»
 * (SEO-STRATEGY §3.3, clusters 1 y 2). Cada afirmación cita el artículo que la sustenta y se
 * contrastó con el BOE y la AEAT el 30/11/2026. Las cifras de uso general salen de los
 * parámetros del motor fiscal; las que no están en el motor (dietas, límites de seguro) llevan
 * su fuente al lado. Sin autores inventados: firma la organización.
 */
import { getParams } from "@cuadra/tax-engine";
import type { GuideDef } from "./guides";
import { MIXED_USE_VAT, MIXED_USE_VAT_SHORT } from "./vat-mixed-use";

const P = getParams(2026);
const WH = P.irpf.professionalWithholdingRate;
const WH_NEW = P.irpf.professionalWithholdingNewRate;
const M130 = P.modelo130.rate;
const RENT = P.retenciones.rentalRate;
const IVA = P.iva;
const T347 = P.modelo347.threshold;
const RETA_RATE = P.reta.totalRate;
const MAX_BASE = Math.max(...P.reta.brackets.map((b) => b.baseMax));
const HARD_RATE = P.irpf.edsHardToJustifyRate;
const HARD_CAP = P.irpf.edsHardToJustifyCap;
/** Porcentaje y tope de difícil justificación sin la disposición adicional 67.ª (art. 30.2.ª del Reglamento: 5 % y 2.000 €). */
const HARD_BASE = getParams(2025).irpf;
const HARD_BASE_RATE = HARD_BASE.edsHardToJustifyRate;
const HARD_BASE_CAP = HARD_BASE.edsHardToJustifyCap;
/** La disposición adicional 67.ª solo aplica mientras el motor use un porcentaje distinto del base. */
const DA67_ACTIVE = HARD_RATE !== HARD_BASE_RATE || HARD_CAP !== HARD_BASE_CAP;
/** Libertad de amortización de elementos nuevos de poco valor, art. 12.3.e de la Ley del IS. */
const LIBERTAD = { unit: 300, year: 25000 };

/** Número en formato español con separador de miles siempre (3.005,06; 5.101,20). */
function n(v: number): string {
  return new Intl.NumberFormat(`es-ES`, { useGrouping: `always`, minimumFractionDigits: Number.isInteger(v) ? 0 : 2, maximumFractionDigits: 2 }).format(v);
}

/** Dietas y asignaciones de manutención, art. 9.A.3.a) del Reglamento del IRPF (consulta BOE 30/11/2026). */
const DIETA = { sinPernoctaEs: 26.67, sinPernoctaExt: 48.08, conPernoctaEs: 53.34, conPernoctaExt: 91.35 };
/** Prima de seguro de enfermedad del propio autónomo, art. 30.2.5.ª a) de la Ley del IRPF. */
const SEGURO_SALUD = 500;
const SEGURO_SALUD_DISC = 1500;
/** Tabla de amortización simplificada, grupo 5: equipos informáticos (Orden de 27/03/1998 y AEAT). */
const ORDENADOR = { coef: 26, years: 10 };

const SRC = {
  LIRPF: { title: `Ley 35/2006, del IRPF (arts. 27 a 30, 79, 96, 99 y 101, y disposición adicional 67.ª)`, url: `https://www.boe.es/eli/es/l/2006/11/28/35/con` },
  RIRPF: { title: `Real Decreto 439/2007, Reglamento del IRPF (arts. 9, 22, 28 a 30, 68, 76, 80 a 86, 95, 100, 108 a 110)`, url: `https://www.boe.es/eli/es/rd/2007/03/30/439/con` },
  LIVA: { title: `Ley 37/1992, del IVA (arts. 3, 20, 90 a 99, 129 y 154)`, url: `https://www.boe.es/eli/es/l/1992/12/28/37/con` },
  RIVA: { title: `Real Decreto 1624/1992, Reglamento del IVA (arts. 62 y 71)`, url: `https://www.boe.es/eli/es/rd/1992/12/29/1624/con` },
  LIS: { title: `Ley 27/2014, del Impuesto sobre Sociedades (arts. 12.3, 15 y 103: libertad de amortización, gastos no deducibles y amortización acelerada)`, url: `https://www.boe.es/eli/es/l/2014/11/27/27/con` },
  RDL43: { title: `Real Decreto-ley 43/2026, de 24 de noviembre (medidas tributarias para autónomos)`, url: `https://www.boe.es/eli/es/rdl/2026/11/24/43` },
  ORDEN_COT: { title: `Orden PJC/297/2026, de cotización a la Seguridad Social para 2026`, url: `https://www.boe.es/eli/es/o/2026/03/30/pjc297` },
  TABLA: { title: `Orden de 27 de marzo de 1998, tabla de amortización simplificada del IRPF`, url: `https://www.boe.es/buscar/act.php?id=BOE-A-1998-7200` },
  AEAT_TITULAR: { title: `Agencia Tributaria: manual de Renta 2025, gastos del titular de la actividad (cuota del RETA y manutención)`, url: `https://sede.agenciatributaria.gob.es/Sede/ayuda/manuales-videos-folletos/manuales-practicos/irpf-2025/c07-rendimientos-actividades-economicas-estimacion-directa/fase-1-determinacion-rendimiento-neto/gastos-fiscalmente-deducibles/gastos-titular-actividad.html` },
  AEAT_TABLA: { title: `Agencia Tributaria: tabla de amortización simplificada`, url: `https://sede.agenciatributaria.gob.es/Sede/ayuda/manuales-videos-folletos/manuales-practicos/folleto-actividades-economicas/3-impuesto-sobre-renta-personas-fisicas/3_5-estimacion-directa-simplificada/3_5_4-tabla-amortizacion-simplificada.html` },
  RGAT: { title: `Real Decreto 1065/2007, Reglamento general de gestión e inspección tributaria (art. 33, modelo 347)`, url: `https://www.boe.es/eli/es/rd/2007/07/27/1065/con` },
  TRLRHL: { title: `Real Decreto Legislativo 2/2004, Ley Reguladora de las Haciendas Locales (art. 82, exenciones del IAE)`, url: `https://www.boe.es/eli/es/rdlg/2004/03/05/2/con` },
  FACTURA: { title: `Real Decreto 1619/2012, Reglamento de facturación`, url: `https://www.boe.es/eli/es/rd/2012/11/30/1619/con` },
};

const GASTOS: GuideDef = {
  slug: `gastos-deducibles-autonomos`,
  title: `Gastos deducibles de autónomos`,
  h1: `Gastos deducibles de autónomos: cuáles son y cómo justificarlos`,
  metaTitle: `Gastos deducibles de autónomos en 2026: lista y requisitos`,
  metaDescription: `Qué gastos puede deducirse un autónomo en el IRPF y el IVA: coche, móvil, comidas, gasolina, ordenador, suministros y cuota, con el artículo de cada caso.`,
  lead: `Un gasto es deducible para un autónomo cuando sirve a su actividad, está justificado con factura y anotado en sus libros, y la ley no lo excluye. En el IRPF el rendimiento neto se calcula con las normas del Impuesto sobre Sociedades y las reglas especiales de los arts. 28 y 30 de la Ley 35/2006; el IVA tiene las suyas (arts. 95 a 97 de la Ley 37/1992), y un mismo gasto puede ser deducible en un impuesto y no en el otro.`,
  publishedAt: `2026-11-30`,
  updatedAt: `2026-11-30`,
  consultedAt: `2026-11-30`,
  sections: [
    {
      heading: `Qué hace deducible un gasto`,
      body: [
        `En estimación directa, el rendimiento neto de tu actividad son los ingresos menos los gastos deducibles, calculados con las normas del Impuesto sobre Sociedades y las reglas especiales de los arts. 28 y 30 de la Ley del IRPF. Cada gasto deducible reduce ese rendimiento y, con él, el IRPF del año y los pagos fraccionados del [modelo 130](/modelos/modelo-130/).`,
        `Para que un gasto cuente tienen que darse tres condiciones prácticas:`,
      ],
      bullets: [
        `Estar afecto a la actividad. Solo se consideran afectos los bienes que usas para trabajar; los que sirven a la vez para necesidades privadas no se entienden afectos, salvo un uso privado accesorio y notoriamente irrelevante (art. 29 de la Ley del IRPF y art. 22 del Reglamento).`,
        `Estar justificado. Para deducir el IVA soportado necesitas la factura original con todos los requisitos legales (art. 97 de la Ley del IVA y Reglamento de facturación). Sin ella, el IVA no se deduce y el gasto es difícil de defender ante Hacienda.`,
        `Estar anotado en tus libros registro. Lo que no figura en los registros oficiales de la actividad no se considera afecto (art. 22.2 del Reglamento del IRPF y art. 95.Dos.3.º de la Ley del IVA). Los libros que te tocan están explicados en [libros contables obligatorios](/glosario/libros-contables-obligatorios/).`,
      ],
    },
    {
      heading: `Gastos deducibles en IRPF e IVA: coche, móvil, comidas y más`,
      body: [
        `Cada gasto plantea dos preguntas. La primera, si reduce tu rendimiento neto en el IRPF. La segunda, si puedes deducirte el IVA que pagaste, algo que solo ocurre en la medida en que el bien o servicio se afecte directa y exclusivamente a tu actividad (art. 95.Uno de la Ley del IVA), no esté excluido por el art. 96 y lo uses en operaciones sujetas y no exentas (art. 94.Uno.1.º.a). El IVA deducible se resta en el [modelo 303](/modelos/modelo-303/).`,
      ],
      table: {
        caption: `Cómo tratan el IRPF y el IVA los gastos más habituales (territorio común)`,
        head: [`Gasto`, `En el IRPF`, `En el IVA`],
        rows: [
          [`Coche (turismo)`, `Solo si lo usas exclusivamente para la actividad. En turismos no vale el uso privado accesorio, salvo en transporte de mercancías o viajeros, enseñanza de conductores, representantes o agentes comerciales y cesión de uso habitual y onerosa (art. 22.4 del Reglamento).`, `Se presume afecto el 50 % (art. 95.Tres.2.ª). La presunción es del 100 % en vehículos de transporte, enseñanza de conductores, agentes comerciales y vigilancia, entre otros. Hay que poder probar el uso real.`],
          [`Gasolina, peajes y reparaciones`, `Siguen al vehículo: son deducibles si el vehículo es afecto.`, `Mismo tratamiento que el vehículo (art. 95.Cuatro).`],
          [`Móvil e internet`, `Gasto de la actividad si se usan para trabajar. Con uso mixto, solo se considera afecto el uso privado accesorio y notoriamente irrelevante, como el personal en días u horas inhábiles (art. 22.2 y 22.4 del Reglamento).`, MIXED_USE_VAT_SHORT],
          [`Tus propias comidas`, `Hasta ${n(DIETA.sinPernoctaEs)} € al día sin pernoctar y ${n(DIETA.conPernoctaEs)} € pernoctando, en hostelería y con pago electrónico (art. 30.2.5.ª c de la Ley y art. 9.A.3 del Reglamento).`, `El IVA de restauración solo es deducible si el gasto lo es en el IRPF (art. 96.Uno.6.º). Alimentos y bebidas, no (art. 96.Uno.3.º), salvo los destinados a su reventa o a prestarse como servicio de forma habitual (art. 96.Dos.2.º y 3.º).`],
          [`Comidas con clientes`, `Son atenciones a clientes: deducibles hasta el 1 % del importe neto de la cifra de negocios (art. 15.e de la Ley del IS, aplicable por el art. 28 de la Ley del IRPF).`, `No deducible (art. 96.Uno.5.º).`],
          [`Ordenador`, `Se amortiza: en estimación directa simplificada, hasta un ${ORDENADOR.coef} % anual y ${ORDENADOR.years} años como máximo (tabla oficial). Si cada unidad nueva cuesta ${n(LIBERTAD.unit)} € o menos, hay libertad de amortización hasta ${n(LIBERTAD.year)} € al año (art. 12.3.e de la Ley del IS).`, `Deducible si es de uso exclusivo de la actividad (art. 95.Uno); con uso mixto, ver el móvil.`],
          [`Suministros de casa`, `El 30 % de la proporción de metros cuadrados dedicados a la actividad, si afectas parte de tu vivienda habitual (art. 30.2.5.ª b).`, MIXED_USE_VAT_SHORT],
          [`Formación`, `Deducible si está vinculada a tu actividad, justificada y registrada (art. 28).`, `La formación y el reciclaje profesional de entidades autorizadas están exentos de IVA (art. 20.Uno.9.º).`],
          [`Cuota de autónomos`, `Deducible: las cotizaciones del titular al RETA son gasto de la actividad.`, `No hay IVA que deducir.`],
          [`Seguro de salud`, `Hasta ${n(SEGURO_SALUD)} € al año por persona (${n(SEGURO_SALUD_DISC)} € con discapacidad): tú, tu cónyuge y tus hijos menores de 25 años que convivan contigo (art. 30.2.5.ª a).`, `Las operaciones de seguro están exentas (art. 20.Uno.16.º): no hay IVA que deducir.`],
        ],
      },
    },
    {
      heading: `Gastos de difícil justificación en la estimación directa simplificada`,
      body: [
        `En la modalidad simplificada, el conjunto de provisiones y gastos de difícil justificación se calcula con un porcentaje sobre el rendimiento neto: el ${HARD_BASE_RATE} % con un máximo de ${n(HARD_BASE_CAP)} € al año (art. 30.2.ª del Reglamento del IRPF; el límite legal está en el art. 30.2.4.ª de la Ley). No se aplica si optas por la reducción del art. 26.1 del Reglamento.`,
        ...(DA67_ACTIVE
          ? [
              `Para 2026, la disposición adicional 67.ª de la Ley del IRPF, añadida por el Real Decreto-ley 43/2026, de 24 de noviembre, sube ese porcentaje ${n(HARD_RATE - HARD_BASE_RATE)} puntos porcentuales, hasta el ${HARD_RATE} %, con un tope de ${n(HARD_CAP)} € al año, y lo tiene en cuenta en el pago fraccionado del cuarto trimestre. Es un real decreto-ley y, a fecha de esta guía, está pendiente de convalidación en el Congreso.`,
            ]
          : []),
        `Es una cifra a tanto alzado que fija la propia norma: no hay que justificarla con facturas. Los gastos reales de tu actividad (alquiler, suministros, material, gestoría) se justifican aparte, uno por uno.`,
      ],
    },
    {
      heading: `Dietas y manutención del propio autónomo`,
      body: [
        `Puedes deducir tus gastos de manutención si los incurres en el desarrollo de la actividad, en establecimientos de restauración y hostelería y los pagas con cualquier medio electrónico de pago (art. 30.2.5.ª c de la Ley del IRPF). El límite diario es el de las dietas de los trabajadores, fijado en el art. 9.A.3.a del Reglamento del IRPF:`,
      ],
      table: {
        caption: `Límite diario de manutención deducible`,
        head: [`Situación`, `En España`, `En el extranjero`],
        rows: [
          [`Sin pernoctar en un municipio distinto del habitual y del de residencia`, `${n(DIETA.sinPernoctaEs)} €`, `${n(DIETA.sinPernoctaExt)} €`],
          [`Pernoctando en un municipio distinto`, `${n(DIETA.conPernoctaEs)} €`, `${n(DIETA.conPernoctaExt)} €`],
        ],
        dataset: { name: `Límites diarios de manutención deducible de un autónomo`, description: `Importes diarios del art. 9.A.3.a del Reglamento del IRPF aplicables a la manutención del propio autónomo (art. 30.2.5.ª c de la Ley del IRPF), consultados en el BOE el 30 de noviembre de 2026.` },
      },
      bullets: [
        `El exceso sobre estos importes no es deducible.`,
        `La estancia en hoteles no está en esta regla: se rige por el criterio general de gasto vinculado a la actividad y justificado.`,
      ],
    },
    {
      heading: `Qué no se deduce o se deduce con límite`,
      body: [`Estos son los casos que más sorprenden:`],
      bullets: [
        `Multas y sanciones, recargos del período ejecutivo y recargo por declaración extemporánea sin requerimiento previo: no son deducibles (art. 15.c de la Ley del IS).`,
        `Donativos y liberalidades: no son deducibles (art. 15.e de la Ley del IS).`,
        `Aportaciones del propio autónomo a una mutualidad de previsión social: no son gasto de la actividad (art. 30.2.1.ª de la Ley del IRPF), aunque pueden reducir la base imponible dentro de los límites del art. 51. La excepción son los profesionales no integrados en el RETA con una mutualidad alternativa.`,
        `Joyas, alimentos, bebidas, tabaco, espectáculos y atenciones a clientes: sin IVA deducible (art. 96.Uno de la Ley del IVA), salvo los bienes y servicios destinados a su reventa o a prestarse como tales de forma habitual (art. 96.Dos).`,
        `Bienes que no figuran en tus registros o que usas a la vez para fines privados, salvo un uso privado accesorio y notoriamente irrelevante en el IRPF: no se consideran afectos (art. 22.2 del Reglamento del IRPF).`,
      ],
    },
    {
      heading: `Cómo afecta un gasto al modelo 130 y al 303`,
      body: [
        `En el [modelo 130](/modelos/modelo-130/), los gastos del trimestre reducen el rendimiento neto acumulado del año sobre el que se aplica el ${M130} % (art. 110.1.a del Reglamento del IRPF). En el [modelo 303](/modelos/modelo-303/), el IVA soportado deducible se resta del IVA que has cobrado.`,
        `Para ver cuánto cambia tu neto al sumar un gasto, introdúcelo en la [calculadora de autónomos](/calculadora-autonomos/). Y si quieres comprobar el IVA y la retención de una factura, usa la [calculadora de factura con IVA e IRPF](/calculadora-factura/). La visión de conjunto de lo que pagas está en [qué impuestos paga un autónomo](/autonomos/impuestos/).`,
      ],
    },
  ],
  faq: [
    {
      q: `¿Es deducible el coche para un autónomo?`,
      a: `Solo si está afecto a la actividad. En el IRPF, un turismo se considera afecto únicamente si lo usas de forma exclusiva para trabajar: el uso privado accesorio que se admite en otros bienes no vale para turismos, salvo en transporte de mercancías o viajeros, enseñanza de conductores, representantes o agentes comerciales y cesión de uso habitual y onerosa (art. 22.4 del Reglamento del IRPF). En el IVA se presume afecto el 50 % (art. 95.Tres.2.ª de la Ley del IVA) y hay que poder probar el uso real. Si lo compras, su coste se deduce mediante amortización: la tabla simplificada permite hasta un 16 % anual y 14 años para elementos de transporte.`,
    },
    {
      q: `¿Es deducible el móvil?`,
      a: `Sí, si lo usas para tu actividad. En el IRPF, un aparato que sirve a la vez para fines privados no se entiende afecto salvo que ese uso sea accesorio y notoriamente irrelevante, como el uso personal en días u horas inhábiles en los que se interrumpe la actividad (art. 22.2 y 22.4 del Reglamento). ${MIXED_USE_VAT} Una línea contratada solo para la actividad evita la discusión.`,
    },
    {
      q: `¿Son deducibles las comidas?`,
      a: `Depende de con quién comas. Tus propias comidas en el desarrollo de la actividad son deducibles hasta ${n(DIETA.sinPernoctaEs)} € al día en España si no pernoctas fuera (${n(DIETA.conPernoctaEs)} € si pernoctas), en un establecimiento de hostelería y pagadas con un medio electrónico (art. 30.2.5.ª c de la Ley del IRPF y art. 9.A.3 del Reglamento). Las comidas con clientes son atenciones a clientes: deducibles hasta el 1 % de tu cifra de negocios (art. 15.e de la Ley del IS) y sin IVA deducible (art. 96.Uno.5.º de la Ley del IVA). Los alimentos y bebidas comprados en una tienda no llevan IVA deducible (art. 96.Uno.3.º), salvo los que adquieras para revenderlos o prestarlos como servicio de forma habitual (art. 96.Dos.2.º y 3.º).`,
    },
    {
      q: `¿Es deducible la gasolina?`,
      a: `Sí, en la medida en que el vehículo esté afecto a la actividad. El combustible, los peajes, el aparcamiento y las reparaciones siguen el tratamiento del vehículo en el IVA (art. 95.Cuatro de la Ley del IVA); en el IRPF, los gastos de un vehículo que no está afecto no son deducibles. Guarda la factura con todos los requisitos legales: sin ella no puedes deducir el IVA (art. 97 de la Ley del IVA).`,
    },
    {
      q: `¿Es deducible el ordenador?`,
      a: `Sí, normalmente mediante amortización a lo largo de su vida útil. En la estimación directa simplificada, la tabla oficial permite amortizar los equipos informáticos hasta un ${ORDENADOR.coef} % anual, con un máximo de ${ORDENADOR.years} años (Orden de 27 de marzo de 1998), y sobre esa tabla se aplican las normas de las entidades de reducida dimensión (art. 30.1.ª del Reglamento del IRPF), entre ellas el coeficiente máximo multiplicado por 2 para elementos nuevos si se cumplen sus requisitos (art. 103 de la Ley del IS). Además, si cada unidad nueva cuesta ${n(LIBERTAD.unit)} € o menos, puedes amortizarla libremente hasta ${n(LIBERTAD.year)} € al año (art. 12.3.e de la Ley del IS); en la modalidad normal rigen las tablas del Impuesto sobre Sociedades. En el IRPF, si lo usas también para fines personales, solo sigue afecto cuando ese uso es accesorio y notoriamente irrelevante, como el uso personal en días u horas inhábiles en los que se interrumpe la actividad (art. 22.2 y 22.4 del Reglamento del IRPF). En el IVA se deduce si el equipo es de uso exclusivo de la actividad (art. 95.Uno de la Ley del IVA). ${MIXED_USE_VAT}`,
    },
    {
      q: `¿Son deducibles los suministros de casa si trabajo desde casa?`,
      a: `En parte. Si afectas una parte de tu vivienda habitual a la actividad, puedes deducir los suministros (agua, gas, electricidad, telefonía e internet) en el porcentaje que resulte de aplicar el 30 % a la proporción entre los metros cuadrados dedicados a la actividad y la superficie total, salvo que pruebes un porcentaje superior o inferior (art. 30.2.5.ª b de la Ley del IRPF). Por ejemplo, con 10 m² de una vivienda de 100 m², la proporción es del 10 % y el porcentaje deducible, el 3 % de cada factura. ${MIXED_USE_VAT}`,
    },
    {
      q: `¿Es deducible la formación?`,
      a: `Sí, si está vinculada a tu actividad, justificada y registrada: no hay una regla específica y se aplica el criterio general de gasto del art. 28 de la Ley del IRPF. Los cursos de formación y reciclaje profesional impartidos por entidades autorizadas están exentos de IVA (art. 20.Uno.9.º de la Ley del IVA), así que normalmente no habrá IVA que deducir.`,
    },
    {
      q: `¿Es deducible la cuota de autónomos?`,
      a: `Sí. Las cotizaciones del titular de la actividad al RETA son gasto deducible del rendimiento neto en estimación directa, según el manual de Renta de la Agencia Tributaria. Reducen el IRPF del año y la base del pago fraccionado del [modelo 130](/modelos/modelo-130/). Como la Seguridad Social regulariza tu cuota al año siguiente con tus ingresos reales, una diferencia a pagar es mayor gasto del ejercicio siguiente y una devolución es menor gasto (misma fuente).`,
    },
    {
      q: `¿Es deducible el seguro de salud?`,
      a: `Sí, con un límite de ${n(SEGURO_SALUD)} € al año por persona (${n(SEGURO_SALUD_DISC)} € si la persona tiene discapacidad), para ti, tu cónyuge y tus hijos menores de 25 años que convivan contigo (art. 30.2.5.ª a de la Ley del IRPF).`,
    },
    {
      q: `¿Puedo deducir un gasto sin factura?`,
      a: `No conviene. Sin la factura original con todos los requisitos no puedes deducir el IVA (art. 97 de la Ley del IVA) y el gasto es muy difícil de defender. Lo único que se cuantifica sin justificante es el porcentaje de gastos de difícil justificación de la estimación directa simplificada.`,
    },
  ],
  sources: [SRC.LIRPF, SRC.RIRPF, SRC.LIVA, SRC.LIS, SRC.FACTURA, SRC.RDL43, SRC.TABLA, SRC.AEAT_TITULAR, SRC.AEAT_TABLA],
  links: [
    { href: `/calculadora-amortizacion/`, label: `Calculadora de amortización de un bien` },
    { href: `/cierre-de-ano-autonomos/`, label: `Lista de cierre del año, marcable` },
    { href: `/blog/gastos-antes-fin-de-ano-autonomos/`, label: `Blog: gastos que puedes adelantar antes del 31 de diciembre` },
    { href: `/blog/requerimiento-hacienda-autonomo/`, label: `Blog: qué hacer si Hacienda te envía un requerimiento` },
    { href: `/autonomos/impuestos/`, label: `Qué impuestos paga un autónomo` },
    { href: `/modelos/modelo-130/`, label: `Modelo 130: pago fraccionado del IRPF` },
    { href: `/renta-autonomo/`, label: `La renta del autónomo` },
    { href: `/decisiones-autonomo-2027/`, label: `Decisiones fiscales de 2027` },
    { href: `/modelos/modelo-131/`, label: `Modelo 131: pago fraccionado en módulos` },
    { href: `/modelos/modelo-303/`, label: `Modelo 303: IVA trimestral` },
    { href: `/modelos/modelo-036/`, label: `Modelo 036: alta, modificación y baja censal` },
    { href: `/glosario/rendimiento-neto/`, label: `Rendimiento neto` },
    { href: `/glosario/estimacion-directa-simplificada/`, label: `Estimación directa simplificada` },
    { href: `/glosario/libros-contables-obligatorios/`, label: `Libros contables obligatorios` },
  ],
  related: [`calculadora-autonomos`, `calculadora-factura`, `cuota-autonomos`, `cuanto-reservar-para-hacienda`],
  serviceId: `planificacion`,
};

/** Porcentaje sin ceros sobrantes: 31,5; 28,3; 20. */
function pct(v: number): string {
  return new Intl.NumberFormat(`es-ES`, { maximumFractionDigits: 2 }).format(v);
}

const IMPUESTOS: GuideDef = {
  slug: `autonomos/impuestos`,
  parent: { href: `/autonomos/`, label: `Guías para autónomos` },
  title: `Qué impuestos paga un autónomo`,
  h1: `Qué impuestos paga un autónomo en España`,
  metaTitle: `Qué impuestos paga un autónomo en 2026: IRPF, IVA y cuota`,
  metaDescription: `Qué paga un autónomo y cuándo: IRPF (modelo 130 y renta), IVA (303 y 390), retenciones, modelos 111, 115 y 347 y cuota de la Seguridad Social.`,
  lead: `Un autónomo en estimación directa paga tres cosas principales: el IRPF (con un pago trimestral y la renta anual), el IVA que cobra a sus clientes y la cuota de la Seguridad Social. Si paga a terceros, se suman las retenciones y alguna declaración informativa. Esta guía explica cada pago, su modelo y su plazo para el territorio común.`,
  publishedAt: `2026-11-30`,
  updatedAt: `2026-11-30`,
  consultedAt: `2026-11-30`,
  sections: [
    {
      heading: `Resumen: qué se paga, con qué modelo y cuándo`,
      body: [
        `Esta tabla recoge las obligaciones habituales de un autónomo en estimación directa. Las fechas exactas de cada año, con los días inhábiles, están en el [calendario fiscal](/calendario-fiscal/).`,
      ],
      table: {
        caption: `Obligaciones fiscales habituales de un autónomo (territorio común)`,
        head: [`Obligación`, `Qué es`, `Modelo`, `Cuándo`],
        rows: [
          [`IRPF: pago fraccionado`, `El ${pct(M130)} % del rendimiento neto acumulado del año, menos retenciones y pagos anteriores (art. 110.1.a del Reglamento del IRPF)`, `130`, `Trimestral`],
          [`IRPF: pago fraccionado en módulos`, `El 4 % del rendimiento neto (3 % con una persona asalariada y 2 % sin personal; art. 110.1.b)`, `131`, `Trimestral`],
          [`IRPF: declaración anual`, `Tus rentas del año. Obligatoria si en algún momento del año estuviste de alta en el RETA (art. 96.2 de la Ley del IRPF)`, `100`, `Anual, en primavera`],
          [`IVA: autoliquidación`, `IVA repercutido menos IVA soportado deducible (art. 99 de la Ley del IVA)`, `303`, `Trimestral: primeros 20 días naturales de abril, julio y octubre y primeros 30 de enero (art. 71.4 del Reglamento del IVA)`],
          [`IVA: resumen anual`, `Resumen del año de los cuatro 303 (art. 71.7 del Reglamento del IVA)`, `390`, `Anual, en enero`],
          [`Seguridad Social: cuota de autónomos`, `El ${pct(RETA_RATE)} % de la base de cotización que eliges dentro de tu tramo (Orden PJC/297/2026)`, `Recibo mensual`, `Mensual, por domiciliación`],
          [`Retenciones que practicas`, `A trabajadores (arts. 80 a 86 del Reglamento del IRPF) y profesionales (art. 95), y el ${pct(RENT)} % del alquiler de un local (art. 100)`, `111 y 115`, `Trimestral: primeros 20 días naturales de abril, julio, octubre y enero (art. 108)`],
          [`Operaciones con terceros`, `Clientes y proveedores con los que superas ${n(T347)} € al año (art. 33 del Reglamento general de gestión e inspección tributaria)`, `347`, `Anual, en febrero`],
          [`IAE`, `Las personas físicas están exentas (art. 82.1.c del Real Decreto Legislativo 2/2004), pero el alta en el censo es obligatoria`, `036 (alta censal)`, `Al empezar la actividad`],
        ],
      },
    },
    {
      heading: `IRPF: retención en factura, pago trimestral y renta`,
      body: [
        `El IRPF se cobra en tres momentos: la retención que te descuentan tus clientes en la factura, el pago fraccionado trimestral y la declaración anual, donde se calcula el impuesto real del año y se resta lo ya pagado a cuenta (art. 79 de la Ley del IRPF).`,
        `Retención en factura. Si eres profesional (actividades de las secciones segunda y tercera del IAE), tus clientes te retienen el ${pct(WH)} % de la factura sin IVA, siempre que el cliente sea una empresa, una entidad u otro autónomo o profesional que te paga en el ejercicio de su actividad; un particular no retiene (art. 76.1 del Reglamento del IRPF). En el año de inicio de la actividad profesional y los dos siguientes el tipo es del ${pct(WH_NEW)} %, siempre que no ejercieras actividad profesional el año anterior y se lo comuniques por escrito al pagador (art. 95.1 del Reglamento del IRPF). Las actividades empresariales no llevan, en general, retención en factura. Mira el efecto en la [calculadora de factura con IVA e IRPF](/calculadora-factura/).`,
        `Pago fraccionado. En estimación directa presentas el [modelo 130](/modelos/modelo-130/) cada trimestre: el ${pct(M130)} % del rendimiento neto acumulado desde el 1 de enero, menos las retenciones soportadas y los pagos de los trimestres anteriores (art. 110.1.a y 110.3.a del Reglamento). Si eres profesional y en el año natural anterior al menos el 70 % de tus ingresos tuvo retención, no tienes que presentarlo (art. 109.2). En módulos presentas el [modelo 131](/modelos/modelo-131/) y el porcentaje es del 4 %, del 3 % con una persona asalariada y del 2 % sin personal.`,
        `Novedad para 2027: el art. 101.11.a de la Ley del IRPF, en la redacción del Real Decreto-ley 43/2026, fija el 19 % en lugar del 20 % si el importe neto de la cifra de negocios de tus actividades en estimación directa, sin contar las agrícolas, ganaderas, forestales y pesqueras, es inferior a 250.000 € en el último periodo cuyo plazo de declaración haya terminado antes de empezar el plazo del primer pago fraccionado del año; para los pagos de 2027, el de 2025. Es un real decreto-ley pendiente de convalidación y no afecta a los pagos de 2026.`,
        `Renta anual. La declaración del IRPF, el modelo 100, suma todas tus rentas del año. Si en algún momento del periodo impositivo estuviste de alta en el RETA, estás obligado a presentarla sin que valgan los límites de ingresos que eximen a otros contribuyentes (art. 96.2 de la Ley del IRPF). El resultado sale a pagar o a devolver. Cómo se calcula, con los tramos y ejemplos, está en [IRPF de autónomos](/autonomos/irpf/). Puedes estimarlo con el [simulador de IRPF](/simulador-irpf/) y anticipar cuánto apartar con [cuánto reservar para Hacienda](/cuanto-reservar-para-hacienda/).`,
      ],
    },
    {
      heading: `IVA del autónomo: qué cobras y qué ingresas`,
      body: [
        `El IVA que añades a tus facturas es dinero de Hacienda. Cada trimestre presentas el [modelo 303](/modelos/modelo-303/) e ingresas la diferencia entre el IVA que has cobrado y el IVA deducible de tus gastos (art. 99 de la Ley del IVA). Los tipos son el ${pct(IVA.general)} % general, el ${pct(IVA.reduced)} % reducido y el ${pct(IVA.superReduced)} % superreducido; con la [calculadora de IVA](/calculadora-iva/) los aplicas a cualquier importe.`,
        `El 303 se presenta aunque no hayas tenido operaciones en el trimestre, incluso sin cuotas devengadas ni deducciones (art. 71.1 del Reglamento del IVA). No están obligados quienes realizan exclusivamente operaciones exentas de los arts. 20 y 26 de la Ley (art. 71.1 del Reglamento), ni, por esas actividades, quienes solo aplican el [recargo de equivalencia](/glosario/recargo-de-equivalencia/) (art. 154.Dos de la Ley) o solo el régimen especial de la agricultura, ganadería y pesca (art. 129.Uno). Si en esos regímenes haces adquisiciones intracomunitarias o eres sujeto pasivo por inversión, las declaras en el modelo 309, no en el 303 (art. 71.8 del Reglamento). El plazo es de los primeros 20 días naturales de abril, julio y octubre y de los primeros 30 de enero para el cuarto trimestre (art. 71.4). En enero se suma el resumen anual, el [modelo 390](/modelos/modelo-390/), salvo exoneración. Quién lo presenta, cómo se rellena y los errores habituales están en la página del [modelo 303](/modelos/modelo-303/).`,
        `Si deduces más IVA del que repercutes, el saldo a favor se compensa en las declaraciones siguientes durante cuatro años o, cuando proceda, puedes optar por la devolución (art. 99.Cinco). Se explica en [saldo deudor y acreedor](/glosario/saldo-deudor-y-acreedor/).`,
        `Hay actividades exentas de IVA, como la asistencia sanitaria prestada por profesionales médicos o sanitarios o la enseñanza de centros autorizados (art. 20.Uno.3.º y 9.º). No repercuten IVA, pero tampoco pueden deducir el que soportan (art. 94.Uno.1.º.a). Otras reglas que cambian el 303 están en [recargo de equivalencia](/glosario/recargo-de-equivalencia/), [prorrata de IVA](/glosario/prorrata-de-iva/) e [inversión del sujeto pasivo](/glosario/inversion-del-sujeto-pasivo/).`,
      ],
      sisterLine: `Si vendes bienes a consumidores de otros países de la UE y superas los 10.000 € al año, o te acoges a la ventanilla única del IVA de la UE, esa parte del IVA no se trata aquí: la lleva European Commerce Compliance, el despacho especializado de nuestro grupo. Por debajo de ese importe, tu IVA tributa en España y esta guía te sirve.`,
    },
    {
      heading: `Cuota de autónomos: lo que pagas a la Seguridad Social`,
      body: [
        `La cuota a la Seguridad Social no es un impuesto, pero es el otro gran pago fijo. Desde 2023 depende de tus rendimientos netos reales: eliges una base dentro del tramo que te corresponde y pagas el ${pct(RETA_RATE)} % en 2026. Ese tipo suma el 28,3 % de contingencias comunes, el 1,3 % de contingencias profesionales, el 0,9 % del mecanismo de equidad intergeneracional, el 0,9 % de cese de actividad y el 0,1 % de formación profesional (arts. 18 y 37 de la Orden PJC/297/2026). La base máxima es de ${n(MAX_BASE)} € al mes.`,
        `La Seguridad Social regulariza la diferencia al año siguiente con los rendimientos que le comunica Hacienda; cómo elegir y cambiar la base está en [base de cotización de autónomos](/autonomos/base-de-cotizacion/). Calcula tu cuota con la [calculadora de cuota de autónomos](/cuota-autonomos/); la cuota reducida de los primeros meses está en la guía de [alta de autónomo](/alta-autonomo/) y puedes comprobar si te corresponde con el [comprobador de tarifa plana](/tarifa-plana-autonomos/). La cuota es gasto deducible, como se explica en [gastos deducibles de autónomos](/gastos-deducibles-autonomos/).`,
      ],
    },
    {
      heading: `Retenciones que practicas y declaraciones informativas`,
      body: [
        `Si pagas a trabajadores o a profesionales, o alquilas un local, eres tú quien retiene. Presentas el [modelo 111](/modelos/modelo-111/) (rendimientos del trabajo y de actividades profesionales) y el [modelo 115](/modelos/modelo-115/) (alquileres, con una retención del ${pct(RENT)} % sobre el importe sin IVA, art. 100 del Reglamento del IRPF) en los primeros 20 días naturales de abril, julio, octubre y enero (art. 108.1 del Reglamento). Para el concepto, mira [retención](/glosario/retencion/).`,
        `El modelo 347 informa de las operaciones con clientes y proveedores que superan ${n(T347)} € en el año natural (art. 33 del Reglamento general de gestión e inspección tributaria). Se presenta en febrero, y el [comprobador del modelo 347](/modelos/modelo-347/) te dice si te toca.`,
      ],
    },
    {
      heading: `IAE, módulos o directa y otros regímenes`,
      body: [
        `Las personas físicas no pagan el Impuesto sobre Actividades Económicas (art. 82.1.c del Real Decreto Legislativo 2/2004), pero sí se dan de alta en el censo con su [epígrafe del IAE](/glosario/epigrafe-iae/), como se explica en la guía de [alta de autónomo](/alta-autonomo/).`,
        `Cómo calculas tu rendimiento depende del método: la [estimación directa simplificada](/glosario/estimacion-directa-simplificada/), que es la habitual hasta 600.000 € de cifra de negocios del año anterior (art. 30.1 de la Ley del IRPF), o el [régimen de módulos](/glosario/regimen-de-modulos/) en las actividades que lo permiten. El resultado se llama [rendimiento neto](/glosario/rendimiento-neto/).`,
        `Esta guía describe el territorio común. En el País Vasco y Navarra el IRPF sigue su normativa foral; las normas del IVA son las del Estado y lo que cambia es la gestión y la recaudación, que corresponden a las haciendas forales (concierto y convenio). En Canarias, Ceuta y Melilla no se aplica el IVA (art. 3 de la Ley del IVA): rigen el IGIC en Canarias y el IPSI en Ceuta y Melilla, y no se presenta el modelo 303. Si tus beneficios crecen, compara en [autónomo o sociedad limitada](/autonomo-o-sociedad-limitada/) y mira [cómo pasar de autónomo a SL](/autonomos/pasar-a-sociedad-limitada/).`,
      ],
    },
  ],
  faq: [
    {
      q: `¿Cuántos impuestos paga un autónomo?`,
      a: `Depende de su actividad, pero lo habitual es el IRPF (con un pago trimestral y la renta anual) y el IVA (modelo 303 cada trimestre), más la cuota de la Seguridad Social, que no es un impuesto. Si tiene empleados, paga a profesionales o alquila un local, se añaden las retenciones de los modelos 111 y 115. Las personas físicas no pagan IAE.`,
    },
    {
      q: `¿La retención del autónomo es del ${pct(WH_NEW)} % o del ${pct(WH)} %?`,
      a: `Es del ${pct(WH)} % con carácter general y del ${pct(WH_NEW)} % durante el año de inicio de la actividad profesional y los dos siguientes, si no ejerciste actividad profesional el año anterior y se lo comunicas al pagador (art. 95.1 del Reglamento del IRPF).`,
    },
    {
      q: `¿Tiene que hacer la renta un autónomo?`,
      a: `Sí. Quien en algún momento del año ha estado de alta en el RETA está obligado a declarar, sin que valgan los límites de ingresos que eximen a otros contribuyentes (art. 96.2 de la Ley del IRPF).`,
    },
    {
      q: `¿Pago IVA e IRPF por lo mismo?`,
      a: `No. El IVA grava el consumo: lo repercutes a tu cliente y lo ingresas en el 303, descontando el IVA de tus gastos. El IRPF grava tu beneficio, es decir, tus ingresos menos los gastos deducibles.`,
    },
    {
      q: `¿Tengo que pagar el IAE si soy autónomo?`,
      a: `No, si eres persona física: están exentas (art. 82.1.c del Real Decreto Legislativo 2/2004). El alta en el censo con tu epígrafe sí es obligatoria.`,
    },
    {
      q: `¿Cuánto pago de cuota de autónomos en 2026?`,
      a: `Depende de tus rendimientos netos: el tipo total es del ${pct(RETA_RATE)} % sobre la base que elijas dentro de tu tramo (Orden PJC/297/2026). En la [calculadora de cuota de autónomos](/cuota-autonomos/) ves tu tramo y tu cuota mensual.`,
    },
  ],
  sources: [SRC.LIRPF, SRC.RIRPF, SRC.LIVA, SRC.RIVA, SRC.RGAT, SRC.TRLRHL, SRC.ORDEN_COT, SRC.RDL43],
  links: [
    { href: `/cierre-de-ano-autonomos/`, label: `Lista de cierre del año, marcable` },
    { href: `/autonomos/autonomo-societario/`, label: `Autónomo societario: cuota y base mínima` },
    { href: `/autonomos/pluriactividad/`, label: `Pluriactividad: autónomo y asalariado` },
    { href: `/blog/cierre-ano-fiscal-autonomos/`, label: `Blog: cierre del año fiscal para autónomos` },
    { href: `/blog/renuncia-modulos-2027/`, label: `Blog: renunciar a módulos para 2027` },
    { href: `/autonomos/irpf/`, label: `IRPF de autónomos: tramos y retención` },
    { href: `/autonomos/declaracion-trimestral/`, label: `Declaración trimestral de autónomos` },
    { href: `/autonomos/base-de-cotizacion/`, label: `Base de cotización de autónomos` },
    { href: `/gastos-deducibles-autonomos/`, label: `Gastos deducibles de autónomos` },
    { href: `/modelos/modelo-130/`, label: `Modelo 130` },
    { href: `/renta-autonomo/`, label: `La renta del autónomo` },
    { href: `/decisiones-autonomo-2027/`, label: `Decisiones fiscales de 2027` },
    { href: `/modelos/modelo-303/`, label: `Modelo 303` },
    { href: `/modelos/modelo-390/`, label: `Modelo 390` },
    { href: `/modelos/modelo-347/`, label: `Modelo 347` },
    { href: `/modelos/modelo-111/`, label: `Modelo 111` },
    { href: `/modelos/modelo-115/`, label: `Modelo 115` },
    { href: `/modelos/modelo-131/`, label: `Modelo 131` },
    { href: `/modelos/modelo-036/`, label: `Modelo 036` },
    { href: `/tarifa-plana-autonomos/`, label: `Tarifa plana de autónomos` },
    { href: `/calendario-fiscal/`, label: `Calendario fiscal` },
    { href: `/factura-electronica-obligatoria/`, label: `Factura electrónica obligatoria y VeriFactu` },
    { href: `/gestoria-autonomos/`, label: `Gestoría online para autónomos: precios` },
    { href: `/glosario/`, label: `Glosario fiscal` },
  ],
  related: [`calculadora-autonomos`, `cuota-autonomos`, `simulador-irpf`, `cuanto-reservar-para-hacienda`],
  serviceId: `trimestrales`,
};

export const HUB_GUIDES: GuideDef[] = [GASTOS, IMPUESTOS];
