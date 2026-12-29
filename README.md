# RAPID RESCUE

A green corridor for ambulances. The driver sends an SOS. The system finds the real traffic
signals on the route and turns them green before the ambulance arrives. The other roads get
yellow and then red. After the ambulance has passed, every signal goes back to normal.

The places of the roads and signals are real (OpenStreetMap). The signal lights and the cars
are **simulated**. The project does not control real traffic signals.

## 1. What you need

| Program | Version | Where |
|---|---|---|
| Windows | 10 or 11 | |
| Python | 3.13 or newer | https://www.python.org/downloads |
| Node.js | 22.12 or newer (LTS) | https://nodejs.org |
| Browser | Chrome or Edge | |
| Internet | needed for the setup, the map, the address search and new routes | |

**Important:** tick **"Add python.exe to PATH"** in the Python installer.

## 2. Install (only once on each computer)

1. Right-click the zip and choose **Extract All**. A short path is best, such as `C:\`.
   Do not run the project from inside the zip.
2. Install Python and Node.js. Restart the computer.
3. Open the `rapid_rescue` folder and double-click **`SETUP.bat`**.
4. Wait for **SETUP DONE**. This takes a few minutes.

## 3. Start

1. Double-click **`START_ALL.bat`**.
2. Five black windows open. **Keep them open:**

   | Window | Job |
   |---|---|
   | 1 BROKER | passes the MQTT messages |
   | 2 JUNCTIONS | simulates the traffic signals |
   | 3 BACKEND | the control unit: priority, routes, commands |
   | 4 ADMIN PAGE | serves the control room page |
   | 5 DRIVER PAGE | serves the driver page |

3. Two pages open in the browser:
   - **Admin page:** http://localhost:3001
   - **Driver page:** http://localhost:3000
4. On the admin page, **Backend** and **MQTT** at the top right must be green.
   If a page shows an error, wait 10 seconds and press F5.

**Stop:** close the five black windows.

## 4. Use it

### Driver sends an SOS
1. On the driver page, press **SOS**.
2. Type the driver name and the ambulance number. Choose the risk.
3. Type the starting place and **pick it from the list**. Do the same for the hospital.
4. Wait for the line **Road found**.
5. Press one of these buttons:
   - **SEND SOS & SIMULATE DRIVE**: the ambulance drives by itself (for a demo).
   - **CONFIRM & SEND SOS (LIVE GPS)**: uses the real position of this device.
6. Watch the admin page. Press **Complete Trip** at the end.

Quick demo: press **DEMO START** and choose *Manipal Hospital, Old Airport Road*. This route
has 5 real traffic signals.

### Admin page
| Part | What it does |
|---|---|
| Demo scenario | starts test ambulances. The driver page shows them too |
| Fast forward | 1x, 2x or 4x for simulated drives. Do not use it with live GPS |
| Traffic | low, medium or heavy traffic on all roads |
| Click a junction | all its roads, and manual control of its signal |
| Close trip | ends a trip by hand |
| Driver page | opens the driver page of this ambulance |

### The 5 scenarios
| No. | Name | What it shows |
|---|---|---|
| 1 | Green corridor | every signal is green when the ambulance passes |
| 2 | Heavy traffic | the green is given earlier, so the cars can leave first |
| 3 | Two ambulances | the more urgent patient goes first |
| 4 | Stable patient | a softer change of the signal timing (moderate risk) |
| 5 | Connection lost | the signals work by themselves without the backend |

**Scenario 5:** just press the button and watch. The connection is cut by itself when the first
signal accepts the green: the broker stops for 15 seconds. The admin page shows the fail-safe, and
then the connection comes back.

## 5. How it works

```
Driver page  --HTTP-->  Backend  --MQTT-->  Junction signals
                           |
