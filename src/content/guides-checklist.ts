/**
 * Guía «Alta, baja y cambios de autónomo» (F10-lite). Las listas de pasos salen de `checklist.ts`, la misma fuente que usa
 * la lista interactiva de la página, así que el texto, el Markdown para agentes y la lista marcable nunca divergen.
 */
import { CHECKLISTS } from "./checklist";
import type { GuideDef } from "./guides";

const sources = (() => {
  const seen = new Map<string, { title: string; url: string }>();
  for (const c of CHECKLISTS) for (const i of c.items) seen.set(i.source.url, i.source);
  return [...seen.values()];
})();

export const CHECKLIST_GUIDE: GuideDef = {
  slug: "alta-baja-cambios-autonomo",
  title: "Alta, baja y cambios",
  h1: "Alta, baja y cambios de autónomo: lista de pasos",
  metaTitle: "Alta, baja y cambios de autónomo: lista de pasos 036 y RETA",
  metaDescription: "Lista interactiva para el alta, la baja y los cambios de autónomo: modelo 036, RETA, plazos y fuentes oficiales. Marca lo que ya has hecho.",
  lead: "Darse de alta, cambiar datos o dejar la actividad son siempre dos frentes: Hacienda (modelo 036) y la Seguridad Social (RETA). Aquí tienes cada trámite como una lista de pasos con su plazo, dónde se hace y su fuente oficial. Marca los que ya has hecho: tu avance se guarda solo en este navegador.",
  publishedAt: "2026-11-30",
  updatedAt: "2026-11-30",
  consultedAt: "2026-11-30",
  sections: [
    {
      heading: "Cómo usar esta lista",
      body: [
        "Elige el trámite que necesitas: alta, cambios o baja. Cada paso indica el plazo, el sitio donde se hace y la norma o la guía oficial que lo respalda. Con las herramientas presentas tú: los trámites se hacen en la sede de la Agencia Tributaria y en Import@ss con tu certificado digital, DNI electrónico o Cl@ve. Si lo prefieres, el servicio Con asesor puede presentarlo por ti, con tu autorización.",
        "El modelo 037 ya no existe: la Orden HAC/1526/2024 lo suprimió desde el 3 de febrero de 2025 y altas, modificaciones y bajas censales se presentan con el [modelo 036](/modelos/modelo-036/). Esta lista no cubre la constitución de una sociedad.",
      ],
    },
    ...CHECKLISTS.map((c) => ({
      heading: c.title,
      body: [c.intro],
      steps: c.items.map((i) => `${i.title}. ${i.detail} Plazo: ${i.when}. Dónde: ${i.where}.`),
    })),
  ],
  faq: [
    { q: "¿Se guarda mi avance en la lista?", a: "Sí, solo en este navegador (almacenamiento local del dispositivo). No enviamos tus marcas a ningún servidor ni las vemos." },
    { q: "¿Puedo presentar los trámites desde aquí?", a: "No. Los trámites se presentan en la sede electrónica de la Agencia Tributaria (modelo 036) y en Import@ss de la Seguridad Social; la lista te dice qué hacer, cuándo y dónde." },
    { q: "¿Qué pasa con el modelo 037?", a: "Ya no existe. La Orden HAC/1526/2024 lo suprimió desde el 3 de febrero de 2025: todas las declaraciones censales se hacen con el modelo 036." },
    { q: "¿Cuál es el trámite con el plazo más corto?", a: "La baja en el RETA: seis días naturales desde el cese. El alta debe estar hecha antes de empezar y la baja censal en Hacienda se presenta en el plazo de un mes." },
  ],
  sources,
  links: [
    { href: "/alta-autonomo/", label: "Cómo darse de alta como autónomo" },
    { href: "/baja-autonomo/", label: "Cómo darse de baja como autónomo" },
    { href: "/modelos/modelo-036/", label: "Modelo 036: alta, modificación y baja censal" },
    { href: "/calendario-fiscal/", label: "Calendario fiscal personalizado" },
  ],
  related: ["cuota-autonomos", "tarifa-plana-autonomos", "calculadora-autonomos"],
  serviceId: "alta-autonomo",
};
