// Strautomator Core: Recipe Stats

import {RecipeData, RecipeStatsData} from "./types"
import {getCounterReset, getCurrentPeriod, getNextPeriod, getUserTimezone, startOfLocalDate, toLocalDate} from "./counterreset"
import {StravaActivity} from "../strava/types"
import {UserData} from "../users/types"
import {FieldValue} from "@google-cloud/firestore"
import database from "../database"
import logger from "anyhow"
import _ from "lodash"
import * as logHelper from "../loghelper"
import dayjs from "../dayjs"
const settings = require("setmeup").settings

/**
 * Recipe stats methods.
 */
export class RecipeStats {
    private constructor() {}
    private static _instance: RecipeStats
    static get Instance() {
        return this._instance || (this._instance = new this())
    }

    /**
     * Get stats for the specified recipe, or all recipes if no recipe is passed.
     * @param user The user owner of the recipe(s).
     * @param recipe Optional recipe to be fetched.
     */
    getStats = async (user: UserData, recipe?: RecipeData): Promise<RecipeStatsData | RecipeStatsData[]> => {
        const debugLogger = user.debug ? logger.warn : logger.debug

        try {
            if (recipe) {
                const id = `${user.id}-${recipe.id}`
                const stats: RecipeStatsData = await database.get("recipe-stats", id)

                // No stats for the specified recipe? Return null.
                if (!stats) {
                    logger.info("RecipeStats.getStats", logHelper.user(user), `No stats for recipe ${recipe.id}`)
                    return null
                }

                // Make sure activity count and recipe counter are set.
                if (!stats.activityCount) {
                    stats.activityCount = stats.activities?.length || 0
                }
                if (!stats.counter) {
                    stats.counter = 0
                }

                const lastTrigger = stats.dateLastTrigger ? dayjs(stats.dateLastTrigger).format("lll") : "never"
                debugLogger("RecipeStats.getStats", logHelper.user(user), logHelper.recipe(recipe), `${stats.activityCount} activities`, `Last triggered: ${lastTrigger}`)
                return stats
            } else {
                const arrStats: RecipeStatsData[] = await database.search("recipe-stats", ["userId", "==", user.id])

                // No recipe stats found at all for the user? Stop here.
                // Otherwise set the activity count for each recipe stats.
                if (arrStats.length == 0) {
                    logger.info("RecipeStats.getStats", logHelper.user(user), "No recipe stats found")
                    return []
                } else {
                    arrStats.forEach((s) => (s.activityCount = s.activities ? s.activities.length : 0))
                }

                logger.info("RecipeStats.getStats", logHelper.user(user), `${arrStats.length} recipe stats found`)
                return arrStats
            }
        } catch (ex) {
            const recipeLog = recipe ? logHelper.recipe(recipe) : "All recipes"
            logger.error("RecipeStats.getStats", logHelper.user(user), recipeLog, ex)
            throw ex
        }
    }

    /**
     * Get list of recipes that failed to execute many times in a row.
     */
    getFailingRecipes = async (): Promise<RecipeStatsData[]> => {
        try {
            const arrStats: RecipeStatsData[] = await database.search("recipe-stats", ["recentFailures", ">", settings.recipes.maxFailures])
            logger.info("RecipeStats.getFailingRecipes", `${arrStats.length} recipes with too many recent failures`)
            return arrStats
        } catch (ex) {
            logger.error("RecipeStats.getFailingRecipes", ex)
            throw ex
        }
    }

