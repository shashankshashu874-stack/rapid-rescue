import { isValidCoordinatePair } from '../data/bengaluruHospitals.js';

const RECENT_SOURCES_KEY = 'rr_recent_sources_v1';
const RECENT_DESTINATIONS_KEY = 'rr_recent_destinations_v1';
const MAX_RECENT_ITEMS = 6;

function readStorageList(storageKey) {
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return [];
    }
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) {
      return [];
    }
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return [];
    }
    return parsed.filter(
      (item) =>
        item &&
        typeof item === 'object' &&
        typeof item.name === 'string' &&
        item.name.trim().length > 0 &&
        isValidCoordinatePair(Number(item.lat), Number(item.lon))
    );
  } catch {
    return [];
  }
}

function writeStorageList(storageKey, list) {
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return;
    }
    window.localStorage.setItem(storageKey, JSON.stringify(list));
  } catch {
    // Ignore storage quota or private-mode restrictions
  }
}

export function loadRecentSources() {
  return readStorageList(RECENT_SOURCES_KEY);
}

export function loadRecentDestinations() {
  return readStorageList(RECENT_DESTINATIONS_KEY);
}

/**
 * Adds a valid location to the top of a recent list, deduplicating by coordinates or name.
 */
export function recordRecentLocation(list, location, storageKey) {
  if (
    !location ||
    typeof location.name !== 'string' ||
    !location.name.trim() ||
    !isValidCoordinatePair(Number(location.lat), Number(location.lon))
  ) {
    return list;
  }

  const normalized = {
    id:
      location.id ||
      `recent-${Number(location.lat).toFixed(4)}-${Number(location.lon).toFixed(4)}`,
    name: location.name.trim(),
    address: typeof location.address === 'string' ? location.address.trim() : '',
    lat: Number(location.lat),
    lon: Number(location.lon),
    isHospital: Boolean(location.isHospital),
    source: location.source || 'geocoded',
    sourceType: location.sourceType || 'search',
    isDemo: Boolean(location.isDemo),
  };

  const coordKey = `${normalized.lat.toFixed(4)}|${normalized.lon.toFixed(4)}`;
  const filtered = (Array.isArray(list) ? list : []).filter((item) => {
    const itemKey = `${Number(item.lat).toFixed(4)}|${Number(item.lon).toFixed(4)}`;
    return (
      itemKey !== coordKey &&
      item.name.trim().toLowerCase() !== normalized.name.toLowerCase()
    );
  });

  const updated = [normalized, ...filtered].slice(0, MAX_RECENT_ITEMS);
  writeStorageList(storageKey, updated);
  return updated;
}

export function saveRecentSource(list, location) {
  return recordRecentLocation(list, location, RECENT_SOURCES_KEY);
}

export function saveRecentDestination(list, location) {
  return recordRecentLocation(list, location, RECENT_DESTINATIONS_KEY);
}

export function clearRecentSources() {
  writeStorageList(RECENT_SOURCES_KEY, []);
  return [];
}

export function clearRecentDestinations() {
  writeStorageList(RECENT_DESTINATIONS_KEY, []);
  return [];
}
