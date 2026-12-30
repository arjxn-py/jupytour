import json
import re
from functools import cache
from pathlib import Path
from uuid import uuid4

import requests
from jupyter_ydoc import ydocs
from jupytergis_lab import GISDocument
from pydantic import BaseModel, ConfigDict, Field, PrivateAttr

from .terrain import MAX_LATITUDE

KEY = "jupytourPlaces"
ZOOM = 15
PITCH = 58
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
    _segment: str | None = PrivateAttr(None)


class Tour(GISDocument):
    """A tour of real places in 3D. Show it in a notebook, or save it as a map.

    :param path: A .jGIS file to open and keep in sync. Without it, the tour is
        gone when the kernel stops, unless you save it.
    """

    def __init__(self, path: str | Path | None = None):
        view = {} if path else {**PARIS, "pitch": PITCH}
        super().__init__(path, map_adapter="maplibre", **view)
        if not path:
            self.stops = []

    @property
    def stops(self) -> tuple[Stop, ...]:
        """The stops in the order of the visit. Assign a new list to change them."""
        self._assert_is_ready()
        # Older tours do not have a story.
        if old := json.loads(self._metadata.get(KEY, "[]")):
            return tuple(Stop(**stop) for stop in old)
        return tuple(
            _to_stop(segment, self._layers[segment])
            for segment in self._segments
            if self._is_stop(segment)
        )

    @stops.setter
    def stops(self, stops) -> None:
        stops = [Stop.model_validate(stop) for stop in stops]
        if stops and not self.stops:
            view = {"latitude": stops[0].lat, "longitude": stops[0].lng}
            self._options.update({**view, "zoom": 14, "bearing": 0, "extent": None})
        segments = []
        for stop in stops:
            known = stop._segment and stop._segment not in segments
            segments.append(stop._segment if known else str(uuid4()))
        for segment in [stop._segment for stop in self.stops]:
            if segment and segment not in segments:
                self.remove_layer(segment)
                tree = self._layerTree.to_py()
                if segment in tree:
                    del self._layerTree[tree.index(segment)]
        rest = iter(segments)
        # Slides with only text are not stops, so they stay where they are.
        order = [next(rest) if slide in segments else slide for slide in self._segments]
        for segment, stop in zip(segments, stops):
            if segment not in self._layers:
                self._layerTree.append(segment)
            self._layers[segment] = _to_layer(stop, self._layers.get(segment))
        if stops:
            story = self.story or self.create_story("My tour")
            story.storySegments = [*order, *rest]
        self._metadata[KEY] = "[]"

    @property
    def _segments(self) -> list[str]:
        segments = (self.story and self.story.storySegments) or []
        return [segment for segment in segments if segment in self._layers]

    def _is_stop(self, segment: str) -> bool:
        content = self._layers[segment]["parameters"].get("content") or {}
        return content.get("contentMode") != "markdown"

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
        return self.stops[-1]

    def save(self, path: str | Path) -> None:
        """Write the tour to a .jGIS file, which opens in JupyterLab."""
        path = Path(path)
        if path.suffix.lower() != ".jgis":
            raise ValueError("The name of a tour ends with .jGIS")
        path.write_text(ydocs["jgis"](self.ydoc).get(), encoding="utf-8")


def _to_stop(segment: str, layer: dict) -> Stop:
    parameters = layer["parameters"]
    ours = dict(parameters.get("jupytour") or {})
    if ours.pop("zoom", None) != parameters["zoom"]:
        ours["zoom"] = parameters["zoom"]
    stop = Stop(
        **{
            "kind": "Story",
            **ours,
            "name": layer["name"],
            "lng": parameters["longitude"],
            "lat": parameters["latitude"],
            "text": (parameters.get("content") or {}).get("markdown") or None,
            "bearing": parameters.get("bearing"),
        }
    )
    stop._segment = segment
    return stop


def _to_layer(stop: Stop, before: dict | None) -> dict:
    before = before or {"type": "StorySegmentLayer", "visible": True, "parameters": {}}
    old = before["parameters"]
    ours = stop.model_dump(
        exclude_none=True, exclude={"name", "lng", "lat", "text", "bearing"}
    )
    zoom = ours.pop("zoom", None)
    if zoom is None:
        zoom = ours["zoom"] = old.get("zoom", ZOOM)
    parameters = {
        "pitch": PITCH,
        "transition": {"type": "smooth", "time": 3},
        **old,
        "longitude": stop.lng,
        "latitude": stop.lat,
        "bearing": stop.bearing,
        "zoom": zoom,
        "content": {
            "contentMode": "map",
            **(old.get("content") or {}),
            "markdown": stop.text or "",
        },
        "jupytour": ours,
    }
    if stop.bearing is None:
        del parameters["bearing"]
    return {**before, "name": stop.name, "parameters": parameters}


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
