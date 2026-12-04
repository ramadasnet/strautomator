// Strautomator Core: Maps types

/**
 * Supported geocoding providers.
 */
export type MapProvider = "google" | "locationiq"

/**
 * Cached city name for a set of coordinates.
 */
export interface MapCity {
    /** City name. */
    city: string
    /** Country name. */
    country?: string
    /** Geocoding provider that resolved the city. */
    provider: MapProvider
    /** Timestamp when the city was cached. */
    dateCached: Date
    /** Expiry date (used as TTL in Firestore). */
    dateExpiry: Date
}

/**
 * Detailed address with neighborhood, city, state and country.
 */
export interface MapAddress {
    /** Neighborhood. */
    neighborhood?: string
    /** City name. */
    city?: string
    /** State name. */
    state?: string
    /** Country name. */
    country?: string
    /** Geocoding provider that resolved this address. */
    provider?: MapProvider
    /** Timestamp when that address was last resolved. */
    dateCached?: Date
    /** Expiry date (used as TTL in Firestore). */
    dateExpiry?: Date
}

/**
 * Latitude and longitude for a specific address.
 */
export interface MapCoordinates {
    /** Full address details. */
    address?: string
    /** Latitude as number */
    latitude: number
    /** Longitude as number. */
    longitude: number
    /** Place ID on the geocoding provider. */
    placeId?: string
    /** Timestamp when these coordinates were last resolved. */
    dateCached?: Date
    /** Expiry date (used as TTL in Firestore). */
    dateExpiry?: Date
}
