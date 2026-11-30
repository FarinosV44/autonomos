import Image from "next/image";
import { Icon } from "@/components/ui/Icon";

/**
 * Composición del hero: fotografía real con dos fichas flotantes. Los datos de las fichas son del
 * motor fiscal (nunca escritos a mano) y la ficha del ejemplo dice que lo es.
 */
export function HeroVisual({ netMonthly, example, nextModel, nextDate }: { netMonthly: string; example: string; nextModel: string; nextDate: string }) {
  return (
    <div className="entrada entrada-2 relative mx-auto w-full max-w-[34rem] lg:max-w-none">
      <div aria-hidden className="absolute -inset-3 -z-10 translate-x-3 translate-y-3 rounded-[2rem] bg-cuadra-claro" />
      <div className="relative aspect-[4/4.2] overflow-hidden rounded-[1.75rem] border border-white shadow-[var(--shadow-pop)] sm:aspect-[4/3.6] lg:aspect-[4/4.6]">
        <Image
          src="/images/autonomo-portatil.webp"
          alt="Una autónoma trabaja con su portátil en el salón de casa, con una libreta, el móvil y una taza sobre la mesa"
          fill
          priority
          fetchPriority="high"
          sizes="(min-width: 1024px) 520px, (min-width: 640px) 544px, 100vw"
          className="object-cover"
        />
        <div aria-hidden className="absolute inset-0 bg-gradient-to-t from-marino/55 via-transparent to-transparent" />
      </div>

      <div className="absolute -bottom-5 left-3 max-w-[15.5rem] rounded-xl border border-linea bg-blanco p-3.5 shadow-[var(--shadow-pop)] sm:-left-5 sm:max-w-[17rem] sm:p-4">
        <p className="text-xs font-bold uppercase tracking-[0.12em] text-tinta-2">Ejemplo con el motor fiscal</p>
        <p className="mt-1 text-sm text-tinta-2">{example}</p>
        <p className="mt-2 flex items-baseline gap-1.5">
          <span className="cifra text-2xl font-[780] tracking-[-0.03em] text-cuadra">{netMonthly}</span>
          <span className="text-sm text-tinta-2">te quedan al mes</span>
        </p>
      </div>

      <div className="absolute right-3 top-4 flex items-center gap-3 rounded-xl border border-linea bg-blanco px-3.5 py-3 shadow-[var(--shadow-pop)] sm:-right-4 sm:top-8">
        <span aria-hidden className="grid size-10 shrink-0 place-items-center rounded-lg bg-hacienda-claro text-hacienda-fuerte">
          <Icon name="calendar" className="size-5" />
        </span>
        <p>
          <span className="block text-xs font-bold uppercase tracking-[0.12em] text-tinta-2">Próximo plazo</span>
          <span className="block font-semibold leading-tight">
            Modelo {nextModel} · <span className="cifra">{nextDate}</span>
          </span>
        </p>
      </div>
    </div>
  );
}
