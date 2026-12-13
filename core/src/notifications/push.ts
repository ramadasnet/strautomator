// Strautomator Core: Web Push Notifications (RFC 8030 / RFC 8291 / RFC 8292)

import {PushPayload, PushSubscriptionData, PushSubscriptionKeys, VapidKeys} from "./types"
import {UserData} from "../users/types"
import database from "../database"
import logger from "anyhow"
import * as logHelper from "../loghelper"
import crypto from "crypto"
import dns from "dns/promises"
import https from "https"
import net from "net"
const settings = require("setmeup").settings

const COLLECTION = "push-subscriptions"
const VAPID_STATE_ID = "vapid"
const VAPID_TOKEN_SECONDS = 12 * 3600
const RECORD_SIZE = 4096
const TITLE_MAX_CHARS = 100
const BODY_MAX_CHARS = 180
const DEVICE_ID_REGEX = /^[0-9a-f]{24}$/

/**
 * Truncate and normalize whitespace for notification text.
 * @param text Input text.
 * @param max Maximum character length.
 */
const truncateText = (text: string, max: number): string => {
    const clean = text.replace(/\s+/g, " ").trim()
    return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean
}

/**
 * Derive a deterministic device ID from a push endpoint URL.
 * @param endpoint Push service endpoint URL.
 */
export const getDeviceId = (endpoint: string): string => {
    return crypto.createHash("sha256").update(endpoint).digest("hex").slice(0, 24)
}

/**
 * Create a client validation error with HTTP status 400.
 * @param message Error message.
 */
const badRequestError = (message: string): Error => {
    const err: any = new Error(message)
    err.statusCode = 400
    return err
}

/**
 * Create an error with the specified HTTP status code.
 * @param message Error message.
 * @param statusCode HTTP status code.
 */
const statusError = (message: string, statusCode: number): Error => {
    const err: any = new Error(message)
    err.statusCode = statusCode
    return err
}

/**
 * Reject the request upfront when database writes are disabled, as the writes would be skipped silently.
 */
const assertWritable = (): void => {
    if (settings.database.writeDisabled) {
        throw statusError("Database writes are disabled", 503)
    }
}

// Private, loopback, link-local and reserved ranges that push endpoints can't target (same as recipe webhooks).
// IPv4-mapped IPv6 addresses (::ffff:a.b.c.d) are checked against the IPv4 rules by the block list.
const privateAddresses = new net.BlockList()
for (const [address, prefix] of [
    ["0.0.0.0", 8],
    ["10.0.0.0", 8],
    ["100.64.0.0", 10],
    ["127.0.0.0", 8],
    ["169.254.0.0", 16],
    ["172.16.0.0", 12],
    ["192.168.0.0", 16],
    ["198.18.0.0", 15],
    ["224.0.0.0", 3]
] as [string, number][]) {
    privateAddresses.addSubnet(address, prefix, "ipv4")
}
for (const [address, prefix] of [
    ["::", 127],
    ["64:ff9b::", 96],
    ["fc00::", 7],
    ["fe80::", 10],
    ["ff00::", 8]
] as [string, number][]) {
    privateAddresses.addSubnet(address, prefix, "ipv6")
}
const isPrivateAddress = (address: string): boolean => privateAddresses.check(address, net.isIPv6(address) ? "ipv6" : "ipv4")
const blockedHosts = ["localhost", "metadata", "metadata.google", "metadata.google.internal"]

/**
 * DNS lookup for outbound push requests that rejects hostnames resolving to private addresses.
 * Runs on every new connection, so DNS rebinding after the endpoint was saved is blocked as well.
 */
const publicLookup = (hostname: string, options: any, callback: (err: Error, address: any, family?: number) => void): void => {
    dns.lookup(hostname, {all: true})
        .then((addresses) => {
            if (addresses.length == 0 || addresses.some((a) => isPrivateAddress(a.address))) {
                throw badRequestError("Invalid push endpoint host")
            }
            const family = options?.family == 4 || options?.family == 6 ? options.family : 0
            const matching = family ? addresses.filter((a) => a.family == family) : addresses
            if (matching.length == 0) {
                const err: any = new Error(`No IPv${family} address found for ${hostname}`)
                err.code = "ENOTFOUND"
                throw err
            }
            if (options?.all) {
                callback(null, matching)
            } else {
                callback(null, matching[0].address, matching[0].family)
            }
        })
        .catch((err) => callback(err, null))
}

/**
 * Validate that a push endpoint is a public HTTPS URL.
 * @param endpoint Push service endpoint URL.
 */
