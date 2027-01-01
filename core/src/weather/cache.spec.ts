// Checks for the weather cache and the selected provider (run with: npx tsx src/weather/cache.spec.ts)

import weather from "./index"
import cache from "bitecache"
import dayjs from "../dayjs"

let failed = 0

const assert = (cond: any, message: string) => {
    if (!cond) {
        failed++
        console.error(`FAIL: ${message}`)
    } else {
        console.log(`ok: ${message}`)
    }
}

const rateLimit = {perDay: 1000}
require("setmeup").settings.weather = {emptyString: "N/A", maxRepeatedErrors: 5, defaultProviders: {free: ["a"], pro: ["a"]}, a: {rateLimit}, b: {rateLimit}}
cache.setup("weather", 900)

// Fake providers, no network calls. Requests made to each provider are recorded.
let requested: string[] = []
let failing: string[] = []
const fakeProvider = (name: string, temperature: number): any => ({
    name: name,
    title: name,
    hoursPast: 48,
    hoursFuture: 48,
    getWeather: async () => {
        requested.push(name)
        if (failing.includes(name)) throw new Error(`${name} failed`)
        return {provider: name, summary: "Clear", temperature: temperature, humidity: 50, extraData: {timeOfDay: "day"}}
    }
})

// Start each check with an empty cache and healthy providers.
const reset = () => {
    cache.clear("weather")
    requested = []
    failing = []
    weather.providers = [fakeProvider("a", 10), fakeProvider("b", 20)]
    weather.providers.forEach((p) => (p.stats = {requestCount: 0, errorCount: 0, repeatedErrors: 0, lastRequest: null}))
    weather.maxHoursPast = 48
}

const date = dayjs.utc().subtract(3, "hours")
const noPreference = {id: "1", displayName: "none", isPro: true, preferences: {}} as any
const prefersA = {id: "2", displayName: "a", isPro: true, preferences: {weatherProvider: "a"}} as any
const prefersB = {id: "3", displayName: "b", isPro: true, preferences: {weatherProvider: "b"}} as any

// Get the provider that returned the weather.
const get = async (user: any, provider?: string): Promise<string> => (await weather.getLocationWeather({user: user, coordinates: [52.52, 13.405], dDate: date, provider: provider}))?.provider

const run = async () => {
    reset()
    assert((await get(prefersA)) == "a" && (await get(prefersA)) == "a" && requested.join() == "a", "cached result reused for the same preferred provider")
    assert((await get(prefersB)) == "b" && requested.join() == "a,b", "switching the preferred provider fetches from the new one")
    assert((await get(prefersA)) == "a" && (await get(prefersB)) == "b" && requested.join() == "a,b", "results of both providers stay cached")

    reset()
    assert((await get(prefersA, "b")) == "b" && requested.join() == "b", "explicit provider has precedence over the preference")
    assert((await get(prefersA)) == "a" && (await get(prefersA, "b")) == "b" && requested.join() == "b,a", "explicit provider and preference use their own cached results")

    reset()
    await get(prefersB)
    assert((await get(noPreference)) == "b" && requested.join() == "b", "user without a preference reuses the result from any provider")
    reset()
    assert((await get(noPreference)) == "a" && (await get(noPreference)) == "a" && requested.join() == "a", "user without a preference gets the default provider, then the cached result")

    reset()
    failing = ["a"]
    assert((await get(prefersA)) == "b" && requested.join() == "a,b", "falls back to another provider")
    assert((await get(prefersB)) == "b" && (await get(noPreference)) == "b" && requested.join() == "a,b", "fallback result cached with the provider that returned it")
    failing = []
    assert((await get(prefersA)) == "a" && requested.join() == "a,b,a", "cached fallback does not override the preferred provider")

    reset()
    weather.providers[0].disabledTillDate = dayjs.utc().add(2, "hours").toDate()
    assert((await get(prefersA)) == "b" && (await get(prefersA)) == "b" && requested.join() == "b", "cached fallback reused while the preferred provider is not available")
    weather.providers[0].disabledTillDate = null
    assert((await get(prefersA)) == "a" && requested.join() == "b,a", "preferred provider used again once available")

    // The start weather provider is used for the end and middle of the activity.
    reset()
    failing = ["a"]
    const gps = [52.52, 13.405]
    const activity = {id: 1, hasLocation: true, locationStart: gps, locationMid: gps, locationEnd: gps, dateStart: date.toDate(), dateEnd: date.add(150, "minutes").toDate(), utcStartOffset: 60, totalTime: 9000} as any
    const result = await weather.getActivityWeather(prefersA, activity, false)
    assert([result.start, result.mid, result.end].every((w) => w?.provider == "b") && requested.join() == "a,b,b,b", "activity keeps the same provider after a fallback")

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
