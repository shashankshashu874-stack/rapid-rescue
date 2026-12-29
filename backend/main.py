# main.py - the control unit and the API addresses of the RAPID RESCUE backend
import asyncio
from contextlib import asynccontextmanager
from typing import Annotated, Literal

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

import clock
import database
import gps
import live_traffic
import map_junctions
import mqtt_link
import priority
import roads
import route
import saved_trips
import scenarios
import traffic
from config import (
    AMBULANCE_METRES,
    CAR_METRES,
    GPS_CLOSE_SECONDS,
    GPS_ESTIMATE_SECONDS,
    GPS_SECONDS,
    GPS_TIMEOUT_SECONDS,
    LIVE_TRAFFIC_SECONDS,
    LONGEST_QUEUE_METRES,
    MANUAL_SECONDS,
    MAP_RETRY_SECONDS,
    OFF_ROUTE_METRES,
    OFF_ROUTE_TIMES,
    SAVE_SECONDS,
)
from signal_lights import SIDES


@asynccontextmanager
async def lifespan(app):
    """Load the old trips and run the safety checks while the server is on."""
    load_old_trips()
    task = asyncio.create_task(every_second())
    yield
    task.cancel()


app = FastAPI(title="RAPID RESCUE Backend", lifespan=lifespan)

# CORS: lets the driver page call this backend from another address
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

database.create_table()
mqtt_link.start()

# Active trips, for example {"E001": {"ambulance": "AMB-01", ...}}
active_trips = {}

# Where each junction is and which roads it has: {"J1": {"lat": ..., "roads": {...}}}
places = {}

# Which emergency has each junction now, for example {"J1": "E001"}
holders = {}

# Which side each junction is serving now, for example {"J1": "north"}
sides = {}

# Why an ambulance has priority, and who waits: {"J1": {"first": ..., "next": [...]}}
decisions = {}

# Manual control: {"J1": {"action": "green", "side": "north", "until": ...}}
manual = {}
TEST_DRIVER = "Test Driver"  # the driver name of test_drive.py
FEW_VEHICLES = 6  # so few cars drive off before the ambulance is there
ADMIN = "ADMIN"  # the "emergency ID" of a manual green

# Why the system is in fail-safe now, or None if everything works
fail_safe = {"reason": None}

# Allowed values for a GPS position
Latitude = Annotated[float, Field(ge=-90, le=90)]
Longitude = Annotated[float, Field(ge=-180, le=180)]


# ---------------------------------------------------------------- data formats
# The data an SOS must contain. FastAPI replies 422 if anything is wrong.
class SOS(BaseModel):
    ambulance: str = Field(min_length=1)
    driver: str = Field(min_length=1)
    risk: Literal["critical", "high", "moderate"]
    stage: Literal["to_patient", "to_hospital"]
    lat: Latitude
    lon: Longitude
    destination: tuple[Latitude, Longitude]
    # The road route from the driver page, in driving order
    route: list[tuple[Latitude, Longitude]] | None = Field(
        default=None, min_length=2, max_length=20000
    )


# Sent by the driver page every 3 seconds
class Location(BaseModel):
    id: str
    ambulance: str
    lat: Latitude
    lon: Longitude


# Sent when the trip ends
class Complete(BaseModel):
    id: str
    ambulance: str


# Sent by the admin page
class Traffic(BaseModel):
    level: Literal["low", "medium", "heavy"]


# Sent by the admin page: fast forward
class Speed(BaseModel):
    speed: Literal[1, 2, 4]


# Sent by the admin page: start a demo scenario
class Scenario(BaseModel):
    number: Literal["1", "2", "3", "4", "5"]


# Sent by the admin page: manual control of one junction
class Manual(BaseModel):
    junction: str
    action: Literal["green", "normal", "automatic"]
    side: Literal["north", "east", "south", "west"] | None = None


# ---------------------------------------------------------------- trips
def find_trip(emergency_id, ambulance):
    """Return the active trip, or reply 404 if the ID and ambulance do not match."""
    trip = active_trips.get(emergency_id)
    if trip is None or trip["ambulance"] != ambulance:
        raise HTTPException(
            status_code=404,
            detail=f"No active trip {emergency_id} for {ambulance}",
        )
    return trip


def save_trips():
    saved_trips.save(active_trips, route.known, places)