export const validatePushEndpoint = (endpoint: string): URL => {
    let parsed: URL
    try {
        parsed = new URL(endpoint)
    } catch {
        throw badRequestError("Invalid push endpoint URL")
    }

    if (parsed.protocol != "https:") {
        throw badRequestError("Push endpoint must use HTTPS")
    }

    // Strip IPv6 brackets and the trailing dot of fully qualified domains.
    const host = parsed.hostname
        .toLowerCase()
        .replace(/^\[|\]$/g, "")
        .replace(/\.$/, "")
    if (!host || blockedHosts.includes(host) || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal")) {
        throw badRequestError("Invalid push endpoint host")
    }
    if (net.isIP(host) > 0 && isPrivateAddress(host)) {
        throw badRequestError("Invalid push endpoint host")
    }

    return parsed
}

/**
 * POST the encrypted payload to a push endpoint and return the HTTP status. Redirects are not followed,
 * and the destination is validated again here, with resolved addresses checked at connect time.
 * @param endpoint Push service endpoint URL.
 * @param headers Request headers.
 * @param body Encrypted request body.
 * @param timeout Request timeout in milliseconds.
 */
const postToEndpoint = (endpoint: string, headers: Record<string, string>, body: Buffer, timeout: number): Promise<number> => {
    const target = validatePushEndpoint(endpoint)

    return new Promise<number>((resolve, reject) => {
        const req = https.request(
            target,
            {
                method: "POST",
                headers: {...headers, "Content-Length": String(body.length)},
                lookup: publicLookup as any,
                signal: AbortSignal.timeout(timeout)
            },
            (res) => {
                res.on("error", () => {})
                res.resume()
                resolve(res.statusCode)
            }
        )
        req.on("error", reject)
        req.end(body)
    })
}

/**
 * Build the VAPID Authorization header value for a push endpoint (RFC 8292).
 * @param endpoint Push service endpoint URL.
 * @param keys VAPID public and private keys.
 * @param subject Contact https URL or mailto: address.
 * @param now Optional current timestamp in milliseconds.
 */
export const vapidAuthorization = (endpoint: string, keys: Pick<VapidKeys, "publicKey" | "privateKey">, subject: string, now = Date.now()): string => {
    const pub = Buffer.from(keys.publicKey, "base64url")
    const privateKey = crypto.createPrivateKey({
        key: {
            kty: "EC",
            crv: "P-256",
            x: pub.subarray(1, 33).toString("base64url"),
            y: pub.subarray(33, 65).toString("base64url"),
            d: keys.privateKey
        },
        format: "jwk"
    })
    const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url")
    const header = encode({typ: "JWT", alg: "ES256"})
    const claims = encode({aud: new URL(endpoint).origin, exp: Math.floor(now / 1000) + VAPID_TOKEN_SECONDS, sub: subject})
    const unsigned = `${header}.${claims}`
    const signature = crypto.sign("sha256", Buffer.from(unsigned), {key: privateKey, dsaEncoding: "ieee-p1363"}).toString("base64url")
    return `vapid t=${unsigned}.${signature}, k=${keys.publicKey}`
}

/**
 * Encrypt a Web Push payload with aes128gcm content encoding (RFC 8291).
 * @param payload Serialized JSON payload string.
 * @param keys Client p256dh public key and auth secret.
 * @param salt Optional 16-byte salt (random by default).
 * @param serverPrivateKey Optional ephemeral server private key (random by default).
 */
export const encryptPushPayload = (payload: string, keys: PushSubscriptionKeys, salt = crypto.randomBytes(16), serverPrivateKey?: Buffer): Buffer => {
    const clientPublic = Buffer.from(keys.p256dh, "base64url")
    const authSecret = Buffer.from(keys.auth, "base64url")

    const ecdh = crypto.createECDH("prime256v1")
    if (serverPrivateKey) {
        ecdh.setPrivateKey(serverPrivateKey)
    }
    const serverPublic = serverPrivateKey ? ecdh.getPublicKey() : ecdh.generateKeys()
    const shared = ecdh.computeSecret(clientPublic)

    const ikm = Buffer.from(crypto.hkdfSync("sha256", shared, authSecret, Buffer.concat([Buffer.from("WebPush: info\0"), clientPublic, serverPublic]), 32))
    const cek = Buffer.from(crypto.hkdfSync("sha256", ikm, salt, Buffer.from("Content-Encoding: aes128gcm\0"), 16))
    const nonce = Buffer.from(crypto.hkdfSync("sha256", ikm, salt, Buffer.from("Content-Encoding: nonce\0"), 12))

    const cipher = crypto.createCipheriv("aes-128-gcm", cek, nonce)
    // 0x02 delimits the final (and only) record with no padding.
    const encrypted = Buffer.concat([cipher.update(Buffer.concat([Buffer.from(payload), Buffer.from([2])])), cipher.final(), cipher.getAuthTag()])

    const header = Buffer.alloc(21)
    salt.copy(header, 0)
    header.writeUInt32BE(RECORD_SIZE, 16)
    header.writeUInt8(serverPublic.length, 20)

    return Buffer.concat([header, serverPublic, encrypted])
}

