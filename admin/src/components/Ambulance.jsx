import { useEffect, useMemo, useRef } from "react";
import L from "leaflet";
import { useMap } from "react-leaflet";
import { positionAt, routeLengths } from "../geo.js";

const CATCH_UP = 0.8; // how fast a small position error is corrected
const MAX_GUESS_SECONDS = 3; // never drive longer than this without new data
const SPLIT_THROTTLE_MS = 500;
const JUMP_THRESHOLD_M = 300;

// Build the Leaflet divIcon HTML with a north-pointing ambulance SVG and a non-rotating label.
function createAmbulanceIcon() {
  const html = `
    <div class="ambulance-icon-box">
      <svg class="ambulance-svg" width="26" height="50" viewBox="0 0 26 50" xmlns="http://www.w3.org/2000/svg">
        <rect x="2" y="2" width="22" height="46" rx="5" fill="#ffffff" stroke="#4b5563" stroke-width="1.5" />
        <path d="M5 9 Q13 6 21 9 L19 15 L7 15 Z" fill="#1f2937" />
        <rect class="amb-light-red" x="6" y="17" width="6" height="3.5" rx="1" fill="#dc2626" />
        <rect class="amb-light-blue" x="14" y="17" width="6" height="3.5" rx="1" fill="#2563eb" />
        <rect x="11.5" y="25" width="3" height="12" fill="#dc2626" />
        <rect x="7" y="29.5" width="12" height="3" fill="#dc2626" />
      </svg>
      <div class="ambulance-label-wrap">
        <div class="ambulance-label"></div>
        <div class="ambulance-gps-lost" style="display:none">GPS LOST: estimated position</div>
      </div>
    </div>
  `;

  return L.divIcon({
    className: "ambulance-marker-wrap",
    html,
    iconSize: [26, 50],
    iconAnchor: [13, 25],
  });
}

// Update the marker's text label, GPS-lost warning, and opacity.
function updateMarkerDetails(marker, trip) {
  marker.setOpacity(trip.gps_lost ? 0.5 : 1);
  const el = marker.getElement();
  if (!el) {
    return;
  }
  const labelEl = el.querySelector(".ambulance-label");
  if (labelEl) {
    labelEl.textContent = trip.ambulance;
  }
  const gpsEl = el.querySelector(".ambulance-gps-lost");
  if (gpsEl) {
    gpsEl.style.display = trip.gps_lost ? "block" : "none";
  }
}

