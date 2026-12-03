/**
 * Plantillas de Supabase Auth (supabase/templates/*.html): mismo diseño que los correos de la app y las variables de Supabase
 * intactas. Los archivos se generan desde src/server/email/auth-templates.ts; para regenerarlos:
 *   UPDATE_EMAIL_TEMPLATES=1 npx vitest run tests/unit/email-auth-templates.test.ts
 */
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { AUTH_TEMPLATE_NAMES, AUTH_TEMPLATES, renderAuthTemplate } from "@/server/email/auth-templates";

const dir = path.resolve(import.meta.dirname, "../../supabase/templates");

const NEEDS: Record<(typeof AUTH_TEMPLATE_NAMES)[number], string[]> = {
  confirmation: ["{{ .ConfirmationURL }}"],
  recovery: ["{{ .ConfirmationURL }}", "{{ .Email }}"],
  magic_link: ["{{ .ConfirmationURL }}"],
  email_change: ["{{ .ConfirmationURL }}", "{{ .Email }}", "{{ .NewEmail }}"],
  invite: ["{{ .ConfirmationURL }}"],
  reauthentication: ["{{ .Token }}"],
};

describe("plantillas de Supabase Auth", () => {
  if (process.env.UPDATE_EMAIL_TEMPLATES === "1") {
    fs.mkdirSync(dir, { recursive: true });
    for (const n of AUTH_TEMPLATE_NAMES) fs.writeFileSync(path.join(dir, `${n}.html`), renderAuthTemplate(n));
  }

  for (const name of AUTH_TEMPLATE_NAMES) {
    it(`${name}: el archivo coincide con la plantilla y lleva sus variables`, () => {
      const file = fs.readFileSync(path.join(dir, `${name}.html`), "utf8");
      expect(file).toBe(renderAuthTemplate(name));
      for (const v of NEEDS[name]) expect(file, v).toContain(v);
      // Solo variables documentadas por Supabase; ninguna otra marca de plantilla.
      for (const m of file.match(/\{\{[^}]*\}\}/g) ?? []) expect(m).toMatch(/^\{\{ \.(ConfirmationURL|Token|TokenHash|SiteURL|RedirectTo|Email|NewEmail) \}\}$/);
      expect(file).toContain('src="https://asesoriafiscaldigital.es/icons/email-96/"');
      // Go html/template puede quitar los comentarios (condicionales de Outlook): nada que dependa de ellos.
      expect(file).not.toContain("<!--");
      expect(file).not.toMatch(/class="afd-button"[^>]*mso-hide/);
      if (name !== "reauthentication") expect(file).toContain('class="afd-button"');
      expect(file).toContain("#1f6f5c");
      expect(AUTH_TEMPLATES[name].subject).not.toMatch(/[\r\n{}]/);
    });
  }
});
