import './setup.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { validateConfig } from '../src/config.js';
import { inWindow } from '../src/night.js';
import { activeScreens } from '../src/screens.js';
import { SETTINGS } from '../src/config-edit.js';
import { Board } from '../src/board.js';
import { screenAt } from '../public/rotation.js';

const at = (y, m, d, h, min = 0) => new Date(y, m - 1, d, h, min);
const MORNINGS = { name: 'mornings', preset: 'left', legend: true, widgets: ['clock', 'weather'], seconds: 300 };
const PHOTOS = { name: 'photos', preset: 'photos', legend: false, widgets: ['photos', 'clock'], seconds: 60 };
const EVERY_DAY = [0, 1, 2, 3, 4, 5, 6];
const settings = (over = {}) => validateConfig({
  location: { latitude: 1, longitude: 2 }, calendars: [], screens: [MORNINGS, PHOTOS], ...over,
});
const refused = (over, pattern) => assert.throws(() => settings(over), pattern);

// ---- settings ----

test('screens and schedule default to none', () => {
  const config = validateConfig({ location: { latitude: 1, longitude: 2 }, calendars: [] });
  assert.deepEqual([config.screens, config.schedule], [[], []]);
});

test('a full-screen photos preset exists, and needs the photos widget', () => {
  assert.equal(settings({ layout: { preset: 'photos', legend: false, widgets: ['photos'] } }).layout.preset, 'photos');
  refused({ layout: { preset: 'photos', legend: false, widgets: ['clock'] } }, /photos preset needs the photos widget/);
  refused({ screens: [{ ...PHOTOS, widgets: ['clock'] }] }, /screens\[0\]: the photos preset needs the photos widget/);
});

test('bad screens are refused with a readable error', () => {
  refused({ screens: [MORNINGS, { ...MORNINGS }] }, /screen names must be unique/);
  refused({ screens: [{ ...MORNINGS, name: ' ' }] }, /screens\[0\] needs a name of up to 60 characters/);
  refused({ screens: [{ ...MORNINGS, name: 'x'.repeat(61) }] }, /screens\[0\] needs a name/);
  refused({ screens: [{ ...MORNINGS, seconds: 14 }] }, /screens\[0\]\.seconds must be 15-3600/);
  refused({ screens: [{ ...MORNINGS, seconds: 3601 }] }, /seconds must be 15-3600/);
  refused({ screens: [{ ...MORNINGS, preset: 'middle' }] }, /screens\[0\]\.preset must be one of/);
  refused({ screens: [{ ...MORNINGS, widgets: ['clock', 'clock'] }] }, /screens\[0\]\.widgets must list/);
  refused({ screens: Array.from({ length: 7 }, (_, i) => ({ ...MORNINGS, name: `s${i}` })) }, /screens must be a list of up to 6/);
});

test('screen names the schedule form can carry: no commas, no spaces at either end', () => {
  refused({ screens: [{ ...MORNINGS, name: 'Mon, Wed' }] }, /screens\[0\]\.name cannot contain commas or start or end with a space/);
  refused({ screens: [{ ...MORNINGS, name: ' photos' }] }, /screens\[0\]\.name cannot contain commas/);
  assert.equal(settings({ screens: [{ ...MORNINGS, name: 'Mon & Wed mornings' }] }).screens[0].name, 'Mon & Wed mornings');
});

test('empty entries in a settings file get a readable error', () => {
  refused({ screens: [null] }, /^Error: Settings: screens\[0\] must be a screen like \{ name, preset, legend, widgets, seconds \}$/);
  refused({ schedule: [null] }, /^Error: Settings: schedule\[0\] must be a row like \{ days, start, end, screens \}$/);
});

test('bad schedule rows are refused, including unknown screens', () => {
  const row = { days: [1], start: '06:30', end: '08:30', screens: ['mornings'] };
  assert.equal(settings({ schedule: [row] }).schedule.length, 1);
  refused({ schedule: [{ ...row, screens: ['evenings'] }] }, /schedule\[0\] names a screen that does not exist: evenings/);
  refused({ schedule: [{ ...row, screens: [] }] }, /schedule\[0\] needs at least one screen/);
  refused({ schedule: [{ ...row, days: [7] }] }, /schedule\[0\] needs days/);
  refused({ schedule: [{ ...row, start: '6:30' }] }, /schedule\[0\] needs start and end times/);
  refused({ schedule: [row, row, row, row] }, /schedule must be a list of up to 3/);
});

test('a schedule row may run all day: equal start and end', () => {
  assert.equal(settings({ schedule: [{ days: EVERY_DAY, start: '00:00', end: '00:00', screens: ['photos'] }] }).schedule.length, 1);
});

// ---- when a row applies ----

