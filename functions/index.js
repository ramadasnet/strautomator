// Strautomator Functions: Main Wrapper

process.env.JSON_LOGGING = true

// Check if core has started.
const core = require("strautomator-core")
const startupCheck = async (enabledModules) => {
    if (!settings.app || !settings.gcp) {
        await core.startup(true, enabledModules)
    }
}

// Settings and individual function modules.
const settings = require("setmeup").settings
const calendar = require("./lib/calendar")
const garmin = require("./lib/garmin")
const gearwear = require("./lib/gearwear")
const notifications = require("./lib/notifications")
const spotify = require("./lib/spotify")
const strava = require("./lib/strava")
const subscriptions = require("./lib/subscriptions")
const users = require("./lib/users")
const wahoo = require("./lib/wahoo")
const logger = require("anyhow")

// Helper to update users, activities and usage stats.
const updateCounters = async () => {
    try {
        const stats = {
            activities: await strava.countActivities(),
            recipes: await users.countRecipeUsage(),
            users: await users.countUsers(),
            subscriptions: await subscriptions.countSubscriptions()
        }

        await core.database.appState.set("stats", stats)
    } catch (ex) {
        logger.warn("Functions.updateCounters", ex.message || ex.toString())
    }
}

// Quarter-hourly tasks wrapper. Every timezone has its midnight at a multiple of 15 minutes.
exports.quarterHourlyTasks = async () => {
    await startupCheck(["recipes", "users"])
    await users.resetScheduledCounters()
    return
}

// Hourly tasks wrapper.
exports.hourlyTasks = async () => {
    await startupCheck(["calendar", "komoot", "mailer", "maps", "recipes", "strava", "subscriptions", "users", "weather"])

    // Safety net in case the quarter-hourly tasks are failing or not scheduled. Counters are never reset twice.
    await users.resetScheduledCounters()

    try {
        await strava.setupWebhook()
        await calendar.regenerate()
        await strava.apiCheckStatus()
    } catch (ex) {
        logger.warn("Functions.hourlyTasks", ex.message || ex.toString())
    }
    return
}

// Daily tasks wrapper.
exports.dailyTasks = async () => {
    await startupCheck(["calendar", "gearwear", "komoot", "mailer", "notifications", "recipes", "strava", "subscriptions", "users"])

    // Executed first, as the yearly reset depends on the current date and would be lost if another task fails.
    await users.resetRecipeCounters()

    try {
        await gearwear.processRecentActivities()
        await strava.cleanupQueuedActivities()
        await strava.cleanupCache()
        await strava.apiCheckStatus()
        await subscriptions.checkExpiring()
        await spotify.checkSpotify()
    } catch (ex) {
        logger.warn("Functions.dailyTasks", ex.message || ex.toString())
    }
    return
}

// Monthly tasks (executed monthly on the 15th).
exports.monthlyTasks = async () => {
    await startupCheck(["calendar", "gearwear", "github", "mailer", "notifications", "paddle", "paypal", "strava", "subscriptions", "users"])

    try {
        await notifications.sendEmailReminders()
        await gearwear.notifyRecentIdle()
        await users.deleteArchivedStats()
        await subscriptions.checkMissing()
        await subscriptions.checkPaddle()
        await subscriptions.checkGitHub()
        await subscriptions.checkPayPal()
    } catch (ex) {
        logger.warn("Functions.monthlyTasks", ex.message || ex.toString())
    }
    return
}

// Weekend maintenance wrapper.
exports.weekendMaintenance = async () => {
    await startupCheck(["calendar", "garmin", "gearwear", "maps", "notifications", "paddle", "spotify", "strava", "subscriptions", "users", "wahoo"])

    try {
        await strava.cleanupOldActivities()
        await users.cleanupIdle()
        await users.disableFailingRecipes()
        await users.updateFitnessLevel()
        await subscriptions.checkNonActive()
        await spotify.refreshTokens()
        await garmin.refreshTokens()
        await wahoo.refreshProfiles()
        await updateCounters()
    } catch (ex) {
        logger.warn("Functions.weekendMaintenance", ex.message || ex.toString())
    }
    return
}

// Weekly tasks (executed on Wednesday evening).
exports.weeklyTasks = async () => {
    await startupCheck(["github", "strava", "subscriptions", "users"])

    try {
        await users.performanceProcess()
        await subscriptions.checkNonActive()
        await updateCounters()
    } catch (ex) {
        logger.warn("Functions.weeklyTasks", ex.message || ex.toString())
    }
    return
}
