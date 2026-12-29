const EARTH_RADIUS_M = 6371000;

// Convert degrees to radians.
function toRad(deg) {
  return (deg * Math.PI) / 180;
}

// Convert radians to degrees.
function toDeg(rad) {
  return (rad * 180) / Math.PI;
}

// Check whether two [lat, lon] points are equal.
function samePoint(a, b) {
  return a[0] === b[0] && a[1] === b[1];
}

// Calculate compass bearing in degrees (0 = north, 90 = east) from a to b.
function bearing(a, b) {
  const lat1 = toRad(a[0]);
  const lat2 = toRad(b[0]);
  const dLon = toRad(b[1] - a[1]);
  const y = Math.sin(dLon) * Math.cos(lat2);
  const x =
    Math.cos(lat1) * Math.sin(lat2) -
    Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLon);
  const deg = (Math.atan2(y, x) * 180) / Math.PI;
  return (deg + 360) % 360;
}

// Calculate distance in metres between two [lat, lon] points.
export function distance(a, b) {
  if (samePoint(a, b)) {
    return 0;
  }
  const lat1 = toRad(a[0]);
  const lat2 = toRad(b[0]);
  const dLat = lat2 - lat1;
  const dLon = toRad(b[1] - a[1]);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.sqrt(h));
}

// Return cumulative metres from the start to every point in the route.
export function routeLengths(points) {
  if (!points || points.length === 0) {
    return [];
  }
  const lengths = [0];
  for (let i = 1; i < points.length; i += 1) {
    lengths.push(lengths[i - 1] + distance(points[i - 1], points[i]));
  }
  return lengths;
}

// Find the first non-equal segment heading starting from index 0.
function firstHeading(points) {
  for (let i = 0; i < points.length - 1; i += 1) {
    if (!samePoint(points[i], points[i + 1])) {
      return bearing(points[i], points[i + 1]);
    }
  }
  return 0;
}

// Find the last non-equal segment heading ending at the final point.
function lastHeading(points) {
  for (let i = points.length - 2; i >= 0; i -= 1) {
    if (!samePoint(points[i], points[i + 1])) {
      return bearing(points[i], points[i + 1]);
    }
  }
  return 0;
}

// Return { lat, lon, heading } at the given distance in metres along the route.
export function positionAt(points, lengths, metres) {
  if (!points || points.length === 0) {
    return { lat: 0, lon: 0, heading: 0 };
  }
  if (points.length === 1) {
    return { lat: points[0][0], lon: points[0][1], heading: 0 };
  }

  const total = lengths[lengths.length - 1];
  if (metres <= 0) {
    return {
      lat: points[0][0],
      lon: points[0][1],
      heading: firstHeading(points),
    };
  }
  if (metres >= total) {
    const last = points[points.length - 1];
    return {
      lat: last[0],
      lon: last[1],
      heading: lastHeading(points),
    };
  }

  for (let i = 0; i < points.length - 1; i += 1) {
    const a = points[i];
    const b = points[i + 1];
    if (samePoint(a, b)) {
      continue;
    }
    const startM = lengths[i];
    const endM = lengths[i + 1];
    if (metres <= endM && endM > startM) {
      const t = (metres - startM) / (endM - startM);
      return {
        lat: a[0] + (b[0] - a[0]) * t,
        lon: a[1] + (b[1] - a[1]) * t,
        heading: bearing(a, b),
      };
    }
  }

  const last = points[points.length - 1];
  return { lat: last[0], lon: last[1], heading: lastHeading(points) };
}

// Return the part of the route between two distances in metres.
export function sliceRoute(points, lengths, from, to) {
  const start = positionAt(points, lengths, from);
  const end = positionAt(points, lengths, to);
  const middle = points.filter((_, i) => lengths[i] > from && lengths[i] < to);
  return [[start.lat, start.lon], ...middle, [end.lat, end.lon]];
}

// Return [lat, lon] at the given distance in metres and bearing in degrees.
export function pointFrom(lat, lon, degrees, metres) {
  if (!metres) {
    return [lat, lon];
  }
  const lat1 = toRad(lat);
  const lon1 = toRad(lon);
  const brng = toRad(degrees);
  const d = metres / EARTH_RADIUS_M;

  const lat2 = Math.asin(
    Math.sin(lat1) * Math.cos(d) +
      Math.cos(lat1) * Math.sin(d) * Math.cos(brng)
  );
  const lon2 =
    lon1 +
    Math.atan2(
      Math.sin(brng) * Math.sin(d) * Math.cos(lat1),
      Math.cos(d) - Math.sin(lat1) * Math.sin(lat2)
    );

  return [toDeg(lat2), toDeg(lon2)];
}
