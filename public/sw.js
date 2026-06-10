/* Space Case service worker.
 *
 * Scope: app shell offline support + web push. Deliberately conservative — it
 * NEVER touches Convex (realtime WebSocket / HTTP), auth, the AI gateway, or
 * Cloudflare RealtimeKit media, so live data and voice/video are unaffected.
 *
 * CACHE_VERSION is STAMPED WITH THE GIT SHA at deploy time by
 * scripts/stamp-sw.mjs (wired into the Vercel build command) — every deploy
 * ships byte-different sw.js, which is what triggers the browser's update
 * flow (install → activate purges old caches → claim → the registrar's
 * controllerchange reload). The committed value below is only the local-dev
 * placeholder; do NOT rely on bumping it by hand.
 */
const CACHE_VERSION = "dev";
const PRECACHE = `spacecase-precache-${CACHE_VERSION}`;
const RUNTIME = `spacecase-runtime-${CACHE_VERSION}`;
const OFFLINE_URL = "/offline.html";

// On localhost we keep push working but DON'T intercept fetches, so the runtime
// cache never serves stale Turbopack chunks and fights HMR.
const DEV =
  self.location.hostname === "localhost" ||
  self.location.hostname === "127.0.0.1" ||
  self.location.hostname.endsWith(".local");

// Brand-stable assets that always exist and are safe to serve cold.
const PRECACHE_URLS = [
  OFFLINE_URL,
  "/icon.svg",
  "/icon-192.png",
  "/icon-512.png",
  "/badge-96.png",
  "/manifest.webmanifest",
];

// Hosts we must never intercept (realtime, auth, media, AI). Matched as
// suffixes against the request hostname.
const BYPASS_HOST_SUFFIXES = [
  "convex.cloud",
  "convex.site",
  "clerk.com",
  "cloudflare.com",
  "realtime.cloudflare.com",
  "rtk.realtime.cloudflare.com",
  "ai-gateway.vercel.sh",
  "gateway.ai.vercel.app",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(PRECACHE);
      // Resilient precache: cache.addAll() is ATOMIC — a single 404 rejects the
      // whole install, which silently blocks EVERY future SW update. Add each
      // URL independently so one missing asset can never wedge the worker.
      await Promise.allSettled(PRECACHE_URLS.map((u) => cache.add(u)));
      // Activate this version immediately instead of waiting for all tabs to
      // close (paired with clients.claim() below → seamless auto-update).
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter((k) => k !== PRECACHE && k !== RUNTIME)
          .map((k) => caches.delete(k)),
      );
      // Take control of open clients so updates apply without a hard reload.
      await self.clients.claim();
    })(),
  );
});

// Let the page tell a waiting worker to activate immediately.
self.addEventListener("message", (event) => {
  if (event.data === "SKIP_WAITING" || event.data?.type === "SKIP_WAITING") {
    self.skipWaiting();
  }
});

function shouldBypass(request, url) {
  if (request.method !== "GET") return true;
  if (url.protocol !== "http:" && url.protocol !== "https:") return true;
  // Cross-origin realtime/auth/media/AI endpoints.
  if (BYPASS_HOST_SUFFIXES.some((h) => url.hostname.endsWith(h))) return true;
  // Server-Sent Events / streaming responses.
  if (request.headers.get("accept")?.includes("text/event-stream")) return true;
  // Range requests (audio/video scrubbing) must hit the network directly.
  if (request.headers.has("range")) return true;
  // WorkOS AuthKit OAuth routes (/auth/sign-in, /auth/sign-up, /auth/callback)
  // MUST be handled natively by the browser: they rely on 3xx redirects that
  // carry Set-Cookie (the PKCE verifier). If the SW intercepts the navigation,
  // its fetch() follows the redirect internally and the Set-Cookie is dropped —
  // the callback then fails with "Auth cookie missing".
  if (url.pathname.startsWith("/auth/")) return true;
  // Never let the worker cache/serve its own script or the manifest — those
  // must always be fetched fresh so update checks see new versions.
  if (url.pathname === "/sw.js" || url.pathname === "/manifest.webmanifest") return true;
  // Next.js data/server-action & API traffic — always live.
  if (url.pathname.startsWith("/api/")) return true;
  if (url.pathname.startsWith("/_next/data/")) return true;
  if (url.searchParams.has("_rsc")) return true;
  return false;
}

