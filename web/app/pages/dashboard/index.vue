<template>
    <div>
        <v-container class="dashboard" fluid>
            <h1 class="d-sr-only">Dashboard</h1>
            <v-alert v-if="stravaStatus" color="error" border="top" class="mb-4">
                <div class="font-weight-bold">Strava status: {{ stravaStatus }}</div>
                <div>
                    Please note that some of the automations might fail to run, and some features might not work reliably during this incident. For more information please check
                    <a class="text-secondary" href="https://status.strava.com" title="Strava API status" target="strava">status.strava.com.</a>
                </div>
            </v-alert>
            <v-alert v-else-if="lastAnnouncement" v-model="alertAnnouncement" color="accent" border="top" class="mb-4" closable>
                <v-icon v-if="lastAnnouncement.newFeature" class="float-left mr-1">mdi-new-box</v-icon>
                <v-icon v-else-if="lastAnnouncement.affiliate" class="float-left mr-1">mdi-cart</v-icon>
                <div class="font-weight-bold mb-1">
                    {{ lastAnnouncement.title }}
                </div>
                <div>
                    {{ lastAnnouncement.body }}
                    <br v-if="!mdAndUp" />
                    <a v-if="lastAnnouncement.affiliate" target="strautoaffiliate" :title="lastAnnouncement.title" :href="lastAnnouncement.href" @click="readAnnouncement()">Open affiliate link...</a>
                    <a v-else-if="lastAnnouncement.href?.substring(0, 4) == 'http'" :title="lastAnnouncement.title" :href="lastAnnouncement.href" @click="readAnnouncement()">Open...</a>
                    <nuxt-link v-else-if="lastAnnouncement.href" :title="lastAnnouncement.title" :to="lastAnnouncement.href" @click="readAnnouncement()">More...</nuxt-link>
                </div>
            </v-alert>
            <nav class="dashboard-overview" aria-label="Your overview">
                <nuxt-link to="/automations">
                    <span class="overview-icon"><v-icon>mdi-file-tree-outline</v-icon></span>
                    <div>
                        <small>Your rules</small
                        ><strong
                            >{{ recipes.length }} <span>{{ recipes.length == 1 ? "automation" : "automations" }}</span></strong
                        >
                    </div>
                    <v-icon class="overview-arrow" size="18">mdi-chevron-right</v-icon>
                </nuxt-link>
                <nuxt-link to="/automations/history">
                    <span class="overview-icon"><v-icon>mdi-history</v-icon></span>
                    <div><small>Your updates</small><strong>Activity history</strong></div>
                    <v-icon class="overview-arrow" size="18">mdi-chevron-right</v-icon>
                </nuxt-link>
                <nuxt-link :to="user.preferences.privacyMode ? '/account' : '/dashboard/records'">
                    <span class="overview-icon"
                        ><v-icon>{{ user.preferences.privacyMode ? "mdi-incognito" : "mdi-medal-outline" }}</v-icon></span
                    >
                    <div>
                        <small>{{ user.preferences.privacyMode ? "Your settings" : "Your best efforts" }}</small
                        ><strong>{{ user.preferences.privacyMode ? "Privacy mode" : "Personal records" }}</strong>
                    </div>
                    <v-icon class="overview-arrow" size="18">mdi-chevron-right</v-icon>
                </nuxt-link>
            </nav>

            <dashboard-activity-tools />

            <div v-if="!recipes || recipes.length == 0">
                <recipes-create-first />
            </div>
            <div v-else>
                <v-card class="dashboard-activities" variant="outlined">
                    <v-card-title class="bg-accent">
                        <div>
                            <h2>Last automated activities</h2>
                        </div>
                        <v-spacer />
                        <div class="d-flex flex-wrap ga-2">
                            <v-btn to="/dashboard/charts" color="secondary" variant="text" size="small" prepend-icon="mdi-chart-bar">View charts</v-btn>
                            <v-btn to="/activities/recent" color="secondary" variant="text" size="small" append-icon="mdi-arrow-right">All recent</v-btn>
                        </div>
                    </v-card-title>
                    <v-card-text>
                        <div v-if="activitiesError" role="status">
                            <p>We couldn't load your recent activities.</p>
                            <v-btn @click="loadData" color="primary" variant="outlined" prepend-icon="mdi-refresh" rounded="lg">Try again</v-btn>
                        </div>
                        <div v-else-if="!activities" role="status">
                            <div class="mb-4">
                                <v-progress-circular class="mr-1 mt-n1" size="16" width="2" indeterminate></v-progress-circular>
                                Loading recent activities...
                            </div>
                        </div>
                        <div v-else-if="activities.length == 0">
                            <p>
                                <v-icon color="secondary" class="mr-1">mdi-alert-circle-outline</v-icon>
                                None of your activities were processed by Strautomator yet.
                            </p>
                            <p>
                                Maybe you want to double check your
                                <nuxt-link to="/automations" title="Automations">automations</nuxt-link>?
                            </p>
                        </div>

                        <processed-activities :activities="activities" quick-actions v-else></processed-activities>

                        <div class="mt-4 text-center text-md-left">
                            <v-btn color="primary" title="Go to my automations history" to="/automations/history" size="small" rounded>
                                <v-icon start>mdi-history</v-icon>
                                Automation history
                            </v-btn>
                        </div>
                    </v-card-text>
                </v-card>
            </div>

            <v-card v-if="!user?.preferences.privacyMode" class="dashboard-records" variant="outlined">
                <v-card-title class="bg-accent"
                    ><div>
                        <h2>Personal records</h2>
                    </div>
                    <v-spacer /><v-icon color="primary">mdi-medal-outline</v-icon></v-card-title
                >
                <v-card-text class="pl-0 pr-0">
                    <template v-if="records">
                        <section v-for="recordEntry in records" :key="recordEntry[0]" class="record-sport" :aria-label="recordEntry[0] + ' records'">
                            <h3>
                                <v-icon size="20">{{ getSportIcon(recordEntry[0]) }}</v-icon
                                >{{ recordEntry[0] }}
                            </h3>
                            <dl class="record-metrics">
                                <div v-for="recordField in visibleRecordFields" :key="recordField">
                                    <dt>
                                        <v-icon size="16">{{ getRecordIcon(recordField) }}</v-icon
                                        >{{ recordLabels[recordField] }}
                                    </dt>
                                    <dd>{{ recordEntry[1][recordField] ? getRecordValue(recordEntry[1], recordField) : "—" }}</dd>
                                </div>
                            </dl>
                        </section>
                        <div class="ml-md-4 mt-4 text-center text-md-left">
                            <v-btn color="secondary" title="Go to my personal records" to="/dashboard/records" variant="text" size="small" rounded>
                                <v-icon start>mdi-medal</v-icon>
                                My personal records
                            </v-btn>
                        </div>
                    </template>
                    <template v-else>
                        <div class="ml-md-4 mt-4 text-center text-md-left">No personal records found. Want to start tracking?</div>
                        <div class="ml-md-4 mt-4 text-center text-md-left">
                            <v-btn color="primary" title="Calculate my personal records" to="/dashboard/records" size="small" rounded>
                                <v-icon start>mdi-medal</v-icon>
                                Start tracking my records
                            </v-btn>
                        </div>
                    </template>
                </v-card-text>
            </v-card>
            <div class="dashboard-notes">
                <div v-if="!user.isPro">Go further with <nuxt-link to="/billing" title="Strautomator PRO">Strautomator PRO</nuxt-link> for {{ currencySymbol }}{{ store.proPlanDetails.price.yearly.toFixed(2) }} per year. Unlock all the features.</div>
                <nuxt-link to="/changelog">What's new in Strautomator <v-icon size="16">mdi-arrow-top-right</v-icon></nuxt-link>
            </div>
        </v-container>
    </div>