    /**
     * Increment a recipe's trigger count and date.
     * @param user The user to have activity count incremented.
     * @param recipe The recipe to be updated.
     * @param activity The activity that triggered the recipe.
     * @param success This will be false if any of the recipe actions failed to execute.
     */
    updateStats = async (user: UserData, recipe: RecipeData, activity: StravaActivity, success: boolean): Promise<void> => {
        const id = `${user.id}-${recipe.id}`

        try {
            if (settings.database.writeDisabled) {
                logger.warn("RecipeStats.updateStats", logHelper.user(user), logHelper.recipe(recipe), "WRITE DISABLED")
                return
            }

            // Read and write inside a transaction, so concurrent updates don't lose activity IDs or counts.
            const stats: RecipeStatsData = await database.runTransaction(async (txn) => {
                const now = dayjs.utc().toDate()
                let stats: RecipeStatsData = await txn.get("recipe-stats", id)

                // If not existing, create a new stats object.
                if (!stats) {
                    const initialCounter = activity.counter || 1
                    stats = {
                        id: id,
                        userId: user.id,
                        activities: [activity.id],
                        activityCount: 1,
                        counter: initialCounter
                    }
                } else {
                    if (!stats.activities) {
                        stats.activities = []
                    }

                    // Only add activity ID and update the counter if it was not there yet.
                    if (!stats.activities.includes(activity.id)) {
                        stats.activities.push(activity.id)
                        stats.activityCount = (stats.activityCount || 0) + 1

                        // Increase the data counter based on the selected counter prop. Always add to the current value, as
                        // the counter might have been reset since the activity counter was calculated.
                        const increment = activity.counter ? activity.counterIncrement : recipe.counterProp ? 0 : 1
                        stats.counter = (stats.counter || 0) + increment

                        // A reset is due but was not executed yet? Keep track of what belongs to the new period.
                        if (stats.dateNextCounterReset && stats.dateNextCounterReset <= now) {
                            stats.counterSinceReset = (stats.counterSinceReset || 0) + increment
                        }
                    }
                }

                // Remove activity IDs from the stats if it has hit the array limit.
                stats.activities = settings.recipes.maxActivityIds > 0 ? stats.activities.slice(-settings.recipes.maxActivityIds) : []

                // Set trigger date, and increase failure counter if recipe execution was not successful.
                stats.dateLastTrigger = now
                if (success) {
                    stats.recentFailures = 0
                } else {
                    stats.recentFailures = (stats.recentFailures || 0) + 1
                    stats.dateLastFailure = now
                }

                txn.merge("recipe-stats", stats)
                return stats
            })

            if (success) {
                logger.info("RecipeStats.updateStats", logHelper.user(user), logHelper.recipe(recipe), `Activity ${activity.id}`)
            } else {
                logger.warn("RecipeStats.updateStats", logHelper.user(user), logHelper.recipe(recipe), `Activity ${activity.id}`, `Recent recipe failures: ${stats.recentFailures}`)
            }
        } catch (ex) {
            logger.error("RecipeStats.updateStats", logHelper.user(user), logHelper.recipe(recipe), logHelper.activity(activity), ex)
        }
    }

    /**
     * Archive the recipe stats (happens mostly when a user deletes a recipe).
     * @param user The user to have activity count incremented.
     * @param recipe The recipe which should have its stats archived.
     */
    archiveStats = async (user: UserData, recipeId: string): Promise<void> => {
        const id = `${user.id}-${recipeId}`

        try {
            const doc = database.doc("recipe-stats", id)
            const docSnapshot = await doc.get()
            const exists = docSnapshot.exists
            let stats: RecipeStatsData

            // If not existing, create a new stats object.
            if (!exists) {
                logger.warn("RecipeStats.archiveStats", logHelper.user(user), `Recipe ${recipeId}`, "Stats not found")
                return
            }

            stats = docSnapshot.data() as RecipeStatsData
            stats.dateArchived = new Date()

            // Save archived stats to the database.
            await database.merge("recipe-stats", stats, doc)
            logger.info("RecipeStats.archiveStats", logHelper.user(user), `Recipe ${recipeId}`, "Archived")
        } catch (ex) {
            logger.error("RecipeStats.archiveStats", logHelper.user(user), `Recipe ${recipeId}`, ex)
        }
    }

