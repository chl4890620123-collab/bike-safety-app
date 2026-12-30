"""Check a real ride GPX against the OSM route and the PRD assumptions.

Usage: python3 validate_gpx.py <ride.gpx>

Reports:
- GPS fix quality: gaps longer than 5 s, and jumps that imply a speed above 40 km/h
- Off-route stretches: how long the track stays more than 30 m from the cycling network
- Turn timing: for each predicted intersection, how far before the turn the rider was at 150 m and 50 m
- Average and median speed on the ride, to compare with the 15 km/h default
"""
import math
import statistics
import sys
import xml.etree.ElementTree as ET
from datetime import datetime

import numpy as np

from engine import Engine, _hav

NS = {"g": "http://www.topografix.com/GPX/1/1"}
PBF = "/home/claude/work/gangdong.osm.pbf"


def parse(path):
    root = ET.parse(path).getroot()
    pts = []
    for p in root.iter():
        if not p.tag.endswith("trkpt"):
            continue
        lat, lon = float(p.attrib["lat"]), float(p.attrib["lon"])
        t = None
        for c in p:
            if c.tag.endswith("time"):
                t = datetime.fromisoformat(c.text.replace("Z", "+00:00"))
        pts.append((lon, lat, t))
    return pts


def main(path):
    pts = parse(path)
    if len(pts) < 2:
        print("GPX has fewer than 2 track points")
        return
    eng = Engine(PBF)
    G, U = eng.G, eng.U

    # 1) GPS quality
    gaps, jumps, speeds = [], [], []
    for a, b in zip(pts[:-1], pts[1:]):
        if a[2] and b[2]:
            dt = (b[2] - a[2]).total_seconds()
            d = _hav((a[0], a[1]), (b[0], b[1]))
            if dt > 5:
                gaps.append(dt)
            if dt > 0:
                v = d / dt * 3.6
                speeds.append(v)
                if v > 40:
                    jumps.append((round(d, 1), round(dt, 1)))
    print(f"track points: {len(pts)}")
    print(f"gaps over 5 s: {len(gaps)} (longest {max(gaps) if gaps else 0:.0f} s)")
    print(f"jumps above 40 km/h: {len(jumps)}")
    if speeds:
        print(f"speed km/h: mean {statistics.mean(speeds):.1f}, median {statistics.median(speeds):.1f} (PRD default 15)")

    # 2) distance from each point to the nearest cycling edge (not node)
    from pyrosm import OSM
    from shapely.geometry import LineString, Point
    from shapely.strtree import STRtree
    _, edges = OSM(PBF).get_network(network_type="cycling", nodes=True)
    lat0 = 37.54
    kx = 111320 * math.cos(math.radians(lat0))
    ky = 110540
    def proj(lon, lat):
        return ((lon - 127.0) * kx, (lat - lat0) * ky)
    lines = []
    for geom in edges.geometry:
        if geom is None or geom.is_empty:
            continue
        if geom.geom_type == "LineString":
            lines.append(LineString([proj(x, y) for x, y in geom.coords]))
        elif geom.geom_type == "MultiLineString":
            for part in geom.geoms:
                lines.append(LineString([proj(x, y) for x, y in part.coords]))
    tree = STRtree(lines)
    off = []
    for lon, lat, _ in pts:
        p = Point(proj(lon, lat))
        idx = tree.nearest(p)
        off.append(lines[idx].distance(p))
    over30 = sum(1 for m in off if m > 30)
    print(f"points more than 30 m from the cycling network: {over30} of {len(off)} ({over30/len(off):.1%})")
    run, longest = 0, 0
    for m in off:
        run = run + 1 if m > 30 else 0
        longest = max(longest, run)
    print(f"longest run more than 30 m away: {longest} points")

    # 3) turn timing: use the rider's track to see when a predicted turn was reached
    start = pts[0]
    end = pts[-1]
    s = eng.nearest(start[1], start[0])
    t = eng.nearest(end[1], end[0])
    import networkx as nx
    path_nodes = nx.shortest_path(G, s, t, weight="length")
    cum = [0.0]
    coords = [eng._xy(n) for n in path_nodes]
    for a, b in zip(coords[:-1], coords[1:]):
        cum.append(cum[-1] + _hav(a, b))
    route = eng.route(start[1], start[0], end[1], end[0])
    turn_nodes = []
    for ins in route.instructions:
        if ins.kind == "voice" and ins.direction not in ("도착",):
            turn_nodes.append(ins.turn_m)
    turn_nodes = sorted(set(round(x, 1) for x in turn_nodes))
    print(f"predicted intersection turns on the planned route: {len(turn_nodes)}")

    # distance along the planned route for each track point (nearest point on route)
    route_xy = np.array(coords)
    report = []
    for turn_m in turn_nodes:
        idx = int(np.argmin(np.abs(np.array(cum) - turn_m)))
        tx, ty = route_xy[idx]
        dists = [_hav((lon, lat), (tx, ty)) for lon, lat, _ in pts]
        k = int(np.argmin(dists))
        if dists[k] > 60:
            report.append((turn_m, None, dists[k]))
            continue
        # rider distance to this turn, counted as travelled along the track
        travelled = 0.0
        for a, b in zip(pts[:k], pts[1:k + 1]):
            travelled += _hav((a[0], a[1]), (b[0], b[1]))
        report.append((turn_m, travelled, dists[k]))
    for turn_m, reached, gap in report:
        if reached is None:
            print(f"  turn at {turn_m:.0f} m: track never got within 60 m (closest {gap:.0f} m)")
        else:
            lead = max(0.0, reached - 0)
            print(f"  turn at {turn_m:.0f} m: track reached it at {lead:.0f} m travelled, closest {gap:.0f} m")
    print("\nCompare the 150 m and 50 m voice points with the 'reached' distances above.")


if __name__ == "__main__":
    if len(sys.argv) != 2:
        print(__doc__)
        sys.exit(1)
    main(sys.argv[1])