def load_old_trips():
    """After a restart, continue the trips that were not finished."""
    trips, known, old_places = saved_trips.load()
    for trip in trips.values():  # after fast forward the saved time can be in the future
        trip["last_gps_time"] = min(trip["last_gps_time"], clock.now())
    route.known.update(known)
    places.update(old_places)
    for emergency_id, trip in trips.items():
        if clock.now() - trip["last_gps_time"] < GPS_CLOSE_SECONDS:
            active_trips[emergency_id] = trip
            start_tasks(trip)
            database.save_event(emergency_id, "Trip continued", "after a restart")


def end_trip(emergency_id):
    """Remove the trip. Its junctions are released or given to who is waiting."""
    trip = active_trips.pop(emergency_id)
    for task in trip.get("tasks", []):
        task.cancel()
    update_junctions()
    save_trips()
    if not active_trips:
        change_speed(1)  # the next trip could be a real one


def change_speed(speed):
    """Fast forward: the backend, the junctions and the test ambulances run faster."""
    clock.set_speed(speed)
    mqtt_link.send_heartbeat()  # the heartbeat tells the junctions the speed


def progress_of(trip):
    """Metres driven. If the GPS is lost, estimate it from the last speed."""
    if not trip["gps_lost"]:
        return trip["progress"]
    silent = min(clock.now() - trip["last_gps_time"], GPS_ESTIMATE_SECONDS)
    return min(trip["progress"] + trip["speed"] * silent, trip["total"])


def progress_now(trip):
    """Metres driven at this moment, for the admin page.

    The last GPS message is up to 3 seconds old, so add speed x time. An ambulance
    does not drive over a red light, so stop at the line if its road is not green.
    """
    progress = progress_of(trip)
    if trip["gps_lost"]:
        return progress
    age = min(clock.now() - trip["last_gps_time"], 2 * GPS_SECONDS)
    now = min(progress + trip["last_speed"] * age, trip["total"])
    for junction in trip["junctions"]:
        if progress <= junction["distance"]:  # the next junction
            stop = stop_metres(trip, junction)
            return now if stop is None else max(progress, min(now, stop))
    return now


