---
type: design-spec
title: YuHaul design — visual identity, principles and design authority
description: "YuHaul's visual identity and design principles, which representation owns each design concern (OKF documents, CSS tokens, React, Elyx, browser validation), and how to inspect and propose interface changes through the Elyx design project without maintaining a second implementation."
tags: [design-spec, visual-design, design-system, design-authority, elyx, web-ui]
status: accepted
timestamp: 2026-12-29T00:00:00Z
relationships:
  derived-from:
    - docs/design/design-spec/yuhaul-admin-ui-design.md
    - docs/design/design-spec/depot-board-redesign.md
external_refs:
  - relation: values_in
    path: web/src/index.css
  - relation: represented_by
    path: docs/design/elyx/board.elyx
  - relation: represented_by
    path: docs/design/elyx/yu.elyx
  - relation: implemented_by
    path: web/src/views/Overview.tsx
    symbol: Overview
  - relation: implemented_by
    path: web/src/yu/Yu.tsx
    symbol: Yu
  - relation: rendered_through
    path: web/src/elyx/DesignApp.tsx
    symbol: DesignApp
  - relation: verified_by
    path: web/src/views/contrast.test.ts
  - relation: verified_by
    path: web/src/elyx/DesignApp.test.tsx
  - relation: verified_by
    path: web/src/elyx/board-sheet.test.tsx
  - relation: verified_by
    path: web/src/elyx/design-runtime.test.ts
  - relation: verified_by
    path: web/src/elyx/yu-sheet.test.ts
  - relation: verified_by
    path: web/test/board-layout/elyx-pause.mjs
  - relation: verified_by
    path: web/src/lib/schedule.test.ts
  - relation: verified_by
    path: web/src/views/OverviewBoard.test.tsx
  - relation: verified_by
    path: web/test/board-layout/check.mjs
---

# YuHaul design

YuHaul is warm, rounded and a little toy-like around the edges, with a calm, dense, industrial departures board at its centre. All the playfulness lives in **Yu**, the mascot, and the small scene behind Yu; the board, lists and forms stay quiet and readable. Yu's mood is never decoration: it is a truthful summary of the system's state, always written out in words as well.

This file holds the visual identity and the design principles. It does not repeat token values, behaviour or requirements: each of those has one owner, listed below. To see the interface, open the Elyx design project in [docs/design/elyx](docs/design/elyx); it renders the real React components, so their appearance follows the code; the remaining sync points are listed under Known overlaps.

## Who owns what

Change a concern where it is owned. Every other representation reads or renders that owner instead of keeping its own copy.

| Concern | Owner | How the others follow it |
|---|---|---|
| Visual identity and design principles | This file | The OKF design documents give the reasons; Elyx and React apply the principles. |
| Requirements, behaviour, rationale, stories and scenarios | The OKF documents in [docs/design](docs/design/index.md) and [docs/requirements](docs/requirements/index.md), above all the [admin interface design](docs/design/design-spec/yuhaul-admin-ui-design.md) and the [Depot Board redesign](docs/design/design-spec/depot-board-redesign.md) | React implements them; Elyx states cite them; browser validation checks them. |
| Token values: colours, radii, spacing, font stacks | The CSS custom properties in [web/src/index.css](web/src/index.css) (light theme, and dark theme under `prefers-color-scheme: dark`); Yu's own drawing colours in `web/src/yu/Yu.tsx` (body colours per mood) and `web/src/yu/palette.ts` | React uses `var(--…)`. Elyx renders the same stylesheet, so it holds no token copies. `web/src/views/contrast.test.ts` reads the values from the stylesheet and checks the accessible contrast pairs. |
| Runtime behaviour and procedural drawing: Yu, cover art, the board, motion | React in [web/src](web/src) | Elyx places these components directly as code components and never redraws them. |
| Visual composition of representative states: which states are shown, at which sizes, side by side, with what notes | The Elyx project in [docs/design/elyx](docs/design/elyx) | Each state is the real page rendered from deterministic design fixtures (`web/src/elyx/`). |
| Actual runtime behaviour: interaction, animation, focus, screen readers, real data | Browser validation of the running application | Reports go to `docs/ephemeral-reports/designer/`. An Elyx render is never evidence that the product behaves correctly. |

**Known overlaps.**

