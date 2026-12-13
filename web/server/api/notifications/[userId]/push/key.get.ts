// Strautomator API: Web Push VAPID public key

import {notifications} from "strautomator-core"
import {defineEventHandler} from "nuxt/server"
import {requestValidator} from "../../../../utils/auth"
import {renderError, renderJson} from "../../../../utils/web"

/**
 * Return the VAPID public key used by browsers to subscribe to push notifications.
 */
export default defineEventHandler(async (event) => {
    try {
        await requestValidator(event)
        const publicKey = await notifications.push.getPublicKey()
        return renderJson(event, {publicKey})
    } catch (ex) {
        return renderError(event, ex)
    }
})
