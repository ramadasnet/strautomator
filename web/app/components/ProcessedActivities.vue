<template>
    <div>
        <div v-if="quickActions" class="activity-cards">
            <article v-for="activity in activities" :key="activity.id" class="activity-card">
                <header>
                    <span class="activity-sport-icon"
                        ><v-icon>{{ getSportIcon(activity.sportType) }}</v-icon></span
                    >
                    <div>
                        <a :href="`https://www.strava.com/activities/${activity.id}`" :title="`Open activity ${activity.id} on Strava`" target="strava">{{ activity.name || "Activity *" }}</a>
                        <time :datetime="getDate(activity).toISOString()">{{ getDate(activity).format("lll") }}{{ activity.totalTime ? " – " + getDate(activity).add(activity.totalTime, "seconds").format("LT") : "" }}</time>
                    </div>
                    <v-icon v-if="isActivityRecord(activity)" color="primary" title="Personal record" size="20">mdi-medal-outline</v-icon>
                </header>
                <div class="activity-automations">
                    <span class="activity-label">Automations applied</span>
                    <div v-for="(recipe, id) in activity.recipes" :key="id" :class="{'text-decoration-line-through text-grey': !user.recipes[id]}"><v-icon size="14">mdi-check</v-icon>{{ recipe.title }}</div>
                </div>
                <div class="activity-fields">
                    <v-chip v-for="(value, propName) in activity.updatedFields" :key="String(propName)" :title="value" size="small" variant="tonal">{{ getFriendlyUpdatedField(String(propName)) }}</v-chip>
                    <v-chip v-if="activity.linkback || activity.backlink" title="Link to strautomator.com" size="small">Backlink</v-chip>
                    <v-chip v-if="isActivityRecord(activity)" size="small" color="primary" prepend-icon="mdi-medal">PR</v-chip>
                </div>
                <footer class="activity-quick-actions">
                    <v-btn :to="{path: '/activities/sync', query: {id: activity.id}}" :aria-label="`Sync ${activity.name || 'activity ' + activity.id}`" color="primary" prepend-icon="mdi-sync" variant="tonal" size="small">Sync</v-btn>
                    <v-btn :to="{path: '/activities/debug', query: {id: activity.id}}" :aria-label="`Debug ${activity.name || 'activity ' + activity.id}`" color="secondary" prepend-icon="mdi-bug-outline" variant="text" size="small">Debug</v-btn>
                    <a :href="`https://www.strava.com/activities/${activity.id}`" target="strava" :aria-label="`Open ${activity.name || 'activity ' + activity.id} on Strava`">Strava <v-icon size="14">mdi-arrow-top-right</v-icon></a>
                </footer>
            </article>
        </div>
        <v-table v-else class="activity-table" :density="mdAndUp ? 'default' : 'compact'">
            <thead :class="{'bg-accent': header}" v-if="mdAndUp">
                <tr>
                    <th></th>
                    <th>Original activity</th>
                    <th>Automations</th>
                    <th>Actions</th>
                </tr>
            </thead>
            <tbody>
                <tr v-for="activity in activities" :key="activity.id">
                    <td width="1" class="text-center table-align-top pr-0 pt-4">
                        <v-icon>{{ getSportIcon(activity.sportType) }}</v-icon>
                    </td>
                    <td class="pt-2 pb-2 table-align-top" :class="{'text-no-wrap': mdAndUp && !quickActions}">
                        <template v-if="!mdAndUp">
                            <div class="text-caption float-right text-right ml-2">
                                {{ getDate(activity).format("ll") }}<br />
                                {{ getDate(activity).format("LT") }}
                                {{ activity.totalTime ? "- " + getDate(activity).add(activity.totalTime, "seconds").format("LT") : "" }}
                            </div>
                            <a class="font-weight-bold" :href="`https://www.strava.com/activities/${activity.id}`" :title="`Open activity ${activity.id} on Strava`" target="strava">{{ activity.name || "Activity *" }}</a>
                            <div v-for="(recipe, id) in activity.recipes" :class="{'text-decoration-line-through text-grey': !user.recipes[id]}" :key="`${activity.id}-rs-${id}`">
                                {{ recipe.title }}
                            </div>
                            <div class="mt-1 ml-n1">
                                <v-chip class="mb-1 mr-1" v-for="(value, propName) in activity.updatedFields" :title="value" :key="`${activity.id}-fs-${propName}`" size="small">{{ getFriendlyUpdatedField(String(propName)) }}</v-chip>
                                <v-chip class="mb-1" v-if="activity.linkback || activity.backlink" title="Link to strautomator.com" size="small">Backlink</v-chip>
                                <v-chip class="mb-1" v-if="isActivityRecord(activity)" title="PR" size="small"><v-icon class="mr-1" size="small">mdi-medal</v-icon>PR</v-chip>
                            </div>
                        </template>
                        <template v-else>
                            <a class="font-weight-bold" :href="`https://www.strava.com/activities/${activity.id}`" :title="`Open activity ${activity.id} on Strava`" target="strava">{{ activity.name || "Activity *" }}</a>
                            <v-icon class="ml-1" v-if="isActivityRecord(activity)" size="x-small">mdi-medal</v-icon>
                            <br />
                            {{ getDate(activity).format("lll") }}
                            {{ activity.totalTime ? "- " + getDate(activity).add(activity.totalTime, "seconds").format("LT") : "" }}
                        </template>
                    </td>
                    <td class="pt-2 pb-2" v-if="mdAndUp" nowrap>
                        <div v-for="(recipe, id) in activity.recipes" :key="`${activity.id}-rm-${id}`">
                            <span :class="{'text-decoration-line-through text-grey': !user.recipes[id]}">{{ recipe.title }}</span>
                        </div>
                    </td>
                    <td class="pt-2 pb-2" v-if="mdAndUp">
                        <v-chip class="mb-1 mr-1" v-for="(value, propName) in activity.updatedFields" :title="value" :key="`${activity.id}-fm-${propName}`" size="small">{{ getFriendlyUpdatedField(String(propName)) }}</v-chip>
                        <v-chip class="mb-1" v-if="activity.linkback || activity.backlink" title="Link to strautomator.com" size="small">Backlink</v-chip>
                        <v-chip class="mb-1" v-if="isActivityRecord(activity)" title="PR" size="small"><v-icon class="mr-1" size="small">mdi-medal</v-icon>PR</v-chip>
                    </td>
                </tr>
            </tbody>
        </v-table>
        <v-divider v-if="!quickActions" />
        <div class="mt-2 mb-2 ml-5 mr-5 text-center text-md-left">
            Missing something?
            <br v-if="!mdAndUp" />
            Try the <nuxt-link to="/activities/recent" title="Try your automations with a specific activity">manual activity sync</nuxt-link>.
        </div>
        <v-alert color="accent" class="text-caption mt-4 text-center text-md-left ma-4 pa-2" v-if="user?.preferences.privacyMode">Privacy mode is enabled, some details about your processed activities and personal records won't be saved!</v-alert>
    </div>