- The Depot Board redesign §10.2 records the accepted token values together with their measured contrast; `index.css` implements them. Change both in the same change: the specification records the decision, the stylesheet carries the value, and `contrast.test.ts` fails if a pair drops below its threshold.
- Yu's body orange (`#ff7a1a` in `Yu.tsx`) is its own value, close to `--orange` but not bound to it. Changing the brand orange therefore needs two edits; changing `--orange` alone recolours the interface but not Yu.
- `docs/design/elyx/yu.elyx` lists the moods, page props and outfits and captions them, copied from `web/src/yu/mood.ts`, `stageLayout.ts` and `calendar.ts`. `web/src/elyx/yu-sheet.test.ts` fails, naming the variant, when the sheet and the code disagree, so a variant added in code must be added to the sheet in the same change.
- `web/src/elyx/renderer-compat.css` approximates the night ground's `filter: brightness(0.75)` from `web/src/yu/yu.css` with a 25% dark overlay. Change both if the night ground's brightness changes; only Elyx renders are affected if they disagree.
- `web/src/elyx/design-runtime.ts` writes Yu's preferences, the proud and confetti memories under the app's local-storage keys and clears the session's Pause; `DesignApp.test.tsx` observes each key through the app's own reading of it: the look and motion props (`yuhaul.yu-looks`), the Ready state after a proud render (`yuhaul.yu.proud-seen-run`), a Pause set with the app's own `setAnimationPaused` (`yuhaul.yu-paused`) and confetti on a second lively proud render (`yuhaul.yu.confetti-run`). Renaming any of the four in the app fails at least one of these tests. Restoring puts back each key's earlier value or absence and the globals present before the first install (`design-runtime.test.ts`).

- [SC-101](docs/design/scenarios/sc-101-christmas-morning-out-of-quota.md) step 3 lists the board rows without "Turned away / No entry", which §9.1 added on 2026-12-12 after the scenario was written; the `sc-101` fixture and the Board show that row. This documentation drift is open for the design owner.

**Matching literals in product CSS.** These colours match light-theme values. A token change does not reach these declarations, and matching white alone says little about design intent. Postcards and text on orange deliberately retain the same colours across themes.

| Token | Literal | Where to check |
|---|---|---|
| `--ink` | `#2b1a05` | `.button--primary` and `.ui-button--primary` in `index.css`, `.postcard` in `views/board.css`. `contrast.test.ts` checks the literal independently. |
| `--paper` | `#fffaf2` | Postcards and stamps |
| `--danger-text` | `#b42318` | Danger button, stamp and postmark |
| `--board` | `#1b1a17` | Pause button and tip in `yu/yu.css` |
| `--board-cell` | `#2c2a25` | `.cover-art--fallback` in `views/board.css` and `.journey-thumb` in `views/journey.css` |
| `--board-ok` | `#6ee7a0` | Green Board confetti |
| `--ink-muted` | `#7a5523` | Postcard duration |
| `--panel` | `#ffffff` | Danger button text, switch thumb, ambient seed and shooting star, Pause icon, ring and tip |
| `--panel` | `#fff` | Default backgrounds of `.board-particle` in `views/board.css` and `.yu-particle` and `.yu-star` in `yu/yu.css` |

The postcard picture uses `var(--board-cell, #2c2a25)`. It follows the token while defined and only uses the literal as a fallback. The duration and postmark set `ui-monospace, monospace` directly. Whether to name theme-invariant tokens remains a design-owner decision.

Fixtures in `web/src/elyx/` use the app’s API types. `web/src/elyx/DesignApp.test.tsx` exercises the states they produce.

## Visual identity

- **Paper, ink and one orange.** Pages sit on warm paper with dark ink text. There is one strong orange, for the logo, primary buttons and the current-navigation underline. Text on orange is always ink; white on orange is not allowed. Orange used as text or a link uses the darker orange text token.
- **The board is the only dark surface** in the light theme, and it stays dark in the dark theme. Board text is warm amber in a monospace face with tabular figures; board statuses have their own bright status colours.
- **Status is never colour alone.** Every status has a symbol and words ("▲ NOTHING IN 21 DAYS", "✓ Delivered"). Chip foregrounds appear only on their own chip background; anywhere else status colour uses the matching `*-text` token.
- **Sky never sits behind text.** Scene text always sits on a panel-coloured bubble or label.
- **Shape:** generous rounding (panels more than buttons, chips pill-shaped) and a 2 px solid "shelf" shadow under panels for the toy feel. No blurred shadows.
- **Type:** a rounded system face for headings, the logo and Yu's bubbles; the system UI face for body text; a monospace for board numbers. No web font is loaded.
- **Focus** is a 2 px ink outline on light surfaces and a 2 px light outline on the dark board surfaces, drawn inside board rows so the layout never moves.

