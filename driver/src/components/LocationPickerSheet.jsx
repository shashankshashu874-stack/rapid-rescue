import { useState, useEffect, useRef, useMemo } from 'react';
import { BENGALURU_DEMO_ORIGIN } from '../data/bengaluruHospitals.js';
import { searchGlobalLocations } from '../services/locationSearchService.js';

export default function LocationPickerSheet({
  mode, // 'source' | 'destination' | null
  driverOrigin,
  selectedHospital,
  hospitals,
  isLoadingHospitals,
  hospitalSource,
  hospitalError,
  overpassCooldownSeconds,
  recentSources,
  recentDestinations,
  isLocatingDriver,
  gpsError,
  onSelectLocation,
  onClearLocation,
  onUseCurrentLocation,
  onUseDemoOrigin,
  onStartMapPick,
  onClearRecents,
  onRetryHospitals,
  onClose,
}) {
  const isOpen = mode === 'source' || mode === 'destination';
  const isSourceMode = mode === 'source';

  const [query, setQuery] = useState('');
  const [globalResults, setGlobalResults] = useState([]);
  const [isSearching, setIsSearching] = useState(false);
  const [searchError, setSearchError] = useState('');
  const [searchRetryTick, setSearchRetryTick] = useState(0);
  const inputRef = useRef(null);

  // Reset search field and auto-focus when modal opens
  useEffect(() => {
    if (!isOpen) {
      return undefined;
    }

    setQuery('');
    setGlobalResults([]);
    setIsSearching(false);
    setSearchError('');

    const focusTimer = setTimeout(() => {
      if (inputRef.current) {
        inputRef.current.focus();
      }
    }, 60);

    function handleKeyDown(event) {
      if (event.key === 'Escape') {
        onClose();
      }
    }

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      clearTimeout(focusTimer);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, mode, onClose]);

  // Debounced global geocoding search (NOT restricted to Bengaluru)
  useEffect(() => {
    if (!isOpen) {
      return undefined;
    }

    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setGlobalResults([]);
      setIsSearching(false);
      setSearchError('');
      return undefined;
    }

    const controller = new AbortController();
    let isActive = true;

    const timerId = setTimeout(async () => {
      setIsSearching(true);
      setSearchError('');

      try {
        const results = await searchGlobalLocations(trimmed, {
          signal: controller.signal,
          prioritizeHospitals: !isSourceMode,
        });
        if (!isActive) return;
        setGlobalResults(results);
        setSearchError('');
      } catch (error) {
        if (!isActive || error.name === 'AbortError') return;
        setGlobalResults([]);
        setSearchError(
          error.message || 'Unable to search locations right now.'
        );
      } finally {
        if (isActive) {
          setIsSearching(false);
        }
      }
    }, 420);

    return () => {
      isActive = false;
      clearTimeout(timerId);
      controller.abort();
    };
  }, [isOpen, query, isSourceMode, searchRetryTick]);

  // Matching nearby OSM hospitals discovered around the active source/map area (destination mode)
  const matchingLocalHospitals = useMemo(() => {
    if (isSourceMode) {
      return [];
    }
    const trimmed = query.trim().toLowerCase();
    if (!trimmed) {
      return hospitals;
    }
    return hospitals.filter((hospital) => {
      const nameMatch = hospital.name.toLowerCase().includes(trimmed);
      const addrMatch =
        hospital.address && hospital.address.toLowerCase().includes(trimmed);
      return nameMatch || addrMatch;
    });
  }, [isSourceMode, query, hospitals]);

  // Combine nearby discovered hospital matches + global geocoded results without duplicates
  const mergedDestinationResults = useMemo(() => {
    if (isSourceMode) {
      return globalResults;
    }

    const seenCoords = new Set();
    const combined = [];

    for (const hosp of matchingLocalHospitals) {
      const coordKey = `${hosp.lat.toFixed(4)}|${hosp.lon.toFixed(4)}`;
      if (seenCoords.has(coordKey)) continue;
      seenCoords.add(coordKey);
      combined.push({
        ...hosp,
        isHospital: true,
        categoryLabel:
          hosp.source === 'demo'
            ? 'Demo Mode Hospital'
            : 'Nearby OSM Hospital',
      });
    }

    for (const item of globalResults) {
      const coordKey = `${item.lat.toFixed(4)}|${item.lon.toFixed(4)}`;
      if (seenCoords.has(coordKey)) continue;
      seenCoords.add(coordKey);
      combined.push({
        ...item,
        categoryLabel: item.isHospital
          ? 'Verified OSM Hospital'
          : 'Global Place',
      });
    }

    return combined;
  }, [isSourceMode, matchingLocalHospitals, globalResults]);

  if (!isOpen) {
    return null;
  }

  const trimmedQuery = query.trim();
  const isSearchActive = trimmedQuery.length >= 2;
  const activeSelection = isSourceMode ? driverOrigin : selectedHospital;
  const recentList = isSourceMode ? recentSources : recentDestinations;

  const isRetryDisabled = isLoadingHospitals || overpassCooldownSeconds > 0;
  const retryLabel =
    overpassCooldownSeconds > 0
      ? `Wait ${overpassCooldownSeconds}s`
      : 'Retry';

  function handlePickItem(item) {
    onSelectLocation(mode, item);
    onClose();
  }

  async function handlePickGPS() {
    const succeeded = await onUseCurrentLocation();
    if (succeeded) {
      onClose();
    }
  }

  function handlePickDemo() {
    onUseDemoOrigin();
    onClose();
  }

  function handleChooseOnMap() {
    onStartMapPick(mode);
  }

  function handleClearCurrent() {
    onClearLocation(mode);
    onClose();
  }

  function handleSearchKeyDown(event) {
    if (event.key === 'Enter' && isSearchActive) {
      const firstResult = isSourceMode
        ? globalResults[0]
        : mergedDestinationResults[0];
      if (firstResult) {
        event.preventDefault();
        handlePickItem(firstResult);
      }
    }
  }

  const displayResults = isSourceMode
    ? globalResults.map((item) => ({
        ...item,
        categoryLabel: item.isHospital
          ? 'Verified OSM Hospital'
          : 'Global Place',
      }))
    : mergedDestinationResults;

  return (
    <div
      className="rr-picker-backdrop"
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        className="rr-picker-sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby="rr-picker-title"
      >
        {/* Top Bar with Back Arrow + Search Input */}
        <div className="rr-picker-header">
          <div className="rr-picker-title-row">
            <button
              type="button"
              className="rr-picker-back-btn"
              onClick={onClose}
              aria-label="Close location search"
            >
              <svg
                width="20"
                height="20"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.3"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <line x1="19" y1="12" x2="5" y2="12" />
                <polyline points="12 19 5 12 12 5" />
              </svg>
            </button>

            <h2 id="rr-picker-title" className="rr-picker-title">
              {isSourceMode ? 'Choose Starting Location' : 'Choose Destination'}
            </h2>

            {activeSelection && (
              <button
                type="button"
                className="rr-picker-text-btn"
                onClick={handleClearCurrent}
              >
                Clear
              </button>
            )}
          </div>

          <div className="rr-picker-search-wrap">
            <span className="rr-picker-search-icon" aria-hidden="true">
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
                <circle cx="11" cy="11" r="7" />
                <line x1="20" y1="20" x2="16.65" y2="16.65" />
              </svg>
            </span>

            <input
              ref={inputRef}
              type="text"
              className="rr-picker-search-input"
              placeholder={
                isSourceMode
                  ? 'Search any country, city, town, street, or address worldwide'
                  : 'Search any hospital, city, landmark, or address worldwide'
              }
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={handleSearchKeyDown}
              aria-label={
                isSourceMode
                  ? 'Search starting location'
                  : 'Search destination or hospital'
              }
              autoComplete="off"
            />

            {query && (
              <button
                type="button"
                className="rr-picker-clear-input"
                onClick={() => {
                  setQuery('');
                  setGlobalResults([]);
                  setSearchError('');
                  if (inputRef.current) {
                    inputRef.current.focus();
                  }
                }}
                aria-label="Clear search query"
              >
                <svg
                  width="16"
                  height="16"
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

        {/* Scrollable Picker Content */}
        <div className="rr-picker-body">
          {/* Quick Selection Actions */}
          <div className="rr-picker-actions-section">
            {isSourceMode && (
              <button
                type="button"
                className="rr-picker-action-row"
                onClick={handlePickGPS}
                disabled={isLocatingDriver}
              >
                <span className="rr-picker-action-icon rr-picker-icon-gps" aria-hidden="true">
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
                    <circle cx="12" cy="12" r="4" />
                    <line x1="12" y1="2" x2="12" y2="6" />
                    <line x1="12" y1="18" x2="12" y2="22" />
                    <line x1="2" y1="12" x2="6" y2="12" />
                    <line x1="18" y1="12" x2="22" y2="12" />
                  </svg>
                </span>
                <span className="rr-picker-row-content">
                  <span className="rr-picker-row-title">
                    {isLocatingDriver
                      ? 'Locating current GPS...'
                      : 'Use My Current Location'}
                  </span>
                  <span className="rr-picker-row-sub">
                    Obtain real GPS coordinates from your device
                  </span>
                </span>
              </button>
            )}

            <button
              type="button"
              className="rr-picker-action-row"
              onClick={handleChooseOnMap}
            >
              <span className="rr-picker-action-icon rr-picker-icon-map" aria-hidden="true">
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
                  <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z" />
                  <circle cx="12" cy="10" r="3" />
                </svg>
              </span>
              <span className="rr-picker-row-content">
                <span className="rr-picker-row-title">Choose on Map</span>
                <span className="rr-picker-row-sub">
                  {isSourceMode
                    ? 'Tap anywhere on the map to pin your starting point'
                    : 'Tap anywhere on the map to pin your destination'}
                </span>
              </span>
            </button>

            {isSourceMode && (
              <button
                type="button"
                className="rr-picker-action-row"
                onClick={handlePickDemo}
              >
                <span className="rr-picker-action-icon rr-picker-icon-demo" aria-hidden="true">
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
                    <polygon points="3 11 22 2 13 21 11 13 3 11" />
                  </svg>
                </span>
                <span className="rr-picker-row-content">
                  <span className="rr-picker-row-title">
                    Bengaluru Demo Starting Point (Optional)
                  </span>
                  <span className="rr-picker-row-sub">
                    Optional Demo Mode · {BENGALURU_DEMO_ORIGIN.lat.toFixed(4)},{' '}
                    {BENGALURU_DEMO_ORIGIN.lon.toFixed(4)}
                  </span>
                </span>
              </button>
            )}

            {isSourceMode && gpsError && (
              <p className="rr-picker-inline-error" role="alert">
                {gpsError}
              </p>
            )}
          </div>

          {/* Active Global Search Results */}
          {isSearchActive ? (
            <div className="rr-picker-section">
              <div className="rr-picker-section-head">
                <span className="rr-picker-section-title">
                  {isSourceMode ? 'Search Results' : 'Hospitals & Places'}
                </span>
                {isSearching && (
                  <span className="rr-picker-loading-inline">
                    <span className="rr-spinner" aria-hidden="true" />
                    <span>Searching...</span>
                  </span>
                )}
              </div>

              {searchError && (
                <div className="rr-picker-inline-error" role="alert">
                  <span>{searchError}</span>
                  <button
                    type="button"
                    className="rr-picker-text-btn"
                    onClick={() => setSearchRetryTick((prev) => prev + 1)}
                    disabled={isSearching}
                  >
                    Retry
                  </button>
                </div>
              )}

              {displayResults.length > 0 ? (
                <ul className="rr-picker-list" role="listbox">
                  {displayResults.map((item) => (
                    <li key={item.id} role="option">
                      <button
                        type="button"
                        className="rr-picker-result-row"
                        onClick={() => handlePickItem(item)}
                      >
                        <div className="rr-picker-row-content">
                          <span className="rr-picker-row-title">
                            {item.name}
                          </span>
                          <span className="rr-picker-row-sub">
                            {item.address}
                          </span>
                          <span
                            className={`rr-picker-row-kind ${
                              item.isHospital
                                ? item.source === 'demo'
                                  ? 'rr-picker-kind-fallback'
                                  : 'rr-picker-kind-hospital'
                                : 'rr-picker-kind-place'
                            }`}
                          >
                            {item.categoryLabel} · {item.lat.toFixed(4)},{' '}
                            {item.lon.toFixed(4)}
                          </span>
                        </div>
                      </button>
                    </li>
                  ))}
                </ul>
              ) : !isSearching && !searchError ? (
                <p className="rr-picker-empty">
                  No matching locations found for &ldquo;{trimmedQuery}&rdquo;.
                  Try another country, city, hospital, or street address.
                </p>
              ) : null}
            </div>
          ) : (
            <>
              {/* Recent Locations */}
              {recentList.length > 0 && (
                <div className="rr-picker-section">
                  <div className="rr-picker-section-head">
                    <span className="rr-picker-section-title">
                      {isSourceMode
                        ? 'Recent Starting Locations'
                        : 'Recent Destinations'}
                    </span>
                    <button
                      type="button"
                      className="rr-picker-text-btn"
                      onClick={() => onClearRecents(mode)}
                    >
                      Clear
                    </button>
                  </div>

                  <ul className="rr-picker-list">
                    {recentList.map((item) => (
                      <li key={item.id}>
                        <button
                          type="button"
                          className="rr-picker-result-row"
                          onClick={() => handlePickItem(item)}
                        >
                          <div className="rr-picker-row-content">
                            <span className="rr-picker-row-title">
                              {item.name}
                            </span>
                            {item.address && (
                              <span className="rr-picker-row-sub">
                                {item.address}
                              </span>
                            )}
                            <span className="rr-picker-row-kind rr-picker-kind-place">
                              {item.isHospital
                                ? 'Verified OSM Hospital'
                                : item.isDemo
                                  ? 'Demo Start'
                                  : 'Recent location'}{' '}
                              · {item.lat.toFixed(4)}, {item.lon.toFixed(4)}
                            </span>
                          </div>
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Nearby Hospitals Discovered Around Selected Source / Map Area */}
              {!isSourceMode && (
                <div className="rr-picker-section">
                  <div className="rr-picker-section-head">
                    <span className="rr-picker-section-title">
                      {isLoadingHospitals
                        ? 'Searching Nearby Hospitals...'
                        : hospitalSource === 'demo'
                          ? `Demo Mode Hospitals (${hospitals.length})`
                          : hospitals.length > 0
                            ? `Nearby OpenStreetMap Hospitals (${hospitals.length})`
                            : 'Nearby Hospitals'}
                    </span>
                    {(hospitalError || hospitalSource === 'empty') && (
                      <button
                        type="button"
                        className="rr-picker-text-btn"
                        onClick={onRetryHospitals}
                        disabled={isRetryDisabled}
                      >
                        {retryLabel}
                      </button>
                    )}
                  </div>

                  {hospitalError && (
                    <p className="rr-picker-inline-error" role="alert">
                      {hospitalError}
                    </p>
                  )}

                  {hospitals.length > 0 ? (
                    <ul className="rr-picker-list">
                      {hospitals.map((hospital) => (
                        <li key={hospital.id}>
                          <button
                            type="button"
                            className="rr-picker-result-row"
                            onClick={() =>
                              handlePickItem({
                                ...hospital,
                                isHospital: true,
                              })
                            }
                          >
                            <div className="rr-picker-row-content">
                              <span className="rr-picker-row-title">
                                {hospital.name}
                              </span>
                              {hospital.address && (
                                <span className="rr-picker-row-sub">
                                  {hospital.address}
                                </span>
                              )}
                              <span
                                className={`rr-picker-row-kind ${
                                  hospital.source === 'demo'
                                    ? 'rr-picker-kind-fallback'
                                    : 'rr-picker-kind-hospital'
                                }`}
                              >
                                {hospital.source === 'demo'
                                  ? 'Demo Mode Hospital'
                                  : Number.isFinite(hospital.distanceMeters)
                                    ? `Nearby OSM Hospital · ${(hospital.distanceMeters / 1000).toFixed(1)} km`
                                    : 'Verified OSM Hospital'}{' '}
                                · {hospital.lat.toFixed(4)},{' '}
                                {hospital.lon.toFixed(4)}
                              </span>
                            </div>
                          </button>
                        </li>
                      ))}
                    </ul>
                  ) : !hospitalError ? (
                    <p className="rr-picker-empty">
                      {isLoadingHospitals
                        ? 'Fetching nearby hospitals from OpenStreetMap...'
                        : hospitalSource === 'empty'
                          ? 'No hospitals found near this location. Search above to choose any hospital or destination worldwide.'
                          : 'Select a starting location or type above to search any hospital or destination worldwide.'}
                    </p>
                  ) : null}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
