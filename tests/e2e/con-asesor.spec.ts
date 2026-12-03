import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

/**
 * /con-asesor/: solicitud del servicio profesional (Praetoria Abogados) y hoja de encargo modelo. El servidor del e2e no
 * tiene Supabase (sin clave de servicio): un envío válido llega a la acción y responde «no disponible» con el correo de
 * contacto, sin guardar nada. El alta real se prueba en tests/unit/advisory-request.test.ts y advisory-rls.test.ts.
 */
const axe = async (page: Page) => {
  const r = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
  return r.violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).slice(0, 3).join(" | ")}`);
};

async function fillValid(page: Page) {
  await page.getByLabel("Nivel del plan Con asesor").selectOption("completo");
  await page.getByLabel("Servicio", { exact: true }).selectOption("trimestrales");
  await page.getByLabel("Nombre y apellidos").fill("Ana Pérez");
  await page.getByLabel("Correo electrónico").fill("ana@example.test");
  await page.getByLabel("Cuéntanos tu caso").fill("Quiero que me llevéis los trimestrales a partir de enero.");
}

test.describe("Solicitar Con asesor", () => {
  test("la página explica quién presta el servicio (profesión regulada y seguro) y cómo se contrata", async ({ page }) => {
    await page.goto("/con-asesor/");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Solicita el servicio Con asesor");
    const provider = page.getByTestId("professional-provider");
    await expect(provider).toContainText("Praetoria Abogados");
    await expect(provider).toContainText("Abogado colegiado n.º 13.981");
    await expect(provider).toContainText("Ilustre Colegio de Abogados de Valencia (ICAV)");
    await expect(provider).toContainText("Licenciado en Derecho, expedido en España");
    await expect(provider).toContainText("XL Insurance Company SE");
    await expect(provider).toContainText("01/07/2027");
    await expect(provider.getByRole("link", { name: /Estatuto General de la Abogacía Española/ })).toHaveAttribute("href", /boe\.es/);
    await expect(provider.getByRole("link", { name: /Código Deontológico/ })).toHaveAttribute("href", /abogacia\.es/);
    await expect(page.getByText("24 horas laborables").first()).toBeVisible();
    await expect(page.locator("main")).not.toContainText(/no está abierto/);
    // Página de conversión: fuera del índice.
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
  });

  test("validación: errores en línea, foco en el primero y nada se envía", async ({ page }) => {
    await page.goto("/con-asesor/");
    await page.getByRole("button", { name: "Enviar solicitud" }).click();
    await expect(page.getByRole("alert").filter({ hasText: "Revisa los campos marcados" })).toBeVisible();
    await expect(page.getByLabel("Nivel del plan Con asesor")).toBeFocused();
    await expect(page.getByLabel("Nivel del plan Con asesor")).toHaveAttribute("aria-invalid", "true");
    await expect(page.getByText("Dinos cómo te llamas.")).toBeVisible();
    await expect(page.getByText("Escribe tu correo electrónico.")).toBeVisible();
    // Opcionales: sin error si se dejan vacíos; con error si el NIF no cuadra.
    await expect(page.getByLabel(/^Teléfono/)).not.toHaveAttribute("aria-invalid", "true");
    await page.getByLabel(/^NIF/).fill("12345678A");
    await page.getByLabel(/^NIF/).blur();
    await expect(page.getByText(/Revisa el NIF/)).toBeVisible();
  });

  test("consentimiento obligatorio, con la información de quién es responsable de los datos", async ({ page }) => {
    await page.goto("/con-asesor/");
    await fillValid(page);
    await expect(page.locator("#info-privacidad")).toContainText("Responsable: PRAETORIA SL (Praetoria Abogados), NIF B21810452");
    await expect(page.locator("#info-privacidad").getByRole("link", { name: "política de privacidad" })).toHaveAttribute("href", "/legal/privacidad/#solicitudes");
    await page.getByRole("button", { name: "Enviar solicitud" }).click();
    const consent = page.getByRole("checkbox", { name: /trate mis datos para atender esta solicitud/ });
    await expect(consent).toBeFocused();
    await expect(page.getByText("Necesitamos tu consentimiento")).toBeVisible();
    await consent.check();
    await expect(page.getByText("Necesitamos tu consentimiento")).toHaveCount(0);
  });

  test("un envío válido llega al servidor (sin base de datos en el e2e: «no disponible» con el correo)", async ({ page }) => {
    await page.goto("/con-asesor/");
    await fillValid(page);
    await page.getByRole("checkbox", { name: /trate mis datos para atender esta solicitud/ }).check();
    await page.getByRole("button", { name: "Enviar solicitud" }).click();
    await expect(page.getByRole("alert").filter({ hasText: "comercial@asesoriafiscaldigital.es" })).toBeVisible();
  });

  test("el enlace desde un servicio preselecciona el servicio", async ({ page }) => {
    await page.goto("/con-asesor/?servicio=renta&nivel=esencial");
    await expect(page.getByLabel("Servicio", { exact: true })).toHaveValue("renta");
    await expect(page.getByLabel("Nivel del plan Con asesor")).toHaveValue("esencial");
    await page.goto("/con-asesor/?servicio=oss-ioss");
    await expect(page.getByLabel("Servicio", { exact: true })).toHaveValue("");
  });

  test("sin violaciones graves de accesibilidad (WCAG 2.2 AA), también con los errores visibles", async ({ page }) => {
    await page.goto("/con-asesor/");
    expect(await axe(page)).toEqual([]);
    await page.getByRole("button", { name: "Enviar solicitud" }).click();
    await expect(page.getByText("Dinos cómo te llamas.")).toBeVisible();
    // El foco en el primer error desplaza la página y la cabecera fija tapa a medias lo que queda debajo (axe lo cuenta como
    // objetivo «parcialmente oculto»): se vuelve arriba antes de analizar; los errores siguen en el DOM.
    await page.evaluate(() => window.scrollTo(0, 0));
    expect(await axe(page)).toEqual([]);
  });
});

test.describe("Hoja de encargo modelo y textos legales", () => {
  test("la hoja de encargo tiene sus apartados y avisa de que la revisará el letrado", async ({ page }) => {
    await page.goto("/con-asesor/hoja-de-encargo/");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Hoja de encargo (modelo)");
    for (const h of ["1. Partes", "2. Objeto del encargo", "3. Honorarios", "4. Duración y baja", "6. Secreto profesional", "7. Conflicto de intereses", "8. Seguro de responsabilidad civil profesional", "9. Protección de datos", "10. Quejas", "11. Resolución de conflictos y ley aplicable"]) {
      await expect(page.getByRole("heading", { name: h })).toBeVisible();
    }
    await expect(page.getByTestId("engagement-review")).toContainText("pendiente de revisión por el letrado");
    await expect(page.locator("#honorarios ~ ul").first()).toContainText("39,90");
    await expect(page.locator("main")).toContainText("es responsable de los datos del encargo");
    expect(await axe(page)).toEqual([]);
  });

  test("aviso legal y condiciones muestran los datos de profesión regulada; precios también", async ({ page }) => {
    for (const path of ["/legal/aviso-legal/", "/legal/condiciones/", "/precios/"]) {
      await page.goto(path);
      const p = page.getByTestId("professional-provider");
      await expect(p, path).toContainText("Abogado colegiado n.º 13.981");
      await expect(p, path).toContainText("XL Insurance Company SE");
    }
  });

  test("servicios: todos con «Solicitar presupuesto» y presupuesto cerrado", async ({ page }) => {
    await page.goto("/servicios/");
    await expect(page.getByRole("link", { name: /^Solicitar presupuesto/ })).toHaveCount(8);
    await expect(page.locator("main")).not.toContainText("Estamos preparando la contratación");
    await expect(page.locator("main")).toContainText("apoderamiento ante la AEAT");
  });
});
