import {
  DEFAULT_HOSPITAL_SEARCH_RADIUS_METERS,
  isValidCoordinatePair,
} from '../data/bengaluruHospitals.js';

const OVERPASS_ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
];

const OVERPASS_TIMEOUT_MS = 14000;
const ENDPOINT_SWITCH_DELAY_MS = 650;
const CACHE_TTL_MS = 15 * 60 * 1000;
const EMPTY_CACHE_TTL_MS = 3 * 60 * 1000;
const MAX_CACHED_REGIONS = 25;
const DEFAULT_RATE_LIMIT_COOLDOWN_MS = 45 * 1000;
const SESSION_CACHE_PREFIX = 'rr_overpass_hospitals_v2:';
const SESSION_COOLDOWN_KEY = 'rr_overpass_global_cooldown_v2';

const regionCache = new Map();
const inFlightRequests = new Map();
const endpointCooldownUntil = new Map();
let rateLimitedUntil = 0;

/**
 * Excludes veterinary facilities and non-hospital sub-departments
 * occasionally mistagged under hospital/clinic tags in OpenStreetMap.
 */
const EXCLUDED_NAME_PATTERN =
  /\b(animal|veterinary|vet\s+hospital|vet\s+clinic|pet\s+clinic|blood\s+bank|diagnostic|diagnostics|dental|dentist|orthodont|medical\s+lab|pathology\s+lab|lab\b|pharmacy|chemist|optician|optical)\b/i;

function delay(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal && signal.aborted) {
      const abortErr = new Error('Hospital search aborted');
      abortErr.name = 'AbortError';
      reject(abortErr);
      return;
    }
    const timer = setTimeout(() => {
      if (signal) {
        signal.removeEventListener('abort', onAbort);
      }
      resolve();
    }, ms);
    function onAbort() {
      clearTimeout(timer);
      const abortErr = new Error('Hospital search aborted');
      abortErr.name = 'AbortError';
      reject(abortErr);
    }
    if (signal) {
      signal.addEventListener('abort', onAbort, { once: true });
    }
  });
}

function readSessionNumber(key) {
  try {
    if (typeof sessionStorage === 'undefined') {
      return 0;
    }
    const raw = sessionStorage.getItem(key);
    const parsed = Number(raw);
    return Number.isFinite(parsed) ? parsed : 0;
  } catch {
    return 0;
  }
}

function writeSessionValue(key, value) {
  try {
    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.setItem(key, String(value));
    }
  } catch {
    // Ignore storage quota or privacy-mode restrictions
  }
}

/**
 * Computes approximate great-circle distance in meters between two WGS84 points.
 */
export function computeDistanceMeters(lat1, lon1, lat2, lon2) {
  const toRad = (deg) => (deg * Math.PI) / 180;
  const R = 6371000;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

/**
 * Builds a deterministic coordinate-grid cache key (~1.1 km resolution) + search radius.
 */
export function buildHospitalCacheKey(center, radiusMeters) {
  const latBucket = Number(center.lat).toFixed(2);
  const lonBucket = Number(center.lon).toFixed(2);
  const radiusBucket = Math.round(radiusMeters);
  return `${latBucket}|${lonBucket}|${radiusBucket}`;
}

function readCachedRegion(cacheKey) {
  const now = Date.now();
  const mem = regionCache.get(cacheKey);
  if (mem) {
    const ttl = mem.hospitals.length > 0 ? CACHE_TTL_MS : EMPTY_CACHE_TTL_MS;
    if (now - mem.timestamp < ttl) {
      return mem.hospitals;
    }
    regionCache.delete(cacheKey);
  }

  try {
    if (typeof sessionStorage === 'undefined') {
      return null;
    }
    const raw = sessionStorage.getItem(`${SESSION_CACHE_PREFIX}${cacheKey}`);
    if (!raw) {
      return null;
    }
    const parsed = JSON.parse(raw);
    if (
      parsed &&
      Array.isArray(parsed.hospitals) &&
      typeof parsed.timestamp === 'number'
    ) {
      const ttl =
        parsed.hospitals.length > 0 ? CACHE_TTL_MS : EMPTY_CACHE_TTL_MS;
      if (now - parsed.timestamp < ttl) {
        regionCache.set(cacheKey, {
          timestamp: parsed.timestamp,
          hospitals: parsed.hospitals,
        });
        return parsed.hospitals;
      }
    }
  } catch {
    // Ignore malformed cache
  }

  return null;
}

function saveCachedRegion(cacheKey, hospitals) {
  const entry = { timestamp: Date.now(), hospitals };
  if (regionCache.size >= MAX_CACHED_REGIONS) {
    const oldestKey = regionCache.keys().next().value;
    if (oldestKey !== undefined) {
      regionCache.delete(oldestKey);
    }
  }
  regionCache.set(cacheKey, entry);

  try {
    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.setItem(
        `${SESSION_CACHE_PREFIX}${cacheKey}`,
        JSON.stringify(entry)
      );
    }
  } catch {
    // Ignore storage quota errors
  }
}

