// Checks for the counter reset schedules (run with: npx tsx src/recipes/counterreset.spec.ts)

import {FieldValue} from "@google-cloud/firestore"
import {mock} from "node:test"
import {getCurrentPeriod, getNextPeriod, getUserTimezone, isValidTimezone, parseCounterReset, startOfLocalDate, toLocalDate} from "./counterreset"
import {RecipeCounterReset} from "./types"
import recipes from "./index"
import stats from "./stats"
import database from "../database"
import stravaActivities from "../strava/activities"
import stravaApi from "../strava/api"

let failed = 0

const assert = (cond: any, message: string) => {
    if (!cond) {
        failed++
        console.error(`FAIL: ${message}`)
    } else {
        console.log(`ok: ${message}`)
    }
}
const equal = (actual: any, expected: any, message: string) => assert(actual === expected, `${message}: ${expected}${actual === expected ? "" : `, got ${actual}`}`)
const throws = (reset: any, message: string) => {
    try {
        parseCounterReset(reset)
        assert(false, message)
    } catch {
        assert(true, message)
    }
}

const settings = require("setmeup").settings
settings.database = {}
settings.recipes = {maxActivityIds: 100, maxLength: {title: 40, conditionValue: 800, actionValue: 1500}}

const weekly = (weekday = 1): RecipeCounterReset => ({frequency: "weekly", weekday})
const monthly = (day = 1): RecipeCounterReset => ({frequency: "monthly", day})
const yearly = (date = "01-01"): RecipeCounterReset => ({frequency: "yearly", date})

// In-memory recipe stats, with the same merge behaviour as Firestore.
let docs: Record<string, any> = {}
const merge = (_collection: string, data: any) => {
    const doc = (docs[data.id] = {...docs[data.id]})
    for (const [key, value] of Object.entries(data)) {
        if (value instanceof FieldValue) delete doc[key]
        else doc[key] = value
    }
}
let savedUser: any = null
database.runTransaction = (async (handler: any) => handler({get: async (collection: string, id: string) => (collection == "users" ? savedUser : docs[id] ? {...docs[id]} : null), merge})) as any

const setNow = (date: string) => mock.timers.setTime(Date.parse(date))
const getUser = (timezone: string, recipe: any): any => ({id: "1", displayName: "Test", preferences: {timezone}, recipes: {r1: {id: "r1", title: "Test", conditions: [], actions: [], ...recipe}}})
const schedule = (user: any) => {
    savedUser = user
    return stats.scheduleCounterReset("1", "r1")
}
const execute = (user: any) => {
    savedUser = user
    return stats.executeCounterReset({id: "1-r1", userId: "1"} as any)
}
const next = () => docs["1-r1"].dateNextCounterReset?.toISOString()

const checkPeriods = () => {
    // Weekly.
    equal(getCurrentPeriod(weekly(), "2027-01-03"), "2026-12-28", "weekly, Sunday belongs to the previous Monday")
    equal(getCurrentPeriod(weekly(), "2027-01-04"), "2027-01-04", "weekly, period starts on the Monday itself")
    equal(getNextPeriod(weekly(), "2027-01-04"), "2027-01-11", "weekly, next Monday")
    equal(getCurrentPeriod(weekly(0), "2027-01-04"), "2027-01-03", "weekly on Sundays")
    equal(getNextPeriod(weekly(6), "2027-01-01"), "2027-01-02", "weekly on Saturdays")

    // Monthly, including shorter months.
    equal(getCurrentPeriod(monthly(), "2027-03-15"), "2027-03-01", "monthly on the 1st")
    equal(getNextPeriod(monthly(15), "2027-12-20"), "2028-01-15", "monthly across years")
    let period = "2027-01-31"
    const months: string[] = []
    for (let i = 0; i < 4; i++) {
        period = getNextPeriod(monthly(31), period)
        months.push(period)
    }
    equal(months.join(), "2027-02-28,2027-03-31,2027-04-30,2027-05-31", "monthly on the 31st keeps the chosen day")
    equal(getNextPeriod(monthly(31), "2028-01-31"), "2028-02-29", "monthly on the 31st, leap year")
    equal(getNextPeriod(monthly(29), "2027-01-29"), "2027-02-28", "monthly on the 29th, February")
    equal(getCurrentPeriod(monthly(31), "2027-02-27"), "2027-01-31", "monthly on the 31st, day before the end of February")

    // Yearly.
    equal(getNextPeriod(yearly(), "2027-01-01"), "2028-01-01", "yearly on Jan 1")
    equal(getCurrentPeriod(yearly("09-15"), "2027-09-14"), "2026-09-15", "yearly, day before the date")
    equal(getNextPeriod(yearly("02-29"), "2026-02-28"), "2027-02-28", "yearly on Feb 29, non-leap year")
    equal(getNextPeriod(yearly("02-29"), "2027-02-28"), "2028-02-29", "yearly on Feb 29, leap year")
}

