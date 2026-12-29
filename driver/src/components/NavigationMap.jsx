import { useEffect, useMemo, useRef } from 'react';
import L from 'leaflet';
import {
  MapContainer,
  TileLayer,
  Marker,
  Popup,
  Polyline,
  useMap,
  useMapEvents,
} from 'react-leaflet';
import HospitalMarker from './HospitalMarker.jsx';
import {
  WORLD_DEFAULT_CENTER,
  WORLD_DEFAULT_ZOOM,
  isValidCoordinatePair,
} from '../data/bengaluruHospitals.js';
import { sampleRouteAtDistance } from '../utils/routeSimulation.js';

const OSM_TILE_URL = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
const OSM_ATTRIBUTION =
  '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a> contributors';

const SELECTED_LOCATION_ZOOM = 14;
const DRIVING_ZOOM = 17; // close to the road, like a navigation app
const MIN_AREA_DISCOVERY_ZOOM = 11;

function createHospitalIcon(isSelected) {
  return L.divIcon({
    className: 'rr-hospital-pin-wrapper',
    html: `
      <div class="rr-hospital-pin ${isSelected ? 'rr-hospital-pin-selected' : ''}">
        <div class="rr-hospital-pin-head">
          <span class="rr-hospital-pin-glyph">H</span>
        </div>
      </div>
    `,
    iconSize: [34, 40],
    iconAnchor: [17, 38],
    popupAnchor: [0, -36],
  });
}

function createDestinationPinIcon(isHospital) {
  const glyph = isHospital ? 'H' : 'D';
  return L.divIcon({
    className: 'rr-hospital-pin-wrapper',
    html: `
      <div class="rr-hospital-pin rr-hospital-pin-selected">
        <div class="rr-hospital-pin-head">
          <span class="rr-hospital-pin-glyph">${glyph}</span>
        </div>
      </div>
    `,
    iconSize: [34, 40],
    iconAnchor: [17, 38],
    popupAnchor: [0, -36],
  });
}

function createDriverOriginIcon() {
  return L.divIcon({
    className: 'rr-origin-pin-wrapper',
    html: `
      <div class="rr-origin-dot-outer">
        <div class="rr-origin-dot-inner"></div>
      </div>
    `,
    iconSize: [28, 28],
    iconAnchor: [14, 14],
    popupAnchor: [0, -14],
  });
}

function createDraftPickIcon(isSource) {
  return L.divIcon({
    className: 'rr-hospital-pin-wrapper',
    html: `
      <div class="rr-draft-pin ${isSource ? 'rr-draft-pin-source' : 'rr-draft-pin-dest'}">
        <div class="rr-draft-pin-head">
          <span class="rr-hospital-pin-glyph">${isSource ? 'S' : 'D'}</span>
        </div>
      </div>
    `,
    iconSize: [34, 40],
    iconAnchor: [17, 38],
    popupAnchor: [0, -36],
  });
}

/**
 * Recognisable top-down directional ambulance marker icon.
 * Facing North (0 deg) by default so CSS rotation aligns smoothly with compass travel bearing.
 */
function createAmbulanceIcon() {
  return L.divIcon({
    className: 'rr-ambulance-pin-wrapper',
    html: `
      <div class="rr-ambulance-rotator" style="transform: rotate(0deg);">
        <svg class="rr-ambulance-svg" viewBox="0 0 44 54" width="44" height="54" aria-hidden="true">
          <path d="M22 2 L28 10 L16 10 Z" fill="#ef4444" stroke="#ffffff" stroke-width="1.2" />
          <rect x="9" y="10" width="26" height="40" rx="7" fill="#ffffff" stroke="#0f172a" stroke-width="2.4" />
          <rect x="12" y="13" width="20" height="8" rx="3" fill="#1e293b" />
          <rect x="13" y="21.5" width="8.5" height="3.2" rx="1.4" fill="#ef4444" />
          <rect x="22.5" y="21.5" width="8.5" height="3.2" rx="1.4" fill="#3b82f6" />
          <rect x="19.5" y="28" width="5" height="15" rx="1.2" fill="#dc2626" />
          <rect x="14.5" y="33" width="15" height="5" rx="1.2" fill="#dc2626" />
          <rect x="12" y="45.5" width="5" height="2.4" rx="1" fill="#f87171" />
          <rect x="27" y="45.5" width="5" height="2.4" rx="1" fill="#f87171" />
        </svg>
      </div>
    `,
    iconSize: [44, 54],
    iconAnchor: [22, 27],
    popupAnchor: [0, -24],
  });
}