test('windows: equal start and end cover the whole of each listed day', () => {
  const allDay = { days: [4], start: '00:00', end: '00:00' }; // Thursday
  assert.equal(inWindow(allDay, at(2026, 12, 3, 0, 0)), true);
  assert.equal(inWindow(allDay, at(2026, 12, 3, 23, 59)), true);
  assert.equal(inWindow(allDay, at(2026, 12, 4, 0, 0)), false, 'Friday is not listed');
});

test('the first matching row picks the screens; no match means the main layout', () => {
  const config = settings({
    schedule: [
      { days: [1, 2, 3, 4, 5], start: '06:30', end: '08:30', screens: ['mornings'] },
      { days: EVERY_DAY, start: '06:00', end: '09:00', screens: ['photos', 'mornings'] },
    ],
  });
  const names = (now) => activeScreens(config, now).map((s) => s.name);
  assert.deepEqual(names(at(2026, 12, 3, 7)), ['mornings'], 'both match on Thursday: the first wins');
  assert.deepEqual(names(at(2026, 12, 5, 7)), ['photos', 'mornings'], 'Saturday: only the second matches');
  assert.deepEqual(names(at(2026, 12, 3, 12)), [], 'noon: the main layout');
  assert.deepEqual(activeScreens(config, at(2026, 12, 3, 7))[0], {
    name: 'mornings', seconds: 300, theme: '', layout: { preset: 'left', legend: true, widgets: ['clock', 'weather'] },
  });
});

test('a row past midnight belongs to the day it starts', () => {
  const config = settings({ schedule: [{ days: [5], start: '22:00', end: '02:00', screens: ['photos'] }] }); // Friday
  assert.equal(activeScreens(config, at(2026, 12, 4, 23)).length, 1);
  assert.equal(activeScreens(config, at(2026, 12, 5, 1, 59)).length, 1, 'Saturday 01:59 is still Friday night');
  assert.equal(activeScreens(config, at(2026, 12, 5, 23)).length, 0, 'Saturday night is not listed');
});

test('rows follow wall-clock time on both DST change days', () => {
  const config = settings({ schedule: [{ days: [0], start: '01:00', end: '03:00', screens: ['photos'] }] }); // Sunday
  // America/Chicago: 2026-03-08 02:00 jumps to 03:00; 2026-11-01 02:00 falls back to 01:00.
  assert.equal(activeScreens(config, new Date('2026-03-08T07:30:00Z')).length, 1, '01:30 CST');
  assert.equal(activeScreens(config, new Date('2026-03-08T08:30:00Z')).length, 0, '03:30 CDT: the row has ended');
  assert.equal(activeScreens(config, new Date('2026-11-01T06:30:00Z')).length, 1, 'first 01:30 (CDT)');
  assert.equal(activeScreens(config, new Date('2026-11-01T07:30:00Z')).length, 1, 'second 01:30 (CST)');
  assert.equal(activeScreens(config, new Date('2026-11-01T09:30:00Z')).length, 0, '03:30 CST');
});

// ---- what the board sends ----

async function boardAt(config, now) {
  const dataDir = await mkdtemp(join(tmpdir(), 'hb-screens-'));
  return new Board({ config, google: {}, photos: { scan: async () => [], ids: () => [] }, dataDir, log() {}, now: () => now });
}

test('/api/board sends the active screens, and none during quiet hours', async () => {
  const schedule = [{ days: EVERY_DAY, start: '18:00', end: '23:00', screens: ['mornings', 'photos'] }];
  const evening = (await boardAt(settings({ schedule }), at(2026, 12, 3, 19))).snapshot();
  assert.deepEqual(evening.screens.map((s) => s.name), ['mornings', 'photos']);
  assert.equal(evening.layout.preset, 'left', 'the main layout is still sent');
  const quiet = settings({ schedule, night: { enabled: true, windows: [{ days: EVERY_DAY, start: '19:00', end: '06:00' }] } });
  const snap = (await boardAt(quiet, at(2026, 12, 3, 20))).snapshot();
  assert.ok(snap.night);
  assert.deepEqual(snap.screens, []);
});

test('daily cards used only by a screen are still fetched', async () => {
  const config = settings({ screens: [{ ...MORNINGS, widgets: ['quote'] }], layout: { preset: 'calendar', legend: true, widgets: [] } });
  const keys = (await boardAt(config, at(2026, 12, 3, 12))).status().map((s) => s.key);
  assert.ok(keys.includes('quote'));
  assert.ok(!keys.includes('joke'));
});

// ---- rotation on the page ----

