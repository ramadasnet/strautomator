// Strautomator Web: Umami analytics event and frontend error tracking

export type AnalyticsEventData = Record<string, string | number | boolean | null | undefined>
type CleanEventData = Record<string, string | number | boolean>

interface QueuedEvent {
    name: string
    data?: CleanEventData
}

declare global {
    interface Window {
        umami?: {
            track: (eventName: string, eventData?: CleanEventData) => void
        }
    }
}

const MAX_PENDING_EVENTS = 20
const MAX_ERROR_EVENTS = 20
const ERROR_DEDUP_WINDOW_MS = 10000
const MAX_ERROR_MESSAGE_LENGTH = 200

const pendingEvents: QueuedEvent[] = []
const recentErrors = new Map<string, number>()
let loadListenerAttached = false
let errorEventCount = 0
let clientFatalErrorReported = false

/**
 * Drop null/undefined properties so Umami receives clean event payloads.
 */
const sanitizeEventData = (data?: AnalyticsEventData): CleanEventData | undefined => {
    if (!data) return undefined

    const clean: CleanEventData = {}
    for (const [key, value] of Object.entries(data)) {
        if (value !== undefined && value !== null) {
            clean[key] = value
        }
    }

    return Object.keys(clean).length > 0 ? clean : undefined
}

/**
 * Extract a concise, PII-safe message from an unknown error value.
 */
const formatErrorMessage = (error: unknown): string => {
    let raw = ""

    if (typeof error == "string") {
        raw = error
    } else if (error instanceof Error) {
        raw = error.message || error.name
    } else if (error && typeof error == "object") {
        const err = error as Record<string, any>
        raw = err.message || err.data?.message || err.reason || err.error || ""
        if (!raw && typeof err.toString == "function") {
            const str = err.toString()
            if (str != "[object Object]") raw = str
        }
    }

    const cleaned = String(raw || "Unknown error")
        .replace(/\?[^\s"']+/g, "")
        .replace(/\s+/g, " ")
        .trim()

    return cleaned.length > MAX_ERROR_MESSAGE_LENGTH ? `${cleaned.slice(0, MAX_ERROR_MESSAGE_LENGTH)}...` : cleaned
}

/**
 * Send a single event directly to Umami when available.
 */
const sendToUmami = (name: string, data?: CleanEventData): void => {
    try {
        if (data) {
            window.umami?.track(name, data)
        } else {
            window.umami?.track(name)
        }
    } catch {
        // Analytics must never interrupt app behavior.
    }
}

/**
 * Flush any events queued while the deferred Umami script was still loading.
 */
const flushPendingEvents = (): void => {
    if (typeof window.umami?.track != "function") return

    while (pendingEvents.length > 0) {
        const next = pendingEvents.shift()
        if (next) sendToUmami(next.name, next.data)
    }
}

/**
 * Check if analytics is enabled via app settings.
 */
const isAnalyticsEnabled = (): boolean => {
    try {
        return Boolean(useMainStore().analytics?.enabled)
    } catch {
        return false
    }
}

/**
 * Track a custom Umami event. Safe on SSR, when disabled via settings, and with ad blockers.
 */
export const trackEvent = (name: string, data?: AnalyticsEventData): void => {
    if (!import.meta.client || !isAnalyticsEnabled()) return

    const cleanData = sanitizeEventData(data)

    if (typeof window.umami?.track == "function") {
        sendToUmami(name, cleanData)
        return
    }

    const script = document.querySelector<HTMLScriptElement>("script[data-website-id]")
    if (!script) return

    if (pendingEvents.length < MAX_PENDING_EVENTS) {
        pendingEvents.push({name, data: cleanData})
    }

    if (!loadListenerAttached) {
        loadListenerAttached = true
        script.addEventListener("load", flushPendingEvents, {once: true})
    }
}

/**
 * Track a frontend error in Umami with deduplication and per-session capping.
 */
export const trackError = (source: string, error: unknown, extra?: AnalyticsEventData): void => {
    if (!import.meta.client || !isAnalyticsEnabled()) return
    if (errorEventCount >= MAX_ERROR_EVENTS) return

    const message = formatErrorMessage(error)
    const key = `${source}:${message}`
    const now = Date.now()
    const lastSeen = recentErrors.get(key)

    if (lastSeen && now - lastSeen < ERROR_DEDUP_WINDOW_MS) {
        return
    }

    recentErrors.set(key, now)
    errorEventCount++

    trackEvent("frontend-error", {
        source,
        path: window.location.pathname,
        message,
        ...extra
    })
}

/**
 * Flag that the current fatal error was already reported by the client-side app:error hook,
 * so the error page doesn't report it a second time. Reset when the error is cleared.
 */
export const setClientFatalErrorReported = (reported: boolean): void => {
    clientFatalErrorReported = reported
}

/**
 * Whether the current fatal error was already reported on the client (false for SSR-rendered error pages).
 */
export const wasClientFatalErrorReported = (): boolean => clientFatalErrorReported

/**
 * Umami analytics helper composable.
 */
export const useAnalytics = () => {
    return {trackEvent, trackError}
}
