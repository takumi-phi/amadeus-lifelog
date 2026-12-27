// 電波のない所でもホーム画面から開けるようにする。通信できるときは常に新しい版を取り（ネット優先）、
// 取れないときだけ前回の写しを使う。アプリのファイルだけを扱い、生活の記録には触れない（記録はIndexedDB）。
// 同期のAPI（/api/）と配信元の認証（/cdn-cgi/）は写さず、手も出さない：応答や認証情報を端末のキャッシュに残さない。
const CACHE = 'amadeus-lifelog-v11';
const FILES = ['./', 'index.html', 'css/style.css', 'css/math.css', 'css/nixie.css', 'manifest.webmanifest', 'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png',
  'js/app.js', 'js/backup.js', 'js/config.js', 'js/life.js', 'js/merge.js', 'js/schema.js', 'js/store.js', 'js/sync.js', 'js/katex.min.js', 'js/math.js', 'js/nixie.js', 'js/theme.js'];
const SCOPE = new URL(self.registration.scope).pathname;
const skip = u => { const p = u.pathname.startsWith(SCOPE) ? u.pathname.slice(SCOPE.length) : u.pathname; return p.startsWith('api/') || u.pathname.startsWith('/cdn-cgi/'); };
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting())); });
// 消すのはこのアプリの古い写しだけ（同じ配信元に Amadeus のほかのアプリの写しもある）
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('amadeus-lifelog-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin || skip(u)) return;
  e.respondWith(fetch(e.request).then(r => {
    if (r.ok && r.type === 'basic') { const copy = r.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); }
    return r;
  }).catch(async () => {
    const hit = await caches.match(e.request, {ignoreSearch: true});
    if (hit) return hit;
    if (e.request.mode === 'navigate') return caches.match('index.html');   // 画面を開くときだけ index.html で代える
    return Response.error();
  }));
});
