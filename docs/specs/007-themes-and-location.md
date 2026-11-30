# 007 — Themes and weather location

- **Status:** done
- **Owner:** homeboard maintainers
- **Issue/PR:** —

## Problem
The board has one look: a dark red-and-navy gradient, teal cards and Montserrat. Owners who don't like it have to
learn the `--hb-*` variables and write `custom.css`, which most won't do. The weather location can only be set as
latitude and longitude in compose or the settings file. The admin page doesn't show it at all, so owners can't tell
where the weather is for or how to change it.

## Acceptance criteria
- [ ] Given the admin page, when the owner picks a theme from **Look** and saves, then the board shows that theme
      within a minute without reloading, and `html[data-theme]` names it (on the root element, so `custom.css` rules on `:root` still win).
- [ ] Given each built-in theme, then every `--hb-*` color variable is set: no theme falls back to Classic's colors
      for some parts. Text meets 4.5:1 contrast on its background, checked by a test over the theme definitions.
- [ ] Given an accent color is set, then it replaces the theme's accent (today's circle) and nothing else; leaving it
      empty uses the theme's own.
- [ ] Given a font is chosen from the list, then all board text uses it, and it loads with no network request
      (system or bundled fonts only, so it works offline).
- [ ] Given a screen (spec 005) with its own theme, when that screen's turn comes, then the board switches to that
      theme and back afterwards; a screen without one uses the main theme.
- [ ] Given `custom.css` sets a variable, then it still wins over every theme.
- [ ] Given the admin page's **Weather location** section, when the owner types a place ("Springfield, IL") and
      searches, then up to 5 matches show with region and country; picking one saves its latitude, longitude and
      name, and the weather refreshes at once.
- [ ] Given the search service is down, then the owner can still type latitude and longitude by hand.
- [ ] Given the admin page, then it shows the current location by name (or coordinates) and units.
- [ ] Given compose sets the theme, accent, font, location or units, then those fields are locked, as usual.
      `HOMEBOARD_THEME`, `HOMEBOARD_ACCENT` and `HOMEBOARD_FONT` are new variables; `HOMEBOARD_LOCATION_NAME` labels
      compose coordinates.

## Non-goals
- No theme editor or color pickers for every variable; that stays `custom.css`.
- No uploaded or web fonts (Google Fonts etc.); they break offline and leak requests.
- No layout changes (panel widths, sizes); themes are colors, background and font only.
- No automatic day/night theme switching beyond what screens and quiet mode already do.
- No weather for more than one place.

## Plan
1. Themes as data: `public/themes.css` in the `theme` layer, one `[data-theme=NAME]` block per theme (Classic is
   today's values, moved). A test parses it for missing variables and contrast. Verify.
2. Settings `look: { theme, accent, font }` with validation, variables, admin locks; `look` in the board snapshot;
   the page sets `data-theme`, `--hb-accent` and `--hb-font`. Verify.
3. Optional `theme` on screens (schema, admin screen form, rotation applies it). Verify.
4. Admin **Look** section: theme dropdown with a color swatch row per theme, accent, font. Verify.
5. Location: admin **Weather location** section, server-side place search
   (`geocoding-api.open-meteo.com/v1/search`, the same provider as the weather, no key), manual entry, units;
   optional `location.name`. Verify.
6. Docs: README, DEPLOY rows, CUSTOMIZE (themes, `data-theme`), config.example.yaml; demo check of every theme with
   screenshots. Verify.

## Design notes
- Proposed themes:
  - **Classic:** today's look.
  - **Midnight:** pure black, white text, blue accent; best on OLED and in dark rooms.
  - **Slate:** soft blue-grey, calm, low contrast lines.
  - **Paper:** light cream background and dark text, for bright rooms.
  - **Warm:** dark brown and amber, wood tones.
- Fonts from Open Props' system stacks (no downloads): Montserrat (bundled, default), System UI, Rounded,
  Humanist, Geometric, Serif (transitional), Slab, Mono.
- A theme sets only the `--hb-*` color, background and font variables. Every rule keeps reading the variables, so
  `custom.css` and the existing parts keep working.
- The place search runs on the server from the admin page only. The query goes to Open-Meteo, which already gets
  the coordinates for weather.

## Decisions (agreed 2026-11-30)
- Owner's dislikes: the dark red gradient, the color palette overall, and the font. So every new theme uses a plain
  or subtle background (no red gradient), its own palette, and suggests a font other than Montserrat. Layout is
  not the problem, so it stays out of this spec.
- Themes: Classic (today's look, kept as the default so no board changes on upgrade), Midnight, Slate, Paper, Warm.
- Screens may name their own theme; otherwise they use the main one.
- Preview: color swatches on the admin page, plus a **Preview** link (`/admin/preview?theme=NAME`) that gives the
  signed-in owner the display cookie when `DISPLAY_KEY` is set and opens the board with `?theme=NAME`, changing only
  that tab until it is reloaded without the parameter.
- Quiet mode keeps its own dark screen, whatever the theme.

## Risks & open questions
- Contrast on Paper (light): event colors come from calendars and may be pale on cream. Events keep their color as
  a fill with text color chosen for contrast; checked in the demo with the demo calendars' colors.
- Review follow-ups (done): US state codes ("Springfield, TN") match their state; place names are cut to 100
  characters; empty coordinates are refused; the quiet screen tints event dots as dark whatever the theme; faded past
  events must reach 3:1, so Paper's are darker.
