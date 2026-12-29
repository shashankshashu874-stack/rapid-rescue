/**
 * RAPID RESCUE – Centralized API Service
 *
 * All HTTP communication with Person 2's FastAPI backend lives in this file.
 * MOCK_MODE = false uses the real backend. MOCK_MODE = true uses fake replies.
 */

export const MOCK_MODE = false;

// Empty = same address as this page. Vite sends every /api request on to
// FastAPI (see "proxy" in vite.config.ts), so it also works from a phone.
export const API_BASE_URL = '';

/**
 * Endpoint paths, the same as in the backend's main.py.
 */
export const API_ENDPOINTS = {
  sos: '/api/sos',
  location: '/api/location',
  status: '/api/status',
  complete: '/api/complete',
};

/**
 * Accepted `status` values for POST /api/location responses.
 * Update this list if Person 2's FastAPI backend uses a different success status word.
 */
export const LOCATION_SUCCESS_STATUSES = new Set([
  'ok',
  'updated',
  'received',
  'success',
  'recorded',
]);

/**
 * Explicitly approved `message` confirmations for POST /api/location responses.
 * Update this list if Person 2's FastAPI backend returns a different success message.
 */
export const LOCATION_SUCCESS_MESSAGES = new Set([
  'location updated',
  'location updated successfully',
  'location received',
  'location received successfully',
  'location recorded',
  'location recorded successfully',
  'coordinates updated',
  'coordinates updated successfully',
]);

const REQUEST_TIMEOUT_MS = 10000;

/**
 * The backend and this page use different names for the same things.
 * These two functions translate the backend replies into the page's names.
 */

// Backend: { id: "E001" }  ->  page: { emergency_id: "E001" }
function renameId(data) {
  return { ...data, emergency_id: data.id };
}

// Backend junction  ->  what the driver page shows
function toDriverJunction(item) {
  return {
    junction_id: item.junction,
    status: item.light ?? 'unknown', // the real light of the road of this ambulance
    held: item.status === 'accepted' && item.light === 'green', // held for this ambulance
    distance: item.distance, // metres to the junction
    eta: item.eta, // seconds until arrival
    stop: item.stop, // where to wait behind the cars (metres), or null
    line: item.line, // stop line, in metres from the start of the route
  };
}

/**
 * Tracks mock junction progression so traffic lights change realistically
 * as the ambulance approaches each junction during demonstrations.
 */
let mockPollCounter = 0;

const MOCK_JUNCTION_PHASES = [
  [
    { junction_id: 'J1', status: 'yellow' },
    { junction_id: 'J2', status: 'red' },
    { junction_id: 'J3', status: 'red' },
  ],
  [
    { junction_id: 'J1', status: 'green' },
    { junction_id: 'J2', status: 'red' },
    { junction_id: 'J3', status: 'red' },
  ],
  [
    { junction_id: 'J1', status: 'green' },
    { junction_id: 'J2', status: 'yellow' },
    { junction_id: 'J3', status: 'red' },
  ],
  [
    { junction_id: 'J1', status: 'green' },
    { junction_id: 'J2', status: 'green' },
    { junction_id: 'J3', status: 'yellow' },
  ],
  [
    { junction_id: 'J1', status: 'green' },
    { junction_id: 'J2', status: 'green' },
    { junction_id: 'J3', status: 'green' },
  ],
];

/**
 * Helper to simulate realistic network delay in MOCK_MODE.
 */
function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Ensures the browser has active network connectivity before sending requests.
 */
function assertOnline() {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new Error(
      'Internet connection is unavailable. Please reconnect to the network and try again.'
    );
  }
}

/**
 * Wrapper around fetch() with timeout, network error handling, and JSON parsing.
 */
