// Checks for the weather home location fallback (run with: npx tsx src/weather/index.spec.ts)

import {FieldValue} from "@google-cloud/firestore"
import weather from "./index"
import {WeatherRequestOptions} from "./types"
import {checkWeather} from "../recipes/conditions"
import {getWeatherTags} from "../recipes/actions"
import {disableProPreferences, validateUserPreferences} from "../users/utils"

let failed = 0

const assert = (cond: any, message: string) => {
    if (!cond) {
        failed++
        console.error(`FAIL: ${message}`)
    } else {
        console.log(`ok: ${message}`)
    }
}

// Minimal settings used by the weather condition check and preferences validation.
require("setmeup").settings.weather = {emptyString: "", defaultProviders: {free: ["openmeteo"], pro: ["openmeteo"]}, openmeteo: {}}

// Stub the provider lookup and record the requested coordinates.
let requested: [number, number][] = []
weather.maxHoursPast = 24 * 365
weather.getLocationWeather = async (options: WeatherRequestOptions) => {
    if (!options.coordinates) return null
    requested.push(options.coordinates)
    return {provider: "stub", temperature: "10°C", feelsLike: "8°C", humidity: "75%", windSpeed: "15 kph", aqi: options.aqi ? 2 : undefined, summary: "Rain", icon: "🌧️", precipitation: "Rain"} as any
}

const home: [number, number] = [52.52, 13.405]
const gps: [number, number] = [48.137, 11.575]
const now = new Date()
const indoor = {id: 1, hasLocation: false, dateStart: new Date(now.valueOf() - 3600000), dateEnd: now, utcStartOffset: 60, totalTime: 3600} as any
const outdoor = {id: 2, hasLocation: true, locationStart: gps, locationEnd: gps, dateStart: new Date(now.valueOf() - 3600000), dateEnd: now, utcStartOffset: 60, totalTime: 3600} as any
const proHome = {id: "1", displayName: "pro", isPro: true, preferences: {homeLocation: {name: "Berlin", coordinates: home}}} as any
const proNoHome = {id: "2", displayName: "pro", isPro: true, preferences: {}} as any
const freeHome = {id: "3", displayName: "free", isPro: false, preferences: {homeLocation: {name: "Berlin", coordinates: home}}} as any

const sameCoords = (a: [number, number], b: [number, number]) => a[0] === b[0] && a[1] === b[1]

