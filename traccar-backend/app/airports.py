"""Airports with scheduled flights, to name where someone took off or landed
(study ideas F1, A5).

Data: OurAirports (https://ourairports.com/data/, public domain), large and
medium airports with scheduled service and an IATA code, in
``data/airports.csv``. Refresh it the same way when airports change.
"""
import csv
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path

from app.geo import haversine_m

DATA = Path(__file__).parent / "data" / "airports.csv"
# Take-off is confirmed in the air, some way out; landing at the gate.
TAKEOFF_WITHIN_KM = 30.0
LANDING_WITHIN_KM = 15.0


@dataclass(frozen=True)
class Airport:
    iata: str
    name: str
    city: str
    latitude: float
    longitude: float

    @property
    def label(self) -> str:
        """"Frankfurt Main Airport (FRA)"."""
        return f"{self.name} ({self.iata})"


@lru_cache(maxsize=1)
def _all() -> tuple[Airport, ...]:
    with DATA.open(newline="", encoding="utf-8") as f:
        return tuple(
            Airport(r["iata"], r["name"], r["city"], float(r["latitude"]), float(r["longitude"]))
            for r in csv.DictReader(f)
        )


def nearest(latitude: float, longitude: float, within_km: float) -> Airport | None:
    best, best_m = None, within_km * 1000
    # A quick box first: one degree of latitude is about 111 km.
    box = within_km / 111 + 0.5
    for airport in _all():
        if abs(airport.latitude - latitude) > box or abs(airport.longitude - longitude) > box * 3:
            continue
        d = haversine_m(latitude, longitude, airport.latitude, airport.longitude)
        if d < best_m:
            best, best_m = airport, d
    return best
