export default function TripStatus({
  trackingStatus,
  currentLocation,
  lastLocationUpdate,
  locationUpdateCount,
  isSimulationMode,
  simulationStep,
  simulationTotalSteps,
  simulationFinished,
  locationError,
}) {
  const statusClass =
    trackingStatus === 'Live GPS Active'
      ? 'rr-status-text-success'
      : trackingStatus === 'Simulation Active' ||
          trackingStatus === 'Simulated Route Finished' ||
          trackingStatus === 'Tracking Paused' ||
          trackingStatus === 'Completing Trip...'
        ? 'rr-status-text-warning'
        : 'rr-status-text-muted';

  const progressPercent =
    simulationTotalSteps > 0
      ? Math.round((simulationStep / simulationTotalSteps) * 100)
      : 0;

  return (
    <section className="rr-card" aria-labelledby="gps-tracking-heading">
      <div className="rr-card-header">
        <div>
          <h2 id="gps-tracking-heading" className="rr-card-title">
            Live GPS Tracking
          </h2>
          <p className="rr-card-desc">
            Transmits ambulance coordinates to dispatch every 3 seconds.
          </p>
        </div>
        <span className={`rr-status-label ${statusClass}`}>{trackingStatus}</span>
      </div>

      {isSimulationMode && (
        <div
          className={`rr-sim-banner ${
            simulationFinished ? 'rr-sim-banner-finished' : ''
          }`}
          role="status"
          aria-live="polite"
        >
          <div className="rr-sim-banner-row">
            <strong>
              {simulationFinished
                ? 'SIMULATED ROUTE FINISHED'
                : 'SIMULATION MODE ACTIVE'}
            </strong>
            <span className="rr-mono-value">
              Point {simulationStep} / {simulationTotalSteps}
            </span>
          </div>
          <div
            className="rr-progress-track"
            role="progressbar"
            aria-valuenow={progressPercent}
            aria-valuemin={0}
            aria-valuemax={100}
          >
            <div
              className="rr-progress-fill"
              style={{ width: `${progressPercent}%` }}
            />
          </div>
          {simulationFinished && (
            <p className="rr-sim-finish-note">
              Destination waypoint reached. Press <strong>COMPLETE TRIP</strong>{' '}
              below to close this emergency on the backend.
            </p>
          )}
        </div>
      )}

      <div className="rr-metrics-grid">
        <div className="rr-metric-cell">
          <span className="rr-meta-label">Latitude</span>
          <span className="rr-metric-value rr-mono-value">
            {currentLocation ? currentLocation.lat.toFixed(6) : '--.------'}
          </span>
        </div>

        <div className="rr-metric-cell">
          <span className="rr-meta-label">Longitude</span>
          <span className="rr-metric-value rr-mono-value">
            {currentLocation ? currentLocation.lon.toFixed(6) : '--.------'}
          </span>
        </div>

        <div className="rr-metric-cell">
          <span className="rr-meta-label">Last Update</span>
          <span className="rr-metric-subvalue rr-mono-value">
            {lastLocationUpdate || 'Not transmitted yet'}
          </span>
        </div>

        <div className="rr-metric-cell">
          <span className="rr-meta-label">Location Pings Sent</span>
          <span className="rr-metric-subvalue rr-mono-value">
            {locationUpdateCount}
          </span>
        </div>
      </div>

      {locationError && (
        <div className="rr-inline-warning" role="alert">
          <strong>Location Notice:</strong> {locationError}
        </div>
      )}
    </section>
  );
}
