import './setup.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

const ORIGIN = 'https://board.test';
const SCRIPT = await readFile(new URL('../public/sw.js', import.meta.url), 'utf8');

/** A cache that keeps insertion order and moves a replaced entry to the end, as the Cache API does. */
function fakeCache() {
  const entries = new Map();
  const key = (r) => new URL(typeof r === 'string' ? r : r.url, ORIGIN).href;
  return {
    entries,
    put: async (r, response) => { entries.delete(key(r)); entries.set(key(r), response); },
    match: async (r) => entries.get(key(r))?.clone(),
    keys: async () => [...entries.keys()].map((url) => new Request(url)),
    delete: async (r) => entries.delete(key(r)),
  };
}

/** Loads public/sw.js with a fake network: `net.reply` decides each answer. */
function load({ names = [] } = {}) {
  const listeners = {};
  const stores = new Map(names.map((n) => [n, fakeCache()]));
  const net = { reply: () => new Response('fresh'), seen: [] };
  const caches = {
    open: async (name) => { if (!stores.has(name)) stores.set(name, fakeCache()); return stores.get(name); },
    keys: async () => [...stores.keys()],
    delete: async (name) => stores.delete(name),
  };
  const self = {
    location: new URL(ORIGIN),
    addEventListener: (name, fn) => { listeners[name] = fn; },
    skipWaiting: async () => {},
    clients: { claim: async () => {} },
  };
  const fetch = async (r) => {
    const url = new URL(typeof r === 'string' ? r : r.url, ORIGIN);
    net.seen.push(url.pathname + url.search);
    return net.reply(url);
  };
  // Timers are looked up on each call, so mock.timers in a test reaches the worker too.
  const timers = { setTimeout: (...a) => setTimeout(...a), clearTimeout: (...a) => clearTimeout(...a) };
  vm.runInNewContext(SCRIPT, { self, caches, fetch, URL, Request, Response, Headers, Promise, console, Error, ...timers });

  /** Starts a request: `answer` is what the worker answers (null: left to the browser); `settled` its background work. */
  function start(path, init) {
    let answer = null;
    const background = [];
    listeners.fetch({
      request: new Request(new URL(path, ORIGIN), init),
      respondWith: (p) => { answer = p; },
      waitUntil: (p) => { background.push(p); },
    });
    const settled = async () => { await answer?.catch(() => {}); await Promise.all(background); };
    return { answer, settled };
  }
  /** The worker's answer once its background saving has finished. */
  async function get(path, init) {
    const { answer, settled } = start(path, init);
    await settled();
    return answer;
  }
  async function lifecycle(name) {
    let done;
    listeners[name]({ waitUntil: (p) => { done = p; } });
    await done;
  }
  return { get, start, lifecycle, net, stores };
}

const down = () => { throw new TypeError('Failed to fetch'); };
const offlineFlag = (r) => r.headers.get('x-homeboard-offline');

test('online: the server answers and its copy is saved', async () => {
  const sw = load();
  sw.net.reply = () => Response.json({ title: 'Live' });
  const live = await sw.get('/api/board');
  assert.equal((await live.json()).title, 'Live');
  assert.equal(offlineFlag(live), null);

  sw.net.reply = down;
  const saved = await sw.get('/api/board');
  assert.equal((await saved.json()).title, 'Live');
  assert.equal(offlineFlag(saved), '1');
});

test('network failure with nothing saved is still a network failure', async () => {
  const sw = load();
  sw.net.reply = down;
  await assert.rejects(sw.get('/api/board'), /Failed to fetch/);
});

test('a proxy answering 502, 503 or 504 counts as the server being down', async () => {
  for (const status of [502, 503, 504]) {
    const sw = load();
    sw.net.reply = () => new Response('board');
    await sw.get('/board.js');
    sw.net.reply = () => new Response('Bad gateway', { status });
    const answer = await sw.get('/board.js');
    assert.equal(answer.status, 200, `status ${status}`);
    assert.equal(await answer.text(), 'board');
    assert.equal(offlineFlag(answer), '1');
  }
});

test('a proxy error with nothing saved is passed through', async () => {
  const sw = load();
  sw.net.reply = () => new Response('Bad gateway', { status: 502 });
  assert.equal((await sw.get('/board.js')).status, 502);
});

test('403 (display key changed) is shown, never a saved copy', async () => {
  const sw = load();
  sw.net.reply = () => new Response('page');
  await sw.get('/');
  sw.net.reply = () => new Response('Open this board with its ?key= link first.', { status: 403 });
  const answer = await sw.get('/');
  assert.equal(answer.status, 403);
  assert.equal(offlineFlag(answer), null);
});

test('403 deletes the saved copy, so a screen that was cut off shows nothing later', async () => {
  const sw = load();
  sw.net.reply = (url) => new Response(url.pathname);
  for (const p of ['/', '/api/board', `/photos/${'a'.repeat(16)}`]) await sw.get(p);
  sw.net.reply = () => new Response('Open this board with its ?key= link first.', { status: 403 });
  await sw.get('/api/board');
  sw.net.reply = down;
  for (const p of ['/', '/api/board', `/photos/${'a'.repeat(16)}`]) await assert.rejects(sw.get(p), p);
});

