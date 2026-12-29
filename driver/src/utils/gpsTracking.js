import { isValidCoordinatePair } from '../data/bengaluruHospitals.js';
import { steadyInterval } from './steadyTimer.js';
import {
  computeBearingDegrees,
  haversineDistanceMeters,
} from './routeSimulation.js';

export const GPS_UPDATE_INTERVAL_MS = 3000;
export const GPS_SIGNAL_LOST_TIMEOUT_MS = 10000;

export const GPS_WATCH_OPTIONS = {
  enableHighAccuracy: true,
  maximumAge: 5000,
  timeout: 10000,
};

/**
 * Returns true ONLY when the selected source represents real device GPS
 * (never true for Bengaluru Demo Start, geocoded places, hospitals, or map pins).
 */
export function isRealGpsSource(origin) {
  return Boolean(
    origin &&
      origin.sourceType === 'gps' &&
      origin.isDemo !== true &&
      isValidCoordinatePair(origin.lat, origin.lon)
  );
}

/**
 * Maps browser GeolocationPositionError codes into clear, actionable driver messages.
 * Never substitutes demonstration coordinates.
 */
export function mapGeolocationError(error, hadPreviousFix = false) {
  if (!error || typeof error !== 'object') {
    return {
      code: 'unknown',
      isFatal: false,
      message: 'Unable to read live GPS coordinates from this device.',
    };
  }

  if (error.code === 1) {
    return {
      code: 'permission_denied',
      isFatal: true,
      message:
        'GPS permission denied. Allow location access in browser settings to enable real-time tracking.',
    };
  }

  if (error.code === 2) {
    return {
      code: hadPreviousFix ? 'signal_lost' : 'unavailable',
      isFatal: false,
      message: hadPreviousFix
        ? 'GPS signal temporarily lost. Holding last known position until GPS signal returns.'
        : 'GPS location is currently unavailable. Check device location services and move to an open area.',
    };
  }

  if (error.code === 3) {
    return {
      code: hadPreviousFix ? 'signal_lost' : 'timeout',
      isFatal: false,
      message: hadPreviousFix
        ? 'GPS signal temporarily lost (request timed out). Waiting for updated satellite fix.'
        : 'GPS location request timed out. Move to an open area to acquire a signal.',
    };
  }

  return {
    code: 'unknown',
    isFatal: false,
    message:
      error.message || 'Unable to read live GPS coordinates from this device.',
  };
}

/**
 * Creates a self-contained real-time GPS tracker powered by navigator.geolocation.watchPosition().
 *
 * Responsibilities:
 * - Continuously tracks real device GPS coordinates via watchPosition().
 * - Sends the latest actual GPS coordinates to POST /api/location every 3 seconds via sendLocationFn().
 * - Prevents overlapping backend location requests.
 * - Detects temporary GPS signal loss and offline connectivity without substituting demo coordinates.
 * - Stops watching, clears all timers, and blocks any subsequent location updates upon stop().
 */
