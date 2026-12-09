# Design

## Current design

- [YuHaul admin interface design specification](design-spec/yuhaul-admin-ui-design.md): the single current human-facing design for the web admin interface. It holds the experience context, the user stories (US-001 to US-022) and scenarios (SC-001 to SC-007), every view, the detailed behavior of each feature, accessibility requirements, visual semantics and design decisions. Since 2026-12-09 it also contains the four amendments listed below.

### Topics in the admin interface design

These summaries were written when each design change was made. The status remarks in them (for example "Design only; not implemented") describe that moment, not the current release; see the [design log](log.md), the specification section itself and the [upgrade notes](/docs/user-docs/upgrade-notes.md) for later state.

- Account access renewal and safe recovery (US-001/SC-007; expiry alone is not reconnect-required), current/local run-video recognition and explicit unavailable context (not historical input; generic exclusions remain incomplete), Run Now recorded progress/closure (unknown discovery counts, saved phase/status, stale recovery, quota distinction), fixed duplicate-continuation Settings copy, recorded-history labeling, mode-aware simulation inspection labels/badge interpretation, and state-aware empty simulation copy (completed dry-run zero selection versus unknown, loading, running and failed states); US-011/US-012 earlier same-YuHaul production-outcome comparison remains accepted future-target design deferred from first-use launch.
- Playlist-capacity run evidence, exact-target waiting work and read-only eviction history under BR-040/041 and OC-007. Design only; realization and browser/accessibility verification remain open.
- Partial channel scans, all-attempted-source failure and read-only permanent source errors for Run 52 correction. Design only; realization and browser/accessibility verification remain open.
- The Errors list Category and Reason wording by diagnostic code with a `Technical details` support code, and the shared confirmation-dialog backdrop and size. Design only; implementation and browser verification remain open.
- How live and upcoming videos skipped under BR-042 read in run inspection, the Deferred tab and its filter, the videos page and simulations. Design only; the API is open and implementation and browser verification remain open.
- Run/decision playlist confirmation: authorization-pending work, unknown provider application, guard-only evidence, legacy unavailable details and safe account-status navigation without replay controls.
- Causal exclusion attribution in run lists and decision detail, including permitted configured values and explicit incomplete legacy and unresolvable-reference states.
- Run Now resume after a time limit (BR-017 AC7–12): resumed-run acknowledgement, exact refusal copy for active-run, unresumable-run and unavailable cases, and the Run Detail interrupted-run explanation. Implemented in a016744; browser and screen-reader verification pending.
- Discarding a run that Run Now cannot resume (BR-017 AC13–21): the “Discard run {id}” control in the refusal and on Run Detail, its confirmation dialog, acknowledgement and refusals, and a naming rule that keeps it apart from the deferred queue's “Dismiss” button (renamed from “Discard”). Unfinished videos go to the deferred queue for the next run. Design only; not implemented.
- The Videos page (BR-038): finding a video by title, video ID or YouTube link, the permanent held-title notice, input messages, paged results and the video view with simulation labelling, plus the “Unavailable on YouTube” outcome copy and the “Re-queued by user” reason label. Design only; not implemented.
- The re-queue stranded videos screens (BR-037): the Deferred-tab control, the preview with counts and blocked list, confirmation, acknowledgement, refusals and the paged Deferred tab. Design only; not implemented.
- The copy for BR-039: “Continues run N's decision” on Run Detail, the route statistics note, the refused retry of a final video, closed queue rows, the dismiss-only unreadable-decision entry, and the video-search unreadable-text and rejected-page messages. Design only; not implemented.
- Compact one-line route results on the Run Detail video list (outcome plus short reason, with a Details disclosure for the full record) and the short comparison vocabulary used by them. Design only; not implemented.
- Marking a stuck legacy run as ended (BR-036): the “Mark run {id} as ended” control on Run Detail when `run.endable` is true, its confirmation, acknowledgement, refusals and final display, kept distinct from Stop and Discard. Implemented, review pending; browser and accessibility verification pending.
- Stopping an active run (BR-035): the “Stop run {id}” control for any active run including simulations, its confirmation, acknowledgement, “Stopping” state, “Stopped by user” final status and refusals. Design only; not implemented.
- Route identity with an always-visible short UUID beside every route name, and duplicate route names allowed (folded from the route identity amendment on 2026-12-09).
- Loading, fetch-error and retry states for every list view (folded from the list fetch error amendment on 2026-12-09).
- Direct SQLite corpus import and the “Last corpus import” recency display in Settings (folded from the corpus import and recency amendments on 2026-12-09).

## Superseded amendments

Each was accepted, is now part of the design specification, and is kept unchanged as a historical record. Do not use them as current design.

- [Corpus import reconciliation to direct SQLite upload](design-spec/amendment-corpus-import-sqlite-reconciliation.md)
- [Settings corpus import recency display](design-spec/amendment-settings-corpus-import-recency-display.md)
- [List view fetch error handling](design-spec/amendment-list-fetch-error-handling.md)
- [Route identity: stable UUIDs and duplicate names](design-spec/amendment-route-uuid-identity-duplicate-names.md)

## Change history

- [Design documentation log](log.md)
