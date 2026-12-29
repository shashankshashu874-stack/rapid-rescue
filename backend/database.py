# database.py - saves every event in a SQLite file
import sqlite3
from contextlib import closing
from datetime import datetime

from config import DATABASE_FILE


def create_table():
    """Create the events table if it does not exist yet."""
    with closing(sqlite3.connect(DATABASE_FILE)) as db:
        db.execute(
            "CREATE TABLE IF NOT EXISTS events "
            "(time TEXT, emergency_id TEXT, event TEXT, details TEXT)"
        )
        db.commit()


def save_event(emergency_id, event, details=""):
    """Save one event with the current time."""
    time_now = datetime.now().isoformat(timespec="seconds")
    with closing(sqlite3.connect(DATABASE_FILE)) as db:
        db.execute(
            "INSERT INTO events VALUES (?, ?, ?, ?)",
            (time_now, emergency_id, event, details),
        )
        db.commit()


def next_emergency_id():
    """Count the old SOS events and return the next ID, such as E001."""
    with closing(sqlite3.connect(DATABASE_FILE)) as db:
        row = db.execute(
            "SELECT COUNT(*) FROM events WHERE event = 'SOS received'"
        ).fetchone()
    return f"E{row[0] + 1:03d}"


def latest_events(limit=20):
    """Return the newest events first. GPS updates are left out: there are too many."""
    with closing(sqlite3.connect(DATABASE_FILE)) as db:
        rows = db.execute(
            "SELECT time, emergency_id, event, details FROM events "
            "WHERE event != 'Location updated' ORDER BY rowid DESC LIMIT ?",
            (limit,),
        ).fetchall()
    return [
        {"time": row[0], "id": row[1], "event": row[2], "details": row[3]}
        for row in rows
    ]