</template>

<script setup lang="ts">
defineProps<{
    activities: any[]
    header?: boolean
    quickActions?: boolean
}>()

const {mdAndUp} = useDisplay()
const {user} = useUser()
const {getSportIcon, getFriendlyUpdatedField, isActivityRecord} = useStrava()
const {$dayjs}: any = useNuxtApp()

/**
 * Get the local display date for the activity.
 */
const getDate = (activity: any) => {
    const aDate = $dayjs(activity.dateStart || activity.dateProcessed)

    // Always display local activity times!
    if (activity.utcStartOffset) {
        aDate.utcOffset(activity.utcStartOffset)
    }

    return aDate
}
</script>

<style scoped lang="scss">
.activity-cards {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 16px;
}
.activity-card {
    background: var(--app-surface);
    border: 1px solid var(--app-border);
    border-radius: 22px;
    overflow: hidden;
    padding: 24px;
    header {
        align-items: center;
        display: flex;
        gap: 12px;
    }
    header > div {
        flex: 1;
        min-width: 0;
    }
    header a {
        color: #f6f1e7;
        font-size: 1rem;
        font-weight: 600;
        line-height: 1.45;
        overflow-wrap: anywhere;
    }
    header a:hover {
        color: rgb(var(--v-theme-secondary));
    }
    time {
        color: var(--app-muted);
        display: block;
        font-size: 0.75rem;
        margin-top: 4px;
    }
}
.activity-sport-icon {
    align-items: center;
    background: #35332d;
    border: 1px solid rgba(255, 202, 109, 0.15);
    border-radius: 14px;
    color: #f8c97f;
    display: flex;
    flex-shrink: 0;
    height: 48px;
    justify-content: center;
    width: 48px;
}
.activity-automations {
    font-size: 0.8125rem;
    margin-top: 24px;
    .v-icon {
        color: #b7c9a4;
        margin-right: 6px;
    }
}
.activity-label {
    color: var(--app-muted);
    display: block;
    font-size: 0.625rem;
    letter-spacing: 0.09em;
    margin-bottom: 8px;
    text-transform: uppercase;
}
.activity-fields {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    margin-top: 12px;
}
.activity-quick-actions {
    align-items: center;
    border-top: 1px solid var(--app-border);
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    margin: 20px -24px -24px;
    padding: 12px 20px;
    > a {
        color: var(--app-muted);
        font-size: 0.75rem;
        margin-left: auto;
    }
    .v-btn {
        border-radius: 10px;
        min-height: 44px;
        padding-inline: 12px;
    }
}
@media (max-width: 767px) {
    .activity-cards {
        grid-template-columns: minmax(0, 1fr);
    }
    .activity-card {
        padding: 20px;
    }
    .activity-quick-actions {
        margin: 20px -20px -20px;
        padding-inline: 16px;
    }
}
</style>
