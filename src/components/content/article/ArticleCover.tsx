import { SITE } from "@/content/site";

/**
 * Portada de las tarjetas del blog: azul marino de la marca con trama de cuadrícula, la categoría como insignia arriba, el
 * titular en blanco y el dominio abajo. Solo HTML y CSS (sin imágenes ni peticiones, sin desplazamiento de diseño).
 * Es decorativa para los lectores de pantalla: la categoría y el titular ya los dicen el texto y el encabezado de la tarjeta.
 */
export function ArticleCover({ category, title }: { category: string; title: string }) {
  return (
    <div aria-hidden="true" className="trama-marino relative flex h-60 flex-col justify-between gap-3 overflow-hidden p-5 pb-6 text-white">
      <span className="self-start rounded-full bg-cuadra px-3 py-1 text-xs font-bold uppercase tracking-wider text-white">{category}</span>
      <p className="line-clamp-4 max-w-[26ch] text-balance text-xl font-[760] leading-tight sm:text-[1.375rem]">{title}</p>
      <p className="text-xs font-semibold tracking-wide text-white/75">{SITE.domain}</p>
      {/* Tira de la marca (los colores del símbolo), con clases de ancho: sin estilos en línea. */}
      <span className="absolute inset-x-0 bottom-0 flex h-1.5">
        <span className="w-[60%] bg-cuadra" />
        <span className="w-[8%] bg-tinta-3" />
        <span className="w-[12%] bg-ss" />
        <span className="w-[20%] bg-hacienda" />
      </span>
    </div>
  );
}
