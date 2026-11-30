import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Asesoría Fiscal Digital",
    short_name: "Fiscal Digital",
    description: "Tus impuestos, bajo control.",
    start_url: "/app/",
    scope: "/",
    display: "standalone",
    background_color: "#f6f7f5",
    theme_color: "#1f6f5c",
    lang: "es",
    icons: [
      { src: "/icons/192", sizes: "192x192", type: "image/png" },
      { src: "/icons/512", sizes: "512x512", type: "image/png" },
      { src: "/icons/maskable-512", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
