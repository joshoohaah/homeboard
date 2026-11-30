import './setup.js';
import test, { beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { validateConfig } from '../src/config.js';
import { readVariables } from '../src/settings-sources.js';
import { ConfigStore } from '../src/config-edit.js';
import { SCREEN_SETTINGS } from '../src/screen-edits.js';
import { Board } from '../src/board.js';
import { searchPlaces } from '../src/places.js';
import { lookHtml, locationHtml } from '../src/admin-look.js';
import { screensHtml } from '../src/admin-screens.js';
import { createApp } from '../src/app.js';

const BASE = { location: { latitude: 1, longitude: 2 } };
const realFetch = globalThis.fetch;
let board, store, geocoder;

beforeEach(async () => {
  const dir = await mkdtemp(join(tmpdir(), 'hb-look-'));
  board = new Board({ config: validateConfig(BASE), photos: { scan: async () => [], ids: () => [] }, google: {}, dataDir: dir, log() {}, now: () => new Date(2026, 10, 30, 9) });
  store = new ConfigStore({ board, file: join(dir, 'config.json'), iconExists: async () => true });
  geocoder = () => Response.json({ results: [
    { name: 'Springfield', admin1: 'Missouri', country: 'United States', country_code: 'US', latitude: 37.21533, longitude: -93.29824 },
    { name: 'Springfield', admin1: 'Illinois', country: 'United States', country_code: 'US', latitude: 39.80172, longitude: -89.64371 },
  ] });
  globalThis.fetch = async (url) => (new URL(url).host === 'geocoding-api.open-meteo.com' ? geocoder(new URL(url)) : new Response('', { status: 503 }));
});
afterEach(() => { globalThis.fetch = realFetch; });

test('the look defaults to Classic with its own font and accent', () => {
  assert.deepEqual(validateConfig(BASE).look, { theme: 'classic', accent: '', font: '' });
});

test('bad looks are refused with the setting named', () => {
  assert.throws(() => validateConfig({ ...BASE, look: { theme: 'neon' } }), /look\.theme must be one of classic, midnight/);
  assert.throws(() => validateConfig({ ...BASE, look: { accent: 'red' } }), /look\.accent/);
  assert.throws(() => validateConfig({ ...BASE, look: { font: 'comic' } }), /look\.font/);
  assert.throws(() => validateConfig({ ...BASE, location: { ...BASE.location, name: 'x'.repeat(101) } }), /location\.name/);
});

test('compose variables set the look and the place name', () => {
  const { settings } = readVariables({ HOMEBOARD_THEME: ' Paper ', HOMEBOARD_ACCENT: '#AA3300', HOMEBOARD_FONT: 'serif', HOMEBOARD_LOCATION_NAME: ' Home ' });
  assert.deepEqual(settings.look, { theme: 'paper', accent: '#aa3300', font: 'serif' });
  assert.equal(settings.location.name, 'Home');
});

test('the admin page saves a look; the accent only counts when ticked', async () => {
  await store.apply('look', { theme: 'midnight', font: 'rounded', accent: '#FF8800' });
  assert.deepEqual(board.config.look, { theme: 'midnight', font: 'rounded', accent: '' });
  await store.apply('look', { theme: 'midnight', font: '', accent: '#FF8800', useAccent: 'on' });
  assert.deepEqual(board.config.look, { theme: 'midnight', font: '', accent: '#ff8800' });
  assert.deepEqual(board.snapshot().look, board.config.look, 'the page gets the look');
});

test('a compose theme is locked on the page and kept on save', async () => {
  const compose = { settings: { look: { theme: 'warm' } }, sources: { 'look.theme': 'HOMEBOARD_THEME' }, file: null };
  board.setConfig(validateConfig({ ...BASE, look: { theme: 'warm' } }));
  const locked = new ConfigStore({ board, file: join(store.file, '..', 'locked.json'), iconExists: async () => true, compose });
  await locked.apply('look', { theme: 'paper', font: 'mono' });
  assert.equal(board.config.look.theme, 'warm');
  assert.equal(board.config.look.font, 'mono');
  assert.match(lookHtml(board.config, 't', compose), /<select name="theme" disabled title="Set in compose by HOMEBOARD_THEME">/);
});

test('the Look section shows a swatch strip and a preview link per theme', () => {
  const html = lookHtml(board.config, 't', null);
  for (const t of ['classic', 'midnight', 'slate', 'paper', 'warm']) assert.match(html, new RegExp(`href="/admin/preview\\?theme=${t}" target="_blank"`));
  assert.match(html, /background:#f3eee3/, 'paper\'s background');
  assert.match(html, /<option value="classic" selected>/);
});

test('a screen can have its own theme, or use the main one', () => {
  const add = (f) => SCREEN_SETTINGS['screen-save'](board.config, { name: 'evening', preset: 'calendar', seconds: '60', ...f });
  assert.equal(validateConfig(add({ theme: 'paper' })).screens[0].theme, 'paper');
  assert.equal('theme' in validateConfig(add({ theme: '' })).screens[0], false);
  assert.throws(() => validateConfig(add({ theme: 'neon' })), /screens\[0\]\.theme/);
  const html = screensHtml(validateConfig(add({ theme: 'paper' })), 't', null);
  assert.match(html, /<option value="paper" selected>/);
});

test('place search puts the region the owner typed first and rounds coordinates', async () => {
  const places = await searchPlaces('Springfield, IL');
  assert.deepEqual(places[0], { name: 'Springfield, Illinois, United States', latitude: 39.8017, longitude: -89.6437 });
  assert.equal(places.length, 2);
  let asked;
  geocoder = (url) => { asked = url.searchParams.get('name'); return Response.json({}); };
  assert.deepEqual(await searchPlaces('  Nowhere , XY'), []);
  assert.equal(asked, 'Nowhere', 'only the town name is sent');
  assert.deepEqual(await searchPlaces(' , '), []);
});

test('the location section lists matches as one-click choices, escaped', async () => {
  geocoder = () => Response.json({ results: [{ name: '<b>Odd</b>', country: 'Testland', latitude: 10, longitude: 20 }] });
  const html = await locationHtml(board.config, 't', null, 'odd');
  assert.match(html, /&#60;b&#62;Odd&#60;\/b&#62;, Testland \(10, 20\)/);
  assert.match(html, /name="latitude" value="10"/);
  assert.doesNotMatch(html, /<b>Odd/);
});

test('when the search is down, the page says so and keeps manual entry', async () => {
  geocoder = () => new Response('', { status: 500 });
  const html = await locationHtml(board.config, 't', null, 'Springfield');
  assert.match(html, /place search is not answering/);
  assert.match(html, /name="latitude" step="any"/);
});

test('saving a place stores its coordinates, units and name; an empty name removes it', async () => {
  await store.apply('location', { latitude: '39.8017', longitude: '-89.6437', units: 'celsius', name: 'Springfield, Illinois' });
  assert.deepEqual(board.config.location, { latitude: 39.8017, longitude: -89.6437, units: 'celsius', name: 'Springfield, Illinois' });
  assert.match(await locationHtml(board.config, 't', null), /for <strong>Springfield, Illinois<\/strong>, in celsius/);
  await store.apply('location', { latitude: '1', longitude: '2', units: 'fahrenheit', name: ' ' });
  assert.deepEqual(board.config.location, { latitude: 1, longitude: 2, units: 'fahrenheit' });
  await assert.rejects(store.apply('location', { latitude: 'abc', longitude: '2', units: 'fahrenheit' }), /latitude/);
});

test('compose coordinates lock the fields and hide the search', async () => {
  const compose = { settings: {}, sources: { 'location.latitude': 'HOMEBOARD_LATITUDE', 'location.longitude': 'HOMEBOARD_LONGITUDE' }, file: null };
  const html = await locationHtml(board.config, 't', compose, 'Springfield');
  assert.doesNotMatch(html, /name="place"/);
  assert.match(html, /name="latitude"[^>]*disabled/);
});

test('Preview opens the board in that theme, with the display cookie when a key is set', async () => {
  const app = createApp({ board, photos: { render: async () => null }, store, google: { configured: false, tokens: async () => ({}) },
    custom: { refresh: async () => {}, version: 1, css: '', html: '' }, photoImport: { status: '' }, log() {},
    env: { ADMIN_PASSWORD: 'pw', DISPLAY_KEY: 'k' } });
  await new Promise((r) => app.listen(0, r));
  const base = `http://127.0.0.1:${app.address().port}`;
  const get = (path, headers = {}) => realFetch(base + path, { redirect: 'manual', headers });
  const basic = { authorization: `Basic ${btoa('admin:pw')}` };
  try {
    assert.equal((await get('/admin/preview?theme=paper')).status, 401);
    assert.equal((await get('/admin/preview?theme=neon', basic)).status, 400);
    const res = await get('/admin/preview?theme=paper', basic);
    assert.equal(res.headers.get('location'), '/?theme=paper');
    const cookie = res.headers.get('set-cookie').split(';')[0];
    assert.equal((await get('/?theme=paper')).status, 403, 'without the cookie');
    assert.equal((await get('/?theme=paper', { cookie })).status, 200);
    assert.match(lookHtml(board.config, 't', null), /href="\/admin\/preview\?theme=paper"/);
  } finally {
    app.close();
    app.closeAllConnections();
  }
});

test('US state codes find the right state, not just names that start with them', async () => {
  geocoder = () => Response.json({ results: [
    { name: 'Springfield', admin1: 'Missouri', country: 'United States', country_code: 'US', latitude: 1, longitude: 1 },
    { name: 'Springfield', admin1: 'Texas', country: 'United States', country_code: 'US', latitude: 2, longitude: 2 },
    { name: 'Springfield', admin1: 'Tennessee', country: 'United States', country_code: 'US', latitude: 3, longitude: 3 },
  ] });
  assert.equal((await searchPlaces('Springfield, TN'))[0].name, 'Springfield, Tennessee, United States');
  assert.equal((await searchPlaces('Springfield, tx'))[0].name, 'Springfield, Texas, United States');
  assert.equal((await searchPlaces('Springfield, Tenn'))[0].name, 'Springfield, Tennessee, United States', 'or the start of a name');
});

test('a very long place name is cut to fit, so picking it saves', async () => {
  geocoder = () => Response.json({ results: [{ name: 'L'.repeat(80), admin1: 'R'.repeat(40), country: 'C', latitude: 1, longitude: 2 }] });
  const [place] = await searchPlaces('long');
  assert.equal(place.name.length, 100);
  await store.apply('location', { ...place, units: 'fahrenheit' });
  assert.equal(board.config.location.name, place.name);
});

test('missing coordinates are refused, not saved as 0', async () => {
  await assert.rejects(store.apply('location', { latitude: '', longitude: '2', units: 'fahrenheit' }), /Enter the latitude/);
  await assert.rejects(store.apply('location', { latitude: '1', units: 'fahrenheit' }), /Enter the longitude/);
  assert.deepEqual(board.config.location, BASE.location);
});