## Principles

1. **Truth at a glance.** In under 30 seconds the owner can tell whether anything needs them, what was delivered and when the next haul is. Yu's mood, bubbles and the board only state what the data holds.
2. **Calm structure.** Exactly one thing moves continuously: Yu (and optionally its scene). Board numbers flip once when they change.
3. **Yu is a companion, not a control.** Yu's drawing is hidden from assistive technology; the mood label and bubbles are real text and carry the meaning. Each bubble offers at most two buttons, each leading to a real page or an existing confirmation.
4. **Motion is the person's choice.** Still, Cozy (default) and Lively; reduced motion or Pause forces Still. No cycle is shorter than 1.2 s.
5. **Seasons and time of day are delight, never information.** Outfits follow the calendar and the sky follows the clock; both can be turned off and never change what is true.
6. **One shared set of components and tokens.** Views use the shared components in `web/src/components/ui` and the tokens above instead of styling themselves.

The detailed rules for each of these, with their accessibility checks, are in the Depot Board redesign: Yu (§6), the stage (§7), motion (§8), views (§9), the visual system (§10) and accessibility (§11, WCAG 2.2 AA).

## Tokens by role

Names only; the values live in [web/src/index.css](web/src/index.css).

| Role | Custom properties |
|---|---|
| Surfaces and lines | `--paper`, `--panel`, `--nav-surface`, `--line`, `--shelf`, `--shadow` |
| Text | `--ink`, `--ink-muted`, `--ink-faint` |
| Orange | `--orange`, `--orange-hover`, `--orange-text`, `--orange-text-hover` |
| Departures board | `--board`, `--board-cell`, `--board-text`, `--board-muted`, `--board-ok`, `--board-warn`, `--board-bad`, `--focus-on-dark` |
| Chips (foreground only on its own background) | `--ok-chip-fg/-bg`, `--warn-chip-fg/-bg`, `--bad-chip-fg/-bg`, `--neutral-chip-fg/-bg`, `--info-chip-fg/-bg` |
| Status as text, icon, series or border | `--ok-text`, `--warn-text`, `--bad-text`, `--neutral-text`, `--info-text`, `--danger-text` |
| Controls | `--switch-on` |
| Shape and spacing | `--radius`, `--radius-button`, `--radius-panel`, `--space-unit` |
| Type | `--font-rounded`, `--font-body`, `--font-mono` |

## The Elyx design project

[docs/design/elyx](docs/design/elyx) shows the implemented interface as editable, renderable design files. It contains no redrawn components and no token copies.

- `board.elyx`: the Depot Board in 21 representative states. Desktop (1280 px, whole page): proud, ready, hauling, needs you, out of fuel, ill, first run and offline. Phone (360 × 740, the fold of US-101): proud, needs you (errors, reconnect YouTube, schedule time zone), out of fuel, offline and stuck. Variations at phone size: Christmas morning out of fuel (SC-101, with its 14-day quiet route and 09:00 reset), Christmas Eve at dusk, night, the Classic look, reduced motion while hauling at Christmas (SC-103) and the dark theme. The desktop ill state is a December night, as in SC-104. SC-103 shows haul 43 checking duplicates. The SC-104 example uses haul 157 in place of 109. Each state is the real `App` rendered at `/` by the design-time wrapper `web/src/elyx/DesignApp.tsx#DesignApp`. Its props choose the fixture `scenario`, the design clock `date` in UTC (season, sky and greeting), `motion`, `reducedMotion`, Yu's `look`, the `path` and `fullPage` (grow to the whole page instead of one viewport).
- `yu.elyx`: every Yu variant the product draws (moods, looks, page props, calendar outfits), each the real `web/src/yu/Yu.tsx#Yu`.
- Elyx owns only the arrangement, the choice of states and sizes, and the notes beside them.