</template>

<script setup lang="ts">
import _ from "lodash"

useHead({title: "Dashboard"})

const store = useMainStore()
const api = useApi()
const {mdAndUp} = useDisplay()
const {user} = useUser()
const {stravaStatus, getStravaStatus, getRecordIcon, getSportIcon} = useStrava()
const {currencySymbol} = useSubscription()

const activities = ref<any[]>(null)
const activitiesError = ref(false)
const announcements = ref<any[]>(null)
const lastAnnouncement = ref<any>(null)
const alertAnnouncement = ref(false)

const recipes = computed(() => Object.values(user.value.recipes))

const records = computed(() => {
    const athleteRecords = store.athleteRecords
    return athleteRecords ? _.sortBy(Object.entries(athleteRecords), (r) => r[0].replace("Virtual", "")) : null
})

const visibleRecordFields = ["distance", "movingTime", "elevationGain", "wattsMax", "hrMax", "calories"]
const recordLabels: Record<string, string> = {distance: "Distance", movingTime: "Moving time", elevationGain: "Elevation", wattsMax: "Max power", hrMax: "Max heart rate", calories: "Calories"}

watch(alertAnnouncement, (newVal, oldVal) => {
    if (oldVal && !newVal) {
        readAnnouncement()
    }
})

/**
 * Get the formatted value of the passed record field.
 */
