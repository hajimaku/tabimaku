/* たびまく帳 Service Worker
 * - アプリ本体をキャッシュし、電波がなくても開けるようにする
 * - "<base>photos/<名前>" へのリクエストに、端末（IndexedDB）の写真で応答する
 * f33d735af9c4 / __BASE__ / ["/tabimaku/", "/tabimaku/_expo/static/js/web/index-24b5d764e8754ae051d07df26b0e3f1c.js", "/tabimaku/apple-touch-icon.png", "/tabimaku/assets/node_modules/expo-router/assets/react-navigation/elements/back-icon-mask.0a328cd9c1afd0afe8e3b1ec5165b1b4.png", "/tabimaku/assets/node_modules/expo-router/assets/react-navigation/elements/back-icon.35ba0eaec5a4f5ed12ca16fabeae451d.png", "/tabimaku/assets/node_modules/expo-router/assets/react-navigation/elements/clear-icon.c94f6478e7ae0cdd9f15de1fcb9e5e55.png", "/tabimaku/assets/node_modules/expo-router/assets/react-navigation/elements/clear-icon.c94f6478e7ae0cdd9f15de1fcb9e5e55@2x.png", "/tabimaku/assets/node_modules/expo-router/assets/react-navigation/elements/clear-icon.c94f6478e7ae0cdd9f15de1fcb9e5e55@3x.png", "/tabimaku/assets/node_modules/expo-router/assets/react-navigation/elements/clear-icon.c94f6478e7ae0cdd9f15de1fcb9e5e55@4x.png", "/tabimaku/assets/node_modules/expo-router/assets/react-navigation/elements/close-icon.808e1b1b9b53114ec2838071a7e6daa7.png", "/tabimaku/assets/node_modules/expo-router/assets/react-navigation/elements/close-icon.808e1b1b9b53114ec2838071a7e6daa7@2x.png", "/tabimaku/assets/node_modules/expo-router/assets/react-navigation/elements/close-icon.808e1b1b9b53114ec2838071a7e6daa7@3x.png", "/tabimaku/assets/node_modules/expo-router/assets/react-navigation/elements/close-icon.808e1b1b9b53114ec2838071a7e6daa7@4x.png", "/tabimaku/assets/node_modules/expo-router/assets/react-navigation/elements/search-icon.286d67d3f74808a60a78d3ebf1a5fb57.png", "/tabimaku/icon-192.png", "/tabimaku/icon-512.png", "/tabimaku/icon-maskable-512.png", "/tabimaku/manifest.webmanifest", "/tabimaku/metadata.json"] はビルド時に置き換える */
const VERSION = 'f33d735af9c4';
const BASE = "/tabimaku/";
const PRECACHE = ["/tabimaku/", "/tabimaku/_expo/static/js/web/index-24b5d764e8754ae051d07df26b0e3f1c.js", "/tabimaku/apple-touch-icon.png", "/tabimaku/assets/node_modules/expo-router/assets/react-navigation/elements/back-icon-mask.0a328cd9c1afd0afe8e3b1ec5165b1b4.png", "/tabimaku/assets/node_modules/expo-router/assets/react-navigation/elements/back-icon.35ba0eaec5a4f5ed12ca16fabeae451d.png", "/tabimaku/assets/node_modules/expo-router/assets/react-navigation/elements/clear-icon.c94f6478e7ae0cdd9f15de1fcb9e5e55.png", "/tabimaku/assets/node_modules/expo-router/assets/react-navigation/elements/clear-icon.c94f6478e7ae0cdd9f15de1fcb9e5e55@2x.png", "/tabimaku/assets/node_modules/expo-router/assets/react-navigation/elements/clear-icon.c94f6478e7ae0cdd9f15de1fcb9e5e55@3x.png", "/tabimaku/assets/node_modules/expo-router/assets/react-navigation/elements/clear-icon.c94f6478e7ae0cdd9f15de1fcb9e5e55@4x.png", "/tabimaku/assets/node_modules/expo-router/assets/react-navigation/elements/close-icon.808e1b1b9b53114ec2838071a7e6daa7.png", "/tabimaku/assets/node_modules/expo-router/assets/react-navigation/elements/close-icon.808e1b1b9b53114ec2838071a7e6daa7@2x.png", "/tabimaku/assets/node_modules/expo-router/assets/react-navigation/elements/close-icon.808e1b1b9b53114ec2838071a7e6daa7@3x.png", "/tabimaku/assets/node_modules/expo-router/assets/react-navigation/elements/close-icon.808e1b1b9b53114ec2838071a7e6daa7@4x.png", "/tabimaku/assets/node_modules/expo-router/assets/react-navigation/elements/search-icon.286d67d3f74808a60a78d3ebf1a5fb57.png", "/tabimaku/icon-192.png", "/tabimaku/icon-512.png", "/tabimaku/icon-maskable-512.png", "/tabimaku/manifest.webmanifest", "/tabimaku/metadata.json"];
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
