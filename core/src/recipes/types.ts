// Strautomator Core: Recipe types

import {StravaSport} from "../strava/types"

/**
 * Automatic counter reset schedule, based on the user's default timezone.
 */
export interface RecipeCounterReset {
    /** How often the counter should be reset. */
    frequency: "weekly" | "monthly" | "yearly"
    /** Weekly: day of the week, from 0 (Sunday) to 6 (Saturday). Defaults to 1 (Monday). */
    weekday?: number
    /** Monthly: day of the month, or the last day on shorter months. Defaults to 1. */
    day?: number
    /** Yearly: date using the format MM-DD, 02-29 becomes 02-28 on non-leap years. Defaults to 01-01. */
    date?: string
}

/**
 * User's recipe definition.
 */
export interface RecipeData {
    /** Recipe unique ID (inside a user object). */
    id: string
    /** Shared recipe ID (in case this was generated from a shared recipe). */
    sharedRecipeId?: string
    /** Title or short description. */
    title: string
    /** List of conditions to be evaluated. */
    conditions: RecipeCondition[]
    /** List of actions to be executed. */
    actions: RecipeAction[]
    /** Order of execution (1 executes first, then 2, 3...) */
    order?: number
    /** Conditions should use AND or OR as its logical operator? */
    op?: "OR" | "AND"
    /** Same type (grouped) conditions should use AND or OR as its logical operator? */
    samePropertyOp?: "OR" | "AND"
    /** Default recipe for a specific sport (applies to all incoming activities). */
    defaultFor?: StravaSport
    /** Which activity property to use when increasing the (optional) recipe data counter? If unset, will increment by 1. */
    counterProp?: string
    /** Never reset the counter automatically, regardless of the recipe or account reset schedule. */
    counterNoReset?: boolean
    /** Counter reset schedule for this recipe. If unset, the user's yearly reset preference applies. */
    counterReset?: RecipeCounterReset
    /** Stop executing other automations if this one executes. */
    killSwitch?: boolean
    /** Is the recipe disabled? */
    disabled?: boolean
}

/**
 * Shared recipe data.
 */
export interface SharedRecipe {
    /** Recipe unique ID (inside a user object). */
    id: string
    /** User ID of the owner of the recipe. */
    userId: string
    /** Owner information, used via the API only to show the display name of the owner. */
    userDisplayName?: string
    /** Title of the shared recipe. */
    title: string
    /** List of conditions to be evaluated. */
    conditions: RecipeCondition[]
    /** List of actions to be executed. */
    actions: RecipeAction[]
    /** Conditions should use AND or OR as its logical operator? */
    op?: "OR" | "AND"
    /** Same type (grouped) conditions should use AND or OR as its logical operator? */
    samePropertyOp?: "OR" | "AND"
    /** Default recipe for a specific sport (applies to all incoming activities). */
    defaultFor?: StravaSport
    /** Is it a public / global recipe available as a template for new recipes? */
    isTemplate?: boolean
    /** Date when it was last updated. */
    dateLastUpdated?: Date
    /** Date when the recipe was last copied by another user. */
    dateLastCopy?: Date
}

/**
 * A recipe action to be executed on a Strava activity.
 */
export interface RecipeAction {
    /** Type of action. */
    type: RecipeActionType
    /** Target action value. */
    value: any
    /** Friendly display value. */
    friendlyValue?: string
}

/**
 * A recipe condition with property, operator and target value.
 */
export interface RecipeCondition {
    /** Name of activity property. */
    property: string
    /** Operator. */
    operator: RecipeOperator
    /** Target value. */
    value: boolean | string | number
    /** Friendly display value. */
    friendlyValue?: string
}

/**
 * Recipe stats saved on the database.
 */
export interface RecipeStatsData {
    /** The ID is on the format of UserID-RecipeID. */
    id: string
    /** User that owns this recipe. */
    userId: string
    /** List of activity IDs that triggered the recipe. */
    activities: number[]
    /** Total number of activities processed by the recipe. */
    activityCount?: number
    /** Execution / custom data counter that can be used on activity data. */
    counter?: number
    /** Start date (local, YYYY-MM-DD) of the last period handled by the recipe's own reset schedule. */
    counterResetPeriod?: string
    /** Reset schedule used to calculate the period and next reset, to identify when it has changed. */
    counterResetSchedule?: string
    /** How much was added to the counter after a reset was due, but not executed yet. */
    counterSinceReset?: number
    /** When the counter should be reset next, only set for recipes with their own reset schedule. */
    dateNextCounterReset?: Date
    /** Failed execution counter (gets reset if recipe executes successfully). */
    recentFailures?: number
    /** When was it last triggered. */
    dateLastTrigger?: Date
    /** When it last failed. */
    dateLastFailure?: Date
    /** Date when the recipe stats was archived. */
    dateArchived?: Date
}

/**
 * Helper interface used for music tags.
 */
export interface RecipeMusicTags {
    /** Music track on the start of an activity. */
    trackStart: string
    /** Music track on the end of an activity. */
    trackEnd?: string
    /** Full track list for the activity. */
    trackList?: string
    /** Lyrics for the track on the start of an activity. */
    lyricsStart?: string
    /** Lyrics for the track on the end of an activity. */
    lyricsEnd?: string
}

/**
 * Types of recipe actions.
 */
export enum RecipeActionType {
    Commute = "commute",
    Trainer = "trainer",
    Name = "name",
    PrependName = "prependName",
    AppendName = "appendName",
    GenerateName = "generateName",
    GenerateDescription = "generateDescription",
    GenerateInsights = "generateInsights",
    Description = "description",
    PrependDescription = "prependDescription",
    AppendDescription = "appendDescription",
    Gear = "gear",
    HideHome = "hideHome",
    HideStatPace = "hideStatPace",
    HideStatSpeed = "hideStatSpeed",
    HideStatCalories = "hideStatCalories",
    HideStatHeartRate = "hideStatHeartRate",
    HideStatPower = "hideStatPower",
    HideStatStartTime = "hideStatStartTime",
    SportType = "sportType",
    WorkoutType = "workoutType",
    Visibility = "visibility",
    PrivateNote = "privateNote",
    PrependPrivateNote = "prependPrivateNote",
    AppendPrivateNote = "appendPrivateNote",
    EnableGearComponent = "enableGearComponent",
    DisableGearComponent = "disableGearComponent",
    MapStyle = "mapStyle",
    AiProcess = "aiProcess",
    Webhook = "webhook",
    RunAutomation = "runAutomation"
}

/**
 * Types of recipe operators.
 */
export enum RecipeOperator {
    Any = "any",
    Equal = "=",
    NotEqual = "!=",
    Like = "like",
    NotLike = "notlike",
    Approximate = "approx",
    GreaterThan = ">",
    LessThan = "<"
}