    /**
     * Delete the recipe stats.
     * @param user The user to have activity count incremented.
     * @param recipeId The recipe ID.
     */
    deleteStats = async (user: UserData, recipeId: string): Promise<void> => {
        const id = `${user.id}-${recipeId}`

        try {
            await database.delete("recipe-stats", id)
            logger.info("RecipeStats.deleteStats", logHelper.user(user), `Recipe ${recipeId}`)
        } catch (ex) {
            logger.error("RecipeStats.deleteStats", logHelper.user(user), `Recipe ${recipeId}`, ex)
        }
    }

    /**
     * Delete recipe stats that have been archived for too long.
     */
    deleteArchivedStats = async (): Promise<void> => {
        try {
            const maxDate = dayjs.utc().subtract(settings.users.idleDays.default, "days")
            const count = await database.delete("recipe-stats", ["dateArchived", "<", maxDate.toDate()])
            logger.info("RecipeStats.deleteArchivedStats", `Deleted ${count} archived recipe stats`)
        } catch (ex) {
            logger.error("RecipeStats.deleteArchivedStats", ex)
        }
    }

    /**
     * Manually set the recipe stats counter and/or dataCounter.
     * @param user The user to have activity count incremented.
     * @param recipe The recipe to be updated.
     * @param counter The desired numeric counter value.
     */
    setCounter = async (user: UserData, recipe: RecipeData, counter: number): Promise<void> => {
        const id = `${user.id}-${recipe.id}`

        try {
            const doc = database.doc("recipe-stats", id)
            const docSnapshot = await doc.get()
            const exists = docSnapshot.exists
            let stats: RecipeStatsData

            // If not existing, create a new stats object, otherwise simply update the counter.
            if (!exists) {
                stats = {
                    id: id,
                    userId: user.id,
                    activities: [],
                    dateLastTrigger: null,
                    counter: counter
                }

                logger.info("RecipeStats.setCounter", logHelper.user(user), logHelper.recipe(recipe), `Created new recipe stats`)
            } else {
                stats = {id: id, counter: counter} as RecipeStatsData

                // A scheduled reset is due but was not executed yet? It should keep the value set by the user.
                if (docSnapshot.data().dateNextCounterReset?.toDate() <= new Date()) {
                    stats.counterSinceReset = counter
                }
            }

            logger.info("RecipeStats.setCounter", logHelper.user(user), logHelper.recipe(recipe), `Counter: ${counter}`)

            // Update the counter on the database.
            await database.merge("recipe-stats", stats, doc)
        } catch (ex) {
            logger.error("RecipeStats.setCounter", logHelper.user(user), logHelper.recipe(recipe), `Counter: ${counter}`, ex)
        }
    }

    // SCHEDULED COUNTER RESETS
    // --------------------------------------------------------------------------

    /**
     * Get recipe stats with a counter reset due, page by page.
     */
    getDueCounterResets = (): AsyncGenerator<RecipeStatsData[]> => {
        return database.searchPaged("recipe-stats", ["dateNextCounterReset", "<=", new Date()])
    }