async function fetchJson(endpoint, options = {}) {
  assertOnline();

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const hasBody = options.body !== undefined && options.body !== null;
    const headers = {
      ...(hasBody ? { 'Content-Type': 'application/json' } : {}),
      ...(options.headers || {}),
    };

    const fetchOptions = {
      ...options,
      signal: controller.signal,
      ...(Object.keys(headers).length > 0 ? { headers } : {}),
    };

    const response = await fetch(`${API_BASE_URL}${endpoint}`, fetchOptions);

    let data;
    try {
      data = await response.json();
    } catch {
      if (response.status >= 500) {
        throw new Error('Backend is not reachable. Check that FastAPI is running on port 8000.');
      }
      throw new Error('Received an invalid response format from the backend server.');
    }

    if (!response.ok) {
      if (response.status === 409) {
        throw new Error(
          `${data?.detail}. Close the old trip on the admin page (Close trip), then send the SOS again.`
        );
      }
      const serverDetail =
        (data && (data.detail || data.message || data.error)) ||
        `Server responded with status ${response.status}.`;
      throw new Error(serverDetail);
    }

    if (!data || typeof data !== 'object') {
      throw new Error('Received an empty or malformed response from the backend server.');
    }

    return data;
  } catch (error) {
    if (error.name === 'AbortError') {
      throw new Error(
        'Request timed out while contacting the backend server. Please try again.'
      );
    }

    if (error instanceof TypeError) {
      throw new Error(
        'Cannot reach the server. Check that npm run dev and FastAPI are both running.'
      );
    }

    throw error;
  } finally {
    clearTimeout(timeoutId);
  }
}

/**
 * Validates that an SOS response contains a non-empty emergency_id.
 */
function validateSOSResponse(data) {
  if (!data || typeof data !== 'object') {
    throw new Error('Invalid SOS response from backend: expected a JSON object.');
  }

  const rawId = data.emergency_id;
  const isValidId =
    (typeof rawId === 'string' && rawId.trim().length > 0) ||
    (typeof rawId === 'number' && Number.isFinite(rawId));

  if (!isValidId) {
    throw new Error(
      'Invalid SOS response from backend: missing a valid emergency_id.'
    );
  }

  return {
    ...data,
    emergency_id: String(rawId).trim(),
  };
}

/**
 * Validates that a junction status response contains a valid junctions array.
 * If the backend includes `emergency_id`, verifies it matches the requested active emergency ID.
 * Responses that legitimately omit `emergency_id` are accepted.
 */
function validateJunctionResponse(data, expectedEmergencyId) {
  if (
    !data ||
    typeof data !== 'object' ||
    Array.isArray(data) ||
    !Array.isArray(data.junctions)
  ) {
    throw new Error(
      'Invalid junction status response from backend: expected a valid junctions array.'
    );
  }

  if (data.error) {
    throw new Error(
      typeof data.error === 'string'
        ? data.error
        : 'Backend reported an error while fetching junction status.'
    );
  }

  const hasProvidedEmergencyId =
    data.emergency_id !== undefined && data.emergency_id !== null;
  let normalizedResponseId;

  if (hasProvidedEmergencyId) {
    const rawResponseId = data.emergency_id;
    const isValidResponseId =
      (typeof rawResponseId === 'string' && rawResponseId.trim().length > 0) ||
      (typeof rawResponseId === 'number' && Number.isFinite(rawResponseId));

    if (!isValidResponseId) {
      throw new Error(
        'Invalid junction status response from backend: emergency_id must be a valid non-empty value when provided.'
      );
    }

    normalizedResponseId = String(rawResponseId).trim();

    if (expectedEmergencyId !== undefined && expectedEmergencyId !== null) {
      const normalizedExpectedId = String(expectedEmergencyId).trim();
      if (normalizedResponseId !== normalizedExpectedId) {
        throw new Error(
          `Junction status response emergency_id ("${normalizedResponseId}") does not match active emergency ("${normalizedExpectedId}").`
        );
      }
    }
  }

  const normalizedJunctions = data.junctions.map((item) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      throw new Error(
        'Invalid junction status response from backend: each junction entry must be an object.'
      );
    }

    const rawJunctionId = item.junction_id;
    const hasValidId =
      (typeof rawJunctionId === 'string' && rawJunctionId.trim().length > 0) ||
      (typeof rawJunctionId === 'number' && Number.isFinite(rawJunctionId));

    if (!hasValidId) {
      throw new Error(
        'Invalid junction status response from backend: a junction is missing junction_id.'
      );
    }

    if (
      item.status !== undefined &&
      item.status !== null &&
      typeof item.status !== 'string'
    ) {
      throw new Error(
        'Invalid junction status response from backend: junction status must be text.'
      );
    }

    return {
      ...item,
      junction_id: String(rawJunctionId).trim(),
      status: typeof item.status === 'string' ? item.status : 'unknown',
    };
  });

  return {
    ...data,
    ...(hasProvidedEmergencyId ? { emergency_id: normalizedResponseId } : {}),
    junctions: normalizedJunctions,
  };
}

