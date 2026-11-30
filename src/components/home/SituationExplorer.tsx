"use client";

import { useId, useState } from "react";
import { SiteLink } from "@/components/layout/SiteLink";
import { Icon } from "@/components/ui/Icon";
import { SITUATIONS } from "@/content/situations";
import { getTool, toolPath } from "@/content/tools";

/**
 * «¿Cuál es tu situación?»: tarjetas de selección única (radios nativos, con flechas) y un panel
 * con las tareas, los modelos y las calculadoras de esa situación. Todos los paneles están en el
 * HTML (los no elegidos, ocultos), así que el contenido es rastreable y funciona sin JavaScript.
 */
export function SituationExplorer() {
  const group = useId();
  const [selected, setSelected] = useState(SITUATIONS[0].id);

  return (
    <div>
      <fieldset>
        <legend className="sr-only">Elige la situación que más se parece a la tuya</legend>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {SITUATIONS.map((s) => {
            const checked = selected === s.id;
            return (
              <label
                key={s.id}
                className={`group relative flex cursor-pointer flex-col rounded-xl border p-4 transition-all has-[:focus-visible]:outline has-[:focus-visible]:outline-[3px] has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-cuadra ${
                  checked ? "border-cuadra bg-cuadra-claro shadow-[0_10px_28px_-16px_rgba(31,111,92,0.6)]" : "border-linea bg-blanco hover:border-tinta-3"
                }`}
              >
                <input type="radio" name={group} value={s.id} checked={checked} onChange={() => setSelected(s.id)} className="sr-only" aria-describedby={`${group}-${s.id}-d`} />
                <span className="flex items-start justify-between gap-3">
                  <span className="font-semibold leading-snug">{s.label}</span>
                  <span aria-hidden className={`mt-0.5 grid size-5 shrink-0 place-items-center rounded-full border ${checked ? "border-cuadra bg-cuadra text-white" : "border-linea bg-blanco"}`}>
                    {checked && <Icon name="check" className="size-3.5" />}
                  </span>
                </span>
                <span id={`${group}-${s.id}-d`} className="mt-1 text-sm text-tinta-2">
                  {s.summary}
                </span>
              </label>
            );
          })}
        </div>
      </fieldset>

      <p role="status" className="sr-only">
        Mostrando: {SITUATIONS.find((s) => s.id === selected)?.label}
      </p>
      <div className="mt-6">
        {SITUATIONS.map((s) => (
          <section key={s.id} hidden={selected !== s.id} aria-label={s.label} className="tarjeta overflow-hidden">
            <div className="border-b border-linea-suave bg-marino px-5 py-5 text-white sm:px-8">
              <p className="kicker kicker-claro">{s.label}</p>
              <h3 className="mt-2 max-w-3xl text-xl font-[750] leading-snug sm:text-2xl">{s.headline}</h3>
            </div>
            <div className="grid gap-8 p-5 sm:p-8 lg:grid-cols-[1.5fr_1fr]">
              <div>
                <h4 className="text-sm font-bold uppercase tracking-[0.12em] text-tinta-2">Lo que te toca</h4>
                <ul className="mt-3 divide-y divide-linea-suave">
                  {s.tasks.map((t) => (
                    <li key={t.title} className="flex gap-4 py-3">
                      <span aria-hidden className="mt-0.5 grid h-8 min-w-12 shrink-0 place-items-center rounded-md bg-cuadra-claro px-2 text-sm font-bold text-cuadra-oscuro">
                        {t.model ?? <Icon name="check" className="size-4" />}
                      </span>
                      <span>
                        <span className="block font-semibold">
                          {t.model && <span className="sr-only">Modelo {t.model}: </span>}
                          {t.href ? (
                            <SiteLink href={t.href} className="underline-offset-4 hover:text-cuadra hover:underline">
                              {t.title}
                            </SiteLink>
                          ) : (
                            t.title
                          )}
                        </span>
                        <span className="block text-tinta-2">{t.detail}</span>
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
              <div className="flex flex-col">
                <h4 className="text-sm font-bold uppercase tracking-[0.12em] text-tinta-2">Calcúlalo ahora</h4>
                <ul className="mt-3 space-y-2">
                  {s.toolSlugs.map((slug) => {
                    const t = getTool(slug);
                    if (!t) return null;
                    return (
                      <li key={slug}>
                        <SiteLink href={toolPath(slug)} className="group flex items-center justify-between gap-3 rounded-lg border border-linea bg-papel px-4 py-3 font-semibold transition-colors hover:border-cuadra hover:bg-cuadra-claro">
                          {t.title}
                          <Icon name="arrowRight" className="size-4 shrink-0 text-cuadra transition-transform group-hover:translate-x-0.5" />
                        </SiteLink>
                      </li>
                    );
                  })}
                </ul>
                <p className="mt-4 text-sm text-tinta-2">Orientación general: lo que presentas depende de tu actividad y de tu régimen. Gratis y sin registro.</p>
                <SiteLink href="/registro/" className="btn btn-primario mt-4 self-start">
                  Crear mi cuenta gratis
                </SiteLink>
              </div>
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}
