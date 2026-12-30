// Checks for the calendar update rules (run with: npx tsx src/calendar/index.spec.ts)

import calendar from "./index"
import database from "../database"
import eventManager from "../eventmanager"
import storage from "../storage"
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

// Minimal settings used by the calendar manager.
const settings = require("setmeup").settings
settings.calendar = {maxCacheDuration: 345600, maxUpdateIntervalDays: 7}
settings.plans = {
    free: {pastCalendarDays: 90, futureCalendarDays: 5, calendarCacheDuration: 43200},
    pro: {pastCalendarDays: 3650, futureCalendarDays: 365, calendarCacheDuration: 10800}
}

const daysAgo = (days: number): Date => dayjs().subtract(days, "days").toDate()

// Stub the database, storage and calendar build.
let record: any = null
let file: any = null
let saved: any = null
let generated = 0
database.get = async () => (record ? {...record} : null)
database.merge = (async (_collection: string, data: any) => (saved = data)) as any
storage.getFile = async () => file
storage.getUrl = async () => "https://localhost/calendar.ics"
calendar.generate = async () => {
    generated++
    return "https://localhost/calendar.ics"
}

/**
 * Request a calendar and return the record saved to the database.
 */
const request = async (options: any, lastActivityDays: number, fileDays: number, recordDays?: number): Promise<any> => {
    saved = null
    generated = 0
    file = fileDays === null ? null : {metadata: {timeCreated: daysAgo(fileDays).toISOString()}}
    record = recordDays === undefined ? null : {id: "test", userId: "1", options: {...options}, dateCreated: daysAgo(100), dateUpdated: daysAgo(recordDays)}
    await calendar.get({id: "1", displayName: "Test", isPro: true, urlToken: "abc", dateLastActivity: daysAgo(lastActivityDays)} as any, {...options})
    return saved
}

const run = async () => {
    const activities = {activities: true}
    const everything = {activities: true, clubs: true, gear: true}

    // Record expired, file still there.
    let result = await request(activities, 2, 10)
    assert(result.pendingUpdate, "expired record is updated when there are activities newer than the file")
    assert(dayjs(result.dateUpdated).isAfter(result.dateCreated), "expired record is not considered a partial first build")
    assert(generated == 0, "expired record still returns the existing file right away")
    result = await request(activities, 15, 10)
    assert(!result.pendingUpdate, "expired record is not updated without newer activities")

    // First request, no record and no file.
    result = await request(activities, 2, null)
    assert(generated == 1 && !dayjs(result.dateUpdated).isAfter(result.dateCreated), "new calendar still gets a partial first build")

    // Record and file available, no new activities.
    assert((await request(everything, 30, 8, 8)).pendingUpdate, "calendar with clubs and gear is updated after 7 days")
    assert(!(await request(everything, 30, 6, 6)).pendingUpdate, "calendar with clubs and gear is not updated before 7 days")
    assert(!(await request(activities, 30, 15, 15)).pendingUpdate, "activities only calendar is not updated without new activities")
    assert((await request(activities, 1, 2, 2)).pendingUpdate, "calendar is updated when there are new activities")

    // Upgrading must remove calendars built with the Free plan limits.
    const deleted: string[] = []
    calendar.deleteForUser = async (user) => deleted.push(user.id)
    settings.plans.free.calendarCacheDuration = settings.plans.pro.calendarCacheDuration = 1
    await calendar.init()
    eventManager.emit("Users.switchToPro", {id: "1"}, {})
    assert(deleted.length == 1, "calendars are deleted when switching to PRO")

    process.exit(failed ? 1 : 0)
}

run()
