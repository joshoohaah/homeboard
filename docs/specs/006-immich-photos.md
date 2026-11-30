# 006 — Photos from Immich

- **Status:** done
- **Owner:** homeboard maintainers
- **Issue/PR:** —

## Problem
Google no longer lets apps follow a Google Photos album. The import makes the owner pick photos one at a time and pick
again whenever new ones are added, which is tedious enough that the slideshow goes stale. Many self-hosters already
keep their library in Immich, where albums and recognized people are already curated. Right now the board can't read
from Immich at all, so those photos have to be exported to the photo folder by hand.

## Acceptance criteria
- [ ] Given an Immich server URL and API key, when the admin page loads, then it lists the server's albums and named
      people with a checkbox for each, and saving keeps the ticked ones.
- [ ] Given ticked albums and people, when the photo list refreshes, then the board's photo IDs include every image
      asset in those albums plus every image of those people, each once (no videos, no trashed or archived assets).
- [ ] Given an Immich photo ID, when the screen requests `/photos/<id>`, then the server fetches Immich's preview
      for that asset with the API key and returns a JPEG at most 1200 px, like local photos; the key never appears in
      the page, `/api/board`, or any response.
- [ ] Given an internal and a public URL, when the internal one fails (connection error, timeout or 5xx), then the
      same request is retried on the public URL; when the internal one works, the public URL is never called.
- [ ] Given a working list, when a refresh fails (Immich down, key revoked), then the last good list stays, the
      failure is logged and shown in the admin page's source status, and local and Google photos still show.
- [ ] Given Immich is down, when the screen asks for a photo, then it gets a 502 and the board's existing behavior
      moves on to the next photo; photos the screen already cached (spec 004) still show offline.
- [ ] Given a photo ID not in the current list, when `/photos/<id>` is requested, then 404, and the server never
      calls Immich with an asset ID it did not get from Immich itself.
- [ ] Given Immich is not configured, then nothing changes: no requests, no admin section beyond "not set up".
- [ ] Given compose sets the Immich URLs, key, albums or people, then those admin fields are locked like other
      compose settings; the key can come from a `_FILE` secret.

## Non-goals
- No copies of Immich photos in the data folder (stream live, per the owner's choice).
- No videos, live-photo motion, or memories.
- No writing to Immich (no favorites, no uploads).
- No Immich shared-link (public album link) mode.
- Not replacing the local folder or the Google Photos import; all three sources mix.
- No per-screen choice of photo source.

## Plan
1. `src/immich.js`: client with internal → public fallback, `x-api-key` header, timeout; list albums, list people,
   list asset IDs for chosen albums and people; tests with a fake fetch. Verify.
2. Settings: `immich: { url, publicUrl, albums: [], people: [] }` with validation; `HOMEBOARD_IMMICH_URL`,
   `HOMEBOARD_IMMICH_PUBLIC_URL`, `HOMEBOARD_IMMICH_API_KEY(_FILE)`; admin locks. Verify.
3. `Photos` takes extra sources: local IDs as today, Immich IDs mapped to asset IDs; `render` proxies Immich
   previews through sharp. Refresh on the existing photo schedule, keeping the last good list. Verify.
4. Admin section "Immich": URLs, key (write-only), album and people checkboxes, and a status line that names the
   Immich version on every page load (in place of a test button). Verify.
5. Docs: README, DEPLOY rows and an Immich setup section (create an API key and the permissions it needs),
   config.example.yaml, compose.yaml comment. Verify, then demo check.

## Design notes
- Target: Immich v3.3.5 (the owner's server). Checked against its OpenAPI spec:
  - `GET /api/albums` (`album.read`) lists albums with `assetCount`; albums no longer carry their assets.
  - `GET /api/people?page&size≤1000&withHidden=false` (`person.read`) → `{ people, hasNextPage }`.
  - `POST /api/search/metadata` (`asset.read`) with `{ filter: { albumIds: { any }, personIds: { any }, type,
    visibility }, size ≤ 1000, cursor }` → `assets.items`, `assets.nextCursor`. One query per source kind (albums,
    people), paged by cursor until the cap. The flat `albumIds`/`personIds`/`page` form is deprecated since v3.2.0
    and not used.
  - `GET /api/assets/{id}/thumbnail?size=preview` (`asset.view`), binary.
  - `GET /api/server/version` for the admin page's status line.
  - The key needs only `album.read`, `asset.read`, `asset.view`, `person.read`.
- The key goes in the `x-api-key` header (Immich's long-standing scheme); step 1 confirms it against v3.3.5's
  `securitySchemes` before anything else is built on it.
- Requires Immich v3.2 or later (the filter form); older servers get a clear "update Immich" status.
- Redirects are never followed (`redirect: 'manual'`): a login proxy in front of the public address would otherwise
  receive the key. A redirect or an HTML answer counts as that address failing.
- The admin page asks Immich with a 3-second timeout so a slow server cannot stall the page; the board uses 8 seconds
  per address.
- Search paging stops on an empty page or after cap/1000 + 1 pages.
- Photo IDs stay 16 hex characters (`sha256('immich:' + assetId)`) so `/photos/<id>`, the service worker pattern
  and the 50-photo offline cache work unchanged.
- The key is a secret: stored like Google tokens (data folder, mode 600) when entered on the admin page, never in
  `data/config.json` or rendered back.
- Rendering goes through sharp so a big Immich preview is downsized and stripped of metadata like local photos.

## Decisions (agreed 2026-11-30)
- The key entered on the admin page lives in `data/immich-key` (mode 600); compose or a `_FILE` secret wins.
- The photo list refreshes every hour.
- People means photos of *any* ticked person.
- At most 5000 photos from Immich, newest first.
- Built against Immich v3.3.5; v3.2 is the minimum.

## Risks & open questions
- Immich's search API changed shape in v3.2; a future major version may change it again. The client keeps all
  Immich paths in one file so a change is one place to fix.