/**
 * Clears in-memory coordinate cache (useful for testing).
 */
export function clearHospitalCache() {
  regionCache.clear();
}

/**
 * Returns remaining rate-limit cooldown in whole seconds (0 if ready to retry).
 */
export function getOverpassRetryAfterSeconds() {
  const storedUntil = Math.max(
    rateLimitedUntil,
    readSessionNumber(SESSION_COOLDOWN_KEY)
  );
  const remainingMs = storedUntil - Date.now();
  return remainingMs > 0 ? Math.ceil(remainingMs / 1000) : 0;
}

function setGlobalRateLimitCooldown(cooldownMs) {
  const until = Date.now() + Math.max(10000, cooldownMs);
  rateLimitedUntil = until;
  writeSessionValue(SESSION_COOLDOWN_KEY, until);
  return Math.ceil((until - Date.now()) / 1000);
}

function parseRetryAfterMs(response) {
  const header = response.headers && response.headers.get('Retry-After');
  if (!header) {
    return DEFAULT_RATE_LIMIT_COOLDOWN_MS;
  }
  const seconds = Number(header);
  if (Number.isFinite(seconds) && seconds > 0) {
    return Math.min(Math.max(seconds * 1000, 10000), 3 * 60 * 1000);
  }
  const retryDate = Date.parse(header);
  if (Number.isFinite(retryDate) && retryDate > Date.now()) {
    return Math.min(Math.max(retryDate - Date.now(), 10000), 3 * 60 * 1000);
  }
  return DEFAULT_RATE_LIMIT_COOLDOWN_MS;
}

function createUnavailableError(retryAfterSeconds = 0) {
  const err = new Error('Hospital search temporarily unavailable.');
  if (retryAfterSeconds > 0) {
    err.isRateLimited = true;
    err.retryAfterSeconds = retryAfterSeconds;
  }
  return err;
}

function buildAddressFromTags(tags) {
  if (!tags) {
    return '';
  }

  if (typeof tags['addr:full'] === 'string' && tags['addr:full'].trim()) {
    const full = tags['addr:full'].trim().replace(/,\s*$/, '');
    const extras = [];
    if (
      tags['addr:postcode'] &&
      !full.includes(String(tags['addr:postcode']).trim())
    ) {
      extras.push(String(tags['addr:postcode']).trim());
    }
    return extras.length > 0 ? `${full}, ${extras.join(', ')}` : full;
  }

  const streetLine = [tags['addr:housenumber'], tags['addr:street']]
    .filter((value) => typeof value === 'string' && value.trim().length > 0)
    .map((value) => value.trim())
    .join(' ');

  const parts = [
    streetLine,
    tags['addr:suburb'] || tags['addr:neighbourhood'] || tags['addr:district'],
    tags['addr:city'] || tags['addr:town'] || tags['addr:village'],
    tags['addr:state'],
    tags['addr:postcode'],
    tags['addr:country'],
  ]
    .filter((value) => typeof value === 'string' && value.trim().length > 0)
    .map((value) => value.trim());

  const uniqueParts = [];
  for (const part of parts) {
    if (
      !uniqueParts.some(
        (existing) => existing.toLowerCase() === part.toLowerCase()
      )
    ) {
      uniqueParts.push(part);
    }
  }

  return uniqueParts.join(', ');
}