**How it is wired.** `web/package.json` names a design-time render root, `web/src/elyx/RenderRoot.tsx`, which loads the app's stylesheet and draws the page background from the same custom properties as `body`. `DesignApp` installs design-only shims while it renders (fixed clock, fixture `fetch`, reduced-motion media query, Yu preferences in local storage) and renders the real `App` in an in-memory router. To find every design state that renders through `DesignApp`, ask for the incoming references of its code address, `web/src/elyx/DesignApp.tsx#DesignApp` (elyx-mcp `design_references` with direction incoming, which returns one `rendered_by` row per state; or `elyx tree`, whose `code` field names it). A text search such as `design_find {query: "DesignApp"}` does not find them, because it searches names and metadata, not the imported component. The application never imports anything in `web/src/elyx/`, so none of it reaches the production bundle; `web/src/elyx/DesignApp.test.tsx` renders every scenario in CI so the fixtures fail loudly when the API or the page changes.

**Tools.** Rendering code components needs Node 24 or later, the web dependencies (`cd web && npm ci`) and the npm build of the Elyx CLI (`@elyx-design/cli`) started through its Node launcher. The launcher supplies the props analyzer; the bare platform binary inside the package does not, and fails with "this elyx has no props analyzer beside it". With the package installed under `~/.local/opt/elyx-1.0.2`:

```sh
export PATH="$HOME/.nvm/versions/node/v24.15.0/bin:$PATH"
ELYX="$HOME/.local/opt/elyx-1.0.2/node_modules/.bin/elyx"
cd docs/design/elyx
"$ELYX" diagnostics board.elyx
"$ELYX" render board.elyx -o /tmp/opencode/board.png
```

Opening these files runs the app's code, in the Elyx app and the CLI. Only open a trusted checkout.

### What Elyx can and cannot show

| Kind | Examples | Status |
|---|---|---|
| Directly reused implementation | The whole Board page (`App` at `/`) with its top bar, phone header, bottom bar, Yu stage, departures board, postcards and cover art, Haul controls and panels; `Yu` | Rendered from the shipped code and stylesheets |
| Native Elyx layers | Note panels, section titles and sheet backgrounds (colours in `docs/design/elyx/tokens/notes.elyx`) | Annotation only; no product visuals |
| Design-time adapters and fixtures | `web/src/elyx/` | Data and environment only, guarded by `DesignApp.test.tsx` |
| Representative static states | Fixture scenarios at a fixed design clock in UTC; sky, greeting and times all follow it, and times are formatted en-US (12-hour) | First frame only |
| Needs browser validation | Animation, flourishes and number flips; focus order and focus rings; hover; screen-reader output; real data and live refresh; the actual reduced-motion behaviour | Not shown by Elyx |
| Elyx 1.0.2 font limit with a production workaround | Elyx 1.0.2 drops a whole `font:` shorthand when it contains `var()`, so the element falls back to inherited type. The app's stylesheets therefore write those rules as a literal-family shorthand followed by `font-family: var(--font-…)` (explained at the `--font-*` definitions in `index.css`). The shorthand keeps its reset of the other font properties and the custom properties stay the only source of the font stacks. Browsers compute identical styles (checked on 22 Dec 2026: 30 pages, 10,807 elements, all font properties and line height, 0 differences). Write new `var()` font rules the same way. | Workaround in production CSS; revisit when Elyx supports `var()` in the shorthand |
| Elyx 1.0.2 layout limits with a production workaround | Elyx 1.0.2 positions an absolutely placed element against its parent rather than the nearest positioned ancestor, drops a space text node before an element inside a link, and does not wrap flex rows. So the Yu stage's 152 px desktop margin sits on the talk column's two rows (keeping Pause in the stage corner), a board route's number and name are one text node, and on phones the Just delivered header is a two-column grid. Browsers render these pages as they rendered the earlier rules: the same layout, text and computed styles (checked on 23 Dec 2026: 44 pages at widths from 320 to 1280 px). The pixels are identical except for the route text: as one text node, a last-stop route's small "LAST" tag is antialiased slightly differently in Chrome 158 (about 34 pixels at 360 px and 70 at 1280 px, not visible). | Workaround in production code; keep the forms when editing these rules |
| Renderer limits with a design-time workaround (`web/src/elyx/renderer-compat.css`) | The Yu stage's scene painted over Yu; the page background; the off-screen skip link; the Christmas countdown, which Elyx's width measurement would hide (whether it fits is for the browser to judge); the night ground's `filter: brightness()`, approximated by a dark overlay; the Christmas board's string of lights, which Elyx would paint as a solid yellow board, so **Elyx shows the Christmas board without its lights** | Workarounds; browsers already draw these correctly |
| Phone layout in Elyx 1.0.2 | Without the design-only compatibility rules the bottom navigation bunches left, Yu keeps the SVG height attribute, and short bubbles put the mood and Pause too low. The explicit bottom bar width, proportional 56.57 px drawing height and 80 px minimum talk height approximate browser positions. Tall bubbles can still differ. | Verify the fold and controls in a browser. Keep these approximations out of production CSS. |
| Desktop Yu stage in Elyx 1.0.2 | Elyx leaves the talk column at its content height. Without a correction, Pause and the mood label sit 38 px too low in Hauling and First run and 3 px too low in Needs you, Ill and Offline. At widths of 1024 px and up, the design-only stylesheet sets a 120 px minimum height on that column, including the side-by-side Santa layout. | Revisit [renderer-compat.css](web/src/elyx/renderer-compat.css) if the [stage](web/src/yu/yu.css) changes its 140 px minimum or 10 px vertical padding. Keep this rule out of production. |
| Silent drawing losses in Elyx 1.0.2 | SVG text disappears, including Yu’s sleep marks and question mark. The reindeer’s face and legs can be cut off, as can the ill mood’s thermometer. The workshop toolbox can be displaced by about 7 px. Both Yu sheets and Board states need a browser check even when diagnostics are quiet. | Keep the original artwork. Review it in the browser. |
| Unresolved renderer differences | Board column widths differ because Elyx shares table width by text length. Check the compact Holding bay row in a browser. "◷" is drawn as a box (missing glyph), and the desktop top bar's "⚙" as a colour emoji where browsers draw a plain text glyph. On phones the offline state's error message ("Failed to load overview. Check your connection and try again.") stays on one line and is cut off at the card's edge: Elyx does not narrow the message to the card, and gives no warning; browsers wrap it onto two lines. The postcard postmark is underlined, because Elyx carries the postcard link's underline into the absolutely placed stamp; browsers do not. The phone status "▲ 21 DAYS" loses its space ("▲21 DAYS"), the same space limit as above outside a link. The small "LAST" and "LAST STOP" tags sit raised above the text baseline. `elyx render` also warns about `clip`/`clip-path`, `transform-box`, `z-index` in flow and `@supports`, with no visible effect on these states. No browser-identical fix exists for these. | Known; trust the browser for table layout, wrapping, glyphs and text decoration |
| Not editable without an adapter | Object props such as the sky (`SkyState`) or cover art (`Cover`) | The Board states show them through the design clock instead |

