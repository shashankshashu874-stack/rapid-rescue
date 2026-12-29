export default function SOSButton({
  onTriggerSOS,
  isSubmitting,
  isEmergencyActive,
  emergencyId,
  sosConfirmationMessage,
  activeSummary,
}) {
  return (
    <section className="rr-card rr-sos-card" aria-labelledby="sos-section-heading">
      <div className="rr-card-header">
        <div>
          <h2 id="sos-section-heading" className="rr-card-title">
            Emergency SOS Dispatch
          </h2>
          <p className="rr-card-desc">
            Press SOS to send GPS coordinates and request green-corridor priority.
          </p>
        </div>
      </div>

      {isEmergencyActive && emergencyId ? (
        <div className="rr-sos-confirmed" role="status" aria-live="polite">
          <div className="rr-sos-confirmed-top">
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
              <p className="rr-sos-confirmed-title">
                {(sosConfirmationMessage || 'EMERGENCY RECEIVED!').toUpperCase()}
              </p>
              <p className="rr-sos-confirmed-id">
                Emergency ID: <span className="rr-mono-value">{emergencyId}</span>
              </p>
            </div>
          </div>

          {activeSummary && (
            <div className="rr-sos-summary-row">
              <span>{activeSummary.ambulance}</span>
              <span aria-hidden="true">&middot;</span>
              <span>Risk: {activeSummary.riskLabel}</span>
              <span aria-hidden="true">&middot;</span>
              <span>{activeSummary.destinationName}</span>
            </div>
          )}
        </div>
      ) : null}

      <button
        type="button"
        className={`rr-sos-btn ${isEmergencyActive ? 'rr-sos-btn-active' : ''}`}
        onClick={onTriggerSOS}
        disabled={isSubmitting || isEmergencyActive}
      >
        <svg
          className="rr-sos-btn-icon"
          viewBox="0 0 24 24"
          fill="none"
          aria-hidden="true"
        >
          <path
            d="M12 3.5L21 19.5H3L12 3.5Z"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeLinejoin="round"
          />
          <path
            d="M12 9.5V13.5"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeLinecap="round"
          />
          <circle cx="12" cy="16.5" r="1.1" fill="currentColor" />
        </svg>
        <span className="rr-sos-btn-text">
          {isSubmitting
            ? 'SENDING SOS & ACQUIRING GPS...'
            : isEmergencyActive
              ? `SOS ACTIVE (${emergencyId})`
              : 'SEND SOS EMERGENCY'}
        </span>
      </button>

      <p className="rr-sos-helper">
        {isEmergencyActive
          ? 'Duplicate SOS requests are blocked while an emergency is active.'
          : 'Requires valid driver details and browser GPS location permission.'}
      </p>
    </section>
  );
}
