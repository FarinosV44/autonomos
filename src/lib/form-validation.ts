/** Validación de formularios públicos: mensajes en español que dicen qué hacer, no «campo inválido». */

export const PASSWORD_MIN = 10;

/** Formato razonable de correo (no sustituye a la confirmación por enlace). */
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function validateEmail(raw: string): string | null {
  const v = raw.trim();
  if (!v) return "Escribe tu correo electrónico.";
  if (!EMAIL.test(v)) return "Revisa el correo: debe tener el formato nombre@dominio.es.";
  return null;
}

export function validateNewPassword(v: string): string | null {
  if (!v) return "Elige una contraseña.";
  if (v.length < PASSWORD_MIN) return `La contraseña necesita al menos ${PASSWORD_MIN} caracteres (ahora tiene ${v.length}).`;
  return null;
}

export function validateCurrentPassword(v: string): string | null {
  return v ? null : "Escribe tu contraseña.";
}

export function validateRequired(v: string, message: string, min = 1): string | null {
  return v.trim().length >= min ? null : message;
}

export interface ContactDraft {
  name: string;
  email: string;
  topic: string;
  message: string;
}

export const CONTACT_MESSAGE_MIN = 15;

export function validateContact(d: ContactDraft): Partial<Record<keyof ContactDraft, string>> {
  const errors: Partial<Record<keyof ContactDraft, string>> = {};
  const name = validateRequired(d.name, "Dinos cómo te llamas.", 2);
  if (name) errors.name = name;
  const email = validateEmail(d.email);
  if (email) errors.email = email;
  if (!d.topic) errors.topic = "Elige de qué trata tu consulta.";
  if (d.message.trim().length < CONTACT_MESSAGE_MIN) errors.message = `Cuéntanos un poco más (al menos ${CONTACT_MESSAGE_MIN} caracteres).`;
  return errors;
}

/** Texto del mensaje para correo o WhatsApp: solo lo que la persona ha escrito. */
export function composeContactMessage(d: ContactDraft, topicLabel: string): { subject: string; body: string } {
  return {
    subject: `Consulta: ${topicLabel}`,
    body: `${d.message.trim()}\n\n— ${d.name.trim()} (${d.email.trim()})`,
  };
}
