// Strautomator Core: FIT Parser
// Largely based on https://github.com/jimmykane/fit-parser

import {Decoder, Stream} from "./sdk"
import {FitFileActivity} from "./types"
import {calculateTrainingMetrics, encodeFitFile} from "./builder"
import {DatabaseSearchOptions} from "../database/types"
import {StravaActivity, StravaProcessedActivity} from "../strava/types"
import {UserData} from "../users/types"
import database from "../database"
import fitUpload from "./upload"
import stravaActivities from "../strava/activities"
import _ from "lodash"
import logger from "anyhow"
import jaul from "jaul"
import * as logHelper from "../loghelper"
import dayjs from "../dayjs"
const settings = require("setmeup").settings

/**
 * FIT file parser and manager.
 */
export class FitParser {
    private constructor() {}
    private static _instance: FitParser
    static get Instance() {
        return this._instance || (this._instance = new this())
    }

    /**
     * Uploaded FIT files wrapper.
     */
    upload = fitUpload

    /**
     * Parse the specified FIT raw data and append the extracted details to the passed
     * FIT file activity, which is then returned. The manufacturer of the device that has
     * generated the file is set on the activity, in lowercase (for instance "garmin"
     * or "wahoofitness").
     * @param user The user.
     * @param fitFileActivity The FIT file activity to have the data appended to.
     * @param rawData The FIT raw data.
     */
    async parse(user: UserData, fitFileActivity: FitFileActivity, rawData: any): Promise<FitFileActivity> {
        const stream = Stream.fromByteArray(rawData)
        if (!Decoder.isFIT(stream)) {
            throw new Error("Not a valid FIT file")
        }

        const decoder = new Decoder(stream)
        if (!decoder.checkIntegrity()) {
            throw new Error("FIT file integrity check failed")
        }

        const {messages, errors} = decoder.read()
        if (errors.length > 0) {
            const logErrors = errors.map((e) => e.message || e.toSting()).join(", ")
            logger.warn("FitParser.parse", logHelper.user(user), fitFileActivity.id, `Parsing errors: ${logErrors}`)
        }

        // Identify which manufacturer has generated the file, with the file ID message
        // taking precedence over the device that created the recording.
        const creatorDevice = messages.deviceInfoMesgs?.find((d) => d.deviceIndex == "creator")
        const manufacturer = (messages.fileIdMesgs?.[0]?.manufacturer || creatorDevice?.manufacturer || "").toString().toLowerCase()
        if (manufacturer) {
            fitFileActivity.manufacturer = manufacturer
        }

        // Activity start date not known beforehand? Extract it from the first session.
        if (!fitFileActivity.dateStart && messages.sessionMesgs?.length > 0) {
            const startTime = messages.sessionMesgs[0].startTime
            if (startTime) {
                fitFileActivity.dateStart = dayjs.utc(startTime).toDate()
            }
        }

        // Extract duration and distance from sessions.
        if (messages.sessionMesgs?.length > 0) {
            const sessions = messages.sessionMesgs

            fitFileActivity.distance = parseFloat((_.sumBy(sessions, "totalDistance") / 1000).toFixed(1))
            fitFileActivity.totalTime = Math.round(_.sumBy(sessions, "totalElapsedTime"))

            // Map our target activity fields to the FIT file fields.
            const fields = {
                primaryBenefit: "primaryBenefit",
                intensityFactor: "intensityFactor",
                tss: "trainingStressScore",
                trainingLoad: "trainingLoadPeak",
                aerobicTrainingEffect: "totalTrainingEffect",
                anaerobicTrainingEffect: "totalAnaerobicTrainingEffect",
                pedalSmoothness: ["avgCombinedPedalSmoothness", "avgLeftPedalSmoothness", "avgRightPedalSmoothness"],
                pedalTorqueEffect: ["avgLeftTorqueEffectiveness", "avgRightTorqueEffectiveness"],
                pedalBalance: "leftRightBalance"
            }

            // Append extra activity data from sessions.
            for (let session of sessions) {
                for (let field in fields) {
                    let fieldKey = fields[field]
                    let value: number

                    // If the field key is an array, get the average of the values.
                    if (_.isArray(fields[field])) {
                        const filteredSession = _.pick(session, fields[field])
                        const sessionValues = _.without(Object.values(filteredSession), null, undefined)
                        if (sessionValues.length > 0) {
                            value = _.mean(sessionValues)
                        }
                    } else {
                        value = session[fieldKey]
                    }
                    if (!fitFileActivity[field] && !_.isNil(value)) {
                        fitFileActivity[field] = value
                    }
                }

                // Extract details from custom / Connect IQ developer fields.
                if (session.developerFields) {
                    if (!fitFileActivity.customFields) {
                        fitFileActivity.customFields = {}
                    }

                    // Build a lookup map from field key to field name.
                    const fieldNameMap: {[key: string]: string} = {}
                    if (messages.fieldDescriptionMesgs?.length > 0) {
                        for (const desc of messages.fieldDescriptionMesgs) {
                            if (desc.key != null && desc.fieldName) {
                                const name = Array.isArray(desc.fieldName) ? desc.fieldName[0] : desc.fieldName
                                if (name) {
                                    fieldNameMap[desc.key] = name
                                }
                            }
                        }
                    }

                    const lowercaser = (_, char) => char.toUpperCase()
                    const uppercaser = (char) => char.toLowerCase()

                    // Parse each developer field. Will  look up field name from descriptions and
                    // fall back to field key / ID if not found. Fields parsed in camelCase.
                    for (let [fieldKey, fieldValue] of Object.entries(session.developerFields)) {
                        if (_.isNil(fieldValue) || fieldValue === "") continue

                        const fieldName = fieldNameMap[fieldKey] || fieldKey
                        const camelCaseKey = fieldName.replace(/[:\s]+(.)/g, lowercaser).replace(/^(.)/, uppercaser)
                        const normalizedKey = camelCaseKey.replace(/[:\s]+/g, "")

                        // Only store numeric or string values.
                        if (_.isNumber(fieldValue)) {
                            fitFileActivity.customFields[normalizedKey] = parseFloat(fieldValue.toFixed(2))
                        } else if (_.isString(fieldValue)) {
                            fitFileActivity.customFields[normalizedKey] = fieldValue
                        }
                    }
                }
            }

            // Respiration rates for the whole activity, with the average weighted by the session duration.
            const respirationAvgs = sessions.filter((s) => _.isNumber(s.enhancedAvgRespirationRate))
            if (respirationAvgs.length > 0) {
                const totalWeight = _.sumBy(respirationAvgs, (s: any) => s.totalElapsedTime || 0)
                const weightedSum = _.sumBy(respirationAvgs, (s: any) => s.enhancedAvgRespirationRate * (s.totalElapsedTime || 0))
                fitFileActivity.respirationAvg = totalWeight > 0 ? weightedSum / totalWeight : _.meanBy(respirationAvgs, "enhancedAvgRespirationRate")
            }
            const respirationMaxes = sessions.map((s) => s.enhancedMaxRespirationRate).filter((v) => _.isNumber(v))
            if (respirationMaxes.length > 0) {
                fitFileActivity.respirationMax = _.max(respirationMaxes)
            }
            const respirationMins = sessions.map((s) => s.enhancedMinRespirationRate).filter((v) => _.isNumber(v))
            if (respirationMins.length > 0) {
                fitFileActivity.respirationMin = _.min(respirationMins)
            }

            // Foot-sport cycles are strides; each stride counts as two steps.
            const totalSteps = _.sumBy(sessions, (session: {sport?: string; totalCycles?: number; totalStrides?: number}) => {
                if (!["running", "walking", "hiking"].includes(session.sport)) {
                    return 0
                }
                const cycles = session.totalCycles ?? session.totalStrides
                return Number.isSafeInteger(cycles) && cycles > 0 ? cycles * 2 : 0
            })
            if (totalSteps > 0) {
                fitFileActivity.totalSteps = totalSteps
            }

            // Device-calculated descent. Prefer this over a Strava altitude estimate.
            const descents = sessions.map((s) => s.totalDescent).filter((v) => _.isNumber(v))
            if (descents.length > 0) {
                fitFileActivity.totalDescent = Math.round(_.sum(descents))
            }
        }

        // Get Sport profile.
        if (messages.sportMesgs?.length > 0) {
            fitFileActivity.sportProfile = messages.sportMesgs.map((sp) => (Array.isArray(sp.name) ? sp.name[0] : sp.name)).join(", ")
        }

        // Add workout details. No workout description? Use the workout step notes (or step names) instead.
        if (messages.workoutMesgs?.length > 0) {
            const getText = (value: any): string => (Array.isArray(value) ? value[0] : value)?.toString().trim()
            const workoutName = _.compact(messages.workoutMesgs.map((wk) => getText(wk.wktName))).join(", ")
            const stepNotes = _.compact((messages.workoutStepMesgs || []).map((st) => getText(st.notes) || getText(st.wktStepName))).join("\n")
            const workoutNotes = _.compact(messages.workoutMesgs.map((wk) => getText(wk.wktDescription))).join(", ") || stepNotes
            if (workoutName) {
                fitFileActivity.workoutName = workoutName
            }
            if (workoutNotes) {
                fitFileActivity.workoutNotes = workoutNotes
            }
        }

        // Activity name not known beforehand? Try using the workout or the sport profile name.
        if (!fitFileActivity.name) {
            fitFileActivity.name = fitFileActivity.workoutName || fitFileActivity.sportProfile
        }

        // Some devices set the activity name in all uppercase, so switch it to capitalized style.
        const activityName = fitFileActivity.name
        if (activityName?.length > 3 && activityName == activityName.toUpperCase()) {
            fitFileActivity.name = activityName.toLowerCase().replace(/(^|\s)\S/g, (c) => c.toUpperCase())
        }

        // Found devices in the FIT file? Generate device IDs.
        if (messages.deviceInfoMesgs?.length > 0) {
            const filter = (d) => (d.manufacturer || d.antplusDeviceType || d.bleDeviceType) && d.serialNumber
            const validDevices = _.uniqBy(messages.deviceInfoMesgs.filter(filter), (d: any) => this.getDeviceString(d))
            fitFileActivity.devices = validDevices.map((d) => this.getDeviceString(d))

            // Identify devices battery statuses, also including the creator device details.
            const batteryDevices = validDevices.filter((d) => d.batteryStatus || d.deviceIndex == "creator")
            if (batteryDevices.length > 0) {
                fitFileActivity.deviceBattery = batteryDevices.map((d) => {
                    return {
                        id: this.getDeviceString(d),
                        status: d.batteryStatus || "ok"
                    }
                })
            }
        }

        // Parse split summaries, only consider active splits (had changes in speed, ascent or descent).
        if (messages.splitMesgs?.length > 0) {
            const activeSplits = messages.splitMesgs.filter((s) => s.avgSpeed > 0 || s.totalAscent > 0 || s.totalDescent > 0)
            fitFileActivity.splits = activeSplits.map((s) => {
                const split = {
                    splitType: s.splitType
                        ? s.splitType
                              .toString()
                              .replace(/([A-Z])/g, " $1")
                              .replace(/^./, (f) => f.toUpperCase())
                        : null,
                    totalTime: s.totalElapsedTime ? dayjs.duration(s.totalElapsedTime, "seconds").format("HH:mm:ss") : "00:00:00",
                    speedAvg: s.avgSpeed,
                    distance: s.totalDistance,
                    ascent: s.totalAscent,
                    descent: s.totalDescent,
                    calories: s.totalCalories
                }
                return _.omitBy(split, (v) => _.isNil(v))
            })
        }

        // Structured workout splits without the workout message, likely a FIT file filtered by Garmin.
        if (!messages.workoutMesgs?.length && messages.splitMesgs?.some((s) => s.splitType?.toString().startsWith("interval"))) {
            logger.info("FitParser.parse", logHelper.user(user), fitFileActivity.id, "Workout splits found but no workout message (file filtered by Garmin?)")
        }

        // Device laps (lap button or auto lap, such as every 1 km). These are not
        // the run/walk splits exposed as garmin.laps.
        if (messages.lapMesgs?.length > 0) {
            const recordedLaps = messages.lapMesgs.filter((l) => (l.totalDistance || 0) > 0 || (l.totalElapsedTime || 0) > 0)
            if (recordedLaps.length > 0) {
                fitFileActivity.deviceLaps = recordedLaps.map((l) => {
                    const lap = {
                        totalTime: l.totalElapsedTime ? dayjs.duration(l.totalElapsedTime, "seconds").format("HH:mm:ss") : "00:00:00",
                        speedAvg: !_.isNil(l.avgSpeed) ? l.avgSpeed : l.enhancedAvgSpeed,
                        distance: l.totalDistance,
                        ascent: l.totalAscent,
                        descent: l.totalDescent,
                        calories: l.totalCalories
                    }
                    return _.omitBy(lap, (v) => _.isNil(v))
                })
            }
        }

        // Decode primary benefit to a friendly string.
        if (fitFileActivity.primaryBenefit) {
            const primaryBenefits = ["None", "Recovery", "Base", "Tempo", "Threshold", "VO2Max", "Anaerobic", "Sprint"]
            fitFileActivity.primaryBenefit = primaryBenefits[fitFileActivity.primaryBenefit]
        }

        // Round relevant fields.
        for (let field of ["trainingLoad", "pedalSmoothness", "pedalTorqueEffect", "respirationAvg", "respirationMax", "respirationMin"]) {
            if (fitFileActivity[field]) {
                fitFileActivity[field] = Math.round(fitFileActivity[field])
            }
        }

        // Decode L/R balance, only right-power based calculation is supported for now.
        const balance = fitFileActivity.pedalBalance as any
        if (balance?.right && balance?.value <= 10000) {
            const right = Math.round(balance.value / 100)
            const left = 100 - right
            fitFileActivity.pedalBalance = `L ${left}% / R ${right}%`
        } else {
            delete fitFileActivity.pedalBalance
        }

        logger.info("FitParser.parse", logHelper.user(user), manufacturer, logHelper.fitFileActivity(fitFileActivity, true))

        return fitFileActivity
    }

