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

// How long (ms) to wait for the web app to confirm it handled a navigate message.
const NAVIGATE_ACK_TIMEOUT = 500

/**
 * Ask an open window to navigate without a full reload (see app/app.vue).
 * Resolves true only if the app acknowledged it: windows without the app listener
 * (for instance server-rendered pages) never answer.
 */
const requestNavigate = (client, path) =>
    new Promise((resolve) => {
        const channel = new MessageChannel()
        const timer = setTimeout(() => resolve(false), NAVIGATE_ACK_TIMEOUT)
        channel.port1.onmessage = () => {
            clearTimeout(timer)
            resolve(true)
        }
        client.postMessage({type: "navigate", path: path}, [channel.port2])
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
                if (targetUrl.origin === self.location.origin) {
                    if (await requestNavigate(existing, targetUrl.pathname + targetUrl.search)) {
                        return
                    }
                    // No app listener answered: navigate the window itself (only works for controlled windows).
                    try {
                        if (await existing.navigate(targetUrl.href)) {
                            return
                        }
                    } catch {}
                }
            }

            return self.clients.openWindow(targetUrl.href)
        })()
    )
})
