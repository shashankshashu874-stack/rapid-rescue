/**
 * RAPID RESCUE – Real Road Routing Service (OSRM)
 *
 * Uses the public OSRM driving API for college project prototyping & demonstration
 * (not intended for production emergency dispatch).
 * Kept separate from src/services/api.js (FastAPI backend service).
 */

import { isValidCoordinatePair } from '../data/bengaluruHospitals.js';

const OSRM_BASE_URL = 'https://router.project-osrm.org/route/v1/driving';
const ROUTING_TIMEOUT_MS = 12000;

/**
 * Formats an OSRM distance in meters strictly into kilometres (km).
 */
export function formatRouteDistance(distanceMeters) {
  if (
    typeof distanceMeters !== 'number' ||
    !Number.isFinite(distanceMeters) ||
    distanceMeters < 0
  ) {
    return '';
  }
  const distanceKm = distanceMeters / 1000;
  if (distanceKm < 10) {
    return `${distanceKm.toFixed(2)} km`;
  }
  return `${distanceKm.toFixed(1)} km`;
}

/**
 * Formats an OSRM travel duration in seconds into minutes / hours.
 */
export function formatRouteDuration(durationSeconds) {
  if (
    typeof durationSeconds !== 'number' ||
    !Number.isFinite(durationSeconds) ||
    durationSeconds < 0
  ) {
    return '';
  }
  const totalMinutes = Math.max(1, Math.round(durationSeconds / 60));
  if (totalMinutes < 60) {
    return `${totalMinutes} min`;
  }
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return minutes === 0 ? `${hours} hr` : `${hours} hr ${minutes} min`;
}

/**
 * Requests a real driving route from the OSRM public API between origin and destination.
 *
 * OSRM expects coordinates in longitude,latitude order and returns GeoJSON [lon, lat] points.
 * This service converts all returned road coordinates into Leaflet [lat, lon] order.
 *
 * Never draws straight-line fallback geometry and never invents distance or duration.
 */
export async function fetchDrivingRoute({ origin, destination, signal }) {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new Error(
      'No internet connection. Reconnect to calculate a real road route.'
    );
  }

  if (!origin || !isValidCoordinatePair(origin.lat, origin.lon)) {
    throw new Error(
      'Invalid starting coordinates. Click "Use My Location" and try again.'
    );
  }

  if (!destination || !isValidCoordinatePair(destination.lat, destination.lon)) {
    throw new Error('Selected hospital has invalid coordinates.');
  }

  // OSRM coordinate order: longitude,latitude;longitude,latitude
  const coordinatesParam = `${origin.lon},${origin.lat};${destination.lon},${destination.lat}`;
  const url = `${OSRM_BASE_URL}/${coordinatesParam}?overview=full&geometries=geojson&steps=true`;

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), ROUTING_TIMEOUT_MS);

  const handleExternalAbort = () => controller.abort();
  if (signal) {
    if (signal.aborted) {
      clearTimeout(timeoutId);
      throw new DOMException('Request aborted', 'AbortError');
    }
    signal.addEventListener('abort', handleExternalAbort, { once: true });
  }

  try {
    const response = await fetch(url, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
      },
      signal: controller.signal,
    });

    let data;
    try {
      data = await response.json();
    } catch {
      throw new Error('OSRM routing service returned an invalid JSON response.');
    }

    if (!response.ok) {
      if (data && data.code === 'NoRoute') {
        throw new Error(
          'No driving route found between your starting position and this hospital.'
        );
      }
      throw new Error(
        (data && data.message) ||
          `OSRM routing service unavailable (HTTP ${response.status}).`
      );
    }

    if (
      !data ||
      data.code !== 'Ok' ||
      !Array.isArray(data.routes) ||
      data.routes.length === 0
    ) {
      if (data && data.code === 'NoRoute') {
        throw new Error(
          'No driving route found between your starting position and this hospital.'
        );
      }
      throw new Error(
        'No valid driving route was returned by the OSRM routing service.'
      );
    }

    const primaryRoute = data.routes[0];
    const geometry = primaryRoute && primaryRoute.geometry;

    if (
      !geometry ||
      geometry.type !== 'LineString' ||
      !Array.isArray(geometry.coordinates) ||
      geometry.coordinates.length < 2
    ) {
      throw new Error('OSRM routing service returned incomplete road geometry.');
    }

    if (
      typeof primaryRoute.distance !== 'number' ||
      !Number.isFinite(primaryRoute.distance) ||
      typeof primaryRoute.duration !== 'number' ||
      !Number.isFinite(primaryRoute.duration)
    ) {
      throw new Error(
        'OSRM routing service returned invalid distance or travel duration.'
      );
    }

    // Convert OSRM GeoJSON [longitude, latitude] coordinates into Leaflet [latitude, longitude] order
    const routeCoordinates = [];
    for (const coord of geometry.coordinates) {
      if (!Array.isArray(coord) || coord.length < 2) {
        continue;
      }
      const lon = Number(coord[0]);
      const lat = Number(coord[1]);
      if (isValidCoordinatePair(lat, lon)) {
        routeCoordinates.push([lat, lon]);
      }
    }

    if (routeCoordinates.length < 2) {
      throw new Error('OSRM routing service returned unusable road coordinates.');
    }

    // Extract step summaries returned when steps=true
    const legs = Array.isArray(primaryRoute.legs) ? primaryRoute.legs : [];
    const steps = [];
    for (const leg of legs) {
      if (leg && Array.isArray(leg.steps)) {
        for (const step of leg.steps) {
          if (step && typeof step === 'object') {
            steps.push({
              name: typeof step.name === 'string' ? step.name : '',
              distance:
                typeof step.distance === 'number' && Number.isFinite(step.distance)
                  ? step.distance
                  : 0,
              duration:
                typeof step.duration === 'number' && Number.isFinite(step.duration)
                  ? step.duration
                  : 0,
              maneuverType:
                step.maneuver && typeof step.maneuver.type === 'string'
                  ? step.maneuver.type
                  : '',
            });
          }
        }
      }
    }

    return {
      coordinates: routeCoordinates,
      distanceMeters: primaryRoute.distance,
      distanceKm: Number((primaryRoute.distance / 1000).toFixed(2)),
      durationSeconds: primaryRoute.duration,
      formattedDistance: formatRouteDistance(primaryRoute.distance),
      formattedDuration: formatRouteDuration(primaryRoute.duration),
      steps,
    };
  } catch (error) {
    if (signal && signal.aborted) {
      throw error;
    }

    if (error.name === 'AbortError') {
      throw new Error(
        'OSRM routing request timed out. Check your internet connection and try again.'
      );
    }

    if (error instanceof TypeError) {
      throw new Error(
        'OSRM routing service is unreachable. Check your internet connection.'
      );
    }

    throw error;
  } finally {
    clearTimeout(timeoutId);
    if (signal) {
      signal.removeEventListener('abort', handleExternalAbort);
    }
  }
}
