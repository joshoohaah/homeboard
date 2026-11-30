import { readFileSync } from 'node:fs';

/** Built-in themes (spec 007), defined in public/themes.css; Classic is today's look and the default. */
export const THEMES = ['classic', 'midnight', 'slate', 'paper', 'warm'];
export const THEME_LABELS = {
  classic: 'Classic (red and navy)', midnight: 'Midnight (black, blue)', slate: 'Slate (blue-grey)',
  paper: 'Paper (light, for bright rooms)', warm: 'Warm (brown and amber)',
};
/** '' keeps the theme's own font. All are bundled or system fonts, so nothing is downloaded. */
export const FONTS = ['', 'montserrat', 'system', 'rounded', 'humanist', 'geometric', 'serif', 'slab', 'mono'];
export const FONT_LABELS = {
  '': "The theme's font", montserrat: 'Montserrat', system: 'System', rounded: 'Rounded', humanist: 'Humanist',
  geometric: 'Geometric', serif: 'Serif', slab: 'Slab serif', mono: 'Monospace',
};

/** Every theme's variables, read from themes.css: { classic: { '--hb-text': '#fff', ... }, ... } */
export function themeVariables(css = readFileSync(new URL('../public/themes.css', import.meta.url), 'utf8')) {
  const blocks = [...css.matchAll(/([^{}]*\[data-theme=(\w+)\][^{}]*)\{([^}]*)\}/g)];
  return Object.fromEntries(blocks.map(([, , name, body]) => [name,
    Object.fromEntries([...body.matchAll(/(--hb-[\w-]+):\s*([^;]+);/g)].map(([, k, v]) => [k, v.trim()]))]));
}
