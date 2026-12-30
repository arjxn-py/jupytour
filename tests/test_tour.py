import asyncio
import json

import pytest
from pydantic import ValidationError

from jupytour import Tour, tour as module


@pytest.fixture
def tour():
    loop = asyncio.new_event_loop()
    asyncio.set_event_loop(loop)
    yield Tour()
    loop.close()


@pytest.fixture
def wikipedia(monkeypatch):
    def answer(page):
        class Response:
            def raise_for_status(self):
                pass

            def json(self):
                return {"query": {"pages": [page]}}

        monkeypatch.setattr(module.requests, "get", lambda *_, **__: Response())

    return answer


def test_a_famous_place_only_needs_its_title(tour):
    stop = tour.add("Christ the Redeemer (statue)", "Look up.", hour=1)
    assert (stop.name, stop.kind) == ("Christ the Redeemer", "Place of worship")
    assert (round(stop.lng, 1), round(stop.lat, 1)) == (-43.2, -23.0)
    assert tour.stops == (stop,)


def test_other_places_come_from_wikipedia(tour, wikipedia):
    spot = {"lat": 31.5773, "lon": 74.3366, "primary": True}
    wikipedia({"title": "Lahore Junction", "coordinates": [spot]})
    stop = tour.add("Lahore railway station")
    assert (stop.title, stop.kind, stop.lat) == ("Lahore Junction", "Landmark", 31.5773)

    wikipedia({"title": "Hogwarts"})
    with pytest.raises(ValueError, match="no position for 'Hogwarts'"):
        tour.add("Hogwarts")
    assert len(tour.stops) == 1


def test_my_own_place_is_the_exact_spot(tour):
    stop = tour.add("My school", lat=27.1652, lng=78.0421)
    assert (stop.kind, stop.title) == ("My place", None)


@pytest.mark.parametrize(
    "wrong", [{"lat": 90}, {"lng": None}, {"hour": 17}, {"text": float("nan")}]
)
def test_wrong_values_are_refused(tour, wrong):
    with pytest.raises(ValidationError):
        tour.add("My school", **{"lat": 27.1652, "lng": 78.0421, **wrong})
    assert tour.stops == ()


def test_stops_can_be_removed_and_reordered(tour):
    for name in "Taj Mahal", "Agra Fort", "Mehtab Bagh":
        tour.add(name)
    taj, _, garden = tour.stops
    tour.stops = [garden, taj]
    assert tour.stops == (garden, taj)


def test_a_saved_tour_opens_at_its_first_stop(tour, tmp_path):
    tour.add("Taj Mahal")
    tour.add("Agra Fort")
    tour.save(tmp_path / "agra.jGIS")
    saved = json.loads((tmp_path / "agra.jGIS").read_text())
    [story] = saved["stories"].values()
    names = [saved["layers"][segment]["name"] for segment in story["storySegments"]]
    assert names == ["Taj Mahal", "Agra Fort"]
    assert saved["options"]["mapAdapter"] == "maplibre"
    assert saved["options"]["latitude"] == tour.stops[0].lat

    with pytest.raises(ValueError, match="jGIS"):
        tour.save(tmp_path / "agra.json")
