import type { Metadata, Viewport } from "next";
import "./globals.css";
import { ConversionTracker } from "@/components/consent/ConversionTracker";
import { CookieConsent } from "@/components/consent/CookieConsent";
import { PwaRegister } from "@/components/pwa/PwaRegister";
import { SITE } from "@/content/site";

export const metadata: Metadata = {
  metadataBase: new URL(SITE.url),
  title: { default: `${SITE.brand} · Asesoría fiscal online para autónomos`, template: `%s · ${SITE.brand}` },
  description: SITE.description,
  applicationName: SITE.brand,
  openGraph: { type: "website", locale: "es_ES", siteName: SITE.brand },
  twitter: { card: "summary_large_image" },
  // iOS: icono de pantalla de inicio (apple-touch-icon) y modo de aplicación a pantalla completa.
  appleWebApp: { capable: true, title: "Fiscal Digital", statusBarStyle: "default" },
  formatDetection: { telephone: false },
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
      <body className="min-h-dvh antialiased">
        {/* Aviso de cookies + Google Tag Manager tras consentimiento. Componente de cliente: no vuelve dinámicas las rutas.
            Va antes del contenido para ser lo primero en el orden de tabulación (el aviso es de posición fija). */}
        <CookieConsent />
        <ConversionTracker />
        {children}
        <PwaRegister />
      </body>
    </html>
  );
}
