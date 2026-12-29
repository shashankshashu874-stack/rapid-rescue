# run_broker.py - the MQTT broker. Scenario 5 can stop it for 15 seconds
import asyncio
import os
import subprocess
import sys
import time
from pathlib import Path

# The backend creates this file when the connection must be cut (scenarios.py)
CUT_FILE = Path(__file__).parent / "cut_connection.txt"
CUT_SECONDS = 15
CUT = 15  # the exit code that means "stopped by scenario 5"

config = {
    "listeners": {
        "default": {"type": "tcp", "bind": "127.0.0.1:1883"}
    },
    "plugins": {
        "amqtt.plugins.authentication.AnonymousAuthPlugin": {
            "allow_anonymous": True
        }
    },
}


async def broker():
    """The real broker. It stops at once when the cut file appears."""
    from amqtt.broker import Broker

    await Broker(config).start()
    print("Broker running on 127.0.0.1:1883 (Ctrl+C to stop)", flush=True)
    while not CUT_FILE.exists():
        await asyncio.sleep(0.3)
    os._exit(CUT)  # like a crash: every connection breaks


def keep_broker():
    """Run the broker as its own program, and start it again after a cut."""
    while True:
        CUT_FILE.unlink(missing_ok=True)  # an old file must not stop a new broker
        code = subprocess.call([sys.executable, __file__, "broker"])
        if code != CUT:
            sys.exit(code)
        print(f"CONNECTION CUT. The broker starts again in {CUT_SECONDS} seconds", flush=True)
        time.sleep(CUT_SECONDS)


if __name__ == "__main__":
    try:
        if sys.argv[1:] == ["broker"]:
            asyncio.run(broker())
        else:
            keep_broker()
    except KeyboardInterrupt:
        print("Broker stopped")
