// Shows Web Push notifications and opens the right page when one is clicked.
self.addEventListener("push", (event) => {
  let d = {};
  try {
    d = event.data ? event.data.json() : {};
  } catch {
    d = { title: event.data ? event.data.text() : "Lạc" };
  }
  event.waitUntil(
    self.registration.showNotification(d.title || "Lạc", {
      body: d.body || "",
      tag: d.tag || undefined,
      data: { link: d.link || "/", approve: d.approve, workspace: d.workspace },
      icon: "/icon-192.png",
      // Refusing needs a reason, so that is done in the app.
      actions: d.approve ? [{ action: "approve", title: "Duyệt" }, { action: "open", title: "Mở xem" }] : [],
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const { approve, workspace } = event.notification.data || {};
  if (event.action === "approve" && approve) {
    event.waitUntil(decide(approve, workspace, event.notification));
    return;
  }
  const url = new URL(event.notification.data?.link || "/", self.location.origin).href;
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((tabs) => {
      const tab = tabs.find((t) => t.url.startsWith(self.location.origin));
      if (tab) return tab.focus().then(() => tab.navigate(url));
      return self.clients.openWindow(url);
    }),
  );
});

// The API checks the session and the right to approve, exactly as when the button in the app is used.
async function decide(id, workspace, note) {
  const res = await fetch(`/api/v1/approval/requests/${id}/action`, {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json", "X-Workspace-Id": workspace },
    body: JSON.stringify({ action: "approve" }),
  }).catch(() => null);
  await self.registration.showNotification(res && res.ok ? "Đã duyệt" : "Chưa duyệt được, chạm để mở", {
    body: note.title,
    tag: note.tag || undefined,
    data: { link: note.data.link },
    icon: "/icon-192.png",
  });
}
