// Strautomator API: Send test Web Push notification

import {notifications} from "strautomator-core"
import {defineEventHandler} from "nuxt/server"
import {requestValidator} from "../../../../../utils/auth"
import {getRequiredParam, renderError, renderJson} from "../../../../../utils/web"

/**
 * Send a test push notification to the specified device subscription.
 */
export default defineEventHandler(async (event) => {
    try {
        const user = await requestValidator(event)
        const deviceId = getRequiredParam(event, "deviceId")
        await notifications.push.sendTest(user, deviceId)
        return renderJson(event, {sent: true})
    } catch (ex) {
        return renderError(event, ex, ex?.statusCode)
    }
})
