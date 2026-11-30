/**
 * Isotipo de Asesoría Fiscal Digital: cuatro cuadrantes = los cuatro trimestres fiscales. El cuadrante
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

export function Logo({ className }: { className?: string }) {
  return (
    <span className={`inline-flex items-center gap-2 ${className ?? ""}`}>
      <Isotipo size={26} quarter={currentQuarter()} />
      <span className="whitespace-nowrap text-[1.05rem] font-[750] tracking-[-0.03em] text-tinta sm:text-[1.2rem]">
        asesoría fiscal <span className="text-cuadra">digital</span>
      </span>
    </span>
  );
}

export function currentQuarter(date = new Date()): 1 | 2 | 3 | 4 {
  return (Math.floor(date.getMonth() / 3) + 1) as 1 | 2 | 3 | 4;
}
