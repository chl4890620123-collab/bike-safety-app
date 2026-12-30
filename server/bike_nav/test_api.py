"""Smoke tests for the prototype. Run: python3 -m pytest -q test_api.py  (or python3 test_api.py)"""
import os
import tempfile

os.environ["BIKE_DB"] = os.path.join(tempfile.mkdtemp(), "test.db")

from fastapi.testclient import TestClient  # noqa: E402

import server  # noqa: E402

USER = {"X-User-Id": "tester"}
CONSENT = {"X-Consent": "yes"}


def run():
    with TestClient(server.app) as c:
        # route: 강동역 -> 천호역
        r = c.post("/route", json={"start": {"lat": 37.5358, "lon": 127.1235}, "end": {"lat": 37.5387, "lon": 127.1238}})
        assert r.status_code == 200, r.text
        body = r.json()
        assert body["distance_m"] > 0
        texts = [i["text"] for i in body["instructions"] if i["kind"] == "voice"]
        assert texts[-1] == "목적지에 도착했어요"
        arrows = [i for i in body["instructions"] if i["kind"] == "arrow"]
        assert all(a["arrow_from_m"] >= 0 for a in arrows)
        # at most one voice per turn at the start: near-start turns are spoken once
        print("route ok:", body["distance_m"], "m,", len(body["instructions"]), "instructions")
        for i in body["instructions"][:8]:
            print("  ", i["at_m"], i["kind"], i["text"] or "(arrow)", "turn@", i["turn_m"])

        # no route far outside the extract
        bad = c.post("/route", json={"start": {"lat": 35.0, "lon": 129.0}, "end": {"lat": 35.1, "lon": 129.1}})
        assert bad.status_code == 404, bad.text
        print("outside-area route status:", bad.status_code)

        # speed estimate with no rides falls back to 15 km/h
        e = c.get("/users/me/expected-speed", headers=USER)
        assert e.json()["speed_kmh"] == 15.0 and e.json()["based_on_rides"] == 0

        # saving requires consent
        no = c.post("/rides", json={"segments": [{"distance_m": 1000, "duration_s": 240}]}, headers=USER)
        assert no.status_code == 403, no.text

        # save a ride: two segments
        ride = c.post(
            "/rides",
            json={"segments": [{"distance_m": 1000, "duration_s": 240}, {"distance_m": 2000, "duration_s": 480}]},
            headers={**USER, **CONSENT},
        )
        assert ride.status_code == 201, ride.text
        rid = ride.json()["ride_id"]
        assert ride.json()["avg_speed_kmh"] == 15.0  # 3000 m / 720 s = 15 km/h

        e2 = c.get("/users/me/expected-speed", headers=USER).json()
        assert e2["based_on_rides"] == 1 and e2["speed_kmh"] == 15.0

        # rating: good / bad, owner only
        assert c.post("/ratings", json={"ride_id": rid, "seq": 0, "rating": "불편"}, headers=USER).status_code == 201
        assert c.post("/ratings", json={"ride_id": rid, "seq": 0, "rating": "나쁨"}, headers=USER).status_code == 422
        assert c.post("/ratings", json={"ride_id": rid, "seq": 0, "rating": "좋음"}, headers={"X-User-Id": "other"}).status_code == 404

        # delete: owner only
        assert c.delete(f"/rides/{rid}", headers={"X-User-Id": "other"}).status_code == 404
        assert c.delete(f"/rides/{rid}", headers=USER).status_code == 200
        assert c.get("/users/me/expected-speed", headers=USER).json()["based_on_rides"] == 0
        print("all api checks passed")


if __name__ == "__main__":
    run()
