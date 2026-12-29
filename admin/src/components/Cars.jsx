import { useEffect, useRef } from "react";
import L from "leaflet";
import { useMap } from "react-leaflet";
import { distance, routeLengths, sliceRoute } from "../geo.js";

// The backend says HOW MANY vehicles wait on each road and which light it has.
// This file only draws them: they queue on red, brake on yellow and leave on green.
const SHOW_FROM_ZOOM = 17;
const CAR_LENGTH = 7.5; // metres, larger than real so that it can be seen
const CAR_WIDTH = 3.5;
const REAL_LENGTH = 4.5; // used when the user zooms in
const CAR_SPACE = 10; // from the front of one car to the front of the next car
const LANES = [0.7, 1.85]; // car widths to the LEFT of the middle of the road, as in India
const TOP_SPEED = 11; // metres per second = 40 km/h
const SPEED_UP = 2.5;
const BRAKE = 3;
const MAX_CARS = 30; // on one road
const QUEUE_METRES = 130;
const EXIT_METRES = 80;
const CLEAR_METRES = 45; // cars in front of an ambulance keep this distance
const COLOURS = ["#1e293b", "#f8fafc", "#7c3aed", "#0f766e", "#94a3b8"];

// Change [lat, lon] points to metres around the centre: x = east, y = north.
function toMetres(points, centre) {
  const shrink = Math.cos((centre[0] * Math.PI) / 180);
  return points.map(([lat, lon]) => [
    (lon - centre[1]) * 111195 * shrink,
    (lat - centre[0]) * 111195,
  ]);
}

// Add up the metres along x, y points.
function metresAlong(points) {
  const sums = [0];
  for (let i = 1; i < points.length; i += 1) {
    const dx = points[i][0] - points[i - 1][0];
    const dy = points[i][1] - points[i - 1][1];
    sums.push(sums[i - 1] + Math.hypot(dx, dy));
  }
  return sums;
}

// The x, y point this many metres along a road.
function pointAt(road, metres) {
  const { points, sums } = road;
  let i = 1;
  while (i < points.length - 1 && sums[i] < metres) {
    i += 1;
  }
  const part = (metres - sums[i - 1]) / (sums[i] - sums[i - 1] || 1);
  return [
    points[i - 1][0] + (points[i][0] - points[i - 1][0]) * part,
    points[i - 1][1] + (points[i][1] - points[i - 1][1]) * part,
  ];
}

// Metres of free road until the next other junction, so that queues do not mix.
function freeMetres(points, name, junctions) {
  let sum = 0;
  for (let i = 1; i < points.length; i += 1) {
    sum += distance(points[i - 1], points[i]);
    for (const [other, place] of Object.entries(junctions)) {
      if (other !== name && distance(points[i], [place.lat, place.lon]) < 30) {
        return sum;
      }
    }
  }
  return Infinity;
}

// Cut a road (from the junction outwards) after some metres.
function cut(points, metres) {
  return sliceRoute(points, routeLengths(points), 0, metres);
}

// The road that goes most straight on, for a car that comes from this side.
function exitSide(roads, side) {
  let best = null;
  for (const [name, road] of Object.entries(roads)) {
    if (name === side) {
      continue;
    }
    const straight = (roads[side].degrees + 180) % 360;
    const turn = Math.abs(((road.degrees - straight + 540) % 360) - 180);
    if (best === null || turn < best.turn) {
      best = { name, turn };
    }
  }
  return best?.name;
}

