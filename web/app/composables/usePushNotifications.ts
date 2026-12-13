// Strautomator Web: Web Push notifications composable

/**
 * Deterministic device ID matching core/src/notifications/push.ts (first 24 hex chars of SHA-256).
 */
const getDeviceId = async (subscription: PushSubscription): Promise<string> => {
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(subscription.endpoint))
    return [...new Uint8Array(digest)]
        .map((b) => b.toString(16).padStart(2, "0"))
        .join("")
        .slice(0, 24)
}

/**
 * Decode a base64url VAPID public key into bytes for pushManager.subscribe.
 */
const decodeBase64Url = (value: string): Uint8Array<ArrayBuffer> => {
    const base64 = value.replace(/-/g, "+").replace(/_/g, "/")
    const raw = atob(base64 + "=".repeat((4 - (base64.length % 4)) % 4))
    const bytes = new Uint8Array(raw.length)
    for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i)
    return bytes
}

/**
 * Whether this browser can receive Web Push notifications.
 */
export const isPushSupported = (): boolean => {
    return import.meta.client && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window
}

/**
 * Whether the app is currently running as an installed standalone PWA.
 */
export const isStandalonePwa = (): boolean => {
    return import.meta.client && (window.matchMedia("(display-mode: standalone)").matches || (navigator as any).standalone === true)
}

/**
 * Whether the current browser is on iOS / iPadOS (where Web Push requires Home Screen installation).
 */
export const isIosDevice = (): boolean => {
    // iPadOS 13+ Safari reports a desktop Mac user agent, so also detect touch-capable "MacIntel".
    return import.meta.client && (/iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1))
}

/**
 * Current browser push subscription, if any.
 */
const getCurrentSubscription = async (): Promise<PushSubscription | null> => {
    if (!isPushSupported()) return null
    const registration = await navigator.serviceWorker.getRegistration("/")
    return (await registration?.pushManager.getSubscription()) ?? null
}

/**
 * Manage Web Push notifications on the current browser or installed PWA device.
 */
export const usePushNotifications = () => {
    const api = useApi()
    const {user} = useUser()

    /**
     * Save a browser push subscription on the server.
     */
    const save = async (subscription: PushSubscription): Promise<void> => {
        const {endpoint, keys} = subscription.toJSON()
        await api(`/api/notifications/${user.value.id}/push`, {method: "PUT", body: {endpoint, keys}})
    }

    /**
     * Create a fresh browser push subscription (replacing any stale one) and save it on the server.
     */
    const subscribeFresh = async (): Promise<PushSubscription> => {
        await navigator.serviceWorker.register("/sw.js", {scope: "/"})
        const registration = await navigator.serviceWorker.ready
        const {publicKey} = await api<{publicKey: string}>(`/api/notifications/${user.value.id}/push/key`)
        const existing = await registration.pushManager.getSubscription()
        const previousDeviceId = existing ? await getDeviceId(existing) : null

        // Replace any existing subscription so a stale endpoint or rotated VAPID key is not reused.
        if (existing) {
            await existing.unsubscribe().catch(() => {})
        }

        const subscription = await registration.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey: decodeBase64Url(publicKey)
        })

        try {
            await save(subscription)
        } catch (ex) {
            await subscription.unsubscribe().catch(() => {})
            throw ex
        }

        // Best-effort removal of the superseded server record when the push service issued a new endpoint.
        if (previousDeviceId && previousDeviceId != (await getDeviceId(subscription))) {
            await api(`/api/notifications/${user.value.id}/push/${previousDeviceId}`, {method: "DELETE"}).catch(() => {})
        }

        return subscription
    }

    /**
     * Check whether this device is currently subscribed on both the browser and the server.
     */
    const load = async (): Promise<boolean> => {
        if (!user.value) return false
        const subscription = await getCurrentSubscription()
        if (!subscription) return false

        const deviceId = await getDeviceId(subscription)
        const res = await api<{subscribed: boolean}>(`/api/notifications/${user.value.id}/push/${deviceId}`)
        return !!res?.subscribed
    }

    /**
     * Request browser permission (must be called directly from a user gesture) and subscribe this device.
     */
    const enable = async (): Promise<void> => {
        if (!isPushSupported()) {
            throw new Error("Push notifications are not supported in this browser.")
        }

        const permission = await Notification.requestPermission()
        if (permission != "granted") {
            throw new Error(permission == "denied" ? "Notifications are blocked. Allow them in your browser or system settings." : "Notification permission was not granted.")
        }

        await subscribeFresh()
    }

    /**
     * Unsubscribe this device from push notifications on both the server and the browser.
     * By default the server record is deleted first and failures are thrown, keeping the browser
     * subscription so the user can retry. With bestEffort (logout), both run in parallel and errors are ignored.
     * @param options Optional abort signal and best-effort mode.
     */
    const disable = async (options?: {signal?: AbortSignal; bestEffort?: boolean}): Promise<void> => {
        const subscription = await getCurrentSubscription()
        if (!subscription) return

        const deviceId = await getDeviceId(subscription)
        const deleteOnServer = async () => {
            if (user.value?.id) {
                await api(`/api/notifications/${user.value.id}/push/${deviceId}`, {method: "DELETE", signal: options?.signal})
            }
        }

        if (options?.bestEffort) {
            await Promise.allSettled([deleteOnServer(), subscription.unsubscribe()])
            return
        }

        await deleteOnServer()
        await subscription.unsubscribe().catch(() => {})
    }

    /**
     * Send a test push notification to this device. Automatically renews and retries once if the
     * server reports the subscription as gone (410), either expired or already removed.
     */
    const sendTest = async (): Promise<void> => {
        const subscription = await getCurrentSubscription()
        if (!subscription) {
            throw new Error("Push notifications are off on this device.")
        }

        const deviceId = await getDeviceId(subscription)
        try {
            await api(`/api/notifications/${user.value.id}/push/${deviceId}/test`, {method: "POST"})
        } catch (ex: any) {
            const status = ex?.statusCode ?? ex?.status ?? ex?.data?.statusCode
            if (status != 410) throw ex

            const renewed = await subscribeFresh()
            await api(`/api/notifications/${user.value.id}/push/${await getDeviceId(renewed)}/test`, {method: "POST"})
        }
    }

    return {load, enable, disable, sendTest}
}
