<template>
    <NuxtLoadingIndicator color="#FFECB3" />
    <NuxtLayout>
        <NuxtPage />
    </NuxtLayout>
</template>

<script setup lang="ts">
const store = useMainStore()

useHead({
    titleTemplate: (title) => (title ? `${store.appTitle} - ${title}` : store.appTitle)
})

const onServiceWorkerMessage = (event: MessageEvent) => {
    if (event.data?.type == "navigate" && typeof event.data.path == "string" && event.data.path.startsWith("/") && !event.data.path.startsWith("//")) {
        // Acknowledge, so the service worker doesn't fall back to opening a new window.
        event.ports?.[0]?.postMessage({type: "navigated"})
        // Full navigation ensures server routes (e.g. /auth/login) and query-driven pages (e.g. /gear/edit?id=...) load cleanly.
        window.location.assign(event.data.path)
    }
}

onMounted(() => {
    if ("serviceWorker" in navigator) {
        navigator.serviceWorker.register("/sw.js", {scope: "/"}).catch((ex) => console.error("App.serviceWorker.register", ex))
        navigator.serviceWorker.addEventListener("message", onServiceWorkerMessage)
    }
})

onBeforeUnmount(() => {
    if ("serviceWorker" in navigator) {
        navigator.serviceWorker.removeEventListener("message", onServiceWorkerMessage)
    }
})
</script>