const run = async () => {
    // No GPS + home location set: weather fetched for the home location.
    requested = []
    let result = await weather.getActivityWeather(proHome, indoor, false)
    assert(result?.start && result?.end, "no-GPS activity with home location gets start / end weather")
    assert(requested.length == 2 && requested.every((c) => sameCoords(c, home)), "no-GPS activity uses the home coordinates")
    assert(!indoor.locationStart && !indoor.locationEnd && !indoor.hasLocation, "home location is not added to the activity")

    // Long activity: mid weather also uses the home location.
    requested = []
    result = await weather.getActivityWeather(proHome, {...indoor, totalTime: 9000}, false)
    assert(result?.mid && requested.length == 3 && requested.every((c) => sameCoords(c, home)), "no-GPS long activity gets mid weather from the home location")

    // No GPS + no home location: no weather.
    requested = []
    result = await weather.getActivityWeather(proNoHome, indoor, false)
    assert(result === null && requested.length == 0, "no-GPS activity without home location gets no weather")
    assert(weather.getActivityCoordinates(proNoHome, indoor) === null, "no coordinates without home location")

    // Privacy mode: home location is ignored.
    requested = []
    const privacyHome = {...proHome, preferences: {...proHome.preferences, privacyMode: true}}
    result = await weather.getActivityWeather(privacyHome, indoor, false)
    assert(result === null && requested.length == 0, "no-GPS activity gets no weather from the home location in privacy mode")

    // Free users also get the home location fallback.
    requested = []
    result = await weather.getActivityWeather(freeHome, indoor, false)
    assert(result?.start && result?.end && requested.length == 2 && requested.every((c) => sameCoords(c, home)), "free user no-GPS activity gets weather from the home location")
    assert(await checkWeather(freeHome, indoor, {property: "weather.temperature", operator: ">", value: 5} as any), "weather condition passes on free user no-GPS activity with home location")
    const freeTags = await getWeatherTags(freeHome, indoor, {id: "r1", conditions: [], actions: []} as any, "${weather.icon} ${weather.temperature}")
    assert(freeTags?.weather?.icon && freeTags.weather.temperature, "weather tags filled on free user no-GPS activity with home location")

    // GPS activity ignores the home location.
    requested = []
    result = await weather.getActivityWeather(proHome, outdoor, false)
    assert(result?.start && requested.length == 2 && requested.every((c) => sameCoords(c, gps)), "GPS activity ignores the home location")

    // Weather conditions (temperature, windSpeed, humidity, AQI) work on no-GPS activities via the home location.
    assert(await checkWeather(proHome, indoor, {property: "weather.temperature", operator: ">", value: 5} as any), "temperature condition passes on no-GPS activity with home location")
    assert(await checkWeather(proHome, indoor, {property: "weather.windSpeed", operator: ">", value: 10} as any), "windSpeed condition passes on no-GPS activity with home location")
    assert(await checkWeather(proHome, indoor, {property: "weather.humidity", operator: ">", value: 50} as any), "humidity condition passes on no-GPS activity with home location")
    assert(await checkWeather(proHome, indoor, {property: "weather.aqi", operator: "=", value: 2} as any), "aqi condition passes on no-GPS activity with home location")
    assert(!(await checkWeather(proNoHome, indoor, {property: "weather.temperature", operator: ">", value: 5} as any)), "weather condition fails on no-GPS activity without home location")

    // Weather tags (including start / end, temperature, feelsLike, precipitation) work on no-GPS activities via the home location.
    const tags = await getWeatherTags(proHome, indoor, {id: "r1", conditions: [], actions: []} as any, "${weather.icon} ${weather.summary} ${weather.temperature} ${weather.feelsLike} ${weather.start.temperature} ${weather.end.precipitation}")
    assert(tags?.weather?.icon && tags.weather.summary && tags.weather.temperature && tags.weather.feelsLike && tags.weather.start?.temperature && tags.weather.end?.precipitation, "weather tags filled on no-GPS activity with home location")
    assert((await getWeatherTags(proNoHome, indoor, {id: "r1", conditions: [], actions: []} as any, "${weather.icon}")) === null, "no weather tags on no-GPS activity without home location")

    // Preferences validation: valid home location preserved, invalid coords deleted, free user home location kept.
    const validUser: any = {id: "1", displayName: "pro", isPro: true, preferences: {homeLocation: {name: "  Berlin  ", coordinates: ["52.52", "13.405"]}}}
    validateUserPreferences(validUser)
    assert(validUser.preferences.homeLocation?.name == "Berlin" && validUser.preferences.homeLocation.coordinates[0] === 52.52, "valid home location normalized")

    const badCoordsUser: any = {id: "1", displayName: "pro", isPro: true, preferences: {homeLocation: {name: "Mars", coordinates: [999, 0]}}}
    validateUserPreferences(badCoordsUser)
    assert(badCoordsUser.preferences.homeLocation == FieldValue.delete(), "out-of-range coordinates deleted")

    const nullCoordsUser: any = {id: "1", displayName: "pro", isPro: true, preferences: {homeLocation: {name: "Nowhere", coordinates: [null, ""]}}}
    validateUserPreferences(nullCoordsUser)
    assert(nullCoordsUser.preferences.homeLocation == FieldValue.delete(), "null or empty coordinates deleted")

    const badNameObjUser: any = {id: "1", displayName: "pro", isPro: true, preferences: {homeLocation: {name: {toString: 0}, coordinates: [91, 0]}}}
    validateUserPreferences(badNameObjUser)
    assert(badNameObjUser.preferences.homeLocation == FieldValue.delete(), "non-string object name deleted")

    const numericNameUser: any = {id: "1", displayName: "pro", isPro: true, preferences: {homeLocation: {name: 123, coordinates: home}}}
    validateUserPreferences(numericNameUser)
    assert(numericNameUser.preferences.homeLocation == FieldValue.delete(), "numeric name deleted")

    const freePrefUser: any = {id: "3", displayName: "free", isPro: false, preferences: {homeLocation: {name: "Berlin", coordinates: home}}}
    validateUserPreferences(freePrefUser)
    assert(freePrefUser.preferences.homeLocation?.name == "Berlin" && freePrefUser.preferences.homeLocation.coordinates[0] === 52.52, "home location kept for free user")

    // Downgrading to Free keeps the home location.
    const downgradeUser: any = {id: "1", displayName: "pro", preferences: {homeLocation: {name: "Berlin", coordinates: home}}}
    const resetFields = disableProPreferences(downgradeUser)
    assert(!resetFields.includes("homeLocation") && downgradeUser.preferences.homeLocation?.name == "Berlin", "home location kept on downgrade to free")

    if (failed > 0) {
        console.error(`${failed} check(s) failed`)
        process.exit(1)
    }
    console.log("All checks passed")
}

run().catch((ex) => {
    console.error(ex)
    process.exit(1)
})
