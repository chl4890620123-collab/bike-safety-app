// 자전거 교차로 안내 로직 (브라우저와 Node 테스트 양쪽에서 사용)
// 서버 엔진(server/bike_nav/engine.py)과 같은 규칙을 따릅니다.
//  - 150m 전 음성 "{거리}m 앞 {방향}", 50m 전 음성 "곧 {방향}", 50m 전부터 화살표
//  - 30m 이내 회전은 하나로 합치고 첫 방향을 유지
//  - 출발 150m 안의 회전은 첫 번째만 음성, 나머지는 화살표만
//  - 교차로는 연결 차수(degree) 3 이상인 지점에서만 판단, 직진은 30도 미만
(function (root) {
  'use strict';

  var FIRST_M = 150, NEAR_M = 50, MERGE_M = 30, STRAIGHT_DEG = 30, UTURN_DEG = 150;
  var BIKE_ROAD_COST = 1; // 자전거도로(전용·겸용) 구간의 비용 배수
  var OTHER_ROAD_COST = 3; // 일반 도로 구간은 같은 거리라도 비싸게 봐서, 자전거도로를 우선 추천
  var MATCH_OFF_M = 30;   // 경로에서 이 거리 이상 벗어나면 이탈
  var OFF_SEC = 5;        // 이탈 상태가 이 시간 이상 이어지면 재탐색

  function toRad(d) { return d * Math.PI / 180; }

  function hav(lat1, lon1, lat2, lon2) {
    var r = 6371000;
    var p1 = toRad(lat1), p2 = toRad(lat2);
    var dp = p2 - p1, dl = toRad(lon2 - lon1);
    var h = Math.sin(dp / 2) * Math.sin(dp / 2) + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) * Math.sin(dl / 2);
    return 2 * r * Math.asin(Math.min(1, Math.sqrt(h)));
  }

  function bearing(lat1, lon1, lat2, lon2) {
    var p1 = toRad(lat1), p2 = toRad(lat2), dl = toRad(lon2 - lon1);
    var x = Math.sin(dl) * Math.cos(p2);
    var y = Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(dl);
    return (Math.atan2(x, y) * 180 / Math.PI + 360) % 360;
  }

  function direction(prev, node, next) {
    var b1 = bearing(prev[0], prev[1], node[0], node[1]);
    var b2 = bearing(node[0], node[1], next[0], next[1]);
    var d = ((b2 - b1) + 540) % 360 - 180;
    // 교차로를 직진으로 지나는 경우도 '직진'으로 표시 (음성은 나가지 않음)
    if (Math.abs(d) < STRAIGHT_DEG) return '직진';
    if (Math.abs(d) > UTURN_DEG) return 'U턴';
    return d < 0 ? '좌회전' : '우회전';
  }

  function round10(m) { return Math.round(m / 10) * 10; }

  // ---------- 그래프 ----------
  // data: { nodes: [[lat, lon, degree], ...], edges: [[a, b, length_m], ...] }
  // data: { nodes, edges: [[a, b, length_m, nameIdx]], names, bike_names: [[nameIdx, kind]] }
  // kind: 1 = 자전거전용도로, 2 = 자전거보행자겸용도로 (공공데이터 기준, 도로 이름으로 맞춤)
  function Graph(data) {
    this.nodes = data.nodes;
    var kindByName = {};
    (data.bike_names || []).forEach(function (b) { kindByName[b[0]] = b[1]; });
    this.adj = [];
    for (var i = 0; i < this.nodes.length; i++) this.adj.push([]);
    for (var k = 0; k < data.edges.length; k++) {
      var e = data.edges[k];
      var lane = kindByName[e[3]] || 0;
      this.adj[e[0]].push([e[1], e[2], lane]);
      this.adj[e[1]].push([e[0], e[2], lane]);
    }
  }

  function laneBetween(graph, a, b) {
    var list = graph.adj[a];
    for (var i = 0; i < list.length; i++) if (list[i][0] === b) return list[i][2];
    return 0;
  }

  // 가장 가까운 교차점 찾기 (maxM 밖이면 -1)
  Graph.prototype.nearest = function (lat, lon, maxM) {
    var best = -1, bestD = Infinity;
    var cosLat = Math.cos(toRad(lat));
    for (var i = 0; i < this.nodes.length; i++) {
      var dy = this.nodes[i][0] - lat, dx = (this.nodes[i][1] - lon) * cosLat;
      var d = dx * dx + dy * dy;
      if (d < bestD) { bestD = d; best = i; }
    }
    if (best < 0) return -1;
    var real = hav(lat, lon, this.nodes[best][0], this.nodes[best][1]);
    return real <= (maxM || 300) ? best : -1;
  };

  // 최단 경로 (다익스트라, 이진 힙)
  Graph.prototype.shortestPath = function (s, t) {
    var n = this.nodes.length;
    var dist = new Float64Array(n).fill(Infinity), prev = new Int32Array(n).fill(-1);
    dist[s] = 0;
    var heap = [[0, s]];
    function push(item) {
      heap.push(item);
      var i = heap.length - 1;
      while (i > 0) {
        var p = (i - 1) >> 1;
        if (heap[p][0] <= heap[i][0]) break;
        var tmp = heap[p]; heap[p] = heap[i]; heap[i] = tmp; i = p;
      }
    }
    function pop() {
      var top = heap[0], last = heap.pop();
      if (heap.length) {
        heap[0] = last;
        var i = 0;
        for (;;) {
          var l = i * 2 + 1, r = l + 1, m = i;
          if (l < heap.length && heap[l][0] < heap[m][0]) m = l;
          if (r < heap.length && heap[r][0] < heap[m][0]) m = r;
          if (m === i) break;
          var tmp = heap[m]; heap[m] = heap[i]; heap[i] = tmp; i = m;
        }
      }
      return top;
    }
    while (heap.length) {
      var cur = pop(), d = cur[0], u = cur[1];
      if (d > dist[u]) continue;
      if (u === t) break;
      var edges = this.adj[u];
      for (var k = 0; k < edges.length; k++) {
        var v = edges[k][0];
        var isBike = edges[k][2] > 0;
        var nd = d + edges[k][1] * (isBike ? BIKE_ROAD_COST : OTHER_ROAD_COST);
        if (nd < dist[v]) { dist[v] = nd; prev[v] = u; push([nd, v]); }
      }
    }
    if (!isFinite(dist[t])) return null;
    var path = [];
    for (var x = t; x !== -1; x = prev[x]) path.push(x);
    return path.reverse();
  };

  // ---------- 경로와 안내 문구 ----------
  // 경로 좌표를 [위도, 경도] 배열로 만들고 회전과 안내 목록을 계산
  function buildRoute(graph, path) {
    var coords = path.map(function (n) { return [graph.nodes[n][0], graph.nodes[n][1]]; });
    var cum = [0];
    for (var i = 1; i < coords.length; i++) {
      cum.push(cum[i - 1] + hav(coords[i - 1][0], coords[i - 1][1], coords[i][0], coords[i][1]));
    }
    var total = cum[cum.length - 1];

    // 구간별 자전거도로 종류 거리 (1: 전용도로, 2: 겸용도로)
    var laneM = { 1: 0, 2: 0 };
    for (var m = 0; m < path.length - 1; m++) {
      var lane = laneBetween(graph, path[m], path[m + 1]);
      if (lane) laneM[lane] += cum[m + 1] - cum[m];
    }

    var raw = [];
    for (var j = 1; j < path.length - 1; j++) {
      if (graph.nodes[path[j]][2] < 3) continue;
      var d = direction(coords[j - 1], coords[j], coords[j + 1]);
      raw.push({ dist: cum[j], dir: d, silent: d === '직진' });
    }

    var turns = [];
    function mkTurn(t) { return { dist: t.dist, dir: t.dir, silent: !!t.silent, arrowFrom: Math.max(0, t.dist - NEAR_M) }; }
    raw.forEach(function (t) {
      var last = turns[turns.length - 1];
      if (last && t.dist - last.dist <= MERGE_M) {
        // 가까이 붙은 직진과 회전이 있으면 회전을 남김
        if (last.silent && !t.silent) turns[turns.length - 1] = mkTurn(t);
        return;
      }
      turns.push(mkTurn(t));
    });
    var real = turns.filter(function (t) { return !t.silent; });

    var ins = [];
    var near = real.filter(function (t) { return t.dist < FIRST_M; });
    var spokenNear = near.length ? near[0].dist : null;
    // 직진 교차로를 먼저 지난 뒤에 '곧 회전'을 말하도록 시각 조정 (화면의 다음 교차로와 맞춤)
    function afterStraight(t, at) {
      var p = -1;
      turns.forEach(function (s) { if (s.silent && s.dist < t.dist && s.dist > p) p = s.dist; });
      return Math.min(t.dist, Math.max(at, p + 11));
    }
    real.forEach(function (t) {
      var af = t.arrowFrom;
      if (t.dist < FIRST_M && t.dist !== spokenNear) {
        ins.push({ at: af, kind: 'arrow', text: '', turn: t.dist, dir: t.dir, arrowFrom: af });
        return;
      }
      if (t.dist < FIRST_M) {
        if (t.dist <= NEAR_M) {
          ins.push({ at: afterStraight(t, 0), kind: 'voice', text: '곧 ' + t.dir, turn: t.dist, dir: t.dir, arrowFrom: af });
        } else {
          ins.push({ at: 0, kind: 'voice', text: round10(t.dist) + 'm 앞 ' + t.dir, turn: t.dist, dir: t.dir, arrowFrom: af });
          ins.push({ at: afterStraight(t, t.dist - NEAR_M), kind: 'voice', text: '곧 ' + t.dir, turn: t.dist, dir: t.dir, arrowFrom: af });
        }
        return;
      }
      ins.push({ at: t.dist - FIRST_M, kind: 'voice', text: round10(FIRST_M) + 'm 앞 ' + t.dir, turn: t.dist, dir: t.dir, arrowFrom: af });
      ins.push({ at: afterStraight(t, t.dist - NEAR_M), kind: 'voice', text: '곧 ' + t.dir, turn: t.dist, dir: t.dir, arrowFrom: af });
      ins.push({ at: af, kind: 'arrow', text: '', turn: t.dist, dir: t.dir, arrowFrom: af });
    });
    ins.push({ at: total, kind: 'voice', text: '목적지에 도착했어요', turn: total, dir: '도착', arrowFrom: total });
    ins.sort(function (a, b) { return a.at - b.at; });

    return { coords: coords, cum: cum, total: total, turns: turns, instructions: ins, laneM: laneM };
  }

  // 현재 위치를 경로 위에 투영: 진행 거리(along)와 경로 이탈 거리(off)
  function project(route, lat, lon) {
    var best = { along: 0, off: Infinity, seg: 0 };
    var c = route.coords, cosLat = Math.cos(toRad(lat));
    for (var i = 0; i < c.length - 1; i++) {
      var ax = (c[i][1] - lon) * cosLat * 111320, ay = (c[i][0] - lat) * 110574;
      var bx = (c[i + 1][1] - lon) * cosLat * 111320, by = (c[i + 1][0] - lat) * 110574;
      var dx = bx - ax, dy = by - ay;
      var len2 = dx * dx + dy * dy;
      var t = len2 === 0 ? 0 : Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len2));
      var px = ax + dx * t, py = ay + dy * t;
      var off = Math.sqrt(px * px + py * py);
      if (off < best.off) {
        best = { along: route.cum[i] + (route.cum[i + 1] - route.cum[i]) * t, off: off, seg: i };
      }
    }
    return best;
  }

  // 이탈 판정기: MATCH_OFF_M 이상이 OFF_SEC 이상 이어지면 재탐색 필요
  function OffRouteTracker() { this.since = null; }
  OffRouteTracker.prototype.update = function (off, tsSec) {
    if (off <= MATCH_OFF_M) { this.since = null; return false; }
    if (this.since === null) this.since = tsSec;
    return tsSec - this.since >= OFF_SEC;
  };

  // 현재 진행 거리 기준 다음 교차로 (아직 지나지 않은 것)
  function nextTurn(route, along) {
    for (var i = 0; i < route.turns.length; i++) {
      if (along <= route.turns[i].dist + 10) return route.turns[i];
    }
    return null;
  }

  // 진행 거리 along 지점에서 앞쪽 step(m) 떨어진 지점까지의 방향 (카메라 화살표용)
  function routeBearingAt(route, along, step) {
    var c = route.coords, cum = route.cum;
    var i = 0;
    while (i < cum.length - 2 && cum[i + 1] < along) i++;
    var j = i;
    while (j < cum.length - 1 && cum[j] < along + step) j++;
    if (j === i) j = Math.min(i + 1, c.length - 1);
    return bearing(c[i][0], c[i][1], c[j][0], c[j][1]);
  }

  var api = {
    routeBearingAt: routeBearingAt,
    hav: hav, bearing: bearing, direction: direction,
    Graph: Graph, buildRoute: buildRoute, project: project,
    OffRouteTracker: OffRouteTracker, nextTurn: nextTurn,
    constants: { FIRST_M: FIRST_M, NEAR_M: NEAR_M, MERGE_M: MERGE_M, MATCH_OFF_M: MATCH_OFF_M, OFF_SEC: OFF_SEC }
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.BikeNav = api;
})(typeof window !== 'undefined' ? window : globalThis);