// Build one road for the cars: the queue part, the stop line and the way out.
function makeRoad(name, side, junctions, trips, routes) {
  const junction = junctions[name];
  const centre = [junction.lat, junction.lon];
  let inside = null; // from the stop line back
  let outside = null; // from the stop line on

  // On the road of an ambulance the cars use exactly the route
  for (const trip of trips) {
    const item = (trip.junctions || []).find(
      (j) => j.junction === name && j.from === side
    );
    const points = routes[trip.id]?.points;
    if (item && points?.length > 1) {
      const lengths = routeLengths(points);
      const start = Math.max(0, item.line - QUEUE_METRES * 2);
      const end = Math.min(trip.total, item.line + EXIT_METRES * 2);
      if (item.line - start > 20 && end - item.line > 20) {
        inside = sliceRoute(points, lengths, start, item.line).reverse();
        outside = sliceRoute(points, lengths, item.line, end);
      }
      break;
    }
  }

  // Other roads come from the map
  if (!inside) {
    const path = junction.roads[side].path;
    const way = exitSide(junction.roads, side);
    if (!path || !way) {
      return null;
    }
    const light = junction.roads[side];
    const toLight = distance(centre, [light.lat, light.lon]);
    const stop = Math.min(30, Math.max(12, toLight));
    const lengths = routeLengths(path);
    const total = lengths[lengths.length - 1];
    inside = sliceRoute(path, lengths, stop, total);
    outside = [...sliceRoute(path, lengths, 0, stop).reverse(), ...junction.roads[way].path];
  }

  // Between two close junctions, the queue gets 55% of the road and the exit 40%
  const queue = Math.min(QUEUE_METRES, freeMetres(inside, name, junctions) * 0.55);
  const exit = Math.min(EXIT_METRES, freeMetres(outside, name, junctions) * 0.4);
  const incoming = cut(inside, queue).reverse();
  const points = toMetres([...incoming, ...cut(outside, exit).slice(1)], centre);
  const sums = metresAlong(points);
  return {
    centre,
    points,
    sums,
    line: sums[incoming.length - 1],
    total: sums[sums.length - 1],
    cars: [],
    filled: false,
  };
}

// Make one car. Its colour never changes.
function makeCar(lane, metres, speed) {
  const colour = COLOURS[Math.floor(Math.random() * COLOURS.length)];
  return { lane, metres, speed, colour, seen: speed > 0 ? 0 : 1, leaving: false };
}

// Metres of the nearest ambulance before the stop line of this road, or null.
function ambulanceMetres(name, side, trips, shownMetres) {
  let nearest = null;
  for (const trip of trips) {
    const item = (trip.junctions || []).find(
      (j) => j.junction === name && j.from === side
    );
    if (item) {
      const before = item.line - (shownMetres[trip.id] ?? trip.progress);
      if (before > -EXIT_METRES && (nearest === null || before < nearest)) {
        nearest = before;
      }
    }
  }
  return nearest;
}

// Keep the number of waiting cars near the number of the backend.
function matchCount(road, wanted, ambulance) {
  const waiting = road.cars.filter((car) => !car.leaving && car.metres <= road.line);
  const places = LANES.length * Math.floor(road.line / CAR_SPACE);
  const target = Math.min(wanted, MAX_CARS, places);

  // First time: the cars already stand in the queue
  if (!road.filled) {
    road.filled = true;
    // Never put cars on top of an ambulance or behind it
    const space = ambulance === null || ambulance < -10 ? Infinity : ambulance - CLEAR_METRES;
    for (let i = 0; i < target; i += 1) {
      const lane = i % LANES.length;
      const back = Math.floor(i / LANES.length) * CAR_SPACE;
      if (back < space) {
        road.cars.push(makeCar(lane, road.line - 1 - back, 0));
      }
    }
    return;
  }

  // New cars drive in from behind, but not next to an ambulance
  const ambulanceNear = ambulance !== null && ambulance < road.line + 80 && ambulance > -30;
  if (waiting.length < target && !ambulanceNear) {
    const lanes = LANES.map((_, lane) => road.cars.filter((car) => car.lane === lane));
    const last = lanes.map((cars) => Math.min(Infinity, ...cars.map((car) => car.metres)));
    const lane = last[0] >= last[1] ? 0 : 1;
    if (last[lane] > CAR_SPACE * 1.5) {
      road.cars.push(makeCar(lane, 0, Math.min(TOP_SPEED, last[lane] / 3)));
    }
  } else if (waiting.length > target + 3) {
    // Too many: the last car of the queue disappears slowly
    waiting.sort((a, b) => a.metres - b.metres)[0].leaving = true;
  }
}

