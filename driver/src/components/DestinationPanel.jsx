export default function DestinationPanel({
  selectedHospital,
  driverOrigin,
  routeData,
  isRouting,
  routeError,
  onRetryRoute,
  onFocusHospital,
  onClearSelection,
}) {
  if (!selectedHospital && !driverOrigin) {
    return null;
  }

  const originName = driverOrigin
    ? driverOrigin.name || driverOrigin.label || 'Selected Starting Location'
    : null;

  const destinationCategoryLabel = selectedHospital
    ? selectedHospital.source === 'demo'
      ? 'Demo Mode Hospital'
      : selectedHospital.isHospital
        ? 'Verified OSM Hospital'
        : selectedHospital.source === 'map_pin'
          ? 'Pinned on Map'
          : 'Global Place'
    : '';

  return (
    <section
      className="rr-bottom-panel-slot"
      aria-label="Route and destination details"
    >
      <div
        className={`rr-bottom-panel ${
          selectedHospital ? '' : 'rr-bottom-panel-compact'
        }`}
      >
        {selectedHospital ? (
          <div className="rr-panel-stack">
            <div className="rr-panel-header">
              <div className="rr-panel-info">
                <p
                  className={`rr-panel-source ${
                    selectedHospital.source === 'demo'
                      ? 'rr-panel-source-fallback'
                      : selectedHospital.isHospital
                        ? 'rr-panel-source-live'
                        : 'rr-panel-source-place'
                  }`}
                >
                  {destinationCategoryLabel}
                </p>
                <h2 className="rr-panel-title">{selectedHospital.name}</h2>
                <p className="rr-panel-coords">
                  <span>Lat {selectedHospital.lat.toFixed(5)}</span>
                  <span className="rr-panel-sep" aria-hidden="true">
                    ·
                  </span>
                  <span>Lon {selectedHospital.lon.toFixed(5)}</span>
                </p>
              </div>

              <div className="rr-panel-actions">
                <button
                  type="button"
                  className="rr-panel-btn"
                  onClick={onFocusHospital}
                >
                  Focus
                </button>
                <button
                  type="button"
                  className="rr-panel-btn"
                  onClick={onClearSelection}
                >
                  Clear
                </button>
              </div>
            </div>

            {driverOrigin && (
              <div className="rr-origin-row">
                <span className="rr-origin-label">
                  {driverOrigin.isDemo
                    ? `${originName} · DEMO MODE ACTIVE`
                    : originName}
                </span>
                <span className="rr-panel-sep" aria-hidden="true">
                  ·
                </span>
                <span className="rr-origin-coords">
                  {driverOrigin.lat.toFixed(4)}, {driverOrigin.lon.toFixed(4)}
                </span>
              </div>
            )}

            <div className="rr-route-divider" aria-hidden="true" />

            {/* Real OSRM Driving Route Section */}
            {!driverOrigin ? (
              <p className="rr-route-note">
                Select a starting location or press DEMO START to calculate the road route.
              </p>
            ) : isRouting ? (
              <div className="rr-route-status">
                <span className="rr-spinner" aria-hidden="true" />
                <span>Calculating road route...</span>
              </div>
            ) : routeError ? (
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
            ) : routeData ? (
              <div className="rr-route-summary">
                <div className="rr-route-metrics">
                  <div className="rr-route-primary-metrics">
                    <span className="rr-route-eta">
                      {routeData.formattedDuration}
                    </span>
                    <span className="rr-panel-sep" aria-hidden="true">
                      ·
                    </span>
                    <span className="rr-route-distance">
                      {routeData.formattedDistance}
                    </span>
                  </div>
                  <span className="rr-route-points">
                    {routeData.coordinates.length} road points
                  </span>
                </div>
              </div>
            ) : null}
          </div>
        ) : (
          <div className="rr-compact-bar">
            <div className="rr-origin-row">
              <span className="rr-origin-label">
                {driverOrigin.isDemo
                  ? `${originName} · DEMO MODE ACTIVE`
                  : originName}
              </span>
              <span className="rr-panel-sep" aria-hidden="true">
                ·
              </span>
              <span className="rr-origin-coords">
                {driverOrigin.lat.toFixed(4)}, {driverOrigin.lon.toFixed(4)}
              </span>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
