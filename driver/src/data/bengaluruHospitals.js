/**
 * Global Map Defaults & Optional Bengaluru Demonstration Configuration
 *
 * The application defaults to actual device GPS when available, or a neutral
 * world map view when GPS is unavailable or denied.
 * The Bengaluru demonstration origin and snapshot hospitals are retained
 * strictly for optional DEMO START mode and are never used automatically for
 * real-world locations.
 */

export const WORLD_DEFAULT_CENTER = {
  lat: 20,
  lon: 0,
};

export const WORLD_DEFAULT_ZOOM = 2;

export const DEFAULT_HOSPITAL_SEARCH_RADIUS_METERS = (() => {
  const envRadius =
    typeof import.meta !== 'undefined' && import.meta.env
      ? Number(import.meta.env.VITE_HOSPITAL_SEARCH_RADIUS_METERS)
      : NaN;
  if (Number.isFinite(envRadius) && envRadius >= 1000 && envRadius <= 50000) {
    return Math.round(envRadius);
  }
  return 8000;
})();

export const OVERPASS_SEARCH_RADIUS_METERS = DEFAULT_HOSPITAL_SEARCH_RADIUS_METERS;

export const BENGALURU_CENTER = {
  lat: 12.9716,
  lon: 77.5946,
};

export const BENGALURU_DEFAULT_ZOOM = 13;

/**
 * Validates that latitude and longitude are finite numbers within valid WGS84 bounds.
 */
export function isValidCoordinatePair(lat, lon) {
  return (
    typeof lat === 'number' &&
    typeof lon === 'number' &&
    Number.isFinite(lat) &&
    Number.isFinite(lon) &&
    lat >= -90 &&
    lat <= 90 &&
    lon >= -180 &&
    lon <= 180
  );
}

/**
 * Configurable optional demonstration starting point in Bengaluru.
 * Used ONLY when the driver explicitly activates DEMO START.
 */
function buildConfigurableDemoOrigin() {
  const envLat =
    typeof import.meta !== 'undefined' && import.meta.env
      ? Number(import.meta.env.VITE_DEMO_ORIGIN_LAT)
      : NaN;
  const envLon =
    typeof import.meta !== 'undefined' && import.meta.env
      ? Number(import.meta.env.VITE_DEMO_ORIGIN_LON)
      : NaN;

  const hasValidEnvCoords = isValidCoordinatePair(envLat, envLon);

  // Indiranagar: from here to Old Airport Road there are 5 real traffic signals
  return {
    lat: hasValidEnvCoords ? envLat : 12.978401,
    lon: hasValidEnvCoords ? envLon : 77.640814,
    label: 'Bengaluru Demo Start (Indiranagar)',
    isDemo: true,
  };
}

export const BENGALURU_DEMO_ORIGIN = buildConfigurableDemoOrigin();

/**
 * Optional Bengaluru demonstration hospital snapshot sourced from OpenStreetMap.
 * Used ONLY in explicit DEMO START mode if live Overpass API is temporarily unreachable.
 * Never used automatically for real-world locations.
 */
export const BENGALURU_FALLBACK_HOSPITALS = [
  {
    id: 'demo-manipal-old-airport-road',
    name: 'Manipal Hospital, Old Airport Road',
    lat: 12.95906,
    lon: 77.649482,
    address: 'HAL Old Airport Road, Bengaluru',
    source: 'demo',
  },
  {
    id: 'demo-osm-node-1006462338',
    name: 'Mallige Medical Centre',
    lat: 12.985247,
    lon: 77.580385,
    address: '31/32, Crescent Rd, Nehru Nagar, Gandhi Nagar, Bengaluru, 560001',
    source: 'demo',
  },
  {
    id: 'demo-osm-node-625856709',
    name: 'Manipal Northside Hospital',
    lat: 13.001128,
    lon: 77.563929,
    address:
      '71, 11th Main Road, Opposite Malleshwaram Railway Station, Malleshwaram, Bengaluru',
    source: 'demo',
  },
  {
    id: 'demo-osm-node-1469181813',
    name: 'Seventh Day Adventist Hospital',
    lat: 12.995625,
    lon: 77.611327,
    address: 'Saunders Road, Bengaluru, 560005',
    source: 'demo',
  },
  {
    id: 'demo-osm-node-1440343668',
    name: 'Maiya Multispecialty Hospital',
    lat: 12.942614,
    lon: 77.585453,
    address: '34, 10th Main, 1st Block, Jayanagar, Bengaluru',
    source: 'demo',
  },
  {
    id: 'demo-osm-node-3370028968',
    name: 'Motherhood Hospital, Indiranagar',
    lat: 12.978441,
    lon: 77.637585,
    address: 'No. 324, CMH Road, Indiranagar 1st Stage, Bengaluru',
    source: 'demo',
  },
  {
    id: 'demo-osm-node-1473921774',
    name: 'Shekar Hospital',
    lat: 12.945871,
    lon: 77.567519,
    address: 'No. 81, Bull Temple Road, Near Ramakrishna Ashram, Bengaluru',
    source: 'demo',
  },
  {
    id: 'demo-osm-node-1474511948',
    name: 'Manjunath Hospital',
    lat: 12.94836,
    lon: 77.594062,
    address: '87/2, 8th Cross, Wilson Garden, Bengaluru',
    source: 'demo',
  },
  {
    id: 'demo-osm-node-3394753831',
    name: 'Sree Venkateshwara Speciality Hospital',
    lat: 12.942525,
    lon: 77.60253,
    address: '1, 1st Cross, Gupta Layout, Lakkasandra, Near Dairy Circle, Bengaluru',
    source: 'demo',
  },
];
