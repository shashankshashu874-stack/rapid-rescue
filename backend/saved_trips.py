# saved_trips.py - saves the active trips, so a restart does not lose them
import json

from config import TRIPS_FILE


def save(trips, known, places):
    """Write the trips and the junction names to a file."""
    clean = {
        emergency_id: {key: value for key, value in trip.items() if key != "tasks"}
        for emergency_id, trip in trips.items()
    }
    TRIPS_FILE.write_text(json.dumps({"trips": clean, "known": known, "places": places}))


def load():
    """Return (trips, junction names, junction places) from the last run."""
    try:
        data = json.loads(TRIPS_FILE.read_text())
        return data["trips"], data["known"], data["places"]
    except (OSError, ValueError, KeyError):
        return {}, {}, {}