/**
 * Renders the ambulance marker on the existing Leaflet map, smoothly animates along
 * ordered OSRM route vertices between 3-second ticks without recreating the DOM icon,
 * rotates to match travel bearing, and keeps the ambulance automatically visible via panTo.
 */
function AmbulanceMarker({
  position,
  simulationLeg,
  followTick,
  isSimulating,
  isGpsTracking,
  emergencyId,
}) {
  const map = useMap();
  const markerRef = useRef(null);
  const isUserDraggingRef = useRef(false);
  const lastManualInteractionAtRef = useRef(0);
  const zoomedTripRef = useRef(null);
  const ambulanceIcon = useMemo(() => createAmbulanceIcon(), []);

  // Track manual map movement so auto-centring never fights or blocks driver map exploration
  useEffect(() => {
    function handleDragStart() {
      isUserDraggingRef.current = true;
      lastManualInteractionAtRef.current = Date.now();
    }
    function handleDragEnd() {
      isUserDraggingRef.current = false;
      lastManualInteractionAtRef.current = Date.now();
    }
    function handleZoomStart() {
      lastManualInteractionAtRef.current = Date.now();
    }

    map.on('dragstart', handleDragStart);
    map.on('dragend', handleDragEnd);
    map.on('zoomstart', handleZoomStart);

    return () => {
      map.off('dragstart', handleDragStart);
      map.off('dragend', handleDragEnd);
      map.off('zoomstart', handleZoomStart);
    };
  }, [map]);

  // Helper to apply lat/lon + directional rotation imperatively for 60fps zero-flicker motion
  const applyVisualTransform = (lat, lon, bearingDeg) => {
    const marker = markerRef.current;
    if (!marker) {
      return;
    }
    marker.setLatLng([lat, lon]);
    const el = marker.getElement();
    if (el) {
      const rotator = el.querySelector('.rr-ambulance-rotator');
      if (rotator) {
        const normalizedBearing = Number.isFinite(bearingDeg) ? bearingDeg : 0;
        rotator.style.transform = `rotate(${normalizedBearing}deg)`;
      }
    }
  };

  // Sync static/discrete position updates (initial SOS confirmation, 3s tick snap, live GPS fix, arrival)
  useEffect(() => {
    if (!position || !isValidCoordinatePair(position.lat, position.lon)) {
      return;
    }
    applyVisualTransform(position.lat, position.lon, position.bearingDeg);
  }, [position]);

  // Smoothly animate between ordered OSRM vertices across each 3-second simulation window
  useEffect(() => {
    if (!simulationLeg || !simulationLeg.profile) {
      return undefined;
    }

    const { profile, fromMeters, toMeters, startTimeMs, durationMs } =
      simulationLeg;
    let frameId = null;

    function stepFrame(nowMs) {
      const elapsed = Math.max(0, nowMs - startTimeMs);
      const progress = durationMs > 0 ? Math.min(1, elapsed / durationMs) : 1;
      const currentDist = fromMeters + (toMeters - fromMeters) * progress;
      const sampled = sampleRouteAtDistance(profile, currentDist);

      applyVisualTransform(sampled.lat, sampled.lon, sampled.bearingDeg);

      if (progress < 1) {
        frameId = requestAnimationFrame(stepFrame);
      }
    }

    frameId = requestAnimationFrame(stepFrame);

    return () => {
      if (frameId !== null) {
        cancelAnimationFrame(frameId);
      }
    };
  }, [simulationLeg]);

  // Automatically keep the ambulance visible without locking manual pan or zoom
  useEffect(() => {
    if (
      followTick === 0 ||
      !position ||
      !isValidCoordinatePair(position.lat, position.lon)
    ) {
      return;
    }

    if (isUserDraggingRef.current) {
      return;
    }

    // The trip has just started: zoom in to the ambulance
    if (zoomedTripRef.current !== emergencyId) {
      zoomedTripRef.current = emergencyId;
      map.setView([position.lat, position.lon], DRIVING_ZOOM, { animate: false });
      lastManualInteractionAtRef.current = 0; // this zoom was not made by the driver
      return;
    }

    const msSinceManualMove = Date.now() - lastManualInteractionAtRef.current;
    if (followTick > 1 && msSinceManualMove < 6000) {
      return;
    }

    map.panTo([position.lat, position.lon], {
      animate: true,
      duration: 0.65,
    });
  }, [map, position, followTick, emergencyId]);

  if (!position || !isValidCoordinatePair(position.lat, position.lon)) {
    return null;
  }

  return (
    <Marker
      ref={markerRef}
      position={[position.lat, position.lon]}
      icon={ambulanceIcon}
      zIndexOffset={1000}
    >
      <Popup>
        <p className="rr-popup-title">
          Ambulance{emergencyId ? ` · ID ${emergencyId}` : ''}
        </p>
        <p className="rr-popup-coords">
          {position.lat.toFixed(5)}, {position.lon.toFixed(5)}
        </p>
        {isGpsTracking && (
          <p className="rr-popup-live-note">LIVE GPS TRACKING</p>
        )}
        {!isGpsTracking && isSimulating && (
          <p className="rr-popup-verify-note">SIMULATION MODE ACTIVE</p>
        )}
      </Popup>
    </Marker>
  );
}

