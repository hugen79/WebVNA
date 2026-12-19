// WebVNA service worker: installable PWA + offline app shell.
// The JS/CSS bundles are content-hashed, so cache-first for those is safe; a new deploy
// ships a new hash and the network-first navigation picks up the fresh index.html.

const CACHE = "webvna-v3";
const PRECACHE = [
  "./",
  "./index.html",
  "./manifest.webmanifest",
  "./favicon.svg",
  "./icon-192.png",
  "./icon-512.png",
  "./apple-touch-icon.png",
  "./help/index.html",
  "./help/help.css?v=1.3.0",
  "./help/manual-en.js?v=1.3.0",
  "./help/manual-zh.js?v=1.3.0",
  "./help/manual-es.js?v=1.3.0",
  "./help/manual-fr.js?v=1.3.0",
  "./help/manual-pt.js?v=1.3.0",
  "./help/manual-ru.js?v=1.3.0",
  "./help/manual-ja.js?v=1.3.0",
  "./help/manual-ko.js?v=1.3.0",
  "./help/manual-de.js?v=1.3.0",
  "./help/manual-pl.js?v=1.3.0",
  "./help/manual-uk.js?v=1.3.0",
  "./help/manual-nl.js?v=1.3.0",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(PRECACHE))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  // Document navigations: network-first so a new deployment loads; offline falls back
  // to the cached app shell.
  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response.ok) {
            const copy = response.clone();
            // Cache the page under its own URL (minus the ?lang= query) so an offline visit to
            // /help/ falls back to the manual instead of overwriting the app shell.
            const key = request.url.split("?")[0];
            caches.open(CACHE).then((cache) => cache.put(key, copy));
          }
          return response;
        })
        .catch(() =>
          caches.match(request, { ignoreSearch: true }).then((hit) => hit || caches.match("./index.html"))
        )
    );
    return;
  }

  // Same-origin static assets (hashed JS/CSS, icons, manifest): cache-first.
  if (new URL(request.url).origin === self.location.origin) {
    event.respondWith(
      caches.match(request).then((cached) => {
        if (cached) return cached;
        return fetch(request).then((response) => {
          if (response.ok) {
            const copy = response.clone();
            caches.open(CACHE).then((cache) => cache.put(request, copy));
          }
          return response;
        });
      })
    );
  }
});
