// Strautomator Core: Notifications

import {BaseNotification, AuthNotification, FailedRecipeNotification, GearWearNotification} from "./types"
import push from "./push"
import {UserData} from "../users/types"
import database from "../database"
import eventManager from "../eventmanager"
import mailer from "../mailer"
import users from "../users"
import _ from "lodash"
import cache from "bitecache"
import crypto from "crypto"
import logger from "anyhow"
import * as logHelper from "../loghelper"
import dayjs from "../dayjs"
const settings = require("setmeup").settings

/**
 * Notifications manager.
 */
export class Notifications {
    private constructor() {}
    private static _instance: Notifications
    static get Instance() {
        return this._instance || (this._instance = new this())
    }

    /**
     * Web Push notifications helper.
     */
    push = push

    // INIT
    // --------------------------------------------------------------------------

    /**
     * Init the Notifications manager.
     */
    init = async (): Promise<void> => {
        try {
            const duration = dayjs.duration(settings.notifications.cacheDuration, "seconds").humanize()
            cache.setup("notifications", settings.notifications.cacheDuration)
            logger.info("Notifications.init", `Cache notifications for up to ${duration}`)

            eventManager.on("Users.delete", this.onUserDelete)
        } catch (ex) {
            logger.error("Notifications.init", ex)
            throw ex
        }
    }

    /**
     * Delete user notifications after it gets deleted from the database.
     * @param user User that was deleted from the database.
     */
    private onUserDelete = async (user: UserData): Promise<void> => {
        try {
            const counter = await database.delete("notifications", ["userId", "==", user.id])

            if (counter > 0) {
                logger.info("Notifications.onUserDelete", logHelper.user(user), `Deleted ${counter} notifications`)
            }

            await this.push.deleteUserSubscriptions(user)
        } catch (ex) {
            logger.error("Notifications.onUserDelete", logHelper.user(user), ex)
        }
    }

    // USER MESSAGES
    // --------------------------------------------------------------------------

    /**
     * Get a notification by its ID.
     * @param id The notification ID.
     */
    getById = async (id: string): Promise<BaseNotification> => {
        try {
            return await database.get("notifications", id)
        } catch (ex) {
            logger.error("Notifications.getById", id, ex)
            throw ex
        }
    }

    /**
     * Get list of notifications for the specified user.
     * @param user The user to get notifications for.
     * @param all If true, will get also read and expired notifications, default is false.
     */
    getByUser = async (user: UserData, all?: boolean): Promise<BaseNotification[]> => {
        const whichLog = all ? "All" : "Unread only"

        try {
            const now = new Date()
            const queries: any[] = [["userId", "==", user.id]]
            const cacheId = all ? "all" : "unread"

            // Not all? Filter unread and non-expired notifications.
            if (!all) {
                queries.push(["read", "==", false])
                queries.push(["dateExpiry", ">", now])
            }

            // Notifications stored on cache?
            const cached = cache.get("notifications", `${user.id}-${cacheId}`)
            if (cached) return cached

            // Fetch notifications from the database.
            const result = await database.search("notifications", queries)
            cache.set("notifications", `${user.id}-${cacheId}`, result)

            if (result.length > 0) {
                logger.info("Notifications.getByUser", logHelper.user(user), whichLog, `Got ${result.length} notification(s)`)
            } else {
                logger.debug("Notifications.getByUser", logHelper.user(user), whichLog, "Got no notification(s)")
            }

            return result
        } catch (ex) {
            logger.error("Notifications.getByUser", logHelper.user(user), whichLog, ex)
            throw ex
        }
    }

