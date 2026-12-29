# scenarios.py - starts the test ambulances of test_drive.py from the admin page
import subprocess
import sys
from pathlib import Path

FOLDER = Path(__file__).parent

# run_broker.py stops the broker for 15 seconds when it sees this file
CUT_FILE = FOLDER / "cut_connection.txt"

# The scenario that was started last: its number, its running program,
# and cut = the connection was already cut (scenario 5)
last = {"number": None, "program": None, "cut": False}


def running():
    """The number of the scenario that runs now, or None."""
    program = last["program"]
    if program is None or program.poll() is not None:  # poll() is None while it runs
        return None
    return last["number"]


def start(number):
    """Run "python test_drive.py 1" in the background. Its text is in this window."""
    last["number"] = number
    last["cut"] = False
    last["program"] = subprocess.Popen(
        [sys.executable, "-u", "test_drive.py", number], cwd=FOLDER
    )


def must_cut():
    """True if scenario 5 runs and the connection was not cut yet."""
    return running() == "5" and not last["cut"]


def cut_connection():
    """Stop the broker. It starts again by itself after 15 seconds."""
    last["cut"] = True
    CUT_FILE.write_text("cut")


def stop():
    if running():
        last["program"].terminate()
