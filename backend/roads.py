# roads.py - asks OSRM for the road route between two places
import json
import urllib.request


def road_route(start, end):
    """Return the road points [[lat, lon], ...] from start to end."""
    address = (
        "https://router.project-osrm.org/route/v1/driving/"
        f"{start[1]},{start[0]};{end[1]},{end[0]}?overview=full&geometries=geojson"
    )
    request = urllib.request.Request(
        address, headers={"User-Agent": "RapidRescue-CollegeProject"}
    )
    with urllib.request.urlopen(request, timeout=20) as reply:
        line = json.loads(reply.read())["routes"][0]["geometry"]["coordinates"]
    return [[lat, lon] for lon, lat in line]  # OSRM sends lon first
