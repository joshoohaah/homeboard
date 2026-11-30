import { inWindow } from './night.js';

/**
 * The screens to show now (spec 005): those of the first schedule row that matches, in order. Empty when no row
 * matches, and the board then shows the main layout.
 * @returns {{ name: string, seconds: number, theme: string, layout: { preset: string, legend: boolean, widgets: string[] } }[]}
 *   theme '' means the main theme
 */
export function activeScreens({ screens, schedule }, now) {
  const row = schedule.find((r) => inWindow(r, now));
  if (!row) return [];
  return row.screens
    .map((name) => screens.find((s) => s.name === name))
    .map(({ name, seconds, preset, legend, widgets, theme = '' }) => ({ name, seconds, theme, layout: { preset, legend, widgets } }));
}

/** Every layout the board can show: the main one and each screen's. */
export const allLayouts = ({ layout, screens }) => [layout, ...screens];
