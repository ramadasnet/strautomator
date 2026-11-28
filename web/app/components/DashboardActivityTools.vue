<template>
    <section class="activity-tools" aria-labelledby="activity-tools-title">
        <div class="activity-tools-heading">
            <div>
                <span class="activity-tools-eyebrow"><v-icon size="16">mdi-lightning-bolt-outline</v-icon>On demand</span>
                <h2 id="activity-tools-title">Activity tools</h2>
                <p>Run your rules again. <br />Or find out what happened.</p>
            </div>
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
            <nuxt-link to="/activities/recent">Browse recent activities <v-icon size="16">mdi-arrow-right</v-icon></nuxt-link>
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
    const id = input ? activityIdFromUrl(input) : null
    if (input && !id) {
        inputError.value = "Enter a numeric activity ID or a full Strava activity URL."
        return
    }
    return navigateTo({path: `/activities/${tool}`, query: id ? {id} : {}})
}
</script>

<style scoped lang="scss">
.activity-tools {
    background: #2c2922;
    border: 1px solid rgba(255, 191, 86, 0.28);
    border-radius: 24px;
    display: grid;
    grid-template-columns: 0.8fr 1.8fr;
    gap: 24px 32px;
    padding: 28px 28px 0;

    h2 {
        align-items: center;
        display: flex;
        font-size: 1.5rem;
        font-weight: 600;
        letter-spacing: -0.035em;
        margin-top: 6px;
    }

    p {
        color: var(--app-muted);
        font-size: 0.8125rem;
        line-height: 1.6;
        margin: 6px 0 0;
    }

    a {
        color: rgb(var(--v-theme-secondary));
        font-size: 0.8125rem;
    }
}

.activity-tools-eyebrow {
    align-items: center;
    color: #ffc576;
    display: flex;
    font-size: 0.625rem;
    gap: 4px;
    letter-spacing: 0.12em;
    text-transform: uppercase;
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
    grid-template-columns: minmax(0, 1fr);
}

.activity-tools-buttons {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    justify-content: flex-end;
}

.activity-tools-footer {
    color: var(--app-muted);
    font-size: 0.75rem;
    border-top: 1px solid rgba(255, 191, 86, 0.14);
    grid-column: 1 / -1;
    margin-inline: -28px;
    padding: 16px 28px;

    > div {
        display: flex;
        flex-wrap: wrap;
        gap: 16px;
    }
}

@media (max-width: 767px) {
    .activity-tools {
        gap: 20px;
        grid-template-columns: minmax(0, 1fr);
        padding: 20px 16px 0;
    }

    .activity-tools h2 {
        font-size: 1.25rem;
    }
    .activity-tools p br {
        display: none;
    }
    .activity-tools-footer {
        margin-inline: -16px;
        padding: 16px;
    }

    .activity-tools-form {
        grid-template-columns: minmax(0, 1fr);
    }

    .activity-tools-buttons > .v-btn {
        flex: 1 1 152px;
        padding-inline: 12px;
    }
}
</style>
