"""SQLite storage for the prototype. Same table shape can move to PostgreSQL + PostGIS later."""
import sqlite3
import threading
from datetime import datetime, timezone

SCHEMA = """
CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    consent_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS rides (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id TEXT NOT NULL REFERENCES users(id),
    started_at TEXT NOT NULL,
    distance_m REAL NOT NULL,
    duration_s REAL NOT NULL,
    avg_speed_kmh REAL NOT NULL
);
CREATE TABLE IF NOT EXISTS segments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ride_id INTEGER NOT NULL REFERENCES rides(id) ON DELETE CASCADE,
    seq INTEGER NOT NULL,
    distance_m REAL NOT NULL,
    duration_s REAL NOT NULL,
    speed_kmh REAL NOT NULL
);
CREATE TABLE IF NOT EXISTS ratings (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ride_id INTEGER NOT NULL REFERENCES rides(id) ON DELETE CASCADE,
    seq INTEGER NOT NULL,
    rating TEXT NOT NULL CHECK (rating IN ('좋음', '보통', '불편'))
);
"""


class Store:
    def __init__(self, path=":memory:"):
        self.conn = sqlite3.connect(path, check_same_thread=False)
        self.conn.execute("PRAGMA foreign_keys = ON")
        self.conn.executescript(SCHEMA)
        self.lock = threading.Lock()

    def ensure_user(self, user_id: str):
        now = datetime.now(timezone.utc).isoformat()
        with self.lock:
            self.conn.execute(
                "INSERT OR IGNORE INTO users (id, consent_at) VALUES (?, ?)", (user_id, now)
            )
            self.conn.commit()

    def has_consent(self, user_id: str) -> bool:
        cur = self.conn.execute("SELECT 1 FROM users WHERE id = ?", (user_id,))
        return cur.fetchone() is not None

    def save_ride(self, user_id, started_at, segments):
        """segments: list of {distance_m, duration_s}. Speeds are computed here."""
        total_d = sum(s["distance_m"] for s in segments)
        total_t = sum(s["duration_s"] for s in segments)
        if total_t <= 0:
            raise ValueError("duration must be positive")
        avg = total_d / total_t * 3.6
        with self.lock:
            cur = self.conn.execute(
                "INSERT INTO rides (user_id, started_at, distance_m, duration_s, avg_speed_kmh) VALUES (?,?,?,?,?)",
                (user_id, started_at, total_d, total_t, round(avg, 2)),
            )
            ride_id = cur.lastrowid
            for seq, s in enumerate(segments):
                sp = s["distance_m"] / s["duration_s"] * 3.6 if s["duration_s"] > 0 else 0.0
                self.conn.execute(
                    "INSERT INTO segments (ride_id, seq, distance_m, duration_s, speed_kmh) VALUES (?,?,?,?,?)",
                    (ride_id, seq, s["distance_m"], s["duration_s"], round(sp, 2)),
                )
            self.conn.commit()
        return ride_id, round(avg, 2)

    def recent_avg_speed(self, user_id: str, default: float, n: int = 5) -> tuple:
        rows = self.conn.execute(
            "SELECT avg_speed_kmh FROM rides WHERE user_id = ? ORDER BY id DESC LIMIT ?", (user_id, n)
        ).fetchall()
        if not rows:
            return default, 0
        return round(sum(r[0] for r in rows) / len(rows), 2), len(rows)

    def delete_ride(self, user_id: str, ride_id: int) -> bool:
        with self.lock:
            cur = self.conn.execute("DELETE FROM rides WHERE id = ? AND user_id = ?", (ride_id, user_id))
            self.conn.commit()
            return cur.rowcount > 0

    def add_rating(self, user_id: str, ride_id: int, seq: int, rating: str) -> bool:
        owner = self.conn.execute("SELECT user_id FROM rides WHERE id = ?", (ride_id,)).fetchone()
        if not owner or owner[0] != user_id:
            return False
        with self.lock:
            self.conn.execute(
                "INSERT INTO ratings (ride_id, seq, rating) VALUES (?,?,?)", (ride_id, seq, rating)
            )
            self.conn.commit()
        return True