const checkTimezones = () => {
    const start = (date: string, timezone: string, expected: string, message: string) => equal(startOfLocalDate(date, timezone).toISOString(), `${expected}:00.000Z`, `${message} (${timezone})`)

    start("2027-01-04", "UTC", "2027-01-04T00:00", "midnight")
    start("2027-01-04", "Europe/Berlin", "2027-01-03T23:00", "midnight in winter")
    start("2027-07-05", "Europe/Berlin", "2027-07-04T22:00", "midnight in summer")
    start("2027-01-04", "Asia/Kolkata", "2027-01-03T18:30", "30 minutes offset")
    start("2027-01-04", "Asia/Kathmandu", "2027-01-03T18:15", "45 minutes offset")
    start("2027-01-04", "Pacific/Chatham", "2027-01-03T10:15", "45 minutes offset in summer")
    start("2027-01-04", "Pacific/Kiritimati", "2027-01-03T10:00", "UTC+14")
    start("2027-01-04", "Pacific/Pago_Pago", "2027-01-04T11:00", "UTC-11")

    // DST changes, on the day itself and on the day after.
    start("2027-03-28", "Europe/Berlin", "2027-03-27T23:00", "day when DST starts")
    start("2027-03-29", "Europe/Berlin", "2027-03-28T22:00", "day after DST starts")
    start("2027-10-31", "Europe/Berlin", "2027-10-30T22:00", "day when DST ends")
    start("2027-11-01", "Europe/Berlin", "2027-10-31T23:00", "day after DST ends")
    start("2027-03-14", "America/New_York", "2027-03-14T05:00", "day when DST starts")
    start("2027-03-15", "America/New_York", "2027-03-15T04:00", "day after DST starts")
    start("2027-11-08", "America/New_York", "2027-11-08T05:00", "day after DST ends")
    start("2026-10-04", "Australia/Lord_Howe", "2026-10-03T13:30", "30 minutes DST")

    // Clocks changed exactly at midnight, tested with past dates as rules might change.
    start("2024-09-08", "America/Santiago", "2024-09-08T04:00", "midnight is skipped, starts at 01:00")
    start("2024-04-07", "America/Santiago", "2024-04-07T04:00", "23:00 is repeated on the previous day")
    start("2024-03-10", "America/Havana", "2024-03-10T05:00", "midnight is skipped, starts at 01:00")
    start("2024-11-03", "America/Havana", "2024-11-03T04:00", "midnight is repeated, uses the first one")

    equal(toLocalDate(new Date("2027-01-03T23:00:00Z"), "Europe/Berlin"), "2027-01-04", "local date at midnight")
    equal(toLocalDate(new Date("2027-01-03T22:59:59Z"), "Europe/Berlin"), "2027-01-03", "local date just before midnight")

    // Every start of the day must be consistent for a full year, all timezones.
    let invalid = 0
    for (const timezone of Intl.supportedValuesOf("timeZone")) {
        for (let day = 0; day < 365; day++) {
            const date = new Date(Date.UTC(2027, 0, 1 + day)).toISOString().substring(0, 10)
            const startDate = startOfLocalDate(date, timezone)
            if (toLocalDate(startDate, timezone) != date || toLocalDate(new Date(startDate.valueOf() - 1000), timezone) >= date || startDate.valueOf() % 900000 != 0) invalid++
        }
    }
    equal(invalid, 0, "invalid starts of the day on all timezones in 2027")

    assert(isValidTimezone("Europe/Berlin") && isValidTimezone("UTC"), "valid timezones")
    assert(!isValidTimezone("Mars/Base") && !isValidTimezone("+05:30") && !isValidTimezone("") && !isValidTimezone(null) && !isValidTimezone(1), "invalid timezones")
    equal(getUserTimezone({preferences: {}} as any), "UTC", "fallback for users without a timezone")
}

