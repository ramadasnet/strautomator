// Strautomator PWA service worker: displays Web Push notifications and opens their target page when tapped.
// No fetch handler: the web app always loads fresh data from the network.

self.addEventListener("install", () => self.skipWaiting())
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()))

self.addEventListener("push", (event) => {
    let data = {}
    try {
        data = event.data ? event.data.json() : {}
    } catch {}

    event.waitUntil(
        self.registration.showNotification(data.title || "Strautomator", {
            body: data.body || "",
            tag: data.tag,
            renotify: !!data.tag,
            icon: "/icon-192.png",
            badge: "/badge-96.png",
            data: {url: data.url || "/account/notifications"}
        })
    )
})

self.addEventListener("notificationclick", (event) => {
    event.notification.close()
    const targetUrl = new URL(event.notification.data?.url || "/account/notifications", self.location.origin)

    event.waitUntil(
        (async () => {
            const windows = await self.clients.matchAll({type: "window", includeUncontrolled: true})
            const existing = windows.find((c) => new URL(c.url).origin === self.location.origin)

            if (existing) {
                await existing.focus()
                // Open Strautomator window navigates without a full reload (see app/app.vue).
                if (targetUrl.origin === self.location.origin) {
                    existing.postMessage({type: "navigate", path: targetUrl.pathname + targetUrl.search})
                    return
                }
            }

            return self.clients.openWindow(targetUrl.href)
        })()
    )
})
