// Strautomator Core: Maps

import {AddressType, Client, GeocodeRequest, GeocodeResult, ReverseGeocodeRequest} from "@googlemaps/google-maps-services-js"
import {emojiFlag, iso1A2Code} from "@rapideditor/country-coder"
import {Polyline} from "./polyline"
import {MapAddress, MapCity, MapCoordinates, MapProvider} from "./types"
import {axiosRequest} from "../axios"
import {getTimeoutSignal} from "../timeout"
import {AsyncResource} from "node:async_hooks"
import {createHash} from "node:crypto"
import Bottleneck from "bottleneck"
import database from "../database"
import cache from "bitecache"
import logger from "anyhow"
import dayjs from "../dayjs"
import _ from "lodash"
const axiosModule = require("axios")
const axios = axiosModule.default || axiosModule
const settings = require("setmeup").settings

interface GeocodeCache {
    mapCoordinates: MapCoordinates[]
    provider?: MapProvider
    dateCached?: Date
    dateExpiry?: Date
}

/**
 * Google Maps wrapper.
 */
export class Maps {
    private constructor() {}
    private static _instance: Maps
    static get Instance() {
        return this._instance || (this._instance = new this())
    }

    /**
     * Google Maps and geocoding client.
     */
    private googleClient: Client = null

    /**
     * LocationIQ limiter module.
     */
    private lociqLimiter: Bottleneck

    private geocodePromises = new Map<string, Map<AbortSignal | undefined, Promise<MapCoordinates[]>>>()
    private reverseGeocodePromises = new Map<string, Map<AbortSignal | undefined, Promise<MapAddress>>>()

    /**
     * Polyline processor.
     */
    polylines: Polyline = Polyline.Instance

    // INIT
    // --------------------------------------------------------------------------

    /**
     * Init the Google Maps wrapper.
     */
    init = async (): Promise<void> => {
        try {
            if (!settings.maps.api.key) {
                throw new Error("Missing the mandatory maps.api.key setting")
            }

            // LocationIQ is optional.
            if (!settings.locationiq.token) {
                logger.warn("Maps.init", "Missing the LocationIQ token, locationiq provider will not work")
            } else {
                this.lociqLimiter = new Bottleneck({
                    maxConcurrent: settings.locationiq.maxConcurrent,
                    reservoir: settings.locationiq.maxPerMinute,
                    reservoirRefreshAmount: settings.locationiq.maxPerMinute,
                    reservoirRefreshInterval: 1000 * 60,
                    minTime: 500
                })

                // Rate limiter events.
                this.lociqLimiter.on("error", (err) => logger.error("LocationIQ.limiter", err))
                this.lociqLimiter.on("depleted", () => logger.warn("LocationIQ.limiter", "Rate limited"))
            }

            this.googleClient = new Client()

            cache.setup("maps", settings.maps.cacheDuration)
            logger.info("Maps.init", `Default style: ${settings.maps.defaultStyle}`, `Size ${settings.maps.defaultSize}`, `Zoom ${settings.maps.defaultZoom}`)
        } catch (ex) {
            logger.error("Maps.init", ex)
            throw ex
        }
    }

    // GEOCODING
    // --------------------------------------------------------------------------

    /**
     * Share lookups only within the same cancellation scope.
     */
    private coalesceLookup = <T>(pending: Map<string, Map<AbortSignal | undefined, Promise<T>>>, cacheId: string, lookup: () => Promise<T>): Promise<T> => {
        const signal = getTimeoutSignal()
        signal?.throwIfAborted()
        let requests = pending.get(cacheId)
        if (!requests) {
            requests = new Map()
            pending.set(cacheId, requests)
        }

        let promise = requests.get(signal)
        if (!promise) {
            promise = Promise.resolve()
                .then(lookup)
                .finally(() => {
                    requests.delete(signal)
                    if (requests.size == 0) pending.delete(cacheId)
                })
            requests.set(signal, promise)
        }
        return promise
    }

