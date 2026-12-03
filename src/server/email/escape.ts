/** Escapa texto (de usuario, del navegador o de configuración) antes de insertarlo en el HTML de un correo. */
export function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

// Caracteres de control y separadores de línea Unicode (U+2028 y U+2029), escritos como escapes dentro de la cadena.
const CONTROL = new RegExp("[\\u0000-\\u001f\\u007f\\u2028\\u2029]+", "g");

/** Texto de una línea para el texto plano: sin saltos ni caracteres de control (evita inyectar líneas falsas). */
export function oneLine(s: string): string {
  return s.replace(CONTROL, " ").trim();
}
