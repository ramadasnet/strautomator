// Strautomator Core: Users Utils

import {FieldValue} from "@google-cloud/firestore"
import {UserData} from "../users/types"
import database from "../database"
import _ from "lodash"
import logger from "anyhow"
const settings = require("setmeup").settings

// Helper to check if preference is not set or deleted.
const hasValue = (user: Partial<UserData>, field: string): boolean => {
    return !_.isNil(user.preferences[field]) && user.preferences[field] != (FieldValue.delete() as any)
}

/**
 * List of PRO-only user preferences.
 */
export const proPreferences = ["linksOn=0", "calendarTemplate", "aiProvider", "ftpAutoUpdate", "weatherProvider", "homeLocation"]

/**
 * Helper to disable PRO only preferences for the specified user, returns the list of fields that were reset.
 * @param user The user data.
 */
export const disableProPreferences = (user: Partial<UserData>): string[] => {
    const resetFields: string[] = []

    for (let field of proPreferences) {
        const arrField = field.split("=")
        if (!hasValue(user, arrField[0])) {
            continue
        }
        if ((arrField.length > 1 && user.preferences[arrField[0]].toString() == arrField[1]) || (arrField.length == 1 && user.preferences[arrField[0]])) {
            resetFields.push(arrField[0])
            user.preferences[arrField[0]] = FieldValue.delete() as any
        }
    }

    return resetFields
}

/**
 * Validate user preferences, and revert invalid values to their defaults.
 * @param user User to be validated.
 */
export const validateUserPreferences = (user: Partial<UserData>): void => {
    try {
        const fields = []
        const weatherKeys = Object.keys(settings.weather)

        if (hasValue(user, "dateResetCounter") && user.preferences.dateResetCounter && !user.preferences.dateResetCounter.includes("-")) {
            fields.push(`dateResetCounter: ${user.preferences.dateResetCounter}`)
            user.preferences.dateResetCounter = FieldValue.delete() as any
        }

        if (hasValue(user, "gearwearDelayDays")) {
            if (isNaN(user.preferences.gearwearDelayDays)) {
                throw new Error("Preference gearwearDelayDays must be a number")
            }
            if (typeof user.preferences.gearwearDelayDays != "number") {
                user.preferences.gearwearDelayDays = parseInt(user.preferences.gearwearDelayDays)
            }
            if (user.preferences.gearwearDelayDays < 1 || user.preferences.gearwearDelayDays > 3) {
                fields.push(`gearwearDelayDays: ${user.preferences.gearwearDelayDays}`)
                user.preferences.gearwearDelayDays = FieldValue.delete() as any
            }
        }

        if (hasValue(user, "linksOn")) {
            if (isNaN(user.preferences.linksOn)) {
                throw new Error("Preference linksOn must be a number")
            }
            if (typeof user.preferences.linksOn != "number") {
                user.preferences.linksOn = parseInt(user.preferences.linksOn)
            }
        }

        if (hasValue(user, "weatherProvider") && user.preferences.weatherProvider && !weatherKeys.includes(user.preferences.weatherProvider)) {
            fields.push(`weatherProvider: ${user.preferences.weatherProvider}`)
            user.preferences.weatherProvider = _.sample(settings.weather.defaultProviders.free)
        }

        // Home location must have a name and valid coordinates.
        if (hasValue(user, "homeLocation")) {
            const home = user.preferences.homeLocation
            const parseCoord = (c: any): number => (typeof c == "number" || (typeof c == "string" && c.trim() != "") ? Number(c) : NaN)
            const coords = Array.isArray(home?.coordinates) && home.coordinates.length == 2 ? home.coordinates.map(parseCoord) : []
            const [lat, lon] = coords
            const name = typeof home?.name == "string" ? home.name.trim().substring(0, 200) : ""
            if (!name || coords.length != 2 || !Number.isFinite(lat) || !Number.isFinite(lon) || lat < -90 || lat > 90 || lon < -180 || lon > 180) {
                fields.push("homeLocation: invalid")
                user.preferences.homeLocation = FieldValue.delete() as any
            } else {
                user.preferences.homeLocation = {name: name, coordinates: [lat, lon]}
            }
        }

        // PRO only features.
        if (!user.isPro) {
            const resetFields = disableProPreferences(user)
            if (resetFields.length > 0) {
                fields.push(...resetFields.map((f) => `${f}: PRO only`))
            }
        }

        if (fields.length > 0) {
            logger.warn("Users.validatePreferences", user.id, user.displayName, `isPRO: ${user.isPro}`, "Invalid fields reverted to default", `${fields.join(", ")}`)
        }
    } catch (ex) {
        logger.error("Users.validatePreferences", user.id, user.displayName, ex)
    }
}

/**
 * Validate the user email address and return it in lowercase.
 * @param user The user validating an email.
 * @param email Email to be validated.
 */
export const validateEmail = async (user: UserData, email: string): Promise<string> => {
    const validator = /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)*$/

    // Email value is mandatory.
    if (!email) {
        throw new Error("Missing email address")
    }

    email = email.trim().toLowerCase()

    // Validate email address.
    if (!validator.test(email)) {
        throw new Error("Invalid email address")
    }

    // Make sure email is unique in the database.
    const existing = await database.search("users", ["email", "==", email])
    if (existing?.filter((u) => u.id != user.id).length > 0) {
        throw new Error(`Email ${email} in use by another user`)
    }

    return email
}
