# traffic.py - how many vehicles wait on each road of a junction
# With a TomTom key the start value comes from the live road speed (live_traffic.py).
# Without it the vehicles are simulated.
import random

from config import (
    CHANGE_SECONDS,
    CLEAR_ROAD_SPEED_KMH,
    CYCLE_SECONDS,
    EMPTY_SPEED_KMH,
    FULL_SPEED_KMH,
    FULL_VEHICLES,
    GPS_SECONDS,
    GREEN_SECONDS,
    MAX_COMMAND_METRES,
    MAX_VEHICLES,
    MIN_COMMAND_METRES,
    MIN_GREEN,
    SECONDS_PER_VEHICLE,
    START_SECONDS,
    TRAFFIC,
)

# The level chosen on the admin page
setting = {"level": "medium"}

# Vehicles waiting on each road, for example {("J1", "north"): 15}
waiting = {}

# Live road speed, for example {("J1", "north"): {"now": 18, "empty": 40}}
live = {}

clock = {"seconds": 0}


def vehicles(junction, side):
    """Vehicles waiting now. A new road starts with some vehicles."""
    place = (junction, side)
    if place not in waiting:
        low, high = TRAFFIC[setting["level"]]["start_vehicles"]
        waiting[place] = random.randint(low, high)
    return round(waiting[place])


def set_live(junction, side, speed_now, speed_empty):
    """Estimate the vehicles from the live speed: slower road = more vehicles."""
    part = 1 - min(1, speed_now / speed_empty)  # 0 = empty road, 1 = nothing moves
    live[(junction, side)] = {"now": speed_now, "empty": speed_empty}
    waiting[(junction, side)] = part * FULL_VEHICLES


def level(junction, side):
    """Turn the number of vehicles into low, medium or heavy."""
    count = vehicles(junction, side)
    if count < 8:
        return "low"
    if count < 20:
        return "medium"
    return "heavy"


def speed_kmh(junction, side):
    """Live speed if we have it. If not: more vehicles = lower speed."""
    if (junction, side) in live:
        return max(5, live[(junction, side)]["now"])
    part = min(1, vehicles(junction, side) / FULL_VEHICLES)  # 0 = empty, 1 = full
    return EMPTY_SPEED_KMH - part * (EMPTY_SPEED_KMH - FULL_SPEED_KMH)


def clear_seconds(junction, side):
    """Seconds of green needed until every waiting vehicle has left.

    New vehicles keep arriving during the green, so the queue gets shorter by
    (leaving - arriving) every second.
    """
    arriving = TRAFFIC[setting["level"]]["vehicles_per_minute"] / 60
    leaving = 1 / SECONDS_PER_VEHICLE
    return vehicles(junction, side) / (leaving - arriving)


def command_metres(junction, side, ambulance_kmh=0):
    """Give the green when the ambulance is this far away.

    distance = speed x time, where time = changing the signal + clearing the queue.
    When the queue leaves, the ambulance drives faster than the traffic did.
    """
    # MIN_GREEN: another road may have just turned green and must finish first.
    # GPS_SECONDS: the ambulance drives on until its next position comes.
    seconds = CHANGE_SECONDS + MIN_GREEN + GPS_SECONDS + START_SECONDS
    seconds += clear_seconds(junction, side)
    speed = max(speed_kmh(junction, side), ambulance_kmh, CLEAR_ROAD_SPEED_KMH)
    metres = speed / 3.6 * seconds
    return round(max(MIN_COMMAND_METRES, min(MAX_COMMAND_METRES, metres)))


def set_level(new_level):
    """The admin changed the traffic, so every road starts again."""
    setting["level"] = new_level
    waiting.clear()
    live.clear()


def one_second(lights, behind=()):
    """Vehicles arrive, and leave on green. lights = {"J1": {"north": "green", ...}}

    behind = roads with an ambulance close to the queue: new cars stay behind it.
    """
    clock["seconds"] += 1
    arriving = TRAFFIC[setting["level"]]["vehicles_per_minute"] / 60
    for (junction, side), count in list(waiting.items()):
        if junction in lights:
            green = lights[junction].get(side) == "green"
        else:  # no message from the junction, so use a normal cycle
            shift = 0 if side in ("north", "south") else CYCLE_SECONDS / 2
            green = (clock["seconds"] + shift) % CYCLE_SECONDS < GREEN_SECONDS
        leaving = 1 / SECONDS_PER_VEHICLE if green else 0
        coming = 0 if (junction, side) in behind else arriving
        waiting[(junction, side)] = max(0, min(MAX_VEHICLES, count + coming - leaving))
