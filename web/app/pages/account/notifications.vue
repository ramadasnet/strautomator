<template>
    <div>
        <v-container fluid>
            <h1>Notifications</h1>
            <div v-if="unreadNotifications.length > 0">
                <v-alert class="mb-4" v-for="notification in unreadNotifications" :key="notification.id">
                    <div class="text-body-1 font-weight-bold text-secondary">{{ notification.title }}</div>
                    <div class="text-caption">{{ $dayjs(notification.dateCreated).format("lll") }}</div>
                    <div class="mt-2">{{ notification.body }}</div>
                </v-alert>
            </div>
            <div v-else>
                <v-alert class="mb-4" icon="mdi-bell-outline">You have no unread notifications!</v-alert>
            </div>

            <v-card class="mt-6" variant="outlined">
                <v-card-title class="bg-accent">Push Notifications</v-card-title>
                <v-card-text class="pt-4">
                    <p class="mb-3">Receive instant alerts on this device whenever Strautomator creates a new notification (such as GearWear reminders, failed automations, or account alerts).</p>
                    <template v-if="pushReady">
                        <v-alert v-if="iosNeedsInstall" class="mb-3 text-body-2" color="accent" density="compact" icon="mdi-cellphone-arrow-down">
                            On iOS, install Strautomator to your Home Screen first (Share &rarr; Add to Home Screen), then open the installed app to enable push notifications.
                        </v-alert>
                        <v-alert v-else-if="!pushSupported" class="mb-3 text-body-2" color="accent" density="compact" icon="mdi-information-outline">
                            Push notifications are not supported in this browser.
                        </v-alert>
                        <template v-else>
                            <v-alert v-if="pushPermission == 'denied'" class="mb-3 text-body-2" color="warning" density="compact" variant="outlined" icon="mdi-bell-off-outline">
                                Notifications are blocked for Strautomator. Allow them in your browser or system settings to enable alerts on this device.
                            </v-alert>
                            <div class="d-flex flex-column flex-sm-row ga-2 align-stretch align-sm-center">
                                <template v-if="!pushSubscribed">
                                    <v-btn color="primary" title="Enable push notifications on this device" :loading="pushLoading" :disabled="pushPermission == 'denied'" @click="enablePush" rounded size="small">
                                        <v-icon start>mdi-bell-ring</v-icon>
                                        Enable on this device
                                    </v-btn>
                                </template>
                                <template v-else>
                                    <v-btn color="primary" title="Send a test notification to this device" :loading="pushTesting" :disabled="pushLoading" @click="testPush" variant="outlined" rounded size="small">
                                        <v-icon start>mdi-bell-check</v-icon>
                                        Send test notification
                                    </v-btn>
                                    <v-btn color="removal" title="Disable push notifications on this device" :loading="pushLoading" :disabled="pushTesting" @click="disablePush" variant="outlined" rounded size="small">
                                        <v-icon start>mdi-bell-off</v-icon>
                                        Disable on this device
                                    </v-btn>
                                </template>
                            </div>
                        </template>
                    </template>
                </v-card-text>
            </v-card>

            <template v-if="readNotifications.length > 0">
                <v-card class="mt-6" variant="outlined">
                    <v-card-title class="bg-accent">Previous Notifications</v-card-title>
                    <v-card-text>
                        <div class="mt-4">
                            <p>These will be deleted automatically after some weeks.</p>
                            <div class="mt-4 mb-2" v-for="notification in readNotifications" :key="notification.id">
                                <v-divider class="mb-2" />
                                <div class="text-secondary">{{ notification.title }}</div>
                                <div class="text-caption">{{ $dayjs(notification.dateCreated).format("lll") }}</div>
                                <div class="mt-2">{{ notification.body }}</div>
                            </div>
                        </div>
                    </v-card-text>
                </v-card>
            </template>
            <div class="mt-4 text-center text-md-left">
                <v-btn color="primary" to="/account" title="Back to my account" exact variant="outlined" rounded size="small">
                    <v-icon start>mdi-arrow-left</v-icon>
                    Back to My Account
                </v-btn>
            </div>
        </v-container>

        <v-snackbar v-model="pushSnackVisible" class="text-left" :color="pushSnackColor" :timeout="4000" rounded location="bottom">
            {{ pushSnackMessage }}
            <template #actions>
                <v-icon @click="pushSnackVisible = false">mdi-close-circle</v-icon>
            </template>
        </v-snackbar>
    </div>
</template>

<script setup lang="ts">
import _ from "lodash"

