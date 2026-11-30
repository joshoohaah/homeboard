import './setup.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { THEMES, FONTS, themeVariables } from '../src/themes.js';

const css = readFileSync(new URL('../public/themes.css', import.meta.url), 'utf8');
const themes = themeVariables(css);
const boardCss = readFileSync(new URL('../public/board.css', import.meta.url), 'utf8');
// Every --hb- variable board.css reads but does not set itself (the page sets the night brightness).
const fromBoard = new Set([...boardCss.matchAll(/var\((--hb-[\w-]+)/g)].map((m) => m[1]));
for (const [, set] of boardCss.matchAll(/(--hb-[\w-]+):/g)) fromBoard.delete(set);
fromBoard.delete('--hb-night-brightness');
const REQUIRED = [...new Set([...Object.keys(themes.classic), ...fromBoard])];
const PAST_EVENT_OPACITY = '.6'; // .past .ev in board.css

/** #rgb, #rrggbb or #rrggbbaa as [r, g, b, a] (0-1). */
function rgba(hex) {
  const h = hex.slice(1);
  const full = h.length <= 4 ? [...h].map((c) => c + c).join('') : h;
  const [r, g, b, a = 255] = full.match(/../g).map((x) => parseInt(x, 16));
  return [r / 255, g / 255, b / 255, a / 255];
}
const over = (top, under) => { // a translucent color on an opaque one
  const [r, g, b, a] = rgba(top); const [R, G, B] = rgba(under);
  const mix = (x, y) => Math.round((x * a + y * (1 - a)) * 255).toString(16).padStart(2, '0');
  return `#${mix(r, R)}${mix(g, G)}${mix(b, B)}`;
};
function luminance(hex) {
  const lin = (c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  const [r, g, b] = rgba(hex).map(lin);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
const contrast = (a, b) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};
const withAlpha = (hex, alpha) => {
  const [r, g, b] = rgba(hex).map((c) => Math.round(c * 255).toString(16).padStart(2, '0'));
  return `#${r}${g}${b}${Math.round(alpha * 255).toString(16).padStart(2, '0')}`;
};
/** The solid colors a background is made of: itself, or each color stop of its gradient. */
const surfaces = (value, base) => (value.match(/#[0-9a-f]{3,8}\b/gi) ?? []).map((c) => over(c, base));

test('there is a block for each theme, and only those', () => {
  assert.deepEqual(Object.keys(themes).toSorted(), THEMES.toSorted());
});

test('every theme sets every variable board.css needs from it', () => {
  assert.ok(fromBoard.has('--hb-text') && fromBoard.has('--hb-past-event'), 'board.css was read');
  for (const name of THEMES) assert.deepEqual(Object.keys(themes[name]).toSorted(), REQUIRED.toSorted(), name);
  assert.ok(boardCss.includes(`.past .ev { color: var(--hb-past-event); opacity: ${PAST_EVENT_OPACITY}; }`), 'opacity checked below');
});

test('backgrounds are hex colors, so the contrast check below can read them', () => {
  for (const name of THEMES) {
    for (const v of ['--hb-bg', '--hb-calendar-bg', '--hb-card-bg', '--hb-accent', '--hb-legend-bg']) {
      assert.ok(surfaces(themes[name][v], '#000000').length > 0, `${name} ${v}: ${themes[name][v]}`);
    }
  }
});

test('text is readable on every surface it sits on (WCAG 4.5:1)', () => {
  for (const name of THEMES) {
    const v = themes[name];
    const calendar = surfaces(v['--hb-calendar-bg'], v['--hb-bg']);
    const pairs = [
      ['text', v['--hb-text'], [v['--hb-bg'], ...calendar]],
      ['muted', v['--hb-muted'], [v['--hb-bg'], ...calendar]],
      ['past days', v['--hb-past'], calendar],
      ['card', v['--hb-card-text'], [v['--hb-card-bg']]],
      ['today', v['--hb-accent-text'], [v['--hb-accent']]],
      ['legend', v['--hb-legend-text'], calendar.map((c) => over(v['--hb-legend-bg'], c))],
    ];
    // Past days' events are faded on purpose: they must still reach 3:1 (WCAG's minimum for non-essential text).
    for (const back of calendar) {
      const faded = over(withAlpha(v['--hb-past-event'], Number(PAST_EVENT_OPACITY)), back);
      assert.ok(contrast(faded, back) >= 3, `${name}: faded past event on ${back} is ${contrast(faded, back).toFixed(2)}:1`);
    }
    for (const [what, fg, backs] of pairs) {
      for (const back of backs) {
        const ratio = contrast(fg, back);
        assert.ok(ratio >= 4.5, `${name}: ${what} ${fg} on ${back} is ${ratio.toFixed(2)}:1`);
      }
    }
  }
});

test('a theme declares whether it is light or dark, for event color fixes', () => {
  for (const name of THEMES) assert.match(themes[name]['--hb-tone'], /^(light|dark)$/, name);
  assert.equal(themes.paper['--hb-tone'], 'light');
});

test('every font choice has a rule, and none loads from the web', () => {
  for (const font of FONTS.filter(Boolean)) assert.match(css, new RegExp(`:root\\[data-font=${font}\\] \\{ --hb-font: [^}]+\\}`), font);
  assert.doesNotMatch(css, /url\(|@import|@font-face/);
});