    /**
     * Firestore TTL deletion is asynchronous, so expiry must also be checked on reads.
     */
    private isCacheFresh = (cached: {dateExpiry?: Date}): boolean => !!cached?.dateExpiry && dayjs(cached.dateExpiry).valueOf() > Date.now()

    /**
     * Memory entries must not outlive the persistent result's expiry.
     */
    private cacheLocation = (cacheId: string, cached: {dateExpiry?: Date}): void => {
        const ttl = Math.min(settings.maps.cacheDuration, (dayjs(cached.dateExpiry).valueOf() - Date.now()) / 1000)
        if (ttl > 0) cache.set("maps", cacheId, cached, ttl)
    }

    /**
     * Get a fresh cached result from memory or from the database.
     * @param cacheId The cache ID.
     * @returns Cached result (if any) and whether it came from memory.
     */
    private getCached = async <T extends {dateExpiry?: Date}>(cacheId: string): Promise<{cached: T; fromMemory: boolean}> => {
        const memCached = cache.get<T>("maps", cacheId)
        if (this.isCacheFresh(memCached)) {
            return {cached: memCached, fromMemory: true}
        }

        const dbCached: T = await database.get("maps", cacheId)
        if (this.isCacheFresh(dbCached)) {
            this.cacheLocation(cacheId, dbCached)
            return {cached: dbCached, fromMemory: false}
        }

        return {cached: null, fromMemory: false}
    }

    /**
     * Providers to be used, in order. Without an explicit provider, LocationIQ (if configured) goes first, then Google.
     * @param provider Optional explicit provider.
     */
    private getProviders = (provider?: MapProvider): MapProvider[] => (provider ? [provider] : this.lociqLimiter ? ["locationiq", "google"] : ["google"])

    /**
     * Resolve a lookup using the cache of any of the providers first, and only then
     * their APIs, in order, falling back to the next provider on failures or incomplete results.
     * @param logName Logger method name.
     * @param logDetails Extra details to be logged.
     * @param providers Providers to be used, in order.
     * @param getCacheId Cache ID for the specified provider.
     * @param fetch Fetch the result from the specified provider API, should return null if nothing was found.
     * @param isComplete Whether a result is good enough to stop looking further.
     * @param describe Result description for logging.
     */
    private lookupProviders = async <T extends {provider?: MapProvider; dateCached?: Date; dateExpiry?: Date}>(
        logName: string,
        logDetails: any[],
        providers: MapProvider[],
        getCacheId: (provider: MapProvider) => string,
        fetch: (provider: MapProvider) => Promise<T>,
        isComplete: (result: T) => boolean,
        describe: (result: T) => string
    ): Promise<T> => {
        const cachedProviders: MapProvider[] = []
        let fallback: T = null
        let lastError: Error = null

        // Reuse a cached result from any of the providers before calling their APIs.
        for (const provider of providers) {
            const {cached, fromMemory} = await this.getCached<T>(getCacheId(provider))
            if (!cached) continue

            cached.provider = provider
            if (fromMemory) {
                logger.debug(logName, provider, ...logDetails, describe(cached), "From memory cache")
            } else {
                logger.info(logName, provider, ...logDetails, describe(cached), `From cache: ${dayjs(cached.dateCached).format("lll")}`)
            }
            if (isComplete(cached)) {
                return cached
            }

            cachedProviders.push(provider)
            fallback = fallback || cached
        }

        // Fetch from the providers, in order.
        for (const provider of providers.filter((p) => !cachedProviders.includes(p))) {
            try {
                getTimeoutSignal()?.throwIfAborted()
                const result = await fetch(provider)
                if (!result) {
                    logger.info(logName, provider, ...logDetails, "No results")
                    continue
                }

                const now = dayjs()
                result.provider = provider
                result.dateCached = now.toDate()
                result.dateExpiry = now.add(settings.maps.maxCacheDuration, "seconds").toDate()

                const cacheId = getCacheId(provider)
                await database.set("maps", result, cacheId)
                this.cacheLocation(cacheId, result)

                logger.info(logName, provider, ...logDetails, describe(result))
                if (isComplete(result)) {
                    return result
                }

                fallback = fallback || result
            } catch (ex) {
                if (getTimeoutSignal()?.aborted) {
                    throw ex
                }
                lastError = ex
                logger.warn(logName, provider, ...logDetails, "Failed", ex)
            }
        }

        // A provider failed and nothing usable was found? Raise the failure instead of reporting "no results".
        if (!fallback && lastError) {
            throw lastError
        }

        return fallback
    }

