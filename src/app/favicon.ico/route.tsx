import { ImageResponse } from "next/og";

export const dynamic = "force-static";

const SIZE = 48;

/**
 * /favicon.ico para quien lo pide sin leer el <link> (rastreadores, lectores de feeds, navegadores antiguos).
 * Mismo símbolo que public/favicon.svg y los iconos de la PWA (src/app/icons/[size]/route.tsx), en un ICO con un PNG de 48 px.
 */
export async function GET() {
  const w = SIZE * 0.9;
  const h = w * (180 / 247);
  const png = new Uint8Array(
    await new ImageResponse(
      (
        <div style={{ width: SIZE, height: SIZE, display: "flex", alignItems: "center", justifyContent: "center", background: "#ffffff" }}>
          <svg width={w} height={h} viewBox="0 0 247 180">
            <polygon fill="#0c1c3d" points="95,0 244,0 212.2,56 119.2,56 59,162 3,162" />
            <polygon fill="#1f6f5c" points="121.7,78 197.7,78 175,118 99,118" />
            <polygon fill="#1f6f5c" points="88.8,136 143.8,136 119.9,178 64.9,178" />
          </svg>
        </div>
      ),
      { width: SIZE, height: SIZE },
    ).arrayBuffer(),
  );
  // Contenedor ICO con una sola imagen PNG: cabecera de 6 bytes + entrada de 16 bytes + datos.
  const ico = new Uint8Array(22 + png.length);
  const view = new DataView(ico.buffer);
  view.setUint16(2, 1, true); // tipo: icono
  view.setUint16(4, 1, true); // una imagen
  ico[6] = SIZE;
  ico[7] = SIZE;
  view.setUint16(10, 1, true); // planos
  view.setUint16(12, 32, true); // bits por píxel
  view.setUint32(14, png.length, true); // tamaño de los datos
  view.setUint32(18, 22, true); // desplazamiento de los datos
  ico.set(png, 22);
  return new Response(ico, { headers: { "Content-Type": "image/x-icon", "Cache-Control": "public, max-age=86400" } });
}
