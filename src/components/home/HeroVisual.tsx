import Image from "next/image";

export interface HeroDeadline {
  date: string;
  models: string;
  period: string;
}

export interface HeroExample {
  /** Descripción del perfil de ejemplo (siempre se rotula como ejemplo). */
  profile: string;
  netMonthly: string;
  quarterly130: string;
  quarterly303: string;
  engineVersion: string;
  deadlines: HeroDeadline[];
}

/**
 * Hero: fotografía editorial con dos fichas de producto. Las cifras y los plazos salen del motor fiscal
 * (src/lib/home-example.ts) y la ficha se rotula «Ejemplo». Las fichas son blancas y opacas: el texto
 * nunca va directamente sobre la foto. En móvil las fichas van debajo de la foto, sin tapar nada.
 */
export function HeroVisual({ example: e }: { example: HeroExample }) {
  const panel = "rounded-md border border-linea bg-blanco p-4 shadow-[0_1px_2px_rgba(12,28,61,0.06)]";
  const label = "text-[0.6875rem] font-semibold uppercase tracking-[0.12em] text-tinta-2";
  return (
    <div className="entrada entrada-2 relative mx-auto w-full max-w-[34rem] lg:max-w-none">
      <div className="relative aspect-[4/3.3] overflow-hidden rounded-md bg-linea-suave sm:aspect-[4/4.2] lg:aspect-[4/4.9]">
        <Image
          src="/images/trabajo-estudio.webp"
          alt="Una autónoma trabaja con su portátil en un estudio de paredes de hormigón y carpintería roja, con luz natural"
          fill
          priority
          fetchPriority="high"
          sizes="(min-width: 1024px) 520px, (min-width: 640px) 544px, 100vw"
          className="object-cover object-[60%_62%] sm:object-center"
        />
      </div>

      <section aria-label="Ejemplo de previsión fiscal con el motor fiscal" className={`${panel} mt-3 sm:absolute sm:-bottom-7 sm:-left-8 sm:mt-0 sm:w-[17.5rem]`}>
        <div className="flex items-center justify-between gap-3">
          <p className={label}>Previsión fiscal</p>
          <span className="etiqueta-estado">Ejemplo</span>
        </div>
        <p className="mt-1.5 text-sm leading-snug text-tinta-2">{e.profile}</p>
        <p className="mt-3 flex items-baseline gap-2">
          <span className="cifra text-[2rem] font-[700] leading-none tracking-[-0.03em] text-tinta">{e.netMonthly}</span>
          <span className="text-sm text-tinta-2">netos al mes</span>
        </p>
        <p className="mt-3 border-t border-linea-suave pt-2 text-xs text-tinta-2">A ingresar cada trimestre</p>
        <dl className="divide-y divide-linea-suave text-sm">
          <div className="flex items-baseline justify-between gap-3 py-1.5">
            <dt className="text-tinta-2">Modelo 130</dt>
            <dd className="cifra font-semibold">{e.quarterly130}</dd>
          </div>
          <div className="flex items-baseline justify-between gap-3 py-1.5">
            <dt className="text-tinta-2">Modelo 303</dt>
            <dd className="cifra font-semibold">{e.quarterly303}</dd>
          </div>
        </dl>
        <p className="mt-1.5 text-xs text-tinta-3">Motor fiscal {e.engineVersion}, reglas 2026.</p>
      </section>

      {e.deadlines.length > 0 && (
        <section aria-label="Próximos plazos del calendario fiscal" className={`${panel} mt-3 sm:absolute sm:right-[-1.5rem] sm:top-6 sm:mt-0 sm:w-[16.5rem]`}>
          <p className={label}>Próximos plazos · modelos</p>
          <ol className="mt-2 divide-y divide-linea-suave">
            {e.deadlines.map((d) => (
              <li key={d.date} className="flex items-baseline justify-between gap-3 py-1.5 text-sm first:pt-0 last:pb-0">
                <span>
                  <span className="cifra block font-semibold">{d.date}</span>
                  <span className="block text-xs text-tinta-2">{d.period}</span>
                </span>
                <span className="text-right text-tinta-2">{d.models}</span>
              </li>
            ))}
          </ol>
        </section>
      )}
    </div>
  );
}
