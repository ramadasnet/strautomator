// Checks for the recipe counter resets (run with: npx tsx src/users.spec.ts)

import core = require("strautomator-core")
import {resetRecipeCounters, resetScheduledCounters} from "./users"

let failed = 0

const assert = (cond: any, message: string) => {
    if (!cond) {
        failed++
        console.error(`FAIL: ${message}`)
    } else {
        console.log(`ok: ${message}`)
    }
}

const run = async () => {
    const counterReset: any = {frequency: "weekly", weekday: 1}
    const recipes: any = {
        regular: {id: "regular"},
        noReset: {id: "noReset", counterNoReset: true},
        scheduled: {id: "scheduled", counterReset},
        scheduledNoReset: {id: "scheduledNoReset", counterReset, counterNoReset: true}
    }

    // Yearly reset from the account.
    const reset: string[] = []
    core.users.getByResetCounter = async () => [{id: "0"}, {id: "1", recipes}] as any
    core.recipes.stats.setCounter = (async (user: any, recipe: any, counter: number) => reset.push(`${user.id}-${recipe.id}=${counter}`)) as any
    await resetRecipeCounters()
    assert(reset.join() == "1-regular=0", "yearly reset skips recipes with their own schedule or with the no reset flag")

    // Scheduled resets, with failures on the first user and on a single recipe.
    const executed: string[] = []
    const loaded: string[] = []
    core.recipes.stats.getDueCounterResets = async function* () {
        yield [
            {id: "1-a", userId: "1"},
            {id: "2-a", userId: "2"},
            {id: "2-b", userId: "2"}
        ] as any
        yield [{id: "3-a", userId: "3"}] as any
    }
    core.users.getById = async (id: string) => {
        loaded.push(id)
        if (id == "1") throw new Error("Test failure")
        return {id} as any
    }
    core.recipes.stats.executeCounterReset = async (_user: any, stats: any) => {
        if (stats.id == "2-a") throw new Error("Test failure")
        executed.push(stats.id)
        return true
    }
    await resetScheduledCounters()
    assert(executed.join() == "2-b,3-a", "a failed user or recipe does not stop the others")
    assert(loaded.join() == "1,2,3", "each user is loaded only once per page")

    if (failed > 0) {
        console.error(`${failed} check(s) failed`)
        process.exit(1)
    }
    console.log("All checks passed")
    process.exit(0)
}

run()
