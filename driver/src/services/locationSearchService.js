import { isValidCoordinatePair } from '../data/bengaluruHospitals.js';

const PHOTON_SEARCH_URL = 'https://photon.komoot.io/api/';
const PHOTON_REVERSE_URL = 'https://photon.komoot.io/reverse';
const NOMINATIM_SEARCH_URL = 'https://nominatim.openstreetmap.org/search';
const NOMINATIM_REVERSE_URL = 'https://nominatim.openstreetmap.org/reverse';

const REQUEST_TIMEOUT_MS = 9500;
const CACHE_TTL_MS = 5 * 60 * 1000;
const MAX_CACHE_ENTRIES = 120;

const memorySearchCache = new Map();
const memoryReverseCache = new Map();
let photonBlockedUntil = 0;
let nominatimBlockedUntil = 0;

/**
 * Determines whether an OpenStreetMap Photon feature represents a hospital or healthcare facility.
 */
function isPhotonHospitalFeature(props) {
  if (!props || typeof props !== 'object') {
    return false;
  }
  const osmKey =
    typeof props.osm_key === 'string' ? props.osm_key.toLowerCase() : '';
  const osmValue =
    typeof props.osm_value === 'string' ? props.osm_value.toLowerCase() : '';

  if (
    osmKey === 'amenity' &&
    (osmValue === 'hospital' || osmValue === 'clinic')
  ) {
    return true;
  }
  if (
    osmKey === 'healthcare' &&
    (osmValue === 'hospital' ||
      osmValue === 'clinic' ||
      osmValue === 'centre' ||
      osmValue === 'emergency')
  ) {
    return true;
  }
  return false;
}

/**
 * Determines whether an OpenStreetMap Nominatim item represents a hospital or healthcare facility.
 */
function isNominatimHospitalItem(item) {
  if (!item || typeof item !== 'object') {
    return false;
  }
  const category =
    typeof item.category === 'string'
      ? item.category.toLowerCase()
      : typeof item.class === 'string'
        ? item.class.toLowerCase()
        : '';
  const type =
    typeof item.type === 'string' ? item.type.toLowerCase() : '';

  if (category === 'amenity' && (type === 'hospital' || type === 'clinic')) {
    return true;
  }
  if (
    category === 'healthcare' &&
    (type === 'hospital' ||
      type === 'clinic' ||
      type === 'centre' ||
      type === 'emergency')
  ) {
    return true;
  }
  return false;
}

/**
 * Formats a complete, human-readable worldwide address from Photon feature properties.
 */
function formatPhotonAddress(props, primaryName) {
  const streetLine = [props.housenumber, props.street]
    .filter((value) => typeof value === 'string' && value.trim().length > 0)
    .map((value) => value.trim())
    .join(' ');

  const parts = [
    streetLine,
    props.district || props.suburb || props.locality,
    props.city || props.town || props.village || props.county,
    props.state,
    props.postcode,
    props.country,
  ]
    .filter((value) => typeof value === 'string' && value.trim().length > 0)
    .map((value) => value.trim());

  const uniqueParts = [];
  const seen = new Set([primaryName.toLowerCase()]);
  for (const part of parts) {
    const key = part.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      uniqueParts.push(part);
    }
  }

  return uniqueParts.slice(0, 6).join(', ');
}

/**
 * Parses OpenStreetMap Photon GeoJSON features into normalized global location items.
 */
