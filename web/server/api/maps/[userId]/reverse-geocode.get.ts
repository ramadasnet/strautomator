// Strautomator API: Map reverse geocode

import {maps} from "strautomator-core"
import {defineEventHandler, getQuery} from "nuxt/server"
import {requestValidator} from "../../../utils/auth"
import {renderError, renderJson} from "../../../utils/web"

/**
 * Get reverse geocode for the specified coordinates.
 */
export default defineEventHandler(async (event) => {
    try {
        const user = await requestValidator(event)
        const queryObject = getQuery(event)
        if (!queryObject.c) throw new Error("Missing query coordinates")

        const query = queryObject.c.toString()
        const coordinates = query.split(",").map((c) => parseFloat(c))
        // PRO users get Google first, everyone else LocationIQ first (the other provider is the fallback).
        const result = await maps.getReverseGeocode(coordinates as [number, number], maps.getUserPreference(user))

        return renderJson(event, result)
    } catch (ex) {
        return renderError(event, ex)
    }
})