const getRecordValue = (recordDetails: any, field: string) => {
    let result = field.includes("Time") ? (recordDetails[field].value / 3600).toFixed(1) : recordDetails[field].value

    const property: any = _.find(store.recipeProperties, {value: field})
    if (property) {
        const suffix = user.value.profile.units == "imperial" ? property.impSuffix || property.suffix : property.suffix
        if (suffix) {
            result += ` ${suffix}`
        }
    }

    return result
}

/**
 * Load the announcements and recently processed activities.
 */
const loadData = async () => {
    activitiesError.value = false
    try {
        const cachedActivities = getLocalStorage("dashboard-activities")
        if (cachedActivities) {
            activities.value = cachedActivities
        } else {
            activities.value = await api(`/api/strava/${user.value.id}/processed-activities`, {query: {limit: 5}})
            setLocalStorage("dashboard-activities", activities.value, 60)
        }
    } catch (ex) {
        activitiesError.value = true
    }

    // An announcement outage must not prevent activities from loading.
    try {
        const cachedAnnouncements = getLocalStorage("active-announcements")
        if (cachedAnnouncements) {
            announcements.value = cachedAnnouncements
        } else {
            announcements.value = await api(`/api/announcements/${user.value.id}/active`)
            setLocalStorage("active-announcements", announcements.value, 600)
        }
        while (announcements.value.length > 0 && !lastAnnouncement.value) {
            const ann = announcements.value.pop()
            if (!getBrowserCookie(`announcement-${ann.id}`)) {
                lastAnnouncement.value = ann
                alertAnnouncement.value = true
            }
        }
    } catch (ex) {
        console.error("Dashboard.announcements", ex)
    }
}

/**
 * Mark the current announcement as read.
 */
const readAnnouncement = async () => {
    if (!lastAnnouncement.value) return

    try {
        await api(`/api/announcements/${user.value.id}/read`, {method: "POST", body: {id: lastAnnouncement.value.id}})
    } catch (ex) {
        console.error("Dashboard.readAnnouncement", ex)
    }

    setBrowserCookie(`announcement-${lastAnnouncement.value.id}`, new Date().getTime(), 60 * 60 * 24 * 90)
    lastAnnouncement.value = null
}

onMounted(() => {
    getStravaStatus()
    loadData()
})
</script>