const APPROVED_COMPLETION_MESSAGES = new Set([
  'trip completed successfully',
  'trip completed',
  'emergency completed successfully',
  'emergency completed',
]);

/**
 * Validates that a trip completion response confirms actual completion.
 * Accepts only status === "completed" OR an explicitly approved confirmation message
 * when no non-completed status is present. Rejects active, failed, pending, or arbitrary payloads.
 * If the backend includes `emergency_id`, verifies it matches the emergency being completed.
 */
function validateCompleteResponse(data, expectedEmergencyId) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    throw new Error(
      'Invalid trip completion response from backend: expected a JSON object.'
    );
  }

  const hasProvidedEmergencyId =
    data.emergency_id !== undefined && data.emergency_id !== null;
  let normalizedResponseId;

  if (hasProvidedEmergencyId) {
    const rawResponseId = data.emergency_id;
    const isValidResponseId =
      (typeof rawResponseId === 'string' && rawResponseId.trim().length > 0) ||
      (typeof rawResponseId === 'number' && Number.isFinite(rawResponseId));

    if (!isValidResponseId) {
      throw new Error(
        'Invalid trip completion response from backend: emergency_id must be a valid non-empty value when provided.'
      );
    }

    normalizedResponseId = String(rawResponseId).trim();

    if (expectedEmergencyId !== undefined && expectedEmergencyId !== null) {
      const normalizedExpectedId = String(expectedEmergencyId).trim();
      if (normalizedResponseId !== normalizedExpectedId) {
        throw new Error(
          `Trip completion response emergency_id ("${normalizedResponseId}") does not match active emergency ("${normalizedExpectedId}").`
        );
      }
    }
  }

  const hasStatusField = data.status !== undefined && data.status !== null;
  const normalizedStatus =
    typeof data.status === 'string' ? data.status.trim().toLowerCase() : '';

  if (hasStatusField && normalizedStatus !== 'completed') {
    throw new Error(
      `Trip completion was not confirmed by backend (received status: "${String(data.status)}").`
    );
  }

  const normalizedMessage =
    typeof data.message === 'string'
      ? data.message.trim().toLowerCase().replace(/[.!]+$/, '')
      : '';

  const isStatusCompleted = normalizedStatus === 'completed';
  const isApprovedMessage = APPROVED_COMPLETION_MESSAGES.has(normalizedMessage);

  if (!isStatusCompleted && !isApprovedMessage) {
    throw new Error(
      'Invalid trip completion response from backend: expected status "completed" or an approved completion confirmation message.'
    );
  }

  return {
    ...data,
    ...(hasProvidedEmergencyId ? { emergency_id: normalizedResponseId } : {}),
  };
}

/**
 * FIXED API CONTRACT: POST /api/sos
 *
 * Payload format (do not modify):
 * {
 *   "ambulance": "AMB-01",
 *   "driver": "Driver Name",
 *   "risk": "critical",
 *   "stage": "to_hospital",
 *   "lat": 12.97,
 *   "lon": 77.64,
 *   "destination": [12.959, 77.649],
 *   "route": [[12.97, 77.64], [12.969, 77.641], ...]
 * }
 */
export async function sendSOS(emergencyPayload) {
  assertOnline();

  const normalizedPayload = {
    ambulance: String(emergencyPayload.ambulance).trim(),
    driver: String(emergencyPayload.driver).trim(),
    risk: String(emergencyPayload.risk).trim().toLowerCase(),
    stage: String(emergencyPayload.stage).trim(),
    lat: Number(emergencyPayload.lat),
    lon: Number(emergencyPayload.lon),
    destination: [
      Number(emergencyPayload.destination[0]),
      Number(emergencyPayload.destination[1]),
    ],
    // The road route, so the backend can find the real signals on it
    route: emergencyPayload.route,
  };

  if (MOCK_MODE) {
    await delay(550);
    assertOnline();
    mockPollCounter = 0;

    return validateSOSResponse({
      message: 'Emergency Received!',
      emergency_id: 'E001',
      status: 'active',
    });
  }

  const data = await fetchJson(API_ENDPOINTS.sos, {
    method: 'POST',
    body: JSON.stringify(normalizedPayload),
  });

  return validateSOSResponse(renameId(data));
}