const checkStravaTimezone = async () => {
    const user: any = {id: "1", displayName: "Test", stravaTokens: {}}
    const getTimezone = (data: any) => {
        stravaApi.get = (async () => {
            if (data instanceof Error) throw data
            return data
        }) as any
        return stravaActivities.getTimezone(user)
    }
    equal(await getTimezone([{timezone: "(GMT-08:00) America/Los_Angeles"}]), "America/Los_Angeles", "timezone of the last Strava activity")
    equal(await getTimezone([]), null, "no timezone without activities")
    equal(await getTimezone([{timezone: "(GMT+01:00) Unknown/Place"}]), null, "unknown Strava timezone is ignored")
    equal(await getTimezone(new Error("Test failure")), null, "Strava failure does not throw")
}

const checkValidation = () => {
    const json = (reset: any) => JSON.stringify(parseCounterReset(reset))
    equal(json({frequency: "weekly"}), `{"frequency":"weekly","weekday":1}`, "weekly defaults to Monday")
    equal(json({frequency: "monthly"}), `{"frequency":"monthly","day":1}`, "monthly defaults to the 1st")
    equal(json({frequency: "yearly"}), `{"frequency":"yearly","date":"01-01"}`, "yearly defaults to Jan 1")
    equal(json({frequency: "weekly", weekday: 0, day: 3, other: true}), `{"frequency":"weekly","weekday":0}`, "unrelated fields are removed")
    equal(json({frequency: "yearly", date: "02-29"}), `{"frequency":"yearly","date":"02-29"}`, "Feb 29 is accepted")
    throws({frequency: "daily"}, "unknown frequency is refused")
    throws("weekly", "schedule must be an object")
    throws({frequency: "weekly", weekday: 7}, "invalid weekday is refused")
    throws({frequency: "weekly", weekday: "1"}, "weekday as text is refused")
    throws({frequency: "monthly", day: 0}, "invalid day is refused")
    throws({frequency: "monthly", day: 1.5}, "decimal day is refused")
    throws({frequency: "yearly", date: "02-30"}, "invalid date is refused")
    throws({frequency: "yearly", date: "1-1"}, "badly formatted date is refused")

    // Recipe validation must keep the schedule, and never add one.
    const recipe: any = {id: "r1", title: "Test", conditions: [{property: "name", operator: "any", value: "x"}], actions: [{type: "name", value: "${counter}"}]}
    const user: any = {id: "1", preferences: {dateResetCounter: "01-01"}, recipes: {}}
    recipes.validate(user, recipe)
    assert(!("counterReset" in recipe), "no schedule is added when a recipe has none")
    recipe.counterReset = {frequency: "monthly", day: 31}
    recipe.counterNoReset = true
    recipes.validate(user, recipe)
    assert(recipe.counterReset.day === 31 && recipe.counterNoReset === true, "schedule and no reset flag are kept")
    equal(recipes.getCounterReset(recipe), null, "no reset flag disables the schedule")
    recipe.counterReset = null
    recipes.validate(user, recipe)
    assert(!("counterReset" in recipe), "empty schedule is removed")
}

