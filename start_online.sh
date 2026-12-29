#!/bin/bash
# Starts the project on the internet server. The Dockerfile uses this file.
cd "$(dirname "$0")/backend" || exit 1

# Map data of the 5 demo scenarios, so they also work if the map server is busy
mkdir -p ~/rapid_data
for file in demo_data/*.json; do
  [ -f ~/rapid_data/"$(basename "$file")" ] || cp "$file" ~/rapid_data/
done

# Start a program again if it stops
keep_running() {
  while true; do
    "$@"
    echo "The program stopped. It starts again in 5 seconds..."
    sleep 5
  done
}

export PYTHONUNBUFFERED=1
keep_running mqtt_venv/bin/python run_broker.py &
sleep 8
keep_running venv/bin/python fake_junctions.py &

# The server chooses the port. The backend also shows the two web pages
export PORT="${PORT:-8000}"
exec venv/bin/python -m uvicorn online:app --host 0.0.0.0 --port "$PORT" --no-access-log