/**
 * Web Push notifications manager.
 */
export class PushNotifications {
    private constructor() {}
    private static _instance: PushNotifications
    static get Instance() {
        return this._instance || (this._instance = new this())
    }

    private vapidPromise: Promise<VapidKeys> = null

    /**
     * Contact subject for VAPID tokens (https URL or mailto: address).
     */
    private getVapidSubject = (): string => {
        const appUrl = String(settings.app?.url || "")
        if (appUrl.startsWith("https://")) {
            return new URL(appUrl).origin
        }
        const from = String(settings.mailer?.from || "").trim()
        const emailMatch = from.match(/<([^>]+)>/)
        const email = emailMatch ? emailMatch[1] : from
        return `mailto:${email || "info@strautomator.com"}`
    }

    /**
     * Get the shared VAPID key pair from Firestore, generating it on first use.
     */
    getVapidKeys = async (): Promise<VapidKeys> => {
        if (!this.vapidPromise) {
            this.vapidPromise = this.loadOrCreateVapidKeys().catch((ex) => {
                this.vapidPromise = null
                throw ex
            })
        }
        return this.vapidPromise
    }

    /**
     * Load existing VAPID keys from app-state or create them atomically inside a transaction.
     */
    private loadOrCreateVapidKeys = async (): Promise<VapidKeys> => {
        const existing: VapidKeys = await database.appState.get(VAPID_STATE_ID)
        if (existing?.publicKey && existing?.privateKey) {
            return existing
        }

        const keys = await database.runTransaction<VapidKeys>(async (txn) => {
            const current: VapidKeys = await txn.get("app-state", VAPID_STATE_ID)
            if (current?.publicKey && current?.privateKey) {
                return current
            }

            const jwk = crypto.generateKeyPairSync("ec", {namedCurve: "prime256v1"}).privateKey.export({format: "jwk"})
            const publicKey = Buffer.concat([Buffer.from([4]), Buffer.from(jwk.x, "base64url"), Buffer.from(jwk.y, "base64url")]).toString("base64url")
            const created: VapidKeys = {
                publicKey: publicKey,
                privateKey: jwk.d,
                dateCreated: new Date()
            }

            txn.merge("app-state", {id: VAPID_STATE_ID, ...created})
            return created
        })

        logger.info("Notifications.push.getVapidKeys", "Generated Web Push VAPID key pair")
        return keys
    }

    /**
     * Return the base64url VAPID public key for browser push subscriptions.
     */
    getPublicKey = async (): Promise<string> => {
        const keys = await this.getVapidKeys()
        return keys.publicKey
    }

    // SUBSCRIPTIONS
    // --------------------------------------------------------------------------

    /**
     * Get a single push subscription by user and device ID.
     * @param user The user owning the subscription.
     * @param deviceId Deterministic device ID derived from the endpoint.
     */
    getSubscription = async (user: UserData, deviceId: string): Promise<PushSubscriptionData> => {
        if (!deviceId || !DEVICE_ID_REGEX.test(deviceId)) {
            return null
        }
        const id = `${user.id}-${deviceId}`
        const sub: PushSubscriptionData = await database.get(COLLECTION, id)
        if (!sub || sub.userId != user.id) {
            return null
        }
        return sub
    }

    /**
     * Get all push subscriptions for a user.
     * @param user The user to fetch subscriptions for.
     */
    getSubscriptions = async (user: UserData): Promise<PushSubscriptionData[]> => {
        return await database.search(COLLECTION, ["userId", "==", user.id])
    }

