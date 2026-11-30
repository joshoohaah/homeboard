/**
 * Keeps the board viewable when the server is down (spec 004). Network first, always: the saved copy is used only
 * when the server cannot be reached or the proxy in front of it says it is down. Not a module: service workers
 * are loaded as classic scripts.
 */
const CACHE = 'homeboard-1';
const PHOTO_LIMIT = 50;
const PAGE = ['/', '/board.css', '/themes.css', '/board.js', '/rotation.js', '/look.js', '/vendor/open-props.css', '/font.woff2', '/custom.css', '/api/board'];
const PHOTO = /^\/photos\/[0-9a-f]{16}$/;
const ICON = /^\/icons\/[a-z0-9-]+\.svg$/;
const PROXY_DOWN = new Set([502, 503, 504]);
const NETWORK_TIMEOUT_MS = 10_000;

/** The cache key for a request, or null if it must not be touched. `/` only without a query: never `?key=`. */
function savedPath(request) {
  if (request.method !== 'GET') return null;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return null;
  const path = url.pathname;
  if (path === '/') return url.search ? null : path;
  if (PAGE.includes(path) || PHOTO.test(path) || ICON.test(path)) return path;
  return null;
}

async function keepRecentPhotos(cache) {
  const photos = (await cache.keys()).filter((r) => PHOTO.test(new URL(r.url).pathname));
  await Promise.all(photos.slice(0, -PHOTO_LIMIT).map((r) => cache.delete(r)));
}

async function save(cache, path, response) {
  try {
    await cache.put(path, response);
    if (PHOTO.test(path)) await keepRecentPhotos(cache);
  } catch (err) {
    console.warn('homeboard: could not save', path, err.message);
  }
}

/** The saved copy, marked so the board can say it is offline; `otherwise` when there is none. */
async function fromCache(cache, path, otherwise) {
  const saved = await cache.match(path);
  if (!saved) return otherwise();
  const headers = new Headers(saved.headers);
  headers.set('x-homeboard-offline', '1');
  return new Response(await saved.arrayBuffer(), { status: saved.status, statusText: saved.statusText, headers });
}

/** fetch, but a server that drops packets counts as down well before the board's own 20 s limit. */
async function fetchInTime(request) {
  let timer;
  const late = new Promise((resolve, reject) => {
    timer = setTimeout(() => reject(new Error(`no answer in ${NETWORK_TIMEOUT_MS / 1000} s`)), NETWORK_TIMEOUT_MS);
  });
  try {
    return await Promise.race([fetch(request), late]);
  } finally {
    clearTimeout(timer);
  }
}

/** A 403 means this screen may no longer see the board: forget everything it saved. */
async function forgetEverything() {
  try {
    await caches.delete(CACHE);
  } catch (err) {
    console.warn('homeboard: could not delete the offline copy:', err.message);
  }
}

async function networkFirst(event, path) {
  const { request } = event;
  let cache;
  try {
    cache = await caches.open(CACHE);
  } catch (err) {
    console.warn('homeboard: no offline cache:', err.message);
    return fetch(request);
  }
  let response;
  try {
    response = await fetchInTime(request);
  } catch (err) {
    return fromCache(cache, path, () => { throw err; });
  }
  if (PROXY_DOWN.has(response.status)) return fromCache(cache, path, () => response);
  // Saving happens after the answer is handed back; waitUntil keeps the worker alive until it is done.
  if (response.status === 403) event.waitUntil(forgetEverything());
  else if (response.ok) event.waitUntil(save(cache, path, response.clone()));
  return response;
}

/** Saves the page on first install, so a reload works offline even before the page has fetched through us. */
async function savePage() {
  const cache = await caches.open(CACHE);
  await Promise.all(PAGE.map(async (path) => {
    try {
      const response = await fetch(path);
      if (response.ok) await save(cache, path, response);
    } catch (err) {
      console.warn('homeboard: could not save', path, err.message);
    }
  }));
}

async function dropOldCaches() {
  const names = await caches.keys();
  await Promise.all(names.filter((n) => n.startsWith('homeboard-') && n !== CACHE).map((n) => caches.delete(n)));
}

self.addEventListener('install', (event) => event.waitUntil(savePage().then(() => self.skipWaiting())));
self.addEventListener('activate', (event) => event.waitUntil(dropOldCaches().then(() => self.clients.claim())));
self.addEventListener('fetch', (event) => {
  const path = savedPath(event.request);
  if (path) event.respondWith(networkFirst(event, path));
});
