# Progress log

Append-only handoff log so the next session (human or agent) can pick up
without re-deriving context. Newest entry at the top. Keep entries short.

<!--
Template for each entry:

## YYYY-MM-DD — <short title>
- **Goal:** what this session set out to do (link spec if any)
- **Done:** what changed (files / PRs)
- **Verified:** what `scripts/verify.sh` / manual checks showed
- **Next:** the very next concrete step
- **Traps:** anything surprising that cost time (also add to CLAUDE.md › Gotchas if durable)
-->

## 2026-11-30 — Themes and weather location
- **Goal:** themes instead of one look, and the weather location on the admin page (docs/specs/007-themes-and-location.md).
- **Done:** public/themes.css (Classic, Midnight, Slate, Paper, Warm) and public/look.js; `look` settings (theme, font, accent) with HOMEBOARD_THEME/ACCENT/FONT; per-screen themes; admin Look (swatches, /admin/preview) and Weather location (Open-Meteo place search, US state codes, manual entry, `location.name`); docs.
- **Verified:** `bash scripts/verify.sh` (theme contrast test, page-side tests with a fake document); demo: all five themes rendered, saved Slate + serif + amber applied, preview route with the cookie, "Springfield, TN" found Tennessee first.
- **Next:** pick a theme on the real board; then decide what else to borrow or build.
- **Traps:** data-theme goes on <html>, not <body>: custom.css sets variables on `:root`, and a body-level declaration would beat it. Classic's past-day grey moved from #777 to #8a8a8a for contrast.

## 2026-11-30 — Photos from Immich
- **Goal:** show chosen Immich albums and people, streamed live (docs/specs/006-immich-photos.md).
- **Done:** src/immich.js (client, internal then public address, no redirects), src/immich-photos.js (key in data/immich-key, list, previews), src/admin-immich.js; hourly list in the board cache; HOMEBOARD_IMMICH_* variables; README, DEPLOY, examples. Branched from main, so independent of PR #6.
- **Verified:** `bash scripts/verify.sh` (35 Immich tests); demo against a fake Immich v3.3.5: album saved, 2 photos added beside 3 local ones, resized to 1200 px, key on every request.
- **Next:** try it on the real Immich v3.3.5 (confirm newest-first order); set the version after PR #6 (0.4.0) merges.
- **Traps:** v3 albums no longer carry assets (search with filter.albumIds); fetch sends custom headers across redirects, hence `redirect: 'manual'`.

## 2026-11-28 — Screen schedules and rotation
- **Goal:** named screens shown on a schedule, in turn (docs/specs/005-screen-schedules.md); idea from MooreSi/HomeBoard.
- **Done:** `screens` and `schedule` settings (file or admin page, locked as whole lists by compose), full-screen `photos` preset, shared `inWindow` (equal times = all day), rotation in `public/rotation.js`, admin Screens and Screen schedule sections, docs. Review fixes: screen names without commas or edge spaces, readable errors for empty entries, clear message when renaming a screen the compose schedule uses.
- **Verified:** `bash scripts/verify.sh` (22 new tests); demo: two 15 s screens rotated with no server requests, full-screen photo with widgets lower left, cleared schedule returned to the main layout on the next poll.
- **Next:** merge the combined PR (offline display and screen schedules, version 0.4.0); switch the real deployment to it.
- **Traps:** layout-layer CSS loses to rules in the later `parts` layer: put rules that restyle a part in `parts`. Local `main` was stale; branch from `origin/main`.

## 2026-11-28 — Offline display
- **Goal:** keep the board viewable through a reload while the server is down (docs/specs/004-offline-display.md); idea from MooreSi/HomeBoard.
- **Done:** network-first service worker (public/sw.js) for the page, board data, icons and the 50 most recent photos; falls back on network failure, 502/503/504 or 10 s without an answer; a 403 deletes the copy; the slideshow skips photos that do not load; spec 005 (screen schedules) agreed; version 0.4.0.
- **Verified:** `bash scripts/verify.sh` (15 offline tests); demo on localhost: server stopped, reload showed the saved board, warning and a saved photo; back to live data when the server returned.
- **Next:** build spec 005 (screen schedules and rotation); decide its two open questions (full-screen photo preset, rotating the main layout).
- **Traps:** service workers need HTTPS or localhost; a fetch in the worker carries the page's abort signal, so the worker's own timeout must be shorter than the board's 20 s.

## 2026-11-27 — Configuration from compose
- **Goal:** run fully from docker compose (docs/specs/003-compose-configuration.md).
- **Done:** HOMEBOARD_* variables, CONFIG_FILE (YAML/JSON), _FILE secrets, locked fields on the admin page, readable startup errors; README and DEPLOY rewritten; version 0.3.0.
- **Verified:** `bash scripts/verify.sh` (72 tests); built image run with compose: read-only file, variables, Docker secrets, admin save kept compose values out of data/config.json.
- **Next:** switch the real deployment to the compose example.
- **Traps:** CONFIG_FILE changed meaning (now read-only compose); saving must start from the admin layer as read, not the merged config.

## 2026-11-27 — Reliability
- **Goal:** let the board look after itself (docs/specs/002-reliability.md).
- **Done:** screens reload on new page code, GHCR image workflow, HA webhook alerts, customizable quiet mode, time zone setting, snapshot docs; version 0.2.0.
- **Verified:** `bash scripts/verify.sh` (55 tests); reload, quiet screen and time zone checked by hand in the demo.
- **Next:** after merge, check the first image run and make the GHCR package public; switch TrueNAS to the image.
- **Traps:** TZ only understands canonical zone names (Intl accepts more); restarting a preview server also reopens its tab.

## 2026-11-27 — Layouts and custom styling
- **Goal:** fixed 3-week grid, layouts, shorter titles, custom CSS/HTML (docs/specs/001-layouts-and-custom-styling.md).
- **Done:** Open Props tokens in cascade layers, Pico admin, 4 layouts, quote/joke widgets, shorten rules, custom.css/html.
- **Verified:** `bash scripts/verify.sh`; all four layouts, overflow, live layout change and custom files checked by hand in the demo.
- **Next:** deploy; browser behavior has no automated test yet.
- **Traps:** the in-app preview browser blocks iframes (ERR_BLOCKED_BY_CLIENT); check custom HTML in Chrome.

## 2026-11-24 — Calendar management
- **Goal:** manage calendars without editing config.json; load Google's key file.
- **Done:** admin forms (`src/admin*.js`, `src/config-edit.js`), `data/google-client.json`, Google event labels.
- **Verified:** `bash scripts/verify.sh`; add, rename, reorder and remove against a live server and Google account.
- **Next:** deploy with docs/DEPLOY.md; connect a second Google account.
- **Traps:** Google hides event colors from people a calendar is shared with.

## 2026-11-24 — First version
- **Goal:** replace a hosted DAKboard screen.
- **Done:** board, Google and iCal calendars, weather, AQI, word of the day, Google Photos import, container.
- **Verified:** `bash scripts/verify.sh` passes; container starts as user 568. Not yet run with real Google accounts, TrueNAS or a Pi.
- **Next:** deploy with docs/DEPLOY.md.
- **Traps:** Google ends sign-ins after 7 days while the OAuth app is in Testing.