    /**
     * Save or update a browser push subscription for a user.
     * @param user The user owning the subscription.
     * @param endpoint Push service endpoint URL.
     * @param keys Browser subscription encryption keys.
     * @param userAgent Optional browser user agent string.
     */
    saveSubscription = async (user: UserData, endpoint: string, keys: PushSubscriptionKeys, userAgent?: string): Promise<PushSubscriptionData> => {
        if (!user?.id) throw new Error("Invalid user")
        if (!endpoint || typeof endpoint != "string") throw badRequestError("Missing push endpoint")
        if (!keys || typeof keys.p256dh != "string" || !keys.p256dh || typeof keys.auth != "string" || !keys.auth) throw badRequestError("Missing push subscription keys")

        validatePushEndpoint(endpoint)

        const p256dhBytes = Buffer.from(keys.p256dh, "base64url")
        const authBytes = Buffer.from(keys.auth, "base64url")
        if (p256dhBytes.length != 65 || p256dhBytes[0] != 4) {
            throw badRequestError("Invalid p256dh key")
        }
        try {
            crypto.ECDH.convertKey(p256dhBytes, "prime256v1")
        } catch {
            throw badRequestError("Invalid p256dh key")
        }
        if (authBytes.length != 16) {
            throw badRequestError("Invalid auth secret")
        }

        // Fail before any write is attempted, as skipped writes would log the plaintext subscription keys.
        assertWritable()

        const deviceId = getDeviceId(endpoint)
        const id = `${user.id}-${deviceId}`
        const now = new Date()
        const data: PushSubscriptionData = {
            id: id,
            userId: user.id,
            deviceId: deviceId,
            endpoint: endpoint,
            p256dh: keys.p256dh,
            authSecret: keys.auth,
            userAgent: userAgent ? userAgent.slice(0, 200) : undefined,
            dateCreated: now,
            dateUpdated: now
        }

        // Write only if the user still exists, so an in-flight request can't recreate a subscription after account deletion.
        await database.runTransaction(async (txn) => {
            const owner = await txn.get("users", user.id)
            if (!owner) {
                throw statusError("User not found", 404)
            }
            const existing: PushSubscriptionData = await txn.get(COLLECTION, id)
            if (existing?.dateCreated) {
                data.dateCreated = existing.dateCreated
            }
            txn.merge(COLLECTION, data)
        })

        await this.pruneSubscriptions(user, id)

        logger.info("Notifications.push.saveSubscription", logHelper.user(user), `Device ${deviceId}`)
        return data
    }

    /**
     * Cap stored subscriptions per user, keeping the specified subscription plus the most recently updated others.
     * Runs on every save (not only new devices) so an interrupted prune is resumed by the next save, and
     * concurrent saves converge, as each one keeps itself and only deletes the oldest of the others.
     * @param user The user owning the subscriptions.
     * @param keepId ID of the subscription that was just saved.
     */
    private pruneSubscriptions = async (user: UserData, keepId: string): Promise<void> => {
        const maxSubs = settings.notifications?.push?.maxSubscriptionsPerUser || 10
        if (maxSubs <= 0) return

        const allSubs = await this.getSubscriptions(user)
        const others = allSubs.filter((s) => s.id != keepId)
        if (others.length < maxSubs) return

        const timestamp = (s: PushSubscriptionData) => new Date(s.dateUpdated || s.dateCreated).getTime() || 0
        others.sort((a, b) => timestamp(b) - timestamp(a) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))

