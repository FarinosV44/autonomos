import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/app/",
    name: "Asesoría Fiscal Digital",
    short_name: "Fiscal Digital",
    description: "Tus impuestos, bajo control.",
    start_url: "/app/",
    scope: "/",
    display: "standalone",
    background_color: "#f6f7f5",
    theme_color: "#1f6f5c",
    lang: "es",
    categories: ["finance", "business", "productivity"],
    shortcuts: [
      { name: "Resumen", short_name: "Resumen", description: "Tu dinero frente a Hacienda", url: "/app/", icons: [{ src: "/icons/192", sizes: "192x192", type: "image/png" }] },
      { name: "Escanear factura o ticket", short_name: "Escanear", description: "Haz una foto de un ticket o una factura", url: "/app/documentos/escanear/", icons: [{ src: "/icons/192", sizes: "192x192", type: "image/png" }] },
      { name: "Ingresos y gastos", short_name: "Facturas", description: "Registrar una factura", url: "/app/facturas/", icons: [{ src: "/icons/192", sizes: "192x192", type: "image/png" }] },
      { name: "Calendario fiscal", short_name: "Plazos", description: "Próximos plazos de Hacienda", url: "/calendario-fiscal/", icons: [{ src: "/icons/192", sizes: "192x192", type: "image/png" }] },
    ],
    icons: [
      { src: "/icons/192", sizes: "192x192", type: "image/png" },
      { src: "/icons/512", sizes: "512x512", type: "image/png" },
      { src: "/icons/maskable-512", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