// Render and smoothly animate one ambulance marker along its route.
export default function Ambulance({
  trip,
  route,
  isFollowed,
  isFollowing,
  receivedAt,
  speedUp,
  onShownChange,
  onPositionFrame,
}) {
  const map = useMap();
  const points = route?.points || [];
  const lengths = useMemo(() => routeLengths(points), [points]);

  const markerRef = useRef(null);
  const rafRef = useRef(null);
  const shownRef = useRef(trip.progress || 0);
  const liveRef = useRef({});
  const headingRef = useRef(0);
  const routeVersionRef = useRef(route?.version);
  const versionRef = useRef(route?.version);
  versionRef.current = route?.version;
  const lastSplitTimeRef = useRef(0);
  const zoomingRef = useRef(false);

  const pointsRef = useRef(points);
  const lengthsRef = useRef(lengths);
  const isFollowedRef = useRef(isFollowed);
  const isFollowingRef = useRef(isFollowing);
  const onShownChangeRef = useRef(onShownChange);
  const onPositionFrameRef = useRef(onPositionFrame);

  liveRef.current = { trip, receivedAt, speed: (trip.speed || 0) * speedUp };
  pointsRef.current = points;
  lengthsRef.current = lengths;
  isFollowedRef.current = isFollowed;
  isFollowingRef.current = isFollowing;
  onShownChangeRef.current = onShownChange;
  onPositionFrameRef.current = onPositionFrame;

  // Estimate where the ambulance is now: last progress + speed x time since then.
  // It never drives into the cars at a signal: "stop" of the backend is behind them.
  function progressNow() {
    const live = liveRef.current;
    const age = Math.min(
      MAX_GUESS_SECONDS,
      (performance.now() - live.receivedAt) / 1000
    );
    let metres = live.trip.progress + live.speed * Math.max(0, age);
    let waiting = false;
    const next = (live.trip.junctions || []).find(
      (item) => item.status !== "passed" && item.line >= live.trip.progress
    );
    if (next && next.stop !== null && metres > next.stop) {
      metres = Math.max(live.trip.progress, next.stop);
      waiting = true;
    }
    return { target: Math.min(metres, live.trip.total), waiting };
  }

  // Move the marker to the given route metres, rotate only the SVG, and pan if followed.
  function applyPosition(metres, forceSplit) {
    const marker = markerRef.current;
    const pts = pointsRef.current;
    const lens = lengthsRef.current;
    if (!marker || pts.length === 0) {
      return;
    }

    const pos = positionAt(pts, lens, metres);
    marker.setLatLng([pos.lat, pos.lon]);

    const oldAngle = ((headingRef.current % 360) + 360) % 360;
    const change = ((pos.heading - oldAngle + 540) % 360) - 180;
    headingRef.current += change;

    const el = marker.getElement();
    if (el) {
      const svgEl = el.querySelector(".ambulance-svg");
      if (svgEl) {
        // Zoomed in very far, the ambulance keeps its real size (6 m) on the map
        const earth = 40075016.686 * Math.cos((pos.lat * Math.PI) / 180);
        const pixels = (6 * 256 * 2 ** map.getZoom()) / earth;
        const size = Math.max(1, pixels / 50);
        svgEl.style.transform = `rotate(${headingRef.current}deg) scale(${size})`;
      }
      // Keep the label behind the ambulance, so that it does not cover the signal ahead
      const goesDown = pos.heading > 90 && pos.heading < 270;
      el.querySelector(".ambulance-label-wrap")?.classList.toggle("label-above", goesDown);
    }

    if (onPositionFrameRef.current) {
      onPositionFrameRef.current(trip.id, pos.lat, pos.lon, metres);
    }

    // While the user zooms, moving the map would stop the zoom
    if (isFollowedRef.current && isFollowingRef.current && !zoomingRef.current) {
      map.panTo([pos.lat, pos.lon], { animate: false });
    }

    const now = performance.now();
    if (forceSplit || now - lastSplitTimeRef.current >= SPLIT_THROTTLE_MS) {
      lastSplitTimeRef.current = now;
      if (onShownChangeRef.current) {
        onShownChangeRef.current(trip.id, metres);
      }
    }
  }

  // Create the Leaflet marker once when the route is ready, and clean up when the trip ends.
  useEffect(() => {
    if (markerRef.current || points.length === 0) {
      return undefined;
    }

    const initialMetres = trip.progress || 0;
    shownRef.current = initialMetres;
    routeVersionRef.current = route?.version;

    const pos = positionAt(points, lengths, initialMetres);
    headingRef.current = pos.heading;

    const marker = L.marker([pos.lat, pos.lon], {
      icon: createAmbulanceIcon(),
      zIndexOffset: 1000,
    }).addTo(map);

    markerRef.current = marker;
    updateMarkerDetails(marker, trip);
    applyPosition(initialMetres, true);

    return undefined;
  }, [map, points, lengths]);

  // Stop any running animation and remove the marker when this trip unmounts.
  useEffect(() => {
    return () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      if (markerRef.current) {
        markerRef.current.remove();
        markerRef.current = null;
      }
    };
  }, []);

  // Remember when the user is zooming.
  useEffect(() => {
    const start = () => {
      zoomingRef.current = true;
    };
    const end = () => {
      zoomingRef.current = false;
    };
    map.on("zoomstart", start);
    map.on("zoomend", end);
    return () => {
      map.off("zoomstart", start);
      map.off("zoomend", end);
    };
  }, [map]);

  // Update the label when new data comes.
  useEffect(() => {
    if (markerRef.current) {
      updateMarkerDetails(markerRef.current, trip);
    }
  }, [trip]);

  // Drive in every frame: at the real speed, plus a small correction to the live position.
  useEffect(() => {
    let last = performance.now();

    function step(now) {
      const wasHidden = now - last > 1000; // the browser tab was in the background
      const seconds = Math.min(0.1, (now - last) / 1000);
      last = now;
      if (markerRef.current) {
        const { target, waiting } = progressNow();
        const error = target - shownRef.current;
        const newRoute = routeVersionRef.current !== versionRef.current;
        if (newRoute || wasHidden || Math.abs(error) > JUMP_THRESHOLD_M) {
          routeVersionRef.current = versionRef.current;
          shownRef.current = target;
        } else {
          const speed = waiting ? 0 : liveRef.current.speed;
          shownRef.current += Math.max(0, speed + error * CATCH_UP) * seconds;
        }
        applyPosition(shownRef.current, false);
      }
      rafRef.current = requestAnimationFrame(step);
    }

    rafRef.current = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafRef.current);
  }, [map]);

  return null;
}
