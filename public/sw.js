/*
 * Service worker mínimo de Asesoría Fiscal Digital (PWA instalable).
 *
 * Qué hace:
 *  - Precachea SOLO la página sin conexión (/offline/) y los estáticos propios que esa página usa
 *    (/_next/static/..., hojas de estilo y tipografías). Las peticiones del precacheo van SIN credenciales.
 *  - Navegación: red primero; si no hay red, muestra /offline/.
 *  - Estáticos precacheados: primero la caché (son ficheros con hash, inmutables).
 *
 * Qué NO hace, a propósito:
 *  - No guarda ninguna página ni respuesta de navegación en caché (ninguna respuesta con sesión puede quedar guardada).
 *  - No toca /app, /api, /admin, /acceso, /registro, /recuperar, /auth ni /precios más que para mostrar /offline/ cuando
 *    no hay red: sus respuestas nunca se almacenan ni se sirven desde caché.
 *  - No intercepta peticiones POST (formularios, acciones de servidor, webhooks) ni de otros orígenes.
 */
const CACHE_PREFIX = "afd-sw-";
const CACHE = `${CACHE_PREFIX}v1`;
const OFFLINE_URL = "/offline/";

// Rutas con sesión o datos personales: jamás se sirven ni se guardan desde la caché del service worker.
const NEVER_CACHE = /^\/(app|api|admin|acceso|registro|recuperar|auth|precios)(\/|$)/i;
// Solo se sirven desde caché estáticos propios.
const STATIC_OK = /^\/(_next\/static\/|favicon\.svg$|icons\/)/;

function staticUrlsIn(text) {
  const found = new Set();
  const re = /(?:src|href)=["'](\/_next\/static\/[^"'?#]+)/g;
  let m;
  while ((m = re.exec(text))) found.add(m[1]);
  return found;
}

function cssAssetUrlsIn(text) {
  const found = new Set();
  const re = /url\(["']?(\/_next\/static\/[^"')?#]+)/g;
  let m;
  while ((m = re.exec(text))) found.add(m[1]);
  return found;
}

async function precache() {
  const cache = await caches.open(CACHE);
  const res = await fetch(OFFLINE_URL, { cache: "reload", credentials: "omit" });
  if (!res.ok) throw new Error("offline page not available");
  const html = await res.clone().text();
  await cache.put(OFFLINE_URL, res);
  const urls = staticUrlsIn(html);
  for (const url of urls) {
    try {
      const r = await fetch(url, { credentials: "omit" });
      if (!r.ok) continue;
      await cache.put(url, r.clone());
      // Las tipografías y otros recursos que cita la hoja de estilo.
      if (url.endsWith(".css")) for (const asset of cssAssetUrlsIn(await r.text())) {
        try {
          const a = await fetch(asset, { credentials: "omit" });
          if (a.ok) await cache.put(asset, a);
        } catch {
          /* un recurso que falla no impide instalar */
        }
      }
    } catch {
      /* ídem */
    }
  }
}

self.addEventListener("install", (event) => {
  event.waitUntil(precache().then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith(CACHE_PREFIX) && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  if (req.mode === "navigate") {
    // Red primero. Nunca se guarda la respuesta; sin red, página sin conexión.
    event.respondWith(fetch(req).catch(async () => (await caches.match(OFFLINE_URL)) || Response.error()));
    return;
  }

  if (NEVER_CACHE.test(url.pathname) || !STATIC_OK.test(url.pathname)) return;
  event.respondWith(caches.match(req).then((hit) => hit || fetch(req)));
});
