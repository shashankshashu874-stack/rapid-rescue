import { useState, useRef, useEffect } from 'react';

export default function HospitalSearch({
  hospitals,
  selectedHospital,
  isLoadingHospitals,
  hospitalSource,
  hospitalError,
  overpassCooldownSeconds,
  searchInputRef,
  onSelectHospital,
  onRetryHospitals,
}) {
  const [query, setQuery] = useState('');
  const [isOpen, setIsOpen] = useState(false);
  const wrapperRef = useRef(null);

  useEffect(() => {
    if (selectedHospital) {
      setQuery(selectedHospital.name);
    } else {
      setQuery('');
    }
  }, [selectedHospital]);

  useEffect(() => {
    function handleOutsidePointer(event) {
      if (wrapperRef.current && !wrapperRef.current.contains(event.target)) {
        setIsOpen(false);
      }
    }

    document.addEventListener('mousedown', handleOutsidePointer);
    document.addEventListener('touchstart', handleOutsidePointer);
    return () => {
      document.removeEventListener('mousedown', handleOutsidePointer);
      document.removeEventListener('touchstart', handleOutsidePointer);
    };
  }, []);

  const normalizedQuery = query.trim().toLowerCase();
  const filteredHospitals = hospitals.filter((hospital) => {
    if (!normalizedQuery) {
      return true;
    }
    const nameMatch = hospital.name.toLowerCase().includes(normalizedQuery);
    const addressMatch =
      hospital.address &&
      hospital.address.toLowerCase().includes(normalizedQuery);
    return nameMatch || addressMatch;
  });

  function handleSelect(hospital) {
    setQuery(hospital.name);
    setIsOpen(false);
    onSelectHospital(hospital);
  }

  function handleClear() {
    setQuery('');
    onSelectHospital(null);
    setIsOpen(true);
  }

  function handleKeyDown(event) {
    if (event.key === 'Escape') {
      setIsOpen(false);
    } else if (event.key === 'Enter' && isOpen && filteredHospitals.length > 0) {
      event.preventDefault();
      handleSelect(filteredHospitals[0]);
    }
  }

  const isRetryDisabled = isLoadingHospitals || overpassCooldownSeconds > 0;
  const retryLabel =
    overpassCooldownSeconds > 0
      ? `Wait ${overpassCooldownSeconds}s`
      : 'Retry';

  const dropdownMeta = isLoadingHospitals
    ? 'Loading Bengaluru hospitals from OpenStreetMap...'
    : hospitalSource === 'fallback'
      ? `Fallback list · ${filteredHospitals.length} Bengaluru hospitals`
      : `Live OpenStreetMap · ${filteredHospitals.length} Bengaluru hospitals`;

  return (
    <div className="rr-map-topbar" role="search" aria-label="Hospital search">
      <div className="rr-search-bar-shell" ref={wrapperRef}>
        <div className="rr-search-field">
          <span className="rr-search-icon" aria-hidden="true">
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
            ref={searchInputRef}
            type="text"
            className="rr-search-input"
            placeholder="Search hospital or destination"
            value={query}
            onFocus={() => setIsOpen(true)}
            onChange={(event) => {
              setQuery(event.target.value);
              setIsOpen(true);
            }}
            onKeyDown={handleKeyDown}
            aria-label="Search hospital or destination"
            aria-expanded={isOpen}
            aria-controls="rr-hospital-listbox"
            autoComplete="off"
          />

          {query && (
            <button
              type="button"
              className="rr-search-clear"
              onClick={handleClear}
              aria-label="Clear search"
            >
              <svg
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.4"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <line x1="18" y1="6" x2="6" y2="18" />
                <line x1="6" y1="6" x2="18" y2="18" />
              </svg>
            </button>
          )}
        </div>

        {isOpen && (
          <div className="rr-search-dropdown-wrap">
            <div className="rr-search-dropdown-meta">{dropdownMeta}</div>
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
                        onClick={() => handleSelect(hospital)}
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
