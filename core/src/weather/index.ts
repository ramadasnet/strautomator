// Strautomator Core: Weather

import {ActivityWeather, WeatherProvider, WeatherRequestOptions, WeatherRoundTo, WeatherSummary} from "./types"
import {apiRateLimiter, processWeatherSummary, weatherSummaryString} from "./utils"
import {StravaActivity} from "../strava/types"
import {UserData} from "../users/types"
import tomorrow from "./tomorrow"
import openmeteo from "./openmeteo"
import openweathermap from "./openweathermap"
import visualcrossing from "./visualcrossing"
import weatherapi from "./weatherapi"
import _ from "lodash"
import cache from "bitecache"
import logger from "anyhow"
import * as logHelper from "../loghelper"
import dayjs from "../dayjs"
const settings = require("setmeup").settings

/**
 * Weather APIs wrapper.
 */
export class Weather {
    private constructor() {}
    private static _instance: Weather
    static get Instance(): Weather {
        return this._instance || (this._instance = new this())
    }

    /**
     * List of weather providers (as modules).
     */
    providers: WeatherProvider[] = []

    /**
     * How far back in time can we get weather data?
     */
    maxHoursPast: number = 0

    /**
     * How far in the future can we get weather forecasts for?
     */
    maxHoursFuture: number = 0

    // INIT
    // --------------------------------------------------------------------------

    /**
     * Init the Weather wrapper.
     */
    init = async (): Promise<void> => {
        try {
            const all: WeatherProvider[] = [tomorrow, weatherapi, openmeteo, openweathermap, visualcrossing]

            // Iterate and init the weather providers.
            for (let provider of all) {
                const pSettings = settings.weather[provider.name]

                // Disable via settings? Go to next.
                if (pSettings.disabled) {
                    logger.debug("Weather.init", `Provider ${provider.name} disabled on settings`)
                    continue
                }

                // Check if the API secret was set.
                if (!pSettings.secret) {
                    logger.error("Weather.init", `Missing the weather.${provider.name}.secret on settings`)
                    continue
                }

                // Set the API rate limiting object and stats and add provider.
                provider.apiRequest = apiRateLimiter(provider, pSettings.rateLimit)
                provider.stats = {requestCount: 0, errorCount: 0, repeatedErrors: 0, lastRequest: null}
                this.providers.push(provider)

                if (provider.hoursPast > this.maxHoursPast) {
                    this.maxHoursPast = provider.hoursPast
                }
            }

            cache.setup("weather", {expiresIn: settings.weather.cacheDuration, clone: true})
            logger.info("Weather.init", `Loaded ${this.providers.length} providers`)
        } catch (ex) {
            logger.error("Weather.init", ex)
        }
    }

    // METHODS
    // --------------------------------------------------------------------------

    /**
     * Get the coordinates used to fetch weather for the activity. Activities without GPS data
     * fall back to the user's home location (used only for the lookup, never saved to the activity).
     * Returns null if no coordinates are available.
     * @param user The activity owner.
     * @param activity The Strava activity.
     */
    getActivityCoordinates = (user: UserData, activity: StravaActivity): {start: [number, number]; mid: [number, number]; end: [number, number]} => {
        if (activity.hasLocation) {
            return {start: activity.locationStart, mid: activity.locationMid || activity.locationStart, end: activity.locationEnd}
        }

        // Home location is ignored in privacy mode.
        const home = user?.preferences?.privacyMode ? null : user?.preferences?.homeLocation?.coordinates
        if (!Array.isArray(home) || home.length != 2 || !Number.isFinite(home[0]) || !Number.isFinite(home[1]) || home[0] < -90 || home[0] > 90 || home[1] < -180 || home[1] > 180) {
            return null
        }

        return {start: home, mid: home, end: home}
    }

