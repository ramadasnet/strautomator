// Strautomator Web: Global client-side frontend error tracking for Umami

export default defineNuxtPlugin((nuxtApp) => {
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
})