    // DATABASE DATA
    // --------------------------------------------------------------------------

    /**
     * Search for processed FIT activities in the database based on user and (optional) start date.
     * @param user The user.
     * @param source The source of the FIT file (garmin or wahoo).
     * @param options Search query options (dateFrom and dateTo).
     */
    getProcessedActivities = async (user: UserData, source: "garmin" | "wahoo", options: DatabaseSearchOptions): Promise<FitFileActivity[]> => {
        try {
            const where: any[] = [["userId", "==", user.id]]

            // Filter by start date.
            if (options.dateFrom) {
                where.push(["dateStart", ">=", options.dateFrom])
            }
            if (options.dateTo) {
                where.push(["dateStart", "<=", options.dateTo])
            }

            const result = await database.search(source, where)

            // Log additional where date clauses.
            where.shift()
            const logWhere = where.length > 0 ? where.map((w) => w.map((i) => i.toISOString()).join(" ")).join(", ") : "No date filter"
            logger.info("FitParser.getProcessedActivities", logHelper.user(user), source, logWhere, `Got ${result?.length || "no"} activities`)

            return result
        } catch (ex) {
            logger.error("FitParser.getProcessedActivities", logHelper.user(user), source, ex)
        }
    }

    /**
     * Find a matching FIT file activity in the database.
     * @param user The user.
     * @param activity The Strava activity to be matched.
     * @param source Optional specific source, garmin or wahoo.
     */
    getMatchingActivity = async (user: UserData, activity: StravaActivity | StravaProcessedActivity, source?: "any" | "garmin" | "wahoo"): Promise<FitFileActivity> => {
        const debugLogger = user.debug ? logger.warn : logger.debug

        try {
            if (!activity) {
                logger.warn("FitParser.getMatchingActivity", logHelper.user(user), source, "Empty or invalid activity provided")
                return
            }

            if (!source) source = "any"

            const activityDate = dayjs(activity.dateStart)
            const dateFrom = activityDate.subtract(1, "minute").toDate()
            const dateTo = activityDate.add(1, "minute").toDate()
            const where: any[] = [
                ["userId", "==", user.id],
                ["dateStart", ">=", dateFrom],
                ["dateStart", "<=", dateTo]
            ]

            // Find activities based on the start date.
            // No activities found? Try again once if the activity device matches the passed FIT file source.
            let fitActivities: FitFileActivity[]
            if (source == "any") {
                const fromGarmin = await database.search("garmin", where)
                const fromWahoo = await database.search("wahoo", where)
                fitActivities = _.concat(fromGarmin, fromWahoo)
            } else {
                fitActivities = await database.search(source, where)
                if (fitActivities.length == 0 && activity.device?.toLowerCase().includes(source)) {
                    await jaul.io.sleep(settings.axios.retryInterval * 2)
                    fitActivities = await database.search(source, where)
                }
            }

            if (fitActivities.length == 0) {
                debugLogger("FitParser.getMatchingActivity", logHelper.user(user), source, logHelper.activity(activity), "Not found")
                return null
            }

            // Make sure activity is the correct one by validating the total time.
            let minTime = activity.totalTime - 60
            let maxTime = activity.totalTime + 60
            const inTimeRange = (a: FitFileActivity) => a.totalTime >= minTime && a.totalTime <= maxTime
            let result = this.getRichestActivity(fitActivities.filter(inTimeRange))

            if (!result) {
                minTime -= 300
                maxTime += 300
                result = this.getRichestActivity(fitActivities.filter(inTimeRange))
                if (result) {
                    logger.warn("FitParser.getMatchingActivity", logHelper.user(user), source, logHelper.activity(activity), `Total time discrepancy (Strava ${activity.totalTime}, FIT ${result.totalTime})`)
                }
            }

            if (!result) {
                const logActivityIds = `Activities: ${fitActivities.map((a) => a.id).join(", ")}`
                const logTotalTime = `Similar start date but different total time (Strava ${activity.totalTime}, FIT ${fitActivities[0].totalTime})`
                logger.warn("FitParser.getMatchingActivity", logHelper.user(user), source, logHelper.activity(activity), logActivityIds, logTotalTime)
                return null
            }

            logger.info("FitParser.getMatchingActivity", logHelper.user(user), source, logHelper.activity(activity), `Matched: ${logHelper.fitFileActivity(result)}`)
            return result
        } catch (ex) {
            logger.error("FitParser.getMatchingActivity", logHelper.user(user), source, logHelper.activity(activity), ex)
        }
    }

