"""FastAPI prototype server for the Gangdong-gu bicycle turn guidance.

Run: uvicorn server:app --port 8000
Env: BIKE_PBF (path to the Gangdong OSM extract), BIKE_DB (sqlite path, default bike_nav.db)
"""
import os
from contextlib import asynccontextmanager
from datetime import datetime, timezone
from typing import List, Optional

from fastapi import FastAPI, HTTPException, Header
from pydantic import BaseModel, Field

from db import Store
from engine import DEFAULT_SPEED_KMH, Engine

PBF = os.environ.get("BIKE_PBF", "/home/claude/work/gangdong.osm.pbf")
DB = os.environ.get("BIKE_DB", "/home/claude/work/bike_nav/bike_nav.db")

state = {}


@asynccontextmanager
async def lifespan(app):
    state["engine"] = Engine(PBF)
    state["store"] = Store(DB)
    yield


app = FastAPI(title="Gangdong bike turn guidance prototype", lifespan=lifespan)


class Point(BaseModel):
    lat: float = Field(ge=-90, le=90)
    lon: float = Field(ge=-180, le=180)


class RouteRequest(BaseModel):
    start: Point
    end: Point


class SegmentIn(BaseModel):
    distance_m: float = Field(gt=0)
    duration_s: float = Field(gt=0)


class RideIn(BaseModel):
    started_at: Optional[str] = None
    segments: List[SegmentIn] = Field(min_length=1)


class RatingIn(BaseModel):
    ride_id: int
    seq: int = Field(ge=0)
    rating: str = Field(pattern="^(좋음|보통|불편)$")


def _user(x_user_id: Optional[str]) -> str:
    if not x_user_id:
        raise HTTPException(400, "X-User-Id header is required")
    return x_user_id


@app.get("/health")
def health():
    return {"ok": True}


@app.post("/route")
def route(req: RouteRequest):
    try:
        r = state["engine"].route(req.start.lat, req.start.lon, req.end.lat, req.end.lon)
    except ValueError as exc:
        raise HTTPException(404, str(exc))
    return {
        "distance_m": r.distance_m,
        "coords": r.coords,
        "instructions": [
            {
                "at_m": round(i.at_m, 1),
                "kind": i.kind,
                "text": i.text,
                "turn_m": round(i.turn_m, 1),
                "direction": i.direction,
                "arrow_from_m": round(i.arrow_from_m, 1),
            }
            for i in r.instructions
        ],
    }


@app.get("/users/me/expected-speed")
def expected_speed(x_user_id: Optional[str] = Header(default=None)):
    user = _user(x_user_id)
    speed, n = state["store"].recent_avg_speed(user, DEFAULT_SPEED_KMH)
    return {"speed_kmh": speed, "based_on_rides": n, "default_kmh": DEFAULT_SPEED_KMH}


@app.post("/rides", status_code=201)
def save_ride(body: RideIn, x_user_id: Optional[str] = Header(default=None), x_consent: Optional[str] = Header(default=None)):
    user = _user(x_user_id)
    # PRD: stored only after the user has agreed. The client sends X-Consent: yes after the consent screen.
    if x_consent != "yes":
        raise HTTPException(403, "consent required before storing ride data")
    state["store"].ensure_user(user)
    started = body.started_at or datetime.now(timezone.utc).isoformat()
    ride_id, avg = state["store"].save_ride(user, started, [s.model_dump() for s in body.segments])
    return {"ride_id": ride_id, "avg_speed_kmh": avg}


@app.post("/ratings", status_code=201)
def rate(body: RatingIn, x_user_id: Optional[str] = Header(default=None)):
    user = _user(x_user_id)
    if not state["store"].add_rating(user, body.ride_id, body.seq, body.rating):
        raise HTTPException(404, "ride not found for this user")
    return {"ok": True}


@app.delete("/rides/{ride_id}")
def delete_ride(ride_id: int, x_user_id: Optional[str] = Header(default=None)):
    user = _user(x_user_id)
    if not state["store"].delete_ride(user, ride_id):
        raise HTTPException(404, "ride not found")
    return {"deleted": ride_id}