interface NotificationItem {
    id: string
    title: string
    body: string
    read: boolean
    dateCreated: string | Date
}

useHead({title: "Notifications"})

const api = useApi()
const webError = useWebError()
const {user} = useUser()
const push = usePushNotifications()

const unreadNotifications = ref<NotificationItem[]>([])
const readNotifications = ref<NotificationItem[]>([])
let timerMarkAllRead: ReturnType<typeof setTimeout> = null

// Push capability is only known on the client, so status and actions render after loadPushState() runs.
const pushReady = ref(false)
const pushSupported = ref(false)
const iosNeedsInstall = ref(false)
const pushPermission = ref<NotificationPermission>("default")
const pushSubscribed = ref(false)
const pushLoading = ref(false)
const pushTesting = ref(false)
const pushSnackVisible = ref(false)
const pushSnackMessage = ref("")
const pushSnackColor = ref("success")
let pushStateChanges = 0

/**
 * Show feedback snackbar for push notification actions.
 */
const showPushSnack = (message: string, color = "success") => {
    pushSnackMessage.value = message
    pushSnackColor.value = color
    pushSnackVisible.value = true
}

/**
 * Load push notification capability and subscription state for this device.
 */
const loadPushState = async () => {
    pushSupported.value = isPushSupported()
    iosNeedsInstall.value = isIosDevice() && !isStandalonePwa() && !pushSupported.value
    pushReady.value = true

    if (!pushSupported.value) return

    pushPermission.value = Notification.permission

    // Ignore the result if the user enabled or disabled push while this lookup was pending.
    const changes = pushStateChanges
    try {
        const subscribed = await push.load()
        if (changes == pushStateChanges) pushSubscribed.value = subscribed
    } catch (ex) {
        if (changes == pushStateChanges) pushSubscribed.value = false
    }
}

/**
 * Enable Web Push notifications on this device.
 */
const enablePush = async () => {
    pushStateChanges++
    pushLoading.value = true
    try {
        await push.enable()
        trackEvent("push-notifications-enabled")
        pushPermission.value = Notification.permission
        pushSubscribed.value = true
        showPushSnack("Push notifications enabled on this device.")
    } catch (ex: any) {
        if (isPushSupported()) pushPermission.value = Notification.permission
        showPushSnack(ex?.data?.message || ex?.message || "Could not enable push notifications.", "error")
    } finally {
        pushLoading.value = false
    }
}

/**
 * Disable Web Push notifications on this device.
 */
const disablePush = async () => {
    pushStateChanges++
    pushLoading.value = true
    try {
        await push.disable()
        trackEvent("push-notifications-disabled")
        pushSubscribed.value = false
        showPushSnack("Push notifications disabled on this device.")
    } catch (ex: any) {
        showPushSnack(ex?.data?.message || ex?.message || "Could not disable push notifications.", "error")
    } finally {
        pushLoading.value = false
    }
}

/**
 * Send a test push notification to this device.
 */
const testPush = async () => {
    pushTesting.value = true
    try {
        await push.sendTest()
        showPushSnack("Test notification sent!")
    } catch (ex: any) {
        showPushSnack(ex?.data?.message || ex?.message || "Could not send test notification.", "error")
    } finally {
        pushTesting.value = false
    }
}

/**
 * Load all notifications and split them by read status.
 */
const loadNotifications = async () => {
    try {
        const notifications: NotificationItem[] = await api(`/api/notifications/${user.value.id}/all`)

        unreadNotifications.value = _.remove(notifications, {read: false})
        readNotifications.value = _.remove(notifications, {read: true})

        if (unreadNotifications.value.length > 0) {
            const timeout = unreadNotifications.value.length * 3000
            timerMarkAllRead = setTimeout(markAllRead, timeout)
        }
    } catch (ex) {
        unreadNotifications.value = []
        readNotifications.value = []
        webError("NotificationHistory.fetch", ex)
    }
}

/**
 * Mark all currently unread notifications as read.
 */
const markAllRead = async () => {
    const ids = _.map(unreadNotifications.value, "id")

    try {
        await api(`/api/notifications/${user.value.id}/read`, {method: "POST", body: ids})
    } catch (ex) {
        webError("NotificationHistory.markAllRead", ex)
    }
}

onMounted(() => {
    loadNotifications()
    loadPushState()
})

onBeforeUnmount(() => {
    if (timerMarkAllRead) {
        clearTimeout(timerMarkAllRead)
        timerMarkAllRead = null
    }
})
</script>
