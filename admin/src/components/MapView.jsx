import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import L from "leaflet";
import {
  CircleMarker,
  MapContainer,
  Marker,
  Polyline,
  TileLayer,
  useMap,
} from "react-leaflet";
import { routeLengths, sliceRoute } from "../geo.js";
import Ambulance from "./Ambulance.jsx";
import Cars from "./Cars.jsx";
import Junctions from "./Junctions.jsx";

const START_CENTER = [12.9716, 77.5946];
const START_ZOOM = 13;
const FOLLOW_ZOOM = 18;
const MAX_ZOOM = 22; // the map pictures end at 19, after that they are enlarged
const TRAFFIC_M = 200; // the traffic colour is shown this far before a junction
const TRAFFIC_COLOURS = { medium: "#f97316", heavy: "#b91c1c" }; // low stays blue
const AFTER_JUNCTION_M = 40; // the green corridor ends this far after the stop line
const ZOOM_DELAY_MS = 2000;

const hospitalIcon = L.divIcon({
  className: "hospital-pin-wrap",
  html: '<div class="hospital-pin">H</div>',
  iconSize: [28, 28],
  iconAnchor: [14, 14],
});

// Split a route polyline at the given metres into driven and ahead point arrays.
function splitRouteAt(points, lengths, metres) {
  if (!points || points.length === 0) {
    return { driven: [], ahead: [] };
  }
  if (points.length === 1 || metres <= 0) {
    return { driven: [], ahead: points };
  }
  const total = lengths[lengths.length - 1];
  if (metres >= total) {
    return { driven: points, ahead: [] };
  }

  for (let i = 0; i < points.length - 1; i += 1) {
    const startM = lengths[i];
    const endM = lengths[i + 1];
    if (metres <= endM && endM > startM) {
      const t = (metres - startM) / (endM - startM);
      const a = points[i];
      const b = points[i + 1];
      const splitPoint = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
      return {
        driven: [...points.slice(0, i + 1), splitPoint],
        ahead: [splitPoint, ...points.slice(i + 1)],
      };
    }
  }

  return { driven: points, ahead: [] };
}

// Compare previous and current backend snapshots and return change messages.
function collectChangeMessages(prev, next) {
  const messages = [];
  const prevTripsById = new Map((prev.trips || []).map((t) => [t.id, t]));
  const nextTripsById = new Map((next.trips || []).map((t) => [t.id, t]));

  for (const trip of next.trips || []) {
    const prevTrip = prevTripsById.get(trip.id);
    if (!prevTrip) {
      messages.push(`${trip.ambulance} started. Going to the hospital`);
      continue;
    }

    if (prevTrip.route_version !== trip.route_version) {
      messages.push("New route found");
    }

    const prevJuncs = new Map(
      (prevTrip.junctions || []).map((j) => [`${j.junction}:${j.from}`, j])
    );

    for (const j of trip.junctions || []) {
      const prevJ = prevJuncs.get(`${j.junction}:${j.from}`);
      if (
        prevJ &&
        prevJ.status === "waiting" &&
        (j.status === "sent" || j.status === "accepted")
      ) {
        messages.push(`Message sent to ${j.junction} by MQTT`);
      }

      if (j.status === "sent" || j.status === "accepted") {
        const prevStage = prev.junctions?.[j.junction]?.stage;
        const nextStage = next.junctions?.[j.junction]?.stage;
        if (prevStage !== "yellow" && nextStage === "yellow") {
          messages.push(`${j.junction}: other roads are stopping`);
        }

        const prevLight =
          prev.junctions?.[j.junction]?.roads?.[j.from]?.light;
        const nextLight =
          next.junctions?.[j.junction]?.roads?.[j.from]?.light;
        if (prevLight !== "green" && nextLight === "green") {
          const vehicles =
            j.vehicles ??
            next.junctions?.[j.junction]?.roads?.[j.from]?.vehicles ??
            0;
          messages.push(
            `${j.junction} is green. ${vehicles} vehicles are clearing`
          );
        }
      }

      if (prevJ && prevJ.status !== "passed" && j.status === "passed") {
        messages.push(`${j.junction} passed. Back to normal`);
      }
    }
  }

  for (const prevTrip of prev.trips || []) {
    if (!nextTripsById.has(prevTrip.id)) {
      messages.push("Trip finished");
    }
  }

  return messages;
}