    /**
     * Find the matching FIT file activities for a list of Strava activities, using as few database
     * queries as possible. Returns an object with the Strava activity IDs as keys. Unlike
     * getMatchingActivity(), this won't wait and retry for missing FIT files.
     * @param user The user.
     * @param activities The Strava activities.
     * @param source The FIT file source.
     */
    getMatchingActivities = async (user: UserData, activities: (StravaActivity | StravaProcessedActivity)[], source: "garmin" | "wahoo"): Promise<{[activityId: string]: FitFileActivity}> => {
        const result: {[activityId: string]: FitFileActivity} = {}

        try {
            const sorted = _.sortBy(
                activities.filter((a) => a?.dateStart),
                (a) => dayjs(a.dateStart).valueOf()
            )

            // Query the FIT activities for chunks of Strava activities, based on their date range.
            for (let chunk of _.chunk(sorted, settings.fitparser.maxFiles)) {
                const where: any[] = [
                    ["userId", "==", user.id],
                    ["dateStart", ">=", dayjs(chunk[0].dateStart).subtract(1, "minute").toDate()],
                    ["dateStart", "<=", dayjs(chunk[chunk.length - 1].dateStart).add(1, "minute").toDate()]
                ]
                let fitActivities: FitFileActivity[]
                try {
                    fitActivities = await database.search(source, where)
                } catch (chunkEx) {
                    logger.error("FitParser.getMatchingActivities", logHelper.user(user), source, `Failed to search ${chunk.length} activities`, chunkEx)
                    continue
                }
                if (fitActivities.length == 0) continue

                // Match using the same rules as getMatchingActivity(): start date and total time.
                for (let activity of chunk) {
                    const activityDate = dayjs(activity.dateStart)
                    const candidates = fitActivities.filter((a) => Math.abs(dayjs(a.dateStart).diff(activityDate, "seconds")) <= 60)
                    const inTimeRange = (seconds: number) => candidates.filter((a) => Math.abs(a.totalTime - activity.totalTime) <= seconds)
                    const match = this.getRichestActivity(inTimeRange(60)) || this.getRichestActivity(inTimeRange(360))
                    if (match) {
                        result[activity.id] = match
                    }
                }
            }

            logger.info("FitParser.getMatchingActivities", logHelper.user(user), source, `Matched ${Object.keys(result).length} out of ${activities.length} activities`)
        } catch (ex) {
            logger.error("FitParser.getMatchingActivities", logHelper.user(user), source, `${activities.length} activities`, ex)
        }

        return result
    }

