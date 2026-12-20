// stoareads.com's service worker: only phone notifications (app/src/push.js sends them; Settings turns them on). It
// shows what arrives, and a tap opens the club page it is about. It caches nothing, so every page loads as it always
// did. Adapted from Venn's public/sw.js (the owner's Venn repo).

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));

self.addEventListener("push", (e) => {
  let m;
  try {
    m = e.data?.json() || {};
  } catch {
    m = { body: e.data?.text() || "" };
  }
  e.waitUntil(
    self.registration.showNotification(m.title || "Stoa", {
      body: m.body || "",
      tag: m.tag, // one gathering's newest news replaces its last
      renotify: Boolean(m.tag),
      icon: "/img/icon-192.png",
      data: { url: m.url || "/clubs" },
    }),
  );
});

// A tap: back to that page if it's open, or open it. Only this site's own addresses.
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  let url = new URL("/clubs", self.location.origin);
  try {
    const asked = new URL(
      e.notification.data?.url || "/clubs",
      self.location.origin,
    );
    if (asked.origin === self.location.origin) url = asked;
  } catch {}
  e.waitUntil(
    self.clients
      .matchAll({ type: "window", includeUncontrolled: true })
      .then((open) => {
        const tab = open.find((c) => c.url.split("#")[0] === url.href);
        return tab ? tab.focus() : self.clients.openWindow(url.href);
      }),
  );
});