// Manage fitBounds, delayed zoom-in, drag-to-unfollow, and camera actions.
function CameraController({
  routes,
  trips,
  followedTripId,
  isFollowing,
  positionsRef,
  onStopFollowing,
  actionRef,
}) {
  const map = useMap();
  const fittedRef = useRef(new Set());
  const zoomTimerRef = useRef(null);
  const isFollowingRef = useRef(isFollowing);
  const followedTripIdRef = useRef(followedTripId);
  const tripsRef = useRef(trips);
  const prevFollowedRef = useRef(null);

  isFollowingRef.current = isFollowing;
  followedTripIdRef.current = followedTripId;
  tripsRef.current = trips;

  // Find the best known [lat, lon] for a trip ID.
  function getTripCoords(tripId) {
    if (!tripId) {
      return null;
    }
    if (positionsRef.current[tripId]) {
      return positionsRef.current[tripId];
    }
    const trip = tripsRef.current.find((item) => item.id === tripId);
    if (trip && typeof trip.lat === "number" && typeof trip.lon === "number") {
      return [trip.lat, trip.lon];
    }
    return null;
  }

  // Stop following when the user drags the map.
  useEffect(() => {
    function handleDragStart() {
      if (zoomTimerRef.current !== null) {
        clearTimeout(zoomTimerRef.current);
        zoomTimerRef.current = null;
      }
      onStopFollowing();
    }

    map.on("dragstart", handleDragStart);
    return () => {
      map.off("dragstart", handleDragStart);
    };
  }, [map, onStopFollowing]);

  // Fit bounds when a new route arrives, then zoom to 18 at the followed ambulance after 2 s.
  useEffect(() => {
    for (const [id, route] of Object.entries(routes)) {
      if (fittedRef.current.has(id)) {
        continue;
      }
      if (route.points && route.points.length > 0) {
        fittedRef.current.add(id);
        map.fitBounds(route.points, { padding: [40, 40] });

        if (zoomTimerRef.current !== null) {
          clearTimeout(zoomTimerRef.current);
        }
        zoomTimerRef.current = setTimeout(() => {
          zoomTimerRef.current = null;
          if (!isFollowingRef.current) {
            return;
          }
          const coords = getTripCoords(followedTripIdRef.current);
          if (coords) {
            map.setView(coords, FOLLOW_ZOOM, { animate: true });
          }
        }, ZOOM_DELAY_MS);
      }
    }
  }, [map, routes]);

  // Clean up zoom timer on unmount.
  useEffect(() => {
    return () => {
      if (zoomTimerRef.current !== null) {
        clearTimeout(zoomTimerRef.current);
        zoomTimerRef.current = null;
      }
    };
  }, []);

  // Jump to zoom 18 when the user clicks a different trip card while following.
  useEffect(() => {
    if (
      prevFollowedRef.current &&
      followedTripId &&
      prevFollowedRef.current !== followedTripId &&
      isFollowing &&
      zoomTimerRef.current === null
    ) {
      const coords = getTripCoords(followedTripId);
      if (coords) {
        map.setView(coords, FOLLOW_ZOOM, { animate: true });
      }
    }
    prevFollowedRef.current = followedTripId;
  }, [map, followedTripId, isFollowing]);

  // Expose Re-centre and Overview camera actions to the map overlay buttons.
  useEffect(() => {
    actionRef.current = {
      recentre() {
        if (zoomTimerRef.current !== null) {
          clearTimeout(zoomTimerRef.current);
          zoomTimerRef.current = null;
        }
        const coords = getTripCoords(followedTripIdRef.current);
        if (coords) {
          // Keep the zoom of the user if it is already close to the road
          const zoom = map.getZoom() >= 16 ? map.getZoom() : FOLLOW_ZOOM;
          map.setView(coords, zoom, { animate: true });
        }
      },
      overview() {
        if (zoomTimerRef.current !== null) {
          clearTimeout(zoomTimerRef.current);
          zoomTimerRef.current = null;
        }
        const targetRoute =
          routes[followedTripIdRef.current] || Object.values(routes)[0];
        if (targetRoute && targetRoute.points && targetRoute.points.length > 0) {
          map.fitBounds(targetRoute.points, { padding: [40, 40] });
        }
      },
    };
  }, [map, routes, actionRef]);

  return null;
}

