# clock.py - the time of the project. Fast forward makes it run 2 or 4 times faster
import time

state = {"speed": 1, "real": time.time(), "shown": time.time()}


def now():
    """Seconds, like time.time(), but faster during fast forward."""
    return state["shown"] + (time.time() - state["real"]) * state["speed"]


def set_speed(speed):
    """Continue from the time of this moment with a new speed."""
    state.update(shown=now(), real=time.time(), speed=speed)


def real_seconds(seconds):
    """How long to really wait for this many seconds of the project."""
    return seconds / state["speed"]
