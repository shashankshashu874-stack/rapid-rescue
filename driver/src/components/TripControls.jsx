export default function TripControls({
  isEmergencyActive,
  emergencyId,
  isSimulationMode,
  isTrackingPaused,
  simulationFinished,
  isSubmittingSos,
  isCompletingTrip,
  tripCompletedInfo,
  completionError,
  onSimulateDrive,
  onCompleteTrip,
  onResetAfterCompletion,
}) {
  const tripStateMeta = completionError
    ? { label: 'Completion Failed', className: 'rr-trip-state-failed' }
    : isEmergencyActive
      ? {
          label: `Active · ${emergencyId}`,
          className: 'rr-trip-state-active',
        }
      : tripCompletedInfo
        ? { label: 'Completed', className: 'rr-trip-state-completed' }
        : { label: 'Standby', className: 'rr-trip-state-idle' };

  return (
    <section className="rr-card" aria-labelledby="trip-controls-heading">
      <div className="rr-card-header">
        <div>
          <h2 id="trip-controls-heading" className="rr-card-title">
            Trip Management
          </h2>
          <p className="rr-card-desc">
            Run a predefined route simulation for demo testing or close the active trip.
          </p>
        </div>
        <span className={`rr-trip-state-indicator ${tripStateMeta.className}`}>
          {tripStateMeta.label}
        </span>
      </div>

      {completionError && (
        <div className="rr-failed-banner" role="alert" aria-live="assertive">
          <div className="rr-completed-banner-body">
            <div className="rr-failed-icon" aria-hidden="true">
              <svg viewBox="0 0 24 24" fill="none">
                <circle cx="12" cy="12" r="10" fill="#DC2626" />
                <path
                  d="M12 7.5V13"
                  stroke="#FFFFFF"
                  strokeWidth="2.4"
                  strokeLinecap="round"
                />
                <circle cx="12" cy="16.5" r="1.3" fill="#FFFFFF" />
              </svg>
            </div>
            <div>
              <p className="rr-failed-title">Trip Completion Failed</p>
              <p className="rr-failed-meta">{completionError}</p>
            </div>
          </div>
        </div>
      )}

      {tripCompletedInfo && (
        <div className="rr-completed-banner" role="status" aria-live="polite">
          <div className="rr-completed-banner-body">
            <div className="rr-success-icon" aria-hidden="true">
              <svg viewBox="0 0 24 24" fill="none">
                <circle cx="12" cy="12" r="10" fill="#16A34A" />
                <path
                  d="M7.5 12.2L10.5 15.2L16.5 9.2"
                  stroke="#FFFFFF"
                  strokeWidth="2.4"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </div>
            <div>
              <p className="rr-completed-title">{tripCompletedInfo.message}</p>
              <p className="rr-completed-meta">
                Emergency ID:{' '}
                <span className="rr-mono-value">{tripCompletedInfo.emergencyId}</span>
                {' · '}Completed at{' '}
                <span className="rr-mono-value">{tripCompletedInfo.completedAt}</span>
              </p>
            </div>
          </div>
          <button
            type="button"
            className="rr-btn rr-btn-ghost"
            onClick={onResetAfterCompletion}
          >
            Dismiss
          </button>
        </div>
      )}

      <div className="rr-controls-grid">
        <button
          type="button"
          className="rr-btn rr-btn-simulate"
          onClick={onSimulateDrive}
          disabled={
            isSubmittingSos ||
            isCompletingTrip ||
            (isSimulationMode && !simulationFinished)
          }
        >
          <svg
            className="rr-btn-icon"
            viewBox="0 0 20 20"
            fill="none"
            aria-hidden="true"
          >
            <path d="M6 4.5L15.5 10L6 15.5V4.5Z" fill="currentColor" />
          </svg>
          <span>
            {isSimulationMode && !simulationFinished
              ? 'SIMULATING ROUTE...'
              : 'SIMULATE DRIVE'}
          </span>
        </button>

        <button
          type="button"
          className="rr-btn rr-btn-complete"
          onClick={onCompleteTrip}
          disabled={!isEmergencyActive || isCompletingTrip || isSubmittingSos}
        >
          <svg
            className="rr-btn-icon"
            viewBox="0 0 20 20"
            fill="none"
            aria-hidden="true"
          >
            <path
              d="M4.5 10.5L8.2 14.2L15.5 6.5"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
          <span>
            {isCompletingTrip
              ? 'COMPLETING TRIP...'
              : isTrackingPaused
                ? 'RETRY COMPLETE TRIP'
                : 'COMPLETE TRIP'}
          </span>
        </button>
      </div>
    </section>
  );
}
