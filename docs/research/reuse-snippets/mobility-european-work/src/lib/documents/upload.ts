/**
 * Upload checks (#86), pure and run before anything is stored: type by CONTENT (magic bytes) with a
 * matching extension, size limit, and a malware signature check (EICAR) until a real scanning
 * provider is chosen. Every accepted file still starts in quarantine (lib/admin/documents).
 */
export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;

export const documentCategories = [
  "a1",
  "contract",
  "payslip",
  "mandate",
  "notification_receipt",
  "company_registry",
  "other",
] as const;
export type DocumentCategory = (typeof documentCategories)[number];

export const categoryLabel: Record<DocumentCategory, string> = {
  a1: "Certificado A1",
  contract: "Contrato de trabajo",
  payslip: "Nómina",
  mandate: "Mandato o autorización",
  notification_receipt: "Justificante de comunicación",
  company_registry: "Registro mercantil / alta de empresa",
  other: "Otro",
};

const types = [
  { mime: "application/pdf", ext: ["pdf"], magic: [0x25, 0x50, 0x44, 0x46, 0x2d] },
  { mime: "image/png", ext: ["png"], magic: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] },
  { mime: "image/jpeg", ext: ["jpg", "jpeg"], magic: [0xff, 0xd8, 0xff] },
] as const;

// EICAR test signature, kept base64-encoded and decoded at runtime: a bundler would otherwise fold
// it into one literal and on-access antivirus (Windows Defender) blocks the built file.
const EICAR = Uint8Array.from(
  atob(
    "WDVPIVAlQEFQWzRQWlg1NChQXik3Q0MpN30kRUlDQVItU1RBTkRBUkQtQU5USVZJUlVTLVRFU1QtRklMRSEkSCtIKg==",
  ),
  (c) => c.charCodeAt(0),
);

function contains(hay: Uint8Array, needle: Uint8Array): boolean {
  outer: for (let i = 0; i + needle.length <= hay.length; i++) {
    for (let j = 0; j < needle.length; j++) if (hay[i + j] !== needle[j]) continue outer;
    return true;
  }
  return false;
}

export type UploadCheck =
  | { ok: true; type: (typeof types)[number]["mime"] }
  | { ok: false; error: "empty" | "too-large" | "unsupported" | "extension-mismatch" | "malware" };

export function checkUpload(name: string, bytes: Uint8Array): UploadCheck {
  if (bytes.length === 0) return { ok: false, error: "empty" };
  if (bytes.length > MAX_UPLOAD_BYTES) return { ok: false, error: "too-large" };
  if (contains(bytes, EICAR)) return { ok: false, error: "malware" };
  const t = types.find((x) => x.magic.every((b, i) => bytes[i] === b));
  if (!t) return { ok: false, error: "unsupported" };
  const ext = name.toLowerCase().split(".").pop() ?? "";
  if (!(t.ext as readonly string[]).includes(ext))
    return { ok: false, error: "extension-mismatch" };
  return { ok: true, type: t.mime };
}

export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const d = await crypto.subtle.digest("SHA-256", new Uint8Array(bytes));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export const uploadErrorText: Record<Exclude<UploadCheck, { ok: true }>["error"], string> = {
  empty: "El archivo está vacío.",
  "too-large": "El archivo supera los 10 MB.",
  unsupported: "Formato no admitido: sube un PDF, PNG o JPEG.",
  "extension-mismatch": "La extensión no coincide con el contenido del archivo.",
  malware: "El archivo contiene una firma de software malicioso y se ha rechazado.",
};