test('a server that does not answer within 10 seconds counts as down', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const sw = load();
  sw.net.reply = () => Response.json({ title: 'Saved' });
  await sw.get('/api/board');
  sw.net.reply = () => new Promise(() => {}); // packets dropped: no answer, no error
  const { answer } = sw.start('/api/board');
  await new Promise((r) => setImmediate(r)); // let the worker start its fetch
  t.mock.timers.tick(10_000);
  const saved = await answer;
  assert.equal((await saved.json()).title, 'Saved');
  assert.equal(offlineFlag(saved), '1');
});

test('the answer does not wait for the copy to be saved', async () => {
  const sw = load();
  sw.net.reply = () => new Response('page');
  await sw.get('/board.css'); // creates the cache
  const cache = sw.stores.get('homeboard-1');
  const put = cache.put;
  let release;
  cache.put = (...a) => new Promise((r) => { release = () => r(put(...a)); }); // a slow disk
  const { answer, settled } = sw.start('/board.js');
  const first = await Promise.race([answer, new Promise((r) => { setTimeout(() => r('waited for the save'), 200); })]);
  assert.notEqual(first, 'waited for the save');
  assert.equal(await first.text(), 'page');
  release();
  await settled();
  sw.net.reply = down;
  assert.equal(await (await sw.get('/board.js')).text(), 'page');
});

test('error answers are not saved over a good copy', async () => {
  const sw = load();
  sw.net.reply = () => new Response('good');
  await sw.get('/board.css');
  sw.net.reply = () => new Response('oops', { status: 500 });
  assert.equal((await sw.get('/board.css')).status, 500);
  sw.net.reply = down;
  assert.equal(await (await sw.get('/board.css')).text(), 'good');
});

test('admin, health, the key link, custom.html, writes and other sites are left alone', async () => {
  const sw = load();
  for (const path of ['/admin', '/admin/calendars', '/healthz', '/?key=secret', '/custom.html', '/custom.html?v=2',
    'https://other.test/board.js']) {
    assert.equal(await sw.get(path), null, path);
  }
  assert.equal(await sw.get('/api/board', { method: 'POST', body: '{}' }), null);
  assert.deepEqual(sw.net.seen, []);
});

test('custom.css is saved without its version, so a reload offline still finds it', async () => {
  const sw = load();
  sw.net.reply = () => new Response('body { color: red }');
  await sw.get('/custom.css?v=1');
  sw.net.reply = down;
  assert.equal(await (await sw.get('/custom.css?v=2')).text(), 'body { color: red }');
});

test('icons and the page parts are saved', async () => {
  const sw = load();
  const paths = ['/', '/board.css', '/themes.css', '/board.js', '/rotation.js', '/look.js', '/vendor/open-props.css', '/font.woff2', '/icons/water.svg'];
  for (const p of paths) { sw.net.reply = () => new Response(p); await sw.get(p); }
  sw.net.reply = down;
  for (const p of paths) assert.equal(await (await sw.get(p)).text(), p);
});

test('only the 50 most recently shown photos are kept', async () => {
  const sw = load();
  const id = (n) => n.toString(16).padStart(16, '0');
  sw.net.reply = (url) => new Response(url.pathname);
  for (let n = 1; n <= 51; n += 1) await sw.get(`/photos/${id(n)}`);
  await sw.get(`/photos/${id(2)}`); // shown again: now the most recent
  await sw.get(`/photos/${id(52)}`);
  await sw.get('/board.js'); // page parts do not count toward the limit

  sw.net.reply = down;
  await assert.rejects(sw.get(`/photos/${id(1)}`));
  await assert.rejects(sw.get(`/photos/${id(3)}`));
  assert.equal(await (await sw.get(`/photos/${id(2)}`)).text(), `/photos/${id(2)}`);
  assert.equal(await (await sw.get(`/photos/${id(52)}`)).text(), `/photos/${id(52)}`);
  assert.equal(await (await sw.get('/board.js')).text(), '/board.js');
});

test('install saves the page, even when one part fails', async () => {
  const sw = load();
  sw.net.reply = (url) => (url.pathname === '/font.woff2' ? down() : new Response(url.pathname));
  await sw.lifecycle('install');
  assert.ok(sw.net.seen.includes('/api/board'));
  sw.net.reply = down;
  assert.equal(await (await sw.get('/')).text(), '/');
  assert.equal(await (await sw.get('/board.js')).text(), '/board.js');
});

test('taking over deletes older homeboard caches and nothing else', async () => {
  const sw = load({ names: ['homeboard-0', 'someone-else'] });
  await sw.lifecycle('activate');
  const names = [...sw.stores.keys()];
  assert.ok(!names.includes('homeboard-0'));
  assert.ok(names.includes('someone-else'));
});