    /**
     * Get list of notifications referencing the specified user gear.
     * @param user The user to get notifications for.
     * @param gearId The gear ID.
     * @param all If true, will get also read and expired notifications, default is false.
     */
    getByGear = async (user: UserData, gearId: string, all?: boolean): Promise<BaseNotification[]> => {
        const whichLog = all ? "All" : "Unread only"

        try {
            const now = new Date()
            const queries: any[] = [
                ["userId", "==", user.id],
                ["gearId", "==", gearId]
            ]

            // Not all? Filter unread and non-expired notifications.
            if (!all) {
                queries.push(["read", "==", false])
                queries.push(["dateExpiry", ">", now])
            }

            // Fetch notifications from the database.
            const result = await database.search("notifications", queries)

            if (result.length > 0) {
                logger.info("Notifications.getByGear", logHelper.user(user), `Gear ${gearId}`, whichLog, `Got ${result.length} notification(s)`)
            } else {
                logger.debug("Notifications.getByGear", logHelper.user(user), `Gear ${gearId}`, whichLog, "Got no notification(s)")
            }

            return result
        } catch (ex) {
            logger.error("Notifications.getByGear", logHelper.user(user), `Gear ${gearId}`, whichLog, ex)
            throw ex
        }
    }

    /**
     * Create a notification to the specified user. It will NOT create a new notification
     * if the contents are the same as the last notification created for the user.
     * @param user The user to get notifications for.
     * @param notification Notification options and data.
     */
    createNotification = async (user: UserData, notification: Partial<BaseNotification> | Partial<AuthNotification> | Partial<FailedRecipeNotification> | Partial<GearWearNotification>): Promise<void> => {
        try {
            if (!user.id) throw new Error("Invalid user")
            if (!notification.title) throw new Error("Missing notification title")
            if (!notification.body) throw new Error("Missing notification body")

            let lastNotifications: BaseNotification[] = await database.search("notifications", ["userId", "==", user.id], ["dateCreated", "desc"], 1)

            // Check if a similar notification was already created for the user.
            // If so, do not create a new one.
            if (lastNotifications && lastNotifications.length > 0) {
                const last = lastNotifications[0]

                if (!last.read && last.dateExpiry > new Date() && last.title == notification.title && last.body == notification.body) {
                    logger.warn("Notifications.createNotification", logHelper.user(user), `Duplicate of ${last.id}`, notification.title, "Will not create")
                    return
                }
            }

            let logDetails = []
            const now = dayjs().toDate()
            const timestamp = now.valueOf().toString(16)
            const random = crypto.randomInt(100, 999)

            // Set mandatory fields.
            notification.id = `${user.id}-${timestamp}${random}`
            notification.userId = user.id
            notification.dateCreated = now
            notification.read = false

            // Expiry date not set? Use the default based on settings.
            if (!notification.dateExpiry) {
                notification.dateExpiry = dayjs.utc().add(settings.notifications.defaultExpireDays, "days").toDate()
            }

            logDetails.push(`Expires ${dayjs(notification.dateExpiry).utc().format("lll")}`)

            // Additional notification details to be logged.
            if (notification["recipeId"]) logDetails.push(`Recipe ID ${notification["recipeId"]}`)
            if (notification["gearwearId"]) logDetails.push(`GearWear ID ${notification["gearwearId"]}`)

            // Save to database and log.
            const written = await database.set("notifications", notification, notification.id)
            if (!written) return
            logger.info("Notifications.createNotification", logHelper.user(user), `Message ID ${notification.id}`, notification.title, logDetails.join(", "))

            // Deliver via Web Push to any subscribed devices (never throws).
            await this.push.sendToUser(user, {
                title: notification.title,
                body: notification.body,
                url: notification.href || "/account/notifications",
                tag: notification.id
            })
        } catch (ex) {
            logger.error("Notifications.createNotification", logHelper.user(user), notification.title, ex)
        }
    }

