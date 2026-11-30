import './setup.js';
import test, { before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { ImmichPhotos } from '../src/immich-photos.js';
import { Photos } from '../src/photos.js';
import { Board } from '../src/board.js';
import { ConfigStore } from '../src/config-edit.js';
import { createApp } from '../src/app.js';
import { validateConfig } from '../src/config.js';
import { readVariables, readSecret } from '../src/settings-sources.js';
import { immichHtml } from '../src/admin-immich.js';

const uuid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const ALBUM = uuid(100);
const PERSON = uuid(200);
const realFetch = globalThis.fetch;
let jpeg, dir, clock, immichUp, searches, previews, board, immich, server, base, token;

function fakeFetch(href, init = {}) {
  const url = new URL(href);
  if (url.host !== 'immich.test:2283') return Promise.resolve(new Response('', { status: 503 }));
  if (!immichUp) return Promise.reject(new TypeError('fetch failed'));
  if (init.headers?.['x-api-key'] !== 'good-key') return Promise.resolve(new Response('', { status: 401 }));
  const p = url.pathname;
  if (p === '/api/server/version') return Promise.resolve(Response.json({ major: 3, minor: 3, patch: 5 }));
  if (p === '/api/albums') return Promise.resolve(Response.json([{ id: ALBUM, albumName: '<b>Trips</b>', assetCount: 2 }]));
  if (p === '/api/people') return Promise.resolve(Response.json({ people: [{ id: PERSON, name: 'Sam' }], hasNextPage: false }));
  if (p === '/api/search/metadata') {
    searches += 1;
    return Promise.resolve(Response.json({ assets: { items: [{ id: uuid(1), fileCreatedAt: '2026-01-02T00:00:00Z' }, { id: uuid(2), fileCreatedAt: '2026-01-01T00:00:00Z' }] } }));
  }
  if (p.startsWith('/api/assets/')) { previews.push(p); return Promise.resolve(new Response(jpeg)); }
  return Promise.resolve(new Response('', { status: 404 }));
}

before(async () => {
  jpeg = await sharp({ create: { width: 3000, height: 2000, channels: 3, background: 'green' } }).jpeg().toBuffer();
  globalThis.fetch = fakeFetch;
});
after(() => { globalThis.fetch = realFetch; });

beforeEach(async () => {
  server?.close();
  dir = await mkdtemp(join(tmpdir(), 'hb-immich-'));
  clock = new Date(2026, 10, 30, 9);
  immichUp = true;
  searches = 0;
  previews = [];
  const config = validateConfig({ location: { latitude: 1, longitude: 2 }, immich: { url: 'http://immich.test:2283', albums: [ALBUM] } });
  immich = new ImmichPhotos({ dataDir: dir, settings: () => board.config.immich });
  await immich.saveKey('good-key');
  const photos = new Photos([], immich);
  board = new Board({ config, photos, immich, google: {}, dataDir: dir, log() {}, now: () => clock });
  const store = new ConfigStore({ board, file: join(dir, 'config.json'), iconExists: async () => true });
  const custom = { refresh: async () => {}, version: 1, css: '', html: '' };
  server = createApp({ board, photos, immich, store, custom, google: { configured: false, tokens: async () => ({}) }, photoImport: { status: '' },
    log() {}, env: { ADMIN_PASSWORD: 'pw' } });
  await new Promise((r) => server.listen(0, r));
  base = `http://127.0.0.1:${server.address().port}`;
  token = (await (await admin('/admin')).text()).match(/name="token" value="([^"]+)"/)?.[1];
});
after(() => server?.close());

const admin = (path) => realFetch(base + path, { headers: { authorization: `Basic ${btoa('admin:pw')}` } });
const save = (fields) => realFetch(`${base}/admin/save`, { method: 'POST', redirect: 'manual', headers: { authorization: `Basic ${btoa('admin:pw')}` }, body: new URLSearchParams({ token, ...fields }) });
const photo = (id) => realFetch(`${base}/photos/${id}`);

