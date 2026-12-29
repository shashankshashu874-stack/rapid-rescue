import { isValidCoordinatePair } from '../data/bengaluruHospitals.js';

const EARTH_RADIUS_METERS = 6371000;

/**
 * Interval between simulated GPS updates and POST /api/location transmissions.
 */
export const SIMULATION_UPDATE_INTERVAL_MS = 3000;

/**
 * Speed of the simulated ambulance. Keep it below 150 km/h, because the backend
 * ignores faster movement as a GPS jump (MAX_SPEED_KMH in config.py).
 */
export const SIMULATION_SPEED_KMH = 50;

/**
 * Computes real geodesic distance in meters between two [lat, lon] coordinates.
 */
export function haversineDistanceMeters(pointA, pointB) {
  const [lat1, lon1] = pointA;
  const [lat2, lon2] = pointB;

  const toRad = (deg) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);

  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);

  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return EARTH_RADIUS_METERS * c;
}

/**
 * Computes compass travel bearing in degrees (0° = North, 90° = East, 180° = South, 270° = West).
 */
export function computeBearingDegrees(fromPoint, toPoint) {
  const [lat1, lon1] = fromPoint;
  const [lat2, lon2] = toPoint;

  if (Math.abs(lat2 - lat1) < 1e-8 && Math.abs(lon2 - lon1) < 1e-8) {
    return 0;
  }

  const toRad = (deg) => (deg * Math.PI) / 180;
  const toDeg = (rad) => (rad * 180) / Math.PI;

  const phi1 = toRad(lat1);
  const phi2 = toRad(lat2);
  const dLambda = toRad(lon2 - lon1);

  const y = Math.sin(dLambda) * Math.cos(phi2);
  const x =
    Math.cos(phi1) * Math.sin(phi2) -
    Math.sin(phi1) * Math.cos(phi2) * Math.cos(dLambda);

  const theta = Math.atan2(y, x);
  return (toDeg(theta) + 360) % 360;
}

/**
 * Precomputes cumulative road distances along an ordered OSRM [lat, lon][] polyline.
 */
export function buildRouteProfile(routeCoordinates) {
  if (!Array.isArray(routeCoordinates) || routeCoordinates.length < 2) {
    throw new Error(
      'A valid OSRM road route with at least 2 points is required for simulation.'
    );
  }

  const cleanCoords = [];
  for (const pt of routeCoordinates) {
    if (
      Array.isArray(pt) &&
      pt.length >= 2 &&
      isValidCoordinatePair(Number(pt[0]), Number(pt[1]))
    ) {
      cleanCoords.push([Number(pt[0]), Number(pt[1])]);
    }
  }

  if (cleanCoords.length < 2) {
    throw new Error(
      'OSRM road route does not contain enough valid coordinate points.'
    );
  }

  const cumulativeMeters = [0];
  let totalDistanceMeters = 0;

  for (let i = 1; i < cleanCoords.length; i += 1) {
    const segDist = haversineDistanceMeters(cleanCoords[i - 1], cleanCoords[i]);
    totalDistanceMeters += segDist;
    cumulativeMeters.push(totalDistanceMeters);
  }

  // Metres driven in one update: speed in m/s x seconds (50 km/h = about 42 m)
  const stepDistanceMeters =
    (SIMULATION_SPEED_KMH / 3.6) * (SIMULATION_UPDATE_INTERVAL_MS / 1000);

  return {
    coordinates: cleanCoords,
    cumulativeMeters,
    totalDistanceMeters,
    stepDistanceMeters,
  };
}

/**
 * Where the ambulance must wait (metres from the start), or null if the road is free.
 * The backend knows it: behind the cars that stand at the next signal.
 */
export function nextStopLine(junctions, traveledMeters) {
  const next = junctions.find((item) => item.line > traveledMeters);
  if (!next || next.stop === null || next.stop === undefined) {
    return null;
  }
  return Math.max(traveledMeters, next.stop);
}

/**
 * Samples an exact position, travel bearing, and remaining distance along the
 * actual OSRM road polyline at a given traveled distance in meters.
 */
export function sampleRouteAtDistance(profile, traveledMeters) {
  const { coordinates, cumulativeMeters, totalDistanceMeters } = profile;
  const clamped = Math.max(0, Math.min(traveledMeters, totalDistanceMeters));

  if (clamped <= 0 || totalDistanceMeters <= 0) {
    const start = coordinates[0];
    const next = coordinates[1] || start;
    return {
      lat: Number(start[0].toFixed(6)),
      lon: Number(start[1].toFixed(6)),
      bearingDeg: Math.round(computeBearingDegrees(start, next)),
      traveledMeters: 0,
      remainingDistanceMeters: totalDistanceMeters,
      isArrived: totalDistanceMeters <= 0,
    };
  }

  if (clamped >= totalDistanceMeters) {
    const end = coordinates[coordinates.length - 1];
    const prev = coordinates[coordinates.length - 2] || end;
    return {
      lat: Number(end[0].toFixed(6)),
      lon: Number(end[1].toFixed(6)),
      bearingDeg: Math.round(computeBearingDegrees(prev, end)),
      traveledMeters: totalDistanceMeters,
      remainingDistanceMeters: 0,
      isArrived: true,
    };
  }

  // Binary search for the segment containing clamped distance
  let low = 0;
  let high = cumulativeMeters.length - 1;
  while (low < high - 1) {
    const mid = (low + high) >> 1;
    if (cumulativeMeters[mid] <= clamped) {
      low = mid;
    } else {
      high = mid;
    }
  }

  const segStartDist = cumulativeMeters[low];
  const segEndDist = cumulativeMeters[high];
  const segLength = segEndDist - segStartDist;
  const ratio = segLength > 0 ? (clamped - segStartDist) / segLength : 0;

  const p1 = coordinates[low];
  const p2 = coordinates[high];
  const lat = p1[0] + (p2[0] - p1[0]) * ratio;
  const lon = p1[1] + (p2[1] - p1[1]) * ratio;

  // Look slightly ahead if p1 and p2 are identical so bearing never flickers to 0
  let bearingTarget = p2;
  if (segLength < 0.5 && high + 1 < coordinates.length) {
    bearingTarget = coordinates[high + 1];
  }

  return {
    lat: Number(lat.toFixed(6)),
    lon: Number(lon.toFixed(6)),
    bearingDeg: Math.round(computeBearingDegrees(p1, bearingTarget)),
    traveledMeters: clamped,
    remainingDistanceMeters: Math.max(0, totalDistanceMeters - clamped),
    isArrived: false,
  };
}

/**
 * Formats remaining road distance cleanly from actual route geometry (no invented ETA).
 */
export function formatRemainingDistance(meters) {
  if (!Number.isFinite(meters) || meters <= 0) {
    return '0 m';
  }
  if (meters < 1000) {
    return `${Math.round(meters)} m`;
  }
  const km = meters / 1000;
  return km >= 100 ? `${km.toFixed(1)} km` : `${km.toFixed(2)} km`;
}