    /**
     * Get the geocode data for the specified address.
     * @param address Address to query the coordinates for.
     * @param region Optional TLD biasing region.
     * @param provider Optional provider, defaults to LocationIQ with Google as fallback.
     */
    getGeocode = async (address: string, region?: string, provider?: MapProvider): Promise<MapCoordinates[]> => {
        const providers = this.getProviders(provider)

        try {
            getTimeoutSignal()?.throwIfAborted()
            if (!address || address.trim() == "") {
                throw new Error("Invalid or missing address")
            }

            // Query parsing already decoded the address; preserve its punctuation.
            address = address.normalize("NFC").trim().replace(/\s+/g, " ")

            // Adapt region to correct ccTLD.
            region = region?.toLowerCase()
            if (region == "gb") {
                region = "uk"
            }

            const addressId = createHash("sha256").update(address.toLowerCase()).digest("hex")
            const getCacheId = (p: MapProvider | string) => `geocode-${p}-${region || "global"}-${addressId}`

            return await this.coalesceLookup(this.geocodePromises, getCacheId(providers.join("-")), async () => {
                const fetch = async (p: MapProvider): Promise<GeocodeCache> => {
                    const results = p == "google" ? await this.getGeocode_Google(address, region) : await this.getGeocode_LocationIQ(address, region)
                    return results?.length > 0 ? {mapCoordinates: results} : null
                }
                const isComplete = (r: GeocodeCache) => r.mapCoordinates?.length > 0
                const describe = (r: GeocodeCache) => `${r.mapCoordinates?.length || 0} result(s)`

                const result = await this.lookupProviders<GeocodeCache>("Maps.getGeocode", [address, region], providers, getCacheId, fetch, isComplete, describe)
                return result?.mapCoordinates || []
            })
        } catch (ex) {
            const dmsCoordinates = this.dmsToCoordinates(address)

            // Location passed as DMS?
            if (dmsCoordinates) {
                logger.info("Maps.getGeocode", providers.join(", "), address, `DMS converted to ${dmsCoordinates.latitude}, ${dmsCoordinates.longitude}`)
                return [dmsCoordinates]
            }

            logger.error("Maps.getGeocode", providers.join(", "), address, region, ex)
            throw ex
        }
    }

    /**
     * Get the geocode data using Google.
     * @param address Address to query the coordinates for.
     * @param region Optional TLD biasing region.
     */
    private getGeocode_Google = async (address: string, region?: string): Promise<MapCoordinates[]> => {
        try {
            const geoRequest: GeocodeRequest = {
                signal: getTimeoutSignal(),
                params: {
                    address: address,
                    key: settings.maps.api.key
                }
            }

            // A region was specified? Append to the request parameters.
            if (region) {
                region = region.toLowerCase()
                geoRequest.params.region = region
            }

            // Get geocode from Google Maps.
            getTimeoutSignal()?.throwIfAborted()
            const res = await this.googleClient.geocode(geoRequest)
            getTimeoutSignal()?.throwIfAborted()
            if (res?.data?.results?.length > 0) {
                return res.data.results.map((r) => {
                    return {
                        address: r.formatted_address,
                        latitude: r.geometry.location.lat,
                        longitude: r.geometry.location.lng,
                        placeId: r.place_id
                    }
                })
            }

            // Error returned by the Maps API?
            if (res.data?.error_message) {
                throw new Error(res.data.error_message)
            }

            // No results?
            return []
        } catch (ex) {
            logger.debug("Maps.getGeocode_Google", address, region, ex)
            throw ex
        }
    }

