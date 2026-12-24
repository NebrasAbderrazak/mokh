// El Mokh service worker: web push for reminders, plus an offline fallback page.
const CACHE = "mokh-v3";
// Paths are relative to where this worker lives (/app/), so it works under any base path.
const SCOPE = self.registration.scope.replace(/\/?$/, "/"); // "/app" -> "/app/" so relative URLs resolve inside it
const OFFLINE = new URL("offline.html", SCOPE).href;

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.add(OFFLINE)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()),
  );
});

// Pages always come from the network (your data is never cached); offline shows a small page.
self.addEventListener("fetch", (e) => {
  if (e.request.mode !== "navigate") return;
  e.respondWith(fetch(e.request).catch(() => caches.match(OFFLINE)));
});

self.addEventListener("push", (e) => {
  let p = { title: "El Mokh", body: "", url: "" };
  try { p = { ...p, ...e.data.json() }; } catch { if (e.data) p.body = e.data.text(); }
  e.waitUntil(
    self.registration.showNotification(p.title, {
      body: p.body,
      tag: p.tag,
      icon: new URL("brand/icon-192.png", SCOPE).href,
      badge: new URL("brand/badge-96.png", SCOPE).href,
      data: { url: p.url || "" },
    }),
  );
});

self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const url = new URL(e.notification.data?.url || "", SCOPE).href;
  e.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((list) => {
      for (const c of list) if (c.url.startsWith(self.registration.scope)) { c.navigate(url); return c.focus(); }
      return self.clients.openWindow(url);
    }),
  );
});
