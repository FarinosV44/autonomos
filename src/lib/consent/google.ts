/**
 * Google Tag Manager con Consent Mode v2 en modo AVANZADO (decisión del titular, 2026-12-01).
 *
 * Reglas (LSSI art. 22.2 + RGPD):
 *  - gtm.js se carga en las páginas públicas aunque no haya elección, con todo denegado por defecto: sin consentimiento
 *    las etiquetas de Google no escriben ni leen cookies (pueden enviar pings sin cookies). Lo explica la política de cookies.
 *  - El consentimiento por defecto se encola SIEMPRE antes de que exista gtm.js.
 *  - Sin script en línea ni iframe `<noscript>` de GTM (cargaría sin consentimiento): todo sale de este módulo
 *    empaquetado. Con CSP estricta ('strict-dynamic') el script que crea nuestro código con nonce queda permitido.
 *  - Alcance: nunca en /app, /admin, /acceso, /registro, /recuperar, /aceptar-condiciones ni /auth
 *    (datos financieros y flujos de autenticación; ver isAnalyticsExcludedPath). Lo decide CookieConsent.
 *
 * El controlador no toca el DOM: recibe un entorno inyectable (tests) y el navegador usa `browserEnv`.
 */
import type { ConsentChoice } from "./consent";

export const GTM_ID = "GTM-TWMZ6G7B";
export const GTM_SRC = `https://www.googletagmanager.com/gtm.js?id=${GTM_ID}`;

type ConsentState = "granted" | "denied";

export const CONSENT_DEFAULT = {
  ad_storage: "denied",
  ad_user_data: "denied",
  ad_personalization: "denied",
  analytics_storage: "denied",
  functionality_storage: "granted",
  security_storage: "granted",
  wait_for_update: 500,
} as const;

export function consentUpdateFor(choice: ConsentChoice): Record<string, ConsentState> {
  const ads: ConsentState = choice.marketing ? "granted" : "denied";
  return {
    ad_storage: ads,
    ad_user_data: ads,
    ad_personalization: ads,
    analytics_storage: choice.analytics ? "granted" : "denied",
  };
}

/** ¿Ha concedido el visitante alguna categoría opcional? (GTM se carga siempre en modo avanzado de Consent Mode v2: sin consentimiento, las etiquetas de Google no guardan cookies). */
export function shouldLoadGtm(choice: ConsentChoice | null): boolean {
  return choice !== null && (choice.analytics || choice.marketing);
}

export interface GoogleEnv {
  /** gtag(...): empuja un objeto `arguments` al dataLayer, como exige GTM. */
  gtag: (...args: unknown[]) => void;
  /** Empuja un evento plano al dataLayer. */
  pushData: (data: Record<string, unknown>) => void;
  loadScript: (src: string) => void;
  /** Borra las cookies de Google de las categorías indicadas (true = borrar), al no haber consentimiento. */
  purgeCookies: (which: ConsentChoice) => void;
  now: () => number;
}

export function createGoogleConsent(env: GoogleEnv) {
  let defaulted = false;
  let loaded = false;

  function init() {
    if (defaulted) return;
    defaulted = true;
    env.gtag("consent", "default", { ...CONSENT_DEFAULT });
  }

  function load() {
    if (loaded) return;
    loaded = true;
    env.gtag("js", new Date(env.now()));
    env.pushData({ "gtm.start": env.now(), event: "gtm.js" });
    env.loadScript(GTM_SRC);
  }

  /** Aplica una elección (o ninguna: null = aún sin decidir). */
  function apply(choice: ConsentChoice | null) {
    // Consent Mode v2 «avanzado» (decisión del titular, 2026-12-01): GTM se carga en todas las páginas públicas con
    // todo denegado por defecto; las etiquetas de Google no escriben cookies hasta que el visitante acepta.
    init();
    // Con una elección ya guardada, el «update» va ANTES del evento gtm.js: si no, la etiqueta de GA4 se dispara con la
    // carga de GTM todavía con todo denegado (gcs=G100) aunque el visitante haya aceptado.
    if (choice !== null) env.gtag("consent", "update", consentUpdateFor(choice));
    load();
    if (choice === null) return;
    if (!choice.analytics || !choice.marketing) env.purgeCookies({ analytics: !choice.analytics, marketing: !choice.marketing });
  }

  return { init, apply, isLoaded: () => loaded };
}

/* ---- Entorno real del navegador ---- */

declare global {
  interface Window {
    dataLayer?: unknown[];
    gtag?: (...args: unknown[]) => void;
  }
}

// Cookies de Google (analítica y publicidad) que se eliminan si se retira el consentimiento.
const ANALYTICS_COOKIE = /^(_ga|_ga_.+|_gid|_gat.*|_gaexp|FPID|FPLC)$/;
const ADS_COOKIE = /^(_gcl_.+|_gac_.+)$/;

function domainCandidates(hostname: string): Array<string | undefined> {
  const parts = hostname.split(".");
  const out: Array<string | undefined> = [undefined];
  for (let i = 0; i < parts.length - 1; i++) out.push(parts.slice(i).join("."), `.${parts.slice(i).join(".")}`);
  return out;
}

export const browserEnv: GoogleEnv = {
  gtag: (...args) => {
    window.dataLayer = window.dataLayer || [];
    // GTM exige objetos `arguments` en el dataLayer: un array normal no se interpreta como comando gtag.
    window.gtag =
      window.gtag ||
      function gtag() {
        (window.dataLayer as unknown[]).push(arguments);
      };
    window.gtag(...args);
  },
  pushData: (data) => {
    window.dataLayer = window.dataLayer || [];
    window.dataLayer.push(data);
  },
  loadScript: (src) => {
    const s = document.createElement("script");
    s.async = true;
    s.src = src;
    document.head.appendChild(s);
  },
  purgeCookies: (which) => {
    const domains = domainCandidates(location.hostname);
    for (const pair of document.cookie.split(";")) {
      const name = pair.split("=")[0].trim();
      if (!((which.analytics && ANALYTICS_COOKIE.test(name)) || (which.marketing && ADS_COOKIE.test(name)))) continue;
      for (const domain of domains) {
        document.cookie = `${name}=; Max-Age=0; Path=/; SameSite=Lax${domain ? `; Domain=${domain}` : ""}`;
      }
    }
  },
  now: () => Date.now(),
};

let singleton: ReturnType<typeof createGoogleConsent> | undefined;
/** Controlador único del navegador (idempotente aunque React monte el componente dos veces). */
export function googleConsent() {
  singleton ??= createGoogleConsent(browserEnv);
  return singleton;
}
