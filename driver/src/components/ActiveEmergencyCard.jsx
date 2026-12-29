import { useState } from 'react';
import { formatRemainingDistance } from '../utils/routeSimulation.js';

export default function ActiveEmergencyCard({
  emergency,
  routeData,
  isRouting,
  routeError,
  isWaitingAtSignal,
  simulationStatus, // 'idle' | 'running' | 'arrived'
  gpsTrackingStatus, // 'idle' | 'active' | 'signal_lost' | 'error'
  gpsTrackingError,
  isOnline,
  ambulancePosition,
  remainingDistanceMeters,
  locationSyncError,
  completeTripError,
  isCompletingTrip,
  onStartSimulation,
  onCompleteTrip,
  onRetryRoute,
  otherAmbulances = [],
  onChooseAmbulance,
  onLeave,
}) {
  // On a phone the card is small, so that the map can be seen
  const [showDetails, setShowDetails] = useState(false);

  if (!emergency) {
    return null;
  }

  const riskTone = emergency.riskLevel.toLowerCase();
  const hasValidRoute =
    Boolean(routeData) &&
    Array.isArray(routeData.coordinates) &&
    routeData.coordinates.length >= 2;

  const isGpsMode = Boolean(emergency.isGpsSource);
  const isGpsActive =
    isGpsMode &&
    (gpsTrackingStatus === 'active' || gpsTrackingStatus === 'signal_lost');
  const isGpsSignalLost = isGpsMode && gpsTrackingStatus === 'signal_lost';
  const isSimulating = !isGpsMode && simulationStatus === 'running';
  const isArrived = !isGpsMode && simulationStatus === 'arrived';

  const displayedRemaining =
    Number.isFinite(remainingDistanceMeters) && remainingDistanceMeters !== null
      ? formatRemainingDistance(remainingDistanceMeters)
      : hasValidRoute
        ? routeData.formattedDistance
        : null;

  let headlineText = 'EMERGENCY RECEIVED';
  if (isGpsMode) {
    if (gpsTrackingStatus === 'signal_lost') {
      headlineText = 'GPS signal temporarily lost';
    } else if (gpsTrackingStatus === 'error') {
      headlineText = 'GPS tracking paused';
    } else {
      headlineText = 'Live GPS tracking active';
    }
  } else if (isSimulating) {
    headlineText = isWaitingAtSignal
      ? 'Waiting at the signal'
      : 'Ambulance moving';
  } else if (isArrived) {
    headlineText = 'Arrived at destination';
  }

  return (
    <section
      className={`rr-active-emergency-card ${
        showDetails ? '' : 'rr-details-closed'
      }`}
      role="status"
      aria-live="polite"
      aria-label="Active emergency and ambulance tracking panel"
    >
      <div className="rr-active-emergency-top">
        <span className="rr-active-emergency-indicator">ACTIVE EMERGENCY</span>
        <span className="rr-active-emergency-id">
          ID {emergency.emergencyId}
        </span>
      </div>

      <div className="rr-active-emergency-headline-row">
        <p className="rr-active-emergency-received">{headlineText}</p>
        {isGpsActive && (
          <span
            className={`rr-gps-mode-status ${
              isGpsSignalLost ? 'rr-gps-mode-status-warn' : ''
            }`}
          >
            {isGpsSignalLost ? 'GPS SIGNAL LOST' : 'LIVE GPS TRACKING'}
          </span>
        )}
        {isSimulating && (
          <span className="rr-sim-mode-status">SIMULATION MODE ACTIVE</span>
        )}
      </div>

      {/* Only on a phone: one short line and the button for the rest */}
      <div className="rr-phone-line">
        <span>
          {emergency.ambulance}
          {displayedRemaining ? ` · ${displayedRemaining} left` : ''}
        </span>
        <button
          type="button"
          className="rr-panel-btn"
          aria-expanded={showDetails}
          onClick={() => setShowDetails(!showDetails)}
        >
          {showDetails ? 'Hide details' : 'Show details'}
        </button>
      </div>

      <div className="rr-active-emergency-meta">
        {emergency.driverName && (
          <div className="rr-active-emergency-row">
            <span className="rr-active-emergency-key">Driver</span>
            <span className="rr-active-emergency-val">
              {emergency.driverName}
            </span>
          </div>
        )}

        {emergency.ambulance && (
          <div className="rr-active-emergency-row">
            <span className="rr-active-emergency-key">Ambulance</span>
            <span className="rr-active-emergency-val rr-sos-mono">
              {emergency.ambulance}
            </span>
          </div>
        )}

        <div className="rr-active-emergency-row">
          <span className="rr-active-emergency-key">Risk Level</span>
          <span
            className={`rr-active-emergency-risk rr-active-emergency-risk-${riskTone}`}
          >
            {emergency.riskLevel}
          </span>
        </div>

        <div className="rr-active-emergency-row">
          <span className="rr-active-emergency-key">Destination</span>
          <span className="rr-active-emergency-val">
            {emergency.hospitalName}
          </span>
        </div>

        {displayedRemaining && (
          <div className="rr-active-emergency-row">
            <span className="rr-active-emergency-key">Distance Remaining</span>
            <span className="rr-active-emergency-val rr-sos-mono">
              {displayedRemaining}
            </span>
          </div>
        )}

        {ambulancePosition && (
          <div className="rr-active-emergency-row">
            <span className="rr-active-emergency-key">
              {isGpsMode ? 'Live GPS Coordinates' : 'Current Coordinates'}
            </span>
            <span className="rr-active-emergency-val rr-sos-mono">
              {ambulancePosition.lat.toFixed(5)},{' '}
              {ambulancePosition.lon.toFixed(5)}
            </span>
          </div>
        )}
      </div>

      {/* Route / GPS / Offline / Location Sync / Complete Trip Errors */}
      {routeError && !isGpsMode && (
        <div className="rr-route-error" role="alert">
          <span className="rr-route-error-text">{routeError}</span>
          <button
            type="button"
            className="rr-panel-btn"
            onClick={onRetryRoute}
          >
            Retry Route
          </button>
        </div>
      )}

      {gpsTrackingError && isGpsMode && (
        <p className="rr-active-sync-error" role="alert">
          {gpsTrackingError}
        </p>
      )}

      {!isOnline && isGpsMode && !locationSyncError && (
        <p className="rr-active-sync-error" role="alert">
          Internet connection lost. Live location updates will resume when
          connectivity returns.
        </p>
      )}

      {locationSyncError && (
        <p className="rr-active-sync-error" role="alert">
          Location update error: {locationSyncError}
        </p>
      )}

      {completeTripError && (
        <p className="rr-active-sync-error" role="alert">
          Complete trip error: {completeTripError}
        </p>
      )}

      {/* Action Buttons: SIMULATE DRIVE (non-GPS / Demo Start only) & Complete Trip */}
      {emergency.isWatched && (
        <div className="rr-watch-box">
          <p>This drive was started by the control room.</p>
          <div className="rr-watch-buttons">
            {otherAmbulances.length > 1 &&
              otherAmbulances.map((name) => (
                <button
                  key={name}
                  type="button"
                  className={`rr-panel-btn ${
                    name === emergency.ambulance ? 'rr-watch-selected' : ''
                  }`}
                  onClick={() => onChooseAmbulance(name)}
                >
                  {name}
                </button>
              ))}
            <button type="button" className="rr-panel-btn" onClick={onLeave}>
              Back to my own page
            </button>
          </div>
        </div>
      )}
      {!emergency.isWatched && (
      <div className="rr-active-emergency-actions">
          <button
            type="button"
            className="rr-sim-drive-btn"
            onClick={onStartSimulation}
            disabled={
              isSimulating ||
              isArrived ||
              isRouting ||
              !hasValidRoute ||
              isCompletingTrip
            }
          >
            {isSimulating
              ? 'SIMULATION RUNNING...'
              : isArrived
                ? 'DESTINATION REACHED'
                : isRouting
                  ? 'LOADING ROAD ROUTE...'
                  : 'SIMULATE DRIVE'}
          </button>

        <button
          type="button"
          className="rr-complete-trip-btn"
          onClick={onCompleteTrip}
          disabled={isCompletingTrip}
        >
          {isCompletingTrip ? 'Completing...' : 'Complete Trip'}
        </button>
      </div>
      )}
    </section>
  );
}
