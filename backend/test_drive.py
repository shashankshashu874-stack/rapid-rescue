# test_drive.py - pretend ambulances, to test the admin page without the driver page
# Example: python test_drive.py 1      (1 to 5 = the demo scenario)
# Any place: python test_drive.py 1 12.5223,76.8973 12.5105,76.8788   (start, hospital)
# Scenario 3 needs a second start: python test_drive.py 3 START HOSPITAL START2
import json
import os
import sys
import time
import urllib.error
import urllib.request

from config import DATA_FOLDER
from roads import road_route
from route import position_at, route_length

SERVER = "http://127.0.0.1:" + os.environ.get("PORT", "8000")  # online: another port
ROUTES_FILE = DATA_FOLDER / "test_routes.json"  # roads already looked up
# Real driving speeds (km/h), so the green has time to clear the traffic
DRIVE_SPEED = {"low": 50, "medium": 40, "heavy": 30}
UPDATE_SECONDS = 3

# Places in Bengaluru (lat, lon). Both routes end at the same hospital
NORTH = (12.9784, 77.6408)  # Indiranagar
SOUTH = (12.9352, 77.6245)  # Koramangala
HOSPITAL = (12.9590, 77.6490)  # near Old Airport Road

# Scenario: (name, traffic, [(ambulance, risk, start), ...])
SCENARIOS = {
    "1": ("Green corridor", "low", [("AMB-01", "critical", NORTH)]),
    "2": ("Heavy traffic", "heavy", [("AMB-01", "critical", NORTH)]),
    "3": ("Two ambulances, one junction", "medium",
          [("AMB-01", "high", NORTH), ("AMB-02", "critical", SOUTH)]),
    "4": ("Stable patient", "medium", [("AMB-01", "moderate", NORTH)]),
    "5": ("Communication failure", "medium", [("AMB-01", "critical", NORTH)]),
}


def call(address, data=None):
    """Send JSON with POST, or use GET if there is no data. Return the reply."""
    body = json.dumps(data).encode() if data else None
    request = urllib.request.Request(
        SERVER + address, data=body, headers={"Content-Type": "application/json"}
    )
    with urllib.request.urlopen(request, timeout=10) as reply:
        return json.loads(reply.read())


def saved_route(start, end):
    """Ask for the road route. A saved route is used again without internet."""
    key = f"{start}-{end}"
    saved = json.loads(ROUTES_FILE.read_text()) if ROUTES_FILE.exists() else {}
    if key not in saved:
        saved[key] = road_route(start, end)
        ROUTES_FILE.write_text(json.dumps(saved))
    return saved[key]


def last_part(points, metres):
    """Only the last part of a route, so that a long trip starts nearer."""
    cut = route_length(points) - metres
    if cut <= 0:
        return points
    lat, lon, _ = position_at(points, cut)
    driven = 0
    for i in range(1, len(points)):
        driven += route_length(points[i - 1:i + 1])
        if driven > cut:
            return [[lat, lon], *points[i:]]
    return points


def same_length(routes):
    """Two ambulances must meet, so the longer route becomes as long as the other one."""
    shortest = min(route_length(points) for points in routes)
    return [last_part(points, shortest + 130) for points in routes]


def send_sos(ambulance, risk, points):
    """Send the SOS and return what we need to drive this ambulance."""
    reply = call("/api/sos", {
        "ambulance": ambulance, "driver": "Test Driver",
        "risk": risk, "stage": "to_hospital",
        "lat": points[0][0], "lon": points[0][1],
        "destination": points[-1], "route": points,
    })
    print(f"{ambulance} {risk}: SOS sent, emergency ID {reply['id']}")
    return {
        "id": reply["id"], "ambulance": ambulance, "points": points,
        "total": route_length(points), "metres": 0, "wait": 0,
    }


def send_gps(car):
    lat, lon, _ = position_at(car["points"], car["metres"])
    call("/api/location", {
        "id": car["id"], "ambulance": car["ambulance"], "lat": lat, "lon": lon,
    })


def admin_trips(cars):
    """Read the trip of each ambulance from the admin data."""
    trips = {trip["id"]: trip for trip in call("/api/admin")["trips"]}
    return [trips[car["id"]] for car in cars if car["id"] in trips]


def junctions_of(cars):
    return [trip["junctions"] for trip in admin_trips(cars)]