function parsePhotonResults(data) {
  const features = Array.isArray(data && data.features) ? data.features : [];
  const seenCoords = new Set();
  const seenNameCoord = new Set();
  const results = [];

  for (const feature of features) {
    if (
      !feature ||
      !feature.geometry ||
      !Array.isArray(feature.geometry.coordinates) ||
      feature.geometry.coordinates.length < 2
    ) {
      continue;
    }

    // GeoJSON coordinates are [lon, lat]
    const lon = Number(feature.geometry.coordinates[0]);
    const lat = Number(feature.geometry.coordinates[1]);
    if (!isValidCoordinatePair(lat, lon)) {
      continue;
    }

    const props = feature.properties || {};
    const streetWithNumber = [props.housenumber, props.street]
      .filter((value) => typeof value === 'string' && value.trim().length > 0)
      .map((value) => value.trim())
      .join(' ');

    const name =
      (typeof props.name === 'string' && props.name.trim()) ||
      streetWithNumber ||
      (typeof props.city === 'string' && props.city.trim()) ||
      (typeof props.town === 'string' && props.town.trim()) ||
      (typeof props.village === 'string' && props.village.trim()) ||
      (typeof props.district === 'string' && props.district.trim()) ||
      (typeof props.state === 'string' && props.state.trim()) ||
      (typeof props.country === 'string' && props.country.trim()) ||
      'Selected Location';

    const coordKey = `${lat.toFixed(4)}|${lon.toFixed(4)}`;
    const nameCoordKey = `${name.toLowerCase()}|${lat.toFixed(3)}|${lon.toFixed(3)}`;
    if (seenCoords.has(coordKey) || seenNameCoord.has(nameCoordKey)) {
      continue;
    }
    seenCoords.add(coordKey);
    seenNameCoord.add(nameCoordKey);

    const isHospital = isPhotonHospitalFeature(props);
    const address = formatPhotonAddress(props, name);

    results.push({
      id: `osm-photon-${props.osm_type || 'n'}-${props.osm_id || coordKey}`,
      name,
      address: address || `${lat.toFixed(5)}, ${lon.toFixed(5)}`,
      lat: Number(lat.toFixed(6)),
      lon: Number(lon.toFixed(6)),
      isDemo: false,
      isHospital,
      source: isHospital ? 'overpass' : 'geocoded',
      sourceType: isHospital ? 'hospital' : 'search',
    });
  }

  return results;
}

/**
 * Formats a complete readable address from a Nominatim item.
 */
function formatNominatimAddress(item, primaryName) {
  const parts =
    typeof item.display_name === 'string'
      ? item.display_name
          .split(',')
          .map((p) => p.trim())
          .filter(Boolean)
      : [];

  if (parts.length === 0) {
    return '';
  }

  const trimmedParts =
    parts.length > 1 && parts[0].toLowerCase() === primaryName.toLowerCase()
      ? parts.slice(1)
      : parts;

  return trimmedParts.slice(0, 6).join(', ');
}

/**
 * Parses OpenStreetMap Nominatim JSON results as the secondary global geocoding provider.
 */
function parseNominatimResults(rawResults) {
  if (!Array.isArray(rawResults)) {
    return [];
  }

  const seenCoords = new Set();
  const results = [];

  for (const item of rawResults) {
    if (!item || typeof item !== 'object') {
      continue;
    }

    const lat = Number(item.lat);
    const lon = Number(item.lon);
    if (!isValidCoordinatePair(lat, lon)) {
      continue;
    }

    const coordKey = `${lat.toFixed(4)}|${lon.toFixed(4)}`;
    if (seenCoords.has(coordKey)) {
      continue;
    }
    seenCoords.add(coordKey);

    const name =
      (typeof item.name === 'string' && item.name.trim()) ||
      (typeof item.display_name === 'string' &&
        item.display_name.split(',')[0].trim()) ||
      'Selected Location';

    const address = formatNominatimAddress(item, name);
    const isHospital = isNominatimHospitalItem(item);

    results.push({
      id: `osm-nom-${item.place_id || coordKey}`,
      name,
      address: address || `${lat.toFixed(5)}, ${lon.toFixed(5)}`,
      lat: Number(lat.toFixed(6)),
      lon: Number(lon.toFixed(6)),
      isDemo: false,
      isHospital,
      source: isHospital ? 'overpass' : 'geocoded',
      sourceType: isHospital ? 'hospital' : 'search',
    });
  }

  return results;
}

function setBoundedCache(cacheMap, key, value) {
  if (cacheMap.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = cacheMap.keys().next().value;
    if (oldestKey !== undefined) {
      cacheMap.delete(oldestKey);
    }
  }
  cacheMap.set(key, value);
}

