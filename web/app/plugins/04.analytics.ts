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
        const previousVueHandler = nuxtApp.vueApp.config.errorHandler

        nuxtApp.vueApp.config.errorHandler = (err, instance, info) => {
            trackError("vue", err, {info})
            if (previousVueHandler) {
                previousVueHandler(err, instance, info)
            }
        }

        nuxtApp.hook("app:error", (err) => {
            const status = (err as any)?.status || (err as any)?.statusCode
            trackError("nuxt", err, {status})
        })

        window.addEventListener("error", (event) => {
            trackError("window", event.error || event.message)
        })

        window.addEventListener("unhandledrejection", (event) => {
            trackError("unhandledrejection", event.reason)
        })
    }
})
