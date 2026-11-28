<template>
    <section class="activity-tools" aria-labelledby="activity-tools-title">
        <div class="activity-tools-heading">
            <div>
                <h2 id="activity-tools-title"><v-icon color="primary" size="20" class="mr-2">mdi-lightning-bolt-outline</v-icon>Activity tools</h2>
                <p>One activity needs a little attention? Take it from here.</p>
            </div>
            <nuxt-link to="/activities/recent">Browse recent activities <v-icon size="16">mdi-arrow-right</v-icon></nuxt-link>
        </div>
        <form class="activity-tools-form" @submit.prevent="openActivity('sync')">
            <v-text-field
                v-model="activityInput"
                label="Activity ID or Strava URL"
                placeholder="https://www.strava.com/activities/…"
                :error-messages="inputError"
                :hide-details="!inputError"
                @update:model-value="inputError = ''"
                variant="outlined"
                density="compact"
                autocomplete="off"
            />
            <div class="activity-tools-buttons">
                <v-btn color="primary" type="submit" prepend-icon="mdi-sync" height="44" rounded="lg">Manual sync</v-btn>
                <v-btn color="secondary" type="button" @click="openActivity('debug')" prepend-icon="mdi-bug-outline" variant="outlined" height="44" rounded="lg">Debug activity</v-btn>
            </div>
        </form>
        <div class="activity-tools-footer">
            <span>Sync runs your automations. Debug helps you see what happened.</span>
            <div>
                <nuxt-link to="/activities/batchsync">Batch processing</nuxt-link>
                <nuxt-link to="/activities/fitupload">Upload FIT file</nuxt-link>
            </div>
        </div>
    </section>
</template>

<script setup lang="ts">
const {activityIdFromUrl} = useStrava()
const activityInput = ref("")
const inputError = ref("")

/** Reuse the existing activity flows, with an optional ID supplied on the dashboard. */
const openActivity = (tool: "sync" | "debug") => {
    const input = activityInput.value.trim()
    const id = input ? activityIdFromUrl(input.split(/[?#]/)[0]) : null
    if (input && (!id || !/^\d+$/.test(id))) {
        inputError.value = "Enter a numeric activity ID or a full Strava activity URL."
        return
    }
    return navigateTo({path: `/activities/${tool}`, query: id ? {id} : {}})
}
</script>

<style scoped lang="scss">
.activity-tools {
    background: linear-gradient(115deg, rgba(255, 160, 0, 0.065), transparent 65%), #21201e;
    border: 1px solid rgba(255, 160, 0, 0.18);
    border-radius: 18px;
    margin-bottom: 28px;
    padding: 24px;

    h2 {
        align-items: center;
        display: flex;
        font-size: 1rem;
        font-weight: 600;
    }

    p {
        color: var(--app-muted);
        font-size: 0.875rem;
        margin: 6px 0 0;
    }

    a {
        color: rgb(var(--v-theme-secondary));
        font-size: 0.8125rem;
    }
}

.activity-tools-heading,
.activity-tools-footer {
    align-items: center;
    display: flex;
    flex-wrap: wrap;
    gap: 12px;
    justify-content: space-between;
}

.activity-tools-form {
    align-items: start;
    display: grid;
    gap: 12px;
    grid-template-columns: minmax(0, 1fr) auto;
    margin-top: 20px;
}

.activity-tools-buttons {
    display: flex;
    gap: 8px;
}

.activity-tools-footer {
    color: var(--app-muted);
    font-size: 0.75rem;
    margin-top: 14px;

    > div {
        display: flex;
        flex-wrap: wrap;
        gap: 16px;
    }
}

@media (max-width: 767px) {
    .activity-tools {
        padding: 20px 16px;
    }

    .activity-tools-form {
        grid-template-columns: minmax(0, 1fr);
    }

    .activity-tools-buttons > .v-btn {
        flex: 1;
        padding-inline: 10px;
    }
}
</style>
