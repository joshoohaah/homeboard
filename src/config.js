import { readFile } from 'node:fs/promises';
import { deepMerge, readCompose } from './settings-sources.js';
import { THEMES, FONTS } from './themes.js';

const SOURCE_TYPES = new Set(['google', 'ics', 'static']);
export const PRESETS = ['left', 'right', 'top', 'calendar', 'photos'];
export const MAX_SCREENS = 6;
export const SCHEDULE_ROWS = 3;
export const WIDGETS = ['clock', 'weather', 'aqi', 'forecast', 'word', 'quote', 'joke', 'photos', 'custom'];
export const NIGHT_PARTS = ['clock', 'date', 'next', 'weather'];
export const WINDOW_ROWS = 3;
const DEFAULT_NIGHT = {
  enabled: false, mode: 'auto', brightness: 40, show: ['clock', 'date', 'next'],
  windows: [{ days: [0, 1, 2, 3, 4, 5, 6], start: '22:00', end: '06:00' }],
};
const DEFAULT_ALERTS = { webhook: '', delayMinutes: 60 };
const DEFAULT_IMMICH = { url: '', publicUrl: '', albums: [], people: [] };
const DEFAULT_LOOK = { theme: 'classic', accent: '', font: '' };
const MAX_PLACE_LENGTH = 100;
export const MAX_IMMICH_PICKS = 100;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DEFAULT_LAYOUT = { preset: 'left', legend: true, widgets: ['clock', 'weather', 'aqi', 'forecast', 'word', 'photos'] };
const DEFAULTS = {
  title: 'Homeboard', weeks: 3, weekStart: 'monday', timeFormat: 'short',
  refreshMinutes: 5, photoSeconds: 30, colorRules: [], shorten: [], calendars: [], screens: [], schedule: [],
};
const HEX = /^#[0-9a-f]{6}$/i;
const MAX_RULE_LENGTH = 200;
const MAX_NAME_LENGTH = 60;

function fail(message) { throw new Error(`Settings: ${message}`); }