**Reading render output.** Elyx 1.0.2 reports the warnings of every state in a file whichever state is rendered: every `--ref` in `board.elyx` prints the same list, including warnings that belong only to the Christmas or night states. To see which warnings one state produces, render it from a file that holds only that state. A render without warnings is not proof that the state is drawn faithfully (the clipped offline message above has none), and `elyx diagnostics` does not run React, so it stays clean when renders warn. For fine detail request `scale: 2` and `maxSize: 2048` for a phone state or use `elyx render --scale 2`. The cap can reduce the requested scale. PNG bounds include overflow and cannot establish the actual scale by themselves.

**Adding other pages.** Set `DesignApp`'s `path` and add the fixtures the page reads. Check `elyx render` output, not only `elyx diagnostics`: the renderer reports source parse errors (for example a bare `&` in JSX text; write `&amp;`) only when rendering. For this reason three headings that had a bare "&" ("Volume & outcome breakdown" on Insights, "Backtest & Replay" and a channel's "Discovery & Relevance Credit") now write it as `&amp;`, which React renders as the same "&". On the Board sheet the change only removes three "Syntax error" warnings from every render; the Board's pixels are the same either way. It keeps those pages renderable through `DesignApp`.

### Board qualification

From `web/`, run `npm test -- src/elyx src/views/OverviewBoard.test.tsx src/lib/schedule.test.ts`. The sheet test reads the 21 direct DesignApp frames, checks viewport dimensions, date, motion, look and context for each, and matches the scenario links to the actual fixture. The Proud delivery count in the note must match the haul. These checks cover specific claims, not arbitrary prose. It mounts key states with their actual props. It understands this sheet’s flat props and metadata. An indirect or overridden instance needs an explicit resolved-state check before it can replace one of these frames.

