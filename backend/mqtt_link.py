# mqtt_link.py - connects the backend to the junctions using MQTT
import json
import threading
import time

import paho.mqtt.client as mqtt

import clock
import database
from config import (
    ALIVE_TOPIC,
    ARRIVAL_TOPIC,
    COMMAND_TOPIC,
    HEARTBEAT_SECONDS,
    HEARTBEAT_TOPIC,
    LIGHTS_TOPIC,
    JUNCTION_TIMEOUT,
    MQTT_HOST,
    MQTT_PORT,
    RELEASE_RETRY_SECONDS,
    STATUS_TOPIC,
)

# Releases not confirmed yet, for example {("E001", "J1")}
pending_releases = set()

# Junctions that lost the heartbeat and went back to normal by themselves
timed_out = set()

# Latest reply of each junction, for example {("E001", "J1"): "accepted"}
replies = {}

# Newest lights of each junction: {"J1": {"lights": {...}, "seconds": 5, "time": ...}}
lights = {}

# When the junctions last said that they are alive
last_alive = {"time": 0}

# When this backend started. A new value tells the junctions it was restarted
STARTED = time.time()


def on_connect(client, userdata, flags, reason_code, properties):
    print("MQTT connected:", reason_code)
    client.subscribe(STATUS_TOPIC.format("+"), qos=1)
    client.subscribe(ALIVE_TOPIC)
    client.subscribe(LIGHTS_TOPIC.format("+"))
    send_heartbeat()  # the junctions must hear this before any command
    # After a broken connection the junctions may be back to normal,
    # so forget who had them. The next GPS update sends the commands again
    timed_out.update(replies)


def on_message(client, userdata, msg):
    """Save each junction reply and remember what it means."""
    if msg.topic == ALIVE_TOPIC:
        if not junctions_alive():
            # They were off, so they do not know the old commands any more
            timed_out.update(replies)
        last_alive["time"] = time.time()
        return
    try:
        reply = json.loads(msg.payload)
        if msg.topic.endswith("/lights"):
            reply["time"] = time.time()
            lights[msg.topic.split("/")[2]] = reply
            return
        emergency_id = str(reply["id"])
        junction = str(reply["junction"])
        status = reply["status"]
    except (ValueError, KeyError, TypeError):
        print("Bad junction reply ignored")
        return

    if status == "released":
        pending_releases.discard((emergency_id, junction))
    else:
        replies[(emergency_id, junction)] = status
    if status == "timeout":
        timed_out.add((emergency_id, junction))
    database.save_event(emergency_id, "Junction reply", f"{junction} {status}")


def junctions_alive():
    """True if the junctions sent a message in the last few seconds."""
    return time.time() - last_alive["time"] <= JUNCTION_TIMEOUT


def problem():
    """Return what is wrong with the connection, or None if all is well."""
    if not client.is_connected():
        return "MQTT broker is not connected"
    if not junctions_alive():
        return "Junctions are not answering"
    return None


client = mqtt.Client(mqtt.CallbackAPIVersion.VERSION2)
client.on_connect = on_connect
client.on_message = on_message
client.reconnect_delay_set(min_delay=1, max_delay=2)  # come back quickly


def start():
    """Connect in the background. It keeps trying if the broker is not running."""
    client.connect_async(MQTT_HOST, MQTT_PORT)
    client.loop_start()
    threading.Thread(target=retry_releases, daemon=True).start()
    threading.Thread(target=keep_heartbeat, daemon=True).start()


def send_command(junction, command):
    """Send one command. Return False if the broker is not connected."""
    details = f"{junction} {json.dumps(command)}"
    if not client.is_connected():
        database.save_event(command["id"], "Command not sent", details)
        return False
    if command["action"] != "release":
        # A new command cancels an old release that is still being repeated
        pending_releases.discard((command["id"], junction))
        replies[(command["id"], junction)] = "sent"  # no reply yet
    client.publish(COMMAND_TOPIC.format(junction), json.dumps(command), qos=1)
    database.save_event(command["id"], "Command sent", details)
    return True


def send_arrival(emergency_id, risk, junction, sides):
    """Tell one junction the newest arrival time. It needs this if the connection breaks."""
    if client.is_connected():
        message = {
            "id": emergency_id,
            "risk": risk,
            "from": junction["from"],
            "sides": sides,
            "eta": junction["eta"],
            "distance": junction["distance"],
            "traffic": junction["traffic"],
            "vehicles": junction["vehicles"],
            "clear_seconds": junction["clear_seconds"],
        }
        client.publish(
            ARRIVAL_TOPIC.format(junction["junction"]), json.dumps(message)
        )


def fresh_lights():
    """Lights that are not older than 5 seconds: {"J1": {"north": "green", ...}}."""
    now = time.time()
    return {n: m["lights"] for n, m in list(lights.items()) if now - m["time"] < 5}


def release(emergency_id, junction):
    """Send a release and remember it until the junction confirms."""
    pending_releases.add((emergency_id, junction))
    replies.pop((emergency_id, junction), None)
    send_command(junction, {"id": emergency_id, "action": "release"})


def retry_releases():
    """Keep sending unconfirmed releases, so no signal stays green."""
    while True:
        time.sleep(RELEASE_RETRY_SECONDS)
        for emergency_id, junction in list(pending_releases):
            send_command(junction, {"id": emergency_id, "action": "release"})


def send_heartbeat():
    client.publish(HEARTBEAT_TOPIC, json.dumps({"started": STARTED, "speed": clock.state["speed"]}))


def keep_heartbeat():
    """Tell the junctions again and again that the backend is alive."""
    while True:
        time.sleep(HEARTBEAT_SECONDS)
        if client.is_connected():
            send_heartbeat()
