import './setup.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { applyLook, isLightTheme, markColor } from '../public/look.js';

// public/look.js runs on the board page; a small fake document stands in for the browser's.
function fakePage(search = '', tone = 'dark') {
  const styles = [];
  const root = { dataset: {} };
  const doc = {
    documentElement: root,
    head: { appendChild: (node) => { styles.push(node); return node; } },
    createElement: () => ({ id: '', textContent: '', remove() { styles.splice(styles.indexOf(this), 1); } }),
    getElementById: (id) => styles.find((s) => s.id === id) ?? null,
  };
  return { doc, root, styles, search, style: () => ({ getPropertyValue: () => ` ${tone}` }) };
}
const SLATE = { theme: 'slate', font: '', accent: '' };

test("the page shows the board's theme, then a screen's, and back", () => {
  const page = fakePage();
  assert.equal(applyLook(SLATE, '', page), true);
  assert.equal(page.root.dataset.theme, 'slate');
  assert.equal(applyLook(SLATE, '', page), false, 'nothing changed, nothing to redraw');
  applyLook(SLATE, 'paper', page);
  assert.equal(page.root.dataset.theme, 'paper');
  applyLook(SLATE, '', page);
  assert.equal(page.root.dataset.theme, 'slate');
});

test('a preview tab shows its ?theme= over everything; a bad name is ignored', () => {
  const preview = fakePage('?theme=warm');
  applyLook(SLATE, 'paper', preview);
  assert.equal(preview.root.dataset.theme, 'warm');
  const odd = fakePage('?theme=%3Cscript%3E');
  applyLook({ ...SLATE, theme: 'midnight' }, '', odd);
  assert.equal(odd.root.dataset.theme, 'midnight');
});

test('the font and accent are set, and removed again', () => {
  const page = fakePage();
  applyLook({ theme: 'classic', font: 'serif', accent: '#ffcc00' }, '', page);
  assert.equal(page.root.dataset.font, 'serif');
  assert.equal(page.root.dataset.accent, '');
  assert.equal(page.styles[0].textContent, '@layer theme { :root[data-accent] { --hb-accent: #ffcc00; --hb-accent-text: #111; } }');
  applyLook({ theme: 'classic', font: '', accent: '' }, '', page);
  assert.equal('font' in page.root.dataset, false);
  assert.equal('accent' in page.root.dataset, false);
  assert.equal(page.styles.length, 0);
  applyLook({ theme: 'classic', font: '', accent: 'red;}*{color:red' }, '', page);
  assert.equal(page.styles.length, 0, 'only #rrggbb becomes CSS');
});

test('event marks are fixed for their background; the quiet screen counts as dark', () => {
  assert.equal(isLightTheme(fakePage('', 'light')), true);
  assert.equal(isLightTheme(fakePage('', 'dark')), false);
  assert.match(markColor('#1a1a40', false), /white 45%/, 'dark on a dark theme or the quiet screen: lightened');
  assert.equal(markColor('#1a1a40', true), '#1a1a40', 'dark on Paper: as is');
  assert.match(markColor('#fff59d', true), /black 45%/, 'pale on Paper: darkened');
  assert.equal(markColor('#fff59d', false), '#fff59d');
  const board = readFileSync(new URL('../public/board.js', import.meta.url), 'utf8');
  assert.match(board, /night\.next\.color, false\)/, 'the quiet screen tints as dark');
});

test('themes and the accent stay below custom.css', () => {
  const boardCss = readFileSync(new URL('../public/board.css', import.meta.url), 'utf8');
  assert.match(boardCss, /^@import url\(\/themes\.css\) layer\(theme\);/m);
});
