// Strautomator Web: Login and logout helpers

/**
 * Maximum time (ms) logout waits for the push subscription cleanup before navigating.
 */
const PUSH_CLEANUP_TIMEOUT = 3000

/**
 * Navigate to the specified OAuth action. Auth routes are server routes, so a full page load is needed.
 * @param action Login or logout.
 * @param redirectUrl Optional redirect URL after the action completes.
 */
const goToOAuth = (action: "login" | "logout", redirectUrl?: string) => {
    const url = `/auth/${action}?redirect-url=${encodeURIComponent(redirectUrl || "")}`
    return navigateTo(url, {external: true})
}

/**
 * Login and logout helpers.
 */
export const useAuth = () => {
    const route = useRoute()
    const push = usePushNotifications()

    return {
        login: (redirectUrl?: string) => goToOAuth("login", redirectUrl ?? route.fullPath),
        logout: async (redirectUrl?: string) => {
            // Push cleanup is best-effort and bounded, so a slow or hanging request never blocks logout.
            const controller = new AbortController()
            let timer: ReturnType<typeof setTimeout> | undefined
            const deadline = new Promise<void>((resolve) => {
                timer = setTimeout(() => {
                    controller.abort()
                    resolve()
                }, PUSH_CLEANUP_TIMEOUT)
            })
            await Promise.race([push.disable({signal: controller.signal, bestEffort: true}).catch(() => {}), deadline])
            clearTimeout(timer)
            return goToOAuth("logout", redirectUrl ?? route.fullPath)
        }
    }
}