async function fetchJsonWithTimeout(url, signal, providerName) {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  const forwardAbort = () => controller.abort();
  if (signal) {
    if (signal.aborted) {
      clearTimeout(timeoutId);
      const abortErr = new Error('Geocoding request aborted');
      abortErr.name = 'AbortError';
      throw abortErr;
    }
    signal.addEventListener('abort', forwardAbort, { once: true });
  }

  try {
    const response = await fetch(url, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
      },
      signal: controller.signal,
    });

    if (response.status === 429) {
      const retryHeader = Number(response.headers.get('Retry-After'));
      const retrySec =
        Number.isFinite(retryHeader) && retryHeader > 0
          ? Math.min(retryHeader, 60)
          : 15;
      const blockedUntil = Date.now() + retrySec * 1000;
      if (providerName === 'photon') {
        photonBlockedUntil = blockedUntil;
      } else if (providerName === 'nominatim') {
        nominatimBlockedUntil = blockedUntil;
      }
      const err = new Error(
        `Location search rate-limited (HTTP 429). Please wait ${retrySec}s before searching again.`
      );
      err.status = 429;
      err.retryAfterSeconds = retrySec;
      throw err;
    }

    if (!response.ok) {
      const err = new Error(`Location search failed (HTTP ${response.status}).`);
      err.status = response.status;
      throw err;
    }

    return await response.json();
  } catch (error) {
    if (error.name === 'AbortError') {
      if (signal && signal.aborted) {
        throw error;
      }
      const timeoutErr = new Error('Location search timed out. Please try again.');
      timeoutErr.isTimeout = true;
      throw timeoutErr;
    }
    throw error;
  } finally {
    clearTimeout(timeoutId);
    if (signal) {
      signal.removeEventListener('abort', forwardAbort);
    }
  }
}

/**
 * Unbiased Global OpenStreetMap Location Search.
 *
 * Searches any country, state, city, town, village, street, building, landmark,
 * address, or hospital worldwide with NO city restrictions, NO bounding boxes,
 * and NO Bengaluru geographic bias.
 *
 * Primary provider: OpenStreetMap Photon
 * Secondary provider: OpenStreetMap Nominatim (used automatically if Photon fails,
 * is rate-limited, or returns zero matches)
 *
 * Never returns hardcoded locations or invented coordinates.
 */
export async function searchGlobalLocations(
  rawQuery,
  { signal, prioritizeHospitals = false, limit = 8 } = {}
) {
  const query = typeof rawQuery === 'string' ? rawQuery.trim() : '';
  if (query.length < 2) {
    return [];
  }

  const clampedLimit = Math.min(Math.max(Number(limit) || 8, 1), 15);
  const cacheKey = `${prioritizeHospitals ? 'hosp' : 'any'}|${clampedLimit}|${query.toLowerCase()}`;
  const cached = memorySearchCache.get(cacheKey);
  if (cached && Date.now() - cached.savedAt < CACHE_TTL_MS) {
    return cached.results;
  }

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new Error(
      'No internet connection. Location search requires connectivity.'
    );
  }

  const now = Date.now();
  let photonError = null;
  let photonResults = null;

  // 1. Primary provider: OpenStreetMap Photon (completely global, no bounding box or regional bias)
  if (photonBlockedUntil <= now) {
    const photonParams = new URLSearchParams({
      q: query,
      limit: String(clampedLimit),
      lang: 'en',
    });

    try {
      const photonData = await fetchJsonWithTimeout(
        `${PHOTON_SEARCH_URL}?${photonParams.toString()}`,
        signal,
        'photon'
      );
      photonResults = parsePhotonResults(photonData);

      if (photonResults.length > 0) {
        const ordered =
          prioritizeHospitals && photonResults.length > 1
            ? [...photonResults].sort(
                (a, b) => Number(b.isHospital) - Number(a.isHospital)
              )
            : photonResults;
        setBoundedCache(memorySearchCache, cacheKey, {
          savedAt: Date.now(),
          results: ordered,
        });
        return ordered;
      }
    } catch (error) {
      if (error.name === 'AbortError' && signal && signal.aborted) {
        throw error;
      }
      photonError = error;
    }
  } else {
    const waitSec = Math.max(1, Math.ceil((photonBlockedUntil - now) / 1000));
    photonError = new Error(
      `Primary location search is rate-limited. Please wait ${waitSec}s.`
    );
    photonError.status = 429;
  }

  // 2. Secondary provider: OpenStreetMap Nominatim (global fallback when Photon fails or returns 0 matches)
  if (nominatimBlockedUntil <= Date.now()) {
    const nomParams = new URLSearchParams({
      format: 'jsonv2',
      q: query,
      limit: String(clampedLimit),
      addressdetails: '1',
      'accept-language': 'en',
    });

    try {
      const nomData = await fetchJsonWithTimeout(
        `${NOMINATIM_SEARCH_URL}?${nomParams.toString()}`,
        signal,
        'nominatim'
      );
      const nomResults = parseNominatimResults(nomData);
      const ordered =
        prioritizeHospitals && nomResults.length > 1
          ? [...nomResults].sort(
              (a, b) => Number(b.isHospital) - Number(a.isHospital)
            )
          : nomResults;

      setBoundedCache(memorySearchCache, cacheKey, {
        savedAt: Date.now(),
        results: ordered,
      });
      return ordered;
    } catch (nomError) {
      if (nomError.name === 'AbortError' && signal && signal.aborted) {
        throw nomError;
      }
      // If Photon succeeded with 0 results and Nominatim failed, return empty array cleanly
      if (Array.isArray(photonResults)) {
        return [];
      }
      throw new Error(
        nomError.message ||
          (photonError && photonError.message) ||
          'Unable to reach global location search services. Please try again.'
      );
    }
  }

  if (Array.isArray(photonResults)) {
    return [];
  }

  const remainingSec = Math.max(
    1,
    Math.ceil(
      (Math.min(photonBlockedUntil, nominatimBlockedUntil) - Date.now()) / 1000
    )
  );
  throw new Error(
    `Location search is temporarily rate-limited. Please wait ${remainingSec}s and try again.`
  );
}

