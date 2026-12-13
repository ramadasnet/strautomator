// Strautomator API: Save Web Push subscription

import {notifications} from "strautomator-core"
import {defineEventHandler, getRequestHeader} from "nuxt/server"
import {requestValidator} from "../../../../utils/auth"
import {getBody, renderError, renderJson} from "../../../../utils/web"

/**
 * Save or update a browser push subscription for the logged user.
 */
export default defineEventHandler(async (event) => {
    try {
        const user = await requestValidator(event)
        const body = await getBody(event)
        const userAgent = getRequestHeader(event, "user-agent")
        const saved = await notifications.push.saveSubscription(user, body?.endpoint, body?.keys, userAgent)
        return renderJson(event, {deviceId: saved.deviceId, subscribed: true})
    } catch (ex) {
        // The body holds the plaintext subscription endpoint and keys, so keep it out of renderError() logs.
        event.context.requestBody = undefined
        return renderError(event, ex)
    }
})