export function createRealGpsTracker({
  emergencyId,
  ambulance,
  initialPosition,
  destinationCoords,
  geolocation = typeof navigator !== 'undefined' ? navigator.geolocation : null,
  isOnlineFn = () =>
    typeof navigator !== 'undefined' ? navigator.onLine !== false : true,
  canSendFn = () => true,
  sendLocationFn,
  onPositionUpdate,
  onStatusChange,
  onErrorChange,
  onSyncErrorChange,
  updateIntervalMs = GPS_UPDATE_INTERVAL_MS,
  signalLostTimeoutMs = GPS_SIGNAL_LOST_TIMEOUT_MS,
}) {
  let watchId = null;
  let sendIntervalId = null;
  let signalMonitorId = null;
  let isRunning = false;
  let isStopped = false;
  let isRequestInFlight = false;
  let hasReceivedWatchFix = false;
  let lastFixAtMs = Date.now();
  let lastBearingDeg = 0;

  let latestCoords =
    initialPosition &&
    isValidCoordinatePair(initialPosition.lat, initialPosition.lon)
      ? {
          lat: Number(Number(initialPosition.lat).toFixed(6)),
          lon: Number(Number(initialPosition.lon).toFixed(6)),
        }
      : null;

  function computeRemainingMeters(coords) {
    if (
      !coords ||
      !Array.isArray(destinationCoords) ||
      destinationCoords.length < 2 ||
      !isValidCoordinatePair(destinationCoords[0], destinationCoords[1])
    ) {
      return null;
    }
    return haversineDistanceMeters(
      [coords.lat, coords.lon],
      [Number(destinationCoords[0]), Number(destinationCoords[1])]
    );
  }

  async function dispatchLatestLocation() {
    if (isStopped || !isRunning || isRequestInFlight || !latestCoords) {
      return;
    }

    if (typeof canSendFn === 'function' && !canSendFn()) {
      return;
    }

    if (!isOnlineFn()) {
      if (onSyncErrorChange) {
        onSyncErrorChange(
          'Internet connection lost. Live location updates will resume when connectivity returns.'
        );
      }
      return;
    }

    const { lat, lon } = latestCoords;
    isRequestInFlight = true;

    try {
      await sendLocationFn({
        emergency_id: emergencyId,
        ambulance,
        lat,
        lon,
      });

      if (!isStopped && isRunning && onSyncErrorChange) {
        onSyncErrorChange('');
      }
    } catch (error) {
      if (!isStopped && isRunning && onSyncErrorChange) {
        onSyncErrorChange(
          error.message || 'Unable to send live GPS location to backend.'
        );
      }
    } finally {
      isRequestInFlight = false;
    }
  }

  function handleWatchSuccess(position) {
    if (isStopped || !isRunning) {
      return;
    }

    const rawLat = position?.coords?.latitude;
    const rawLon = position?.coords?.longitude;
    const lat = Number(Number(rawLat).toFixed(6));
    const lon = Number(Number(rawLon).toFixed(6));

    if (!isValidCoordinatePair(lat, lon)) {
      if (onErrorChange) {
        onErrorChange('Device returned invalid GPS coordinates.');
      }
      return;
    }

    const prevCoords = latestCoords;
    let nextBearing = lastBearingDeg;

    const deviceHeading = position?.coords?.heading;
    if (
      typeof deviceHeading === 'number' &&
      Number.isFinite(deviceHeading) &&
      deviceHeading >= 0 &&
      deviceHeading <= 360
    ) {
      nextBearing = Math.round(deviceHeading);
    } else if (prevCoords) {
      const movedMeters = haversineDistanceMeters(
        [prevCoords.lat, prevCoords.lon],
        [lat, lon]
      );
      if (movedMeters >= 2) {
        nextBearing = Math.round(
          computeBearingDegrees([prevCoords.lat, prevCoords.lon], [lat, lon])
        );
      }
    }

    latestCoords = { lat, lon };
    lastBearingDeg = nextBearing;
    hasReceivedWatchFix = true;
    lastFixAtMs = Date.now();

    if (onErrorChange) {
      onErrorChange('');
    }
    if (onStatusChange) {
      onStatusChange('active');
    }
    if (onPositionUpdate) {
      onPositionUpdate({
        lat,
        lon,
        bearingDeg: nextBearing,
        remainingDistanceMeters: computeRemainingMeters(latestCoords),
        accuracyMeters:
          typeof position?.coords?.accuracy === 'number' &&
          Number.isFinite(position.coords.accuracy)
            ? position.coords.accuracy
            : null,
      });
    }
  }

  function handleWatchError(error) {
    if (isStopped || !isRunning) {
      return;
    }

    const mapped = mapGeolocationError(error, hasReceivedWatchFix);
    if (onErrorChange) {
      onErrorChange(mapped.message);
    }

    if (mapped.isFatal) {
      if (onStatusChange) {
        onStatusChange('error');
      }
      // Permission denied: stop retrying watchPosition and periodic uploads
      stopInternal(false);
      return;
    }

    if (onStatusChange) {
      onStatusChange('signal_lost');
    }
  }

  function stopInternal(resetStatus = true) {
    isStopped = true;
    isRunning = false;

    if (watchId !== null && geolocation && typeof geolocation.clearWatch === 'function') {
      try {
        geolocation.clearWatch(watchId);
      } catch {
        // Ignore browser clearWatch errors during teardown
      }
      watchId = null;
    }

    if (sendIntervalId !== null) {
      sendIntervalId(); // stops the timer
      sendIntervalId = null;
    }

    if (signalMonitorId !== null) {
      clearInterval(signalMonitorId);
      signalMonitorId = null;
    }

    if (resetStatus && onStatusChange) {
      onStatusChange('idle');
    }
  }

  function start() {
    if (isRunning || isStopped) {
      return false;
    }

    if (!geolocation || typeof geolocation.watchPosition !== 'function') {
      if (onErrorChange) {
        onErrorChange('Continuous GPS tracking is not supported in this browser.');
      }
      if (onStatusChange) {
        onStatusChange('error');
      }
      return false;
    }

    isRunning = true;
    lastFixAtMs = Date.now();

    if (onErrorChange) {
      onErrorChange('');
    }
    if (onSyncErrorChange) {
      onSyncErrorChange('');
    }
    if (onStatusChange) {
      onStatusChange('active');
    }

    // Emit initial real GPS coordinates immediately if already acquired during source selection
    if (latestCoords && onPositionUpdate) {
      onPositionUpdate({
        lat: latestCoords.lat,
        lon: latestCoords.lon,
        bearingDeg: lastBearingDeg,
        remainingDistanceMeters: computeRemainingMeters(latestCoords),
        accuracyMeters: null,
      });
    }

    watchId = geolocation.watchPosition(
      handleWatchSuccess,
      handleWatchError,
      GPS_WATCH_OPTIONS
    );

    // Send an immediate update for the confirmed real GPS position, then every 3 seconds
    if (latestCoords) {
      dispatchLatestLocation();
    }

    sendIntervalId = steadyInterval(() => {
      dispatchLatestLocation();
    }, updateIntervalMs);

    // Monitor for temporary GPS signal loss without substituting demo coordinates
    const monitorTickMs = Math.max(1000, Math.min(updateIntervalMs, signalLostTimeoutMs / 2));
    signalMonitorId = setInterval(() => {
      if (isStopped || !isRunning) {
        return;
      }
      const elapsedSinceFix = Date.now() - lastFixAtMs;
      if (elapsedSinceFix >= signalLostTimeoutMs) {
        if (onStatusChange) {
          onStatusChange('signal_lost');
        }
        if (onErrorChange) {
          onErrorChange(
            'GPS signal temporarily lost. Holding last known position until GPS signal returns.'
          );
        }
      }
    }, monitorTickMs);

    return true;
  }

  function handleOnlineChange(online) {
    if (isStopped || !isRunning) {
      return;
    }
    if (!online) {
      if (onSyncErrorChange) {
        onSyncErrorChange(
          'Internet connection lost. Live location updates will resume when connectivity returns.'
        );
      }
    } else if (onSyncErrorChange) {
      onSyncErrorChange('');
      dispatchLatestLocation();
    }
  }

  function stop() {
    stopInternal(true);
  }

  return {
    start,
    stop,
    handleOnlineChange,
    isRunning: () => isRunning && !isStopped,
  };
}