/**
 * Reverse-geocodes tapped map coordinates anywhere in the world into a readable name and address.
 * Uses Photon primary and Nominatim secondary; falls back gracefully to coordinates if offline.
 */
export async function reverseGeocodeCoordinates(lat, lon, { signal } = {}) {
  const numLat = Number(Number(lat).toFixed(6));
  const numLon = Number(Number(lon).toFixed(6));

  if (!isValidCoordinatePair(numLat, numLon)) {
    throw new Error('Invalid map coordinates selected.');
  }

  const cacheKey = `${numLat.toFixed(4)}|${numLon.toFixed(4)}`;
  const cached = memoryReverseCache.get(cacheKey);
  if (cached && Date.now() - cached.savedAt < CACHE_TTL_MS) {
    return cached.result;
  }

  const fallbackResult = {
    id: `map-pin-${cacheKey}`,
    name: `Pinned Location (${numLat.toFixed(4)}, ${numLon.toFixed(4)})`,
    address: `${numLat.toFixed(5)}, ${numLon.toFixed(5)}`,
    lat: numLat,
    lon: numLon,
    isDemo: false,
    isHospital: false,
    source: 'map_pin',
    sourceType: 'map_pin',
    reverseGeocoded: false,
  };

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return fallbackResult;
  }

  if (photonBlockedUntil <= Date.now()) {
    const photonParams = new URLSearchParams({
      lat: String(numLat),
      lon: String(numLon),
      lang: 'en',
    });

    try {
      const data = await fetchJsonWithTimeout(
        `${PHOTON_REVERSE_URL}?${photonParams.toString()}`,
        signal,
        'photon'
      );
      const parsed = parsePhotonResults(data);
      if (parsed.length > 0) {
        const first = parsed[0];
        const resolved = {
          ...first,
          id: `map-pin-${cacheKey}`,
          lat: numLat,
          lon: numLon,
          source: first.isHospital ? 'overpass' : 'map_pin',
          sourceType: first.isHospital ? 'hospital' : 'map_pin',
          reverseGeocoded: true,
        };
        setBoundedCache(memoryReverseCache, cacheKey, {
          savedAt: Date.now(),
          result: resolved,
        });
        return resolved;
      }
    } catch (error) {
      if (error.name === 'AbortError' && signal && signal.aborted) {
        throw error;
      }
    }
  }

  if (nominatimBlockedUntil <= Date.now()) {
    try {
      const nomParams = new URLSearchParams({
        format: 'jsonv2',
        lat: String(numLat),
        lon: String(numLon),
        'accept-language': 'en',
      });
      const nomData = await fetchJsonWithTimeout(
        `${NOMINATIM_REVERSE_URL}?${nomParams.toString()}`,
        signal,
        'nominatim'
      );
      if (nomData && typeof nomData === 'object' && !nomData.error) {
        const parsed = parseNominatimResults([nomData]);
        if (parsed.length > 0) {
          const first = parsed[0];
          const resolved = {
            ...first,
            id: `map-pin-${cacheKey}`,
            lat: numLat,
            lon: numLon,
            source: first.isHospital ? 'overpass' : 'map_pin',
            sourceType: first.isHospital ? 'hospital' : 'map_pin',
            reverseGeocoded: true,
          };
          setBoundedCache(memoryReverseCache, cacheKey, {
            savedAt: Date.now(),
            result: resolved,
          });
          return resolved;
        }
      }
    } catch (nomError) {
      if (nomError.name === 'AbortError' && signal && signal.aborted) {
        throw nomError;
      }
    }
  }

  return fallbackResult;
}
