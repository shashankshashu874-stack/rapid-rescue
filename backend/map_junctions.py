# map_junctions.py - finds the real junctions on a route (from OpenStreetMap)
import json
import urllib.parse
import urllib.request

import route
from config import (
    JUNCTION_GAP_METRES,
    JUNCTIONS_FILE,
    POLE_METRES,
    ROAD_METRES,
    SAME_JUNCTION_METRES,
    SIGNAL_GAP_METRES,
    START_METRES,
    STOP_LINE_METRES,
)
from gps import distance_metres

# Free servers that answer questions about OpenStreetMap data
SERVERS = [
    "https://overpass-api.de/api/interpreter",
    "https://overpass.kumi.systems/api/interpreter",
]


class MapError(Exception):
    """The map servers did not answer."""


def ask_openstreetmap(area):
    """Ask for the traffic signals and the main roads in this area."""
    question = (
        "[out:json][timeout:20];("
        f'node["highway"="traffic_signals"]({area});'
        f'way["highway"~"^(trunk|primary|secondary|tertiary)$"]({area});'
        ");out geom;"
    )
    body = urllib.parse.urlencode({"data": question}).encode()
    for server in SERVERS:
        request = urllib.request.Request(
            server, data=body, headers={"User-Agent": "RapidRescue-CollegeProject"}
        )
        try:
            with urllib.request.urlopen(request, timeout=25) as reply:
                return json.loads(reply.read())["elements"]
        except (OSError, ValueError, KeyError) as error:
            print("Map server failed:", server, error)
    raise MapError("No map server answered")


def road_junctions(roads):
    """Find the points where main roads meet.

    Count the road pieces at each point. A point in the middle of one road
    has 2 pieces. Where another road joins or crosses there are 3 or more.
    """
    pieces = {}
    places = {}
    for road in roads:
        last = len(road["nodes"]) - 1
        for i, (node, point) in enumerate(zip(road["nodes"], road["geometry"])):
            pieces[node] = pieces.get(node, 0) + (1 if i in (0, last) else 2)
            places[node] = [point["lat"], point["lon"]]
    return [places[node] for node, count in pieces.items() if count >= 3]


def map_places(area):
    """Signals and junctions in the area. A saved answer works without internet."""
    saved = {}
    if JUNCTIONS_FILE.exists():
        saved = json.loads(JUNCTIONS_FILE.read_text())
    if area not in saved:
        items = ask_openstreetmap(area)
        roads = [i for i in items if i["type"] == "way"]
        saved[area] = {
            "signals": [[i["lat"], i["lon"]] for i in items if i["type"] == "node"],
            "junctions": road_junctions(roads),
            "roads": [[[p["lat"], p["lon"]] for p in r["geometry"]] for r in roads],
        }
        JUNCTIONS_FILE.write_text(json.dumps(saved))
    return saved[area]


def on_route(points, places, gap):
    """Places on the road of this route, in driving order: [(metres, lat, lon), ...]."""
    found = []
    for lat, lon in places:
        place = route.find_place(points, lat, lon)
        # A place at the very start is already behind the ambulance
        if place["gap"] <= gap and place["progress"] >= START_METRES:
            found.append((place["progress"], lat, lon))
    return sorted(found)


def make_groups(found):
    """One junction has several signal poles, so put close places in one group."""
    groups = []
    for place in found:
        if groups and place[0] - groups[-1][-1][0] < SAME_JUNCTION_METRES:
            groups[-1].append(place)
        else:
            groups.append([place])
    return groups


def middle(places):
    """The middle point of some places."""
    return sum(p[0] for p in places) / len(places), sum(p[1] for p in places) / len(places)


def nearest_road(directions, degrees_now, most):
    """The road that is closest to this direction, or None if it turns too much."""
    best = None
    for name, road_degrees in directions.items():
        turn = abs((road_degrees - degrees_now + 180) % 360 - 180)
        if turn <= most and (best is None or turn < best[1]):
            best = (name, turn)
    return best[0] if best else None


def find_roads(lat, lon, roads):
    """The main roads that meet here: {"north": 356, ...} (direction in degrees)."""
    near = SAME_JUNCTION_METRES / 2
    result = {}
    for road in roads:
        for start, end in zip(road, road[1:]):
            for inside, outside in ((start, end), (end, start)):
                # One end is at the junction and the other end is away from it
                inside_metres = distance_metres(lat, lon, *inside)
                if inside_metres <= near < distance_metres(lat, lon, *outside):
                    degrees_now = route.direction(lat, lon, *outside)
                    # A wide road is two lines on the map. Count it only once
                    if nearest_road(result, degrees_now, 30) is None:
                        result.setdefault(route.side_of(degrees_now), degrees_now)
    return result