def wait_for_map(cars):
    """The backend needs a few seconds to read the map. Keep sending GPS."""
    print("Finding the real junctions on the route...")
    for _ in range(75):
        if all(trip["map_status"] == "ready" for trip in admin_trips(cars)):
            all_places = call("/api/admin")["junctions"]
            for car, junctions in zip(cars, junctions_of(cars)):
                kinds = [all_places[j["junction"]]["kind"] for j in junctions]
                print(f"{car['ambulance']}: {len(junctions)} junctions on the map, "
                      f"{kinds.count('signal')} have a traffic signal")
            return
        time.sleep(1)
        for car in cars:
            send_gps(car)
    print("The map servers did not answer. Driving without junctions")


def meet_at_junction(first, second):
    """Make both ambulances reach a shared junction together (scenario 3)."""
    list1, list2 = junctions_of([first, second])
    sides = {junction["junction"]: junction for junction in list2}
    for junction in list1:
        other = sides.get(junction["junction"])
        if other and other["from"] != junction["from"]:
            # The nearer ambulance waits. The second one comes 130 m behind
            gap = junction["distance"] - (other["distance"] - 130)
            second["wait"] = max(0, gap)
            first["wait"] = max(0, -gap)
            print("They meet at", junction["junction"], "from different sides")
            return
    print("These two routes share no junction from different sides")


def drive(cars, level):
    """Move every ambulance until all of them have arrived."""
    step = DRIVE_SPEED[level] / 3.6 * UPDATE_SECONDS
    while cars:
        # Fast forward of the admin page: the same steps, but more often
        time.sleep(UPDATE_SECONDS / call("/api/admin")["speed_up"])
        for car in list(cars):
            if car["wait"] > 0:
                car["wait"] -= step
            else:
                stop = next_stop(car)
                target = min(car["metres"] + step, car["total"])
                if stop is not None and target > stop:
                    target = max(car["metres"], stop)
                car["metres"] = target
            try:
                send_gps(car)
                if car["metres"] >= car["total"]:
                    finish(car)
                    cars.remove(car)
            except urllib.error.HTTPError:
                print(car["ambulance"], "trip was closed by the admin")
                cars.remove(car)
        show(cars)


def next_stop(car):
    """Where this ambulance must wait: behind the cars at the next signal, or None."""
    data = call("/api/admin")
    for trip in data["trips"]:
        if trip["id"] != car["id"]:
            continue
        for junction in trip["junctions"]:
            if junction["status"] != "passed" and junction["line"] > car["metres"]:
                return junction["stop"]
    return None


def show(cars):
    """Print the next junction, its traffic and its arrival time."""
    for car, junctions in zip(cars, junctions_of(cars)):
        ahead = [j for j in junctions if j["status"] != "passed"]
        if ahead:
            j = ahead[0]
            print(f"{car['ambulance']} {j['junction']} {j['distance']} m "
                  f"{j['eta']} s, {j['traffic']} traffic "
                  f"({j['vehicles']} vehicles), {j['status']}")


def finish(car):
    call("/api/complete", {"id": car["id"], "ambulance": car["ambulance"]})
    print(car["ambulance"], "trip completed")


def main():
    number = sys.argv[1] if len(sys.argv) > 1 else "1"
    if number not in SCENARIOS:
        sys.exit("Use a number from 1 to 5, such as: python test_drive.py 1")
    name, level, ambulances = SCENARIOS[number]
    hospital = HOSPITAL
    try:
        # Use the places that were typed after the scenario number
        typed = [tuple(float(x) for x in text.split(",")) for text in sys.argv[2:]]
        if typed and number == "3":
            start1, hospital, start2 = typed
            starts = [start1, start2]
        elif typed:
            start1, hospital = typed
            starts = [start1]
        if typed:
            ambulances = [(a, risk, s) for (a, risk, _), s in zip(ambulances, starts)]
    except ValueError:
        sys.exit("Type a place as lat,lon without a space, such as 12.5223,76.8973")
    print(f"Scenario {number}: {name}")

    cars = []
    try:
        call("/api/traffic", {"level": level})
        routes = [saved_route(start, hospital) for _, _, start in ambulances]
        if number == "3":
            routes = same_length(routes)
        for (ambulance, risk, _), points in zip(ambulances, routes):
            cars.append(send_sos(ambulance, risk, points))
        wait_for_map(cars)
        if number == "3":
            meet_at_junction(*cars)
        if number == "5":
            print("The connection is cut by itself at the first green signal.")
            print("The broker starts again after 15 seconds")
        drive(cars, level)
    except urllib.error.HTTPError as error:
        print(f"Refused ({error.code}): {error.read().decode()}")
    except OSError as error:
        print("Cannot connect. Is the backend running? Is the internet on?", error)
    except KeyboardInterrupt:
        print("Stopped")

    # End every trip that is still open, so the next test can start
    for car in cars:
        try:
            finish(car)
        except OSError:
            print("Could not close", car["id"])


main()
