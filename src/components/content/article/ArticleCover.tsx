import type { BlogCategoryId } from "@/content/blog";

/**
 * Portada del blog: ilustración SVG generada con la paleta de la marca (sin fotos de stock ni servicios externos).
 * Es decorativa (el titular ya dice de qué va la entrada), de proporción fija y en línea: no hay petición de red ni
 * desplazamiento de diseño. Cada categoría tiene su motivo; la posición de lo resaltado varía según el «slug».
 */
const W = 1200;
const H = 460;

function seed(slug: string): number {
  let h = 7;
  for (const c of slug) h = (h * 31 + c.charCodeAt(0)) % 9973;
  return h;
}

const C = {
  fondo: "var(--color-marino)",
  fondo2: "var(--color-marino-2)",
  linea: "var(--color-marino-linea)",
  cuadra: "var(--color-cuadra)",
  claro: "#8fd0bd",
  hacienda: "var(--color-hacienda)",
  haciendaClaro: "#e4bd6a",
  ss: "var(--color-ss)",
  papel: "var(--color-papel)",
} as const;

function Motivo({ category, n }: { category: BlogCategoryId; n: number }) {
  if (category === "cierre") {
    // Un mes de calendario: la última semana resaltada y el día 31 en dorado.
    const cols = 7;
    const rows = 5;
    const cell = 62;
    const gap = 12;
    const x0 = 640;
    const y0 = 60;
    return (
      <g>
        <rect x={x0 - 28} y={y0 - 28} width={cols * (cell + gap) + 44} height={rows * (cell + gap) + 44} rx={22} fill={C.fondo2} stroke={C.linea} strokeWidth={2} />
        {Array.from({ length: cols * rows }, (_, i) => {
          const col = i % cols;
          const row = Math.floor(i / cols);
          const last = i === cols * rows - 1 - (n % 3);
          const week = row === rows - 1;
          return <rect key={i} x={x0 + col * (cell + gap)} y={y0 + row * (cell + gap)} width={cell} height={cell} rx={12} fill={last ? C.hacienda : week ? C.cuadra : "none"} stroke={last || week ? "none" : C.linea} strokeWidth={2} />;
        })}
        <path d={`M${x0 + 6} ${y0 + rows * (cell + gap) + 30}h${cols * (cell + gap) - gap - 12}`} stroke={C.claro} strokeWidth={4} strokeLinecap="round" opacity={0.7} />
      </g>
    );
  }
  if (category === "plazos") {
    // Línea de tiempo con hitos; el hito cercano al final lleva el plazo.
    const marks = [0, 1, 2, 3, 4, 5];
    const hot = 3 + (n % 3);
    return (
      <g>
        <path d="M620 250H1130" stroke={C.linea} strokeWidth={6} strokeLinecap="round" />
        <path d="M620 250H940" stroke={C.cuadra} strokeWidth={6} strokeLinecap="round" />
        {marks.map((m) => {
          const x = 640 + m * 96;
          const on = m === hot - 3 + 2;
          return (
            <g key={m}>
              <circle cx={x} cy={250} r={on ? 20 : 12} fill={on ? C.hacienda : m < 3 ? C.cuadra : C.fondo} stroke={on ? C.haciendaClaro : m < 3 ? C.claro : C.linea} strokeWidth={4} />
              <rect x={x - 26} y={m % 2 === 0 ? 120 : 308} width={52} height={64} rx={10} fill={C.fondo2} stroke={C.linea} strokeWidth={2} />
              <rect x={x - 14} y={m % 2 === 0 ? 136 : 324} width={28} height={8} rx={4} fill={on ? C.haciendaClaro : C.claro} opacity={0.85} />
              <rect x={x - 14} y={m % 2 === 0 ? 154 : 342} width={20} height={8} rx={4} fill={C.linea} />
            </g>
          );
        })}
      </g>
    );
  }
  if (category === "cotizacion") {
    // Tramos de cotización: barras escalonadas que suben.
    const bars = 8;
    return (
      <g>
        {Array.from({ length: bars }, (_, i) => {
          const h = 70 + i * 36;
          const on = i === 3 + (n % 3);
          return <rect key={i} x={640 + i * 68} y={400 - h} width={52} height={h} rx={10} fill={on ? C.hacienda : i < 5 ? C.cuadra : C.ss} opacity={on ? 1 : 0.92} />;
        })}
        <path d="M624 412H1190" stroke={C.claro} strokeWidth={4} strokeLinecap="round" opacity={0.7} />
        <path d="M640 130H760M640 160H720" stroke={C.linea} strokeWidth={8} strokeLinecap="round" />
      </g>
    );
  }
  // facturación: tres hojas apiladas con líneas y un total.
  return (
    <g>
      {[0, 1, 2].map((i) => (
        <g key={i} transform={`translate(${700 + i * 54} ${70 + i * 28}) rotate(${(i - 1) * 3})`}>
          <rect width={300} height={330} rx={18} fill={i === 2 ? C.papel : C.fondo2} stroke={i === 2 ? "none" : C.linea} strokeWidth={2} />
          {i === 2 && (
            <g>
              <rect x={28} y={34} width={120} height={14} rx={7} fill={C.cuadra} />
              <rect x={28} y={72} width={220} height={9} rx={4.5} fill="#c9d1cd" />
              <rect x={28} y={98} width={190} height={9} rx={4.5} fill="#c9d1cd" />
              <rect x={28} y={124} width={205} height={9} rx={4.5} fill="#c9d1cd" />
              <rect x={28} y={176} width={244} height={2} fill="#c9d1cd" />
              <rect x={28} y={204} width={110} height={12} rx={6} fill="#c9d1cd" />
              <rect x={170} y={204} width={102} height={12} rx={6} fill="#c9d1cd" />
              <rect x={28} y={246} width={244} height={44} rx={10} fill={n % 2 ? C.hacienda : C.cuadra} />
              <rect x={44} y={262} width={90} height={12} rx={6} fill="#fff" opacity={0.9} />
            </g>
          )}
        </g>
      ))}
    </g>
  );
}

