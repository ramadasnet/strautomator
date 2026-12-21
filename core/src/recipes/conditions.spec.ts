// Checks for the text based recipe conditions (run with: npx tsx src/recipes/conditions.spec.ts)

import {checkText} from "./conditions"
import {RecipeOperator} from "./types"

let failed = 0

const assert = (cond: any, message: string) => {
    if (!cond) {
        failed++
        console.error(`FAIL: ${message}`)
    } else {
        console.log(`ok: ${message}`)
    }
}

// Helper to check a start country condition against an activity.
const checkCountry = (countryStart: string, operator: RecipeOperator, value: string) => checkText({id: 1, countryStart} as any, {property: "countryStart", operator, value})

// Is not: valid only when the text is different, ignoring the case.
assert(checkCountry("DE", RecipeOperator.NotEqual, "AE"), "DE is not AE")
assert(!checkCountry("AE", RecipeOperator.NotEqual, "AE"), "AE is not AE fails")
assert(!checkCountry("ae", RecipeOperator.NotEqual, "AE"), "ae is not AE fails (case-insensitive activity value)")
assert(!checkCountry("AE", RecipeOperator.NotEqual, "ae"), "AE is not ae fails (case-insensitive condition value)")

// Missing property: always fails, regardless of the operator.
for (const operator of [RecipeOperator.Equal, RecipeOperator.NotEqual, RecipeOperator.Like, RecipeOperator.NotLike, RecipeOperator.Any]) {
    assert(!checkCountry(undefined, operator, "AE"), `missing start country fails with operator ${operator}`)
}
assert(!checkCountry(null, RecipeOperator.NotEqual, "AE"), "null start country fails with operator !=")

// Existing operators are not affected.
assert(checkCountry("AE", RecipeOperator.Equal, "ae") && !checkCountry("DE", RecipeOperator.Equal, "AE"), "is exactly works")
assert(checkCountry("DE", RecipeOperator.NotLike, "AE") && !checkCountry("AE", RecipeOperator.NotLike, "ae"), "does not contain works")

// FIT file activities use the same check.
const fitCondition = {property: "garmin.primaryBenefit", operator: RecipeOperator.NotEqual, value: "Tempo"}
assert(checkText({id: 1} as any, fitCondition, {primaryBenefit: "Base"} as any), "Garmin primary benefit Base is not Tempo")
assert(!checkText({id: 1} as any, fitCondition, {primaryBenefit: "Tempo"} as any), "Garmin primary benefit Tempo is not Tempo fails")

if (failed > 0) {
    console.error(`${failed} check(s) failed`)
    process.exit(1)
}

console.log("All checks passed")
process.exit(0)
