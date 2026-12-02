// Strautomator Core

// Node env defaults to development.
if (!process.env.NODE_ENV) {
    process.env.NODE_ENV = "development"
}
const nodeEnv = process.env.NODE_ENV

// Logs to the console by default.
import fs from "fs"
import logger from "anyhow"
logger.setup("console")
logger.setOptions({
    appName: "Strautomator",
    timestamp: false,
    levelOnConsole: true,
    preprocessors: ["friendlyErrors", "maskSecrets"]
})

// Defaults to gcp-strautomator.json in the app root or the current user's home
// folder if no credentials were set for GCP.
if (nodeEnv != "production" && !process.env.GOOGLE_APPLICATION_CREDENTIALS) {
    let credPath = `${process.cwd()}/gcp-strautomator.json`
    if (!fs.existsSync(credPath)) {
        credPath = `${require("os").homedir()}/gcp-strautomator.json`
    }
    process.env.GOOGLE_APPLICATION_CREDENTIALS = credPath

    logger.setOptions({timestamp: true})
    logger.warn("Strautomator.startup", `GOOGLE_APPLICATION_CREDENTIALS defaulting to ${credPath}`)
}

// Check if JSON logging (for Google Cloud Logging) should be used instead of simple text.
if (nodeEnv == "production" && process.env.JSON_LOGGING) {
    const consoleLog = (level, message) => {
        level = level.toUpperCase()
        if (level == "WARN") level = "WARNING"
        console.log(JSON.stringify({severity: level, message: message}))
    }
    const gcloudLogging = {
        name: "gcloud",
        log: consoleLog
    }

    logger.setOptions({levelOnConsole: false})
    logger.info("Strautomator.startup", "Switching to JSON logging now")
    logger.setup(gcloudLogging)
}

// Init settings.
import setmeup = require("setmeup")
setmeup.readOnly = true

// Init in-memory cache.
import cache from "bitecache"

// Load Core modules and event manager.
import {Database} from "./database"
export const database: Database = Database.Instance
import {Storage} from "./storage"
export const storage: Storage = Storage.Instance
import {Mailer} from "./mailer"
export const mailer: Mailer = Mailer.Instance
import {GitHub} from "./github"
export const github: GitHub = GitHub.Instance
import {Maps} from "./maps"
export const maps: Maps = Maps.Instance
import {PayPal} from "./paypal"
export const paypal: PayPal = PayPal.Instance
import {PaddleWrapper} from "./paddle"
export const paddle: PaddleWrapper = PaddleWrapper.Instance
import {Routes} from "./routes"
export const routes: Routes = Routes.Instance
import {Strava} from "./strava"
export const strava: Strava = Strava.Instance
import {Komoot} from "./komoot"
export const komoot: Komoot = Komoot.Instance
import {AI} from "./ai"
export const ai: AI = AI.Instance
import {Gemini} from "./gemini"
export const gemini: Gemini = Gemini.Instance
import {OpenRouter} from "./openrouter"
export const openrouter: OpenRouter = OpenRouter.Instance
import {FitParser} from "./fitparser"
export const fitparser: FitParser = FitParser.Instance
import {Garmin} from "./garmin"
export const garmin: Garmin = Garmin.Instance
import {Wahoo} from "./wahoo"
export const wahoo: Wahoo = Wahoo.Instance
import {Spotify} from "./spotify"
export const spotify: Spotify = Spotify.Instance
import {Lastfm} from "./lastfm"
export const lastfm: Lastfm = Lastfm.Instance
import {Music} from "./music"
export const music: Music = Music.Instance
import {Weather} from "./weather"
export const weather: Weather = Weather.Instance
import {Users} from "./users"
export const users: Users = Users.Instance
import {Subscriptions} from "./subscriptions"
export const subscriptions: Subscriptions = Subscriptions.Instance
import {Recipes} from "./recipes"
export const recipes: Recipes = Recipes.Instance
import {GearWear} from "./gearwear"
export const gearwear: GearWear = GearWear.Instance
import {Notifications} from "./notifications"
export const notifications: Notifications = Notifications.Instance
import {Announcements} from "./announcements"
export const announcements: Announcements = Announcements.Instance
import {Calendar} from "./calendar"
export const calendar: Calendar = Calendar.Instance
import {GDPR} from "./gdpr"
export const gdpr: GDPR = GDPR.Instance
import {EventManager} from "./eventmanager"
export const events: EventManager = EventManager.Instance

