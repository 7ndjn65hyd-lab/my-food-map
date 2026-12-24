// Service worker：讓 app 可以加入主畫面、沒網路時也打得開
// 策略：有網路就拿最新版（並順便存起來），沒網路才用存起來的版本。
// 地圖圖磚、搜尋等外部網站的請求不經過這裡。

const VERSION = '0.2.2';
const CACHE = `food-map-${VERSION}`;

const APP_FILES = [
  './',
  'index.html',
  'manifest.webmanifest',
  'css/app.css',
  'js/app.js',
  'js/add.js',
  'js/config.js',
  'js/db.js',
  'js/detail.js',
  'js/forms.js',
  'js/geo.js',
  'js/map.js',
  'js/photos.js',
  'js/sheet.js',
  'js/store.js',
  'js/ui.js',
  'js/viewer.js',
  'vendor/leaflet/leaflet.js',
  'vendor/leaflet/leaflet.css',
  'icons/icon.svg',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/apple-touch-icon.png',
  'icons/favicon-32.png',
];

const NETWORK_TIMEOUT_MS = 4000;

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE)
      .then((cache) => cache.addAll(APP_FILES.map((f) => new Request(f, { cache: 'reload' }))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys.filter((k) => k.startsWith('food-map-') && k !== CACHE).map((k) => caches.delete(k))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // 外部網站：直接走網路
  event.respondWith(networkFirst(req));
});

async function networkFirst(req) {
  const cache = await caches.open(CACHE);
  const isNavigate = req.mode === 'navigate';
  // navigate 請求不能直接帶參數重建，所以用網址重新建立
  const fresh = isNavigate ? new Request(req.url, { cache: 'no-cache' }) : new Request(req, { cache: 'no-cache' });

  const fromNetwork = fetch(fresh).then((res) => {
    if (res && res.ok && res.type === 'basic') cache.put(req, res.clone());
    return res;
  });

  const cached = await cache.match(req, { ignoreSearch: true })
    || (isNavigate ? await cache.match('index.html') : undefined);

  if (!cached) return fromNetwork;
  fromNetwork.catch(() => {}); // 沒網路時避免多餘的錯誤訊息

  // 有存檔的話：網路太慢或沒網路就先用存檔
  const timeout = new Promise((resolve) => setTimeout(() => resolve(cached), NETWORK_TIMEOUT_MS));
  return Promise.race([fromNetwork.catch(() => cached), timeout]);
}