/**
 * Validates a location update response from the backend.
 * Accepts only:
 * - recognised successful status values (LOCATION_SUCCESS_STATUSES)
 * - ok: true
 * - success: true
 * - explicitly approved success messages (LOCATION_SUCCESS_MESSAGES)
 * If the backend includes `emergency_id`, verifies it matches the active emergency ID.
 * Responses that legitimately omit `emergency_id` are accepted.
 * Rejects failed statuses, error messages, empty/malformed payloads, and arbitrary messages.
 */
function validateLocationResponse(data, expectedEmergencyId) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    throw new Error(
      'Invalid location update response from backend: expected a JSON object.'
    );
  }

  if (data.error || data.ok === false || data.success === false) {
    const detail =
      (typeof data.error === 'string' && data.error) ||
      (typeof data.message === 'string' && data.message) ||
      'Backend reported a location update failure.';
    throw new Error(detail);
  }

  const hasProvidedEmergencyId =
    data.emergency_id !== undefined && data.emergency_id !== null;
  let normalizedResponseId;

  if (hasProvidedEmergencyId) {
    const rawResponseId = data.emergency_id;
    const isValidResponseId =
      (typeof rawResponseId === 'string' && rawResponseId.trim().length > 0) ||
      (typeof rawResponseId === 'number' && Number.isFinite(rawResponseId));

    if (!isValidResponseId) {
      throw new Error(
        'Invalid location update response from backend: emergency_id must be a valid non-empty value when provided.'
      );
    }

    normalizedResponseId = String(rawResponseId).trim();

    if (expectedEmergencyId !== undefined && expectedEmergencyId !== null) {
      const normalizedExpectedId = String(expectedEmergencyId).trim();
      if (normalizedResponseId !== normalizedExpectedId) {
        throw new Error(
          `Location update response emergency_id ("${normalizedResponseId}") does not match active emergency ("${normalizedExpectedId}").`
        );
      }
    }
  }

  const hasStatus = data.status !== undefined && data.status !== null;
  if (hasStatus) {
    if (typeof data.status !== 'string' || !data.status.trim()) {
      throw new Error(
        'Invalid location update response from backend: status must be a non-empty string.'
      );
    }
    const normalizedStatus = data.status.trim().toLowerCase();
    if (!LOCATION_SUCCESS_STATUSES.has(normalizedStatus)) {
      throw new Error(
        `Location update was not accepted by backend (status: "${data.status}").`
      );
    }
  }

  if (
    (data.lat !== undefined && !Number.isFinite(Number(data.lat))) ||
    (data.lon !== undefined && !Number.isFinite(Number(data.lon)))
  ) {
    throw new Error(
      'Invalid location update response from backend: returned coordinates are not valid numbers.'
    );
  }

  const normalizedMessage =
    typeof data.message === 'string'
      ? data.message.trim().toLowerCase().replace(/[.!]+$/, '')
      : '';

  const hasApprovedMessage = LOCATION_SUCCESS_MESSAGES.has(normalizedMessage);

  if (
    normalizedMessage &&
    !hasApprovedMessage &&
    /\b(fail|failed|failure|error|invalid|denied|rejected)\b/i.test(normalizedMessage)
  ) {
    throw new Error(data.message.trim());
  }

  const hasValidAcknowledgement =
    hasStatus ||
    data.ok === true ||
    data.success === true ||
    hasApprovedMessage;

  if (!hasValidAcknowledgement) {
    throw new Error(
      'Invalid location update response from backend: expected a recognised success status, ok/success flag, or approved confirmation message.'
    );
  }

  return {
    ...data,
    ...(hasProvidedEmergencyId ? { emergency_id: normalizedResponseId } : {}),
  };
}

/**
 * POST /api/location
 *
 * Payload sent to the backend:
 * {
 *   "id": "E001",
 *   "ambulance": "AMB-01",
 *   "lat": 12.9685,
 *   "lon": 77.6435
 * }
 */
