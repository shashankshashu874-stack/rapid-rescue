# test_priority.py - checks the priority rules. It needs no server and no broker.
from priority import choose


def car(risk, side, eta, clear=0, sos=0):
    return {"risk": risk, "from": side, "eta": eta, "clear_seconds": clear, "start_time": sos}


def check(name, answer, expected):
    print("PASS" if answer[0] == expected else "FAIL", "-", name, answer)


high = car("high", "north", 20, 5, 1)
critical = car("critical", "east", 40, 25, 2)
check("Test 1: higher risk goes first", choose({"A": high, "B": critical}, None), "B")
check("Test 2: it also takes the green", choose({"A": high, "B": critical}, "A"), "B")

close = car("high", "north", 4, 0, 1)
check("Test 3: too close to stop", choose({"A": close, "B": critical}, "A"), "A")

few = car("critical", "north", 30, 8, 1)
many = car("critical", "east", 30, 25, 2)
check("Test 4: same time, least waiting", choose({"A": few, "B": many}, None), "B")

first = car("critical", "north", 30, 10, 1)
second = car("critical", "east", 30, 10, 2)
check("Test 5: all equal, first SOS", choose({"B": second, "A": first}, None), "A")
check("Test 6: equal risk keeps the green", choose({"A": first, "B": second}, "B"), "B")

far = car("critical", "north", 40, 10, 1)
check("Test 7: the other road gets a turn", choose({"A": far, "B": second}, None, "north"), "B")
behind = car("critical", "north", 6, 0, 3)
check("Test 8: right behind, same green", choose({"A": behind, "B": second}, None, "north"), "A")