def road_shape(lat, lon, degrees_now, roads):
    """The points of one road from the junction outwards, for the cars on the admin page.

    A long road is saved in pieces, so continue with the piece that goes straight on.
    """
    shape = [(lat, lon)]
    metres = 0
    used = set()
    while metres < ROAD_METRES:
        # The first piece starts near the centre, the next ones where the last one ended
        near = SAME_JUNCTION_METRES / 2 if len(shape) == 1 else 1
        best = None
        for number, road in enumerate(roads):
            for piece in (road, road[::-1]):
                for i, point in enumerate(piece[:-1]):
                    if number in used or distance_metres(*shape[-1], *point) > near:
                        continue
                    if len(shape) == 1 and distance_metres(lat, lon, *piece[i + 1]) <= near:
                        continue  # this point is still inside the junction
                    # How much does this piece turn away from our direction?
                    way = route.direction(*shape[-1], *piece[i + 1])
                    turn = abs((way - degrees_now + 180) % 360 - 180)
                    if turn < 50 and (best is None or turn < best[0]):
                        best = (turn, number, piece[i + 1:])
        if best is None:
            break
        used.add(best[1])
        for point in best[2]:
            degrees_now = route.direction(*shape[-1], *point)
            metres += distance_metres(*shape[-1], *point)
            shape.append(tuple(point))
            if metres >= ROAD_METRES:
                break
    if len(shape) == 1:  # a small road that is not in the map data: draw it straight
        shape.append(route.point_from(lat, lon, degrees_now, 60))
    return [(round(a, 6), round(b, 6)) for a, b in shape]


def make_junction(points, group, kind, found):
    """Build one junction with a light for every road, at the real signal pole."""
    first_metres, first_lat, first_lon = group[0]
    lat, lon = middle([(p[1], p[2]) for p in group])
    # The exact centre is where the roads meet
    centre = [p for p in found["junctions"] if distance_metres(lat, lon, *p) <= 40]
    if centre:
        lat, lon = middle(centre)

    # The ambulance comes from the opposite of its driving direction
    heading = route.position_at(points, first_metres)[2]
    came_from = (heading + 180) % 360
    side = route.side_of(came_from)
    directions = find_roads(lat, lon, found["roads"])
    # A bent road can look like "south" on the route and "west" at the centre
    if side not in directions:
        side = nearest_road(directions, came_from, 45) or side
    directions[side] = came_from

    # The real signal poles of this junction. Each pole belongs to one road
    poles = {}
    if kind == "signal":
        for pole in found["signals"]:
            if distance_metres(lat, lon, *pole) <= POLE_METRES:
                degrees_now = route.direction(lat, lon, *pole)
                name = nearest_road(directions, degrees_now, 60)
                if name is None:
                    # A small road that is not in the map data also has a signal
                    name = route.side_of(degrees_now)
                    directions.setdefault(name, degrees_now)
                poles.setdefault(name, tuple(pole))

    # The ambulance stops at the pole of its road, or just before the centre
    line = first_metres
    if poles.get(side) != (first_lat, first_lon):
        line = max(0, route.find_place(points, lat, lon)["progress"] - STOP_LINE_METRES)

    lights = {}
    for name, degrees_now in directions.items():
        # A road without a pole on the map gets its light at the stop line
        light_lat, light_lon = poles.get(name) or route.point_from(
            lat, lon, degrees_now, STOP_LINE_METRES
        )
        lights[name] = {"degrees": degrees_now, "lat": light_lat, "lon": light_lon,
                        "real": name in poles,
                        "path": road_shape(lat, lon, degrees_now, found["roads"])}
    return {"from": side, "distance": line, "lat": lat, "lon": lon,
            "kind": kind, "roads": lights}


def find_junctions(points):
    """Find the junctions on a route. This is slow, so main.py runs it in a thread."""
    lats = [lat for lat, _ in points]
    lons = [lon for _, lon in points]
    area = (
        f"{min(lats) - 0.001:.4f},{min(lons) - 0.001:.4f},"
        f"{max(lats) + 0.001:.4f},{max(lons) + 0.001:.4f}"
    )
    found = map_places(area)
    kind = "signal"
    groups = make_groups(on_route(points, found["signals"], SIGNAL_GAP_METRES))
    if not groups:  # no signal on the whole route, so use the main road junctions
        kind = "junction"
        groups = make_groups(on_route(points, found["junctions"], JUNCTION_GAP_METRES))
    return [make_junction(points, group, kind, found) for group in groups]