    /**
     * Return the weather for the specified activity.
     * Exceptions won't be thrown, will return null instead.
     * @param user The user requesting a weather report.
     * @param activity The Strava activity.
     * @param aqi Also get air quality data?
     * @param provider Optional, give preference to the specified provider.
     */
    getActivityWeather = async (user: UserData, activity: StravaActivity, aqi: boolean, provider?: string): Promise<ActivityWeather> => {
        const userLog = logHelper.user(user)
        const activityLog = logHelper.activity(activity)

        try {
            const coordinates = this.getActivityCoordinates(user, activity)
            if (!coordinates) {
                logger.warn("Weather.getActivityWeather", userLog, activityLog, "No start / end location, can't fetch weather")
                return null
            }
            if (!activity.hasLocation) {
                logger.info("Weather.getActivityWeather", userLog, activityLog, "No GPS data, using the home location")
            }

            // Stop right here if activity happened too long ago.
            const minDate = dayjs.utc().subtract(this.maxHoursPast, "hours")
            if (minDate.isAfter(activity.dateEnd)) {
                logger.warn("Weather.getActivityWeather", userLog, activityLog, `Happened before ${minDate.format("lll")}, can't fetch weather`)
                return null
            }

            const dateStart = dayjs(activity.dateStart).utcOffset(activity.utcStartOffset)
            const dateEnd = dayjs(activity.dateEnd).utcOffset(activity.utcStartOffset)

            // Fetch weather for the start and end locations of the activity.
            let weather: ActivityWeather = {}
            try {
                weather.start = await this.getLocationWeather({user: user, coordinates: coordinates.start, dDate: dateStart, aqi: aqi, roundTo: WeatherRoundTo.PreviousHour, provider: provider})
                weather.end = await this.getLocationWeather({user: user, coordinates: coordinates.end, dDate: dateEnd, aqi: aqi, roundTo: WeatherRoundTo.NextHour, provider: weather.start?.provider || provider || null})
            } catch (innerEx) {
                logger.error("Weather.getActivityWeather", userLog, activityLog, innerEx)
            }

            // Weather in the middle of the activity is restricted to PRO users and activities longer than 2 hours.
            if (user.isPro && activity.totalTime > 7200) {
                try {
                    const seconds = activity.totalTime / 2
                    const dateMid = dayjs(activity.dateStart).add(seconds, "seconds").utcOffset(activity.utcStartOffset)
                    weather.mid = await this.getLocationWeather({user: user, coordinates: coordinates.mid, dDate: dateMid, aqi: aqi, provider: weather.start?.provider || provider || null})
                } catch (innerEx) {
                    logger.error("Weather.getActivityWeather", userLog, activityLog, "Mid location", innerEx)
                }
            }

            // Make sure weather result is valid.
            if (!weather.start && !weather.mid && !weather.end) {
                throw new Error("Failed to get the activity weather")
            }

            const startSummary = weather.start ? `Start ${dateStart.format("LT")}, ${weather.start.provider}: ${weather.start.temperature} - ${weather.start.summary}` : "No weather for start location"
            const endSummary = weather.end ? `End ${dateEnd.format("LT")}, ${weather.end.provider}: ${weather.end.temperature} - ${weather.end.summary}` : "No weather for end location"
            logger.info("Weather.getActivityWeather", userLog, activityLog, startSummary, endSummary)

            // Append the weather summary to the activity in case we need to reuse for AI insights.
            if (user.preferences.aiEnabled) {
                const anySummary = weather.mid || weather.start || weather.end
                if (anySummary) {
                    activity.weatherSummary = weatherSummaryString(anySummary)
                }
            }

            return weather
        } catch (ex) {
            logger.error("Weather.getActivityWeather", userLog, activityLog, ex)
            return null
        }
    }

