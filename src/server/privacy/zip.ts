import { crc32, deflateRawSync } from "node:zlib";

/**
 * Escritor ZIP en streaming, sin dependencias (formato PKZIP 2.0, sin ZIP64: por eso hay topes). Cada entrada se escribe entera
 * (cabecera con CRC y tamaños ya conocidos, sin descriptor de datos), así que cualquier lector la abre. Nombres en UTF-8
 * (bit 11). Los archivos ya comprimidos (PDF, JPEG, PNG…) van sin comprimir; JSON y CSV, con deflate.
 */
export interface ZipEntry {
  /** Ruta dentro del ZIP, con «/», sin «..», sin barra inicial. */
  name: string;
  data: Uint8Array;
  deflate?: boolean;
}

export const ZIP_MAX_ENTRIES = 60_000;
export const ZIP_MAX_BYTES = 0xffff_0000;

const enc = new TextEncoder();

/** Nombre seguro dentro del ZIP: sin rutas absolutas ni «..», sin caracteres de control, UTF-8 de como mucho 240 bytes. */
export function zipSafeName(raw: string): string {
  const parts = raw
    .replace(/\\/g, "/")
    .split("/")
    .map((p) => p.replace(/[\u0000-\u001f\u007f:*?"<>|]/g, "_").trim())
    .filter((p) => p !== "" && p !== "." && p !== "..");
  let name = parts.join("/");
  if (name === "") name = "archivo";
  while (enc.encode(name).length > 240) name = name.slice(0, -1);
  return name;
}

function dos(d: Date): { time: number; date: number } {
  const y = Math.max(1980, d.getUTCFullYear());
  return { time: (d.getUTCHours() << 11) | (d.getUTCMinutes() << 5) | (d.getUTCSeconds() >> 1), date: ((y - 1980) << 9) | ((d.getUTCMonth() + 1) << 5) | d.getUTCDate() };
}

interface Central {
  name: Uint8Array;
  crc: number;
  csize: number;
  usize: number;
  method: number;
  offset: number;
}

const u16 = (v: DataView, o: number, n: number) => v.setUint16(o, n, true);
const u32 = (v: DataView, o: number, n: number) => v.setUint32(o, n >>> 0, true);

/** ZIP en streaming a partir de entradas producidas bajo demanda (la memoria acotada es la de UNA entrada). */
export function zipStream(entries: AsyncIterable<ZipEntry> | Iterable<ZipEntry>, now: Date = new Date()): ReadableStream<Uint8Array> {
  const it = (Symbol.asyncIterator in entries ? (entries as AsyncIterable<ZipEntry>)[Symbol.asyncIterator]() : (entries as Iterable<ZipEntry>)[Symbol.iterator]()) as AsyncIterator<ZipEntry> | Iterator<ZipEntry>;
  const central: Central[] = [];
  const stamp = dos(now);
  let offset = 0;
  let finished = false;

  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      if (finished) return;
      try {
        const next = await it.next();
        if (!next.done) {
          const e = next.value;
          if (central.length >= ZIP_MAX_ENTRIES) throw new Error("zip: demasiadas entradas");
          const name = enc.encode(zipSafeName(e.name));
          const method = e.deflate && e.data.byteLength > 0 ? 8 : 0;
          const payload = method === 8 ? new Uint8Array(deflateRawSync(e.data)) : e.data;
          const head = new Uint8Array(30 + name.length);
          const v = new DataView(head.buffer);
          const crc = crc32(e.data);
          u32(v, 0, 0x04034b50);
          u16(v, 4, 20);
          u16(v, 6, 0x0800);
          u16(v, 8, method);
          u16(v, 10, stamp.time);
          u16(v, 12, stamp.date);
          u32(v, 14, crc);
          u32(v, 18, payload.byteLength);
          u32(v, 22, e.data.byteLength);
          u16(v, 26, name.length);
          u16(v, 28, 0);
          head.set(name, 30);
          if (offset + head.byteLength + payload.byteLength > ZIP_MAX_BYTES) throw new Error("zip: tamaño máximo superado");
          central.push({ name, crc, csize: payload.byteLength, usize: e.data.byteLength, method, offset });
          offset += head.byteLength + payload.byteLength;
          controller.enqueue(head);
          if (payload.byteLength > 0) controller.enqueue(payload);
          return;
        }
        // Directorio central y fin de directorio.
        const start = offset;
        let size = 0;
        const parts: Uint8Array[] = [];
        for (const c of central) {
          const rec = new Uint8Array(46 + c.name.length);
          const v = new DataView(rec.buffer);
          u32(v, 0, 0x02014b50);
          u16(v, 4, 20);
          u16(v, 6, 20);
          u16(v, 8, 0x0800);
          u16(v, 10, c.method);
          u16(v, 12, stamp.time);
          u16(v, 14, stamp.date);
          u32(v, 16, c.crc);
          u32(v, 20, c.csize);
          u32(v, 24, c.usize);
          u16(v, 28, c.name.length);
          u32(v, 42, c.offset);
          rec.set(c.name, 46);
          parts.push(rec);
          size += rec.byteLength;
        }
        const end = new Uint8Array(22);
        const ev = new DataView(end.buffer);
        u32(ev, 0, 0x06054b50);
        u16(ev, 8, central.length);
        u16(ev, 10, central.length);
        u32(ev, 12, size);
        u32(ev, 16, start);
        for (const p of parts) controller.enqueue(p);
        controller.enqueue(end);
        finished = true;
        controller.close();
      } catch (e) {
        finished = true;
        controller.error(e);
      }
    },
    async cancel() {
      finished = true;
      await it.return?.();
    },
  });
}