    /**
     * Save the the processed FIT file activity to the database.
     * @param user The user.
     * @param source The source of the FIT file (garmin or wahoo).
     * @param data The FIT file activity data.
     */
    saveProcessedActivity = async (user: UserData, source: "garmin" | "wahoo", activity: FitFileActivity): Promise<void> => {
        try {
            if (!activity.dateExpiry) {
                activity.dateExpiry = dayjs().add(settings[source].maxCacheDuration, "seconds").toDate()
            }

            await database.set(source, activity, `activity-${activity.id}`)

            const logDevices = activity.devices ? activity.devices.length : "no"
            logger.info("FitParser.saveProcessedActivity", logHelper.user(user), source, logHelper.fitFileActivity(activity), `${logDevices} devices`)
        } catch (ex) {
            logger.error("FitParser.saveProcessedActivity", logHelper.user(user), source, logHelper.fitFileActivity(activity), ex)
        }
    }

    // BUILDING FIT FILES
    // --------------------------------------------------------------------------

    /**
     * Build a FIT file from Strava activity data. Will not work if the activity was recorded with a Garmin.
     * @param user The user.
     * @param activity The Strava activity.
     */
    buildFitFile = async (user: UserData, activity: StravaActivity): Promise<Buffer> => {
        try {
            const streams = await stravaActivities.getAllRawStreams(user, activity.id)
            const metrics = calculateTrainingMetrics(user, activity, streams)
            const fitData = encodeFitFile(activity, streams, metrics)

            logger.info("FitParser.buildFitFile", logHelper.user(user), `Activity ${activity.id}`, `Generated ${fitData.length} bytes`)
            return fitData
        } catch (ex) {
            logger.error("FitParser.buildFitFile", logHelper.user(user), `Activity ${activity.id}`, ex)
            throw ex
        }
    }

    // HELPERS
    // --------------------------------------------------------------------------

    /**
     * Pick the FIT activity with the richest data out of matching candidates for the same activity:
     * uploaded original FIT files first (the API files might be missing data), then the ones
     * having a workout name, otherwise keep the original order.
     * @param candidates The matching FIT activities.
     */
    private getRichestActivity = (candidates: FitFileActivity[]): FitFileActivity => {
        return _.sortBy(candidates, (a) => (/^(activity-)?upload-/.test(a.id?.toString()) ? 0 : a.workoutName ? 1 : 2))[0]
    }

    /**
     * Get a friendly device string based on the provided device info message.
     * @param d The device info message.
     */
    private getDeviceString = (d) => {
        const brand = d.manufacturer || "generic"
        const antId = d.antId || d.antDeviceNumber
        const deviceId = antId ? `${d.serialNumber}.${antId}` : d.serialNumber
        const deviceName = d.garminProduct || d.faveroProduct || d.shimanoProduct || d.productName || d.antplusDeviceType || d.bleDeviceType || d.localDeviceType || d.sourceType

        return `${brand}.${deviceName}.${deviceId}`.replace(/\_/g, "").replace(/\s/g, "").toLowerCase()
    }
}

// Exports...
export default FitParser.Instance
