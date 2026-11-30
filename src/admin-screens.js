import { esc, hidden, lockNote, option, checked, widgetRows, PRESET_LABELS } from './admin-settings.js';
import { PRESETS, MAX_SCREENS, SCHEDULE_ROWS } from './config.js';
import { THEMES, THEME_LABELS } from './themes.js';

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const NEW = { name: '', preset: 'photos', legend: false, widgets: ['photos', 'clock'], seconds: 60 };

/** One screen's form; `screen` without a name is the "add" form. */
function screenForm(screen, token) {
  const adding = !screen.name;
  const remove = adding ? '' : `<button name="action" value="screen-remove" class="secondary">Remove</button>`;
  return `<form method="post" action="/admin/save">${hidden({ token, section: 'screens', was: screen.name })}
${adding ? '<h3>Add a screen</h3>' : ''}<div class="grid">
<label>Name<input name="name" value="${esc(screen.name)}" required maxlength="60"${adding ? ' placeholder="e.g. mornings"' : ''}></label>
<label>Layout<select name="preset">${PRESETS.map((p) => option(p, PRESET_LABELS[p], screen.preset)).join('')}</select></label>
<label>Seconds per turn<input type="number" name="seconds" min="15" max="3600" value="${screen.seconds}" required></label>
<label>Theme<select name="theme">${option('', 'The main theme', screen.theme ?? '')}${THEMES.map((t) => option(t, THEME_LABELS[t], screen.theme ?? '')).join('')}</select></label>
</div>
<label><input type="checkbox" name="legend"${checked(screen.legend)}> Show the calendar legend</label>
<details><summary>Widgets</summary><table class="compact"><tbody>${widgetRows(screen.widgets)}</tbody></table></details>
<button name="action" value="screen-save">${adding ? 'Add screen' : 'Save screen'}</button>${remove}</form>`;
}

/** Read-only list when compose defines the screens. */
const screenList = (screens) => `<table class="compact"><tbody>${screens.map((s) => `<tr><td>${esc(s.name)}</td>
<td>${esc(PRESET_LABELS[s.preset])}: ${esc(s.widgets.join(', ') || 'no widgets')}</td><td>${s.seconds} s</td></tr>`).join('')}</tbody></table>`;

export function screensHtml(config, token, compose) {
  const intro = `<p><small>Screens are named layouts that the schedule below shows instead of the main layout. Outside the
schedule, and during quiet hours, the main layout and quiet mode apply as usual.</small></p>`;
  if (compose?.sources?.screens) return `${intro}${lockNote(compose, ['screens'])}${screenList(config.screens)}`;
  const forms = config.screens.map((s) => screenForm(s, token));
  const add = config.screens.length < MAX_SCREENS ? screenForm(NEW, token) : `<p><small>Up to ${MAX_SCREENS} screens.</small></p>`;
  return `${intro}${forms.join('<hr>')}${forms.length ? '<hr>' : ''}${add}`;
}

function scheduleRow(row, i, lock) {
  const days = DAYS.map((d, n) => `<label><input type="checkbox" name="r${i}-d${n}"${checked(row?.days.includes(n))}${lock}> ${d}</label>`).join(' ');
  return `<tr><td>${days}</td>
<td><input type="time" name="r${i}-start" value="${esc(row?.start ?? '')}" aria-label="Row ${i + 1} from"${lock}></td>
<td><input type="time" name="r${i}-end" value="${esc(row?.end ?? '')}" aria-label="Row ${i + 1} until"${lock}></td>
<td><input name="r${i}-screens" value="${esc(row?.screens.join(', ') ?? '')}" list="screen-names" aria-label="Row ${i + 1} screens"${lock}></td></tr>`;
}

export function scheduleHtml(config, token, compose) {
  const locked = Boolean(compose?.sources?.schedule);
  const lock = locked ? ' disabled' : '';
  const rows = Array.from({ length: SCHEDULE_ROWS }, (_, i) => scheduleRow(config.schedule[i], i, lock)).join('');
  const names = config.screens.map((s) => `<option value="${esc(s.name)}">`).join('');
  const table = `<table class="compact"><thead><tr><th>Days</th><th>From</th><th>Until</th><th>Screens, in order</th></tr></thead>
<tbody>${rows}</tbody></table><datalist id="screen-names">${names}</datalist>`;
  const help = `<p><small>The first row that matches shows its screens, each for its seconds, in turn. The same time in From and
Until means all day. A row that ends earlier than it starts runs past midnight and counts for the day it starts. Leave a
row's times empty to skip it.</small></p>`;
  if (locked) return `${lockNote(compose, ['schedule'])}${help}${table}`;
  return `<form method="post" action="/admin/save">${hidden({ token, section: 'schedule' })}${help}${table}
<button name="action" value="schedule">Save schedule</button></form>`;
}
