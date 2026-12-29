import { isValidCoordinatePair } from '../data/bengaluruHospitals.js';

const DRIVER_PROFILE_STORAGE_KEY = 'rapid_rescue_driver_profile';

/**
 * Internal backend lifecycle stage required by Person 2's fixed POST /api/sos contract.
 * Kept strictly internal so the driver is never asked to choose a trip stage in the UI.
 */
export const INTERNAL_EMERGENCY_STAGE = 'to_hospital';

/**
 * User-facing emergency risk level options displayed in the SOS modal.
 */
export const RISK_LEVEL_OPTIONS = [
  {
    id: 'HIGH',
    backendValue: 'critical',
    label: 'HIGH',
    tone: 'high',
    summary: 'Critical · Immediate life threat',
  },
  {
    id: 'MEDIUM',
    backendValue: 'high',
    label: 'MEDIUM',
    tone: 'medium',
    summary: 'Urgent · Priority hospital transfer',
  },
  {
    id: 'LOW',
    backendValue: 'moderate',
    label: 'LOW',
    tone: 'low',
    summary: 'Moderate · Stable emergency transport',
  },
];

/**
 * Loads previously saved driver details from browser storage if present.
 * Never returns hardcoded or invented personal details.
 */
export function loadStoredDriverProfile() {
  if (typeof window === 'undefined' || !window.localStorage) {
    return { driverName: '', ambulanceNumber: '' };
  }

  try {
    const raw = window.localStorage.getItem(DRIVER_PROFILE_STORAGE_KEY);
    if (!raw) {
      return { driverName: '', ambulanceNumber: '' };
    }
    const parsed = JSON.parse(raw);
    return {
      driverName:
        typeof parsed?.driverName === 'string' ? parsed.driverName.trim() : '',
      ambulanceNumber:
        typeof parsed?.ambulanceNumber === 'string'
          ? parsed.ambulanceNumber.trim()
          : '',
    };
  } catch {
    return { driverName: '', ambulanceNumber: '' };
  }
}

/**
 * Persists user-entered driver details so the SOS modal can prefill them on future emergencies.
 */
export function saveStoredDriverProfile({ driverName, ambulanceNumber }) {
  if (typeof window === 'undefined' || !window.localStorage) {
    return;
  }

  try {
    const payload = {
      driverName: typeof driverName === 'string' ? driverName.trim() : '',
      ambulanceNumber:
        typeof ambulanceNumber === 'string' ? ambulanceNumber.trim() : '',
    };
    window.localStorage.setItem(
      DRIVER_PROFILE_STORAGE_KEY,
      JSON.stringify(payload)
    );
  } catch {
    // Ignore storage quota / private mode failures
  }
}

/**
 * Maps either UI risk values (HIGH / MEDIUM / LOW) or backend risk values
 * (critical / high / moderate) to the backend POST /api/sos contract values.
 */
export function mapRiskLevelToBackend(riskInput) {
  const normalized =
    typeof riskInput === 'string' ? riskInput.trim().toLowerCase() : '';

  switch (normalized) {
    case 'high':
      return typeof riskInput === 'string' && riskInput.trim() === 'HIGH'
        ? 'critical'
        : 'high';
    case 'critical':
      return 'critical';
    case 'medium':
      return 'high';
    case 'low':
    case 'moderate':
      return 'moderate';
    default:
      throw new Error(
        `Unsupported emergency risk level "${String(riskInput)}". Expected HIGH, MEDIUM, or LOW.`
      );
  }
}

/**
 * Maps backend risk values ('critical' | 'high' | 'moderate') to SOS modal IDs ('HIGH' | 'MEDIUM' | 'LOW').
 */
export function mapBackendRiskToUi(backendRisk) {
  const normalized =
    typeof backendRisk === 'string' ? backendRisk.trim().toLowerCase() : '';

  switch (normalized) {
    case 'critical':
      return 'HIGH';
    case 'high':
      return 'MEDIUM';
    case 'moderate':
      return 'LOW';
    default:
      return null;
  }
}

