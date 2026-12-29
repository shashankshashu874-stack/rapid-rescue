# config.py - all settings in one place
from pathlib import Path

# The database is kept outside OneDrive, in C:\Users\<you>\rapid_data
DATA_FOLDER = Path.home() / "rapid_data"
DATA_FOLDER.mkdir(exist_ok=True)
DATABASE_FILE = DATA_FOLDER / "rapid_rescue.db"
JUNCTIONS_FILE = DATA_FOLDER / "map_roads.json"  # map answers already looked up
TRIPS_FILE = DATA_FOLDER / "active_trips.json"  # trips that are not finished yet
SAVE_SECONDS = 5  # save the trips this often
TOMTOM_KEY_FILE = Path(__file__).parent / "tomtom_key.txt"  # for live traffic

# GPS check: an ambulance cannot move faster than this
MAX_SPEED_KMH = 150
GPS_ERROR_METRES = 50  # normal GPS error we allow

# The GPS is lost after this many seconds without a good position
GPS_TIMEOUT_SECONDS = 15
# Then its position is estimated from the last speed, for this many seconds
GPS_ESTIMATE_SECONDS = 60
# A trip without any GPS is closed after this many seconds
GPS_CLOSE_SECONDS = 600

# Route settings
CLEAR_METRES = 40  # the junction is passed this many metres after the stop line

SAME_JUNCTION_METRES = 60  # signals closer than this are one junction
START_METRES = 30  # a junction this close to the start is not used
POLE_METRES = 45  # signal poles this close to the centre belong to the junction
STOP_LINE_METRES = 15  # a light without a pole on the map stands here
CAR_METRES = 10  # space of one car in a queue
AMBULANCE_METRES = 15  # the ambulance stops this far behind the last car
LONGEST_QUEUE_METRES = 130  # a longer queue is not drawn
ROAD_METRES = 160  # this much of every road is sent to the page, to draw the cars
SIGNAL_GAP_METRES = 25  # a signal pole this close to the road is on the route
JUNCTION_GAP_METRES = 8  # a road junction must be on the road itself
MAP_RETRY_SECONDS = 10  # ask the map servers again after this many seconds
OFF_ROUTE_METRES = 100  # further than this means the ambulance left the route
OFF_ROUTE_TIMES = 3  # find a new route after this many positions off the route

# Traffic levels: vehicles waiting at the start, and vehicles arriving
TRAFFIC = {
    "low": {"start_vehicles": (2, 6), "vehicles_per_minute": 8},
    "medium": {"start_vehicles": (14, 18), "vehicles_per_minute": 21},
    "heavy": {"start_vehicles": (28, 36), "vehicles_per_minute": 24},
}

# The green must start early, so the waiting vehicles can leave before the ambulance
# comes. The command distance is calculated from the queue, between these limits.
MIN_COMMAND_METRES = 200
MAX_COMMAND_METRES = 500
START_SECONDS = 2  # the first car needs time to start
CLEAR_ROAD_SPEED_KMH = 30  # the ambulance drives at least this fast on a cleared road
LIVE_TRAFFIC_SECONDS = 60  # ask for the live road speed again after this time

# Signal lights
YELLOW_SECONDS = 5  # time for the other roads to brake
ALL_RED_SECONDS = 3  # time for the junction to empty
CHANGE_SECONDS = YELLOW_SECONDS + ALL_RED_SECONDS
MIN_GREEN = 5  # a green never ends before this
GPS_SECONDS = 3  # the driver page sends the position this often
EXTEND_SECONDS = 20  # moderate risk: a green can be this much longer
GREEN_SECONDS = 25  # green time in the normal cycle
CYCLE_SECONDS = 2 * (GREEN_SECONDS + CHANGE_SECONDS)

# Priority
SAME_GREEN_SECONDS = 10  # a second ambulance this close behind uses the same green
TOO_CLOSE_SECONDS = 5  # an ambulance this close to its green passes first
SAME_TIME_SECONDS = 3  # a smaller difference counts as equal
MANUAL_SECONDS = 120  # a manual green or a manual normal ends after this time

# Speed of the ambulance: 50 km/h on an empty road, 15 km/h with a full queue
EMPTY_SPEED_KMH = 50
FULL_SPEED_KMH = 15
FULL_VEHICLES = 40
SECONDS_PER_VEHICLE = 1  # on green, 2 lanes let one vehicle pass every second
MAX_VEHICLES = 60

# If a junction does not confirm a release, send it again after this many seconds
RELEASE_RETRY_SECONDS = 5

# Heartbeat: the backend sends "I am alive" this often
HEARTBEAT_SECONDS = 2
# A junction works by itself after this many seconds without a heartbeat
HEARTBEAT_TIMEOUT = 6
ALONE_PLAN_SECONDS = 90  # alone: only for ambulances that were this close
ALONE_EXTRA_SECONDS = 10  # alone: keep the green this long after the arrival time
ALONE_MAX_SECONDS = 120  # alone: never hold a green longer than this
# The backend enters fail-safe after this many seconds without a junction message
JUNCTION_TIMEOUT = 6

# MQTT settings ({} is replaced by the junction name, such as J1)
MQTT_HOST = "127.0.0.1"
MQTT_PORT = 1883
COMMAND_TOPIC = "rr/junction/{}/command"  # backend -> junction
ARRIVAL_TOPIC = "rr/junction/{}/arrival"  # backend -> junction, every GPS update
LIGHTS_TOPIC = "rr/junction/{}/lights"  # junction -> backend, every second
STATUS_TOPIC = "rr/junction/{}/status"  # junction -> backend
HEARTBEAT_TOPIC = "rr/heartbeat"  # backend -> all junctions
ALIVE_TOPIC = "rr/junctions/alive"  # junctions -> backend
