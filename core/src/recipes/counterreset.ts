// Strautomator Core: Recipe counter reset schedules

import {RecipeCounterReset, RecipeData} from "./types"
import {UserData} from "../users/types"
import _ from "lodash"
import dayjs from "../dayjs"

// All periods are identified by their local start date (YYYY-MM-DD), so the same period is never
// reset twice, even if the user moves to another timezone.
const dateFormat = "YYYY-MM-DD"

/**
 * Check if the passed value is a valid IANA timezone. Fixed offsets are refused, as they can't handle DST.
 * @param timezone The timezone name.
 */
export const isValidTimezone = (timezone: any): boolean => {
    if (typeof timezone != "string" || !/^[a-z]/i.test(timezone)) return false

    try {
        new Intl.DateTimeFormat("en", {timeZone: timezone})
        return true
    } catch {
        return false
    }
}

/**
 * Get the user's default timezone, UTC if nothing (valid) was saved.
 * @param user The user.
 */
export const getUserTimezone = (user: UserData): string => (isValidTimezone(user.preferences?.timezone) ? user.preferences.timezone : "UTC")

/**
 * Get the reset schedule in effect for the recipe, or null if it has none or if resets are disabled.
 * @param recipe The recipe.
 */
export const getCounterReset = (recipe: RecipeData): RecipeCounterReset | null => (recipe?.counterReset && !recipe.counterNoReset ? recipe.counterReset : null)

/**
 * Validate a reset schedule and return it with the defaults applied, and without unrelated fields.
 * @param reset The reset schedule.
 */
export const parseCounterReset = (reset: any): RecipeCounterReset => {
    const isBetween = (value: any, min: number, max: number) => Number.isInteger(value) && value >= min && value <= max

    if (reset?.frequency == "weekly") {
        const weekday = reset.weekday ?? 1
        if (!isBetween(weekday, 0, 6)) throw new Error("Counter reset weekday must be a number from 0 (Sunday) to 6 (Saturday)")
        return {frequency: "weekly", weekday: weekday}
    }
    if (reset?.frequency == "monthly") {
        const day = reset.day ?? 1
        if (!isBetween(day, 1, 31)) throw new Error("Counter reset day must be a number from 1 to 31")
        return {frequency: "monthly", day: day}
    }
    if (reset?.frequency == "yearly") {
        const date = reset.date ?? "01-01"
        // Validated against a leap year, as Feb 29 is allowed.
        if (!/^\d{2}-\d{2}$/.test(date) || dayjs.utc(`2000-${date}`).format("MM-DD") != date) throw new Error("Counter reset date must be a valid date in the format MM-DD")
        return {frequency: "yearly", date: date}
    }

    throw new Error("Counter reset frequency must be weekly, monthly or yearly")
}

// Formatters are slow to create, so keep one per timezone. The Swedish locale uses the ISO format.
const getFormatter = _.memoize((timezone: string) => new Intl.DateTimeFormat("sv-SE", {timeZone: timezone, dateStyle: "short", timeStyle: "medium"}))

/**
 * Get the local date and time for the specified timezone, as YYYY-MM-DD HH:MM:SS.
 */
const toLocal = (date: Date, timezone: string): string => getFormatter(timezone).format(date)

/**
 * Get the local date for the specified timezone.
 * @param date The date.
 * @param timezone IANA timezone.
 */
export const toLocalDate = (date: Date, timezone: string): string => toLocal(date, timezone).substring(0, 10)

/**
 * Get the exact moment when a local date starts. That's midnight, or the first
 * valid time of the day in case the clocks are moved forward at midnight.
 * @param localDate The local date (YYYY-MM-DD).
 * @param timezone IANA timezone.
 */
export const startOfLocalDate = (localDate: string, timezone: string): Date => {
    const midnight = Date.parse(`${localDate}T00:00:00Z`)

    // The UTC offset can change on that day, so try with the offsets from before and after
    // (UTC-12 to UTC+14) and get the earliest one that is already on the desired date.
    const candidates = [14, -12].map((hours) => {
        const reference = new Date(midnight - hours * 3600000)
        const offset = Date.parse(`${toLocal(reference, timezone).replace(" ", "T")}Z`) - reference.valueOf()
        return new Date(midnight - offset)
    })
    const valid = candidates.filter((date) => toLocalDate(date, timezone) >= localDate)

    return new Date(Math.min(...valid.map((date) => date.valueOf())))
}

/**
 * Get a date on the specified month, or the month's last day if it's too short.
 */
const dayOfMonth = (month: dayjs.Dayjs, day: number): dayjs.Dayjs => month.date(Math.min(day, month.daysInMonth()))

/**
 * Get the reset date on the week, month or year of the passed date, moved by the specified number of steps.
 */
const getPeriod = (reset: RecipeCounterReset, localDate: string, steps: number): string => {
    const date = dayjs.utc(localDate)

    if (reset.frequency == "weekly") {
        return date
            .subtract((date.day() - reset.weekday + 7) % 7, "days")
            .add(steps, "weeks")
            .format(dateFormat)
    }
    if (reset.frequency == "monthly") {
        return dayOfMonth(date.startOf("month").add(steps, "months"), reset.day).format(dateFormat)
    }

    const [month, day] = reset.date.split("-").map(Number)
    return dayOfMonth(
        date
            .startOf("year")
            .add(steps, "years")
            .month(month - 1),
        day
    ).format(dateFormat)
}

/**
 * Get the start date of the period that the passed date belongs to.
 * @param reset The reset schedule.
 * @param localDate Local date (YYYY-MM-DD).
 */
export const getCurrentPeriod = (reset: RecipeCounterReset, localDate: string): string => {
    const period = getPeriod(reset, localDate, 0)
    return period > localDate ? getPeriod(reset, localDate, -1) : period
}

/**
 * Get the start date of the first period after the passed date.
 * @param reset The reset schedule.
 * @param localDate Local date (YYYY-MM-DD).
 */
export const getNextPeriod = (reset: RecipeCounterReset, localDate: string): string => {
    const period = getPeriod(reset, localDate, 0)
    return period > localDate ? period : getPeriod(reset, localDate, 1)
}