test('the board lists Immich photos and serves them resized, without the key or Immich IDs', async () => {
  await board.refresh();
  const snap = board.snapshot();
  assert.equal(snap.photos.length, 2);
  assert.ok(snap.photos.every((id) => /^[0-9a-f]{16}$/.test(id)));
  const text = JSON.stringify(snap);
  assert.ok(!text.includes('good-key') && !text.includes(uuid(1)) && !text.includes('immich.test'));
  const res = await photo(snap.photos[0]);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('content-type'), 'image/jpeg');
  const { width } = await sharp(Buffer.from(await res.arrayBuffer())).metadata();
  assert.equal(width, 1200);
  assert.deepEqual(previews, [`/api/assets/${uuid(1)}/thumbnail`]);
});

test('an unknown photo ID is 404 and never reaches Immich', async () => {
  await board.refresh();
  assert.equal((await photo('0123456789abcdef')).status, 404);
  assert.equal(previews.length, 0);
});

test('a photo answers 502 while Immich is down', async () => {
  await board.refresh();
  immichUp = false;
  assert.equal((await photo(board.snapshot().photos[0])).status, 502);
});

test('the list is fetched hourly and kept while Immich is down', async () => {
  await board.refresh();
  await board.refresh();
  assert.equal(searches, 1, 'reused within the hour');
  clock = new Date(clock.getTime() + 61 * 60_000);
  immichUp = false;
  await board.refresh();
  assert.equal(board.snapshot().photos.length, 2, 'last good list kept');
  assert.match(board.status().find((s) => s.key === 'immich').error, /could not be reached/);
  immichUp = true;
  await board.refresh();
  assert.equal(searches, 2);
});

test('the list survives a restart through the board cache', async () => {
  await board.refresh();
  const again = new Board({ config: board.config, photos: new Photos([], immich), immich, google: {}, dataDir: dir, log() {}, now: () => clock });
  immich.use([]);
  await again.load();
  assert.equal(immich.ids().length, 2);
});

test('choosing nothing empties the list and stops asking Immich', async () => {
  await board.refresh();
  assert.equal((await save({ action: 'immich-pick' })).status, 303);
  assert.deepEqual(board.config.immich.albums, []);
  assert.equal(board.snapshot().photos.length, 0);
  assert.equal(board.status().some((s) => s.key === 'immich'), false);
});

