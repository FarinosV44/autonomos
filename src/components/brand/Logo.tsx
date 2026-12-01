/**
 * Ilustración de los cuatro trimestres (no es el logotipo): cuatro cuadrantes = los cuatro trimestres fiscales. El cuadrante
 * relleno marca el trimestre en curso; el resto queda en contorno. Legible a 16 px.
 */
export function Isotipo({ size = 28, quarter = 1, className }: { size?: number; quarter?: 1 | 2 | 3 | 4; className?: string }) {
  const cells = [
    { x: 2, y: 2 },
    { x: 17, y: 2 },
    { x: 2, y: 17 },
    { x: 17, y: 17 },
  ];
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true" className={className}>
      {cells.map((c, i) => (
        <rect
          key={i}
          x={c.x}
          y={c.y}
          width={13}
          height={13}
          rx={3.5}
          fill={i + 1 === quarter ? "var(--color-cuadra)" : "none"}
          stroke="var(--color-cuadra)"
          strokeWidth={i + 1 === quarter ? 0 : 2.4}
        />
      ))}
    </svg>
  );
}

/** Símbolo de Asesoría Fiscal Digital: una «F» geométrica inclinada (azul marino y verde de marca). */
export const MARK = { viewBox: "0 0 247 180", navy: "#0c1c3d", green: "#1f6f5c", dark: "95,0 244,0 212.2,56 119.2,56 59,162 3,162", mid: "121.7,78 197.7,78 175,118 99,118", low: "88.8,136 143.8,136 119.9,178 64.9,178" } as const;

export function LogoMark({ size = 30, className }: { size?: number; className?: string }) {
  return (
    <svg width={size * (247 / 180)} height={size} viewBox={MARK.viewBox} aria-hidden="true" className={className}>
      <polygon fill={MARK.navy} points={MARK.dark} />
      <polygon fill={MARK.green} points={MARK.mid} />
      <polygon fill={MARK.green} points={MARK.low} />
    </svg>
  );
}

/** `compact`: tamaño fijo para espacios estrechos (barra lateral del área privada, 17rem), donde el tamaño grande no cabe. */
export function Logo({ className, compact = false }: { className?: string; compact?: boolean }) {
  return (
    <span className={`inline-flex items-center gap-2 ${className ?? ""}`}>
      <LogoMark size={compact ? 22 : 24} />
      <span className={`whitespace-nowrap font-[750] tracking-[-0.025em] text-[#0c1c3d] ${compact ? "text-[1.05rem]" : "text-[1.05rem] sm:text-[1.2rem]"}`}>
        Asesoría Fiscal <span className="text-cuadra">Digital</span>
      </span>
    </span>
  );
}

export function currentQuarter(date = new Date()): 1 | 2 | 3 | 4 {
  return (Math.floor(date.getMonth() / 3) + 1) as 1 | 2 | 3 | 4;
}