// Move every car of one road for a short time.
function moveCars(road, light, ambulance, ambulanceSpeed, seconds) {
  for (let lane = 0; lane < LANES.length; lane += 1) {
    const cars = road.cars
      .filter((car) => car.lane === lane)
      .sort((a, b) => b.metres - a.metres);
    cars.forEach((car, i) => {
      const toLine = road.line - car.metres;
      let wish = TOP_SPEED;
      let speedUp = SPEED_UP;
      let siren = false; // the drivers hear it: all cars start together

      // An ambulance comes from behind: drive ahead of it, never slower than it
      const behind = ambulance === null ? null : ambulance - toLine;
      if (behind !== null && behind > 0 && behind < CLEAR_METRES * 5) {
        wish = Math.max(wish, ambulanceSpeed + 3);
        speedUp = SPEED_UP * 1.5;
        siren = light === "green";
      }
      // The ambulance is never drawn on top of a car
      if (behind !== null && behind > -14 && behind < 16) {
        car.leaving = true;
      }
      // Red: stop at the line. Yellow: stop only if there is enough space to brake
      const canStop = toLine > (car.speed * car.speed) / (2 * BRAKE) - 1;
      if (toLine >= 0 && (light === "red" || (light === "yellow" && canStop))) {
        wish = Math.min(wish, Math.sqrt(2 * BRAKE * Math.max(0, toLine - 1)));
      }
      // Keep the space to the car in front
      if (i > 0) {
        const front = cars[i - 1];
        const space = front.metres - car.metres - CAR_SPACE;
        const safe = Math.sqrt(front.speed ** 2 + 2 * BRAKE * Math.max(0, space));
        wish = Math.min(wish, space <= 0 ? Math.min(front.speed, safe) * (siren ? 1 : 0.9) : safe);
        // A standing car starts when the car in front has moved a little
        if (car.speed < 0.1 && space < 1.5 && !siren) {
          wish = 0;
        }
      }
      const change = wish - car.speed;
      car.speed += Math.max(-BRAKE * 2 * seconds, Math.min(speedUp * seconds, change));
      car.speed = Math.max(0, car.speed);
      car.metres += car.speed * seconds;
      car.seen = Math.max(0, Math.min(1, car.seen + (car.leaving ? -3 * seconds : seconds)));
    });
  }
  road.cars = road.cars.filter(
    (car) => car.metres < road.total && !(car.leaving && car.seen === 0)
  );
}

// Draw one car seen from above.
function drawCar(ctx, road, car, middle, scale) {
  const [x1, y1] = pointAt(road, Math.max(0, car.metres - CAR_LENGTH));
  const [x2, y2] = pointAt(road, Math.min(road.total, car.metres + 0.5));
  const long = Math.hypot(x2 - x1, y2 - y1) || 1;
  const east = (x2 - x1) / long;
  const north = (y2 - y1) / long;
  // Large on a small map, real size when zoomed in, so that both lanes stay on the road
  const length = Math.max(Math.min(CAR_LENGTH * scale, 26), REAL_LENGTH * scale);
  const width = (length * CAR_WIDTH) / CAR_LENGTH;
  // Left of the driving direction
  const side = (LANES[car.lane] * width) / scale;
  const x = (x1 + x2) / 2 - north * side;
  const y = (y1 + y2) / 2 + east * side;
  const fadeOut = Math.min(1, (road.total - car.metres) / 20);

  ctx.save();
  ctx.globalAlpha = Math.max(0, Math.min(car.seen, fadeOut));
  ctx.translate(middle.x + x * scale, middle.y - y * scale);
  ctx.rotate(Math.atan2(-north, east));
  ctx.fillStyle = car.colour;
  ctx.strokeStyle = car.colour === "#f8fafc" ? "#1e293b" : "#ffffff";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.roundRect(-length / 2, -width / 2, length, width, width * 0.3);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = car.colour === "#1e293b" ? "#cbd5e1" : "#0f172a"; // the windows
  ctx.fillRect(length * 0.12, -width * 0.36, length * 0.14, width * 0.72);
  ctx.fillRect(-length * 0.34, -width * 0.36, length * 0.1, width * 0.72);
  ctx.restore();
}

