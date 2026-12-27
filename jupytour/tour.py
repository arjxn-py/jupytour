import json
import re
from functools import cache
from pathlib import Path

import requests
from jupyter_ydoc import ydocs
from jupytergis_lab import GISDocument
from pydantic import BaseModel, ConfigDict, Field

from .terrain import MAX_LATITUDE

KEY = "jupytourPlaces"
PARIS = {"latitude": 48.85259, "longitude": 2.30333, "zoom": 14, "bearing": 313}
WIKIPEDIA = "https://en.wikipedia.org/w/api.php"
# Wikipedia turns away programs that do not give a name.
HEADERS = {"User-Agent": "tour-maker/1.0"}


class Stop(BaseModel):
    model_config = ConfigDict(extra="allow", frozen=True)

    name: str
    kind: str
    lng: float = Field(ge=-180, le=180)
    lat: float = Field(ge=-MAX_LATITUDE, le=MAX_LATITUDE)
    title: str | None = None
    text: str | None = None
    bearing: float | None = None
    hour: float | None = Field(None, ge=0, le=1)


class Tour(GISDocument):
    """A tour of real places in 3D. Show it in a notebook, or save it as a map.

    :param path: A .jGIS file to open and keep in sync. Without it, the tour is
        gone when the kernel stops, unless you save it.
    """

    def __init__(self, path: str | Path | None = None):
        view = {} if path else {**PARIS, "pitch": 58}
        super().__init__(path, map_adapter="maplibre", **view)
        if not path:
            self.stops = []

    @property
    def stops(self) -> tuple[Stop, ...]:
        """The stops in the order of the visit. Assign a new list to change them."""
        self._assert_is_ready()
        return tuple(Stop(**stop) for stop in json.loads(self._metadata.get(KEY, "[]")))

    @stops.setter
    def stops(self, stops) -> None:
        stops = [Stop.model_validate(stop) for stop in stops]
        if stops and not self.stops:
            view = {"latitude": stops[0].lat, "longitude": stops[0].lng}
            self._options.update({**view, "zoom": 14, "bearing": 0, "extent": None})
        self._metadata[KEY] = json.dumps(
            [stop.model_dump(exclude_none=True) for stop in stops]
        )

    def add(
        self,
        name: str,
        text: str | None = None,
        *,
        lat: float | None = None,
        lng: float | None = None,
        kind: str | None = None,
        bearing: float | None = None,
        hour: float | None = None,
    ) -> Stop:
        """Add a stop at the end of the tour.

        :param name: The title of an article in the English Wikipedia, which also
            gives the position. With ``lat`` and ``lng`` it can be any name.
        :param text: What visitors should know. Without it, they read the start of
            the article.
        :param kind: What the place is, such as "Tower", "Peak" or "Street". It
            decides where you stand. Any other word puts you on the exact spot.
        :param bearing: Where you look: 0 is north, 90 is east.
        :param hour: The light: 0 is sunrise, 0.5 is noon and 1 is sunset.
        """
        if lat is None and lng is None:
            place = _find(name)
        else:
            place = {"name": name, "kind": "My place", "lat": lat, "lng": lng}
        stop = Stop(
            **{**place, "kind": kind or place["kind"]}, text=text, bearing=bearing, hour=hour
        )
        self.stops = [*self.stops, stop]
        return stop

    def save(self, path: str | Path) -> None:
        """Write the tour to a .jGIS file, which opens in JupyterLab."""
        path = Path(path)
        if path.suffix.lower() != ".jgis":
            raise ValueError("The name of a tour ends with .jGIS")
        path.write_text(ydocs["jgis"](self.ydoc).get(), encoding="utf-8")


@cache
def _famous_places() -> dict[str, tuple[str, float, float]]:
    package = Path(__file__).parent
    folder = package / "highlights"
    if not folder.exists():
        folder = package.parent / "highlights"
    return {
        title: (kind, lng, lat)
        for file in folder.glob("*.json")
        for title, kind, lng, lat, _ in json.loads(file.read_text(encoding="utf-8"))
    }


def _find(title: str) -> dict:
    famous = _famous_places()
    if title not in famous:
        title, spot = _ask_wikipedia(title)
    kind, lng, lat = famous[title] if title in famous else ("Landmark", *spot)
    name = re.sub(r"( \(.*\)|, .*)$", "", title)
    return {"name": name, "title": title, "kind": kind, "lng": lng, "lat": lat}


def _ask_wikipedia(title: str) -> tuple[str, tuple[float, float]]:
    response = requests.get(
        WIKIPEDIA,
        {
            "action": "query",
            "format": "json",
            "formatversion": 2,
            "prop": "coordinates",
            "coprimary": "all",
            "colimit": "max",
            "redirects": 1,
            "titles": title,
        },
        headers=HEADERS,
        timeout=20,
    )
    response.raise_for_status()
    page = response.json()["query"]["pages"][0]
    spots = page.get("coordinates", [])
    spot = next((spot for spot in spots if spot["primary"]), None)
    if not spot and len(spots) == 1:
        spot = spots[0]
    if not spot:
        raise ValueError(
            f"Wikipedia has no position for {title!r}. "
            "Use the exact title of the article, or give lat and lng."
        )
    return page["title"], (spot["lon"], spot["lat"])
