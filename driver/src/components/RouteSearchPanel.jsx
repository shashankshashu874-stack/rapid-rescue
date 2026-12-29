import { useState, useRef, useEffect } from 'react';
import { BENGALURU_DEMO_ORIGIN } from '../data/bengaluruHospitals.js';
import { searchBengaluruLocations } from '../services/locationSearchService.js';

export default function RouteSearchPanel({
  driverOrigin,
  selectedHospital,
  hospitals,
  isLoadingHospitals,
  hospitalSource,
  hospitalError,
  overpassCooldownSeconds,
  isLocatingDriver,
  activeEmergency,
  isSubmittingSOS,
  sourceInputRef,
  destinationInputRef,
  onSelectSource,
  onSelectDestination,
  onUseCurrentLocation,
  onUseDemoOrigin,
  onSwapEndpoints,
  onRetryHospitals,
  onPressSOS,
}) {
  const [sourceQuery, setSourceQuery] = useState('');
  const [destQuery, setDestQuery] = useState('');
  const [activeDropdown, setActiveDropdown] = useState(null); // 'source' | 'destination' | null

  // Live Bengaluru place search state (Nominatim)
  const [sourceResults, setSourceResults] = useState([]);
  const [isSearchingSource, setIsSearchingSource] = useState(false);
  const [sourceSearchError, setSourceSearchError] = useState('');

  const panelRef = useRef(null);

  const selectedSourceName = driverOrigin
    ? driverOrigin.name || driverOrigin.label || 'Selected Location'
    : '';

  // Keep Source input text synced with selected source state
  useEffect(() => {
    setSourceQuery(selectedSourceName);
  }, [selectedSourceName]);

  // Keep Destination input text synced with selected hospital state
  useEffect(() => {
    if (selectedHospital) {
      setDestQuery(selectedHospital.name);
    } else {
      setDestQuery('');
    }
  }, [selectedHospital]);

  // Close dropdown on outside click/touch
  useEffect(() => {
    function handleOutsidePointer(event) {
      if (panelRef.current && !panelRef.current.contains(event.target)) {
        setActiveDropdown(null);
      }
    }

    document.addEventListener('mousedown', handleOutsidePointer);
    document.addEventListener('touchstart', handleOutsidePointer);
    return () => {
      document.removeEventListener('mousedown', handleOutsidePointer);
      document.removeEventListener('touchstart', handleOutsidePointer);
    };
  }, []);

  // Debounced OpenStreetMap Nominatim search for Bengaluru starting locations
  useEffect(() => {
    if (activeDropdown !== 'source') {
      return undefined;
    }

    const trimmed = sourceQuery.trim();
    const isUneditedSelection =
      Boolean(selectedSourceName) && trimmed === selectedSourceName;

    if (trimmed.length < 2 || isUneditedSelection) {
      setSourceResults([]);
      setIsSearchingSource(false);
      setSourceSearchError('');
      return undefined;
    }

    const controller = new AbortController();
    let isActive = true;

    const timerId = setTimeout(async () => {
      setIsSearchingSource(true);
      setSourceSearchError('');

      try {
        const places = await searchBengaluruLocations(trimmed, {
          signal: controller.signal,
        });
        if (!isActive) return;
        setSourceResults(places);
        setSourceSearchError('');
      } catch (error) {
        if (!isActive || error.name === 'AbortError') return;
        setSourceResults([]);
        setSourceSearchError(
          error.message || 'Unable to search Bengaluru locations right now.'
        );
      } finally {
        if (isActive) {
          setIsSearchingSource(false);
        }
      }
    }, 360);

    return () => {
      isActive = false;
      clearTimeout(timerId);
      controller.abort();
    };
  }, [activeDropdown, sourceQuery, selectedSourceName]);

  // Filter Bengaluru hospitals for Destination dropdown
  const normalizedDestQuery = destQuery.trim().toLowerCase();
  const isUneditedHospital =
    Boolean(selectedHospital) &&
    destQuery.trim() === selectedHospital.name.trim();

  const filteredHospitals = hospitals.filter((hospital) => {
    if (!normalizedDestQuery || isUneditedHospital) {
      return true;
    }
    const nameMatch = hospital.name.toLowerCase().includes(normalizedDestQuery);
    const addressMatch =
      hospital.address &&
      hospital.address.toLowerCase().includes(normalizedDestQuery);
    return nameMatch || addressMatch;
  });

  function handlePickSourcePlace(place) {
    setSourceQuery(place.name);
    setActiveDropdown(null);
    onSelectSource(place);
  }

  async function handlePickCurrentGPS() {
    const succeeded = await onUseCurrentLocation();
    if (succeeded) {
      setActiveDropdown(null);
    }
  }

  function handlePickDemoFromList() {
    onUseDemoOrigin();
    setActiveDropdown(null);
  }

  function handleClearSource() {
    setSourceQuery('');
    setSourceResults([]);
    setSourceSearchError('');
    onSelectSource(null);
    setActiveDropdown('source');
    if (sourceInputRef && sourceInputRef.current) {
      sourceInputRef.current.focus();
    }
  }

  function handlePickDestination(hospital) {
    setDestQuery(hospital.name);
    setActiveDropdown(null);
    onSelectDestination(hospital);
  }

  function handleClearDestination() {
    setDestQuery('');
    onSelectDestination(null);
    setActiveDropdown('destination');
    if (destinationInputRef && destinationInputRef.current) {
      destinationInputRef.current.focus();
    }
  }

  function handleSourceKeyDown(event) {
    if (event.key === 'Escape') {
      setActiveDropdown(null);
    } else if (
      event.key === 'Enter' &&
      activeDropdown === 'source' &&
      sourceResults.length > 0
    ) {
      event.preventDefault();
      handlePickSourcePlace(sourceResults[0]);
    }
  }

  function handleDestinationKeyDown(event) {
    if (event.key === 'Escape') {
      setActiveDropdown(null);
    } else if (
      event.key === 'Enter' &&
      activeDropdown === 'destination' &&
      filteredHospitals.length > 0
    ) {
      event.preventDefault();
      handlePickDestination(filteredHospitals[0]);
    }
  }

  const isDemoActive = Boolean(driverOrigin && driverOrigin.isDemo);
  const canSwap = Boolean(driverOrigin && selectedHospital && !activeEmergency);
  const isRetryDisabled = isLoadingHospitals || overpassCooldownSeconds > 0;
  const retryLabel =
    overpassCooldownSeconds > 0
      ? `Wait ${overpassCooldownSeconds}s`
      : 'Retry';

  const hospitalDropdownMeta = isLoadingHospitals
    ? 'Loading Bengaluru hospitals from OpenStreetMap...'
    : hospitalSource === 'fallback'
      ? `Fallback list · ${filteredHospitals.length} Bengaluru hospitals`
      : `Live OpenStreetMap · ${filteredHospitals.length} Bengaluru hospitals`;

  const trimmedSource = sourceQuery.trim();
  const isSourceSearchActive =
    trimmedSource.length >= 2 && trimmedSource !== selectedSourceName;

  return (
    <div
      className="rr-map-topbar"
      role="search"
      aria-label="Route source and destination search"
      ref={panelRef}
    >
      {/* Combined Google Maps-style Source & Destination Panel */}
      <div className="rr-route-panel-shell">
        <div className="rr-route-panel-card">
          {/* Left Icon Column with Connecting Vertical Line */}
          <div className="rr-route-track" aria-hidden="true">
            <span className="rr-route-icon-source">
              <span className="rr-route-icon-source-dot" />
            </span>
            <span className="rr-route-track-line" />
            <span className="rr-route-icon-dest">
              <svg
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="currentColor"
              >
                <path d="M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7zm0 9.5a2.5 2.5 0 1 1 0-5 2.5 2.5 0 0 1 0 5z" />
              </svg>
            </span>
          </div>

          {/* Center Stacked Inputs */}
          <div className="rr-route-inputs">
            {/* Source Input */}
            <div className="rr-route-input-row">
              <input
                ref={sourceInputRef}
                type="text"
                className="rr-route-input"
                placeholder="Choose starting location"
                value={sourceQuery}
                onFocus={() => setActiveDropdown('source')}
                onChange={(event) => {
                  setSourceQuery(event.target.value);
                  setActiveDropdown('source');
                }}
                onKeyDown={handleSourceKeyDown}
                aria-label="Choose starting location"
                aria-expanded={activeDropdown === 'source'}
                aria-controls="rr-source-listbox"
                autoComplete="off"
              />
              {(sourceQuery || driverOrigin) && (
                <button
                  type="button"
                  className="rr-route-clear-btn"
                  onClick={handleClearSource}
                  aria-label="Clear starting location"
                >
                  <svg
                    width="15"
                    height="15"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.4"
                    strokeLinecap="round"
                  >
                    <line x1="18" y1="6" x2="6" y2="18" />
                    <line x1="6" y1="6" x2="18" y2="18" />
                  </svg>
                </button>
              )}
            </div>

            <div className="rr-route-input-divider" aria-hidden="true" />

            {/* Destination Input */}
            <div className="rr-route-input-row">
              <input
                ref={destinationInputRef}
                type="text"
                className="rr-route-input"
                placeholder="Choose destination hospital"
                value={destQuery}
                onFocus={() => setActiveDropdown('destination')}
                onChange={(event) => {
                  setDestQuery(event.target.value);
                  setActiveDropdown('destination');
                }}
                onKeyDown={handleDestinationKeyDown}
                aria-label="Choose destination hospital"
                aria-expanded={activeDropdown === 'destination'}
                aria-controls="rr-hospital-listbox"
                autoComplete="off"
              />
              {(destQuery || selectedHospital) && (
                <button
                  type="button"
                  className="rr-route-clear-btn"
                  onClick={handleClearDestination}
                  aria-label="Clear destination hospital"
                >
                  <svg
                    width="15"
                    height="15"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.4"
                    strokeLinecap="round"
                  >
                    <line x1="18" y1="6" x2="6" y2="18" />
                    <line x1="6" y1="6" x2="18" y2="18" />
                  </svg>
                </button>
              )}
            </div>
          </div>

          {/* Right Swap Control */}
          <button
            type="button"
            className="rr-route-swap-btn"
            onClick={onSwapEndpoints}
            disabled={!canSwap}
            aria-label="Swap starting location and destination"
            title="Swap source and destination"
          >
            <svg
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M7 16V4m0 0-4 4m4-4 4 4" />
              <path d="M17 8v12m0 0 4-4m-4 4-4-4" />
            </svg>
          </button>
        </div>

        {/* Source Dropdown */}
        {activeDropdown === 'source' && (
          <div className="rr-search-dropdown-wrap" id="rr-source-listbox">
            <div className="rr-search-dropdown-meta">
              Starting location · Bengaluru
            </div>

            <div className="rr-source-quick-list">
              <button
                type="button"
                className="rr-search-option rr-source-action-option"
                onClick={handlePickCurrentGPS}
                disabled={isLocatingDriver}
              >
                <div className="rr-search-option-main">
                  <span className="rr-search-option-name rr-source-gps-label">
                    {isLocatingDriver
                      ? 'Locating current GPS...'
                      : 'Use My Location'}
                  </span>
                  <span className="rr-search-option-address">
                    Obtain real device GPS coordinates
                  </span>
                </div>
                <span className="rr-search-option-coords">GPS</span>
              </button>

              <button
                type="button"
                className="rr-search-option rr-source-action-option"
                onClick={handlePickDemoFromList}
              >
                <div className="rr-search-option-main">
                  <span className="rr-search-option-name">
                    {BENGALURU_DEMO_ORIGIN.label}
                  </span>
                  <span className="rr-search-option-address">
                    Configured Bengaluru demonstration starting point
                  </span>
                </div>
                <span className="rr-search-option-coords">
                  {BENGALURU_DEMO_ORIGIN.lat.toFixed(4)},{' '}
                  {BENGALURU_DEMO_ORIGIN.lon.toFixed(4)}
                </span>
              </button>
            </div>

            <ul
              className="rr-search-dropdown rr-source-results-list"
              role="listbox"
              aria-label="Bengaluru starting location search results"
            >
              {isSearchingSource ? (
                <li className="rr-search-empty">
                  Searching Bengaluru locations...
                </li>
              ) : sourceSearchError ? (
                <li className="rr-search-empty rr-search-empty-error">
                  {sourceSearchError}
                </li>
              ) : isSourceSearchActive && sourceResults.length > 0 ? (
                sourceResults.map((place) => (
                  <li key={place.id} role="option">
                    <button
                      type="button"
                      className="rr-search-option"
                      onClick={() => handlePickSourcePlace(place)}
                    >
                      <div className="rr-search-option-main">
                        <span className="rr-search-option-name">
                          {place.name}
                        </span>
                        <span className="rr-search-option-address">
                          {place.address}
                        </span>
                      </div>
                      <span className="rr-search-option-coords">
                        {place.lat.toFixed(4)}, {place.lon.toFixed(4)}
                      </span>
                    </button>
                  </li>
                ))
              ) : isSourceSearchActive ? (
                <li className="rr-search-empty">
                  No matching location found in Bengaluru
                </li>
              ) : (
                <li className="rr-search-empty">
                  Type an area, road, or landmark in Bengaluru to search
                </li>
              )}
            </ul>
          </div>
        )}

        {/* Destination Hospital Dropdown */}
        {activeDropdown === 'destination' && (
          <div className="rr-search-dropdown-wrap">
            <div className="rr-search-dropdown-meta">{hospitalDropdownMeta}</div>
            <ul
              id="rr-hospital-listbox"
              className="rr-search-dropdown"
              role="listbox"
              aria-label="Bengaluru hospitals"
            >
              {isLoadingHospitals && hospitals.length === 0 ? (
                <li className="rr-search-empty">
                  Loading Bengaluru hospitals...
                </li>
              ) : filteredHospitals.length > 0 ? (
                filteredHospitals.map((hospital) => {
                  const isSelected =
                    selectedHospital && selectedHospital.id === hospital.id;
                  return (
                    <li
                      key={hospital.id}
                      role="option"
                      aria-selected={Boolean(isSelected)}
                    >
                      <button
                        type="button"
                        className={`rr-search-option ${
                          isSelected ? 'rr-search-option-active' : ''
                        }`}
                        onClick={() => handlePickDestination(hospital)}
                      >
                        <div className="rr-search-option-main">
                          <span className="rr-search-option-name">
                            {hospital.name}
                          </span>
                          {hospital.address && (
                            <span className="rr-search-option-address">
                              {hospital.address}
                            </span>
                          )}
                        </div>
                        <span className="rr-search-option-coords">
                          {hospital.lat.toFixed(4)}, {hospital.lon.toFixed(4)}
                        </span>
                      </button>
                    </li>
                  );
                })
              ) : (
                <li className="rr-search-empty">
                  No matching hospital found in Bengaluru
                </li>
              )}
            </ul>
          </div>
        )}
      </div>

      {/* DEMO START Button directly below the combined Source/Destination panel */}
      <div className="rr-top-action-stack">
        <button
          type="button"
          className={`rr-demo-start-btn ${
            isDemoActive ? 'rr-demo-start-btn-active' : ''
          }`}
          onClick={onUseDemoOrigin}
          disabled={Boolean(activeEmergency)}
        >
          <span className="rr-demo-start-label">DEMO START</span>
          <span className="rr-demo-start-meta">
            {isDemoActive
              ? 'DEMO MODE ACTIVE'
              : `${BENGALURU_DEMO_ORIGIN.lat.toFixed(4)}, ${BENGALURU_DEMO_ORIGIN.lon.toFixed(4)}`}
          </span>
        </button>

        {/* Large Red SOS EMERGENCY Button directly below DEMO START */}
        <button
          type="button"
          className="rr-sos-trigger-btn"
          onClick={onPressSOS}
          disabled={Boolean(activeEmergency) || isSubmittingSOS}
          aria-label="SOS Emergency"
        >
          <span className="rr-sos-trigger-icon" aria-hidden="true">
            <svg
              width="20"
              height="20"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.4"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0Z" />
              <line x1="12" y1="9" x2="12" y2="13" />
              <line x1="12" y1="17" x2="12.01" y2="17" />
            </svg>
          </span>
          <span className="rr-sos-trigger-label">
            {activeEmergency
              ? `ACTIVE EMERGENCY · ID ${activeEmergency.emergencyId}`
              : 'SOS EMERGENCY'}
          </span>
        </button>
      </div>

      {hospitalError && (
        <div className="rr-inline-notice" role="status">
          <span className="rr-inline-notice-text">{hospitalError}</span>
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
  );
}