    /**
     * Gets the weather for a given location and date.
     * @param options The weather request options.
     */
    getLocationWeather = async (options: WeatherRequestOptions): Promise<WeatherSummary> => {
        const userLog = options.user ? `User ${options.user.id} ${options.user.displayName}` : "Unknown user"
        const coordinatesLog = options.coordinates?.join(", ") || "no coordinates"
        const dateLog = options.dDate?.format("lll") || "no date"

        if (!options.dDate || !options.coordinates || options.coordinates.length != 2 || isNaN(options.coordinates[0]) || isNaN(options.coordinates[1])) {
            logger.warn("Weather.getLocationWeather", userLog, coordinatesLog, dateLog, "Missing coordinates or date, won't fetch")
            return null
        }

        // Round coordinates to 11 meters.
        options.coordinates = options.coordinates.map((c) => parseFloat(c.toFixed(4))) as [number, number]

        let result: WeatherSummary
        let providerModule: WeatherProvider

        const user = options.user
        const preferences = user.preferences
        const utcDate = options.dDate.utc()
        const utcNow = dayjs.utc()
        const hours = utcNow.diff(utcDate, "hours")

        // Get provider from parameter, then preferences, finally the default from settings.
        const isExplicitProvider = !!options.provider
        const selectedProvider = options.provider || preferences?.weatherProvider
        const language = preferences?.language || "en"
        const isLocalized = (providerName: string) => !!this.providers.find((p) => p.name == providerName)?.localized
        options.provider = selectedProvider || _.sample(user.isPro ? settings.weather.defaultProviders.pro : settings.weather.defaultProviders.free)

        // Look on cache first. Cache is rounded to 5 minutes and stores raw weather data so units and
        // translations are applied per user. Users with a selected provider get only results from that
        // provider, otherwise use the latest compatible result from any provider.
        const cacheId = `${options.coordinates.join("-")}-${Math.round(options.dDate.valueOf() / 1000 / 300)}${options.aqi ? "-aqi" : ""}`
        const getLatestCached = (): WeatherSummary => cache.get(`weather`, cacheId) || cache.get(`weather`, `${cacheId}-${language}`)
        let cached: WeatherSummary = selectedProvider ? cache.get(`weather`, isLocalized(selectedProvider) ? `${cacheId}-${selectedProvider}-${language}` : `${cacheId}-${selectedProvider}`) : getLatestCached()

        // Get providers that accept the given date and are under the daily usage quota.
        const availableProviders = this.providers.filter((p) => {
            if (p.hoursPast < hours) return false
            if (p.hoursFuture < hours * -1) return false
            if (p.disabledTillDate && utcNow.isBefore(p.disabledTillDate)) return false
            return p.stats.requestCount < settings.weather[p.name].rateLimit.perDay || utcNow.diff(p.stats.lastRequest, "hours") > 16
        })

        // Preferred provider can't be used right now? The weather would come from another provider anyway, so accept any compatible cached result.
        if (!cached && !isExplicitProvider && !_.some(availableProviders, {name: options.provider})) {
            cached = getLatestCached()
        }
        if (cached) {
            try {
                processWeatherSummary(cached, options.dDate, preferences)
            } catch (ex) {
                logger.error("Weather.getLocationWeather.fromCache", userLog, coordinatesLog, dateLog, ex)
            }
            logger.info("Weather.getLocationWeather.fromCache", userLog, coordinatesLog, dateLog, cached.provider, `${cached.temperature} - ${cached.summary}`)
            return cached
        }

        // No providers available at the moment? Stop here.
        if (availableProviders.length == 0) {
            logger.warn("Weather.getLocationWeather", userLog, coordinatesLog, dateLog, "No weather providers available for that query")
            return null
        }

        // Get a list (max 3) of providers to be used for this request.
        let currentProviders: WeatherProvider[] = _.remove(availableProviders, {name: options.provider})
        if (currentProviders.length > 0) {
            currentProviders = _.concat(currentProviders, _.sampleSize(availableProviders, 2))
        } else {
            currentProviders = _.sampleSize(availableProviders, 2)
        }

        // Helper function to fetch weather data using the existing available providers.
        const fetchWeather = async () => {
            try {
                providerModule = currentProviders.shift()

                result = await providerModule.getWeather(user, options.coordinates, options.dDate, options.roundTo)
                if (result && result.humidity && !_.isNaN(result.temperature)) {
                    providerModule.disabledTillDate = null
                    providerModule.stats.repeatedErrors = 0
                } else {
                    throw new Error("No valid weather summary returned")
                }
            } catch (ex) {
                const failedProviderName = providerModule.name
                const status = ex.response?.status || 500
                providerModule.stats.repeatedErrors++

                // Rate limits reached, or too many consecutive errors?
                if (status == 402) {
                    providerModule.disabledTillDate = utcNow.endOf("day").add(1, "hour").toDate()
                    logger.warn("Weather.getLocationWeather", failedProviderName, "Daily quota reached")
                } else if (status == 429) {
                    providerModule.disabledTillDate = utcNow.add(2, "hours").toDate()
                    logger.warn("Weather.getLocationWeather", failedProviderName, "Hourly quota reached")
                }
                if (providerModule.stats.repeatedErrors >= settings.weather.maxRepeatedErrors) {
                    providerModule.disabledTillDate = utcNow.add(12, "hours").toDate()
                    providerModule.stats.repeatedErrors = 0
                    logger.warn("Weather.getLocationWeather", failedProviderName, "Temporarily disabled, too many repeated errors")
                }

                // Still has other providers to try and fetch the weather?
                if (currentProviders.length > 0) {
                    logger.warn("Weather.getLocationWeather", userLog, coordinatesLog, dateLog, `${failedProviderName} failed, will try another`, ex.message)
                } else {
                    logger.error("Weather.getLocationWeather", userLog, coordinatesLog, dateLog, failedProviderName, ex)
                }
            }
        }

        // Keep trying to fetch weather data.
        while (!result && currentProviders.length > 0) {
            await fetchWeather()
        }

        // No valid weather found?
        if (!result) {
            return null
        }

        // Some providers have the AIQ returned by default but some don't, so here we get
        // the list of providers with AIQ supported to get the value separately, if needed.
        if (!result.aqi && options.aqi) {
            const aqiProviders = this.providers.filter((p) => p.getAirQuality)

            while (!result.aqi && aqiProviders.length > 0) {
                try {
                    providerModule = _.sample(aqiProviders)
                    _.pull(aqiProviders, providerModule)
                    result.aqi = await providerModule.getAirQuality(options.user, options.coordinates, options.dDate, options.roundTo)
                } catch (aqiEx) {
                    if (aqiProviders.length > 0) {
                        logger.warn("Weather.getLocationWeather", userLog, coordinatesLog, dateLog, `Air quality: ${providerModule.name} failed, will try another`, aqiEx.message)
                    } else {
                        logger.error("Weather.getLocationWeather", userLog, coordinatesLog, dateLog, `Air quality: ${providerModule.name}`, aqiEx)
                    }
                }
            }
        }

        // Keep the raw data untouched for caching, then process a clone with this user's units and language.
        const rawResult = result
        result = structuredClone(rawResult)

        try {
            processWeatherSummary(result, options.dDate, preferences)

            // Save raw data to cache (by provider, and as the latest result). Localized providers are keyed
            // by language so provider-translated summaries are not served to users with another language.
            const localized = isLocalized(rawResult.provider)
            cache.set(`weather`, localized ? `${cacheId}-${rawResult.provider}-${language}` : `${cacheId}-${rawResult.provider}`, rawResult)
            cache.set(`weather`, localized ? `${cacheId}-${language}` : cacheId, rawResult)
        } catch (ex) {
            logger.error("Weather.getLocationWeather", userLog, coordinatesLog, dateLog, ex)
        }

        logger.info("Weather.getLocationWeather", userLog, coordinatesLog, dateLog, result.provider, `${result.temperature} - ${result.summary}`)

        return result
    }
}

// Exports...
export default Weather.Instance