/**
 * Checks that a selected starting location exists and has valid latitude and longitude.
 */
export function hasValidOrigin(origin) {
  return Boolean(origin) && isValidCoordinatePair(origin.lat, origin.lon);
}

/**
 * Checks that a selected destination hospital exists and has valid latitude and longitude.
 */
export function hasValidDestination(hospital) {
  return (
    Boolean(hospital) &&
    typeof hospital.name === 'string' &&
    hospital.name.trim().length > 0 &&
    isValidCoordinatePair(hospital.lat, hospital.lon)
  );
}

/**
 * Validates all required SOS emergency registration fields before sending POST /api/sos.
 * Never falls back to hardcoded driver or ambulance details.
 */
export function validateSOSRequest({
  driverName,
  ambulanceNumber,
  selectedHospital,
  driverOrigin,
  riskLevel,
}) {
  const errors = [];
  const fieldErrors = {};

  const trimmedDriver =
    typeof driverName === 'string' ? driverName.trim() : '';
  if (!trimmedDriver) {
    const msg = 'Driver name is required.';
    errors.push(msg);
    fieldErrors.driverName = msg;
  } else if (trimmedDriver.length < 2) {
    const msg = 'Enter a valid driver name (at least 2 characters).';
    errors.push(msg);
    fieldErrors.driverName = msg;
  }

  const trimmedAmbulance =
    typeof ambulanceNumber === 'string' ? ambulanceNumber.trim() : '';
  if (!trimmedAmbulance) {
    const msg = 'Ambulance registration number is required.';
    errors.push(msg);
    fieldErrors.ambulanceNumber = msg;
  } else if (trimmedAmbulance.length < 3) {
    const msg =
      'Enter a valid ambulance registration number (at least 3 characters).';
    errors.push(msg);
    fieldErrors.ambulanceNumber = msg;
  }

  const validBackendRisk =
    typeof riskLevel === 'string' &&
    ['critical', 'high', 'moderate'].includes(riskLevel.trim().toLowerCase());
  const validUiRisk =
    typeof riskLevel === 'string' &&
    ['HIGH', 'MEDIUM', 'LOW'].includes(riskLevel.trim());
  if (!validBackendRisk && !validUiRisk) {
    const msg = 'Select an emergency risk level (HIGH, MEDIUM, or LOW).';
    errors.push(msg);
    fieldErrors.riskLevel = msg;
  }

  if (!hasValidDestination(selectedHospital)) {
    const msg = 'Select a destination hospital.';
    errors.push(msg);
    fieldErrors.hospital = msg;
  }

  if (!hasValidOrigin(driverOrigin)) {
    const msg =
      'Current GPS location is unavailable. Allow location access or select a starting location.';
    errors.push(msg);
    fieldErrors.location = msg;
  }

  return {
    isValid: errors.length === 0,
    errors,
    fieldErrors,
  };
}

/**
 * Builds the exact POST /api/sos request payload expected by Person 2's backend contract:
 * {
 *   ambulance: string,
 *   driver: string,
 *   risk: "critical" | "high" | "moderate",
 *   stage: "to_hospital",
 *   lat: number,
 *   lon: number,
 *   destination: [number, number]
 * }
 */
export function buildSOSPayload({
  driverName,
  ambulanceNumber,
  selectedHospital,
  driverOrigin,
  riskLevel,
}) {
  const validation = validateSOSRequest({
    driverName,
    ambulanceNumber,
    selectedHospital,
    driverOrigin,
    riskLevel,
  });

  if (!validation.isValid) {
    throw new Error(validation.errors[0]);
  }

  return {
    ambulance: String(ambulanceNumber).trim(),
    driver: String(driverName).trim(),
    risk: mapRiskLevelToBackend(riskLevel),
    stage: INTERNAL_EMERGENCY_STAGE,
    lat: Number(driverOrigin.lat),
    lon: Number(driverOrigin.lon),
    destination: [Number(selectedHospital.lat), Number(selectedHospital.lon)],
  };
}
