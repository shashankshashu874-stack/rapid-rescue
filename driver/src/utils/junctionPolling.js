import { steadyInterval } from './steadyTimer.js';

// Often, so the driver sees a new light at once, also in fast forward
export const JUNCTION_POLL_INTERVAL_MS = 500;

/**
 * Formats a Date into a readable HH:MM:SS timestamp for the last valid junction update.
 */
export function formatJunctionUpdateTime(date = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

/**
 * Normalizes a backend junction status into one of: 'green' | 'red' | 'yellow' | 'unknown'.
 * Never invents or guesses unrecognised signal states.
 */
export function normalizeJunctionSignal(rawStatus) {
  const value = String(rawStatus || '').trim().toLowerCase();
  if (value === 'green') return 'green';
  if (value === 'red') return 'red';
  if (value === 'yellow') return 'yellow';
  return 'unknown';
}

/**
 * Validates that a junction status response has a valid junctions array and,
 * if emergency_id is included, matches the active emergency ID.
 */
function assertValidJunctionPayload(data, expectedEmergencyId) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    throw new Error('Malformed junction status response from backend.');
  }

  if (!Array.isArray(data.junctions)) {
    throw new Error(
      'Malformed junction status response: missing junctions array.'
    );
  }

  if (data.emergency_id !== undefined && data.emergency_id !== null) {
    const responseId = String(data.emergency_id).trim();
    const expectedId = String(expectedEmergencyId).trim();
    if (!responseId || responseId !== expectedId) {
      throw new Error(
        `Emergency ID mismatch in junction status response (expected "${expectedId}", received "${responseId || 'empty'}").`
      );
    }
  }

  for (const item of data.junctions) {
    if (
      !item ||
      typeof item !== 'object' ||
      item.junction_id === undefined ||
      item.junction_id === null ||
      String(item.junction_id).trim() === ''
    ) {
      throw new Error(
        'Malformed junction entry in response: missing junction_id.'
      );
    }
  }

  return data;
}

/**
 * Creates a 3-second polling controller for GET /api/status?emergency_id=...
 *
 * Guarantees:
 * - Calls the centralized getJunctionStatus() function from src/services/api.js.
 * - Prevents overlapping / duplicate in-flight polling requests.
 * - Preserves last valid junction data when a temporary error occurs (calls onError without clearing data).
 * - Rejects malformed responses and emergency ID mismatches.
 * - Immediately stops scheduling and ignores late responses after stop().
 */
export function createJunctionPoller({
  emergencyId,
  fetchJunctionStatusFn,
  canPollFn = () => true,
  isOnlineFn = () =>
    typeof navigator !== 'undefined' ? navigator.onLine !== false : true,
  onLoadingChange,
  onSuccess,
  onError,
  pollIntervalMs = JUNCTION_POLL_INTERVAL_MS,
}) {
  let intervalId = null;
  let isRunning = false;
  let isStopped = false;
  let isRequestInFlight = false;

  async function pollOnce() {
    if (isStopped || !isRunning || isRequestInFlight) {
      return;
    }

    if (typeof canPollFn === 'function' && !canPollFn()) {
      return;
    }

    if (!isOnlineFn()) {
      if (onError) {
        onError(
          'Internet connection unavailable. Unable to poll live junction status.'
        );
      }
      return;
    }

    isRequestInFlight = true;
    if (onLoadingChange) {
      onLoadingChange(true);
    }

    try {
      const rawResponse = await fetchJunctionStatusFn(emergencyId);

      if (isStopped || !isRunning || (canPollFn && !canPollFn())) {
        return;
      }

      const validated = assertValidJunctionPayload(rawResponse, emergencyId);

      if (onSuccess) {
        onSuccess({
          emergencyId: String(emergencyId),
          junctions: validated.junctions,
          speedUp: validated.speed_up || 1,
          updatedAt: formatJunctionUpdateTime(new Date()),
        });
      }
    } catch (error) {
      if (isStopped || !isRunning || (canPollFn && !canPollFn())) {
        return;
      }
      if (onError) {
        onError(
          error?.message ||
            'Unable to retrieve traffic junction status from backend.'
        );
      }
    } finally {
      isRequestInFlight = false;
      if (!isStopped && isRunning && onLoadingChange) {
        onLoadingChange(false);
      }
    }
  }

  function start() {
    if (isRunning || isStopped) {
      return false;
    }
    if (!emergencyId || typeof fetchJunctionStatusFn !== 'function') {
      return false;
    }

    isRunning = true;
    pollOnce();
    intervalId = steadyInterval(() => {
      pollOnce();
    }, pollIntervalMs);

    return true;
  }

  function stop() {
    isStopped = true;
    isRunning = false;

    if (intervalId !== null) {
      intervalId(); // stops the timer
      intervalId = null;
    }

    if (onLoadingChange) {
      onLoadingChange(false);
    }
  }

  return {
    start,
    stop,
    pollOnce,
    isRunning: () => isRunning && !isStopped,
  };
}