/**
 * Keeps Leaflet map dimensions synchronized across orientation changes and window resizes.
 */
function MapResizeHandler() {
  const map = useMap();

  useEffect(() => {
    const container = map.getContainer();
    let frameId = null;

    function handleResize() {
      if (frameId !== null) {
        cancelAnimationFrame(frameId);
      }
      frameId = requestAnimationFrame(() => {
        map.invalidateSize({ animate: false });
      });
    }

    handleResize();
    window.addEventListener('resize', handleResize);

    let resizeObserver = null;
    if (typeof ResizeObserver !== 'undefined' && container) {
      resizeObserver = new ResizeObserver(handleResize);
      resizeObserver.observe(container);
    }

    return () => {
      if (frameId !== null) {
        cancelAnimationFrame(frameId);
      }
      window.removeEventListener('resize', handleResize);
      if (resizeObserver) {
        resizeObserver.disconnect();
      }
    };
  }, [map]);

  return null;
}

/**
 * Captures map clicks when Choose on Map mode is active.
 */
function MapClickPicker({ mapPickMode, onMapPickPoint }) {
  useMapEvents({
    click(event) {
      if (!mapPickMode) {
        return;
      }
      const lat = Number(event.latlng.lat.toFixed(6));
      const lon = Number(event.latlng.lng.toFixed(6));
      if (isValidCoordinatePair(lat, lon)) {
        onMapPickPoint(lat, lon);
      }
    },
  });

  return null;
}

/**
 * Notifies the app when the driver manually pans the map while zoomed in,
 * so nearby hospitals can refresh for the newly explored map area.
 */