export async function sendLocationUpdate(locationPayload) {
  assertOnline();

  const normalizedPayload = {
    emergency_id: String(locationPayload.emergency_id),
    ambulance: String(locationPayload.ambulance).trim(),
    lat: Number(locationPayload.lat),
    lon: Number(locationPayload.lon),
  };

  if (MOCK_MODE) {
    await delay(260);
    assertOnline();

    return validateLocationResponse(
      {
        message: 'Location updated',
        emergency_id: normalizedPayload.emergency_id,
        lat: normalizedPayload.lat,
        lon: normalizedPayload.lon,
        status: 'ok',
      },
      normalizedPayload.emergency_id
    );
  }

  const data = await fetchJson(API_ENDPOINTS.location, {
    method: 'POST',
    body: JSON.stringify({
      id: normalizedPayload.emergency_id,
      ambulance: normalizedPayload.ambulance,
      lat: normalizedPayload.lat,
      lon: normalizedPayload.lon,
    }),
  });

  // The backend ignores a position that is impossibly far from the last one
  if (data.reason) {
    throw new Error(`Position ignored by backend (${data.reason}).`);
  }

  return validateLocationResponse(renameId(data), normalizedPayload.emergency_id);
}

/**
 * GET /api/status/E001
 *
 * Backend response (main fields):
 * {
 *   "id": "E001",
 *   "risk": "critical",
 *   "junctions": [
 *     { "junction": "J1", "distance": 167, "eta": 15, "line": 619,
 *       "status": "accepted", "light": "green" }
 *   ]
 * }
 */
export async function getJunctionStatus(emergencyId) {
  assertOnline();

  if (MOCK_MODE) {
    await delay(300);
    assertOnline();

    const phaseIndex = Math.min(mockPollCounter, MOCK_JUNCTION_PHASES.length - 1);
    const junctions = MOCK_JUNCTION_PHASES[phaseIndex].map((item) => ({ ...item }));
    mockPollCounter = (mockPollCounter + 1) % MOCK_JUNCTION_PHASES.length;

    return validateJunctionResponse(
      {
        emergency_id: String(emergencyId),
        junctions,
      },
      emergencyId
    );
  }

  const encodedId = encodeURIComponent(String(emergencyId));
  const data = await fetchJson(`${API_ENDPOINTS.status}/${encodedId}`, {
    method: 'GET',
  });

  const junctions = data.junctions.map(toDriverJunction);

  return validateJunctionResponse({ ...renameId(data), junctions }, emergencyId);
}

/**
 * POST /api/complete
 *
 * Payload sent to the backend:
 * {
 *   "id": "E001",
 *   "ambulance": "AMB-01"
 * }
 */
export async function completeTrip(completePayload) {
  assertOnline();

  const normalizedPayload = {
    emergency_id: String(completePayload.emergency_id),
    ambulance: String(completePayload.ambulance).trim(),
  };

  if (MOCK_MODE) {
    await delay(450);
    assertOnline();
    mockPollCounter = 0;

    return validateCompleteResponse(
      {
        message: 'Trip Completed Successfully',
        emergency_id: normalizedPayload.emergency_id,
        status: 'completed',
      },
      normalizedPayload.emergency_id
    );
  }

  const data = await fetchJson(API_ENDPOINTS.complete, {
    method: 'POST',
    body: JSON.stringify({
      id: normalizedPayload.emergency_id,
      ambulance: normalizedPayload.ambulance,
    }),
  });

  return validateCompleteResponse(renameId(data), normalizedPayload.emergency_id);
}

/**
 * GET /api/admin: every active trip, for watching a test drive of the control room.
 */
export function getAllTrips() {
  return fetchJson('/api/admin', { method: 'GET' });
}

/**
 * GET /api/route/E001: the road points of one trip.
 */
export function getTripRoute(emergencyId) {
  return fetchJson(`/api/route/${encodeURIComponent(emergencyId)}`, { method: 'GET' });
}

/**
 * The signals ahead of one trip in the admin data, as the driver page shows them.
 */
export function junctionsOfTrip(trip, allJunctions) {
  return trip.junctions
    .filter((item) => item.status !== 'passed')
    .map((item) =>
      toDriverJunction({
        ...item,
        light: allJunctions[item.junction]?.roads?.[item.from]?.light,
      })
    );
}
