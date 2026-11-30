import './setup.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { ImmichClient } from '../src/immich.js';

const uuid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const asset = (n, day) => ({ id: uuid(n), fileCreatedAt: `2026-01-${String(day).padStart(2, '0')}T12:00:00Z` });

/** A fake Immich: `routes` maps "METHOD /path" to a function of (url, init) returning a Response. */
function fakeImmich(routes, { down = [] } = {}) {
  const calls = [];
  const fetch = async (href, init = {}) => {
    const url = new URL(href);
    calls.push({ host: url.host, method: init.method ?? 'GET', path: url.pathname, key: init.headers?.['x-api-key'], body: init.body && JSON.parse(init.body) });
    if (down.includes(url.host)) throw new TypeError('fetch failed');
    const route = routes[`${init.method ?? 'GET'} ${url.pathname}`];
    return route ? route(url, init) : new Response('', { status: 404 });
  };
  return { fetch, calls };
}

const client = (fake, over = {}) => new ImmichClient({ url: 'http://immich-server:2283', publicUrl: 'https://photos.example.com/', key: 'k1', fetch: fake.fetch, ...over });

test('sends the API key in x-api-key and uses the internal address when it works', async () => {
  const fake = fakeImmich({ 'GET /api/albums': () => Response.json([]) });
  await client(fake).albums();
  assert.deepEqual(fake.calls.map((c) => [c.host, c.path, c.key]), [['immich-server:2283', '/api/albums', 'k1']]);
});

test('falls back to the public address when the internal one cannot be reached', async () => {
  const fake = fakeImmich({ 'GET /api/albums': () => Response.json([]) }, { down: ['immich-server:2283'] });
  await client(fake).albums();
  assert.deepEqual(fake.calls.map((c) => c.host), ['immich-server:2283', 'photos.example.com']);
});

test('falls back on a 5xx from the internal address', async () => {
  let n = 0;
  const fake = fakeImmich({ 'GET /api/albums': () => (n++ ? Response.json([]) : new Response('', { status: 502 })) });
  await client(fake).albums();
  assert.equal(fake.calls.length, 2);
});

test('does not retry a refused key on the other address, and says what to check', async () => {
  const fake = fakeImmich({ 'GET /api/albums': () => new Response('', { status: 401 }) });
  await assert.rejects(client(fake).albums(), /401 .*check the API key/);
  assert.equal(fake.calls.length, 1);
});

test('reports the last failure when both addresses are down, without the key', async () => {
  const fake = fakeImmich({}, { down: ['immich-server:2283', 'photos.example.com'] });
  await assert.rejects(client(fake).albums(), (err) => /photos\.example\.com could not be reached/.test(err.message) && !err.message.includes('k1'));
});

test('is not configured without an address or a key', async () => {
  assert.equal(new ImmichClient({ url: 'http://x', key: '' }).configured, false);
  assert.equal(new ImmichClient({ key: 'k' }).configured, false);
  assert.equal(new ImmichClient({ publicUrl: 'https://x', key: 'k' }).configured, true);
  await assert.rejects(new ImmichClient({}).request('/albums'), /not set up/);
});

test('lists albums by name with their photo counts', async () => {
  const fake = fakeImmich({ 'GET /api/albums': () => Response.json([
    { id: uuid(2), albumName: 'Zoo', assetCount: 4 }, { id: uuid(1), albumName: 'Beach', assetCount: 9 }, { id: 'bad', albumName: 'X' },
  ]) });
  assert.deepEqual(await client(fake).albums(), [{ id: uuid(1), name: 'Beach', count: 9 }, { id: uuid(2), name: 'Zoo', count: 4 }]);
});

test('lists named people across pages, skipping unnamed ones', async () => {
  const fake = fakeImmich({ 'GET /api/people': (url) => (url.searchParams.get('page') === '1'
    ? Response.json({ people: [{ id: uuid(1), name: 'Sam' }, { id: uuid(2), name: '' }], hasNextPage: true })
    : Response.json({ people: [{ id: uuid(3), name: 'Alex' }], hasNextPage: false })) });
  assert.deepEqual(await client(fake).people(), [{ id: uuid(3), name: 'Alex' }, { id: uuid(1), name: 'Sam' }]);
  assert.equal(fake.calls[0].path, '/api/people');
});

test('finds photos of albums and people, each once, newest first', async () => {
  const fake = fakeImmich({ 'POST /api/search/metadata': (url, init) => {
    const { filter } = JSON.parse(init.body);
    return Response.json({ assets: { items: filter.albumIds ? [asset(1, 5), asset(2, 3)] : [asset(2, 3), asset(3, 9)] } });
  } });
  const ids = await client(fake).photoIds({ albums: [uuid(10)], people: [uuid(20)] });
  assert.deepEqual(ids, [uuid(3), uuid(1), uuid(2)]);
  const [albumSearch] = fake.calls;
  assert.deepEqual(albumSearch.body.filter, { albumIds: { any: [uuid(10)] }, type: { eq: 'IMAGE' }, visibility: { eq: 'timeline' } });
  assert.deepEqual(albumSearch.body.orderBy, { field: 'fileCreatedAt', direction: 'desc' });
});

