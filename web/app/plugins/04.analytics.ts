// Strautomator Web: Umami analytics script injection and frontend error tracking

export default defineNuxtPlugin((nuxtApp) => {
    const store = useMainStore()
    if (!store.analytics?.enabled) {
        return
    }

    if (store.analytics.scriptUrl && store.analytics.websiteId) {
        useHead({
            script: [
                {
                    src: store.analytics.scriptUrl,
                    defer: true,
                    "data-website-id": store.analytics.websiteId,
                    "data-exclude-search": "true"
                }
            ]
        })
    }

    if (import.meta.client) {
        // Use the vue:error hook instead of wrapping vueApp.config.errorHandler: Nuxt only removes
        // its startup error handler after hydration if it is still the active one, and keeping it
        // would turn any later component error into a full error page. Errors outside the component
        // tree are still caught by the window error / unhandledrejection listeners below.
        nuxtApp.hook("vue:error", (err, _instance, info) => {
            trackError("vue", err, {info})
        })

        nuxtApp.hook("app:error", (err) => {
            const status = (err as any)?.status || (err as any)?.statusCode
            trackError("nuxt", err, {status})
            setClientFatalErrorReported(true)
        })

        nuxtApp.hook("app:error:cleared", () => {
            setClientFatalErrorReported(false)
        })

        window.addEventListener("error", (event) => {
            trackError("window", event.error || event.message)
        })

        window.addEventListener("unhandledrejection", (event) => {
            trackError("unhandledrejection", event.reason)
        })
    }
})