<style scoped lang="scss">
.dashboard-overview {
    display: grid;
    gap: 16px;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    margin-bottom: 24px;
    > a {
        align-items: center;
        background: #242423;
        border: 1px solid var(--app-border);
        border-radius: 20px;
        color: inherit;
        display: flex;
        gap: 12px;
        padding: 20px;
        transition:
            background 150ms,
            border-color 150ms;
        &:hover {
            background: #2c2b28;
            border-color: rgba(255, 194, 94, 0.35);
        }
    }
    strong,
    small {
        display: block;
    }
    strong {
        font-size: 1rem;
        font-weight: 600;
    }
    small {
        color: var(--app-muted);
        font-size: 0.75rem;
        margin-bottom: 4px;
    }
    .overview-icon {
        align-items: center;
        background: rgba(255, 179, 64, 0.09);
        border-radius: 14px;
        color: #ffbd61;
        display: flex;
        flex-shrink: 0;
        height: 48px;
        justify-content: center;
        width: 48px;
    }
    .overview-arrow {
        color: var(--app-muted);
        margin-left: auto;
    }
}
.dashboard h2 {
    font-size: 1.2rem;
    font-weight: 600;
    letter-spacing: -0.025em;
}
.dashboard-activities {
    margin-top: 32px;
    > .v-card-title {
        gap: 12px;
        padding: 20px 24px;
        white-space: normal;
        > div {
            min-width: 0;
        }
        h2 {
            line-height: 1.35;
        }
    }
    > .v-card-text {
        padding: 20px 24px 24px;
    }
}
.dashboard-records {
    margin-top: 32px;
    > .v-card-title {
        padding: 20px 24px;
    }
}
.record-sport {
    padding: 20px 24px;
    & + & {
        border-top: 1px solid var(--app-border);
    }
    h3 {
        align-items: center;
        display: flex;
        font-size: 0.875rem;
        gap: 8px;
        margin-bottom: 16px;
    }
}
.record-metrics {
    display: grid;
    gap: 16px;
    grid-template-columns: repeat(6, minmax(0, 1fr));
    dt {
        align-items: center;
        color: var(--app-muted);
        display: flex;
        font-size: 0.6875rem;
        gap: 6px;
    }
    dd {
        color: #f6f1e7;
        font-size: 1.25rem;
        font-weight: 600;
        letter-spacing: -0.035em;
        margin-top: 8px;
    }
}
.dashboard-notes {
    color: var(--app-muted);
    display: flex;
    flex-wrap: wrap;
    font-size: 0.8125rem;
    gap: 12px 24px;
    justify-content: space-between;
    line-height: 1.6;
    margin-top: 24px;
}
@media (max-width: 767px) {
    .dashboard-overview {
        gap: 8px;
        > a {
            align-items: flex-start;
            border-radius: 16px;
            flex-direction: column;
            gap: 12px;
            padding: 14px 10px;
        }
        .overview-icon {
            border-radius: 10px;
            height: 32px;
            width: 32px;
        }
        .overview-arrow,
        small {
            display: none;
        }
        strong {
            font-size: 0.8125rem;
            line-height: 1.4;
        }
    }
    .record-metrics {
        gap: 20px 12px;
        grid-template-columns: repeat(3, minmax(0, 1fr));
    }
    .record-sport {
        padding-inline: 16px;
    }
    .dashboard-activities {
        > .v-card-title {
            padding: 20px 16px;
        }
        > .v-card-text {
            padding: 16px;
        }
    }
    .record-metrics dt {
        display: block;
        font-size: 0.625rem;
        .v-icon {
            display: none;
        }
    }
    .record-metrics dd {
        font-size: 1.125rem;
    }
}
@media (max-width: 380px) {
    .dashboard-overview {
        gap: 6px;
        > a {
            padding-inline: 8px;
        }
        strong {
            font-size: 0.75rem;
        }
    }
}
@media (prefers-reduced-motion: reduce) {
    .dashboard-overview > a {
        transition: none;
    }
}
</style>