    /**
     * Get the geocode data using LocationIQ.
     * @param address Address to query the coordinates for.
     * @param region Optional TLD biasing region.
     */
    private getGeocode_LocationIQ = async (address: string, region?: string): Promise<MapCoordinates[]> => {
        try {
            if (region && address.indexOf(region) < address.length / 1.2) {
                address = `${address} ${region}`
            }

            const baseUrl = settings.locationiq.baseUrl
            const token = settings.locationiq.token
            const options: any = {
                method: "GET",
                returnResponse: true,
                url: `${baseUrl}search?zoom=14&format=json&key=${token}&q=${encodeURIComponent(address)}`
            }

            // Fetch geocode result from LocationIQ.
            const res: any = await this.lociqLimiter.schedule(AsyncResource.bind(() => axiosRequest(options)))
            if (res?.data?.length > 0) {
                return res.data.map((a) => {
                    return {
                        address: a.display_name,
                        latitude: parseFloat(a.lat),
                        longitude: parseFloat(a.lon),
                        placeId: a.place_id
                    }
                })
            }

            // No results?
            return []
        } catch (ex) {
            logger.debug("Maps.getGeocode_LocationIQ", address, region, ex)
            throw ex
        }
    }

    /**
     * Get the reverse geocode data for the specified coordinates.
     * @param coordinates Lat / long coordinates to be queried.
     * @param provider Optional provider, defaults to LocationIQ with Google as fallback (also when the city is missing).
     */
    getReverseGeocode = async (coordinates: [number, number], provider?: MapProvider): Promise<MapAddress> => {
        const providers = this.getProviders(provider)

        try {
            getTimeoutSignal()?.throwIfAborted()
            if (!coordinates || coordinates.length != 2) {
                throw new Error("Invalid or missing coordinates")
            }

            const coordinatesId = this.getCoordinatesId(coordinates)
            const getCacheId = (p: MapProvider | string) => `reverse-${p}-${coordinatesId}`

            return await this.coalesceLookup(this.reverseGeocodePromises, getCacheId(providers.join("-")), async () => {
                const fetch = (p: MapProvider): Promise<MapAddress> => (p == "google" ? this.getReverseGeocode_Google(coordinates) : this.getReverseGeocode_LocationIQ(coordinates))
                const isComplete = (a: MapAddress) => !!a.city

                return await this.lookupProviders<MapAddress>("Maps.getReverseGeocode", [coordinates.join(", ")], providers, getCacheId, fetch, isComplete, this.getAddressLog)
            })
        } catch (ex) {
            logger.error("Maps.getReverseGeocode", providers.join(", "), coordinates, ex)
            throw ex
        }
    }

    /**
     * Get the reverse geocode data using Google.
     * @param coordinates Lat / long coordinates to be queried.
     */
    private getReverseGeocode_Google = async (coordinates: [number, number]): Promise<MapAddress> => {
        try {
            const geoRequest: ReverseGeocodeRequest = {
                signal: getTimeoutSignal(),
                params: {
                    latlng: coordinates,
                    key: settings.maps.api.key
                }
            }

            // Fetch geocode result from Google.
            getTimeoutSignal()?.throwIfAborted()
            const res = await this.googleClient.reverseGeocode(geoRequest)
            getTimeoutSignal()?.throwIfAborted()
            if (res?.data?.results?.length > 0) {
                let result: GeocodeResult
                result = res.data.results.find((r) => r?.address_components?.find((c) => c.types.includes(AddressType.locality)))
                if (!result) {
                    result = res.data.results.find((r) => r?.address_components?.find((c) => c.types.includes(AddressType.administrative_area_level_2)))
                }
                const components = result ? result.address_components : null
                if (!components) {
                    logger.warn("Maps.getReverseGeocode_Google", coordinates.join(", "), "Address not found")
                    return null
                }

                // Get relevant address components.
                const neighborhood = components.find((c) => c.types.includes(AddressType.neighborhood || AddressType.sublocality))
                const city = components.find((c) => c.types.includes(AddressType.locality) || c.types.includes(AddressType.administrative_area_level_2))
                const state = components.find((c) => c.types.includes(AddressType.administrative_area_level_1))
                const country = components.find((c) => c.types.includes(AddressType.country))

                // Build the resulting MapAddress.
                const address: MapAddress = {}
                if (neighborhood) address.neighborhood = neighborhood.long_name
                if (city) address.city = city.long_name
                if (state) address.state = state.long_name
                if (country) address.country = country.long_name

                return address
            }

            // Error returned by the Maps API?
            if (res.data && res.data.error_message) {
                throw new Error(res.data.error_message)
            }

            return null
        } catch (ex) {
            logger.debug("Maps.getReverseGeocode_Google", coordinates.join(", "), "Failed", ex)
            throw ex
        }
    }

