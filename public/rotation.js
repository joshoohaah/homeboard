/**
 * Which screen shows at `now` (ms) in a rotation that started at `startedAt` (spec 005): each for its `seconds`,
 * in order, then again. -1 when there are no screens. Timed by the page's clock, so polling never cuts a turn short.
 * @param {{ seconds: number }[]} screens
 * @returns {number}
 */
export function screenAt(screens, startedAt, now) {
  if (!screens.length) return -1;
  const total = screens.reduce((sum, s) => sum + s.seconds * 1000, 0);
  let left = (((now - startedAt) % total) + total) % total;
  for (const [i, { seconds }] of screens.entries()) {
    left -= seconds * 1000;
    if (left < 0) return i;
  }
  return screens.length - 1;
}
