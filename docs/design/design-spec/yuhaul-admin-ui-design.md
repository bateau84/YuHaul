---
type: design-spec
title: YuHaul Admin Interface Design Specification
description: "Human-centered design specification for the YuHaul web administration interface — a responsive, device-aware operational dashboard for managing YouTube subscription routing, inspecting processing decisions, and analyzing content discovery performance."
tags: [design-spec, web-ui, admin-dashboard, youtube]
status: accepted
timestamp: 2026-12-11T00:00:00Z
---

## Design Spec: YuHaul Admin Interface

**Presentation amended 2026-12-09:** the [Depot Board redesign](depot-board-redesign.md) replaces this interface's navigation, layout and visual semantics, and applies a defined vocabulary substitution to its copy (for example "run" becomes "haul" and "Run Now" becomes "Haul Now"). Behavior, states, refusals, confirmations, recovery and all other copy in this document remain authoritative.

**How this specification is organized.** It is the single, current design for the YuHaul web admin interface. Experience Context and the Workflow Map explain who it is for and which workflows it serves. User Stories (US-001 to US-026; US-017 superseded on 2026-12-11) and Scenarios (SC-001 to SC-013) state the human goals and concrete journeys. Since 2026-12-09 each story and scenario is its own file under [user-stories/](../user-stories/us-001-connect-youtube-account.md) and [scenarios/](../scenarios/sc-001-morning-coffee-check-in.md), with its text unchanged; the two sections below list them. The Behavioral Specification first defines every view (“Views”), then gives the detailed behavior of each feature in its own section, then the shared states, transitions, focus, layout and responsive rules. Accessibility Requirements, Visual Semantics, Design Decisions (DD-1 to DD-30), Open Design Questions and the accepted authorities (“Derived from”) follow. Four amendments that used to live in separate files were folded into this document on 2026-12-09: [route identity](amendment-route-uuid-identity-duplicate-names.md), [list fetch errors](amendment-list-fetch-error-handling.md), [corpus import](amendment-corpus-import-sqlite-reconciliation.md) and [corpus import recency](amendment-settings-corpus-import-recency-display.md). Those files remain only as superseded records. Sections that record a dated change keep their date and their implementation-status notes as written at that time; a status note is not current release evidence.

### Experience Context

**Launch-scope reconciliation (2026-10-25, user decision):** US-011/US-012 remain accepted future-target design. Their per-video comparison of replay/backtest results with an earlier production outcome from the same YuHaul is deferred from first-use launch, not rejected or completed. Comparison-dependent passages below are retained as future targets, not launch acceptance checks. The baseline is an earlier same-YuHaul production outcome when available, never the old cron application's corpus or outcomes; imported titles support duplicate detection, not production-outcome comparison. This deferral does not weaken mode-aware simulation inspection, hypothetical/non-executed action labeling, or the actual subscription → discovery → routing → YouTube playlist flow. It does not defer replay/backtest generally or establish any implementation as complete.

**Problem Statement:**
A person who subscribes to many YouTube channels (primarily for music discovery) cannot efficiently discover which new videos are worth watching. Manually checking subscriptions is time-consuming; the same song appears across many channels under slightly different titles; and without historical tracking, there is no way to know whether a subscription or routing rule is actually producing valuable content. The user needs a system that automates the repetitive parts of content discovery — finding new videos, matching them to playlists, detecting duplicates — while keeping the user in full control of policy decisions and providing enough evidence to understand and trust every automated action.

**Experience Requirement:**
Enable the user to trust that their YouTube discovery system is operating correctly, configure routing rules with confidence, investigate why specific videos were accepted or rejected, and identify trends in channel quality — all without consulting documentation, switching tools, or second-guessing the system's behavior.

**Scenario 1 — Morning check-in (90 seconds):**
The user opens YuHaul on their phone while having coffee. They see the Overview: last run completed 6 hours ago, 42 videos processed, 3 accepted, 12 deferred (quota), 0 errors. They tap into Runs to see the latest run's details — the 3 accepted videos went to their "New Discoveries" playlist as expected. They glance at the error queue: empty. They close the app.

**Scenario 2 — Route tuning after noticing a gap (5 minutes):**
The user notices their "Ambient" route has accepted 0 videos in the last 2 weeks. On desktop, they navigate to Routes, edit the Ambient route's conditions, and lower the duration threshold from 10 minutes to 5 minutes. Before saving, they run a dry-run with the unsaved draft conditions. The dry-run shows 8 currently pending videos would now match. They save the route. They later check Analytics to see if acceptance rates improve.

**Scenario 3 — Investigating a specific rejection (3 minutes):**
The user remembers a specific channel that should have matched but didn't. They navigate to Analytics > Channels, find the channel, and see its recent videos. They click a specific video that was rejected — the Decision Detail view shows the evidence trail: "Route 'Music Discovery' condition 'title contains [genre keyword]' — NOT MATCHED. Route 'Ambient' condition 'duration > 10min' — NOT MATCHED. Result: rejected (no route matched)." They realize their route conditions need adjustment.

**Scenario 4 — Error triage and deferred work (2 minutes):**
The user checks the Errors view. One item needs account reconnection because stored renewal authorization was rejected, not merely because an access token expired. They open Settings > Account and reconnect. The failed work remains inspectable; reconnection does not prove it succeeded or make an uncertain playlist action safe to repeat. They also see the Deferred tab: 2 items deferred due to quota exhaustion, eligible for a later scheduled or manual run when quota is available. Routine access expiry instead renews automatically during production work; a temporary renewal failure explains that access is unavailable without claiming revoked consent.

**Scenario 5 — Backtest before committing a change (10 minutes):**
**Status:** Future-target comparison illustration; comparison against earlier same-YuHaul production outcomes is deferred from first-use launch. The scenario text is retained.

The user wants to add a new route for a niche genre. Before committing, they open Backtest, apply the proposed route configuration to 30 days of historical observations, and see: the new route would have caught 23 videos, 15 of which overlap with existing routes (already caught), 8 are new catches. They're satisfied and create the route.

**Scenario 6 — Is this channel worth it? (3 minutes; replaces the retired "Channel advisory review" on 2026-12-11):**
The user wonders whether a channel they subscribed to months ago still earns its place. In Insights → Channels its row reads 2,269 picked up, 2 delivered, 0 kept, 0.0% kept of picked up (0 of 2,269), 1,904 duplicates (83.9%) and a delivery trend of ↓ 0.3% → 0.0%, all time, kept as of this morning, labelled as YuHaul's own figures. Nothing is flagged; the numbers speak. The user opens the channel, checks the two trend periods, and unsubscribes directly on YouTube. YuHaul changes nothing ([SC-009](../scenarios/sc-009-is-this-channel-worth-it.md)). *Retired 2026-12-11:* the earlier scenario reviewed a "Low usefulness" advisory; channel advisories no longer exist ([BR-044](/docs/requirements/requirements/br-044-truthful-channel-figures-and-advice.md) AC6).

### Workflow Map

Derived from the 32 acceptance criteria. Each workflow names the surfaces and endpoints that serve it, and identifies capability gaps.

| # | Workflow | Surfaces / Endpoints | ACs Served | Capability Gap |
|---|----------|---------------------|------------|----------------|
| 1 | **Account Connection and Renewal** — OAuth connection, automatic production renewal, truthful recovery status | Settings > Account, Overview account summary, production callers; account endpoints follow Architecture | AC 1; BR-034, OC-006 | Status/renewal realization and assembled-path verification remain outstanding; endpoint names here are not new contracts |
| 2 | **Discovery & Processing** — Scheduled or manual run discovers videos, evaluates routes, executes actions | Overview (trigger), Runs (trigger + inspect), `POST /api/runs`, `GET /api/runs/:id`, `GET /api/runs/:id/stream` (SSE hints) | AC 2, 11, 12, 13, 14, 30, 32 | Existing durable facts support phase/status feedback; no overall completion denominator |
| 3 | **Route Management** — Create, edit, delete, reorder, enable/disable routes with conditions and actions | Routes (list + editor), `GET/POST/PUT/DELETE /api/routes`, `PUT /api/routes/reorder` | AC 3, 4, 5, 6 | None |
| 4 | **Exclusion Management** — Per-route exclusion rules (channels, videos, titles, words, duration) | Route Editor > Exclusions region | AC 7 | None |
| 5 | **Duplicate Detection** — Exact and fuzzy duplicate detection, corpus import | Settings > Data, Settings > Duplicate Threshold | AC 8, 9, 10 | None |
| 6 | **Run Scheduling** — Configurable cron schedule + manual runs | Settings > Schedule, Overview (next run), `GET/PUT /api/settings` | AC 16, 17 | None |
| 7 | **Quota Management** — Quota visibility, quota-aware processing, deferred work | Overview (quota bar), Analytics (quota ledger), Errors (deferred tab) | AC 18, 19, 30 | None |
| 8 | **Run Inspection** — Decision evidence, run detail, video outcome detail | Runs (list + detail), `GET /api/runs/:id/videos/:videoId` | AC 15, 28 | None |
| 9 | **Analytics & Statistics** — Run/route statistics, channel figures (picked up → delivered → kept, keep rates, duplicates, trend), keeper playlists | Analytics (dashboard + channels tab) | AC 20, 21, 22 | None |
| 10 | **Temporal Analytics** — Historical statistics, trend visualization, config-history attribution | Analytics (trends), History (config versions) | AC 23, 24, 25 | None |
| 11 | **Dry-Run & Backtest** — Dry-run evaluation, historical backtesting, replay | Backtest (dual-mode), `POST /api/runs/dry-run`, `POST /api/backtest`, `POST /api/runs/replay` | AC 26, 27 | None |
| 12 | **Configuration History** — Version snapshots, diffs, linked runs | History (list + detail), `GET /api/config-versions` | AC 25 | None |
| 13 | **Error & Deferred Queue** — Inspectable error queue with retry/remove, deferred work queue | Errors (tabs + actions), `GET/POST/DELETE /api/errors` | AC 14, 30 | None |
| 14 | **Responsive UI** — Desktop sidebar + mobile bottom nav, card layout for tables | All views | AC 29 | None |
| 15 | **User Authority** — Evidence shown as figures, no flags, no autonomous policy changes (channel advisories retired 2026-12-11) | Insights > Channels (figures only) | AC 31 | None |
| 16 | **Outcome Distinction** — Distinguish rejected, deferred, failed, not-yet-evaluated | Decision Detail (three-layer model), Run Detail (summary badges) | AC 32 | None |

**Joint views (workflows that share a surface):**
- **Run Detail** serves workflows 2 (processing), 8 (inspection), 7 (quota cost), and 16 (outcome distinction)
- **Route Editor** serves workflows 3 (management) and 4 (exclusions)
- **Analytics Dashboard** serves workflows 9 (statistics), 10 (temporal), and 15 (figures without judgement)
- **Settings** serves workflows 1 (account), 5 (duplicate threshold), 6 (schedule), and data import

**Workflow-map qualification:** The original endpoint mapping is intended-design coverage, not proof of implemented capability. Earlier same-YuHaul production-outcome comparison in workflow 11 is a retained future target deferred from first-use launch; see the Simulation Inspection capability boundary below. No old-application comparison baseline is implied.

---

### User Stories

#### Account & Onboarding

- [US-001: Connect YouTube Account](../user-stories/us-001-connect-youtube-account.md)
- [US-002: Import Historical Corpus](../user-stories/us-002-import-historical-corpus.md)

#### Route Configuration

- [US-003: Create a New Route](../user-stories/us-003-create-a-new-route.md)
- [US-004: Configure Route Exclusions](../user-stories/us-004-configure-route-exclusions.md)
- [US-005: Set Route as Final](../user-stories/us-005-set-route-as-final.md)
- [US-006: Reorder Routes](../user-stories/us-006-reorder-routes.md)

#### Duplicate Detection

- [US-007: Adjust Fuzzy Match Threshold](../user-stories/us-007-adjust-fuzzy-match-threshold.md)
- [US-008: Inspect Duplicate Provenance](../user-stories/us-008-inspect-duplicate-provenance.md)

#### Processing & Runs

- [US-009: Start a Processing Run](../user-stories/us-009-start-a-processing-run.md)
- [US-010: Run a Dry-Run with Draft Configuration](../user-stories/us-010-run-a-dry-run-with-draft-configuration.md)
- [US-011: Backtest Proposed Configuration](../user-stories/us-011-backtest-proposed-configuration.md)
- [US-012: Replay History with a Specific Configuration](../user-stories/us-012-replay-history-with-a-specific-configuration.md)

#### Inspection & Explainability

- [US-013: Inspect Why a Video Was Rejected](../user-stories/us-013-inspect-why-a-video-was-rejected.md)
- [US-014: Understand Processing Outcome States](../user-stories/us-014-understand-processing-outcome-states.md)

#### Analytics & Channel Quality

- [US-015: View Trend Analytics](../user-stories/us-015-view-trend-analytics.md)
- [US-016: Evaluate Channel Usefulness](../user-stories/us-016-evaluate-channel-usefulness.md)
- [US-017: Review Channel Advisory](../user-stories/us-017-review-channel-advisory.md) (superseded 2026-12-11: no channel advisory remains)
- [US-023: Tell YuHaul where I keep the videos I like](../user-stories/us-023-tell-yuhaul-where-i-keep-videos.md) (2026-12-11)

#### Quota & Error Management

- [US-018: Monitor Quota Consumption](../user-stories/us-018-monitor-quota-consumption.md)
- [US-019: Triage Failed Processing](../user-stories/us-019-triage-failed-processing.md)
- [US-020: Review Deferred Work](../user-stories/us-020-review-deferred-work.md)

#### Configuration History

- [US-021: Review Configuration Changes](../user-stories/us-021-review-configuration-changes.md)

#### Scheduling

- [US-025: Hauls start at the time I mean](../user-stories/us-025-hauls-start-at-the-time-i-mean.md) (2026-12-11)
- [US-026: Know what comes from YouTube, and watch a video there](../user-stories/us-026-know-what-comes-from-youtube.md) (2026-12-11)

#### Privacy and Terms

- [US-024: Know and agree to what YuHaul does with my data](../user-stories/us-024-know-and-agree-to-what-yuhaul-does-with-my-data.md) (2026-12-11)

#### Responsive Access

- [US-022: Use on Mobile](../user-stories/us-022-use-on-mobile.md)

---

### Scenarios

- [SC-001: Morning Coffee Check-in (Mobile, 90 seconds)](../scenarios/sc-001-morning-coffee-check-in.md)
- [SC-002: Investigating a Specific Rejection (Desktop, 3 minutes)](../scenarios/sc-002-investigating-a-specific-rejection.md)
- [SC-003: Setting Up a New Genre Route (Desktop, 5 minutes)](../scenarios/sc-003-setting-up-a-new-genre-route.md)
- [SC-004: Importing Historical Corpus (Desktop, 10 minutes)](../scenarios/sc-004-importing-historical-corpus.md)
- [SC-005: Backtest Before Adding a Route (Desktop, 10 minutes)](../scenarios/sc-005-backtest-before-adding-a-route.md)
- [SC-006: Quota Exhaustion During a Run (Desktop, observed passively)](../scenarios/sc-006-quota-exhaustion-during-a-run.md)
- [SC-007: Automatic Access Renewal and Account Recovery (Desktop or Mobile)](../scenarios/sc-007-automatic-access-renewal-and-account-recovery.md)
- [SC-008: Choosing a playlist from the saved list (Desktop and phone)](../scenarios/sc-008-choosing-a-playlist-from-the-saved-list.md)
- [SC-009: Is this channel worth it? (Desktop and phone)](../scenarios/sc-009-is-this-channel-worth-it.md)
- [SC-010: Choosing a keeper playlist (Desktop)](../scenarios/sc-010-choosing-a-keeper-playlist.md)
- [SC-011: Agreeing before first use and after a change (Phone and desktop)](../scenarios/sc-011-agreeing-before-first-use-and-after-a-change.md)
- [SC-012: The 06:00 haul that ran at 07:00 (Desktop, then a phone abroad)](../scenarios/sc-012-the-six-oclock-haul-that-ran-at-seven.md) (2026-12-11)
- [SC-013: Where did this title come from? (Phone, then keyboard and screen reader)](../scenarios/sc-013-where-did-this-title-come-from.md) (2026-12-11)

---

### Behavioral Specification

#### Views

**View: Overview** — Quick status dashboard; user job: determine system health in under 30 seconds.
- **Regions:**
  - Status bar region: last run time, run count, next scheduled run, account connection status
  - Summary cards region: key metrics at a glance (videos processed, accepted, deferred, errors)
  - Quick actions region: "Run Now", "Dry Run", "View Errors" buttons
  - Activity feed region: recent run history (last 5 runs as compact rows)
  - Quota region: quota bar with units used/remaining, estimated reset time
- **Components:** Status card, metric card, quick action button, activity row, quota bar

**View: Route List** — Manage all routing rules; user job: see all routes, their order, and status.
- **Regions:**
  - Toolbar region: "New Route" button
  - Route list region: sortable list of routes with drag-to-reorder
- **Components:** Route row (name, conditions summary, enabled/disabled toggle, final badge, match count, drag handle, move up/down buttons), empty state
- **Route row details:**
  - Name: route name followed by short UUID suffix in parentheses, monospace caption style, muted color. Format: `Route Name (a3f5b2c1)`. Clickable to open editor. The short UUID is the first 8 hex characters of the route's canonical UUIDv4, always present regardless of whether duplicate names exist (see “Route Identity — Short UUID Beside Every Route Name”).
  - Conditions summary: compact text summarizing conditions (e.g., "title contains 'lo-fi' | duration ≥ 2min"). Truncate with ellipsis if longer than 60 characters. If no conditions, show "No conditions" in muted text.
  - Enabled toggle: see Toggle component below
  - Final badge: small badge "Final" if route is marked final; hidden if not final
  - Match count: number of videos matched by this route (lifetime or period, depending on context)
  - Drag handle: grip icon for drag reordering
  - Move Up/Down buttons: arrow icons for keyboard-accessible reordering
- **Fetch failure:** loading, fetch-error and retry states follow “List Fetch Errors — Loading, Failure and Retry”. The empty state appears only after a successful fetch that returned no routes.

**View: Route Editor** — Create or edit a single route; user job: define conditions, exclusions, and actions for a routing rule.
- **Regions:**
  - Header region: route name (editable), description (editable), metadata region (read-only full UUID, created timestamp, last modified timestamp). The metadata region shows the full canonical UUIDv4 in monospace with a copy-to-clipboard button for reference. This is not the primary identifier displayed to the user (the short UUID suffix is), but provides the full ID for debugging or external reference.
  - Conditions region: flat condition list with AND/OR toggle at top
  - Exclusions region: route-scoped exclusion rules (channel, video, title, word/phrase, duration limits)
  - Actions region: action configuration (v1: playlist insertion only)
  - Settings region: evaluation order, final flag, enabled toggle
  - Footer region: Save, Cancel, Delete (if editing existing)
- **Components:** Condition row (field selector, operator selector, value input, remove button), condition list (add condition, AND/OR toggle), exclusion section (channel exclusion list, video identity exclusion list, title exclusion list, word/phrase exclusion list, duration min/max inputs, add/remove for each list), action row (type selector: "Add to playlist" — v1 only, parameter fields), save/cancel buttons
- **Exclusion semantics:** Exclusions are route-scoped — a video excluded from this route is not evaluated by this route but remains eligible for other routes. Exclusion lists support add/remove of individual entries. Duration limits are optional min/max fields (empty = no limit on that side). All exclusion state is persisted with the route.
- **Layout:** Single-column layout at all viewport widths. Conditions, exclusions, and actions are vertically stacked.

**Route Editor — Create vs Edit mode:**
- **Create mode:** URL pattern `/routes/new`. Page title: "New Route". All fields start empty/default. Footer shows "Save" and "Cancel" (no Delete). Evaluation order: new route appended to end of list.
- **Edit mode:** URL pattern `/routes/:id`. Page title: "Edit Route · [name] ([short-uuid])". Example: "Edit Route · Music Discovery (a3f5b2c1)". The short UUID matches the suffix shown in the Route list. All fields populated from saved route data. Footer shows "Save", "Cancel", and "Delete". Delete button is destructive-styled (red).
- **Distinguishing the mode:** The URL determines mode. If the route ID does not exist, show a "Route not found" error and navigate back to Route list.

**Route Editor — Default values on create:**
- Name: empty string
- Description: empty string
- Conditions: empty list (no conditions — user must add at least one before saving)
- Exclusions: empty lists (all exclusion lists empty)
- Actions: empty list (no actions — user must add at least one before saving)
- Final: false
- Enabled: true
- Evaluation order: last position (appended after all existing routes)

**Route Editor — Loading state on edit:**
- On navigating to `/routes/:id`: show skeleton loader (placeholder rows for name, conditions, actions) while fetching route data from `GET /api/routes/:id`
- On fetch success: populate all fields, transition to ready state
- On fetch error (404): show "Route not found" message with "Back to Routes" link
- On fetch error (network): show "Failed to load route" error with "Retry" button

**Route Editor — Condition composition UI:**
- **Condition row layout:** Horizontal row with three controls: field selector (dropdown), operator selector (dropdown), value input (text or number), remove button (×).
- **Field options (v1):**
  - `title` — video title text
  - `channel_name` — channel name text
  - `duration_seconds` — video duration in seconds
  - `description` — video description text
- **Operator options per field:**
  - `title`, `channel_name`, `description` (text fields): `contains`, `equals`, `starts_with`, `ends_with`, `matches_regex`
  - `duration_seconds` (numeric field): `equals`, `greater_than`, `less_than`, `between`
- **Value input behavior:**
  - Text fields: text input with placeholder hint (e.g., "e.g., lo-fi")
  - Numeric fields: number input with min=0
  - `between` operator: shows two number inputs (min, max) with "to" separator
  - `matches_regex`: monospace font input with regex syntax hint
- **Add condition button:** Appears below the last condition row. Label: "+ Add condition". Click appends a new empty condition row.
- **AND/OR toggle:** Single toggle at the top of the conditions region. Label: "Match [ALL / ANY] conditions". Default: ALL. When ALL: all conditions must be true for the route to match. When ANY: at least one condition must be true.
- **Remove condition:** Click × button on a condition row. Removes the row immediately (undo via "Discard changes" on the editor). If last condition is removed, conditions list becomes empty.

**Route Editor — Action configuration UI:**
- **Action row layout:** Horizontal row with: action type selector (dropdown), action-specific parameters, remove button (×).
- **Action type options (v1):**
  - `add_to_playlist` — Add matching video to a YouTube playlist
- **`add_to_playlist` parameters:**
  - Playlist selector: dropdown of the user's YouTube playlists from YuHaul's saved playlist list (`GET /api/playlists`, which never calls YouTube). Shows playlist title. *Amended 2026-12-10:* its loading, read-failure, not-connected, not-loaded, empty, load/refresh and unknown-target states, and the one playlist list line above the action rows, are defined in “Playlist Pickers — Saved List and Explicit Refresh”. The earlier loading, error-with-Retry and "No playlists found. Create a playlist on YouTube first." bullets are replaced by that section.
- **Add action button:** Appears below the last action row. Label: "+ Add action". Click appends a new action row with type defaulting to `add_to_playlist`.
- **Remove action:** Click × button on an action row. Removes the row immediately (undo via "Discard changes"). If last action is removed, actions list becomes empty.

**Route Editor — Validation rules:**
- **Name:** Required. Must be non-empty after trimming whitespace. Maximum 100 characters. Duplicate names are accepted for create and rename; route identity is the stable UUID, not the name.
- **Conditions:** At least one condition required before saving. Each condition requires: field selected, operator selected, value non-empty (except `between` which requires both min and max).
- **Actions:** At least one action required before saving. Each action requires: type selected, all type-specific parameters filled (for `add_to_playlist`: playlist selected).
- **Validation timing:** Validate on save attempt. Show inline error messages below each invalid field. Scroll to first error if multiple errors exist.
- **Validation error messages:**
  - Name empty: "Route name is required"
  - Name too long: "Route name must be 100 characters or fewer"
  - No conditions: "Add at least one condition"
  - Condition missing field: "Select a field"
  - Condition missing operator: "Select an operator"
  - Condition missing value: "Enter a value"
  - No actions: "Add at least one action"
  - Action missing playlist: "Select a playlist"

**Route Editor — Save behavior:**
- **Create:** `POST /api/routes` with route payload. On success: toast "Route created", navigate to Route list (or stay on editor with new URL `/routes/:id`). On error (validation): show inline errors. On error (network): toast "Failed to save route. Check your connection." and re-enable Save button.
- **Update:** `PUT /api/routes/:id` with route payload. On success: toast "Route saved", stay on editor. On error (validation): show inline errors. On error (network): toast "Failed to save route. Check your connection." and re-enable Save button.
- **Cancel:** If no changes made, navigate back immediately. If changes made, show confirmation dialog: "Discard unsaved changes?" with "Discard" and "Keep editing" options.

**Route Editor — Delete behavior:**
- **Delete button:** Destructive-styled (red) button in footer, only visible in edit mode. Label: "Delete".
- **Delete confirmation dialog:** On click, show modal dialog:
  - Title: "Delete route?"
  - Body: "Delete route '[name] ([short-uuid])'? This cannot be undone. Videos that would have matched this route will no longer be routed by it." Example: "Delete route 'Music Discovery (a3f5b2c1)'? This cannot be undone. Videos that would have matched this route will no longer be routed by it." When same-named routes exist, the short UUID suffix identifies which route is being deleted.
  - Actions: "Cancel" (secondary) and "Delete" (destructive, red)
  - Focus: moves to "Cancel" button on open (safe default)
- **Delete execution:** On confirm, `DELETE /api/routes/:id`. On success: toast "Route deleted", navigate to Route list. On error: toast "Failed to delete route. Please try again.", dialog closes.
- **Evaluation order after delete:** Remaining routes maintain their relative order. No re-indexing occurs — the gap in positions is transparent to the user.

**Route Editor — is_final toggle:**
- Toggle control in Settings region. Label: "Final route" with description: "When enabled, no further routes are evaluated after this route matches."
- Visual indicator on Route list: "Final" badge (distinct color/icon) next to route name.
- No restriction on multiple final routes — the user may set multiple routes as final. The first final route that matches terminates evaluation; later final routes are still evaluated if no earlier final matched.

**Route Editor — Evaluation order display:**
- In Settings region, show current position: "Evaluation order: #N of M".
- Provide "Move up" and "Move down" buttons to adjust position (same as Route list drag, but within the editor).
- Moving a route in the editor also updates the Route list order immediately (persisted on save).

**View: Run List** — Browse processing history; user job: find a specific run or scan recent activity.
- **Regions:**
  - Filter region: date range, run type (manual/scheduled/dry-run/replay/backtest), status filter (including “Stopping” and “Stopped by user”, see “Stop an Active Run”)
  - Run list region: chronological list of runs
- **Components:** Run row (timestamp, type badge, duration, video count, outcome summary, quota cost, status), empty state, filter controls
- **Filter behavior:** Filters apply to the runs returned by `GET /api/runs`. The date range matches the run start date as a UTC calendar day, inclusive of both endpoints; run type and status match the run's `run_type` and `status` values. Filters combine — a run must satisfy every active filter. `GET /api/runs` accepts no query parameters (ARS-001), so filtering happens in the client over the fetched list; server-side filtering would require extending that API contract.
- **Filter-empty state:** When filters are active and no run matches, the run list region shows "No runs match the current filters." instead of the unfiltered empty state. Filter controls remain usable.
- **Fetch failure:** loading, fetch-error and retry states follow “List Fetch Errors — Loading, Failure and Retry”. The empty state appears only after a successful fetch that returned no runs.

**View: Run Detail** — Inspect a single run; user job: understand what happened in this run and why.
- **Regions:**
  - Header region: run metadata (timestamp, type, duration, configuration version with link to Configuration History)
  - Summary region: outcome counts (accepted/rejected/deferred/failed), quota cost summary
  - Video outcomes region: filterable list of videos processed in this run
- **Components:** Outcome summary cards, video outcome row (title, channel, outcome badge, route match info, expand action), filter by outcome type, quota cost breakdown, configuration version link
- **Mode-aware interpretation:** Run and video inspection follow “Simulation Inspection — Requested-Run Results” below; production lifecycle state is not a simulation result.

**View: Decision Detail** — Inspect a single video's routing outcome; user job: understand exactly why this video was accepted, rejected, deferred, or failed — across all three layers of the outcome model.
- **Regions:**
  - Video info region: title, channel, duration, publish date, thumbnail. *(2026-12-11)* The page's source label sits in the `h1` row, and the header has **Watch on YouTube ↗**; see “YouTube Attribution — Source Label and Watch on YouTube”.
  - Processing outcome region: video/run-level lifecycle state badge (discovered/evaluating/evaluated/acted/completed/deferred/not-yet-evaluated)
  - Route decisions region: per-route evaluation results (accepted/rejected/skipped — skipped includes final-route-skip, exclusion-skip, and disabled-route-skip)
  - Action execution region: per-action results (succeeded/failed/deferred)
  - Evidence trail region: step-by-step route evaluation showing conditions matched/not-matched
- **Components:** Video metadata, processing outcome badge, route decision row (route name, decision, icon, skip reason if skipped), action execution row (action type, target, result), condition evaluation row (route name, condition, result, icon)
- **Route identity in decisions:** Every route name carries its short UUID suffix, so same-named routes in the evaluation sequence stay distinguishable (BR-003 AC13, BR-015).
  - Route decision row format: `Route Name (a3f5b2c1) — MATCHED`, `Route Name (a3f5b2c1) — NOT MATCHED` or `Route Name (a3f5b2c1) — SKIPPED (final route matched)`.
  - Condition evaluation row format: `Route Name (a3f5b2c1): condition 'title contains [genre keyword]' — NOT MATCHED`.

**View: Analytics Dashboard** — Temporal trend visualization; user job: identify patterns and changes over time.
- **Regions:**
  - Time range selector region: preset ranges (7d, 30d, 90d, all) + custom date picker
  - Trend charts region: acceptance rate, videos processed, route match rates over time. Each route series in the route-match chart legend shows route name and short UUID suffix (`Route Name (a3f5b2c1)`), so same-named routes produce distinct series and are never merged by name (ARS-004).
  - Quota ledger region: API consumption breakdown
  - Summary statistics region: lifetime and period aggregates
- **Components:** Date range picker, line chart, bar chart, statistic card, sparkline, quota ledger table

**Analytics — counting basis, copy and layout (2026-11-21).** Implemented in PR #6 (`4ccb2f2`) and checked in a browser on 2026-11-21 at `b6e6a25` (review for Loom Action `b820f6ca`). The check ran the real binary and built SPA in Chrome, with seeded runs that mirror the user's data. The acceptance summary read `Overall acceptance rate 15.4%: 197 accepted of 1281 discovered, counting only runs that finished discovery.`, and the outcome summary listed accepted across all ended runs (401 in that seed) without pairing it with Discovered. Both notes were visible text, tied with `aria-describedby` to the rate chart, the outcome chart and the table. The table showed both revised headers, and at 320 CSS px they wrap as stacked labels without clipping. The rate tooltip read `15.4% (runs that finished discovery)`. A range with only a failed run that did not finish discovery gave the no-rate summary and `No data` in the rate cell. The recheck (record `b9eb9f9c`) found two minors, both fixed in the follow-up to PR #6: the Discovered cell of a no-data period now shows `No data` like the rate cell, and the rate tooltip now shows `No data (no run finished discovery)` for a no-data period (`filterNull={false}` on the Tooltip). Both are covered by web tests; the tooltip fix is not re-checked by hovering in a browser. Not checked: a real screen reader or keyboard pass, and 200% zoom. Unrelated to this copy: at 320 CSS px each chart extends 13 px past the right edge of the screen, because the chart container has a minimum width of 300 px. [BR-023](/docs/requirements/requirements/br-023-historical-statistics-over-time.md) AC10–AC13 give two bases on one page: outcome counts (accepted, rejected, deferred, failed, unavailable, not yet evaluated) come from every production run that has ended, and **Discovered** and the **acceptance rate** come only from runs whose discovery finished. So a page can read `1281 discovered, 394 accepted, acceptance rate 15.4%`, where 394 ÷ 1281 is 30.8%: the rate's accepted count is 197, taken from the same runs as the 1,281. Nothing on the page said so, and the outcome counts can also add up to more than Discovered. This is a copy fix. It needs no new data, though one optional figure improves it (below). Words used: `finished discovery` (BR-023's term; it does not claim that every channel was scanned, because older completed runs are counted on weaker evidence), and `ended` for a production run that is completed, failed or stopped.

*Two persistent notes, visible text and not tooltips:*
- Under the `Acceptance rate` heading, before the chart: `Acceptance rate is accepted ÷ discovered, counting only runs that finished discovery. Videos accepted by other runs are not part of this rate.`
- Under the `Volume & outcome breakdown` heading and above the data table (one note, shown once for each, tied to its chart or table with `aria-describedby`): `Accepted, rejected, deferred, failed and the other outcomes count every production run that has ended. Discovered counts only runs that finished discovery, so outcomes can add up to more than Discovered. Dry runs, replays and backtests are never counted.`

*Data table.* Two headers change, and nothing else: `Discovered` becomes `Discovered (runs that finished discovery)` and `Acceptance rate` becomes `Acceptance rate (runs that finished discovery)`. The outcome headers stay as they are. The stacked label on a narrow screen uses the same header text. A period with no run that finished discovery shows `No data` in both cells, never 0 or 0%, as today.

*Chart text.* The acceptance-rate tooltip reads `Acceptance rate: {rate}% (runs that finished discovery)` or `Acceptance rate: No data (no run finished discovery)`. The outcome tooltip and legend stay as they are.

*Summaries read by screen readers (replacing `{n} periods. {D} discovered, {A} accepted. Average acceptance rate {r}.`):*
- Acceptance chart: `{n} periods. Overall acceptance rate {r}%: {Af} accepted of {D} discovered, counting only runs that finished discovery.` When the exact {Af} is not available: `{n} periods. Overall acceptance rate {r}% of {D} videos discovered in runs that finished discovery.` With no rate: `{n} periods. No acceptance rate: no run finished discovery in this range.`
- Outcome chart: `{n} periods. Across all ended production runs: {A} accepted, {Rj} rejected, {Df} deferred, {F} failed. {D} discovered in runs that finished discovery.` The two summaries never put the all-runs accepted count next to the discovered count in one sentence.

*Optional data, not needed for the copy fix.* The exact {Af} needs the accepted count of the same runs as the rate, per period (BR-023 AC13's numerator). Without it the UI may derive {Af} from the per-period rates only if it is exact; if rounding makes it uncertain, use the second form above. With it, the table may also show a `Accepted (runs that finished discovery)` column beside Discovered, so the rate can be checked on the row; not designed unless asked. The API stays open.

*Accessibility.* Target WCAG 2.2 AA. The notes are persistent text in reading order before their chart or table; the table's accessible description is the second note. Header text stays short enough to wrap at 320 CSS px and 200% zoom without clipping (SC 1.4.10). Meaning is in text, not color (SC 1.4.1). *Check:* a range whose runs include a failed run that did not finish discovery shows both notes, the revised headers and a summary whose numbers match BR-023 (for example 197 of 1,281, 15.4%, with 394 accepted across all runs); a range with no run that finished discovery shows `No data` and the no-rate summary; keyboard and screen-reader pass.

**View: Channel Analysis** (Insights · Channels) — Per-channel figures without judgement; user job: see, for any period, how much each channel sends, how much YuHaul delivered and how much the owner kept, and decide for themselves. *Rewritten 2026-12-11:* the usefulness columns, retention-signal provenance and the advisory region and badges are retired; the full design is “Channel Figures — Insights · Channels and Channel Detail”.
- **Regions:**
  - Directly under the page title, before Yu: the statement that these are YuHaul's own figures, not YouTube's. Figures header: the period control (default all time); the period sentence; the keep line ("kept as of …" or *not measured* with its reason); the trend line and its Delivery rate | Keep rate switch
  - Channel list region: sortable table (cards below 1024 px) with Channel and flow bar, Picked up, Delivered, Kept, Kept of picked up, Kept of delivered, Duplicates, Duplicate share and Trend (sort behavior: [Depot Board redesign §9.6](/docs/design/design-spec/depot-board-redesign.md) as amended by the figures section)
  - Channel detail region (on selection): the same figures for one channel, the trend's two periods with dates and counts, matched routes, discovery and relevance credit, recent videos
- **Components:** Channel row (name with flow bar, the eight figures with counts beside each rate), channel detail (flow bars with text, keep rates and duplicates list, trend table and sentence, route match breakdown — per-route match counts show route name and short UUID suffix, for example `Route Name (a3f5b2c1): 23 matches`, so same-named routes are not merged — duplicate provenance breakdown, recent videos)

**View: Configuration History** — Route and configuration version history; user job: understand what changed, when, and which configuration governed each historical run.
- **Regions:**
  - History list region: chronological list of configuration changes
  - Change detail region (on selection): full effective route configuration at that point in time, linked runs
- **Components:** History entry (timestamp, change summary, configuration version number, linked run count), change detail panel (full route configuration snapshot with each route entry showing route name and short UUID suffix, `Route Name (a3f5b2c1)`; list of runs that executed under this configuration; diff view comparing to previous version)
- **Diff view:** Side-by-side or inline comparison showing what changed between two configuration versions (added/removed/modified routes, conditions, exclusions, actions). Each route in the diff shows name and short UUID suffix; added, removed and modified routes are identified by short UUID, not name, so a rename reads as a name change, not a route replacement (BR-025). Highlight additions in green, removals in red, modifications in amber.
- **Linked runs:** Each configuration version shows which runs executed under it. Clicking a run navigates to Run Detail.

**View: Error Queue and Deferred Work** — Triage processing failures and review deferred items; user job: resolve failures and understand deferred work.
- **Regions:**
  - Tab region: "Errors" tab, "Deferred" tab
  - Error list region: failed items with reasons
  - Error detail region (on selection): full error context
  - Deferred list region: deferred items with next-eligibility indicator, shown one page at a time with the total, paging controls and the reason filter (see “Re-queue Stranded Videos and the Paged Deferred Tab” and the separate capacity amendment)
  - Deferred toolbar: the “Re-queue stranded videos” link styled as a button
  - Deferred detail region (on selection): deferral context and manual retry option
- **Components:** Tab selector, error row (video title, channel, error type, timestamp, retry button, remove button), error detail panel, deferred row (video title, channel, deferral reason, next-eligibility indicator, manual retry button, “Dismiss” button), deferred detail panel
- *(2026-12-11)* Each list that shows titles or channel names has the source label "from YouTube ⓘ" on its heading row, and each video row has **Watch on YouTube ↗**; see “YouTube Attribution — Source Label and Watch on YouTube”.

**View: Backtest** — Compare proposed routing against historical observations, or replay/reprocess historical videos; user job: evaluate a configuration change before committing, or re-evaluate history with different settings.
**Status qualification:** Comparison-specific regions/components below (actual-versus-proposed video comparison and comparison-derived new/lost/net cards) are retained future-target design, deferred from first-use launch with US-011/US-012. Requested-run hypothetical results and non-production labeling remain governed by Simulation Inspection above; the view description is not evidence that earlier production comparison is implemented.

- **Regions:**
  - Mode selector region: "Hypothetical Backtest" tab, "Replay/Reprocess" tab
  - Configuration editor region (hypothetical): proposed route changes (draft, not saved)
  - Configuration selector region (replay): select current configuration or a historical version
  - Date range selector region: which historical period to test or replay
  - Results region: comparison view
- **Components:** Mode tab selector, route editor (same as Route Editor but in draft mode for hypothetical mode), configuration version selector (for replay mode), date picker, comparison cards (new catches, lost catches, net change), replay results list (reprocessed outcomes), video comparison list

**View: Settings** — System configuration; user job: configure scheduling, quota limits, account, data management, keeper playlists, the channel trend, and see the terms and privacy agreement.
- **Regions:**
  - Schedule region: cron-like schedule configuration with an explicit Save, the schedule's time zone, the next haul in the schedule zone and this browser's zone, and "Use this browser's time zone" (2026-12-11; see “Settings → Schedule and Its Time Zone”)
  - Discovery region: initial upload lookback (see Initial Upload Lookback — Settings)
  - Quota region: API quota limits, current usage, and quota ledger
  - Account region: usable access, renewal and recovery status; connect/reconnect when appropriate (see Account Access — Automatic Renewal and Safe Recovery)
  - Keeper playlists region (heading "Keeper playlists", formerly "Retention playlists"; 2026-12-11): designate the playlists that hold the videos the owner keeps, see whether each is counted and when it was last checked, and set the daily limit for keeper checks (see “Keeper Playlists — Settings, Delivery Sheet and Quota”). Its picker uses the saved playlist list and its load/refresh line (see “Playlist Pickers — Saved List and Explicit Refresh”, amended 2026-12-10)
  - Channel trend region (2026-12-11): the recent and earlier period lengths of the Insights trend
  - Terms and privacy region (2026-12-11): the agreed policy version and date, and links to the terms of use, privacy policy, YouTube Terms of Service and Google security settings (see “Terms of Use, Privacy Policy and Agreement”)
  - Duplicate detection region: fuzzy matching threshold configuration
  - Data region: historical corpus import, data management, and the last corpus import time (see “Historical Corpus Import and Recency — Settings”)
  - Danger zone region: disconnect account
- **Components:** Schedule form with its own Save button and the browser time zone checkbox, initial upload lookback field with its own Save button, quota display with ledger breakdown, account status card, keeper playlist list and picker with the keeper-check limit, channel trend period inputs, terms and privacy links, threshold slider with numeric display and explanation, import controls, danger action buttons

#### Route Identity — Short UUID Beside Every Route Name

**Status and scope (accepted as a separate amendment, in the repository since 2026-10-25; folded into this specification 2026-12-09):** The user decided that route IDs are stable UUIDs and that display names may be duplicated. The specifier amended [BR-003](/docs/requirements/requirements/br-003-multiple-ordered-route-definition.md) AC10 to permit duplicate names while keeping the non-empty and maximum-length constraints. This resolved the open questions in ADR-011 and ARS-004 about reconciling requirements and design. The view-level changes are written into Route List, Route Editor, Decision Detail, Analytics Dashboard, Channel Analysis, Configuration History, SC-002, SC-003 and the accessibility requirements above; this section keeps the direction, rationale and checks in one place.

**Problem it solved:** The earlier design required unique route names (Route Editor validation) and labeled routes by name only. Under the user's direction and amended BR-003, two routes may share a display name. Name-uniqueness validation conflicted with that permission; name-only labels could not identify routes when duplicates exist; and historical decision evidence and configuration snapshots that show only a name are insufficient when same-named routes are present.

**Direction:** Route identity is the stable UUID. Display names are labels. The UI shows a short UUID suffix (first 8 hex characters of the canonical UUIDv4) alongside every route name in contexts where route identity matters, so users can distinguish same-named routes and trace historical references unambiguously. The suffix appears in the Route list, the Route Editor title, the delete confirmation, Decision Detail route decisions and evidence trail, Configuration History snapshots and diffs, Analytics legends and the channel route-match breakdown. The full UUID is available in the Route Editor's metadata region for copy and reference. Route URLs use the full UUID (`/routes/:id`).

**Why always shown, not only on collision (see DD-14):**
- Consistency prevents re-flow when a second route with the same name appears.
- Historical references (decisions, config snapshots) always need disambiguation, since the design cannot know whether a same-named route exists at the time of inspection.
- Users learn to identify routes by the short UUID, which is stable across rename and deletion.
- In the Route list the suffix is muted, to avoid visual noise while remaining legible.

**Conformance:** BR-003 AC10 as amended (display names may be repeated; non-empty and maximum-length constraints remain); BR-003 AC12/AC13 (stable identifiers distinguish routes; historical run data identifies routes unambiguously by stable identity); ADR-011 (route IDs are stable UUIDs independent of display name); ARS-004 (public route APIs use UUID strings; UI state keys routes by UUID; distinct rows, controls and analytics series must not merge because their labels match).

**Verification (checks for the assembled experience):**
1. **Route list with duplicate names:** Create two routes with the same display name. Confirm both appear in the Route list with distinct short UUID suffixes. Confirm each can be opened, edited, reordered, and deleted independently by UUID.
2. **Decision detail with duplicate names:** Execute a run where two same-named routes are in the evaluation sequence. Confirm the Decision Detail evidence trail shows each route with its short UUID suffix, and the evidence is unambiguous.
3. **Configuration history with renamed route:** Create a route, capture a config snapshot, rename the route, capture another snapshot. Confirm the configuration history diff shows the route identified by short UUID in both snapshots, and the rename is visible as a name change, not a route replacement.
4. **Delete confirmation with duplicate names:** Create two routes with the same name. Delete one. Confirm the delete confirmation dialog shows the short UUID suffix, and the correct route (identified by UUID) is deleted.
5. **Analytics with duplicate names:** Create two routes with the same name. Execute runs. Confirm the analytics route match chart shows two distinct series, each labeled with route name and short UUID suffix, and the series are not merged.

#### List Fetch Errors — Loading, Failure and Retry

**Status and scope (accepted as a separate amendment, in the repository since 2026-10-25; folded into this specification 2026-12-09):** Route List and Run List had empty states ("No routes yet…", "No runs yet…") but no behavior for a failed fetch. The architecture contract returns `[]` for a successful empty list and a 500 JSON error for a failure, so without this design the UI could not tell "the system has no routes" from "the system is unreachable", and the user could not recover. This section extends the Route Editor's existing load-error pattern (“Route Editor — Loading state on edit”: "Failed to load route" with "Retry") to every list view that fetches data. It serves the experience requirement that the user can trust the system is operating correctly without second-guessing it.

**Pattern:**
1. **Loading state:** Show skeleton or "Loading…" text.
2. **Success state:** Show populated list or empty state as appropriate.
3. **Error state:** Show error message with retry action.

State transitions: initial load → loading → success (empty or populated) OR fetch-error; fetch-error → retry-in-progress → success OR fetch-error. The user can click Retry multiple times; each attempt re-enters retry-in-progress.

**Route List:**
- Error region (conditional): visible when the route list fetch fails. Contains error message and retry button.
- Message: "Failed to load routes. Check your connection and try again."
- Button: "Retry" — re-attempts the `GET /api/routes` request.
- Visual treatment: error icon (alert triangle) + message in `color.status.failed` + secondary-styled Retry button.
- Accessibility: `role="alert"` and `aria-live="assertive"` so screen readers announce the error.
- fetch-error state: replaces loading state when the fetch fails. Shows error region. Toolbar ("New Route" button) remains visible but non-functional (disabled) until retry succeeds. List region is hidden.
- retry-in-progress state: when Retry is clicked, button shows spinner and label changes to "Retrying…", button disabled. On success, transition to success state. On failure, remain in fetch-error state, re-enable Retry button, show toast "Retry failed. Please try again."
- Focus: on entering fetch-error state, focus moves to the Retry button. On successful retry, focus moves to the first route row (or "New Route" button if empty), as in Focus Behavior.

**Run List:**
- Error region (conditional): visible when the run list fetch fails.
- Message: "Failed to load runs. Check your connection and try again."
- Button: "Retry" — re-attempts the `GET /api/runs` request.
- Visual treatment and accessibility: same as Route List (`role="alert"` and `aria-live="assertive"`).
- fetch-error state: replaces loading state when the fetch fails. Filter region remains visible but filter controls are disabled until retry succeeds. List region is hidden.
- retry-in-progress state and transitions: same as Route List.
- Focus: on entering fetch-error state, focus moves to the Retry button. On successful retry, focus moves to the first run row, as in Focus Behavior.

**Other views that fetch lists:**
- **Errors view** (listErrors): error region with retry when fetch fails. Message: "Failed to load queue. Check your connection and try again." The tab controls stay visible but disabled until a retry succeeds; tab counts are hidden while the fetch has failed.
- **Deferred queue** (listDeferred): fetched with the Errors view, so it shares that view's single error region and retry.
- **Analytics channels list** (listChannels): error region with retry when fetch fails. Message: "Failed to load channels. Check your connection and try again."
- **Configuration history list** (listConfigVersions): error region with retry when fetch fails. Message: "Failed to load configuration history. Check your connection and try again."
- **Overview** (getOverview): error region with retry when fetch fails. Message: "Failed to load overview. Check your connection and try again." The Run Now / Dry Run toolbar stays visible but disabled until a retry succeeds.
- **Backtest route loading** (listRoutes): error region with retry when fetch fails. Message: "Failed to load routes. Check your connection and try again." While routes are loading or have failed, the scenario diff region stays hidden so it never claims the proposal matches an unknown current configuration. The configuration version selector (listConfigVersions) gets its own error region with the message "Failed to load configuration versions. Check your connection and try again."

For every one of these views the error region uses the same structure as Route List and Run List: `role="alert"`, `aria-live="assertive"`, focus moves to the Retry button on entering the fetch-error state, the button shows "Retrying…" while a retry is in flight, a failed retry shows the toast "Retry failed. Please try again." and re-enables Retry, and the empty state appears only when the fetch succeeded and returned an empty list. Later sections that define their own read-failure copy (for example the Deferred tab's paged list, channel scan errors and the Videos page) keep that copy.

**Implementation status:** Route List, Run List, and every view listed under “Other views that fetch lists” implement this state machine (loading → success or fetch-error → retry), verified by the view tests under `web/src/views/`. When the amendment was written, `RoutesView.tsx` and `RunsView.tsx` used `.then()` only, with no `.catch()`, so a failed request left "Loading routes…" or "Loading runs…" on screen indefinitely; the specification was then silent, so this was a design gap, not implementation drift.

**Validation criteria:**
1. Route List and Run List distinguish three states: loading, success (empty or populated), and fetch-error.
2. On fetch failure, the error region is visible with the specified message and a functional Retry button.
3. Retry re-attempts the fetch. On success, the view transitions to the success state. On failure, the error region remains visible and the Retry button is re-enabled.
4. The error region uses `role="alert"` and `aria-live="assertive"` for screen reader announcement.
5. Focus moves to the Retry button on entering the fetch-error state.
6. The empty state ("No routes yet…", "No runs yet…") appears ONLY when the fetch succeeds and returns an empty array, never when the fetch fails.

Design decisions DD-15 and DD-16 record why the error is inline and why Retry sits in the error region.

#### Playlist Pickers — Saved List and Explicit Refresh

**Status and scope (accepted design, 2026-12-10; implemented in PR #17, released in `v1.5.2` (`e8b84be`); the eight browser checks below are the reviewer's).** Owner direction of 2026-12-10: viewing a page must never spend YouTube quota, and this fix ships as its own change after the Depot Board redesign. [ADR-039](/docs/architecture/decisions/adr-039-saved-playlist-list-with-explicit-refresh.md) and [ARS-001](/docs/architecture/spec/ars-001-route-and-playlist-api-contracts.md#get-apiplaylists) realize it: YuHaul keeps a saved copy of the connected account's playlist list for at most 30 days; `GET /api/playlists` reads that copy for free and answers `loaded`, `not_loaded` or `not_connected` with `fetched_at`; only `POST /api/playlists/refresh` asks YouTube, and only when the person presses a load or refresh button. This section answers the ADR's designer questions D1–D5 for the three pickers: the delivery sheet's "Deliver to" (the Route Editor), the same editor inside Backtest's "Proposed configuration", and Settings → Keeper playlists (called "Retention playlists" until 2026-12-11, when “Keeper Playlists — Settings, Delivery Sheet and Quota” renamed it and added option groups that keep keeper and delivery playlists apart). It replaces the playlist selector's loading, empty and error bullets in “Route Editor — Action configuration UI” and the playlist selector entry in Accessibility Requirements. Route validation, saving and keeper-playlist add/remove are unchanged here; the keeper rules are in the keeper section. Copy below is shown after the Depot Board §4 substitutions; none of its words are affected by them.

**Walkthrough.** The day this change is deployed, Mats opens route 01's delivery sheet. Under "Deliver to" a short line says *"Your playlist list isn't loaded yet. YuHaul keeps a saved copy for 30 days, so opening pages uses no YouTube quota."* next to the button **Load playlists from YouTube**. The route's Playlist picker still shows its saved choice as "Playlist PLa1b2…", and he could change a condition and save the sheet without loading anything. He presses the button. It reads "Loading…" for a moment; then the line reads *"Playlists from YouTube as of today at 08:40."* with the button **Refresh from YouTube**, the picker shows "New Discoveries", and a screen reader hears "Loaded 42 playlists from YouTube." He opens Settings → Keeper playlists and the Backtest editor: both show the same 42 playlists at once, and YouTube is not asked. In the afternoon the quota is used up. He creates "Winter Jazz" on YouTube and presses Refresh from YouTube. The line says *"YouTube quota is used up for today, so the list wasn't refreshed. Try again after 09:00. The list from today at 08:40 still works."* Every one of the 42 playlists is still selectable. The next morning he refreshes and Winter Jazz appears. If YouTube had been unreachable instead, the line would say so and offer "View account status"; the saved list would still work.

**The person and what matters.** The owner, editing routes or keeper playlists now and then, usually on a desktop, sometimes on a phone. They care about quota and must never be surprised by a spend. Success: they can choose any playlist in the saved list at any quota level; they know how old the list is; they are never told a playlist is gone when YuHaul simply hasn't looked; and every YouTube request comes from a button they pressed.

##### Where the load and refresh button lives (D1)

- **One playlist list line per editing surface, not one per action row.** The line holds a short status sentence, an outcome message after a load or refresh, and one button or link.
  - **Delivery sheet** (`/routes/new`, `/routes/:id`): directly under the "Deliver to" panel title, above the first action row. The per-row "Loading playlists", "No playlists found" and error lines are removed; the row keeps only its own validation error.
  - **Backtest, Hypothetical, "Edit config":** once, inside the "Proposed configuration" card, after its explanatory paragraph and the input-method tabs and before the first route. The route editors below it show no line of their own. Not shown in "Upload config file" mode, which has no picker.
  - **Settings → Keeper playlists:** after the list of current keeper playlists and before the "Add a keeper playlist" label, only while the account is connected. When it is not, the sentence "Connect your YouTube account to choose keeper playlists." stays as the only content below the list, because the Account section sits directly above.
- **All pickers on a page share one list.** A load or refresh from the line updates every picker on that page (every action row, every Backtest route) at once. Each page reads the saved list when it opens; that read is free.
- **Button wording.** "Load playlists from YouTube" when no list is saved; "Refresh from YouTube" when one is. The visible text is the accessible name. Naming YouTube tells the person this is the step that asks YouTube, which is what spends quota. The cost itself is stated once, in the not-loaded sentence; there is no tooltip.

##### States of the list line and the picker

The picker is always present and keeps its visible label "Playlist" (delivery sheet and Backtest) or "Add a keeper playlist" (Settings), so the layout and the label association never change. "Saved target" means the playlist ID already stored on an action row; its option label follows D3 below.

| List state | Line text | Button or link | Picker options | Picker enabled? |
|---|---|---|---|---|
| **Reading** (the free read is in flight) | "Loading playlists…" | none | placeholder "Loading playlists…", plus the saved target | No (the read is local and brief) |
| **Read failed** (`500`, no response, or a malformed body; ARS-001 says a malformed body is a failure, never an empty list) | ⚠ "Couldn't load your saved playlist list." | **Try again**: repeats the free read only, never asks YouTube. While it runs: "Trying again…", `aria-disabled` | placeholder "Playlists unavailable", plus the saved target | Only if there is a saved target to keep |
| **Not connected** (`not_connected`) | "YouTube isn't connected, so there are no playlists to choose from." | Link **Connect YouTube account** to `/settings#youtube-account` (focus moves to the Account section, as in the Depot Board §7). Not shown in Settings (see above) | placeholder "No playlists", plus the saved target | Only if there is a saved target |
| **Not loaded** (`not_loaded`) | "Your playlist list isn't loaded yet. YuHaul keeps a saved copy for 30 days, so opening pages uses no YouTube quota." | **Load playlists from YouTube** | placeholder "No playlists loaded", plus the saved target | Only if there is a saved target |
| **Loaded, one or more** (`loaded`) | "Playlists from YouTube as of {when}." | **Refresh from YouTube** | placeholder "Select a playlist", the playlists in saved order, plus a saved target that is not in the list | Yes |
| **Loaded, none** (`loaded`, empty array; D5) | "Your YouTube account had no playlists as of {when}. Create one on YouTube, then refresh this list." | Link **Create a playlist on YouTube** (existing YouTube link, opens a new tab, says so) and **Refresh from YouTube** | placeholder "No playlists", plus the saved target | Only if there is a saved target |
| **Loaded, all already chosen** (Settings only: every listed playlist is already a keeper or a route's delivery playlist) | "Playlists from YouTube as of {when}." | **Refresh from YouTube** | placeholder "Every listed playlist is already a keeper or a route's delivery playlist" | No |
| **Loading or refreshing** (the refresh request is in flight) | Unchanged | The same button reads "Loading…" (first load) or "Refreshing…", shows the existing spinner, stays focusable and is `aria-disabled="true"`; a second press does nothing | Unchanged: the current list stays selectable | As before the press |

- Every "plus the saved target" is per action row: a row with no saved target has only the placeholder.
- A load or refresh never changes any row's selection, saved or unsaved. If the selected ID is in the new list it shows that name; if not, it keeps its D3 label.
- Disconnect in Settings re-reads the list (free), so the section and every picker show "Not connected". Returning from Connect reads the list again and shows "Not loaded".
- **Nothing else asks YouTube.** Opening a page, returning to the browser tab (for example after creating a playlist on YouTube), a timer, "Try again" on a failed read, and a failed refresh never send a refresh. Only the two buttons do.

##### How old the list is (D2)

- Show the absolute time of the saved copy, from `fetched_at`, in the device's time zone and locale: "today at 08:40", "yesterday at 21:15", or "3 Dec at 08:40" (the year is added only if it differs from the current year). Mark it up as a `time` element with the `fetched_at` value in `datetime`.
- No relative age ("3 days ago"), no colour or warning for an old list, and no countdown to the 30-day expiry. An old list is not a problem in itself: the time tells the person what the list can and cannot know, D3 explains a missing playlist, and expiry costs one press. When the copy expires, the line simply shows "Not loaded" with its 30-day sentence.

##### A saved playlist that isn't in the list (D3)

| List state | Option label for the saved target | Extra text under the picker |
|---|---|---|
| Loaded, and the ID is in the list | The playlist's name | none |
| Loaded, and the ID is not in the list | "Playlist {id} (not in the list)" | "This playlist isn't in the list from {when}. If you created it on YouTube after that, refresh the list. If it no longer exists on YouTube, choose another playlist." |
| Reading, read failed, not loaded, not connected, loaded with none | "Playlist {id}" | none |

- "Unavailable" is never used: neither a missing list nor an old list proves that a playlist is gone. "Playlist {id}" is the same fallback the playlist-capacity design uses when a name is missing.
- Saving keeps the saved target unless the person picks another option. Validation is unchanged ("Select a playlist" only when nothing is selected).
- Keeper playlists already chosen in Settings show their name from the saved list, or "Playlist {id}" (2026-12-11, replacing the rule that they keep showing a stored name, which BR-046 AC8 does not allow beyond 30 days); see the keeper section.

##### Load and refresh outcomes (D4)

The outcome message appears under the line text, replaces any earlier outcome message, and stays until the next load or refresh or until the person leaves the page. Each message starts with a symbol and is real text in a status colour token, so colour is never the only signal. "{loaded|refreshed}" is "loaded" for the "Load playlists from YouTube" button and "refreshed" for "Refresh from YouTube". "The list from {when} still works." is added only when a list was loaded before the press.

| Response (ARS-001) | Message | Line afterwards |
|---|---|---|
| `200` | ✓ "Loaded {n} playlist(s) from YouTube." (`ok-text`) | Loaded state with the new `fetched_at`; or "Loaded, none" when `n` is 0 |
| `429 quota_exhausted` | ◷ "YouTube quota is used up for today, so the list wasn't {loaded\|refreshed}. Try again after {reset time}." + "The list from {when} still works." (`warn-text`). `{reset time}` is the local clock time of `quota.reset_at` from `GET /api/overview`, the same source as Yu's out-of-fuel sentence. If it is unknown: "Try again after the quota resets." | Unchanged |
| `409 not_connected` | ⚠ "YouTube isn't connected, so the list can't be loaded." (`bad-text`) | Not connected (the server has dropped the saved copy) |
| `502` | ⚠ "Couldn't get the list from YouTube. Try again later." + "The list from {when} still works." + link **View account status** to `/settings#youtube-account` (`bad-text`) | Unchanged |
| `500` | ⚠ "YuHaul couldn't save the new list. Try again later; the server log has details." + "The list from {when} still works." (`bad-text`) | Unchanged |
| No response, or a response the client does not recognise | ⚠ "Couldn't confirm whether the list was refreshed. Showing the saved list as YuHaul has it now." (`bad-text`). The client then performs one free read and shows its result | Whatever the read returns; if that read fails, "Read failed" |

- Quota used up is an operational state, not an error: it uses the warning style, not the error style.
- "View account status" names a place to check, not a cause: the `502` does not say whether the account, the network or YouTube failed, and the message must not claim one. It uses the link name already used by the Errors presentation. In Settings it moves focus to the Account section on the same page.
- No message says that no quota was used. Some refused or failed refreshes are charged (ARS-001), and the Quota view shows the real usage.
- **Yu says nothing new.** No new mood or bubble: the outcome stays next to the button that has focus, and Yu's bubbles are not live regions. Yu's existing out-of-fuel and needs-you sentences already cover quota and account state on every page.

##### First use, the empty account and the "press once" cost (D5)

- **After connecting:** Settings returns to the Account section; the Keeper playlists section, further down the same page, shows the not-loaded line with its button. Every delivery sheet shows the same. One press anywhere fills every picker for 30 days.
- **After this change is deployed, after reconnecting (even the same Google account) and after 30 days:** every picker shows "Not loaded" and existing routes show their saved target as "Playlist {id}". Editing and saving the rest of a sheet works without loading. A new route's action still needs a playlist, so a new route can be saved only after a successful load; at zero quota that means after the reset. The not-loaded sentence does not name the reason, because the free read cannot tell these cases apart.
- **An account with no playlists:** the "Loaded, none" line gives both next steps in order: create one on YouTube (new tab), then refresh here. Coming back to the tab does not refresh automatically; the Refresh from YouTube button is right there.
- **Connect does not load the list automatically** (ADR-039 option E is not adopted). It would spend quota the person did not ask for, against the owner's rule, and a refusal at connect time would still need this path. Revisit only if the owner finds the one press a real burden.

##### Focus, keyboard, announcements and phone

- **Reading order and tab order:** line text, outcome message, then its button or links, then the action rows (delivery sheet), the route editors (Backtest) or the "Add a keeper playlist" picker and Add (Settings).
- **Focus:** the button keeps focus through the whole load or refresh, including the free read that follows an unconfirmed refresh (the line, button and status region stay in place during that read; "Read failed" appears only if it fails). *Added 2026-12-10 (General's decision after review):* after a `409`, the button is replaced by the **Connect YouTube account** link, and focus moves to that link. In Settings, which shows no link, focus is not moved. It is never set to `disabled` while busy, because that would drop focus; it uses `aria-disabled="true"` and ignores activation. The first-load button becomes the refresh button as the same element, so focus stays on it. Nothing moves focus automatically except following a link.
- **Announcements:** the outcome message is in a polite live region (`role="status"`). Starting a load or refresh announces "Loading playlists from YouTube…" there. The "Read failed" line keeps the existing load-error pattern (`role="alert"`). Line text changes that come with an outcome message are not announced separately.
- **Descriptions:** the load or refresh button is described by the line text (`aria-describedby`), so "Refresh from YouTube" is heard with "Playlists from YouTube as of today at 08:40". Each picker is described by its D3 text when shown, and by its validation error when shown.
- **External link:** "Create a playlist on YouTube" carries a visible new-tab icon (hidden from assistive technology) and the visually hidden text "(opens in a new tab)".
- **Target size and phone:** the button and links are at least 24 × 24 CSS px; below 1024 px the load and refresh buttons are at least 44 px tall. Below 480 px the button wraps beneath the sentence, left-aligned. The time is never truncated. Usable at 320 px with no horizontal scroll and at 200 % text size.
- **Motion:** the spinner in a busy button is progress, not decoration; under Still or reduced motion it does not rotate, and the button text ("Loading…", "Refreshing…") carries the meaning.
- **Visual:** the line text uses `ink-muted` on the panel; the button is the shared secondary button (small when a list is loaded, regular in "Not loaded", where it is the next step). It is never the orange primary button: "Save sheet" stays the sheet's primary action.

##### Checks for the implemented experience

These extend ADR-039's W1–W5, which the coder owns; the reviewer checks them in the browser.

1. On the delivery sheet, the Backtest editor and Settings, with a saved list, not loaded and not connected: no request to `POST /api/playlists/refresh` is sent on opening the page, returning to the tab or pressing "Try again" after a failed read.
2. Not loaded with a saved target: the row shows "Playlist {id}" with no "unavailable" or "not in the list"; changing a condition and saving keeps the target.
3. Loaded without the saved target: "Playlist {id} (not in the list)" and the D3 sentence with the time.
4. Pressing Load once on a sheet with two action rows, and once in Backtest with three routes, fills every picker; focus stays on the button, which now reads "Refresh from YouTube".
5. A `429` with a list keeps every playlist selectable and shows the quota message with the reset time; with no `reset_at`, "Try again after the quota resets."
6. `409`, `502`, `500` and a dropped connection each show their message; after the dropped connection the client makes one free read and nothing else.
7. Keyboard only, then a screen reader: the start and the outcome are announced once each; double activation sends one request.
8. At 320 px and 200 % text the line wraps with no horizontal scroll; under reduced motion the busy spinner does not rotate.

#### Incomplete channel scans — Run Detail and Errors

**Scope and authority (2026-11-18):** This design amendment follows the dispatcher's relayed user decision for Run 52, [BR-002](/docs/requirements/requirements/br-002-subscription-discovery-without-live-monitoring.md) and [OC-001](/docs/requirements/obligation-contracts/oc-001-youtube-api-quota-and-failure-semantics.md). It concerns production uploads-source scans, not playlist additions or capacity. Design only; it does not claim implementation or historical reconstruction. The specifier and architect own the corresponding behavioral and technical contracts.

**Person and outcome:** An administrator checking a run needs to know whether discovery covered the channels it tried, without losing sight of the real videos and actions found elsewhere. Success is seeing a partial scan as partial, a failed scan as failed, and a permanent source problem as an inspectable source problem rather than a failed video. This extends the existing run-inspection and error-triage stories; separate story files would duplicate them.

**Walkthrough and scenarios:** If channels A and C scan successfully but B's uploads source becomes unavailable after a successful page, the administrator opens the run and sees `Some channels could not be scanned. Results are incomplete.` The run's actual recorded status and A and C's video and action evidence remain visible. Eligible videos saved from B's successful page can also be routed in this mixed run; their individual recorded outcomes remain visible, but do not mean that B's scan completed. In Errors, the administrator finds B's read-only source entry; it explains that B will be checked on the next eligible fresh poll if still eligible, not that it was unsubscribed or that the problem is fixed. If every attempted source fails locally, including after a successful page, the run instead reads `Run failed. No channels were scanned successfully.` Actual observations are saved for later, not routed by that failed run. If a channel scanned successfully and found no new videos, that is a completed scan, not a failure.

**Run Detail:** Place the acquisition explanation with the existing saved status and progress, before video results. The lifecycle status and source-scan coverage are separate facts. When evidence establishes a mixed result, use the partial-scan sentence above, or the run-wide variants under “Channel scan history and coverage block” when a run-wide cause applies, regardless of whether the run later completes, fails for another reason, or is interrupted; show the actual lifecycle and any separately supported safe reason as well. Show recorded video outcomes separately from coverage: an outcome for a video from an incomplete source is not evidence of complete source coverage. If no channel was scanned successfully, do not present saved observations as routed by the failed run or invent outcomes for them. Do not infer coverage from video counts or report all channels scanned because some succeeded. Show any supported counts only with clear labels distinguishing successfully scanned from failed or unexamined channels; do not manufacture a total.

When every *attempted* source failed locally and the scan settled without a separate global failure, show the recorded `Failed` status with `No channels were scanned successfully.` Do not apply that sentence to zero attempted sources, to a run-wide quota, authorization, accounting or other global failure, or to an interrupted scan unless the relevant fact is actually established. An interrupted run remains interrupted; a global failure retains its own safe explanation. A successfully completed scan with no new videos says `No new videos were found in the channels scanned.` only when the recorded coverage supports it; with partial coverage use `No new videos were found in the channels scanned. Some channels could not be scanned.` Do not infer zero from absent or unknown evidence.

**Recovered source no longer eligible (dispatcher-relayed product decision `f190b26f-3e88-49b0-a1c2-5d62992c2479`):** For the narrow case where a recovered run saved a page, its only source is now proved no longer eligible, no source completed coverage, and no other failure applies, show the recorded `Completed` status with `Channel scan incomplete: the channel is no longer eligible. Videos already found were saved for a later run; this run did not route them.` This describes the settled run, not a successful scan or a promise of when later work will finish. Do not create a channel scan error for ineligibility or offer source Retry, Dismiss or suppression. If a source name is safely available it may accompany the explanation; otherwise do not guess. This case is not the all-local-failures case and is not a successful empty scan. Show the explanation only when the relevant facts are established; an unavailable read or missing evidence cannot establish it.

**Recovery scenario and checks:** An administrator returns after a restart to a run with a saved page and its sole source now proved ineligible. Run Detail says `Completed` and explains incomplete coverage and saved work; it does not show the saved videos as routed by this run. Errors contains no source error for the ineligibility. In a later eligible receiving run, inspect the saved work under its actual recorded outcome; do not rewrite the originating run's history. Compare a known local scan failure, which retains its own source error and applicable failed status, with a successful empty scan, which reports a completed scan without new videos. Check the recovered explanation after another restart and distinguish it from missing evidence, global failure and interruption. These are intended assembled-path checks, not observations of the implementation.

For a run with no recorded source failure, show no channel coverage block and no coverage claim (2026-11-20, after [ARS-010](/docs/architecture/spec/ars-010-durable-source-failure-record.md) §4.4: the record cannot tell a run with no failed channel from an older run with no scan evidence). Do not say there were no failures or that all channels were scanned, guess a source, or imply Run 52 was repaired. `Channel scan details are unavailable for this run.` is kept for a later contract that can establish absent evidence. A failed read uses the existing read-failure and retry behavior, not an empty or unavailable-evidence state; any last known information is labeled stale. Read retry refreshes inspection only.

**Errors:** Include a clearly identified `Channel scan error` entry for each durably recorded permanent source failure, separate in meaning from video/action entries. Show the source's authorized safe channel name where available, its safe channel identity when permitted to disambiguate, the associated run and recorded time when available, and `Uploads could not be scanned.` Also show the durable, vetted category-specific reason in plain language. For evidence specifically identifying the uploads playlist as not found, show `YouTube reported that the uploads playlist was not found.` This reports what YouTube said; it does not assert why, that the channel was deleted, or that the problem remains current. Use other specific reason sentences only when supported by vetted evidence; the architect owns the evidence and its permitted meanings, not this example. If the reason is absent, unrecognized or unavailable, show `The specific reason is unavailable.` rather than guessing or exposing raw text. This fallback does not satisfy the obligation to capture and retain a known permanent reason for new failures. If a name is unavailable, identify the channel by its authorized safe identity; if identity itself is unavailable, say `Channel details unavailable.` Do not guess or use a destination playlist, invented video, raw provider response, technical token, URL, credential or unvetted error text. Offer a link named `View run {id}` when that run is available.

The source entry is **read-only historical evidence**: it has no Retry, Dismiss, Remove or source-suppression control. Explain it once for the section and once on each entry, with the wording under “Channel scan history and coverage block” below (2026-11-20, replacing the earlier single per-entry sentence, which read as a current promise on old entries). Do not promise a time, a successful future scan, or removal of this history after later success. Existing video/action error actions and their semantics remain unchanged. Loading, empty, failed-read and stale states distinguish an empty result from an unavailable read, following the existing Errors view. Navigation back to the run preserves the run identity; returning to Errors keeps the user's context where supported.

**Accessibility and verification:** Target WCAG 2.2 AA. Status and coverage are text, not color alone (SC 1.4.1); source labels and their run association are available in meaningful reading order (SC 1.3.1). The run link is keyboard operable and has visible, unobscured focus (SC 2.1.1, 2.4.7, 2.4.11); navigating to the run focuses its heading. Announce a changed status or read error politely without moving focus (SC 4.1.3). At 320 CSS px and 200% zoom, source identity, explanation and link remain readable without clipping (SC 1.4.4, 1.4.10). Verify these with keyboard, screen reader and viewport checks; no accessibility conformance is claimed here.

**Permanent-reason checks:** Record a supported permanent uploads-source failure, restart the application, and inspect Errors: the same run and authorized source are identifiable and the specific vetted reason is readable. Check missing or unsupported reason evidence uses the unavailable sentence and never leaks a raw payload or technical token. Check multiple source failures remain individually distinguishable and that a later successful fresh poll does not rewrite the historical reason. Confirm there is no Retry, Dismiss, Remove or source-suppression control and that ordinary next-eligible fresh polling remains unchanged. These are checks for the assembled experience, not tests performed here.

**Dependencies and limits:** The experience needs durable, authorized per-run source-failure evidence, including a vetted permanent reason available after restart, scan-coverage facts that distinguish empty, mixed, all-attempted-failed, the narrowly settled no-longer-eligible case and unavailable, and the recorded run lifecycle. The recovered-source explanation additionally needs evidence of the ineligibility, incomplete coverage and saved-work handoff; it must not infer them from `Completed` alone. It also needs a safe permitted source identity and an Errors read that can present source evidence without video-only controls. The proposed [source isolation architecture](/docs/architecture/design/ard-006-isolate-uploads-source-failures.md) identifies that existing error entries are tied to real videos and that the existing single run diagnostic cannot express multiple source failures; this is a capability gap, not something a mock fixes. Architecture and the specifier own its realization and reconciliation, including the dispatcher-relayed approved partial-page behavior (answer `ef036798-666f-44b1-99ec-a2df45d8f5d6`) and the recovered-source decision above. Global-failure semantics remain with their respective owners. No live inspection, browser test, implementation or backfill is asserted.

**Channel scan history and coverage block (2026-11-20, confirming and adjusting the above against [ARS-010](/docs/architecture/spec/ars-010-durable-source-failure-record.md)).** **Status:** the Errors section and the Run Detail list with the partial and all-failed sentences are implemented in `1a0bf19` (local candidate). Evidence: review record `833a06fb` ("with fixes"), not rerun by the architect. The run-wide-cause variants below depend on ARS-010 §4.5's `discovery_scan` and are implemented in `f88ada9`; evidence coder-run on `f88ada9`: `go test -race` on store, state, discovery, pipeline, server, stats and diag, `go test ./...`, and the web suite (865 tests) all pass; browser, screen-reader and 320 px checks not run. No browser, screen-reader or 320 px check has been run. The API stays open. The Errors section and the Run Detail block are read-only and separate from the video error list: no Retry, Dismiss, Remove or suppress control, no change to the Errors tab count (it counts video entries only), and no source row in any video count or filter.

*What an entry is.* One row records one failed scan of one channel in one run. A channel that stays broken adds one row per run. Rows are never removed or rewritten when the channel later recovers. So the section is a **history of failed scans, not a list of broken channels**, and must never read as current status.

*Errors → Channel scan errors.* A separate H2 `Channel scan errors` after the video errors, with its own loading, empty, failed-read and stale states. It opens with one persistent sentence: `A history of channel scans that failed, newest first. Each eligible fresh poll checks these channels again. An entry does not show whether a channel scans successfully now.` Each entry is a list item with a text label `Channel scan error` (text, with the failed style, never color alone) and, in this order:
1. The channel: its name when supplied, otherwise its channel ID, otherwise `Channel details unavailable.` The name is the channel's current name in YuHaul, not a snapshot from that run, so the ID always follows on its own line, `Channel ID: {id}`, when it is valid and is not already the first line.
2. `Failed in run {id} on {date and time}`, with the link `View run {id}`. The time is absolute, in the person's usual format, so an older entry shows its age.
3. `Uploads could not be scanned.` and the reason sentence: for evidence of a missing uploads playlist, `YouTube reported that the uploads playlist was not found.`; for no reason, an unknown reason or any other, `The specific reason is unavailable.` No status number, playlist ID, URL or raw text is shown.
4. `This entry records what happened in run {id}. It does not show whether this channel scans successfully now.`
Only the entry's `View run {id}` link is interactive. Order is newest first. The list is read in pages by cursor: it shows the loaded entries and, while older ones exist, the button `Show older entries`. It shows no total, no page number and no count, because the API gives none. After loading, focus moves to the first newly added entry, and a polite status says `{n} older entries loaded.` Loading is `Loading channel scan errors…`. A failed read says `Could not load channel scan errors. Nothing was changed.` with the button `Reload channel scan errors`; the name avoids `Retry`, which would read as retrying a channel. An empty result says `No channel scan errors are recorded. Runs from before YuHaul kept these records show none.`; it never says channels are healthy.

*Errors page empty states (2026-11-20, review 833a06fb).* The Errors tab has two sections, each with its own H2 heading and its own loading, empty, failed-read and stale states: `Video errors` (video and action entries) and `Channel scan errors`. An empty message describes only its own section and never claims overall health, because an empty video list can sit above channel history. The old message `No errors. All processing is running smoothly.` is withdrawn. Do not use `running smoothly`, `no problems`, `all clear` or a checkmark for emptiness anywhere on this tab.
- *Video errors empty:* `No video errors in the queue.` It says what the list holds, not how processing is going. No icon.
- *Both sections empty, both reads succeeded:* each section shows its own message, `No video errors in the queue.` and `No channel scan errors are recorded. Runs from before YuHaul kept these records show none.` There is no combined summary line and no overall health statement.
- *Only one section empty:* the empty section shows its own message in place, and the other shows its entries. Neither message refers to the other section.
- *A read that is loading or has failed* is shown as such in its own section, with that section's failed-read text, never as empty. A failed or loading read in one section does not change what the other section says.
- The `Errors (n)` tab count counts video entries only, so `Errors (0)` can appear above channel scan entries. The two H2 headings and the section opening sentence make clear which list is which.
- Accessibility: each section is a region named by its H2; empty messages are persistent text, not alerts, and do not move focus; a changed section state is announced politely once (SC 1.3.1, 4.1.3). Check: an empty video queue with channel entries shows `No video errors in the queue.` above the channel entries and no health wording; both empty; only the channel section empty; a failed channel read beside an empty video list.
- Code: the shipped empty state at `web/src/views/ErrorsView.tsx` line 188, and the missing `Video errors` heading, change to match.

*Making older entries not look current.* The default above (absolute time, “history” wording, the per-entry sentence) is the whole presentation when the API supplies nothing more. Two optional facts improve it; each has its own fixed copy and is shown only when the API states it:
- *Later failure.* This can be derived now from the same table. When a later run recorded another failure for the same channel: `A later run also failed to scan this channel.` When none did: `Latest recorded failure for this channel.` Neither sentence says the channel is still failing or has recovered.
- *Scanned successfully since.* This cannot be derived from ARS-010: it stores failures only, and the local channel record's last-discovery time tracks videos found, not scans (a clean scan with no new videos does not update it), so it must not be used. When a later contract records successful scans, show `Scanned successfully later, in run {id} on {date and time}.` for a stated success, and `No successful scan is recorded after this failure.` only when the API says its evidence is complete for that period. A missing or unreadable fact shows nothing, never either sentence.

*Run Detail → channel coverage block.* It reads its own request, separate from the run read, so a slow or failed read never blocks the page, and sits with the saved status and progress, before the video results. When the run has recorded failures and did not end because no channel was scanned, it is a labelled region with `Some channels could not be scanned. Results are incomplete.` followed by `Channels not scanned:` and one item per channel, built like an Errors entry without the run link and without sentence 4: channel name or ID, `Channel ID: {id}`, `Uploads could not be scanned.` and the reason sentence. A run that ended for that reason keeps `Run failed. No channels were scanned successfully.` and lists the channels the same way. The list is read by cursor with `Show more channels`; it shows no total of channels and no scanned count. Lifecycle status, video outcomes and coverage stay separate facts. Loading is `Loading channel scan details…`. A failed read says `Could not load channel scan details. Nothing was changed.` with `Reload channel scan details`, and never says there were no failures; any last-known list is labelled stale. Rows of a kind this design does not cover (the later transient incidents of ARS-009) are not designed here.

*When a run-wide cause also applies (2026-11-20, critic follow-up).* `Some channels could not be scanned. Results are incomplete.` fits a run whose scan finished normally. It understates a run whose scan was cut short, for example when every attempted channel failed and the scan then stopped on quota, or the run later failed for another run-wide reason. The lifecycle status stays as recorded (a run can read `Completed` after a quota stop); the block adds what the record establishes about the scan, and never claims coverage. Choose by established facts only:
- *Scan cut short.* The run's saved record establishes that channel scanning stopped before it finished because of a run-wide cause (a quota or rate-limit stop, an authorization problem, an interruption or another run-wide failure during discovery). The block reads `Channel scanning stopped before it finished. Results are incomplete.` then `See the run status for the cause.`, then `Channels recorded as not scanned:` and the list, then `YuHaul has no record of which other channels were scanned.` When the status shown is `Completed`, add `Completed is the run's saved status; it does not mean every channel was scanned.`
- *Run-wide cause, scan stage not established.* The run failed or was interrupted for a run-wide reason, and the record does not say whether scanning had finished. The block reads `This run did not complete normally, so results are incomplete. See the run status.` then the same list and the same `no record` sentence.
- *Neither.* A run whose scan finished normally, with failures recorded, keeps `Some channels could not be scanned. Results are incomplete.`
In every variant the list is only the channels with a recorded failure. Do not use `Some channels…` when the scan was cut short, do not use `No channels were scanned successfully.` unless the run actually ended for that reason, never say `all`, `every` or `the remaining`, and show no count of scanned or unscanned channels. When a later contract records successful scans and unattempted channels, the `no record` sentence is replaced by those facts. The cause itself is the run status's existing safe explanation; the block does not restate or reinterpret it, so the two cannot disagree. Checks: three channels A, B, C where A and B fail with a missing uploads playlist and the scan then stops on quota, with the run saved as `Completed`: the block shows the scan-cut-short variant, lists A and B, adds the `Completed is…` sentence, and shows neither `Some channels…` nor `No channels were scanned successfully.`; the same run failed for another run-wide reason shows the matching variant and no claim of coverage; a run that scanned normally with only B failed still shows `Some channels…`; an all-attempted-failed run with no run-wide cause keeps `Run failed. No channels were scanned successfully.` API need: a per-run fact that channel scanning was cut short by a run-wide cause, or the saved phase and reason from which the UI may say so; without it, the second variant applies. *(Supplied 2026-11-20 by [ARS-010 §4.5](/docs/architecture/spec/ars-010-durable-source-failure-record.md#45-per-run-channel-scan-outcome-added-2026-11-20-review-833a06fb-major-1): the run read's `discovery_scan` (`completed`, `cut_short`, `no_source_scanned`, `in_progress`, `null`) and its variant selection table. Designer to confirm the `in_progress` copy and the unreachable `null`-with-rows fallback.)* The cause's wording stays with the run status.

*A run with no rows.* Confirmed: show no coverage block, no heading and no sentence. Never say that all channels were scanned, that no channel failed, that no new videos were found, or that scan details are unavailable, because the record cannot tell those apart. The sentence `No new videos were found in the channels scanned.` stays limited to a run whose recorded coverage supports it (a later contract).

*Accessibility.* Target WCAG 2.2 AA. Section and block are labelled regions; entries are list items in meaningful order (SC 1.3.1). Status and age are text (SC 1.4.1). `Show older entries`, `Show more channels`, the reload buttons and `View run {id}` are keyboard operable, name their purpose and start with their visible words (SC 2.5.3, 2.4.4), with visible, unobscured focus (SC 2.4.7, 2.4.11). Loaded-more and read results are announced politely once and do not steal focus except as stated (SC 4.1.3). Text wraps at 320 CSS px and 200% zoom, with the channel ID breaking inside its line (SC 1.4.10).

*Acceptance observations.* After B's uploads read fails and the app restarts: Errors shows B's entry with name or ID, its ID, run, time, the vetted sentence and no control other than `View run`; Run Detail for that run lists B under the partial sentence; a later run in which B scans successfully leaves the entry unchanged, and the entry still reads as history; a channel failing in three runs shows three entries; an entry with no local name shows the ID first; a zero-row run (including a pre-migration run) shows nothing about channels; an all-channels-failed run shows `Run failed. No channels were scanned successfully.` with the list; an injected read failure shows the failed-read text and not an empty state; keyboard, screen-reader and 320 px passes. These are targets, not observed passes.

*API needs.* Already in ARS-010: the cross-run list and the run list with a cursor, `channel_id`, nullable `channel_name`, `occurred_at`, a vetted `reason`, and `run_id`. Optional, each with fixed copy above: (1) per entry, whether a later run recorded a failure for the same channel (derivable now); (2) per entry, whether and when the channel scanned successfully after the failure, and whether that evidence is complete (not derivable until successful scans are recorded, as ARS-009's later coverage rows will). Neither is needed for a first release.

**Design decision:** Reuse Run Detail and Errors rather than a new destination or a retryable video-shaped row. A single run failure banner alone hides which source failed; actionable queue controls would falsely imply a user-controlled retry or suppression policy. Preserve existing capacity and authorization amendments independently.
#### Discovery Survives Temporary YouTube Faults — Copy

**Status and scope (accepted design, 2026-12-11; implemented 2026-12-11 on branch `feat/discovery-transient-faults`, PR #26).** Copy for [ADR-042](/docs/architecture/decisions/adr-042-discovery-survives-transient-read-faults.md) and [ARS-024](/docs/architecture/spec/ars-024-incremental-discovery-admission-and-transient-read-recovery.md) (`59f288c`), §10–§11: discovery saves each page as it is found, retries a temporary YouTube read failure once, skips a channel that still fails, and hands saved but unprocessed videos to the deferred queue. Copy is written in this specification's words ("run"); the Depot Board §4 substitutions apply on screen ("haul", "Holding bay"), and the on-screen form is given in brackets where it matters. It follows the conventions of “Incomplete channel scans — Run Detail and Errors”, the Deferred reason table and “Errors — Category and Reason Presentation”: state what the record shows, promise no time, and never imply that a later run has already processed anything.

**1. Deferred reason `discovery_processing_pending`.**
- Label, in the Deferred tab row, the `Reason` filter option and the Videos page's queue state: **`Picked up, not yet routed`** (on screen the same). It replaces the earlier `Saved discovery awaiting processing`: "picked up" is the depot word for discovered, and "not yet routed" says what is missing without naming internal phases.
- Videos page: `In the deferred queue — pending. Reason: Picked up, not yet routed.` (and the claimed form, unchanged).
- The row keeps its eligibility indicator and controls. No row sentence is added: the label names the state, and the eligibility column says when it can be taken. The label never says failed, error or quota; a handoff for quota or YouTube access uses those reasons' own labels.

**2. Run Detail: videos saved and queued (`discovery_handoff_count`).** Shown only for a production run whose count is above 0 (simulations send `null`; 0 shows nothing). Placement: with the saved status and progress, directly after the run-level reason and before the channel coverage block and the video results. Ordinary text (`ink`), with the link **View deferred queue** (on screen "View holding bay") to the Deferred tab. It is persistent text: it is not announced and moves no focus.

| Run | Sentence (`{N}` = the count; "1 video … was" for one) |
|---|---|
| `failed` | `{N} videos found before the failure were saved and queued for a later run. They show as Not evaluated in this run.` |
| `interrupted` by the time limit during discovery (Run Now; `interrupt_cause = time_limit`) | `{N} videos found before the time limit were saved and queued for a later run. They show as Not evaluated in this run, and resuming this run with Run Now skips them.` |
| `completed` | `Channel scanning is incomplete: {N} saved videos were queued for a later run instead of being processed in this one. They show as Not evaluated in this run.` |
| any other status with a count | `{N} videos found by this run were saved and queued for a later run. They show as Not evaluated in this run.` |

- On screen: "haul" for "run" and "Haul Now" for "Run Now", for example `12 videos found before the failure were saved and queued for a later haul. They show as Not evaluated in this haul.`
- "A later run", not "the next run": the queue's own reason (quota, YouTube access, or `Picked up, not yet routed`) and its eligibility decide when, and the next run may itself stop first. The count is what this run handed over; it does not shrink when a later run processes the items, so the sentence never says they are still waiting.
- The second sentence ties the count to the `Not evaluated` figure in the count strip, so the two don't look contradictory.

**3. Channel scan entry in the `transient` category.** One entry per skipped channel and run, in Run Detail's channel coverage list only, built like a permanent entry with these differences. Errors → Channel scan errors does not list temporary skips: `GET /api/errors/sources` returns permanent rows only (ARS-024 T16; decided 2026-12-11 on the PR #26 review). The section's earlier placement in Errors is withdrawn.
- Text label: **`Channel skipped (temporary problem)`** instead of `Channel scan error` (text, in the warning style, never colour alone).
- Line 3: `YouTube couldn't be read for this channel after one retry, so it was skipped in this run. It is polled again in the next run.` then the reason sentence: rate-limit evidence → `YouTube asked YuHaul to slow down.`; backend evidence → `YouTube reported a problem on its side.`; anything else, including a connection fault with no reason → `The specific reason is unavailable.` (the existing fallback; no status number or raw text).
- Run Detail: transient entries sit in the same `Channels not scanned:` list as permanent ones, each with its own label, and the block's variant sentence is unchanged (ARS-010 §4.5). "Polled again in the next run" describes YuHaul's rule (ARS-024 §4.2), not a promise that the next run reaches the channel.
- Category comes from the API's `category` field, never from the reason text. An entry with an unknown category keeps the permanent wording.

**Accessibility.** WCAG 2.2 AA, as in the sections this extends: labels are text with the existing styles (SC 1.4.1); the Run Detail sentence and its link are in reading order with the status region (SC 1.3.2); nothing new is announced; text wraps at 320 CSS px (SC 1.4.10).

**Checks.** A failed run with 12 handed-off videos shows the failed sentence and the Deferred tab lists 12 `Picked up, not yet routed` rows (or quota rows when that was the reason); the same run read after a later run processed them still shows 12. A Run Now time-limit run shows the time-limit sentence. A simulation and a run with 0 show nothing. A transient skip shows `Channel skipped (temporary problem)` on Run Detail and does not appear in Errors; a permanent one keeps `Channel scan error` in both places.

**API needs (architect).** The run's channel scan read (`GET /api/runs/{id}/discovery-source-errors`) carries `category` and the vetted reason for transient rows. The Run Detail time-limit sentence uses the existing `interrupt_cause`.

#### Playlist Capacity — Run Evidence and Deferred Work

**Design amendment (2026-11-18):** This is design only, not a claim that the experience is implemented. It refines the existing Run Detail → Decision Detail and Errors → Deferred journeys under [BR-040](/docs/requirements/requirements/br-040-respect-youtube-playlist-capacity.md), [BR-041](/docs/requirements/requirements/br-041-bound-playlist-full-waiting-work.md) and [OC-007](/docs/requirements/obligation-contracts/oc-007-playlist-capacity-deferral-handoff.md). It qualifies generic deferred eligibility, retry and dismissal copy below for capacity work. It does not introduce a new recovery action.

**Walkthrough:** An administrator opens a production run after a video was routed to two playlists. The video is deferred; its action details say `Playlist full — deferred` for one target and show the other target's recorded success. For the full target the details say whether an add was sent and definitively refused, or no add was sent. In Errors → Deferred the administrator finds that missing add waiting on the named target. Later, if overflow evicts it, the history says it is no longer waiting and will not be automatically retried or requeued. The original run still shows what happened in that run. Eviction does not mean the video was rejected.

**Human goal and checks:** An administrator inspecting an incomplete production run needs to know which target still lacks an add, what actually happened, and whether that add remains in automatic waiting work. Success is distinguishing this from a routing rejection, a failed or uncertain send, and a successful add to another target. Exercise (1) a known-full target without a send alongside another successful target, (2) a definitively refused sent add, (3) waiting through a still-full retry and later eligible continuation, (4) overflow eviction followed by refresh and a later run, and (5) an uncertain send or unavailable capacity evidence. The original run remains unchanged; the evicted target is not automatically retried, and uncertainty is never recast as a full refusal. Simulations on the same video show only hypothetical results and do not change or report production waiting or eviction. These extend the existing run-inspection and deferred-work stories US-001 and US-020 and their scenarios; separate story files would duplicate them.

**Run and decision inspection:** Keep the recorded run status, video outcome, filters and counts. Where requested-run evidence supplies a capacity-deferred target, add `Playlist full — deferred` beside the affected video result, without replacing another independently recorded outcome or implying the whole video was rejected. The video link opens Decision Detail for the same run and video. In both per-route Actions and Layer 3, identify each actual target by captured name when available and its playlist ID, so identically named targets remain distinguishable. Show each independently recorded target result:

| Requested-run evidence | Action text |
|---|---|
| Full established before add was sent | `Playlist full — deferred. No add was sent in this run.` Do not show an attempt time or count an add attempt. |
| An admitted add was definitively refused for capacity under OC-007 | `Playlist full — deferred. YouTube refused this add because the playlist was full.` Show the actual attempt time only when recorded; it is one attempted add. |
| Count unavailable or insufficient to establish room | Use the existing safe failure or deferral reason; do not say full, empty, sent or safe to retry without evidence. |
| Send application unresolved | Keep the existing `Playlist outcome unknown` presentation and guard warning; do not present it as a definitive refusal or an evictable capacity wait. |

The first two rows apply only to supported, safely classified evidence, never raw provider prose or an inferred error. Show successful, failed, deferred and unresolved target evidence side by side without suppressing any. Capacity alone yields a deferred video outcome, but mixed causes retain their recorded outcome and explanations. An originating run's action evidence and attempt counts do not change when a later run retries or a queue entry is evicted. A simulation never displays a production capacity check, refusal, queue state or current production guard as its own result; retain the established hypothetical labels.

**Errors → Deferred:** Keep the existing paged list and its navigation. Add `Playlist full` to the reason filter when the safe reason is available; the filter applies to the whole matching collection, not just the current page, and resets to its first page as existing filters do. A capacity row shows video title and channel when available, the actual target name and ID, `Playlist full — deferred`, and `Waiting for room in this playlist. A later production run can reconsider this add when eligible; no retry time is promised.` Show enrollment time when supplied, clearly labeled `Waiting since`; it is not reset by an unsuccessful recheck or a claim. If the target name is missing, use `Playlist {ID}`; if identification is unavailable, say `Playlist details unavailable` and never substitute another target based on its display name. The list counts waiting entries, not unique videos across playlists, and does not imply a playlist's count from one page. A claim remains waiting until its disposition is committed.

Separate current waiting from **Eviction history** within the Deferred tab, following the existing paged-list conventions; its heading and explanatory text remain discoverable even when no work is currently waiting. Each history record identifies video and exact target as above and says `Removed from waiting — playlist waiting list limit reached. This missing add will not be automatically retried or requeued. It is not a rejection.` Show eviction time if supplied. It is system eviction, never user `Dismiss`, a failed or attempted add, or a final video outcome. The history is read-only: no Retry, Dismiss, restore, replay or guard-clear control for an evicted add. It does not erase another target's success or independent waiting work. The 5,000-entry cap is per actual playlist, not per route, display name or total queue; if displayed, a count must be an authoritative whole-playlist count, never a page-derived count. Oldest-first describes eviction, not processing priority.

For an active capacity row, retain existing queue actions only when the actual queue contract authorizes them and can act on this exact missing add without affecting unrelated work. Do not describe manual Retry as clearing an unresolved guard or bypassing quota, authorization or room checks. If exact-target Dismiss is offered, its confirmation must say which video and playlist it removes from waiting and that this missing add will not be retried; it must not claim unrelated work is removed. Do not show a target-specific control until the necessary scope and behavior are supported. No manual restoration is specified.

**Reads, continuity and failure:** Opening the Deferred tab loads waiting and eviction history independently. During each read show `Loading waiting work…` or `Loading eviction history…`; on successful empty results show `No playlist-full work is waiting.` for a capacity-filtered list and `No playlist-full evictions recorded.` for history. If either read fails, show `Couldn't load [waiting work / eviction history]. Try again.` with a `Try again` read action; do not turn failure or missing legacy evidence into an empty list. Preserve last successfully read rows on background failure, label them `Last known; refresh failed`, and never describe them as current. Read retry does not initiate a production run or playlist operation. On filter or page change keep focus on the initiating control and politely announce the updated result count; navigation to a run or video focuses the destination heading. Browser Back restores the existing Deferred tab, filter and page where supported. If a saved page no longer exists, use the existing last-page behavior and announce the change.

**Accessibility and adaptation:** Target WCAG 2.2 AA. Use persistent text as well as any color for waiting, eviction, success and uncertainty (SC 1.4.1). Reading order is run/video outcome → target evidence, and on Deferred: waiting heading and filter → waiting rows and pagination → eviction history heading, rows and pagination (SC 1.3.1, 1.3.2). Controls have visible, specific names, keyboard operation and visible unobscured focus (SC 2.1.1, 2.4.7, 2.4.11); no information or action depends on hover. At 320 CSS px reflow target IDs and row details without loss or horizontal page scrolling, and preserve all actions at 200% text resize (SC 1.4.10, 1.4.4). Normal text contrast is at least 4.5:1 (SC 1.4.3); applicable pointer targets meet 24 × 24 CSS px or an SC 2.5.8 exception. Announce changed read results once politely without moving focus or repeating unchanged updates (SC 4.1.3). Verify these conditions in the rendered implementation with keyboard, screen reader and narrow viewport; none is claimed tested here.

**Decision and dependencies:** Reuse existing inspection and a separately labeled history region rather than a new top-level destination; placing evictions among active rows would falsely imply automatic retry, while showing only run history would hide the present waiting disposition. History must be independently pageable and readable after reload; current active rows and history need safe, exact-target identity and disposition, with historical run evidence separately attributable. Architecture owns their exposure, durable history, safe classifications, compatible pagination and exact-target action authority; this design chooses no API or storage. OC-007 explicitly records missing diagnostic registrations, guarded refusal evidence and target-scoped retention/eviction reconciliation. A literal search of `web/src` found no `playlist_full`, `playlist capacity` or `capacity_evicted` text; this limited search is not proof of all implementation capabilities. The current contract does not establish a manual restore or a provider-backed refusal classification. No browser, end-to-end or accessibility validation was performed.

#### Live and Upcoming Videos — Skipped Until Ended

**Status and scope (2026-11-19):** Design for [BR-042](/docs/requirements/requirements/br-042-skip-live-and-upcoming-videos-until-ended.md). Design only: nothing here is implemented and no browser, screen-reader or 320 px check has been run. It adds no control, no outcome category, no count card and no new destination. It chooses no API. For each screen it says what the screen must be able to show and what it shows when the API cannot supply it. The UI recognizes the reason and its case by stored value, never by message text, and never shows an unknown value raw. It follows the existing deferred-reason and filter conventions, and the saved-discovery and playlist-capacity amendments.

**Person and outcome.** An administrator who finds a live or scheduled video in a run or in the deferred queue needs three facts: YuHaul skipped it on purpose, nothing was decided or added, and a later run checks it again. Success is telling this apart from rejected, excluded, failed, quota-limited and playlist-full work, and not being alarmed when a premiere waits for weeks.

**Walkthrough.** On Monday run 60 finds L, live now, and P, scheduled for Friday. In Run Detail both rows say `Deferred`, L with `Live now — skipped for now. Not evaluated; nothing was added.` and P with `Upcoming — …`. Opening L shows the full explanation, and no routes. In Errors → Deferred each has one row labelled `Live or upcoming on YouTube`. On Tuesday L has ended. Run 61 processes L like any video, and its Decision Detail has no live wording, because BR-042 gives an ended stream no special treatment. P is checked again and stays on the same row. L's video page lists run 60 (skipped) and run 61 (its normal outcome). If a run cannot reach YouTube at all, the video is retained for the existing reason (quota, rate limit, authorization), not for this one, and this section does not apply.

**The three cases.** A skip always has the reason `Live or upcoming on YouTube`. The case says why, and comes from the run that skipped it:

| Case | Short line (rows) | Full sentence (Decision Detail, Videos page) |
|---|---|---|
| Live now | `Live now` | `This video is live on YouTube right now. It was skipped for now: no routes were evaluated and nothing was added to any playlist. A later run checks it again.` |
| Upcoming | `Upcoming` | `This video is scheduled on YouTube but has not started. It was skipped for now: no routes were evaluated and nothing was added to any playlist. A later run checks it again.` |
| Live status not confirmed | `Live status not confirmed` | `YouTube's answer did not confirm that this video is neither live nor upcoming. It was skipped for now: no routes were evaluated and nothing was added to any playlist. A later run checks it again.` |
| Reason known, case not supplied | `Live or upcoming on YouTube` | `This video was skipped for now because it is live or upcoming on YouTube, or its live status was not confirmed. No routes were evaluated and nothing was added to any playlist. A later run checks it again.` |

The wording makes no promise about when. It never says rejected, excluded, failed, quota or `Waiting for YouTube access`. A stream that has ended is never described here.

**Run Detail (production run).** The video row keeps the existing `Deferred` badge (deferred color, text always) and adds persistent text under it: `{short line} — skipped for now. Not evaluated; nothing was added.` Row counts stay as they are: the video is counted as deferred, and no live counter is added. The outcome filter `Deferred` includes it. The skip is never shown as a failure, a rejection or an exclusion.

**Decision Detail (production run).**
- Layer 1: the `Deferred` badge, then `Deferred reason: Live or upcoming on YouTube`, then the full sentence for the case. This replaces the raw stored value that the shipped view prints after `Deferred reason:`. Every known deferred reason uses the label table of the Deferred tab, and an unknown value reads `Waiting for the next run.` and is not echoed.
- Layer 2: `No routes were evaluated for this video in this run because it was skipped for now.` No exclusion or duplicate result is shown for this run, because none was made; do not say `Not excluded`.
- Layer 3: the existing empty text `No action outcomes recorded for this video.`

**Errors → Deferred row and filter.**
- Reason label (row and filter option, same text): `Live or upcoming on YouTube`. Add it to the `Reason` select after the saved-discovery option, and after `Playlist full` where that option is present. The URL holds the API's stored value, like the other options. Everything else about the filter is unchanged: `Apply filter`, whole-queue counting, reset to page 1, `No deferred items have this reason.`, and the safe fallbacks. Earlier counts in words (six, seven) describe earlier baselines.
- The label stays when a stop or discard hands the item back, because the stored reason stays (BR-042 AC14). Do not replace it with `Stopped by user` or `Discarded by user`.
- Under the label, the short line of the case from the latest check, when supplied: `Last check: upcoming.` Also, when supplied: `Checked in run {id}` as the link `View run {id}`, and `Waiting since {date and time}`, labelled and not reset by a recheck or a claim, as in the capacity amendment. Show `Checked in {n} runs` only when the API supplies a whole-item count, never one derived from a page.
- Eligibility column: the existing indicator. Such an item has no waiting time, so it reads `Next run`.
- Controls: `Retry now` and `Dismiss` as they are. The Dismiss confirmation is unchanged. A manual retry runs the same check: the item stays on its row if the video is still skipped, and the new run's detail shows the case.
- A row whose data has the case but no run, time or count omits only that part. When the API says the live hold has cleared, the row reads as described under “After the live hold clears” below, not as a live skip.

**After the live hold clears (2026-11-19; live-status ARS-011 §8.1 and ARD-008 open question 3).** An item made by a live skip keeps the stored reason `live_or_upcoming` after YouTube has confirmed the video is not live or upcoming, for example when a later quota or rate-limit deferral reuses it. The stored reason says how the item began, not why it waits now, the same limit as the known limitation on `Re-queued by user`. So the row follows the live status, not the stored reason alone:
- *Hold present* (the API gives a live status of live now, upcoming or not confirmed): the label `Live or upcoming on YouTube` and the case line, as above.
- *Hold cleared* (stored reason `live_or_upcoming` and no live status): the row does not say live or upcoming. It reads `Waiting for the next run.` with the persistent line `At its last check, YouTube reported this video is not live or upcoming.` The existing eligibility column states when it can be tried, and a `Not eligible yet.` note appears when the API says so, as for a re-queued row. No case line, no `Last check: …`, and no claim about why it now waits, because the stored reason does not say.
- The reason filter `Live or upcoming on YouTube` selects held rows only. A cleared row is not found under it and appears under `All reasons`, so the label and the filter agree and the filter's count never includes a row that no longer reads as live.
- The Videos page `Queue state` follows the same rule: `Reason: Live or upcoming on YouTube.` only while the hold is present; when cleared it reads `In the deferred queue — pending. Waiting for the next run.`
- Run Detail and Decision Detail are not affected: they show the case recorded by that run, which stays true for that run.
A row for an item with the stored reason but no live-status information at all (an older read) is treated as cleared, never as live. Controls are unchanged.

**Videos page.** `Queue state` follows the existing table: `In the deferred queue — pending. Reason: Live or upcoming on YouTube.` with `View deferred queue`. The list `Runs that decided this video` also lists a run that only skipped the video, as the continuing-run row already does: `Run {id} · {run type} · Skipped for now: {short line} · {time}` in place of an outcome badge, linking to that run's Decision Detail for the video. The heading stays.

**A long wait over repeated runs.** A premiere scheduled weeks ahead is checked in every production run and reads the same each time: the Deferred row does not change except for `Last check`, `Checked in` and the run link; there is no warning color, `overdue`, `stuck` or `stale` wording, no escalation, and no end to the wait (BR-042 AC7). Each run's Decision Detail tells its own check, so a change from upcoming to live to ended is visible run by run. To keep the history readable, the Videos page shows above its run list one summary when the video was skipped in more than three runs: `Skipped in {n} runs since {date}. Latest: run {id} — {short line}.` The rows stay available below it, in the page's existing order and paging. The summary needs a whole-history count and the first and latest check from the API. When they are not supplied, show no summary and no count; never count only the rows on the page.

**Simulations.** A skip is shown as the existing `Deferred` badge with the existing adjacent line `Simulation evaluation was deferred.`, followed by the case sentence below. A simulation never offers or links to queue state, and never shows a production check or guard as its result.
- Dry run (a read-only YouTube check may have been made): `Skipped for live status in this simulation: {case}. YouTube was asked without changing anything. Nothing was queued or added.`
- Replay or backtest (no YouTube request): `Skipped for live status in this simulation: {case}, based on the live status saved in YuHaul, not on a new YouTube check. Nothing was queued or added.` Label it current/local information, as the other local facts in these views.
- `{case}` is `live now`, `upcoming`, or `live status not confirmed`.
- **Status unknown.** A video with no saved live status in a replay or backtest (and a dry-run video with no live status available) is evaluated normally. Its result keeps its hypothetical badge and adds, in the list row and in Layer 1, the persistent line `Live status unknown. YuHaul has no saved live status for this video, so this result does not include a live check. A real run checks YouTube before evaluating it.` Do not add a new badge. Do not say `not live`.

**Accessibility.** Target WCAG 2.2 AA. The case, the skip and the unknown status are text, not color or an icon alone (SC 1.4.1). The short line sits directly after the badge in reading order and is part of the row's text, not a tooltip. The group on the Videos page is a labelled region. Every link name contains its visible words, with the run id (`View run 61`, SC 2.5.3, 2.4.4). Text wraps at 320 CSS px and 200% zoom without clipping (SC 1.4.10). A changed list after a retry is announced politely once and does not move focus; the existing focus rules for Dismiss apply.

**Acceptance observations.** With a real server and a controlled provider: (1) live, upcoming and unconfirmed videos each show their short line in Run Detail and their full sentence in Decision Detail, with `Deferred`, no route results and nothing added; (2) their Deferred rows carry the label, the filter finds them across pages and keeps its value on reload, and a stopped run's handed-back item still reads `Live or upcoming on YouTube`; (3) an ended video's next run reads as a normal outcome with no live wording; (4) a video kept upcoming across ten runs keeps one row, no warning wording, and its Videos page shows the summary and the runs; (5) a dry run, a replay and a backtest each show the skip sentence for their source, and a legacy video with no status shows `Live status unknown` beside its normal result and no queue link; (6) quota refusal shows the quota reason and none of this wording; (7) keyboard, screen-reader and 320 px passes. These are targets, not observed passes.

**Capabilities this design needs (owners: architect and specifier).** (a) The run read must give each video's case for that run, apart from the stored reason, with an absent case allowed. (b) The queue item read should give the latest case, the last run that checked it, the waiting-since time and, optionally, a whole-item check count; each is optional and has a fallback above. (c) The video page's run list must include runs that only skipped the video, and the page needs a whole-history count with the first and latest check for the summary; this mirrors `continued_only`. (d) Simulation reads must say whether a live status came from a read-only check, from saved local data or is absent. (e) The reason filter needs the stored value for the new reason. No scheduled start time is designed: BR-042 does not ask for it, and if the API supplies one it may be added later as a labelled fact, never computed. Rejected: a new `Live` outcome or badge (BR-042 allows only deferred), a separate live tab, hiding skipped videos from Run Detail (it would hide unprocessed work), and any warning or age escalation for long waits. The link to BR-042 resolves only once that requirement is committed.

#### Playlist Action Confirmation — Authorization Pending and Unknown Application

**Accepted amendment (2026-11-07):** Refines Run Detail and Decision Detail under [BR-034](/docs/requirements/requirements/br-034-automatic-youtube-token-refresh.md), [OC-006](/docs/requirements/obligation-contracts/oc-006-refresh-authorization-and-call-safety.md), and [Authorization ARS-021 — Evidence, retention and public uncertainty](/docs/architecture/spec/ars-021-authorization-state-dispatch-and-send-guard.md). Reuses US-001/SC-007 and the existing run/decision inspection journey. This supplies precise presentation of accepted states, not a new retry, reconciliation or historical-repair policy. It qualifies generic production `Failed`/`Not attempted` action labels elsewhere in this document when the explicit evidence below is present. Run status and recorded video categories remain unchanged.

**Walkthrough:** The administrator opens a failed run and sees a video marked `Playlist outcome unknown`. Its decision detail identifies the captured playlist and explains that YuHaul cannot confirm whether the change was applied. Account access may now be Connected, but the warning remains. A different action deferred before sending says `Waiting for YouTube access` and `Not attempted in this run`. Opening Settings helps the person understand current access; it does not replay either action or change the earlier run's outcome.

**Human goal and scenario checks:** The administrator needs to distinguish “not sent because access was unavailable” from “may have applied; do not repeat”, including after restart or reconnection. SC-007's uncertainty branch is checked by opening the same run/video before and after account recovery: the original warning and attempt evidence stay truthful. Its pre-send branch is checked with authorization unavailable before admission: a deferred action has no attempt time and does not claim a provider failure. Its interrupted branch is checked with only a saved unresolved guard and no action row: inspection still explains unknown application without inventing a send. These extend the existing scenario; no duplicate story IDs/files are needed.

**Separate three meanings:**

- **Run lifecycle:** Keep stored Running, Completed, Failed or Interrupted and existing counts. Completion does not certify every playlist result. Do not rewrite terminal run history after account recovery, or invent an `unknown` run/video outcome category or filter.
- **Action confirmation in this run:** Explain the saved action/guard facts using the table below. A failed confirmation is not proof the playlist stayed unchanged.
- **Current account access:** Settings/Overview use SC-007's canonical status. A historical `authorization_pending` reason is not proof that access is still unavailable. Show `View account status` linking to existing Settings > Account, not a guessed Reconnect button in run history. Only actual current status selects Reconnect in Settings.

**Exact production action presentation:** Apply consistently in both per-route Actions and Layer 3 — Action outcomes. Only admitted, application-owned evidence selects these explanations; do not classify by raw error prose, HTTP status alone or missing timestamp.

| Evidence supplied by the accepted contracts | Main action label | Persistent explanation / time |
|---|---|---|
| `deferred` with `authorization_pending` | `Waiting for YouTube access` | `Not attempted in this run. YouTube access was unavailable; the work was retained.` No attempt time. This does not mean renewal is currently running or promise automatic completion. |
| `failed` with admitted `mutation_application_uncertain` reason/diagnostic | `Playlist outcome unknown` | `YuHaul could not confirm whether this playlist action was applied. Repeating it could add the video again, so it remains blocked.` Show `Attempted {time}` only from an actual recorded attempt time. The stored failed outcome describes failure to confirm, not certain non-application. |
| `not_attempted` with `mutation_application_uncertain` | `Not attempted — unresolved playlist action` | `This run did not repeat the playlist action because an earlier application is unresolved. Whether the earlier action was applied is unknown.` No attempt time for this row. Do not assign an earlier run/time unless actually supplied. |
| Requested-run `unresolved_mutations` entry without an action row or matching attempt evidence | `Playlist outcome unknown` | `YuHaul cannot confirm whether this playlist action was sent or applied. Repeating it could add the video again, so it remains blocked.` If shown, `Prepared {time} — not an attempt time` uses only the supplied preparation time. Never fabricate a failed/not-attempted action row or increment attempts. |
| Unsupported/withheld action reason or diagnostic | Keep only independently established outcome facts | `Action explanation unavailable.` Never display the raw value or infer authorization/unknown application from it. A separately valid unresolved entry still produces the warning above. |

Known success and other existing conclusive dispositions retain their established labels. If a reason was withheld for safety, preserve the existing safe-withholding explanation rather than echoing it. Explanations come from registered reason/code semantics, not parsing a printable error string in the browser. Safe bounded diagnostic facts may be secondary detail; raw provider bodies, prose, URLs, tokens, authorization IDs/revisions and original error chains are absent from visible text, tooltips and accessible names.

**Run Detail placement:** Keep the recorded video-outcome badge and outcome filters. Add the text `Playlist outcome unknown` immediately alongside/below the affected video's result when that requested-run row supplies an unresolved entry or an explicit uncertainty reason. For `authorization_pending`, add `Waiting for YouTube access` beside the recorded Deferred result. These are explanatory notices, not replacements for the recorded category. They remain visible on mobile, not tooltip-only. The existing video link opens Decision Detail for the same run/video. Do not compute a run-wide unresolved total from one filtered/paginated page, change accepted/failed counts, or claim that unshown videos have no uncertainty.

**Decision Detail placement and hierarchy:** After Layer 1's recorded outcome and before route evidence, show a persistent H2 `Unresolved playlist actions` when valid requested-run uncertainty exists. Begin with `Restoring YouTube access does not confirm whether these playlist actions were applied.` List each supplied exact target with visible label `Playlist {target_playlist_id}` and the applicable explanation above. Use existing captured playlist names only when actually available; never fetch YouTube membership to fill this region. It remains visible even when Layer 3 says `No action outcomes recorded for this video.` Add `An unresolved playlist action is recorded above; no action outcome was recorded.` in that case. This is not a new action result. Preserve any independently recorded attempt row/time; a later blocked re-entry must not visually erase it.

For guard entries and action evidence about the same target, one target notice can refer to the associated action row. Do not sum them as two attempts or imply an extra send. A receiving run's blocked row explains the earlier unresolved application, but must not borrow the original run's guard or attempt history. If no requested-run uncertainty evidence is supplied, do not show the warning merely because global processing state is failed or the account was unavailable.

**Unavailable versus unknown application:** A positively supplied unresolved entry means application is unknown. Missing legacy action/guard evidence means `Playlist confirmation details unavailable for this record`, not “not sent”, “safe to retry”, or a diagnosed uncertain send. An empty/missing unresolved array does not establish historical non-application, another run's guard absence or safe retry. Keep existing missing-action copy and do not require an all-clear badge. If an explanation is withheld, say unavailable, not “never recorded” unless that is known. Mandatory list/detail read failure uses the existing failed-fetch state; it cannot become an empty successful guard/action list.

**Actions, continuity and recovery:**

- Run → video link → Decision Detail preserves requested-run identity. Direct links, new tabs and reload use saved run mode/evidence, never navigation-only flags. Back to run returns to that run; retain existing filter/page continuity where supported. This inspection performs local reads only, not token renewal, YouTube reads, evaluation or mutation.
- `View account status` navigates to existing Settings > Account. The user can return using browser Back or the saved run link. Renewal/reconnection shows its actual current result there; neither navigation nor OAuth success restarts a run, clears a warning, resolves a guard or promises safe replay.
- Add no `Retry playlist action`, `Clear uncertainty`, reconciliation or recovery control to run/decision views. Existing queue Retry/Remove/Dismiss semantics remain unchanged: none clears a guard or establishes non-application. When describing known uncertainty, say `Retry does not resolve this playlist uncertainty.` Never advertise Retry as a way to repeat a blocked target; removal does not mean an issued request was cancelled. Do not use a production run as a harmless confirmation check.
- Read retry acknowledges loading and suppresses duplicate reads, then shows returned evidence or the existing read failure. It never retries the playlist operation. Keep last-known warnings during a failed background refresh with the existing stale indicator; do not replace them with an all-clear. Initial loading has no success/non-application claim. Unsupported/malformed uncertainty information is unavailable, not guessed or rendered verbatim. Existing not-found/back navigation remains available.
- Saved terminal history stays fixed. Account recovery can change current status, but only supported operation evidence can change a live nonterminal confirmation. There is no promised eventual automatic resolution or new timing/retry policy in this design.

**Accessibility and surface checks:** Target WCAG 2.2 AA. Warning meaning is persistent text, not color alone (SC 1.4.1); headings and per-target text have a meaningful reading order: recorded outcome → uncertainty explanation → account link → route/action evidence (SC 1.3.1/1.3.2). Unknown application is a warning, not a green success check or indefinite spinner. Keep existing design tokens; normal text contrast is at least 4.5:1 (SC 1.4.3). Target IDs and explanations wrap at 320 CSS pixels with no lost text (SC 1.4.10). All links/read-retry controls are keyboard operable with visible, unobscured focus (SC 2.1.1/2.4.7/2.4.11). Route changes focus the destination H1; background reads leave focus in place. Announce a newly changed uncertainty/pending status politely once, not on every identical poll (SC 4.1.3). Verify by keyboard, screen reader and narrow viewport against the checks below; this amendment does not assert implemented conformance.

**Design decision:** Retain established run/category structure and add explicit target-level confirmation notices. Reject using generic `Failed` alone because it implies conclusive non-application; reject merging this with `Waiting for YouTube access` because renewed access cannot settle an issued mutation; reject a retry/reconciliation workflow because no such recovery capability is accepted. This is scoped refinement of the accepted design, not a new visual direction.

**Evidence and downstream checks (not executed browser acceptance):** Source inspection found that `web/src/types.ts` and `web/src/api/run-videos.ts` omit `unresolved_mutations`, `web/src/lib/outcome.ts` has no labels for these two reasons and falls back to raw reason strings, and `DecisionDetailView.tsx` uses generic outcome badges. These are material presentation/projection gaps for implementation owners, not resolved by this document. Architecture owns safe diagnostic registrations and API facts under the linked ARS; implementation owns carrying them through list/detail and the real browser. No new product policy or user decision is needed. Semantic lookup was degraded; targeted source reads were used. Runtime, rendered hierarchy and assistive-technology behavior remain unverified.

Check the shipped browser with real registered API projections for: pre-send authorization deferral; admitted uncertain failure with attempt time; guard-only uncertainty after restart with no action row/time/count; same-run blocked re-entry retaining earlier attempt evidence; fresh receiving-run blocked action without borrowed history; reconnect/refresh success with uncertainty unchanged; missing legacy evidence and unknown/withheld reasons; failed/stale reads; direct-link/reload; filtering/paging without false global totals; and simultaneous distinct successful, deferred and unresolved targets. Confirm run/video counts remain recorded facts, no raw provider marker reaches any rendered/accessibility surface, no inspection/retry-status action sends a playlist request, and simulation mode retains hypothetical labels without projecting current production guards.

#### Run Now — Recorded Progress and Closure

**Status and scope (2026-11-05):** Accepted amendment for the user's requested production-run feedback, especially discovery with unknown selected count and zero counters. Reuses US-009; no new run mode, telemetry, processing policy, or requirement is introduced. This section refines Overview, Run Detail, start feedback, and DD-13. It does not settle Backtest/Replay date filters or discovery/processing coordinator semantics.

**Authority and dependencies:** [BR-017 — Manual Run Initiation](/docs/requirements/requirements/br-017-manual-run-initiation.md), [BR-020 — Run-Level and Route-Level Statistics](/docs/requirements/requirements/br-020-run-level-and-route-level-statistics.md), [BR-028 — Historical Run Inspection](/docs/requirements/requirements/br-028-historical-run-inspection.md), and the accepted [durable run diagnostics design](/docs/architecture/design/ard-010-durable-run-diagnostics-and-input-visibility.md). Saved run status/phase and run-scoped evidence remain authoritative; SSE is best-effort feedback, not completion authority.

**Walkthrough / scenario:** A first-time administrator starts Run Now from Overview. Once acknowledged, Run Detail opens for that run. It says “Running — Discovering videos”, “Selected inputs: Unknown”, and “Videos with recorded route decisions: 0”. Quota may rise while these counts stay unchanged; the page explains that discovery has no known completion total. The person leaves the tab, returns, and sees freshly read saved status. If updates cannot be read, the last known values are labeled stale, not completed. When a saved terminal status is read, active progress ends and the recorded outcomes remain inspectable. Observable success is knowing whether this identified run is running, finished, failed, interrupted, or currently unconfirmable without starting another run or guessing from quota.

**Start and navigation:**

- Keep the existing production confirmation and explanation. On confirmation, immediately show “Starting run…” and prevent repeated submission while the start request is pending.
- Acknowledgement with `run_id` opens `/runs/{id}` and immediately reads that run. Initial copy: “Run {id} started. Checking progress…”. This is not completion; the first read may already be terminal. Move focus to the destination heading, not a toast. Browser Back returns to Overview; direct links/reload reconstruct the same run from saved state.
- If acceptance cannot be confirmed, show “Could not confirm whether the run started. Check Runs before starting another run.” with “View runs”. Do not automatically repeat the start request. An explicit rejection can use its safe, specific message instead.
- While a production run is known to be running, keep Run Now unavailable with adjacent “Run in progress” and a “View run” link (a stopping run shows “Run {id} is stopping” instead; see “Stop an Active Run”). Server concurrency protection remains authoritative; a stale browser is not concurrency protection. Do not disable unrelated navigation.

**Placement and meaning:**

- On Run Detail, put the persistent progress/status region immediately below the heading and before result cards: run identity/status, recorded phase, selected count, decision-bearing count, then status-read freshness or recovery text. Keep existing video → decision → action navigation.
- On Overview, put the latest run's identity, type, saved status, and “View run” link above the metric cards; include the recorded phase while running. Refresh that status while running and refresh dashboard totals after observing terminal status. Associate last-run metrics with the identified run; preserve simulation qualifications when the latest run is a simulation.
- Keep the quota meter separate, labeled “Quota today”, with persistent explanation: “YouTube API quota used today—not run progress or playlist additions.” Its real quota denominator is not a processing denominator.
- Show `current_phase` from saved reads. Map `discovery` → “Discovering videos”; `exclusion` → “Checking exclusions”; `duplicate_detection` → “Checking duplicates”; `routing` → “Evaluating routes”; `action_execution` → “Processing playlist actions”. Do not display unknown raw phase strings. A phase indicates the recorded checkpoint, not verified success of every preceding item.

**Observable states and exact copy:**

| Saved/read state | Presentation and available recovery |
|---|---|
| `running`, recognized phase | “Running — {phase label}”. No overall progress bar, percent, ETA, heartbeat, page count, or elapsed-time-based stall claim. |
| `running`, missing/unrecognized phase | “Running — current phase unavailable.” Continue reading status; do not infer discovery or another phase. |
| Discovery, selected count null/absent | “Selected inputs: Unknown”. Adjacent: “Discovery is in progress. The input count is not available yet; there is no known completion total.” Zero decision/counter values do not mean no videos were found. |
| Known selected count | “Selected inputs: {n}”. Zero is displayed only for a captured empty selection. Unknown outside discovery remains “Unknown”, with “The selected input count was not captured or is not available.” |
| Decision-bearing count available | “Videos with recorded route decisions: {n}”. Adjacent: “Counts reflect saved evidence, not overall completion.” If absent, show “Unavailable”, not zero. Never present this as “{n} of {selected} complete”; decisions can be partial, exclusion-related, or absent for legitimate paths. Equal counts are not completion proof. |
| `completed` | “Run completed.” Remove active progress. Show recorded outcome totals, including deferred/failed outcomes when present. Adjacent: “Processing has ended. Inspect video action outcomes for recorded playlist results.” Completion is not universal playlist success. |
| `completed`, selected count exactly zero | Add “No inputs selected for this run.” Do not say “No videos exist” or “Nothing matched”. |
| Terminal, no video outcome rows, selected count unknown or positive | “No video outcomes recorded for this run.” Do not infer an empty input set or rejection. With an active outcome filter, retain the existing filter-specific empty state instead. |
| `failed` / `interrupted` | “Run failed.” / “Run interrupted.” Show recognized phase as “Last recorded phase: {phase label}” and the API-vetted reason, or existing safe-reason-unavailable/missing-reason explanation. Keep recorded counts/evidence inspectable even when Errors is empty. Do not promise automatic recovery or unchanged YouTube state. Run Detail has no Resume button: continuing a run happens only through Run Now. A run that is not executing has no Stop control either; “Stop run {id}” exists only while a run is active (see “Stop an Active Run”). An interrupted manual run stopped by its time limit gets the extra explanation in “Run Now — Resume After a Time Limit”; every other failed or interrupted run keeps this row's copy and has no resume promise. |
| Initial status read fails | “Could not load run status. Completion is unknown.” Offer “Retry status” and “Back to runs”; never leave an indefinite loading or success state. |
| Background status read fails | Retain values as “Last known status”. Show “Could not refresh status. This run may still be processing.” and “Retry status”. Do not portray it as confirmed active work or turn a read failure into run failure. |
| SSE unavailable, saved reads succeed | “Live updates unavailable. Checking saved status periodically.” No repeated error toast or run-failed styling. |

While running, qualify existing discovered/outcome summary cards: “Recorded totals; may be incomplete until the run finishes.” These counters are not promised to increment during discovery or each action. Accepted remains distinct from a recorded successful playlist action. Preserve simulation explanations; if shared progress presentation is reused for simulations, terminal success says “Simulation evaluation completed”, never playlist success.

**Refresh, failure, and interruption:** Use the existing five-second saved-status refresh while running; SSE hints can prompt an earlier read. A terminal event only triggers a read; only its saved status ends active progress. Fresh reads replace stale values, including a terminal result reached while disconnected. On return to a visible tab, read status again; background timer throttling is not a run interruption. Label browser receipt time “Status checked at {local time}”, not “Last activity”; an unchanged phase/count is not heartbeat evidence. Keep filters/page selection and focus through background reads. Stop active refresh presentation at saved `completed`, `failed`, `interrupted` or stopped by user. A run that is stopping is still active and keeps refreshing. Do not auto-restart work.

**Accessibility and responsive checks:** Target WCAG 2.2 AA. Use a named progress region and a concise polite status announcement for start, phase changes, terminal state, and loss/recovery of status reads (SC 4.1.3). Do not announce each poll, freshness timestamp, or changing count. Background updates never move focus; heading focus follows explicit navigation; retry controls remain keyboard accessible with visible, unobscured focus (SC 2.1.1, 2.4.3, 2.4.7, 2.4.11). Status/connection meaning is explicit text, not a colored dot alone (SC 1.4.1). Verify text/control contrast in supported themes (SC 1.4.3, 1.4.11), target sizes (SC 2.5.8), and single-column reflow without clipped copy/actions at 320 CSS px and usable text at 200% zoom (SC 1.4.10, 1.4.4). Any activity animation is supplementary; reduced motion retains the same text with no animation. Verify with keyboard and a screen reader that a lost connection is announced once and retry/recovery does not steal focus.

**Acceptance observations:** Exercise US-009 with delayed discovery (selected unknown, zero counters, rising quota); an acknowledged run already terminal at first read; captured-zero completion versus unknown-count/no-outcome completion; partial decisions followed by failure with an empty Errors queue; completed processing containing deferred/failed outcomes; dropped SSE with working saved reads; failed saved reads followed by background-tab return/recovery; and direct-link/reload plus keyboard/screen-reader/mobile inspection. In each case the same run remains identifiable, no duplicate start is automatic, and no unknown count or missing evidence becomes a success/rejection/percentage claim.

**Decision and evidence limits:** Keep the already intended automatic Run Detail navigation and text-first persistent progress. An Overview-only panel duplicates inspection; a modal traps attention; percentage/ETA presentation lacks completion facts. Existing status, phase, nullable selected count, decision-bearing count, and safe run/action evidence suffice for this amendment. No new backend facts are requested. Source inspection on 2026-11-05 found Overview's toast-only start, Run Detail's SSE-only active phase, late-finalized counters, and a named-event/payload mismatch between server SSE and its browser consumer. These are implementation follow-ups, not new protocol decisions or executed browser proof. The user's report of a discovery run with rising quota motivates the design but does not prove that run's health. No live-run diagnosis, implementation conformance, accessibility certification, or date-filter decision is claimed.

#### Run Now — Resume After a Time Limit

**Status and scope (2026-11-10):** Amendment for [BR-017](/docs/requirements/requirements/br-017-manual-run-initiation.md) AC7–AC12, which needs a visible UI. It supersedes any earlier statement here that an interrupted run cannot be continued, for time-limit-interrupted manual runs only. It extends “Run Now — Recorded Progress and Closure”, reusing US-009. It adds no capability, button, or telemetry.

**Implementation status:** implemented in commit a016744 (`a01674440a54175ee9c1e0395c7093f4dd8b1b61`); browser and screen-reader verification pending. The run API now exposes `initiated_by` (`run_now`, `schedule`, `queue_retry` or null) and `interrupt_cause` (`time_limit`, `shutdown` or null).

**Walkthrough:** Run Now started run 30, which stopped at its time limit and shows “Run interrupted”. Later the administrator presses Run Now and confirms. The dialog already said an earlier stopped run would be continued. Run Detail for run 30 opens, with focus on its heading, and says “Run 30 resumed. It continues from where it stopped. No new run was started.” Status then follows the normal progress rules. Had run 30 been unusable, Overview would instead keep the person in place and say run 30 cannot be resumed safely, name the reason, and link to it. Observable success: the person can tell whether the press resumed an existing run, started a new one, or did nothing, and which run it concerns.

**What the API gives the UI.** `POST /api/runs`:

| Response | Meaning |
|---|---|
| 202 `admission: "started"` | New run `run_id` created. |
| 202 `admission: "resumed"` | Existing run `run_id` continues; no new run, no new snapshot. |
| 409 `code: "production_run_active"` | Another production run is executing; nothing started or resumed. |
| 409 `code: "resume_unavailable"` with `run_id`, `reason` | The oldest time-limit-interrupted run cannot be continued safely; no new run was started; nothing changed. |
| 503 | Startup recovery in progress, or shutdown; nothing started or resumed. The two have no machine code. |
| other error / no response | Outcome not confirmed. |

The UI branches on `status`, `code` and `admission`, never on message text. `reason` is a closed set; render only the mapped copy below, never the raw value. A missing or unknown `admission` on a 202 is treated as accepted without claiming new or resumed.

**Exact copy after acceptance.** Navigate to `/runs/{run_id}`; focus the Run Detail heading.

| Case | Status-region first line (persistent until the first saved status read replaces it) | Further text |
|---|---|---|
| `started` | “Run {id} started. Checking progress…” (unchanged) | none |
| `resumed` | “Run {id} resumed. It continues from where it stopped. No new run was started. Checking progress…” | “Playlist additions already recorded as successful are not repeated. An addition whose earlier outcome could not be confirmed stays marked as unconfirmed.” |
| 202, unknown `admission` | “Run {id} accepted. Checking progress…” | none |

The resumption line comes from navigation state of this press only. The server does not expose a saved “was resumed” fact, so after reload or direct link the run shows ordinary saved status and phase. Do not claim any persistent resumed marker, resume count or resume time. While the page stays open, the line stays visible and is not removed when status changes or the run finishes; this was the implementer's judgement call, as the design did not set a lifetime. It is cleared from history state after first read, so it never returns on reload.

A resumed run keeps its id and original settings. Run Detail shows “Running — {phase label}” from the saved checkpoint, and the normal selected/decision count rules apply. Counts reflect saved evidence and may already be non-zero at the first read. If the run reaches its time limit again, it is an ordinary interrupted run and the “Interrupted run” text below applies again.

**Exact copy for refusals.** Show a persistent inline message directly under the Overview header, not a toast (toasts time out, which would lose a safety-relevant message). It stays until the person dismisses it, presses Run Now again, or leaves Overview. Use `role="alert"`, give it a text prefix, and do not move focus. Re-enable Run Now afterwards. Every refusal says nothing was started or changed, except the unconfirmed cases.

| Case | Message | Links / action |
|---|---|---|
| `production_run_active` | “Run Now did nothing. A production run is already running. Nothing was started or resumed.” | “View run” link when Overview knows the active run; otherwise “View runs”. Tell them to wait for it to finish, then press Run Now again. |
| `resume_unavailable` | “Run Now did nothing. Run {id} stopped at its time limit but cannot be resumed safely. No new run was started and nothing was changed. {Reason sentence}” | Link “View run {id}”. Then, depending on `reason`: for `snapshot_unavailable`, `snapshot_unreadable`, `snapshot_inadmissible`, `checkpoint_unrecognized` and `terminal_timestamp_contradiction`: “While run {id} is the oldest run stopped this way, Run Now will keep refusing. To unblock Run Now, you can discard run {id}. The schedule is not affected.” and the button “Discard run {id}” (see “Run Now — Discarding a Run That Cannot Be Resumed”). For `recheck_at_write` use only the sentence in the reason table, with no refusal-will-continue claim and no button. For an unknown reason: “While run {id} is the oldest run stopped this way, Run Now may keep refusing. Open the run to see whether it can be discarded. The schedule is not affected.” with no button. Dry Run stays available. |
| 503 | “Run Now did nothing. YuHaul can't accept a run right now. It may be starting up or shutting down. Nothing was started or resumed. Try again in a minute.” | “View runs” link. |
| Other server error, or no response | “Could not confirm whether a run started or resumed. Check Runs before pressing Run Now again.” | “View runs”. No automatic retry (existing start-uncertainty rule, which this reuses). |

`resume_unavailable` reason sentences (the `{Reason sentence}` above):

| `reason` | Sentence |
|---|---|
| `snapshot_unavailable` | “Its saved settings are missing.” |
| `snapshot_unreadable` | “Its saved settings cannot be read.” |
| `snapshot_inadmissible` | “Its saved settings cannot be used safely.” |
| `checkpoint_unrecognized` | “Its saved progress point is not recognized.” |
| `terminal_timestamp_contradiction` | “Its saved record is contradictory: it has a completion time but is marked interrupted.” |
| `recheck_at_write` | “Its saved state changed while Run Now was checking it. Check the run, then press Run Now again if that is still what you want.” |
| anything else | “The reason is not available in this version of the interface.” |

No refusal copy promises that the run can be fixed, that YouTube state is unchanged, or that waiting will resolve a `resume_unavailable` refusal. Discarding removes the block; it does not repair the run. “Nothing was changed” is only used where the server contract guarantees a refusal changes nothing.

**On Run Detail — interrupted run.** Applies only when the saved run is a manual Run Now run, `interrupted`, and the API reports that the interruption cause is the time limit. If the API does not report the cause (`interrupt_cause` null or absent), use the generic “Run interrupted.” row and make no resume promise.

- Heading status: “Run interrupted — time limit reached.” Keep “Last recorded phase: {phase label}” and the recorded counts.
- Explanation: “Work done up to this point is saved. Pressing Run Now continues the oldest run stopped this way. This run continues only if it is the oldest and can be resumed safely.” Add a link “Go to Overview” to where Run Now is. Do not add a Resume button.
- When the run read says this run is the discardable run (BR-017 AC22), replace the explanation above with the unusable-run text and the Discard control defined in “Run Now — Discarding a Run That Cannot Be Resumed”. This applies to all five unusable reasons.
- Do not say it “will resume”, “resumes next”, or “resumes automatically”. The UI cannot know whether it is the oldest or whether a guarded target blocks it.
- A run interrupted by shutdown, process loss, or any other cause, a scheduled run, a legacy run, a failed run, and a simulation do not get this text.

**Accessibility.** Target WCAG 2.2 AA. Refusal and uncertain messages are inline text with a visible “Run Now did nothing.” or equivalent prefix, not color or an icon alone (SC 1.4.1). `role="alert"` announces the refusal once without stealing focus (SC 4.1.3); the resumed line on Run Detail is part of the existing polite progress region, announced once. The run link is keyboard operable with visible, unobscured focus (SC 2.1.1, 2.4.7, 2.4.11), and its text names the run (“View run 30”, SC 2.4.4). The message wraps at 320 CSS px with no clipped text (SC 1.4.10). The message persists, so there is no time limit on reading it (SC 2.2.1). Run Now is not disabled by a refusal; during the pending request it follows the existing “Starting run…” rule.

**Acceptance observations:** With a real server, press Run Now with: a time-limit-interrupted run (resumed, same id, named, not a new run, Run Detail heading focused); two such runs (oldest named, the other unchanged); an active run (`production_run_active` copy and link); an unusable candidate for each closed reason plus an unknown reason (mapped sentence, no raw value, link to the run, no new run); startup recovery or shutdown (503 copy); a dropped connection (uncertain copy, no auto repeat). On Run Detail, check the interrupted copy appears only for a time-limit-interrupted manual run, reload drops the resumed line but not the status, and screen-reader and 320 px checks pass.

**Decision and capability gaps.** Rejected: a toast (disappears, no link), an Overview-only banner on success (the run page is where progress lives), and a Resume button on Run Detail (a press would act on the oldest candidate, not necessarily the one on screen, so a per-run button would mislead). Gaps, not resolved here: (1) the run API may not expose the interruption cause, which the Run Detail interrupted text needs (closed in a016744: the run API exposes `initiated_by` and `interrupt_cause`); (2) there is no saved “resumed” marker, so the resumption line is transient; (3) a candidate that stays unusable blocks all new runs through Run Now and the product offers the person no way to clear it, which is a recovery capability the requirements owner would need to decide; (4) 503 has no code to separate startup recovery from shutdown. Gap (1) is closed; gaps (2) and (4) remain. Gap (3) is answered in design by BR-017 AC13–21 and “Run Now — Discarding a Run That Cannot Be Resumed” below, pending implementation and the API facts listed there. Implementation is in a016744 (Overview refusal as persistent alert, Run Detail line and time-limit text); accessibility and browser behavior are unverified.

#### Run Now — Discarding a Run That Cannot Be Resumed

**Status and scope (2026-11-10, amended 2026-11-10 after the stop-run decisions):** Design for [BR-017](/docs/requirements/requirements/br-017-manual-run-initiation.md) AC13–AC22. Not implemented. **Update 2026-12-09:** Shipped in v1.1.0 (PR #4). Evidence: `POST /api/runs/{id}/discard` and `DiscardRunControl` are in the `v1.1.0` tree. The status above is kept as written. It answers capability gap (3) above, extends “Run Now — Resume After a Time Limit”, and reuses US-009. It adds one control, one confirmation dialog and one acknowledgement. It adds no Resume or bulk action. Ending an active run is a different action: see “Stop an Active Run”.

**Walkthrough:** The administrator presses Run Now. Overview says run 30 stopped at its time limit, its saved settings are missing, and Run Now will keep refusing. Beside the link “View run 30” is the button “Discard run 30”. The administrator presses it. A dialog states that run 30 will be marked failed and never resumed, that its unfinished videos go to the deferred queue for the next run, and that nothing is sent to YouTube. They choose “Discard run 30”. The page then says run 30 is failed and its unfinished videos are in the deferred queue for the next run. The next Run Now press resumes the next stopped run, or starts a new run that processes the deferred videos. The same control is on run 30's own page, so the administrator can also discard it without first being refused. Observable success: the person can tell which run was discarded, that it will never run again, where its videos went, and that YouTube was not touched.

**Naming rule (two actions once shared the word “Discard”).** The deferred queue's button was renamed “Dismiss” on 2026-11-10. It removes one queue item and keeps the existing dialog “Dismiss this deferred item?”. The run action discards a whole run. To keep them apart:

- The run action is always labeled with the run: “Discard run {id}”. The bare word “Discard” is never used for it, in the button, dialog, toast or announcement.
- It never appears in the Errors view or inside a queue row. “Dismiss” is the only verb for a queue item, and “Discard” is the only verb for a run.
- The run dialog says “deferred queue” for the videos. It never says “dismiss”, and never “Error Queue”.
- The route editor's “Discard changes” and “Discard unsaved changes?” are unrelated and unchanged.

**Where the control appears.** Two places, one label. Both are driven by the discardable fact (AC22), not by the reason.

1. *Run Now refusal on Overview.* Inside the `resume_unavailable` message, next to “View run {id}”, for all five unusable reasons: `snapshot_unavailable`, `snapshot_unreadable`, `snapshot_inadmissible`, `checkpoint_unrecognized` and `terminal_timestamp_contradiction`. [BR-017](/docs/requirements/requirements/br-017-manual-run-initiation.md) AC11 says every press refused for an unusable run names a run the user can discard. For `recheck_at_write` and unknown reasons, show no button, only “View run {id}”: the run's own page shows the control if the run is discardable at that moment.
2. *Run Detail.* Whenever the run read says this run is the discardable run (AC22). This covers all five reasons. Place it in the interrupted-run explanation, replacing the sentence “This run continues only if it is the oldest and can be resumed safely.” Added text: “Run {id} cannot be resumed. {Reason sentence} Run Now will keep refusing until run {id} is discarded.” then the button “Discard run {id}”. Use the reason sentence for the five reasons from the `resume_unavailable` table when the read gives the cause. When it does not, use: “Its saved data cannot be used to continue it safely.” If the read does not say the run is discardable, or says it is not, show no control and no refusal promise.

The button is a normal secondary button with a text label. It is not shown in run lists. At most one run shows it at a time. A stale page can show it for a run that is no longer discardable; the server rechecks when the discard is carried out (AC13) and the person then sees a refusal. The UI never infers discardability from run age, status or interruption cause.

**Confirmation dialog.** Opens when the button is pressed. Nothing is sent until the person confirms. A modal dialog, not a toast or inline toggle.

- Title: “Discard run {id}?”
- Opening line: “Run {id} stopped at its time limit and cannot be resumed. {Reason sentence}”
- Facts, as a list, in this order:
  - “Run {id} will be marked failed. It will never be resumed.”
  - “Its unfinished videos will be put in the deferred queue. The next new run, from Run Now or the schedule, will process them automatically.”
  - “Nothing is sent to YouTube. Playlist additions already recorded stay recorded. An addition whose outcome could not be confirmed stays marked as unconfirmed and still blocks a repeat.”
  - “This cannot be undone.”
- Closing line: “Discarding does not start a run. After this, Run Now continues the next stopped run, or starts a new run if none is left. The deferred videos wait until a new run starts. The schedule is not affected.”
- Buttons: “Discard run {id}” (confirm, destructive styling plus text) and “Keep run {id}” (cancel).
- Behavior: initial focus is on “Keep run {id}”. Escape, “Keep run {id}”, and clicking outside the dialog all close it and change nothing. Focus returns to the “Discard run {id}” button. The confirm button is never the default action of Enter.
- While the request is pending: confirm button reads “Discarding run {id}…”, both buttons are disabled, the dialog stays open and is marked busy. A second press cannot be sent.

**Acknowledgement after a successful discard.** A persistent inline message, not a toast, with a “Discarded:” text prefix, at the top of the page where the person acted (below the Overview header, or at the top of Run Detail above the status region). It replaces the refusal message when on Overview.

“Discarded: run {id} is now marked failed and will not be resumed. Its unfinished videos are in the deferred queue, and the next new run will process them automatically. Nothing was sent to YouTube. Press Run Now to continue with the next stopped run, or to start a new run.”

Links: “View deferred queue” (the Deferred tab of Errors) and, when not already on it, “View run {id}”. Announce once with `role="status"`. Because the discard control disappears, move focus to this message (programmatic focus, no scroll jump past it). It stays until dismissed, until Run Now is pressed, or until the person leaves the page. On Run Detail the page re-reads the run: its status changes to “Run failed — discarded by user.” (see the comparison in “Mark a Legacy Run as Ended”) and shows the saved reason. The saved reason is server-written and API-vetted; show it as the existing failed-run row does, and never raw text. Run history and Run Detail show that reason so a discarded run can be told from one that failed alone (AC16). Run Now stays available throughout and is never started or resumed by the discard.

**Refusals.** Each says the run was not discarded and nothing was changed, as AC20 guarantees, except the unconfirmed case. The UI branches on status and machine code, never message text. The dialog stays open for refusals the person may retry; for the others it closes and the message appears as a persistent inline `role="alert"` message with the prefix “Discard did nothing.”, no focus move, and the page re-reads the run so the control disappears when no longer valid. A refusal never starts or resumes any run.

| Case | Dialog | Message |
|---|---|---|
| Run does not exist | closes | “Discard did nothing. Run {id} was not found. Nothing was changed.” Link “View runs”. |
| Run already `failed` or `completed`, including already discarded | closes | “Discard did nothing. Run {id} has already ended, so it was not discarded again. Nothing was changed.” Link “View run {id}”. |
| Not the discardable run | closes | “Discard did nothing. Run {id} cannot be discarded now. Only the run that is blocking Run Now can be discarded, and run {id} is not that run. Its state may have changed. Nothing was changed.” Links “View run {id}” and “Go to Overview”. |
| Production run active | stays open | “Discard did nothing. A production run is already running. Run {id} was not discarded and nothing was changed. Wait for it to finish, then try again.” “View run” link when known, else “View runs”. |
| 503: startup recovery or shutdown | stays open | “Discard did nothing. YuHaul can't discard a run right now. It may be starting up or shutting down. Nothing was changed. Try again in a minute.” “View runs”. |
| Save failed; run stays interrupted | stays open | “Discard did nothing. Run {id} could not be saved as discarded, so it is still interrupted and nothing was changed. You can try again.” |
| Other error, or no response | closes | “Could not confirm whether run {id} was discarded. Open the run to check its status before trying again.” Link “View run {id}”. No automatic retry. The saved state is either fully discarded or unchanged, never a mixture (AC15). |

Where the dialog stays open, the message appears inside it with `role="alert"` and the buttons re-enable. A repeated or double-submitted discard is refused as “already ended”, and the person sees the one result.

**Accessibility.** Target WCAG 2.2 AA. The dialog is modal with an accessible name (“Discard run {id}?”) and description (the opening line and facts); focus is trapped, moves in on open, and returns to the trigger on cancel (SC 2.4.3, 2.1.2 no trap because Escape exits). Every control's visible label contains the run id, so voice and screen-reader users hear which run (SC 2.5.3, 2.4.6). The destructive button is marked by its text, not color alone (SC 1.4.1). Status messages use `role="status"`; errors use `role="alert"` without stealing focus (SC 4.1.3); the one intended focus move is to the acknowledgement after the trigger is removed. Buttons and links meet target size (SC 2.5.8), focus is visible and unobscured (SC 2.4.7, 2.4.11), and the dialog and messages reflow at 320 CSS px with no clipped copy (SC 1.4.10). Messages persist, so reading is not time-limited (SC 2.2.1). Reduced motion needs no animation.

**Acceptance observations:** With a real server and an unusable oldest run: the control appears in the refusal and on Run Detail with matching labels; the dialog names the run and states the four facts; cancelling by each route changes nothing and returns focus; confirming shows the pending state, then the acknowledgement; Run Detail shows “Run failed.” with the reason and the Deferred tab lists the run's videos as pending and eligible now. Press Run Now afterwards and see the next run resumed or a new run started that processes them. Check the control on Run Detail for each of the five reasons, every refusal row, a double submit, a dropped connection, a usable or younger unusable run (no control), and keyboard, screen-reader and 320 px passes. “Discard run {id}” and “Dismiss” are never confusable in label, dialog or announcement.

**Capability gaps and limits.** (1) AC22 gives Run Detail the discardable fact. The 409 `resume_unavailable` response still gives only `run_id` and `reason`, so the Overview button follows the five-reason rule above; if the response also carries the discardable fact, use that instead. (2) AC22 says whether a run is discardable, not why. If the run read omits the cause, Run Detail uses the generic sentence above. (3) No discard endpoint, error codes or reason text exist yet; the table above names cases by meaning (AC20) and the architect defines the codes. (4) The count of unfinished videos is not known to the UI, so the dialog does not state a number; add one only if the API supplies it. (5) The 503 case still cannot separate startup recovery from shutdown. No code, browser or accessibility verification is claimed.

**Deferred rows handed over by a discard or a stop.** Each such video has one pending deferred item with no waiting time. On the Deferred tab, show its reason with the stored-reason label “Discarded by user” or “Stopped by user”, followed by “ — run {id}” when the response names the run, and its next-eligibility indicator as “Eligible for the next run”. Use the API-vetted reason, never raw text; if the reason is not one of the six stored reasons, use “Waiting for the next run.” A row created by the re-queue action ([BR-037](/docs/requirements/requirements/br-037-requeue-stranded-videos.md) AC6) shows the reason “Re-queued by user” and, while it has no waiting time, the eligibility “Eligible for the next run”. If a run has since claimed it and deferred it again, the stored reason is still “Re-queued by user”: the row then shows the API's current eligibility text and adds “Not eligible yet.” to the reason cell (see the known limitation in “Re-queue Stranded Videos and the Paged Deferred Tab”). This label is never shown for quota, authorization, stop or discard reasons that are stored as such. These rows keep the existing “Dismiss” and manual retry controls. Dismissing one keeps the existing copy “It will not be retried”, which is true: the video then waits for nothing.

#### Stop an Active Run

**Status and scope (2026-11-10):** Design for [BR-035](/docs/requirements/requirements/br-035-stop-active-run.md) AC1–AC21. Not implemented. **Update 2026-12-09:** Shipped in v1.1.0 (PR #4). Evidence: `POST /api/runs/{id}/stop` and `StopRunControl` (“Stop run {id}”) are in the `v1.1.0` tree. The status above is kept as written. It reuses US-009 and extends “Run Now — Recorded Progress and Closure”. It adds one control, one confirmation dialog, one acknowledgement, a “Stopping” state and a “Stopped by user” final status. It adds no Pause, Resume or Undo.

**Walkthrough:** Scheduled run 41 is adding videos to playlists. The administrator opens run 41 and presses “Stop run 41”. A dialog says run 41 will stop and never be resumed, that it will show as “Stopped by user” and not as failed, that its unfinished videos go to the deferred queue for the next run, and that nothing more is sent to YouTube. They choose “Stop run 41”. The page says run 41 is stopping, and the status reads “Stopping” rather than “Running”. A short time later the status reads “Stopped by user”, and the page says its unfinished videos are in the deferred queue. Run Now becomes available again. An addition that was already sent without an answer still shows as unconfirmed. Observable success: the person can tell that the stop was accepted, that the run is not yet finished stopping, when it has settled, and that a stop is not a failure.

**Words used.** Control: “Stop run {id}”. In progress: “Stopping”. Final: “Stopped by user”. The verb “stop” is only for an active run. It is never used for an interrupted run, for the time limit, or for shutdown; those keep “interrupted”. “Stopped by user” is never shown as “failed”, “cancelled” or “aborted”.

**Where the control appears.** On every surface that presents an active run, one button per run per view, labeled with the run's id:

- Run Detail: in the persistent status region, after the status line and counts.
- Overview: in the latest-run panel when that run is active, next to “Run in progress” and “View run”. A run shown in that panel does not repeat the button in the activity feed.
- Run List and Overview activity feed: in the row of an active run.

It applies to any active run: manual, scheduled, queue retry, a run being resumed by Run Now or by startup recovery, and dry run, replay and backtest. It is shown only while the saved status says the run is running and the run read says `executing` is true (the server is actually executing it; an absent `executing` shows no Stop). It is not shown for an interrupted run that is not executing (including a discardable run), for a completed, failed or stopped run, or for any run whose `endable` fact is true (a stuck legacy run that is marked running but is not executing; see “Mark a Legacy Run as Ended”). A run with `endable` true is never presented as running normally, never gets “Run in progress”, and does not keep Run Now unavailable. The UI does not decide whether a run is really executing; the server decides at the moment of the press (AC18) and the person sees a refusal if the state has moved on.

**Confirmation dialog — production run** (manual, scheduled, queue retry, or a run being resumed). Modal, opened by the button. Nothing is sent until the person confirms.

- Title: “Stop run {id}?”
- Opening line: “Run {id} is {run kind} and is running now.” where {run kind} is “a Run Now run”, “a scheduled run”, “a queue retry run” or “a run being resumed”.
- Facts, as a list, in this order:
  - “Run {id} will stop and will never be resumed. It will be shown as “Stopped by user”, not as failed.”
  - “Its unfinished videos will be put in the deferred queue. The next new run, from Run Now or the schedule, will process them automatically.”
  - “No new request is sent to YouTube after you confirm. A playlist addition that was already sent and has no answer yet will be shown as unconfirmed and will not be sent again automatically.”
  - “Results saved so far are kept. This cannot be undone.”
- Closing line: “Stopping can take a moment while the run saves its work.”
- Buttons: “Stop run {id}” (confirm, destructive styling plus text) and “Keep run {id} running” (cancel).

**Confirmation dialog — simulation** (dry run, replay or backtest). Same structure and behavior.

- Title: “Stop run {id}?”
- Opening line: “Run {id} is {a dry run | a replay | a backtest} and is running now. It makes no changes to your playlists.”
- Facts:
  - “Run {id} will stop and will never be resumed. It will be shown as “Stopped by user”.”
  - “Results saved so far stay visible and are marked incomplete.”
  - “Nothing is added to the deferred queue, and no queue item or playlist is changed.”
  - “No new request is sent to YouTube after you confirm. This cannot be undone.”
- Buttons: “Stop run {id}” and “Keep run {id} running”.

**Dialog behavior (both).** Initial focus is on “Keep run {id} running”. Escape, that button and clicking outside the dialog close it and change nothing; focus returns to the “Stop run {id}” button. Enter on the confirm button is never a default. While the request is pending, the confirm button reads “Stopping run {id}…”, both buttons are disabled, the dialog stays open and is marked busy, and a second press cannot be sent.

**Acknowledgement.** When the server accepts the stop, close the dialog and show a persistent inline `role="status"` message with the prefix “Stopping:”, at the top of the page where the person acted (below the Overview header, or at the top of Run Detail above the status region). Move focus to this message, because the button is replaced.

“Stopping: run {id} is stopping and will never be resumed. It is not stopped yet. The status will change to “Stopped by user” when it has finished saving.”

Link “View run {id}” when not already on it. The message stays until dismissed or the page is left. It does not claim that videos are already in the deferred queue; that is said only after the run settles.

If the server says the run is already stopping or already stopped (a repeated or double stop), it is not a refusal. Show, with the same prefix and no alert role: “Stopping: run {id} is already stopping.” or “Run {id} is already stopped by user.” Both link “View run {id}”.

**The “Stopping” state.** From acceptance until the run settles:

- Status line on Run Detail: “Stopping — {phase label}. Run {id} has been told to stop and is saving its work.” Never “Running”, “Completed” or “Failed”.
- The Stop button is replaced by plain text “Stopping run {id}…”. No other run control appears.
- Run List row, Overview latest-run panel and activity feed: status “Stopping”. Overview Run Now area: “Run {id} is stopping” with a “View run” link; Run Now stays unavailable until the saved status reaches a final state.
- Keep the five-second saved read; a saved final state replaces this state. No percent, ETA or time-based claim, and no “stuck” claim.
- If saved reads fail, show the existing “Could not refresh status…” copy with “Last known status: Stopping”. Do not claim the run has stopped.

**Final status: “Stopped by user”.**

- Badge and run list status text: “Stopped by user”, in a neutral status style with a stop-square icon and the text. It is not the failed, completed or interrupted style and is not shown in an error color. Add a token only if none of the existing neutral status styles fits.
- Run List: the status filter gains “Stopping” and “Stopped by user”, kept separate from “Failed”, “Completed” and “Interrupted”. Overview totals and run statistics never count a stopped run as failed or completed.
- Run Detail status line, production run: “Run stopped by user. Last recorded phase: {phase label}.” followed by “Run {id} will not be resumed. Its unfinished videos are in the deferred queue, and the next new run will process them automatically.” with the link “View deferred queue”. Recorded counts and evidence stay inspectable.
- Run Detail status line, simulation: “Run stopped by user. Last recorded phase: {phase label}. Results are incomplete because the run was stopped.” No deferred-queue sentence.
- A stopped simulation with no result rows shows “No results were recorded before the run was stopped.” It does not use the completed-dry-run selector explanation, and never says nothing matched.
- A playlist addition that was sent with no answer keeps the existing “Playlist outcome unknown” presentation. Stopping does not add, hide or reclassify it.
- Deferred rows handed over by the stop follow “Deferred rows handed over by a discard or a stop” above.

**Refusals.** Prefix “Stop did nothing.” Each says nothing was changed and no YouTube call was made, as AC18 guarantees. The UI branches on status and machine code, never message text. Where the dialog closes, the message appears as a persistent inline `role="alert"` on the page, with no focus move, and the page re-reads the run so the button disappears if no longer valid.

| Case | Dialog | Message and links |
|---|---|---|
| Run does not exist | closes | “Stop did nothing. Run {id} was not found. Nothing was changed.” “View runs”. |
| Run already ended (`completed` or `failed`, or ended by itself first) | closes | “Stop did nothing. Run {id} has already ended, so there is nothing to stop. Nothing was changed.” “View run {id}”. |
| Run is not active (interrupted and not executing; startup recovery has not yet started resuming it) | closes | “Stop did nothing. Run {id} is not running, so there is nothing to stop. Nothing was changed.” “View run {id}”. If the run read says it is the discardable run, add: “It cannot be resumed. You can discard it from its run page.” |
| Shutdown has begun | stays open | “Stop did nothing. YuHaul is shutting down, so run {id} was not stopped. Nothing was changed. The shutdown will interrupt the run, and you can stop it again once it is running again.” “View runs”. |
| 503 without a shutdown code | stays open | “Stop did nothing. YuHaul can't accept a stop right now. It may be shutting down. Nothing was changed. Try again in a minute.” “View runs”. |
| Other error, or no response | closes | “Could not confirm whether run {id} was stopped. Open the run to check its status. If it is still running, you can press Stop again; stopping twice has the same result as stopping once.” “View run {id}”. No automatic retry. |

In the “stays open” rows the message appears inside the dialog with `role="alert"` and the buttons re-enable. A run that ends by itself at the same moment as the press gets one of the first three rows, or the stop takes effect; the page never shows a mixture (AC21). The refusal never starts, resumes or changes any other run.

**Accessibility.** Target WCAG 2.2 AA. The dialog is modal with an accessible name (“Stop run {id}?”) and description (opening line and facts); focus is trapped, moves in on open, and returns to the trigger on cancel; Escape exits (SC 2.4.3, 2.1.2). Every control's visible label contains the run id (“Stop run 41”), so more than one stop button on a list is distinguishable (SC 2.5.3, 2.4.6). The destructive button is marked by its text, not color alone, and “Stopped by user” is text plus icon, not color alone (SC 1.4.1). “Stopping” and the final state are announced politely once each (`role="status"`, SC 4.1.3); polls, counts and timestamps are not announced. Refusals use `role="alert"` without stealing focus; the one intended focus move is to the acknowledgement after the trigger is replaced. Buttons and links meet target size (SC 2.5.8), including inside compact list rows. Focus is visible and unobscured (SC 2.4.7, 2.4.11). Dialog and messages reflow at 320 CSS px with no clipped copy and no hidden Stop button in list rows (SC 1.4.10). Messages persist (SC 2.2.1). Reduced motion needs no animation.

**Acceptance observations:** With a real server, stop each run kind (Run Now, scheduled, queue retry, resumed, dry run, replay, backtest) from Run Detail and, where shown, from Overview and the Run List. Check: the dialog differs for production and simulation; cancelling by each route changes nothing and returns focus; confirming shows the pending state, the acknowledgement and then “Stopping” until the saved status changes to “Stopped by user”; the final status is not styled or counted as failed or completed; the status filter finds it; a production stop says the unfinished videos are in the deferred queue and the Deferred tab shows them as eligible now; a stopped simulation says its results are incomplete and the Deferred tab is unchanged; an addition sent without an answer still shows as unconfirmed; and the schedule is unaffected. Check every refusal row, a double press, a dropped connection, a stop pressed as the run ends, a stop during startup recovery, and keyboard, screen-reader and 320 px passes. Run Now is unavailable while the run is stopping and available after it has stopped.

**Capability gaps and limits.** (1) No stop endpoint, statuses or error codes exist yet. “Stopping” and “Stopped by user” are design labels for states the run API must expose; the architect defines the values. The UI branches on them, never on message text. (2) The UI cannot tell “already stopping” and “already stopped” from a refusal unless the response distinguishes them (AC20). (3) The response cannot yet separate shutdown from other 503 causes; the fallback row covers it. (4) The UI does not know how many videos were handed over, so no count is shown. (5) The run read does not yet say whether an addition is unconfirmed because of a stop; the existing per-video evidence presentation is used. (6) Whether the Overview activity feed and Run List rows are tall enough for a safe Stop button at 320 px is untested; if not, keep the button on Run Detail and Overview only and show a “View run {id}” link in rows. No code, browser or accessibility verification is claimed.

#### Mark a Legacy Run as Ended

**Status and scope (2026-11-11):** Design for [BR-036](/docs/requirements/requirements/br-036-mark-legacy-run-as-ended.md) AC1–AC12. Implemented 2026-11-11 (see [ARS-016 §9](/docs/architecture/spec/ars-016-mark-legacy-run-as-ended.md#9-implementation-record-and-deviations)); browser and accessibility verification pending. **Update 2026-12-09:** Shipped in v1.1.0 (PR #4). Evidence: `POST /api/runs/{id}/end` and `EndLegacyRunControl` are in the `v1.1.0` tree; this does not record the pending browser and accessibility verification. The status above is kept as written. It reuses US-009. It adds one control on Run Detail, one confirmation dialog, one acknowledgement, and a display for a run ended this way. It adds nothing to Overview, run lists or queues.

**Walkthrough:** The administrator opens run 14. It is saved as running, but nothing is executing it, and it was created by an older version of YuHaul. Run Detail says so, says it cannot be resumed and will not end by itself, and offers “Mark run 14 as ended”. A dialog says run 14 will be marked failed, its unfinished videos will not be processed and can be re-queued afterwards from the Deferred tab, and nothing else changes. They confirm. The page says run 14 is marked failed, and its status reads “Run failed — marked as ended by user (legacy run)”, with its saved results unchanged. Observable success: the person can tell that this run was ended by them, that it did not fail by itself and was not discarded or stopped, and that its videos were left unprocessed.

**The three run-ending actions use different words.** They apply to different runs and do different things to the unfinished videos. Never use one action's label, verb or final status for another.

| | Stop | Discard | Mark as ended |
|---|---|---|---|
| For | A run that is executing now | A time-limit run that cannot be resumed | A legacy run stuck as running or interrupted |
| Button | “Stop run {id}” | “Discard run {id}” | “Mark run {id} as ended” |
| Final status line | “Run stopped by user.” | “Run failed — discarded by user.” | “Run failed — marked as ended by user (legacy run).” |
| Unfinished videos | Deferred queue, next new run processes them | Deferred queue, next new run processes them | Not processed, not added to any queue |
| Counted as | Stopped, not failed | Failed | Failed |

The word “ended” is only used for this action's button and status. “End run”, “Stop” and “Discard” are never used for it.

**Where the control appears.** On Run Detail only, in the status region after the status line, and only when the run read says `endable` is true (BR-036 AC12). It is not shown on Overview, in run lists, or for any run whose `endable` is false or missing. The UI never infers it from status, run age or version. A stale page can show it after the run stopped being endable; the server rechecks when the action is carried out (AC2) and the person sees a refusal.

**What Run Detail shows for an endable run.** It replaces the normal progress and interrupted text for that run. Show no “Running — {phase label}”, no progress claim, no Stop button and no “Run Now continues this run” text.

- Saved status running: status line “Marked as running — nothing is executing it.”
- Saved status interrupted: status line “Run interrupted.”
- Then, for both: “Run {id} was created by an older version of YuHaul and cannot be resumed. It will not end by itself. Last recorded phase: {phase label}. Work saved so far is kept.” Keep the recorded counts and evidence inspectable.
- Then: “You can mark it as ended. That marks it failed and leaves its unfinished videos unprocessed.” and the button “Mark run {id} as ended”.

**Confirmation dialog.** Modal, opened by the button. Nothing is sent until the person confirms.

- Title: “Mark run {id} as ended?”
- Opening line: “Run {id} was created by an older version of YuHaul. Its saved status is {running | interrupted}, but nothing is executing it and it cannot be resumed.”
- Facts, as a list, in this order:
  - “Run {id} will be marked failed. It will never be resumed.”
  - “Its unfinished videos will not be processed. Unlike stopping or discarding a run, this does not add them to the deferred queue or the Error Queue. You can re-queue them afterwards from the Deferred tab.”
  - “Nothing else changes. Its saved results, playlist records, send guards and queue items stay as they are. A playlist addition whose outcome could not be confirmed stays marked as unconfirmed. Nothing is sent to YouTube.”
  - “This cannot be undone.”
- Closing line: “This does not start or resume any run. The schedule is not affected.”
- Buttons: “Mark run {id} as ended” (confirm, destructive styling plus text) and “Keep run {id} as it is” (cancel).
- Behavior: initial focus is on “Keep run {id} as it is”. Escape, that button and clicking outside close the dialog and change nothing; focus returns to the “Mark run {id} as ended” button. Enter is never a default on the confirm button. While pending, the confirm button reads “Marking run {id} as ended…”, both buttons are disabled, the dialog is marked busy, and a second press cannot be sent.

**Acknowledgement.** On success, close the dialog and show a persistent inline `role="status"` message with the prefix “Marked as ended:” at the top of Run Detail, above the status region. Move focus to it, because the button disappears.

“Marked as ended: run {id} is now marked failed. You ended it as a legacy run, and it will not be resumed. Its unfinished videos were not processed and were not added to any queue. Nothing was sent to YouTube. Their videos can be re-queued later from the Deferred tab.”

Links “View runs” and “Go to the Deferred tab”. It stays until dismissed or the page is left. The page then re-reads the run and shows the display below.

**Run Detail display of a run ended this way.** The saved status is failed. When the run read carries the machine reason for this action (a stand-in for “ended by user (legacy run)”; the UI branches on that value, never on message text):

- Status line: “Run failed — marked as ended by user (legacy run).”
- Explanation: “You marked this run as ended. It did not fail by itself. Its unfinished videos were not processed and were not added to any queue. Its saved results, queue items and playlist records were not changed. Nothing was sent to YouTube.”
- Keep “Last recorded phase: {phase label}” and the recorded counts and evidence inspectable. An unconfirmed playlist addition keeps its existing “Playlist outcome unknown” presentation.
- No “Mark as ended”, Stop, Discard or Resume control. No deferred-queue sentence.
- A run list row for it shows status “Failed” and, below it, “Ended by user (legacy run)”. It counts as failed.

For comparison, a discarded run reads “Run failed — discarded by user.” with its API-vetted reason and the deferred-queue sentence from the Discard acknowledgement. A run that failed by itself keeps the existing “Run failed.” row with its API-vetted reason and no “by user” wording. If the run read does not carry a machine reason that identifies the cause, show “Run failed.” and the API-vetted reason as text, and make no claim about who ended it.

**Refusals.** Prefix “Mark as ended did nothing.” Each says nothing was changed and no YouTube call was made, as AC9 guarantees, except the unconfirmed case. The UI branches on status and machine code, never message text. Where the dialog closes, the message appears as a persistent inline `role="alert"` message at the top of Run Detail, with no focus move, and the page re-reads the run so the button disappears if no longer valid. A refusal never starts, resumes or changes any run.

| Case | Dialog | Message and links |
|---|---|---|
| Run does not exist | closes | “Mark as ended did nothing. Run {id} was not found. Nothing was changed.” “View runs”. |
| Run is not a legacy run (created by the current version) | closes | “Mark as ended did nothing. Run {id} is not an older-version run, so it cannot be marked as ended. Nothing was changed.” “View run {id}”. |
| Run is a dry run, replay or backtest | closes | “Mark as ended did nothing. Run {id} is {a dry run | a replay | a backtest}, so it cannot be marked as ended. Nothing was changed.” “View run {id}”. |
| Run already ended (`completed`, `failed`, stopped by user, discarded, or already marked as ended) | closes | “Mark as ended did nothing. Run {id} has already ended. Nothing was changed.” “View run {id}”. |
| Run is executing now | closes | “Mark as ended did nothing. Run {id} is running now, so it cannot be marked as ended. Nothing was changed. To end a running run, use “Stop run {id}”.” “View run {id}”. |
| A production run is active | stays open | “Mark as ended did nothing. A production run is running, so run {id} was not marked as ended. Nothing was changed. Wait for it to finish or stop it, then try again.” “View runs”. |
| Startup recovery in progress | stays open | “Mark as ended did nothing. YuHaul is starting up and recovering runs, so run {id} was not marked as ended. Nothing was changed. Try again in a minute.” |
| Shutdown has begun | stays open | “Mark as ended did nothing. YuHaul is shutting down, so run {id} was not marked as ended. Nothing was changed. Try again after it has started again.” |
| 503 without a code for the two cases above | stays open | “Mark as ended did nothing. YuHaul can't mark a run as ended right now. It may be starting up or shutting down. Nothing was changed. Try again in a minute.” |
| Save failed; run keeps its earlier status | stays open | “Mark as ended did nothing. Run {id} could not be marked as ended, so it keeps its earlier status ({running | interrupted}). Nothing was changed. You can try again.” |
| Other error, or no response | closes | “Could not confirm whether run {id} was marked as ended. Open the run to check its status. If it is not marked failed, you can try again; doing it twice has the same result as doing it once.” “View run {id}”. No automatic retry. |

Where the dialog stays open, the message appears inside it with `role="alert"` and the buttons re-enable. A double submit or a repeat in a stale tab is answered “has already ended” and leaves the one result (AC10).

**Accessibility.** Target WCAG 2.2 AA. The dialog is modal with an accessible name (“Mark run {id} as ended?”) and description (the opening line and facts); focus is trapped, moves in on open and returns to the trigger on cancel; Escape exits (SC 2.4.3, 2.1.2). Every control's visible label contains the run id (SC 2.5.3, 2.4.6). The destructive button and the status “Run failed — marked as ended by user (legacy run).” are conveyed by text, not color alone (SC 1.4.1). Status messages use `role="status"` and errors `role="alert"` without stealing focus (SC 4.1.3); the one intended focus move is to the acknowledgement after the trigger disappears. Targets, focus visibility and 320 CSS px reflow follow the Discard and Stop sections (SC 2.5.8, 2.4.7, 2.4.11, 1.4.10). Messages persist (SC 2.2.1).

**Acceptance observations:** With a real server and a run-14-shaped version-0 run saved as running, and a second saved as interrupted: Run Detail shows the legacy text and the button for each, with no “Running” claim, no Stop button and no resume promise; a run with `endable` false (a current-version run, a simulation, any run while a production run is active) shows no button. The dialog names the run, says it will be marked failed and that unfinished videos will not be processed; cancelling by each route changes nothing and returns focus. Confirming shows the pending state, then the acknowledgement, then the ended display, with videos, queues and unconfirmed additions unchanged. Compare the final status of an ended, a discarded, a stopped and a self-failed run: all four read differently. Check every refusal row, a double submit, a dropped connection, a production run started between showing and confirming, and keyboard, screen-reader and 320 px passes. Run Now is available afterwards and never resumes the ended run.

**Capability gaps and limits.** (1) No endpoint, error codes or machine reason for this action exist yet. The refusal table names cases by meaning (AC9); the architect defines the codes. The status line depends on a machine reason that identifies “ended by user (legacy run)” and, for the comparison, “discarded by user”; without it the UI shows only “Run failed.” and the vetted reason. (2) The 503 causes are not separable today; the fallback row covers them. (3) `endable` is specified on run reads (AC12); until it exists the control is not shown. (4) The UI cannot show a count of unprocessed videos, so none is stated. (5) Overview and run lists use the same read, so they must also stop treating an `endable` run as running; this is stated in “Stop an Active Run” but not browser-checked. No code, browser or accessibility verification is claimed.

#### Videos — Find a Video by Title or ID

**Status and scope (2026-11-11):** Design for [BR-038](/docs/requirements/requirements/br-038-video-search-by-title-or-id.md) AC1–AC17, plus the copy for the *unavailable on YouTube* outcome ([BR-032](/docs/requirements/requirements/br-032-processing-outcome-distinction.md) AC1, [BR-037](/docs/requirements/requirements/br-037-requeue-stranded-videos.md) AC13, AC18) and the “Re-queued by user” reason ([BR-037](/docs/requirements/requirements/br-037-requeue-stranded-videos.md) AC6). Not implemented. **Update 2026-12-09:** Shipped in v1.1.0 (PR #4). Evidence: `GET /api/videos/search`, `GET /api/videos/{videoId}` and the `/videos` and `/videos/:videoId` views are in the `v1.1.0` tree. The status above is kept as written. It reuses US-013, US-014 and the current/local rules of “Run Video Recognition — Current Local Context”. The re-queue action's own screens and the paged Deferred view ([BR-037](/docs/requirements/requirements/br-037-requeue-stranded-videos.md) AC4, AC19) are not designed here.

**Walkthrough:** The administrator remembers a video called “Lofi Beats to Study To (Live Remix)”. They open Videos and type `lofi beats`. Under the box, a permanent notice already says name search finds only videos whose titles YuHaul still holds. The page lists 3 videos, newest discovery first. They open the second. It shows the title labelled as current/local, the channel “ChillHop”, the latest outcome “Rejected” in run 58, the queue state “Not in any queue.”, and two runs: run 58 and run 61, which is marked as a simulation. Each links to its decision detail. For an older video whose title is no longer held, they paste `https://youtu.be/dQw4w9WgXcQ?t=42`. The page opens that video directly: title unavailable, channel ID shown, outcome and runs complete. YouTube is never asked. Observable success: the person finds the video by name when it can be found, by ID or link always, and is never left thinking “not found” means “never seen”.

**Navigation.** Item label “Videos”, URL `/videos`. Desktop sidebar: after Runs, before Analytics. Mobile: in the “More” overflow with Settings and History, because the bottom bar already holds its five daily items; this costs one extra tap. The user confirmed this placement (plan revision 19). The item's accessible name is “Videos”. The page title is “Videos — YuHaul”. A video view is `/videos/{videoId}`; a search is `/videos?q={text}&page={n}`, so reload, Back and a shared link restore the same search or video.

**Page layout, top to bottom.** H1 “Videos”; the search form; the permanent notice; the message or results region. Nothing is listed until a search is made; there is no browse-all list.

**Search box.**

- Label (visible, associated): `Search by video title, video ID or YouTube link`
- Hint under the label, linked by `aria-describedby`: `For example: lofi beats, dQw4w9WgXcQ, or https://youtu.be/dQw4w9WgXcQ`
- Button: `Search`. Enter submits. Search runs only on submit, never as the person types. A browser “clear” control is allowed; there is no other clear button.
- Input attributes: type `search`; `enterkeyhint="search"`; autocapitalize, autocorrect and spellcheck off; no `maxlength` (it would cut text silently; the length rule below explains instead).
- The text is trimmed at its ends only. Inner spaces are kept. Typed text is always shown as plain text, never as markup. Echoed text in a message is cut to 60 characters with `…`.
- Pending: the button reads `Searching…` and is disabled; the form and the notice stay visible.

**Permanent notice (BR-038 AC2).** Plain visible text directly below the form, on every state of the search page: empty, results, no results and errors. It is not a tooltip, not dismissible, not collapsed on mobile, and carries no alert role. It is linked to the input by `aria-describedby`.

`Name search finds only videos whose titles YuHaul still holds. Titles are held for a limited time: 30 days without refresh. Searching by video ID or YouTube link always works, even when the title is no longer held. Search reads only YuHaul's own records and never asks YouTube.`

**Input messages.** The server classifies the trimmed text in this order: empty; unreadable text; too long; URL; video ID (11 characters of `A–Z a–z 0–9 - _`, case-sensitive); too short; other text. The UI shows the message for the returned kind. Messages sit directly under the notice. Errors set `aria-invalid="true"` on the input and are linked by `aria-describedby`; focus stays in the input.

| Situation | Exact message | Role |
|---|---|---|
| Empty, or only spaces (nothing searched, not an error) | `Type part of a video title, a video ID, or paste a YouTube link.` | none; plain text, no error styling |
| 1 or 2 characters, not an ID | `Type at least 3 characters, or a video ID.` | `alert` |
| More than 200 characters | `The search text is too long. Use at most 200 characters.` | `alert` |
| A URL that is not a recognized link, or a recognized form with a missing or invalid ID | `This link does not contain a video ID YuHaul can use. Paste a youtube.com/watch?v=…, youtu.be/… or youtube.com/shorts/… link, or the 11-character video ID.` | `alert` |
| ID typed, no video with that ID | `YuHaul knows no video with the ID {id}. Video IDs are case-sensitive, so check the letters. YuHaul searched only its own records and did not ask YouTube.` | `status` |
| ID from a link, no video with that ID | `YuHaul knows no video with the ID {id}, taken from your link. Video IDs are case-sensitive. YuHaul searched only its own records and did not ask YouTube.` | `status` |
| Name search, no match | `No video with a held title contains “{text}”. Videos whose titles are no longer held can still be found by video ID or YouTube link.` | `status` |
| Text that is not valid UTF-8 | `Some of this text can't be read, so nothing was searched. Type it again, or paste it as plain text.` | `alert` |
| Result page link rejected (stale or altered cursor or page) | `This page of results can't be opened any more. Search again to start from page 1.` with the button `Search again` | `alert` |
| Search could not be read | `Could not search. Nothing was changed. Try again.` with the button `Retry search` | `alert` |

A URL is never name-searched. For an ID typed in, and not found, the name results (if any) follow under the message with the heading below. A found ID opens the video at once, with no list. The messages never claim the video “does not exist”, only that YuHaul knows no video with that ID.

**Result list.** Heading (H2, programmatic focus target after paging): `Videos whose titles contain “{text}”`. Directly below, always: `Showing {first}–{last} of {total}. Newest discovery first.` There is no version without a total. When there are 0 matches there is no count line; the no-match message in the table above is shown instead. After a successful search, announce once with `role="status"`: `{n} videos on this page.` or `1 video on this page.` Focus stays in the input after a search. *(2026-12-11)* The results heading row carries the source label "from YouTube ⓘ", each result has **Watch on YouTube ↗**, and the video page carries the label in its `h1` row; see “YouTube Attribution — Source Label and Watch on YouTube”.

One result per list item, as a stacked card on mobile and a row on desktop. Each shows, in this order:

- Title as the link to the video view. Results always have a held title. Beside or below it, muted: `Current/local information`.
- `Video ID: {id}` (secondary text).
- `Source channel: {name}`, or `Channel ID: {id}` when only the ID is held, or `Source channel name unavailable`.
- Latest production outcome: the outcome badge and `Run {id}`, as a link, with the date; or `Not yet evaluated`; or `Simulation only`.
- Queue state, in the short form defined for the video view.

Paging: 50 per page. Controls in a `nav` labelled `Search result pages`: `Previous page` (hidden on page 1), `Page {p}`, `Next page` (hidden on the last page). There is no `Last page` and no `Go to page` control on search results. Paging keeps the search text, moves focus to the results heading and announces `Page {p}, showing {first}–{last}.` If a page is empty because held titles changed since the search began: `This page has no results. Held titles may have changed since this search. Go to page 1.` with `Go to page 1`.

**Video view (`/videos/{videoId}`).** Link at the top: `Back to search` (restores the earlier search when there was one). H1: the held title, or `Video {id}` when none is held. Focus goes to the H1 on arrival. Under it: `Video ID: {id}` and, once: `Shown from YuHaul's own records. YouTube was not asked.` There is no refresh, re-fetch or edit control anywhere on the page.

*Title and channel.* Reuse the existing per-field copy. Held: the title, then `Current/local information — not necessarily the information evaluated by any run.` Not held, cause unknown: `Video title unavailable`; only when expiry is the known cause: `Video title unavailable — local metadata expired`; known never fetched: `Video title not recorded`; withheld: `Video title unavailable for display`. A fingerprint or normalized title is never shown. Channel: `Source channel: {name}` with `Current/local information`; else `Channel ID: {id}`; else `Source channel name unavailable`. Show `Observed at {time}` beside a field only when the response gives a trustworthy time.

*Latest outcome* (heading `Latest production outcome`):

| State | Copy |
|---|---|
| Committed outcome | the outcome badge, then `Committed in run {id} on {date and time}.` with `Run {id}` as a link to Run Detail |
| Known video, no committed outcome | `Not yet evaluated. No production run has committed an outcome for this video.` |
| Imported reference | `Imported duplicate reference. YuHaul has never processed this video.` |
| Simulation only | `Simulation only. No production run has decided this video, so there is no production outcome.` |

A simulation result is never shown here as the latest outcome.

*Queue state* (heading `Queue state`); only the production queue, never a simulation:

| State | Copy |
|---|---|
| Deferred, pending | `In the deferred queue — pending. Reason: {reason label}.` with link `View deferred queue` |
| Deferred, claimed | `In the deferred queue — claimed by run {id}. Reason: {reason label}.` with link `View run {id}` |
| Errors, active | `In the Errors queue — active.` with link `View Errors` |
| Errors, claimed | `In the Errors queue — claimed by run {id}.` with link `View run {id}` |
| Removed by the user | `Removed from a queue by you. It will not be retried.` |
| None | `Not in any queue.` |

Reason labels follow the existing deferred-queue copy. The new one is `Re-queued by user`. It is shown only for items made by the re-queue action, and never for quota, authorization, stop or discard. The short form in the result list is the first clause only: `Deferred — pending`, `Deferred — claimed by run {id}`, `Errors — active`, `Errors — claimed by run {id}`, `Removed by you`, `Not in a queue`.

*Runs that decided this video* (heading `Runs that decided this video`, newest first). One list item per run: `Run {id} · {mode label} · {outcome badge} · {date}` and the link `Open decision detail for run {id}`, which opens that run's Decision Detail for this video. Mode labels: `Run Now`, `Scheduled`, `Queue retry`; for simulations, `Dry run (simulation)`, `Replay (simulation)`, `Backtest (simulation)`. A simulation run shows the hypothetical badge from the existing simulation table (for example `Hypothetical accepted`), never a production badge. When any simulation run is listed, show once above the list: `Simulation runs are what-if results. They never change the latest outcome or the queue state.` Show the first 10 runs, then `Show {n} more runs`, so every run is reachable. If none: `No run has recorded a decision for this video.` Decision Detail's existing `Back to run` is unchanged; browser Back returns here.

*Failure and not found.* Whole read fails: `Could not load this video. Nothing was changed.` with `Retry`. Unknown ID: `YuHaul knows no video with the ID {id}.` with `Back to search`. A malformed ID in the URL: `“{text}” is not a valid video ID. A video ID has 11 characters: letters, digits, - or _.`

**“Unavailable on YouTube” outcome copy (BR-032 AC1).** It is final and its own category. It is not a rejection or a failure, appears in no Errors entry, and has no Retry control. Use the same badge text everywhere an outcome category appears.

| Where | Exact copy |
|---|---|
| Badge | `Unavailable on YouTube` (neutral slate, circle-with-slash icon; text and icon always) |
| Run Detail row, beside the badge | `YouTube did not return this video.` (2026-12-11: `No routes were evaluated.` is on the Journey only, because the list no longer shows route lines) |
| Decision Detail, under the badge | `YouTube did not return this video. It may have been deleted or made private. This is final. It is not a rejection or a failure.` |
| Decision Detail, route decisions region | `No routes were evaluated for this video.` |
| Decision Detail, action region | `No playlist addition was attempted.` |
| Run Detail outcome filter | `Unavailable on YouTube` |
| Run Detail summary count (shown when the count is above 0, or the filter is active) | `Unavailable on YouTube: {n}` |
| Run list outcome summary and Overview last-run line (only when above 0) | `{n} unavailable on YouTube` |
| Overview errors count | unchanged; these videos are never counted as errors |
| Videos result list and video view, latest outcome | the badge, then `Run {id}` |
| Videos view queue state | `Not in any queue.` unless another item exists |

Do not infer why YouTube did not return the video: “deleted or made private” is hedged by “may have”. Simulations do not produce this outcome; if a simulation row ever carried it, use the existing `Outcome unavailable` fallback rather than this badge.

**Mobile.** Single column at every width up to 640 CSS px. The form is full width, with the button below the input. Results are stacked cards; the title wraps; paging buttons are full width and stacked, `Next page` last. The notice is shown in full, not collapsed. Run entries in the video view are cards. Targets are at least 44 CSS px for touch (24 CSS px minimum, SC 2.5.8). Videos is reached through “More”; the direct video link works without it. The bottom bar is not changed.

**Accessibility.** Target WCAG 2.2 AA. The form is a `role="search"` landmark; the input has a visible label (SC 1.3.1, 3.3.2) and the notice and hint are text, not placeholder (SC 3.3.2). Errors are identified in text, tied to the input and not shown by color alone (SC 3.3.1, 1.4.1); focus stays in the input. Counts and “no results” are announced once, politely (`role="status"`, SC 4.1.3); keystrokes announce nothing, because search runs on submit. After paging, focus moves to the results heading; after opening a video, to its H1 (SC 2.4.3). Every result and run link has a meaningful name: the title, or `Open decision detail for run {id}`; run links name the run (SC 2.4.4, 2.5.3). Badges are text plus icon (SC 1.4.1). Contrast 4.5:1 for text and 3:1 for controls and focus (SC 1.4.3, 1.4.11). Focus is visible and unobscured (SC 2.4.7, 2.4.11). Content wraps at 320 CSS px and 200% zoom with no horizontal page scroll (SC 1.4.4, 1.4.10). Titles are shown as text, never markup. Reduced motion needs no animation. This is a design target, not a certification.

**Acceptance observations:** With a real server. Page load: the notice is visible with no action, at desktop and 320 px. Inputs: empty, spaces only, `lo`, 3 and 200 and 201 characters, a known ID, the same ID in other letter case, an unknown 11-character ID that is also a title word, each link form with extra parameters, `?list=` with no `v`, `/embed/`, a non-YouTube URL, and `100%`, `_` and quotes: each gives its message, none an unexplained error. Name results: newest discovery first, 50 per page, 130 matches give 50, 50 and 30 with no repeats; focus and announcement after paging. Video view: held title, expired title, never-fetched, imported reference, simulation-only video, every queue state, a video with production and simulation runs (simulations marked, never the latest outcome or queue state), and each run link. A video with the outcome “Unavailable on YouTube” in Run Detail (row, filter, count), Decision Detail, Overview line and Videos. A deferred item made by the re-queue action shows “Re-queued by user” and no other item does. Network log shows no YouTube request and no write. Keyboard, screen reader and 320 px passes.

**Decision and capability gaps.** Rejected: live search on each keystroke (announcement noise, needless requests), a browsable all-videos list (about 100,000 rows, no task), and a Videos item in the mobile bottom bar (it would break the five-item pattern for an occasional task). (1) No endpoint or response shape exists. The architect defines the search and video reads, the page parameters, the paging token and the `total` that every result page must carry (the list copy now always shows it). (2) Each of the 50 results needs its latest outcome and queue state in the same read, not one request per row. (3) The API must say whether a title is expired, never fetched or withheld; without it the UI uses `Video title unavailable`. (4) The processing-state value for “unavailable on YouTube” is not defined; the UI must branch on a committed-outcome category, never on missing data. (5) Mobile “More” placement: confirmed by the user (plan revision 19). (6) No code, browser or accessibility verification is claimed.

#### Re-queue Stranded Videos and the Paged Deferred Tab

**Status and scope (2026-11-11):** Design for [BR-037](/docs/requirements/requirements/br-037-requeue-stranded-videos.md) AC4, AC5, AC14, AC15 and AC19, with the refusals of AC2, AC3, AC9, AC10 and AC16. Not implemented. **Update 2026-12-09:** Shipped in v1.3.0 (PR #10). Evidence: `GET /api/stranded-videos`, `POST /api/stranded-videos/requeue` and the paged `DeferredQueue` (`total_pages`) first appear in the `v1.3.0` tree. The status above is kept as written. It reuses US-020 and extends “Error Queue and Deferred Work”. The “Re-queued by user” reason label and the “Unavailable on YouTube” outcome are defined in “Videos — Find a Video by Title or ID”. This design adds no bulk dismiss, no per-video re-queue and no way to override a block.

**Walkthrough:** The administrator has marked run 14 as ended. They open Errors, then the Deferred tab, which shows “Deferred (70,000)” and the first 50 items. They choose “Re-queue stranded videos”. A preview page counts what would happen: 69,000 videos will be re-queued, 41 are blocked, 12 are held by run 52, 3 were removed by them, 2 are in the Errors queue, and 150 already have a deferred or failed result. They read the blocked list, then choose “Re-queue 69,000 videos” and confirm. The page says 69,000 videos are now in the deferred queue with the reason “Re-queued by user”, that nothing was sent to YouTube and no run was started, and repeats the blocked list. The next run processes them as far as quota allows. Observable success: the person knew the counts and the quota consequence before confirming, can see which videos were left out and why, and can find the new items in the Deferred tab.

**Where the control lives.** The Deferred tab of Errors, not Overview. Reasons: the action only creates deferred-queue items, so it belongs beside the queue it fills and the list the person checks afterwards; it is rare and has a long preview, which does not fit Overview's thirty-second health glance; and Overview needs no new button. The control is a link styled as a button, because it navigates to the preview page. It is in the Deferred toolbar, above the list: `Re-queue stranded videos`. It is not shown until the Deferred tab is paged (BR-037 AC19). It is shown whether the queue is empty or full, because a stranded video is in no queue, so the first use usually meets an empty or small Deferred tab. It opens the preview page; opening it changes nothing and makes no YouTube call.

**Preview page** (`/errors/deferred/requeue`, a page, not a dialog, because it holds tables and a paged list). Page title “Re-queue stranded videos — YuHaul”. Focus goes to the H1 on arrival. Link at the top: `Back to Deferred`. While counting: `Counting videos…`. When ready, announce once politely: `Preview ready: {n} videos will be re-queued.` When {n} is 0 the announcement is `Preview ready: nothing to re-queue.`

Links on the page: `Back to Deferred` and `View deferred queue` go to `/errors?tab=deferred`; `Open run {id}` and `Evidence from run {id}` go to `/runs/{id}`; a blocked video's ID goes to its video page `/videos/{video id}`. A blocked video with no held title shows `Video title unavailable` and its ID as the link; the ID is the link, not the title.

Read failures change nothing. A failed first read shows `Could not count the stranded videos. Nothing was changed.` with the button `Retry`. A failed refresh keeps the earlier counts and shows `Could not count the stranded videos again. Nothing was changed. The counts shown were read at {time}.`

- H1: `Re-queue stranded videos`
- Introduction: `A stranded video was found by YuHaul, has no final outcome, is in no queue, and every run that touched it has ended. Re-queuing adds each one to the deferred queue so the next run processes it. Nothing is sent to YouTube now and no run is started.`
- Headline: `{n} videos will be re-queued.` or `1 video will be re-queued.`
- Quota notice, visible before the button: `The next new run, from Run Now or the schedule, will use as much of each day's quota as these videos need. Newly uploaded videos may wait. This can take more than one day.`
- Freshness: `Counts read at {time}. They are checked again when you confirm.` with the button `Refresh counts` (changes nothing).
- Button: `Re-queue {n} videos` (`Re-queue 1 video`), which opens the confirmation.

**Preview counts.** A table with caption `Preview counts`, row headers, and one helper line under each label. At 320 px it becomes a stacked list. The categories are not claimed to add up to a total.

| Row | Label | Helper line |
|---|---|---|
| 1 | `Will be re-queued: {n}` | (headline above) |
| 2 | `Blocked: {b}` | `YuHaul will not re-queue these, because sending them again could add a video to a playlist twice.` |
| 2a | `Unresolved send guard: {b1}` | none |
| 2b | `Uncertain playlist addition: {b2}` | none |
| 2c | `Unclear history from an older version of YuHaul: {b3}` | none |
| 3 | `Held by a run that has not ended: {h}` | `These videos belong to a run that has not ended. Re-queue them after it ends.` |
| 3a | one line per run, below | below |
| 4 | `Removed by you: {r}` | `You dismissed these from a queue. They stay out.` |
| 5 | `Already in a queue: {q}` | `Videos in the deferred queue are already waiting. Videos in the Errors queue stay there until you retry them.` |
| 5a | `In the deferred queue: {q1}` | none |
| 5b | `In the Errors queue: {q2}` | none |
| 6 | `Deferred or failed earlier, in no queue: {c}` | `Counted only. These already have a deferred or failed result, and re-queue does not change them.` |

*Held by a run, one line per run* (show the first 10, then `Show {k} more runs`):

- Every run that has not ended: `Run {id}: {n} videos. Run {id} has not ended. Open it to see whether it is still running, can be resumed, or can be marked as ended.` and the link `Open run {id}`. The preview does not say whether a run can be ended: Run Detail is the authority and offers “Mark run {id} as ended” where it applies. Run 14 reads: `Run 14: 19,615 videos. Run 14 has not ended. Open it to see whether it is still running, can be resumed, or can be marked as ended.`

When a row's count is 0, keep the row and show `0`; do not hide it, so the person sees that the category was checked.

**Blocked videos** (H2 `Blocked videos ({b})`, shown only when {b} is above 0). Intro: `YuHaul will not re-queue these videos, and this screen cannot override that. Each stays blocked until its evidence is resolved under the existing playlist safety rules.` A table, 50 per page, with `Previous page` and `Next page`. Columns: title, video, reason, evidence. Each row:

- Title as a link to that video's page, or `Video title unavailable`; muted `Current/local information` when a title is shown.
- `Video ID: {id}`
- Reason: `Unresolved send guard` with `A playlist addition may already have been sent.`; or `Uncertain playlist addition` with `A playlist addition was sent and its outcome is not known.`; or `Unclear history from an older version of YuHaul` with `An older run may have sent an addition and left no clear result.`
- `Evidence from run {id}` as a link, or `Run unavailable` when the response gives none.

**Confirmation dialog.** Modal, from `Re-queue {n} videos`. Nothing changes until the person confirms.

- Title: `Re-queue {n} videos?` (`Re-queue 1 video?`)
- Opening: `YuHaul will add {n} videos to the deferred queue. Each will be eligible for the next run at once.`
- Facts, as a list:
  - `The next new run, from Run Now or the schedule, will process them as far as each day's quota allows. It may use the whole day's quota, so newly uploaded videos may wait, and this can take more than one day.`
  - `Nothing is sent to YouTube now, and no run is started.`
  - `Blocked videos, videos held by a run that has not ended, videos you removed, and videos already in a queue are not re-queued.`
  - `The counts are checked again when you confirm. If they have changed, you will be told.`
  - `There is no undo for the whole batch. Each item can be dismissed on its own from the Deferred tab.`
- Buttons: `Re-queue {n} videos` (primary) and `Cancel`. Initial focus is on `Cancel`. Escape, `Cancel` and clicking outside close it and change nothing; focus returns to the `Re-queue {n} videos` button on the page.
- While pending: the confirm button reads `Re-queuing…`, both buttons are disabled and the dialog is marked busy. A second press cannot be sent.

**Acknowledgement.** On success the dialog closes and a persistent `role="status"` panel replaces the button area on the same page, with focus moved to it. It also shows the actual categories (same rows as the preview), now as the result, and the blocked list from the result (BR-037 AC15). The preview's headline and button are gone.

When the number matches the preview: `Re-queued {n} videos. Each is now in the deferred queue with the reason “Re-queued by user”, eligible for the next run. The next new run will process them as far as quota allows. Nothing was sent to YouTube and no run was started.`

When it differs: `Re-queued {actual} videos. The preview showed {previewed}, because the videos changed between the preview and your confirmation. Each is now in the deferred queue with the reason “Re-queued by user”. Nothing was sent to YouTube and no run was started.`

Links: `View deferred queue` and `Preview again`. A repeat is harmless: it re-queues only videos that have become stranded since.

**Nothing to re-queue.** At preview, when {n} is 0, replace the headline, quota notice and button with: `Nothing to re-queue. There are no stranded videos right now. Nothing was changed.` The count table and blocked list stay visible. After a confirmation whose set has become empty, the acknowledgement reads: `Nothing to re-queue. The stranded videos in the preview are no longer stranded. Nothing was changed.`

**Refusals.** Prefix `Re-queue did nothing.` Each says nothing was changed and no YouTube call was made. The UI branches on status and code, never message text. Where the dialog stays open the message appears inside it with `role="alert"` and the buttons re-enable. If the preview read already says re-queue is unavailable, show the same sentence as plain text under the headline and mark the button `aria-disabled` with that sentence as its description.

| Case | Dialog | Message |
|---|---|---|
| A production run is active | stays open | `Re-queue did nothing. A production run is running, so no videos were re-queued. Nothing was changed. Wait for it to finish, then try again.` Link `View runs`. |
| Startup recovery in progress | stays open | `Re-queue did nothing. YuHaul is starting up and recovering runs, so no videos were re-queued. Nothing was changed. Try again in a minute.` |
| Shutdown has begun | stays open | `Re-queue did nothing. YuHaul is shutting down, so no videos were re-queued. Nothing was changed. Try again after it has started again.` |
| 503 without a code | stays open | `Re-queue did nothing. YuHaul can't re-queue videos right now. It may be starting up or shutting down. Nothing was changed. Try again in a minute.` |
| Could not be saved | stays open | `Re-queue did nothing. The videos could not be saved to the deferred queue, so none was re-queued. Nothing was changed. You can try again.` |
| Other error, or no response | closes | `Could not confirm whether the videos were re-queued. Open the deferred queue to check. If no items show “Re-queued by user”, you can try again; repeating it is safe.` Link `View deferred queue`. No automatic retry. |

An active simulation does not cause a refusal. A production run starting, a Discard, a Mark as ended, or a queue Dismiss or retry happening between the preview and the confirmation either changes the counts, which the acknowledgement reports, or causes one of the refusals above. The page never shows a mixture.

**The paged Deferred tab (BR-037 AC19).**

- Tab label: `Deferred ({queue_total})` with thousands separators, for example `Deferred (70,000)`. It always shows the whole queue, never the filtered count. The count updates after a Dismiss or a re-queue.
- Page size: 50 items. One bounded page is read on open. The list is never loaded whole.
- Count line above the list: `Showing {first}–{last} of {total} items.` With a filter, `{total}` is the number of matching items and the line adds the whole queue: `Showing {first}–{last} of {total} items with this reason. {queue_total} items in the deferred queue.`
- Navigation, in a `nav` labelled `Deferred queue pages`: `First page`, `Previous page`, `Page {p} of {pages}`, `Next page`, `Last page`, and a labelled number field `Go to page` with the button `Go`. An invalid page number gives: `Enter a page from 1 to {pages}.` Controls that cannot apply are hidden, not disabled. After any paging action focus moves to the list heading and the status announces `Page {p} of {pages}, showing {first}–{last}.` The URL holds the position exactly as the API defines it (`page`, or the `after_id` cursor) and the filter by its stored reason value, for example `?page=2&reason=requeued_by_user`, so reload, Back and a shared link restore the same view.
- Order: the order the server returns, stable between pages. The UI makes no claim about the order in which a run takes items.
- Reason filter: useful, because a queue of 70,000 re-queued items would hide 51 quota-deferred ones. A labelled select `Reason` with `All reasons` and the seven stored reasons below, in this order, and the buttons `Apply filter` and `Clear filter`. The separate playlist-capacity amendment also applies when its safe reason is available. There is no `Other` option. It applies only on `Apply filter`, never on change, and applying or clearing it resets to page 1. It filters on the server across the whole queue; the UI never filters one page in the browser, because the counts would be false. Empty result: `No deferred items have this reason.`

  | Stored value (used in the URL and the request) | Option and row label |
  |---|---|
  | `requeued_by_user` | `Re-queued by user` |
  | `quota_exhausted` | `Quota exhausted` |
  | `authorization_pending` | `Waiting for YouTube access` |
  | `stopped_by_user` | `Stopped by user` |
  | `discarded_by_user` | `Discarded by user` |
  | `api_rate_limited` | `Rate limited by YouTube` |
  | `discovery_processing_pending` | `Picked up, not yet routed` *(2026-12-11, was `Saved discovery awaiting processing`; see “Discovery Survives Temporary YouTube Faults — Copy”)* |

  The discovery label identifies saved video work awaiting a later processing pass, not a channel scan failure or a promise of when processing will complete. Keep the existing eligibility indicator and controls. For other unrecognized reasons, use `Waiting for the next run.` without echoing raw values; an unrecognized `reason` in the URL shows `Unknown reason filter. Showing all reasons.` and is ignored. Apply the separate capacity amendment where applicable. The label `Rate limited by YouTube` is a short, plain statement of the cause; it makes no promise about when the item will be tried, which the row's eligibility column states.
- Rows: unchanged (title, channel, reason, next eligibility, manual retry, `Dismiss`). A video with no held title shows `Video title unavailable` with `Video ID: {id}` beside it. The reason for a re-queued row is `Re-queued by user`.
- `Dismiss` and its confirmation are unchanged, except as accepted on 2026-11-20 (the confirmation opens only for a handed-over row or while that row's retry is pending; an ordinary row is dismissed at once, as shipped, like the ordinary Errors `Remove`; see section 3a of “Final Outcomes Are Never Reprocessed”): `Dismiss this deferred item? It will not be retried, but the historical record will be preserved.`, the toast `Deferred item dismissed`, and Cancel closes without change. After a dismissal the same position is read again, with the same `after_id` or the same `page` and the same filter, so the person stays where they were. The total and the tab count fall by one, and focus moves to the row that took the dismissed row's place, or to the list heading when that page is now empty. If the position is now past the end, go to the last page.
- Empty queue: `No deferred work. All pending items have been processed.`
- Loading: `Loading deferred items…`. Read failure: the existing failed-fetch state, `Could not load the deferred queue. Nothing was changed.` with `Retry`. A page past the end because the queue changed: `This page no longer exists. The queue has changed.` with `Go to the last page`.

**Mobile.** Single column. The preview table becomes stacked rows (label, count, helper). The blocked list and the deferred rows become cards. Paging buttons stack at full width, with `Previous page` and `Next page` first and `First page`, `Last page` and `Go to page` below. Touch targets are at least 44 CSS px (24 CSS px minimum, SC 2.5.8). The confirmation dialog scrolls inside itself and keeps its buttons reachable.

**Accessibility.** Target WCAG 2.2 AA. The preview counts are a real table with a caption and row headers (SC 1.3.1). Meaning is in text, not color or position alone (SC 1.4.1). Focus goes to the H1 on arrival and to the acknowledgement after the action, and to the list heading after paging (SC 2.4.3). The dialog is modal, with an accessible name `Re-queue {n} videos?` and description (opening line and facts), trapped focus, Escape to exit, and return of focus (SC 2.1.2, 2.4.3). The status announcements for “Preview ready”, the result and paging are polite and once; counting and polling announce nothing (SC 4.1.3). Errors use `role="alert"` and do not move focus. Page-number errors are in text, tied to the field (SC 3.3.1). Every control's label contains its target, for example `Re-queue 69,000 videos` and `Open run 14` (SC 2.5.3, 2.4.4). Numbers use the person's thousands separator. Content reflows at 320 CSS px and 200% zoom (SC 1.4.4, 1.4.10). Focus is visible and unobscured (SC 2.4.7, 2.4.11). Design target, not certification.

**Saved-discovery reason amendment (2026-11-18):** [Discovery ARS-009 §4](/docs/architecture/spec/ars-009-durable-discovery-page-handoff.md) adds the seventh reason above to the existing Deferred presentation; this does not expand BR-037 or add controls. References to six reasons in earlier stop/discard copy and the historical observations and capability notes below describe the earlier baseline, not the amended filter or discovery-row fallback. Focused check: after a saved discovery is released with the vetted `discovery_processing_pending` reason, its Deferred row reads `Saved discovery awaiting processing`; applying the identically named filter finds matching work across pages, resets to page 1, and reload preserves that filter. An unrecognized value still uses the safe fallback. Check keyboard access and text at 320 CSS px. This is a proposed assembled-product check, not executed evidence.

**Acceptance observations:** With a real server and about 70,000 seeded items: opening the Deferred tab loads one page of 50, shows the total, and every item is reachable by paging, `Last page` and `Go to page`; Dismiss and its confirmation work on a middle page and on the last item of the last page. The reason filter lists the six stored reasons and no `Other`, counts across the whole queue, resets to page 1 when changed, and keeps its stored value in the URL; a dismissal on a filtered page stays on the same page of the same filter. Preview: each count matches the seeded categories; every held run, run 14 included, shows the neutral held-run line and an `Open run {id}` link; after Open run 14 → Mark run 14 as ended → Back (or Refresh counts), run 14's videos leave the held row and join the re-queue count, blocked and removed ones excepted; the Mark-as-ended confirmation and acknowledgement name re-queue as the next step and link to the Deferred tab; the blocked list names each video's reason and run and links to the video page and run. Confirm: cancel by every route changes nothing; confirming gives the acknowledgement with the actual count, and a seeded change between preview and confirm gives the “preview showed” wording. Repeat: a second confirm re-queues nothing new. Refusals: a Run Now run, a scheduled run, a queue-retry run, a resumed run, startup recovery and shutdown each give their message; an active dry run does not. Nothing-to-re-queue at preview and after confirm. Keyboard, screen-reader and 320 px passes.

**Decision and capability gaps.** Rejected: an Overview button (wrong place for a rare, long-preview action), a dialog-only preview (cannot hold two tables and a paged list), per-category “Re-queue” buttons and any “override block” control (BR-037 AC15), and filtering one page in the browser. (1) No endpoint, shape or error codes exist; the architect defines the preview, the action, the paged `GET /api/deferred` (position by `page` or `after_id`, `total`, `queue_total` and a `reason` filter over the six stored reasons), and the blocked-list paging. *Updated by the architect's reconciliation, plan revision 19:* these shapes are agreed in principle; the exact fields follow the architect's contract. (2) Settled by design check c872be5d (2026-11-24): the preview carries no per-run `endable` or status and the UI shows the neutral held-run line for every run; Run Detail decides whether Mark as ended is offered. An explicit “End run {id} first.” line would need the architect to add `endable` (and status) per run from the ARS-016 EndableRuns predicate and a user wish for it; it is optional and not accepted scope. (3) The preview must supply sub-counts for blocked reasons and for the two queues. (4) The 503 causes are still not separable; the fallback row covers them. (5) There is no bulk undo or bulk dismiss, which BR-037 does not ask for; with 70,000 items the dialog says so plainly, and a bulk action would be a requirements decision. (6) Resolved: the reason filter exists, with the six stored reasons and no `Other`. (7) Resolved: the option labels are in the table above; `Rate limited by YouTube` is new. (8) *Known limitation: a stale `requeued_by_user` reason.* An item re-queued by the user keeps the stored reason `requeued_by_user` even after a run claims it, runs out of quota and defers it again. The reason says how the item came to be queued, not why it waits now, and the stored value is not updated. The design handles this without changing the stored reason. A row labelled `Re-queued by user` always shows the API's current eligibility, never a fixed “Eligible for the next run”. When the item is not eligible now, the reason cell adds `Not eligible yet.` beside the label, and the eligibility text states when. The label never claims the item has not been attempted. The limit that remains: the filter `Re-queued by user` includes such items, and the row does not say that quota is the cause. If the architect later records the new reason on re-defer, the row will show it without any design change. No code, browser or accessibility verification is claimed.

#### Final Outcomes Are Never Reprocessed — Run Detail, Queue and Statistics Copy

**Status and scope (2026-11-12; implemented in the SPA 2026-11-18, see “Implementation notes” below):** Copy for [BR-039](/docs/requirements/requirements/br-039-final-outcomes-are-never-reprocessed.md), from [run-initiation ADR-028](/docs/architecture/decisions/adr-028-final-outcomes-are-never-reprocessed.md) and [ARS-018](/docs/architecture/spec/ars-018-final-outcomes-are-never-reprocessed.md) §8.3, and for the two video-search refusals of [video-search ARS-020](/docs/architecture/spec/ars-020-video-search-api-and-queries.md) §3 and §7.5. It adds no control. The UI branches on machine values (`closed_reason`, `video_final_outcome`, `decision_run_id`, `code`, `kind`), never on message text. Final-outcome names in this section are `Accepted`, `Rejected`, `Excluded` and `Unavailable on YouTube`; an unknown value is never shown raw, and the sentence then says `a final outcome`.

**1. “Continues run N's decision” (Run Detail video view).** A video that an earlier run left partly done can be finished by a later run without evaluating it again. The later run's video view (`GET /api/runs/{id}/videos/{videoId}`, `continued_actions`) shows those additions in their own group, after Layer 3, and only when `continued_actions` is not empty.

- Group heading (H3): `Continued from an earlier run`
- Group text: `Run {id} did not evaluate this video again. These playlist additions finish a decision made by run {N}.`
- Each row: the action as in every action row (target playlist, outcome badge such as `Succeeded`, `Failed`, `Deferred` or `Playlist outcome unknown`, attempt time, and the existing safe reason), then the label `Continues run {N}'s decision`, the route as `Route: {route name}` or `Route name unavailable`, and the link `See run {N}'s decision`, which opens run {N}'s decision detail for this video. The row's accessible name starts with the target playlist and includes the label.
- Layer 2 for this run, in place of the usual empty text: `No routes were evaluated for this video in this run. Its routes were decided in run {N}.`
- Layer 3 for this run: the group above replaces `No action outcomes recorded for this video.`; the run's own actions, if any, stay in their usual place.
- Run {N}'s own detail is unchanged and shows only its own actions. It does not mention the continuation.
- An uncertain continued addition keeps its existing `Playlist outcome unknown` presentation and guard explanation. Simulations never show this group.

**2. Route statistics note.** Wherever per-run route statistics show action counts (attempted, succeeded, failed), show this once, as persistent text directly under the table or card group and tied to it with `aria-describedby`:

`Action counts include playlist additions this run sent to finish an earlier run's decision. They count under the route they came from, so a route can show attempts here without a match in this run. The earlier run's counts do not change.`

Decision counts (matched, rejected, excluded) are not marked: they count only decisions the run made. I found no web view that renders these counts today; the Coder places the note wherever they appear.

**3. `video_already_final` (409 on Retry of an Errors or Deferred item).** The retry is refused, the item is closed, and nothing is sent. Show a persistent inline `role="alert"` message in the row's place (not a toast), then render the row as a closed row (section 4) from the `entry` in the response. Do not focus the alert. Move focus to the closed row's `View video` link (accessible name `View video: {T}`) when the refusal appears: the activated Retry control is removed, so leaving focus there would lose the person's place, and the link keeps it on the row. The alert is announced once; the link is the focus target. Only the refusal that just happened moves focus: a row that arrives closed from a normal read does not, and neither does a later return to the tab. If the closed row has no video link (the item has no video ID), focus goes to the list heading, the existing focus rule after a removed row. The alert has no `aria-label` or `aria-labelledby`, and is not focusable. The same copy, placement and focus behavior serve both queues.

`Retry did nothing. This video already has a final outcome: {Outcome}. It was not processed again, and nothing was sent to YouTube. This item is now closed.`

With an unknown outcome value: `Retry did nothing. This video already has a final outcome. It was not processed again, and nothing was sent to YouTube. This item is now closed.` Link: `View video` (the video's page). A second press cannot happen, because the closed row has no Retry. If the response has no usable `entry`, re-read the queue.

*Only if the interim hold ships (ARS-018 §3.4):* `continuation_unavailable` shows `Retry did nothing. This video is waiting for a later update of YuHaul. Nothing was changed.` and the row stays as it was.

**3a. `retry_work_removed` (409 on Retry when the person's own Dismiss won) (2026-11-20; [authorization ARS-021](/docs/architecture/spec/ars-021-authorization-state-dispatch-and-send-guard.md), manual retry response).** A manual Retry runs to its end before it answers. If the person dismissed the same item while that run was in progress (from another tab or window, or from the same row), the Retry ends with `409`, the code `retry_work_removed` and the item as `entry`. Unlike `video_already_final`, the retry may already have sent playlist additions to YouTube, so no text here may say that nothing was sent or that nothing happened. The UI branches on the code, never on the text. The same behavior serves both queues.

- *The `error` text and the notice are one string:* `This item was removed while its retry was running. The retry may already have sent playlist additions to YouTube. It will not be retried again.`
- *Notice.* A persistent inline `role="alert"` message, not a toast, and never focused (no `tabindex`, no `aria-label` or `aria-labelledby`). Neither the `queued for retry` success toast nor any failure toast appears for this code. When the entry has a retry run, the notice is followed by the link `View run {id}`; the run's details say what was sent. With no run in the entry there is no link and no sentence about checking a run.
- *The row is still on screen* (the removal came from another tab or window). The notice appears in the row's place, as for `video_already_final`, and the row becomes a **removed row** built from `entry`: badge `Removed` (neutral, text always), the text `Removed from a queue by you. It will not be retried.`, the original title, channel and reason, no `Retry`, `Remove` or `Dismiss`, and the link `View video: {T}`. It is not styled or counted as a failure and is not counted as active: the tab count and the page counts fall by one, the same as for a closed row, and the next normal read replaces it. If the response has no usable `entry`, take the row out of the list and keep the notice.
- *The row is already gone* (the person dismissed it in this tab). Do not bring the row back and do not add a second dismissal toast. Show the same notice at the top of that tab's list, beginning with the target, `{T}: `, so it says which item it is about.
- *Focus.* Follows the existing refusal pattern. When the row is on screen, focus moves to the removed row's `View video: {T}` link, not to the notice, because the activated Retry control is removed; if there is no usable `entry` (the row is taken out) or the removed row has no video link, focus goes to the list heading. When the row is already gone, focus is not moved: the person's own Dismiss has already placed it (the focus rule after a removed row), and an alert must not take it away from what they are doing now. Tab order then continues from the focus point. The notice is `role="alert"` in every case and is announced once; focus never lands on it.
- *While a Retry is pending on a row.* Its Retry control reads `Retrying…`, is marked `aria-disabled` so it cannot be pressed twice and keeps focus, and its accessible name is `Retrying {T}`. Other rows are unaffected. **`Dismiss` and `Remove` stay usable on that row**: the run can last a long time, and the person's own removal must never wait for it. Pressing it is the case this section covers. The Deferred `Dismiss` opens its confirmation only for a handed-over row (stopped or discarded) or while that row's retry is pending, as shipped (accepted 2026-11-20); with no retry pending and no hand-over an ordinary row is dismissed at once, and nothing changes. When it opens for a pending retry, the confirmation keeps its text and adds a first line: `A retry of this item is running now. Dismissing removes the item, but the retry may already have sent playlist additions to YouTube.` Errors `Remove` has no dialog and is unchanged.
- *Checks.* Press Retry, dismiss the item from a second tab, and see the first tab show the removed row and the notice, focus on the removed row's `View video` link, no toast, and both counts down by one. Dismiss the item in the same tab while its Retry is pending: no row comes back, one dismissal toast only, the notice with its target at the top of the list, focus unchanged. The Deferred dialog shows its extra line only during a pending retry. A normal Retry, a `video_already_final` refusal and a Stop keep their own behavior. Keyboard, screen-reader and 320 px passes. Implemented 2026-11-20 in the Errors and Deferred views, with component tests, and checked in a browser by release check `df803f9f` (reviewer session `ses_e066aa298ffeDl8uHezfn4Azvn`); that assessment holds the scenarios it covered. Where this section left it open, the Deferred `Dismiss` confirmation now also opens for a non-handed-over row while that row's retry is pending, because the pending-only first line needs a dialog to sit in; with no retry pending nothing changes.

**4. Closed rows (`closed_reason = final_outcome`).** A closed deferred item or Errors entry is no longer active. Wherever a queue view shows one, for example after the refusal above, on a page that was stale, or in a view that includes closed rows, it reads:

- Badge: `Closed` (neutral slate, circle-with-check icon, text always)
- Text: `Closed. This video already has a final outcome: {Outcome}. It was not processed again.` With no `video_final_outcome`: `Closed. This video already has a final outcome. It was not processed again.`
- Controls: `Retry` and `Dismiss` are not shown, because there is nothing to retry or dismiss. Link: `View video`.
- The row keeps its original title, channel and reason, so the person can see what it was. It is not styled or counted as a failure.
- Active counts are not changed by this copy: the tab count, `Deferred ({queue_total})`, the page totals and the Overview counts include only the items the API returns as active. A closed row is never counted as pending.

**5. `original_decision_unavailable` (Errors entry that can only be dismissed).** The video already has a playlist addition that an earlier run sent, and the saved decision that made it cannot be read, so YuHaul cannot safely send the rest. The UI recognizes it by the diagnostic code, never by text.

- Error type: `Original decision unavailable`
- Detail: `This video already has a playlist addition that YuHaul sent in an earlier run. YuHaul cannot read that run's saved decision, so it cannot safely send the remaining additions. Nothing was sent now.`
- Controls: `Dismiss` only. `Retry` is not shown, with this line in its place: `Retry is not offered: it would fail the same way.`
- Dismiss confirmation, replacing the usual text for this type: `Dismiss this item from the error queue? YuHaul cannot finish this video's remaining playlist additions, so dismissing it means they will not be sent. The historical record will be preserved.` Buttons and the toast `Item dismissed from error queue` are unchanged.
- Run Detail and Decision Detail, the failed video's reason: `Playlist additions not finished: the earlier run's decision could not be read.`
- Links: `View video`. No raw diagnostic text, run configuration or database text is ever shown.

**6. Video search: `invalid_text`.** The server found text that is not valid UTF-8, for example from a garbled paste or an edited URL. Nothing was searched. Message under the notice, `role="alert"`, `aria-invalid` on the input, focus stays in the input:

`Some of this text can't be read, so nothing was searched. Type it again, or paste it as plain text.`

**7. Video search: rejected cursor or page (`invalid_cursor`, `invalid_page`).** The link to this page of results is stale, altered or does not match the search text. Message under the notice, `role="alert"`, with the button `Search again`:

`This page of results can't be opened any more. Search again to start from page 1.`

`Search again` repeats the same search text without a cursor or page and moves focus to the results heading. The message appears for any `page` that is not a positive whole number as well. The Deferred tab uses the same pattern for a bad `page` or cursor: `This page of the deferred queue can't be opened any more. Go to the first page.` with the button `Go to the first page`. A bad Deferred `reason` keeps `Unknown reason filter. Showing all reasons.`

**Accessibility.** WCAG 2.2 AA. The refusal and the two search messages use `role="alert"` (SC 4.1.3). The alert must not take focus: an alert that also takes focus was read twice by Orca with Chrome (release check `1bfc0feb`), and a focused plain message was read as its first visual line only, cutting the last sentence (check `c050a683`). For the 409 refusal in either queue, focus moves to the closed row's `View video` link when the activated Retry control is removed, preserving a meaningful place in the queue (SC 2.4.3); the same holds for the `retry_work_removed` notice when its row is on screen, with the removed row's link. The two search messages do not move focus. Verify each queue with keyboard: activate Retry, confirm focus lands on the closed row's `View video` link rather than the page body, and use Tab and Shift+Tab to continue in a meaningful order. Check with a screen reader that the refusal is read once, in full, by the alert, and that focus landing on the link does not repeat or cut it. *Implementation status:* built as the alert plus focus on the closed row's link (heading when there is no link), with component and view tests for both queues and both removal variants; the removal variants inherit the refusal's screen-reader check and are not separately checked. *Screen-reader evidence (2026-11-24, check `afeb32fa`, exact build `10196b7`):* one valid isolated run with Orca 50.3 and Chrome 156 on the Deferred tab passed. The refusal sentence was spoken once, in full, ending "This item is now closed.", after the announcement of the `View video: {T}` link; keyboard focus was on that link; Tab reached the next row's Retry and Shift+Tab the previous row's Dismiss. Limits: one machine, one valid run, speech read from Orca's debug log (not audio, not real-voice timing), a harness stand-in for window activation; the Errors tab, the `retry_work_removed` row-on-screen case, 320 px, other screen readers and other browsers were not run. The closed state is text plus an icon, never color alone (SC 1.4.1); controls have names that contain their visible labels (SC 2.5.3); the continued group is a labelled region so a screen reader can reach it (SC 1.3.1); the statistics note is visible text, not a tooltip (SC 1.3.1). Everything wraps at 320 CSS px and 200% zoom (SC 1.4.4, 1.4.10).

**Acceptance observations:** With a real server. A partly done video finished by a later run: its video view lists the continued group with `Continues run {N}'s decision`, Layer 2 says no routes were evaluated, and run {N}'s own view is unchanged. Retry an Errors entry and a Deferred item of a final video: the same refusal copy appears, the row becomes a closed row with no Retry or Dismiss, and the provider logs no request. A closed row is absent from active counts. An unreadable original decision shows `Original decision unavailable` with Dismiss only, and the dismiss dialog uses the longer text. Unreadable text (check at API and component level, not in a browser): a browser cannot produce it, because Chrome rewrites a raw `%FF` in the address bar to `%EF%BF%BD` and a typed or pasted box value is always valid text. Instead, (a) request `GET /api/videos/search?q=%FF` directly (for example with curl) and expect `kind: invalid_text` with nothing searched, and (b) in a component test, feed that response to the Videos page and expect the message `Some of this text can't be read, so nothing was searched. Type it again, or paste it as plain text.` as a `role="alert"` with `aria-invalid` on the input. Alter a result cursor or page: the stale-page message and `Search again` restart at page 1. Keyboard, screen-reader and 320 px passes.

**Gaps and limits.** (1) *Resolved 2026-11-18:* the video view's run list now also includes a run that only continued an earlier decision (`continued_only`, video-search ARS-020 §4.4). The list heading stays “Runs that decided this video”; a continuing run's row says `Continued an earlier run's decision` instead of an outcome badge. That row wording was the implementer's proposal and is accepted as designed copy (decision 1 below). (Original text: The Videos page's “Runs that decided this video” lists runs that recorded a decision. A run that only continued an earlier decision records none, so it would not appear there.) (2) Run {N}'s own detail does not point to the later continuation, so its deferred action can read `Deferred` while a later run sent it. This follows ADR-028 Decision 8, which leaves R0's detail unchanged; the later run's page carries the explanation. (3) *Resolved 2026-11-18:* no web view renders per-run route action counts (`GET /api/runs/{id}/route-stats` is not called by the SPA), so the statistics note is not placed anywhere yet; it belongs wherever such a view is added. (4) Whether queue views include closed rows is the API's choice; the copy applies wherever they appear. (5) `route_name` can be null, so the row falls back to `Route name unavailable`. No code, browser or accessibility verification is claimed.

**Implementation notes (2026-11-18).** Items 1, 3, 4, 5, 6 and 7 are in the SPA, with component tests; no browser, screen-reader or 320 px pass was run. Where the existing UI differed from the copy above: the Errors tab keeps its `Remove` button and `Error dismissed` toast for ordinary entries, and uses `Dismiss` and `Item dismissed from error queue` only for `original_decision_unavailable`, which also gets the confirmation dialog (ordinary entries have none). After a 409, the closed row is built from the response `entry`, or, if it is unusable, from the row that was pressed using `final_outcome`; the queue is not re-read, because a re-read of active items would drop the closed row and its message. In the Deferred tab the closed item is taken out of the tab count and the count line locally until the next read. The Run Detail video list shows no video error text, so item 5's reason appears in Decision Detail only. If several earlier runs are continued, the group text names them (`runs 3 and 5`); that variant is accepted (decision 4 below).

**Designer decisions on gate b39-gate-iii MINOR-5 and advisories (2026-11-18).**
- *`invalid_text` copy: keep.* A browser box cannot send invalid text, but the endpoint is public to any client (scripts, proxies, other browsers, an edited link that bypasses the rewrite), and the SPA must not fall through to a generic failure when the server answers `invalid_text`. The cost is one string. Its acceptance step is now the API and component check in the acceptance observations above.
- *`.form-error` contrast: fix now.* About 3.0:1 at 14 px fails WCAG 1.4.3, which this design requires (4.5:1). The class is used by the new 409 alert and by other form errors, so one darker error text color that reaches at least 4.5:1 on its background fixes all of them. Error meaning stays in text, not color alone.
- *Errors-row Retry name: fix now.* The Retry button's accessible name must contain its target, as every other row control in this design does (SC 2.5.3, 2.4.6): `Retry {video title}`, or `Retry video {id}` when no title is held, and the same for the Deferred tab's retry and `Dismiss deferred item: …`. Without it, a list of identical “Retry” buttons is ambiguous to screen-reader and voice users. The visible label stays `Retry`.
  - *One name pattern for every row control (2026-11-19, review d40e73da).* Every control in an Errors or Deferred row names its target, so no row has a bare `Remove`, `Dismiss` or `View video`. The visible label comes first (SC 2.5.3), then the target `T`. `T` is the video title; with no title it is `video {id}`; with a shared title it is `{title}, video {id}` (the rule above). The names are:

    | Control | Accessible name |
    |---|---|
    | Errors `Retry` | `Retry {T}` |
    | Errors `Remove` (ordinary entry, no dialog) | `Remove error: {T}` |
    | Errors `Dismiss` (`original_decision_unavailable`) | `Dismiss error: {T}` |
    | Deferred `Retry now` | `Retry now: {T}` |
    | Deferred `Dismiss` | `Dismiss deferred item: {T}` |
    | `View video` link, in any row, closed rows included | `View video: {T}` |
    | `Technical details` | `Technical details for {T}` |

    The object word (`error`, `deferred item`) tells `Remove` and `Dismiss` apart from removing the video itself. A closed row's `View video` link follows the same pattern; a list of identical links is ambiguous to a screen-reader links list and to voice users (SC 2.4.4, 2.4.6). Visible text does not change. Where the shipped names use the bare ID after a colon (`Dismiss error: {id}`, `Dismiss deferred item: {id}`), they change to `video {id}`.
  - *Same title on several rows (2026-11-19).* Titles are not unique, so a name made only from the title can repeat. When two or more rows in the list being shown (all rows in Errors, the current page in Deferred, closed rows included) have the same title, each of those rows adds its YouTube video ID, in both places: a visible second line `Video ID: {id}` under the title (as the Deferred tab already does for a row with no title), and the same words at the end of every control name in the row, for example `Retry Same Title, video {id}`, `Retry now: Same Title, video {id}`, `Dismiss deferred item: Same Title, video {id}` and `Technical details for Same Title, video {id}`. A row whose title is unique keeps the plain names, and a row with no title already uses its ID. The check is on exact title text in the rows shown, and is redone whenever the list changes. The visible words (`Retry`, `Retry now`, `Dismiss`, `Technical details`) stay first in each name (SC 2.5.3).
Both are small and low risk; route them to a coder together.

**Designer decisions on the implementation notes (2026-11-18).** All six are accepted; none needs a code change.
1. *Accepted.* In “Runs that decided this video”, a continuation-only run's row reads `Continued an earlier run's decision` in place of the outcome badge. It is truthful and short. The row still links to that run's decision detail for the video, which carries the full `Continues run {N}'s decision` group.
2. *Accepted.* Ordinary Errors entries keep `Remove` and the toast `Error dismissed`, with no dialog, as the shipped UI does. Only `original_decision_unavailable` uses `Dismiss`, its dialog and the toast `Item dismissed from error queue`. The older design lines that describe a remove confirmation for ordinary entries are existing drift, not changed here.
3. *Accepted.* After a 409 the closed row is built from the response `entry`, or from the pressed row with `final_outcome`; the queue is not re-read, because that would drop the closed row and its message. The next normal read replaces it.
4. *Accepted as designed copy.* Several earlier runs read `runs 3 and 5`; with three or more, `runs 3, 5 and 8`; the names are listed in ascending order and never abbreviated.
5. *Accepted.* The unreadable-decision reason (`Playlist additions not finished: the earlier run's decision could not be read.`) appears in Decision Detail only, because the Run Detail video list shows no error text. Do not add error text to the list for this.
6. *Accepted.* The route statistics note is not shown while no view renders per-run action counts. Whoever adds such a view must show the note with it; this stays an open obligation.
Browser, screen-reader and 320 px checks remain outstanding.

#### Errors — Category and Reason Presentation

**Status and scope (2026-11-19):** Design decision on two findings from the real-browser review of build 8e947db (gate b39-gate-iii). Design only; no browser, screen-reader or implementation check of this text has been run. It covers the Errors tab list for video and action entries. It adds no control and changes no retry or dismiss behavior.

**Finding.** The Errors list showed the stored text `diag:v1 phase=routing operation=load_metadata code=provider_error status=503` as the Reason, and the raw value `api_error` as the Category.

**What the design already said.** Before this section, the design did not give wording for ordinary Errors entries, so this is a design gap and not an implementation defect:
- The scenario “Error queue shows failed items with error type, reason, and timestamp” (the error-queue story) and the Errors region (“error row (video title, channel, error type, timestamp, …)”) name a type and a reason but give no wording.
- Section 5 of “Final Outcomes Are Never Reprocessed” gives copy for one code only, `original_decision_unavailable`.
- “Exact production action presentation” (Run Detail and Decision Detail) sets the rule that explanations come from registered codes, never from parsing printable text, and that safe bounded diagnostic facts may be secondary detail. It gives action wording, not Errors wording.
- [Run-outcome diagnostics ARS-019](/docs/architecture/spec/ars-019-safe-diagnostic-contract.md) states that presentation may format admitted facts and does not require showing the `diag:v1` text. Its browser row says: preserve the unavailable flags, distinguish a safe code, and reuse accepted copy.
The shipped list does not break any written copy. It does miss the intent of that rule, and a person reading it must decode a code string. The wording below closes the gap.

**Decision: a plain sentence first, the code kept as a support detail.**
- *Reason cell.* One plain sentence chosen by the stored `code` (and, for `provider_error` and `oauth_error`, its `reason`), from the table below. The browser reads `code`, `status` and `reason` from the closed `diag:v1` grammar; it never matches on prose. The sentence states what happened and nothing else: no cause that the code does not establish, no promise about a later try, and no instruction. Existing links stay as designed; these codes, and only these, add the link `View account status` (to Settings > Account, as in the playlist-confirmation amendment): `oauth_error` (every reason), `authorization_unavailable`, `authorization_changed` and `credential_persistence_failed`. No other code gets it: `provider_error` reasons such as `authError` or `forbidden` do not establish an account problem, and `action_authority_invalid` is not an account state. The link names a place to check current status, not a fix; it is not Reconnect.
- *Technical details.* Under the sentence, a collapsed native disclosure with the visible label `Technical details`. Its accessible name is `Technical details for {video title, or video ID}`, so it contains its visible label (SC 2.5.3) and tells rows apart. Opened, it shows the exact admitted string once, in a monospace face, as selectable text (a person can copy it for support), and the label `Support code`. It wraps inside the cell at every width. It is not repeated in a tooltip, `title` or accessible name of any other control. Opening it moves no focus and announces nothing. It is shown only for a string that passes the `diag:v1` grammar, never for other text. Phase and operation appear only here.
- *Category cell.* `api_error` → `YouTube API error`; `authorization` → `Authorization`; `runtime` → `Processing error`; any other value → `Error`. `Original decision unavailable` keeps its own type label from section 5. In the current code `api_error` is recorded only when the failure is a YouTube API error response (a `youtube.APIError`, in `pipeline.go` and `executor.go`); a failure with no such response, such as a transport error or timeout, is `runtime`. So the label is accurate and stays.

| Stored `code` (and `reason`) | Reason sentence |
|---|---|
| `provider_error`, `quotaExceeded` or `dailyLimitExceeded` | `YouTube's API quota was used up.` |
| `provider_error`, `rateLimitExceeded` or `userRateLimitExceeded` | `YouTube asked YuHaul to slow down.` |
| `provider_error`, `authError`, `forbidden` or `insufficientPermissions` | `YouTube did not accept YuHaul's access for this request.` |
| `provider_error`, `backendError` or `internalError` | `YouTube reported a problem on its side.` |
| `provider_error`, `badRequest` or `invalidParameter` | `YouTube rejected the request as invalid.` |
| `provider_error`, `videoNotFound` | `YouTube could not find this video.` |
| `provider_error`, `playlistNotFound` | `YouTube could not find the playlist.` |
| `provider_error`, `playlistItemsNotAccessible` | `YouTube would not let YuHaul read the playlist's items.` |
| `provider_error`, `notFound` | `YouTube could not find what was requested.` |
| `provider_error`, `playlistContainsMaximumNumberOfVideos` | `YouTube reported that the playlist is full.` Where the playlist-capacity amendment gives wording for the same evidence, that wording governs. |
| `provider_error`, `videoAlreadyInPlaylist` | `YouTube reported that the video is already in the playlist.` |
| `provider_error`, no reason | `YouTube returned an error.` With a stored status: `YouTube returned an error (status {status}).` |
| `oauth_error`, `invalid_grant` | `YouTube no longer accepts YuHaul's saved access.` |
| `oauth_error`, any other or no reason | `YouTube access could not be renewed.` |
| `authorization_unavailable` | `No usable YouTube access was available.` |
| `authorization_changed` | `YouTube access changed while this was in progress.` |
| `credential_persistence_failed` | `YuHaul could not save renewed YouTube access.` |
| `action_authority_invalid` | `YuHaul could not confirm that this run's saved routes allow this playlist change.` |
| `mutation_application_uncertain` | `YuHaul could not confirm whether this playlist action was applied. Repeating it could add the video again, so it remains blocked.` (the existing copy) |
| `original_decision_unavailable` | The existing section 5 detail. |
| `video_unavailable` | `YouTube did not return this video when YuHaul asked for its details.` |
| `timeout` | `YuHaul stopped waiting because a step took too long.` |
| `transport_error` | `A network connection failed.` |
| `invalid_provider_response` | `YouTube's answer could not be understood.` |
| `sqlite_error` | `YuHaul could not read or save its own data.` |
| `canceled` | `The work was cancelled before YuHaul got a result.` |
| `stopped_by_user` | `Stopped by you before it finished.` |
| `ended_by_user` | `Marked as ended by you.` |
| `panic` | `YuHaul hit an unexpected internal fault.` |
| `unknown_error` | `YuHaul didn't identify the cause of this failure.` *(2026-12-11; was "The cause of this failure is not available.", which read as if a known cause were being withheld. `unknown_error` means YuHaul's classifier found no specific cause; ARS-019 keeps its phase and operation as useful facts. See “Run Detail — Why a Haul Failed”.)* |
| `retry_claim_unverifiable` | `YuHaul could not verify which queue items this run had claimed, so it stopped instead of continuing that work.` Context additions are under “Added codes”. |
| `retry_work_removed` | `This retry stopped because the item it was working on was removed by you.` Context additions are under “Added codes”. |
| `stop_settlement_blocked` | `YuHaul could not safely finish stopping this run, so the stop is not settled. This run will not be resumed. Nothing on this page settles it; check YuHaul's logs.` |
| Any other code, including run-level codes such as `snapshot_unavailable`, `snapshot_unreadable` and `checkpoint_unrecognized`, and any value this version does not list | `Reason unavailable.` Never the raw value. |

**Added codes (2026-11-20).** The rows `retry_claim_unverifiable`, `retry_work_removed` and `stop_settlement_blocked` apply wherever a run or video reason shows these codes: Run Detail, Decision Detail and an Errors row. None of the sentences says that anything was or was not sent to YouTube, because the codes do not establish it. The recorded run status stays as it is; the sentence only explains it. `retry_work_removed` is not a fault of YuHaul: it says the person's own removal ended the retry, and the 409 notice in section 3a is separate. Where the reason is shown, the first two sentences take the run they describe, the retry run that stopped, and nothing else:
- *In that run's own Run Detail* (and a Decision Detail of that run): the sentence reads as above, with `this run`, followed by `The videos below show what was recorded.` and no link.
- *Anywhere else, when the API supplies that run's id:* `this run` becomes `run {id}` (`YuHaul could not verify which queue items run {id} had claimed…`; `Run {id}, a retry, stopped because the item it was working on was removed by you.`), followed by `Open the run to see what was recorded.` and the link `View run {id}`.
- *Anywhere else with no run id:* `a retry run` replaces `this run` (`…which queue items a retry run had claimed…`; `A retry stopped because…`), and there is no link and no `Open the run` sentence.
- *Which run the link targets.* It is the retry run that stopped, the run whose reason this is, never the entry's `run_id`: that is the run where the video first failed, and opening it would not show what the retry recorded. *API need:* when the reason is shown beside an Errors or Deferred entry, the entry's existing `retry_run_id` names only the current claim and is empty once the run has settled and the item is back in its queue, so it cannot be relied on. The entry needs a durable id of the last retry run that touched it, or the reason is shown without a link. Run lists and Run Detail already have the run id. The support code under `Technical details` is what to quote when reporting `retry_claim_unverifiable` (Errors rows). `stop_settlement_blocked` also arises when startup is blocked, and then the app is not running, so this sentence is only ever read in the process that survived; the person has no control to offer for it. The architect owns what each code means; if that changes, the sentence changes, not the structure.

**Other states.** Raw text is never shown. Under ARS-019 the API returns either a normalized `diag:v1` string or nothing: it converts the older fixed messages it recognizes into `diag:v1` and withholds any other text. A reason that is not a `diag:v1` string is therefore a contract breach by the API; show `Reason unavailable.` and no `Technical details`, and never echo it. An empty reason keeps `Reason unavailable` when the API sets `error_message_unavailable`, otherwise `No reason provided`. A closed entry (section 4 of the final-outcomes copy) keeps its original reason, shown this way. Other places that show a stored video failure with no accepted copy (for example Decision Detail's video reason) reuse this table; do not add error text to the Run Detail video list.

**Accessibility and fit.** Target WCAG 2.2 AA. The sentence is ordinary text at the same size and 4.5:1 contrast as other cell text (SC 1.4.3). The disclosure is keyboard operable with Enter and Space, exposes its open or closed state, and has a visible, unobscured focus (SC 2.1.1, 2.4.7, 2.4.11). The support code has no horizontal scroll at 320 CSS px and 200% zoom (SC 1.4.10). Meaning is carried by text, not color.

**Acceptance observations.** With a real server and one entry per row family of the table: each Reason cell reads its sentence and no `diag:v1` text is visible until `Technical details` is opened; opened, it shows the stored string exactly; two rows with the same title show `Video ID: {id}` and have different names for Retry, Remove or Dismiss and `Technical details` (the same-title rule under “Errors-row Retry name”), each beginning with its visible label; an unknown code reads `Reason unavailable.`; the closed row and the section 5 row are unchanged; keyboard, screen-reader and 320 px passes.

**Limits.** The sentences claim only what each code's name and ARS-019 establish. The architect owns what each code means; if a code's meaning differs, the sentence changes, not the structure. Which entries offer Retry is unchanged and is not decided here.

#### Run Detail — Why a Haul Failed

**Status and scope (accepted design, 2026-12-11; implemented in PR #23, released in `v1.7.0`).** The run-level failure region on Run Detail ("Haul failed" / "Haul interrupted" with its time and reason). Haul 109 (scheduled, failed during discovery) showed *"A reason was recorded for this haul, but it cannot be displayed safely."* Nothing had been withheld. Its stored reason was `diag:v1 phase=discovery operation=discover code=unknown_error`. The server sends that admitted reason **and** sets `failure_reason_unavailable`, because `unknown_error` carries no cause detail ([ARS-019](/docs/architecture/spec/ars-019-safe-diagnostic-contract.md): "Caller phase/operation remain useful; cause detail is unavailable"). The client checked the flag first, so it showed the "withheld" sentence for what is really "cause not identified" and dropped the phase and operation it had received. This section separates the two. It also defines the "where" words that Yu's Ill bubbles use ([Depot Board redesign §6.3](/docs/design/design-spec/depot-board-redesign.md)). Copy is shown after the Depot Board §4 substitutions ("haul"). No API change is needed: the four cases below can all be told apart from `interrupt_reason` and `failure_reason_unavailable` as they are sent today.

**Cases, decided in this order** (the browser reads the closed `diag:v1` fields, never prose):

| Case | Data | Reason text |
|---|---|---|
| 1. Specific cause | `interrupt_reason` present, its `code` is not `unknown_error` | The code's sentence from the Errors reason table (“Errors — Category and Reason Presentation”), then "It failed while {where}." when {where} is known. `Technical details` with the support code, as today. |
| 2. Cause not identified | `interrupt_reason` present with `code=unknown_error` (the server also sets `failure_reason_unavailable`; the flag does **not** make this case 3) | "YuHaul didn't identify the cause of this failure." then "It failed while {where}." when {where} is known. `Technical details` with the support code. |
| 3. Withheld | `failure_reason_unavailable` set and no `interrupt_reason` | "A reason was recorded for this haul, but it can't be shown safely." (the existing sentence, kept only for this case) |
| 4. None | neither | "No failure reason was recorded for this haul." (for an interrupted haul: "No interruption reason was recorded for this haul.") |

For an **interrupted** haul, cases 1 and 2 read "It stopped while {where}." and case 2 reads "YuHaul didn't identify why this haul stopped." A haul **discarded** or **marked as ended** by the person keeps its accepted status line and copy ("Haul failed — discarded by user." / "…marked as ended by user (legacy haul)."). No cause sentence is added, because the person ended it.

**{where}**: the reason's `operation` in plain words when this table lists it, else its `phase` in the existing phase labels (lower case), else nothing (the sentence is left out). `unknown` is never shown.

| `operation` | {where} |
|---|---|
| `start_run` | starting the haul |
| `load_run` | loading the haul's saved record |
| `load_token` | loading YouTube access |
| `select_inputs` | choosing which videos to process |
| `capture_selection` | saving which videos to process |
| `discover` | discovering new videos |
| `subscriptions_list` | reading your subscriptions from YouTube |
| `channels_list` | reading channel details from YouTube |
| `playlist_items_list` | reading a channel's uploads from YouTube |
| `videos_list` | reading video details from YouTube |
| `load_metadata` | loading video details |
| `apply_exclusions` | checking no-entry lists |
| `detect_duplicates` | checking for duplicates |
| `evaluate_video` | evaluating routes |
| `record_decision` | saving a route decision |
| `execute_action` | adding videos to playlists |
| `playlist_items_insert` | adding a video to a playlist on YouTube |
| `record_action` | saving a playlist action |
| `retry` | retrying earlier work |
| `refresh_token` | renewing YouTube access |
| `dispatch_request` | sending a request to YouTube |
| `record_phase` | saving the haul's progress |
| `finalize_run` | finishing the haul |
| any other | — (fall back to the phase) |

**What the person can do**, after the reason, for a failed haul that the person did not end (each part only when true):
- "YuHaul won't resume this haul. The next scheduled haul or Haul Now starts a new one." (A failed haul is final; this promises nothing about which videos the next haul finds, because a channel whose scan did not finish saves no scan point and the next scan counts back with the lookback then saved; see “Initial Upload Lookback — Settings”.)
- When the haul's `videos_failed` is above 0: "{n} of its videos failed. Any still waiting are in Errors." with the link **Open errors**.
- In cases 1 and 2: "If this keeps happening, the support code under Technical details helps when reporting it."
- Nothing says the problem is fixed, temporary, or will or will not happen again.

**Haul 109 now reads:** "Haul failed · 12/11/2026, 12:41:43 AM. YuHaul didn't identify the cause of this failure. It failed while discovering new videos. YuHaul won't resume this haul. The next scheduled haul or Haul Now starts a new one. If this keeps happening, the support code under Technical details helps when reporting it." Then `Technical details`. Yu: "Yu · ill", "Haul 109 failed while discovering new videos." and "I couldn't tell what went wrong." [Read why].

**Visual and accessibility.** The cause sentence keeps today's failure styling (`bad-text`). The "What the person can do" sentences are ordinary `ink` text, so only the failure itself is in the failure colour. The region keeps its heading, which is the target of Yu's [Read why] (focus moves to it; SC 2.4.3). Meaning is in the words, not the colour (SC 1.4.1); `Technical details` behaves as in the Errors section.

**Checks.** (1) `unknown_error` with phase and operation → case 2 with "It failed while discovering new videos.", never the withheld sentence. (2) The flag with no `interrupt_reason` → case 3 only. (3) A `provider_error`/`quotaExceeded` reason → "YouTube's API quota was used up. It failed while …". (4) An operation not in the table with phase `routing` → "…while evaluating routes."; `phase=unknown operation=unknown` → no where sentence. (5) A discarded haul shows its accepted line and no cause sentence. (6) `videos_failed` 0 → no Errors sentence.

#### Run Detail — Simplified Video Outcomes List

**Status and scope (accepted design, 2026-12-11; implemented in PR #36; see the implementation note at the end of this section).** Owner request (2026-12-11): "I think this table needs a rework. It's a bit crowded and maybe too much information on this site. Since I can click on the video and get more details there, maybe this can be simplified?" Each row showed a thumbnail placeholder, the title, a "Current/local information" link, the video ID, a raw `Observed at` timestamp, Journey ›, channel name and ID, the outcome chip, "Route results" and one line per route with its own Details button; with three routes one video took about 450 px. Now the haul page answers *what happened to each video* in one compact row, and the Journey (Decision Detail) holds the evidence. This section **overrides** the list-row parts of “Run Video Recognition — Current Local Context”, the per-row lines of “Compact route lines on the Run Detail list” and the Run Detail row of the “Unavailable on YouTube” copy table; everything it doesn't mention there stays. Decision Detail is unchanged except for the `Observed at` format below. Copy is shown after the Depot Board §4 substitutions. Mock-up: [before and after, 1280 and 360 px](depot-board-redesign-mockups/haul-video-outcomes-simplified.html).

**Walkthrough.** Mats opens haul 112. Under the outcome filters, one sentence says that titles and channels are YuHaul's current information and that the Journey has the full record. Each video is one row: "dindee - BIG BIG BIG", "House Nation · 4:12", then ✕ **Turned away** no route matched. "Late Night Jazz Mix" reads ✓ **Delivered** to mixes (6b1e20da). "REACTION: Fireship explains Rust…" reads ⛔ **No entry** Fireship (6f1105be): title contains "reaction" (+2 more routes), with **Show all 3 route exclusions**. He clicks a row and the Journey shows every route, the IDs and when the information was observed.

##### The row

| Part | Content |
|---|---|
| **Title** (the row's one link, to the video's Journey) | The display title, or the availability text of “Run Video Recognition” (`Video title unavailable`, `… — local metadata expired`, `Video title not recorded`, `Video title unavailable for display`) followed by `· Video ID {id}`. When two rows on the page have the same title, each adds `· Video ID {id}`. |
| **Meta line** (muted, under the title) | The source channel's name, or `Channel ID {id}` when no name is held, or the channel availability text; then `· {duration}` when a duration is known (a known zero is `0:00`). A missing duration is left out here; the Journey shows why. |
| **What happened** | The recorded outcome chip (text and icon, unchanged), then one short reason from the table below, in ordinary text. |
| Extra line, only when required | `Live status unknown` (simulations, as “Live and Upcoming Videos” requires in the list row); nothing else. |

The whole row is clickable through the title link (a stretched link; the row shows a pointer and a decorative `›` at its end, hidden from assistive technology). Only the No entry disclosure below sits above it and receives its own clicks. There is no separate "Journey ›" link, thumbnail placeholder, "Current/local information" link, video ID, channel ID or `Observed at` on the row.

##### The short reason, by outcome

Reasons come only from recorded values and registered codes, never from message text. `{route}` is the route label of the accepted route-identity rule: `{name} ({id8})`, `{name} (current name, {id8})` or `Route name unavailable ({id8})`.

| Outcome | Reason (production) | Simulation |
|---|---|---|
| Delivered | `to {route}` for each route whose playlist action succeeded, in evaluation order; after two, `+{n} more`. A video whose additions continue an earlier haul's decision: `continues haul {N}'s decision` (no route is named, because no route was evaluated in this haul). | Chip `Hypothetical delivered`; reason `would go to {route}`, never "to" |
| Turned away | `no route matched` only when at least one route decision is recorded and **every** recorded decision is a condition non-match; otherwise (any exclusion skip, including a generic-only legacy one, any disabled or final-route skip, no recorded decision, or `route_decisions` missing) `no route took it` ([OC-005](/docs/requirements/obligation-contracts/oc-005-decision-evidence-attribution-and-availability.md) Guarantee 8, ruling b, 2026-12-11). Neither names a cause; the Journey has every route's cause. | same words |
| No entry | The **first** excluded route in evaluation order with its rule in the compact vocabulary of “Compact route lines”: `{route}: {rule}`, for example `Fireship (6f1105be): title contains “reaction”`; the incomplete states keep their compact wording (`{route}: rule unavailable (record incomplete)`, etc.). When more routes were excluded: ` (+1 more route)` or ` (+{n} more routes)` and the disclosure below (2026-12-11: singular for one). | same, under the hypothetical chip |
| Holding bay | By the haul's recorded `deferred_reason` (the run-video operational reasons of [ARS-019](/docs/architecture/spec/ars-019-safe-diagnostic-contract.md), not the queue reasons of the Deferred tab; corrected 2026-12-11 after the PR #36 review): `quota_exhausted` → `YouTube quota used up` · `api_rate_limited` → `YouTube asked YuHaul to slow down` · `authorization_pending` → `Waiting for YouTube access` (required beside the Deferred result) · `metadata_unavailable` → `video details weren't available` (this is the case the earlier text called "picked up, not yet routed") · `temporary_unavailable` → `a temporary problem` (a known temporary operational constraint, never a failure; it names no cause because the code doesn't) · absent or any other value → `waiting for a later haul`. `Live now` / `Upcoming` only once the list carries a live status (ARS-011); none of these reasons promises when. | same words |
| Returned | `Playlist outcome unknown` when the row supplies an unresolved entry or uncertainty reason (required); otherwise `a playlist addition didn't succeed` (a category, not error text; the reason is on the Journey) | — |
| Unavailable on YouTube | `YouTube did not return this video.` (the accepted copy; "No routes were evaluated." moves to the Journey) | — |
| Not evaluated | By the recorded route decisions (2026-12-11, PR #36 review: a haul stopped after routing left matched videos Not evaluated, and "not reached" was false): **no route decision recorded** → `not reached in this haul`; **at least one route matched** → `matched {route}, not finished in this haul` (first matched route in evaluation order, then `+{n} more`); **decisions recorded, none matched** → `not finished in this haul`; **`route_decisions` missing** (older server) → no reason, the chip alone. None of them says whether anything was sent. | same words |

**Playlist outcome unknown, on any row** (2026-12-11, PR #36 review; required by “Playlist Action Confirmation” and “Stop an Active Run”). Whenever the row supplies an unresolved playlist addition (`unresolved_mutations` not empty, or an explicit uncertainty reason), whatever the outcome, the row shows a second line under the chip and reason: ⚠ `Playlist outcome unknown` (`warn-text`, text with the symbol). The chip and reason stay as recorded; this line never replaces them and never makes the row read as delivered or failed. On a Returned row whose reason is already `Playlist outcome unknown`, the line is not repeated. Example, a stopped haul: — **Not evaluated** `matched Jazz (0ea5166c), not finished in this haul` / ⚠ `Playlist outcome unknown`. A row can therefore have two extra lines at most (this one and a simulation's `Live status unknown`).

**No entry disclosure.** Only on a No entry row with more than one excluded route: the button **Show all {n} route exclusions** (accessible name `Show all {n} route exclusions for {title}`; `aria-expanded`, `aria-controls`). It reveals, in the row, one compact line per excluded route in evaluation order (`{route} — excluded: {rule}`), using the existing compact vocabulary, spoken forms and truthfulness states. It does not show no-match lines, full comparison sentences or per-route Details: those are on the Journey. Opening it doesn't move focus or refetch.

##### Special cases for the reason (2026-12-11, from [ARS-008](/docs/architecture/spec/ars-008-causal-exclusion-capture-and-inspection.md) "Run-video list: action facts for compact rows", `655f6cb`)

The list now carries, per route, `action_counts` (`succeeded`, `failed`, `deferred`, `not_attempted`) and, per video, `continued_decision_run_ids`. The Delivered reason follows ARS-008's consumer rule: production names only routes with `succeeded ≥ 1`; a simulation names matched routes with `not_attempted ≥ 1` ("would go to"); a route listed only in `unresolved_mutations`, or with only failed, deferred or not-attempted rows, is never named.

| Case | Reason |
|---|---|
| **Delivered, but no addition succeeded in this haul** (no route with `succeeded ≥ 1` and no continued haul, for example every action recorded as `already_completed`) | `no playlist addition recorded in this haul` (muted). It names no route and doesn't say why: the list doesn't carry the not-attempted reason, which the Journey shows. |
| **Continues more than one earlier haul** (`continued_decision_run_ids` has several IDs) | `continues decisions of hauls {A}, {B} and {C}` naming every ID in ascending order (one ID keeps `continues haul {N}'s decision`). No route is named. Each number is plain text; the row's link goes to this haul's Journey for the video, which lists every continued group with its own link. |
| **Older server: `route_decisions` missing**, or the Delivered facts `action_counts` / `continued_decision_run_ids` absent | Delivered, Hypothetical delivered and No entry rows read `route details unavailable in this list` (muted). No route, rule, continuation or count is named, and nothing suggests the record is complete. Turned away reads `no route took it` (ruling b needs recorded decisions for `no route matched`). Holding bay, Returned, Unavailable and Not evaluated keep their reasons, which come from the outcome or deferral reason itself. |
| **Simulation, live status** (ARS-011 §8.1: in a dry run, replay or backtest the live status is the video's last production status, current/local) | `Live now (last known)`, `Upcoming (last known)`, or the required `Live status unknown`. In simulations the page note also names live status (below). Production rows keep `Live now` / `Upcoming`, which that haul recorded. |

**Overall Turned away with an excluded route (OC-005 verification case 8; specifier ruling b, 2026-12-11, adopted).** A video Turned away overall while route A didn't match and route B was skipped by an exclusion reads `no route took it`: it names no cause and never says `no route matched`, because B's conditions were not evaluated. This design chooses the cause-free summary rather than naming B's exclusion, to keep the row one line; the Journey identifies A's condition and B's rule. A video whose only recorded decisions are condition non-matches reads `no route matched`.

**No entry disclosure conditions (OC-005 Guarantee 8, ruling a, 2026-12-11, adopted).** The collapsed row shows the first excluded route in evaluation order with its route, rule and configured value (or its incomplete state), and the visible text ` (+{n} more routes)` with the exact count; the button reveals every remaining excluded route, one line each, in evaluation order, without navigation. When the response can't establish that it carries every route decision for the video (an older server, or a partial route list), the row shows **no count and no button**: it reads `{route}: {rule}` followed by ` (other routes: see the journey)`, unless that route is the only excluded one, so it is never presented as the only cause. Rows never contradict the Journey.

##### Above the list

- The outcome filter, count strip, paging and their behavior are unchanged.
- One persistent note directly above the list, replacing both earlier list sentences, tied to the list with `aria-describedby`. In a simulation its first sentence reads *"Titles, channels, durations and live status are YuHaul's current information, not necessarily what this haul saw."* (2026-12-11). Otherwise: *"Titles, channels and durations are YuHaul's current information, not necessarily what this haul saw. A rule shown under No entry is the recorded rule, not the value that was compared. Open a video for its journey: every route's result, IDs and when the information was observed."* The No entry sentence appears only when at least one No entry row on the page **shows a rule**; on an older-server page whose No entry rows read `route details unavailable in this list`, it is left out (2026-12-11, PR #36 review).
- Simulations keep their mode-qualified heading and persistent simulation explanation above the note.
- *(2026-12-11)* The list heading row carries the source label "from YouTube ⓘ" (popover: "Titles, channel names and durations come from YouTube."), before the note. Each row's meta line ends with **Watch on YouTube ↗**, which sits above the stretched title link; see “YouTube Attribution — Source Label and Watch on YouTube”.

##### Layout

- **Desktop:** a two-column table, **Video** and **What happened** (about 46 %). About 64 px per row with a one-line title.
- **Phone:** the existing card layout: title, meta line, then the chip and reason; the disclosure under them. About 100 px per card.
- Titles wrap; nothing is truncated.

##### What moved to the Journey (Decision Detail)

**Journey headline follows the same rules** (2026-12-11, PR #36 review: the Journey said "was turned away: no route matched" for a video with an excluded route, which breaks OC-005 Guarantee 8 ruling b on the detail side). The headline and Yu's Journey bubble ([Depot Board redesign](/docs/design/design-spec/depot-board-redesign.md) §7) use the list's rules: Turned away reads `{title} was turned away: no route matched.` only when at least one route decision is recorded and every one is a condition non-match, otherwise `{title} was turned away: no route took it.`; a simulation reads `…would have been turned away in this simulation: no route matched.` / `…: no route took it.` Not evaluated reads `{title} has not been evaluated yet.` only when no route decision is recorded; with recorded decisions, `{title} was not finished in this haul.` (simulation: `…in this simulation.`). The route cards below the headline already give every route's cause.


Route-by-route results (already there in full), the video ID and channel ID (already there), the current/local label for the video's information (already there), "No routes were evaluated." for an unavailable video (already there), and **`Observed at`**, which the Journey now shows in the person's local time and format ("today at 06:03", "3 Dec at 06:03"), as a `time` element carrying the RFC 3339 value, never the raw timestamp with nanoseconds.

##### Obligations checked

| Obligation | What it requires of the list | Kept as |
|---|---|---|
| [BR-015](/docs/requirements/requirements/br-015-explainable-route-decisions.md) AC11, AC13; [OC-005](/docs/requirements/obligation-contracts/oc-005-decision-evidence-attribution-and-availability.md) Guarantee 8; ARS-008 browser rules | Whenever the list **presents** an exclusion skip, the route, causal rule and configured value are identifiable without opening detail; legacy skips say "rule unavailable"; a list may abbreviate | The No entry reason names the first excluded route and its rule; the others are counted and revealed by the in-row disclosure. Other outcomes don't present an exclusion, so they name none. The counted, in-row disclosure satisfies BR-015 AC11/AC13 and OC-005 Guarantee 8 under the specifier's ruling (a) of 2026-12-11 and its five conditions (see “Special cases for the reason”). Turned away follows ruling (b): `no route matched` only when every recorded decision is a condition non-match, otherwise `no route took it`. |
| OC-005 Guarantees 3 and 7–8 | Current names not presented as historical; the recorded outcome kept separate; a list summary may omit detail, never invent a more specific cause | One page-level current/local note instead of a per-row label (the per-row label was a design choice for partial views, not a contract term; [ARS-007](/docs/architecture/spec/ars-007-current-local-run-video-metadata.md) lets a consumer show `Observed at`, it doesn't require it on the list). Reasons say only what the record holds: "no route matched" only when every recorded decision is a condition non-match, and "not reached in this haul" only when no route decision is recorded (2026-12-11). |
| “Playlist Action Confirmation”; “Stop an Active Run” | `Playlist outcome unknown` beside the result on **any** row with an unresolved addition, and `Waiting for YouTube access` beside a Deferred result, visible on mobile | `Waiting for YouTube access` is the Holding bay reason; `Playlist outcome unknown` is Returned's reason or, on any other outcome, a second line under the chip and reason (2026-12-11) |
| “Live and Upcoming Videos” | `Live now` / `Upcoming` in the row; `Live status unknown` in a simulation row | Kept: reason, and the one extra line |
| “Unavailable on YouTube” | `YouTube did not return this video.` beside the badge | Kept as the reason |
| “Final Outcomes Are Never Reprocessed” | No error text in the list; continuations named on the video view | Returned's reason is a category; Delivered says `continues haul {N}'s decision` so the list doesn't claim a route matched in this haul |
| Simulation labelling (“Simulation Inspection”) | Hypothetical badges and the persistent explanation | Unchanged; Delivered's reason says "would go to" |
| Route identity | Short ID beside every route name where identity matters | Every named route carries `({id8})` |
| Accessible names for row controls | Names contain the visible label and the target | Title link: the title, plus `video ID {id}` when the title is unavailable or repeated; disclosure as above |
| Outcome filter and paging | Unchanged | Unchanged |

##### Accessibility (WCAG 2.2 AA)

- Table semantics on desktop, the existing explicit roles in the card layout (SC 1.3.1). Column headers "Video" and "What happened".
- Chip and reason are text; icons are never the only signal (SC 1.4.1). Compact rule symbols are hidden and spoken in words, as before.
- One link per row in reading order; the stretched click area adds no second tab stop (SC 2.4.3). The disclosure is keyboard operable with visible, unobscured focus and ≥ 24 px target (SC 2.1.1, 2.4.7, 2.4.11, 2.5.8).
- At 320 px and 200 % text, titles and reasons wrap without loss (SC 1.4.10, 1.4.4).
- *Checks:* a screen reader on a No entry row hears the title, "No entry", the route and the spoken rule, and "Show all 3 route exclusions for {title}"; on an unavailable-title row, "Video title unavailable, video ID …"; a Returned row with uncertainty reads "Playlist outcome unknown"; a 3-route Turned away video takes one row of about 64 px at 1280 px.

##### Implementation note (2026-12-11, PR #36)

Implemented in `web/src/lib/video-row.ts` (the reason by outcome), `web/src/components/VideoOutcomeRow.tsx` (the row and the No entry disclosure) and `RunDetailView.tsx`; the list's `action_counts` and `continued_decision_run_ids` come from ARS-008's list action facts. `Observed at` on the Journey reads "today at 06:03" or "3 Dec at 06:03" in the person's locale, inside a `time` element carrying the RFC 3339 instant. Differences from the text above, all because the list response carries no such data:

- `Live now` / `Upcoming`, their `(last known)` simulation forms and `Live status unknown` are not shown, because the list carries no live status. The simulation page note still names live status.
- *Corrected 2026-12-11 (PR #36 review):* the list's `deferred_reason` is the haul-level run-video reason (`quota_exhausted`, `api_rate_limited`, `authorization_pending`, `metadata_unavailable`, `temporary_unavailable`), not the Deferred tab's queue reasons (`stopped_by_user`, `discarded_by_user`, `requeued_by_user`, `discovery_processing_pending`) that this note listed earlier. The Holding bay mapping in the reason table now uses the haul-level codes; any other value reads `waiting for a later haul`.
- `(other routes: see the journey)` is not used. The server returns every route decision for a video or fails the request (ARS-008), so a shortened list can't occur. When `route_decisions` is missing, or a No entry video has no exclusion decision in it, the row reads `route details unavailable in this list`, with no count and no button.

Measured in headless Chrome on seeded haul 112: about 68 px per one-line row at 1280 px and about 130 px per card at 360 px, against the design's 64 px and 100 px. The phone cards keep the existing card padding and border.

#### Run Video Recognition — Current Local Context

**Amendment scope (2026-11-06):** Improve recognition in the Run Detail video list and Decision Detail using permitted local title, source-channel display name and duration. This is the bounded independent read slice in [OC-005](../../requirements/obligation-contracts/oc-005-decision-evidence-attribution-and-availability.md) and the provisional [decision-evidence architecture](../../architecture/design/ard-004-run-attributed-evidence-and-metadata-lifecycles.md), not full historical evidence delivery. Reuse US-013, US-014 and SC-002; the user's Run15 feedback shows that IDs and generic exclusion badges alone do not meet their recognition/explanation goal. No new story capability, subscription-name capability, metadata storage, date meaning, or retention permission is introduced. The full historical comparison/reproduction promise remains blocked, not waived by truthful unavailable copy.

**Walkthrough:** An operator opens a backtest's video list. Where permitted metadata exists locally now, the row shows a recognizable title and source channel, explicitly marked as current/local information. Opening detail preserves the same run/video and hypothetical outcome. The operator sees that local information separately from recorded route evidence. A legacy exclusion says its specific rule and compared input are unavailable; the current title never becomes an explanation of what the historical run compared. If metadata has expired, labeled identifiers remain usable without exposing the expired values or calling YouTube.

**Information hierarchy and exact copy:**

- Run Detail retains its existing outcome filters, pagination, mode-qualified heading and outcome column. Show the title as the video link, `Source channel` as the source label/column, and the recorded outcome independently. IDs are secondary reference text, never unlabeled title/name substitutes. Do not add a wall of topic pills or fetch detail per row to manufacture recognition.
- *(List parts superseded 2026-12-11 by “Run Detail — Simplified Video Outcomes List”: one page-level note, no per-row label, IDs only as fallbacks, `Observed at` on the Journey only. Kept below as history.)* Place this persistent explanation directly above the video list: `Video information is current/local display context, not necessarily the information evaluated by this run.` The title/source columns belong to this explanation, not to the recorded evidence region. Each row with available display context also shows `Current/local information` beside/below its recognition text so the attribution survives mobile cards and partial views. When any row has route lines, add directly beneath it the list-level sentence defined in “Compact route lines on the Run Detail list”.
- In Decision Detail, preserve the existing page H1, run identity and Back to run link. The video-info card precedes the outcome and route evidence. Its title is the available display title or `Video title unavailable`. Show `Source channel: {name}` or `Source channel name unavailable`. Below the card heading, show `Current/local information — not necessarily the information evaluated by this run.` Label duration `Duration`; show a known zero as `0 seconds`, never as absent. Other known durations use the existing duration format.
- Show `Video ID: {id}` and `Channel ID: {id}` as secondary labeled text. In the list, keep the video ID visible when the title is unavailable, so identical unavailable-title links remain distinguishable; show channel ID when the source name is unavailable. In detail both IDs remain available regardless of recognition metadata. Preserve the accepted muted short UUID beside each route name; this amendment does not remove route disambiguation.
- Where a field has a trustworthy observation/fetch time, label it `Observed at {time}` (in Decision Detail, in the person's local time and format; never the raw RFC 3339 value, 2026-12-11) alongside that field or a clearly associated shared timestamp. Do not label it as run-time input or use run start/discovery time as a substitute. Do not invent a timestamp when unknown. Apply availability independently: missing title does not hide an available duration or source name.
- Only title, source-channel display name and duration are added by this slice. Existing publication/thumbnail design is not a request to expose expired rows, load external images, or add those fields here. Do not infer a separate subscription name from channel identity. Current/local metadata may change between list and detail reads without changing the recorded decision.

**Per-field availability:** Use the following text only when supported by the inspection response. The UI does not diagnose absence from a null field, missing database row or empty string. No fingerprint/hash is a title; no fallback to a channel-name store with unestablished provenance/freshness is permitted.

| Field state | Title | Source-channel name | Duration |
|---|---|---|---|
| Available and eligible now | Display title | Display name | Known duration, including zero |
| Unavailable, cause unknown | `Video title unavailable` | `Source channel name unavailable` | `Duration unavailable` |
| Known expired | `Video title unavailable — local metadata expired` | `Source channel name unavailable — local metadata expired` | `Duration unavailable — local metadata expired` |
| Known not captured | `Video title not recorded` | `Source channel name not recorded` | `Duration not recorded` |
| Known withheld | `Video title unavailable for display` | `Source channel name unavailable for display` | `Duration unavailable for display` |
| Context read failed | Keep any independently available fields; identify the affected context with `Could not load local video information.` and `Retry local information`. Do not turn this into expired/not-recorded or hide successfully loaded decisions. | Same context failure | Same context failure |

Withhold expired/inactive fields at their release deadline, even if cleanup has not removed their stored values. No stale-value preview, raw sensitive reason, provider refresh control or YouTube call is introduced. `Retry local information` rereads local retained context for the same run/video only; no evaluation or mutation. If the response cannot separate context failure from a failed decision read, show the truthful decision-read failure rather than invent partial success. Exact API shape belongs to Architecture.

**Exclusion evidence:** The later “Causal Exclusion — Run List and Decision Detail” amendment below replaces the generic-only presentation for captured causes. Keep the overall outcome separate from route evidence. Generic-only historical rows remain incomplete; do not claim an absence was never recorded unless the evidence supports it.

An exclusion describes supporting route evidence, not the cause of every route or the whole video's category. Disabled and final-route skips retain their separate reasons; none is a failed condition or an execution failure. Never recompute a historical match from current metadata, configuration, or a snapshot rule list.

**Simulation and missing actions:** Retain the accepted hypothetical labels and persistent simulation explanation on both views. Recognition context does not imply fresh discovery or evaluation completion. Simulated actions remain `Not attempted`; no action record remains `No simulated actions recorded for this video.` Do not infer a playlist target, successful insertion, run failure, or complete route coverage from missing actions or a generic exclusion. Keep the existing production outcome/attempt distinctions unchanged.

**Read recovery and continuity:** Preserve the requested run/video on direct link, refresh, retry and Back. Missing run mode retains the existing safe context gate, never production-default interpretation. A conclusive missing decision shows `No decision record found for this video in this run.` A failed decision read ends loading with `Could not load decision evidence. This loading error does not determine the run's result.` Offer `Retry decision evidence` and `Back to run`. Retry only reads local retained information; late responses from another run/video never replace the selected record. Back restores the originating list filter/page where available. These recovery states express OC-005, not a new run lifecycle or restart capability.

**Accessibility/responsive checks:** Target WCAG 2.2 AA. Keep attribution, missing-field reasons and hypothetical qualifiers visible ordinary text, not hover-only content (SC 1.3.1, 1.4.1). At 320 CSS px and 200% text zoom, use the existing stacked video cards and single-column detail; titles, IDs, source names and unavailable copy wrap without clipping or page-level horizontal scrolling (SC 1.4.4, 1.4.10). Normal and muted text meet 4.5:1 contrast; controls/focus indicators meet applicable 3:1 non-text contrast (SC 1.4.3, 1.4.11). Title links and retry/Back controls have visible, unobscured keyboard focus and meaningful names; unavailable-title links include the video ID in their accessible name and visible secondary text (SC 2.1.1, 2.4.3, 2.4.7, 2.4.11, 4.1.2). Use at least 24 CSS px targets or applicable spacing exceptions, preferably 44 px for touch (SC 2.5.8). Navigation focuses H1; local-context retries/background reads do not steal focus. Announce context read failure/recovery once, politely, not every field or poll (SC 4.1.3). Keep the same reading order and labeled metadata relationships for screen readers.

**Downstream observations:** Check list → detail with available title/source/duration, partial fields, zero duration, unknown-cause absence, known expiry exactly at the deadline, known not-captured/withheld, and a context read failure/recovery with usable decisions. Change local metadata between reads: attribution remains current/local and historical cause remains unchanged. A Run15-shaped generic exclusion remains explicitly incomplete even beside a useful title; one excluded route plus a matching route retains the recorded overall category. Direct links and failed/not-found reads terminate truthfully; retry preserves identity and makes no YouTube call or new evaluation. Verify mobile, keyboard and screen-reader recognition without relying on pills, color or unlabeled IDs. These are intended checks, not observed implementation acceptance.

**Open authority boundary:** Full historical-input reproduction remains unresolved under OC-005/BR-015 and the architecture's retention boundary. The independently specified causal-reference explanation below does not resolve that boundary. Compliance/research and Architect own establishing a permitted realization; if it cannot meet the accepted promise, the product owner decides any precise scope amendment. This does not certify existing raw audit release/storage as safe or complete.

#### Causal Exclusion — Run List and Decision Detail

**Scope and sources (2026-11-07):** This amendment refines existing US-013, US-014 and SC-002, not a new workflow. It applies to production and simulation decisions under [BR-015 AC10–13](../../requirements/requirements/br-015-explainable-route-decisions.md), [OC-005](../../requirements/obligation-contracts/oc-005-decision-evidence-attribution-and-availability.md), and [decision-evidence ARS-008](../../architecture/spec/ars-008-causal-exclusion-capture-and-inspection.md). The user's accepted exception for old generic-only records does not excuse missing capture in newly evaluated decisions. No retention permission or new external refresh is implied.

**Walkthrough:** An operator sees a rejected video in a run. Its list row separately says that route A did not match and route B was skipped by exclusion #3 in that run's configuration; the specific rule and comparison are visible without opening detail. In detail, route B says its recorded match prevented its conditions from being evaluated. The configured phrase appears only if permitted for display, and the unavailable compared input is labeled separately. If an old row has only a generic skip, both views say `Rule unavailable` and explain that the record is incomplete. A later rename or a current title does not rewrite this explanation. Simulation stays hypothetical.

**Placement and attribution:** Retain the video-level recorded outcome and mode labels separately. For every presented route decision on the Run Detail list row, show one compact route line directly with that video (see “Compact route lines on the Run Detail list” below), not only in a tooltip or detail. Show all such route causes, including when multiple routes exclude the same video; do not imply complete route coverage from a partial response. The full record is one control away (the route's “Details” disclosure) and in Decision Detail. In Decision Detail place the same information inside the corresponding route card after `Skipped — excluded from this route.` and before conditions/actions. Preserve other routes' distinct results. In Decision Detail and in the list's expanded route details show route UUID alongside its label (the list's compact line shows the short ID instead): `Route: {name} (ID: {uuid})` for `run_snapshot`; `Route: {name} (current/local name; ID: {uuid})` for `current_local`; `Route name unavailable (ID: {uuid})` for `unavailable` or unrecognized attribution. A current name is recognition only, not a historical name. If the UUID is unavailable due to a failed mandatory read, show the existing safe read failure, not an invented identity.

**Captured, supported cause:** For `available`, display `Recorded causal exclusion: configuration {config_version_id}, exclusion #{index + 1}.` The ordinal is the occurrence in that run's complete configuration, not a position in today's editor. Follow with `Matched rule: {comparison sentence}.` and `Conditions were not evaluated for this route because this exclusion matched.` Decision Detail and the list's expanded route details show all three facts as ordinary text. The list's compact line carries only the rule, in the vocabulary below. Render only released configured values as text, never HTML. Do not disclose or reconstruct a withheld value through another field.

| Type / comparison | Comparison sentence; `{value}` is the original permitted configured value |
|---|---|
| channel / exact | `Channel ID exactly equals configured channel ID “{value}”` |
| video / exact | `Video ID exactly equals configured video ID “{value}”` |
| title / trimmed_equal_fold | `Title equals configured title “{value}”, ignoring surrounding whitespace and case` |
| word / lowercase_substring | `Title contains configured substring “{value}”, ignoring case` |
| duration_min / strict_less_than | `Duration is strictly less than configured minimum {value} seconds` |
| duration_max / strict_greater_than | `Duration is strictly greater than configured maximum {value} seconds` |

For `configured_value_status: withheld`, replace the value with `value unavailable for display`, keeping the field, comparison and occurrence; add `Configured value unavailable for display.` For `unavailable`, replace it with `value unavailable` and add `Configured value unavailable.` Do not say the rule was not captured. Do not substitute blank or zero. After the comparison in Decision Detail and in each route's expanded details show `Compared input unavailable in this rule-reference record.` On the list, the one list-level sentence below covers it. This means the projection provides no historical input; it does not assert expiry, emptiness or a known reason. Do not substitute current/local metadata, another route's audit or current rules. The recorded match explains the branch, not independent reproduction.

**Incomplete and incompatible states:** Preserve the route's recorded skip and the video's recorded overall outcome in every case. For `not_recorded`, including old generic-only rows and a missing causal object from an older response, show `Route exclusion recorded; rule unavailable. This explanation is incomplete.` Do not assert the cause of absence or infer a rule from a single candidate. For `definition_unavailable`, show `Route exclusion recorded; the captured rule definition is unavailable. This explanation is incomplete.` For `unsupported`, show `Route exclusion recorded; the captured rule cannot be interpreted by this version. This explanation is incomplete.` For `invalid_reference`, show `Route exclusion recorded; the captured rule reference is invalid. This explanation is incomplete.` For an unknown status or comparison use the unsupported wording, never echo unknown raw values. Where a valid configuration ID and nonnegative occurrence are supplied for an unresolved reference, show `Captured reference: configuration {id}, exclusion #{index + 1}.` Show only supported scalars and never imply a usable definition or match. All these states also show `Compared input unavailable in this rule-reference record.` in Decision Detail and expanded details (the list uses its one list-level sentence). The first two unavailable situations must not be collapsed: absence of a captured rule and an unresolvable captured definition are different. No actual query/read failure becomes an unavailable-rule success.

**Compact route lines on the Run Detail list (2026-11-11 amendment).** *(2026-12-11: the list no longer shows one line per route; see “Run Detail — Simplified Video Outcomes List”. The compact vocabulary, spoken forms and truthfulness states below still apply to the No entry reason and its disclosure. The rest of this subsection is kept as history.)* A user report showed that the full explanation takes about eight lines per route, which hides which rule was rejected and why. The list now shows one compact line per route. Decision Detail is unchanged and keeps the full explanation. This changes presentation only; every truthfulness rule above still holds, moved to the expanded details and one list-level sentence.

*Walkthrough:* A rejected video's row shows its recorded outcome, then “Route results” with one line per route, in evaluation order: “New Listens (a3f5b2c1) — excluded: duration < 75 s” and “Fireship (6f1105be) — no match: needs channel name = “Fireship””. The person sees at once which route and which rule. Pressing “Details” on a line opens that route's full record in place: the full route ID, configuration and exclusion number, the full comparison sentence, and the compared-input note. Observable success: each route's outcome and key reason are readable without opening anything, and nothing is dropped, only moved.

*Line format.* One list item per route: `{route label} — {outcome}` or `{route label} — {outcome}: {reason}`. A line may wrap at narrow widths but never holds more than one route. The outcome is text, with an icon that is never its only signal.

*Route label.* The route name followed by the muted short ID, the first 8 hex characters of the route UUID, as in the accepted route-identity rule. The short ID is always shown, so same-named routes stay distinct.

| Attribution | Compact label |
|---|---|
| `run_snapshot` | `{name} ({id8})` |
| `current_local` | `{name} (current name, {id8})` |
| `unavailable` or unrecognized | `Route name unavailable ({id8})` |

*Group heading.* Above the lines: `Route results` for production runs, `Simulated route results` for dry run, replay and backtest. Simulated lines are otherwise worded the same; the heading and the existing hypothetical outcome and persistent simulation explanation carry the simulation labelling. No line says a playlist was changed. In the expanded details of a simulated route, the first line is `Simulated result. No playlist was changed.`

*Outcomes and reasons.*

| Recorded result | Compact line (example) |
|---|---|
| Matched | `Music Discovery (b7e9d4f2) — matched` |
| Did not match, failed condition available | `Fireship (6f1105be) — no match: needs channel name = “Fireship”` |
| Did not match, no failed condition on the list read | `Fireship (6f1105be) — no match` |
| Excluded, captured rule | `New Listens (a3f5b2c1) — excluded: duration < 75 s` |
| Skipped, earlier final route matched | `Ambient (c1d8e3a9) — skipped: an earlier final route matched` |
| Skipped, route disabled | `Old Route (d4e5f6a7) — skipped: route disabled` |

*Short rule vocabulary for exclusions* (`{v}` is the permitted configured value; text values appear in curly quotes, numbers and durations do not). The compact form is a summary; the full comparison sentence stays in the details. Screen readers get the spoken form, never the symbol (see Accessibility).

| Type / comparison | Compact | Spoken |
|---|---|---|
| channel / exact | `channel ID = “{v}”` | channel ID equals {v} |
| video / exact | `video ID = “{v}”` | video ID equals {v} |
| title / trimmed_equal_fold | `title = “{v}” (any case)` | title equals {v}, any case |
| word / lowercase_substring | `title contains “{v}” (any case)` | title contains {v}, any case |
| duration_min / strict_less_than | `duration < {v} s` | duration less than {v} seconds |
| duration_max / strict_greater_than | `duration > {v} s` | duration greater than {v} seconds |

*Short vocabulary for route conditions* (fields `title`, `channel_name`, `description`, `channel_id`, `duration_seconds`; operators as in the Route Editor). A failed condition is shown as what the route needs, because the list does not hold the video's compared value and “not equal” would claim one. No case or whitespace semantics are stated; the details show the operator and value as recorded.

| Field type / operator | Compact | Spoken |
|---|---|---|
| text / contains | `{field} contains “{v}”` | {field} contains {v} |
| text / equals | `{field} = “{v}”` | {field} equals {v} |
| text / starts_with | `{field} starts with “{v}”` | {field} starts with {v} |
| text / ends_with | `{field} ends with “{v}”` | {field} ends with {v} |
| text / matches_regex | `{field} matches pattern {v}` | {field} matches pattern {v} |
| duration_seconds / equals | `duration = {v} s` | duration equals {v} seconds |
| duration_seconds / greater_than | `duration > {v} s` | duration greater than {v} seconds |
| duration_seconds / less_than | `duration < {v} s` | duration less than {v} seconds |
| duration_seconds / between | `duration {min}–{max} s` | duration between {min} and {max} seconds |

`{field}` is `title`, `channel name`, `description` or `channel ID`. The line is `no match: needs {condition}`. If several conditions failed under AND, show the first in recorded order and add ` (+{n} more)`. If the route uses OR, show `no match: none of {k} conditions matched` and leave the conditions to the details. Values longer than 40 characters are cut to 40 with `…` inside the quotes and shown in full in the details; a cut value is never presented as complete.

*Truthfulness states, kept short.* Each replaces the rule part of the line, and the route's recorded outcome stays in front.

| State | Compact line (example) |
|---|---|
| Legacy, `not_recorded` | `Fireship (6f1105be) — excluded: rule unavailable (record incomplete)` |
| `definition_unavailable` | `Fireship (6f1105be) — excluded: rule definition unavailable (record incomplete)` |
| `unsupported`, unknown status or comparison | `Fireship (6f1105be) — excluded: rule not readable by this version (record incomplete)` |
| `invalid_reference` | `Fireship (6f1105be) — excluded: rule reference invalid (record incomplete)` |
| Value `withheld`, exclusion | `New Listens (a3f5b2c1) — excluded: duration less than (value unavailable for display)` |
| Value `unavailable`, exclusion | `New Listens (a3f5b2c1) — excluded: duration less than (value unavailable)` |
| Value `withheld` or `unavailable`, condition | `Fireship (6f1105be) — no match: needs channel name equals (value unavailable for display)` |
| Route name unavailable | `Route name unavailable (6f1105be) — excluded: duration < 75 s` |

Use the spoken wording as the text when a value is withheld or unavailable, so no symbol stands next to a missing value. Never echo an unknown raw value. Never write that a rule was not captured when it was captured but cannot be read, and the two unavailable states keep their separate wording. A failed read of the list ends in the existing error and retry state, not in one of these lines.

*List-level sentence.* Directly under the existing video-information sentence above the list, shown once and only when at least one row has route lines: `Route results show the recorded rule, not the video value that was compared. Use Details for the full record.` This takes the place of repeating “Compared input unavailable in this rule-reference record.” on every route.

*Expanded details.* Each route line ends with a “Details” disclosure button. Its visible text is `Details`. Its accessible name is `Details for route {name} ({id8})`, or `Details for route name unavailable ({id8})`; it has `aria-expanded` and `aria-controls`. Opening it shows, in this order and as ordinary text, only the parts that apply:

- `Simulated result. No playlist was changed.` (simulations only)
- `Route: {name} (ID: {uuid})`, or the `current_local` or `unavailable` form defined above. For `current_local`, add `This is the current route name, not necessarily the name when this run was evaluated.`
- For a captured exclusion: `Recorded causal exclusion: configuration {config_version_id}, exclusion #{index + 1}.` then `Matched rule: {comparison sentence}.` then `Conditions were not evaluated for this route because this exclusion matched.` then `Compared input unavailable in this rule-reference record.`
- For an incomplete state: the full accepted sentence from “Incomplete and incompatible states”, `Captured reference: configuration {id}, exclusion #{index + 1}.` where valid, and the compared-input sentence.
- For a no-match line whose conditions are on the list read: each condition as `{field} {operator} {value} — not met`. Otherwise: `Condition details are in the full decision detail.`
- A link `Open full decision detail` to this video's Decision Detail.

Opening or closing does not move focus, does not refetch, and does not change other lines. State is not kept across reload. Closed is the default.

*Many routes.* Show the first 5 route lines in recorded evaluation order. If more exist, show the button `Show {n} more route results` (accessible name `Show {n} more route results for {video title}`), which reveals the rest in the same order. The count keeps the list from implying that coverage is complete. Never reorder lines by outcome.

*Accessibility.* WCAG 2.2 AA. The group is a labelled list (`Route results` or `Simulated route results`); each route is one list item. Compact symbols (`=`, `<`, `>`, `–`) are hidden from assistive technology and replaced by the spoken wording (SC 1.3.1). Outcome is text plus icon, never color alone (SC 1.4.1). The “Details” button meets target size, has visible unobscured focus and is keyboard operable (SC 2.5.8, 2.4.7, 2.4.11, 2.1.1); its visible label is contained in its accessible name (SC 2.5.3). Wrapping at 320 CSS px and 200% zoom loses no text (SC 1.4.10, 1.4.4). Expanding does not steal focus; the expanded region is announced by `aria-expanded`, not a live region.

*Decision Detail.* Unchanged: each route card keeps `Skipped — excluded from this route.`, then the full causal block, with the full UUID and the compared-input sentence. The list's compact vocabulary is not used there.

*Gaps and decisions for others.* (1) Compact “no match” reasons need the list read to carry a short failed-condition summary. *Implemented (2026-11-11):* each not-matched route in the run-videos list may carry `failed_condition` with the first failed condition's `field`, `operator` and configured `value`, the route's `composition` (`AND`/`OR`), its `condition_count`, and `further_failed` (failed conditions after the first). These come only from the run's immutable configuration snapshot; the condition audit contributes only which conditions failed, read for the whole page in one query. The video's compared value and the stored expected value are never read or sent. Decision Detail does not carry it. When the run has no usable snapshot, the route is not in it, or the condition is outside the known vocabulary, the field is absent and the line reads `— no match` with the details pointing to Decision Detail. The list does not fetch detail per row. The details list only the first failed condition (the list read holds no more); the architect still owns whether this shape is final, and the same release rules as for exclusion values apply. (2) The brief's examples omit the short route ID and phrase the no-match reason as “channel name ≠ Fireship”. I kept the short ID because the accepted route-identity rule requires it beside every route name where identity matters, and I used “needs … =” because “≠” would assert the video's actual value, which the list does not hold, including when that value is missing. (3) Moving “Compared input unavailable…” off every list route onto a list-level sentence and the expanded details is a presentation choice; the Specifier should confirm it satisfies BR-015/OC-005, since earlier text asked for it on each surface. (4) Condition-operator case and whitespace semantics are not stated here because they are not in the accepted evidence; the details show the operator and value as recorded. No code, browser or accessibility verification is claimed.

**Read and accessibility behavior:** Existing list/detail loading, failed-read retry, not-found, local-context partial failure and Back behavior remain as in this specification. Retry rereads the same run/video locally, without evaluating, mutation or provider refresh; stale responses cannot replace the selected run/video. A missing run mode stays unresolved, never assumed production. Apply WCAG 2.2 AA: route, skip, comparison, attribution and limitations are real text in reading order, not color or hover alone (SC 1.3.1, 1.4.1); at 320 CSS px and 200% zoom, each cause wraps without loss (SC 1.4.4, 1.4.10). List links and retry controls remain keyboard reachable with visible, unobscured focus (SC 2.1.1, 2.4.7, 2.4.11); entering detail focuses its heading and inline updates do not steal focus. Verify with keyboard, screen reader and viewport checks; this design is not an accessibility certification.

**Implementation checks and limits:** Exercise list and detail for each supported type, both duration equality boundaries and substring semantics; duplicate/changed/reordered rules must still identify the first recorded occurrence. Exercise multiple excluded routes, a nonmatching route plus an exclusion, a separate matched route, both production and each simulation, missing/withheld values, unresolved/unsupported/invalid references, old generic-only reuse and a new decision for the same video. Confirm no action or playlist target is inferred for an excluded route. A failed mandatory read ends in the existing error/retry state, not a legacy placeholder. Prove the composed producer → durable record → API → real-client list/detail path and restart; shaped fixtures alone do not prove capture. Positive release of configured values requires the separate compliance/safety decision identified by ARS-008; until then withholding preserves the partial cause but does not prove permitted-value acceptance. Full historical reproduction remains unresolved outside the accepted legacy exception.

#### Simulation Inspection — Requested-Run Results

**Amendment scope:** Correct the interpretation and wording of existing Run Detail and Decision Detail, not a new simulation workflow or visual direction. Applies to `backtest`, `replay`, and `dry_run`; `manual` and `scheduled` remain actual production runs. Existing US-011, US-012 and SC-005 supply the stories/scenario; no duplicate story artifacts are added.

**Walkthrough:** A person opens a completed backtest to see whether a proposed rule would accept a video. They see “Backtest run 2” and a persistent simulation explanation before the results. Choosing Accepted shows “Hypothetical accepted” even if that video's production state is still `evaluated`. Opening the video preserves the backtest context and shows the matching rule and “Not attempted” simulated action. A second video already completed in production can correctly show “Hypothetical rejected”. Neither view implies a playlist insertion occurred.

**Human-experience authority:** [BR-027 AC6](/docs/requirements/requirements/br-027-historical-backtesting.md), US-012 above, and [ARS-005, Recovery and inspection membership / Counting and projection](/docs/architecture/spec/ars-005-duplicate-continuation-compatibility-results.md). This section refines the two view descriptions above for non-production inspection; it does not alter production outcome or execution semantics.

**Exact mode/context copy:**

| Requested run type | Run Detail H1 | Decision Detail H1 | Persistent explanation on both views, immediately after header |
|---|---|---|---|
| `backtest` | `Backtest run {id}` | `Backtest decision detail` | `Simulation only. Results are hypothetical; no playlist actions were executed by this run.` |
| `replay` | `Replay run {id}` | `Replay decision detail` | Same simulation explanation. |
| `dry_run` | `Dry-run {id}` | `Dry-run decision detail` | Same simulation explanation. |
| `manual`, `scheduled` | Existing `Run {id}` | Existing `Decision Detail` | No simulation explanation. Preserve real production state and results. |

Simulation Decision Detail also shows `Run {id}` beside/below the H1 so a direct link identifies the inspected run. Explanation is persistent ordinary text, not a dismissible warning or hover-only tooltip. “No playlist actions” does not claim dry-run/replay make no read requests. Keep Backtest's separate no-external-call constraint intact.

**Simulation regions and labels:**

- Put summary cards under H2 `Hypothetical results`. Use `Evaluated videos` instead of `Discovered`: this existing count represents distinct videos with decisions, not fresh discovery or complete selected-corpus coverage. Keep outcome card labels `Accepted`, `Rejected`, `Deferred`, `Failed` within this explicitly hypothetical region; no new metrics are added. A run's completion means the simulation finished, not that playlist actions succeeded.
- Video-list H2: `Hypothetical video outcomes`; filter label and outcome column/mobile data label: `Hypothetical outcome`. Keep `All outcomes` and the existing category option labels/values. Filter, totals, row badges and detail outcome all describe the same requested run.
- Decision Detail H2: `Layer 1 — Hypothetical outcome`; H2 `Layer 2 — Route decisions` stays unchanged. Hide the production `Processing state: …` line and production deferred/error/completion annotations in simulation result regions. Do not relabel the production lifecycle state as a simulation state.
- Per-route action subsection: `Simulated actions`. Layer 3 H2: `Layer 3 — Simulated action outcomes`. Under that H2 show `These actions were not executed. Accepted means the video matched this simulation's routing rules, not that a playlist was changed.` Keep actual route/condition results (`Matched`, `Did not match`, `Skipped`) and recorded targets unchanged.
- Simulation action badge `not_attempted`: `Not attempted`, with its existing neutral treatment; never `Succeeded`, `Executed` or `Would succeed`. Empty Layer 3: `No simulated actions recorded for this video.` An empty action set is not proof of rejection.
- Simulation list empty/loading: use the state-aware copy in “Empty Simulation — Recorded Selection” below. Filter-empty copy and Clear outcome filter remain unchanged. Fetch-error wording: `Failed to load hypothetical video outcomes. Check your connection and try again.` Do not show production results as a fallback after a failed simulation fetch.
- Production per-route action subsection becomes neutral `Actions`, replacing `Actions executed` even when rows are failed/deferred/not attempted. Keep H2 `Layer 3 — Action outcomes`, real row badges (`Succeeded`, `Failed`, `Deferred`, `Not attempted`), and production outcome/lifecycle explanation. Production empty Layer 3: `No action outcomes recorded for this video.` No fabricated prior success or already-applied evidence is introduced.

##### Empty Simulation — Recorded Selection

**Bounded amendment (2026-11-06):** A person opens a completed dry-run with Selected 0 and Evaluated videos 0. Instead of being told to expect future results, they see that this run selected no videos and why dry-run inputs differ from discovery. This corrects the accepted empty copy, not the selector. Existing US-011 and the simulation-inspection scenario remain the design basis; no new workflow or story is added.

**Placement and precedence:** Use the existing empty region under H2 `Hypothetical video outcomes`. A request in progress is not an empty result. Before the first successful outcome response, show `Loading hypothetical video outcomes…`, not any recorded-empty claim. A fetch failure retains the existing error and retry control. After a successful fetch, an active filter with no matches retains `No videos match the current filters.` and Clear outcome filter. Only an unfiltered, successfully loaded empty list uses the following copy:

| Stored run state and counts | Exact empty-region copy |
|---|---|
| `dry_run`, `completed`, selected explicitly 0 and evaluated explicitly 0 | `No videos were selected for this dry run.` Follow with a separate paragraph: `Dry runs evaluate stored videos awaiting their first evaluation. They do not discover new videos or re-evaluate previously processed videos.` |
| Any simulation, `running` | `No hypothetical video outcomes recorded yet.` Keep the existing run-progress indication. |
| Any simulation, `completed`, except the explicit dry-run zero/zero case above | `No hypothetical video outcomes were recorded for this run.` |
| Any simulation, `failed` or `interrupted`, regardless of counts | `No hypothetical video outcomes were recorded for this run.` Keep the stored failure/interruption status and its existing explanation visible. |

Missing/null selected counts remain `Unknown`, never zero. Missing evaluated counts do not qualify for the zero/zero explanation. Selected/evaluated counts alone do not override a loading, failed-fetch, filtered, or nonempty outcome list. An empty terminal result does not imply playlist success, rejection, absence of stored videos, or a current pending-work count. The explanation describes the existing dry-run selector, not why deployed run 13 selected zero; its deployment and persisted evidence have not been verified by this amendment. It does not apply the dry-run selector description to backtest or replay.

**Recovery and scope:** Add no pending-workload link: the inspected UI has no supported destination for the not-yet-evaluated input set. Errors/deferred work is not that set. Do not offer a production run as a harmless way to populate a dry run; it can change playlists. Keep existing navigation, simulation disclaimer, filters and retry behavior. No discovery, reprocessing, date-selection, coordinator, or two-job behavior is introduced.

**Accessibility and checks:** Keep both explanatory paragraphs as persistent text in reading order within the outcome region, not a tooltip or color-only signal (WCAG 2.2 AA, SC 1.3.1 and 1.4.1). Loading-to-empty updates leave keyboard focus in place; a changed result status is announced politely once, not repeatedly for unchanged polling responses (SC 4.1.3). Check the explicit completed dry-run zero/zero case, null/missing selected and evaluated counts, nonzero selected with an empty list, running zero/zero, failed/interrupted zero/zero, initial loading, fetch failure, filter-empty, and nonempty rows. Confirm only the explicit completed dry-run zero/zero case gets the selector explanation; all terminal cases omit `yet`. Check reading order and status announcements with a screen reader and reflow at 320 CSS pixels without clipping (SC 1.4.10). These are downstream checks, not claims of implemented or deployed conformance.

**Badge interpretation/precedence:** Establish the requested run's mode before interpreting a result. In simulation mode, use the requested-run `final_outcome` projection exclusively; the unchanged production `processing_state` never overrides it. Use the same mapping on list and detail:

| Simulation `final_outcome` | Visible badge text | Semantic treatment |
|---|---|---|
| `accepted` | `Hypothetical accepted` | Accepted category; no execution-success claim |
| `rejected` | `Hypothetical rejected` | Rejected category |
| `excluded` | `Hypothetical excluded` | Excluded category |
| `deferred` | `Deferred` | Deferred evaluation, not predicted action execution |
| `failed` | `Failed` | Failed evaluation, not predicted action failure |
| `not_yet_evaluated` | `Not evaluated` | No result; never infer rejection |

For Deferred/Failed in simulations, visible adjacent explanation is respectively `Simulation evaluation was deferred.` / `Simulation evaluation failed.` Missing/unsupported result uses neutral `Outcome unavailable`, not an inferred result from production state. This is a presentation fallback, not a new stored outcome. No new precedence for mixed deferred/failed/matched evidence is defined here. For actual `manual`/`scheduled` runs preserve genuine lifecycle interpretation: discovered/evaluating → `In progress`; not_yet_evaluated → `Not evaluated`; evaluated with rejected/excluded → that category; completed → `Accepted`; acted/failed → `Failed`; deferred → `Deferred`. Do not globally replace production badge derivation with simulation precedence.

**Mode loading and continuity:** Decision Detail needs the requested run's type as well as its existing detail response; the existing run lookup supplies that context. A direct URL/new tab/refresh cannot depend on navigation-only state. Until mode is known, show `Loading run context…` without an interpreted badge or production action title. If mode lookup fails or is unsupported, show `Run context unavailable. Results cannot be interpreted safely.` with `Retry` and the existing `Back to run` link; retain the run/video location. Retry reloads context and only then presents mode-qualified results. Do not momentarily render a production badge while context loads. Normal route navigation moves focus to the new H1; background context/result refresh does not steal focus. Back returns to the same run; no simulation-to-production promotion or mutation control is added.

**Capability boundary:** Source inspection confirms run mode is available from the run lookup and requested-run hypothetical `final_outcome` is available from list/detail. The inspected detail response has no separately identified original production outcome. US-011/US-012's comparison with earlier same-YuHaul production outcomes remains an accepted future-target capability limitation for the API/architecture owner, explicitly deferred by the user from first-use launch rather than a launch blocker. Do not derive an “original outcome” from `processing_state`, use the projected hypothetical outcome twice, substitute old cron application data, or claim current production state is the actual outcome of an earlier run. This correction does not certify the broader comparison journey as complete; the simulation differentiation and inspection behavior in this section remain in scope.

**Accessibility and representative browser checks (verification targets, not observed passes):**

- WCAG 2.2 AA, SC 1.3.1/1.3.2/1.4.1: mode explanation precedes result regions in visual and screen-reader reading order; headings and table/mobile labels express hypothetical meaning in text. Badge text is exposed once, decorative icons are hidden, and simulation meaning never depends on color. Verify accessible tree/reading order on both views, including direct video links.
- SC 1.4.3/1.4.10: badge/explanation text meets 4.5:1 contrast and wraps without clipping at 320 CSS px and 200% zoom. Retain the complete “Hypothetical” qualifier and action target; never truncate away the distinction.
- SC 2.1.1/2.4.3/2.4.7/2.4.11/4.1.2: keyboard users can select the visibly labeled outcome filter, activate a video link and Retry/Back controls with visible unobscured focus; static mode/badges add no tab stops. Check H1 focus on navigation and stable focus on background refresh. A failed context load announces its visible error once; successful asynchronous context/result load announces the mode-qualified result region politely (SC 4.1.3), not on every polling tick.
- Real replay **and** backtest: fixture A has production `evaluated` and requested-run accepted; fixture B has production `completed` and requested-run rejected. Accepted filter shows only A with `Hypothetical accepted`; rejected filter shows only B with `Hypothetical rejected`. Detail and run counts agree; no production `Processing state` line appears as simulation evidence. Also check globally excluded result and no-evaluation fallback without manufacturing rejection.
- On both fixture details, see the persistent simulation explanation, `Simulated actions` / `Simulated action outcomes`, `Not attempted`, and correct target, with no `Actions executed` claim. Check an empty action set uses the exact simulation empty copy. Repeat a dry-run inspection for consistent mode isolation.
- Open a completed actual production run and a real deferred/failed/in-progress production run: genuine state/result labels remain unchanged, action subsections say `Actions`, recorded successes remain `Succeeded`, and no hypothetical qualifier or simulation disclaimer appears. Context failure/retry, direct links, refresh and browser Back never change run identity or expose unqualified stale results.

**Decision:** A bounded wording/precedence amendment wins over (a) globally preferring `final_outcome`, which erases genuine production lifecycle meaning, and (b) a disclaimer alone, which leaves false badges and execution headings intact. No new layout or brand direction is needed. Evidence: reviewer browser artifact `/tmp/opencode/followup-authority/browser-result.json` plus inspected RunDetailView, DecisionDetailView, outcome helper and response types. This design amendment is not a browser conformance approval; production code and post-fix browser/assistive-technology verification remain outstanding.

#### Settings → Schedule and Its Time Zone

**Status and scope (accepted design, 2026-12-11; released in `v1.12.0` (PR #35): `web/src/components/ScheduleSettings.tsx`, wording in `web/src/lib/schedule.ts`; checked in headless Chrome at 1280 and 360 px; screen reader and 200 % zoom not checked).** Realizes [BR-016](/docs/requirements/requirements/br-016-configurable-scheduled-runs.md) AC6 and AC7 (owner decision of 2026-12-11: the schedule follows the browser's time zone) for Settings → Schedule, and the "Next haul" time on the Board and in Yu's Ready bubble ([Depot Board redesign](depot-board-redesign.md) §6.3, §9.1). It replaces the Schedule card's save-on-blur with an explicit Save. Copy is written in the Depot Board vocabulary ("haul"). Dates and times use the browser's locale, as everywhere else. The architect owns how the schedule zone is stored, recognised and reported; what the page needs is listed at the end. Story and scenario: [US-025](../user-stories/us-025-hauls-start-at-the-time-i-mean.md), [SC-012](../scenarios/sc-012-the-six-oclock-haul-that-ran-at-seven.md).

**Walkthrough.** The owner's container runs in UTC, and their "06:00" haul has been starting at 07:00 Oslo time. After the upgrade they open Settings → Schedule. The field still says `0 6 * * *`. Under it: "Times are in the server's time zone (UTC). YuHaul uses it until you choose a time zone for the schedule and save." and "Next haul: tomorrow at 06:00 (UTC). In this browser's time zone, Europe/Oslo, that is tomorrow at 07:00." The second line explains the 07:00 hauls. Below is a checkbox, **Use this browser's time zone (Europe/Oslo)**. They tick it. The zone line adds "After you save, the schedule's times of day will be Europe/Oslo time (UTC+01:00 now).", and "Not saved yet." appears beside **Save schedule**. At 06:30 they press it. The card says "Saved. Times are now in Europe/Oslo. The next haul is today at 12:00." No haul starts: 06:00 Oslo time has just passed and is skipped. The Board now says "Next haul today at 12:00", and Yu says "All quiet. Next haul at 12:00." In February, on a trip to New York, they open the Board and read "Next haul tomorrow at 00:00 · America/New_York time". Settings still says "Times are in Europe/Oslo (UTC+01:00 now)" and offers **Use this browser's time zone (America/New_York)**, unticked. They fix a typo in the schedule and save; the zone stays Europe/Oslo, because they did not tick the box.

**Words used.** *Schedule zone*: the time zone the schedule's times of day are in. On screen it is always named: an IANA name such as `Europe/Oslo`, "UTC", or "server time" when the server's zone has no known name. *This browser's time zone*: the IANA zone the viewing browser reports. A *UTC offset* is written `UTC+01:00`, `UTC-05:00` or `UTC+05:30`. The zones `UTC` and `Etc/UTC` are written "UTC" and get no offset.

**Day and time format** (shared with the Board and Yu). A future time is written "{day} at {clock}", computed in the zone being described: "today at 06:00", "tomorrow at 06:00", otherwise the locale's short weekday, day and month, with the year only when it differs from the current year ("Fri 19 Dec at 06:00"). "Today" and "tomorrow" are that zone's dates, so one instant can read "tomorrow at 06:00" in Oslo and "today at 21:00" in Los Angeles; both are correct. {clock} uses the locale's hours and minutes (`toLocaleTimeString` with 2-digit hour and minute, as in Yu's bubbles). Each time is a `time` element whose `datetime` is the instant with its offset.

**Content, in reading order.** The card keeps the heading "Schedule" (`h2`) and gets the anchor `#schedule`, which the Board links to.

1. Label "Cron expression" (unchanged) and the text field (autocomplete off, spellcheck off).
2. Muted hint, referenced by the field's `aria-describedby`: "Five fields: minute, hour, day of month, month, day of week. For example, 0 6 * * * is 06:00 every day and 0 */6 * * * is every 6 hours from midnight. @every 6h repeats every 6 hours. Leave the field empty to turn scheduling off."
3. **The zone line** (see the first table below).
4. **The next haul line** (see the second table below).
5. **The browser zone control**: the checkbox, or one sentence explaining why it is not offered (third table).
6. The button **Save schedule**, then "Not saved yet." while the form differs from what is saved, then one message line.
7. Muted note: "Saving never starts a haul. When you change the schedule or its time zone, scheduled times that have already passed are skipped, and the first haul is the next scheduled time after you save." *(Amended 2026-12-11; earlier: "Saving never starts a haul. Scheduled times that have already passed are skipped. The first haul is the next scheduled time after you save." Only a save that changes the expression, the on/off flag or the zone counts, BR-016 AC7.6 and ARS-025 §1.1.)*

When scheduled hauls can't start (`schedule_status.state` is `zone_unavailable`, `no_upcoming_time` or `expression_invalid`), a **warning block** sits directly under the heading, before item 1; see "When scheduled hauls can't start" below.

**The zone line** (states the schedule zone as saved; BR-016 AC7.2, AC7.3):

| Saved state | Zone line |
|---|---|
| A schedule zone is saved, for example `Europe/Oslo` | "Times are in Europe/Oslo (UTC+01:00 now)." For `UTC`: "Times are in UTC." |
| None saved yet (an existing installation), server zone has an IANA name | "Times are in the server's time zone, Europe/Berlin (UTC+01:00 now). YuHaul uses it until you choose a time zone for the schedule and save." For a server in `UTC` or `Etc/UTC`: "Times are in the server's time zone (UTC). YuHaul uses it until …" |
| None saved yet, server zone has no known name | "Times are in server time (UTC+00:00 now). YuHaul uses it until you choose a time zone for the schedule and save." |
| The saved zone can't be loaded on this server (`zone_unavailable`) | "Times are in Europe/Oslo, which this YuHaul server can't load." No offset. |
| The read does not report the zone facts | "The schedule's time zone is unavailable. Reload Settings." No checkbox. The expression can still be saved. |
| The checkbox is ticked (any state above) | The line above, then "After you save, the schedule's times of day will be {browser zone} time (UTC+01:00 now)." |
| The expression is `@every …` | The line above, then "This schedule repeats at a fixed interval, so the time zone doesn't change when it runs." |

The offset is the one in effect now ("now" because daylight saving changes it). It comes from the server's read when the read supplies it, otherwise the browser computes it for the named zone; if neither can, the parenthesis is left out. The offset of unnamed "server time" must come from the server.

**The next haul line** (BR-016 AC6, AC7.2):

| State | Next haul line |
|---|---|
| Scheduling on, next time known, this browser's clock shows the same time at that instant (same zone, or an equivalent one such as Europe/Berlin) | "Next haul: tomorrow at 06:00 (Europe/Oslo)." |
| Same, this browser's clock shows a different time at that instant (its UTC offset then differs from the offset in `next_run_at`) | "Next haul: tomorrow at 06:00 (Europe/Oslo). In this browser's time zone, America/New_York, that is tomorrow at 00:00." With an unnamed browser zone: "…In this browser's local time, that is …". With unnamed server time as the schedule zone, the label is "(server time)". |
| Scheduling off (empty expression saved) | "Scheduling is off. No haul is scheduled." |
| `zone_unavailable` (scheduling on) | "No haul is scheduled while the time zone can't be loaded." |
| `no_upcoming_time` | "No haul is scheduled: this schedule doesn't match any date and time in the next 12 months." |
| `expression_invalid` | "No haul is scheduled: the saved schedule isn't valid." |
| Scheduling on, next time not reported | No line. The zone line still shows. |
| The field or the checkbox differs from what is saved | The saved line, then "This is for the saved schedule. It changes when you save." The page never predicts the time of an unsaved schedule. |

The time is when the next scheduled start is due, not a promise that it will start (quota and an active haul still apply; BR-016 AC4d). No wording here promises a start.

**The browser zone control** (BR-016 AC7.1):

| Situation | Shown |
|---|---|
| A zone is saved; the browser reports a recognised zone that keeps different time from it (`equivalent_to_schedule_zone: false`) | Checkbox, unticked: **Use this browser's time zone ({browser zone})** |
| A zone is saved; the browser reports a recognised zone with another name that keeps the same time for the next ten years (`equivalent_to_schedule_zone: true`, for example Europe/Berlin with Europe/Oslo saved, or Asia/Calcutta with Asia/Kolkata) | No checkbox. Sentence: "This browser's time zone, Europe/Berlin, keeps the same time as Europe/Oslo, so there's nothing to change." The zone line still names the saved zone, so the owner sees which one is in use. *(2026-12-11, DD-29)* |
| No schedule zone saved yet, the browser reports a recognised zone | The same checkbox, **even when it is equivalent to the server's zone or is the same zone**: saving makes the choice explicit and durable, so the schedule no longer follows the server if its zone changes later (DD-29) |
| The browser's zone has the same name as the saved schedule zone | Nothing |
| The saved zone can't be loaded (`equivalent_to_schedule_zone: null`) and the browser reports a recognised zone | The checkbox (it is the way out; see "When scheduled hauls can't start") |
| The browser reports no zone | "This browser doesn't report its time zone, so it can't set the schedule's time zone. Open Settings in another browser to change it." |
| The browser reports a zone YuHaul doesn't recognise | "This browser's time zone ({reported name}) isn't one YuHaul recognises, so it can't be used for the schedule." The name is shown as plain text, cut to 64 characters. |

The browser's zone is read when Settings opens and again when the page becomes visible after being hidden. If it changed while the box was ticked, the box is unticked and its label updated; nothing is announced, and nothing was saved yet.

**When scheduled hauls can't start** (2026-12-11; [BR-016](/docs/requirements/requirements/br-016-configurable-scheduled-runs.md) AC7.8, "scheduled hauls never stop silently": Settings and the Board say they are stopped and why; ARS-025 `schedule_status.state`, whose values are `on`, `off`, `zone_unavailable`, `expression_invalid` and `no_upcoming_time`, decided in that order after `off`). `on` and `off` are the ordinary states above. Three states mean the schedule is on but no scheduled haul will start; the first two were asked for in review and the third is a legacy case. Both can only be fixed by the owner, so the card leads with them and the Board and Yu say so (Depot Board redesign §6.2, §6.3, §9.1). Haul Now is not affected.

*`zone_unavailable`: the saved zone can't be loaded on this server* (for example after going back to an older YuHaul version than the one that saved the zone). The server never falls back to another zone, so scheduled hauls are stopped. Warning block, under the heading: a "▲" and the bold first sentence, then the rest, in the warning style (text, not colour alone):

> **Scheduled hauls are stopped.** This YuHaul server can't load the schedule's time zone, Europe/Oslo, so no scheduled haul starts. Haul Now still works.

Then one recovery sentence, chosen by what this browser can do:

| This browser | Recovery sentence | Control |
|---|---|---|
| Reports a recognised zone that differs from the saved one | "To start them again, tick Use this browser's time zone ({browser zone}) below and save. Hauls missed while they were stopped aren't made up." | The checkbox, as usual |
| Reports the saved zone itself (the zone check also says it isn't recognised) | "This browser is set to that same time zone, so it can't fix this. Open Settings in a browser set to another time zone and use its zone, or run a YuHaul version that can load Europe/Oslo, such as the one that saved it." | None; the browser-zone sentence in item 5 is left out, because the block already says it |
| Reports no zone, or another zone YuHaul doesn't recognise | "This browser's time zone can't be used either. Open Settings in a browser set to a time zone YuHaul recognises, or run a YuHaul version that can load Europe/Oslo." | None; item 5 keeps its own sentence |

"Aren't made up" is true for the save path (a changed zone skips earlier times, AC7.6); it is not said for the version path, because a restart may make one catch-up haul (AC4).

*`no_upcoming_time`: the expression matches no time within a year*, for example `0 0 31 2 *` (31 February). Warning block:

> **Scheduled hauls are stopped.** This schedule doesn't match any date and time in the next 12 months, so it never comes round. Check the day of month, month and day of week, then save. For example, 0 6 * * * is 06:00 every day.

The field is described by this block (`aria-describedby` adds it), but it is not `aria-invalid`: the expression is valid, it just never comes round.

*`expression_invalid`: the saved expression doesn't parse* (only a value saved before validation existed). Warning block:

> **Scheduled hauls are stopped.** The saved schedule, "{expression}", isn't one YuHaul understands. Enter a valid schedule, such as 0 6 * * * for 06:00 every day, and save.

The field shows the saved text and is `aria-invalid`, described by the hint and the block. It is treated like `no_upcoming_time` on the Board and by Yu (Depot Board redesign §6.3, §9.1): a calm mood with a "▲" line, because nothing broke; the value never ran.

*All three states:*
- The block is shown when the page loads in that state and stays until a save or a fresh read ends it. It is not a live region: content present at load is read in order, after the `h2`. Changes caused by a save are announced by the save message below.
- **Saves.** A save that ends the state: "Saved. Times are now in {zone}. Scheduled hauls start again; the next is today at 12:00." (zone fixed) or "Saved. The next haul is tomorrow at 06:00." (expression fixed), as a polite status; the block disappears. A save that leaves or causes such a state: "Saved, but scheduled hauls are still stopped: this server can't load Europe/Oslo." or "Saved, but scheduled hauls are stopped: this schedule doesn't match any time in the next 12 months." (`expression_invalid` can't follow a save, because the save validates the expression.) These "Saved, but" messages are alerts, because the person must notice that what they saved won't run; focus ends in the field, as after any save.
- **Arriving to fix it.** The Board line and Yu's [Fix the schedule] open `/settings#schedule`. Once Settings has loaded, focus moves to the warning block (`tabindex="-1"`), or to the "Schedule" heading if the state has meanwhile ended. On Settings itself, [Fix the schedule] in Yu's bubble moves focus the same way.
- **Scheduling off** (`state = off`): none of these states applies and there is no block; `off` is decided first, so the page can't tell whether a saved zone would load. If it doesn't, the save that turns scheduling on answers "Saved, but scheduled hauls are still stopped: …" and the block appears.
- **Any other `state` value** than `on`, `off` and the three above (a newer server than this page): treated like `zone_unavailable`, "not starting, reason unknown", as ARS-025 §2 and §8 require, never as silence (AC7.8). Warning block: "**Scheduled hauls are stopped.** The reason is unknown: YuHaul reported one this page doesn't recognise. Reload the page; if this stays, YuHaul's log says why." Zone line as usual; next haul line: "No haul is scheduled. The reason is unknown." On the Board: "▲ Scheduled hauls stopped: reason unknown". Yu stays calm: "All quiet, but scheduled hauls are stopped, and I don't know why." [Open schedule]. It is not Needs you, because nobody can tell whether the owner can fix an unknown cause; the ▲ line and the bubble keep it visible. A read with no `state` at all (a server older than ARS-025) follows `enabled` and `next_run_at` as before. *(Amended 2026-12-11; first "treated as no state: the next haul line follows `next_run_at`, and with none, no line", which would have been silent; then reworded to say "reason unknown".)*

**States and interactions.**

| State or action | What the person sees | Resulting state |
|---|---|---|
| Idle, nothing changed | Save schedule disabled; no "Not saved yet." | — |
| Edits the field or ticks the box | Save enabled; "Not saved yet." beside it; the next haul line adds "This is for the saved schedule…"; a ticked box adds its zone-line sentence. Unticking and undoing the edit returns to idle | Draft (page state only) |
| Leaves the page, reloads, or another Settings card saves | The draft is dropped or kept as page state, as for the lookback. Another card's save sends neither the draft nor the saved schedule. Only a save that changes the expression, the on/off flag or the zone counts as a schedule save and skips passed times (BR-016 AC7.6, ARS-025 §1.1), so resending an unchanged schedule would skip nothing; it is still not sent, because a schedule read before another tab or browser saved a new one would be a change, and would silently put the old one back. There is no leave guard, as elsewhere in Settings. *(Amended 2026-12-11; earlier this row said a resent schedule "would count as a schedule save that skips passed times".)* | — |
| Presses Save schedule or Enter in the field | Button "Saving…" and disabled, field read-only, form busy. One request sends the expression, and the browser zone only when the box is ticked | Saving |
| Saved | The field shows the expression the server returns; the zone line, next haul line and checkbox follow the new saved state (the box disappears when the browser's zone is now the schedule zone). Message, polite status: "Saved. Times are now in Europe/Oslo. The next haul is today at 12:00." The middle sentence appears only when the zone changed, the last only when a next time is reported; with scheduling turned off: "Saved. Scheduling is off." No toast (toasts are live regions too and would announce twice). Focus ends in the field | Idle |
| Refused: the expression is not valid | "Not saved. YuHaul doesn't understand this schedule. Use five fields, such as 0 6 * * * for 06:00 every day, or @every 6h. Nothing was changed." The field is `aria-invalid`, described by the hint and the message, and takes focus; the text and a ticked box are kept; the message clears at the next edit | Draft |
| Refused: the browser's zone is not recognised | "Not saved. YuHaul doesn't recognise this browser's time zone ({zone}), so nothing was changed. Times are still in {saved zone label}." The checkbox is replaced by the "isn't one YuHaul recognises" sentence. An edited expression stays in the field and can be saved alone. Focus moves to the message (`tabindex="-1"`), because the control it describes is gone | Draft without the zone, or idle |
| Outcome unknown (network failure, timeout, any other failure) | "Could not confirm the save. The schedule and its time zone may or may not have changed. Press Save schedule to try again, or reload Settings to check." Focus moves to the field, Save stays enabled. Saving the same values again is safe: it starts no haul | Draft |
| Double press, Enter during saving | Ignored while saving; one request | Saving |

"Not saved." and "Could not confirm the save." use form-error styling with their text prefix, never colour alone. "Saved." uses the success style.

**Elsewhere.** Haul start times, logged scheduled times and every other instant keep being shown in the viewing browser's zone with its locale (BR-016 AC7.5); only the schedule's own times of day are in the schedule zone. The Board and Yu show the next haul in the viewer's zone (Depot Board redesign §6.3, §9.1).

**Accessibility (WCAG 2.2 AA; to be verified in the rendered interface).**
- The checkbox is a native `input type="checkbox"` with its visible label; its name includes the zone, for example "Use this browser's time zone (Europe/Oslo)" (1.3.1, 2.5.3, 4.1.2). Ticking it changes nothing until Save (3.2.2).
- Validation happens only on Save (3.2.1, 3.2.2). The error names the field, says what is wrong and how to fix it (3.3.1, 3.3.3), and is not colour alone (1.4.1).
- The message line is a polite live region (`role="status"`) for "Saved." and an alert for "Not saved." and "Could not confirm the save.", each announced once. The zone and next haul lines change after a save without their own announcement; the "Saved." message carries the new zone and next time. "Not saved yet." is not announced.
- Tab order: field, checkbox, Save schedule. The button and checkbox targets are at least 24 × 24 px (2.5.8).
- The `time` elements carry the instant; the visible text names the zone, so the time is never read without its zone when two zones are involved (1.3.1).
- Text 4.5:1 in both themes; at 320 CSS px and 200 % zoom the long zone names and the next haul sentence wrap, and the button wraps under the field (1.4.3, 1.4.4, 1.4.10).
- The warning block (`zone_unavailable`, `no_upcoming_time`) starts with "▲" and a bold sentence in words, so it is not colour alone (1.4.1); it comes right after the `h2` in reading and DOM order (1.3.2); it is a focus target only when the person arrives to fix it (2.4.3). It is not a live region; a "Saved, but …" alert announces a state the save caused (4.1.3).
- *Check:* with a screen reader in a browser set to America/New_York and the schedule zone Europe/Oslo: the zone line, the next haul line with both zones, the checkbox name with "America/New_York", "Not saved yet." visible after ticking, and after Save one announcement "Saved. Times are now in America/New_York. …"; keyboard only, a refused zone moves focus to the message.

**What the page needs (owner: architect; not invented here).** Free reads, with no YouTube call: (1) the saved schedule zone, or that none is saved yet; (2) the server's zone as YuHaul knows it, its IANA name if any, and its current UTC offset; (3) the current offset of the schedule zone; (4) the next scheduled start as an instant with offset, or none when scheduling is off; (5) whether the zone this browser reports is one YuHaul recognises, known before the checkbox is shown (BR-016 AC7.1 says an unrecognised zone is not offered; without this read the page could only learn it from a refused save), and whether it keeps the same time as the schedule zone in use (ARS-025 §4 `equivalent_to_schedule_zone`, DD-29); (6) a save that takes the expression and, optionally, the zone together, applies both or neither, and refuses an unrecognised zone with a reason code distinct from an invalid expression (today's `400 invalid schedule expression` has no code); the page never resends the schedule from another card (ARS-025 §1.1 also makes an unchanged resend count as no save); (7) the Board needs (1), (2) and (4) from a read it already makes, such as the overview or the settings read; (8) `schedule_status.state` (`on`, `off`, `zone_unavailable`, `expression_invalid`, `no_upcoming_time`). [ARS-025](/docs/architecture/spec/ars-025-schedule-zone-settings-and-next-run-api.md) supplies (1) to (7); (8) is in its 2026-12-11 revision (`5c11d87`).

**Decisions.** DD-26 and DD-27.

#### Initial Upload Lookback — Settings

**Accepted design (2026-11-25):** the Settings interaction for [BR-002](/docs/requirements/requirements/br-002-subscription-discovery-without-live-monitoring.md) AC12 (designer result `7bd7ee24-9502-475e-bd4a-4845819b04b4`, Loom Action `b820f6ca-88c9-4f0f-a28a-a58a88060612`). Realized in `SettingsView`; browser, keyboard, screen-reader and 320 px checks have not been run. **Release scope (2026-12-01):** the lookback-only release applies the setting to a channel's first scan but does not save a first-use window or per-channel completed coverage (BR-002 AC15 and AC16 are not implemented; see its release status). Notes 1 and 2 below were reworded for that release so they do not promise a kept window; the original note 2 (a saved scan point; an unfinished first scan keeps its window) is withdrawn until AC16 is implemented. The designer has not reviewed this wording.

**Walkthrough:** An administrator opens Settings and sees a **Discovery** card under Schedule. The field reads “1 year” and the card says “Saved lookback: 1 year”. They change it to “30 days and 24 hours” and press **Save lookback**. The button says “Saving…”, then the card says “Saved: 30 days and 24 hours.” and the saved line updates. They type “1.5 years” and press Save. The card says “Not saved. Use whole numbers, such as 2 days, not 1.5 days. The saved lookback is still 30 days and 24 hours.” Their text stays so they can fix it. Nothing starts a scan.

**Decision:** its own card with an explicit Save button, a text field and inline errors. Save-on-blur like Schedule and Quota is rejected: a half-typed duration would be saved on Tab, and a rejected value would show only a transient toast while the bad text stayed in the field. A preset list is rejected because it contradicts the editable examples and would invent allowed values. The deviation is deliberate, so the card does not auto-save and the button is the only save. Edits are held in the card's own draft state, never in the settings object, so another field's save cannot send them.

**Content, in reading order:** the heading “Discovery”; label “Initial upload lookback”; a text field (autocomplete off, spellcheck off) and the button “Save lookback”; a muted hint “Whole years, days and hours, joined by “and”. Examples: 1 year, 30 days and 24 hours. The default is 1 year.” referenced by `aria-describedby`; “Saved lookback: {value}”; one message line; three muted notes:

1. “Used when YuHaul scans a channel that has no saved scan point. YuHaul counts back from when that scan starts, using the date YouTube says each video was published, and imports uploads published since then. An upload YouTube returns without a publication date is not imported, and the channel's scan point is not saved until it can be dated.”
2. “A channel's scan point is saved only when its scan finishes and imports at least one upload. Later scans look only at uploads added since that point, whatever this setting says. A scan that stops before it finishes, or finishes with nothing to import, saves no scan point, so the next scan of that channel counts back again from its own start, using the lookback saved then. Uploads published between the earlier window's start and the new start, and not yet imported, can then be missed.”
3. “Saving does not start a scan or change any saved scan point. This limits which videos are imported, not how many pages YouTube has to be asked for. Backtest and other simulations are not affected.”

Other surfaces that mention the lookback point here and do not restate it.

**States and interactions:**

- *Loading and read failure:* the existing page states apply. The field shows the value the server returned. If the read does not report a lookback at all, the card shows “Saved lookback: unavailable. Reload Settings.” and no field. It never shows “1 year” unless the server supplied it.
- *Saved value cannot be read (server returns null):* the field is shown empty with “Saved lookback: unreadable. Save a new value to repair it.” Without this a damaged value would leave no way to repair it. This extends the accepted design; it is an implementation decision recorded here for review. A value that is not a non-blank string (null, empty, blank text) is this state; only a missing value is “unavailable”.
- *Ownership of the saved value (2026-11-26):* the saved lookback is held apart from the other settings. A general Settings save or load that answers after the lookback was saved never replaces it, and a general save does not send the lookback.
- *Idle:* Save is disabled while the text equals the saved value and enabled once it differs. Leaving, Tab, reload or another field's save keeps or discards the draft; there is no leave guard, as elsewhere in Settings.
- *Press Save or Enter:* the button becomes “Saving…” and disabled, the field read-only (not disabled), the form busy. The server validates; the page does not validate per keystroke or on blur.
- *Success:* the field shows the value the server returns, not the typed text; “Saved lookback” updates; “Saved: {value}.” is a polite status that stays until the next edit. There is no toast, because toasts are also live regions and would announce twice. Focus ends in the field.
- *Rejected (known not saved):* “Not saved.” plus one sentence chosen by the server's closed reason code, never by its text, then “The saved lookback is still {value}.” The message uses form-error styling and the “Not saved.” prefix, so it is not colour alone. The field is `aria-invalid`, described by the hint and the message, and takes focus; the typed text is kept and the message clears when the text next changes. Reasons: `blank` “Enter a duration, such as 1 year or 30 days and 24 hours.” · `not_positive` “Use a whole number greater than zero.” · `fractional` “Use whole numbers, such as 2 days, not 1.5 days.” · `unsupported` “Use years, days or hours, such as 1 year or 30 days and 24 hours.” · `repeated_unit` “Use each unit once, such as 1 year and 2 days.” · `unrepresentable` “That duration is too long to use. Enter a shorter one.” An unknown code, or a 400 without one, gets the `unsupported` sentence.
- *Outcome unknown (network failure, timeout, any other failure):* “Could not confirm the save. The saved lookback may be {previous} or {entered}. Press Save lookback to try again, or reload Settings to check.” Focus moves to the field and Save stays enabled. Saving the same value again is safe. It never says nothing was saved, because the server can fail after it has committed.
- *Not designed:* a save during a running scan, two tabs editing, a reset-to-default control (typing “1 year” does that).

**Accessibility (WCAG 2.2 AA; to be verified in the rendered interface):** a visible label bound to the field; the error names the field's purpose, says what is wrong and how to fix it (3.3.1, 3.3.3) and is not colour alone (1.4.1); validation only on explicit Save (3.2.1, 3.2.2); tab order field then Save; the button is at least 24 px (2.5.8); text 4.5:1; the field is full width and the button wraps beneath it at 320 CSS px and 200% resize (1.4.3, 1.4.4, 1.4.10).

**Open, not blocking:** the vocabulary “saved scan point” here and “Covered through” in the Subscriptions list design should be aligned if either changes; the grammar beyond years, days and hours and any maximum are specification choices recorded in [BR-002](/docs/requirements/requirements/br-002-subscription-discovery-without-live-monitoring.md) AC12.

#### Historical Corpus Import and Recency — Settings

**Status and scope (accepted as two separate amendments, in the repository since 2026-10-25; folded into this specification 2026-12-09):** Settings > Data lets the administrator import the prior application's SQLite corpus and see when the last import completed. US-002 and SC-004 above already carry the amended direct-SQLite journey. This section keeps the importer facts, the recency display, the acceptance checks and the authority trail. Design decisions DD-17 to DD-20 record the choices.

**Authority:** The user made an authoritative product decision: the historical corpus is a SQLite database containing 10,000+ titles, imported directly into YuHaul without requiring export to CSV/JSON or format conversion. This resolved the authority gap documented in `docs/ephemeral-reports/designer/sc-004-corpus-import-reconciliation.md` (a local report, not in the repository). The earlier design specified CSV/JSON input, a date-range preview (which the SQLite source schema cannot provide), and an Export step (not required by any accepted authority); the existing migration capability reads SQLite directly, so that design could not be implemented as written.

**What the importer can actually read** (source: `internal/migration/migration.go`):
- **Input:** SQLite database file
- **Schema discovery:** Requires exactly one table with `video_id` and `title` columns; optional `channel_id` column
- **Returns:** `ImportResult` with `Read` (rows processed), `Inserted` (new fingerprints), `Skipped` (video identifiers already present), `Errors` (rows not processable)
- **Source date field:** Not defined or interpreted by the accepted import contract; no source date range is displayed. This does not preclude separate YuHaul import-completion metadata.
- **Idempotency:** Appends only; re-importing the same video identifiers creates no duplicates

**Journey changes made by the amendment (now in US-002 and SC-004):** the context names the prior application's SQLite database; the trigger is uploading a SQLite database file; the preview shows source row count, video identifiers already in the corpus (BR-009 AC8: fuzzy title similarity alone does not make a different video identifier an import duplicate) and up to 10 sample titles for confirmation (transient, not persisted per ADR-009), with no date range; the "Append" mode choice is removed because import is append-only (BR-009 AC8); the completion summary reports inserted, already-present and error counts plus the actual destination total (BR-009 AC5); the Export step is removed; and the invalid-schema message is "Expected SQLite database with exactly one table containing video_id and title columns" (`ErrSchemaNotDiscoverable`). Cancellation keeps already-committed titles (BR-009 AC8 and ADR-009's transaction-boundary cancellation). Settings > Data offers import controls only, no export.

**What did not change:** BR-009 was already reconciled and format-neutral (no date or export required). ADR-009 already describes the in-process async job lifecycle for SQLite upload. Append-only idempotency, the progress indicator and completion summary, and cancellation semantics are preserved.

**Resolved since the amendment** (accepted authority, not new design choices):
1. **API contract:** [ARS-002](/docs/architecture/spec/ars-002-web-corpus-import-api.md) is accepted and specifies direct SQLite multipart upload, preview, start, status, cancellation, and durable metadata reads.
2. **Access control:** Traefik BasicAuth/TLS is the selected ingress boundary under ARS-002 and ADR-010/ARS-003. Deployment-owner verification remains a prerequisite for untrusted-network exposure; direct application access remains unauthenticated. This design does not claim cluster deployment or verification.
3. **Maximum upload size:** ARS-002 specifies a 500 MiB default file cap with the `YUHAUL_CORPUS_UPLOAD_MAX_BYTES` server override and bounded multipart overhead.
4. **Browser disconnect behavior:** ARS-002 specifies that accepted imports continue independently of the browser connection. Settings recovers active/recent job status after navigation or reload within the same server process. Restart loses job status, not committed rows or the durable last-successful-import timestamp; unknown prior outcomes are not presented as success or automatic resume, and append retry requires reselecting/re-uploading the source.
5. **Recency meaning and presentation:** Resolved by BR-009 AC6/AC9, ADR-015, ARS-002, and the recency display below. The missing source-date field still rules out a source-date preview; it is not a gap in import-completion recency.

**Recency — meaning.** [BR-009](/docs/requirements/requirements/br-009-historical-title-persistence-and-corpus-import.md) AC6 and AC9 define recency as the completion time of the most recent successful corpus import, displayed separately from corpus size and retained across restart. It is not a source-video publication date, source-row date, file modification time, or job start time. [ADR-015](/docs/architecture/decisions/adr-015-durable-corpus-import-completion-timestamp.md) establishes that `last_successful_corpus_import_at` is `null` for legacy databases (created before timestamp tracking was added) and that null does not prove no import occurred. ADR-015 and [ARS-002](/docs/architecture/spec/ars-002-web-corpus-import-api.md) supply the durable value independently of process-local job status; ARS-002 requires the Settings client to read the metadata endpoint and present the value without substituting other dates. Normal completion may include same-ID skips, zero inserts, and explicitly accounted row-level errors; preview, rejection, in-progress, cancelled, or failed attempts do not replace the last successful value. The completion timestamp does not imply that every source row was inserted or that the corpus is error-free.

**Recency — display.** In the Settings view > Data region, adjacent to the corpus import controls. Label: "Last corpus import".
- *Value present:* the formatted timestamp, "<Month> <Day>, <Year> at <Time>" (e.g., "October 24, 2026 at 3:45 PM"), in the user's local timezone. Example: "Last corpus import: October 24, 2026 at 3:45 PM".
- *Value null:* **Value** "Not recorded"; **helper text** "No reliable import date is available. This can occur when the database predates import tracking. Run a successful import to establish a timestamp." The helper text truthfully states that no reliable date is available, explains why this can happen, guides the user to action, and does not claim that the corpus is empty or that no import ever occurred.

**Recency — accessibility and visual treatment.**
- The label "Last corpus import" is a `<label>` element or has `role="text"` with appropriate association. The value ("Not recorded" or the formatted date) is associated with the label using `aria-labelledby` or structural association. The helper text is associated with the value using `aria-describedby` so screen readers announce it after the value.
- When the timestamp is null, screen readers should announce: "Last corpus import: Not recorded. No reliable import date is available. This can occur when the database predates import tracking. Run a successful import to establish a timestamp."
- The value is displayed in normal text weight and color. The helper text is displayed in a smaller font size and muted color (e.g., 80% opacity or secondary text color). The state does not rely on color alone. The display does not use error styling (red, warning icons) because null is not an error state—it is expected for legacy databases.
- The display is static text and does not require keyboard interaction. If the helper text includes an action link (e.g., "Run a successful import"), the link should be keyboard-focusable and have a clear focus indicator.

**Source status checked on 2026-10-25:** `internal/migration/migration.go` records the successful-completion marker transactionally; `web/src/views/SettingsView.tsx` independently reads metadata, refreshes it on completed imports, and renders the timestamp/"Not recorded" states adjacent to import controls. It distinguishes a metadata fetch error from null and offers Retry rather than substituting another date. This is source inspection and accepted-authority reconciliation only, not fresh browser, screen-reader, cluster, or Product Acceptance evidence.

**Validation criteria — import.** The implementation passes when:
1. Settings > Data accepts a SQLite database file upload (not CSV/JSON).
2. Schema validation checks for exactly one table with `video_id` and `title` columns.
3. Preview shows: source row count, count of video identifiers already present, and up to 10 sample titles. Preview does not show a date range.
4. Import proceeds without requiring the user to select an "Append mode" (import is append-only by design).
5. Progress indicator shows processed/total counts and estimated time remaining.
6. Completion summary reports: inserted count, already-present count, error count, and total corpus size. Inserted, already-present, and error counts reconcile the rows in this import's source. Total corpus size is the actual destination row count after import. When no other destination rows existed before import, total equals inserted + already-present; when other destination rows exist, total may exceed inserted + already-present. Total must never be less than inserted + already-present.
7. Cancellation mid-import preserves already-committed titles.
8. Re-importing the same video identifiers creates no duplicates (idempotency).
9. Invalid schema shows the error message: "Expected SQLite database with exactly one table containing video_id and title columns."
10. No Export button or action is present in the import flow.

**Validation criteria — recency.**
1. **Truthfulness**: When `last_successful_corpus_import_at` is null, the display does not claim the corpus is empty or that no import ever occurred
2. **Clarity**: When null, the display truthfully states that no reliable import date is available
3. **Context**: When null, the display explains that this can occur when the database predates import tracking
4. **Actionability**: When null, the display guides the user to run a successful import to establish a timestamp
5. **Accuracy**: When non-null, the display shows the correct formatted timestamp in the user's local timezone
6. **Accessibility**: The label, value, and helper text are properly associated and readable by screen readers
7. **Persistence**: The display reads from the metadata endpoint and persists across restart
8. **Visual clarity**: The null state does not use error styling and is clearly distinguishable from an error state
9. **No substitution**: The display does not substitute `published_at`, source-row timestamps, or import-job `started` values

**Open questions:** None for design. ARS-002's deployment-verification prerequisite remains with the security/deployment owner before untrusted-network exposure; it does not reopen the accepted API, upload cap, browser-disconnect behavior, or recency decisions.

#### Account Access — Automatic Renewal and Safe Recovery

**Accepted reconciliation (2026-11-07):** [BR-034](/docs/requirements/requirements/br-034-automatic-youtube-token-refresh.md) and [OC-006](/docs/requirements/obligation-contracts/oc-006-refresh-authorization-and-call-safety.md) supersede expiry-only reconnection in the opening journey, US-001 and SC-007. This is a bounded amendment to the existing account card and Overview summary, not a new visual direction or a claim of implemented renewal.

**Walkthrough:** A morning run renews expired access without asking the administrator to sign in again. If renewal is temporarily unavailable, the account card explains that condition and the run retains its actual failure/work evidence. Only missing or confirmed rejected renewal authorization calls for Reconnect. Returning from OAuth restores access when confirmed; it does not restart a failed run or resolve an uncertain playlist action.

**Presentation and state transitions:** Use SC-007's state names, safe explanations and recovery branches consistently in Settings and Overview. Account identity, when available, is context, never proof of usable access. Expired/rejected access with only an unvalidated refresh credential is not Connected. Pending renewal shows pending only while actually unresolved; a failure leaves that state for unavailable or reconnect-required. Confirmed rejection supersedes stale Connected information, and later successful recovery supersedes earlier failure. User disconnect/account replacement supersedes late old-account results.

An initial status read shows "Loading account status"; a failed status read shows "Could not load account status" with "Retry account status". That button rereads status, not a promised provider renewal, run restart or action replay. During the read, acknowledge "Loading account status" and prevent duplicate reads; on completion show the returned state or keep the read failure. Previously shown identity may remain labeled as last known, never as current access confirmation. Do not turn unknown/read failure into revoked consent, Disconnected or Connected. First-time/no-account state retains "Connect YouTube Account"; intentional disconnect remains distinct from renewal failure. Do not silently open OAuth. Reconnect is a deliberate existing flow, with an opening acknowledgment and duplicate-launch prevention until it returns or fails; cancellation/failure restores that action with a safe explanation and preserves work.

**Safety and scope:** Render only application-owned safe reasons. No tokens, refresh credentials, raw provider responses or raw error chains appear in text, tooltips, links or accessibility names. No new token-expiry timer, proactive status-triggered provider call, refresh button, retry budget, simulation provider call or historical run replay is introduced. Account recovery is independent of operation completion; retain actual run/action evidence and SC-007's uncertainty warning wherever the affected work is inspected. Architecture owns status/API realization, not a UI inference from expiry or credential presence.

**Accessibility and responsive checks:** Target WCAG 2.2 AA. Under SC 1.4.1/1.3.1, status, reason and recovery action appear together in text, not color or avatar alone. Under SC 4.1.3, announce meaningful pending/result changes politely once without repeating unchanged polling results or stealing focus. Under SC 2.1.1/2.4.3/2.4.7/2.4.11, keyboard users can reach Connect, Reconnect and Retry account status in reading order with visible unobscured focus; inline status updates preserve focus, OAuth return restores the Account context with focus on its heading, and a cancelled/failed launch restores focus to its trigger. Under SC 1.4.3/1.4.4/1.4.10, text meets 4.5:1 contrast and status/recovery copy wraps at 320 CSS px and 200% text resize. Verify the rendered interface, keyboard return path and screen-reader announcements; this documentation change does not establish implementation conformance.

**Decision and outstanding evidence:** Keep the existing account surface and distinguish renewal pending/unavailable from reconnect-required. A binary Connected/Disconnected interpretation is rejected because it invents revocation or usability; forcing OAuth on every expiry contradicts BR-034. No new story IDs or separate files are needed: US-001/SC-007 now cover the accepted capability. The supplied expiry-only account-status and Run20 401 observations identify a reconciliation concern, not proof of refresh-grant rejection, restart token loss or Run19's cause. Architecture/implementation owners still owe supported status facts and the assembled production-path checks in BR-034/OC-006, including temporary/save failure, restart, overlapping renewal, disconnect/replacement and uncertain mutation. No user-owned ambiguity blocks this bounded design.

#### Fixed Duplicate Continuation — Settings and Recorded History

**Accepted amendment (2026-10-25):** This bounded clarification follows the user's “Continue, yes”, [BR-008 AC9–AC11](/docs/requirements/requirements/br-008-exact-and-fuzzy-duplicate-detection.md), [ADR-017](/docs/architecture/decisions/adr-017-fixed-duplicate-continuation.md), and [ARS-005](/docs/architecture/spec/ars-005-duplicate-continuation-compatibility-results.md). It is intended design, not a claim that the UI or evaluator has been updated.

**Walkthrough:** An administrator opens Settings to tune fuzzy matching. The existing threshold remains editable. Nearby text explains that a duplicate match does not stop eligible routing. When the administrator inspects an older version containing `skip`, History shows that recorded value unchanged and explains that today's evaluation continues regardless. Neither screen offers a handling choice; neither a match nor a historical string proves that a playlist action occurred.

**Settings — exact copy and placement:** In the existing **Duplicate detection** card, retain the threshold label, slider, numeric value, and the existing exact/fuzzy/self-match explanation verbatim. Immediately after that explanation, add one ordinary paragraph:

> Duplicate matches do not stop routing. Videos continue through eligible routes and playlist actions; exclusions, route conditions and order, final-route rules, quota and failure handling, and completed-action checks still apply.

This is fixed explanatory text, not a field, badge requiring interaction, disabled selector, toggle, or save action. Do not say “default”, offer `skip`/`flag`, or echo a legacy settings value as effective policy. Current Settings readback is `continue` under ARS-005. Existing loading/error/retry behavior and threshold interaction remain unchanged by this amendment. Keep Data/import copy and counts unchanged: skipping an already-present video ID during import is not suppressing routing after a distinct-video duplicate match. No new imported-reference or discovery-credit wording is introduced.

**History version detail — exact copy and placement:** In **Summary**, immediately after **Duplicate threshold**, display a read-only text row:

> Duplicate handling (recorded legacy value): `{recorded value}`

Show the returned recorded string without translating `skip`, `flag`, or arbitrary strings to `continue`, including in a restored historical copy. For an empty string or absent field represented as empty by the API, show `Empty or not recorded` rather than a blank value or an invented policy. This display fallback does not change stored data or distinguish absence from empty when the API cannot. For nonempty strings, preserve characters (including whitespace); render as text, not markup.

Directly below this row, show:

> This is a recorded configuration value, not a current handling choice. Current evaluation continues after duplicate matches regardless of this value, including replay and backtest. It does not establish what actions occurred in earlier runs; inspect their recorded outcomes and actions.

Use this label and explanation for every displayed value, including `continue`: “legacy” identifies the retired field, not a claim about the age of a version. Preserve existing version descriptions, IDs, dates, thresholds, route snapshots, and past outcome/action evidence. Do not rewrite a historical description mentioning skip. No new history-list column is needed.

**History diff — exact copy and placement:** Within **Settings changed**, special-case only the `duplicate_behavior` row's presentation. Replace its bare technical key with **Duplicate handling (recorded legacy values)**. Display both unmodified values with explicit **Previous:** and **This version:** labels; apply the same empty/absent fallback above. Beneath that row, show the same explanatory paragraph used in Summary. Show this row only when the returned diff contains it; do not fabricate a change when recorded values are equal. Other diff rows and the no-changes state remain unchanged. A `skip → continue` comparison describes recorded values, not a proven transition in past execution behavior.

**Accessibility and responsive presentation:** These additions are selectable, wrapping text in the existing reading order, not tooltips or live alerts. Under WCAG 2.2 AA SC 1.3.1/1.3.2, each historical label, value, and explanation is read together in that order; verify by DOM/accessibility-tree inspection. Under SC 1.4.1, previous/this-version meaning is explicit in text, never only red/green or an arrow; verify without color. Under SC 1.4.3/1.4.4/1.4.10, explanation text meets 4.5:1 contrast and remains available at 200% text resize and 320 CSS px width, with long recorded strings wrapping; verify in the browser. Static text adds no tab stops or focus movement. Existing keyboard threshold and History navigation remain intact. No implementation accessibility approval is claimed here.

**Design decision:** Inline explanation is the smallest correction to the accepted threshold-only Settings design and generic History diff. A disabled selector is rejected because it implies another available mode; hiding or normalizing historical strings is rejected because it conceals evidence. No new flow or separate story/scenario artifact is needed: this refines US-007 (threshold tuning) and the existing configuration-history inspection journey without adding capability.

**Downstream checks (not executed by this documentation change):**

1. Settings with active `continue` shows the exact paragraph and editable threshold, with no handling control or skip/default claim. Threshold changes and current loading/error/retry paths still work. Data/import already-present/skipped counts and copy are unchanged.
2. Open versions containing `skip`, `flag`, `continue`, an arbitrary string, empty, and absent behavior. Confirm the row, fallback, explanation, unchanged threshold/routes/descriptions, and unchanged underlying recorded history. A copied old version still displays its recorded value.
3. Diff `skip → continue`, `flag → skip`, and empty → `continue`. Confirm both recorded values, explicit previous/this-version labels, and explanation; equal-value comparisons add no handling row. Unrelated settings diffs remain unchanged.
4. Keyboard and screen-reader inspection finds no fake handling control; reading order includes the explanation. Check contrast, no-color interpretation, text resize, narrow-width wrapping, and long-string safety against the accessibility conditions above.
5. The assembled evaluator/API continuation and historical immutability proofs belong to ARS-005; UI copy or fixtures alone do not establish them. Do not claim simulation actions succeeded or past actions occurred from a duplicate flag or handling string.

**Known boundary:** Source inspection found Settings already has no handling selector; its missing clarification and History's bare `duplicate_behavior` diff are the bounded corrections. History Summary currently omits this value, but the snapshot supplies it; no new API capability is needed. The existing History “Restore” action/toast promises more than ARS-005's copy-only implementation establishes. Complete restore semantics remain with the requirements/implementation owners; this amendment does not approve active restoration or redesign that separate journey. No user-owned ambiguity blocks the copy and labeling above.

#### Three-Layer Video Outcome Model

A video in YuHaul has three independent outcome layers. The summary badge on video outcome rows shows the processing outcome; the full detail is available in Decision Detail.

**Layer 1: Video/Run Processing State** — the overall lifecycle stage for this video in this run.
- `discovered`: video was discovered from a subscription but routing has not begun
- `evaluating`: routing is in progress (conditions being evaluated)
- `evaluated`: all applicable routes have been evaluated; actions pending
- `acted`: actions have been executed (playlist insertions attempted)
- `completed`: all actions succeeded; video processing is finished
- `deferred`: processing stopped due to quota exhaustion (work is saved for later)
- `not-yet-evaluated`: routing for this video has not begun or has not completed because execution did not reach it (e.g., processing was interrupted before reaching this video, or quota exhaustion prevented evaluation). This does NOT include videos that were evaluated but skipped subsequent routes because an earlier final route matched.

**Layer 2: Per-Route Decision State** — for each route evaluated against this video.
- `accepted`: route conditions were satisfied and route matched
- `rejected`: route conditions were not satisfied
- `skipped`: route was not evaluated — either because a prior final route already matched this video, or because the video was excluded from this route by an exclusion rule, or because the route is disabled. Note: when a final route matches, the video IS evaluated at Layer 1; subsequent routes are skipped at Layer 2 only.

**Layer 3: Per-Action Execution State** — for each action triggered by a matched route.
- `succeeded`: action completed successfully (e.g., playlist insertion confirmed)
- `failed`: action attempted but failed (e.g., YouTube API error during playlist insertion)
- `deferred`: action was not reached due to quota exhaustion or upstream failure

**Summary badge rules:** The processing outcome badge is derived from the three layers:
- If processing state is `completed` → badge shows "Accepted" (all actions succeeded)
- If processing state is `acted` and any action failed → badge shows "Failed"
- If processing state is `evaluated` and no route matched → badge shows "Rejected"
- If processing state is `deferred` → badge shows "Deferred"
- If processing state is `not-yet-evaluated` → badge shows "Not evaluated"
- If processing state is `discovered` or `evaluating` → badge shows "In progress" (transient)
- If the video's committed outcome is *unavailable on YouTube* ([BR-032](/docs/requirements/requirements/br-032-processing-outcome-distinction.md) AC1) → badge shows "Unavailable on YouTube". It is final, its own category, and is never shown as "Rejected" or "Failed". Where it appears and its copy are defined in “Videos — Find a Video by Title or ID”.

#### Quota Ledger

The quota ledger provides visibility into API consumption, fulfilling AC 18.

**Displayed in Analytics Dashboard and Run Detail:**

| Metric | Description |
|--------|-------------|
| Metadata reads | YouTube Data API quota units consumed reading video/channel metadata |
| Playlist additions | Units consumed adding videos to playlists |
| Discovery calls | Units consumed discovering new videos from subscriptions |
| Keeper checks | Units consumed reading keeper playlists ([BR-046](/docs/requirements/requirements/br-046-keeper-playlists-as-keep-signal.md) AC9; its own category, 2026-12-11). Today's figure is also shown beside the keeper-check limit in Settings |
| Total this run | Sum of all quota units for the current/selected run |
| Total today | Sum of all quota units consumed today (resets per provider-documented schedule) |
| Estimated remaining | Quota remaining in current bucket (if known) or "Unknown" |
| Reset/bucket info | When the quota bucket resets per provider documentation, bucket size if known |
| Per-run cost | In Run Detail: quota cost breakdown for that specific run |

**Quota state on Overview:** Shows a compact summary: "X/Y units used today (Z%)" with a visual bar. If quota is exhausted, the bar turns the deferred color (amber) and shows "Quota exhausted — work deferred."

#### Advisory System — retired 2026-12-11

**Retired.** YuHaul raises no channel advisory of any type ([BR-044](/docs/requirements/requirements/br-044-truthful-channel-figures-and-advice.md) AC5–AC6; owner decisions D-2, D-3 and Q-5 of 2026-12-11). Removed from this specification: the three advisory types (Low usefulness, Declining yield, High duplicate rate), the advisory badges on channel rows, the advisory card and region on the channel detail, the Take action, Dismiss and Ignore 30 days actions and their interactions, the "Channel advisories empty" copy, the `color.advisory.suggestion` token, the advisory icon, the advisory accessibility entry, Experience Context Scenario 6 (replaced) and US-017 (superseded). Advisories created earlier are not shown anywhere, are not counted, and their stored evidence is not presented as evidence of anything. The text of the retired section is in git history (this file before 2026-12-11). Its replacement is “Channel Figures — Insights · Channels and Channel Detail” below: numbers per channel, no flags. The authority model it stated still holds for everything that replaced it: nothing on these pages changes a subscription, route, setting or playlist ([BR-031](/docs/requirements/requirements/br-031-user-authority-over-policy-decisions.md), BR-044 AC8).

#### Channel Figures — Insights · Channels and Channel Detail

**Status and scope (accepted design, 2026-12-11; implemented 2026-12-11 by ARS-022 WP1 on branch `feat/insights-figures-wp1`, release gate met 2026-12-11 (owner-run on the production database: table slowest 861 ms); ships with PR #25 as v1.8.0; kept always *not measured*: the measured keep-line states, the kept flow bar and measured keep figures wait for keeper checks, WP4. Until WP2 renames it, the keeper links land on Settings → Retention playlists.)** Realizes [BR-044](/docs/requirements/requirements/br-044-truthful-channel-figures-and-advice.md) and [BR-045](/docs/requirements/requirements/br-045-channel-keep-funnel-and-trend.md), with "kept" from [BR-046](/docs/requirements/requirements/br-046-keeper-playlists-as-keep-signal.md). The owner's intent (2026-12-11): no warnings or thresholds — "just visualize it, that a channel produces a lot of videos, and I only keep 1 % of it"; picked up → delivered → kept with both keep rates; a small trend per channel; no minimum sample, counts visible; duplicates as a sortable figure. This section replaces the Channel Analysis columns Discovered, Routed, Retained and Usefulness, the channel detail's summary metrics (Routed, Retained, Usefulness, Yield) and its retention-signal provenance region, and the retired Advisory System. Column sorting extends the [Depot Board redesign §9.6](/docs/design/design-spec/depot-board-redesign.md) (owner request, PR #19). Copy is shown after the Depot Board §4 substitutions. Stories and scenarios: US-016 (revised), [SC-009](../scenarios/sc-009-is-this-channel-worth-it.md).

**Walkthrough.** Mats opens Insights. Yu, holding binoculars, says *"All time: I picked up 14,906 videos from 61 channels and delivered 1,212. I don't know yet which ones you kept."* with the button **Choose keeper playlists**. Under the tabs, one sentence says what these numbers are: *"These are YuHaul's own figures, counted from its own hauls and keeper checks. They don't come from YouTube."* The period reads **All time**. The table lists every channel, biggest producer first. The top row is Proximity: **2,269** picked up, **2** delivered, kept *not measured*, both keep rates *not measured*, **1,904** duplicates (**83.9%**), trend **↓ 0.3% → 0.0%**. Under the name, a thin bar shows how little of what came in got through. Nothing is red and nothing is flagged. He chooses his "Keepers" playlist in Settings → Keeper playlists. After YuHaul's first complete check, the line above the table reads *"Kept as of today at 06:12."* and Proximity shows 0 kept, 0.0% of 2,269 picked up and 0.0% of 2 delivered. He sorts by **Kept of picked up** to see which channels he really keeps from, opens Proximity, sees the same numbers and the trend's two periods with their dates and counts, and decides on YouTube whether to unsubscribe. YuHaul changes nothing.

**The person and what matters.** The owner, deciding now and then whether a subscription earns its place: on a desktop when comparing, on a phone for a glance. Success: for any channel and any period they name, they see how many videos it sent, how many YuHaul delivered and how many they kept, both keep shares with the counts behind them, how many were duplicates, and whether delivery is going up or down lately. They are never shown a number YuHaul doesn't have, and nothing on the page judges a channel for them.

##### Words used

| On screen | Meaning ([BR-045](/docs/requirements/requirements/br-045-channel-keep-funnel-and-trend.md)) |
|---|---|
| **Picked up** | Distinct videos YuHaul picked up from the channel in the period, by production hauls that have ended (completed, failed or stopped). Videos a haul found before its channel scan was cut short count too, once that haul has ended (owner decision 2026-12-11). Dry runs, replays and backtests never count; a haul still on the road adds its videos when it ends. |
| **Delivered** | Of those videos, the ones added to at least one playlist by a production haul, whenever that happened. |
| **Kept** | Of those videos, the ones counted as kept from a keeper playlist (BR-046), as of the latest complete check. |
| **Kept of picked up** | Kept ÷ picked up. |
| **Kept of delivered** | Videos both delivered and kept ÷ delivered. A video kept without YuHaul delivering it counts only in the first rate. |
| **Duplicates** / **Duplicate share** | Of the picked-up videos, the ones duplicate detection matched with an earlier video; and that number as a share of picked up. |
| **Delivery trend** | Delivered ÷ picked up in the last {30} days next to the {90} days before. |
| **Keep trend** | Videos counted as kept in each period ÷ videos picked up in that period. It can be above 100%. |
| *not measured* | YuHaul doesn't have this signal. The reason is stated once, above the table. Never shown as 0. |
| *no data* | The rate has nothing to divide by (0 picked up, or 0 delivered). Never shown as 0%. |

"Delivered" here is a little wider than the haul pages' **Delivered** badge, which needs every playlist addition of a video to succeed. The figures header says "added to at least one playlist", so the difference is visible where the figure is. The owner's word is kept because it is the owner's (D-2).

##### Insights · Channels (`/analytics/channels`), in reading order

1. `h1` "Insights · Channels", with the source label **"names from YouTube ⓘ"** at the right of its row (popover: "Channel names come from YouTube. The figures are YuHaul's own."; 2026-12-11, “YouTube Attribution — Source Label and Watch on YouTube”).
1a. **Own-figures statement** (BR-045 AC11), directly under the `h1` and before the Yu stage, in `ink`, not muted: *"These are YuHaul's own figures, counted from its own hauls and keeper checks. They don't come from YouTube."* *(Placement decided by General, 2026-12-11, after the review of PR #25: it must precede every figure in reading order, Yu's bubble included, which states counts. It was first placed first in the figures header, after the Yu stage.)*
2. **Yu stage** (binoculars). Page bubble, from the same response as the table, for the shown period: *"{Period}: I picked up {P} videos from {c} channels, delivered {D}, and you kept {K}."* When kept is not measured: *"{Period}: I picked up {P} videos from {c} channels and delivered {D}. I don't know yet which ones you kept."* plus **Choose keeper playlists** (to `/settings#keeper-playlists`) only when no keeper playlist is chosen. With no channels: *"Nothing picked up yet."* {Period} is "All time", "Last 30 days" (or 90, 365) or "From 1 Sep to 30 Nov". Counts are sums over the rows shown, never a ranking or a "best channel".
3. **Insights tabs.**
4. **Figures header**, a region labelled "About these figures" (the own-figures statement is no longer in it; see 1a):
   - **Period control**: the label "Picked up in" and the buttons **All time** (default), **Last 30 days**, **Last 90 days**, **Last 365 days** and **Custom**. Custom shows "From" and "To" date inputs with the same behavior, validation and messages as Insights · Trends' custom range.
   - **Period sentence**: *"All time: videos picked up by production hauls so far. Delivered and kept count those same videos, whenever it happened."* For a dated period: *"Videos picked up by production hauls from 12 Sep 2026 to 11 Dec 2026. Delivered (added to at least one playlist) and kept count those same videos, whenever it happened."* (BR-044 AC1, BR-045 AC1). The "Last N days" buttons show their real dates here. A second sentence, always shown: *"Videos found by a haul whose scan was cut short count once that haul has ended, so Picked up can be higher than Discovered in Insights · Trends, which counts only hauls that finished discovery."* *(2026-12-11, owner decision that videos from interrupted scans count once the run that found them has ended; no earlier copy here said such videos were left out, so nothing else changes.)*
   - **Keep line** (one of the states below).
   - **Trend line**: *"Trend: delivery rate in the last 30 days next to the 90 days before."* with the link **Change in Settings** (to `/settings#channel-trend`) and the switch "Trend shows" **Delivery rate** | **Keep rate**. With Keep rate: *"Trend: kept in the last 30 days next to the 90 days before, out of videos picked up in each period. A video counts as kept on the day YuHaul first saw it in a keeper playlist, so this can be above 100%. Videos found by a keeper playlist's first check are left out."*
5. **The table** (≥ 1024 px) or **cards** (< 1024 px), below.
6. **Closing statement** after the last row: *"YuHaul's own figures, not from YouTube."* So the statement is on screen at the start and at the end of a long table.

**Keep line states** ([BR-044](/docs/requirements/requirements/br-044-truthful-channel-figures-and-advice.md) AC3, [BR-046](/docs/requirements/requirements/br-046-keeper-playlists-as-keep-signal.md) AC7). One line, above the table, so each *not measured* cell needs no reason of its own. Times use the playlist pickers' format ("today at 06:12", "3 Dec at 06:12") in a `time` element.

| State | Text | Link |
|---|---|---|
| No keeper playlist chosen | "Kept: not measured. No keeper playlist is chosen, so YuHaul doesn't know which videos you kept." | **Choose keeper playlists** |
| Keeper playlists chosen, none counts (every one is a route's delivery playlist, BR-046 AC2) | "Kept: not measured. Your keeper playlists aren't counted, because routes deliver to them." | **Review keeper playlists** |
| Counting, no check complete yet | "Kept: not measured yet. YuHaul hasn't finished its first check of your keeper playlists." | **Keeper playlists** |
| Measured | "Kept as of {time}." ({time} is the oldest of the counting playlists' last complete checks) | **Keeper playlists** |
| Measured, some keeper playlists not counted | "Kept as of {time}. {n} keeper playlist(s) aren't counted, because routes deliver to them." | **Review keeper playlists** |
| Measured, the latest check of a playlist didn't finish | ⚠ "Kept as of {time}. The latest check of {playlist} didn't finish ({short reason}); its counts are as of {its time}." in `warn-text` | **Keeper playlists** |

All links go to `/settings#keeper-playlists`. {playlist} follows the Keeper Playlists naming rule (name from the saved list, else "Playlist {id}"). {short reason} comes from the reasons listed in “Keeper Playlists — Settings, Delivery Sheet and Quota”. For `limit_too_low` the row is ⚠ "Kept as of {time}. {playlist} isn't read: it needs {units_needed} units, more than the daily limit for keeper checks ({limit})." with **Change the limit** (to `/settings#keeper-playlists`), and when no check has completed because of it: "Kept: not measured yet. {playlist} needs {units_needed} units for one full read, more than the daily limit for keeper checks ({limit})." *(2026-12-11)*

##### The table (≥ 1024 px)

Nine columns, every header a sort button:

| # | Header | Cell | Align |
|---|---|---|---|
| 1 | Channel | The channel name as a link to its detail, then its **flow bar** | left |
| 2 | Picked up | `2,269` | right |
| 3 | Delivered | `2` | right |
| 4 | Kept | `0`, or *not measured* | right |
| 5 | Kept of picked up | `0.0%` and below it, muted, `0 of 2,269` | right |
| 6 | Kept of delivered | `0.0%` and below it, muted, `0 of 2` (delivered-and-kept of delivered) | right |
| 7 | Duplicates | `1,904` | right |
| 8 | Duplicate share | `83.9%` | right |
| 9 | Delivery trend (or Keep trend) | `↓ 0.3% → 0.0%` and below it, muted, `7 of 2,100 → 0 of 169` | left |

- **Numbers** use the device locale's grouping and tabular figures. **Rates** have one decimal (`12.0%`, `0.3%`). A rate above 0 that would round to `0.0%` shows `<0.1%`, so a kept video never looks like none. Rates are never coloured.
- **Every rate shows its counts** beside it (BR-044 AC4): the two keep rates in their own cell, the duplicate share next to its count in column 7.
- **Unknown values:** *not measured* (kept and both keep rates while kept is not measured; a keep-trend period before the first complete check) and *no data* (a rate whose denominator is 0). A *no data* cell's second line names the empty side: `0 picked up` or `0 delivered`. Both words are text in `ink-muted`, never 0, never a dash.
- **Rows with nothing picked up** in the chosen period are still listed (BR-044 AC4): `0`, `0`, `0` (or *not measured*), *no data* rates, duplicates `0`, share *no data*. If no channel picked up anything in the period, a sentence above the table says *"No videos were picked up in this period."*
- **Trend cell.** Earlier period first, then recent, so it reads forward in time: `{arrow} {earlier rate} → {recent rate}`, the counts below. The arrow is ↑ (up), ↓ (down) or = (unchanged), from the plain comparison of the two rates (BR-045 AC7). The visible symbols are hidden from assistive technology and a visually hidden sentence is read instead: "Down from 0.3% (7 of 2,100) in the 90 days before to 0.0% (0 of 169) in the last 30 days." In neutral `ink`: an arrow is a fact about two numbers, not good or bad (BR-044 AC5).
  - Either period with nothing picked up: *no data*, with the second line `nothing picked up in the last 30 days` (or `in the 90 days before`, or `in either period`).
  - Keep trend, a period not measured: `not measured → 12.0%` (or the reverse) with no arrow; its sort value is unknown.
  - Keep trend with first-check videos left out of either period for this channel: a third muted line `{n} found by a first check left out` (BR-045 AC7).
- **Flow bar** (decorative, `aria-hidden`): under the channel name, three thin bars stacked 2 px apart, each 4 px high: picked up at the full width of 96 px in `ink-faint`, delivered at its share of picked up in `ink-muted`, kept at its share of picked up in `orange`. A value above 0 is at least 2 px wide, so 2 of 2,269 is a visible sliver. No kept bar while kept is not measured, and no bars at all for a row with nothing picked up. The bars repeat what the numbers say; they show proportion within the channel, and the Picked up column shows size. (Owner taste, see OQ-3.)
- **Sorting** follows the Depot Board §9.6 rules with these changes (BR-045 AC9): sort keys `channel`, `picked_up`, `delivered`, `kept`, `kept_of_picked_up`, `kept_of_delivered`, `duplicates`, `duplicate_share`, `trend`; default **Picked up, highest first** (OQ-5); rates and the trend sort by their exact value (the trend by recent rate minus earlier rate), and rows with equal exact values fall back to channel name A → Z; *not measured* and *no data* rows come last in both directions. The old keys `discovered`, `routed`, `retained` and `usefulness` are invalid and fall back to the default.
- **URL:** `?period=all|30d|90d|365d|custom&from=YYYY-MM-DD&to=YYYY-MM-DD&trend=delivery|keep&sort=…&dir=…`, beside any other parameters. Missing or invalid values fall back to the defaults (all time, delivery, picked up descending). Changing the period, the trend switch or the sort replaces the current history entry, as sorting does. Opening a channel carries the query string to the detail, and "Back to channels" returns with it.
- **Changing the period or the trend switch** keeps focus on the pressed button. While the new figures load, the table region shows "Loading figures…" and the header keeps the newly chosen period. When they arrive, a polite status says "Showing {n} channels, picked up {period}." A failed reload shows the existing fetch-error region in place of the table, with focus on its Retry button, and the period stays chosen.

##### Phones and narrow windows (< 1024 px)

- The table becomes **cards** below 1024 px (the Depot Board phone breakpoint), not 768 px as in §9.6: nine columns don't fit a tablet. It stays one table with explicit table roles, restyled with each cell's `data-label`, as today.
- **Card**, top to bottom: the channel name (link) with its flow bar; one line `2,269 picked up → 2 delivered → 0 kept` (or `→ kept not measured`); then label and value lines: Kept of picked up, Kept of delivered, Duplicates (`1,904 · 83.9%`), Delivery trend.
- **Sort row**: the visible "Sort by" label and nine chips, wrapping (Channel, Picked up, Delivered, Kept, Kept of picked up, Kept of delivered, Duplicates, Duplicate share, Trend), at least 36 px high, the active one filled and showing its arrow (§9.6).
- The period buttons wrap; the custom dates stack. The figures header's statement, period sentence, keep line and trend line wrap as text. Usable at 320 px with no horizontal scroll and at 200% text size.

##### States of the list

| State | Shows |
|---|---|
| Loading | "Loading channels…" (existing) |
| Read failed | Existing fetch-error region ("Failed to load channels. Check your connection and try again." with Retry); Yu offline |
| No channels at all (read succeeded, empty) | *"No channel figures yet. They appear once a production haul has picked up videos."* No period, keep or trend controls |
| Channels, none picked up in the period | The table with zero rows' figures and *"No videos were picked up in this period."* |
| Normal | As above |

##### Channel detail (`/analytics/channels/:id`)

Same figures for one channel, the same values as its table row for the same period (BR-045 AC10). Reading order:

1. `h1` "Insights · Channel {name}" (channel ID when no name is held), with the source label **"names from YouTube ⓘ"** at the right of its row (popover: "Channel names and titles come from YouTube. The figures are YuHaul's own."). Each Recent video has **Watch on YouTube ↗** (2026-12-11, “YouTube Attribution — Source Label and Watch on YouTube”).
1a. **Own-figures statement**, directly under the `h1` and before the Yu stage, as on the list (General, 2026-12-11).
2. **Yu stage**: *"{name}, {period}: {P} picked up, {D} delivered, {K} kept."* or, while kept is not measured, *"…{D} delivered. I don't know yet which you kept."*
3. **Back to channels** (keeps the list's query string).
4. **Figures header**: the same period control (the same URL parameters), the period sentence and the keep line.
5. **"Picked up, delivered, kept"** (`h2`): three labelled bars on one scale where picked up is the full width, each with real text: "Picked up 2,269", "Delivered 2 · 0.1% of picked up", "Kept 0 · 0.0% of picked up" (or "Kept not measured"). The bars are `aria-hidden`; the text carries everything.
6. **"Keep rates and duplicates"** (`h2`), a description list: "Kept of picked up: 0.0% (0 of 2,269)", "Kept of delivered: 0.0% (0 of 2)", "Duplicates: 1,904 (83.9% of picked up)".
7. **"Trend"** (`h2`): the "Trend shows" switch; a small table with columns Period, Dates, Picked up, Delivered (Kept in the period, for Keep rate) and Rate, and the rows "90 days before" and "Last 30 days" (real lengths and dates); then one sentence: "Down from 0.3% to 0.0%.", "Up from 22.0% to 31.0%.", "Unchanged at 5.0%." or "No data: nothing was picked up in the last 30 days."; the left-out note when it applies; and **Change trend periods in Settings**. (A small two-bar picture is OQ-4.)
8. **Matched routes**, **Discovery and relevance credit** and **Recent videos**: unchanged, except that recent videos no longer carry the "User-added" and "YuHaul-routed" badges, which belonged to the retired retention model. A recent video with no final outcome yet shows the neutral badge **Not decided yet** *(2026-12-11, review of PR #25; the read used to fail on it)*.
9. **Closing statement**: *"YuHaul's own figures, not from YouTube."*

Removed from the detail: the Summary card (Discovered, Routed, Usefulness, Yield and its "Retained … user-driven … YuHaul-routed" line), the "Retention Signal Provenance" region and the "Advisories" region. Loading, read-failure and "YuHaul has no statistics for this channel." stay as they are.

##### Accessibility (WCAG 2.2 AA)

- **Table semantics (1.3.1):** semantic table; the visually hidden caption names the period: "Channels, picked up {period}. Column headers are buttons that sort the table." `aria-sort` on the active header only (§9.6). Header text is real text; the decorative arrow is hidden.
- **Unknown values and trend (1.3.1, 1.4.1):** *not measured*, *no data*, the direction word and every count are text. No figure, arrow or bar uses colour to carry meaning, and no colour is used for good or bad.
- **Controls (4.1.2):** the period buttons and the trend switch are groups of buttons with `aria-pressed`, labelled "Picked up in" and "Trend shows", like Insights · Trends' range buttons. The custom date inputs have visible labels.
- **Status (4.1.3):** the result of a period or trend change is announced once, politely. The own-figures statement and the keep line are ordinary text, not live regions.
- **Focus (2.4.3, 2.4.7, 2.4.11):** focus stays on the pressed control after a change; nothing moves focus except navigation and the existing fetch-error pattern.
- **Reflow and targets (1.4.10, 2.5.8):** cards below 1024 px, usable at 320 px; sort buttons ≥ 24 × 24 px, chips ≥ 36 px high, period buttons ≥ 44 px high on phones.
- **Contrast (1.4.3):** counts and words in `ink-muted` (6.4:1 on paper); the statement in `ink`.
- *Checks:* a screen reader on Proximity's row reads its name, "2,269", "2", "not measured", the keep-rate cells as "not measured", "1,904", "83.9%" and the full trend sentence; in a greyscale screenshot, no row looks marked; the statement is on the page at the top and after the last row on desktop and at 320 px.

#### Keeper Playlists — Settings, Delivery Sheet and Quota

**Status and scope (accepted design, 2026-12-11; design only, not implemented).** Realizes the human side of [BR-046](/docs/requirements/requirements/br-046-keeper-playlists-as-keep-signal.md): designating keeper playlists from the saved playlist list ([ADR-039](/docs/architecture/decisions/adr-039-saved-playlist-list-with-explicit-refresh.md)), the refusal when a playlist is a route's delivery playlist (AC2), how an existing overlap is shown, "last checked" (AC7), the keeper-check quota limit (AC9) and the delivery sheet's refusal when an action targets a keeper. It replaces Settings → Retention playlists (the section's heading becomes **Keeper playlists**, as the Depot Board redesign §9.5 already named it) and adds **Channel trend** to Settings for BR-045 AC7's period lengths. The fetch mechanism, cadence and what is stored are the architect's (BR-046); this design names only what the person sees. Story and scenario: [US-023](../user-stories/us-023-tell-yuhaul-where-i-keep-videos.md), [SC-010](../scenarios/sc-010-choosing-a-keeper-playlist.md).

**Walkthrough.** Mats opens Settings → Keeper playlists. Two sentences explain what a keeper playlist is. The playlist list line says *"Playlists from YouTube as of today at 08:40."* He opens **Add a keeper playlist**: "Keepers" and "Favourites 2026" are at the top; "New Discoveries" and "Ambient" are further down under **Delivery playlists of routes (can't be keepers)** and can't be chosen. He adds Keepers. The new row reads **Keepers · Counting · Not checked yet**. Below the list: *"Daily limit for keeper checks: 500 units a day (5% of your 10,000-unit daily quota limit). Used today: 0 of 500."* The next morning the row reads **Checked today at 06:12** and Insights shows kept figures. A week later, on route 03's delivery sheet, Keepers is greyed out in the Deliver to picker under **Keeper playlists (can't be delivery playlists)**.

**The person and what matters.** The owner, setting this up once and glancing at it now and then. Success: they can tell YuHaul which playlists hold what they keep, see whether each one is being counted and when it was last checked, know that YuHaul only reads these playlists, and cap what checking may spend. They are never allowed to create the forbidden overlap by accident, and when one already exists they see it and how to fix it.

##### Settings → Keeper playlists (`/settings#keeper-playlists`), in reading order

1. `h2` **Keeper playlists**, with the source label **"names from YouTube ⓘ"** at the right of its row while at least one keeper is listed by name (popover: "Playlist names come from YouTube."; 2026-12-11, “YouTube Attribution — Source Label and Watch on YouTube”).
2. **Explanation** (two short paragraphs): *"Keep the videos you like in a few playlists of your own, and list them here. When YuHaul finds a video it picked up in one of them, and YuHaul didn't add it there itself, it counts that video once as kept for its channel. It stays counted, even if you remove it from the playlist later. YuHaul only reads these playlists; it never changes them."* and *"A route can't deliver to a keeper playlist, so a playlist is either a route's delivery playlist or a keeper, never both."*
3. **Summary line** (only when at least one keeper playlist is chosen): "Kept counts are as of {time}." (the oldest last complete check of the counting playlists), or "Not checked yet." Plus, when any is not counting, "{n} of your keeper playlists aren't counted. See below." Plus, when any counting playlist's last outcome is `limit_too_low`, "{n} of your keeper playlists need a higher daily limit to be read. See below."
   - **Check keeper playlists now** *(2026-12-11, `POST /api/keepers/check`, ARS-022 §5.2)*: a secondary button after the summary line. It is shown only while at least one playlist is counting, the account is connected and the limit is above 0; otherwise one sentence takes its place: "Connect your YouTube account to check keeper playlists.", "No keeper playlist is counted, so there's nothing to check." or "Keeper checks are paused because the daily limit is 0." While the agreed privacy policy doesn't cover keeper checks (when the API says so before the press; see "API needs" in the log), the button is replaced by the `not_covered_by_policy` sentence below.
     - Busy: "Checking…" (`aria-disabled`, keeps focus); the status region under it says "Checking keeper playlists…" once. A check can take a while; leaving the page doesn't stop it.
     - Result, in a polite status region under the button (focus stays on the button; the rows below refresh): `completed` ✓ "Checked. Kept counts are as of {time}."; `partial` ⚠ "Checked, but not every keeper playlist could be read. See each playlist below."; `quota_limit_reached` ◷ "Today's keeper-check limit is used up. Checking continues after {reset time}."; `quota_exhausted` ◷ "YouTube's quota is used up for today. Checking continues after {reset time}."; `interrupted` ⚠ "The check stopped because YuHaul was shutting down. Counts from playlists it finished are saved."; `failed` ⚠ "The check didn't finish: {reason}."; `not_connected` ⚠ "YouTube isn't connected, so YuHaul can't check." Without a known reset time: "…after the quota resets."
     - Refused, in the same region as an alert (`role="alert"`, focus stays): `409 not_connected`, `no_counting_keeper` and `keep_checking_disabled` use the three sentences above; `409 not_covered_by_policy`: ⚠ "Keeper checks can't start yet: the privacy policy you agreed to doesn't cover reading your keeper playlists. They start once YuHaul has a privacy policy that covers them and you agree to it." with the link **Read the privacy policy** (`/privacy`). It doesn't offer to agree here: agreeing happens on the agreement screen, which YuHaul shows by itself once a policy covering keeper checks is published (“Terms of Use, Privacy Policy and Agreement”).
     - No answer (dropped connection or timeout): ⚠ "Couldn't confirm the result. The check may still be running; reload this page later to see each playlist's last check." No automatic retry.
4. **The list** (`ul`, one item per keeper playlist):
   - **Name**: the playlist's name from the saved playlist list, otherwise "Playlist {id}". A keeper's title is never shown from a copy older than 30 days (BR-046 AC8); the saved list is at most 30 days old, so this rule is met by using it. (This replaces the Playlist Pickers rule that chosen retention playlists keep showing their stored name.)
   - **Status**: ✓ "Counting" (`ok-text`), or ⚠ "Not counting: route {nn} · {route name} ({short id}) delivers to this playlist." (`warn-text`; one sentence per route, enabled or parked) with the link **Open route {nn}** to its delivery sheet. Shown for overlaps that existed before this change (AC2) and for any that arise.
   - **Check**: one of
     - "Not checked yet."
     - "Checked {time}." (last complete check)
     - ⚠ "The check on {time} didn't finish: {reason}. Counts from this playlist are as of {last complete time}." (or "…This playlist hasn't been checked completely yet.")
     - ◷ "Paused: today's keeper-check limit is used up. Checking continues after {reset time}." (`warn-text`; not an error)
     - ⚠ *(2026-12-11, outcome `limit_too_low`)* "Not read: one full read of this playlist needs {units_needed} units, more than your daily limit for keeper checks ({limit} units). Raise the limit to at least {units_needed} to have it checked." with the link **Change the limit**, which moves focus to the "Daily limit for keeper checks" field in this section (`warn-text`: a setting to change, not a fault). Without `units_needed`: "Not read: one full read of this playlist needs more units than your daily limit for keeper checks ({limit} units). Raise the limit to have it checked." It is the row's saved state, so it is read in place and not announced.
   - **Remove** (secondary button; accessible name "Remove keeper playlist: {name}"). No confirmation: it is reversible, and videos already counted stay counted (AC4). Toast "Keeper playlist removed. Videos already counted stay kept." Focus moves to the next row's Remove, or to the picker when no row is left.
   - With no keeper playlist chosen: "No keeper playlists yet." (no health claim).
5. **Playlist list line** (ADR-039, unchanged behavior) and the picker **Add a keeper playlist** with **Add**, only while the account is connected; otherwise "Connect your YouTube account to choose keeper playlists." The list above stays visible either way.
6. **Daily limit for keeper checks** (below).

**Check reasons** ({reason} above and {short reason} in the Insights keep line), from safe, registered reason codes only (the architect supplies them): "YouTube's quota was used up" · "YouTube couldn't be reached" · "YouTube says this playlist doesn't exist or YuHaul can't read it" · "YouTube isn't connected" · otherwise "the reason is unavailable". No raw provider text.

**The "Add a keeper playlist" picker.**

| Option group | Options | Selectable |
|---|---|---|
| (none) | Playlists in the saved list that are neither keepers nor any route's delivery playlist, in saved order | Yes |
| **Delivery playlists of routes (can't be keepers)** | "{playlist name} — route {nn}" for each playlist any route delivers to, enabled or parked | No (disabled options) |

- Playlists already chosen as keepers are not offered. When nothing is selectable: placeholder "Every listed playlist is already a keeper or a route's delivery playlist", picker and Add disabled.
- The other list states (reading, read failed, not connected, not loaded, loaded with none) are the Playlist Pickers table's, with this picker's label.
- **Add**: "Adding…" while busy (`aria-disabled`, stays focusable). Success: toast "Keeper playlist added", the new row appears as "Counting · Not checked yet", the picker resets and receives focus.
- **Refused because a route delivers to it** (a route changed elsewhere since the page loaded): under the picker, ⚠ "{playlist} can't be a keeper playlist: route {nn} · {route name} ({short id}) delivers to it. Choose another playlist, or give that route another playlist first." with **Open route {nn}** (`bad-text`, `role="alert"`). The selection stays, focus stays on Add, and the page re-reads routes so the option moves to the disabled group.
- **Not in the saved list any more** *(2026-12-11, `409 playlist_not_in_list`)*: ⚠ "{playlist} isn't in your saved playlist list any more. Refresh the list from YouTube, then try again." The list line's Refresh from YouTube button is right above. Selection kept, focus stays on Add.
- **Database busy** *(2026-12-11, `503 database_busy`)*: ⚠ "YuHaul's database was busy, so the keeper playlist wasn't added. Try again in a moment." (`role="alert"`). The selection stays, focus stays on Add, nothing is retried automatically.
- **Other failure**: ⚠ "Couldn't add the keeper playlist. Nothing was changed. Try again." Focus stays on Add.

**Daily limit for keeper checks** (BR-046 AC9).

- Label "Daily limit for keeper checks", a whole-number input with the visible suffix "units a day", and **Save limit**.
- Description (`aria-describedby`): *"Keeper checks stop for the day when they reach this and never use more. Default: {5% of the limit} units, 5% of your daily quota limit of {limit}. 0 pauses keeper checks."* With no keeper playlist chosen, add: *"No keeper playlist is chosen, so no checks run."*
- *(2026-12-11)* When the largest known `units_needed` of a counting keeper is more than the value in the field: a description line under the field, ⚠ "Your largest keeper playlist needs {units_needed} units for one full read; with a lower limit it isn't read." It updates as the person types and is not announced on its own (it is part of the field's description). Saving a lower value is still allowed.
- Today: "Used today: {u} of {limit} units." When reached: ◷ "Today's limit is reached. Keeper checks continue after {reset time}." (`warn-text`).
- Validation (on Save, inline, focus to the field): "Enter a whole number from 0 to {daily quota limit}." Success toast "Keeper-check limit saved." Failure: "Couldn't save the limit. Nothing was changed."
- The quota breakdown in Insights · Quota and in Settings → Quota shows the category **Keeper checks** with today's units (see “Quota Ledger”).

##### Settings → Channel trend (`/settings#channel-trend`)

*Implemented 2026-12-11 by ARS-022 WP1 (branch `feat/insights-figures-wp1`, release gate met 2026-12-11 (owner-run on the production database: table slowest 861 ms); ships with PR #25 as v1.8.0), ahead of the rest of this section.*

- `h2` **Channel trend**. Text: *"Insights compares each channel's recent period with the period just before it."*
- Two whole-number inputs: **Recent period** "days" (default 30) and **Earlier period** "days" (default 90), and **Save trend periods**. Description: *"YuHaul never changes these by itself."*
- Validation: "Enter a whole number of days from 1 to {max}." per field (the architect sets the bounds; design proposes 365 for recent and 730 for earlier). Toast "Trend periods saved." Insights uses the new lengths on its next read; nothing else changes (BR-045 AC7).

##### Delivery sheet and Backtest: a keeper is never a delivery playlist

- **Deliver to picker** (delivery sheet, Backtest's proposed configuration): keeper playlists are listed last under **Keeper playlists (can't be delivery playlists)** as disabled options "{playlist name} — keeper". Everything else in the Playlist Pickers design is unchanged.
- **A saved action that already targets a keeper** (an overlap from before this change): the option label is "{playlist name} (keeper playlist)" and, under the picker, ⚠ *"This playlist is also a keeper playlist. YuHaul doesn't count it for keeping, and this route can't be saved while it delivers here. Choose another playlist, or remove it from your keeper playlists in Settings."* with the link **Keeper playlists in Settings** (`warn-text`; the picker is described by it). It appears when the sheet opens, before any Save.
- **Database busy** *(2026-12-11, `503 database_busy` on route create or update)*: next to **Save sheet**, ⚠ "YuHaul's database was busy, so the sheet wasn't saved. Your changes are still here. Try again in a moment." (`role="alert"`). Focus stays on Save sheet; the unsaved edits are kept; nothing is retried automatically. The same sentence, with "the route", applies to a new route.
- **Save refused** (BR-046 AC2): the row's validation error, ⚠ "{playlist} is a keeper playlist, so a route can't deliver to it. Choose another playlist." Focus follows the existing validation rule (the first invalid field, here that row's picker). Nothing is saved. In Backtest the same text appears as a warning only, because a backtest saves nothing.

##### Accessibility (WCAG 2.2 AA)

- The option groups are native `optgroup` elements, so the reason a playlist can't be chosen is in the group's label (1.3.1, 3.3.2); disabled options are announced as unavailable.
- Status words (Counting, Not counting, Paused, didn't finish) are text with a symbol; colour is never the only signal (1.4.1).
- Refusals use `role="alert"`; toasts are polite (4.1.3). Remove buttons name their playlist (2.4.6, 4.1.2). Busy buttons use `aria-disabled` and keep focus.
- Targets ≥ 24 × 24 px, ≥ 44 px high on phones; usable at 320 px (2.5.8, 1.4.10).

#### Terms of Use, Privacy Policy and Agreement

**Status and scope (accepted design, 2026-12-11; design only, not implemented; the owner supplied the privacy contact address, privacy@internettledelsen.net, on 2026-12-11; the owner's approval of the full policy and terms text is still pending and is required before the agreement work (WP3) ships).** Realizes [BR-047](/docs/requirements/requirements/br-047-terms-of-use-and-privacy-policy.md) (YouTube API Services Developer Policies §III.A, a mandatory obligation). The architect owns the agreement gate (including scheduled runs), how the agreement and the policy version are recorded, and where the documents' text lives. Story and scenario: [US-024](../user-stories/us-024-know-and-agree-to-what-yuhaul-does-with-my-data.md), [SC-011](../scenarios/sc-011-agreeing-before-first-use-and-after-a-change.md).

**Walkthrough.** The day this ships, Mats opens YuHaul. Instead of the Board he sees **Before you start**, with Yu holding a clipboard: *"Hi, I'm Yu. Before I haul anything for you, here's how I handle your data."* Five short lines sum it up, with links to the privacy policy and the terms of use. Below: *"Until you agree, YuHaul does nothing for you, and scheduled hauls don't start. Your routes and settings stay as they are."* He opens the privacy policy, reads it, and presses **Agree and continue** at its end. He lands on the Board, where he was going. In January the policy is updated to cover keeper checks; the next time he opens YuHaul he sees **The privacy policy has changed** with that one change in plain words, and keeper checks begin only after he agrees again.

**The person and what matters.** The owner, once at first use and again after each policy change. They want it short and calm, and to get back to the depot. Success: they know in under a minute what YuHaul reads, changes, keeps and shares; can read the full documents at any time; agree with one deliberate action; and are never surprised by a new use of their data.

##### The gate

| Agreement state (from the server) | What every page except `/terms` and `/privacy` shows |
|---|---|
| Being read | "Loading…" on a plain page (no navigation) |
| Read failed | Yu offline, "I can't reach the depot right now." with **Try again**; nothing else (neither the agreement nor the app, because YuHaul can't tell which applies) |
| No agreement recorded | The agreement screen, **Before you start** |
| Agreed to an earlier version | The agreement screen, **The privacy policy has changed** |
| Agreed to the current version | The app as usual |

- The agreement screen replaces the page **in place, at the requested URL** (no redirect), with the document title "Before you start — YuHaul". After agreeing, the requested page renders and focus moves to its `h1`. A bookmark or deep link therefore still works.
- Before agreement the top bar and the phone bottom bar are not shown (nothing behind them is usable); a minimal header shows the logo, and the footer shows the two document links.
- If any request is refused because agreement is missing (for example the policy changed while a page was open), the page shows the agreement screen in place the same way. Unsaved input on that page is lost; this is acceptable because it can happen only when the policy changes.
- Scheduled hauls: the interface can show nothing but the agreement screen until the owner agrees, so that screen says why no scheduled haul starts (BR-047 AC2).

##### The agreement screen, in reading order

1. `h1` **Before you start** (first time) or **The privacy policy has changed** (new version).
2. **Yu stage**: mood Ready (no depot data is read before agreement), prop clipboard. Bubble: *"Hi, I'm Yu. Before I haul anything for you, here's how I handle your data."* or, for a new version, *"Something changed in how I handle your data. Please have a look."* Pause animation as on every stage.
3. For a new version only: `h2` **What changed in version {v}**, the policy's change notes as a short list, for example "YuHaul now reads your keeper playlists to count the videos you keep, and stores a kept count per channel."
4. `h2` **In short** (the summary is part of the policy version and must match it; draft):
   - "YuHaul uses YouTube API Services. It reads your subscriptions, their new videos and your playlists, and adds videos to the playlists your routes name."
   - "It reads the keeper playlists you choose, to count the videos you keep. It never changes them." (only in versions that cover keeper checks)
   - "It keeps what it needs on this server, for as long as the privacy policy says, and shares nothing with anyone except Google and YouTube through the YouTube API." [Owner to confirm "shares nothing".]
   - "It shows no ads and lets no one else put content here."
   - "Your browser stores your Yu & looks settings and a few page states."
   - "You can remove YuHaul's access to your Google account at any time."
5. Links: **Read the privacy policy** (`/privacy`) and **Read the terms of use** (`/terms`), with "Privacy policy version {v}, effective {date}."
6. **Waiting note**: *"Until you agree, YuHaul does nothing for you, and scheduled hauls don't start. Your routes and settings stay as they are."*
7. **Consent sentence**: *"By choosing Agree and continue, you agree to YuHaul's terms of use, which bind you to the YouTube Terms of Service, and to its privacy policy, version {v}."* ("YouTube Terms of Service" links to <https://www.youtube.com/t/terms>, new tab.)
8. **Agree and continue** (primary, ≥ 44 px high). There is no decline button: not agreeing means closing the page, and the waiting note says what that means.

**Agree interaction.** Press → the button reads "Saving…" (`aria-disabled`, keeps focus) → on success the requested page renders with focus on its `h1` (no toast; the page change is the confirmation). On failure: under the button, ⚠ *"Couldn't record your agreement. Nothing was changed. Try again."* (`role="alert"`), focus stays on the button. A second press while saving does nothing. If the server answers that the policy is no longer the version shown (it was updated while the screen was open), the screen reloads the texts and shows **The privacy policy has changed** with focus on its `h1` and the polite status "The privacy policy was updated while you were reading. Please look at the new version."; nothing is recorded.

**Version label and change notes.** The server identifies a policy version by a hash of the texts ([ADR-041](/docs/architecture/decisions/adr-041-terms-and-privacy-agreement-gate.md), proposed). People never see the hash. Each text carries, at its top, a human label and date ("Version 2 · effective 15 Jan 2027") and, from version 2 on, short change notes; {v} and {date} above are that label and date, and "What changed" lists those notes. Because any text change asks for agreement again, a version whose notes say only that the wording changed shows "Only the wording changed. YuHaul does nothing new with your data." as its single change.

##### The documents (`/terms`, `/privacy`)

- Always reachable, before and after agreement (BR-047 AC3). Before agreement: the minimal header, a link **Back to the agreement** at the top and, at the end, the consent sentence with **Agree and continue**, so reading to the end leads straight on. After agreement: the normal layout with navigation, and under the `h1` "You agreed to version {v} on {date}."
- No Yu stage on the documents: they are reading material and stay calm (an exception to the Depot Board §7 "every main page"; owner taste, OQ-6).
- `h1` "Terms of use" / "Privacy policy", a line "Version {v} · effective {date}", `h2` per section, a reading measure of about 70 characters, links underlined, external links opening in a new tab with visible and spoken notice.
- **Always-reachable links**: a footer on every page, after the main content, with **Terms of use** and **Privacy policy** (`ink-muted`, underlined, ≥ 24 px targets); on phones also in the **More** sheet under Insights and Settings, after a divider; and a Settings section **Terms and privacy** with "You agreed to the privacy policy version {v} on {date}.", both links, **YouTube Terms of Service** and **Google security settings** (<https://security.google.com/settings/security/permissions>, new tab).

##### What the documents must say (draft structure for the owner)

The owner approves the final text (contact address supplied 2026-12-11: privacy@internettledelsen.net); the architect confirms every data fact against the real inventory (BR-047 AC4.3, AC5). Placeholders are in square brackets. Keep each document short, in the plain style of this interface.

*Terms of use* (BR-047 AC1):

1. **What YuHaul is.** "YuHaul is a personal tool, run by [owner], that sorts new videos from your YouTube subscriptions into your playlists. It uses YouTube API Services."
2. **YouTube's terms apply.** "By using YuHaul you agree to be bound by the YouTube Terms of Service: https://www.youtube.com/t/terms."
3. **Privacy.** "How YuHaul handles your data is described in its privacy policy, which you agree to before using YuHaul."
4. **What YuHaul does for you.** "It acts only as your routes and settings say. It never subscribes or unsubscribes you, and it never removes videos from playlists."
5. **No guarantee.** [Owner: wording for "provided as it is".]
6. **Changes.** "If these terms or the privacy policy change, YuHaul asks you to agree again before you continue."
7. **Contact.** "Questions about these terms: privacy@internettledelsen.net."

*Privacy policy* (each heading names the BR-047 AC4 item it satisfies):

1. **Who we are and how to reach us** (AC4.8): [owner], privacy@internettledelsen.net, for questions or complaints about YuHaul's privacy practices.
2. **YouTube API Services** (AC4.1, AC4.2): "YuHaul uses YouTube API Services." Link to the YouTube Terms of Service and to the Google Privacy Policy, <http://www.google.com/policies/privacy>.
3. **What YuHaul reads from YouTube, and why** (AC4.3): your subscriptions and their channels; the channels' new videos and their details (title, channel, duration, publication date, live status); your playlists (names and IDs); the contents of the keeper playlists you choose [from the version that adds keeper checks]. [Architect: complete from the actual calls.]
4. **What YuHaul changes on YouTube**: it adds videos to the playlists your routes name. Nothing else.
5. **What YuHaul stores, and for how long** (AC4.3): a table with one row per kind of data, its purpose and how long it is kept. Kinds to cover at least: authorization tokens; subscriptions and channel IDs and names; video IDs and details; titles and title fingerprints; playlist IDs and the saved playlist list (at most 30 days, ADR-039); haul and decision history; quota accounting; per-channel kept counts and counted marks with their dates [the long-term storage of these is an open compliance question, BR-046 AC10: the policy must state what YuHaul actually does once that is decided]. [Architect: every row and period from the real inventory.]
6. **How YuHaul uses and shares it** (AC4.4): to route videos, explain decisions and show figures to you. [Owner to confirm:] "YuHaul shares it with no one, except that it sends requests to Google and YouTube through the YouTube API."
7. **Third-party content and advertising** (AC4.5): [Owner to confirm:] "YuHaul shows no advertising and lets no third party serve content in it." [Architect to confirm: whether any page loads images or other content from YouTube or another site.]
8. **What your browser stores** (AC4.6): local storage holds your Yu & looks settings and which delivery celebrations you've already seen; session storage holds whether animation is paused and an import in progress. [Architect to confirm the full list, and whether YuHaul or a third party sets any cookie.]
9. **Deleting your data and removing access** (AC4.7): YuHaul's own way to delete stored data [not yet specified: see the requirement defect reported with this design], and "You can also remove YuHaul's access at any time in your Google security settings: https://security.google.com/settings/security/permissions."
10. **Changes to this policy** (AC5): "When YuHaul is about to use your data in a new way, this policy is updated first, and YuHaul asks you to agree again before the new use starts." Version and effective date at the top; each version's change notes feed the agreement screen.

##### Accessibility (WCAG 2.2 AA)

- The agreement screen and the documents each have one `h1`, `main`, and headings in order (1.3.1, 2.4.6); focus goes to the `h1` on arrival (2.4.3).
- No time limit, no pre-checked box, no hidden consent (2.2.1, 3.3.2); the consent sentence is next to the button and names what is agreed.
- New-tab links say so visibly and to screen readers (good practice; WCAG 3.2.5 itself is AAA); in-app links stay in the same tab.
- Text at 200% and 320 px reflows (1.4.4, 1.4.10); the button and footer links meet target sizes (2.5.8).
- The failure message is an alert; nothing else is announced (4.1.3).

#### YouTube Attribution — Source Label and Watch on YouTube

**Status and scope.** Accepted design, 2026-12-11. Design only; not implemented. This section realizes [BR-048](/docs/requirements/requirements/br-048-youtube-attribution-and-own-content-disclosure.md) (at `bb832d0`), which rests on the YouTube API Services Developer Policies §III.F.2.a–b. Copy is shown after the Depot Board §4 substitutions.

It follows these owner decisions of 2026-12-11:
1. Text-only attribution, with no YouTube logo (option A).
2. Titles keep opening the Journey, and a separate "Watch on YouTube ↗" link is added for each item (link option II).
3. Later the same day, a refinement: the visible credit becomes a short label, and its details are given on demand by an ⓘ button.

**How the YouTube rules are read here.** The Branding Guidelines describe only logos. Crediting YouTube in plain text, without a logo, is therefore a reasonable but **unverified** reading of them. The owner has accepted that risk. Revisit it under BR-048 AC7: if YouTube indicates otherwise, for example in an audit, a compliance notice or a policy change.

Story and scenario: [US-026](../user-stories/us-026-know-what-comes-from-youtube.md), [SC-013](../scenarios/sc-013-where-did-this-title-come-from.md).

**Walkthrough.** Mats opens a haul on his phone. At the right of "Video outcomes" a muted label says **from YouTube ⓘ**. He taps ⓘ, and a small popover says *"Titles, channel names and durations come from YouTube."* Tapping elsewhere closes it. Under the first video's channel and duration there is **Watch on YouTube ↗**. Tapping it opens the video on YouTube in a new tab. Tapping the title opens the video's Journey, as before.

On the Board, Just delivered shows each video's picture, which YuHaul draws itself. Its label says **from YouTube · art by YuHaul ⓘ** without his doing anything, and the ⓘ adds *"Cover art is drawn by YuHaul."* No YouTube logo appears anywhere, and the word "YouTube" is never styled like one.

##### The source label

One label per **section that shows YouTube data**: video titles, channel names, durations or playlist names. It sits at the top-right of the section's heading row.

- **Visible text** (always shown, no interaction):
  - **"from YouTube"**: the default.
  - **"from YouTube · art by YuHaul"**: in a section that shows a cover-art picture. This covers the parcel placeholder that stands where a thumbnail would be, and the Yu cover art that replaces it once that design ships. It keeps the disclosure that the picture is YuHaul's own visible without interaction (BR-048 AC5).
  - **"names from YouTube"**: where the section also shows YuHaul's own figures and a bare "from YouTube" could be read as crediting those figures to YouTube (BR-048 AC6). That is Insights · Channels and the channel detail. It is also used where only playlist names are shown (Settings → Keeper playlists, the delivery sheet's Deliver to, and Backtest's Proposed configuration), so the label is not read as "this feature comes from YouTube".
  - **Styling:** plain text in the section's secondary-text style, `ink-muted` (6.4:1 on paper, 6.7:1 on panel), at body size or one step smaller, never below 12 px, normal weight. "YouTube" is never coloured, bold, boxed, given a background or icon, or set in another typeface. It is never placed inside a stamp, postmark, badge or other YuHaul art.
- **The ⓘ button**, directly after the text:
  - A native `button`. The visible glyph ⓘ is `aria-hidden`. Its accessible name is **"About the sources"**.
  - It carries `aria-expanded`, and `aria-describedby` points to the popover text. The popover text is always in the document, so focusing the button reads the full explanation even before the popover opens.
  - The hit area is at least 24 × 24 CSS px, with the glyph about 14 px. It is spaced so that no other target is within 24 px of its centre (SC 2.5.8).
  - The focus ring is the §10.2 outline.
- **Popover text.** The first sentence lists the kinds of YouTube data the section shows, in this order: titles, channel names, durations, playlist names. It ends "come from YouTube." The same as before, examples:
  - "Titles and channel names come from YouTube."
  - "Titles, channel names and durations come from YouTube."
  - "Channel names come from YouTube."
  - "Playlist names come from YouTube."

  Then, only where it applies:
  - "Cover art is drawn by YuHaul." where a cover-art picture is shown.
  - "The figures are YuHaul's own." where YuHaul's own figures are shown.

  Plain sentences only, with no link or control inside, so focus never has to move into the popover.

**Behaviour** (trigger → observable response → resulting state):

| Trigger | Response | Resulting state |
|---|---|---|
| Pointer rests on ⓘ (about 150 ms) | The popover opens below the label, right edges aligned, 8 px gap | Open (hover) |
| Pointer moves from ⓘ onto the popover | Stays open, so it can be read and selected (SC 1.4.13 hoverable) | Open (hover) |
| Pointer leaves both ⓘ and the popover | Closes after about 300 ms | Closed |
| Keyboard focus reaches ⓘ | Opens. The screen reader reads the name, "collapsed" or "expanded", and the description (the popover text) | Open (focus) |
| Focus leaves ⓘ, not pinned | Closes | Closed |
| Click, tap, Enter or Space on ⓘ | Toggles: opens and stays open (pinned), or closes when already pinned. `aria-expanded` follows | Open (pinned) or Closed |
| Escape while open, in any mode | Closes without moving the pointer or focus. Focus stays on ⓘ if it was there (SC 1.4.13 dismissible) | Closed until the next trigger |
| Click or tap anywhere outside the button and the popover | Closes | Closed |
| Another label's ⓘ opens | This one closes. Only one popover is open at a time | Closed |
| The page re-renders (paging, filter, period change) | A label whose section still shows YouTube data stays; an open popover closes | Closed |

- **Placement of the popover:** below the button, flipping above it when there is no room below. It is at most 280 px wide and never wider than the viewport minus 16 px. It never covers its own button (SC 2.4.11).
- **Popover styling:** `panel` background, `ink` text at 13 px, a 1 px `ink-muted` border, 10 px radius and the §10.2 shelf shadow.
- **No animation.** It appears and disappears instantly, so reduced motion needs no alternative.
- **Not a live region.** Opening it announces nothing extra: the description is already read on focus, and the text follows the button in reading order.
- **When the label is shown:** only while the section shows at least one item of YouTube data. Loading, read-failed and empty states have no label. Examples: "Nothing delivered in haul {id}.", "No videos were picked up in this period." when no channel row is listed, and a picker in the Not loaded state.

##### Where the label sits, and reading order

- **Rule.** The label goes in the section's heading row. In the DOM it comes **immediately after the heading and before the data**, so it precedes the data in reading order (BR-048 AC1).
- **Where the page itself shows YouTube data first.** On some views the page `h1` or Yu's page bubble already contains YouTube data: the Journey ("Journey of {title}"), the video page (its `h1` is the title) and the channel detail ("Insights · Channel {name}"). There, one label sits in the **`h1` row** instead, and covers the whole page; the sections below get no further label. Putting text before the page heading would break heading navigation, so the heading itself is the one item of YouTube data read before the label. This is raised with the specifier in the design log.
- **Layout.** The heading row is a wrapping row: the heading takes the space it needs and the label is pushed to the right edge.
  - When the space left beside the heading is narrower than the label, the label moves to **its own line directly under the heading, right-aligned**. It stays in the same DOM position.
  - It never shortens the heading and is never cut off. At 320 px and 200 % text it wraps like any text (SC 1.4.10, 1.4.4).
- **Measured widths** (Chrome, default sans, 2026-12-11; the phone width available inside a panel is about 324 px at 360 px):

  | Text | Width |
  |---|---|
  | "Just delivered" (h2) | 116 px |
  | "Video outcomes" (h2) | 136 px |
  | "Keeper playlists" (h2) | 135 px |
  | "Insights · Channels" (h1) | 190 px |
  | "from YouTube" | 82 px |
  | "names from YouTube" | 125 px |
  | "from YouTube · art by YuHaul" | 171 px |

  The ⓘ adds 24 px, and the gaps about 12–16 px.

Per view, at 1280 px and at 360 px:

| View | Section and visible label | 1280 px | 360 px | Popover |
|---|---|---|---|---|
| Board (Depot Board §9.1) | **Just delivered**: "from YouTube · art by YuHaul" | Right end of the "Just delivered" row | Own line under the heading (about 327 px needed, 324 available). Costs one line, about 24 px | "Titles and channel names come from YouTube. Cover art is drawn by YuHaul." |
| Board, departures board and active-haul region | None: route names, counts and phases are YuHaul's | — | — | — |
| Haul detail (Run Detail, compact rows) | **Video outcomes**: "from YouTube" | Right end of the list heading row, before the persistent note | Same row (about 258 px) | "Titles, channel names and durations come from YouTube." |
| Haul detail, Incomplete channel scans, when it names channels | That block's heading: "from YouTube" | Right end of its heading row | Same row | "Channel names come from YouTube." |
| Journey (Decision Detail) | Page: "from YouTube · art by YuHaul", in the `h1` row, before the Yu stage | Right end of the `h1` row; the long `h1` wraps beside it | Own line under the `h1` | "Titles, channel names and durations come from YouTube. Cover art is drawn by YuHaul." |
| Videos, search results | **Videos whose titles contain "…"**: "from YouTube" | Right end of the results heading row, before "Showing …" | Own line under the heading (the heading quotes the search) | "Titles and channel names come from YouTube." |
| Video page (`/videos/:id`) | Page: "from YouTube", in the `h1` row | Right end of the `h1` row | Own line under the `h1` | The kinds the page shows, for example "Titles, channel names and durations come from YouTube." |
| Insights · Channels | Table or cards: "names from YouTube", in the `h1` row after "Insights · Channels", before the own-figures statement | Right end of the `h1` row | Own line under the `h1` (about 355 px needed) | "Channel names come from YouTube. The figures are YuHaul's own." |
| Channel detail | Page: "names from YouTube", in the `h1` row | Right end of the `h1` row | Own line under the `h1` | "Channel names and titles come from YouTube. The figures are YuHaul's own." (titles from Recent videos) |
| Errors (Errors tab) | **Video errors** and **Channel scan errors**: "from YouTube" on each heading that lists titles or channel names | Right end of each heading row | Same row | "Titles and channel names come from YouTube.", or "Channel names come from YouTube." |
| Deferred tab and Re-queue stranded videos | The list heading: "from YouTube" | Right end of the heading row | Same row | "Titles and channel names come from YouTube.", or "Titles come from YouTube." |
| Settings → Keeper playlists | **Keeper playlists** (h2): "names from YouTube", while at least one keeper is listed by name | Right end of the h2 row | Same row (about 300 px) | "Playlist names come from YouTube." |
| Delivery sheet, Deliver to; Backtest, Proposed configuration | The panel or card title: "names from YouTube", while any playlist name is shown (a loaded list or a saved target's name) | Right end of the title row | Same row | "Playlist names come from YouTube." |

Not credited, because nothing on them comes from YouTube: the departures board, route names, Yu's counts, Analytics (Insights · Trends), Insights · Quota, Configuration History, the Routes list and Settings → YouTube account ("Connected as {email}" is the Google account's address, not data from the YouTube API). The picker's existing line "Playlists from YouTube as of {when}." stays unchanged; it is the saved list's status, not the credit.

##### Watch on YouTube ↗

- **On every video item** listed with YouTube data: Just delivered (and the postcard stack once it ships), haul rows, the Journey header, Videos results and the video page, Errors and Deferred rows, Re-queue stranded videos, and the channel detail's Recent videos.
- **Visible text:** "Watch on YouTube" followed by "↗" (`aria-hidden`). It uses the ordinary link style (`orange-text`, underlined). It has no YouTube colour or logo.
- **Target:** `https://www.youtube.com/watch?v={video_id}`, with `target="_blank"` and `rel="noopener noreferrer"`. The video ID is always held, so the link is always present, including when the title is unavailable and for a video YouTube no longer returns (YouTube then shows its own page).
- **Accessible name:** **"Watch on YouTube: {title} (opens in a new tab)"**, or "Watch on YouTube: video {video_id} (opens in a new tab)" when no title is held. The name starts with the visible words, so a speech-input user can say "click Watch on YouTube" (SC 2.5.3 Label in Name).
  - *Changed from the owner's example*, "Watch {title} on YouTube (opens YouTube)": that example splits the visible words, which fails SC 2.5.3.
  - "Opens in a new tab" says what actually happens.
- **Placement:**
  - **List items** (Just delivered, haul rows, Videos results, Errors and Deferred rows, Recent videos): at the end of the item's muted meta line (channel · duration · route), after a "·". When it doesn't fit, it wraps to the next line. In the DOM it comes after the title link and the meta text, and before the outcome chip, reason, disclosure or row buttons.
  - **Journey header and the video page:** after the header's meta line.
- **Haul rows keep the whole-row click.** The title is the row's stretched link to the Journey (“Run Detail — Simplified Video Outcomes List”). Watch on YouTube sits above the stretched area, so clicking or tapping it opens YouTube, never the Journey. A click anywhere else on the row still opens the Journey.
- **Size:** at least 24 px high, and at least 8 px from the next link or button (SC 2.5.8).
- **Titles never link to YouTube.** The title opens the Journey everywhere, as before. Channel names are not linked to YouTube (BR-048 AC4 makes that optional; not chosen).

##### Keyboard order (SC 2.4.3)

The label's text is not focusable; only its ⓘ is. Each view's order:

- **Board:** … board rows → **ⓘ (Just delivered)** → video 1 title → video 1 Watch on YouTube → video 2 title → … → Haul Now.
- **Haul detail:** filter chips → **ⓘ (Video outcomes)** → row 1 title → row 1 Watch on YouTube → row 1 "Show all … route exclusions" (when present) → row 2 … → paging.
- **Journey:** skip link and navigation → **ⓘ (page)** → Yu's controls (reply buttons, Pause animation) → header Watch on YouTube → the road.
- **Videos:** search box → Search → **ⓘ (results)** → result 1 title → result 1 Watch on YouTube → … → paging.
- **Insights · Channels:** **ⓘ (page)** → Yu's controls → tabs → period buttons → sort headers → channel links. **Channel detail:** **ⓘ (page)** → Yu's controls → Back to channels → … → Recent video titles, each followed by its Watch on YouTube.
- **Errors and Deferred:** tabs → **ⓘ** of the first list → row title → Watch on YouTube → the row's existing buttons (Retry, Remove, Dismiss) → … → the next list's **ⓘ**.
- **Settings → Keeper playlists, Deliver to, Proposed configuration:** **ⓘ** → the section's existing controls.

##### Phone fold (US-101)

US-101 requires that at 360 × 740 the Board shows the mood label, every board and queue row, and the first Just delivered video above the bottom bar.

- **Cost on the Board:** the label usually takes its own line under "Just delivered", about 24 px. Watch on YouTube adds one line per item, but only below the first title, so the first title is unaffected.
- **Not yet measured on the real Board** (no implementation exists). The check is part of “Checks for the implemented experience” below.
- **If the fold fails**, make up the 24 px in this order:
  1. Drop the visible "Departures · " prefix of the board header below 480 px (the existing Depot Board §9.1 rule).
  2. Reduce the gap between the board and the Just delivered heading.

  Never hide or shorten the label to keep the fold. Its words are required.
- **Haul page and Insights:** the label costs nothing extra on the haul page, Errors, Deferred and Keeper playlists at 360 px (same row). On the Journey, video page, Insights pages and Videos results it costs one short line.

##### Accessibility (WCAG 2.2 AA)

- **Visible credit:** the label's text is real text, visible without interaction, and precedes the data in reading order (1.3.2). The cover-art part, "art by YuHaul", is visible wherever a cover-art picture is shown. The picture itself stays `aria-hidden` (1.1.1).
- **Content on hover or focus (1.4.13):** the popover can be dismissed with Escape without moving the pointer or focus, stays open while the pointer is over it, and stays until dismissed, blurred or left.
- **Name, role, value (4.1.2):** ⓘ is a button named "About the sources" with `aria-expanded`. Its description is the popover text. Each Watch link's name contains its visible label at the start (2.5.3).
- **No change of context (3.2.1, 3.2.2):** focus and hover open only the popover. A new tab opens only on activating Watch on YouTube, and its name says so.
- **Targets (2.5.8):** ⓘ and each Watch link are at least 24 × 24 CSS px, or meet the 24 px spacing rule.
- **Contrast (1.4.3, 1.4.11):** label and ⓘ in `ink-muted`, at least 6.4:1 on paper in light, and 10.4:1 / 9.5:1 in dark (`#d8bf98` on `#17130e` / `#221c15`). The popover is `ink` on `panel`. The focus ring is the §10.2 outline.
- **Not colour alone (1.4.1):** the source is stated in words. The ⓘ glyph is a hint, never the only signal.
- **Reflow (1.4.10):** the label wraps to its own line, and the popover is at most the viewport width minus 16 px, at 320 px.

##### Checks for the implemented experience

1. **Every listed view shows its label, with the right wording.** For each view in the table above, with YouTube data present: the label's visible text matches; the popover opens on hover, focus, click and tap; and the popover text matches the data shown. With no YouTube data (loading, empty, failed), the label is absent.
2. **Escape and outside clicks.** With the popover pinned open, Escape closes it and focus stays on ⓘ. A tap outside closes it. Opening a second label closes the first.
3. **Screen reader.** Focusing ⓘ on the haul page reads "About the sources, button, collapsed, Titles, channel names and durations come from YouTube." (wording varies by screen reader). The Watch link on a row whose title is unavailable reads "Watch on YouTube: video {id} (opens in a new tab)".
4. **Whole-row click and the Watch link.** On a haul row, clicking Watch on YouTube opens `https://www.youtube.com/watch?v={id}` in a new tab with `rel="noopener noreferrer"`. Clicking the row elsewhere opens the Journey.
5. **No logo, no styled "YouTube".** A greyscale screenshot of every listed view shows no YouTube logo, play-button mark or red. The computed style of "YouTube" in each label matches the surrounding muted text.
6. **Insights wording.** On Insights · Channels and the channel detail the label reads "names from YouTube", and the own-figures statement still reads first after the label.
7. **US-101 fold.** At 360 × 740, with the Board in a typical state (three routes, all queue rows, three or more delivered videos), the first Just delivered title is fully visible above the bottom bar. If it isn't, apply the fallback order above and measure again. Record the measurement.
8. **Keyboard order** on each view matches the list above.

##### Design decisions and the alternatives that lost

- **A full sentence "Titles and channel names from YouTube" next to the data**, with a separate line "Cover art drawn by YuHaul. It is not from the video." under the postcard stack and the Journey header. This was the owner's first choice of 2026-12-11 and was superseded the same day by the short label. The short label keeps the views calmer and puts the full explanation one tap away, while the words "from YouTube" and "art by YuHaul" stay visible without interaction.
- **Text plus the official logo (option B).** Rejected by the owner. It costs about 125–150 px on every view that shows YouTube titles, and it would be larger than the section headings, against the guideline that it must not be the most prominent element.
- **Titles open YouTube, with a separate "Journey ›" link (link option I).** Rejected by the owner. It would break the accepted whole-row click to the Journey and add a link per row.
- **A tooltip that shows only on hover.** Rejected: it doesn't work on touch, keyboard or switch access, and a tooltip can't hold the pinned, tap-to-open behaviour needed on phones. The popover follows the disclosure pattern instead (a button with `aria-expanded`), and its text is also the button's description.
- **One credit per page in the footer or About page.** Not allowed: BR-048 AC1 requires the credit on each view, next to the data.

#### States and Interactions

**Route row states:**
- default: name, description snippet, enabled toggle, drag handle
- hover: subtle background shift, action buttons (edit, delete) become visible
- dragging: reduced opacity, drop indicator line appears between rows
- disabled: muted text, toggle shows "off" position, route is skipped during evaluation

**Route row interaction — click:**
- System: navigates to Route Editor for this route
- Focus: moves to route name field in editor

**Route row interaction — drag handle:**
- System: initiates drag reordering, shows drop indicator
- On drop: updates evaluation order, saves automatically
- On Escape: cancels drag, returns to original position

**Route row interaction — Move Up/Down buttons:**
- System: moves route one position up or down in evaluation order, saves automatically
- Keyboard: accessible via Tab, activated with Enter/Space
- Required alternative to drag per WCAG 2.2 SC 2.5.7

**Run row states:**
- default: timestamp, type badge, duration, outcome summary, quota cost
- hover: background shift, clickable
- expanded (in detail view): shows video outcome list inline

**Video outcome row states:**
- default: title, channel, outcome badge (color + icon + text)
- hover: background shift, clickable to decision detail
- completed (accepted): green badge with check icon
- evaluated (rejected): red badge with X icon
- deferred: yellow badge with clock icon
- acted (failed): red badge with alert icon
- not-yet-evaluated: gray badge with dash icon (only for videos where execution did not reach routing)
- discovered/evaluating: blue badge with spinner icon (transient states)
- unavailable on YouTube: neutral slate badge with a circle-with-slash icon and the text “Unavailable on YouTube”; distinct from the gray dash of not-yet-evaluated by icon and text

**Video outcome row interaction — click:**
- System: navigates to Decision Detail view
- Focus: moves to processing outcome badge in decision detail

**Condition row states:**
- default: field selector, operator selector, value input, remove button
- active (being edited): highlighted border, focus on current field
- error: red border on invalid field, error message below

**Condition row interaction — remove button click:**
- System: removes condition from list, re-renders remaining conditions
- No confirmation needed (undo available via "Discard changes" on the route editor)

**Exclusion list entry states:**
- default: entry text with remove (×) button
- hover: subtle background shift, remove button becomes more prominent
- error: red border if entry is invalid (e.g., empty string, malformed duration)

**Exclusion list interaction — add entry:**
- System: input field with "Add" button; on submit, entry validated and added to list
- Validation: channel name non-empty, title non-empty, word/phrase non-empty, duration values numeric and min ≤ max
- On validation error: inline error message below input, entry not added

**Exclusion list interaction — remove entry click:**
- System: removes entry from list, re-renders remaining entries
- No confirmation needed (undo available via "Discard changes" on the route editor)

**Duration limit interaction:**
- System: two optional number inputs (min seconds, max seconds)
- Validation: values must be numeric ≥ 0; if both set, min ≤ max
- Empty fields mean no limit on that side; both empty means no duration exclusion

**Save button states:**
- default: enabled, primary style
- loading: spinner, disabled, label changes to "Saving..."
- success: checkmark icon, label "Saved", transitions back to default after 2s
- error: re-enables, error toast appears

**Error queue item interaction — retry click:**
- System: transitions item to "Retrying" state (spinner replaces retry button)
- On success: item dismissed from active queue, toast "Video reprocessed successfully"
- On failure: item stays, error message updated, retry button re-enables

**Error queue item interaction — remove click:**
- System: shows confirmation dialog "Dismiss this item from the error queue? The historical record will be preserved."
  - On confirm: item dismissed from active queue, toast "Item dismissed from error queue"
  - On cancel: dialog closes, item unchanged

**Deferred item interaction — manual retry:**
- System: checks if quota is available
  - If quota available: initiates retry, transitions to "Retrying" state
  - If quota unavailable: shows toast "Quota still exhausted — item will be eligible for the next scheduled or manual run"

**Deferred item interaction — dismiss (button label “Dismiss”, renamed from “Discard” on 2026-11-10 so it is not confused with “Discard run {id}”; its accessible name is “Dismiss deferred item: {video title}”, falling back to the video ID):**
- System (for a handed-over row or while its retry is pending; an ordinary row is dismissed at once, 2026-11-20): shows confirmation dialog "Dismiss this deferred item? It will not be retried, but the historical record will be preserved."
  - On confirm: item dismissed from active queue, toast "Deferred item dismissed"
  - On cancel: dialog closes, item unchanged

**Advisory interactions (take action, dismiss, ignore):** retired 2026-12-11 with the Advisory System; no advisory action is offered anywhere ([BR-044](/docs/requirements/requirements/br-044-truthful-channel-figures-and-advice.md) AC6).

**Manual run trigger interaction:**
- System: "Run" button in header always visible
- On click: dropdown with "Run Now" and "Dry Run" options
- "Run Now" on click: confirmation dialog "Start a processing run now?" with the added sentence “If an earlier Run Now run stopped at its time limit, this continues the oldest such run instead of starting a new one.”; on confirm, acknowledge the pending request, then navigate the acknowledged run ID to Run Detail. Start, resume and refusal feedback follow “Run Now — Resume After a Time Limit”, not a toast. Follow “Run Now — Recorded Progress and Closure”: saved reads supply phase/status and terminal confirmation; SSE is optional faster feedback, not completion authority.
- "Dry Run" on click: confirmation dialog (see SC-003), on confirm: starts dry-run, subscribes to SSE stream, shows live progress, navigates to dry-run results

**Route delete button states:**
- default: destructive style (red text/border), enabled
- hover: darker red background
- disabled: gray, cursor not-allowed (during delete API call)

**Route delete confirmation dialog:**
- Modal opens with focus on "Cancel" button
- "Delete" button is destructive-styled (red)
- Escape key closes dialog, returns focus to Delete button
- Clicking outside dialog closes it (same as Cancel)

**Route list after delete:**
- Deleted route removed from list
- Remaining routes maintain relative order
- Focus moves to the route row that was below the deleted route (or the last row if deleted route was last)
- Toast confirms deletion

**Condition validation error states:**
- Condition row: red border on invalid field
- Error message below the row in caption style (red, 12px)
- First error field receives focus on save attempt

**Action validation error states:**
- Action row: red border on invalid parameter
- Error message below the row in caption style (red, 12px)
- Playlist selector: red border if no playlist selected when save attempted

**Empty states** (each appears only after a successful fetch; a failed fetch shows its fetch-error state instead, see “List Fetch Errors — Loading, Failure and Retry”):
- Route list empty: "No routes yet. Create your first route to start routing videos." + "New Route" button
- Run list empty: "No runs yet. Start a processing run to see results here." + "Run Now" button
- Run list filtered empty: "No runs match the current filters." (shown only when filters are active and the fetch succeeded)
- Error queue (video errors) empty: "No video errors in the queue." with no icon and no health claim (2026-11-20: the Errors tab also lists channel scan errors; see “Errors page empty states” under the channel scan history section)
- Deferred queue empty: "No deferred work. All pending items have been processed." + checkmark icon
- Analytics empty: "Not enough data yet. Analytics will appear after a few processing runs."
- Channel figures empty: "No channel figures yet. They appear once a production haul has picked up videos." (2026-12-11; replaces the retired "Channel advisories empty" copy, whose "performing within expected ranges" was a judgement BR-044 AC5 forbids)
- Keeper playlists empty: "No keeper playlists yet."
- Configuration history empty: "No configuration changes yet. History will appear as you create and modify routes."

#### Transitions

**Route list → Route Editor:** Content slides in from right (push navigation). Duration: 200ms. Reduced-motion: instant swap, no animation.

**Run list → Run Detail:** Content slides in from right. Duration: 200ms. Reduced-motion: instant swap.

**Run Detail → Decision Detail:** Content slides in from right (deeper navigation). Duration: 200ms. Reduced-motion: instant swap.

**Save button loading → success:** Spinner replaced by checkmark with scale-up. Duration: 200ms. Reduced-motion: instant replacement.

**Error queue item removal:** Item fades out and collapses height. Duration: 300ms. Reduced-motion: instant removal.

**Toast notification appearance:** Slides up from bottom-right, fades in. Duration: 200ms. Reduced-motion: instant appearance.

**Toast notification dismissal:** Fades out and slides down. Duration: 150ms. Reduced-motion: instant disappearance.

#### Focus Behavior

**Route list view load:** Focus moves to first route row in the list (or "New Route" button if list is empty).

**Route Editor load:** Focus moves to route name field.

**Run list view load:** Focus moves to first run row in the list.

**List fetch failure:** On entering a fetch-error state, focus moves to that view's Retry button. After a successful retry, focus follows the view-load rule above (see “List Fetch Errors — Loading, Failure and Retry”).

**Run Detail view load:** Focus moves to run summary region heading.

**Decision Detail view load:** Focus moves to processing outcome badge.

**SPA route change:** Focus moves to the new view's heading (h1) or primary content region. Screen reader announces page change via aria-live region.

**Modal/dialog open:** Focus moves to first focusable element inside modal (typically close button or primary action).

**Modal/dialog close:** Focus returns to the element that triggered the modal.

**Focus when an Errors row is removed (2026-11-19).** When an action removes the row that held focus, focus must not fall to the page body (SC 2.4.3). In Errors this covers a confirmed `Dismiss` (the `original_decision_unavailable` entry, which has a dialog) the ordinary `Remove` button (which has none) and a successful `Retry` that takes the entry out of the list. After any of them, focus moves to the next row in the list, the one that took the dismissed row's place, and the Errors & Deferred page heading (H1) when no next row exists. That includes the case where the dismissed row was the last one and earlier rows remain: there is no next row, so focus goes to the heading. Focus is moved only after the row is gone, once. The dialog's Cancel, Escape and close behavior is unchanged: when nothing is removed, focus returns to the button that opened it. This matches the Deferred tab's rule after a dismissal (the row that took the place, else the list heading). For `Retry`, the toast `Error queued for retry` still announces the result; moving focus does not replace it. A refused Retry (409) keeps its own rule: focus goes to the closed row's `View video` link (the list heading when it has none). *Implementation status:* Dismiss and Remove are implemented (commit 7d903b1); the Retry case is not yet implemented and is planned with the Errors reason-presentation work. Check with the keyboard, for Dismiss, Remove and Retry: remove the first, a middle and the last of several entries, and the only entry, and confirm where focus lands each time.

**Modal/dialog surface (2026-11-19, from the gate b39-gate-iii browser review).** Every confirmation dialog uses one look. The page behind is dimmed by a black backdrop at 50% opacity, in every theme; it must read clearly as “behind”. A 10% backdrop, as in build 8e947db, is too faint to mark the page as unavailable and is not acceptable. The dialog itself is a solid surface with no transparency, so its text keeps its own contrast (4.5:1 or better) whatever is behind it, with a visible 1 CSS px edge. It is at most 36 rem (576 CSS px) wide and centered in the viewport. At 320 CSS px it takes the viewport width less a 16 CSS px margin on each side and scrolls inside itself, with its buttons still reachable. Cancel, Escape and a click on the backdrop behave as the dialog's own design says; this paragraph changes none of them. Check by measuring the computed backdrop color and the dialog width at 1280 and 320 CSS px.

#### Layout Constraint

**Sidebar navigation:** Must be the first landmark on desktop. On mobile, it collapses to a bottom navigation bar with 5 items (Overview, Routes, Runs, Analytics, Errors) plus a "More" overflow for Videos, Settings and History. On desktop the sidebar lists Videos directly after Runs (see “Videos — Find a Video by Title or ID”).

**Main content area:** Must be scrollable independently of sidebar on desktop. On mobile, full-width.

**Route editor:** Conditions and actions are vertically stacked in a single-column layout at all viewport widths. This eliminates the contradiction between vertical stacking (narrow viewports) and two-column (desktop) — a single layout works everywhere.

**Video outcome list in Run Detail:** On mobile, each video row converts to a card layout with stacked fields (title, channel, outcome badge, route match summary). On desktop, full table columns are visible.

**Decision evidence trail:** Must be vertically sequential (top to bottom = evaluation order). Never side-by-side — this is a sequential evaluation process.

**Charts in Analytics:** Must have minimum width of 300px to remain readable. On viewports narrower than 300px, charts stack vertically and allow horizontal scroll.

**Form labels:** Must appear above inputs (not beside) to support text reflow at narrow viewports.

**Primary action buttons (Save, Run, etc.):** Must be the last focusable element in their region (keyboard users reach them after configuring everything above).

#### Responsive Behavior

**Viewport ≥ 1024px (desktop):**
- Sidebar navigation: persistent, collapsible, 240px wide
- Content area: fills remaining width
- Tables: full column visibility
- Charts: full width, side-by-side when appropriate
- Route editor: single-column layout (vertically stacked conditions and actions)

**Viewport 768px–1023px (tablet):**
- Sidebar navigation: persistent, collapsible, 200px wide
- Content area: fills remaining width
- Tables: may reduce to essential columns
- Charts: full width, stacked vertically
- Route editor: single-column layout

**Viewport < 768px (mobile):**
- Sidebar navigation: collapses to bottom navigation bar (5 primary items + "More" overflow, which holds Videos, Settings and History)
- Content area: full width, single column
- Tables: convert to card layout (each row becomes a card with stacked fields)
- Charts: full width, stacked vertically, allow horizontal scroll if minimum width not met
- Route editor: single-column, full width
- Action buttons: move to bottom of screen (sticky footer) for thumb reach

**Viewport < 320px (very small mobile):**
- Warning banner: "Screen is very small. Some features may be limited. Consider using landscape orientation."
- All above mobile behaviors apply
- Charts: hide axis labels, show data points only (tap to see values)

### Accessibility Requirements

**Component/interaction: All navigation items**
- Standard: WCAG 2.2 SC 2.4.1 Bypass Blocks (A), SC 4.1.2 Name, Role, Value (A)
- Requirement: Each navigation item must have an accessible name matching its visible label. The sidebar must be a `<nav>` landmark with `aria-label="Main navigation"`. A skip link ("Skip to main content") must be the first focusable element on the page.
- Verification: Automated: axe-core confirms landmark and label presence. Manual: screen reader announces navigation landmark and each item by name.

**Component/interaction: Route enable/disable toggle**
- Standard: WCAG 2.2 SC 4.1.2 Name, Role, Value (A), SC 1.4.1 Use of Color (A)
- Requirement: Toggle must use a semantic `<button>` or `<input type="checkbox">` with `aria-checked` state. Toggle state must be communicated by text ("Enabled"/"Disabled") AND icon (checkmark/X) AND color (green/red), not color alone. Accessible name: "Enable route [route name] ([short-uuid])" or "Disable route [route name] ([short-uuid])" depending on current state. Example: "Enable route Music Discovery (a3f5b2c1)".
- Verification: Automated: axe-core confirms aria-checked or role="switch". Manual: screen reader announces "Enable route Music Discovery (a3f5b2c1), switch, on/off".

**Component/interaction: Video outcome badges**
- Standard: WCAG 2.2 SC 1.4.1 Use of Color (A), SC 1.1.1 Non-text Content (A)
- Requirement: Each outcome badge must use: (1) color (green/red/yellow/gray/blue), (2) icon (check/X/clock/alert/dash/spinner/circle-slash), AND (3) text label ("Accepted"/"Rejected"/"Deferred"/"Failed"/"Not evaluated"/"In progress"/"Unavailable on YouTube"). Never rely on color alone. Each badge must have an accessible name combining the outcome text.
- Verification: Manual: disable color (CSS filter or grayscale) and confirm outcomes remain distinguishable by icon and text.

**Component/interaction: Drag-to-reorder routes**
- Standard: WCAG 2.2 SC 2.5.7 Dragging Movements (AA)
- Requirement: Every drag interaction must have a single-pointer alternative. Provide explicit "Move up" and "Move down" buttons alongside the drag handle. The buttons must be keyboard-accessible and have accessible names "Move [route name] ([short-uuid]) up" and "Move [route name] ([short-uuid]) down." Example: "Move Music Discovery (a3f5b2c1) up".
- Verification: Manual: test with keyboard only — confirm route reordering works without drag.

**Component/interaction: Route row name and short UUID**
- Standard: WCAG 2.2 SC 1.3.1 Info and Relationships (A), SC 4.1.2 Name, Role, Value (A)
- Requirement: When a screen reader encounters a route row, it announces: "Route [route name] ([short-uuid]), [conditions summary], [enabled/disabled], [final badge if present], [match count]". Example: "Route Music Discovery (a3f5b2c1), title contains 'lo-fi' | duration ≥ 2min, enabled, 23 matches". The short UUID suffix is announced as individual characters (e.g., "a three f five b two c one") to ensure clarity. Route row click navigates to the Route Editor at `/routes/:id`, where `:id` is the full UUID, not the short UUID suffix.
- Verification: Manual: with a screen reader, move through a Route list that holds two routes with the same name and confirm each row is announced with its own short UUID, character by character.

**Component/interaction: Charts in Analytics**
- Standard: WCAG 2.2 SC 1.1.1 Non-text Content (A)
- Requirement: Every chart must have a text alternative that conveys the same data. Options: (1) an accessible data table adjacent to or behind the chart (toggle view), or (2) a `aria-describedby` element summarizing key trends. Chart data points must be accessible via keyboard (tab through data points with tooltip showing value).
- Verification: Manual: activate screen reader, navigate to chart area, confirm data is readable.

**Component/interaction: Route delete confirmation dialog**
- Standard: WCAG 2.2 SC 2.4.3 Focus Order (A), ARIA APG Dialog (Modal) pattern
- Requirement: On open, focus moves to "Cancel" button (safe default). Focus is trapped within dialog. Escape closes dialog and returns focus to Delete button. Dialog must have `role="alertdialog"` (confirmation) and `aria-modal="true"`. Destructive action ("Delete") must be clearly labeled and visually distinct from cancel.
- Verification: Manual: open dialog with keyboard, tab through buttons, confirm focus trap, close with Escape, confirm focus returns to Delete button.

**Component/interaction: Condition row field/operator selectors**
- Standard: WCAG 2.2 SC 4.1.2 Name, Role, Value (A), SC 3.3.2 Labels or Instructions (A)
- Requirement: Each selector must be a `<select>` or custom dropdown with `aria-label` (e.g., "Condition field", "Condition operator"). Value input must have an associated `<label>` or `aria-label`. Error messages must be linked via `aria-describedby`.
- Verification: Automated: axe-core confirms label association. Manual: screen reader announces each selector and input by name.

**Component/interaction: Playlist selector**
- Standard: WCAG 2.2 SC 4.1.2 Name, Role, Value (A), SC 3.3.2 Labels or Instructions (A)
- Requirement: Playlist selector must have `aria-label="Select target playlist"`. *Amended 2026-12-10:* the state announcements are those of “Playlist Pickers — Saved List and Explicit Refresh” (§Focus, keyboard, announcements and phone): the load or refresh start and its outcome are announced once in a polite status region; a failed read of the saved list uses `role="alert"`; the busy load/refresh button keeps focus with `aria-disabled="true"`; the button is described by the list line, and the picker by its "not in the list" text when shown. Additional standards: SC 4.1.3 Status Messages (AA), SC 1.4.1 Use of Color (A), SC 2.5.8 Target Size (AA).
- Verification: Manual: with a screen reader, load and refresh the list; confirm one announcement for the start and one for each outcome, and that focus stays on the button. Make the saved-list read fail; confirm the alert is announced.

**Component/interaction: Route name input**
- Standard: WCAG 2.2 SC 3.3.1 Error Identification (A), SC 3.3.2 Labels or Instructions (A)
- Requirement: Name input must have visible label "Route name". Required state must be indicated (aria-required="true"). Validation errors must appear below input, linked via `aria-describedby`, and announced via `aria-live="polite"`. Character count must be visible: "X/100 characters".
- Verification: Manual: leave name empty, trigger save, confirm error message is announced and linked to input.

**Component/interaction: AND/OR toggle**
- Standard: WCAG 2.2 SC 4.1.2 Name, Role, Value (A)
- Requirement: Toggle must use `role="switch"` with `aria-checked` state. Accessible name: "Match all conditions" or "Match any conditions" depending on state. Toggle must be keyboard-accessible (Tab + Enter/Space).
- Verification: Manual: screen reader announces toggle state. Keyboard-only toggle works.

**Component/interaction: Modal dialogs (confirm, error detail, etc.)**
- Standard: ARIA APG Dialog (Modal) pattern
- Requirement: On modal open, focus moves to the modal's close button or primary action. Focus is trapped within the modal (Tab and Shift+Tab cycle). Escape key closes the modal. On close, focus returns to the trigger element. Modal must have `role="dialog"` and `aria-modal="true"`.
- Verification: Manual: open modal with keyboard, tab through all elements, confirm focus trap, close with Escape, confirm focus returns to trigger.

**Component/interaction: Date range picker**
- Standard: WCAG 2.2 SC 3.3.2 Labels or Instructions (A), SC 2.5.8 Target Size Minimum (AA)
- Requirement: Date inputs must have visible labels ("From date", "To date"). Touch targets must be minimum 44×44px. Date format must be stated: "Format: YYYY-MM-DD". Keyboard: Tab between date fields, Enter to confirm range.
- Verification: Measure touch targets in browser DevTools. Confirm labels are visible and associated.

**Component/interaction: Toast notifications**
- Standard: WCAG 2.2 SC 4.1.3 Status Messages (AA)
- Requirement: Toasts must use `role="status"` and `aria-live="polite"` for non-urgent messages (success toasts) and `role="alert"` and `aria-live="assertive"` for error toasts. Toasts must auto-dismiss after 5 seconds minimum (allow user to extend). Toast must have a visible close button.
- Verification: Automated: axe-core confirms role and aria-live. Manual: screen reader announces toast content without focus moving to it.

**Component/interaction: Recorded run progress indicator**
- Standard: WCAG 2.2 SC 4.1.3 Status Messages (AA)
- Requirement: Follow “Run Now — Recorded Progress and Closure”. Use `role="status"` and `aria-live="polite"` for concise state-transition announcements, not every poll/count/timestamp. Explicit phase and status text remains available without animation. Connection loss/recovery is announced once without moving focus; lost SSE alone is not run failure. No fabricated completion fraction.
- Verification: With a screen reader, start a delayed discovery run, lose SSE and then saved-status reads, and restore connectivity. Confirm phase, unknown counts, stale state, recovery, and saved terminal status are understandable without repeated announcements or stolen focus.

**Component/interaction: Focus indicators**
- Standard: WCAG 2.2 SC 2.4.7 Focus Visible (AA), SC 2.4.11 Focus Not Obscured (AA)
- Requirement: Every focusable element must have a visible focus indicator with minimum 3:1 contrast ratio against adjacent colors. Focus ring must be a 2px outline (not just color change). Sticky headers must not obscure focused elements when tabbing down the page.
- Verification: Manual: Tab through entire interface with keyboard, confirm focus indicator is visible on every element.

**Component/interaction: Table data (route list, run list, channel list)**
- Standard: WCAG 2.2 SC 1.3.1 Info and Relationships (A)
- Requirement: Tables must use semantic `<table>` elements with `<th>` for column headers. Sortable columns must indicate sort state (ascending/descending) via `aria-sort`. Row hover/selection must not be the only way to access row actions — action buttons must be visible or keyboard-reachable.
- Verification: Automated: axe-core confirms table structure. Manual: screen reader reads column headers and row data.

**Component/interaction: Channel figures (Insights · Channels and channel detail)** *(2026-12-11; replaces the retired advisory-actions entry)*
- Standard: WCAG 2.2 SC 1.3.1 Info and Relationships (A), SC 1.4.1 Use of Color (A), SC 4.1.3 Status Messages (AA)
- Requirement: *not measured*, *no data*, every count, every rate and the trend direction are text; no colour, badge or bar carries meaning or judgement; the trend cell has a full visually hidden sentence; the period and trend controls are labelled button groups with `aria-pressed`; a period or trend change is announced once, politely. Details in “Channel Figures — Insights · Channels and Channel Detail” → Accessibility.
- Verification: Manual: screen reader on a row with unmeasured kept figures and a falling trend; greyscale screenshot; period change announced once with focus kept on the button.

**Component/interaction: Keeper and delivery playlist pickers** *(2026-12-11)*
- Standard: WCAG 2.2 SC 1.3.1 (A), SC 3.3.1 Error Identification (A), SC 4.1.3 (AA)
- Requirement: playlists that can't be chosen are disabled options inside an `optgroup` whose label says why; a refusal names the playlist and the route in an alert. Details in “Keeper Playlists — Settings, Delivery Sheet and Quota”.
- Verification: Manual: screen reader reads the group label and "unavailable" on a route's delivery playlist in Add a keeper playlist; a forced refusal is announced once.

**Component/interaction: Agreement screen and the terms and privacy documents** *(2026-12-11)*
- Standard: WCAG 2.2 SC 2.4.3 Focus Order (A), SC 3.3.2 Labels or Instructions (A), SC 2.5.8 Target Size (AA)
- Requirement: one `h1` with focus on arrival; the consent sentence directly before the single Agree and continue button; no time limit or pre-checked control; the documents reachable from every page's footer and, on phones, the More sheet. Details in “Terms of Use, Privacy Policy and Agreement”.
- Verification: Manual: keyboard-only first use from a deep link to agreement and back to that page with focus on its `h1`; footer links on every page at 320 px.

### Visual Semantics

**Color meaning (semantic tokens, not hex values):**

| Token | Purpose | Usage |
|-------|---------|-------|
| `color.status.accepted` | Positive outcome | Green-tinted: completed (accepted) video badges, positive trend arrows, success states |
| `color.status.rejected` | Negative outcome | Red-tinted: evaluated (rejected) video badges, error states, destructive actions |
| `color.status.deferred` | Pending/waiting | Yellow/amber-tinted: deferred video badges, quota warnings, pending states |
| `color.status.failed` | System failure | Red-tinted (distinct from rejected via icon/label): acted (failed) video badges, error queue items |
| `color.status.not-evaluated` | Not processed | Gray-tinted: not-yet-evaluated video badges (videos where execution did not reach routing) |
| `color.status.in-progress` | Processing active | Blue-tinted: discovered/evaluating video badges (transient states during active processing) |
| `color.surface.primary` | Main background | Light or dark surface depending on system preference |
| `color.surface.elevated` | Cards, panels, modals | Slightly lighter/darker than primary to create depth hierarchy |
| `color.text.primary` | Headings, primary content | High contrast against surface |
| `color.text.secondary` | Metadata, labels, timestamps | Reduced contrast (4.5:1 minimum), muted |
| `color.interactive.primary` | Primary actions | Saturated color for primary buttons (Save, Run Now) |
| `color.interactive.destructive` | Destructive actions | Red-tinted for delete, remove, disconnect |
| `color.border.default` | Structural borders | Low contrast, 1px, used for table borders, input borders |
| `color.border.focus` | Focus indicators | High contrast (3:1 minimum), visible on keyboard focus |

**Typography hierarchy:**

| Level | Use | Weight | Size |
|-------|-----|--------|------|
| Display | Page titles (route name, channel name) | Bold | 24–28px |
| Heading | Section headings (Conditions, Actions, Evidence) | Semibold | 18–20px |
| Subheading | Group labels, card titles | Medium | 14–16px |
| Body | Primary content, descriptions, form labels | Regular | 14–16px |
| Caption | Metadata, timestamps, helper text | Regular | 12–13px |
| Monospace | Code, file paths, error messages, data values | Regular | 13–14px |

**Iconography:**
- Use universal icons: checkmark (accepted/success), X (rejected/error), clock (deferred/pending), alert triangle (warning), magnifying glass (search — if retained as enhancement), plus (create), trash (delete), chevron (navigation), drag handle (reorder), play (run), stop (stop run), dash (not evaluated), spinner (in-progress/transient)
- Every icon-only button must have an `aria-label`
- Icons must have minimum 16×16px touch target; interactive icons minimum 24×24px

**Spacing rhythm:**
- 4px base unit
- Tight spacing (4–8px): within table rows, between form label and input
- Medium spacing (12–16px): between related content groups, card padding
- Large spacing (24–32px): between sections, view margins
- Extra large spacing (48px): between major page regions

**Data density approach:**
- Tables use tight vertical rhythm (8px row padding) for scanability
- Cards use medium spacing (16px padding) for readability
- Charts use large spacing (24px margins) for visual breathing room
- Mobile converts tables to cards with stacked fields — maintains density while adapting to narrow viewport

### Design Decisions

**DD-1: Task-based navigation over entity-based navigation**
- Decision: Navigation is organized around user tasks (Overview, Routes, Runs, Analytics, Errors, Settings) rather than system entities (Videos, Channels, Playlists, Conditions, Actions). *Amended 2026-11-11:* a “Videos” item is added for one task, finding a known video by title or ID ([BR-038](/docs/requirements/requirements/br-038-video-search-by-title-or-id.md)). It is a search page, not a browsable entity list: with no search text it shows no videos. The other entities stay unlisted.
- Rationale: Users approach YuHaul with goals ("check if system is working", "tune a route", "investigate a rejection"), not with entity queries ("show me all conditions"). Task-based grouping matches mental model and reduces navigation steps for common workflows.
- Alternatives considered: Entity-based navigation (Videos, Channels, Routes, Statistics) — rejected because it fragments related information (a run's video outcomes span entities) and doesn't match user task patterns.
- Trade-off accepted: Some information appears in multiple contexts (a video appears in run detail AND channel analysis). This is intentional polyhierarchy, not duplication.

**DD-2: Sidebar navigation on desktop, bottom bar on mobile**
- Decision: Desktop uses persistent sidebar (240px, collapsible). Mobile uses bottom navigation bar with 5 primary items + overflow.
- Rationale: Sidebar provides persistent wayfinding and is standard for dashboard apps. Bottom bar is thumb-accessible on mobile and matches iOS/Android platform conventions.
- Alternatives considered: Top navigation bar — rejected because it competes with search and manual run trigger in the header. Hamburger menu on desktop — rejected because it hides navigation and reduces discoverability for a tool used frequently.
- Trade-off accepted: Bottom bar limits visible navigation to 5 items. Settings is in overflow. Acceptable because Settings is accessed infrequently.

**DD-3: Theme follows system preference, no manual toggle in v1**
- Decision: The interface uses `prefers-color-scheme` CSS media query to follow the user's operating system theme. No manual dark/light toggle in v1.
- Rationale: A single-user personal tool inherits the user's system preference automatically. Adding a toggle requires persisting the choice (localStorage or backend), generating two complete token sets, and testing both themes — non-trivial implementation cost for a feature the OS already provides.
- Alternatives considered: Manual toggle with localStorage persistence — possible as a future enhancement but adds implementation complexity without proportional user benefit for a single-user tool.
- Trade-off accepted: User cannot override OS preference within the app. Acceptable because OS-level theme switching is immediate and system-wide.

**DD-4: SPA with URL reflecting all meaningful state**
- Decision: Single-page application where every navigable state has a URL. Back button works. New tab opens same view. Links are shareable.
- Rationale: Users bookmark frequently accessed views (specific route editor, channel analysis page). Users share links to specific runs or channels. SPA provides smoother transitions between related views.
- Alternatives considered: MPA (multi-page app) — rejected because the interface has many cross-cutting views where SPA's client-side routing provides smoother transitions. Hash-based routing — rejected because URLs are less readable and less shareable.
- Trade-off accepted: SPA requires explicit focus management on route changes and careful state management to avoid stale data.

**DD-5: Evidence trail as vertical sequence, not tree**
- Decision: Decision evidence is presented as a top-to-bottom evaluation sequence (Route 1 → Route 2 → Route 3), not as a tree or branching visualization.
- Rationale: Routes are evaluated in strict order. The sequential presentation matches the actual evaluation process. A tree would imply parallel evaluation, which is inaccurate. Vertical sequence is also simpler to implement responsively.
- Alternatives considered: Tree visualization — rejected because it implies parallel evaluation. Flowchart — rejected because the evaluation is linear, not branching.
- Trade-off accepted: For runs with many routes, the evidence trail can be long. Mitigate with collapsible route sections and a summary at the top.

**DD-6: Progressive disclosure over dense-at-once**
- Decision: Key information is shown at summary level first, with details available on demand (click to expand, click to navigate).
- Rationale: Users typically scan before investigating. Showing full evidence for every video in every run would overwhelm. Progressive disclosure reduces cognitive load while keeping full information accessible.
- Alternatives considered: Dense tables showing everything at once — rejected because it creates information overload on initial view and makes scanning slower.
- Trade-off accepted: Users must click to see full details. This adds a step for users who already know what they're looking for. Mitigate with direct linking (URL includes video ID) and keyboard shortcuts (arrow keys to navigate between videos in a run).

**DD-7: Flat condition list for v1 route editor**
- Decision: Route conditions use a flat list of conditions with a single AND/OR toggle at the top. No nested condition groups in v1.
- Rationale: The anchor specifies "configurable conditions" without requiring nesting. For v1, conditions are typically 2–4 simple rules (title contains X, duration > Y, channel equals Z). Flat list with AND/OR covers the common case with minimal UI complexity.
- Alternatives considered: Nested condition groups with AND/OR at group level — deferred to v2 if user needs arise. Visual query builder — rejected as over-engineered for v1.
- Trade-off accepted: Users cannot express complex boolean logic like "(A AND B) OR (C AND D)" in v1.

**DD-7b: Route-scoped exclusions as a separate region in Route Editor**
- Decision: Exclusions are a dedicated region in the Route Editor, visually distinct from conditions. Each exclusion type (channel, video, title, word/phrase, duration) is a separate list with add/remove controls. Exclusions apply per-route — a video excluded from Route A remains eligible for Route B.
- Rationale: Exclusions are a different semantic construct from conditions. Conditions define what a route accepts; exclusions define what a route explicitly rejects before condition evaluation. Separating them makes the route's behavior legible.
- Alternatives considered: Exclusions as a special condition type (e.g., "title NOT contains") — rejected because exclusions run before condition evaluation and have different semantics. Global exclusions — rejected because the requirement specifies per-route scoping.
- Trade-off accepted: More UI elements in the Route Editor. Acceptable because the single-column layout accommodates it and the separation makes route behavior clearer.

**DD-8: Mobile tables convert to cards**
- Decision: On viewports < 768px, data tables convert to card layout where each row becomes a stacked card with essential fields visible.
- Rationale: Cards preserve scanability on narrow viewports by presenting each item as a discrete unit with stacked fields. This is more mobile-native than column reduction and avoids horizontal scrolling on touch devices.
- Alternatives considered: Reduced columns with expand — deferred; cards are the default. Horizontal scroll — rejected because horizontal scrolling on mobile is poor UX.
- Trade-off accepted: Cards show fewer items per viewport than a table. Acceptable because mobile use is typically scanning rather than deep analysis.

**DD-9: Three-layer video outcome model**
- Decision: Video outcomes are modeled as three independent layers: processing state, per-route decisions, and per-action execution. Summary badges derive from the layers but are not the authoritative model.
- Rationale: A single outcome badge cannot represent the full reality of routing. A video can be accepted by one route and fail on another, or be accepted by a route whose action fails. The three layers make this visible and debuggable.
- Alternatives considered: Single outcome badge only — rejected because it hides actionable information. Separate views per layer — rejected because it fragments information.
- Trade-off accepted: More complex data model. Acceptable because the complexity reflects reality and the UI presents it progressively.

**DD-10: Dry-run, backtest, and replay as distinct operations**
- Decision: Dry-run processes current pending workload with real routing semantics but no external mutations. Backtest replays retained historical observations against hypothetical configuration. Replay reprocesses retained historical observations through a selected configuration. All three protect production state.
- Rationale: These serve different user needs with different inputs, configuration sources, outputs, and protection requirements. Conflating them creates confusion.
- Alternatives considered: Unified "test mode" — rejected because the operations have genuinely different semantics.
- Trade-off accepted: Three separate UIs/modes instead of one. Acceptable because the workflows are genuinely different.

**DD-11: Global duplicate threshold in Settings, not per-route**
- Decision: The fuzzy matching threshold for duplicate detection is a single global setting in Settings, not a per-route configuration.
- Rationale: Duplicate detection operates against a shared corpus. A per-route threshold would create inconsistency — the same video pair could be a duplicate under Route A but not under Route B. A global threshold ensures consistent detection.
- Alternatives considered: Per-route threshold — rejected because duplicate detection is a corpus-level operation.
- Trade-off accepted: User cannot tune duplicate sensitivity per genre. Acceptable because a single threshold covers the common case.

**DD-12: Retention provenance as progressive disclosure, not a filter** *(superseded 2026-12-11: the retention-provenance model is retired; a kept video is counted only when YuHaul did not add it to that keeper playlist (BR-046 AC3), so there is no provenance breakdown to show. See DD-22.)*
- Decision: Retention signal provenance (user-driven vs. YuHaul-routed) is shown as a summary line and per-video badges in the channel detail view, not as a filter on the channel list.
- Rationale: The channel list needs to remain scannable — the retained count is the primary signal. Provenance breakdown is investigative detail needed during channel evaluation, not during scanning.
- Alternatives considered: Filter by provenance on channel list — rejected because it adds UI complexity to the primary scan view.
- Trade-off accepted: User must click into a channel to see provenance breakdown. Acceptable because provenance inspection is investigative, not daily scanning.

**DD-13: Saved run status with optional SSE feedback**
- Decision: Reconcile the original SSE-only design with the accepted durable diagnostic boundary. Run Detail reads saved phase/status on entry and periodically while running; `/api/runs/:id/stream` may prompt faster reads. Only a saved terminal status establishes closure. See “Run Now — Recorded Progress and Closure” for visible states.
- Rationale: Runs may take minutes; discovery can have unknown selected inputs and unchanged counters. The person needs truthful continuity after reload or lost events, not a fabricated completion total.
- Alternatives considered: SSE-only/no persistent feedback loses recoverability; percentage/ETA has no defensible denominator; a modal interrupts other work. Keep automatic navigation to existing Run Detail rather than build a second monitoring surface.
- Trade-off accepted: Saved reads have modest latency; optional SSE improves responsiveness without becoming a second lifecycle authority. This is an experience dependency on the existing architecture, not a new transport/schema decision.

**DD-14: Short UUID suffix always shown beside route names** *(from the route identity amendment, folded 2026-12-09; see “Route Identity — Short UUID Beside Every Route Name”)*
- Decision: Every route name in a context where route identity matters carries the first 8 hex characters of its canonical UUIDv4, always, not only when a duplicate name exists. The full UUID is in the Route Editor metadata region.
- Rationale: Consistency prevents re-flow when a second route with the same name appears; historical references (decisions, config snapshots) always need disambiguation, since the design cannot know whether a same-named route exists at the time of inspection; users learn to identify routes by the short UUID, which is stable across rename and deletion.
- Alternatives considered: Showing the suffix only when names collide — rejected for the reasons above. Unique-name validation — rejected because the user permits duplicate names (BR-003 AC10 as amended).
- Visual treatment: The suffix is muted to avoid visual noise while remaining legible.

**DD-15: Inline error region over modal dialog for list fetch errors** *(formerly DD-amendment-1 of the list fetch error amendment)*
- Decision: Fetch errors are shown as an inline error region within the view, not as a modal dialog.
- Rationale: Modal dialogs interrupt the user's flow and require dismissal. A fetch error is a persistent state that the user must resolve by retrying or navigating away. An inline region is less disruptive and makes the error state visible alongside the view's toolbar and navigation.
- Alternatives considered: Modal dialog with "Retry" and "Cancel" — rejected because it adds a dismissal step and obscures the view's context. Toast notification only — rejected because toasts are transient and the error state persists until resolved.

**DD-16: Retry button in error region, not in toolbar** *(formerly DD-amendment-2 of the list fetch error amendment)*
- Decision: The Retry button appears in the error region, not in the toolbar.
- Rationale: Placing Retry in the toolbar would require disabling the toolbar on error, which creates an inconsistent state. Keeping Retry in the error region makes the recovery action adjacent to the error message, reducing cognitive load.
- Alternatives considered: Retry in toolbar as a persistent action — rejected because it adds toolbar clutter for a rare state. Auto-retry on navigation — rejected because it masks failures and can create confusing state transitions.

**DD-17: Remove date-range preview rather than fabricate it** *(formerly DD-amendment-1 of the corpus import SQLite amendment)*
- Decision: The preview does not show a date range because the source schema has no date column.
- Rationale: The accepted source contract establishes no source-date field. Showing a source date range would require fabricating data (e.g., file modification time, inferred from content) or demanding a schema change. Honest preview shows what the importer can read: row count, existing identifiers, sample titles. BR-009 AC6/AC9 separately resolve recency as the most recent successful YuHaul import's completion time; ADR-015 and the recency display in “Historical Corpus Import and Recency — Settings” provide its durable value and display without inventing source dates.
- Alternatives considered: Show file modification time — rejected because it is not user-controlled and may be misleading. Require source to include a date column — rejected because the existing migration capability does not read dates, and the product decision does not require it.

**DD-18: Remove Export step rather than specify it** *(formerly DD-amendment-2 of the corpus import SQLite amendment)*
- Decision: The import flow does not include an Export action.
- Rationale: No accepted authority (BR-009, Anchor AC9, ADR-009) requires export. The corpus is durably persisted in SQLite and can be backed up at the database level. Export behavior (format, scope, privacy) was never specified. Adding it now would require product decisions about what to export (all titles? only imported titles? raw titles or fingerprints only?) and how to handle privacy (raw titles are sensitive; fingerprints are non-reversible). The product decision for this reconciliation explicitly states "no export needed."
- Alternatives considered: Specify export as CSV/JSON/SQLite with defined scope and privacy behavior — rejected because it is not required by any accepted authority and the product decision does not authorize it.

**DD-19: Correct completion summary math** *(formerly DD-amendment-3 of the corpus import SQLite amendment)*
- Decision: The completion summary reports inserted count, already-present count, error count, and total corpus size. Inserted, already-present, and error counts reconcile the rows in this import's source. Total corpus size is the actual destination row count after import.
- Rationale: BR-009 AC5 requires every source record to be accounted for. The original example was mathematically inconsistent (it showed "Imported 11,153 new historical titles (847 duplicates skipped). Total corpus: 11,153 titles.", total = inserted, ignoring already-present). The corrected version reconciles source rows and reports the true post-import destination total. In the canonical example (destination held only the 847 already-present rows), total equals inserted + already-present; when other rows exist, total may exceed that sum.
- Alternatives considered: Compute total as (inserted + already-present) always — rejected because that would report a derived figure rather than the actual destination count, hiding any rows that reached the destination by other means. Report total as (prior corpus + inserted) — rejected because "prior corpus" is ambiguous and requires state the importer does not directly observe.

**DD-20: Clarify example assumption for total corpus size** *(formerly DD-amendment-4 of the corpus import SQLite amendment)*
- Decision: The SC-004 example (total corpus 12,000 = 11,153 inserted + 847 already present) assumes no other destination rows existed before import. Documentation must state this assumption and clarify that total corpus size is the actual post-import destination row count, which may exceed inserted + already-present when other rows exist.
- Rationale: Without this clarification, implementers and reviewers could read the example as a general formula (total = inserted + already-present) and build incorrect UI math. The destination is append-only and may accumulate rows from prior imports, programmatic insertions, or other sources; the total must reflect what the destination actually contains.
- Scope: This clarification does not re-open the SQLite source decision, the no-export decision, or the BR-009 reconciliation semantics. It only clarifies how to read and produce the total corpus size figure.

**DD-21: Saved playlist list with one load/refresh line per editing surface** *(2026-12-10; see “Playlist Pickers — Saved List and Explicit Refresh”)*
- Decision: Every playlist picker reads YuHaul's saved list for free. One line per editing surface (the "Deliver to" panel, Backtest's "Proposed configuration", Settings → Keeper playlists) shows the list's time and the only control that asks YouTube: "Load playlists from YouTube" or "Refresh from YouTube". The picker stays in place in every state and shows a saved target it cannot name as "Playlist {id}", adding "(not in the list)" only when a loaded list lacks it.
- Rationale: The owner's rule is that viewing never spends quota and every spend is requested. One line per surface gives one obvious place to ask, and one press fills every picker on the page. Keeping the picker in place lets an existing route keep, show and save its playlist while no list is loaded. Showing the absolute time states what the list can know without inventing urgency.
- Alternatives considered: A button in every action row or every Backtest route — rejected: identical repeated controls and messages. Replacing the empty picker with the load button (ADR-039's suggestion) — rejected: it hides an existing route's saved playlist. The cost in a tooltip — rejected: hover-only and hidden on touch; the cost is one sentence in the not-loaded line. Relative age or a staleness warning — rejected: age alone requires no action. "(unavailable)" or "(not in your loaded list)" for every unmatched ID — rejected: false or meaningless when nothing is loaded. Refresh outcomes in Yu's bubble — rejected: away from focus and not a live region. Loading automatically after Connect (ADR-039 option E) — rejected: an unrequested spend; revisit only if the owner finds the one press a burden.

**DD-22: Channel figures as plain numbers, counts beside every rate, nothing flagged** *(2026-12-11; see “Channel Figures — Insights · Channels and Channel Detail”)*
- Decision: The channel table shows picked up, delivered, kept, both keep rates with their counts, duplicates and duplicate share, and a two-period trend as text ("↓ 0.3% → 0.0%" with counts). A decorative three-line flow bar under each name shows proportion within the channel. No colour, badge or wording judges a channel. Default sort Picked up, highest first. Cards below 1024 px.
- Rationale: The owner wants to see the numbers and judge ("just visualize it … I only keep 1 %"); BR-044 forbids judgement and requires counts. Text carries the facts for every reader; the flow bar makes "a lot came in, a sliver was kept" visible at a glance without becoming the source of truth. Sorting by Picked up puts the biggest producers, where the owner's question is sharpest, first.
- Alternatives considered: A per-row sparkline over weekly buckets — rejected: BR-045's trend is two periods; weekly buckets are not specified and would add a second, competing trend. Red/green trend arrows — rejected: colour reads as good/bad (BR-044 AC5). A funnel chart instead of the table — rejected: not sortable, and nine figures per channel need a table. A shared absolute scale for the flow bars — rejected: small channels would become dots; the Picked up column already shows size. Keeping a "Usefulness" column — rejected: a judgement word for a retired metric.

**DD-23: One reason line for *not measured*, not one per cell** *(2026-12-11)*
- Decision: Kept and the keep rates read *not measured* in each cell, and a single keep line above the table gives the reason and the link to fix it. *No data* cells name their empty side in their own second line.
- Rationale: The not-measured reason is the same for every channel (it depends on keeper playlists and checks, BR-046 AC7), so one line states it once, in reading order before the table. *No data* depends on the row, so it is explained in the row.
- Alternatives considered: A tooltip per cell — rejected: hover-only and invisible on touch. The reason in every cell — rejected: the same sentence 60 times.

**DD-24: Prevent the keeper/delivery overlap in both pickers, refuse only on races** *(2026-12-11; see “Keeper Playlists — Settings, Delivery Sheet and Quota”)*
- Decision: Each picker lists the playlists it can't accept in a disabled option group whose label gives the reason ("Delivery playlists of routes (can't be keepers)", "Keeper playlists (can't be delivery playlists)"). Server refusals name the playlist and route. An overlap that already exists shows "Not counting" on the keeper and a warning on the delivery sheet, before any Save.
- Rationale: BR-046 AC2 forbids the overlap; preventing it is cheaper than refusing it. Listing the playlists, rather than hiding them, answers "where is my playlist?" in place.
- Alternatives considered: Hiding conflicting playlists — rejected: the person can't tell why a playlist is missing. Allowing the choice and refusing on Add or Save — rejected: an avoidable error. Changing either setting automatically — rejected: BR-031.

**DD-25: An in-place agreement gate with one deliberate action** *(2026-12-11; see “Terms of Use, Privacy Policy and Agreement”)*
- Decision: Until the current policy version is agreed, every page except the two documents shows the agreement screen at the requested URL, with Yu, a short summary, the waiting note for scheduled hauls, the consent sentence and one **Agree and continue** button. The documents have no Yu stage and are linked from every page's footer, the phone More sheet and Settings.
- Rationale: BR-047 AC2 forbids showing any feature before agreement, so a dialog over the app is out. Rendering in place keeps deep links. One labelled button with the consent sentence beside it is a clear, deliberate act without a redundant checkbox. Calm documents suit reading; Yu keeps the gate friendly.
- Alternatives considered: A modal over the Board — rejected: shows the app before agreement. A redirect to `/welcome` — rejected: loses the requested page. A checkbox plus a button — rejected: two controls for one decision. A Decline button — rejected: it would lead nowhere; the waiting note says what not agreeing means.

**DD-26: The schedule's time zone is a checkbox in a form with an explicit Save** *(2026-12-11; see “Settings → Schedule and Its Time Zone”)*
- Decision: Settings → Schedule becomes a form with **Save schedule**, like the lookback card. "Use this browser's time zone ({zone})" is a native checkbox in that form, unticked by default, shown only when the browser's recognised zone differs from the saved one (or none is saved yet). Ticking it previews the change in words; only Save applies it, together with any edit to the expression, both or neither.
- Rationale: BR-016 AC7.1 makes the zone change explicit and effective only on save, and AC7.6 makes every save that changes the schedule, its on/off flag or its zone skip the scheduled times already passed. A save therefore has a consequence and should be a deliberate act, never a side effect of Tab: today's card saves on every blur, even with nothing changed. A checkbox shows a pending, reversible choice with native semantics and no custom state, and it goes into the same single save.
- Alternatives considered: A "Use this browser's time zone" button that saves at once — rejected: a second save path beside the field, and with save-on-blur still in place an edit and a zone change would be saved separately. A button that stages the change with an Undo link — rejected: a custom toggle whose label changes, where a checkbox already does this. Adopting the browser's zone on every save — rejected by BR-016 AC7.1 (any browser in another zone would move every haul silently). A list of all zones — out of scope (BR-016). Keeping save-on-blur — rejected for the reasons above and those of the lookback card.

**DD-27: "Next haul" is shown in the viewer's zone and names a different zone; the page never predicts an unsaved schedule** *(2026-12-11)*
- Decision: Every next haul time is the instant the server reports, written "{day} at {clock}" in the viewer's zone with the locale's formatting. When the viewer's clock differs from the schedule zone's at that instant (different UTC offsets then; an equivalent zone such as Europe/Berlin for Europe/Oslo shows the same clock and needs no label), the zone is named after the time ("· America/New_York time" on the Board, ", America/New_York time" in Yu's bubble, "In this browser's time zone, America/New_York, that is …" in Settings, which also gives the time in the schedule zone). While the form has unsaved changes, Settings shows the saved schedule's time and says it changes on save.
- Rationale: BR-016 AC6 asks for the viewer's zone, labelled so it cannot be mistaken. Naming the IANA zone is unambiguous where "your time" or an abbreviation such as "EST" is not. Settings needs both zones because that is where the owner decides which one the schedule uses, and seeing "06:00 (UTC) … 07:00 in Europe/Oslo" explains the problem that started this change. Computing an unsaved schedule's next time in the browser would duplicate the server's cron and DST rules and could disagree with them.
- Alternatives considered: Showing only the schedule zone's time on the Board — rejected by AC6. Labelling every time with its zone, even when the zones match — rejected: noise on the common case. A client-side preview of an unsaved schedule — rejected: a second scheduler that can be wrong.

**DD-28: A time zone the server can't load makes Yu need you; a schedule that never comes round does not** *(2026-12-11; see “Settings → Schedule and Its Time Zone”, "When scheduled hauls can't start")*
- Decision: `zone_unavailable` is a **Needs you** reason (Depot Board redesign §6.2), after the account and before errors, with "I can't start scheduled hauls: this server can't load their time zone, Europe/Oslo." [Fix the schedule]. `no_upcoming_time` (and the legacy `expression_invalid`) keeps the mood it would otherwise have; on Ready, Yu says "All quiet, but scheduled hauls are stopped: your schedule has no time in the coming year." [Fix the schedule]. Both show a "▲" line where "Next haul" goes on the Board and a warning block in Settings.
- Rationale: Needs you is for something that went wrong that only the owner can fix. A zone that stops loading breaks a schedule that was working, outside the owner's control, and stops every scheduled haul silently; that is what Needs you is for, and burying it in a calm bubble would let days pass without hauls. A schedule that never comes round is the owner's own valid setting: they are told at the moment of saving ("Saved, but …"), it can't have been caused by YuHaul, and it is fixed by editing the expression. The Board's "▲" line and the Ready bubble keep it visible without raising an alarm mood for a deliberate input. Both are equally fixable only by the owner; what separates them is whether something broke.
- Alternatives considered: Needs you for both — rejected: an alarm for the owner's own input, and Needs you would no longer mean "something went wrong". Needs you for neither — rejected: scheduled hauls stopping because of a server-side zone problem would show only as a missing time. A new mood — rejected: the eight moods already cover it, and a new face would need its own drawing and priority for a rare state.

**DD-29: Equivalent time zones don't offer "Use this browser's time zone" once a zone is saved** *(2026-12-11; ARS-025 §4 `equivalent_to_schedule_zone`)*
- Decision: With a zone saved, the checkbox is offered only when the browser's zone keeps different time from it in the next ten years. For an equivalent zone with another name (Europe/Berlin with Europe/Oslo saved; Asia/Calcutta, which Chrome reports, with Asia/Kolkata, which Firefox reports) Settings says "This browser's time zone, Europe/Berlin, keeps the same time as Europe/Oslo, so there's nothing to change." and keeps naming the saved zone. With no zone saved yet, the checkbox is offered even for a zone equivalent to the server's. The same idea decides labels: a next haul time names the viewer's zone only when the viewer's clock shows a different time at that instant.
- Rationale: Switching between equivalent zones changes no scheduled instant, so offering it is a choice with no effect, and between Chrome and Firefox on the same machine it would offer a "change" on every visit. Naming the saved zone and saying why there is nothing to do answers "why isn't the action there?" in place. Before any zone is saved the schedule follows the server's zone, which can change when the container moves; saving the browser's zone has a real effect even when today's offsets match, so it stays offered. The specifier is asked to align BR-016 AC7.1 ("differs" read as "keeps different time over the next ten years", once a zone is saved) and AC6 ("when the two differ" read as "the clocks differ at the instant shown"); see the design log.
- Alternatives considered: Offer it whenever the names differ — rejected: a no-op action, repeated across browsers. Hide the saved zone's name and show the browser's — rejected: the owner must see which zone is in use (AC7.2). Hide it also before a zone is saved — rejected: loses the protection against the server's zone changing.
- Note: "equivalent" is judged under the server's current zone database (ARS-025 §4). If a later database update makes the two zones keep different time, the check answers false and the checkbox comes back by itself; nothing needs to be saved or remembered for that.

**DD-30: YouTube is credited by a short visible label with details on demand, never by a logo** *(2026-12-11; see “YouTube Attribution — Source Label and Watch on YouTube”)*
- Decision: each section that shows YouTube data carries the muted label "from YouTube ⓘ". It reads "from YouTube · art by YuHaul ⓘ" where a cover-art picture is shown, and "names from YouTube ⓘ" where YuHaul's own figures or only playlist names are shown. The ⓘ is a button that opens a short popover on hover, focus, click or tap. Each video has a separate "Watch on YouTube ↗" link, and titles keep opening the Journey. No YouTube logo.
- Rationale: these are the owner's decisions of 2026-12-11 (text only; link option II; then the short label). The words naming the source, and the disclosure of YuHaul's own art, stay visible without interaction, as BR-048 AC1 and AC5 require; the full sentence is one tap away. A text credit without a logo is a reasonable but unverified reading of the Branding Guidelines, which describe only logos. The owner accepted that risk (BR-048 AC7).
- Alternatives considered: a full credit sentence beside the data, plus a separate cover-art line (the owner's first choice, superseded the same day as heavier); text plus the official logo (about 125–150 px per view, and more prominent than the headings); titles linking to YouTube with a separate Journey link (breaks the whole-row click); a hover-only tooltip (fails on touch and keyboard).

### Open Design Questions

**OQ-1: Chart library selection**
- Option A: Lightweight charting library (e.g., Chart.js, uPlot) — smaller bundle, simpler API, sufficient for line/bar charts
- Option B: Full-featured library (e.g., ECharts, Recharts) — more chart types, interactive features, larger bundle
- Option C: Pure SVG/D3 approach — maximum flexibility, highest implementation cost
- Deciding criterion: The anchor says "no particular charting framework requirement." For v1, line charts (trends) and bar charts (comparisons) are sufficient. Recommend Option A for simplicity, but this is an architecture decision.
- Owner: Architect (after design spec is accepted)
- Blocking: No — Coder can start with placeholder chart components and swap library later

**OQ-2: Quota bucket awareness**
- Option A: Display raw quota numbers (units used / units remaining) — precise but may be confusing if bucket details are unknown
- Option B: Display relative status (green/amber/red bar) with raw numbers on hover/tap — simpler at a glance, detailed on demand
- Option C: Display bucket-specific information (reset time, bucket size) alongside raw numbers — most informative but requires YouTube API quota endpoint availability
- Deciding criterion: How much quota information does the YouTube API actually expose? If bucket details are available, Option C. If only raw consumption is available, Option A or B.
- Owner: Architect (after API investigation)
- Default: Option A (raw numbers) for v1, with Option B as enhancement
- Blocking: No — design specifies what to display, implementation determines what's available

**OQ-3: Flow bars in the channel table** *(owner taste, 2026-12-11; non-blocking)*
- Default: show the decorative flow bar under each channel name and on cards (DD-22). Alternative: numbers only. Recommendation: keep the bars; they are the "just visualize it" the owner asked for and cost one 16 px line per row.

**OQ-4: A tiny graph for the trend** *(owner taste; non-blocking)*
- Default: text only in the table ("↓ 0.3% → 0.0%" with counts); on the channel detail, text and a small two-period table. Option: a two-bar picture on the detail (decorative, beside the table). Recommendation: text in the table, because two numbers make a straight line that adds nothing; add the two-bar picture on the detail only if the owner wants a picture.

**OQ-5: Default sort of the channel table** *(owner taste; non-blocking)*
- Default: Picked up, highest first. Alternatives: Kept of picked up, lowest first (needs kept to be measured) or channel name. Recommendation: Picked up, because it is always measured and puts the big producers first.

**OQ-6: Yu on the terms and privacy documents** *(owner taste; non-blocking)*
- Default: Yu on the agreement screen only, not on the two documents. Alternative: a small Yu stage on the documents too. Recommendation: none on the documents, so they read as calm reference text.

**OQ-7: Policy and terms text** *(owner-owned, blocking for BR-047 release, not for implementation of the screens)*
- The contact address is supplied (privacy@internettledelsen.net, owner, 2026-12-11). Still open: the owner approves the final text drafted from “What the documents must say”, before the agreement work (WP3) ships; the architect confirms the data inventory, browser storage and cookie facts.

### Derived from

Each entry names the accepted authority and the part of this specification that states it is derived from that authority.

- [YuHaul — YouTube Subscription Discovery & Routing anchor](/docs/anchors/youtube-discovery-routing.md): the 32 acceptance criteria from which the Workflow Map is derived and which each User Story cites as its source (“AC n”).
- [BR-002 — Subscription-Based Discovery Without Live Monitoring](/docs/requirements/requirements/br-002-subscription-discovery-without-live-monitoring.md) and [OC-001 — YouTube API Quota and Failure Semantics](/docs/requirements/obligation-contracts/oc-001-youtube-api-quota-and-failure-semantics.md): “Incomplete channel scans — Run Detail and Errors”; BR-002 AC12 also for “Initial Upload Lookback — Settings”.
- [BR-003 — Multiple Ordered Route Definition](/docs/requirements/requirements/br-003-multiple-ordered-route-definition.md): “Route Identity — Short UUID Beside Every Route Name” (AC10 as amended, AC12, AC13).
- [BR-008 — Exact and Fuzzy Duplicate Detection](/docs/requirements/requirements/br-008-exact-and-fuzzy-duplicate-detection.md): “Fixed Duplicate Continuation — Settings and Recorded History” (AC9–AC11).
- [BR-009 — Historical Title Persistence and Corpus Import](/docs/requirements/requirements/br-009-historical-title-persistence-and-corpus-import.md): US-002, SC-004 and “Historical Corpus Import and Recency — Settings” (AC5, AC6, AC8, AC9).
- [BR-015 — Explainable Route Decisions](/docs/requirements/requirements/br-015-explainable-route-decisions.md) and [OC-005 — Decision Evidence Attribution and Availability](/docs/requirements/obligation-contracts/oc-005-decision-evidence-attribution-and-availability.md): “Causal Exclusion — Run List and Decision Detail” (BR-015 AC10–13).
- [BR-017 — Manual Run Initiation](/docs/requirements/requirements/br-017-manual-run-initiation.md), [BR-020 — Run-Level and Route-Level Statistics](/docs/requirements/requirements/br-020-run-level-and-route-level-statistics.md) and [BR-028 — Historical Run Inspection](/docs/requirements/requirements/br-028-historical-run-inspection.md): “Run Now — Recorded Progress and Closure”; BR-017 AC7–AC22 also for “Run Now — Resume After a Time Limit” and “Run Now — Discarding a Run That Cannot Be Resumed”.
- [BR-023 — Historical Statistics Over Time](/docs/requirements/requirements/br-023-historical-statistics-over-time.md): the Analytics counting-basis copy (AC10–AC13).
- [BR-027 — Historical Backtesting](/docs/requirements/requirements/br-027-historical-backtesting.md): “Simulation Inspection — Requested-Run Results” (AC6).
- [BR-032 — Processing Outcome Distinction](/docs/requirements/requirements/br-032-processing-outcome-distinction.md): the “Unavailable on YouTube” outcome copy (AC1).
- [BR-034 — Automatic YouTube Token Refresh](/docs/requirements/requirements/br-034-automatic-youtube-token-refresh.md) and [OC-006 — Refresh Authorization and Call Safety](/docs/requirements/obligation-contracts/oc-006-refresh-authorization-and-call-safety.md): US-001, SC-007, “Account Access — Automatic Renewal and Safe Recovery” and “Playlist Action Confirmation — Authorization Pending and Unknown Application”.
- [BR-035 — Stop an Active Run](/docs/requirements/requirements/br-035-stop-active-run.md): “Stop an Active Run” (AC1–AC21).
- [BR-036 — Mark a Stuck Legacy Run as Ended](/docs/requirements/requirements/br-036-mark-legacy-run-as-ended.md): “Mark a Legacy Run as Ended” (AC1–AC12).
- [BR-037 — Re-queue Stranded Videos](/docs/requirements/requirements/br-037-requeue-stranded-videos.md): “Re-queue Stranded Videos and the Paged Deferred Tab” and the “Re-queued by user” reason.
- [BR-038 — Video Search by Title or Video ID](/docs/requirements/requirements/br-038-video-search-by-title-or-id.md): “Videos — Find a Video by Title or ID” (AC1–AC17).
- [BR-039 — Final Outcomes Are Never Reprocessed or Overwritten](/docs/requirements/requirements/br-039-final-outcomes-are-never-reprocessed.md): “Final Outcomes Are Never Reprocessed — Run Detail, Queue and Statistics Copy”.
- [BR-040 — Respect YouTube Playlist Capacity](/docs/requirements/requirements/br-040-respect-youtube-playlist-capacity.md), [BR-041 — Bound Playlist-Full Waiting Work](/docs/requirements/requirements/br-041-bound-playlist-full-waiting-work.md) and [OC-007 — Playlist Capacity Deferral Handoff](/docs/requirements/obligation-contracts/oc-007-playlist-capacity-deferral-handoff.md): “Playlist Capacity — Run Evidence and Deferred Work”.
- [BR-042 — Skip Live and Upcoming Videos Until They Have Ended](/docs/requirements/requirements/br-042-skip-live-and-upcoming-videos-until-ended.md): “Live and Upcoming Videos — Skipped Until Ended”.
- [ADR-039 — Saved Playlist List With Explicit Refresh](/docs/architecture/decisions/adr-039-saved-playlist-list-with-explicit-refresh.md) and [ARS-001 — Route, Playlist, and Run-Outcome API Contracts](/docs/architecture/spec/ars-001-route-and-playlist-api-contracts.md) (§`GET /api/playlists`, §`POST /api/playlists/refresh`), realizing the owner's direction of 2026-12-10 that viewing never spends YouTube quota: “Playlist Pickers — Saved List and Explicit Refresh”, SC-008 and DD-21.
- [BR-044 — Truthful Channel Figures and Advice](/docs/requirements/requirements/br-044-truthful-channel-figures-and-advice.md) and [BR-045 — Channel Keep Funnel and Trend](/docs/requirements/requirements/br-045-channel-keep-funnel-and-trend.md), with [BR-022 — User Retention and Value Signals](/docs/requirements/requirements/br-022-user-retention-and-value-signals.md) AC8–AC9 and [BR-031 — User Authority Over Policy Decisions](/docs/requirements/requirements/br-031-user-authority-over-policy-decisions.md): “Channel Figures — Insights · Channels and Channel Detail”, the retirement of the Advisory System, US-016 (revised), US-017 (superseded), Experience Context Scenario 6, SC-009, DD-22 and DD-23.
- [BR-046 — Keeper Playlists as the Keep Signal](/docs/requirements/requirements/br-046-keeper-playlists-as-keep-signal.md): “Keeper Playlists — Settings, Delivery Sheet and Quota”, the Keeper checks ledger row, US-023, SC-010 and DD-24.
- [BR-047 — Terms of Use and Privacy Policy](/docs/requirements/requirements/br-047-terms-of-use-and-privacy-policy.md): “Terms of Use, Privacy Policy and Agreement”, US-024, SC-011 and DD-25.
- [BR-048 — YouTube Attribution and Own-Content Disclosure](/docs/requirements/requirements/br-048-youtube-attribution-and-own-content-disclosure.md) (owner decisions of 2026-12-11): “YouTube Attribution — Source Label and Watch on YouTube”, US-026, SC-013 and DD-30.
- [BR-016 — Configurable Scheduled Runs](/docs/requirements/requirements/br-016-configurable-scheduled-runs.md) AC6, AC7 and AC7.8 (owner decision of 2026-12-11, the schedule follows the browser's time zone): “Settings → Schedule and Its Time Zone”, US-025, SC-012, DD-26 to DD-28, and the Board's “Next haul” in the [Depot Board redesign](depot-board-redesign.md).
- [ADR-015 — Persist One Durable Corpus Import Completion Timestamp](/docs/architecture/decisions/adr-015-durable-corpus-import-completion-timestamp.md) and [ARS-002 — Web Corpus Import API Contract](/docs/architecture/spec/ars-002-web-corpus-import-api.md) (§Durable corpus import metadata): the recency display in “Historical Corpus Import and Recency — Settings” (carried over from the source authorities of the folded recency amendment).

---

*This spec is a behavioral contract. It specifies what the system must do, for whom, under what conditions — expressed in terms each downstream agent can verify. Visual appearance decisions are separated in the Visual Semantics section. The behavioral specification is independently implementable without visual assets.*
