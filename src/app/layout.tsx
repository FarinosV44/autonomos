import type { Metadata, Viewport } from "next";
import "./globals.css";
import { SITE } from "@/content/site";

export const metadata: Metadata = {
  metadataBase: new URL(SITE.url),
  title: { default: `${SITE.brand} · Asesoría fiscal online para autónomos`, template: `%s · ${SITE.brand}` },
  description: SITE.description,
  applicationName: SITE.brand,
  openGraph: { type: "website", locale: "es_ES", siteName: SITE.brand },
  twitter: { card: "summary_large_image" },
  icons: { icon: [{ url: "/favicon.svg", type: "image/svg+xml" }], apple: "/icons/180" },
  robots: SITE.isProduction ? undefined : { index: false, follow: false },
};

export const viewport: Viewport = {
  themeColor: "#1f6f5c",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="es">
      <body className="min-h-dvh antialiased">{children}</body>
    </html>
  );
}
