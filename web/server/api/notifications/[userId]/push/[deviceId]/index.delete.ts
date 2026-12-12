// Strautomator API: Delete Web Push subscription

import {notifications} from "strautomator-core"
import {defineEventHandler} from "nuxt/server"
import {requestValidator} from "../../../../../utils/auth"
import {getRequiredParam, renderError, renderJson} from "../../../../../utils/web"

/**
 * Remove a browser push subscription for the logged user.
 */
export default defineEventHandler(async (event) => {
    try {
        const user = await requestValidator(event)
        const deviceId = getRequiredParam(event, "deviceId")
        const deleted = await notifications.push.deleteSubscription(user, deviceId)
        return renderJson(event, {deleted})
    } catch (ex) {
        return renderError(event, ex)
    }
})