// Export types and helpers.
export type {HttpRequest, HttpResponseWriter} from "./http"
export * from "./gearwear/types"
export * from "./recipes/types"
export * from "./recipes/actions"
export * from "./routes/types"
export * from "./strava/types"
export * from "./komoot/types"
export * from "./fitparser/types"
export * from "./garmin/types"
export * from "./spotify/types"
export * from "./lastfm/types"
export * from "./music/types"
export * from "./wahoo/types"
export * from "./users/types"
export * from "./subscriptions/types"
export * from "./calendar/types"
export * from "./notifications/types"
export * from "./announcements/types"
export * from "./github/types"
export * from "./paypal/types"
export * from "./paddle/types"
export * from "./weather/types"
export * as logHelper from "./loghelper"

// Import the custom dayjs implementation.
import dayjs from "./dayjs"

// Flag if the server is shutting down.
let terminating = false
let infisicalReady: ReturnType<typeof setmeup.loadFromInfisical>

/**
 * Startup routine.
 * @param quickStart Quick start modules will not wait and do less live requests.
 * @param onSettingsReady Called once the final settings are loaded, before initializing feature modules.
 */
export const startup = async (quickStart?: boolean, onSettingsReady?: () => void) => {
    logger.info("Strautomator.startup", `PID ${process.pid}`)

    // Set it to gracefully shutdown.
    process.on("SIGINT", shutdown)
    process.on("SIGTERM", shutdown)

    let settings: any
    let defaultSmtp: Parameters<Mailer["init"]>[1]

    try {
        defaultSmtp = setmeup.load(`${__dirname}/../settings.json`).mailer.smtp
        setmeup.load(`${__dirname}/../settings.${nodeEnv}.json`)
        setmeup.load()

        const legacyKeys = Object.keys(process.env).filter((key) => key.startsWith("SMU_") && !key.startsWith("SMU_CRYPTO_") && !key.startsWith("SMU_INFISICAL_") && key !== "SMU_APP_STARTED" && process.env[`STR_${key.slice(4)}`] === undefined)
        if (legacyKeys.length) {
            logger.warn("Strautomator.startup", `The SMU_ settings prefix is deprecated. Rename these app settings to STR_: ${legacyKeys.join(", ")}. Loading legacy settings for compatibility.`)
            setmeup.loadFromEnv("SMU_")
        }
        setmeup.loadFromEnv("STR_")

        settings = setmeup.settings

        if (!infisicalReady) {
            const config = settings.infisical
            if (config?.clientId) {
                if (!config.clientSecret || !config.projectId) {
                    throw new Error("infisical.clientSecret and infisical.projectId are required when infisical.clientId is set")
                }
                infisicalReady = setmeup.newInstance().loadFromInfisical(config)
            } else {
                logger.debug("Strautomator.startup", "Infisical not configured, skipping")
                infisicalReady = Promise.resolve(null)
            }
        }
        const infisicalSettings = await infisicalReady
        if (infisicalSettings) {
            const {infisical, ...appSettings} = infisicalSettings
            setmeup.loadJson(appSettings)
            setmeup.loadFromEnv("STR_")
        }
        if (settings.infisical) {
            delete process.env.STR_infisical_clientSecret
            settings.infisical.clientSecret = null
        }

        // Check basic settings.
        if (!settings.gcp.projectId) {
            throw new Error("Missing the mandatory gcp.projectId setting")
        }
        if (!settings.app.url) {
            throw new Error("Missing the mandatory app.url setting")
        }

        // Running locally on dev? Load local-only settings as the last loaded file so it overwrites everything else.
        if (nodeEnv == "development") {
            setmeup.load("settings.local.json")
        }

        // Debugging enabled?
        if (settings.app.debug) {
            logger.options.levels.push("debug")
            if (!process.env.DEBUG) {
                process.env.DEBUG = "true"
            }
        }
    } catch (ex) {
        logger.error("Strautomator.startup", "Failed to load local settings", ex)
        return process.exit(1)
    }

    try {
        if (quickStart) {
            storage.init(quickStart)
        } else {
            await storage.init()
        }

        // Get extra settings from Google Cloud Storage? To do so you must set the correct
        // bucket and filename on the settings, or via environment variables.
        if (settings.gcp.downloadSettings.bucket) {
            const path = require("path")
            const downloadSettings = settings.gcp.downloadSettings
            const targetFolder = downloadSettings.target || path.dirname(require.main.filename)
            const targetFile = path.resolve(targetFolder, "settings.from-gcp.json")
            const loadOptions = {crypto: true, destroy: true}

            try {
                await storage.downloadFile(downloadSettings.bucket, downloadSettings.filename, targetFile)
                setmeup.load(targetFile, loadOptions)
            } catch (ex) {
                logger.error("Strautomator.startup", `Could not download ${downloadSettings.filename} from GCP bucket ${downloadSettings.bucket}`, ex)
            }
        }
    } catch (ex) {
        logger.error("Strautomator.startup", "Failed to load settings from the storage bucket", ex)
        return process.exit(1)
    }

    if (typeof onSettingsReady === "function") onSettingsReady()

    // Start the database before other modules.
    await database.init()

    // Helper to init a core module.
    const initModule = async (module) => {
        try {
            const moduleName = module.constructor.name.toLowerCase()
            const modSettings = settings[moduleName]

            if (modSettings?.disabled) {
                logger.warn("Strautomator.startup", module.constructor.name, "Skip, module is disabled on settings")
            } else {
                const ready = module === mailer ? mailer.init(quickStart, defaultSmtp) : module.init(quickStart)
                if (!quickStart) await ready
            }
        } catch (ex) {
            logger.error("Strautomator.startup", "Failed to start a core module, will exit...", ex)
            return process.exit(1)
        }
    }

    // Init individual modules now. Start with the most important modules, than the rest.
    const coreModules = [github, paypal, paddle, strava, users, subscriptions]
    await Promise.all(coreModules.map(initModule))
    const secondaryModules = [ai, announcements, calendar, gearwear, gdpr, mailer, maps, notifications, openrouter, recipes, weather]
    await Promise.allSettled(secondaryModules.map(initModule))
    const optionalModules = [garmin, gemini, komoot, lastfm, music, spotify, wahoo]
    await Promise.allSettled(optionalModules.map(initModule))

    process.env.STR_APP_STARTED = "1"

    // Running locally? Setup the necessary cron jobs which are
    // otherwise defined as Cloud Functions in production.
    if (nodeEnv == "development" && process.env.STRAUTOMATOR_CRON) {
        try {
            logger.warn("Strautomator.startup", "Setting up cron jobs directly")

            // Process queued activities every 2 minutes.
            const processQueuedActivities = async () => {
                await strava.activityProcessing.processQueuedActivities()
            }
            setInterval(processQueuedActivities, 1002 * 60 * 2)

            // Cleanup old queued activities every hour.
            const cleanupQueuedActivities = async () => {
                const beforeDate = dayjs().subtract(settings.strava.processingQueue.maxAge, "seconds").toDate()
                const activities = await strava.activityProcessing.getExpiredQueuedActivities(beforeDate)

                for (let activity of activities) {
                    await strava.activityProcessing.deleteQueuedActivity(activity)
                }
            }
            setInterval(cleanupQueuedActivities, 1060 * 60 * 60)

            // Regenerate calendars every 3 minutes.
            const regenerateCalendars = async () => {
                const pendingCalendars = await calendar.getPendingUpdate()
                for (let pCalendar of pendingCalendars) {
                    const cUser = await users.getById(pCalendar.userId)
                    await calendar.generate(cUser, pCalendar)
                }
            }
            setInterval(regenerateCalendars, 1003 * 60 * 3)

            // Cleanup cached Strava responses, processed activities, notifications and GDPR archives right away.
            strava.cleanupCache()
            strava.activityProcessing.deleteProcessedActivities(null, settings.strava.processedActivities.maxAgeDays)
            gdpr.clearArchives()

            // Process GearWear configurations.
            gearwear.processRecentActivities()
        } catch (ex) {
            logger.error("Strautomator.startup", "Failed to setup cron jobs", ex)
        }
    }
}

// Shutdown script.
export const shutdown = async (code) => {
    if (terminating) return
    terminating = true

    // Code defaults to 0.
    if (!code) code = 0

    logger.warn("Strautomator.shutdown", `Code ${code}`, "Terminating the service now...")

    try {
        cache.clear()

        // Remove Strava webhook on development.
        const settings = setmeup.settings
        if (nodeEnv == "development" && settings.strava.webhookDisabled != true) {
            await strava.webhooks.cancelWebhook()
        }
    } catch (ex) {
        logger.warn("Strautomator.shutdown", ex)
    }

    logger.warn("Strautomator.shutdown", "Service terminated")
    process.exit()
}
