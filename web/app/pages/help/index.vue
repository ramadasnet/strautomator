<template>
    <div :class="{'site-page': !loggedIn}">
        <div class="site-glow site-glow-top" v-if="!loggedIn"></div>
        <v-container class="text-center" fluid>
            <div :class="{'home-wrapper': !loggedIn, 'text-left': loggedIn}">
                <site-header v-if="!loggedIn" header=" Help" />
                <h1 v-else>Help</h1>

                <div :class="{'site-card pa-0 overflow-hidden': !loggedIn}">
                    <iframe v-if="chatUrl" class="rounded-lg" frameborder="0" :src="chatUrl" allow="clipboard-write" title="Chat" style="display: block; width: 100%; min-height: 650px"></iframe>
                    <div class="pa-6" v-else>
                        The chat is not available at the moment. Please drop an email to
                        <a href="mailto:info@strautomator.com" title="Email support">info@strautomator.com</a>.
                    </div>
                </div>

                <v-card id="automation-chaining" class="mt-6 text-left" variant="outlined">
                    <v-card-title>Chain your automations</v-card-title>
                    <v-card-text>
                        <p>Create the automations you want to link. Then edit the first automation, add <strong>Run another automation</strong> for each target, and select its name. Add links in the order you want them to run.</p>
                        <p class="mt-2">Default automations for a sport run at the top of the list and cannot be linked targets.</p>
                        <p class="mt-2">
                            The next automation checks its own conditions after the first one's actions succeed, so it can use changes such as a new activity title. For example, rename a ride to “Club Ride”, then run a second automation that matches
                            that title and sets the gear.
                        </p>
                        <p class="mt-2">
                            Each linked automation and its own links finish before the next link runs. An automation only runs once per activity processing pass. If a target already ran earlier in the list or through another link, it is skipped.
                        </p>
                        <p class="mt-2">
                            Up to five automations can run through links per activity processing pass. An automation can still run on its own if its conditions match. If any step has the kill switch enabled, all links for the current chain finish
                            before other automations stop. Chaining is available on Free and PRO within their usual automation limits.
                        </p>
                    </v-card-text>
                </v-card>
                <feature-links />
            </div>
        </v-container>
    </div>
</template>

<script setup lang="ts">
definePageMeta({
    layout: "landing",
    middleware: [
        () => {
            const store = useMainStore()
            setPageLayout(store.oauth && store.user ? "default" : "landing")
        }
    ]
})
useHead({title: "Help"})

const store = useMainStore()
const loggedIn = computed(() => !!(store.oauth && store.user))
const chatUrl = computed(() => (store.ragpulseProjectId ? `https://chat.ragpulse.dev/chat/${store.ragpulseProjectId}` : ""))
</script>
