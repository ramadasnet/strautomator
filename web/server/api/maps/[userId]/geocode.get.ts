// Strautomator API: Map geocode

import {maps} from "strautomator-core"
import {defineEventHandler, getQuery, getRequestHeader} from "nuxt/server"
import {requestValidator} from "../../../utils/auth"
import {renderError, renderJson} from "../../../utils/web"

/**
 * Get geocode for the specified address.
 */
export default defineEventHandler(async (event) => {
    try {
        await requestValidator(event)
        const query = getQuery(event)
        const region = getRequestHeader(event, "cf-ipcountry") as string
        // LocationIQ first, Google only as fallback.
        const results = await maps.getGeocode(query.address as string, region || "")

        return renderJson(event, results)
    } catch (ex) {
        return renderError(event, ex)
    }
})
