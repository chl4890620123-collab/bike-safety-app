// 화면과 실제 동작 연결 (설정 → 경로 찾기 → 안내)
(function () {
  'use strict';
  var N = window.BikeNav;
  var $ = function (id) { return document.getElementById(id); };
  var SVG_NS = 'http://www.w3.org/2000/svg';
  var DEFAULT_KMH = 15;
  var END_TOLERANCE_M = 15;

  var G = null, PLACES = [], BOUNDARY = null;
  var state = { start: null, dest: null, destNode: -1 };
  var route = null, along = 0, lastAlong = 0, voices = [];
  var mode = 'idle';            // idle | sim | live
  var muted = false, camOn = false, stream = null;
  var watchId = null, simRaf = null, lastTs = null, tracker = null;
  var startedAt = 0, reroutes = 0;
  var heading = null, compassOn = false, lastFix = null;

  // ---------- 데이터 ----------
  function setStatus(text) { $('status').textContent = text || ''; }

  // ---------- 아이콘 버튼 (글자 대신 그림, 이름은 aria-label로 읽힘) ----------
  var ICON = {
    arrow: '<path d="M12 3 5 12h4v9h6v-9h4z"/>',
    text: '<text x="12" y="18" text-anchor="middle" font-size="16" font-weight="700" stroke="none">가</text>',
    speaker: '<path d="M4 9h4l5-4v14l-5-4H4z"/><path d="M16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
    compass: '<circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="2"/><path d="M15.5 8.5 13 13l-4.5 2.5L11 11z"/>',
    camera: '<path d="M4 7h3l2-2h6l2 2h3v12H4z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><circle cx="12" cy="13" r="3.5" fill="none" stroke="currentColor" stroke-width="2"/>',
    rec: '<circle cx="12" cy="12" r="7" fill="#d63d4a"/>',
    stop: '<rect x="6.5" y="6.5" width="11" height="11" rx="2" fill="#d63d4a"/>'
  };
  var SLASH = '<path d="M4 4l16 16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>';
  // slash: true면 사선을 그어 꺼진 상태를 보여 줌
  function iconBtn(id, name, label, slash) {
    var b = $(id);
    b.innerHTML = '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true" fill="currentColor">' + ICON[name] + (slash ? SLASH : '') + '</svg>';
    b.setAttribute('aria-label', label);
    b.title = label;
  }
  iconBtn('arrow-toggle', 'arrow', '화살표 끄기', false);
  iconBtn('text-toggle', 'text', '글자 끄기', false);
  iconBtn('compass', 'compass', '방향 센서 켜기', true);
  iconBtn('mute', 'speaker', '음성 끄기', false);
  iconBtn('cam-toggle', 'camera', '카메라 켜기', true);
  iconBtn('rec-toggle', 'rec', '녹화 시작', false);

  // 강동구 경계 안에 있는지 확인 (ray casting)
  function inRing(ring, lat, lon) {
    var inside = false;
    for (var i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      // 경계 좌표는 [경도, 위도] 순서
      var xi = ring[i][0], yi = ring[i][1], xj = ring[j][0], yj = ring[j][1];
      if (((yi > lat) !== (yj > lat)) && (lon < (xj - xi) * (lat - yi) / (yj - yi) + xi)) inside = !inside;
    }
    return inside;
  }
  function inGangdong(lat, lon) {
    if (!BOUNDARY) return false;
    return BOUNDARY.rings.some(function (r) { return inRing(r, lat, lon); });
  }

  // 내 위치 등록 목록 (이 기기에 저장)
  function myPlaces() {
    try { return JSON.parse(localStorage.getItem('bikeNav.myPlaces') || '[]'); } catch (e) { return []; }
  }
  function allPlaces() { return PLACES.concat(myPlaces()); }

  // 검색용 이름: 괄호와 그 안의 내용, 공백을 빼고 소문자로 (예: 천호(풍납토성)역 → 천호역)
  function searchKey(s) {
    return String(s).replace(/\([^)]*\)/g, '').replace(/\s+/g, '').toLowerCase();
  }

  Promise.all([
    fetch('data/graph.json').then(function (r) { return r.json(); }),
    fetch('data/places.json').then(function (r) { return r.json(); }),
    fetch('data/gangdong_boundary.json').then(function (r) { return r.json(); })
  ]).then(function (res) {
    G = new N.Graph(res[0]);
    BOUNDARY = res[2];
    PLACES = res[1].filter(function (p) { return inGangdong(p.lat, p.lon); });
    $('load-status').textContent = '강동구 안의 출발지와 도착지를 입력하세요. 목록에서 고르거나 이름을 정확히 적어 주세요.';
    updateFindButton();
  }).catch(function () {
    $('load-status').textContent = '지도 데이터를 불러오지 못했습니다. 네트워크를 확인하고 새로고침하세요.';
  });

  // 위치 오류를 사람이 알 수 있는 말로 바꿈
  function geoErrorText(err) {
    if (!window.isSecureContext) return '위치는 https 주소에서만 쓸 수 있어요. 주소가 https로 시작하는지 확인하세요.';
    var code = err && err.code;
    if (code === 1) return '위치 권한이 꺼져 있어요. 아이폰은 설정 > 개인정보 보호 및 보안 > 위치 서비스에서 Safari를 "앱 사용 중 허용"으로 바꾸세요. 사파리 주소창의 aA > 웹사이트 설정에서도 위치를 허용할 수 있어요.';
    if (code === 2) return '현재 위치를 찾지 못했어요. GPS가 켜져 있고 하늘이 보이는 곳인지 확인하세요.';
    if (code === 3) return '위치 확인 시간이 초과됐어요. 잠시 뒤 다시 눌러 보세요.';
    return '위치를 가져오지 못했어요. (' + (err && err.message ? err.message : '알 수 없는 오류') + ')';
  }

  // ---------- 장소 검색 ----------
  // 장소 이름에 이미 '역', '학교' 등이 들어 있어서 분류 글자는 붙이지 않습니다.
  var CAT = {};

  // 카카오에서 주소·건물 이름을 찾아 강동구 안의 결과만 돌려줌
  function kakaoSearch(q) {
    return loadKakao().then(function (k) {
      return new Promise(function (resolve) {
        var out = [], done = 0;
        var finish = function () { if (++done === 2) resolve(out); };
        var add = function (name, sub, x, y, cat) {
          var lat = parseFloat(y), lon = parseFloat(x);
          if (!isFinite(lat) || !isFinite(lon) || !inGangdong(lat, lon)) return;
          out.push({ name: name, sub: sub || '', lat: lat, lon: lon, cat: cat });
        };
        var S = k.maps.services;
        new S.Geocoder().addressSearch(q, function (res, status) {
          if (status === S.Status.OK) res.slice(0, 5).forEach(function (r) {
            var road = r.road_address && r.road_address.address_name;
            add(road || r.address.address_name, road ? r.address.address_name : '지번', r.x, r.y, 'addr');
          });
          finish();
        });
        new S.Places().keywordSearch(q, function (res, status) {
          if (status === S.Status.OK) res.slice(0, 5).forEach(function (r) {
            add(r.place_name, r.road_address_name || r.address_name, r.x, r.y, 'place');
          });
          finish();
        }, { size: 5 });
      });
    });
  }

  // 지도에 출발·도착 표시를 옮기고 지도 중심을 맞춤
  function placeSetupMarker(field, place) {
    loadKakao().then(function (k) {
      if (!SETUP.map) return;
      var pos = new k.maps.LatLng(place.lat, place.lon);
      if (SETUP.markers[field]) SETUP.markers[field].setMap(null);
      SETUP.markers[field] = new k.maps.Marker({ position: pos, map: SETUP.map, title: field === 'start' ? '출발' : '도착' });
      SETUP.map.setCenter(pos);
    }, function () { /* 지도 없이도 입력은 동작 */ });
  }

  function addSuggestItem(list, p, sub, choose) {
    var li = document.createElement('li');
    var b = document.createElement('button');
    b.type = 'button';
    var name = document.createElement('span');
    name.textContent = p.name;
    var cat = document.createElement('span');
    cat.className = 'cat';
    cat.textContent = sub || '';
    b.appendChild(name); b.appendChild(cat);
    b.addEventListener('click', function () { choose(p); });
    li.appendChild(b); list.appendChild(li);
  }

  function setupSuggest(inputId, listId, chosenId, field) {
    var input = $(inputId), list = $(listId);
    var seq = 0;   // 입력이 바뀌면 이전 검색 결과는 버림
    var choose = function (p) {
      state[field] = p;
      input.value = p.name;
      $(chosenId).textContent = '선택: ' + p.name;
      list.hidden = true;
      if (p.lat != null) placeSetupMarker(field, p);
      updateFindButton();
    };
    input.addEventListener('input', function () {
      var raw = input.value.trim();
      var q = raw.toLowerCase();
      var mine = ++seq;
      if (state[field] && state[field].name !== raw) {
        state[field] = null; $(chosenId).textContent = '';
      }
      if (field === 'start') input.removeAttribute('aria-invalid');
      list.innerHTML = '';
      if (!q) { list.hidden = true; updateFindButton(); return; }
      var hits = allPlaces().filter(function (p) { return searchKey(p.name).indexOf(searchKey(q)) !== -1 || p.name.toLowerCase().indexOf(q) !== -1; })
        .sort(function (a, b) { return (b.cat === 'station') - (a.cat === 'station') || a.name.length - b.name.length; })
        .slice(0, 8);
      hits.forEach(function (p) { addSuggestItem(list, p, CAT[p.cat] || '', choose); });
      list.hidden = hits.length === 0;
      updateFindButton();
      // 목록에 없는 주소나 건물은 카카오에서 찾아 아래에 덧붙임
      if (raw.length < 2) return;
      kakaoSearch(raw).then(function (found) {
        if (mine !== seq) return;
        found.forEach(function (p) { addSuggestItem(list, p, p.sub, choose); });
        if (!list.children.length) {
          var li = document.createElement('li');
          li.className = 'cat';
          li.textContent = '강동구 안에서 찾지 못했어요. 주소를 다시 적거나 지도를 누르세요.';
          list.appendChild(li);
        }
        list.hidden = list.children.length === 0;
      }, function () {
        if (mine === seq) $('setup-error').textContent = '주소 검색을 쓸 수 없어요. 지도 키와 인터넷 연결을 확인하세요.';
      });
    });
  }
  setupSuggest('start-input', 'start-suggest', 'start-chosen', 'start');
  setupSuggest('dest-input', 'dest-suggest', 'dest-chosen', 'dest');

  function updateFindButton() {
    // 버튼은 항상 누를 수 있게 두고, 누르면 빠진 것을 알려 줌
    $('find').disabled = false;
  }
  $('start-input').addEventListener('input', updateFindButton);
  $('dest-input').addEventListener('input', updateFindButton);

  // 목록에서 고르지 않고 이름만 적었을 때 장소를 찾아 줌
  function resolvePlace(text) {
    var q = text.trim().toLowerCase();
    if (!q) return null;
    var k = searchKey(q);
    var list = allPlaces();
    var exact = list.find(function (p) { return p.name.toLowerCase() === q || searchKey(p.name) === k; });
    if (exact) return exact;
    var partial = list.filter(function (p) { return searchKey(p.name).indexOf(k) !== -1 || p.name.toLowerCase().indexOf(q) !== -1; });
    partial.sort(function (a, b) { return (b.cat === 'station') - (a.cat === 'station') || a.name.length - b.name.length; });
    return partial[0] || null;
  }

  // 현재 위치를 출발지로
  $('use-here').addEventListener('click', function () {
    if (!navigator.geolocation) { $('setup-error').textContent = '이 기기에서는 위치 정보를 쓸 수 없습니다.'; return; }
    $('setup-error').textContent = '';
    navigator.geolocation.getCurrentPosition(function (pos) {
      var lat = pos.coords.latitude, lon = pos.coords.longitude;
      if (!G) { $('setup-error').textContent = '지도 데이터를 아직 불러오는 중입니다.'; return; }
      if (!inGangdong(lat, lon)) {
        $('setup-error').textContent = '현재 위치가 강동구 밖입니다. 강동구 안에서만 안내할 수 있어요.';
        return;
      }
      // 좌표 대신 주소로 보여 줌 (카카오 주소 변환, 실패하면 '현재 위치')
      var finish = function (addr) {
        var label = addr || '현재 위치';
        var mine = { name: label, lat: Math.round(lat * 1e6) / 1e6, lon: Math.round(lon * 1e6) / 1e6, cat: 'mine' };
        var saved = myPlaces().filter(function (p) { return p.name !== label; });
        saved.unshift(mine);
        localStorage.setItem('bikeNav.myPlaces', JSON.stringify(saved.slice(0, 5)));
        state.start = mine;
        showMyPos(mine.lat, mine.lon);
        $('start-input').value = label;
        $('start-chosen').textContent = '현재 위치: ' + label;
        $('start-suggest').hidden = true;
        $('setup-error').textContent = '';
        updateFindButton();
      };
      loadKakao().then(function (k) {
        var geocoder = new k.maps.services.Geocoder();
        geocoder.coord2Address(lon, lat, function (res, status) {
          var ok = status === k.maps.services.Status.OK && res && res[0];
          var addr = ok ? (res[0].road_address ? res[0].road_address.address_name : res[0].address.address_name) : '';
          finish(addr);
        });
      }, function () { finish(''); });
    }, function (err) {
      $('setup-error').textContent = geoErrorText(err);
    }, { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 });
  });

  // ---------- 경로 찾기 ----------
  // fromRemote: 카카오 주소 검색 뒤에 다시 불린 경우 (무한 반복 방지)
  function findRoute(fromRemote) {
    var err = $('setup-error');
    err.textContent = '';
    if (!G) { err.textContent = '지도 데이터를 아직 불러오는 중입니다. 잠시 후 다시 누르세요.'; return; }
    if (!$('start-input').value.trim()) { err.textContent = '출발지를 입력하거나 현재 위치를 누르세요.'; return; }
    if (!$('dest-input').value.trim()) { err.textContent = '도착지를 입력하세요.'; return; }
    if (!state.start || state.start.name !== $('start-input').value.trim()) {
      state.start = resolvePlace($('start-input').value);
      if (state.start) $('start-chosen').textContent = '선택: ' + state.start.name;
    }
    if (!state.dest || state.dest.name !== $('dest-input').value.trim()) {
      state.dest = resolvePlace($('dest-input').value);
      if (state.dest) $('dest-chosen').textContent = '선택: ' + state.dest.name;
    }
    if (!fromRemote && (!state.start || !state.dest)) {
      // 목록에 없는 주소는 카카오에서 찾아 본 뒤 다시 시도
      err.textContent = '주소를 찾는 중입니다…';
      var lookup = function (field) {
        var id = field + '-input';
        if (state[field]) return Promise.resolve();
        return kakaoSearch($(id).value.trim()).then(function (found) {
          if (!found.length) return;
          state[field] = found[0];
          $(id).value = found[0].name;
          $(field + '-chosen').textContent = '선택: ' + found[0].name;
          placeSetupMarker(field, found[0]);
        }, function () {});
      };
      Promise.all([lookup('start'), lookup('dest')]).then(function () { findRoute(true); });
      return;
    }
    if (!state.start || !state.dest) {
      err.textContent = '장소를 찾지 못했어요. 목록에서 고르거나 역·도로 이름을 적어 주세요. 예: 천호(풍납토성)역, 고덕로98길';
      return;
    }
    if (!inGangdong(state.start.lat, state.start.lon) || !inGangdong(state.dest.lat, state.dest.lon)) {
      err.textContent = '출발지와 도착지는 모두 강동구 안이어야 합니다.';
      return;
    }
    var s = G.nearest(state.start.lat, state.start.lon, 800);
    var t = G.nearest(state.dest.lat, state.dest.lon, 800);
    if (s < 0 || t < 0) {
      err.textContent = '강동구 안의 출발지와 도착지만 안내할 수 있어요.';
      return;
    }
    if (s === t) { err.textContent = '출발지와 도착지가 같은 곳입니다.'; return; }
    var path = G.shortestPath(s, t);
    if (!path) { err.textContent = '이 두 곳을 잇는 자전거 경로를 찾지 못했어요.'; return; }
    state.destNode = t;
    route = N.buildRoute(G, path);
    along = 0; lastAlong = 0; reroutes = 0;
    resetVoices();
    showView('guide');
    $('title').textContent = '교차로 안내';
    $('back').hidden = false;
    drawMap();
    renderNow();
    setStatus('안내 방식을 고르세요. 실제 위치는 위치 권한이 필요합니다.');
    $('log').textContent = '';
  }

  var currentView = 'setup';
  function showView(name) {
    ['login', 'setup', 'guide', 'settings'].forEach(function (v) { $('view-' + v).hidden = v !== name; });
    if (name !== 'settings') currentView = name;
    $('settings-btn').hidden = name === 'settings' || name === 'login';
    $('back').hidden = name !== 'guide';
    if (name === 'login') {
      $('title').textContent = '로그인';
      initKakaoLogin();
    } else if (name === 'setup') {
      stopAll();
      $('title').textContent = '목적지 설정';
      initSetupMap();
    } else if (name === 'guide') {
      $('title').textContent = '교차로 안내';
      showTab('go');
    } else {
      $('title').textContent = '화면 설정';
    }
  }
  $('back').addEventListener('click', function () { showView('setup'); });

  // ---------- 카카오 로그인 (JavaScript 키만 사용, 시크릿·REST 키는 웹에 넣지 않음) ----------
  var USER_KEY = 'bikeNav.user';
  function loggedInUser() {
    try { return JSON.parse(localStorage.getItem(USER_KEY) || 'null'); } catch (e) { return null; }
  }
  function loginNote(msg) { $('login-note').textContent = msg; }
  function initKakaoLogin() {
    var user = loggedInUser();
    $('login-next').hidden = !user;
    $('kakao-login').hidden = !!user;
    if (user) { loginNote(user.nickname + '님, 로그인되어 있어요.'); return; }
    loginNote('');
    if (!window.Kakao) { loginNote('카카오 로그인을 불러오지 못했어요. 네트워크를 확인해 주세요.'); return; }
    var key = kakaoKey();
    if (!key) { loginNote('카카오 키가 설정되지 않았어요 (web/config.js).'); return; }
    if (!Kakao.isInitialized()) Kakao.init(key);
  }
  $('kakao-login').addEventListener('click', function () {
    if (!window.Kakao || !Kakao.isInitialized()) { initKakaoLogin(); return; }
    Kakao.Auth.login({
      success: function () {
        Kakao.API.request({
          url: '/v2/user/me',
          success: function (res) {
            var nick = (res.kakao_account && res.kakao_account.profile && res.kakao_account.profile.nickname) || '카카오 사용자';
            try { localStorage.setItem(USER_KEY, JSON.stringify({ nickname: nick })); } catch (e) { /* 무시 */ }
            showView('setup');
          },
          fail: function () { loginNote('내 정보를 가져오지 못했어요. 다시 시도해 주세요.'); }
        });
      },
      fail: function () { loginNote('로그인이 취소되었거나 실패했어요.'); }
    });
  });
  $('login-next').addEventListener('click', function () { showView('setup'); });
  $('logout-btn').addEventListener('click', function () {
    try { localStorage.removeItem(USER_KEY); } catch (e) { /* 무시 */ }
    if (window.Kakao && Kakao.Auth && Kakao.Auth.getAccessToken && Kakao.Auth.getAccessToken()) Kakao.Auth.logout(function () {});
    showView('login');
  });
  $('settings-btn').addEventListener('click', function () { showView('settings'); });
  $('settings-close').addEventListener('click', function () { showView(currentView); });

  // ---------- 지도에서 출발지·도착지 고르기 ----------
  var SETUP = { map: null, markers: { start: null, dest: null } };
  var pickTarget = 'dest';

  function setPick(t) {
    pickTarget = t;
    $('pick-start').setAttribute('aria-pressed', String(t === 'start'));
    $('pick-dest').setAttribute('aria-pressed', String(t === 'dest'));
  }
  $('pick-start').addEventListener('click', function () { setPick('start'); });
  $('pick-dest').addEventListener('click', function () { setPick('dest'); });

  function nearestPlace(lat, lon, maxM) {
    var best = null, bd = maxM;
    allPlaces().forEach(function (p) {
      var d = Math.hypot((p.lat - lat) * 111000, (p.lon - lon) * 88400);
      if (d < bd) { bd = d; best = p; }
    });
    return best;
  }

  function pickAt(k, lat, lon) {
    var err = $('setup-error');
    err.textContent = '';
    if (!inGangdong(lat, lon)) { err.textContent = '강동구 밖은 고를 수 없어요. 강동구 안을 눌러 주세요.'; return; }
    var near = nearestPlace(lat, lon, 150);
    var place = near ? { name: near.name, lat: near.lat, lon: near.lon } : { name: '지도에서 고른 곳', lat: lat, lon: lon };
    state[pickTarget] = place;
    $(pickTarget + '-input').value = place.name;
    $(pickTarget + '-chosen').textContent = '선택: ' + place.name;
    if (SETUP.markers[pickTarget]) SETUP.markers[pickTarget].setMap(null);
    SETUP.markers[pickTarget] = new k.maps.Marker({
      position: new k.maps.LatLng(place.lat, place.lon), map: SETUP.map,
      title: pickTarget === 'start' ? '출발' : '도착'
    });
  }

  // 내 위치를 지도에 표시 (길찾기를 누를 때마다 갱신)
  function showMyPos(lat, lon) {
    if (!SETUP.k || !SETUP.map) return;
    var pos = new SETUP.k.maps.LatLng(lat, lon);
    if (SETUP.me) SETUP.me.setPosition(pos);
    else SETUP.me = new SETUP.k.maps.Marker({ position: pos, map: SETUP.map, title: '내 위치' });
  }

  // 길찾기: 내 위치를 새로 받아 지도에 찍고, 출발지가 '현재 위치'면 그 좌표로 다시 계산
  $('find').addEventListener('click', function () {
    var err = $('setup-error');
    if (!navigator.geolocation) { findRoute(false); return; }
    navigator.geolocation.getCurrentPosition(function (pos) {
      var lat = pos.coords.latitude, lon = pos.coords.longitude;
      if (inGangdong(lat, lon)) {
        showMyPos(lat, lon);
        if (state.start && state.start.cat === 'mine') {
          state.start = { name: state.start.name, lat: lat, lon: lon, cat: 'mine' };
        }
      }
      findRoute(false);
    }, function () {
      // 위치를 못 받으면 저장된 출발지로 계산 (오류 범위 안에서 가장 가까운 도로로 맞춤)
      if (state.start && state.start.cat === 'mine') {
        err.textContent = '현재 위치를 받지 못해 마지막으로 확인한 위치로 계산합니다.';
      }
      findRoute(false);
    }, { enableHighAccuracy: true, timeout: 8000, maximumAge: 5000 });
  });

  // 출발지와 도착지 바꾸기
  $('swap').addEventListener('click', function () {
    var a = $('start-input'), b = $('dest-input');
    var t = a.value; a.value = b.value; b.value = t;
    var ts = state.start; state.start = state.dest; state.dest = ts;
    $('start-chosen').textContent = state.start ? '선택: ' + state.start.name : '';
    $('dest-chosen').textContent = state.dest ? '선택: ' + state.dest.name : '';
    $('start-suggest').hidden = true; $('dest-suggest').hidden = true;
    ['start', 'dest'].forEach(function (f) {
      if (SETUP.markers[f]) { SETUP.markers[f].setMap(null); SETUP.markers[f] = null; }
      if (state[f]) placeSetupMarker(f, state[f]);
    });
    $('setup-error').textContent = '';
  });

  function initSetupMap() {
    var el = $('setup-map');
    if (!kakaoKey()) {
      el.hidden = true;
      $('setup-note').textContent = '카카오 지도 키가 없어 지도에서 고를 수 없어요. 장소 이름을 입력하세요.';
      return;
    }
    loadKakao().then(function (k) {
      el.hidden = false;
      SETUP.k = k;
      if (!SETUP.map) {
        SETUP.map = new k.maps.Map(el, { center: new k.maps.LatLng(37.5301, 127.1238), level: 6 });
        k.maps.event.addListener(SETUP.map, 'click', function (e) {
          pickAt(k, e.latLng.getLat(), e.latLng.getLng());
        });
      }
      SETUP.map.relayout();
    }, function () {
      el.hidden = true;
      $('setup-note').textContent = '카카오 지도를 불러오지 못했어요. 장소 이름을 입력하세요.';
    });
  }

  // ---------- 화면 설정 (저장됨) ----------
  var PREF_KEY = 'bikeNav.prefs';
  var DEFAULT_PREFS = { arrowPct: 100, textPct: 100, voice: true, showArrow: true, showText: true, mapView: '3d' };
  var prefs = Object.assign({}, DEFAULT_PREFS);
  try { Object.assign(prefs, JSON.parse(localStorage.getItem(PREF_KEY) || '{}')); } catch (e) { /* 무시 */ }
  function clampPct(v, min, max) { return Math.min(max, Math.max(min, Math.round(v))); }
  prefs.arrowPct = clampPct(prefs.arrowPct, 50, 200);
  prefs.textPct = clampPct(prefs.textPct, 50, 200);
  if (prefs.mapView !== 'first') prefs.mapView = '3d';

  function applyPrefs() {
    document.documentElement.style.setProperty('--arrow-px', (112 * prefs.arrowPct / 100) + 'px');
    ['.turn-card', '.arrow-bar', '.log', '.steps-box', '.camera .overlay'].forEach(function (sel) {
      document.querySelectorAll(sel).forEach(function (e) { e.style.zoom = prefs.textPct / 100; });
    });
    document.body.classList.toggle('hide-arrow', !prefs.showArrow);
    document.body.classList.toggle('hide-text', !prefs.showText);
    iconBtn('arrow-toggle', 'arrow', prefs.showArrow ? '화살표 끄기' : '화살표 켜기', !prefs.showArrow);
    iconBtn('text-toggle', 'text', prefs.showText ? '글자 끄기' : '글자 켜기', !prefs.showText);
    muted = !prefs.voice;
    if (muted && 'speechSynthesis' in window) window.speechSynthesis.cancel();
    iconBtn('mute', 'speaker', muted ? '음성 켜기' : '음성 끄기', muted);
    $('arrow-pct').textContent = prefs.arrowPct + '%';
    $('text-pct').textContent = prefs.textPct + '%';
    document.querySelectorAll('[data-voice]').forEach(function (b) { b.setAttribute('aria-pressed', String((b.dataset.voice === 'on') === prefs.voice)); });
    document.querySelectorAll('[data-pref]').forEach(function (b) { b.setAttribute('aria-pressed', String((b.dataset.value === 'on') === !!prefs[b.dataset.pref])); });
    document.querySelectorAll('[data-mapview]').forEach(function (b) { b.setAttribute('aria-pressed', String(b.dataset.mapview === prefs.mapView)); });
  }
  $('arrow-toggle').addEventListener('click', function () { prefs.showArrow = !prefs.showArrow; savePrefs(); applyPrefs(); });
  $('text-toggle').addEventListener('click', function () { prefs.showText = !prefs.showText; savePrefs(); applyPrefs(); });

  // 안내 화면을 탭으로 나눠 보기 (휴대폰 한 화면에 맞춤)
  function showTab(name) {
    document.querySelectorAll('#view-guide [data-tab]').forEach(function (s) { s.hidden = s.dataset.tab !== name; });
    document.querySelectorAll('#view-guide [data-show]').forEach(function (b) { b.setAttribute('aria-selected', String(b.dataset.show === name)); });
    // 지도 탭은 숨겨진 상태에서 그려져 크기가 0이므로, 보일 때 다시 맞춤
    if (name === 'map' && prefs.mapView === 'first' && route) drawFirstPerson(currentAlong);
    if (name === 'map' && KAKAO.map) {
      KAKAO.map.relayout();
      if (KAKAO.bounds) KAKAO.map.setBounds(KAKAO.bounds, 40, 40, 40, 40);
    }
  }
  document.querySelectorAll('#view-guide [data-show]').forEach(function (b) {
    b.addEventListener('click', function () { showTab(b.dataset.show); });
  });

  function savePrefs() { try { localStorage.setItem(PREF_KEY, JSON.stringify(prefs)); } catch (e) { /* 무시 */ } }
  // 크기는 퍼센트로 +10%, -10% 조절 (화살표 50~200%, 글자 80~200%)
  document.querySelectorAll('[data-step]').forEach(function (b) {
    b.addEventListener('click', function () {
      var d = Number(b.dataset.d);
      if (b.dataset.step === 'arrow') prefs.arrowPct = clampPct(prefs.arrowPct + d, 50, 200);
      else prefs.textPct = clampPct(prefs.textPct + d, 50, 200);
      savePrefs(); applyPrefs();
    });
  });
  document.querySelectorAll('[data-reset]').forEach(function (b) {
    b.addEventListener('click', function () {
      if (b.dataset.reset === 'arrow') prefs.arrowPct = 100; else prefs.textPct = 100;
      savePrefs(); applyPrefs();
    });
  });
  document.querySelectorAll('[data-voice]').forEach(function (b) {
    b.addEventListener('click', function () { prefs.voice = b.dataset.voice === 'on'; savePrefs(); applyPrefs(); });
  });
  document.querySelectorAll('[data-pref]').forEach(function (b) {
    b.addEventListener('click', function () { prefs[b.dataset.pref] = b.dataset.value === 'on'; savePrefs(); applyPrefs(); });
  });
  // 지도 시점: 3인칭(카카오 지도) / 1인칭(운전 화면)
  document.querySelectorAll('[data-mapview]').forEach(function (b) {
    b.addEventListener('click', function () {
      prefs.mapView = b.dataset.mapview; savePrefs(); applyPrefs();
      if (route) drawMap();
    });
  });
  // 초기화: 기본값으로 되돌리고, 설정을 열기 전 화면으로 돌아감
  $('reset-btn').addEventListener('click', function () {
    prefs = Object.assign({}, DEFAULT_PREFS);
    savePrefs(); applyPrefs();
    if (route) drawMap();
    showView(currentView);
  });

  // ---------- 지도와 화살표 ----------
  // ---------- 카카오 지도 ----------
  var KAKAO = { ready: null, map: null, me: null, polyline: null, markers: [] };

  function kakaoKey() {
    var cfg = window.APP_CONFIG || {};
    var key = cfg.KAKAO_API || '';
    return key && key.indexOf('YOUR_') !== 0 ? key : '';
  }

  function loadKakao() {
    if (KAKAO.ready) return KAKAO.ready;
    var key = kakaoKey();
    KAKAO.ready = new Promise(function (resolve, reject) {
      if (!key) { reject(new Error('no-key')); return; }
      var sc = document.createElement('script');
      sc.src = 'https://dapi.kakao.com/v2/maps/sdk.js?appkey=' + encodeURIComponent(key) + '&autoload=false&libraries=services';
      sc.onload = function () {
        if (!window.kakao || !window.kakao.maps) { reject(new Error('sdk')); return; }
        window.kakao.maps.load(function () { resolve(window.kakao); });
      };
      sc.onerror = function () { reject(new Error('sdk-load')); };
      document.head.appendChild(sc);
    });
    KAKAO.ready.catch(function () { KAKAO.ready = null; });
    return KAKAO.ready;
  }

  function drawKakao(k) {
    var el = $('kakao-map');
    // 먼저 보이게 해야 지도 크기가 잡힘
    el.hidden = false;
    setShown('map', false);
    var c = route.coords;
    var path = c.map(function (p) { return new k.maps.LatLng(p[0], p[1]); });
    if (!KAKAO.map) {
      KAKAO.map = new k.maps.Map(el, { center: path[Math.floor(path.length / 2)], level: 5 });
    }
    KAKAO.map.relayout();
    if (KAKAO.polyline) KAKAO.polyline.setMap(null);
    KAKAO.markers.forEach(function (m) { m.setMap(null); });
    KAKAO.markers = [];
    if (KAKAO.overlays) KAKAO.overlays.forEach(function (o) { o.setMap(null); });
    KAKAO.overlays = [];
    KAKAO.polyline = new k.maps.Polyline({
      path: path, strokeWeight: 6, strokeColor: '#256ef4', strokeOpacity: 0.9, strokeStyle: 'solid'
    });
    KAKAO.polyline.setMap(KAKAO.map);
    KAKAO.markers.push(new k.maps.Marker({ position: path[0], map: KAKAO.map, title: '출발' }));
    KAKAO.markers.push(new k.maps.Marker({ position: path[path.length - 1], map: KAKAO.map, title: '도착' }));
    var meStart = state.start && state.start.cat === 'mine' ? new k.maps.LatLng(state.start.lat, state.start.lon) : path[0];
    KAKAO.me = new k.maps.Marker({ position: meStart, map: KAKAO.map, title: '내 위치' });
    KAKAO.markers.push(KAKAO.me);
    route.turns.forEach(function (t) {
      var pt = pointAt(t.dist);
      var el = document.createElement('div');
      el.className = 'turn-tag';
      el.textContent = t.dir + ' ' + Math.round(t.dist) + 'm';
      KAKAO.overlays.push(new k.maps.CustomOverlay({ position: new k.maps.LatLng(pt[0], pt[1]), content: el, yAnchor: 1.6, map: KAKAO.map }));
    });
    var bounds = new k.maps.LatLngBounds();
    path.forEach(function (ll) { bounds.extend(ll); });
    KAKAO.bounds = bounds;
    KAKAO.map.setBounds(bounds, 40, 40, 40, 40);
    $('map-note').textContent = '파란 선: 추천 자전거 경로 · 빨간 점: 도착 · 말풍선: 다음 교차로';
  }

  // SVG 요소는 hidden 속성 대신 속성을 직접 바꿔야 확실히 보이고 숨겨진다
  function setShown(id, shown) { $(id).toggleAttribute('hidden', !shown); }

  function drawMap() {
    if (!route) return;
    if (prefs.mapView === 'first') {
      $('kakao-map').hidden = true;
      setShown('map', false);
      setShown('fp-view', true);
      $('map-note').textContent = '1인칭: 진행 방향이 위로 향합니다. 파란 띠: 추천 자전거 도로';
      drawFirstPerson(currentAlong);
      return;
    }
    setShown('fp-view', false);
    loadKakao().then(function (k) {
      drawKakao(k);
    }, function () {
      $('kakao-map').hidden = true;
      setShown('map', true);
      $('map-note').textContent = '카카오 지도를 쓸 수 없어 선 그림으로 표시합니다 (키 또는 도메인 확인).';
      drawSvgMap();
    });
  }

  function drawSvgMap() {
    var svg = $('map');
    svg.innerHTML = '';
    var c = route.coords;
    var lats = c.map(function (p) { return p[0]; }), lons = c.map(function (p) { return p[1]; });
    var minLat = Math.min.apply(null, lats), maxLat = Math.max.apply(null, lats);
    var minLon = Math.min.apply(null, lons), maxLon = Math.max.apply(null, lons);
    var kx = Math.cos((minLat + maxLat) / 2 * Math.PI / 180);
    var span = Math.max((maxLon - minLon) * kx, maxLat - minLat) || 1;
    var pad = 24, size = 300 - pad * 2;
    function xy(p) {
      return [pad + (p[1] - minLon) * kx / span * size, 300 - pad - (p[0] - minLat) / span * size];
    }
    var pts = c.map(xy);
    var line = document.createElementNS(SVG_NS, 'polyline');
    line.setAttribute('points', pts.map(function (p) { return p.join(','); }).join(' '));
    line.setAttribute('fill', 'none'); line.setAttribute('stroke', '#256ef4');
    line.setAttribute('stroke-width', '6'); line.setAttribute('stroke-linejoin', 'round');
    svg.appendChild(line);
    // 출발과 도착 표시
    [[pts[0], '#228738'], [pts[pts.length - 1], '#d63d4a']].forEach(function (pair) {
      var m = document.createElementNS(SVG_NS, 'circle');
      m.setAttribute('cx', pair[0][0]); m.setAttribute('cy', pair[0][1]); m.setAttribute('r', '7');
      m.setAttribute('fill', pair[1]); m.setAttribute('stroke', '#fff'); m.setAttribute('stroke-width', '2');
      svg.appendChild(m);
    });
    var dot = document.createElementNS(SVG_NS, 'circle');
    dot.id = 'me'; dot.setAttribute('r', '9'); dot.setAttribute('fill', '#1e2124');
    dot.setAttribute('stroke', '#fff'); dot.setAttribute('stroke-width', '3');
    svg.appendChild(dot);
    route.mapXY = xy;
    route.mapPts = pts;
    setDot(0, route.coords[0]);
  }

  var currentAlong = 0;
  function setDot(along, latlon) {
    if (!route) return;
    currentAlong = along;
    if (prefs.mapView === 'first') { drawFirstPerson(along); return; }
    if (KAKAO.me) {
      var kk = window.kakao;
      var ll = new kk.maps.LatLng(latlon[0], latlon[1]);
      KAKAO.me.setPosition(ll);
      if (mode === 'live' && KAKAO.map) KAKAO.map.panTo(ll);
      return;
    }
    if (!route.mapXY) return;
    var p = route.mapXY(latlon);
    var d = $('me');
    if (d) { d.setAttribute('cx', p[0]); d.setAttribute('cy', p[1]); }
  }

  // 진행 거리에 해당하는 위치 (시뮬레이션용)
  function pointAt(d) {
    var cum = route.cum, c = route.coords;
    if (d <= 0) return c[0];
    if (d >= route.total) return c[c.length - 1];
    var i = 0;
    while (i < cum.length - 2 && cum[i + 1] < d) i++;
    var seg = cum[i + 1] - cum[i] || 1;
    var t = (d - cum[i]) / seg;
    return [c[i][0] + (c[i + 1][0] - c[i][0]) * t, c[i][1] + (c[i + 1][1] - c[i][1]) * t];
  }

  // 1인칭 운전 화면: 진행 방향을 위로 두고, 앞쪽 경로를 원근감 있게 그림
  function drawFirstPerson(along) {
    var svg = $('fp-view');
    if (!route || !svg) return;
    var W = 360, H = 300, horizon = 120, f = 260, camH = 1.6, roadHalf = 2.5;
    var here = pointAt(along);
    var lat0 = here[0] * Math.PI / 180;
    var mPerLat = 110574, mPerLon = 111320 * Math.cos(lat0);
    var ahead = pointAt(Math.min(route.total, along + 10));
    var dE = (ahead[1] - here[1]) * mPerLon, dN = (ahead[0] - here[0]) * mPerLat;
    if (Math.abs(dE) + Math.abs(dN) < 0.01) { // 거의 멈춰 있으면 경로의 다음 구간 방향 사용
      var ahead2 = pointAt(Math.min(route.total, along + 40));
      dE = (ahead2[1] - here[1]) * mPerLon; dN = (ahead2[0] - here[0]) * mPerLat;
    }
    var th = Math.atan2(dE, dN); // 북쪽 0, 동쪽 90도
    var sinT = Math.sin(th), cosT = Math.cos(th);

    // 경로 위의 점을 화면 좌표로 바꾸기
    function project(latlon, halfOffset) {
      var e = (latlon[1] - here[1]) * mPerLon, n = (latlon[0] - here[0]) * mPerLat;
      var fwd = e * sinT + n * cosT;            // 진행 방향 거리
      var right = e * cosT - n * sinT + (halfOffset || 0); // 오른쪽 거리
      if (fwd < 3) return null;
      return [W / 2 + f * right / fwd, horizon + f * camH / fwd];
    }
    var left = [], rightPts = [];
    for (var s = 0; s <= 260; s += 4) {
      var at = Math.min(route.total, along + s);
      var q = pointAt(at);
      var pl = project(q, -roadHalf), pr = project(q, roadHalf);
      if (pl && pr) { left.push(pl); rightPts.unshift(pr); }
      if (at >= route.total) break;
    }
    var poly = left.concat(rightPts);
    var svgNs = 'http://www.w3.org/2000/svg';
    function el(tag, attrs, text) {
      var n = document.createElementNS(svgNs, tag);
      Object.keys(attrs).forEach(function (k) { n.setAttribute(k, attrs[k]); });
      if (text != null) n.textContent = text;
      return n;
    }
    svg.innerHTML = '';
    svg.appendChild(el('rect', { x: 0, y: 0, width: W, height: horizon, fill: '#cfe6f7' }));
    svg.appendChild(el('rect', { x: 0, y: horizon, width: W, height: H - horizon, fill: '#c3d3b0' }));
    if (poly.length > 2) {
      svg.appendChild(el('polygon', {
        points: poly.map(function (p) { return p[0].toFixed(1) + ',' + p[1].toFixed(1); }).join(' '),
        fill: '#3b7be0', opacity: '0.92'
      }));
    }
    // 도로 중앙선 (점선)
    var center = [];
    for (var c = 0; c <= 260; c += 4) {
      var pc = project(pointAt(Math.min(route.total, along + c)), 0);
      if (pc) center.push(pc);
    }
    if (center.length > 1) {
      svg.appendChild(el('polyline', {
        points: center.map(function (p) { return p[0].toFixed(1) + ',' + p[1].toFixed(1); }).join(' '),
        fill: 'none', stroke: '#ffffff', 'stroke-width': '2', 'stroke-dasharray': '8 8', opacity: '0.8'
      }));
    }
    // 다음 교차로(직진 제외) 표시
    var next = null;
    route.turns.some(function (t) { if (!t.silent && t.dist >= along - 5) { next = t; return true; } return false; });
    // 1인칭 문구: "200m 앞, 오른쪽으로" / 가까우면 "지금 오른쪽으로"
    var SIDE = { '좌회전': '왼쪽으로', '우회전': '오른쪽으로', 'U턴': '유턴', '직진': '직진' };
    var title, sub;
    if (next) {
      var dNext = Math.max(0, Math.round(next.dist - along));
      var side = SIDE[next.dir] || next.dir;
      title = dNext <= 30 ? '지금 ' + side : dNext + 'm 앞, ' + side;
      sub = '도착까지 ' + fmtRemain(Math.max(0, route.total - along));
    } else {
      title = '목적지가 가까워요';
      sub = '도착까지 ' + fmtRemain(Math.max(0, route.total - along));
    }
    svg.appendChild(el('rect', { x: 0, y: 0, width: W, height: 56, fill: '#1e2124', opacity: '0.9' }));
    if (next && ARROWS[next.dir]) {
      svg.appendChild(el('path', {
        d: ARROWS[next.dir], transform: 'translate(12,6) scale(0.4)', fill: 'none',
        stroke: '#fff', 'stroke-width': 12, 'stroke-linecap': 'round', 'stroke-linejoin': 'round'
      }));
    }
    svg.appendChild(el('text', { x: next ? 66 : W / 2, y: 30, 'text-anchor': next ? 'start' : 'middle', fill: '#fff', 'font-size': '21', 'font-weight': '700' }, title));
    svg.appendChild(el('text', { x: next ? 66 : W / 2, y: 49, 'text-anchor': next ? 'start' : 'middle', fill: '#c9d6e8', 'font-size': '13' }, sub));
    // 내 위치 (화면 아래 가운데)
    svg.appendChild(el('circle', { cx: W / 2, cy: H - 22, r: 9, fill: '#1e2124', stroke: '#fff', 'stroke-width': 3 }));
  }

  var ARROWS = {
    '좌회전': 'M80 96 V52 H40 M58 30 L34 52 L58 74',
    '우회전': 'M40 96 V52 H80 M62 30 L86 52 L62 74',
    'U턴': 'M44 96 V46 Q44 22 62 22 Q80 22 80 46 V96 M64 76 L80 96 L96 76',
    '직진': 'M60 100 V24 M38 46 L60 24 L82 46'
  };
  function drawArrow(svg, dir) {
    var d = ARROWS[dir] || ARROWS['직진'];
    svg.innerHTML = '<path d="' + d + '" fill="none" stroke="#256ef4" stroke-width="14" stroke-linecap="round" stroke-linejoin="round"/>';
  }

  // ---------- 음성 ----------
  function resetVoices() {
    voices = route.instructions.filter(function (i) { return i.kind === 'voice'; })
      .map(function (i) { return { at: i.at, text: i.text, done: false }; });
    // 목적지 50m 전 안내
    if (route.total > 120) voices.push({ at: route.total - 50, text: '목적지까지 50미터 남았습니다', done: false });
    voices.sort(function (a, b) { return a.at - b.at; });
  }

  // 거리 표시: 기본 km, 교차로 접근(150m 이내)과 목적지 50m 이내만 m
  function fmtKm(m) { return (Math.max(0, m) / 1000).toFixed(1) + ' km'; }
  function fmtM(m) { return Math.max(0, Math.round(m / 10) * 10) + ' m'; }
  function fmtTurn(m) { return m < 150 ? fmtM(m) : fmtKm(m); }
  function fmtRemain(m) { return m <= 50 ? fmtM(m) : fmtKm(m); }

  function speak(text) {
    $('log').textContent = text;
    if (muted || !text || !('speechSynthesis' in window)) return;
    window.speechSynthesis.cancel();
    var u = new SpeechSynthesisUtterance(text);
    u.lang = 'ko-KR';
    u.rate = 1;
    window.speechSynthesis.speak(u);
  }

  // 아이폰은 사용자 터치 안에서 한 번 말해야 이후 음성이 나옵니다
  function unlockSpeech() {
    if (!('speechSynthesis' in window)) return;
    var u = new SpeechSynthesisUtterance(' ');
    u.lang = 'ko-KR';
    window.speechSynthesis.speak(u);
  }

  function announceStart() {
    var mins = Math.max(1, Math.round(route.total / expectedMps() / 60));
    speak('경로 안내를 시작합니다. 목적지 ' + state.dest.name + ', 약 ' + mins + '분 거리입니다.');
  }

  $('voice-test').addEventListener('click', function () {
    unlockSpeech();
    muted = false; iconBtn('mute', 'speaker', '음성 끄기', false);
    speak('음성 안내 테스트입니다. 백오십 미터 앞 좌회전.');
  });

  // ---------- 진행 계산과 화면 갱신 ----------
  function expectedMps() {
    var rides = loadRides();
    if (!rides.length) return DEFAULT_KMH / 3.6;
    var sum = rides.reduce(function (a, r) { return a + r.avg_kmh; }, 0);
    return (sum / rides.length) / 3.6;
  }

  // 안내 순서 목록: 지난 교차로는 지워진 표시, 다음 교차로는 강조
  function renderSteps() {
    var ol = $('steps');
    ol.innerHTML = '';
    if (!route) return;
    if (!route.turns.length) {
      var e = document.createElement('li'); e.className = 'empty';
      e.textContent = '교차로 없이 목적지까지 직진입니다.';
      ol.appendChild(e); return;
    }
    var next = N.nextTurn(route, along);
    route.turns.forEach(function (t) {
      var li = document.createElement('li');
      li.textContent = Math.round(t.dist) + 'm 지점 ' + t.dir + ' 교차로';
      if (along > t.dist + 10) li.className = 'done';
      else if (next && next.dist === t.dist) li.className = 'now';
      ol.appendChild(li);
    });
    var end = document.createElement('li');
    end.textContent = '목적지 도착 (' + Math.round(route.total) + 'm)';
    ol.appendChild(end);
  }

  function renderNow() {
    if (!route) return;
    renderSteps();
    if (along >= route.total - END_TOLERANCE_M) {
      $('dist').textContent = '도착';
      $('dir').textContent = '목적지에 도착했어요';
      $('meta').textContent = '';
      $('hint').textContent = '';
      $('arrow').innerHTML = '';
      $('camera-box').hidden = true;
      return;
    }
    var next = N.nextTurn(route, along);
    var remainTotal = Math.max(0, route.total - along);
    var mins = Math.max(1, Math.round(remainTotal / expectedMps() / 60));
    $('meta').textContent = '도착까지 ' + fmtRemain(remainTotal) + ' · 약 ' + mins + '분';
    var lm = route.laneM || {};
    var laneText = [];
    if (lm[1] > 0) laneText.push('자전거전용도로 ' + fmtKm(lm[1]));
    if (lm[2] > 0) laneText.push('겸용도로 ' + fmtKm(lm[2]));
    if (laneText.length) $('meta').textContent += ' · 경로 중 ' + laneText.join(', ');
    var showArrow = next && along >= next.arrowFrom;
    if (remainTotal <= 50) {
      $('dist').textContent = fmtM(remainTotal);
      $('dir').textContent = '목적지 근처';
      $('hint').textContent = '곧 도착합니다';
      $('arrow').innerHTML = '';
      updateCameraArrow(null, 0);
      return;
    }
    if (next) {
      var remain = Math.max(0, next.dist - along);
      $('dist').textContent = fmtTurn(remain);
      $('dir').textContent = next.dir + ' 교차로';
      $('hint').textContent = showArrow ? '하단 화살표: ' + next.dir + ' (교차로 50m 안)' : '교차로 50m 전부터 화살표가 나옵니다';
      if (showArrow) drawArrow($('arrow'), next.dir);
      updateCameraArrow(next, remain);
    } else {
      $('dist').textContent = fmtRemain(remainTotal);
      $('dir').textContent = '직진';
      $('hint').textContent = '교차로 없이 목적지까지 직진';
      $('arrow').innerHTML = '';
      updateCameraArrow(null, 0);
    }
    if (!showArrow) $('arrow').innerHTML = '';
  }

  function advance(newAlong) {
    along = Math.max(lastAlong, Math.min(route.total, newAlong));
    lastAlong = along;
    voices.forEach(function (v) {
      if (!v.done && along >= v.at) { v.done = true; speak(v.text); }
    });
    renderNow();
    if (along >= route.total - END_TOLERANCE_M) arrive();
  }

  // ---------- 시뮬레이션 ----------
  // 도착 후 다시 시작하면 처음부터
  function restartIfFinished() {
    if (route && along >= route.total - END_TOLERANCE_M) {
      along = 0; lastAlong = 0; resetVoices(); renderNow();
    }
  }

  function startSim() {
    stopAll();
    unlockSpeech();
    restartIfFinished();
    mode = 'sim';
    showCamHint();
    announceStart();
    setStatus('시뮬레이션 중: 미리 정한 경로를 따라 이동합니다.');
    startedAt = Date.now();
    lastTs = null;
    var step = function (ts) {
      if (mode !== 'sim') return;
      if (lastTs === null) lastTs = ts;
      var dt = (ts - lastTs) / 1000; lastTs = ts;
      var mult = parseFloat($('speed').value) || 1;
      var next = along + dt * (DEFAULT_KMH / 3.6) * mult;
      advance(next);
      if (mode === 'sim') { setDot(along, pointAt(along)); simRaf = requestAnimationFrame(step); }
    };
    simRaf = requestAnimationFrame(step);
  }

  // ---------- 실제 위치 ----------
  function startLive() {
    if (!navigator.geolocation) { setStatus('이 기기에서는 위치 정보를 쓸 수 없습니다.'); return; }
    if (!window.isSecureContext) { setStatus(geoErrorText({})); return; }
    stopAll();
    unlockSpeech();
    restartIfFinished();
    mode = 'live';
    announceStart();
    tracker = new N.OffRouteTracker();
    startedAt = Date.now();
    enableCompass();
    setStatus('실제 위치를 기다리는 중입니다.');
    watchId = navigator.geolocation.watchPosition(onFix, function (err) {
      setStatus(geoErrorText(err));
      if (err && err.code === 1) stopAll();
    }, { enableHighAccuracy: true, maximumAge: 1000, timeout: 20000 });
  }

  function onFix(pos) {
    if (mode !== 'live' || !route) return;
    var lat = pos.coords.latitude, lon = pos.coords.longitude;
    lastFix = [lat, lon];
    var ts = (pos.timestamp || Date.now()) / 1000;
    var p = N.project(route, lat, lon);
    if (tracker.update(p.off, ts)) {
      rerouteFrom(lat, lon);
      return;
    }
    setDot(p.along, pointAt(p.along));
    setStatus('GPS 정확도 약 ' + Math.round(pos.coords.accuracy) + 'm · 경로에서 ' + Math.round(p.off) + 'm');
    advance(p.along);
  }

  function rerouteFrom(lat, lon) {
    var s = G.nearest(lat, lon, 800);
    if (s < 0) { setStatus('경로를 벗어났지만 안내 구역 밖입니다.'); return; }
    var path = G.shortestPath(s, state.destNode);
    if (!path) { setStatus('다시 경로를 찾지 못했습니다.'); return; }
    reroutes++;
    route = N.buildRoute(G, path);
    along = 0; lastAlong = 0;
    resetVoices();
    drawMap();
    tracker = new N.OffRouteTracker();
    speak('경로를 벗어났어요. 다시 찾고 있습니다.');
    setStatus('경로를 다시 계산했습니다 (' + reroutes + '회).');
    renderNow();
  }

  function stopAll() {
    mode = 'idle';
    if (simRaf) cancelAnimationFrame(simRaf);
    simRaf = null;
    if (watchId !== null) navigator.geolocation.clearWatch(watchId);
    watchId = null;
    if ('speechSynthesis' in window) window.speechSynthesis.cancel();
  }

  $('reroute').addEventListener('click', function () {
    if (!route) return;
    if (mode === 'live' && lastFix) { rerouteFrom(lastFix[0], lastFix[1]); return; }
    if (state.start && state.start.lat) { rerouteFrom(state.start.lat, state.start.lon); return; }
    setStatus('다시 찾을 현재 위치가 없습니다. 실제 위치 안내를 먼저 시작하세요.');
  });
  $('sim').addEventListener('click', function () { if (route) startSim(); });
  $('live').addEventListener('click', function () { if (route) startLive(); });
  $('stop').addEventListener('click', function () { stopAll(); setStatus('안내를 멈췄습니다.'); });
  $('mute').addEventListener('click', function () {
    muted = !muted;
    prefs.voice = !muted; savePrefs();
    iconBtn('mute', 'speaker', muted ? '음성 켜기' : '음성 끄기', muted);
    if (muted && 'speechSynthesis' in window) window.speechSynthesis.cancel();
  });

  // ---------- 카메라 ----------
  function showCamHint() { $('cam-dir').textContent = '-'; }

  function startCamera() {
    var md = navigator.mediaDevices;
    if (!md || !md.getUserMedia) return Promise.reject({ name: 'NoSupport' });
    return md.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false })
      .catch(function (e) {
        // 후면 카메라가 없으면 기본 카메라로 다시 시도
        if (e && (e.name === 'OverconstrainedError' || e.name === 'NotFoundError')) {
          return md.getUserMedia({ video: true, audio: false });
        }
        throw e;
      });
  }

  $('cam-toggle').addEventListener('click', function () {
    if (camOn) { stopCamera(); return; }
    var box = $('camera-box');
    box.hidden = false;
    setStatus('카메라를 켜는 중입니다. 권한 창이 뜨면 허용을 누르세요.');
    startCamera().then(function (s) {
      stream = s;
      camOn = true;
      var v = $('video');
      v.srcObject = s;
      iconBtn('cam-toggle', 'camera', '카메라 끄기', false);
      setStatus('');
      var p = v.play();
      if (p && p.catch) p.catch(function () { setStatus('카메라 화면을 재생하지 못했습니다. 화면을 한 번 터치하세요.'); });
      renderNow();
    }).catch(function (err) {
      box.hidden = true;
      var msg = { NoSupport: '이 브라우저에서는 카메라를 쓸 수 없습니다. 아이폰 사파리로 여세요.',
        NotAllowedError: '카메라 권한이 꺼져 있어요. 사파리 주소창 aA > 웹사이트 설정에서 카메라를 허용하세요.',
        NotFoundError: '카메라를 찾지 못했어요.', NotReadableError: '다른 앱이 카메라를 쓰고 있어요.' };
      setStatus((err && msg[err.name]) || '카메라를 켜지 못했습니다. (' + (err && err.name ? err.name : '알 수 없음') + ')');
    });
  });

  // 방향 센서: iOS는 사용자 터치 안에서 권한을 요청해야 함
  // 방향 센서: 버튼을 누른 순간(사용자 동작 안)에 권한을 요청해야 함
  function enableCompass() {
    if (compassOn) return;
    var start = function () {
      compassOn = true;
      window.addEventListener('deviceorientation', function (e) {
        if (typeof e.webkitCompassHeading === 'number') heading = e.webkitCompassHeading;
        else if (typeof e.alpha === 'number') heading = (360 - e.alpha + 360) % 360;
      }, true);
      iconBtn('compass', 'compass', '방향 센서 켜짐', false);
      setStatus('방향 센서를 켰습니다. 카메라 화살표가 폰 방향에 맞춰 돌아갑니다.');
    };
    if (window.DeviceOrientationEvent && typeof DeviceOrientationEvent.requestPermission === 'function') {
      DeviceOrientationEvent.requestPermission().then(function (r) {
        if (r === 'granted') start(); else setStatus('방향 센서 권한이 거부되었습니다. 설정에서 허용하세요.');
      }).catch(function () { setStatus('이 기기에서는 방향 센서를 쓸 수 없습니다.'); });
    } else if (window.DeviceOrientationEvent) {
      start();
    } else {
      setStatus('이 기기에서는 방향 센서를 쓸 수 없습니다.');
    }
  }
  $('compass').addEventListener('click', enableCompass);

  function updateCameraArrow(next, remain) {
    var remainText = fmtTurn(remain);
    var svg = $('cam-arrow');
    // 글자와 같은 방향의 화살표만 보여 줌 (교차로 전에는 직진 화살표)
    lastCamDir = next && along >= next.arrowFrom ? next.dir : '직진';
    drawArrow(svg, lastCamDir);
    svg.style.transform = 'none';
    var text;
    if (!next) text = '목적지까지 직진';
    else if (along >= next.arrowFrom) text = next.dir + ' 교차로 · ' + remainText;
    else text = '다음 교차로 ' + next.dir + ' · ' + remainText;
    $('cam-dir').textContent = text;
  }

  // ---------- 녹화 (카메라 화면 + 화살표·글자) ----------
  var REC = { recorder: null, chunks: [], canvas: null, raf: null, url: null };
  var lastCamDir = '직진';

  function pickMime() {
    var list = ['video/mp4', 'video/webm;codecs=vp9', 'video/webm'];
    for (var i = 0; i < list.length; i++) {
      if (window.MediaRecorder && MediaRecorder.isTypeSupported(list[i])) return list[i];
    }
    return '';
  }

  // 카메라 화면을 캔버스에 그리고, 화살표와 글자를 그 위에 얹음
  function drawRecFrame() {
    var v = $('video'), cv = REC.canvas, ctx = cv.getContext('2d');
    var W = cv.width, H = cv.height;
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, W, H);
    if (v.videoWidth) {
      var s = Math.max(W / v.videoWidth, H / v.videoHeight);
      var dw = v.videoWidth * s, dh = v.videoHeight * s;
      ctx.drawImage(v, (W - dw) / 2, (H - dh) / 2, dw, dh);
    }
    if (prefs.showArrow) {
      var d = ARROWS[lastCamDir] || ARROWS['직진'];
      ctx.save();
      ctx.translate(W / 2 - 110, H - 360);
      ctx.scale(220 / 120, 220 / 120);
      ctx.strokeStyle = '#256ef4';
      ctx.lineWidth = 14; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      ctx.stroke(new Path2D(d));
      ctx.restore();
    }
    if (prefs.showText) {
      ctx.fillStyle = 'rgba(0,0,0,0.65)';
      ctx.fillRect(0, H - 120, W, 120);
      ctx.fillStyle = '#fff';
      ctx.font = 'bold 46px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText($('cam-dir').textContent, W / 2, H - 45);
    }
    REC.raf = requestAnimationFrame(drawRecFrame);
  }

  function startRec() {
    if (!stream) { setStatus('먼저 카메라를 켜 주세요.'); return; }
    if (!window.MediaRecorder || !HTMLCanvasElement.prototype.captureStream) {
      setStatus('이 브라우저에서는 화면 녹화를 쓸 수 없어요. 아이폰 사파리 최신 버전으로 여세요.');
      return;
    }
    if (!REC.canvas) REC.canvas = document.createElement('canvas');
    REC.canvas.width = 720; REC.canvas.height = 960;
    REC.chunks = [];
    var mime = pickMime();
    try {
      REC.recorder = new MediaRecorder(REC.canvas.captureStream(30), mime ? { mimeType: mime } : undefined);
    } catch (e) {
      setStatus('녹화를 시작하지 못했습니다. (' + (e && e.name ? e.name : '알 수 없음') + ')');
      return;
    }
    REC.recorder.ondataavailable = function (e) { if (e.data && e.data.size) REC.chunks.push(e.data); };
    REC.recorder.onstop = finishRec;
    REC.recorder.start(1000);
    drawRecFrame();
    iconBtn('rec-toggle', 'stop', '녹화 끝내기', false);
    $('rec-result').hidden = true;
    setStatus('녹화 중입니다. 길안내는 계속 나옵니다.');
  }

  function stopRec() {
    if (REC.recorder && REC.recorder.state !== 'inactive') REC.recorder.stop();
  }

  function finishRec() {
    cancelAnimationFrame(REC.raf);
    REC.raf = null;
    var type = (REC.recorder && REC.recorder.mimeType) || 'video/webm';
    var blob = new Blob(REC.chunks, { type: type });
    var ext = type.indexOf('mp4') >= 0 ? 'mp4' : 'webm';
    var stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
    // 저장할 때까지 임시로 들고 있다가, 저장하거나 취소하면 버림
    REC.blob = blob;
    REC.name = 'bike-nav-' + stamp + '.' + ext;
    $('rec-save').textContent = '저장 (' + (Math.round(blob.size / 1048576 * 10) / 10) + 'MB)';
    $('rec-result').hidden = false;
    iconBtn('rec-toggle', 'rec', '녹화 시작', false);
    setStatus('녹화를 마쳤습니다. 이 기기에 저장하거나 취소할 수 있어요.');
  }

  function closeRec() {
    REC.blob = null;
    $('rec-result').hidden = true;
  }

  // 기기에 저장: 공유 창이 되면 사진·파일 앱에 저장, 안 되면 내려받기
  function saveRec() {
    if (!REC.blob) return;
    var file = null;
    try { file = new File([REC.blob], REC.name, { type: REC.blob.type }); } catch (e) { file = null; }
    if (file && navigator.canShare && navigator.share && navigator.canShare({ files: [file] })) {
      navigator.share({ files: [file], title: '길안내 영상' }).then(function () {
        closeRec(); setStatus('영상을 저장했습니다.');
      }).catch(function (e) {
        if (e && e.name === 'AbortError') { setStatus('저장을 취소했습니다. 영상은 그대로 남아 있어요.'); return; }
        downloadRec();
      });
      return;
    }
    downloadRec();
  }

  function downloadRec() {
    var url = URL.createObjectURL(REC.blob);
    var a = document.createElement('a');
    a.href = url; a.download = REC.name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 60000);
    closeRec();
    setStatus('영상을 내려받았습니다. 다운로드 폴더 또는 파일 앱에서 확인하세요.');
  }

  function discardRec() {
    closeRec();
    setStatus('녹화를 취소했습니다. 영상은 저장하지 않았습니다.');
  }

  $('rec-save').addEventListener('click', saveRec);
  $('rec-discard').addEventListener('click', discardRec);

  $('rec-toggle').addEventListener('click', function () {
    if (REC.recorder && REC.recorder.state !== 'inactive') stopRec(); else startRec();
  });

  function stopCamera() {
    stopRec();
    if (stream) stream.getTracks().forEach(function (t) { t.stop(); });
    stream = null; camOn = false;
    $('video').srcObject = null;
    $('camera-box').hidden = true;
    iconBtn('cam-toggle', 'camera', '카메라 켜기', true);
  }

  // ---------- 도착과 기록 ----------
  function loadRides() {
    try { return JSON.parse(localStorage.getItem('bikeNav.rides') || '[]'); } catch (e) { return []; }
  }

  function arrive() {
    if (mode === 'idle') return;
    stopAll();
    var secs = Math.max(1, Math.round((Date.now() - startedAt) / 1000));
    var km = route.total / 1000;
    var kmh = Math.round(km / (secs / 3600) * 10) / 10;
    speak('목적지에 도착했어요');
    $('save-summary').textContent = '거리 ' + Math.round(route.total) + 'm · 시간 ' + Math.round(secs / 60) + '분 · 평균 ' + kmh + 'km/h';
    $('consent').checked = false;
    $('save-ride').disabled = true;
    $('save-dialog').showModal();
    $('save-dialog').dataset.summary = JSON.stringify({ distance_m: Math.round(route.total), seconds: secs, avg_kmh: kmh, mode: 'sim' });
  }

  $('consent').addEventListener('change', function () { $('save-ride').disabled = !this.checked; });
  $('save-ride').addEventListener('click', function () {
    var rec = JSON.parse($('save-dialog').dataset.summary || '{}');
    rec.saved_at = new Date().toISOString();
    rec.start = state.start && state.start.name; rec.dest = state.dest && state.dest.name;
    var rides = loadRides(); rides.push(rec);
    localStorage.setItem('bikeNav.rides', JSON.stringify(rides.slice(-50)));
    setStatus('기록을 이 기기에 저장했습니다. 서버 저장은 다음 단계에서 연결합니다.');
    $('save-dialog').close();
  });
  $('close-dialog').addEventListener('click', function () { $('save-dialog').close(); });

  // 기본 화면 상태
  applyPrefs();
  showView(loggedInUser() ? 'setup' : 'login');
  updateFindButton();
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(function () {});
})();