function checkCalendar(cal, i) {
  const where = `calendars[${i}]`;
  if (typeof cal.name !== 'string' || !cal.name.trim() || cal.name.length > MAX_NAME_LENGTH) fail(`${where} needs a name of up to ${MAX_NAME_LENGTH} characters`);
  if (!SOURCE_TYPES.has(cal.type)) fail(`${where} type must be google, ics or static`);
  if (cal.type === 'google' && (!/^[\w-]+$/.test(cal.account ?? '') || !cal.calendar)) fail(`${where} needs account and calendar`);
  if (cal.type === 'ics' && (!/^(https?|webcal):\/\//.test(cal.url ?? '') || !URL.canParse(cal.url))) fail(`${where} needs an http(s) or webcal url`);
  if (!HEX.test(cal.color ?? '')) fail(`${where} color must look like #aabbcc`);
  if (cal.icon && !/^[a-z0-9-]+$/.test(cal.icon)) fail(`${where} icon must be an MDI icon name`);
}

function checkLayout(layout, where = 'layout') {
  if (!PRESETS.includes(layout.preset)) fail(`${where}.preset must be one of ${PRESETS.join(', ')}`);
  if (typeof layout.legend !== 'boolean') fail(`${where}.legend must be true or false`);
  const { widgets } = layout;
  if (!Array.isArray(widgets) || widgets.some((w) => !WIDGETS.includes(w)) || new Set(widgets).size !== widgets.length) {
    fail(`${where}.widgets must list each of ${WIDGETS.join(', ')} at most once`);
  }
  if (layout.preset === 'photos' && !widgets.includes('photos')) fail(`${where}: the photos preset needs the photos widget`);
}

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/** Named layouts that the schedule shows (spec 005). */
function checkScreens(screens) {
  if (!Array.isArray(screens) || screens.length > MAX_SCREENS) fail(`screens must be a list of up to ${MAX_SCREENS}`);
  screens.forEach((s, i) => {
    const where = `screens[${i}]`;
    if (!isObject(s)) fail(`${where} must be a screen like { name, preset, legend, widgets, seconds }`);
    if (typeof s.name !== 'string' || !s.name.trim() || s.name.length > MAX_NAME_LENGTH) fail(`${where} needs a name of up to ${MAX_NAME_LENGTH} characters`);
    // The schedule form lists screens separated by commas, and trims each name.
    if (s.name.includes(',') || s.name !== s.name.trim()) fail(`${where}.name cannot contain commas or start or end with a space`);
    checkLayout(s, where);
    if (s.theme !== undefined && s.theme !== '' && !THEMES.includes(s.theme)) fail(`${where}.theme must be one of ${THEMES.join(', ')}, or empty for the main theme`);
    if (!Number.isInteger(s.seconds) || s.seconds < 15 || s.seconds > 3600) fail(`${where}.seconds must be 15-3600`);
  });
  if (new Set(screens.map((s) => s.name)).size !== screens.length) fail('screen names must be unique');
}

/** When screens show: like quiet windows, but equal times mean all day. */
function checkSchedule(schedule, screens) {
  if (!Array.isArray(schedule) || schedule.length > SCHEDULE_ROWS) fail(`schedule must be a list of up to ${SCHEDULE_ROWS}`);
  const names = new Set(screens.map((s) => s.name));
  schedule.forEach((row, i) => {
    const where = `schedule[${i}]`;
    if (!isObject(row)) fail(`${where} must be a row like { days, start, end, screens }`);
    const days = Array.isArray(row.days) ? row.days : [];
    if (!days.length || days.some((d) => !Number.isInteger(d) || d < 0 || d > 6)) fail(`${where} needs days (0 = Sunday to 6 = Saturday)`);
    if (!HHMM.test(row.start ?? '') || !HHMM.test(row.end ?? '')) fail(`${where} needs start and end times like 06:30`);
    if (!Array.isArray(row.screens) || !row.screens.length) fail(`${where} needs at least one screen`);
    const unknown = row.screens.filter((n) => !names.has(n));
    if (unknown.length) fail(`${where} names a screen that does not exist: ${unknown.join(', ')}`);
  });
}

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

// Intl also accepts other cases, offsets and abbreviations, which TZ does not: only canonical names are allowed.
const ZONES = new Set([...Intl.supportedValuesOf('timeZone'), 'UTC']);
export const isTimeZone = (zone) => ZONES.has(zone);
/** The canonical spelling of a zone typed in any case, or the input unchanged. */
export const canonicalZone = (zone) => [...ZONES].find((z) => z.toLowerCase() === zone?.trim().toLowerCase()) ?? zone?.trim();

function checkNight(night) {
  if (typeof night.enabled !== 'boolean') fail('night.enabled must be true or false');
  if (!['auto', 'on', 'off'].includes(night.mode)) fail('night.mode must be auto, on or off');
  if (!Number.isInteger(night.brightness) || night.brightness < 5 || night.brightness > 100) fail('night.brightness must be 5-100');
  if (!Array.isArray(night.show) || night.show.some((p) => !NIGHT_PARTS.includes(p))) fail(`night.show may list ${NIGHT_PARTS.join(', ')}`);
  if (!Array.isArray(night.windows) || night.windows.length > WINDOW_ROWS) fail(`night.windows must be a list of up to ${WINDOW_ROWS}`);
  for (const w of night.windows) {
    const days = Array.isArray(w.days) ? w.days : [];
    if (!days.length || days.some((d) => !Number.isInteger(d) || d < 0 || d > 6)) fail('night.windows: each needs days (0 = Sunday to 6 = Saturday)');
    if (!HHMM.test(w.start ?? '') || !HHMM.test(w.end ?? '') || w.start === w.end) fail('night.windows: each needs different start and end times like 22:00');
  }
}

const isHttpUrl = (s) => /^https?:\/\//.test(s) && URL.canParse(s);

function checkImmich(immich) {
  for (const key of ['url', 'publicUrl']) {
    if (typeof immich[key] !== 'string' || (immich[key] !== '' && !isHttpUrl(immich[key]))) fail(`immich.${key} must be empty or an http(s) URL`);
  }
  for (const key of ['albums', 'people']) {
    const ids = immich[key];
    if (!Array.isArray(ids) || ids.length > MAX_IMMICH_PICKS || ids.some((id) => !UUID.test(id ?? ''))) {
      fail(`immich.${key} must be a list of up to ${MAX_IMMICH_PICKS} Immich IDs`);
    }
  }
}

function checkLook(look) {
  if (!THEMES.includes(look.theme)) fail(`look.theme must be one of ${THEMES.join(', ')}`);
  if (look.accent !== '' && !HEX.test(look.accent ?? '')) fail('look.accent must be empty or a color like #aabbcc');
  if (!FONTS.includes(look.font)) fail(`look.font must be empty or one of ${FONTS.filter(Boolean).join(', ')}`);
}

function checkAlerts(alerts) {
  const ok = alerts.webhook === '' || (/^https?:\/\//.test(alerts.webhook ?? '') && URL.canParse(alerts.webhook));
  if (!ok) fail('alerts.webhook must be empty or an http(s) URL');
  if (!Number.isInteger(alerts.delayMinutes) || alerts.delayMinutes < 5 || alerts.delayMinutes > 1440) fail('alerts.delayMinutes must be 5-1440');
}

function checkShorten(rule, i) {
  const where = `shorten[${i}]`;
  if (typeof rule.match !== 'string' || !rule.match || rule.match.length > MAX_RULE_LENGTH) fail(`${where} needs a match of 1-${MAX_RULE_LENGTH} characters`);
  if (typeof rule.replace !== 'string' || rule.replace.length > MAX_RULE_LENGTH) fail(`${where} replace must be text`);
  if (rule.regex) {
    try { new RegExp(rule.match, 'gi'); } catch (err) { fail(`${where} is not a valid pattern: ${err.message}`); }
    // A repeated group that itself repeats, like (\w+)+, can take minutes on one title.
    if (/\((?:[^()\\]|\\.)*[+*}](?:[^()\\]|\\.)*\)[+*{]/.test(rule.match)) fail(`${where}: a repeated group inside a repeat can freeze the board; simplify the pattern`);
  }
}

export function validateConfig(raw) {
  const config = {
    ...DEFAULTS, ...raw, layout: { ...DEFAULT_LAYOUT, ...raw.layout },
    night: { ...DEFAULT_NIGHT, ...raw.night }, alerts: { ...DEFAULT_ALERTS, ...raw.alerts },
    immich: { ...DEFAULT_IMMICH, ...raw.immich }, look: { ...DEFAULT_LOOK, ...raw.look },
  };
  if (!Array.isArray(config.calendars)) fail('calendars must be a list');
  config.calendars.forEach(checkCalendar);
  // Names key the cache, so a duplicate would show one calendar's events twice.
  if (new Set(config.calendars.map((c) => c.name)).size !== config.calendars.length) fail('calendar names must be unique');
  if (!Number.isInteger(config.weeks) || config.weeks < 1 || config.weeks > 6) fail('weeks must be 1-6');
  if (!['monday', 'sunday'].includes(config.weekStart)) fail('weekStart must be monday or sunday');
  if (!['short', 'long'].includes(config.timeFormat)) fail('timeFormat must be short or long');
  for (const key of ['refreshMinutes', 'photoSeconds']) {
    if (!(config[key] >= 1)) fail(`${key} must be at least 1`);
  }
  const { latitude, longitude } = config.location ?? {};
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) fail('location needs latitude and longitude');
  if (!['fahrenheit', 'celsius', undefined].includes(config.location.units)) fail('location.units must be fahrenheit or celsius');
  const { name } = config.location;
  if (name !== undefined && (typeof name !== 'string' || name.length > MAX_PLACE_LENGTH)) fail(`location.name must be text of up to ${MAX_PLACE_LENGTH} characters`);
  checkLook(config.look);
  for (const r of config.colorRules) {
    if (typeof r.match !== 'string' || !r.match || !HEX.test(r.color ?? '')) fail('colorRules: each needs match and color');
  }
  checkLayout(config.layout);
  checkScreens(config.screens);
  checkSchedule(config.schedule, config.screens);
  checkNight(config.night);
  checkAlerts(config.alerts);
  checkImmich(config.immich);
  if (config.timeZone !== undefined && !isTimeZone(config.timeZone)) fail(`timeZone "${config.timeZone}" is not a known time zone, e.g. America/Chicago`);
  if (!Array.isArray(config.shorten)) fail('shorten must be a list');
  config.shorten.forEach(checkShorten);
  return config;
}

/** What the admin page saved; missing is fine when compose provides the settings. */
async function readAdminFile(path) {
  try { return JSON.parse(await readFile(path, 'utf8')); } catch (err) {
    if (err.code === 'ENOENT') return {};
    throw new Error(`Settings: ${path} could not be read (${err instanceof SyntaxError ? 'not valid JSON' : err.code})`);
  }
}

/**
 * Effective settings: defaults < admin file < CONFIG_FILE < HOMEBOARD_* variables.
 * @returns {Promise<{ config: object, compose: { settings: object, sources: Record<string, string>, file: string|null } }>}
 */
/** Adds where a bad setting came from: a variable, CONFIG_FILE, or the admin page's data/config.json. */
function blame(err, compose) {
  const text = err.message.replace(/^Settings: /, '');
  const path = text.match(/^[\w.]+/)?.[0] ?? '';
  const hits = Object.entries(compose.sources)
    .filter(([p]) => p === path || p.startsWith(`${path}.`) || path.startsWith(`${p}.`) || path.startsWith(`${p}[`))
    .map(([, from]) => from);
  const from = hits.length ? [...new Set(hits)].join(', ') : 'data/config.json (the admin page) or the defaults';
  return new Error(`Settings: ${text} (set by ${from})`);
}

export async function loadSettings(adminFile, env) {
  const compose = readCompose(env, adminFile);
  const admin = await readAdminFile(adminFile);
  try {
    return { config: validateConfig(deepMerge(admin, compose.settings)), compose, admin };
  } catch (err) {
    throw blame(err, compose);
  }
}

export async function loadConfig(path) {
  return (await loadSettings(path, {})).config;
}
