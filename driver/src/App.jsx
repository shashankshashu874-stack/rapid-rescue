import { useState, useEffect, useRef, useCallback } from 'react';
import NavigationMap from './components/NavigationMap.jsx';
import TopNavigationHud from './components/TopNavigationHud.jsx';
import LocationPickerSheet from './components/LocationPickerSheet.jsx';
import MapPickOverlay from './components/MapPickOverlay.jsx';
import MapControls from './components/MapControls.jsx';
import DestinationPanel from './components/DestinationPanel.jsx';
import RiskLevelModal from './components/RiskLevelModal.jsx';
import ActiveEmergencyCard from './components/ActiveEmergencyCard.jsx';
import JunctionStatus from './components/JunctionStatus.jsx';
import {
  BENGALURU_DEMO_ORIGIN,
  BENGALURU_FALLBACK_HOSPITALS,
  DEFAULT_HOSPITAL_SEARCH_RADIUS_METERS,
  isValidCoordinatePair,
} from './data/bengaluruHospitals.js';
import {
  MOCK_MODE,
  sendSOS,
  sendLocationUpdate,
  getJunctionStatus,
  completeTrip,
} from './services/api.js';
import {
  fetchNearbyHospitals,
  computeDistanceMeters,
  getOverpassRetryAfterSeconds,
} from './services/overpassService.js';
import { fetchDrivingRoute } from './services/routingService.js';
import { reverseGeocodeCoordinates } from './services/locationSearchService.js';
import {
  loadRecentSources,
  loadRecentDestinations,
  saveRecentSource,
  saveRecentDestination,
  clearRecentSources,
  clearRecentDestinations,
} from './utils/recentLocations.js';
import {
  hasValidOrigin,
  hasValidDestination,
  validateSOSRequest,
  buildSOSPayload,
  loadStoredDriverProfile,
  saveStoredDriverProfile,
} from './utils/sosHelpers.js';
import {
  SIMULATION_UPDATE_INTERVAL_MS,
  buildRouteProfile,
  nextStopLine,
  sampleRouteAtDistance,
} from './utils/routeSimulation.js';
import {
  GPS_UPDATE_INTERVAL_MS,
  isRealGpsSource,
  createRealGpsTracker,
} from './utils/gpsTracking.js';
import {
  JUNCTION_POLL_INTERVAL_MS,
  createJunctionPoller,
} from './utils/junctionPolling.js';
import { steadyInterval } from './utils/steadyTimer.js';
import { useWatchedTrip } from './utils/useWatchedTrip.js';
import './components/MapInterface.css';

const SIMULATION_TICK_MS = 250;

/**
 * Requests the driver's real device GPS position.
 * Never silently substitutes Bengaluru or demonstration coordinates.
 */
function requestDriverGPSPosition() {
  return new Promise((resolve, reject) => {
    if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
      reject(new Error('GPS location is not supported in this browser.'));
      return;
    }

    navigator.geolocation.getCurrentPosition(
      (position) => {
        const lat = Number(position.coords.latitude.toFixed(6));
        const lon = Number(position.coords.longitude.toFixed(6));
        if (!isValidCoordinatePair(lat, lon)) {
          reject(new Error('Device returned invalid GPS coordinates.'));
          return;
        }
        resolve({ lat, lon });
      },
      (error) => {
        if (error.code === 1) {
          reject(
            new Error(
              'GPS permission denied. Allow location access in browser settings to use your current location.'
            )
          );
        } else if (error.code === 2) {
          reject(
            new Error(
              'Current GPS location is unavailable. Check device location services and try again.'
            )
          );
        } else if (error.code === 3) {
          reject(
            new Error(
              'GPS location request timed out. Move to an open area and try again.'
            )
          );
        } else {
          reject(
            new Error('Unable to read current GPS location from this device.')
          );
        }
      },
      {
        enableHighAccuracy: true,
        timeout: 12000,
        maximumAge: 15000,
      }
    );
  });
}

