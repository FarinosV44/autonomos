import { describe, expect, it } from "vitest";
import { cleanPath, eventForLink, leadEvent } from "@/lib/consent/conversion-events";

describe("eventos de conversión (dataLayer)", () => {
  it("contacto: teléfono, WhatsApp y correo, sin el número ni la dirección", () => {
    expect(eventForLink("tel:+34960382362", "/modelos/modelo-130/")).toEqual({ event: "contact_click", method: "phone", page_path: "/modelos/modelo-130/" });
    expect(eventForLink("https://wa.me/34687128139?text=Hola", "/")).toEqual({ event: "contact_click", method: "whatsapp", page_path: "/" });
    const mail = eventForLink("mailto:comercial@example.com", "/contacto/");
    expect(mail).toEqual({ event: "contact_click", method: "email", page_path: "/contacto/" });
    expect(JSON.stringify(mail)).not.toContain("@");
  });

  it("«Pedir presupuesto» hacia /con-asesor/ con el servicio y la ubicación", () => {
    expect(eventForLink("/con-asesor/?servicio=trimestrales#solicitud", "/modelos/modelo-130/", "advisor_block")).toEqual({
      event: "advisor_cta_click",
      cta_location: "advisor_block",
      service: "trimestrales",
      page_path: "/modelos/modelo-130/",
    });
    expect(eventForLink("https://asesoriafiscaldigital.es/con-asesor/", "/precios/", null)).toEqual({ event: "advisor_cta_click", cta_location: "link", page_path: "/precios/" });
  });

  it("no cuenta otros enlaces, la hoja de encargo ni los enlaces dentro de /con-asesor/", () => {
    expect(eventForLink("/precios/", "/")).toBeNull();
    expect(eventForLink("/con-asesor/hoja-de-encargo/", "/con-asesor/")).toBeNull();
    expect(eventForLink("/con-asesor/#solicitud", "/con-asesor/")).toBeNull();
    expect(eventForLink("https://otro.example/con-asesor/", "/")).toBeNull();
  });

  it("descarta valores no seguros y limpia la ruta", () => {
    expect(eventForLink("/con-asesor/?servicio=<script>", "/x/", "Bloque Raro!")).toEqual({ event: "advisor_cta_click", cta_location: "link", page_path: "/x/" });
    expect(cleanPath("/registro/?email=a@b.es#x")).toBe("/registro/");
    expect(leadEvent("/con-asesor/?nombre=Ana", "trimestrales", "completo")).toEqual({
      event: "generate_lead",
      lead_type: "advisory_request",
      service: "trimestrales",
      tier: "completo",
      page_path: "/con-asesor/",
    });
    expect(leadEvent("/con-asesor/", "", "Ana García")).toEqual({ event: "generate_lead", lead_type: "advisory_request", page_path: "/con-asesor/" });
  });
});
