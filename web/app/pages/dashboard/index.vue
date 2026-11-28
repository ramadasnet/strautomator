<template>
    <div>
        <v-container class="dashboard" fluid>
            <header class="dashboard-heading">
                <div>
                    <div class="dashboard-eyebrow">Your dashboard <span v-if="user.isPro">/ PRO</span></div>
                    <h1>Hi {{ user && !user.preferences.privacyMode && user.profile.firstName.length < 13 ? user.profile.firstName : "there" }}!</h1>
                    <p>A little less admin. A little more adventure.</p>
                </div>
                <v-btn color="secondary" to="/dashboard/charts" prepend-icon="mdi-chart-bar" variant="outlined" rounded="lg">View charts</v-btn>
            </header>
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
                    <v-icon color="primary">mdi-file-tree-outline</v-icon>
                    <div>
                        <strong>{{ recipes.length }} <span>automations</span></strong
                        ><small>Manage your automation rules</small>
                    </div>
                    <v-icon class="overview-arrow" size="18">mdi-chevron-right</v-icon>
                </nuxt-link>
                <nuxt-link to="/automations/history">
                    <v-icon color="primary">mdi-history</v-icon>
                    <div><strong>Activity history</strong><small>Every automation, in one place</small></div>
                    <v-icon class="overview-arrow" size="18">mdi-chevron-right</v-icon>
                </nuxt-link>
                <nuxt-link :to="user.preferences.privacyMode ? '/account' : '/dashboard/records'">
                    <v-icon color="primary">{{ user.preferences.privacyMode ? "mdi-incognito" : "mdi-medal-outline" }}</v-icon>
                    <div>
                        <strong>{{ user.preferences.privacyMode ? "Privacy mode" : "Personal records" }}</strong
                        ><small>{{ user.preferences.privacyMode ? "Your privacy settings" : "Your best efforts, tracked" }}</small>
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
                        <v-icon color="primary" size="20" class="mr-2">mdi-check-circle-outline</v-icon>
                        <h2>Last automated activities</h2>
                        <v-spacer />
                        <v-btn to="/activities/recent" color="secondary" variant="text" size="small" append-icon="mdi-arrow-right">All recent</v-btn>
                    </v-card-title>
                    <v-card-text class="pl-0 pr-0">
                        <div class="mt-4 pl-4 pr-4" v-if="activitiesError" role="status">
                            <p>We couldn't load your recent activities.</p>
                            <v-btn @click="loadData" color="primary" variant="outlined" prepend-icon="mdi-refresh" rounded="lg">Try again</v-btn>
                        </div>
                        <div class="mt-4 pl-4 pr-4" v-else-if="!activities" role="status">
                            <div class="mb-4">
                                <v-progress-circular class="mr-1 mt-n1" size="16" width="2" indeterminate></v-progress-circular>
                                Loading recent activities...
                            </div>
                        </div>
                        <div class="mt-4 pl-4 pr-4" v-else-if="activities.length == 0">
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

                        <div class="ml-md-4 mt-4 text-center text-md-left">
                            <v-btn color="primary" title="Go to my automations history" to="/automations/history" size="small" rounded>
                                <v-icon start>mdi-history</v-icon>
                                Automation history
                            </v-btn>
                        </div>
                    </v-card-text>
                </v-card>
            </div>

            <v-card v-if="!user?.preferences.privacyMode" class="mt-4" variant="outlined">
                <v-card-title class="bg-accent"
                    ><v-icon color="primary" size="20" class="mr-2">mdi-medal-outline</v-icon>
                    <h2>Personal records</h2></v-card-title
                >
                <v-card-text class="pl-0 pr-0">
                    <template v-if="records">
                        <v-table :class="{'mt-2': !mdAndUp}">
                            <thead>
                                <tr>
                                    <th><span class="d-sr-only">Sport</span></th>
                                    <th class="text-center" v-for="recordField in visibleRecordFields" :title="recordField" :key="'th-' + recordField">
                                        <v-icon aria-hidden="true">{{ getRecordIcon(recordField) }}</v-icon>
                                        <span class="d-sr-only">{{ recordField }}</span>
                                    </th>
                                </tr>
                            </thead>
                            <tbody>
                                <tr v-for="recordEntry in records" :key="recordEntry[0]">
                                    <td class="text-center">
                                        <v-icon aria-hidden="true">{{ getSportIcon(recordEntry[0]) }}</v-icon>
                                        <span class="d-sr-only">{{ recordEntry[0] }}</span>
                                    </td>
                                    <td class="text-center" v-for="recordField in visibleRecordFields" :key="'td-' + recordField">
                                        {{ recordEntry[1][recordField] ? getRecordValue(recordEntry[1], recordField) : "-" }}
                                    </td>
                                </tr>
                            </tbody>
                        </v-table>
                        <v-divider />
                        <div class="ml-md-4 mt-4 text-center text-md-left">
                            <v-btn color="primary" title="Go to my personal records" to="/dashboard/records" size="small" rounded>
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

const visibleRecordFields = computed(() => {
    if (mdAndUp.value) {
        return ["distance", "movingTime", "elevationGain", "wattsMax", "hrMax", "calories"]
    }
    return ["distance", "elevationGain", "wattsMax", "hrMax"]
})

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

    // On mobile we do not add the suffix due to space.
    if (!mdAndUp.value) {
        return result
    }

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
.dashboard-heading {
    align-items: center;
    display: flex;
    flex-wrap: wrap;
    gap: 16px;
    justify-content: space-between;
    margin-bottom: 28px;

    h1 {
        margin: 6px 0;
    }

    p {
        color: var(--app-muted);
        font-size: 0.9375rem;
        margin: 0;
    }
}

.dashboard-eyebrow {
    color: var(--app-muted);
    font-size: 0.6875rem;
    font-weight: 600;
    letter-spacing: 0.12em;
    text-transform: uppercase;

    span {
        color: rgb(var(--v-theme-primary));
        margin-left: 4px;
    }
}

.dashboard-overview {
    border-block: 1px solid var(--app-border);
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    margin-bottom: 28px;
    padding-block: 20px;

    > a {
        align-items: center;
        color: inherit;
        display: flex;
        gap: 12px;
        padding-inline: 20px;

        &:first-child {
            padding-left: 0;
        }

        &:not(:first-child) {
            border-left: 1px solid var(--app-border);
        }

        &:hover strong {
            color: rgb(var(--v-theme-secondary));
        }
    }

    strong,
    small {
        display: block;
    }

    strong {
        font-size: 0.9375rem;
        font-weight: 600;
    }

    small {
        color: var(--app-muted);
        font-size: 0.75rem;
        margin-top: 4px;
    }

    .overview-arrow {
        color: var(--app-muted);
        margin-left: auto;
    }
}

.dashboard h2 {
    font-size: 1rem;
    font-weight: 600;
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
        gap: 18px;
        grid-template-columns: 1fr;

        > a {
            padding-inline: 0;

            &:not(:first-child) {
                border-left: 0;
            }
        }
    }
}
</style>
