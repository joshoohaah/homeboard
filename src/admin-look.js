import { esc, hidden, option, checked, locker, lockNote } from './admin-settings.js';
import { THEMES, THEME_LABELS, FONTS, FONT_LABELS, themeVariables } from './themes.js';
import { searchPlaces } from './places.js';

const SWATCH_VARS = ['--hb-bg', '--hb-card-bg', '--hb-accent', '--hb-text'];
const SWATCHES = themeVariables();
const COLOR = /^#[0-9a-f]{3,8}$/i;

/** A strip of a theme's main colors, so themes can be compared without opening the board. */
function swatches(name) {
  const colors = SWATCH_VARS.map((v) => SWATCHES[name]?.[v]).filter((c) => COLOR.test(c ?? ''));
  const chips = colors.map((c) => `<span style="display:inline-block;width:1.4rem;height:1.4rem;background:${c};border:1px solid #8888"></span>`).join('');
  return `<tr><td>${esc(THEME_LABELS[name])}</td><td>${chips}</td><td><a href="/admin/preview?theme=${name}" target="_blank" rel="noreferrer">Preview</a></td></tr>`;
}

export function lookHtml(config, token, compose) {
  const { look } = config;
  const lk = locker(compose);
  return `${lockNote(compose, ['look.theme', 'look.accent', 'look.font'])}
<table class="compact"><tbody>${THEMES.map(swatches).join('')}</tbody></table>
<p><small>Preview opens the board in a new tab with that theme; only that tab changes, until it is reloaded without
<code>?theme=</code>. Screens can have their own theme (under Screens). Quiet mode keeps its dark screen.</small></p>
<form method="post" action="/admin/save">${hidden({ token, section: 'look' })}
<div class="grid">
<label>Theme<select name="theme"${lk('look.theme')}>${THEMES.map((t) => option(t, THEME_LABELS[t], look.theme)).join('')}</select></label>
<label>Font<select name="font"${lk('look.font')}>${FONTS.map((f) => option(f, FONT_LABELS[f], look.font)).join('')}</select></label>
<label>Accent (today's circle)<input type="color" name="accent" value="${esc(look.accent || '#2563eb')}"${lk('look.accent')}></label>
</div>
<label><input type="checkbox" name="useAccent"${checked(Boolean(look.accent))}${lk('look.accent')}> Use this accent instead of the theme's</label>
<button name="action" value="look">Save look</button></form>`;
}

/** Search results as one-click forms, or why there are none. */
async function placeResults(query, units, token) {
  if (!query) return '';
  let places;
  try { places = await searchPlaces(query); } catch (err) {
    return `<p>The place search is not answering (${esc(err.message)}). Enter latitude and longitude below instead.</p>`;
  }
  if (!places.length) return `<p>No place called "${esc(query)}". Try the town name alone.</p>`;
  return places.map((p) => `<form method="post" action="/admin/save" class="row">${hidden({ token, section: 'location', latitude: p.latitude, longitude: p.longitude, name: p.name, units })}
<small>${esc(p.name)} (${p.latitude}, ${p.longitude})</small><button name="action" value="location">Use this place</button></form>`).join('');
}

export async function locationHtml(config, token, compose, query) {
  const { latitude, longitude, units = 'fahrenheit', name } = config.location;
  const lk = locker(compose);
  const locked = ['location.latitude', 'location.longitude'].some((p) => compose?.sources?.[p]);
  const search = locked ? '' : `<form action="/admin#location" class="row"><input name="place" value="${esc(query ?? '')}" placeholder="Town, e.g. Springfield, IL" aria-label="Place" required maxlength="100"><button>Search</button></form>
${await placeResults(query, units, token)}`;
  return `<p>Weather and air quality are for <strong>${esc(name || `${latitude}, ${longitude}`)}</strong>, in ${esc(units)}.</p>
${lockNote(compose, ['location.latitude', 'location.longitude', 'location.units', 'location.name'])}${search}
<form method="post" action="/admin/save">${hidden({ token, section: 'location' })}
<div class="grid">
<label>Latitude<input type="number" name="latitude" step="any" min="-90" max="90" value="${latitude}" required${lk('location.latitude')}></label>
<label>Longitude<input type="number" name="longitude" step="any" min="-180" max="180" value="${longitude}" required${lk('location.longitude')}></label>
<label>Name on this page<input name="name" value="${esc(name ?? '')}" maxlength="100"${lk('location.name')}></label>
<label>Units<select name="units"${lk('location.units')}>${option('fahrenheit', 'Fahrenheit', units)}${option('celsius', 'Celsius', units)}</select></label>
</div>
<button name="action" value="location">Save location</button></form>`;
}