// All cars of all junctions on one canvas, under the lights and the ambulance.
export default function Cars({ junctions, trips, routes, metresRef, speedUp }) {
  const map = useMap();
  const dataRef = useRef({});
  dataRef.current = { junctions, trips, routes, speedUp };

  useEffect(() => {
    const pane = map.getPane("cars") || map.createPane("cars");
    pane.style.zIndex = 450;
    pane.style.pointerEvents = "none";
    const canvas = L.DomUtil.create("canvas", "cars-canvas", pane);
    const ctx = canvas.getContext("2d");
    const roads = {}; // "J1:north" -> its road and its cars
    let zooming = false;
    let last = performance.now();
    let frame = null;

    const zoomStart = () => {
      zooming = true;
      canvas.style.display = "none";
    };
    const zoomEnd = () => {
      zooming = false;
      canvas.style.display = "";
    };
    map.on("zoomstart", zoomStart);
    map.on("zoomend", zoomEnd);

    // Move and draw the cars of one junction.
    function showJunction(name, seconds, scale) {
      const data = dataRef.current;
      const junction = data.junctions[name];
      const middle = map.latLngToContainerPoint([junction.lat, junction.lon]);
      for (const [side, info] of Object.entries(junction.roads)) {
        // A new route or another junction nearby changes the shape of the road
        const versions = data.trips.map((t) => `${t.id}.${data.routes[t.id]?.version}`);
        const shape = `${versions.join()} ${Object.keys(data.junctions).length}`;
        const key = `${name}:${side}`;
        if (!roads[key] || roads[key].shape !== shape) {
          roads[key] = makeRoad(name, side, data.junctions, data.trips, data.routes);
          if (!roads[key]) {
            continue;
          }
          roads[key].shape = shape;
        }
        const road = roads[key];
        const before = ambulanceMetres(name, side, data.trips, metresRef.current);
        const speeds = data.trips.map((trip) => trip.speed || 0);
        matchCount(road, info.vehicles, before);
        // Small steps, so that the cars also keep their distance in fast forward
        const steps = Math.ceil(seconds / 0.05);
        for (let i = 0; i < steps; i += 1) {
          moveCars(road, info.light, before, Math.max(0, ...speeds), seconds / steps);
        }
        road.cars.forEach((car) => drawCar(ctx, road, car, middle, scale));
      }
    }

    function draw(now) {
      frame = requestAnimationFrame(draw);
      const seconds = Math.min(0.1, (now - last) / 1000) * dataRef.current.speedUp;
      last = now;
      if (zooming) {
        return;
      }
      const size = map.getSize();
      const sharp = window.devicePixelRatio || 1;
      if (canvas.width !== Math.round(size.x * sharp) || canvas.height !== Math.round(size.y * sharp)) {
        canvas.width = Math.round(size.x * sharp);
        canvas.height = Math.round(size.y * sharp);
        canvas.style.width = `${size.x}px`;
        canvas.style.height = `${size.y}px`;
      }
      L.DomUtil.setPosition(canvas, map.containerPointToLayerPoint([0, 0]));
      ctx.setTransform(sharp, 0, 0, sharp, 0, 0);
      ctx.clearRect(0, 0, size.x, size.y);

      const names = Object.keys(dataRef.current.junctions);
      const bounds = map.getBounds().pad(0.4);
      const zoom = map.getZoom();
      const seenNow = new Set();
      if (zoom >= SHOW_FROM_ZOOM) {
        for (const name of names) {
          const { lat, lon } = dataRef.current.junctions[name];
          if (bounds.contains([lat, lon])) {
            seenNow.add(name);
            const earth = 40075016.686 * Math.cos((lat * Math.PI) / 180);
            showJunction(name, seconds, (256 * 2 ** zoom) / earth);
          }
        }
      }
      // Forget the cars that nobody sees. They are made again from the backend number
      for (const key of Object.keys(roads)) {
        if (!seenNow.has(key.split(":")[0])) {
          delete roads[key];
        }
      }
    }

    frame = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(frame);
      map.off("zoomstart", zoomStart);
      map.off("zoomend", zoomEnd);
      canvas.remove();
    };
  }, [map, metresRef]);

  return null;
}
