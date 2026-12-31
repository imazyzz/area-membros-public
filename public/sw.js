// Service worker: makes the member area installable and shows Web Push notifications.
// Payload (JSON): { "title": string, "body"?: string, "url"?: path, "icon"?: path } (same-origin, never "//host").
const samePath = (v) => typeof v === "string" && /^\/(?![/\\])/.test(v);
self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { title: event.data ? event.data.text() : "" };
  }
  if (!data.title) return;
  event.waitUntil(
    self.registration.showNotification(data.title, {
      body: data.body || "",
      icon: samePath(data.icon) ? data.icon : undefined,
      data: { url: samePath(data.url) ? data.url : "/" },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = event.notification.data?.url || "/";
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((windows) => {
      const open = windows.find((w) => new URL(w.url).origin === self.location.origin);
      return open ? open.focus().then((w) => w.navigate(url)) : self.clients.openWindow(url);
    }),
  );
});