def stop_metres(trip, junction):
    """Where the ambulance must wait now (metres on the route), or None if it can pass.

    It waits behind the cars that stand at the signal. When they have left on green,
    the road is free.
    """
    name, side = junction["junction"], junction["from"]
    light = mqtt_link.fresh_lights().get(name, {}).get(side)
    count = traffic.vehicles(name, side)
    if light is None or (light == "green" and count <= FEW_VEHICLES):
        return None

    # Two lanes of cars. Close to the last junction there is less space for a queue
    line = junction["distance"]
    before = [j["distance"] for j in trip["junctions"] if j["distance"] < line]
    space = min(LONGEST_QUEUE_METRES, (line - max(before, default=0)) / 2)
    queue = min(space, (count + 1) // 2 * CAR_METRES)
    return max(0, line - queue - AMBULANCE_METRES)


def is_unknown(trip):
    """True if the GPS is lost for so long that even an estimate is useless."""
    silent = clock.now() - trip["last_gps_time"]
    return silent > GPS_TIMEOUT_SECONDS + GPS_ESTIMATE_SECONDS


# ---------------------------------------------------------------- arrival times
def ahead_of(trip):
    """Junctions ahead of this trip, with the traffic and the arrival time.

    The arrival time adds up the roads one by one, because each road has its own
    traffic: more vehicles = lower speed = more seconds.
    """
    ahead = route.junctions_ahead(trip["junctions"], progress_of(trip))
    seconds = 0
    last_distance = 0
    for junction in ahead:
        name, side = junction["junction"], junction["from"]
        junction["vehicles"] = traffic.vehicles(name, side)
        junction["traffic"] = traffic.level(name, side)
        junction["live"] = (name, side) in traffic.live
        junction["speed_kmh"] = round(traffic.speed_kmh(name, side))
        junction["clear_seconds"] = round(traffic.clear_seconds(name, side))
        junction["command_metres"] = traffic.command_metres(
            name, side, trip["speed"] * 3.6
        )

        # With a siren the ambulance can be faster than the traffic, so then use
        # the average of the road speed and the speed of the ambulance
        speed = junction["speed_kmh"] / 3.6  # km/h to metres per second
        if trip["speed"] > speed:
            speed = (speed + trip["speed"]) / 2

        metres = junction["distance"] - last_distance
        seconds += metres / speed  # time = distance / speed
        last_distance = junction["distance"]
        junction["eta"] = round(seconds)
    return ahead


def is_close(junction):
    """True if the ambulance has crossed the command distance (200 to 500 m)."""
    return junction["distance"] <= junction["command_metres"]


def send_arrivals(emergency_id, trip):
    """Send the newest arrival time to every junction ahead of this ambulance."""
    for junction in ahead_of(trip):
        known_roads = list(places.get(junction["junction"], {}).get("roads", SIDES))
        mqtt_link.send_arrival(emergency_id, trip["risk"], junction, known_roads)


# ---------------------------------------------------------------- priority
def find_requests():
    """List the ambulances close to each junction: {"J1": {"E001": {...}}}."""
    requests = {}
    for emergency_id, trip in active_trips.items():
        if is_unknown(trip):
            continue  # we do not know where this ambulance is
        for junction in ahead_of(trip):
            # Keep a junction that is already ours, even if its queue gets shorter
            mine = holders.get(junction["junction"]) == emergency_id
            if mine or is_close(junction):
                close = requests.setdefault(junction["junction"], {})
                close[emergency_id] = {
                    "risk": trip["risk"], "start_time": trip["start_time"], **junction
                }
    return requests


def add_manual(requests):
    """Manual control is stronger than the automatic priority, for a short time."""
    for name, order in list(manual.items()):
        if clock.now() > order["until"]:
            del manual[name]
            database.save_event(ADMIN, "Manual control ended", name)
        elif order["action"] == "green":
            requests[name] = {
                ADMIN: {"risk": "critical", "from": order["side"], "eta": 0}
            }
        else:  # normal: no ambulance gets this junction
            requests.pop(name, None)


def save_decision(name, close, winner, reason):
    """Remember who goes first and why, for the admin page."""
    if winner is None:
        decisions.pop(name, None)
        return
    waiting = sorted((i for i in close if i != winner), key=lambda i: close[i]["eta"])
    old = decisions.get(name)
    if old is None or old["id"] != winner:
        text = "manual control" if winner == ADMIN else reason
        decisions[name] = {"id": winner, "first": name_of(winner), "reason": text}
        if waiting and winner != ADMIN:
            database.save_event(winner, "Priority", f"{name}: {name_of(winner)} first, {text}")
    elif waiting and old["reason"] == priority.ALONE:
        old["reason"] = reason  # another ambulance came after the decision
    decisions[name]["next"] = [name_of(i) for i in waiting]


def name_of(emergency_id):
    trip = active_trips.get(emergency_id)
    return trip["ambulance"] if trip else emergency_id


def update_junctions():
    """Give each junction to the most urgent ambulance and release the others."""
    # A junction that worked alone and finished: nobody has it now
    for emergency_id, name in list(mqtt_link.timed_out):
        mqtt_link.timed_out.discard((emergency_id, name))
        if holders.get(name) == emergency_id:
            del holders[name]

    requests = find_requests()
    add_manual(requests)
    for name in sorted(set(requests) | set(holders)):
        close = requests.get(name, {})
        holder = holders.get(name)
        winner, reason = priority.choose(close, holder, sides.get(name))
        save_decision(name, close, winner, reason)
        if winner == holder:
            continue  # nothing changes

        # From the same side, the green can simply continue for the new ambulance
        same_side = (
            holder is not None
            and winner is not None
            and sides[name] == close[winner]["from"]
        )

        # Otherwise take the junction from the old ambulance first
        if holder is not None:
            del holders[name]
            if not same_side:
                mqtt_link.release(holder, name)

        # Give it to the new one. If sending fails, the next update tries again
        if winner is not None:
            command = {
                "id": winner,
                "action": "adjust" if close[winner]["risk"] == "moderate" else "green",
                "from": close[winner]["from"],
                "eta": close[winner]["eta"],
            }
            if mqtt_link.send_command(name, command):
                holders[name] = winner
                sides[name] = close[winner]["from"]
                database.save_event(
                    winner,
                    "Threshold crossed",
                    f"{name} arriving in {close[winner]['eta']} s",
                )
        else:
            sides.pop(name, None)  # nobody is waiting, so the turns start again

        # The new green is sent, so the old command can end without a red light
        if same_side:
            mqtt_link.release(holder, name)


# ---------------------------------------------------------------- safety checks
def check_gps():
    """Estimate, release and finally close a trip that stopped sending its GPS."""
    for emergency_id, trip in list(active_trips.items()):
        silent_seconds = clock.now() - trip["last_gps_time"]
        if silent_seconds > GPS_CLOSE_SECONDS:
            database.save_event(emergency_id, "Trip closed", "no GPS for 10 minutes")
            end_trip(emergency_id)
        elif silent_seconds > GPS_TIMEOUT_SECONDS and not trip["gps_lost"]:
            trip["gps_lost"] = True
            database.save_event(emergency_id, "GPS lost", "estimating the position")


def check_connection():
    """Save an event when the fail-safe starts and when it ends."""
    reason = mqtt_link.problem()
    if reason != fail_safe["reason"]:
        fail_safe["reason"] = reason
        if reason:
            database.save_event("SYSTEM", "Fail-safe ON", reason)
        else:
            database.save_event("SYSTEM", "Fail-safe OFF", "Connection is back")
            update_junctions()  # sends the greens that are still needed


def check_scenario():
    """Scenario 5: cut the connection when the first signal has accepted its green."""
    if scenarios.must_cut() and any(
        reply == "accepted" and emergency_id in active_trips
        for (emergency_id, _), reply in list(mqtt_link.replies.items())
    ):
        scenarios.cut_connection()
        database.save_event("SYSTEM", "Connection cut", "the broker stops for 15 seconds")


async def every_second():
    """Check the GPS and the connection, and move the simulated traffic."""
    seconds = 0
    while True:
        await asyncio.sleep(clock.real_seconds(1))
        seconds += 1
        if active_trips and seconds % SAVE_SECONDS == 0:
            save_trips()
        check_gps()
        check_connection()
        check_scenario()
        # Also without a new GPS message: an estimate or a manual order can end
        if manual or any(trip["gps_lost"] for trip in active_trips.values()):
            update_junctions()
        # New cars come from behind, so they stay behind an ambulance that is close
        behind = {
            (junction["junction"], junction["from"])
            for trip in active_trips.values()
            for junction in route.junctions_ahead(trip["junctions"], progress_of(trip))
            if junction["distance"] < 200
        }
        traffic.one_second(mqtt_link.fresh_lights(), behind)


# ---------------------------------------------------------------- map and live traffic
def start_tasks(trip):
    """Start the slow internet work of a trip in the background."""
    trip["tasks"] = [asyncio.create_task(watch_live_traffic(trip))]
    if trip["map_status"] != "ready":
        trip["tasks"].append(asyncio.create_task(load_junctions(trip)))


def use_junctions(trip, found):
    """Name the junctions of a trip and remember their roads."""
    trip["junctions"] = route.name_all(found)
    trip["map_status"] = "ready"
    for junction in trip["junctions"]:
        place = places.setdefault(junction["junction"], {
            "lat": junction["lat"], "lon": junction["lon"],
            "kind": junction["kind"], "roads": {},
        })
        for side, light in junction.pop("roads").items():
            place["roads"].setdefault(side, light)
    for emergency_id, other in active_trips.items():
        if other is trip:
            send_arrivals(emergency_id, trip)  # the junctions must know their roads first
    update_junctions()
    save_trips()


async def load_junctions(trip):
    """Find the real junctions in a thread, so the SOS reply does not wait for them."""
    while True:
        try:
            found = await asyncio.to_thread(map_junctions.find_junctions, trip["points"])
        except map_junctions.MapError:
            trip["map_status"] = "failed"  # shown on the admin page, then try again
            await asyncio.sleep(MAP_RETRY_SECONDS)
            continue
        use_junctions(trip, found)
        return


async def watch_live_traffic(trip):
    """Read the live road speed before the next 5 junctions, again and again."""
    while live_traffic.read_key():
        for junction in route.junctions_ahead(trip["junctions"], progress_of(trip))[:5]:
            name, side = junction["junction"], junction["from"]
            if name in holders:
                continue  # its queue is leaving now, so do not change it
            metres = progress_of(trip) + junction["distance"] - 60  # just before it
            lat, lon, _ = route.position_at(trip["points"], metres)
            speeds = await asyncio.to_thread(live_traffic.road_speed, lat, lon)
            if speeds:
                traffic.set_live(name, side, *speeds)
        await asyncio.sleep(LIVE_TRAFFIC_SECONDS if trip["junctions"] else 3)


async def find_new_route(emergency_id, trip, lat, lon):
    """The driver took another road, so ask for a new route from here."""
    try:
        points = await asyncio.to_thread(
            roads.road_route, (lat, lon), trip["destination"]
        )
    except (OSError, ValueError, KeyError, IndexError):
        trip["off_route"] = 0  # try again after the next positions
        return
    trip.update(points=points, total=route.route_length(points), progress=0,
                junctions=[], map_status="loading", off_route=0,
                route_version=trip["route_version"] + 1)
    database.save_event(emergency_id, "New route", "the driver took another road")
    update_junctions()  # releases the junctions of the old route
    await load_junctions(trip)


# ---------------------------------------------------------------- answers for the pages
def trip_details(emergency_id, trip):
    """Collect what the driver page needs to show about one trip."""
    junctions = ahead_of(trip)
    for junction in junctions:
        name = junction["junction"]
        holder = holders.get(name)

        # An ambulance close to the junction shares a green for its own side
        shares = (
            holder is not None
            and sides.get(name) == junction["from"]
            and is_close(junction)
            and not is_unknown(trip)
        )
        if mqtt_link.problem():
            junction["status"] = "offline"  # the junctions work by themselves now
        elif holder == emergency_id or shares:
            junction["status"] = mqtt_link.replies.get((holder, name), "sent")
        else:
            junction["status"] = "waiting"

    # The real light of the road of this ambulance, and its stop line on the route
    lights = mqtt_link.fresh_lights()
    places_ahead = {j["junction"]: j for j in trip["junctions"]}
    for junction in junctions:
        name = junction["junction"]
        junction["light"] = lights.get(name, {}).get(junction["from"])
        junction["line"] = places_ahead[name]["distance"]
        junction["stop"] = stop_metres(trip, places_ahead[name])
    return {
        "id": emergency_id,
        "ambulance": trip["ambulance"],
        "risk": trip["risk"],
        "stage": trip["stage"],
        "gps_lost": trip["gps_lost"],
        "speed_up": clock.state["speed"],  # 1 = normal, 2 or 4 = fast forward
        "junctions": junctions,
    }


@app.get("/")
def home():
    return {"project": "RAPID RESCUE", "status": "Backend is running"}


# "async def" makes SOS requests run one at a time, so two cannot get the same ID
@app.post("/api/sos")
async def receive_sos(sos: SOS):
    # Reject a second SOS from the same ambulance
    for emergency_id, trip in active_trips.items():
        if trip["ambulance"] == sos.ambulance:
            raise HTTPException(
                status_code=409,
                detail=f"{sos.ambulance} already has an active trip: {emergency_id}",
            )

    # Without any other trip the junction names start again with J1
    if not active_trips:
        for old in (route.known, places, decisions, manual, traffic.waiting, traffic.live):
            old.clear()

    # Create the ID, save the event and remember the trip
    emergency_id = database.next_emergency_id()
    database.save_event(emergency_id, "SOS received", sos.model_dump_json(exclude={"route"}))
    now = clock.now()
    points = sos.route or route.TEST_POINTS
    trip = sos.model_dump(exclude={"route"})
    trip.update(start_time=now, last_gps_time=now, gps_lost=False, speed=0,
                last_speed=0,
                points=points, total=route.route_length(points), progress=0,
                junctions=[], map_status="loading", off_route=0, route_version=1)
    active_trips[emergency_id] = trip

    if sos.route is None:
        # No route was sent (test files), so use the small test route
        trip["progress"] = route.find_place(points, sos.lat, sos.lon)["progress"]
        use_junctions(trip, route.test_junctions())
    start_tasks(trip)
    save_trips()

    return {
        "message": "Received",
        "id": emergency_id,
        "junctions": ahead_of(trip),
    }


@app.post("/api/location")
async def receive_location(location: Location):
    trip = find_trip(location.id, location.ambulance)

    # Compare the new position with the last good one
    now = clock.now()
    seconds = now - trip["last_gps_time"]
    distance = gps.distance_metres(
        trip["lat"], trip["lon"], location.lat, location.lon
    )

    # Ignore a jump and keep the last good position
    if gps.is_gps_jump(distance, seconds):
        database.save_event(location.id, "GPS jump ignored", location.model_dump_json())
        return {"message": "Location ignored", "id": location.id, "reason": "GPS jump"}

    # Save the new position
    trip["lat"] = location.lat
    trip["lon"] = location.lon
    trip["last_gps_time"] = now
    database.save_event(location.id, "Location updated", location.model_dump_json())
    if trip["gps_lost"]:
        trip["gps_lost"] = False
        database.save_event(location.id, "GPS back")

    # Find the place on the route. Look only a little ahead first, because a
    # route with a U-turn passes the same place twice
    place = route.find_place(
        trip["points"], location.lat, location.lon,
        first=trip["progress"], last=trip["progress"] + 2 * distance + 100,
    )
    if place["gap"] > OFF_ROUTE_METRES:
        place = route.find_place(trip["points"], location.lat, location.lon)
    # max() stops GPS error from moving it backwards
    new_progress = max(trip["progress"], place["progress"])
    if seconds > 0.5:  # average of the old and the new speed (metres per second)
        trip["last_speed"] = (new_progress - trip["progress"]) / seconds
        trip["speed"] = (trip["speed"] + trip["last_speed"]) / 2
    trip["progress"] = new_progress

    # Too many positions away from the route: the driver took another road
    trip["off_route"] = trip["off_route"] + 1 if place["gap"] > OFF_ROUTE_METRES else 0
    if trip["off_route"] == OFF_ROUTE_TIMES and trip["points"] != route.TEST_POINTS:
        trip["tasks"].append(asyncio.create_task(
            find_new_route(location.id, trip, location.lat, location.lon)
        ))

    update_junctions()
    send_arrivals(location.id, trip)

    return {
        "message": "Location updated",
        "id": location.id,
        "junctions": ahead_of(trip),
    }


@app.post("/api/complete")
async def complete_trip(complete: Complete):
    trip = find_trip(complete.id, complete.ambulance)

    # Work out the travel time, save it and remove the trip
    travel_seconds = round(clock.now() - trip["start_time"])
    database.save_event(
        complete.id, "Trip completed", f"travel_seconds={travel_seconds}"
    )
    end_trip(complete.id)

    return {
        "message": "Trip completed",
        "id": complete.id,
        "travel_seconds": travel_seconds,
    }


# The driver page asks for this every 3 seconds
@app.get("/api/status/{emergency_id}")
async def get_status(emergency_id: str):
    trip = active_trips.get(emergency_id)
    if trip is None:
        raise HTTPException(status_code=404, detail=f"No active trip {emergency_id}")
    return trip_details(emergency_id, trip)


# The admin page asks for this once for each trip, to draw the blue line
@app.get("/api/route/{emergency_id}")
async def get_route(emergency_id: str):
    trip = active_trips.get(emergency_id)
    if trip is None:
        raise HTTPException(status_code=404, detail=f"No active trip {emergency_id}")
    return {"id": emergency_id, "points": trip["points"]}


@app.post("/api/traffic")
async def set_traffic(new: Traffic):
    traffic.set_level(new.level)
    database.save_event(ADMIN, "Traffic changed", new.level)
    update_junctions()  # the command distances are different now
    return {"message": "Traffic changed", "level": new.level}


@app.post("/api/speed")
async def set_speed(new: Speed):
    """Fast forward for simulated drives. A real GPS cannot drive faster."""
    change_speed(new.speed)
    database.save_event(ADMIN, "Speed changed", f"{new.speed}x")
    return {"message": "Speed changed", "speed": new.speed}


@app.post("/api/scenario")
async def start_scenario(new: Scenario):
    """Start one of the 5 demo scenarios with test ambulances."""
    if active_trips or scenarios.running():
        raise HTTPException(status_code=409, detail="An ambulance is still driving")
    scenarios.start(new.number)
    database.save_event(ADMIN, "Scenario started", new.number)
    return {"message": "Scenario started", "number": new.number}


@app.post("/api/scenario/stop")
async def stop_scenario():
    """Stop the test ambulances. A real driver is not stopped."""
    scenarios.stop()
    for emergency_id, trip in list(active_trips.items()):
        if trip["driver"] == TEST_DRIVER:
            database.save_event(emergency_id, "Trip stopped", "by the admin")
            end_trip(emergency_id)
    return {"message": "Scenario stopped"}


@app.post("/api/manual")
async def set_manual(order: Manual):
    """Manual control. It ends by itself after 2 minutes."""
    if order.junction not in places:
        raise HTTPException(status_code=404, detail=f"No junction {order.junction}")
    if order.action == "green" and order.side not in places[order.junction]["roads"]:
        raise HTTPException(status_code=422, detail="This junction has no such road")

    if order.action == "automatic":
        manual.pop(order.junction, None)
        decisions.pop(order.junction, None)
    else:
        manual[order.junction] = {
            "action": order.action, "side": order.side,
            "until": clock.now() + MANUAL_SECONDS,
        }
    details = f"{order.junction} {order.action} {order.side or ''}".strip()
    database.save_event(ADMIN, "Manual control", details)
    if holders.get(order.junction) == ADMIN:
        mqtt_link.release(ADMIN, order.junction)  # a new order replaces the old one
        del holders[order.junction]
    update_junctions()
    return {"message": "Manual control", "junction": order.junction, "action": order.action}


def map_junctions_of(trip, ahead):
    """All junctions of the trip in driving order. Cleared ones are "passed"."""
    status_now = {junction["junction"]: junction for junction in ahead}
    passed = {"distance": 0, "eta": 0, "status": "passed"}
    result = []
    for junction in trip["junctions"]:
        name = junction["junction"]
        now = status_now.get(name, {"junction": name, "from": junction["from"], **passed})
        result.append({**now, "line": junction["distance"]})  # line = metres on the route
    return result


def all_junctions():
    """Every junction of the active trips, with the lights and traffic of all its roads."""
    names = {j["junction"] for trip in active_trips.values() for j in trip["junctions"]}
    fresh = mqtt_link.fresh_lights()
    result = {}
    for name in sorted(names, key=lambda n: int(n[1:])):
        place = places[name]
        message = mqtt_link.lights.get(name, {}) if name in fresh else {}
        result[name] = {
            "lat": place["lat"], "lon": place["lon"], "kind": place["kind"],
            "stage": message.get("stage"),
            "seconds": message.get("seconds"),
            "manual": manual[name]["action"] if name in manual else None,
            "decision": decisions.get(name),
            "roads": {
                side: {
                    **light,  # degrees, lat, lon, and real = a signal pole on the map
                    "light": fresh.get(name, {}).get(side),
                    "vehicles": traffic.vehicles(name, side),
                    "traffic": traffic.level(name, side),
                    "live": (name, side) in traffic.live,
                }
                for side, light in place["roads"].items()
            },
        }
    return result


# The admin page asks for this every 2 seconds
@app.get("/api/admin")
async def get_admin():
    trips = []
    for emergency_id, trip in active_trips.items():
        details = trip_details(emergency_id, trip)
        progress = progress_now(trip)
        lat, lon, heading = route.position_at(trip["points"], progress)
        driven = progress - progress_of(trip)  # since the last GPS message
        for junction in details["junctions"]:
            if driven > 0 and junction["distance"] > 0:
                share = min(1, driven / junction["distance"])
                junction["eta"] = max(0, round(junction["eta"] - driven / trip["last_speed"]))
                junction["distance"] = round(junction["distance"] * (1 - share))
        details["driver"] = trip["driver"]
        details["lat"], details["lon"] = lat, lon  # the place on the route now
        details["speed"] = 0 if trip["gps_lost"] else round(trip["last_speed"], 1)
        details["destination"] = trip["destination"]
        details["heading"] = heading
        details["progress"] = round(progress)
        details["total"] = round(trip["total"])
        details["route_version"] = trip["route_version"]
        details["map_status"] = trip["map_status"]
        details["junctions"] = map_junctions_of(trip, details["junctions"])
        trips.append(details)

    return {
        "broker_connected": mqtt_link.client.is_connected(),
        "fail_safe": fail_safe["reason"],
        "traffic": traffic.setting["level"],
        "scenario": scenarios.running(),
        "speed_up": clock.state["speed"],
        "trips": trips,
        "junctions": all_junctions(),
        "holders": holders,
        "events": database.latest_events(),
    }
