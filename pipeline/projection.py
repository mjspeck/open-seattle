"""EPSG:32148 (NAD83 / Washington North, metres) and the game's local frame.

A Lambert conformal conic projection, after Snyder, "Map Projections: A Working
Manual", USGS Professional Paper 1395, pages 107 to 109. WGS84 positions are
taken as NAD83, which differ by about a metre or two.
"""

from math import atan, cos, degrees, log, pi, radians, sin, sqrt, tan

from pipeline.city import CITY

_A = 6378137.0  # GRS80
_F = 1 / 298.257222101
_E = sqrt(_F * (2 - _F))
_LAT0 = radians(47.0)
_LON0 = radians(-(120 + 50 / 60))
_LAT1 = radians(48 + 44 / 60)
_LAT2 = radians(47.5)
_FALSE_EAST = 500000.0


def _m(lat: float) -> float:
    return cos(lat) / sqrt(1 - (_E * sin(lat)) ** 2)


def _t(lat: float) -> float:
    ratio = (1 - _E * sin(lat)) / (1 + _E * sin(lat))
    return tan(pi / 4 - lat / 2) / ratio ** (_E / 2)


_N = (log(_m(_LAT1)) - log(_m(_LAT2))) / (log(_t(_LAT1)) - log(_t(_LAT2)))
_BIG_F = _m(_LAT1) / (_N * _t(_LAT1) ** _N)
_RHO0 = _A * _BIG_F * _t(_LAT0) ** _N


def project(lat: float, lon: float) -> tuple[float, float]:
    """Degrees to EPSG:32148 east and north, in metres."""
    rho = _A * _BIG_F * _t(radians(lat)) ** _N
    theta = _N * (radians(lon) - _LON0)
    return _FALSE_EAST + rho * sin(theta), _RHO0 - rho * cos(theta)


def unproject(east: float, north: float) -> tuple[float, float]:
    """EPSG:32148 metres to latitude and longitude in degrees."""
    dx, dy = east - _FALSE_EAST, _RHO0 - north
    rho = sqrt(dx * dx + dy * dy)
    t = (rho / (_A * _BIG_F)) ** (1 / _N)
    lat = pi / 2 - 2 * atan(t)
    for _ in range(6):
        ratio = (1 - _E * sin(lat)) / (1 + _E * sin(lat))
        lat = pi / 2 - 2 * atan(t * ratio ** (_E / 2))
    return degrees(lat), degrees(atan(dx / dy) / _N + _LON0)


def to_local(east: float, north: float) -> tuple[float, float]:
    """EPSG:32148 metres to the game's x (grid east) and z (grid south)."""
    origin = CITY["origin"]
    return east - origin["east"], origin["north"] - north
