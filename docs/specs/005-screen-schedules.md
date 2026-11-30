# 005 — Screen schedules and rotation

- **Status:** done
- **Owner:** repo owner
- **Issue/PR:** —

## Problem
The board has one layout all day. What a family wants on the wall changes over the day: weather and today's events
before school, photos in the evening. A single layout also wastes the photos, which only get one corner. Changing
the layout today means opening the admin page each time. The idea comes from MooreSi/HomeBoard's scheduled screens
and playlists (MIT); we build our own version on top of the existing layouts and quiet hours.

## Acceptance criteria
- [x] Given named screens (each a layout: preset, legend and widgets, plus how many seconds it shows), up to 6, then
      they can be set in `CONFIG_FILE` or on the admin page, and bad values are refused with a readable error.
- [x] Given schedule rows (each with days, start, end and a list of screen names), up to 3, then during a row's time
      the board shows its screens. Times work as in quiet hours: they follow the board's time zone and DST, and a
      row ending earlier than it starts runs past midnight and belongs to the day it starts.
- [x] Given a matching row with one screen, then the board shows that screen.
- [x] Given a matching row with several screens, then the board shows each for its seconds, in order, and repeats.
- [x] Given no row matches, then the board shows the main layout, as today.
- [x] Given rows overlap, then the first matching row wins.
- [x] Given quiet hours are on, then the quiet screen shows, whatever the schedule says.
- [x] Given a schedule or screen is changed on the admin page, or a row starts or ends, then the wall follows within
      a minute.
- [x] Given the board switches screens, then the calendar and photos do not reload from the server, and the photo
      slideshow carries on.
- [x] Given a schedule row names a screen that does not exist, then the settings are refused.
- [x] Given a screen is set by `CONFIG_FILE`, then its admin field is locked, as for other compose settings.
- [x] Given the `photos` preset, then one photo fills the screen and the other chosen widgets sit over it; it needs
      the photos widget. It works as the main layout too.
- [x] Given a row whose start and end are equal, then it covers the whole of each listed day.

Verification: unit tests for screen and schedule checks, matching (days, past midnight, both DST change days, first
match wins, no match), how quiet hours take precedence, and the active list in `/api/board`. A unit test for the
rotation timing in the page (with a fake clock). Rotation, switching and admin editing checked by hand in the demo.

## Non-goals
- A visual drag-and-drop designer or themes.
- Different screens on different displays (the "pinned screen" option was not chosen).
- New widgets, or presets other than `photos`.
- Rotating the main layout: a row for every day from 00:00 to 00:00 does that.
- Separate environment variables for screens and rows: like calendars, these lists come from `CONFIG_FILE` or the
  admin page.

## Plan
1. Config: `screens` and `schedule` with defaults (none), checks, and how they merge across settings layers. Tests.
   Verify.
2. Server: pick the active row in the board's time zone (reusing the quiet-hours window code) and send
   `screens: [{ layout, seconds }]` in `/api/board`; the existing `layout` stays as the fallback. Tests. Verify.
3. Page: a small `public/rotation.js` that rotates through the active screens and rebuilds the panel only when the
   layout changes; `board.js` uses it. Test with a fake clock. Verify.
4. Admin: a Screens section (add, edit, remove, order) and a Schedule section (up to 3 rows), locked when set by
   compose. Tests for the form handling. Verify.
5. Docs: DEPLOY settings reference and `config.example.yaml`, CUSTOMIZE (a `data-screen` attribute for styling a
   screen), README. Check by hand in the demo. Verify.

## Design notes
```yaml
screens:
  - name: mornings
    preset: left
    legend: true
    widgets: [clock, weather, forecast, aqi]
    seconds: 300
  - name: photos
    preset: photos
    legend: false
    widgets: [photos, clock]
    seconds: 60
schedule:                       # days: 0 = Sunday ... 6 = Saturday, as in quiet hours
  - { days: [1, 2, 3, 4, 5], start: "06:30", end: "08:30", screens: [mornings] }
  - { days: [0, 1, 2, 3, 4, 5, 6], start: "18:00", end: "21:00", screens: [mornings, photos] }
```
- The quiet-hours window test (`isNight`) becomes a shared `inWindow(window, now)` used by both quiet hours and
  the schedule.
- The server decides which row matches; the page only rotates through what it is sent. Each screen's turn is timed
  from the page's clock, so a one-minute poll does not cut a turn short.
- `body[data-screen="photos"]` lets `custom.css` style a screen.
- Seconds: 15 to 3600. Names: up to 60 characters, unique.

- Equal start and end mean all day for schedule rows; quiet windows still refuse them.
- Daily cards (word, quote, joke) are fetched when any layout or screen shows them.
- Quiet hours win: `/api/board` sends no screens while quiet.

## Decisions (answered 2026-11-28)
- A full-screen `photos` preset: yes.
- The main layout does not rotate; an all-day row covers that case.