test('pages through results by cursor and stops at the cap', async () => {
  const fake = fakeImmich({ 'POST /api/search/metadata': (url, init) => {
    const { cursor, size } = JSON.parse(init.body);
    const start = cursor ? Number(cursor) : 0;
    const items = Array.from({ length: size }, (_, i) => asset(start + i + 1, 1));
    return Response.json({ assets: { items, nextCursor: String(start + size) } });
  } });
  const ids = await client(fake).photoIds({ albums: [uuid(10)] }, 1500);
  assert.equal(ids.length, 1500);
  assert.deepEqual(fake.calls.map((c) => c.body.size), [1000, 500]);
  assert.equal(fake.calls[1].body.cursor, '1000');
});

test('asks for nothing when no albums or people are chosen', async () => {
  const fake = fakeImmich({});
  assert.deepEqual(await client(fake).photoIds({}), []);
  assert.equal(fake.calls.length, 0);
});

test('fetches a preview only for an Immich ID', async () => {
  const fake = fakeImmich({ [`GET /api/assets/${uuid(1)}/thumbnail`]: (url) => new Response(url.searchParams.get('size')) });
  assert.equal((await client(fake).preview(uuid(1))).toString(), 'preview');
  await assert.rejects(client(fake).preview('../server/about'), /Not an Immich photo/);
  assert.equal(fake.calls.length, 1);
});

test('reads the server version and whether it is new enough', async () => {
  const at = (major, minor) => fakeImmich({ 'GET /api/server/version': () => Response.json({ major, minor, patch: 5 }) });
  assert.deepEqual(await client(at(3, 3)).version(), { text: 'v3.3.5', supported: true });
  assert.equal((await client(at(3, 1)).version()).supported, false);
  assert.equal((await client(at(2, 9)).version()).supported, false);
  assert.equal((await client(at(4, 0)).version()).supported, true);
});

test('never follows a redirect, so the key cannot reach a login page; tries the other address', async () => {
  let n = 0;
  const seen = [];
  const fetch = async (href, init) => {
    seen.push(init.redirect);
    return n++ ? Response.json([]) : new Response('', { status: 302, headers: { location: 'https://auth.example.com/login' } });
  };
  await client({ fetch }).albums();
  assert.deepEqual(seen, ['manual', 'manual']);
  const always = async () => new Response('', { status: 302, headers: { location: 'https://auth.example.com/login' } });
  await assert.rejects(client({ fetch: always }).albums(), /redirected elsewhere \(a login page\?\)/);
});

test('a login page answered as 200 is an error, not broken JSON', async () => {
  const fetch = async () => new Response('<html>Sign in</html>', { headers: { 'content-type': 'text/html' } });
  await assert.rejects(client({ fetch }).albums(), /did not answer like Immich/);
});

test('closes a failed answer before trying the other address', async () => {
  let cancelled = false;
  let n = 0;
  const fetch = async () => {
    if (n++) return Response.json([]);
    const body = new ReadableStream({ cancel() { cancelled = true; } });
    return new Response(body, { status: 503 });
  };
  await client({ fetch }).albums();
  assert.equal(cancelled, true);
});

test('a timeout on the internal address moves on to the public one', async () => {
  const hosts = [];
  const fetch = (href, init) => {
    const { host } = new URL(href);
    hosts.push(host);
    if (host === 'photos.example.com') return Promise.resolve(Response.json([]));
    return new Promise((resolve, reject) => init.signal.addEventListener('abort', () => reject(init.signal.reason)));
  };
  await client({ fetch }, { timeoutMs: 20 }).albums();
  assert.deepEqual(hosts, ['immich-server:2283', 'photos.example.com']);
});

test('stops when a page comes back empty, even if more are offered', async () => {
  const fake = fakeImmich({ 'POST /api/search/metadata': () => Response.json({ assets: { items: [], nextCursor: 'again' } }) });
  assert.deepEqual(await client(fake).photoIds({ albums: [uuid(10)] }), []);
  assert.equal(fake.calls.length, 1);
});

test('stops after enough pages even if each one is short', async () => {
  let n = 0;
  const fake = fakeImmich({ 'POST /api/search/metadata': () => Response.json({ assets: { items: [asset((n += 1), 1)], nextCursor: 'more' } }) });
  await client(fake).photoIds({ albums: [uuid(10)] }, 2000);
  assert.equal(fake.calls.length, 3);
});
