// Service worker pentru notificările din agenda Better Call Gașcu
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));
self.addEventListener("push", (event) => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch (e) { data = { body: event.data ? event.data.text() : "" }; }
  event.waitUntil(self.registration.showNotification(data.title || "💈 Better Call Gașcu", {
    body: data.body || "Ai o programare nouă.",
    icon: "/icon-192.png",
    badge: "/icon-192.png",
    data: { url: data.url || "/admin" },
    tag: "programare-" + Date.now(),
  }));
});
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || "/admin";
  event.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((list) => {
    for (const c of list) { if (c.url.includes("/admin") && "focus" in c) return c.focus(); }
    return self.clients.openWindow(url);
  }));
});
