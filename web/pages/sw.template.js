/* たびまく帳 Service Worker
 * - アプリ本体をキャッシュし、電波がなくても開けるようにする
 * - "<base>photos/<名前>" へのリクエストに、端末（IndexedDB）の写真で応答する
 * __VERSION__ / __BASE__ / __PRECACHE__ はビルド時に置き換える */
const VERSION = '__VERSION__';
const BASE = '__BASE__';
const PRECACHE = __PRECACHE__;
const CACHE = 'tabimaku-' + VERSION;

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(PRECACHE)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('tabimaku-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

function readPhoto(name) {
  return new Promise((resolve) => {
    const req = indexedDB.open('tabimaku-local', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('kv');
    req.onerror = () => resolve(null);
    req.onsuccess = () => {
      const db = req.result;
      try {
        const g = db.transaction('kv', 'readonly').objectStore('kv').get('photo:' + name);
        g.onsuccess = () => resolve(g.result || null);
        g.onerror = () => resolve(null);
      } catch (e) {
        resolve(null);
      }
    };
  });
}

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith(BASE + 'photos/')) {
    const name = decodeURIComponent(url.pathname.slice((BASE + 'photos/').length));
    event.respondWith(
      readPhoto(name).then((p) =>
        p ? new Response(p.buf, { headers: { 'Content-Type': p.type || 'image/jpeg', 'Cache-Control': 'no-store' } })
          : new Response('not found', { status: 404 }),
      ),
    );
    return;
  }
  if (event.request.method !== 'GET') return;
  // 画面の読み込み: まずネット、だめならキャッシュした本体（どの画面のURLでも本体を返す）
  if (event.request.mode === 'navigate') {
    event.respondWith(
      fetch(event.request)
        .then((res) => {
          if (res.ok) caches.open(CACHE).then((c) => c.put(BASE, res.clone()));
          return res.ok ? res : caches.match(BASE).then((r) => r || res);
        })
        .catch(() => caches.match(BASE)),
    );
    return;
  }
  // それ以外（JS・画像など）: キャッシュ優先
  event.respondWith(
    caches.match(event.request).then((hit) => hit || fetch(event.request).then((res) => {
      if (res.ok && url.pathname.startsWith(BASE)) caches.open(CACHE).then((c) => c.put(event.request, res.clone()));
      return res;
    })),
  );
});
