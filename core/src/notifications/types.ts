// Strautomator Core: Notification types

/**
 * Base notification data from Strautomator to a user.
 */
export interface BaseNotification {
    /** Notification indexed by ID. */
    id: string
    /** User ID. */
    userId: string
    /** Title of the notification. */
    title: string
    /** Body of the notification. */
    body: string
    /** Link associated with the notification. */
    href?: string
    /** Was the notification read? */
    read: boolean
    /** Date notification was created. */
    dateCreated: Date
    /** Date notification was read by the user. */
    dateRead?: Date
    /** Expiry date (notification won't show after that date). */
    dateExpiry?: Date
}

/**
 * Notification related to authentication.
 */
export interface AuthNotification extends BaseNotification {
    /** Authentication related notification? */
    auth: boolean
    /** Which linked service the notification refers to. */
    source?: "strava" | "garmin" | "wahoo" | "spotify"
}

/**
 * Notification of a failed automation recipe.
 */
export interface FailedRecipeNotification extends BaseNotification {
    /** Reference recipe ID. */
    recipeId: string
    /** Strava activity ID. */
    activityId: number
}

/**
 * Notification related to a GearWear configuration.
 */
export interface GearWearNotification extends BaseNotification {
    /** Reference GearWear ID. */
    gearId: string
    /** Component name. */
    component: string
}

/**
 * Browser Web Push subscription encryption keys.
 */
export interface PushSubscriptionKeys {
    /** Client P-256 public key, base64url encoded. */
    p256dh: string
    /** Client authentication secret, base64url encoded. */
    auth: string
}

/**
 * Stored Web Push subscription for a user device.
 */
export interface PushSubscriptionData {
    /** Document ID (${userId}-${deviceId}). */
    id: string
    /** User ID. */
    userId: string
    /** Deterministic device ID derived from the push endpoint. */
    deviceId: string
    /** Push service endpoint URL. */
    endpoint: string
    /** Client P-256 public key (encrypted in database). */
    p256dh: string
    /** Client authentication secret (encrypted in database). */
    authSecret: string
    /** Optional browser user agent string. */
    userAgent?: string
    /** Date subscription was created. */
    dateCreated: Date
    /** Date subscription was last updated. */
    dateUpdated?: Date
}

/**
 * Web Push notification payload sent to the service worker.
 */
export interface PushPayload {
    /** Notification title. */
    title: string
    /** Notification body text. */
    body: string
    /** App path opened when the notification is clicked. */
    url?: string
    /** Optional tag to collapse/replace notifications with the same tag. */
    tag?: string
}

/**
 * VAPID key pair used to sign Web Push requests (RFC 8292).
 */
export interface VapidKeys {
    /** Uncompressed P-256 public key (65 bytes), base64url encoded. */
    publicKey: string
    /** Private key scalar d, base64url encoded (encrypted in database). */
    privateKey: string
    /** Date key pair was generated. */
    dateCreated?: Date
}