const checkResets = async () => {
    mock.timers.enable({apis: ["Date"]})
    const activity = (id: number, increment: number, current: number): any => ({id, counter: current + increment, counterIncrement: increment})

    // New schedule on a Wednesday: nothing is reset until next Monday.
    docs = {"1-r1": {id: "1-r1", userId: "1", activities: [], counter: 10}}
    const user = getUser("Europe/Berlin", {counterReset: weekly(), counterProp: "distance"})
    setNow("2027-01-06T12:00:00Z")
    await schedule(user)
    equal(next(), "2027-01-10T23:00:00.000Z", "new schedule starts on the next Monday")
    assert(!(await execute(user)) && docs["1-r1"].counter == 10, "new schedule does not trigger an immediate reset")
    setNow("2027-01-10T22:59:59Z")
    assert(!(await execute(user)), "no reset right before midnight")

    // Activity processed after midnight, but before the reset.
    setNow("2027-01-10T23:05:00Z")
    await stats.updateStats(user, user.recipes.r1, activity(1, 5, 10), true)
    equal(docs["1-r1"].counter, 15, "counter before the reset is executed")
    setNow("2027-01-10T23:15:00Z")
    assert(await execute(user), "counter is reset after midnight")
    equal(docs["1-r1"].counter, 5, "activity processed after midnight is kept")
    assert(!("counterSinceReset" in docs["1-r1"]), "pending value is removed")
    equal(next(), "2027-01-17T23:00:00.000Z", "next reset is scheduled")
    assert(!(await execute(user)) && docs["1-r1"].counter == 5, "same period is not reset twice")

    // Counter was reset while an activity was being processed.
    await stats.updateStats(user, user.recipes.r1, activity(2, 3, 15), true)
    equal(docs["1-r1"].counter, 8, "reset is not reverted by an activity being processed")

    // Counter set by the user when a reset is due.
    setNow("2027-01-17T23:01:00Z")
    await stats.setCounter(user, user.recipes.r1, 2)
    await execute(user)
    equal(docs["1-r1"].counter, 2, "value set by the user after midnight is kept")

    // Function did not run for more than 2 weeks.
    setNow("2027-02-03T10:00:00Z")
    assert(await execute(user), "missed resets are executed later")
    equal(docs["1-r1"].counterResetPeriod, "2027-02-01", "missed resets are handled as a single one")
    equal(next(), "2027-02-07T23:00:00.000Z", "next reset after the missed ones")
    assert(!(await execute(user)), "missed resets are not repeated")

    // Saving the recipe again keeps a pending reset, changing the schedule restarts it.
    setNow("2027-02-07T23:05:00Z")
    await schedule(user)
    equal(next(), "2027-02-07T23:00:00.000Z", "saving the recipe again keeps the pending reset")
    user.recipes.r1.counterReset = monthly(31)
    await schedule(user)
    equal(next(), "2027-02-27T23:00:00.000Z", "changed schedule waits for its next period")
    assert(!(await execute(user)), "changed schedule does not trigger an immediate reset")

    // Schedule was changed, but its next reset could not be saved.
    docs["1-r1"].counter = 3
    user.recipes.r1.counterReset = weekly(0)
    setNow("2027-02-27T23:10:00Z")
    assert(!(await execute(user)) && docs["1-r1"].counter == 3, "old reset date is not used after the schedule has changed")
    equal(next(), "2027-03-06T23:00:00.000Z", "next reset is fixed after the schedule has changed")

    // Moving west right after a reset: same Monday must not be reset again.
    user.recipes.r1.counterReset = weekly()
    setNow("2027-03-07T12:00:00Z")
    await schedule(user)
    setNow("2027-03-07T23:01:00Z")
    assert(await execute(user), "reset before moving west")
    user.preferences.timezone = "America/New_York"
    await schedule(user)
    equal(next(), "2027-03-15T04:00:00.000Z", "moving west does not repeat the same Monday")

    // Moving west while the reset is pending: old activities must not be kept later.
    user.preferences.timezone = "Europe/Berlin"
    await schedule(user)
    equal(next(), "2027-03-14T23:00:00.000Z", "moving east brings the reset forward")
    setNow("2027-03-14T23:02:00Z")
    await stats.updateStats(user, user.recipes.r1, activity(3, 7, docs["1-r1"].counter), true)
    user.preferences.timezone = "America/New_York"
    await schedule(user)
    equal(next(), "2027-03-15T04:00:00.000Z", "moving west postpones the pending reset")
    setNow("2027-03-15T04:00:00Z")
    await execute(user)
    equal(docs["1-r1"].counter, 0, "activity from before the new midnight is not kept")

    // Moving east when Monday has already started there: reset is not lost.
    user.preferences.timezone = "America/New_York"
    setNow("2027-03-22T00:00:00Z")
    user.preferences.timezone = "Europe/Berlin"
    await schedule(user)
    assert(await execute(user), "moving east executes the reset that was still missing")

    // Outdated date on the stats (failed update): nothing is reset before the actual period starts.
    docs["1-r1"].dateNextCounterReset = new Date("2027-03-23T00:00:00Z")
    setNow("2027-03-23T00:10:00Z")
    docs["1-r1"].counter = 9
    assert(!(await execute(user)) && docs["1-r1"].counter == 9, "outdated reset date does not reset the counter")
    equal(next(), "2027-03-28T22:00:00.000Z", "outdated reset date is fixed, also across DST")

    // No reset flag, removed schedule, deleted recipe and deleted user.
    user.recipes.r1.counterNoReset = true
    await schedule(user)
    assert(!("dateNextCounterReset" in docs["1-r1"]) && docs["1-r1"].counter == 9, "no reset flag clears the next reset")
    for (const owner of [{...user, recipes: {}}, null]) {
        docs["1-r1"].dateNextCounterReset = new Date("2027-03-01T00:00:00Z")
        assert(!(await execute(owner)) && !("dateNextCounterReset" in docs["1-r1"]), `next reset is cleared when the ${owner ? "recipe" : "user"} was deleted`)
    }
    docs = {}
    assert(!(await execute(null)) && Object.keys(docs).length == 0, "deleted stats are not created again")

    // Recipe which was never executed.
    delete user.recipes.r1.counterNoReset
    await schedule(user)
    assert(docs["1-r1"].counter === 0 && Array.isArray(docs["1-r1"].activities) && docs["1-r1"].userId == "1", "stats are created for recipes that were never executed")

    // Recipes without a schedule.
    docs = {"1-r1": {id: "1-r1", userId: "1", activities: [], counter: 4}}
    const regular = getUser("Europe/Berlin", {})
    await stats.updateStats(regular, regular.recipes.r1, {id: 5} as any, true)
    await stats.updateStats(regular, regular.recipes.r1, {id: 5} as any, true)
    equal(docs["1-r1"].counter, 5, "execution count increases once per activity")
    await stats.updateStats(regular, regular.recipes.r1, activity(6, 1, 5), true)
    equal(docs["1-r1"].counter, 6, "counter tag increases the count")
    assert(!Object.keys(docs["1-r1"]).some((key) => key.includes("Reset")), "no reset fields are added without a schedule")
}

const run = async () => {
    checkPeriods()
    checkTimezones()
    checkValidation()
    await checkStravaTimezone()
    await checkResets()

    if (failed > 0) {
        console.error(`${failed} check(s) failed`)
        process.exit(1)
    }
    console.log("All checks passed")
    process.exit(0)
}

run()
