import { DESTINATIONS, RISK_LEVELS } from '../data/destinations';
import { isValidCoordinatePair } from '../data/bengaluruHospitals.js';

export default function DriverForm({
  formData,
  formErrors,
  onFieldChange,
  hospitals = [],
  selectedHospital = null,
  onSelectDestinationHospital,
  disabled = false,
  isExpanded = true,
  onToggleExpanded,
  onSaveAndContinue,
}) {
  // Build real hospital options from the map's discovered Bengaluru OSM hospitals,
  // falling back to predefined destinations only if no hospital list was supplied.
  const availableHospitals =
    Array.isArray(hospitals) && hospitals.length > 0
      ? hospitals
          .filter((item) => item && isValidCoordinatePair(item.lat, item.lon))
          .map((item) => ({
            id: item.id,
            name: item.name,
            address: item.address || '',
            lat: Number(item.lat),
            lon: Number(item.lon),
            isHospital: true,
            source: item.source || 'overpass',
          }))
      : DESTINATIONS.map((item, idx) => ({
          id: `preset-hospital-${idx}`,
          name: item.name,
          address: 'Bengaluru, Karnataka',
          lat: Number(item.coordinates[0]),
          lon: Number(item.coordinates[1]),
          isHospital: true,
          source: 'fallback',
        }));

  // Ensure a destination picked from global search or map pin is also reflected in the dropdown
  const hasSelectedInList =
    Boolean(selectedHospital) &&
    availableHospitals.some(
      (item) =>
        item.id === selectedHospital.id || item.name === selectedHospital.name
    );

  const dropdownHospitals =
    selectedHospital && !hasSelectedInList
      ? [
          {
            id: selectedHospital.id || 'selected-custom-dest',
            name: selectedHospital.name,
            address: selectedHospital.address || '',
            lat: Number(selectedHospital.lat),
            lon: Number(selectedHospital.lon),
            isHospital: Boolean(selectedHospital.isHospital),
            source: selectedHospital.source || 'geocoded',
          },
          ...availableHospitals,
        ]
      : availableHospitals;

  const selectedValue = selectedHospital
    ? selectedHospital.name
    : formData.destinationName || '';

  const isDriverInfoReady =
    Boolean(formData.driverName && formData.driverName.trim().length >= 2) &&
    Boolean(
      formData.ambulanceNumber && formData.ambulanceNumber.trim().length >= 3
    );

  function handleHospitalDropdownChange(event) {
    const chosenName = event.target.value;
    onFieldChange('destinationName', chosenName);

    if (!onSelectDestinationHospital) {
      return;
    }

    if (!chosenName) {
      onSelectDestinationHospital(null);
      return;
    }

    const match = dropdownHospitals.find((item) => item.name === chosenName);
    if (match) {
      onSelectDestinationHospital(match);
    }
  }

  // Compact collapsed bar so the full-screen map remains unobstructed once crew details are entered
  if (!isExpanded) {
    return (
      <div className="rr-driver-collapsed-wrap">
        <button
          type="button"
          className={`rr-driver-toggle-pill ${
            isDriverInfoReady
              ? 'rr-driver-toggle-pill-ready'
              : 'rr-driver-toggle-pill-pending'
          }`}
          onClick={onToggleExpanded}
          aria-expanded="false"
          aria-controls="rr-driver-details-panel"
        >
          <span className="rr-driver-toggle-text">
            <span className="rr-driver-toggle-title">Driver Details</span>
            <span className="rr-driver-toggle-sub">
              {isDriverInfoReady
                ? `${formData.driverName.trim()} · ${formData.ambulanceNumber.trim()}`
                : 'Required before SOS'}
            </span>
          </span>
          <span className="rr-driver-toggle-action">
            {disabled ? 'View' : 'Edit'}
          </span>
        </button>
      </div>
    );
  }

  return (
    <section
      id="rr-driver-details-panel"
      className="rr-driver-panel"
      aria-labelledby="driver-form-heading"
    >
      <div className="rr-driver-panel-header">
        <div className="rr-driver-panel-title-wrap">
          <h2 id="driver-form-heading" className="rr-driver-panel-title">
            Driver &amp; Emergency Details
          </h2>
          <p className="rr-driver-panel-desc">
            {disabled
              ? 'Locked during active emergency.'
              : 'Enter crew and ambulance details before dispatching SOS.'}
          </p>
        </div>
        {onToggleExpanded && (
          <button
            type="button"
            className="rr-driver-collapse-btn"
            onClick={onToggleExpanded}
            aria-expanded="true"
            aria-label="Minimize Driver Details panel"
            title="Minimize panel"
          >
            Hide
          </button>
        )}
      </div>

      <div className="rr-driver-panel-body">
        {/* Section A: Driver Information */}
        <div className="rr-driver-section">
          <h3 className="rr-driver-subsection">Driver Information</h3>
          <div className="rr-driver-field-grid">
            <div className="rr-driver-field">
              <label htmlFor="driver-name" className="rr-driver-label">
                Driver Name{' '}
                <span className="rr-driver-required" aria-hidden="true">
                  *
                </span>
              </label>
              <input
                id="driver-name"
                name="driverName"
                type="text"
                className={`rr-driver-input ${
                  formErrors.driverName ? 'rr-driver-input-error' : ''
                }`}
                placeholder="e.g. Rajesh Kumar"
                value={formData.driverName}
                onChange={(e) => onFieldChange('driverName', e.target.value)}
                disabled={disabled}
                autoComplete="name"
                required
              />
              {formErrors.driverName && (
                <p className="rr-driver-field-error" role="alert">
                  {formErrors.driverName}
                </p>
              )}
            </div>

            <div className="rr-driver-field">
              <label htmlFor="ambulance-number" className="rr-driver-label">
                Ambulance Registration Number{' '}
                <span className="rr-driver-required" aria-hidden="true">
                  *
                </span>
              </label>
              <input
                id="ambulance-number"
                name="ambulanceNumber"
                type="text"
                className={`rr-driver-input rr-sos-mono ${
                  formErrors.ambulanceNumber ? 'rr-driver-input-error' : ''
                }`}
                placeholder="e.g. KA-01-G-1234"
                value={formData.ambulanceNumber}
                onChange={(e) =>
                  onFieldChange('ambulanceNumber', e.target.value)
                }
                disabled={disabled}
                autoComplete="off"
                required
              />
              {formErrors.ambulanceNumber && (
                <p className="rr-driver-field-error" role="alert">
                  {formErrors.ambulanceNumber}
                </p>
              )}
            </div>
          </div>
        </div>

        <div className="rr-driver-divider" aria-hidden="true" />

        {/* Section B: Emergency Details */}
        <div className="rr-driver-section">
          <h3 className="rr-driver-subsection">Emergency Details</h3>
          <div className="rr-driver-field-grid">
            <div className="rr-driver-field">
              <label htmlFor="risk-level" className="rr-driver-label">
                Risk Level{' '}
                <span className="rr-driver-required" aria-hidden="true">
                  *
                </span>
              </label>
              <select
                id="risk-level"
                name="riskLevel"
                className={`rr-driver-select ${
                  formErrors.riskLevel ? 'rr-driver-input-error' : ''
                }`}
                value={formData.riskLevel}
                onChange={(e) => onFieldChange('riskLevel', e.target.value)}
                disabled={disabled}
                required
              >
                <option value="">Select risk level</option>
                {RISK_LEVELS.map((level) => (
                  <option key={level.value} value={level.value}>
                    {level.label}
                  </option>
                ))}
              </select>
              {formErrors.riskLevel && (
                <p className="rr-driver-field-error" role="alert">
                  {formErrors.riskLevel}
                </p>
              )}
            </div>
          </div>
        </div>

        <div className="rr-driver-divider" aria-hidden="true" />

        {/* Section C: Destination Selection (Synced with Map Markers & Search) */}
        <div className="rr-driver-section">
          <h3 className="rr-driver-subsection">Destination Selection</h3>
          <div className="rr-driver-field">
            <label htmlFor="destination-hospital" className="rr-driver-label">
              Destination Hospital{' '}
              <span className="rr-driver-required" aria-hidden="true">
                *
              </span>
            </label>
            <select
              id="destination-hospital"
              name="destinationName"
              className={`rr-driver-select ${
                formErrors.destinationName ? 'rr-driver-input-error' : ''
              }`}
              value={selectedValue}
              onChange={handleHospitalDropdownChange}
              disabled={disabled}
              required
            >
              <option value="">Select destination hospital</option>
              {dropdownHospitals.map((hospital) => (
                <option key={hospital.id || hospital.name} value={hospital.name}>
                  {hospital.name}
                </option>
              ))}
            </select>
            {formErrors.destinationName && (
              <p className="rr-driver-field-error" role="alert">
                {formErrors.destinationName}
              </p>
            )}
          </div>

          {selectedHospital &&
            isValidCoordinatePair(selectedHospital.lat, selectedHospital.lon) && (
              <div className="rr-driver-dest-summary">
                <span className="rr-driver-dest-name">
                  {selectedHospital.name}
                </span>
                <span className="rr-driver-dest-coords rr-sos-mono">
                  {selectedHospital.lat.toFixed(4)},{' '}
                  {selectedHospital.lon.toFixed(4)}
                </span>
              </div>
            )}
        </div>

        {!disabled && onSaveAndContinue && (
          <div className="rr-driver-panel-footer">
            <button
              type="button"
              className="rr-driver-continue-btn"
              onClick={onSaveAndContinue}
            >
              Save Details &amp; View Map
            </button>
          </div>
        )}
      </div>
    </section>
  );
}
