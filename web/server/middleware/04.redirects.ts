// Strautomator Web: Root route and redirections

import {defineEventHandler, getRequestHeader, getRequestHost, sendRedirect} from "nuxt/server"
import setmeup from "setmeup"
const settings = setmeup.settings

/**
 * Root route redirects to /home or /dashboard, and follow redirections defined on the settings.
 */
export default defineEventHandler((event) => {
    const path = event.url.pathname
    const search = event.url.search
    const url = path + search

    // Root has no page of its own, so redirect it even with a query string (ex: ?ref=...), which is kept.
    if (path == "/") {
        // Force remove the www.
        if (getRequestHost(event).toLowerCase().substring(0, 4) == "www.") {
            return sendRedirect(event, settings.app.url + search, 301)
        }

        // Logged users go to dashboard, others to home.
        const cookie = getRequestHeader(event, "cookie")
        const target = cookie?.includes(`${settings.cookie.sessionName}=`) ? "/dashboard" : "/home"
        return sendRedirect(event, target + search, 302)
    }

    const redirect = settings.app.redirects?.find((r) => r.from === url) ?? settings.app.redirects?.find((r) => r.from === path)
    if (redirect) {
        return sendRedirect(event, redirect.to, 301)
    }
})