    /**
     * Get the reverse geocode data using LocationIQ.
     * @param coordinates Lat / long coordinates to be queried.
     */
    private getReverseGeocode_LocationIQ = async (coordinates: [number, number]): Promise<MapAddress> => {
        try {
            const baseUrl = settings.locationiq.baseUrl
            const token = settings.locationiq.token

            const options: any = {
                method: "GET",
                returnResponse: true,
                url: `${baseUrl}reverse?zoom=14&format=json&key=${token}&lat=${coordinates[0]}&lon=${coordinates[1]}`
            }

            // Fetch geocode result from LocationIQ.
            const res: any = await this.lociqLimiter.schedule(AsyncResource.bind(() => axiosRequest(options)))
            if (res?.data?.address) {
                const addressInfo = res.data.address
                const address: MapAddress = {}

                // Append only the available / relevant data.
                if (addressInfo.neighbourhood) address.neighborhood = addressInfo.neighbourhood
                else if (addressInfo.suburb) address.neighborhood = addressInfo.suburb
                if (addressInfo.city) address.city = addressInfo.city
                else if (addressInfo.town) address.city = addressInfo.town
                else if (addressInfo.village) address.city = addressInfo.village
                else if (addressInfo.county) address.city = addressInfo.county
                if (addressInfo.state) address.state = addressInfo.state
                else if (addressInfo.state_district) address.state = addressInfo.state_district
                else if (addressInfo.county) address.state = addressInfo.county
                if (addressInfo.country) address.country = addressInfo.country

                return address
            }

            return null
        } catch (ex) {
            logger.debug("Maps.getReverseGeocode_LocationIQ", coordinates.join(", "), "Failed", ex)
            throw ex
        }
    }

    // CITIES
    // --------------------------------------------------------------------------

    /**
     * Get the city name for the specified coordinates. Resolved cities are cached on dedicated
     * "city-" records for up to cityCacheDuration, but never longer than the source Google result.
     * @param coordinates Coordinates to be queried.
     */
    coordinatesToCity = async (coordinates: [number, number]): Promise<string> => {
        if (!coordinates || coordinates.length < 2) {
            logger.warn("Maps.coordinatesToCity", coordinates, "Invalid or missing coordinates")
            return null
        }

        try {
            const cacheId = `city-${this.getCoordinatesId(coordinates)}`

            // City already cached?
            const {cached, fromMemory} = await this.getCached<MapCity>(cacheId)
            if (cached?.city) {
                if (!fromMemory) {
                    logger.info("Maps.coordinatesToCity", cached.provider, coordinates.join(", "), cached.city, `From cache: ${dayjs(cached.dateCached).format("lll")}`)
                }
                return cached.city
            }

            // Reverse geocode with LocationIQ first, then with Google.
            const address = await this.getReverseGeocode(coordinates)
            if (!address || !address.city) {
                logger.warn("Maps.coordinatesToCity", coordinates, "Failed to get the city")
                return null
            }

            // Google content can't be cached for longer than its source result.
            const now = dayjs()
            let dateExpiry = now.add(settings.maps.cityCacheDuration, "seconds").toDate()
            if (address.provider != "locationiq") {
                const sourceExpiry = address.dateExpiry ? dayjs(address.dateExpiry) : now.add(settings.maps.maxCacheDuration, "seconds")
                dateExpiry = new Date(Math.min(dateExpiry.valueOf(), sourceExpiry.valueOf()))
            }

            const toCache: MapCity = {city: address.city, provider: address.provider, dateCached: now.toDate(), dateExpiry: dateExpiry}
            if (address.country) toCache.country = address.country

            // City already resolved, so a failed cache write should not fail the lookup.
            try {
                await database.set("maps", toCache, cacheId)
                this.cacheLocation(cacheId, toCache)
            } catch (cacheEx) {
                logger.warn("Maps.coordinatesToCity", coordinates, "Failed to cache the city", cacheEx)
            }

            return address.city
        } catch (ex) {
            logger.error("Maps.coordinatesToCity", coordinates, ex)
            throw ex
        }
    }

