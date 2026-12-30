"""Route + announcement engine for the Gangdong-gu bicycle prototype.

Rules follow the PRD:
- voice at 150 m ("{거리}m 앞 {방향}") and at 50 m ("곧 {방향}")
- arrow shown from 50 m before the turn
- turns within 30 m of each other count as one intersection (first direction kept)
- turns inside the first 150 m of the trip: only the first one is spoken, later ones are arrow-only
- distances rounded to 10 m
"""
import math
from dataclasses import dataclass, field

import networkx as nx
import numpy as np
from pyrosm import OSM

FIRST_M = 150.0
NEAR_M = 50.0
MERGE_M = 30.0
STRAIGHT_DEG = 30.0
UTURN_DEG = 150.0
DEFAULT_SPEED_KMH = 15.0


def _hav(a, b):
    r = 6371000.0
    p1, p2 = math.radians(a[1]), math.radians(b[1])
    dp, dl = p2 - p1, math.radians(b[0] - a[0])
    h = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.asin(math.sqrt(h))


def _bearing(a, b):
    p1, p2 = math.radians(a[1]), math.radians(b[1])
    dl = math.radians(b[0] - a[0])
    x = math.sin(dl) * math.cos(p2)
    y = math.cos(p1) * math.sin(p2) - math.sin(p1) * math.cos(p2) * math.cos(dl)
    return (math.degrees(math.atan2(x, y)) + 360) % 360


def _direction(prev_pt, node_pt, next_pt):
    d = (_bearing(node_pt, next_pt) - _bearing(prev_pt, node_pt) + 540) % 360 - 180
    if abs(d) < STRAIGHT_DEG:
        return None
    if abs(d) > UTURN_DEG:
        return "U턴"
    return "좌회전" if d < 0 else "우회전"


def _round10(m):
    return int(round(m / 10.0) * 10)


@dataclass
class Instruction:
    at_m: float          # distance from trip start when this is triggered
    kind: str            # "voice" or "arrow"
    text: str            # voice text (empty for arrow)
    turn_m: float        # distance from trip start to the turn
    direction: str
    arrow_from_m: float  # arrow visible from this distance


@dataclass
class Route:
    distance_m: float
    path_nodes: list
    coords: list
    instructions: list = field(default_factory=list)


class Engine:
    def __init__(self, pbf_path: str):
        osm = OSM(pbf_path)
        nodes, edges = osm.get_network(network_type="cycling", nodes=True)
        self.G = osm.to_graph(nodes, edges, graph_type="networkx")
        self.U = self.G.to_undirected()
        ids = np.array(list(self.G.nodes()))
        self.ids = ids
        self.X = np.array([self.G.nodes[n]["x"] for n in ids])
        self.Y = np.array([self.G.nodes[n]["y"] for n in ids])

    def _xy(self, n):
        return (self.G.nodes[n]["x"], self.G.nodes[n]["y"])

    def nearest(self, lat, lon, max_m: float = 300.0):
        d = (self.X - lon) ** 2 * math.cos(math.radians(lat)) ** 2 + (self.Y - lat) ** 2
        i = int(np.argmin(d))
        n = int(self.ids[i])
        if _hav((lon, lat), (self.X[i], self.Y[i])) > max_m:
            raise ValueError("point is outside the covered area (Gangdong-gu prototype)")
        return n

    def route(self, start_lat, start_lon, end_lat, end_lon) -> Route:
        s = self.nearest(start_lat, start_lon)
        t = self.nearest(end_lat, end_lon)
        try:
            path = nx.shortest_path(self.G, s, t, weight="length")
        except nx.NetworkXNoPath as exc:
            raise ValueError("no route between the given points") from exc

        coords = [self._xy(n) for n in path]
        cum = [0.0]
        for a, b in zip(coords[:-1], coords[1:]):
            cum.append(cum[-1] + _hav(a, b))
        total = cum[-1]

        # raw turns at real intersections
        raw = []
        for i in range(1, len(path) - 1):
            if self.U.degree(path[i]) < 3:
                continue
            d = _direction(coords[i - 1], coords[i], coords[i + 1])
            if d is None:
                continue
            raw.append((cum[i], d))

        # merge turns closer than 30 m into one intersection, keep the first
        turns = []
        for dist, d in raw:
            if turns and dist - turns[-1][0] <= MERGE_M:
                continue
            turns.append((dist, d))

        instructions = []
        near = [dist for dist, _ in turns if dist < FIRST_M]
        spoken_near = near[0] if near else None
        for dist, d in turns:
            arrow_from = max(0.0, dist - NEAR_M)
            if dist < FIRST_M and dist != spoken_near:
                # later near-start turn: arrow only
                instructions.append(Instruction(arrow_from, "arrow", "", dist, d, arrow_from))
                continue
            if dist < FIRST_M:
                # first near-start turn: speak its real distance at the start
                if dist <= NEAR_M:
                    instructions.append(Instruction(0.0, "voice", f"곧 {d}", dist, d, arrow_from))
                else:
                    instructions.append(Instruction(0.0, "voice", f"{_round10(dist)}m 앞 {d}", dist, d, arrow_from))
                    instructions.append(Instruction(dist - NEAR_M, "voice", f"곧 {d}", dist, d, arrow_from))
                continue
            instructions.append(Instruction(dist - FIRST_M, "voice", f"{_round10(FIRST_M)}m 앞 {d}", dist, d, arrow_from))
            instructions.append(Instruction(dist - NEAR_M, "voice", f"곧 {d}", dist, d, arrow_from))
            instructions.append(Instruction(arrow_from, "arrow", "", dist, d, arrow_from))

        instructions.append(Instruction(total, "voice", "목적지에 도착했어요", total, "도착", total))
        instructions.sort(key=lambda x: x.at_m)

        return Route(
            distance_m=round(total, 1),
            path_nodes=path,
            coords=[[lat, lon] for lon, lat in coords],
            instructions=instructions,
        )