function MapAreaWatcher({ disabled, onMapAreaChange }) {
  const map = useMap();

  useMapEvents({
    dragend() {
      if (disabled || !onMapAreaChange) {
        return;
      }
      const zoom = map.getZoom();
      if (zoom < MIN_AREA_DISCOVERY_ZOOM) {
        return;
      }
      const center = map.getCenter();
      const lat = Number(center.lat.toFixed(5));
      const lon = Number(center.lng.toFixed(5));
      if (isValidCoordinatePair(lat, lon)) {
        onMapAreaChange({ lat, lon, zoom });
      }
    },
  });

  return null;
}

/**
 * Coordinates camera transitions for hospital/destination selection, real road route fitting,
 * and driver origin re-centring.
 */
function MapCameraController({
  selectedHospital,
  driverOrigin,
  routeCoordinates,
  focusRequestId,
  originFocusRequestId,
  isFollowingAmbulance,
  onMapReady,
}) {
  const map = useMap();

  useEffect(() => {
    onMapReady(map);
    return () => {
      onMapReady(null);
    };
  }, [map, onMapReady]);

  // Fit the complete OSRM driving route (including source and destination) into view
  useEffect(() => {
    if (!Array.isArray(routeCoordinates) || routeCoordinates.length < 2) {
      return;
    }
    // During a trip the map follows the ambulance, so do not show the whole route
    if (isFollowingAmbulance) {
      return;
    }

    const pointsToFit = [...routeCoordinates];
    if (driverOrigin && isValidCoordinatePair(driverOrigin.lat, driverOrigin.lon)) {
      pointsToFit.push([driverOrigin.lat, driverOrigin.lon]);
    }
    if (
      selectedHospital &&
      isValidCoordinatePair(selectedHospital.lat, selectedHospital.lon)
    ) {
      pointsToFit.push([selectedHospital.lat, selectedHospital.lon]);
    }

    const bounds = L.latLngBounds(pointsToFit);
    if (bounds.isValid()) {
      map.flyToBounds(bounds, {
        paddingTopLeft: [44, 130],
        paddingBottomRight: [44, 190],
        maxZoom: 16,
        duration: 0.7,
      });
    }
  }, [map, routeCoordinates, driverOrigin, selectedHospital, isFollowingAmbulance]);

  // Fly to the selected destination when chosen without a source, or when Focus is tapped
  useEffect(() => {
    if (
      focusRequestId === 0 ||
      !selectedHospital ||
      !isValidCoordinatePair(selectedHospital.lat, selectedHospital.lon)
    ) {
      return;
    }

    map.flyTo([selectedHospital.lat, selectedHospital.lon], SELECTED_LOCATION_ZOOM, {
      duration: 0.65,
    });
  }, [map, selectedHospital, focusRequestId]);

  // Re-centre on the starting location when selected alone or explicitly requested
  useEffect(() => {
    if (originFocusRequestId === 0) {
      return;
    }

    if (driverOrigin && isValidCoordinatePair(driverOrigin.lat, driverOrigin.lon)) {
      map.flyTo([driverOrigin.lat, driverOrigin.lon], SELECTED_LOCATION_ZOOM, {
        duration: 0.65,
      });
    } else {
      map.flyTo(
        [WORLD_DEFAULT_CENTER.lat, WORLD_DEFAULT_CENTER.lon],
        WORLD_DEFAULT_ZOOM,
        {
          duration: 0.65,
        }
      );
    }
  }, [map, driverOrigin, originFocusRequestId]);

  return null;
}