function normalizeComparisonKey(name) {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function metadataScore(hospital) {
  let score = 0;
  if (hospital.facilityType === 'hospital') score += 4;
  if (hospital.hasEmergency) score += 2;
  if (hospital.address) score += 2;
  if (hospital.phone) score += 1;
  if (hospital.openingHours) score += 1;
  return score;
}

/**
 * Parses and deduplicates Overpass hospital & healthcare facility elements,
 * ranking by proximity to the searched coordinates.
 */
function parseOverpassElements(elements, center) {
  if (!Array.isArray(elements)) {
    throw new Error('Overpass API returned an unexpected response format.');
  }

  const hospitals = [];

  for (const element of elements) {
    if (!element || typeof element !== 'object' || !element.tags) {
      continue;
    }

    const tags = element.tags;
    const rawName = tags['name:en'] || tags.name || tags.official_name;
    if (typeof rawName !== 'string' || !rawName.trim()) {
      continue;
    }

    if (
      tags.amenity === 'veterinary' ||
      tags.healthcare === 'laboratory' ||
      tags.healthcare === 'dentist' ||
      tags.healthcare === 'pharmacy' ||
      tags.healthcare === 'optometrist' ||
      EXCLUDED_NAME_PATTERN.test(rawName)
    ) {
      continue;
    }

    const rawLat =
      typeof element.lat === 'number'
        ? element.lat
        : element.center && typeof element.center.lat === 'number'
          ? element.center.lat
          : NaN;
    const rawLon =
      typeof element.lon === 'number'
        ? element.lon
        : element.center && typeof element.center.lon === 'number'
          ? element.center.lon
          : NaN;

    if (!isValidCoordinatePair(rawLat, rawLon)) {
      continue;
    }

    const lat = Number(rawLat.toFixed(6));
    const lon = Number(rawLon.toFixed(6));
    const displayName = rawName.trim();
    const normalizedKey = normalizeComparisonKey(displayName);

    const isHospitalTag =
      tags.amenity === 'hospital' || tags.healthcare === 'hospital';
    const hasEmergency =
      tags.emergency === 'yes' || tags.healthcare === 'emergency';

    const address = buildAddressFromTags(tags);
    const phone = tags.phone || tags['contact:phone'] || '';
    const openingHours = tags.opening_hours || '';
    const distanceMeters = Math.round(
      computeDistanceMeters(center.lat, center.lon, lat, lon)
    );

    const candidate = {
      id: `osm-${element.type}-${element.id}`,
      name: displayName,
      lat,
      lon,
      address,
      phone: typeof phone === 'string' ? phone.trim() : '',
      openingHours:
        typeof openingHours === 'string' ? openingHours.trim() : '',
      facilityType: isHospitalTag ? 'hospital' : 'clinic',
      hasEmergency,
      distanceMeters,
      isHospital: true,
      source: 'overpass',
    };

    const existingIndex = hospitals.findIndex((existing) => {
      const latDiff = Math.abs(existing.lat - candidate.lat);
      const lonDiff = Math.abs(existing.lon - candidate.lon);
      const sameNameNearby =
        normalizeComparisonKey(existing.name) === normalizedKey &&
        latDiff < 0.002 &&
        lonDiff < 0.002;
      const identicalLocation = latDiff < 0.00025 && lonDiff < 0.00025;
      return sameNameNearby || identicalLocation;
    });

    if (existingIndex !== -1) {
      if (metadataScore(candidate) > metadataScore(hospitals[existingIndex])) {
        hospitals[existingIndex] = candidate;
      }
      continue;
    }

    hospitals.push(candidate);
  }

  // Sort primarily by hospitals ahead of general clinics if very close, and overall nearest first
  hospitals.sort((a, b) => a.distanceMeters - b.distanceMeters);
  return hospitals;
}

/**
 * Fetches real hospitals & emergency healthcare facilities around ANY geographic coordinates
 * worldwide using OpenStreetMap Overpass API.
 *
 * - Searches around the actual selected coordinates with configurable radius.
 * - Supports hospitals and appropriate healthcare tags (`amenity=hospital`, `healthcare=hospital`,
 *   `healthcare=clinic`, `healthcare=emergency`, `amenity=clinic` with `emergency=yes`).
 * - Caches results per geographic coordinate grid cell in memory + sessionStorage.
 * - Retries across multiple Overpass endpoints with timeout and abort-signal support.
 * - Returns `[]` cleanly when zero hospitals exist near the coordinates (never invents data).
 * - Throws `"Hospital search temporarily unavailable."` when Overpass endpoints fail.
 */
export async function fetchNearbyHospitals({
  center,
  radiusMeters = DEFAULT_HOSPITAL_SEARCH_RADIUS_METERS,
  forceRefresh = false,
  signal,
} = {}) {
  if (!center || !isValidCoordinatePair(center.lat, center.lon)) {
    throw new Error('Invalid coordinates for hospital search.');
  }

  const clampedRadius = Math.min(
    Math.max(Number(radiusMeters) || DEFAULT_HOSPITAL_SEARCH_RADIUS_METERS, 1000),
    50000
  );
  const cacheKey = buildHospitalCacheKey(center, clampedRadius);

  if (!forceRefresh) {
    const cached = readCachedRegion(cacheKey);
    if (cached !== null) {
      return cached;
    }
  }

  const remainingCooldownSeconds = getOverpassRetryAfterSeconds();
  if (remainingCooldownSeconds > 0) {
    throw createUnavailableError(remainingCooldownSeconds);
  }

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw createUnavailableError(0);
  }

  if (!forceRefresh && inFlightRequests.has(cacheKey)) {
    return inFlightRequests.get(cacheKey);
  }

  const lat = Number(center.lat.toFixed(5));
  const lon = Number(center.lon.toFixed(5));
  const overpassQuery = `[out:json][timeout:14];
(
  nwr["amenity"="hospital"](around:${clampedRadius},${lat},${lon});
  nwr["healthcare"="hospital"](around:${clampedRadius},${lat},${lon});
  node["healthcare"="emergency"](around:${clampedRadius},${lat},${lon});
  way["healthcare"="emergency"](around:${clampedRadius},${lat},${lon});
  node["healthcare"="clinic"](around:${clampedRadius},${lat},${lon});
  way["healthcare"="clinic"](around:${clampedRadius},${lat},${lon});
  node["amenity"="clinic"]["emergency"="yes"](around:${clampedRadius},${lat},${lon});
  way["amenity"="clinic"]["emergency"="yes"](around:${clampedRadius},${lat},${lon});
);
out center tags 80;`;

  const requestPromise = (async () => {
    let sawRateLimit = false;
    let maxCooldownMs = DEFAULT_RATE_LIMIT_COOLDOWN_MS;
    let attemptedCount = 0;

    try {
      for (let i = 0; i < OVERPASS_ENDPOINTS.length; i += 1) {
        if (signal && signal.aborted) {
          const abortErr = new Error('Hospital search aborted');
          abortErr.name = 'AbortError';
          throw abortErr;
        }

        const endpoint = OVERPASS_ENDPOINTS[i];
        const endpointBlockedUntil = endpointCooldownUntil.get(endpoint) || 0;
        if (endpointBlockedUntil > Date.now()) {
          sawRateLimit = true;
          continue;
        }

        if (attemptedCount > 0) {
          await delay(ENDPOINT_SWITCH_DELAY_MS, signal);
        }
        attemptedCount += 1;

        const controller = new AbortController();
        const timeoutId = setTimeout(
          () => controller.abort(),
          OVERPASS_TIMEOUT_MS
        );
        const forwardAbort = () => controller.abort();
        if (signal) {
          signal.addEventListener('abort', forwardAbort, { once: true });
        }

        try {
          const response = await fetch(endpoint, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
              Accept: 'application/json',
            },
            body: `data=${encodeURIComponent(overpassQuery)}`,
            signal: controller.signal,
          });

          if (response.status === 429) {
            const cooldownMs = parseRetryAfterMs(response);
            endpointCooldownUntil.set(endpoint, Date.now() + cooldownMs);
            sawRateLimit = true;
            maxCooldownMs = Math.max(maxCooldownMs, cooldownMs);
            continue;
          }

          if (!response.ok) {
            continue;
          }

          const data = await response.json();
          const hospitals = parseOverpassElements(data.elements, center);

          // Valid Overpass response (including 0 hospitals) — cache by coordinates and return cleanly
          saveCachedRegion(cacheKey, hospitals);
          return hospitals;
        } catch (error) {
          if (error.name === 'AbortError' && signal && signal.aborted) {
            throw error;
          }
          // Try next Overpass endpoint on timeout or network error
        } finally {
          clearTimeout(timeoutId);
          if (signal) {
            signal.removeEventListener('abort', forwardAbort);
          }
        }
      }

      if (sawRateLimit) {
        const waitSeconds = setGlobalRateLimitCooldown(maxCooldownMs);
        throw createUnavailableError(waitSeconds);
      }

      throw createUnavailableError(0);
    } finally {
      if (inFlightRequests.get(cacheKey) === requestPromise) {
        inFlightRequests.delete(cacheKey);
      }
    }
  })();

  inFlightRequests.set(cacheKey, requestPromise);
  return requestPromise;
}
