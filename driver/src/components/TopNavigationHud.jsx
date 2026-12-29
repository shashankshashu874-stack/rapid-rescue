import { BENGALURU_DEMO_ORIGIN } from '../data/bengaluruHospitals.js';

export default function TopNavigationHud({
  driverOrigin,
  selectedHospital,
  activeEmergency,
  isSubmittingSOS,
  hospitalSource,
  hospitalError,
  isLoadingHospitals,
  overpassCooldownSeconds,
  onPressSOS,
  onOpenSourcePicker,
  onOpenDestinationPicker,
  onSwapEndpoints,
  onUseDemoOrigin,
  onRetryHospitals,
}) {
  const sourceText = driverOrigin
    ? driverOrigin.name || driverOrigin.label || 'Selected Start'
    : '';
  const destText = selectedHospital ? selectedHospital.name : '';
  const isDemoActive = Boolean(driverOrigin && driverOrigin.isDemo);

  const isRetryDisabled = isLoadingHospitals || overpassCooldownSeconds > 0;
  const retryLabel =
    overpassCooldownSeconds > 0
      ? `Wait ${overpassCooldownSeconds}s`
      : 'Retry';

  const hospitalNoticeText = hospitalError
    ? hospitalError
    : !isLoadingHospitals && hospitalSource === 'empty'
      ? 'No hospitals found near this location.'
      : '';

  return (
    <div className="rr-hud-top" role="region" aria-label="Navigation and emergency controls">
      {/* TOP LEFT: Compact Source + Destination Fields, Working Swap Button, and Optional DEMO START */}
      <div className="rr-hud-nav-group">
        <div className="rr-compact-nav-card">
          <div className="rr-compact-nav-track" aria-hidden="true">
            <span className="rr-route-icon-source">
              <span className="rr-route-icon-source-dot" />
            </span>
            <span className="rr-compact-track-line" />
            <span className="rr-route-icon-dest">
              <svg
                width="14"
                height="14"
                viewBox="0 0 24 24"
                fill="currentColor"
              >
                <path d="M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7zm0 9.5a2.5 2.5 0 1 1 0-5 2.5 2.5 0 0 1 0 5z" />
              </svg>
            </span>
          </div>

          <div className="rr-compact-nav-fields">
            <button
              type="button"
              className="rr-compact-field-btn"
              onClick={onOpenSourcePicker}
              disabled={Boolean(activeEmergency)}
              aria-label="Choose starting location"
            >
              <span
                className={`rr-compact-field-text ${
                  sourceText ? '' : 'rr-compact-field-placeholder'
                }`}
              >
                {sourceText || 'Source'}
              </span>
            </button>

            <div className="rr-compact-field-divider" aria-hidden="true" />

            <button
              type="button"
              className="rr-compact-field-btn"
              onClick={onOpenDestinationPicker}
              disabled={Boolean(activeEmergency)}
              aria-label="Choose destination"
            >
              <span
                className={`rr-compact-field-text ${
                  destText ? '' : 'rr-compact-field-placeholder'
                }`}
              >
                {destText || 'Destination'}
              </span>
            </button>
          </div>

          <button
            type="button"
            className="rr-compact-swap-btn"
            onClick={onSwapEndpoints}
            disabled={Boolean(activeEmergency)}
            aria-label="Swap source and destination"
            title="Swap source and destination"
          >
            <svg
              width="17"
              height="17"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.3"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M7 16V4m0 0-4 4m4-4 4 4" />
              <path d="M17 8v12m0 0 4-4m-4 4-4-4" />
            </svg>
          </button>
        </div>

        {/* Optional DEMO START action directly below the compact navigation controls */}
        <button
          type="button"
          className={`rr-compact-demo-btn ${
            isDemoActive ? 'rr-compact-demo-btn-active' : ''
          }`}
          onClick={onUseDemoOrigin}
          disabled={Boolean(activeEmergency)}
        >
          <span className="rr-compact-demo-label">DEMO START</span>
          <span className="rr-compact-demo-status">
            {isDemoActive
              ? 'DEMO MODE ACTIVE'
              : `Optional Demo (${BENGALURU_DEMO_ORIGIN.lat.toFixed(2)}, ${BENGALURU_DEMO_ORIGIN.lon.toFixed(2)})`}
          </span>
        </button>

        {hospitalNoticeText && (
          <div className="rr-inline-notice rr-inline-notice-compact" role="status">
            <span className="rr-inline-notice-text">{hospitalNoticeText}</span>
            <button
              type="button"
              className="rr-inline-notice-btn"
              onClick={onRetryHospitals}
              disabled={isRetryDisabled}
            >
              {retryLabel}
            </button>
          </div>
        )}
      </div>

      {/* TOP RIGHT: Large Red SOS EMERGENCY Button */}
      <div className="rr-hud-sos-group">
        <button
          type="button"
          className="rr-sos-top-btn"
          onClick={onPressSOS}
          disabled={Boolean(activeEmergency) || isSubmittingSOS}
          aria-label="SOS Emergency"
        >
          <span className="rr-sos-trigger-icon" aria-hidden="true">
            <svg
              width="19"
              height="19"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0Z" />
              <line x1="12" y1="9" x2="12" y2="13" />
              <line x1="12" y1="17" x2="12.01" y2="17" />
            </svg>
          </span>
          <span className="rr-sos-top-label">
            {activeEmergency
              ? `SOS ACTIVE · ${activeEmergency.emergencyId}`
              : 'SOS EMERGENCY'}
          </span>
        </button>
      </div>
    </div>
  );
}