        for (const stale of others.slice(maxSubs - 1)) {
            await database.delete(COLLECTION, stale.id)
            logger.info("Notifications.push.pruneSubscriptions", logHelper.user(user), `Device ${stale.deviceId}`, "Removed over the device limit")
        }
    }

    /**
     * Delete a push subscription for a user by device ID.
     * @param user The user owning the subscription.
     * @param deviceId Deterministic device ID.
     */
    deleteSubscription = async (user: UserData, deviceId: string): Promise<boolean> => {
        if (!deviceId || !DEVICE_ID_REGEX.test(deviceId)) {
            return false
        }
        assertWritable()
        const id = `${user.id}-${deviceId}`
        const deleted = await database.delete(COLLECTION, id)
        if (deleted > 0) {
            logger.info("Notifications.push.deleteSubscription", logHelper.user(user), `Device ${deviceId}`)
        }
        return deleted > 0
    }

    /**
     * Delete all push subscriptions for a user (called on account deletion).
     * @param user The deleted user.
     */
    deleteUserSubscriptions = async (user: UserData): Promise<number> => {
        try {
            const counter = await database.delete(COLLECTION, ["userId", "==", user.id])
            if (counter > 0) {
                logger.info("Notifications.push.deleteUserSubscriptions", logHelper.user(user), `Deleted ${counter} push subscription(s)`)
            }
            return counter
        } catch (ex) {
            logger.error("Notifications.push.deleteUserSubscriptions", logHelper.user(user), ex)
            return 0
        }
    }

    // DELIVERY
    // --------------------------------------------------------------------------

    /**
     * Send a push notification to a single subscription. Returns the push service HTTP status.
     * @param sub Target push subscription.
     * @param payload Notification title, body, url, and optional tag.
     */
    sendToSubscription = async (sub: PushSubscriptionData, payload: PushPayload): Promise<number> => {
        const keys = await this.getVapidKeys()
        const body = JSON.stringify({
            title: truncateText(payload.title || "Strautomator", TITLE_MAX_CHARS),
            body: truncateText(payload.body || "", BODY_MAX_CHARS),
            url: payload.url || "/account/notifications",
            tag: payload.tag
        })
        const encrypted = encryptPushPayload(body, {p256dh: sub.p256dh, auth: sub.authSecret})
        const timeout = settings.notifications?.push?.timeout || 10000
        const ttl = settings.notifications?.push?.ttl ?? 86400

        const headers = {
            Authorization: vapidAuthorization(sub.endpoint, keys, this.getVapidSubject()),
            "Content-Encoding": "aes128gcm",
            "Content-Type": "application/octet-stream",
            TTL: String(ttl),
            Urgency: "normal"
        }

        return await postToEndpoint(sub.endpoint, headers, encrypted, timeout)
    }

    /**
     * Remove a subscription that the push service reported as expired. Returns true if it was removed.
     * @param user The user owning the subscription.
     * @param sub The expired subscription.
     * @param source Logging source.
     */
    private removeExpired = async (user: UserData, sub: PushSubscriptionData, source: string): Promise<boolean> => {
        try {
            const deleted = await database.delete(COLLECTION, sub.id)
            if (deleted > 0) {
                logger.info(source, logHelper.user(user), `Device ${sub.deviceId}`, "Subscription expired, removed")
                return true
            }
        } catch (ex) {
            logger.warn(source, logHelper.user(user), `Device ${sub.deviceId}`, "Subscription expired, failed to remove", ex)
        }
        return false
    }

    /**
     * Send a push notification to all subscribed devices of a user.
     * Automatically removes expired subscriptions (404/410). Never throws.
     * @param user Target user.
     * @param payload Notification payload.
     */
    sendToUser = async (user: UserData, payload: PushPayload): Promise<void> => {
        try {
            const subs = await this.getSubscriptions(user)
            if (!subs || subs.length == 0) return

            const results = await Promise.all(
                subs.map(async (sub) => {
                    try {
                        const status = await this.sendToSubscription(sub, payload)
                        if (status == 404 || status == 410) {
                            await this.removeExpired(user, sub, "Notifications.push.sendToUser")
                            return false
                        }
                        if (status >= 300) {
                            logger.warn("Notifications.push.sendToUser", logHelper.user(user), `Device ${sub.deviceId}`, `Push service returned ${status}`)
                            return false
                        }
                        return true
                    } catch (ex) {
                        logger.warn("Notifications.push.sendToUser", logHelper.user(user), `Device ${sub.deviceId}`, ex)
                        return false
                    }
                })
            )

            const sent = results.filter(Boolean).length
            logger.info("Notifications.push.sendToUser", logHelper.user(user), `Sent push to ${sent}/${subs.length} device(s)`)
        } catch (ex) {
            logger.warn("Notifications.push.sendToUser", logHelper.user(user), ex)
        }
    }

    /**
     * Send a test push notification to a specific device subscription.
     * Throws an error with statusCode 410 if the subscription is missing (for instance, already removed as
     * expired by a background delivery or pruned over the device limit) or expired, so the browser renews it.
     * @param user The user owning the subscription.
     * @param deviceId Deterministic device ID.
     */
    sendTest = async (user: UserData, deviceId: string): Promise<void> => {
        const sub = await this.getSubscription(user, deviceId)
        if (!sub) {
            throw statusError("Push subscription not found", 410)
        }

        const status = await this.sendToSubscription(sub, {
            title: "Strautomator",
            body: "Push notifications are working on this device!",
            url: "/account/notifications",
            tag: "strautomator-test"
        })

        if (status == 404 || status == 410) {
            await this.removeExpired(user, sub, "Notifications.push.sendTest")
            throw statusError("Push subscription expired", 410)
        }

        if (status >= 300) {
            const err: any = new Error(`Push service returned HTTP ${status}`)
            err.statusCode = 502
            throw err
        }

        logger.info("Notifications.push.sendTest", logHelper.user(user), `Device ${deviceId}`, "Test notification sent")
    }
}

// Exports...
export default PushNotifications.Instance
