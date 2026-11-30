import { WIDGETS, SCHEDULE_ROWS } from './config.js';

/** Ticked widgets, sorted by their order numbers; unnumbered ones go last in list order. */
export const widgetsFrom = (f) => WIDGETS.filter((w) => f[`show-${w}`] === 'on')
  .map((w, i) => [w, Number(f[`order-${w}`]) || i + 100])
  .toSorted((a, b) => a[1] - b[1]).map(([w]) => w);

const screenAt = (screens, name) => {
  const i = screens.findIndex((s) => s.name === name);
  if (i < 0) throw new Error(`There is no screen called "${name}"`);
  return i;
};

/** Pure edits for screens and the schedule (spec 005): (config, form fields) -> new config. */
export const SCREEN_SETTINGS = {
  'screen-save': (config, f) => {
    const screen = {
      name: f.name?.trim(), preset: f.preset, legend: f.legend === 'on', widgets: widgetsFrom(f), seconds: Number(f.seconds),
      ...(f.theme && { theme: f.theme }),
    };
    if (!f.was) return { ...config, screens: [...config.screens, screen] };
    const screens = config.screens.with(screenAt(config.screens, f.was), screen);
    const rename = (n) => (n === f.was ? screen.name : n);
    return { ...config, screens, schedule: config.schedule.map((r) => ({ ...r, screens: r.screens.map(rename) })) };
  },
  'screen-remove': (config, f) => {
    const i = screenAt(config.screens, f.was);
    if (config.schedule.some((r) => r.screens.includes(f.was))) throw new Error(`"${f.was}" is used by the schedule; take it out there first`);
    return { ...config, screens: config.screens.toSpliced(i, 1) };
  },
  schedule: (config, f) => ({
    ...config,
    schedule: Array.from({ length: SCHEDULE_ROWS }, (_, i) => ({
      days: [0, 1, 2, 3, 4, 5, 6].filter((d) => f[`r${i}-d${d}`] === 'on'),
      start: f[`r${i}-start`] ?? '', end: f[`r${i}-end`] ?? '',
      screens: (f[`r${i}-screens`] ?? '').split(',').map((s) => s.trim()).filter(Boolean),
    })).filter((r) => r.start || r.end), // a row without times is unused
  }),
};
