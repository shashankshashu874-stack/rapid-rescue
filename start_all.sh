#!/bin/bash
# For Linux and Mac. Windows uses START_ALL.bat
# The first start installs everything. Press Ctrl + C to stop the whole project.
cd "$(dirname "$0")" || exit 1

if [ ! -f setup_done_sh.txt ]; then
  python3 -m venv backend/venv &&
    backend/venv/bin/python -m pip install -r backend/requirements.txt &&
    python3 -m venv backend/mqtt_venv &&
    backend/mqtt_venv/bin/python -m pip install "amqtt>=0.11.2" &&
    (cd admin && npm install) &&
    (cd driver && npm install) &&
    echo done > setup_done_sh.txt || { echo "SETUP FAILED"; exit 1; }
fi

trap 'kill 0' EXIT # stop all programs together

# Start a program again if it stops
keep_running() {
  while true; do
    "$@"
    echo "The program stopped. It starts again in 15 seconds..."
    sleep 15
  done
}

cd backend
keep_running mqtt_venv/bin/python run_broker.py &
sleep 4
keep_running venv/bin/python fake_junctions.py &
sleep 2
keep_running venv/bin/python -m uvicorn main:app &
cd ..
(cd admin && npm run dev) &
(cd driver && npm run dev) &
echo "Admin page: http://localhost:3001   Driver page: http://localhost:3000"
wait