test('the admin page lists albums and people, escaped, and saves the choice', async () => {
  const html = await (await admin('/admin')).text();
  assert.match(html, /Connected to Immich v3\.3\.5/);
  assert.match(html, /&#60;b&#62;Trips&#60;\/b&#62; \(2\)/);
  assert.match(html, new RegExp(`name="album-${ALBUM}" checked`));
  assert.doesNotMatch(html, /good-key/);
  assert.equal((await save({ action: 'immich-pick', [`person-${PERSON}`]: 'on' })).status, 303);
  assert.deepEqual(board.config.immich, { url: 'http://immich.test:2283', publicUrl: '', albums: [], people: [PERSON] });
});

test('the admin page shows why Immich could not be asked', async () => {
  await immich.saveKey('wrong-key');
  assert.match(await (await admin('/admin')).text(), /401 .*check the API key/);
});

test('the key is saved privately, kept when the field is empty, and can be removed', async () => {
  assert.equal((await save({ action: 'immich', url: 'http://immich.test:2283', publicUrl: 'https://p.test', key: '' })).status, 303);
  assert.equal(immich.key, 'good-key');
  assert.equal(board.config.immich.publicUrl, 'https://p.test');
  assert.equal((await readFile(join(dir, 'immich-key'), 'utf8')), 'good-key');
  if (process.platform !== 'win32') assert.equal((await stat(join(dir, 'immich-key'))).mode & 0o777, 0o600);
  assert.equal((await save({ action: 'immich', url: 'http://immich.test:2283', clear: 'on' })).status, 303);
  assert.equal(immich.keyFrom, null);
  await assert.rejects(readFile(join(dir, 'immich-key')), { code: 'ENOENT' });
  assert.equal((await save({ action: 'immich', url: 'ftp://x' })).status, 400);
});

test('a key from compose wins and cannot be changed on the admin page', async () => {
  const fromCompose = new ImmichPhotos({ dataDir: dir, envKey: 'compose-key', settings: () => board.config.immich });
  await fromCompose.load();
  assert.equal(fromCompose.key, 'compose-key');
  assert.equal(fromCompose.keyFrom, 'compose');
  await assert.rejects(fromCompose.saveKey('x'), /set in compose/);
});

test('compose variables set the Immich settings; bad IDs are refused', () => {
  const { settings } = readVariables({ HOMEBOARD_IMMICH_URL: ' http://immich:2283 ', HOMEBOARD_IMMICH_ALBUMS: `${ALBUM}, ${uuid(101)}`, HOMEBOARD_IMMICH_API_KEY: 'k' });
  assert.deepEqual(settings.immich, { url: 'http://immich:2283', albums: [ALBUM, uuid(101)] });
  assert.throws(() => validateConfig({ location: { latitude: 1, longitude: 2 }, immich: { albums: ['nope'] } }), /immich\.albums/);
});

test('a bad key saves nothing, not even the addresses next to it', async () => {
  const res = await save({ action: 'immich', url: 'http://other.test:2283', key: 'has a space' });
  assert.equal(res.status, 400);
  assert.equal(board.config.immich.url, 'http://immich.test:2283');
  assert.equal(immich.key, 'good-key');
});

test('without a key the board never asks Immich', async () => {
  await immich.saveKey('');
  const calls = [];
  globalThis.fetch = (href, init) => { calls.push(String(href)); return fakeFetch(href, init); };
  try {
    await board.refresh();
    assert.equal(board.status().some((s) => s.key === 'immich'), false);
    assert.equal(calls.filter((u) => u.includes('immich.test')).length, 0);
    assert.match(await (await admin('/admin')).text(), /Set the address and an API key/);
  } finally {
    globalThis.fetch = fakeFetch;
  }
});

test('the admin page asks Immich with a short timeout', () => {
  assert.equal(immich.client({ forAdmin: true }).timeoutMs, 3000);
  assert.ok(immich.client().timeoutMs > 3000);
});

test('albums and people from compose are locked: disabled on the page and kept on save', async () => {
  const compose = { settings: { immich: { albums: [ALBUM] } }, sources: { 'immich.albums': 'HOMEBOARD_IMMICH_ALBUMS' }, file: null };
  const store = new ConfigStore({ board, file: join(dir, 'locked.json'), iconExists: async () => true, compose });
  await store.apply('immich-pick', { [`album-${uuid(999)}`]: 'on', [`person-${PERSON}`]: 'on' });
  assert.deepEqual(board.config.immich.albums, [ALBUM], 'a crafted form cannot change a compose setting');
  assert.deepEqual(board.config.immich.people, [PERSON]);
  const html = await immichHtml({ settings: board.config.immich, immich, token: 't', compose });
  assert.match(html, new RegExp(`name="album-${ALBUM}" checked disabled title="Set in compose by HOMEBOARD_IMMICH_ALBUMS"`));
  assert.doesNotMatch(html, new RegExp(`name="person-${PERSON}" checked disabled`));
});

test('the API key can come from a Docker secret file', async () => {
  const file = join(dir, 'immich_key');
  await writeFile(file, 'from-secret\n');
  const env = { HOMEBOARD_IMMICH_API_KEY_FILE: file };
  assert.doesNotThrow(() => readVariables(env), 'a known variable');
  assert.equal(readSecret(env, 'HOMEBOARD_IMMICH_API_KEY'), 'from-secret');
  assert.throws(() => readSecret({ ...env, HOMEBOARD_IMMICH_API_KEY: 'x' }, 'HOMEBOARD_IMMICH_API_KEY'), /not both/);
});
