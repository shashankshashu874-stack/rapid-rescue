# route.py - a route, its junctions and the arrival times
from math import atan2, cos, degrees, radians, sin

from config import CLEAR_METRES, SAME_JUNCTION_METRES
from gps import distance_metres

# Small TEST route in driving order: (name, lat, lon). It is used only by the
# test files and demo_drive.py. A real trip uses the junctions of the map.
ROUTE = [
    ("START", 12.970, 77.640),
    ("J1", 12.967, 77.640),
    ("J2", 12.967, 77.645),
    ("J3", 12.959, 77.645),
    ("HOSPITAL", 12.959, 77.649),
]
TEST_POINTS = [(lat, lon) for _, lat, lon in ROUTE]

# Every junction seen so far, for example {"J1": (12.967, 77.640)}
known = {}


def name_junction(lat, lon):
    """Two ambulances at the same place must use the same junction name."""
    for name, (known_lat, known_lon) in known.items():
        if distance_metres(lat, lon, known_lat, known_lon) < SAME_JUNCTION_METRES:
            return name
    name = f"J{len(known) + 1}"
    known[name] = (lat, lon)
    return name


def direction(lat1, lon1, lat2, lon2):
    """Direction from point 1 to point 2: 0 = north, 90 = east, 180 = south."""
    east = (lon2 - lon1) * cos(radians(lat1))
    return round(degrees(atan2(east, lat2 - lat1))) % 360


def side_of(degrees_now):
    """Turn degrees into north, east, south or west."""
    return ["north", "east", "south", "west"][round(degrees_now / 90) % 4]


def point_from(lat, lon, degrees_now, metres):
    """The point this many metres away in this direction."""
    north = metres * cos(radians(degrees_now)) / 111195
    east = metres * sin(radians(degrees_now)) / (111195 * cos(radians(lat)))
    return lat + north, lon + east


def find_place(points, lat, lon, first=0, last=float("inf")):
    """Match a GPS point to the nearest road of the route.

    Only the part of the route between first and last (metres) is searched.
    Return the metres from the start, the gap to the road and that road.
    """
    best = {"progress": first, "gap": float("inf"), "road": (*points[0], *points[1])}
    road_start = 0

    for (lat1, lon1), (lat2, lon2) in zip(points, points[1:]):
        length = distance_metres(lat1, lon1, lat2, lon2)
        road_end = road_start + length
        if length > 0 and road_end >= first and road_start <= last:
            # Use the start of this road as (0, 0) and shrink longitude to match latitude
            shrink = cos(radians(lat1))
            road_x, road_y = (lon2 - lon1) * shrink, lat2 - lat1
            point_x, point_y = (lon - lon1) * shrink, lat - lat1

            # How far along this road is the nearest place? 0 = start, 1 = end
            part = (point_x * road_x + point_y * road_y) / (road_x**2 + road_y**2)
            part = max(0, min(1, part))

            # Keep this road if it is the closest one so far
            near_lat = lat1 + part * (lat2 - lat1)
            near_lon = lon1 + part * (lon2 - lon1)
            gap = distance_metres(lat, lon, near_lat, near_lon)
            if gap < best["gap"]:
                best = {
                    "progress": road_start + part * length,
                    "gap": gap,
                    "road": (lat1, lon1, lat2, lon2),
                }
        road_start = road_end
    return best


def route_length(points):
    """Total metres of the route."""
    return sum(distance_metres(*a, *b) for a, b in zip(points, points[1:]))


def position_at(points, metres):
    """The GPS point this far along the route, and the driving direction in degrees."""
    metres = max(0, metres)
    lat, lon, heading = *points[0], 0
    for (lat1, lon1), (lat2, lon2) in zip(points, points[1:]):
        length = distance_metres(lat1, lon1, lat2, lon2)
        if length == 0:
            continue
        heading = direction(lat1, lon1, lat2, lon2)
        part = min(1, metres / length)
        lat, lon = lat1 + part * (lat2 - lat1), lon1 + part * (lon2 - lon1)
        if metres <= length:
            break
        metres -= length
    return lat, lon, heading


def test_junctions():
    """The junctions of the small test route. Every junction has four roads."""
    junctions = []
    for name, lat, lon in ROUTE:
        if name.startswith("J"):
            place = find_place(TEST_POINTS, lat, lon)
            came_from = (direction(*place["road"]) + 180) % 360
            roads = {}
            for degrees_now in (0, 90, 180, 270):
                light_lat, light_lon = point_from(lat, lon, degrees_now, 15)
                roads[side_of(degrees_now)] = {
                    "degrees": degrees_now, "lat": light_lat, "lon": light_lon, "real": False
                }
            junctions.append({"from": side_of(came_from), "distance": place["progress"],
                              "lat": lat, "lon": lon, "kind": "test", "roads": roads})
    return junctions


def name_all(junctions):
    """Give each junction its name. If a route passes one twice, keep the first."""
    named = {}
    for junction in junctions:
        name = name_junction(junction["lat"], junction["lon"])
        named.setdefault(name, {"junction": name, **junction})
    return list(named.values())


def junctions_ahead(junctions, progress):
    """Junctions not cleared yet, with the distance to each one in metres."""
    ahead = []
    for junction in junctions:
        remaining = junction["distance"] - progress
        if remaining > -CLEAR_METRES:
            remaining = max(0, remaining)
            ahead.append({
                "junction": junction["junction"],
                "from": junction["from"],
                "distance": round(remaining),
            })
    return ahead
