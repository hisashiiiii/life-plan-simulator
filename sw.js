// LifePlan Simulator Service Worker
// 同一オリジンのキャッシュ管理だけを行う。外部送信境界の明示的な例外として、
// ネットワークアクセスは唯一の正準形 fetch(event.request) のみに限定する。
// 送信先を絶対URLで指定せず、相対パス・同一オリジンだけを扱う。
// 配信アセットを更新したときは CACHE_NAME を必ず更新すること。
const CACHE_NAME = "lifeplan-cache-v1";

// プリキャッシュ対象。src/app.js のimportグラフ（domain / storage / form-model /
// education-presets / net-income）を含め、初回訪問後はオフラインでも起動できるようにする。
const PRECACHE_URLS = [
  "./",
  "./index.html",
  "./manifest.webmanifest",
  "./icon.svg",
  "./src/styles.css",
  "./src/app.js",
  "./src/domain.js",
  "./src/storage.js",
  "./src/form-model.js",
  "./src/education-presets.js",
  "./src/net-income.js"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(PRECACHE_URLS))
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((names) =>
      Promise.all(names.filter((name) => name !== CACHE_NAME).map((name) => caches.delete(name)))
    ).then(() => self.clients.claim())
  );
});

// ネットワーク優先＋キャッシュフォールバック。オンライン時は常に最新を取得しつつ、
// 取得成功分をキャッシュへ複製し、オフライン時はキャッシュから応答する。
self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET" || new URL(request.url).origin !== self.location.origin) return;
  event.respondWith(
    fetch(event.request)
      .then((response) => {
        const copy = response.clone();
        caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
        return response;
      })
      .catch(() =>
        caches.match(request).then((cached) => {
          if (cached) return cached;
          if (request.mode === "navigate") return caches.match("./index.html");
          return cached;
        })
      )
  );
});