    /**
     * Parse the supplied object with coordinates and return a new object with the city names.
     * @param sourceObj Object to be processed, with keys as identifiers and values as coordinates.
     */
    coordinatesToCityFromObj = async (sourceObj: {[k: string]: [number, number]}): Promise<{[key: string]: string}> => {
        const result: {[key: string]: string} = {}
        const keys = Object.keys(sourceObj || {})

        if (!sourceObj || keys.length == 0) {
            logger.warn("Maps.coordinatesToCityFromObj", "No source object keys were passed, won't process")
            return null
        }

        // Process coordinates and get the cities in parallel.
        try {
            const getCity = async (key: string): Promise<void> => {
                try {
                    if (sourceObj[key]?.length == 2) {
                        const city = await this.coordinatesToCity(sourceObj[key])
                        if (city) {
                            result[key] = city
                        }
                    }
                } catch (keyEx) {
                    logger.error("Maps.coordinatesToCityFromObj", key, sourceObj[key], keyEx)
                }
            }
            await Promise.allSettled(keys.map(getCity))
        } catch (ex) {
            logger.error("Maps.coordinatesToCityFromObj", ex)
        }

        return result
    }

    // IMAGES
    // --------------------------------------------------------------------------

    /**
     * Download a static PNG image representing a map for the specified coordinates.
     * @param coordinates The coordinates to get an image for.
     */
    getStaticImage = async (coordinates: MapCoordinates, options?: any): Promise<Buffer> => {
        try {
            if (!options) {
                options = {}
            }
            if (!options.style) {
                options.style = settings.maps.defaultStyle
            }
            if (!options.size) {
                options.size = settings.maps.defaultSize
            }
            if (!options.zoom) {
                options.zoom = settings.maps.defaultZoom
            }

            // Build parameters and URL.
            const key = `key=${settings.maps.api.key}`
            const center = `center=${coordinates.latitude},${coordinates.longitude}`
            const size = `size=${options.size}x${options.size}`
            const zoom = `zoom=${options.zoom}`
            const markers = `markers=${options.style}|${coordinates.latitude},${coordinates.longitude}`
            let url = `${settings.maps.api.baseStaticUrl}${key}&${center}&${size}&${zoom}&${markers}`

            // Specified a circle radius? Add a circle to the map.
            if (options.circle) {
                const circle = this.getCircleString(coordinates, options.circle)
                url += `&${circle}`
            } else {
                options.circle = "none"
            }

            // Download static image from Google Maps.
            const res: any = await axios.get(url, {responseType: "arraybuffer"})
            const image = Buffer.from(res.data)

            logger.info("Maps.getStaticImage", Object.values(coordinates).join(", "), `Size ${options.size}`, `Circle ${options.circle}`)
            return image
        } catch (ex) {
            logger.error("Maps.getStaticImage", Object.values(coordinates).join(", "), `Size ${options.size}`, `Circle ${options.circle}`, ex)
        }
    }

    // COUNTRIES
    // --------------------------------------------------------------------------

    /**
     * Get the 2 letter code (uppercased) for the specified country.
     * @param countryName The full country name or coordinates.
     */
    getCountryCode = (value: string | [number, number]): string => {
        if (!value) return ""

        // The library expects longitude first, then latitude.
        if (_.isArray(value)) {
            value = [value[1], value[0]]
        }

        return iso1A2Code(value, {level: "territory"}) || iso1A2Code(value)
    }

