import { describe, expect, it } from "vitest";
import { needsPlainAnchor } from "@/components/ui/Anchor";
import { STATIC_PAGES } from "@/content/catalog";
import { SITUATIONS, missingTools } from "@/content/situations";
import { getTool, toolPath } from "@/content/tools";
import { composeContactMessage, validateContact, validateEmail, validateNewPassword } from "@/lib/form-validation";

describe("situaciones de la home", () => {
  it("solo citan herramientas que existen", () => {
    expect(missingTools()).toEqual([]);
  });

  it("cada situación tiene tareas y herramientas, y los modelos citados son de verdad modelos conocidos", () => {
    const known = new Set(["036", "130", "303", "390", "347", "111", "115", "180", "190", "131"]);
    expect(SITUATIONS.length).toBeGreaterThanOrEqual(6);
    for (const s of SITUATIONS) {
      expect(s.tasks.length).toBeGreaterThan(1);
      expect(s.toolSlugs.length).toBeGreaterThan(0);
      for (const t of s.tasks) if (t.model) expect(known.has(t.model), `${s.id}: ${t.model}`).toBe(true);
    }
  });

  it("los enlaces de las tareas apuntan a rutas internas con barra final", () => {
    for (const s of SITUATIONS) for (const t of s.tasks) if (t.href) expect(t.href).toMatch(/^\/[a-z0-9\-/]+\/$/);
  });

  it("los modelos con simulador se enlazan bajo /modelos/", () => {
    expect(getTool("modelo-303")).toBeTruthy();
    expect(toolPath("modelo-303")).toBe("/modelos/modelo-303/");
  });
});

describe("metadatos de la home", () => {
  it("título de 60 caracteres o menos y descripción de 155 o menos", () => {
    expect(STATIC_PAGES.inicio.title.length).toBeLessThanOrEqual(60);
    expect(STATIC_PAGES.inicio.description.length).toBeLessThanOrEqual(155);
  });
});

describe("enlaces <a> simples para la CSP estricta", () => {
  it("acceso, registro, precios y app van sin next/link", () => {
    for (const p of ["/acceso/", "/registro/", "/precios/", "/app/", "/app/facturas/", "/registro"]) expect(needsPlainAnchor(p), p).toBe(true);
  });
  it("el resto de rutas puede usar next/link", () => {
    for (const p of ["/", "/herramientas/", "/modelos/modelo-303/", "/applications/"]) expect(needsPlainAnchor(p), p).toBe(false);
  });
});

describe("validación de formularios", () => {
  it("correo: vacío, mal formado y correcto", () => {
    expect(validateEmail("")).toMatch(/Escribe tu correo/);
    expect(validateEmail("marta@")).toMatch(/formato nombre@dominio/);
    expect(validateEmail(" marta@example.com ")).toBeNull();
  });

  it("contraseña nueva: dice cuántos caracteres faltan", () => {
    expect(validateNewPassword("")).toMatch(/Elige/);
    expect(validateNewPassword("corta")).toContain("al menos 10 caracteres (ahora tiene 5)");
    expect(validateNewPassword("una frase larga")).toBeNull();
  });

  it("contacto: reporta cada campo y compone el mensaje solo con lo escrito", () => {
    const empty = validateContact({ name: "", email: "", topic: "", message: "" });
    expect(Object.keys(empty).sort()).toEqual(["email", "message", "name", "topic"]);
    const ok = { name: "Marta", email: "marta@example.com", topic: "planes", message: "Quiero saber qué incluye el plan Digital." };
    expect(validateContact(ok)).toEqual({});
    const { subject, body } = composeContactMessage(ok, "Planes y precios");
    expect(subject).toBe("Consulta: Planes y precios");
    expect(body).toBe("Quiero saber qué incluye el plan Digital.\n\n— Marta (marta@example.com)");
  });
});