    /**
     * Set when the recipe counter should be reset next, or clear it if the recipe has no reset schedule.
     * Must be called when the recipe schedule or the user timezone changes. The counter itself is not touched.
     * @param user The user.
     * @param recipeId The recipe ID.
     * @param recipe The recipe, or null if it was deleted.
     * @param isNew Is it a new or changed schedule? If so, the ongoing period won't trigger a reset.
     */
    scheduleCounterReset = async (user: UserData, recipeId: string, recipe: RecipeData | null, isNew?: boolean): Promise<void> => {
        const id = `${user.id}-${recipeId}`

        try {
            if (settings.database.writeDisabled) {
                logger.warn("RecipeStats.scheduleCounterReset", logHelper.user(user), `Recipe ${recipeId}`, "WRITE DISABLED")
                return
            }

            const reset = getCounterReset(recipe)
            const timezone = getUserTimezone(user)

            const nextDate = await database.runTransaction(async (txn) => {
                const now = new Date()
                const stats: RecipeStatsData = await txn.get("recipe-stats", id)

                if (!reset) {
                    if (stats?.dateNextCounterReset) txn.merge("recipe-stats", {id: id, ...this.clearedCounterReset})
                    return null
                }

                // A timezone change keeps the last period, so a pending reset is not lost and a past one is not repeated.
                const period = !isNew && stats?.counterResetPeriod ? stats.counterResetPeriod : getCurrentPeriod(reset, toLocalDate(now, timezone))
                const nextDate = startOfLocalDate(getNextPeriod(reset, period), timezone)
                const data: any = {id: id, counterResetPeriod: period, dateNextCounterReset: nextDate}
                if (!stats) {
                    _.assign(data, {userId: user.id, activities: [], dateLastTrigger: null, counter: 0})
                } else if (nextDate > now) {
                    data.counterSinceReset = FieldValue.delete()
                }

                txn.merge("recipe-stats", data)
                return nextDate
            })

            logger.info("RecipeStats.scheduleCounterReset", logHelper.user(user), `Recipe ${recipeId}`, nextDate ? `Next: ${nextDate.toISOString()} (${timezone})` : "No schedule")
        } catch (ex) {
            logger.error("RecipeStats.scheduleCounterReset", logHelper.user(user), `Recipe ${recipeId}`, ex)
            throw ex
        }
    }

    /**
     * Reset the recipe counter if a new period has started, and schedule the next reset. Everything happens on a
     * single transaction, so it's safe to run many times or concurrently. Periods missed by failed runs are
     * handled as a single reset. Returns true if the counter was reset.
     * @param user The user, or null if it does not exist any longer.
     * @param stats The recipe stats with a reset due.
     */
    executeCounterReset = async (user: UserData | null, {id, userId}: RecipeStatsData): Promise<boolean> => {
        if (settings.database.writeDisabled) {
            logger.warn("RecipeStats.executeCounterReset", id, "WRITE DISABLED")
            return false
        }

        const recipe = user?.recipes?.[id.substring(userId.length + 1)]
        const reset = getCounterReset(recipe)

        const isReset = await database.runTransaction(async (txn) => {
            const now = new Date()
            const stats: RecipeStatsData = await txn.get("recipe-stats", id)

            // Already handled by another run?
            if (!stats?.dateNextCounterReset || stats.dateNextCounterReset > now) return false

            // Recipe was deleted or has no schedule? Nothing else to do.
            if (!reset) {
                txn.merge("recipe-stats", {id: id, ...this.clearedCounterReset})
                return false
            }

            const timezone = getUserTimezone(user)
            const currentPeriod = getCurrentPeriod(reset, toLocalDate(now, timezone))
            const isDue = !stats.counterResetPeriod || currentPeriod > stats.counterResetPeriod
            const period = isDue ? currentPeriod : stats.counterResetPeriod
            const data: any = {
                id: id,
                counterResetPeriod: period,
                dateNextCounterReset: startOfLocalDate(getNextPeriod(reset, period), timezone),
                counterSinceReset: FieldValue.delete()
            }

            // Activities processed after the period has started are part of the new counter.
            if (isDue) data.counter = stats.counterSinceReset || 0

            txn.merge("recipe-stats", data)
            return isDue
        })

        logger.info("RecipeStats.executeCounterReset", user ? logHelper.user(user) : `User ${userId}`, recipe ? logHelper.recipe(recipe) : id, isReset ? "Counter was reset" : "No reset needed")
        return isReset
    }

    /**
     * Fields removed from the recipe stats when there's no reset schedule.
     */
    private get clearedCounterReset() {
        return {counterResetPeriod: FieldValue.delete(), counterSinceReset: FieldValue.delete(), dateNextCounterReset: FieldValue.delete()}
    }
}

// Exports...
export default RecipeStats.Instance