function isStaticAsset(url) {
  return (
    url.pathname.startsWith("/_next/static/") ||
    /\.(?:js|css|woff2?|ttf|otf|png|jpg|jpeg|gif|svg|webp|avif|ico)$/i.test(
      url.pathname,
    )
  );
}

// Stale-while-revalidate: serve cache instantly, refresh in the background.
async function staleWhileRevalidate(request) {
  const cache = await caches.open(RUNTIME);
  const cached = await cache.match(request);
  const network = fetch(request)
    .then((response) => {
      if (response && response.status === 200 && response.type === "basic") {
        cache.put(request, response.clone());
      }
      return response;
    })
    .catch(() => undefined);
  return cached || network || fetch(request);
}

// Network-first for navigations, with an offline fallback page.
async function navigationHandler(request) {
  try {
    const response = await fetch(request);
    return response;
  } catch {
    const cache = await caches.open(PRECACHE);
    const offline = await cache.match(OFFLINE_URL);
    return (
      offline ||
      new Response("You are offline.", {
        status: 503,
        headers: { "Content-Type": "text/plain" },
      })
    );
  }
}

self.addEventListener("fetch", (event) => {
  if (DEV) return; // dev: never intercept — keeps HMR + live data clean

  const { request } = event;
  const url = new URL(request.url);

  if (shouldBypass(request, url)) return; // let the browser handle it

  if (request.mode === "navigate") {
    event.respondWith(navigationHandler(request));
    return;
  }

  if (url.origin === self.location.origin && isStaticAsset(url)) {
    event.respondWith(staleWhileRevalidate(request));
  }
});

// ---------------------------------------------------------------------------
// Web Push
// ---------------------------------------------------------------------------

self.addEventListener("push", (event) => {
  let payload = {};
  try {
    payload = event.data ? event.data.json() : {};
  } catch {
    payload = { title: "Space Case", body: event.data?.text() ?? "" };
  }

  const title = payload.title || "Space Case";
  const options = {
    body: payload.body || "",
    icon: payload.icon || "/icon-192.png",
    // Monochrome/transparent badge for the Android status bar.
    badge: payload.badge || "/badge-96.png",
    tag: payload.tag,
    renotify: Boolean(payload.tag),
    vibrate: [80, 40, 80],
    data: {
      url: payload.url || "/command-center",
      ...(payload.data || {}),
    },
  };

  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const targetUrl = event.notification.data?.url || "/command-center";

  event.waitUntil(
    (async () => {
      const allClients = await self.clients.matchAll({
        type: "window",
        includeUncontrolled: true,
      });
      // Focus an existing tab if one is already open.
      for (const client of allClients) {
        const clientUrl = new URL(client.url);
        if (clientUrl.origin === self.location.origin && "focus" in client) {
          await client.focus();
          if ("navigate" in client) {
            try {
              await client.navigate(targetUrl);
            } catch {
              /* navigation may be blocked cross-origin; focus is enough */
            }
          }
          return;
        }
      }
      if (self.clients.openWindow) {
        await self.clients.openWindow(targetUrl);
      }
    })(),
  );
});

// Best-effort re-subscribe if the browser rotates the subscription.
self.addEventListener("pushsubscriptionchange", (event) => {
  const applicationServerKey =
    event.oldSubscription?.options?.applicationServerKey;
  if (!applicationServerKey) return;
  event.waitUntil(
    self.registration.pushManager
      .subscribe({ userVisibleOnly: true, applicationServerKey })
      .then((subscription) =>
        self.clients
          .matchAll({ includeUncontrolled: true })
          .then((clients) =>
            clients.forEach((c) =>
              c.postMessage({
                type: "PUSH_SUBSCRIPTION_CHANGED",
                subscription: subscription.toJSON(),
              }),
            ),
          ),
      )
      .catch(() => {}),
  );
});
