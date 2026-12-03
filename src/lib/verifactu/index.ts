/**
 * Núcleo VERI*FACTU puro y determinista (sin red, sin base de datos, sin reloj): registros de alta y anulación, huella SHA-256,
 * XML conforme al XSD de la AEAT y URL del QR de cotejo. Documentación y fuentes: docs/VERIFACTU.md.
 * Solo para el servidor (usa node:crypto).
 */
export * from "./format";
export * from "./hash";
export * from "./record";
export * from "./xml";
export * from "./qr";

/** Versión de este núcleo: súbela si cambia el formato de la huella, del XML o del QR. */
export const VERIFACTU_CORE_VERSION = "1.1.0"; // 1.1.0: FechaOperacion opcional en el alta
