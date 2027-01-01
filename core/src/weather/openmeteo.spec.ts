// Checks for the Open-Meteo data parsing (run with: npx tsx src/weather/openmeteo.spec.ts)

import openmeteo from "./openmeteo"
import {WeatherRoundTo} from "./types"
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

// Helper to get the hour picked for the weather and for the air quality, out of the passed hours (oldest first).
// The temperature is set to the array index, and only the expected hour has a bad air quality.
const check = (message: string, times: string[], date: string, roundTo: WeatherRoundTo, expected: string) => {
    const dDate = dayjs(date).utcOffset(120)
    const index = times.indexOf(expected)
    const hourly = {time: times, temperature_2m: times.map((_t, i) => i), us_aqi: times.map((_t, i) => (i == index ? 301 : 10))}

    const summary = (openmeteo as any).toWeatherSummary({hourly}, [52.52, 13.405], dDate, roundTo)
    const aqi = (openmeteo as any).toAirQualityIndex({hourly}, dDate, roundTo)

    assert(expected ? summary?.temperature === index : summary === null, `weather: ${message}`)
    assert(expected ? aqi === 5 : aqi === null, `air quality: ${message}`)
}

const {PreviousHour, NextHour} = WeatherRoundTo
const day = ["2026-06-10T09:00", "2026-06-10T10:00", "2026-06-10T11:00", "2026-06-10T12:00"]

// Hour selection.
check("exact hour preferred", day, "2026-06-10T10:20:00Z", PreviousHour, "2026-06-10T10:00")
check("exact hour preferred without rounding", day, "2026-06-10T10:50:00Z", undefined, "2026-06-10T10:00")
check("rounded to the next hour", day, "2026-06-10T10:45:00Z", NextHour, "2026-06-10T11:00")
check("not rounded up to minute 30", day, "2026-06-10T10:30:00Z", NextHour, "2026-06-10T10:00")
check("previous hour if exact is missing", ["2026-06-10T09:00", "2026-06-10T11:00"], "2026-06-10T10:20:00Z", PreviousHour, "2026-06-10T09:00")
check("next hour if exact and previous are missing", ["2026-06-10T08:00", "2026-06-10T11:00"], "2026-06-10T10:20:00Z", PreviousHour, "2026-06-10T11:00")
check("no match", ["2026-06-10T08:00", "2026-06-10T12:00"], "2026-06-10T10:20:00Z", PreviousHour, null)

// Rounding to the next hour at the end of the day moves the target to the next day.
check("end of day, exact hour", ["2026-06-10T23:00", "2026-06-11T00:00", "2026-06-11T01:00"], "2026-06-10T23:45:00Z", NextHour, "2026-06-11T00:00")
check("end of day, previous hour", ["2026-06-10T22:00", "2026-06-10T23:00"], "2026-06-10T23:45:00Z", NextHour, "2026-06-10T23:00")
check("end of day, next hour", ["2026-06-11T01:00", "2026-06-11T02:00"], "2026-06-10T23:45:00Z", NextHour, "2026-06-11T01:00")
check("end of day, same hour of the next day is not a match", ["2026-06-11T23:00", "2026-06-12T01:00"], "2026-06-10T23:45:00Z", NextHour, null)

// Wind direction and gusts.
const windHourly = {time: ["2026-06-10T10:00"], wind_speed_10m: [5], wind_direction_10m: [270], wind_gusts_10m: [12]}
const wind = (openmeteo as any).toWeatherSummary({hourly: windHourly}, [52.52, 13.405], dayjs("2026-06-10T10:20:00Z"))
assert(wind.windDirection === 270, "wind direction taken from wind_direction_10m")
assert(wind.windGust === 12 && wind.windSpeed === 5, "wind gust and speed unchanged")

if (failed > 0) {
    console.error(`${failed} check(s) failed`)
    process.exit(1)
}
console.log("All checks passed")