    /**
     * Get the emoji country flag for the specified country.
     * @param countryName The full country name or coordinates.
     */
    getCountryFlag = (value: string | [number, number]): string => {
        if (!value) return ""

        // The library expects longitude first, then latitude.
        if (_.isArray(value)) {
            value = [value[1], value[0]]
        }

        return emojiFlag(value, {level: "territory"})
    }

    // HELPERS
    // --------------------------------------------------------------------------

    /**
     * Convert degrees / minutes / seconds to decimal coordinates.
     * @param dms Coordinates in degrees / minutes / seconds format.
     */
    private dmsToCoordinates = (dms: string): MapCoordinates => {
        try {
            if (!dms || dms.length < 14 || dms.length > 40 || (!dms.includes("°") && !dms.includes("'") && !dms.includes('"'))) {
                return null
            }

            let parts = dms.trim().match(/[-]{0,1}[\d.]*[\d]|([NSEW])+/g)
            if (parts.length < 8 || isNaN(parts[0] as any) || isNaN(parts[4] as any)) {
                return null
            }

            // Internal value convertor.
            const convert = (d: number, m: number, s: number, c: string): number => {
                let result = parseFloat((d + m / 60 + s / 3600).toFixed(5))
                c = c.toUpperCase()
                return c == "S" || c == "W" ? -result : result
            }

            // Make sure lat and long are within the valid range.
            const lat = convert(parseInt(parts[0]), parseInt(parts[1]), parseInt(parts[2]), parts[3])
            const long = convert(parseInt(parts[4]), parseInt(parts[5]), parseInt(parts[6]), parts[7])
            if (lat > 90 || lat < -90 || long > 180 || long < -180) {
                return null
            }

            return {
                address: `Coordinates ${lat}, ${long}`,
                latitude: lat,
                longitude: long
            }
        } catch (ex) {
            logger.error("Maps.dmsToCoordinates", dms, ex)
            return null
        }
    }

    /**
     * Return the log string for the supplied address.
     * @param address The address data.
     */
    private getAddressLog = (address: MapAddress): string => {
        const result: string[] = []

        if (address.neighborhood) result.push(address.neighborhood)
        if (address.city) result.push(address.city)
        if (address.country) result.push(address.country)

        return result.join(", ")
    }

    /**
     * Coordinates rounded to a precision of around 1km, used on cache IDs.
     * @param coordinates The coordinates.
     */
    private getCoordinatesId = (coordinates: [number, number]): string => {
        const rounder = (c: number) => (Math.round(c * 100) / 100).toFixed(settings.maps.cachePrecision)
        return coordinates.map(rounder).join(",")
    }

    /**
     * Return a path string representing a circle to be draw on a static map image.
     * @param coordinates The center coordinates.
     * @param radius The circle radius.
     */
    private getCircleString = (coordinates: MapCoordinates, radius: number): string => {
        const detail = 8
        const r = 6371
        const pi = Math.PI
        let latAux = (coordinates.latitude * pi) / 180
        let longAux = (coordinates.longitude * pi) / 180
        let d = radius / 1000 / r

        let result = `path=color:${settings.maps.circleColor}EE|fillcolor:${settings.maps.circleColor}55|weight:1`

        for (let i = 0; i <= 360; i += detail) {
            var brng = (i * pi) / 180

            var pLat = Math.asin(Math.sin(latAux) * Math.cos(d) + Math.cos(latAux) * Math.sin(d) * Math.cos(brng))
            var pLng = ((longAux + Math.atan2(Math.sin(brng) * Math.sin(d) * Math.cos(latAux), Math.cos(d) - Math.sin(latAux) * Math.sin(pLat))) * 180) / pi
            pLat = (pLat * 180) / pi

            result += "|" + pLat + "," + pLng
        }

        return result
    }
}

// Exports...
export default Maps.Instance
