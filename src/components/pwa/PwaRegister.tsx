"use client";

import { useEffect } from "react";

/**
 * Registra el service worker (/sw.js, alcance «/») una vez cargada la página. Es un componente empaquetado
 * (sin script en línea): en las rutas con CSP estricta lo ejecuta Next con su nonce. Solo en producción y solo si
 * el navegador lo admite (requiere HTTPS o localhost). Un fallo no afecta a la web.
 */
export function PwaRegister() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;
    const register = () => {
      navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch(() => {
        /* sin service worker la web funciona igual (solo faltaría la página sin conexión) */
      });
    };
    if (document.readyState === "complete") register();
    else {
      window.addEventListener("load", register, { once: true });
      return () => window.removeEventListener("load", register);
    }
  }, []);
  return null;
}
