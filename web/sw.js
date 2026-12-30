// 오프라인에서도 화면과 지도 데이터가 열리도록 기본 파일을 캐시합니다.
const CACHE = 'bike-nav-web-v11';
const FILES = ['./', './index.html', './nav.js', './app.js', './manifest.json', './icon.svg',
  './data/graph.json', './data/places.json'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)));
  self.skipWaiting();
});

self.addEventListener('activate', (e) => {
  e.waitUntil(self.clients.claim());
});

self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  e.respondWith(
    fetch(e.request).then((res) => {
      const copy = res.clone();
      caches.open(CACHE).then((c) => c.put(e.request, copy));
      return res;
    }).catch(() => caches.match(e.request))
  );
});
