# live_traffic.py - reads the live road speed from TomTom (needs a free key)
import json
import urllib.request

from config import TOMTOM_KEY_FILE


def read_key():
    """Read the key from tomtom_key.txt. Return "" if there is none."""
    return TOMTOM_KEY_FILE.read_text().strip() if TOMTOM_KEY_FILE.exists() else ""


def road_speed(lat, lon):
    """Return (speed now, speed on an empty road) in km/h, or None if unknown."""
    key = read_key()
    if not key:
        return None
    address = (
        "https://api.tomtom.com/traffic/services/4/flowSegmentData/absolute/18/json"
        f"?key={key}&point={lat:.6f},{lon:.6f}"
    )
    try:
        with urllib.request.urlopen(address, timeout=10) as reply:
            road = json.loads(reply.read())["flowSegmentData"]
        if road["freeFlowSpeed"] <= 0:
            return None
        return road["currentSpeed"], road["freeFlowSpeed"]
    except (OSError, ValueError, KeyError) as error:
        # Never print the address: it contains the key
        print("No live traffic here:", type(error).__name__)
        return None