test('rotation: each screen shows for its seconds, in order, then repeats', () => {
  const screens = [{ seconds: 300 }, { seconds: 60 }];
  const start = 1_000_000;
  const after = (s) => screenAt(screens, start, start + s * 1000);
  assert.deepEqual([after(0), after(299), after(300), after(359), after(360), after(659), after(660)], [0, 0, 1, 1, 0, 0, 1]);
  assert.equal(screenAt([{ seconds: 60 }], start, start + 9_999_999), 0);
  assert.equal(screenAt([], start, start), -1);
  assert.equal(after(-5), 1, 'a clock set back does not break it');
});

// ---- admin edits ----

const base = () => settings({ schedule: [{ days: [1], start: '06:30', end: '08:30', screens: ['mornings'] }] });
const screenForm = (over) => ({
  was: '', name: 'evenings', preset: 'top', legend: 'on', seconds: '120', 'show-clock': 'on', 'order-clock': '2',
  'show-photos': 'on', 'order-photos': '1', ...over,
});

test('admin: add a screen', () => {
  const next = validateConfig(SETTINGS['screen-save'](base(), screenForm()));
  assert.deepEqual(next.screens.at(-1), { name: 'evenings', preset: 'top', legend: true, widgets: ['photos', 'clock'], seconds: 120 });
});

test('admin: renaming a screen renames it in the schedule too', () => {
  const next = validateConfig(SETTINGS['screen-save'](base(), screenForm({ was: 'mornings', name: 'school', preset: 'left' })));
  assert.deepEqual(next.screens.map((s) => s.name), ['school', 'photos']);
  assert.deepEqual(next.schedule[0].screens, ['school']);
});

test('admin: a screen used by the schedule cannot be removed', () => {
  assert.throws(() => SETTINGS['screen-remove'](base(), { was: 'mornings' }), /"mornings" is used by the schedule/);
  assert.deepEqual(SETTINGS['screen-remove'](base(), { was: 'photos' }).screens.map((s) => s.name), ['mornings']);
  assert.throws(() => SETTINGS['screen-save'](base(), screenForm({ was: 'gone' })), /There is no screen called "gone"/);
});

test('admin: schedule rows from the form, skipping rows without times', () => {
  const next = validateConfig(SETTINGS.schedule(base(), {
    'r0-d1': 'on', 'r0-d2': 'on', 'r0-start': '06:30', 'r0-end': '08:30', 'r0-screens': ' mornings ,photos ',
    'r1-d0': 'on', 'r1-start': '', 'r1-end': '', 'r1-screens': 'photos',
    'r2-d6': 'on', 'r2-start': '00:00', 'r2-end': '00:00', 'r2-screens': 'photos',
  }));
  assert.deepEqual(next.schedule, [
    { days: [1, 2], start: '06:30', end: '08:30', screens: ['mornings', 'photos'] },
    { days: [6], start: '00:00', end: '00:00', screens: ['photos'] },
  ]);
});

// ---- admin page ----

test('admin page: a form per screen, one to add, and the schedule with screen names in order', async () => {
  const { screensHtml, scheduleHtml } = await import('../src/admin-screens.js');
  const config = settings({ schedule: [{ days: [1, 2], start: '06:30', end: '08:30', screens: ['mornings', 'photos'] }] });
  const html = screensHtml(config, 'tok');
  assert.equal(html.match(/value="screen-save"/g).length, 3, 'two screens and the add form');
  assert.match(html, /name="was" value="mornings"/);
  assert.match(html, /<option value="photos" selected>Full-screen photos<\/option>/);
  assert.match(html, /name="seconds"[^>]*value="300"/);
  const rows = scheduleHtml(config, 'tok');
  assert.match(rows, /name="r0-screens" value="mornings, photos"/);
  assert.match(rows, /name="r0-d1" checked/);
  assert.equal((rows.match(/name="r\d-start"/g) ?? []).length, 3);
});

test('admin page: a full set of screens offers no add form; names are escaped', async () => {
  const { screensHtml } = await import('../src/admin-screens.js');
  const six = Array.from({ length: 6 }, (_, i) => ({ ...MORNINGS, name: i ? `s${i}` : '<b>"x"' }));
  const html = screensHtml(settings({ screens: six }), 'tok');
  assert.equal(html.match(/value="screen-save"/g).length, 6);
  assert.doesNotMatch(html, /<b>"x"/);
});

test('admin page: compose-set screens and schedule show as locked, without save buttons', async () => {
  const { screensHtml, scheduleHtml } = await import('../src/admin-screens.js');
  const config = settings({ schedule: [{ days: [1], start: '06:30', end: '08:30', screens: ['mornings'] }] });
  const compose = { sources: { screens: '/c/homeboard.yaml', schedule: '/c/homeboard.yaml' } };
  for (const html of [screensHtml(config, 'tok', compose), scheduleHtml(config, 'tok', compose)]) {
    assert.match(html, /Set in compose/);
    assert.doesNotMatch(html, /<button/);
  }
});