// Render the Leaflet map, split routes, junctions, ambulance markers, and nav bar.
export default function MapView({
  trips,
  junctions,
  routes,
  followedTripId,
  isFollowing,
  receivedAt,
  speedUp,
  onStopFollowing,
  onRecentre,
  onSelectJunction,
}) {
  const [shownByTrip, setShownByTrip] = useState({});
  const [activeMessage, setActiveMessage] = useState(null);
  const positionsRef = useRef({});
  const metresRef = useRef({}); // the driven metres of every ambulance, for the cars
  const cameraActionRef = useRef(null);
  const prevSnapshotRef = useRef(null);
  const messageQueueRef = useRef([]);
  const messageTimerRef = useRef(null);

  const followedTrip = useMemo(
    () => trips.find((trip) => trip.id === followedTripId) || null,
    [trips, followedTripId]
  );

  const nextJunction = useMemo(() => {
    if (!followedTrip) {
      return null;
    }
    return (
      (followedTrip.junctions || []).find((item) => item.status !== "passed") ||
      null
    );
  }, [followedTrip]);

  // Queue and display change messages one after another for 4 seconds each.
  useEffect(() => {
    function showNextMessage() {
      if (messageQueueRef.current.length === 0) {
        setActiveMessage(null);
        messageTimerRef.current = null;
        return;
      }
      const nextMsg = messageQueueRef.current.shift();
      setActiveMessage(nextMsg);
      messageTimerRef.current = setTimeout(showNextMessage, 4000);
    }

    if (prevSnapshotRef.current === null) {
      prevSnapshotRef.current = { trips, junctions };
      return;
    }

    const added = collectChangeMessages(prevSnapshotRef.current, {
      trips,
      junctions,
    });
    prevSnapshotRef.current = { trips, junctions };

    if (added.length > 0) {
      messageQueueRef.current.push(...added);
      if (messageTimerRef.current === null) {
        showNextMessage();
      }
    }
  }, [trips, junctions]);

  // Clear any pending change-message timer on unmount.
  useEffect(() => {
    return () => {
      if (messageTimerRef.current !== null) {
        clearTimeout(messageTimerRef.current);
        messageTimerRef.current = null;
      }
    };
  }, []);

  // Store throttled shown metres per trip for route colouring.
  const handleShownChange = useCallback((tripId, metres) => {
    setShownByTrip((prev) => {
      if (prev[tripId] === metres) {
        return prev;
      }
      return { ...prev, [tripId]: metres };
    });
  }, []);

  // Store the latest animated [lat, lon] for each trip without triggering re-renders.
  const handlePositionFrame = useCallback((tripId, lat, lon, metres) => {
    positionsRef.current[tripId] = [lat, lon];
    metresRef.current[tripId] = metres;
  }, []);

  // Drop stale position and shown entries when trips end.
  useEffect(() => {
    const activeIds = new Set(trips.map((trip) => trip.id));
    for (const id of Object.keys(positionsRef.current)) {
      if (!activeIds.has(id)) {
        delete positionsRef.current[id];
        delete metresRef.current[id];
      }
    }
    setShownByTrip((prev) => {
      const next = {};
      let changed = false;
      for (const [id, metres] of Object.entries(prev)) {
        if (activeIds.has(id)) {
          next[id] = metres;
        } else {
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [trips]);

  const routeSplits = useMemo(() => {
    const result = {};
    for (const [id, route] of Object.entries(routes)) {
      const points = route.points;
      if (!points || points.length === 0) {
        continue;
      }
      const lengths = routeLengths(points);
      const shown = shownByTrip[id] ?? 0;
      result[id] = splitRouteAt(points, lengths, shown);
    }
    return result;
  }, [routes, shownByTrip]);

  // The green corridor: from the ambulance over every junction that is green for it.
  function corridorParts(id) {
    const trip = trips.find((item) => item.id === id);
    const points = routes[id]?.points;
    if (!trip || !points) {
      return [];
    }
    const lengths = routeLengths(points);
    const shown = shownByTrip[id] ?? 0;
    const parts = [];
    let start = shown;
    for (const item of trip.junctions || []) {
      const end = item.line + AFTER_JUNCTION_M;
      if (end <= shown) {
        continue;
      }
      const light = junctions[item.junction]?.roads?.[item.from]?.light;
      if (item.status !== "accepted" || light !== "green") {
        break;
      }
      parts.push({
        name: item.junction,
        points: sliceRoute(points, lengths, start, end),
      });
      start = end;
    }
    return parts;
  }

  // The road before each junction is orange or red when many vehicles wait there.
  function trafficParts(id) {
    const trip = trips.find((item) => item.id === id);
    const points = routes[id]?.points;
    if (!trip || !points) {
      return [];
    }
    const lengths = routeLengths(points);
    const parts = [];
    let free = shownByTrip[id] ?? 0; // do not colour the road that is already driven
    for (const item of trip.junctions || []) {
      const start = Math.max(free, item.line - TRAFFIC_M);
      const colour = TRAFFIC_COLOURS[item.traffic];
      // The green corridor is more important than the traffic colour
      const light = junctions[item.junction]?.roads?.[item.from]?.light;
      const isCorridor = item.status === "accepted" && light === "green";
      if (item.status !== "passed" && !isCorridor && colour && start < item.line) {
        parts.push({
          name: item.junction,
          colour,
          points: sliceRoute(points, lengths, start, item.line),
        });
      }
      free = Math.max(free, item.line);
    }
    return parts;
  }

  const hasRoutes = Object.values(routes).some(
    (route) => route.points && route.points.length > 0
  );

  // Re-enable following and centre on the followed ambulance.
  function handleRecentreClick() {
    onRecentre();
    if (cameraActionRef.current) {
      cameraActionRef.current.recentre();
    }
  }

  // Stop following and zoom out to show the whole route.
  function handleOverviewClick() {
    onStopFollowing();
    if (cameraActionRef.current) {
      cameraActionRef.current.overview();
    }
  }

  let navText = null;
  if (followedTrip) {
    if (nextJunction) {
      const dist = Math.round(nextJunction.distance);
      navText =
        nextJunction.eta !== null && nextJunction.eta !== undefined
          ? `${nextJunction.junction} in ${dist} m, ${nextJunction.eta} s`
          : `${nextJunction.junction} in ${dist} m`;
    } else {
      const metresLeft = Math.max(
        0,
        Math.round(followedTrip.total - followedTrip.progress)
      );
      navText = `Hospital in ${metresLeft} m`;
    }
  }

  return (
    <div className="map-pane">
      {(navText || activeMessage) && (
        <div className="map-nav-wrap">
          {navText && <div className="map-nav-bar">{navText}</div>}
          {activeMessage && <div className="map-change-msg">{activeMessage}</div>}
        </div>
      )}
      <div className="map-controls">
        {!isFollowing && followedTripId && (
          <button
            type="button"
            className="map-btn"
            onClick={handleRecentreClick}
          >
            Re-centre
          </button>
        )}
        {hasRoutes && (
          <button
            type="button"
            className="map-btn"
            onClick={handleOverviewClick}
          >
            Overview
          </button>
        )}
      </div>

      <MapContainer
        center={START_CENTER}
        zoom={START_ZOOM}
        maxZoom={MAX_ZOOM}
        className="map-container"
      >
        <TileLayer
          url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
          attribution="&copy; OpenStreetMap contributors"
          maxNativeZoom={19}
          maxZoom={MAX_ZOOM}
        />
        <CameraController
          routes={routes}
          trips={trips}
          followedTripId={followedTripId}
          isFollowing={isFollowing}
          positionsRef={positionsRef}
          onStopFollowing={onStopFollowing}
          actionRef={cameraActionRef}
        />
        {Object.entries(routes).map(([id, route]) => {
          const points = route.points;
          if (!points || points.length === 0) {
            return null;
          }
          const start = points[0];
          const end = points[points.length - 1];
          const { driven, ahead } = routeSplits[id] || {
            driven: [],
            ahead: points,
          };
          return (
            <Fragment key={id}>
              {driven.length > 1 && (
                <Polyline
                  positions={driven}
                  pathOptions={{ color: "#6b7280", weight: 5 }}
                />
              )}
              {ahead.length > 1 && (
                <>
                  <Polyline
                    positions={ahead}
                    pathOptions={{ color: "#1e3a8a", weight: 9 }}
                  />
                  <Polyline
                    positions={ahead}
                    pathOptions={{ color: "#2563eb", weight: 5 }}
                  />
                </>
              )}
              <CircleMarker
                center={start}
                radius={6}
                pathOptions={{
                  color: "#16a34a",
                  fillColor: "#16a34a",
                  fillOpacity: 1,
                }}
              />
              {trafficParts(id).map((part) => (
                <Polyline
                  key={`${part.name}-${part.colour}`}
                  positions={part.points}
                  pathOptions={{ color: part.colour, weight: 5 }}
                />
              ))}
              {corridorParts(id).map((part) => (
                <Polyline
                  key={part.name}
                  positions={part.points}
                  pathOptions={{ color: "#16a34a", weight: 9 }}
                />
              ))}
              <Marker position={end} icon={hospitalIcon} />
            </Fragment>
          );
        })}
        <Cars junctions={junctions} trips={trips} routes={routes} metresRef={metresRef} speedUp={speedUp} />
        <Junctions
          junctions={junctions}
          trips={trips}
          followedTripId={followedTripId}
          onSelect={onSelectJunction}
        />
        {trips.map((trip) => (
          <Ambulance
            key={trip.id}
            trip={trip}
            route={routes[trip.id]}
            isFollowed={trip.id === followedTripId}
            isFollowing={isFollowing}
            receivedAt={receivedAt}
            speedUp={speedUp}
            onShownChange={handleShownChange}
            onPositionFrame={handlePositionFrame}
          />
        ))}
      </MapContainer>
    </div>
  );
}