export function ArticleCover({ category, slug, className = "" }: { category: BlogCategoryId; slug: string; className?: string }) {
  const n = seed(slug);
  const parts = [
    { w: 52, c: C.cuadra },
    { w: 8, c: "#9aa59f" },
    { w: 10, c: C.ss },
    { w: 12, c: C.hacienda },
    { w: 18, c: C.haciendaClaro },
  ];
  let x = 0;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false" className={`block aspect-[1200/460] w-full ${className}`}>
      <rect width={W} height={H} fill={C.fondo} />
      <g opacity={0.5}>
        {Array.from({ length: 13 }, (_, i) => (
          <path key={i} d={`M${i * 100} 0V${H}`} stroke={C.linea} strokeWidth={1} opacity={0.35} />
        ))}
        {Array.from({ length: 5 }, (_, i) => (
          <path key={i} d={`M0 ${i * 100}H${W}`} stroke={C.linea} strokeWidth={1} opacity={0.35} />
        ))}
      </g>
      {/* Símbolo de la marca, grande y tenue, a la izquierda. */}
      <g transform="translate(70 70) scale(1.5)" opacity={0.95}>
        <polygon fill="#16294f" stroke="#2a3d66" strokeWidth={1.5} points="95,0 244,0 212.2,56 119.2,56 59,162 3,162" />
        <polygon fill={C.cuadra} points="121.7,78 197.7,78 175,118 99,118" />
        <polygon fill={C.cuadra} points="88.8,136 143.8,136 119.9,178 64.9,178" />
      </g>
      <Motivo category={category} n={n} />
      <g transform={`translate(0 ${H - 22})`}>
        {parts.map((p, i) => {
          const w = (W * p.w) / 100;
          const el = <rect key={i} x={x} width={w} height={22} fill={p.c} />;
          x += w;
          return el;
        })}
      </g>
    </svg>
  );
}
