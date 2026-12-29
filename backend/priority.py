# priority.py - decides which ambulance gets a junction, and says why
from itertools import permutations

from config import (
    CHANGE_SECONDS,
    SAME_GREEN_SECONDS,
    SAME_TIME_SECONDS,
    TOO_CLOSE_SECONDS,
)

RISK_RANK = {"critical": 1, "high": 2, "moderate": 3}  # 1 = most urgent
ALONE = "only this ambulance is coming"


def total_wait(order, requests):
    """Seconds that all ambulances together wait if they pass in this order."""
    free = 0  # when the junction is free for the next one
    wait = 0
    last_side = None
    for emergency_id in order:
        request = requests[emergency_id]
        ready = request["eta"]
        if request["from"] != last_side:
            # The signal must change and the cars in front must leave first
            ready = max(ready, free + CHANGE_SECONDS + request.get("clear_seconds", 0))
        wait += ready - request["eta"]
        free = max(free, ready)
        last_side = request["from"]
    return wait


def best_order(requests):
    """Try every order (at most 4 ambulances) and return the one with the least waiting."""
    # Oldest SOS first, so it wins when two orders are equal
    oldest = sorted(requests, key=lambda i: requests[i].get("start_time", 0))
    if len(oldest) > 4:
        oldest = sorted(requests, key=lambda i: requests[i]["eta"])[:4]
        oldest.sort(key=lambda i: requests[i].get("start_time", 0))
    best = tuple(oldest)
    for order in permutations(oldest):
        if total_wait(order, requests) < total_wait(best, requests) - SAME_TIME_SECONDS:
            best = order
    return best


def choose(requests, holder, last_side=None):
    """Return (emergency ID that should have the junction or None, the reason).

    requests:  ambulances close to it, {"E001": {"risk": "high", "eta": 20, ...}}
    holder:    the emergency ID that has it now, or None
    last_side: the road that had the last turn
    """
    if not requests:
        return None, "no ambulance"

    top = min(RISK_RANK[request["risk"]] for request in requests.values())
    urgent = {i: r for i, r in requests.items() if RISK_RANK[r["risk"]] == top}

    if holder in requests:
        if holder in urgent:
            return holder, "it has the green and passes first"
        if requests[holder]["eta"] <= TOO_CLOSE_SECONDS:
            return holder, "it is too close to stop"

    risk = next(iter(urgent.values()))["risk"]
    if len(urgent) == 1:
        winner = next(iter(urgent))
        if len(requests) == 1:
            return winner, ALONE
        return winner, f"its risk is higher ({risk})"

    # Right behind the last ambulance on the same road: use the same green
    behind = [i for i, r in urgent.items()
              if r["from"] == last_side and r["eta"] <= SAME_GREEN_SECONDS]
    if behind:
        return min(behind, key=lambda i: urgent[i]["eta"]), "same road, uses the same green"

    # Same risk on different roads: the other roads get a turn now
    others = {i: r for i, r in urgent.items() if r["from"] != last_side}
    if last_side and others and len(others) < len(urgent):
        return best_order(others)[0], "same risk, now it is the turn of this road"

    order = best_order(urgent)
    oldest = min(urgent, key=lambda i: urgent[i].get("start_time", 0))
    if order[0] == oldest:
        return order[0], "same risk, its SOS came first"
    return order[0], "same risk, this order has the least waiting"
