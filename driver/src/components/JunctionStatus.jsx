import { normalizeJunctionSignal } from '../utils/junctionPolling.js';

export default function JunctionStatus({
  isEmergencyActive,
  junctions,
  lastJunctionUpdate,
  isLoadingJunctions,
  junctionError,
}) {
  return (
    <section
      className="rr-junction-card"
      aria-labelledby="junction-status-heading"
    >
      <div className="rr-junction-header">
        <div className="rr-junction-heading-group">
          <h2 id="junction-status-heading" className="rr-junction-title">
            LIVE TRAFFIC JUNCTIONS
          </h2>
          {isLoadingJunctions && (
            <span
              className="rr-junction-loading-inline"
              role="status"
              aria-label="Updating junction status"
            >
              <span className="rr-spinner" aria-hidden="true" />
              <span>Updating...</span>
            </span>
          )}
        </div>
        {lastJunctionUpdate && (
          <span className="rr-junction-updated rr-sos-mono">
            Updated {lastJunctionUpdate}
          </span>
        )}
      </div>

      {junctionError && (
        <div className="rr-active-sync-error" role="alert">
          <strong>Junction Polling Error:</strong> {junctionError}
        </div>
      )}

      {!isEmergencyActive ? (
        <div className="rr-junction-empty">
          <p className="rr-junction-empty-title">No active emergency corridor</p>
          <p className="rr-junction-empty-desc">
            Confirm an emergency via <strong>SOS EMERGENCY</strong> to receive
            live traffic junction updates.
          </p>
        </div>
      ) : isLoadingJunctions && junctions.length === 0 ? (
        <div className="rr-junction-empty" role="status">
          <span className="rr-spinner" aria-hidden="true" />
          <p className="rr-junction-empty-title">
            Checking upcoming junctions...
          </p>
        </div>
      ) : junctions.length === 0 ? (
        <div className="rr-junction-empty">
          <p className="rr-junction-empty-title">No junction data reported yet</p>
          <p className="rr-junction-empty-desc">
            Waiting for backend junction status updates.
          </p>
        </div>
      ) : (
        <ul className="rr-junction-list">
          {junctions.map((junction) => {
            const normalized = normalizeJunctionSignal(junction.status);
            const labelUpper = normalized.toUpperCase();

            return (
              <li key={junction.junction_id} className="rr-junction-row">
                <span className="rr-junction-name">
                  Junction {junction.junction_id}
                  {Number.isFinite(junction.distance) && (
                    <span className="rr-junction-distance">
                      {junction.distance > 0
                        ? `${junction.distance} m, ${junction.eta} s`
                        : 'at the junction'}
                      {junction.held ? ' · held green for you' : ''}
                    </span>
                  )}
                </span>
                <span
                  className={`rr-signal-badge rr-signal-${normalized}`}
                  aria-label={`Junction ${junction.junction_id} signal is ${labelUpper}`}
                >
                  {labelUpper}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
