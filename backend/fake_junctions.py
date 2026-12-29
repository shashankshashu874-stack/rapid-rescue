# fake_junctions.py - simulates the traffic signals of all junctions
import json
import threading
import time

import paho.mqtt.client as mqtt

import clock
import signal_lights
from config import (
    ALIVE_TOPIC,
    ALONE_EXTRA_SECONDS,
    ALONE_MAX_SECONDS,
    ALONE_PLAN_SECONDS,
    ARRIVAL_TOPIC,
    CHANGE_SECONDS,
    COMMAND_TOPIC,
    HEARTBEAT_SECONDS,
    HEARTBEAT_TIMEOUT,
    HEARTBEAT_TOPIC,
    LIGHTS_TOPIC,
    MQTT_HOST,
    MQTT_PORT,
    STATUS_TOPIC,
)
from priority import RISK_RANK

# The reply for each action. Any other action is rejected.
REPLIES = {"green": "accepted", "adjust": "accepted", "release": "released"}

# The lights of each junction, for example {"J1": {...}}
lights = {}

# Junctions under command, for example {"J1": {"id": "E001", "side": "north", ...}}
active = {}

# Newest arrival of each ambulance, for example {"J1": {"E001": {...}}}
plans = {}

# What we know about the backend. lost = when we started to work alone, or None
backend = {"last_seen": time.time(), "lost": None}

# MQTT messages come in another thread, so only one thread may change the data
lock = threading.Lock()


def get_lights(junction, sides=None):
    """The lights of this junction. A new junction starts its normal cycle."""
    old = lights.get(junction)
    if old is None or (sides and set(sides) != set(old["sides"])):
        lights[junction] = signal_lights.new_signal(sides or signal_lights.SIDES)
    return lights[junction]


def send_status(junction, emergency_id, status):
    reply = {"id": emergency_id, "junction": junction, "status": status}
    client.publish(STATUS_TOPIC.format(junction), json.dumps(reply), qos=1)


def on_connect(client, userdata, flags, reason_code, properties):
    print("Fake junctions connected:", reason_code)
    client.subscribe(COMMAND_TOPIC.format("+"), qos=1)  # + means any junction
    client.subscribe(ARRIVAL_TOPIC.format("+"))
    client.subscribe(HEARTBEAT_TOPIC)


def on_message(client, userdata, msg):
    # Ignore a message that is not proper JSON with the fields we need
    try:
        data = json.loads(msg.payload)
        with lock:
            backend["last_seen"] = time.time()  # every message proves it is alive
            if msg.topic == HEARTBEAT_TOPIC:
                if data.get("speed", 1) != clock.state["speed"]:
                    clock.set_speed(data["speed"])  # fast forward of the admin page
                return
            junction = msg.topic.split("/")[2]  # rr/junction/J1/command -> J1
            if msg.topic.endswith("/arrival"):
                save_arrival(junction, data)
            else:
                do_command(junction, data)
    except (ValueError, KeyError, TypeError):
        print("Bad message ignored on", msg.topic)


def save_arrival(junction, data):
    """Remember when the ambulance comes. This is used if the connection breaks."""
    get_lights(junction, data["sides"])
    plans.setdefault(junction, {})[data["id"]] = {
        "side": data["from"],
        "risk": data["risk"],
        "clear": data["clear_seconds"],
        "arrives": clock.now() + data["eta"],
        "heard": clock.now(),
    }
    if active.get(junction, {}).get("id") == data["id"]:
        print(junction, "arrival in", data["eta"], "s,", data["vehicles"], "vehicles to clear")


def do_command(junction, data):
    """Do what the backend says, and reply."""
    emergency_id = data["id"]
    status = REPLIES.get(data["action"], "rejected")
    if status == "accepted":
        get_lights(junction)
        active[junction] = {
            "id": emergency_id, "side": data["from"],
            "action": data["action"], "deadline": None,
        }
    elif status == "released":
        plans.get(junction, {}).pop(emergency_id, None)
        if active.get(junction, {}).get("id") == emergency_id:
            del active[junction]
    print(junction, "received", data, "->", status)
    send_status(junction, emergency_id, status)


def hold_until(plan, now):
    """How long a junction may keep the green without the backend."""
    if plan is None:
        return now  # no arrival time is known, so go back to normal
    return min(plan["arrives"] + ALONE_EXTRA_SECONDS, now + ALONE_MAX_SECONDS)


def start_alone(now):
    """The connection broke. Keep the greens until the ambulances have passed."""
    backend["lost"] = now
    print("NO HEARTBEAT. The junctions work by themselves now")
    for junction, job in active.items():
        plan = plans.get(junction, {}).get(job["id"])
        job["deadline"] = hold_until(plan, now)
        print(junction, "keeps its green for", round(job["deadline"] - now), "s")


def work_alone(now):
    """Give the green to an ambulance that was coming when the connection broke."""
    for junction, ambulances in plans.items():
        if junction in active:
            continue
        coming = [
            (RISK_RANK[plan["risk"]], plan["arrives"], emergency_id)
            for emergency_id, plan in ambulances.items()
            if backend["lost"] - plan["heard"] < 15
            and plan["arrives"] - backend["lost"] <= ALONE_PLAN_SECONDS
            and now < plan["arrives"] + ALONE_EXTRA_SECONDS
        ]
        if not coming:
            continue
        rank, arrives, emergency_id = min(coming)
        plan = ambulances[emergency_id]
        if now >= arrives - plan["clear"] - CHANGE_SECONDS:
            action = "adjust" if plan["risk"] == "moderate" else "green"
            active[junction] = {
                "id": emergency_id, "side": plan["side"],
                "action": action, "deadline": hold_until(plan, now),
            }
            print(junction, "turns green by itself for", emergency_id)


def end_old_greens(now):
    """A green that was held alone ends when the ambulance should have passed."""
    for junction, job in list(active.items()):
        if job["deadline"] is not None and now >= job["deadline"]:
            del active[junction]
            plans.get(junction, {}).pop(job["id"], None)
            print(junction, "back to normal")
            send_status(junction, job["id"], "timeout")


def every_second():
    now = clock.now()
    alone = time.time() - backend["last_seen"] > HEARTBEAT_TIMEOUT
    if alone and backend["lost"] is None:
        start_alone(now)
    if not alone and backend["lost"] is not None:
        backend["lost"] = None
        print("The heartbeat is back")
    if alone:
        work_alone(now)
    end_old_greens(now)

    for junction, signal in lights.items():
        job = active.get(junction)
        if job:
            signal_lights.one_second(signal, job["side"], job["action"] == "green")
        else:
            signal_lights.one_second(signal)
        message = {
            "lights": signal_lights.colours(signal),
            "stage": signal["stage"],
            "seconds": None if signal["corridor"] else max(0, signal["left"]),
            "waited": signal["red_for"],
        }
        client.publish(LIGHTS_TOPIC.format(junction), json.dumps(message))


client = mqtt.Client(mqtt.CallbackAPIVersion.VERSION2)
client.on_connect = on_connect
client.on_message = on_message
client.reconnect_delay_set(min_delay=1, max_delay=2)  # come back quickly
client.connect(MQTT_HOST, MQTT_PORT)
client.loop_start()  # receive messages in the background

seconds = 0
try:
    while True:
        time.sleep(clock.real_seconds(1))
        with lock:
            every_second()
        if seconds % HEARTBEAT_SECONDS == 0:
            client.publish(ALIVE_TOPIC, "alive")
        seconds += 1
except KeyboardInterrupt:
    print("Fake junctions stopped")
