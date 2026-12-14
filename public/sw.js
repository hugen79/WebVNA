// WebVNA service worker: installable PWA + offline app shell.
// The JS/CSS bundles are content-hashed, so cache-first for those is safe; a new deploy
// ships a new hash and the network-first navigation picks up the fresh index.html.

const CACHE = "webvna-v2";
const PRECACHE = [
  "./",
  "./index.html",
  "./manifest.webmanifest",
  "./favicon.svg",
  "./icon-192.png",
  "./icon-512.png",
  "./apple-touch-icon.png",
  "./help/index.html",
  "./help/help.css",
  "./help/manual-en.js",
  "./help/manual-zh.js",
  "./help/manual-es.js",
  "./help/manual-fr.js",
  "./help/manual-pt.js",
  "./help/manual-ru.js",
  "./help/manual-ja.js",
  "./help/manual-ko.js",
  "./help/manual-de.js",
  "./help/manual-pl.js",
  "./help/manual-uk.js",
  "./help/manual-nl.js",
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
