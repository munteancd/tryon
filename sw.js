const CACHE = "tryon-v3"; // bump on every change
const SHARE_CACHE = "tryon-share"; // holds an Android-shared image until the app reads it
const SHELL = [
  "./index.html", "./app.js", "./styles.css", "./manifest.webmanifest",
];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)));
  self.skipWaiting();
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((k) => k !== CACHE && k !== SHARE_CACHE)
          .map((k) => caches.delete(k))
      )
    )
  );
});

self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);

  // Android Share Target: the manifest posts the shared image here. GitHub Pages
  // can't handle POST, so we intercept it, stash the file, and redirect into the
  // app, which reads it from SHARE_CACHE on load (?shared).
  if (e.request.method === "POST" && url.pathname.endsWith("/share-target")) {
    e.respondWith((async () => {
      try {
        const form = await e.request.formData();
        const file = form.get("image");
        if (file) {
          const cache = await caches.open(SHARE_CACHE);
          await cache.put(
            "shared-image",
            new Response(file, { headers: { "Content-Type": file.type || "image/jpeg" } })
          );
        }
      } catch (_) {}
      return Response.redirect("./?shared=1", 303);
    })());
    return;
  }

  // Never cache cross-origin (the Modal endpoint) — always go to network.
  if (url.origin !== location.origin) return;
  e.respondWith(caches.match(e.request).then((r) => r || fetch(e.request)));
});
