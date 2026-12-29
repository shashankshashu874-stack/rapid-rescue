import { useEffect, useMemo, useState } from 'react';
import { searchGlobalLocations } from '../services/locationSearchService.js';
import { haversineDistanceMeters } from '../utils/routeSimulation.js';

const LONGEST_LIST = 8;

/**
 * A text box for any address. The driver types, and picks a place from the list.
 * near = places that are shown first (hospitals around the start).
 * around = sort the found places by their distance to this place.
 */
export default function AddressField({
  id,
  label,
  placeholder,
  value,
  near = [],
  around = null,
  hospitalsFirst = false,
  error,
  disabled,
  onSelect,
}) {
  const [text, setText] = useState(null); // null = not typing, show the chosen place
  const [isOpen, setIsOpen] = useState(false);
  const [found, setFound] = useState([]);
  const [message, setMessage] = useState('');
  const query = (text ?? '').trim();

  // Search 0.4 seconds after the last letter
  useEffect(() => {
    setFound([]);
    setMessage('');
    if (query.length < 2) {
      return undefined;
    }
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setMessage('Searching...');
      try {
        const places = await searchGlobalLocations(query, {
          signal: controller.signal,
          prioritizeHospitals: hospitalsFirst,
          limit: 12,
        });
        if (!controller.signal.aborted) {
          setFound(places);
          setMessage(places.length === 0 ? 'Nothing found. Add the city name.' : '');
        }
      } catch (problem) {
        if (!controller.signal.aborted) {
          setMessage(problem.message || 'The search does not answer. Try again.');
        }
      }
    }, 400);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query, hospitalsFirst]);

  // Known hospitals first, then the found places, the nearest one on top
  const list = useMemo(() => {
    const words = query.toLowerCase();
    const known = near.filter((place) =>
      `${place.name} ${place.address || ''}`.toLowerCase().includes(words)
    );
    const metres = (place) =>
      around ? haversineDistanceMeters([around.lat, around.lon], [place.lat, place.lon]) : 0;
    const others = [...found].sort((a, b) => metres(a) - metres(b));
    const seen = new Set();
    return [...known, ...others]
      .filter((place) => {
        const key = `${place.lat.toFixed(4)},${place.lon.toFixed(4)}`;
        return !seen.has(key) && seen.add(key);
      })
      .slice(0, LONGEST_LIST)
      .map((place) => ({ ...place, km: around ? metres(place) / 1000 : null }));
  }, [near, found, query, around]);

  function pick(place) {
    const { km, ...clean } = place;
    onSelect(clean);
    setText(null);
    setIsOpen(false);
  }

  return (
    <div className="rr-sos-field rr-address-field">
      <label htmlFor={id} className="rr-sos-label">
        {label} <span className="rr-driver-required">*</span>
      </label>
      <input
        id={id}
        type="text"
        className={`rr-sos-input ${error ? 'rr-sos-input-invalid' : ''}`}
        placeholder={placeholder}
        value={text ?? value?.name ?? ''}
        disabled={disabled}
        autoComplete="off"
        onFocus={(event) => {
          event.target.select();
          setIsOpen(true);
        }}
        onChange={(event) => {
          setText(event.target.value);
          setIsOpen(true);
        }}
        onBlur={() => {
          setIsOpen(false);
          setText(null); // nothing picked: show the chosen place again
        }}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault(); // Enter picks the first place, it sends no SOS
            if (isOpen && list.length > 0) {
              pick(list[0]);
            }
          }
        }}
      />
      {isOpen && (list.length > 0 || message) && (
        <ul className="rr-address-list">
          {list.map((place) => (
            <li key={`${place.id}-${place.lat}`}>
              <button
                type="button"
                // mousedown comes before the blur of the text box
                onMouseDown={(event) => {
                  event.preventDefault();
                  pick(place);
                }}
              >
                <strong>{place.name}</strong>
                <span>
                  {place.address}
                  {place.km !== null ? ` (${place.km.toFixed(1)} km)` : ''}
                </span>
              </button>
            </li>
          ))}
          {message && <li className="rr-address-message">{message}</li>}
        </ul>
      )}
      {error && (
        <p className="rr-driver-field-error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
