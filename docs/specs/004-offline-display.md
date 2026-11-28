# 004 — Offline display

- **Status:** done
- **Owner:** repo owner
- **Issue/PR:** —

## Problem
While the board page stays open, it already keeps its last good data when the server stops answering. But if the
wall screen reloads or restarts while the server is down (a Pi reboot, a Chromium crash, or the board's own reload
after an update), it shows a browser error page instead of the calendar. This happens when the NAS, the container
or the network is down, and it is most likely right after an update, which is exactly when the board reloads
itself. The photo slideshow also stops on its last photo, because each photo is fetched from the server. The idea
comes from MooreSi/HomeBoard (MIT), which caches its display in a service worker; we write our own, smaller version.

## Acceptance criteria
- [x] Given the board has loaded once over HTTPS (or on localhost), when the server becomes unreachable and the page
      is reloaded, then the board shows the last calendar, weather and layout it received, with the existing
      "Board server unreachable: showing saved data" warning.
- [x] Given the reverse proxy is up but the container is not (the proxy answers 502, 503 or 504), then the board
      behaves as in the previous criterion, not as if the server had answered.
- [x] Given the server is reachable, then every request goes to the server first, so new page code, new data and
      the reload on a new build behave exactly as they do today.
- [x] Given the server answers 403 (the display key changed or was removed), then the board shows that answer and
      no cached copy, and the saved copy is deleted, so it is not shown at a later outage either.
- [x] Given the server accepts the connection but does not answer within 10 seconds, then it counts as down.
- [x] Given the server is unreachable, then the slideshow keeps rotating through the photos it has already shown,
      up to the 50 most recent.
- [x] Given more than 50 photos have been shown, then only the 50 most recent stay cached.
- [x] Never cached or answered from the cache: `/admin` and everything under it, `/healthz`, the `/?key=` link,
      `/custom.html`, and any request that is not a GET.
- [x] Given a new version of the cache code, then older caches are deleted when it takes over.
- [x] Given the page is opened over plain HTTP on a LAN address, then it works exactly as today, without errors
      (browsers allow service workers only on HTTPS and localhost).

Verification: unit tests run the service worker script in `node:vm` with fake `fetch` and `caches` (the same
approach MooreSi uses) for each criterion: online, network failure, 502/503/504, 403, excluded paths, the
50-photo limit and old-cache cleanup. Check by hand in the demo on localhost: load the board, stop the server,
reload, and see the saved board and the slideshow keep running.

## Non-goals
- Installing the board as an app (no manifest or icons).
- Fetching data for dates or photos the screen never received.
- Caching the admin page, or making anything work offline except viewing the board.
- Any new setting: the 50-photo limit is a constant.

## Plan
1. `public/sw.js`: network first for the page, its CSS, JS, font, icons, `/custom.css`, `/api/board` and
   `/photos/*`; fall back to the cache on a network error or 502/503/504; trim photos to 50; delete old caches when
   it takes over. Tests. Verify.
2. Serve `/sw.js` from `src/app.js` (behind the display key, like the page) with `cache-control: no-cache`; register
   it from `public/board.js` only when `isSecureContext`, logging failure with `console.warn`. Test the route. Verify.
3. Mark answers that come from the cache (an `x-homeboard-offline` header) so `poll()` shows the existing
   unreachable warning straight away rather than after five minutes. Verify.
4. Docs: DEPLOY (offline behavior, HTTPS needed, how to clear it), README feature list. Check by hand in the demo.
   Verify.

## Design notes
- Network first, never cache first: the board must always show fresh data and new code when it can.
- The worker gives up on the network after 10 seconds, inside the board's own 20-second limit, so a server that
  drops packets still leads to the saved copy. Copies are saved after the answer is handed back (`waitUntil`).
- One cache named with a version (`homeboard-1`). The page, CSS, JS, font and `/api/board` each keep their latest
  copy; photos keep the 50 most recent.
- `/` is cached without its query string, so the `?key=` link is never stored.
- The display cookie goes with each request as usual. A cached answer is served only after the network has failed,
  so the server still decides who may see the board while it is up.
- CSP `default-src 'self'` already allows a same-origin service worker; no header change is needed.
- Files: new `public/sw.js`, `test/offline.test.js`; small changes to `src/app.js` and `public/board.js`.

## Risks & open questions
- After a long outage, a reloaded board shows the "today" of its last snapshot until the server is back; the clock
  is still correct. The warning makes this visible. Acceptable?
- Chromium on the Pi must keep its site data between reboots. It does unless the kiosk uses `--incognito`;
  DEPLOY will say so.
