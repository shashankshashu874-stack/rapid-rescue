import { useEffect } from 'react';
import AddressField from './AddressField.jsx';
import { RISK_LEVEL_OPTIONS } from '../utils/sosHelpers.js';
import { isValidCoordinatePair } from '../data/bengaluruHospitals.js';

export default function RiskLevelModal({
  isOpen,
  driverName,
  ambulanceNumber,
  selectedRisk,
  selectedHospital,
  hospitals = [],
  driverOrigin,
  isLocatingDriver,
  gpsError,
  fieldErrors = {},
  validationErrors = [],
  apiError,
  isSubmitting,
  onDriverNameChange,
  onAmbulanceNumberChange,
  onSelectRisk,
  onSelectSource,
  onSelectHospital,
  routeData,
  isRouting,
  routeError,
  onRetryRoute,
  onDetectGpsLocation,
  onConfirm,
  onCancel,
}) {
  useEffect(() => {
    if (!isOpen) {
      return undefined;
    }

    function handleKeyDown(event) {
      if (event.key === 'Escape' && !isSubmitting) {
        onCancel();
      }
    }

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, isSubmitting, onCancel]);

  if (!isOpen) {
    return null;
  }

  function handleBackdropClick(event) {
    if (event.target === event.currentTarget && !isSubmitting) {
      onCancel();
    }
  }

  function handleFormSubmit(event) {
    event.preventDefault();
    onConfirm();
  }

  const hasOriginCoords =
    Boolean(driverOrigin) &&
    isValidCoordinatePair(driverOrigin.lat, driverOrigin.lon);
  const isLiveGpsOrigin = Boolean(
    driverOrigin && driverOrigin.sourceType === 'gps' && !driverOrigin.isDemo
  );

  return (
    <div
      className="rr-sos-backdrop"
      role="presentation"
      onClick={handleBackdropClick}
    >
      <div
        className="rr-sos-sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby="rr-sos-sheet-title"
      >
        <div className="rr-sos-sheet-handle" aria-hidden="true" />

        <div className="rr-sos-sheet-header">
          <h2 id="rr-sos-sheet-title" className="rr-sos-sheet-title">
            SOS EMERGENCY DISPATCH
          </h2>
          <button
            type="button"
            className="rr-sos-close-btn"
            onClick={onCancel}
            disabled={isSubmitting}
            aria-label="Close SOS emergency form"
          >
            <svg
              width="20"
              height="20"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
            >
              <line x1="18" y1="6" x2="6" y2="18" />
              <line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button>
        </div>

        <form className="rr-sos-sheet-body" onSubmit={handleFormSubmit} noValidate>
          {/* 1 & 2. Driver Name & Ambulance Registration Number */}
          <div className="rr-sos-section">
            <p className="rr-sos-section-label">Driver &amp; Vehicle Details</p>
            <div className="rr-sos-input-grid">
              <div className="rr-sos-field">
                <label htmlFor="sos-driver-name" className="rr-sos-label">
                  Driver Name <span className="rr-driver-required">*</span>
                </label>
                <input
                  id="sos-driver-name"
                  name="driverName"
                  type="text"
                  className={`rr-sos-input ${
                    fieldErrors.driverName ? 'rr-sos-input-invalid' : ''
                  }`}
                  placeholder="e.g. Rajesh Kumar"
                  value={driverName}
                  onChange={(e) => onDriverNameChange(e.target.value)}
                  disabled={isSubmitting}
                  autoComplete="name"
                  required
                />
                {fieldErrors.driverName && (
                  <p className="rr-driver-field-error" role="alert">
                    {fieldErrors.driverName}
                  </p>
                )}
              </div>

              <div className="rr-sos-field">
                <label htmlFor="sos-ambulance-number" className="rr-sos-label">
                  Ambulance Reg. Number{' '}
                  <span className="rr-driver-required">*</span>
                </label>
                <input
                  id="sos-ambulance-number"
                  name="ambulanceNumber"
                  type="text"
                  className={`rr-sos-input rr-sos-mono ${
                    fieldErrors.ambulanceNumber ? 'rr-sos-input-invalid' : ''
                  }`}
                  placeholder="e.g. KA-01-G-1234"
                  value={ambulanceNumber}
                  onChange={(e) => onAmbulanceNumberChange(e.target.value)}
                  disabled={isSubmitting}
                  autoComplete="off"
                  required
                />
                {fieldErrors.ambulanceNumber && (
                  <p className="rr-driver-field-error" role="alert">
                    {fieldErrors.ambulanceNumber}
                  </p>
                )}
              </div>
            </div>
          </div>

          {/* 3. Emergency Risk Level */}
          <div className="rr-sos-section">
            <p className="rr-sos-section-label">
              Emergency Risk Level <span className="rr-driver-required">*</span>
            </p>
            <div
              className="rr-risk-group"
              role="radiogroup"
              aria-label="Emergency risk level"
            >
              {RISK_LEVEL_OPTIONS.map((option) => {
                const isSelected = selectedRisk === option.id;
                return (
                  <button
                    key={option.id}
                    type="button"
                    role="radio"
                    aria-checked={isSelected}
                    disabled={isSubmitting}
                    className={`rr-risk-option rr-risk-option-${option.tone} ${
                      isSelected ? 'rr-risk-option-selected' : ''
                    }`}
                    onClick={() => onSelectRisk(option.id)}
                  >
                    <span className="rr-risk-option-left">
                      <span
                        className={`rr-risk-radio-dot ${
                          isSelected ? 'rr-risk-radio-dot-checked' : ''
                        }`}
                        aria-hidden="true"
                      />
                      <span className="rr-risk-option-text">
                        <span className="rr-risk-option-label">
                          {option.label}
                        </span>
                        <span className="rr-risk-option-summary">
                          {option.summary}
                        </span>
                      </span>
                    </span>
                    <span className="rr-risk-option-state">
                      {isSelected ? 'Selected' : 'Select'}
                    </span>
                  </button>
                );
              })}
            </div>
            {fieldErrors.riskLevel && (
              <p className="rr-driver-field-error" role="alert">
                {fieldErrors.riskLevel}
              </p>
            )}
          </div>

          {/* 4. Start and destination: any address */}
          <div className="rr-sos-section">
            <AddressField
              id="sos-start"
              label="Starting place"
              placeholder="Type a place or address, such as Mandya bus stand"
              value={driverOrigin}
              error={!gpsError && fieldErrors.location}
              disabled={isSubmitting}
              onSelect={onSelectSource}
            />
            <AddressField
              id="sos-destination-hospital"
              label="Destination hospital"
              placeholder="Type a hospital or any address"
              value={selectedHospital}
              near={hospitals}
              around={hasOriginCoords ? driverOrigin : null}
              hospitalsFirst
              error={fieldErrors.hospital}
              disabled={isSubmitting}
              onSelect={onSelectHospital}
            />
            {hasOriginCoords && selectedHospital && (
              <p className="rr-sos-route-line" role="status">
                {isRouting && 'Finding the road...'}
                {!isRouting && routeData &&
                  `Road found: ${routeData.formattedDistance}, ${routeData.formattedDuration}`}
                {!isRouting && !routeData && (
                  <>
                    {routeError || 'No road found yet.'}{' '}
                    <button type="button" className="rr-panel-btn" onClick={onRetryRoute}>
                      Try again
                    </button>
                  </>
                )}
              </p>
            )}
          </div>

          {/* 5. Automatically Detected Current GPS Location */}
          <div className="rr-sos-section">
            <div className="rr-sos-gps-head">
              <p className="rr-sos-section-label">Start position</p>
              <button
                type="button"
                className="rr-sos-gps-refresh-btn"
                onClick={onDetectGpsLocation}
                disabled={isLocatingDriver || isSubmitting}
              >
                {isLocatingDriver
                  ? 'Detecting...'
                  : isLiveGpsOrigin
                    ? 'Refresh GPS'
                    : 'Use Current GPS'}
              </button>
            </div>

            <div className="rr-sos-readiness-list">
              {isLocatingDriver ? (
                <div className="rr-sos-gps-loading" role="status">
                  <span className="rr-spinner" aria-hidden="true" />
                  <span>Detecting current GPS coordinates...</span>
                </div>
              ) : hasOriginCoords ? (
                <>
                  <div className="rr-sos-readiness-row">
                    <span className="rr-sos-readiness-key">Source</span>
                    <span className="rr-sos-readiness-val">
                      {driverOrigin.isDemo
                        ? `${driverOrigin.name} (Demo Mode)`
                        : isLiveGpsOrigin
                          ? 'Live Device GPS'
                          : driverOrigin.name || driverOrigin.label}
                    </span>
                  </div>
                  <div className="rr-sos-readiness-row">
                    <span className="rr-sos-readiness-key">Coordinates</span>
                    <span className="rr-sos-readiness-val rr-sos-mono">
                      {driverOrigin.lat.toFixed(5)},{' '}
                      {driverOrigin.lon.toFixed(5)}
                    </span>
                  </div>
                </>
              ) : (
                <div className="rr-sos-readiness-row rr-sos-readiness-missing">
                  <span className="rr-sos-readiness-key">Location</span>
                  <span className="rr-sos-readiness-val">GPS Unavailable</span>
                </div>
              )}
            </div>

            {gpsError && (
              <p className="rr-driver-field-error" role="alert">
                {gpsError}
              </p>
            )}

          </div>

          {/* Summary Validation Errors (only when non-field errors or general alert needed) */}
          {validationErrors.length > 0 &&
            Object.keys(fieldErrors).length === 0 && (
              <div className="rr-sos-alert" role="alert">
                <ul className="rr-sos-alert-list">
                  {validationErrors.map((err) => (
                    <li key={err}>{err}</li>
                  ))}
                </ul>
              </div>
            )}

          {/* API Error */}
          {apiError && (
            <div className="rr-sos-alert" role="alert">
              <p className="rr-sos-alert-heading">SOS Request Failed</p>
              <p className="rr-sos-alert-message">{apiError}</p>
            </div>
          )}

          {/* Actions */}
          <div className="rr-sos-sheet-actions">
            <button
              type="submit"
              className="rr-sos-confirm-btn"
              disabled={isSubmitting || isRouting || (isLocatingDriver && !hasOriginCoords)}
            >
              {isSubmitting ? (
                <>
                  <span
                    className="rr-spinner rr-spinner-light"
                    aria-hidden="true"
                  />
                  <span>SENDING SOS...</span>
                </>
              ) : (
                'CONFIRM & SEND SOS (LIVE GPS)'
              )}
            </button>

            <button
              type="button"
              className="rr-sim-drive-btn"
              onClick={() => onConfirm(true)}
              disabled={isSubmitting || isRouting || !routeData}
            >
              {isRouting ? 'FINDING THE ROAD...' : 'SEND SOS & SIMULATE DRIVE'}
            </button>

            <button
              type="button"
              className="rr-sos-cancel-btn"
              onClick={onCancel}
              disabled={isSubmitting}
            >
              Cancel
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