export default function App() {
  // Network status
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  // Global OpenStreetMap Overpass hospital discovery state (anchored to active source or explored map area)
  const [hospitals, setHospitals] = useState([]);
  const [hospitalSource, setHospitalSource] = useState('idle'); // 'idle' | 'loading' | 'overpass' | 'empty' | 'error' | 'demo'
  const [isLoadingHospitals, setIsLoadingHospitals] = useState(false);
  const [hospitalError, setHospitalError] = useState('');
  const [hospitalSearchCenter, setHospitalSearchCenter] = useState(null);
  const [overpassCooldownSeconds, setOverpassCooldownSeconds] = useState(() =>
    getOverpassRetryAfterSeconds()
  );
  const [hospitalReloadId, setHospitalReloadId] = useState(0);

  // Independently selectable Source & Destination
  const [driverOrigin, setDriverOrigin] = useState(null);
  const [selectedHospital, setSelectedHospital] = useState(null);
  const [focusRequestId, setFocusRequestId] = useState(0);
  const [originFocusRequestId, setOriginFocusRequestId] = useState(0);

  // Recent sources & destinations (persisted locally)
  const [recentSources, setRecentSources] = useState(() => loadRecentSources());
  const [recentDestinations, setRecentDestinations] = useState(() =>
    loadRecentDestinations()
  );

  // Nearly full-screen Source / Destination picker sheet
  const [pickerMode, setPickerMode] = useState(null); // 'source' | 'destination' | null

  // Interactive "Choose on Map" mode
  const [mapPickMode, setMapPickMode] = useState(null); // 'source' | 'destination' | null
  const [draftPickPoint, setDraftPickPoint] = useState(null);
  const [isResolvingPick, setIsResolvingPick] = useState(false);

  // Explicit GPS & notice feedback
  const [isLocatingDriver, setIsLocatingDriver] = useState(false);
  const [gpsError, setGpsError] = useState('');
  const [statusNotice, setStatusNotice] = useState('');

  // Real OSRM road routing state (calculated only when BOTH source & destination exist)
  const [routeData, setRouteData] = useState(null);
  const [isRouting, setIsRouting] = useState(false);
  const [routeError, setRouteError] = useState('');
  const [routeRetryId, setRouteRetryId] = useState(0);

  // Stored driver details (prefilled in SOS modal if previously saved; never hardcoded)
  const [driverName, setDriverName] = useState(
    () => loadStoredDriverProfile().driverName
  );
  const [ambulanceNumber, setAmbulanceNumber] = useState(
    () => loadStoredDriverProfile().ambulanceNumber
  );

  // SOS emergency modal & validation state
  const [isRiskModalOpen, setIsRiskModalOpen] = useState(false);
  const [selectedRisk, setSelectedRisk] = useState(null);
  const [sosFieldErrors, setSosFieldErrors] = useState({});
  const [sosValidationErrors, setSosValidationErrors] = useState([]);
  const [sosApiError, setSosApiError] = useState('');
  const [isSubmittingSOS, setIsSubmittingSOS] = useState(false);
  const [activeEmergency, setActiveEmergency] = useState(null);

  // Step 4 & 5: Ambulance movement simulation & real-time GPS tracking state
  const [simulationStatus, setSimulationStatus] = useState('idle'); // 'idle' | 'running' | 'arrived'
  const [gpsTrackingStatus, setGpsTrackingStatus] = useState('idle'); // 'idle' | 'active' | 'signal_lost' | 'error'
  const [gpsTrackingError, setGpsTrackingError] = useState('');
  const [ambulancePosition, setAmbulancePosition] = useState(null);
  const [simulationLeg, setSimulationLeg] = useState(null);
  const [ambulanceFollowTick, setAmbulanceFollowTick] = useState(0);
  const [remainingDistanceMeters, setRemainingDistanceMeters] = useState(null);
  const [locationSyncError, setLocationSyncError] = useState('');
  const [completeTripError, setCompleteTripError] = useState('');
  const [isCompletingTrip, setIsCompletingTrip] = useState(false);

  // Live traffic junction status polling state (GET /api/status?emergency_id=...)
  const [junctions, setJunctions] = useState([]);
  const [lastJunctionUpdate, setLastJunctionUpdate] = useState('');
  const [isLoadingJunctions, setIsLoadingJunctions] = useState(false);
  const [junctionError, setJunctionError] = useState('');
  const [isWaitingAtSignal, setIsWaitingAtSignal] = useState(false);

  const mapInstanceRef = useRef(null);
  const driverOriginRef = useRef(null);
  const hospitalSearchCenterRef = useRef(null);
  const mapAreaDebounceRef = useRef(null);
  const reverseGeocodeAbortRef = useRef(null);
  const isSubmittingSOSRef = useRef(false);
  const activeEmergencyRef = useRef(null);
  const simulationIntervalRef = useRef(null);
  const isSimulationRunningRef = useRef(false);
  const gpsTrackerRef = useRef(null);
  const isGpsTrackingActiveRef = useRef(false);
  const junctionPollerRef = useRef(null);
  const junctionsRef = useRef([]); // the newest signals, for the simulated drive
  const locationRequestInFlightRef = useRef(false);
  const isCompletingTripRef = useRef(false);
  const tripCompletedRef = useRef(false);
  const speedUpRef = useRef(1); // fast forward of the admin page: 1, 2 or 4
  const simulateAfterSosRef = useRef(false); // the button "Send SOS & simulate drive"

  // A demo scenario of the control room is shown here, if this page is not in use
  const { watched, chooseAmbulance, leave } = useWatchedTrip(
    Boolean(activeEmergency || isRiskModalOpen || pickerMode || mapPickMode)
  );

  useEffect(() => {
    driverOriginRef.current = driverOrigin;
  }, [driverOrigin]);

  useEffect(() => {
    hospitalSearchCenterRef.current = hospitalSearchCenter;
  }, [hospitalSearchCenter]);

  // Stop simulation timers and clear any active smooth animation leg
  const stopSimulationTimers = useCallback(() => {
    if (simulationIntervalRef.current !== null) {
      simulationIntervalRef.current(); // stops the timer
      simulationIntervalRef.current = null;
    }
    isSimulationRunningRef.current = false;
    setIsWaitingAtSignal(false);
    setSimulationLeg(null);
  }, []);

  // Stop real-time GPS watchPosition, 3-second upload interval, and signal-loss monitor
  const stopGpsTracking = useCallback(() => {
    if (gpsTrackerRef.current) {
      gpsTrackerRef.current.stop();
      gpsTrackerRef.current = null;
    }
    isGpsTrackingActiveRef.current = false;
    setGpsTrackingStatus('idle');
    setGpsTrackingError('');
  }, []);

  // Stop 3-second junction polling interval and clear active junction polling state
  const stopJunctionPolling = useCallback(() => {
    if (junctionPollerRef.current) {
      junctionPollerRef.current.stop();
      junctionPollerRef.current = null;
    }
    junctionsRef.current = [];
    setJunctions([]);
    setLastJunctionUpdate('');
    setIsLoadingJunctions(false);
    setJunctionError('');
  }, []);

  // Ensure all GPS watches, junction pollers, simulation timers, and abort controllers clean up on unmount
  useEffect(() => {
    return () => {
      if (gpsTrackerRef.current) {
        gpsTrackerRef.current.stop();
        gpsTrackerRef.current = null;
      }
      isGpsTrackingActiveRef.current = false;
      if (junctionPollerRef.current) {
        junctionPollerRef.current.stop();
        junctionPollerRef.current = null;
      }
      if (simulationIntervalRef.current !== null) {
        simulationIntervalRef.current(); // stops the timer
        simulationIntervalRef.current = null;
      }
      isSimulationRunningRef.current = false;
      if (reverseGeocodeAbortRef.current) {
        reverseGeocodeAbortRef.current.abort();
      }
      if (mapAreaDebounceRef.current !== null) {
        clearTimeout(mapAreaDebounceRef.current);
      }
    };
  }, []);

  // On initial load, request actual device GPS if available; otherwise remain on neutral world map
  useEffect(() => {
    if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
      return undefined;
    }

    let isActive = true;
    setIsLocatingDriver(true);

    requestDriverGPSPosition()
      .then((coords) => {
        if (!isActive || driverOriginRef.current || activeEmergencyRef.current) {
          return;
        }
        const gpsOrigin = {
          id: 'live-gps-origin',
          name: 'Current GPS Location',
          label: 'Current GPS Location',
          address: `${coords.lat.toFixed(5)}, ${coords.lon.toFixed(5)}`,
          lat: coords.lat,
          lon: coords.lon,
          isDemo: false,
          isHospital: false,
          source: 'gps',
          sourceType: 'gps',
        };
        setDriverOrigin(gpsOrigin);
        setHospitalSearchCenter({
          lat: coords.lat,
          lon: coords.lon,
          isDemo: false,
        });
        setOriginFocusRequestId((prev) => prev + 1);
      })
      .catch(() => {
        // Permission denied or GPS unavailable on startup: stay on neutral world map for manual global search
      })
      .finally(() => {
        if (isActive) {
          setIsLocatingDriver(false);
        }
      });

    return () => {
      isActive = false;
    };
  }, []);

  // Track browser online / offline transitions and notify active GPS tracker
  useEffect(() => {
    function handleOnline() {
      setIsOnline(true);
      if (gpsTrackerRef.current) {
        gpsTrackerRef.current.handleOnlineChange(true);
      }
    }
    function handleOffline() {
      setIsOnline(false);
      if (gpsTrackerRef.current) {
        gpsTrackerRef.current.handleOnlineChange(false);
      }
    }

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  // Auto-dismiss transient UI notices (e.g. swap validation feedback)
  useEffect(() => {
    if (!statusNotice) {
      return undefined;
    }
    const timerId = setTimeout(() => setStatusNotice(''), 3800);
    return () => clearTimeout(timerId);
  }, [statusNotice]);

  // Tick down the Overpass HTTP 429 retry cooldown once per second without sending requests
  useEffect(() => {
    if (overpassCooldownSeconds <= 0) {
      return undefined;
    }

    const timerId = setInterval(() => {
      setOverpassCooldownSeconds(getOverpassRetryAfterSeconds());
    }, 1000);

    return () => {
      clearInterval(timerId);
    };
  }, [overpassCooldownSeconds]);

  // Discover real OpenStreetMap hospitals around the active source coordinates or explored map area
  useEffect(() => {
    if (
      !hospitalSearchCenter ||
      !isValidCoordinatePair(hospitalSearchCenter.lat, hospitalSearchCenter.lon)
    ) {
      setHospitals([]);
      setHospitalSource('idle');
      setHospitalError('');
      setIsLoadingHospitals(false);
      return undefined;
    }

    const controller = new AbortController();
    let isActive = true;
    const isDemoCenter = Boolean(hospitalSearchCenter.isDemo);

    async function loadNearbyHospitals() {
      setHospitals([]);
      setIsLoadingHospitals(true);
      setHospitalSource('loading');
      setHospitalError('');

      try {
        const discovered = await fetchNearbyHospitals({
          center: hospitalSearchCenter,
          radiusMeters: DEFAULT_HOSPITAL_SEARCH_RADIUS_METERS,
          forceRefresh: hospitalReloadId > 0,
          signal: controller.signal,
        });

        if (!isActive) {
          return;
        }

        if (discovered.length > 0) {
          setHospitals(discovered);
          setHospitalSource('overpass');
        } else {
          setHospitals([]);
          setHospitalSource('empty');
        }
        setHospitalError('');
        setOverpassCooldownSeconds(0);
      } catch (error) {
        if (!isActive || error.name === 'AbortError') {
          return;
        }

        const waitSeconds =
          error.retryAfterSeconds || getOverpassRetryAfterSeconds();
        if (waitSeconds > 0) {
          setOverpassCooldownSeconds(waitSeconds);
        }

        // Optional Bengaluru demo dataset is used ONLY in explicit DEMO START mode
        if (isDemoCenter) {
          setHospitals(BENGALURU_FALLBACK_HOSPITALS);
          setHospitalSource('demo');
          setHospitalError('');
          return;
        }

        setHospitals([]);
        setHospitalSource('error');
        setHospitalError('Hospital search temporarily unavailable.');
      } finally {
        if (isActive) {
          setIsLoadingHospitals(false);
        }
      }
    }

    loadNearbyHospitals();

    return () => {
      isActive = false;
      controller.abort();
    };
  }, [hospitalSearchCenter, hospitalReloadId]);

  // Calculate real OSRM driving route ONLY when BOTH source and destination are selected
  useEffect(() => {
    if (!driverOrigin || !selectedHospital) {
      setRouteData(null);
      setRouteError('');
      setIsRouting(false);
      return undefined;
    }

    if (
      !isValidCoordinatePair(selectedHospital.lat, selectedHospital.lon) ||
      !isValidCoordinatePair(driverOrigin.lat, driverOrigin.lon)
    ) {
      setRouteData(null);
      setRouteError('Invalid starting location or destination coordinates.');
      setIsRouting(false);
      return undefined;
    }

    const controller = new AbortController();
    let isActive = true;

    async function loadDrivingRoute() {
      setIsRouting(true);
      setRouteError('');
      setRouteData(null);

      try {
        const result = await fetchDrivingRoute({
          origin: driverOrigin,
          destination: {
            lat: selectedHospital.lat,
            lon: selectedHospital.lon,
          },
          signal: controller.signal,
        });

        if (!isActive) {
          return;
        }

        setRouteData(result);
        setRouteError('');
      } catch (error) {
        if (!isActive || error.name === 'AbortError') {
          return;
        }

        setRouteData(null);
        setRouteError(
          error.message || 'Unable to calculate a road route right now.'
        );
      } finally {
        if (isActive) {
          setIsRouting(false);
        }
      }
    }

    loadDrivingRoute();

    return () => {
      isActive = false;
      controller.abort();
    };
  }, [driverOrigin, selectedHospital, routeRetryId]);

  // Keep initial ambulance marker & remaining distance aligned if OSRM route finishes loading after SOS confirmation (simulation mode only)
  useEffect(() => {
    if (
      !activeEmergency ||
      activeEmergency.isGpsSource ||
      simulationStatus !== 'idle' ||
      !routeData ||
      !Array.isArray(routeData.coordinates) ||
      routeData.coordinates.length < 2
    ) {
      return;
    }

    try {
      const profile = buildRouteProfile(routeData.coordinates);
      const startSample = sampleRouteAtDistance(profile, 0);
      setAmbulancePosition({
        lat: startSample.lat,
        lon: startSample.lon,
        bearingDeg: startSample.bearingDeg,
      });
      setRemainingDistanceMeters(profile.totalDistanceMeters);
    } catch {
      // Handled when user starts simulation
    }
  }, [activeEmergency, simulationStatus, routeData]);

  const handleMapReady = useCallback((mapInstance) => {
    mapInstanceRef.current = mapInstance;
  }, []);

  // Update nearby hospital discovery when the driver manually explores a new map area
  const handleMapAreaChange = useCallback((area) => {
    if (
      activeEmergencyRef.current ||
      !area ||
      !isValidCoordinatePair(area.lat, area.lon)
    ) {
      return;
    }

    if (mapAreaDebounceRef.current !== null) {
      clearTimeout(mapAreaDebounceRef.current);
    }

    mapAreaDebounceRef.current = setTimeout(() => {
      mapAreaDebounceRef.current = null;
      const current = hospitalSearchCenterRef.current;
      if (
        current &&
        isValidCoordinatePair(current.lat, current.lon) &&
        computeDistanceMeters(current.lat, current.lon, area.lat, area.lon) <
          3500
      ) {
        return;
      }

      setHospitalSearchCenter({
        lat: area.lat,
        lon: area.lon,
        isDemo: false,
      });
    }, 750);
  }, []);

  // Commit a selected starting location (worldwide) and refresh hospitals around it
  const handleSelectSource = useCallback((sourceLocation) => {
    if (activeEmergencyRef.current) {
      return;
    }
    setGpsError('');
    setStatusNotice('');
    if (!sourceLocation) {
      setDriverOrigin(null);
      setHospitalSearchCenter(null);
      setRouteData(null);
      setRouteError('');
      return;
    }

    if (!isValidCoordinatePair(sourceLocation.lat, sourceLocation.lon)) {
      setRouteData(null);
      setRouteError('Selected starting location has invalid coordinates.');
      return;
    }

    const normalized = {
      id: sourceLocation.id || 'selected-source',
      name:
        sourceLocation.name ||
        sourceLocation.label ||
        'Selected Starting Location',
      label:
        sourceLocation.name ||
        sourceLocation.label ||
        'Selected Starting Location',
      address: sourceLocation.address || '',
      lat: Number(sourceLocation.lat),
      lon: Number(sourceLocation.lon),
      isDemo: Boolean(sourceLocation.isDemo),
      isHospital: Boolean(sourceLocation.isHospital),
      source: sourceLocation.source || 'geocoded',
      sourceType: sourceLocation.sourceType || 'search',
    };

    setDriverOrigin(normalized);
    setHospitalSearchCenter({
      lat: normalized.lat,
      lon: normalized.lon,
      isDemo: normalized.isDemo,
    });
    setSosFieldErrors((prev) =>
      prev.location ? { ...prev, location: '' } : prev
    );

    if (!normalized.isDemo && normalized.sourceType !== 'gps') {
      setRecentSources((prev) => saveRecentSource(prev, normalized));
    }

    setOriginFocusRequestId((prev) => prev + 1);
  }, []);

  // Commit a selected destination (hospital or any global location)
  const handleSelectHospital = useCallback((destination) => {
    if (activeEmergencyRef.current) {
      return;
    }
    setStatusNotice('');
    if (!destination) {
      setSelectedHospital(null);
      setRouteData(null);
      setRouteError('');
      return;
    }

    if (!isValidCoordinatePair(destination.lat, destination.lon)) {
      setRouteData(null);
      setRouteError('Selected destination has invalid coordinates.');
      return;
    }

    const normalized = {
      id:
        destination.id ||
        `dest-${Number(destination.lat).toFixed(4)}-${Number(destination.lon).toFixed(4)}`,
      name: destination.name || 'Selected Destination',
      address: destination.address || '',
      lat: Number(destination.lat),
      lon: Number(destination.lon),
      isHospital: Boolean(destination.isHospital),
      source:
        destination.source || (destination.isHospital ? 'overpass' : 'geocoded'),
      sourceType:
        destination.sourceType ||
        (destination.isHospital ? 'hospital' : 'search'),
    };

    setSelectedHospital(normalized);
    setSosFieldErrors((prev) =>
      prev.hospital ? { ...prev, hospital: '' } : prev
    );
    setSosValidationErrors([]);
    setSosApiError('');
    setRecentDestinations((prev) => saveRecentDestination(prev, normalized));

    setFocusRequestId((prev) => prev + 1);
  }, []);

  // Driver registration field handlers inside SOS emergency modal
  const handleDriverNameChange = useCallback((value) => {
    setDriverName(value);
    setSosFieldErrors((prev) =>
      prev.driverName ? { ...prev, driverName: '' } : prev
    );
    setSosValidationErrors([]);
    setSosApiError('');
  }, []);

  const handleAmbulanceNumberChange = useCallback((value) => {
    setAmbulanceNumber(value);
    setSosFieldErrors((prev) =>
      prev.ambulanceNumber ? { ...prev, ambulanceNumber: '' } : prev
    );
    setSosValidationErrors([]);
    setSosApiError('');
  }, []);

  // Unified handler for LocationPickerSheet selection
  const handlePickerSelect = useCallback(
    (targetMode, item) => {
      if (targetMode === 'source') {
        handleSelectSource(item);
      } else if (targetMode === 'destination') {
        handleSelectHospital(item);
      }
    },
    [handleSelectSource, handleSelectHospital]
  );

  const handlePickerClear = useCallback(
    (targetMode) => {
      if (targetMode === 'source') {
        handleSelectSource(null);
      } else if (targetMode === 'destination') {
        handleSelectHospital(null);
      }
    },
    [handleSelectSource, handleSelectHospital]
  );

  const handleClearRecents = useCallback((targetMode) => {
    if (targetMode === 'source') {
      setRecentSources(clearRecentSources());
    } else if (targetMode === 'destination') {
      setRecentDestinations(clearRecentDestinations());
    }
  }, []);

  // Task 2: Functional Swap button with clear validation when one field is empty
  const handleSwapEndpoints = useCallback(() => {
    if (activeEmergencyRef.current) {
      return;
    }

    if (!hasValidOrigin(driverOrigin) || !hasValidDestination(selectedHospital)) {
      setStatusNotice(
        'Select both a starting location and a destination before swapping.'
      );
      return;
    }

    setStatusNotice('');
    const nextSource = {
      id: selectedHospital.id || 'swapped-source',
      name: selectedHospital.name,
      label: selectedHospital.name,
      address: selectedHospital.address || '',
      lat: selectedHospital.lat,
      lon: selectedHospital.lon,
      isDemo: false,
      isHospital: Boolean(selectedHospital.isHospital),
      source: selectedHospital.source || 'geocoded',
      sourceType: selectedHospital.isHospital ? 'hospital' : 'search',
    };

    const nextDestination = {
      id: driverOrigin.id || 'swapped-destination',
      name: driverOrigin.name || driverOrigin.label || 'Selected Location',
      address:
        driverOrigin.address ||
        `${driverOrigin.lat.toFixed(5)}, ${driverOrigin.lon.toFixed(5)}`,
      lat: driverOrigin.lat,
      lon: driverOrigin.lon,
      isHospital: Boolean(driverOrigin.isHospital),
      source: driverOrigin.source || 'geocoded',
      sourceType: driverOrigin.sourceType || 'search',
    };

    setDriverOrigin(nextSource);
    setSelectedHospital(nextDestination);
    setHospitalSearchCenter({
      lat: nextSource.lat,
      lon: nextSource.lon,
      isDemo: false,
    });
  }, [driverOrigin, selectedHospital]);

  // Task 6: Choose on Map workflow with reverse geocoding and confirmation
  const handleStartMapPick = useCallback((targetMode) => {
    if (reverseGeocodeAbortRef.current) {
      reverseGeocodeAbortRef.current.abort();
    }
    setPickerMode(null);
    setDraftPickPoint(null);
    setIsResolvingPick(false);
    setMapPickMode(targetMode);
  }, []);

  const handleMapPickPoint = useCallback(async (lat, lon) => {
    if (reverseGeocodeAbortRef.current) {
      reverseGeocodeAbortRef.current.abort();
    }
    const controller = new AbortController();
    reverseGeocodeAbortRef.current = controller;

    setDraftPickPoint({
      id: `map-pin-${lat.toFixed(4)}-${lon.toFixed(4)}`,
      name: `Pinned Location (${lat.toFixed(4)}, ${lon.toFixed(4)})`,
      address: `${lat.toFixed(5)}, ${lon.toFixed(5)}`,
      lat,
      lon,
      isDemo: false,
      isHospital: false,
      source: 'map_pin',
      sourceType: 'map_pin',
    });
    setIsResolvingPick(true);

    try {
      const resolved = await reverseGeocodeCoordinates(lat, lon, {
        signal: controller.signal,
      });
      if (controller.signal.aborted) {
        return;
      }
      setDraftPickPoint(resolved);
    } catch (error) {
      if (error.name === 'AbortError') {
        return;
      }
      // Keep coordinate fallback draft point on reverse geocode failure
    } finally {
      if (!controller.signal.aborted) {
        setIsResolvingPick(false);
      }
    }
  }, []);

  const handleConfirmMapPick = useCallback(() => {
    if (!mapPickMode || !draftPickPoint) {
      return;
    }
    if (mapPickMode === 'source') {
      handleSelectSource(draftPickPoint);
    } else if (mapPickMode === 'destination') {
      handleSelectHospital(draftPickPoint);
    }
    setMapPickMode(null);
    setDraftPickPoint(null);
    setIsResolvingPick(false);
  }, [mapPickMode, draftPickPoint, handleSelectSource, handleSelectHospital]);

  const handleCancelMapPick = useCallback(() => {
    if (reverseGeocodeAbortRef.current) {
      reverseGeocodeAbortRef.current.abort();
    }
    setMapPickMode(null);
    setDraftPickPoint(null);
    setIsResolvingPick(false);
  }, []);

  const handleFocusHospital = useCallback(() => {
    if (selectedHospital) {
      setFocusRequestId((prev) => prev + 1);
    }
  }, [selectedHospital]);

  const handleClearSelection = useCallback(() => {
    if (activeEmergencyRef.current) {
      return;
    }
    setSelectedHospital(null);
    setRouteData(null);
    setRouteError('');
  }, []);

  const handleZoomIn = useCallback(() => {
    if (mapInstanceRef.current) {
      mapInstanceRef.current.zoomIn();
    }
  }, []);

  const handleZoomOut = useCallback(() => {
    if (mapInstanceRef.current) {
      mapInstanceRef.current.zoomOut();
    }
  }, []);

  // Explicitly request real device GPS (never silently substitutes demo coordinates)
  // During an active emergency, re-centres the map on the ambulance without changing route origin
  const handleEnableDriverLocation = useCallback(async (options) => {
    if (activeEmergencyRef.current) {
      if (
        mapInstanceRef.current &&
        ambulancePosition &&
        isValidCoordinatePair(ambulancePosition.lat, ambulancePosition.lon)
      ) {
        mapInstanceRef.current.panTo(
          [ambulancePosition.lat, ambulancePosition.lon],
          { animate: true, duration: 0.65 }
        );
      }
      return false;
    }
    setGpsError('');
    setStatusNotice('');
    setIsLocatingDriver(true);

    try {
      const coords = await requestDriverGPSPosition();
      // The driver typed a start while the GPS was searching: keep the typed one
      if (options?.onlyIfEmpty && driverOriginRef.current) {
        return false;
      }
      setDriverOrigin({
        id: 'live-gps-origin',
        name: 'Current GPS Location',
        label: 'Current GPS Location',
        address: `${coords.lat.toFixed(5)}, ${coords.lon.toFixed(5)}`,
        lat: coords.lat,
        lon: coords.lon,
        isDemo: false,
        isHospital: false,
        source: 'gps',
        sourceType: 'gps',
      });
      setHospitalSearchCenter({
        lat: coords.lat,
        lon: coords.lon,
        isDemo: false,
      });
      setSosFieldErrors((prev) =>
        prev.location ? { ...prev, location: '' } : prev
      );
      setOriginFocusRequestId((prev) => prev + 1);
      return true;
    } catch (error) {
      setGpsError(error.message || 'Unable to access current GPS location.');
      return false;
    } finally {
      setIsLocatingDriver(false);
    }
  }, [ambulancePosition]);

  // Optional Bengaluru demonstration starting location (explicit demo mode only)
  const handleUseDemoOrigin = useCallback(() => {
    if (activeEmergencyRef.current) {
      return;
    }
    setGpsError('');
    setStatusNotice('');
    setDriverOrigin({
      id: 'bengaluru-demo-origin',
      name: BENGALURU_DEMO_ORIGIN.label,
      label: BENGALURU_DEMO_ORIGIN.label,
      address: 'Bengaluru, Karnataka (Optional Demo Start)',
      lat: BENGALURU_DEMO_ORIGIN.lat,
      lon: BENGALURU_DEMO_ORIGIN.lon,
      isDemo: true,
      isHospital: false,
      source: 'demo',
      sourceType: 'demo',
    });
    setHospitalSearchCenter({
      lat: BENGALURU_DEMO_ORIGIN.lat,
      lon: BENGALURU_DEMO_ORIGIN.lon,
      isDemo: true,
    });
    setSosFieldErrors((prev) =>
      prev.location ? { ...prev, location: '' } : prev
    );
    setOriginFocusRequestId((prev) => prev + 1);
  }, []);

  const handleRetryHospitals = useCallback(() => {
    const remaining = getOverpassRetryAfterSeconds();
    if (remaining > 0) {
      setOverpassCooldownSeconds(remaining);
      return;
    }
    setHospitalReloadId((prev) => prev + 1);
  }, []);

  const handleRetryRoute = useCallback(() => {
    setRouteRetryId((prev) => prev + 1);
  }, []);

  // Open unified SOS Emergency modal (prefills saved driver details and auto-detects GPS if needed)
  const handleOpenRiskModal = useCallback(() => {
    if (activeEmergencyRef.current || isSubmittingSOSRef.current) {
      return;
    }

    setSosFieldErrors({});
    setSosValidationErrors([]);
    setSosApiError('');
    setIsRiskModalOpen(true);

    if (!hasValidOrigin(driverOrigin) && !isLocatingDriver) {
      handleEnableDriverLocation({ onlyIfEmpty: true });
    }
  }, [driverOrigin, isLocatingDriver, handleEnableDriverLocation]);

  const handleCancelRiskModal = useCallback(() => {
    if (isSubmittingSOSRef.current) {
      return;
    }
    setIsRiskModalOpen(false);
    setSosFieldErrors({});
    setSosValidationErrors([]);
    setSosApiError('');
  }, []);

  const handleSelectRisk = useCallback((riskId) => {
    setSelectedRisk(riskId);
    setSosFieldErrors((prev) =>
      prev.riskLevel ? { ...prev, riskLevel: '' } : prev
    );
    setSosApiError('');
    setSosValidationErrors([]);
  }, []);

  // Validate all required fields and submit POST /api/sos via untouched api.js
  const handleConfirmSOS = useCallback(async (andSimulate) => {
    if (activeEmergencyRef.current || isSubmittingSOSRef.current) {
      return;
    }

    const validation = validateSOSRequest({
      driverName,
      ambulanceNumber,
      selectedHospital,
      driverOrigin,
      riskLevel: selectedRisk,
    });

    if (!validation.isValid) {
      setSosFieldErrors(validation.fieldErrors);
      setSosValidationErrors(validation.errors);
      setSosApiError('');
      return;
    }

    setSosFieldErrors({});
    setSosValidationErrors([]);
    setSosApiError('');

    isSubmittingSOSRef.current = true;
    setIsSubmittingSOS(true);

    try {
      const payload = buildSOSPayload({
        driverName,
        ambulanceNumber,
        selectedHospital,
        driverOrigin,
        riskLevel: selectedRisk,
      });

      // Send the blue road route too. Without one, send a straight line
      const response = await sendSOS({
        ...payload,
        route: routeData?.coordinates ?? [
          [payload.lat, payload.lon],
          payload.destination,
        ],
      });

      // Persist valid driver details locally for future SOS prefill (editable anytime)
      saveStoredDriverProfile({
        driverName: payload.driver,
        ambulanceNumber: payload.ambulance,
      });

      simulateAfterSosRef.current = andSimulate === true;
      const useRealGps =
        isRealGpsSource(driverOrigin) && !simulateAfterSosRef.current;

      const confirmedEmergency = {
        emergencyId: response.emergency_id,
        ambulance: payload.ambulance,
        driverName: payload.driver,
        message: response.message || 'EMERGENCY RECEIVED',
        riskLevel: selectedRisk,
        backendRisk: payload.risk,
        sourceName:
          driverOrigin.name || driverOrigin.label || 'Selected Location',
        isDemoSource: Boolean(driverOrigin.isDemo),
        isGpsSource: useRealGps,
        hospitalName: selectedHospital.name,
        hospitalCoords: [selectedHospital.lat, selectedHospital.lon],
        isMock: MOCK_MODE,
      };

      stopSimulationTimers();
      stopGpsTracking();
      stopJunctionPolling();
      tripCompletedRef.current = false;
      activeEmergencyRef.current = confirmedEmergency;
      setActiveEmergency(confirmedEmergency);
      setSimulationStatus('idle');
      setLocationSyncError('');
      setCompleteTripError('');
      setIsRiskModalOpen(false);
      setSosApiError('');

      // Start automatic 3-second live traffic junction status polling via src/services/api.js
      const poller = createJunctionPoller({
        emergencyId: confirmedEmergency.emergencyId,
        fetchJunctionStatusFn: getJunctionStatus,
        canPollFn: () =>
          Boolean(
            activeEmergencyRef.current &&
              activeEmergencyRef.current.emergencyId ===
                confirmedEmergency.emergencyId &&
              !tripCompletedRef.current
          ),
        onLoadingChange: (loading) => {
          if (
            tripCompletedRef.current ||
            !activeEmergencyRef.current ||
            activeEmergencyRef.current.emergencyId !==
              confirmedEmergency.emergencyId
          ) {
            return;
          }
          setIsLoadingJunctions(loading);
        },
        onSuccess: (result) => {
          if (
            tripCompletedRef.current ||
            !activeEmergencyRef.current ||
            activeEmergencyRef.current.emergencyId !==
              confirmedEmergency.emergencyId
          ) {
            return;
          }
          junctionsRef.current = result.junctions;
          speedUpRef.current = result.speedUp;
          setJunctions(result.junctions);
          setLastJunctionUpdate(result.updatedAt);
          setJunctionError('');
        },
        onError: (message) => {
          if (
            tripCompletedRef.current ||
            !activeEmergencyRef.current ||
            activeEmergencyRef.current.emergencyId !==
              confirmedEmergency.emergencyId
          ) {
            return;
          }
          // The admin closed this trip, so stop here too
          if (message.startsWith('No active trip')) {
            tripCompletedRef.current = true;
            activeEmergencyRef.current = null;
            stopJunctionPolling();
            stopGpsTracking();
            stopSimulationTimers();
            setActiveEmergency(null);
            setSimulationStatus('idle');
            setAmbulancePosition(null);
            setRemainingDistanceMeters(null);
            setStatusNotice('The control room closed this trip.');
            return;
          }
          // Preserve last valid junctions while clearly surfacing the polling failure
          setJunctionError(message);
        },
        pollIntervalMs: JUNCTION_POLL_INTERVAL_MS,
      });

      junctionPollerRef.current = poller;
      poller.start();

      if (useRealGps) {
        // Step 5: Start continuous real-time GPS monitoring via watchPosition() ONLY after successful SOS with a GPS source
        const tracker = createRealGpsTracker({
          emergencyId: confirmedEmergency.emergencyId,
          ambulance: confirmedEmergency.ambulance,
          initialPosition: {
            lat: driverOrigin.lat,
            lon: driverOrigin.lon,
          },
          destinationCoords: confirmedEmergency.hospitalCoords,
          canSendFn: () =>
            Boolean(
              activeEmergencyRef.current &&
                activeEmergencyRef.current.emergencyId ===
                  confirmedEmergency.emergencyId &&
                !tripCompletedRef.current &&
                !isCompletingTripRef.current &&
                !isSimulationRunningRef.current
            ),
          sendLocationFn: sendLocationUpdate,
          onPositionUpdate: (update) => {
            if (
              tripCompletedRef.current ||
              !activeEmergencyRef.current ||
              activeEmergencyRef.current.emergencyId !==
                confirmedEmergency.emergencyId
            ) {
              return;
            }
            setAmbulancePosition({
              lat: update.lat,
              lon: update.lon,
              bearingDeg: update.bearingDeg,
            });
            if (Number.isFinite(update.remainingDistanceMeters)) {
              setRemainingDistanceMeters(update.remainingDistanceMeters);
            }
            setAmbulanceFollowTick((prev) => prev + 1);
          },
          onStatusChange: (status) => {
            if (
              tripCompletedRef.current ||
              !activeEmergencyRef.current ||
              activeEmergencyRef.current.emergencyId !==
                confirmedEmergency.emergencyId
            ) {
              return;
            }
            setGpsTrackingStatus(status);
            if (status === 'error' || status === 'idle') {
              isGpsTrackingActiveRef.current = false;
            }
          },
          onErrorChange: (message) => {
            if (
              tripCompletedRef.current ||
              !activeEmergencyRef.current ||
              activeEmergencyRef.current.emergencyId !==
                confirmedEmergency.emergencyId
            ) {
              return;
            }
            setGpsTrackingError(message);
          },
          onSyncErrorChange: (message) => {
            if (
              tripCompletedRef.current ||
              !activeEmergencyRef.current ||
              activeEmergencyRef.current.emergencyId !==
                confirmedEmergency.emergencyId
            ) {
              return;
            }
            setLocationSyncError(message);
          },
          updateIntervalMs: GPS_UPDATE_INTERVAL_MS,
        });

        gpsTrackerRef.current = tracker;
        const started = tracker.start();
        isGpsTrackingActiveRef.current = started;
      } else if (
        routeData &&
        Array.isArray(routeData.coordinates) &&
        routeData.coordinates.length >= 2
      ) {
        try {
          const profile = buildRouteProfile(routeData.coordinates);
          const startSample = sampleRouteAtDistance(profile, 0);
          setAmbulancePosition({
            lat: startSample.lat,
            lon: startSample.lon,
            bearingDeg: startSample.bearingDeg,
          });
          setRemainingDistanceMeters(profile.totalDistanceMeters);
          setAmbulanceFollowTick((prev) => prev + 1);
        } catch {
          setAmbulancePosition({
            lat: driverOrigin.lat,
            lon: driverOrigin.lon,
            bearingDeg: 0,
          });
          setRemainingDistanceMeters(null);
        }
      } else {
        setAmbulancePosition({
          lat: driverOrigin.lat,
          lon: driverOrigin.lon,
          bearingDeg: 0,
        });
        setRemainingDistanceMeters(null);
      }
    } catch (error) {
      setSosApiError(
        error.message ||
          'Failed to submit SOS emergency request. Please try again.'
      );
    } finally {
      isSubmittingSOSRef.current = false;
      setIsSubmittingSOS(false);
    }
  }, [
    driverName,
    ambulanceNumber,
    selectedHospital,
    driverOrigin,
    selectedRisk,
    routeData,
    stopSimulationTimers,
    stopGpsTracking,
    stopJunctionPolling,
  ]);

  // Step 4: Send non-overlapping POST /api/location via untouched src/services/api.js
  const dispatchSimulatedLocation = useCallback(async (lat, lon) => {
    const currentEmergency = activeEmergencyRef.current;
    if (
      !currentEmergency ||
      currentEmergency.isGpsSource ||
      isGpsTrackingActiveRef.current ||
      tripCompletedRef.current ||
      isCompletingTripRef.current ||
      locationRequestInFlightRef.current
    ) {
      return;
    }

    locationRequestInFlightRef.current = true;
    try {
      await sendLocationUpdate({
        emergency_id: currentEmergency.emergencyId,
        ambulance: currentEmergency.ambulance,
        lat,
        lon,
      });

      if (
        !tripCompletedRef.current &&
        activeEmergencyRef.current &&
        activeEmergencyRef.current.emergencyId === currentEmergency.emergencyId
      ) {
        setLocationSyncError('');
      }
    } catch (error) {
      if (
        !tripCompletedRef.current &&
        activeEmergencyRef.current &&
        activeEmergencyRef.current.emergencyId === currentEmergency.emergencyId
      ) {
        setLocationSyncError(
          error.message || 'Unable to sync ambulance location with backend.'
        );
      }
    } finally {
      locationRequestInFlightRef.current = false;
    }
  }, []);

  // Step 4: Start ambulance movement simulation strictly along ordered OSRM road geometry
  // Strictly separated from real GPS tracking so both can never run simultaneously
  const handleStartSimulation = useCallback(() => {
    if (
      !activeEmergencyRef.current ||
      tripCompletedRef.current ||
      isCompletingTripRef.current ||
      isSimulationRunningRef.current
    ) {
      return;
    }

    if (
      !routeData ||
      !Array.isArray(routeData.coordinates) ||
      routeData.coordinates.length < 2
    ) {
      setRouteError(
        'A valid OSRM road route is required before starting ambulance simulation.'
      );
      return;
    }

    let profile;
    try {
      profile = buildRouteProfile(routeData.coordinates);
    } catch (error) {
      setRouteError(
        error.message || 'Unable to initialize road route simulation.'
      );
      return;
    }

    // The trip used the live GPS until now: stop it, so that only one of them moves
    if (activeEmergencyRef.current.isGpsSource) {
      stopGpsTracking();
      const simulated = { ...activeEmergencyRef.current, isGpsSource: false };
      activeEmergencyRef.current = simulated;
      setActiveEmergency(simulated);
    }

    stopSimulationTimers();
    isSimulationRunningRef.current = true;
    setSimulationStatus('running');
    setLocationSyncError('');
    setCompleteTripError('');

    const startSample = sampleRouteAtDistance(profile, 0);
    setAmbulancePosition({
      lat: startSample.lat,
      lon: startSample.lon,
      bearingDeg: startSample.bearingDeg,
    });
    setRemainingDistanceMeters(startSample.remainingDistanceMeters);
    setAmbulanceFollowTick((prev) => prev + 1);
    dispatchSimulatedLocation(startSample.lat, startSample.lon);

    if (startSample.isArrived) {
      isSimulationRunningRef.current = false;
      setSimulationStatus('arrived');
      return;
    }

    let currentTargetMeters = Math.min(
      profile.stepDistanceMeters,
      profile.totalDistanceMeters
    );

    setSimulationLeg({
      profile,
      fromMeters: 0,
      toMeters: currentTargetMeters,
      startTimeMs: performance.now(),
      durationMs: SIMULATION_UPDATE_INTERVAL_MS / speedUpRef.current,
    });

    // Tick often and count the time. In fast forward 3 seconds are over sooner
    let countedMs = 0;
    simulationIntervalRef.current = steadyInterval(() => {
      countedMs += SIMULATION_TICK_MS * speedUpRef.current;
      if (countedMs < SIMULATION_UPDATE_INTERVAL_MS) {
        return;
      }
      countedMs -= SIMULATION_UPDATE_INTERVAL_MS;
      if (
        !activeEmergencyRef.current ||
        tripCompletedRef.current ||
        !isSimulationRunningRef.current
      ) {
        stopSimulationTimers();
        return;
      }

      const sampled = sampleRouteAtDistance(profile, currentTargetMeters);

      setAmbulancePosition({
        lat: sampled.lat,
        lon: sampled.lon,
        bearingDeg: sampled.bearingDeg,
      });
      setRemainingDistanceMeters(sampled.remainingDistanceMeters);
      setAmbulanceFollowTick((prev) => prev + 1);
      dispatchSimulatedLocation(sampled.lat, sampled.lon);

      if (sampled.isArrived) {
        stopSimulationTimers();
        setSimulationStatus('arrived');
        return;
      }

      const nextFromMeters = currentTargetMeters;
      currentTargetMeters = Math.min(
        nextFromMeters + profile.stepDistanceMeters,
        profile.totalDistanceMeters
      );

      // A real ambulance does not drive over a red light, so wait at the line
      const stopMeters = nextStopLine(junctionsRef.current, nextFromMeters);
      if (stopMeters !== null) {
        currentTargetMeters = Math.min(currentTargetMeters, stopMeters);
      }
      setIsWaitingAtSignal(currentTargetMeters === nextFromMeters);

      setSimulationLeg({
        profile,
        fromMeters: nextFromMeters,
        toMeters: currentTargetMeters,
        startTimeMs: performance.now(),
        durationMs: SIMULATION_UPDATE_INTERVAL_MS / speedUpRef.current,
      });
    }, SIMULATION_TICK_MS);
  }, [routeData, stopSimulationTimers, stopGpsTracking, dispatchSimulatedLocation]);

  // "Send SOS & simulate drive": start to drive as soon as the trip exists
  useEffect(() => {
    if (activeEmergency && simulateAfterSosRef.current) {
      simulateAfterSosRef.current = false;
      handleStartSimulation();
    }
  }, [activeEmergency, handleStartSimulation]);

  // Step 4: Complete active emergency trip, stop all timers, and block further location updates
  const handleCompleteTrip = useCallback(async () => {
    const currentEmergency = activeEmergencyRef.current;
    if (
      !currentEmergency ||
      isCompletingTripRef.current ||
      tripCompletedRef.current
    ) {
      return;
    }

    isCompletingTripRef.current = true;
    setIsCompletingTrip(true);
    setCompleteTripError('');

    try {
      await completeTrip({
        emergency_id: currentEmergency.emergencyId,
        ambulance: currentEmergency.ambulance,
      });

      tripCompletedRef.current = true;
      activeEmergencyRef.current = null;
      stopJunctionPolling();
      stopGpsTracking();
      stopSimulationTimers();
      setActiveEmergency(null);
      setSimulationStatus('idle');
      setAmbulancePosition(null);
      setRemainingDistanceMeters(null);
      setLocationSyncError('');
      setCompleteTripError('');
      setStatusNotice('Trip completed successfully.');
    } catch (error) {
      setCompleteTripError(
        error.message || 'Failed to complete trip. Please try again.'
      );
    } finally {
      isCompletingTripRef.current = false;
      setIsCompletingTrip(false);
    }
  }, [stopSimulationTimers, stopGpsTracking, stopJunctionPolling]);

  // What the page shows: a watched test drive, or the own trip
  const shownEmergency = watched ? watched.emergency : activeEmergency;
  const shownOrigin = watched ? watched.origin : driverOrigin;
  const shownHospital = watched ? watched.hospital : selectedHospital;

  const activeBannerMessage = !isOnline
    ? 'No internet connection. Map tiles, location search, and road routing require connectivity.'
    : gpsError || statusNotice;

  const isBannerWarningOnly = Boolean(statusNotice && !gpsError && isOnline);

  return (
    <main className={`rr-map-shell ${shownEmergency ? 'rr-on-trip' : ''}`}>
      <NavigationMap
        hospitals={hospitals}
        selectedHospital={shownHospital}
        driverOrigin={shownOrigin}
        routeCoordinates={watched ? watched.points : routeData?.coordinates ?? null}
        ambulancePosition={watched ? watched.position : ambulancePosition}
        simulationLeg={watched ? watched.leg : simulationLeg}
        ambulanceFollowTick={watched ? watched.tick : ambulanceFollowTick}
        isSimulating={Boolean(watched) || simulationStatus === 'running'}
        isGpsTracking={Boolean(
          activeEmergency &&
            activeEmergency.isGpsSource &&
            (gpsTrackingStatus === 'active' ||
              gpsTrackingStatus === 'signal_lost')
        )}
        activeEmergencyId={shownEmergency ? shownEmergency.emergencyId : null}
        mapPickMode={mapPickMode}
        draftPickPoint={draftPickPoint}
        focusRequestId={focusRequestId}
        originFocusRequestId={originFocusRequestId}
        onSelectHospital={handleSelectHospital}
        onMapPickPoint={handleMapPickPoint}
        onMapAreaChange={handleMapAreaChange}
        onMapReady={handleMapReady}
      />

      {!mapPickMode && (
        <TopNavigationHud
          driverOrigin={shownOrigin}
          selectedHospital={shownHospital}
          activeEmergency={shownEmergency}
          isSubmittingSOS={isSubmittingSOS}
          hospitalSource={hospitalSource}
          hospitalError={hospitalError}
          isLoadingHospitals={isLoadingHospitals}
          overpassCooldownSeconds={overpassCooldownSeconds}
          onPressSOS={handleOpenRiskModal}
          onOpenSourcePicker={() => setPickerMode('source')}
          onOpenDestinationPicker={() => setPickerMode('destination')}
          onSwapEndpoints={handleSwapEndpoints}
          onUseDemoOrigin={handleUseDemoOrigin}
          onRetryHospitals={handleRetryHospitals}
        />
      )}

      {mapPickMode && (
        <MapPickOverlay
          pickTarget={mapPickMode}
          draftPoint={draftPickPoint}
          isResolvingAddress={isResolvingPick}
          onConfirm={handleConfirmMapPick}
          onCancel={handleCancelMapPick}
        />
      )}

      {activeBannerMessage && !mapPickMode && !isRiskModalOpen && (
        <div
          className={`rr-floating-banner ${
            isBannerWarningOnly ? 'rr-floating-banner-info' : ''
          }`}
          role="alert"
        >
          <span>{activeBannerMessage}</span>
          {(gpsError || statusNotice) && isOnline && (
            <button
              type="button"
              className="rr-floating-banner-close"
              onClick={() => {
                setGpsError('');
                setStatusNotice('');
              }}
            >
              Dismiss
            </button>
          )}
        </div>
      )}

      <MapControls
        hasDriverOrigin={Boolean(driverOrigin)}
        isLocatingDriver={isLocatingDriver}
        onZoomIn={handleZoomIn}
        onZoomOut={handleZoomOut}
        onLocateDriver={handleEnableDriverLocation}
      />

      {!mapPickMode && (
        <div className="rr-bottom-dock">
          {shownEmergency ? (
            <div className="rr-emergency-dock-stack">
              <ActiveEmergencyCard
                emergency={shownEmergency}
                routeData={watched ? null : routeData}
                isRouting={isRouting}
                routeError={routeError}
                simulationStatus={watched ? 'running' : simulationStatus}
                isWaitingAtSignal={watched ? watched.isWaiting : isWaitingAtSignal}
                gpsTrackingStatus={gpsTrackingStatus}
                gpsTrackingError={gpsTrackingError}
                isOnline={isOnline}
                ambulancePosition={watched ? watched.position : ambulancePosition}
                remainingDistanceMeters={
                  watched ? watched.remaining : remainingDistanceMeters
                }
                locationSyncError={locationSyncError}
                completeTripError={completeTripError}
                isCompletingTrip={isCompletingTrip}
                onStartSimulation={handleStartSimulation}
                onCompleteTrip={handleCompleteTrip}
                onRetryRoute={handleRetryRoute}
                otherAmbulances={watched ? watched.ambulances : []}
                onChooseAmbulance={chooseAmbulance}
                onLeave={leave}
              />

              <JunctionStatus
                isEmergencyActive={Boolean(shownEmergency)}
                junctions={watched ? watched.junctions : junctions}
                lastJunctionUpdate={watched ? watched.updatedAt : lastJunctionUpdate}
                isLoadingJunctions={isLoadingJunctions}
                junctionError={junctionError}
              />
            </div>
          ) : (
            <DestinationPanel
              selectedHospital={selectedHospital}
              driverOrigin={driverOrigin}
              routeData={routeData}
              isRouting={isRouting}
              routeError={routeError}
              onRetryRoute={handleRetryRoute}
              onFocusHospital={handleFocusHospital}
              onClearSelection={handleClearSelection}
            />
          )}
        </div>
      )}

      <LocationPickerSheet
        mode={pickerMode}
        driverOrigin={driverOrigin}
        selectedHospital={selectedHospital}
        hospitals={hospitals}
        isLoadingHospitals={isLoadingHospitals}
        hospitalSource={hospitalSource}
        hospitalError={hospitalError}
        overpassCooldownSeconds={overpassCooldownSeconds}
        recentSources={recentSources}
        recentDestinations={recentDestinations}
        isLocatingDriver={isLocatingDriver}
        gpsError={gpsError}
        onSelectLocation={handlePickerSelect}
        onClearLocation={handlePickerClear}
        onUseCurrentLocation={handleEnableDriverLocation}
        onUseDemoOrigin={handleUseDemoOrigin}
        onStartMapPick={handleStartMapPick}
        onClearRecents={handleClearRecents}
        onRetryHospitals={handleRetryHospitals}
        onClose={() => setPickerMode(null)}
      />

      <RiskLevelModal
        isOpen={isRiskModalOpen}
        driverName={driverName}
        ambulanceNumber={ambulanceNumber}
        selectedRisk={selectedRisk}
        selectedHospital={selectedHospital}
        hospitals={hospitals}
        driverOrigin={driverOrigin}
        isLocatingDriver={isLocatingDriver}
        gpsError={gpsError}
        fieldErrors={sosFieldErrors}
        validationErrors={sosValidationErrors}
        apiError={sosApiError}
        isSubmitting={isSubmittingSOS}
        onDriverNameChange={handleDriverNameChange}
        onAmbulanceNumberChange={handleAmbulanceNumberChange}
        onSelectRisk={handleSelectRisk}
        onSelectSource={handleSelectSource}
        routeData={routeData}
        isRouting={isRouting}
        routeError={routeError}
        onRetryRoute={handleRetryRoute}
        onSelectHospital={handleSelectHospital}
        onDetectGpsLocation={handleEnableDriverLocation}
        onConfirm={handleConfirmSOS}
        onCancel={handleCancelRiskModal}
      />
    </main>
  );
}
