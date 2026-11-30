// Themes, font and accent on the page (spec 007). The colors themselves live in themes.css.
// The page's globals are read when called, not on import, so tests can pass a small fake instead.

const HEX = /^#[0-9a-f]{6}$/i;
const NAME = /^[a-z]{1,20}$/;
const page = () => ({ doc: document, search: location.search, style: (node) => getComputedStyle(node) });

/** Perceived brightness of #rrggbb, 0-1. */
export function luminance(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Whether the theme now showing is light (dark text), so pale event colors need darkening instead. */
export function isLightTheme({ doc, style } = page()) {
  return style(doc.documentElement).getPropertyValue('--hb-tone').trim() === 'light';
}

/** An event's dot or icon color: one too close to the background is lightened (dark) or darkened (light). */
export function markColor(color, light) {
  const lum = luminance(color);
  if (light) return lum > 0.7 ? `color-mix(in srgb, ${color}, black 45%)` : color;
  return lum < 0.15 ? `color-mix(in srgb, ${color}, white 45%)` : color;
}

/** The text on top of an accent color: dark on light colors, white on dark ones. */
export const accentText = (accent) => (luminance(accent) > 0.6 ? '#111' : '#fff');

/** The owner's accent goes in the `theme` layer after themes.css, so custom.css still wins over it. */
function applyAccent(accent, doc) {
  const root = doc.documentElement;
  const style = doc.getElementById('accent');
  if (!HEX.test(accent ?? '')) {
    style?.remove();
    delete root.dataset.accent;
    return;
  }
  const rule = style ?? doc.head.appendChild(Object.assign(doc.createElement('style'), { id: 'accent' }));
  rule.textContent = `@layer theme { :root[data-accent] { --hb-accent: ${accent}; --hb-accent-text: ${accentText(accent)}; } }`;
  root.dataset.accent = '';
}

let shown = '';
/**
 * Shows a preview tab's ?theme=, else the screen's theme, else the board's, with the chosen font and accent.
 * @returns {boolean} true when anything changed, so colors that depend on the theme must be drawn again
 */
export function applyLook(look, screenTheme = '', { doc, search } = page()) {
  const preview = new URLSearchParams(search).get('theme') ?? '';
  const theme = (NAME.test(preview) ? preview : '') || screenTheme || look?.theme || 'classic';
  const key = JSON.stringify([theme, look?.font, look?.accent]);
  if (key === shown) return false;
  shown = key;
  const root = doc.documentElement;
  root.dataset.theme = theme;
  if (look?.font) root.dataset.font = look.font;
  else delete root.dataset.font;
  applyAccent(look?.accent, doc);
  return true;
}