export default function NavigationMap({
  hospitals,
  selectedHospital,
  driverOrigin,
  routeCoordinates,
  ambulancePosition,
  simulationLeg,
  ambulanceFollowTick,
  isSimulating,
  isGpsTracking,
  activeEmergencyId,
  mapPickMode,
  draftPickPoint,
  focusRequestId,
  originFocusRequestId,
  onSelectHospital,
  onMapPickPoint,
  onMapAreaChange,
  onMapReady,
}) {
  const defaultHospitalIcon = useMemo(() => createHospitalIcon(false), []);
  const selectedHospitalIcon = useMemo(() => createHospitalIcon(true), []);
  const selectedPlaceDestIcon = useMemo(() => createDestinationPinIcon(false), []);
  const selectedHospitalDestIcon = useMemo(() => createDestinationPinIcon(true), []);
  const driverOriginIcon = useMemo(() => createDriverOriginIcon(), []);
  const draftSourceIcon = useMemo(() => createDraftPickIcon(true), []);
  const draftDestIcon = useMemo(() => createDraftPickIcon(false), []);

  // Filter invalid coordinates and guarantee unique markers by ID and coordinate pair
  const uniqueValidHospitals = useMemo(() => {
    const seenIds = new Set();
    const seenCoords = new Set();
    const list = [];

    for (const item of hospitals) {
      if (!item || !isValidCoordinatePair(item.lat, item.lon)) {
        continue;
      }
      const coordKey = `${item.lat.toFixed(4)}|${item.lon.toFixed(4)}`;
      if (seenIds.has(item.id) || seenCoords.has(coordKey)) {
        continue;
      }
      seenIds.add(item.id);
      seenCoords.add(coordKey);
      list.push(item);
    }

    return list;
  }, [hospitals]);

  // Determine whether selectedHospital is outside the Bengaluru Overpass markers list
  const isSelectedInHospitalList = useMemo(() => {
    if (!selectedHospital) {
      return false;
    }
    return uniqueValidHospitals.some(
      (item) =>
        item.id === selectedHospital.id ||
        (Math.abs(item.lat - selectedHospital.lat) < 0.0001 &&
          Math.abs(item.lon - selectedHospital.lon) < 0.0001)
    );
  }, [selectedHospital, uniqueValidHospitals]);

  const hasRealRoute =
    Array.isArray(routeCoordinates) && routeCoordinates.length >= 2;

  return (
    <div
      className={`rr-map-canvas ${
        mapPickMode ? 'rr-map-canvas-picking' : ''
      }`}
    >
      <MapContainer
        center={[WORLD_DEFAULT_CENTER.lat, WORLD_DEFAULT_CENTER.lon]}
        zoom={WORLD_DEFAULT_ZOOM}
        minZoom={2}
        maxZoom={19}
        worldCopyJump={true}
        zoomControl={false}
        scrollWheelZoom={true}
        attributionControl={true}
        className="rr-leaflet-container"
      >
        <TileLayer
          url={OSM_TILE_URL}
          attribution={OSM_ATTRIBUTION}
          maxZoom={19}
        />

        <MapResizeHandler />

        <MapClickPicker
          mapPickMode={mapPickMode}
          onMapPickPoint={onMapPickPoint}
        />

        <MapAreaWatcher
          disabled={Boolean(mapPickMode || activeEmergencyId)}
          onMapAreaChange={onMapAreaChange}
        />

        <MapCameraController
          selectedHospital={selectedHospital}
          driverOrigin={driverOrigin}
          routeCoordinates={routeCoordinates}
          focusRequestId={focusRequestId}
          originFocusRequestId={originFocusRequestId}
          isFollowingAmbulance={Boolean(ambulancePosition)}
          onMapReady={onMapReady}
        />

        {/* Real OSRM driving road geometry (outer casing + navigation blue) */}
        {hasRealRoute && (
          <>
            <Polyline
              positions={routeCoordinates}
              pathOptions={{
                color: '#1e3a8a',
                weight: 9,
                opacity: 0.85,
                lineCap: 'round',
                lineJoin: 'round',
              }}
            />
            <Polyline
              positions={routeCoordinates}
              pathOptions={{
                color: '#2563eb',
                weight: 5,
                opacity: 1,
                lineCap: 'round',
                lineJoin: 'round',
              }}
            />
          </>
        )}

        {/* Source marker */}
        {driverOrigin &&
          isValidCoordinatePair(driverOrigin.lat, driverOrigin.lon) && (
            <Marker
              position={[driverOrigin.lat, driverOrigin.lon]}
              icon={driverOriginIcon}
              zIndexOffset={650}
            >
              <Popup>
                <p className="rr-popup-title">
                  {driverOrigin.isDemo
                    ? 'Bengaluru Demo Start · DEMO MODE ACTIVE'
                    : driverOrigin.sourceType === 'gps'
                      ? 'Current GPS Location'
                      : driverOrigin.name ||
                        driverOrigin.label ||
                        'Starting Location'}
                </p>
                {driverOrigin.address && (
                  <p className="rr-popup-address">{driverOrigin.address}</p>
                )}
                <p className="rr-popup-coords">
                  {driverOrigin.lat.toFixed(5)}, {driverOrigin.lon.toFixed(5)}
                </p>
              </Popup>
            </Marker>
          )}

        {/* Dedicated Destination Marker when destination is outside the Overpass hospital list (e.g., global search, map pin, swapped) */}
        {selectedHospital &&
          !isSelectedInHospitalList &&
          isValidCoordinatePair(selectedHospital.lat, selectedHospital.lon) && (
            <Marker
              position={[selectedHospital.lat, selectedHospital.lon]}
              icon={
                selectedHospital.isHospital
                  ? selectedHospitalDestIcon
                  : selectedPlaceDestIcon
              }
              zIndexOffset={700}
            >
              <Popup>
                <p className="rr-popup-title">{selectedHospital.name}</p>
                {selectedHospital.address && (
                  <p className="rr-popup-address">{selectedHospital.address}</p>
                )}
                <p className="rr-popup-coords">
                  Lat {selectedHospital.lat.toFixed(5)}, Lon{' '}
                  {selectedHospital.lon.toFixed(5)}
                </p>
                <p
                  className={
                    selectedHospital.isHospital
                      ? 'rr-popup-live-note'
                      : 'rr-popup-verify-note'
                  }
                >
                  {selectedHospital.isHospital
                    ? 'Verified OSM Hospital'
                    : selectedHospital.source === 'map_pin'
                      ? 'Map Pin Destination'
                      : 'Geocoded Place'}
                </p>
              </Popup>
            </Marker>
          )}

        {/* Draft preview marker during Choose on Map mode */}
        {mapPickMode &&
          draftPickPoint &&
          isValidCoordinatePair(draftPickPoint.lat, draftPickPoint.lon) && (
            <Marker
              position={[draftPickPoint.lat, draftPickPoint.lon]}
              icon={mapPickMode === 'source' ? draftSourceIcon : draftDestIcon}
              zIndexOffset={900}
            />
          )}

        {/* Active emergency directional ambulance marker following actual OSRM route or live GPS */}
        {ambulancePosition && (
          <AmbulanceMarker
            position={ambulancePosition}
            simulationLeg={simulationLeg}
            followTick={ambulanceFollowTick}
            isSimulating={isSimulating}
            isGpsTracking={isGpsTracking}
            emergencyId={activeEmergencyId}
          />
        )}

        {/* Discovered nearby OpenStreetMap hospital markers */}
        {uniqueValidHospitals.map((hospital) => {
          const isSelected =
            Boolean(selectedHospital) &&
            (selectedHospital.id === hospital.id ||
              (Math.abs(hospital.lat - selectedHospital.lat) < 0.0001 &&
                Math.abs(hospital.lon - selectedHospital.lon) < 0.0001));
          return (
            <HospitalMarker
              key={hospital.id}
              hospital={hospital}
              isSelected={isSelected}
              icon={isSelected ? selectedHospitalIcon : defaultHospitalIcon}
              onSelect={(clickedHospital) => {
                if (!mapPickMode) {
                  onSelectHospital({ ...clickedHospital, isHospital: true });
                }
              }}
            />
          );
        })}
      </MapContainer>
    </div>
  );
}
