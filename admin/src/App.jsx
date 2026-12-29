import { useEffect, useRef, useState } from "react";
import { getAdmin, getRoute } from "./api.js";
import TopBar from "./components/TopBar.jsx";
import MapView from "./components/MapView.jsx";
import SidePanel from "./components/SidePanel.jsx";

// Poll the backend every second and coordinate routes and layout.
export default function App() {
  const [adminData, setAdminData] = useState(null);
  const [receivedAt, setReceivedAt] = useState(0);
  const [backendOnline, setBackendOnline] = useState(true);
  const [routes, setRoutes] = useState({});
  const [followedTripId, setFollowedTripId] = useState(null);
  const [isFollowing, setIsFollowing] = useState(true);
  const [selectedJunction, setSelectedJunction] = useState(null);
  const routeVersionsRef = useRef({});

  useEffect(() => {
    let cancelled = false;
    let timerId = null;
    let wait = 1000;

    // Fetch /api/admin, then schedule the next poll 1 second after it finishes.
    async function poll() {
      try {
        const data = await getAdmin();
        if (cancelled) {
          return;
        }
        setAdminData(data);
        wait = data.speed_up > 1 ? 400 : 1000; // fast forward needs newer data
        setReceivedAt(performance.now());
        setBackendOnline(true);
      } catch {
        if (cancelled) {
          return;
        }
        setBackendOnline(false);
      } finally {
        if (!cancelled) {
          timerId = setTimeout(poll, wait);
        }
      }
    }

    poll();
    return () => {
      cancelled = true;
      if (timerId !== null) {
        clearTimeout(timerId);
      }
    };
  }, []);

  const trips = adminData?.trips || [];
  const junctions = adminData?.junctions || {};
  const events = adminData?.events || [];
  const failSafe = adminData?.fail_safe ?? null;

  // Keep a valid followed trip selected, or switch to the next active trip.
  useEffect(() => {
    if (trips.length === 0) {
      setFollowedTripId(null);
      return;
    }
    setFollowedTripId((prev) => {
      if (prev && trips.some((trip) => trip.id === prev)) {
        return prev;
      }
      return trips[0].id;
    });
  }, [trips]);

  useEffect(() => {
    let cancelled = false;
    const activeIds = new Set(trips.map((trip) => trip.id));

    // Remove routes for trips that are no longer in the backend data.
    for (const id of Object.keys(routeVersionsRef.current)) {
      if (!activeIds.has(id)) {
        delete routeVersionsRef.current[id];
      }
    }
    setRoutes((prev) => {
      const next = {};
      let changed = false;
      for (const [id, route] of Object.entries(prev)) {
        if (activeIds.has(id)) {
          next[id] = route;
        } else {
          changed = true;
        }
      }
      return changed ? next : prev;
    });

    // Fetch routes for new trips or trips whose route_version changed.
    trips.forEach(async (trip) => {
      if (routeVersionsRef.current[trip.id] === trip.route_version) {
        return;
      }
      routeVersionsRef.current[trip.id] = trip.route_version;
      try {
        const data = await getRoute(trip.id);
        if (cancelled) {
          return;
        }
        setRoutes((prev) => ({
          ...prev,
          [trip.id]: {
            version: trip.route_version,
            points: data.points || [],
          },
        }));
      } catch {
        delete routeVersionsRef.current[trip.id];
      }
    });

    return () => {
      cancelled = true;
    };
  }, [trips]);

  return (
    <div className="app">
      <TopBar
        backendOnline={backendOnline}
        brokerConnected={Boolean(adminData?.broker_connected)}
        failSafe={failSafe}
      />
      <main className="main-layout">
        <MapView
          trips={trips}
          junctions={junctions}
          routes={routes}
          receivedAt={receivedAt}
          speedUp={adminData?.speed_up || 1}
          followedTripId={followedTripId}
          isFollowing={isFollowing}
          onStopFollowing={() => setIsFollowing(false)}
          onRecentre={() => setIsFollowing(true)}
          onSelectJunction={setSelectedJunction}
        />
        <SidePanel
          data={adminData}
          offline={!backendOnline}
          selectedJunction={selectedJunction}
          onCloseJunction={() => setSelectedJunction(null)}
          trips={trips}
          junctions={junctions}
          events={events}
          followedTripId={followedTripId}
          onSelectTrip={(id) => {
            setFollowedTripId(id);
            setIsFollowing(true);
          }}
        />
      </main>
    </div>
  );
}