Admin page   <--HTTP-------+
```

1. The driver page gets the road route from OSRM and sends it with the SOS.
2. The backend finds the traffic signals on this route with OpenStreetMap (Overpass).
3. The driver page sends the position every 3 seconds.
4. The backend calculates the arrival time and the waiting cars at each junction.
5. At 200 to 500 m before the junction it sends the green command by MQTT.
   More waiting cars means an earlier command.
6. The junction changes safely: 5 s yellow, 3 s all red, then green for the ambulance.
7. After the ambulance has passed, the junction is released.

**Priority with two ambulances:** first the risk (critical, high, moderate), then the order
with the least total waiting, then the oldest SOS.

**Fail-safe:** the backend sends a heartbeat every 2 seconds. If a junction hears nothing for
6 seconds, it works alone: it keeps the green until the ambulance should have passed (at most
2 minutes) and then uses its normal cycle. If the GPS is lost, the position is estimated for
60 seconds. Active trips are saved, so a restart of the backend does not lose them.

If a route has no traffic signal on the map, the main road junctions are used instead.

## 6. Folders

```
rapid_rescue
|-- SETUP.bat              install everything (once)
|-- START_ALL.bat          start everything
|-- start_all.sh           the same for Linux and Mac
|-- backend                Python, FastAPI
|   |-- main.py            control unit and API
|   |-- priority.py        which ambulance goes first
|   |-- map_junctions.py   finds the real signals on the route
|   |-- traffic.py         waiting cars and command distance
|   |-- mqtt_link.py       MQTT messages and heartbeat
|   |-- fake_junctions.py  simulated junctions
|   |-- signal_lights.py   the lights of one junction
|   |-- test_drive.py      test ambulances of the scenarios
|   |-- clock.py           fast forward
|   |-- config.py          all settings
|-- admin                  React page of the control room
|-- driver                 React page of the driver
```

Your data (events, trips, map answers) is saved in `C:\Users\<your name>\rapid_data`.

## 7. API

Open http://localhost:8000/docs while the project runs to see and try all addresses.

| Request | Job |
|---|---|
| `POST /api/sos` | start a trip |
| `POST /api/location` | send the position |
| `GET /api/status/{id}` | signals ahead of one trip |
| `POST /api/complete` | end a trip |
| `GET /api/route/{id}` | the road points of a trip |
| `GET /api/admin` | everything for the admin page |
| `POST /api/traffic` | `{"level": "heavy"}` |
| `POST /api/manual` | `{"junction": "J1", "action": "green", "side": "north"}` |
| `POST /api/scenario` | `{"number": "1"}` |
| `POST /api/scenario/stop` | stop the test ambulances |
| `POST /api/speed` | `{"speed": 4}` |

Example of an SOS:

```json
{
  "ambulance": "AMB-01", "driver": "Ravi", "risk": "critical", "stage": "to_hospital",
  "lat": 12.97, "lon": 77.64, "destination": [12.959, 77.649],
  "route": [[12.97, 77.64], [12.969, 77.641], [12.959, 77.649]]
}
```

### MQTT topics (port 1883)
| Topic | Direction |
|---|---|
| `rr/junction/J1/command` | backend to junction: green, adjust or release |
| `rr/junction/J1/arrival` | backend to junction: arrival time |
| `rr/junction/J1/status` | junction to backend: accepted, released, rejected or timeout |
| `rr/junction/J1/lights` | junction to backend: the lights, every second |
| `rr/heartbeat` | backend to all junctions |
| `rr/junctions/alive` | junctions to backend |

## 8. Use it in another project

The three parts are separate, so you can take only what you need.
- **Another page or app:** send the requests of part 7 to `http://<computer>:8000`.
  Send `/api/location` every 3 seconds.
- **Other signal hardware (such as an ESP32):** replace `fake_junctions.py`. Listen to
  `command`, `arrival` and `heartbeat`, and send `status`, `lights` and `alive`.
- **Another place:** nothing to change. Every new route is looked up on the map.
- **Settings:** yellow time, command distance, traffic and speeds are in `backend/config.py`.
- **Live traffic (optional):** put a free TomTom key in `backend/tomtom_key.txt`.
  Without it, the traffic is simulated. Never share this file.

## 9. Run it by hand (without the bat files)

Open five terminals in the `rapid_rescue` folder, after `SETUP.bat`:

```
cd backend   then   mqtt_venv\Scripts\python.exe run_broker.py
cd backend   then   venv\Scripts\python.exe fake_junctions.py
cd backend   then   venv\Scripts\python.exe -m uvicorn main:app
cd admin     then   npm run dev
cd driver    then   npm run dev
```

**Linux and Mac:** run `bash start_all.sh`. It installs everything the first time.
Press Ctrl + C to stop.

Test of the priority rules: `cd backend`, then `venv\Scripts\python.exe test_priority.py`

## 10. Problems

| Problem | What to do |
|---|---|
| "Python is missing" | Install Python again and tick "Add python.exe to PATH". Restart the computer |
| "Node.js is missing" | Install Node.js LTS. Restart the computer |
| SETUP FAILED | Check the internet. Run `SETUP.bat` again |
| Setup still fails | Delete `backend\venv`, `backend\mqtt_venv` and both `node_modules` folders. Run it again |
| Project was copied from another computer | Delete those folders and `setup_done.txt`, then run `SETUP.bat` |
| "npm.ps1 cannot be loaded" in PowerShell | Use Command Prompt (cmd), or type `npm.cmd run dev` |
| Page says BACKEND OFFLINE | Look at window 3. Close all five windows and run `START_ALL.bat` again |
| MQTT is red | Look at window 1. Another program may use port 1883, such as Mosquitto. Stop it |
| Page opens on 3002, not 3001 | An old window still runs. Close all windows and start again |
| "already has an active trip" | Press **Close trip** on the admin page, then send the SOS again |
| Scenario buttons are grey | A trip is active. Complete or close it first |
| No junctions on the map | Wait up to 30 seconds. The map server can be slow, and it tries again by itself |
| No cars on the map | Zoom in. They show only when you are close |
| The ambulance does not move | With live GPS it moves only if the device moves. Press **SIMULATE DRIVE** |
| Windows warns about the bat file | Click **More info**, then **Run anyway** |

## 11. Limits

- The signals and cars are simulated.
- The free map servers can be slow or refuse too many requests. Try the demo route before a
  presentation, because known routes are remembered.
- There is no login. Use it only on your own computer or for a demo.
- Live GPS in a phone browser needs HTTPS, which this project does not set up.

Map data: (c) OpenStreetMap contributors. Routes: OSRM. Address search: Photon and Nominatim.

## 10. Put it on the internet

The `Dockerfile` puts all parts into one online service with one address:

| Address | Page |
|---|---|
| `/` | driver page |
| `/admin/` | admin page |
| `/docs` | all addresses of the backend |

1. Upload this folder to a GitHub repository. Do not upload `node_modules`, `venv` or `mqtt_venv`.
2. Open https://render.com and sign in with GitHub.
3. **New > Web Service**, choose the repository, language **Docker**, plan **Free**.
4. Click **Deploy web service** and wait until it is live.

- The free service sleeps after 15 minutes without a visitor. Then the first visit takes
  a minute or more.
- Trips and events are deleted when the service sleeps or restarts.
- There is no login: everybody who has the address can use both pages.
