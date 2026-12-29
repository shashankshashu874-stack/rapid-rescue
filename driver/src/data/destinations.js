/**
 * Predefined destination hospitals for the RAPID RESCUE Driver Dashboard.
 * To add a new destination, simply append another object with `name` and `coordinates: [lat, lon]`.
 */
export const DESTINATIONS = [
  {
    name: 'City Hospital',
    coordinates: [12.959, 77.649],
  },
  {
    name: 'General Hospital',
    coordinates: [12.971, 77.594],
  },
  {
    name: 'Emergency Medical Centre',
    coordinates: [12.935, 77.61],
  },
];

/**
 * Risk level dropdown choices.
 * Labels are displayed in title case; values are strictly lowercase for the SOS API.
 */
export const RISK_LEVELS = [
  { label: 'Critical', value: 'critical' },
  { label: 'High', value: 'high' },
  { label: 'Moderate', value: 'moderate' },
];

/**
 * Sample ambulance routes used by the "SIMULATE DRIVE" demonstration mode.
 * Each destination maps to a sequence of [latitude, longitude] waypoints
 * ending at that selected hospital's exact coordinates.
 */
export const SIMULATED_ROUTES_BY_DESTINATION = {
  'City Hospital': [
    [12.97, 77.64],
    [12.9685, 77.6415],
    [12.9665, 77.643],
    [12.9645, 77.645],
    [12.962, 77.647],
    [12.959, 77.649],
  ],
  'General Hospital': [
    [12.97, 77.64],
    [12.9702, 77.6308],
    [12.9704, 77.6216],
    [12.9706, 77.6124],
    [12.9708, 77.6032],
    [12.971, 77.594],
  ],
  'Emergency Medical Centre': [
    [12.97, 77.64],
    [12.963, 77.634],
    [12.956, 77.628],
    [12.949, 77.622],
    [12.942, 77.616],
    [12.935, 77.61],
  ],
};

/**
 * Default sample route (City Hospital), preserved for compatibility.
 */
export const SIMULATED_ROUTE = SIMULATED_ROUTES_BY_DESTINATION['City Hospital'];

const DEFAULT_SIMULATION_START = [12.97, 77.64];

/**
 * Returns the simulated [lat, lon] waypoints leading to the selected destination hospital.
 * Uses predefined routes for built-in hospitals and interpolates a 6-step route if a new
 * destination is later added to DESTINATIONS.
 */
export function getSimulatedRouteForDestination(destinationName) {
  if (
    destinationName &&
    Object.prototype.hasOwnProperty.call(
      SIMULATED_ROUTES_BY_DESTINATION,
      destinationName
    )
  ) {
    return SIMULATED_ROUTES_BY_DESTINATION[destinationName];
  }

  const destination = DESTINATIONS.find((item) => item.name === destinationName);
  if (!destination || !Array.isArray(destination.coordinates)) {
    return SIMULATED_ROUTE;
  }

  const [startLat, startLon] = DEFAULT_SIMULATION_START;
  const [endLat, endLon] = destination.coordinates;
  const totalSteps = 6;
  const waypoints = [];

  for (let i = 0; i < totalSteps; i += 1) {
    const progress = i / (totalSteps - 1);
    const lat =
      i === totalSteps - 1
        ? endLat
        : Number((startLat + (endLat - startLat) * progress).toFixed(6));
    const lon =
      i === totalSteps - 1
        ? endLon
        : Number((startLon + (endLon - startLon) * progress).toFixed(6));
    waypoints.push([lat, lon]);
  }

  return waypoints;
}
