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
    if (event.data?.type == "navigate" && typeof event.data.path == "string") {
        navigateTo(event.data.path)
    }
}

onMounted(() => {
    if ("serviceWorker" in navigator) {
        navigator.serviceWorker.register("/sw.js", {scope: "/"}).catch(() => {})
        navigator.serviceWorker.addEventListener("message", onServiceWorkerMessage)
    }
})

onBeforeUnmount(() => {
    if ("serviceWorker" in navigator) {
        navigator.serviceWorker.removeEventListener("message", onServiceWorkerMessage)
    }
})
</script>
