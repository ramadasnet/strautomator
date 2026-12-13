// Strautomator API: Check Web Push subscription status

import {notifications} from "strautomator-core"
import {defineEventHandler} from "nuxt/server"
import {requestValidator} from "../../../../../utils/auth"
import {getRequiredParam, renderError, renderJson} from "../../../../../utils/web"

/**
 * Check whether the specified device is subscribed to push notifications for the logged user.
 */
export default defineEventHandler(async (event) => {
    try {
        const user = await requestValidator(event)
        const deviceId = getRequiredParam(event, "deviceId")
        const sub = await notifications.push.getSubscription(user, deviceId)
        return renderJson(event, {subscribed: !!sub})
    } catch (ex) {
        return renderError(event, ex)
    }
})