    /**
     * Mark a notification as read. Will return false if notification was already read.
     * @param user The user (owner) of the notification.
     * @param id The notification ID.
     */
    markAsRead = async (user: UserData, id: string): Promise<boolean> => {
        try {
            const notification: BaseNotification = await database.get("notifications", id)

            if (!notification) {
                throw new Error("Message not found")
            }

            // Make sure notification is from the same user.
            if (user.id != notification.userId) {
                throw new Error("Access denied")
            }

            // Message was already marked as read? Return false.
            if (notification.read) {
                const dateRead = dayjs(notification.dateRead).utc().format("lll")
                logger.warn("Notifications.markAsRead", id, `Already read at ${dateRead}`)
                return false
            }

            const expiryDays = Math.floor(settings.notifications.defaultExpireDays / 2)
            notification.dateExpiry = dayjs.utc().add(expiryDays, "days").toDate()
            notification.dateRead = new Date()
            notification.read = true

            // Mark as read on the database.
            await database.merge("notifications", {id: notification.id, dateRead: notification.dateRead, dateExpiry: notification.dateExpiry, read: notification.read})
            cache.del("notifications", `${user.id}-unread`)
            cache.del("notifications", `${user.id}-all`)
            logger.info("Notifications.markAsRead", id, notification.title)

            return true
        } catch (ex) {
            logger.error("Notifications.markAsRead", id, ex)
            throw ex
        }
    }

    /**
     * Delete unread notifications matching the passed fields. Returns the deleted count.
     * @param user The user (owner) of the notifications.
     * @param filter Fields to be matched, for instance {source: "spotify"}.
     */
    deleteUnread = async (user: UserData, filter: Partial<AuthNotification> | Partial<FailedRecipeNotification> | Partial<GearWearNotification>): Promise<number> => {
        const filterLog = Object.entries(filter)
            .map(([key, value]) => `${key}=${value}`)
            .join(", ")

        try {
            const queries: any[] = [
                ["userId", "==", user.id],
                ["read", "==", false]
            ]
            for (let [key, value] of Object.entries(filter)) {
                queries.push([key, "==", value])
            }

            const counter = await database.delete("notifications", queries)

            if (counter > 0) {
                logger.info("Notifications.deleteUnread", logHelper.user(user), filterLog, `Deleted ${counter} notifications`)
            }

            return counter
        } catch (ex) {
            logger.error("Notifications.deleteUnread", logHelper.user(user), filterLog, ex)
            return 0
        }
    }

    // ALERTING
    // --------------------------------------------------------------------------

    /**
     * Send an email reminders with notifications to users that reach
     * the unread threshold (default is 10, via settings).
     */
    sendEmailReminders = async (): Promise<void> => {
        try {
            const now = new Date()
            const queries: any[] = [
                ["read", "==", false],
                ["dateExpiry", ">", now]
            ]

            // Count unread notifications per user, page by page.
            const userCounts: {[userId: string]: number} = {}
            for await (const page of database.searchPaged("notifications", queries)) {
                for (const n of page) {
                    userCounts[n.userId] = (userCounts[n.userId] || 0) + 1
                }
            }

            let userId: string
            let count: number

            // Iterate users that reached the threshold, and only then fetch their notifications.
            for ([userId, count] of Object.entries(userCounts)) {
                try {
                    if (count > 0 && count % settings.notifications.emailReminderCount == 0) {
                        const user = await users.getById(userId)

                        // Send the email reminder only if user has set an email.
                        if (user?.email) {
                            const list = await database.search("notifications", [["userId", "==", userId], ...queries])

                            const data = {
                                userId: user.id,
                                userName: user.profile.firstName || user.displayName,
                                notifications: list.map((n) => n.body).join("<br>-<br>"),
                                count: list.length
                            }
                            const options = {
                                to: user.email,
                                template: "UnreadNotifications",
                                data: data
                            }

                            await mailer.send(options)
                            logger.info("Notifications.sendEmailReminders", logHelper.user(user), `${list.length} unread notifications, email sent`)
                        } else {
                            logger.info("Notifications.sendEmailReminders", user ? logHelper.user(user) : `User ${userId}`, `${count} unread notifications, but no user email set`)
                        }
                    }
                } catch (innerEx) {
                    logger.error("Notifications.sendEmailReminders", `User ${userId}`, innerEx)
                }
            }
        } catch (ex) {
            logger.error("Notifications.sendEmailReminders", ex)
        }
    }
}

// Exports...
export default Notifications.Instance
