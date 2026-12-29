import { useEffect, useRef, useState } from 'react';
import { getAllTrips, getTripRoute, junctionsOfTrip } from '../services/api.js';
import {
  buildRouteProfile,
  nextStopLine,
  sampleRouteAtDistance,
} from './routeSimulation.js';
import { mapBackendRiskToUi } from './sosHelpers.js';

const ASK_EVERY_MS = 500;
const TEST_DRIVER = 'Test Driver'; // the driver name of the admin scenarios

// http://localhost:3000/?ambulance=AMB-02 shows exactly this ambulance
const wantedAmbulance = new URLSearchParams(window.location.search).get('ambulance');

/**
 * When the control room starts a demo scenario, this page becomes the driver page
 * of that ambulance. It only shows the trip: the backend moves the ambulance.
 *
 * paused = the driver has an own trip or fills in a form, so do not interrupt.
 * Returns null, or everything that the page needs to show this trip.
 */
export function useWatchedTrip(paused) {
  const [watched, setWatched] = useState(null);
  const [chosen, setChosen] = useState(wantedAmbulance);
  const leftRef = useRef(new Set()); // trips that the driver does not want to see
  const routesRef = useRef({}); // "E001.1" -> its route
  const shownRef = useRef({ id: null, metres: 0 });

  useEffect(() => {
    if (paused) {
      setWatched(null);
      return undefined;
    }
    let stopped = false;
    let timer = null;

    async function look() {
      try {
        const data = await getAllTrips();
        const trips = data.trips.filter(
          (trip) =>
            !leftRef.current.has(trip.id) &&
            (trip.driver === TEST_DRIVER || trip.ambulance === wantedAmbulance)
        );
        // A page for one ambulance waits for that ambulance only
        // Without a choice: stay with the same one, or take one that is driving
        const trip =
          trips.find((item) => item.ambulance === chosen) ||
          (wantedAmbulance
            ? null
            : trips.find((item) => shownRef.current.id?.startsWith(`${item.id}.`)) ||
              trips.find((item) => item.speed > 0) ||
              trips[0]);
        const view = trip ? await makeView(trip, trips, data) : null;
        if (!stopped) {
          setWatched(view);
        }
      } catch {
        // The backend does not answer: keep the last picture and ask again
      }
      if (!stopped) {
        timer = setTimeout(look, ASK_EVERY_MS);
      }
    }

    // Collect everything about this trip in the form that the page uses.
    async function makeView(trip, trips, data) {
      const speedUp = data.speed_up || 1;
      const key = `${trip.id}.${trip.route_version}`;
      if (!routesRef.current[key]) {
        const { points } = await getTripRoute(trip.id);
        routesRef.current[key] = { points, profile: buildRouteProfile(points) };
      }
      const { points, profile } = routesRef.current[key];
      const junctions = junctionsOfTrip(trip, data.junctions);

      // Drive from the shown place to the place where it will be in one second
      if (shownRef.current.id !== key) {
        shownRef.current = { id: key, metres: trip.progress };
      }
      const from = shownRef.current.metres;
      const stop = nextStopLine(junctions, trip.progress);
      const next = trip.progress + trip.speed * speedUp * (ASK_EVERY_MS / 1000);
      const to = Math.max(
        from,
        Math.min(next, stop ?? Infinity, profile.totalDistanceMeters)
      );
      shownRef.current.metres = to;
      const place = sampleRouteAtDistance(profile, from);
      const start = points[0];
      const end = points[points.length - 1];

      return {
        emergency: {
          emergencyId: trip.id,
          ambulance: trip.ambulance,
          driverName: trip.driver,
          riskLevel: mapBackendRiskToUi(trip.risk),
          hospitalName: 'Hospital of this trip',
          hospitalCoords: end,
          isGpsSource: false,
          isWatched: true,
        },
        origin: {
          id: `watched-${trip.id}`,
          name: `Start of ${trip.ambulance}`,
          lat: start[0],
          lon: start[1],
          isDemo: true,
          sourceType: 'demo',
        },
        hospital: {
          id: `watched-end-${trip.id}`,
          name: 'Hospital of this trip',
          address: '',
          lat: end[0],
          lon: end[1],
          isHospital: true,
        },
        points,
        junctions,
        position: { lat: place.lat, lon: place.lon, bearingDeg: place.bearingDeg },
        leg: {
          profile,
          fromMeters: from,
          toMeters: to,
          startTimeMs: performance.now(),
          durationMs: ASK_EVERY_MS,
        },
        remaining: Math.max(0, trip.total - trip.progress),
        // true = it stands at a stop line, not only before its start
        isWaiting: stop !== null && stop - to < 5,
        testIds: trips.map((item) => item.id),
        tick: Date.now(),
        updatedAt: new Date().toLocaleTimeString('en-GB'),
        ambulances: wantedAmbulance ? [] : trips.map((item) => item.ambulance),
      };
    }

    look();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [paused, chosen]);

  return {
    watched,
    chooseAmbulance: setChosen,
    // Go back to the normal page, for example to send an own SOS
    leave() {
      if (watched) {
        watched.testIds.forEach((id) => leftRef.current.add(id));
        setWatched(null);
      }
    },
  };
}
