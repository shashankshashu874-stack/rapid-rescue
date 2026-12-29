# signal_lights.py - the lights of one junction, for every road
# Rule: green -> yellow (others brake) -> all red (junction empties) -> next green
from config import ALL_RED_SECONDS, EXTEND_SECONDS, GREEN_SECONDS, MIN_GREEN, YELLOW_SECONDS

SIDES = ["north", "east", "south", "west"]


def new_signal(sides):
    """A junction in its normal cycle. Opposite roads are green together."""
    pairs = [("north", "south"), ("east", "west")]
    phases = [[side for side in pair if side in sides] for pair in pairs]
    phases = [phase for phase in phases if phase]
    return {
        "sides": list(sides),
        "phases": phases,
        "green": list(phases[0]),
        "closing": [],  # sides that are yellow now
        "stage": "green",  # green, yellow or all red
        "left": GREEN_SECONDS,  # seconds until the next stage
        "age": 0,  # seconds this green has been on
        "extended": 0,
        "corridor": False,  # True while the green is held for an ambulance
        "red_for": {side: 0 for side in sides},  # how long each road waits
    }


def start_yellow(signal, closing):
    signal.update(closing=closing, stage="yellow", left=YELLOW_SECONDS)


def longest_waiting(signal):
    """The roads that waited longest get the next normal green."""
    return max(signal["phases"], key=lambda sides: max(signal["red_for"][s] for s in sides))


def one_second(signal, side=None, force=True):
    """Move the lights by one second.

    side:  the road of the ambulance, or None for the normal cycle
    force: True = hold this road green. False = only adjust the timing (moderate risk)
    """
    for name in signal["sides"]:
        signal["red_for"][name] = 0 if name in signal["green"] else signal["red_for"][name] + 1

    if signal["stage"] == "yellow":
        signal["left"] -= 1
        if signal["left"] <= 0:
            signal["green"] = [s for s in signal["green"] if s not in signal["closing"]]
            signal.update(closing=[], stage="all red", left=ALL_RED_SECONDS)
        return

    if signal["stage"] == "all red":
        signal["left"] -= 1
        if signal["left"] <= 0:
            forced = side is not None and force
            green = [side] if forced else list(longest_waiting(signal))
            signal.update(green=green, stage="green", left=GREEN_SECONDS, age=0,
                          extended=0, corridor=forced)
        return

    signal["age"] += 1
    if side is not None and force:
        if signal["green"] == [side]:
            signal["corridor"] = True  # already right, so just hold it
        elif signal["age"] >= MIN_GREEN:
            start_yellow(signal, [s for s in signal["green"] if s != side])
        return

    if signal["corridor"]:  # the ambulance has passed
        signal.update(corridor=False, left=0)
    signal["left"] -= 1
    if side is not None:
        can_extend = signal["extended"] < EXTEND_SECONDS
        if side in signal["green"] and signal["left"] <= 0 and can_extend:
            signal["extended"] += 1  # green a little longer
            signal["left"] = 1
        elif side not in signal["green"] and signal["age"] >= MIN_GREEN:
            signal["left"] = 0  # the other road ends early
    if signal["left"] <= 0:
        if len(signal["phases"]) == 1 and signal["green"] == signal["phases"][0]:
            signal["left"] = GREEN_SECONDS
        else:
            start_yellow(signal, list(signal["green"]))


def colours(signal):
    """The colour of every road, for example {"north": "green", "east": "red"}."""
    result = {}
    for side in signal["sides"]:
        if side in signal["closing"]:
            result[side] = "yellow"
        else:
            result[side] = "green" if side in signal["green"] else "red"
    return result
