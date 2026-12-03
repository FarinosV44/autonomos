import { SITE } from "@/content/site";
import { absoluteUrl, renderEmailHtml, renderEmailText, type EmailContent, type RenderOptions } from "./layout";
import { oneLine } from "./escape";
import { renderAccessEmail } from "./auth-templates";

/** Tipos de correo de la app (los mismos que admite la tabla email_log). */
export const EMAIL_KINDS = [
  "welcome",
  "login_alert",
  "password_changed",
  "mfa_enabled",
  "mfa_disabled",
  "verifactu_certificate_saved",
  "verifactu_certificate_removed",
  // Correos de acceso propios (alta y contraseña nueva) cuando hay RESEND_API_KEY: src/server/auth/email-access.ts.
  "auth_signup",
  "auth_recovery",
] as const;
export type EmailKind = (typeof EMAIL_KINDS)[number];

export interface RenderedEmail {
  subject: string;
  html: string;
  text: string;
}

/** «3 de diciembre de 2026, 18:42 (hora de Madrid)»: siempre en Europe/Madrid, también en verano. */
export function formatMadridDateTime(d: Date): string {
  const date = new Intl.DateTimeFormat("es-ES", { timeZone: "Europe/Madrid", day: "numeric", month: "long", year: "numeric" }).format(d);
  const time = new Intl.DateTimeFormat("es-ES", { timeZone: "Europe/Madrid", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(d);
  return `${date}, ${time} (hora de Madrid)`;
}

/** «31/12/2027» en Europe/Madrid. */
export function formatMadridDate(d: Date): string {
  return new Intl.DateTimeFormat("es-ES", { timeZone: "Europe/Madrid", day: "2-digit", month: "2-digit", year: "numeric" }).format(d);
}

/** Saludo con el nombre si lo hay (máx. 60 caracteres, en una línea; se escapa al pintar). */
export function greeting(name?: string | null): string {
  const n = oneLine(name ?? "").slice(0, 60).trim();
  return n ? `Hola, ${n}:` : "Hola:";
}

const SECURITY = "/app/ajustes/seguridad/";
const RESET = "/recuperar/";
const VERIFACTU = "/app/ajustes/verifactu/";

function build(subject: string, content: EmailContent, opts?: RenderOptions): RenderedEmail {
  return { subject, html: renderEmailHtml(content, opts), text: renderEmailText(content, opts) };
}

export function renderWelcomeEmail(input: { name?: string | null }, opts?: RenderOptions): RenderedEmail {
  return build(
    `Te damos la bienvenida a ${SITE.brand}`,
    {
      preheader: "Tu cuenta ya está creada. Estos son los primeros pasos.",
      heading: "Tu cuenta ya está lista",
      paragraphs: [greeting(input.name), `Gracias por crear tu cuenta en ${SITE.brand}. Desde tu panel puedes:`],
      checks: [
        "Registrar tus facturas de ingresos y de gastos",
        "Ver una estimación de lo que conviene reservar para Hacienda",
        "Tener a mano los plazos de tus modelos trimestrales",
      ],
      primary: { label: "Ir a mi cuenta", href: absoluteUrl("/app/", opts) },
      note: "Te recomendamos activar la verificación en dos pasos en Ajustes → Seguridad: así nadie podrá entrar solo con tu contraseña.",
    },
    opts,
  );
}

export type LoginMethod = "password" | "google" | "oauth" | "email_link" | "recovery" | "other";

const METHOD_LABEL: Record<LoginMethod, string> = {
  password: "Correo y contraseña",
  google: "Google",
  oauth: "Proveedor externo",
  email_link: "Enlace enviado a tu correo",
  recovery: "Enlace para recuperar la contraseña",
  other: "Otro",
};

export function renderLoginAlertEmail(input: { at: Date; method: LoginMethod; device: string }, opts?: RenderOptions): RenderedEmail {
  return build(
    "Nuevo inicio de sesión en tu cuenta",
    {
      preheader: `Se ha iniciado sesión en tu cuenta de ${SITE.brand}.`,
      heading: "Nuevo inicio de sesión",
      paragraphs: ["Hola:", `Se ha iniciado sesión en tu cuenta de ${SITE.brand}. Si has sido tú, no tienes que hacer nada.`],
      card: {
        rows: [
          { label: "Fecha y hora", value: formatMadridDateTime(input.at) },
          { label: "Método", value: METHOD_LABEL[input.method] },
          { label: "Dispositivo", value: `${input.device} (aproximado)` },
        ],
      },
      primary: { label: "Revisar la seguridad de mi cuenta", href: absoluteUrl(SECURITY, opts) },
      alert: {
        title: "¿No has sido tú?",
        text: "Cambia tu contraseña cuanto antes y activa la verificación en dos pasos.",
        link: { label: "Cambiar mi contraseña", href: absoluteUrl(RESET, opts) },
      },
      note: "El dispositivo se deduce de los datos que envía el navegador y puede no ser exacto. Si entras varias veces seguidas, solo te avisamos una vez.",
    },
    opts,
  );
}

export function renderPasswordChangedEmail(input: { at: Date }, opts?: RenderOptions): RenderedEmail {
  return build(
    "Tu contraseña se ha cambiado",
    {
      preheader: `La contraseña de tu cuenta de ${SITE.brand} ha cambiado.`,
      heading: "Has cambiado tu contraseña",
      paragraphs: ["Hola:", `La contraseña de tu cuenta de ${SITE.brand} se cambió el ${formatMadridDateTime(input.at)}. Si has sido tú, no tienes que hacer nada.`],
      primary: { label: "Ver la seguridad de mi cuenta", href: absoluteUrl(SECURITY, opts) },
      alert: {
        title: "¿No has sido tú?",
        text: "Pide ahora un enlace para crear otra contraseña y responde a este correo para que revisemos tu cuenta.",
        link: { label: "Crear otra contraseña", href: absoluteUrl(RESET, opts) },
      },
    },
    opts,
  );
}

export function renderMfaEnabledEmail(input: { at: Date }, opts?: RenderOptions): RenderedEmail {
  return build(
    "Verificación en dos pasos activada",
    {
      preheader: "Tu cuenta ahora pide un código además de la contraseña.",
      heading: "Verificación en dos pasos activada",
      paragraphs: [
        "Hola:",
        `El ${formatMadridDateTime(input.at)} se activó la verificación en dos pasos en tu cuenta. Desde ahora, al entrar te pediremos también el código de tu aplicación de autenticación.`,
        "Conserva el acceso a esa aplicación: sin ella no podrás entrar.",
      ],
      primary: { label: "Ver la seguridad de mi cuenta", href: absoluteUrl(SECURITY, opts) },
      alert: { title: "¿No has sido tú?", text: "Responde a este correo cuanto antes para que revisemos tu cuenta." },
    },
    opts,
  );
}

export function renderMfaDisabledEmail(input: { at: Date }, opts?: RenderOptions): RenderedEmail {
  return build(
    "Verificación en dos pasos desactivada",
    {
      preheader: "Tu cuenta ya no pide un código al entrar.",
      heading: "Verificación en dos pasos desactivada",
      paragraphs: [
        "Hola:",
        `El ${formatMadridDateTime(input.at)} se desactivó la verificación en dos pasos de tu cuenta. Desde ahora basta la contraseña para entrar.`,
        "Te recomendamos volver a activarla. Además, es obligatoria para gestionar el certificado de VERI*FACTU.",
      ],
      primary: { label: "Volver a activarla", href: absoluteUrl(SECURITY, opts) },
      alert: {
        title: "¿No has sido tú?",
        text: "Cambia tu contraseña ahora y vuelve a activar la verificación en dos pasos.",
        link: { label: "Cambiar mi contraseña", href: absoluteUrl(RESET, opts) },
      },
    },
    opts,
  );
}

export function renderCertificateSavedEmail(input: { at: Date; validUntil?: Date | null }, opts?: RenderOptions): RenderedEmail {
  const rows = [{ label: "Guardado", value: formatMadridDateTime(input.at) }];
  if (input.validUntil) rows.push({ label: "Válido hasta", value: formatMadridDate(input.validUntil) });
  return build(
    "Certificado guardado para VERI*FACTU",
    {
      preheader: "Se ha guardado un certificado electrónico en tu cuenta.",
      heading: "Certificado electrónico guardado",
      paragraphs: [
        "Hola:",
        "Se ha guardado en tu cuenta un certificado electrónico para remitir tus registros de facturación a la Agencia Tributaria (VERI*FACTU). Lo guardamos cifrado y no conservamos su contraseña.",
      ],
      card: { rows },
      primary: { label: "Ver mi certificado", href: absoluteUrl(VERIFACTU, opts) },
      alert: {
        title: "¿No has sido tú?",
        text: "Bórralo desde Ajustes → Certificado y VeriFactu, cambia tu contraseña y responde a este correo.",
        link: { label: "Cambiar mi contraseña", href: absoluteUrl(RESET, opts) },
      },
    },
    opts,
  );
}

export function renderCertificateRemovedEmail(input: { at: Date }, opts?: RenderOptions): RenderedEmail {
  return build(
    "Certificado retirado de VERI*FACTU",
    {
      preheader: "Se ha borrado el certificado electrónico de tu cuenta.",
      heading: "Certificado electrónico borrado",
      paragraphs: [
        "Hola:",
        `El ${formatMadridDateTime(input.at)} se borró el certificado electrónico de tu cuenta. Tus facturas se siguen registrando, pero no se remitirán a la Agencia Tributaria hasta que subas otro.`,
      ],
      primary: { label: "Subir otro certificado", href: absoluteUrl(VERIFACTU, opts) },
      alert: {
        title: "¿No has sido tú?",
        text: "Cambia tu contraseña cuanto antes y responde a este correo para que revisemos tu cuenta.",
        link: { label: "Cambiar mi contraseña", href: absoluteUrl(RESET, opts) },
      },
    },
    opts,
  );
}

/** Ejemplos con datos ficticios para la vista previa (/vista-previa/correos/) y las pruebas. */
export function sampleEmail(kind: EmailKind, opts?: RenderOptions): RenderedEmail {
  const at = new Date("2026-12-03T17:42:00Z");
  switch (kind) {
    case "welcome":
      return renderWelcomeEmail({ name: "María José Fernández de la Peña" }, opts);
    case "login_alert":
      return renderLoginAlertEmail({ at, method: "password", device: "Chrome en Windows" }, opts);
    case "password_changed":
      return renderPasswordChangedEmail({ at }, opts);
    case "mfa_enabled":
      return renderMfaEnabledEmail({ at }, opts);
    case "mfa_disabled":
      return renderMfaDisabledEmail({ at }, opts);
    case "verifactu_certificate_saved":
      return renderCertificateSavedEmail({ at, validUntil: new Date("2028-11-30T10:00:00Z") }, opts);
    case "verifactu_certificate_removed":
      return renderCertificateRemovedEmail({ at }, opts);
    case "auth_signup":
      return renderAccessEmail("confirmation", { url: absoluteUrl(`/auth/confirm/?token_hash=${"0".repeat(56)}&type=signup&next=%2Fapp%2Fbienvenida%2F`, opts), email: "maria.jose@example.com" }, opts);
    case "auth_recovery":
      return renderAccessEmail("recovery", { url: absoluteUrl(`/auth/confirm/?token_hash=${"0".repeat(56)}&type=recovery&next=%2Fapp%2Fnueva-contrasena%2F`, opts), email: "maria.jose@example.com" }, opts);
  }
}
