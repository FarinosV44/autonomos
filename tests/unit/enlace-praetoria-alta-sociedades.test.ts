import { describe, expect, it } from "vitest";
import { getGuide } from "@/content/guides";
import { TOOLS } from "@/content/tools";
import { SERVICES } from "@/content/services";
import { PRAETORIA_ALTA_Y_SOCIEDADES, PROFESSIONAL_PROVIDER } from "@/content/provider";

const DESTINO = "https://praetoriaabogados.es/derecho-mercantil/#alta-autonomos-y-sociedades";

describe("enlaces al alta de autónomos y la constitución de sociedades de Praetoria Abogados", () => {
  it("apuntan a la sección del despacho", () => {
    expect(`${PROFESSIONAL_PROVIDER.web}${PRAETORIA_ALTA_Y_SOCIEDADES}`).toBe(DESTINO);
  });

  it("/alta-autonomo/ enlaza la consulta del alta", () => {
    const ctas = getGuide("alta-autonomo")!.sections.flatMap((s) => (s.firmCta ? [s.firmCta] : []));
    expect(ctas).toContainEqual({ label: "Consulta el alta con Praetoria Abogados", path: PRAETORIA_ALTA_Y_SOCIEDADES });
  });

  it("/autonomo-o-sociedad-limitada/ enlaza la constitución de sociedades", () => {
    const tool = TOOLS.find((t) => t.slug === "autonomo-o-sociedad-limitada")!;
    const ctas = tool.explanation.flatMap((s) => (s.firmCta ? [s.firmCta] : []));
    expect(ctas).toContainEqual({ label: "Constituir una sociedad con Praetoria Abogados", path: PRAETORIA_ALTA_Y_SOCIEDADES });
  });

  it("/servicios/ enlaza la constitución de sociedades", () => {
    const sl = SERVICES.find((s) => s.id === "constitucion-sl")!;
    expect(sl.firmCta).toEqual({ label: "Constituir una sociedad con Praetoria Abogados", path: PRAETORIA_ALTA_Y_SOCIEDADES });
  });
});
