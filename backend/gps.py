# gps.py - small calculations on GPS positions
from math import asin, cos, radians, sin, sqrt

from config import GPS_ERROR_METRES, MAX_SPEED_KMH

EARTH_RADIUS_METRES = 6371000


def distance_metres(lat1, lon1, lat2, lon2):
    """Distance between two GPS points (haversine formula)."""
    lat1, lon1, lat2, lon2 = map(radians, (lat1, lon1, lat2, lon2))
    a = (
        sin((lat2 - lat1) / 2) ** 2
        + cos(lat1) * cos(lat2) * sin((lon2 - lon1) / 2) ** 2
    )
    return 2 * EARTH_RADIUS_METRES * asin(sqrt(a))


def is_gps_jump(distance, seconds):
    """True if the ambulance could not have moved this far in this time."""
    max_speed = MAX_SPEED_KMH / 3.6  # km/h to metres per second
    return distance > max_speed * seconds + GPS_ERROR_METRES