- In a disposable copy, change `readyDesktop` to scenario `raedy`, move `christmasMorningState` to July, or break the SC-104 path on `illDesktop`. Each change alone must fail its own case. An unknown scenario must also stop before installing browser shims. Only the deliberate Offline fixture should present the offline state.
- Repeat with Christmas Eve in July, Still on the Proud desktop, a Proud note claiming seven deliveries or a 720 px Proud phone. Each must fail even when the inventory still contains 21 states. The Santa stage note on the Yu sheet covers 24 and 25 December.
- Add a compact indirect frame such as `recovered = frame:illDesktop { props: {scenario: "ready"} }` in a disposable copy. The inventory must fail because the instance can inherit SC-104’s illness link. Changing the `app` import to a different module must also fail.
- Exercise the saved `outOfFuelPhone` props with a test clock of 18 Nov at 08:40 UTC, leaving the sheet at its documented 11:00. The 21-minute haul must have completed since 08:00. Verify 0 units remaining, Yu asleep, 12 deferred until 08:00 tomorrow and the full Holding bay link name. From 08:00 up to 08:21 UTC the ordinary out-of-fuel fixture rejects the clock before changing browser state. Its completed haul cannot fit yet. SC-101 retains its separate 09:00 reset and 14-day warning.
- Check both direct fixture requests and runtime installation at the clock boundaries. Ill requires the failed haul to have finished at 00:41 UTC. Stuck requires a start at 09:00 UTC. SC-101 requires 06:02 UTC or later and strictly before its 09:00 UTC reset. Invalid times must fail before browser state changes. Check both the value and property descriptor of `matchMedia` after test cleanup.
- Inspect `nightState` with the Elyx CLI. At 22:30 both Yu and the Board must name tomorrow’s 17:00 haul. Watch for the application error screen even on exit 0. Day comparison uses UTC ISO keys or named-zone calendar fields because the host’s formatted date may use slashes. Quota resets at the next 08:00 UTC (09:00 in SC-101). Only listed runs in that quota day contribute to spending.
- Confirm Stop for the running hauls 158 and 43 in the browser. Scroll the phone if necessary. The saved, stuck haul has no Stop. SC-103 also needs a separate reduced-motion and screen-reader check.
- From `web/` after `npm ci`, run `npm run test:board-layout`. Set `CHROME_BIN` if the Chromium executable is outside `/usr/bin/google-chrome`. The [browser check](web/test/board-layout/check.mjs) mounts the exhausted-quota and offline states with the app stylesheet. It also fails just the deliveries request to check that “Unknown” and “Route status unavailable” leave room for the route link. It probes actual link targets, text bounds with normal and doubled root font sizes, the full accessible name of “Holding bay (deferred)”, the 480/481 and 640/641 px transitions and the 16 px warning icon. A passing Elyx image cannot establish these properties.
- From `web/`, run `npm run test:elyx-pause` with the npm Elyx launcher on PATH or in `ELYX_BIN` and the same `CHROME_BIN`. This [comparison](web/test/board-layout/elyx-pause.mjs) renders all eight desktop frames in Elyx and measures the browser with production styles. Pause starts 10 px below the stage top. The first solid pixels of Pause and the mood label should each be within 1 px of their respective browser offsets. Removing only the desktop rule must fail in the five named states. When revisiting the rule, compare all 13 phone-size renders before and after separately. Use identical CLI and font versions and inspect the output, including any warnings.
- Repeat the [US-101 reference fold](docs/design/design-spec/depot-board-redesign.md#91-board-) separately with 100 deliveries and both zone cases. The browser regression uses the ordinary three-delivery example. Also check real browser zoom, device text settings and a screen reader separately.

**Not represented on the Board sheet.** These Board states exist in the product but are not drawn: the results of Haul Now and Test drive (interactive; check them in a browser), and the sections' own loading and failure lines ("Loading routes…", "Route status unavailable", §9.1). Add them as `DesignApp` scenarios when they are needed.

## Proposing a change

1. Find the state in `board.elyx` (or add one by setting `DesignApp` props). The notes beside each state name the design specification section it shows.
2. To explore a visual change, copy the state into a file under `docs/design/elyx/explorations/` and change it there. Use Elyx's **Convert to Layers** on a copy if you need to sketch over the rendered result. An exploration is a proposal, never the accepted design.
3. When the change is accepted: record the decision in the OKF design specification, change the owning code or tokens (`web/src`), and the Elyx states update by themselves on the next render. Delete the exploration or keep it as a record.
4. Never change fixtures to show a state the product cannot reach. A state needs real data to be possible.

## Derived from

- [Depot Board redesign](docs/design/design-spec/depot-board-redesign.md)
- [YuHaul admin interface design](docs/design/design-spec/yuhaul-admin-ui-design.md)
