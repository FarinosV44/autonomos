import type { PillTone } from "@/components/app/ui/Pill";

/** Estados de un documento en la bandeja (columna `documents.status`) y su nombre en pantalla. */
export const DOC_STATUSES = ["uploaded", "processing", "needs_review", "validated", "confirmed", "duplicate", "error", "archived"] as const;
export type DocStatus = (typeof DOC_STATUSES)[number];

export const STATUS_LABEL: Record<string, string> = {
  uploaded: "Pendiente",
  processing: "Procesando",
  needs_review: "Pendiente de revisión",
  validated: "Validado",
  confirmed: "Incorporado",
  duplicate: "Posible duplicado",
  error: "Error",
  archived: "Archivado",
  // Estados anteriores de la tabla (no los usa este flujo).
  quarantined: "Pendiente",
  extracted: "Pendiente de revisión",
  rejected: "Archivado",
};

export const STATUS_TONE: Record<string, PillTone> = {
  uploaded: "neutral",
  processing: "info",
  needs_review: "warn",
  validated: "ok",
  confirmed: "ok",
  duplicate: "warn",
  error: "stop",
  archived: "neutral",
};

/** Filtros de la bandeja (parámetro `estado`) → estados. */
export const STATUS_FILTERS = {
  todos: { label: "Todos", statuses: null },
  pendiente: { label: "Pendientes", statuses: ["uploaded", "processing"] },
  revision: { label: "Por revisar", statuses: ["needs_review", "validated", "duplicate"] },
  incorporado: { label: "Incorporados", statuses: ["confirmed"] },
  error: { label: "Con error", statuses: ["error"] },
  archivado: { label: "Archivados", statuses: ["archived"] },
} as const satisfies Record<string, { label: string; statuses: readonly DocStatus[] | null }>;
export type StatusFilter = keyof typeof STATUS_FILTERS;

/** Códigos de error guardados en `documents.last_error` → texto para el usuario (lista cerrada). */
export const ERROR_TEXT: Record<string, string> = {
  quota_exceeded: "Has llegado al límite de documentos de tu plan. Se leerá cuando tengas cupo (el mes que viene o al cambiar de plan).",
  model_unavailable: "El servicio de lectura no ha respondido. No se ha descontado de tu cupo: vuelve a intentarlo en unos minutos.",
  invalid_output: "No hemos podido leer los datos de este documento (la lectura cuenta en tu cupo). Prueba con una foto más nítida o regístralo a mano.",
  refusal: "No hemos podido procesar este documento. Regístralo a mano.",
  preprocess_failed: "No hemos podido abrir la imagen. Prueba a hacer la foto de nuevo o súbela en JPEG o PDF.",
  file_missing: "No encontramos el archivo original. Vuelve a subirlo.",
  disabled: "La lectura automática no está disponible ahora mismo. El documento queda guardado y se leerá cuando vuelva.",
  too_many_attempts: "Lo hemos intentado varias veces sin éxito y no se volverá a intentar. Regístralo a mano.",
  invalid_file: "El archivo guardado no coincide con el que se comprobó al subirlo. Vuelve a subirlo.",
  daily_limit: "Has llegado al tope diario de lecturas con IA. Se leerá cuando abras la bandeja a partir de mañana; no se ha descontado de tu cupo.",
  consent_required: "Acepta el aviso de la lectura con IA para que podamos leer este documento.",
  save_failed: "Lo hemos leído, pero no se ha podido guardar el resultado. Vuelve a intentarlo.",
};

export const errorText = (code: string | null | undefined) => (code ? (ERROR_TEXT[code] ?? "No se ha podido procesar el documento.") : null);
