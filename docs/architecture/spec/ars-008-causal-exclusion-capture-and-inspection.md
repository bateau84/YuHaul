---
type: specification
title: ARS-008 — Causal Exclusion Capture and Inspection
description: Exact future exclusion-reference persistence, producer, recovery and list/detail contract without historical-input storage or invented legacy causes; counted in-row disclosure of further excluded routes on a list row; per-route action counts and continued-decision haul IDs on the run-video list.
tags: [architecture, exclusions, evidence, snapshots, api, persistence, run-detail]
timestamp: 2026-12-11T00:00:00Z
---

**Status:** accepted technical contract for the independent future causal-rule slice; unimplemented and runtime-unverified. Amended 2026-11-10 by two user decisions recorded in BR-015 and OC-005: the configured value of the matched rule is the user's own configuration and is release-eligible, so it is always shown when the rule resolves; and past inputs are shown as current/local or “unavailable”, with no retention of historical provider snapshots. The generic-only legacy boundary is user-approved. **Amended 2026-12-11** for the accepted simplified haul “Video outcomes” list (admin design, “Run Detail — Simplified Video Outcomes List”): (1) a list row may show the first excluded route's cause and put the other excluded routes' causes behind an exact, counted, in-row control (see [Browser compatibility and presentation](#browser-compatibility-and-presentation)); (2) the list response gains per-route `action_counts` and per-video `continued_decision_run_ids`, so a Delivered row can name only routes whose addition succeeded, without a detail request per row (see [Run-video list: action facts for compact rows](#run-video-list-action-facts-for-compact-rows-2026-12-11)). Both are implemented (PR #36: `ListRunVideoActionFacts` in `internal/state`, the list handler in `internal/server/run_handlers.go`, the compact rows in `web/src/lib/video-row.ts`); the rest of this contract keeps its status above. Later the same day the citations moved to the recorded specifier rulings, OC-005 Guarantee 8 (a) and (b), and the rejected-row rule (b) was added from existing list fields; no field changed.

New exclusion skips must answer **which rule matched and why this route stopped** in both the run's video list and Decision Detail. The matcher returns the first actual matched occurrence in the run's unchanged configuration; that reference commits with the decision. Inspection resolves the reference locally. It does not rerun matching or retain the compared provider value.

For example: “New Listens — skipped: exclusion #3 in configuration 42 matched; title contains configured phrase ‘live’; conditions were not evaluated. Compared input unavailable.” The configured phrase is always shown when the rule resolves. This explains the recorded branch, not what title was compared, independent reproduction, or the whole video's outcome. The user accepts existing generic-only history remaining explicitly incomplete and displaying “rule unavailable” in list/detail, never inferred or backfilled. Every new exclusion still requires actual causal capture, even for a video with old history.

## Derived from

- [BR-015 — Explainable Route Decisions](../../requirements/requirements/br-015-explainable-route-decisions.md), especially AC10–13 and unchanged AC1–9.
- [OC-005 — Decision Evidence Attribution and Availability](../../requirements/obligation-contracts/oc-005-decision-evidence-attribution-and-availability.md), Guarantees 4–12 and verification cases 6–10.
- [BR-007 — Exclusion Behaviors](../../requirements/requirements/br-007-exclusion-behaviors.md), [OC-002 — Outcome Semantics](../../requirements/obligation-contracts/oc-002-route-evaluation-outcome-semantics.md), and [OC-003 — Configuration Snapshot](../../requirements/obligation-contracts/oc-003-configuration-snapshot-for-historical-interpretation.md).

## Implements

- [ADR-018 — Causal Exclusion Snapshot Reference](../decisions/adr-018-capture-causal-exclusion-snapshot-reference.md): snapshot-occurrence identity and version-1 comparisons are unchanged.
- [ARD-004 — Evidence and Metadata Lifecycles](../design/ard-004-run-attributed-evidence-and-metadata-lifecycles.md): independent rule identity, atomic capture, safe local inspection and retained blockers.
- Existing run-video API and route UUID contract. ARS-007 — Current-Local Metadata remains separate and unchanged.

## Satisfies

These allocations are not implementation-completion claims.

| Obligation | Realization / remaining boundary |
|---|---|
| BR-015 AC3/5/10; BR-007 AC8; OC-005 G4–5 | Actual first occurrence, run-snapshot binding and same-row durable capture through both producer paths. New generic-only skips fail conformance. |
| BR-015 AC11; OC-005 G5, G8–10 | Same typed causal projection in list/detail, configured value always released for a resolved rule (user decision, 2026-11-10), and explicit unavailable states when the definition cannot be resolved. A list row may reveal the second and later excluded routes through an exact, counted, in-row control ([OC-005](../../requirements/obligation-contracts/oc-005-decision-evidence-attribution-and-availability.md) Guarantee 8, ruling (a), 2026-12-11). An overall-rejected row follows ruling (b): `no route matched` only when every recorded decision is a condition non-match. |
| OC-005 G7–8 (list half, added 2026-12-11) | `action_counts` and `continued_decision_run_ids` let a compact Delivered row name only routes with a recorded success in this haul, or the haul whose decision it continued, using the same evidence as detail. A list summary omits detail but never claims a failed, deferred or unconfirmed addition as delivered. |
| BR-015 AC12; OC-005 G6–7/12 | Existing video outcome, individual route dispositions, conditions and actions stay distinct; simulation remains hypothetical. |
| BR-015 AC13; OC-005 G9, cases 9–10 | Realize the user-approved generic-only legacy boundary: preserve old rows and supported outcomes, show “rule unavailable” in list/detail, never guess/backfill. Reuse stays incomplete; new decisions capture their own cause. Not reproduction or implementation completion. |
| OC-003; BR-015 AC1/8/9; OC-005 G1–3/11 | Reuse snapshot, public UUID, membership and local-only inspection. Recognition/read recovery are satisfied elsewhere by ARS-007 and consumer repair; preserve them. |
| BR-015 AC7 (amended 2026-11-10); OC-005 G2, G4, G6 | **Satisfied by design for the reference slice.** No raw-input capture or retention is specified, which the user's decision now requires. Compared input stays `unavailable` in this projection; current/local recognition comes from ARS-007. BR-009's durable-title question for duplicate detection is separate and still open. The existing condition-audit lifecycle is not repaired here. |
| BR-015 AC4/6; broader BR-028 inspection | Satisfied elsewhere by duplicate/history contracts or still outstanding there; not delivered here. Date selection/comparison features are outside scope. |

## Structural constraints and ownership

Use the existing process, state transaction, SQLite decision row, immutable configuration and two run-video endpoints. No new service, evidence ledger, outbox, cache, exclusion UUID, full snapshot response or provider-input archive. The ADR considered stable UUIDs and copied predicates; neither earns its added identity/retention machinery for a within-snapshot occurrence.

Configuration owns immutable array order. Router owns first-match selection and semantics. Pipeline binds evaluated routes to the run snapshot and preserves the match through the all-route gate. State owns atomic insert/reuse/readback. Server owns resolution and safe domain projection. Browser owns faithful mapping/rendering, not inference. These are component allocations, not a sequenced implementation plan.

## Persistence contract

Add these nullable scalar fields to `route_decision` in a new forward migration. No migration number is reserved while other changes are in flight; never edit an applied migration.

| SQLite column | Internal `state.RouteDecision` field | Contract |
|---|---|---|
| `exclusion_index` | `ExclusionIndex`, nullable integer | Zero-based nonnegative position across the **complete** snapshot route's `exclusions` array. Zero is valid, not absence. |
| `exclusion_semantics_version` | `ExclusionSemanticsVersion`, nullable integer | Positive interpretation version; corrected producers emit `1` only. |

Both fields are null or both present. Present fields require `decision = skipped` and `skip_reason = exclusion`. Enforce local shape at every insertion boundary and in database constraints; equivalent insert/update validation is sufficient if otherwise a table rebuild is needed. Cross-snapshot validation belongs to the producer, not JSON-reading triggers. Readers still handle malformed historical/external rows defensively.

Keep existing unique `(video_id, run_id, route_id)` identity. The run's `config_version_id` supplies configuration; do not duplicate it on the decision. Store no type, configured value, actual input, source timestamp, substring, hash, match score or result matrix in this extension. The skip plus valid reference is the recorded causal match; another Boolean is unnecessary.

Migration initializes every existing row null/null without reading metadata/rules; preserve IDs, outcomes, audits, actions, snapshots and uniqueness. Update both Store decision queries, shared scanner, direct insert and transaction insert/conflict-read column lists together. Schema upgrade alone proves no capture coverage.

## Producer and reuse contract

1. Prepare routes from the **selected run's linked immutable snapshot**, retaining every exclusion entry and its array order, including unknown/unparseable entries. Route sorting must not reorder exclusions. Validate unique route identity and binding before capture. Live child IDs, current rules or equal-value searches cannot establish occurrence identity. No new matching priority is authorized.
2. Router's exclusion operation returns no match or the actual `exclusion_index` and semantics version `1`, alongside the existing exclusion reason. Return at the first actual match using ADR-018's exact comparisons. This can enrich `Excluded` or use a shared match operation beneath it; keep one predicate implementation. No actual provider value belongs in this result.
3. Ordinary `evaluateRoute` attaches the match to its skipped decision before persistence. Disabled/final skips have no reference. Exclusions create no condition audits; their absence is not condition failure.
4. The gate carries route-plus-match results from `enabledRoutesThatExclude` (or replacement) into production `markVideoExcluded` and simulation inserts. Never drop the result and rerun matching or scan for equal text. Every newly skipped enabled route has its own cause. Partial-video survival checks publish no route decision; ordinary routing later captures its own actual comparison. Separate existing metadata reads do not become one historical-input snapshot.
5. Previously persisted exclusions used in gate recovery are **stored** results, not fresh matches. Preserve original reference/null even if today's input no longer matches. Never append a stored-only route to a fresh-match list and fabricate its index. Preserve downstream recovery and video classification.
6. Both gate paths use `RecordRouteEvaluation` with empty audits, or its same atomic insert/reuse implementation. Plain generic-only `RecordRouteDecision` cannot remain a bypass. All corrected paths, including `ExpectedEvaluations` when creating missing legacy-recovery decisions, supply valid references for **newly inserted** exclusions.
7. Decision, skip reason and fields commit together. Validate snapshot resolution before insert; invalid/missing snapshot, route, index or semantics uses existing processing-failure handling, never successful precise evidence. Missing initiation snapshot retains OC-003's deferred/not-executed rule; no new lifecycle policy. Remove mutable-route fallback for new simulation evaluation. Historical inspection can still show incomplete context. `Engine.Evaluate` cannot create a new run-bound reference from unrelated live routes.
8. On tuple conflict return the existing persisted row, never the losing candidate or an enrichment. All successful contenders observe the persisted winner. SQLite/cancellation errors remain errors under existing failure/retention handling; no new retry/coordinator. Reusing a legacy generic row is not a new captured decision and is not complete evidence.
9. `checkedLegacyEvaluation` compares whole decisions with `reflect.DeepEqual`. New expected pointers must not reject otherwise valid old rows. Preserve all preexisting admission/authority checks; compare their pre-extension fields unchanged, separately validate any stored new reference, and neither fill null fields nor use recomputed pointers as history. Missing decisions created from a fresh actual comparison receive capture. Do not widen production-action authority or skip existing input/audit checks.

### Recording preflight: exact snapshot binding

An index is meaningful only in the array actually matched. Checking that index zero exists in the snapshot is insufficient: a caller could have matched a different rule at index zero. Before either recording entry point matches or writes anything, validate its complete evaluation route set against the selected run's persisted snapshot. For example, an explicit route with the correct ID but reordered exclusions must fail before it records any decision, even if both arrays happen to match the video.

**Selected interface:** a synchronous, read-only `ValidateRunRoutes` dependency taking context, run ID and the proposed ordered `[]router.Route`, returning success or error. Pipeline supplies this dependency to the recording Engine and uses the same validator directly for its exclusion gate and missing-legacy-decision producer. Router declares the dependency without importing pipeline/configuration. No validation token, new store, per-route provenance field or second matcher is needed.

- `Engine.EvaluateWithRoutes` invokes validation once at entry, before its first predicate, decision or audit. A missing validator is an error, not permission to record unbound decisions. `Engine.Evaluate` retains its live-route convenience API but delegates through this guarded entry; live routes succeed only when their effective definition equals the run's snapshot. It must not silently relink the run or reinterpret an index against current configuration. `Routes`, `Excluded`, `ExclusionMatch` and non-recording `ExpectedEvaluations` remain useful without this dependency; their outputs alone do not authorize persistence.
- Pipeline's validator rereads the persisted run by ID; it does not trust a caller-supplied run/configuration ID. For production it retains `productionAuthority` and its existing run-mode/status/version checks. For simulation it loads that persisted run's linked configuration using the snapshot-only loading/validation path. Missing run/link/configuration, decoding failure, malformed required fields or ambiguous route identity returns an error. Existing mode-specific preparation/order stays unchanged; this is not permission to introduce another route priority.
- Compare the **complete ordered effective route definition**, not just route IDs or exclusion counts: each route's internal identity, evaluation order, enabled/final flags, condition composition, ordered conditions (index, field, operator, value), ordered actions (index, type, target), and complete ordered exclusion type/value pairs. Include every other field actually used by evaluation or action selection if the model gains one. Ignore storage-only child IDs, timestamps, current labels and public-ID decoration; they are not evaluation identity. Nil versus empty child lists are equivalent. Unknown types and unparseable thresholds retain their original positions and spelling; existing matcher semantics still treat them as nonmatches. Missing/null required type/value is not equivalent to a present empty string. Snapshot validation must occur before conversion loses that distinction. Normalize only as already required by the relevant mode's route preparation; never sort exclusions or use equal-value lookup.
- Compare and evaluate the same route data. The recording call owns its route slice and nested slices for its duration; callers must not mutate them concurrently or between preflight and use. No shared mutable route cache is introduced. The accepted immutable snapshot/run link is the authority, so no long-held database transaction or lock across matching is needed. This does not defend against hostile code or direct database tampering inside the process.
- `runExclusionGate` validates once at entry in **both** mutate modes, before metadata matching, decisions, video transitions or broadcasts, even if the input video slice is empty or stored decisions may be reused. Its production legacy-admission check remains; merely calling `productionAuthority` and discarding its routes is not validation. `enabledRoutesThatExclude` and the ordinary evaluator use the same `ExclusionMatch` operation on the validated arrays. Carry the returned first occurrence unchanged to insertion; do not rematch during validation or insertion.
- `completeLegacyEvaluation` validates its route set before `ExpectedEvaluations` can produce any missing decision for insertion. The non-recording helper itself need not load a snapshot. Existing stored rows, including null legacy references, retain the original reuse/readback contract. Validate any present recovered reference structurally against the snapshot; do not demand that it equal a new first match against changed metadata, enrich a null row, or bypass existing authority/audit/input checks.
- State/Store continue to own local reference shape, atomicity and conflict-winner readback. They do not load configuration or reconstruct the evaluated video to prove a first match. A valid reference pair is not proof of snapshot binding. Preflight failure propagates through existing processing-failure/retention handling; no successful decision, condition audit, action or whole-video exclusion may be attributed to the rejected call. Existing initiation deferral and historical incomplete-read rules remain distinct and unchanged.

**Why this boundary:** pipeline-only checks leave the public recording Engine bypassable, while state-only index validation lacks the evaluated array and input needed to establish causality. A callback at the existing recording entry and the gate closes those demonstrated seams without moving configuration into router/state, changing predicate semantics, or introducing a capability/lifecycle framework. A snapshot-owning evaluation object would also work but adds a second representation and migration burden without a demonstrated benefit here. This is an exact realization of the existing pipeline-binding/router-matching allocation, not a new product guarantee.

**Required focused proof (not executed here):**

1. Direct recording Engine calls reject absent validation, missing run snapshot and same-ID mismatched routes before any decision/audit write. Mutate exclusion order, insert/remove an unknown entry, substitute a same-index value, omit/duplicate a route, and change enabled/final/order/conditions/actions. Equivalent effective definitions with different storage-only child IDs and nil/empty lists succeed. Live configuration edits cannot change a historical reference or authorize a mismatching `Evaluate` call.
2. Run the real validator with persisted run/configuration and migrated SQLite through ordinary manual/scheduled routing, production all-route gate, dry-run gate/routing, replay/backtest gate/routing and retry gate. Inject mismatched arrays into each recording seam; assert no new decisions/audits/video-excluded transition/action from the rejected call. Test malformed snapshot fields as well as missing link; do not replace the real validator with an always-success fake in composition tests.
3. On the same valid snapshot, exercise two matching occurrences (including identical entries), mixed types and unknown/unparseable entries before the match. Both ordinary and all-route producers persist the first full-array occurrence. Partial exclusion survival publishes no premature decision; ordinary routing later captures its actual match. Reopen SQLite and resolve the persisted reference against that run, not mutable routes.
4. Resume/reuse unchanged generic-only legacy rows and supported captured rows after current metadata changes. Keep nulls and stored references unchanged; create any missing decisions only from freshly matched validated snapshot routes. Existing legacy admission, condition audits, outcomes, final-route behavior and simulation isolation must retain their established tests.

## HTTP schema and shared projection

Keep `GET /api/runs/{id}/videos` and `GET /api/runs/{id}/videos/{videoId}`, envelopes, membership, outcome filters, paging and `Cache-Control: no-store`. Add these fields to **every** `route_decisions[]` item in both responses, using one shared causal resolver. Detail retains existing audits/actions.

| Field | JSON type / values | Meaning |
|---|---|---|
| `route_name_source` | `run_snapshot`, `current_local`, `unavailable` | Attribution of existing `route_name`; snapshot only for an unambiguous selected-snapshot route, unavailable for absent/empty label. Permitted current fallback stays current/local. UUID remains authoritative. |
| `causal_exclusion` | object or null | Null for non-exclusion decisions, including disabled/final skips. Required object for `skipped` + `exclusion`, even if capture absent. |

Every non-null causal object has **all** keys below; null keys are not omitted:

| Key | JSON type / values |
|---|---|
| `status` | `available`, `not_recorded`, `definition_unavailable`, `unsupported`, `invalid_reference` |
| `config_version_id` | positive integer or null; selected run's linked version only |
| `exclusion_index` | nonnegative integer or null |
| `semantics_version` | positive integer or null |
| `exclusion_type` | `channel`, `video`, `title`, `word`, `duration_min`, `duration_max`, or null |
| `field` | `channel_id`, `video_id`, `title`, `duration_seconds`, or null |
| `comparison` | `exact`, `trimmed_equal_fold`, `lowercase_substring`, `strict_less_than`, `strict_greater_than`, or null |
| `configured_value` | original configured string, always present when `status` is `available` and the snapshot holds a value; otherwise null. Never evaluated input. |
| `configured_value_status` | `available`, `unavailable`; `withheld` is retained in the vocabulary for compatibility but is not emitted by a conforming server (2026-11-10) |
| `matched` | true for a resolved supported causal match; otherwise null, never false |
| `compared_input_status` | `unavailable` for this reference-only contract |

`available` means **resolved rule identity and supported interpretation**, not complete historical evidence or automatic value release. Value status is separate. Valid recorded index/version remain visible when definition is missing; do not expose malformed scalars. Requested run/video plus route UUID supply the rest of identity. Human ordinal is `index + 1`, labeled as that run's configuration occurrence, not a current editor position.

### Resolution and nullability

| Stored/read condition | Projection |
|---|---|
| Both fields null | `not_recorded`; index/version/type/field/comparison/value/matched null; value unavailable. Run config ID may remain known. Says absence of this capture, not why absent. |
| Malformed pair, negative/noninteger index, nonpositive version, impossible decision/reference shape | `invalid_reference`; valid identity scalars only, no predicate/value/matched. No coercion to index zero. |
| Positive unsupported semantics version | `unsupported`; valid identity scalars only, no predicate/value/matched. Never apply version 1. |
| Snapshot absent/undecodable, referenced route absent/duplicate | `definition_unavailable`; valid reference scalars remain, no predicate/value/matched. No mutable-rule fallback. |
| Snapshot route available but index out of range | `invalid_reference`; no predicate/value/matched. |
| Snapshot rule resolves but has no supported type | `definition_unavailable`; reference scalars only. |
| Snapshot rule has a supported type but no usable value (implemented 2026-11-10) | `definition_unavailable`; type/field/comparison present, value unavailable, `matched` null. |
| Referenced type unsupported | `unsupported`; reference scalars only, no echo of arbitrary type/value. |
| Supported version/type and in-range occurrence | `available`; type/field/comparison and `matched: true`; value follows separate release status. |

Validate pair shape, then version, snapshot/route/index/type in that order. Non-exclusion decisions emit null causal object even if invalid stored fields exist; flag integrity safely without inventing an exclusion. Unresolved objects use value status `unavailable`. A resolved rule with a value in the snapshot uses `available` with the original string. Snapshot missing a usable value is `unavailable`. A conforming server never emits `withheld` for a configured value. A captured duration with a threshold unparseable under version-1 integer semantics is `invalid_reference`, not another comparator. Channel/video map to `exact`; title to `trimmed_equal_fold`; word to `lowercase_substring`; duration minimum/maximum to `strict_less_than`/`strict_greater_than`. Units are seconds; a configured string retains its spelling.

Absent/undecodable snapshot is incomplete history, not read failure. Actual database/query/scan/iteration failure uses existing mandatory-evidence HTTP 500 and safe error, ending loading with retry; never return `not_recorded`/empty success. Missing route UUID mapping retains ARS-004 endpoint failure. Existing 400/404 are unchanged. Optional local metadata failure remains ARS-007's successful evidence response with context-read failure. No new HTTP status/refresh endpoint.

Load/parse the snapshot once per request and share its validated route map for labels/causes. No per-video/route snapshot reads or browser configuration fetch. Do not scan other runs, adjacent condition actuals or Store A for a cause. No persistent projection cache.

## Configured-value release boundary

**User decision, 2026-11-10:** the configured value of the matched rule is the user's own configuration, so it is release-eligible. This supplies the positive eligibility that this section previously required and closes the former compliance/safety dependency. Recorded with provenance in [BR-015 AC11](../../requirements/requirements/br-015-explainable-route-decisions.md) and [OC-005 Guarantee 5](../../requirements/obligation-contracts/oc-005-decision-evidence-attribution-and-availability.md).

Only the selected predicate crosses this boundary. Structural type/comparison/reference carries no compared input. The server owns one shared list/detail resolver from `(selected snapshot, route occurrence)` to the original configured string or `unavailable`. For a resolved rule whose snapshot holds a value, the server SHALL return the original string unchanged: no truncation, masking or diagnostic normalization. The browser renders it as text, never HTML. Generic diagnostic normalization is not applied to configured values.

Do not add provider copies, snapshots or secret-bearing values to events or logs. Existing diagnostics carry only safe category/phase/operation; this release applies to the run-video responses only, not to diagnostics or logs. This extension does not certify or repair preexisting raw condition-audit release/storage; its separate lifecycle risk remains in the ARD.

## Browser compatibility and presentation

`web/src/api/run-videos.ts` must retain list `route_decisions` rather than drop them; detail-only repair fails BR-015 AC11/OC-005 case 6. Extend types/mapping with the same causal object and label attribution. List summary need not pretend it has audits/actions: preserve absence, never invent action rows. Share interpretation/copy across surfaces.

Whenever list/detail presents an exclusion, show affected route UUID/attributed label, exclusion reason, supported snapshot occurrence, comparison meaning, configured value and explicit compared-input absence. List can abbreviate but must identify the available cause without opening detail. Do not replace it with “Skipped—excluded”, drop another excluded route's cause, or call all configured rules matches. Detail states the recorded match prevented this route's conditions.

**List rows with more than one excluded route (amended 2026-12-11).** *Previous wording, kept for history: “Do not replace it with ‘Skipped—excluded’, hide other presented routes' available causes behind the first, or call all configured rules matches.”* [OC-005](../../requirements/obligation-contracts/oc-005-decision-evidence-attribution-and-availability.md) Guarantee 8, ruling (a) (specifier, 2026-12-11, recorded in `ec6ea6e`; also noted under [BR-015](../../requirements/requirements/br-015-explainable-route-decisions.md) AC11) holds that the following satisfies BR-015 AC11/AC13 and Guarantee 8. *(Until 2026-12-11 this paragraph cited the ruling as relayed in the architecture assignment; it now cites the recorded ruling, whose five conditions the rules below realize.)* A list row may show the first excluded route in the run's evaluation order with its cause, and put the other excluded routes' causes behind one control in the same row, under all of these rules:

1. **Nothing is dropped.** Every other route decision of that list item with `decision = skipped` and `skip_reason = exclusion` is reachable through the control, each with the same content the row would give it if shown alone: attributed route label with its short UUID, and its cause or its incomplete/unavailable state (`not_recorded` says “rule unavailable”, as above). The control reveals them in evaluation order.
2. **The count is exact.** The collapsed row shows the number of the other excluded routes, which is the number of exclusion decisions in that item's `route_decisions` minus one. The count is visible text in the row, not only part of the control's accessible name. The wording and the control's label must not suggest that only one route was excluded; a row with more than one excluded route never appears collapsed without its count. Count only from the returned `route_decisions`; never from the configuration, the route list or another response.
3. **No claim of completeness from incomplete data.** The server returns every route decision of the item or fails the whole response (HTTP 500; see [Resolution and nullability](#resolution-and-nullability)); it never returns a shortened array. A consumer that cannot establish it holds the complete set, for example because `route_decisions` is absent or null (an older server) or the item's outcome is `excluded` with no exclusion decision in the array, shows no count and no collapsed state that implies the shown cause is the whole set. It states that route results are incomplete and leaves them to the detail view. Copy is designer-owned.
4. **In-row, without navigation.** The control expands inside the row. It does not navigate, change the URL, move focus or make a request; it uses the decisions already in the list response. Accessible name and state are designer-owned (admin design, “No entry disclosure”).
5. **No contradiction with detail.** Collapsed and expanded rows use the same shared causal interpretation as detail and never state a cause detail does not show.

**Overall-rejected rows (added 2026-12-11).** OC-005 Guarantee 8, ruling (b) (recorded in `ec6ea6e`) lets a list row whose video outcome is `rejected` summarise without naming any route's cause, but restricts which summary it may use. The consumer decides from the item's `route_decisions` alone:

| Item's `route_decisions` | Allowed reason |
|---|---|
| Present, non-empty, and every item has `decision = not_matched` | `no route matched` |
| Any item with `decision = skipped` and `skip_reason = exclusion`, including a `not_recorded` (legacy) cause | `no route took it`, or the exclusions named under the rules above (BR-015 AC11). Never `no route matched`, because an excluded route's conditions were not evaluated. |
| Anything else: a `disabled` or `final_route_matched` skip, a `deferred` or `matched` decision, an unknown `decision` value, an empty array, or `route_decisions` absent or null (older server) | `no route took it`. Never `no route matched`, because the ruling requires at least one recorded decision and every one a condition non-match. |

No new field is needed. Every list summary already carries `decision` and `skip_reason` (`routeDecisionSummary` in `internal/server/run_handlers.go`). `not_matched` is written only by condition evaluation (`evaluateRoute` in `internal/router/engine.go`, which sets `rejection_reason = "no route condition matched"`). The stored vocabulary is closed by the `route_decision` CHECK constraints (`decision` in `matched`, `not_matched`, `deferred`, `skipped`; `skip_reason` in `final_route_matched`, `exclusion`, `disabled`). Detail keeps every route's cause. Preserve overall outcome separately, including rejected with a non-match and another exclusion, or accepted with another matched route. Infer no target/action for an excluded route. Simulations stay hypothetical using persisted mode; unknown mode never defaults to production.

For `not_recorded`, say exclusion recorded and “rule unavailable”, and identify the explanation as incomplete in list/detail. This realizes BR-015 AC13's accepted old generic-only boundary; it is not permission for a new producer to omit capture. For missing definition/unsupported/invalid reference, distinguish supported captured identity from unavailable interpretation; do not say nothing was captured. An unresolved definition shows only what the projection actually carries: the validated reference scalars (configuration, occurrence, semantics version) in every case, and the type, field and comparison only when the snapshot rule has a supported type but no usable value (`definition_unavailable`, with `matched` null and the value unavailable). A missing snapshot or route, an unsupported type or version and an invalid reference expose no type or comparison. Input status says this projection supplies no historical input, not empty, zero or known expired input. Current/local title stays separate under ARS-007. A later authorized historical-input contract must provide separate capture/release attribution, not borrow another route's audit or reinterpret this status.

New servers emit fields as above (including the 2026-12-11 list additions in the next section). New consumers of old responses treat missing causal field as unavailable, not captured. Unknown status/version/comparison is incomplete/unsupported, never today's interpretation or a crash; retain known disposition/valid identity, not unknown raw text/value. Ignore unrelated optional keys. Old clients can ignore additive fields but **do not** satisfy the new visibility requirement; acceptance requires producer/server/SPA composition. Old-writer redeployment can create null skips and is not a conformant operating state. Do not automatically remove captured columns/evidence for rollback; retain schema/readability or use a forward fix. No destructive rollback/legacy rewrite is authorized.

## Run-video list: action facts for compact rows (2026-12-11)

**What the two sides agree on.** The simplified list says, for a Delivered video, `to {route}` for each route whose playlist addition succeeded, or `continues haul {N}'s decision` when this haul's additions continued an earlier haul's decision. Until now the list response carried neither fact: actions appear only in detail (`executed_actions` per route decision) and continuations only in detail's `continued_actions` ([ARS-018 §8.1](ars-018-final-outcomes-are-never-reprocessed.md#81-run-video-detail-get-apirunsidvideosvideoid-buildvideodetail)). The browser may not fetch detail per row ([ARD-004](../design/ard-004-run-attributed-evidence-and-metadata-lifecycles.md): no browser request per row). So the list gains two recorded facts, read in one batched query per page, with the same meaning as detail.

**Example.** Haul 112, page 1. V1 matched Mixes and Study and both additions succeeded: both route summaries carry `"action_counts":{"succeeded":1,"failed":0,"deferred":0,"not_attempted":0}`, and the row reads “to Mixes (6b1e20da), Study (2c41aa07)”. V2 matched Mixes (succeeded) and Lofi (failed): its outcome is `failed`, Lofi's summary has `failed: 1`, and no surface may say “to Lofi”. In haul 41, V3 is a partly done video continuing haul 40's decision: it has no route decisions in haul 41 and carries `"continued_decision_run_ids":[40]`, so its row reads “continues haul 40's decision”.

### Contract

Applies to `GET /api/runs/{id}/videos` only. The detail response is unchanged. Both keys are additive and always emitted by a conforming server.

| Location | Key | JSON type | Meaning |
|---|---|---|---|
| every `route_decisions[]` item | `action_counts` | object with exactly the keys `succeeded`, `failed`, `deferred`, `not_attempted`; each a nonnegative integer | Number of this run's `executed_action` rows under this route decision with that recorded `outcome`. The rows are those with `executed_action.run_id` = the requested run and `route_decision_id` = this decision; this is the same row set detail shows in this decision's `executed_actions`, so the four values sum to that array's length. A decision with no action rows (not matched, skipped, or a matched route whose action row belongs to another route, below) has all four at zero. Zero never means failed. |
| every `videos[]` item | `continued_decision_run_ids` | array of distinct positive integers, ascending; `[]` when none | The runs whose decisions this run's actions for this video continued: the distinct `decision_run_id` values of the same run/video detail `continued_actions` (ARS-018 §8.1 predicate `ea.run_id = :run AND ea.video_id = :video AND rd.run_id <> :run`), whatever the action outcome. These actions are not counted in any `action_counts`: their decision belongs to another run, and this run has no route decision for them. |

Not added to the list: action reasons, error text, targets, timestamps, individual action rows, or outcomes of continued actions. They stay in detail.

### Derivation rules (the same as detail)

- **Recorded facts only.** Counts and IDs come from `executed_action` and `route_decision` rows. They are not recomputed from configuration, playlist contents, the video outcome or the provider.
- **Production and simulation.** The same query serves both. Simulations record their hypothetical additions as `not_attempted` rows with no reason (`pipeline.simulateAction`), so a simulation never yields `succeeded`. The run's persisted mode decides the wording; an unknown mode never defaults to production.
- **No-attempt reasons are not carried.** `already_completed` and `prior_action_failed` are `not_attempted` rows with a reason; the list carries only the outcome. `not_attempted` is never a success.
- **Unresolved mutations.** An unresolved `playlist_send_guard` has no `succeeded` row behind it; it stays in the existing `unresolved_mutations` array and never increases `succeeded`.
- **Shared target.** `executed_action` is unique per run, video, target playlist and action type (`001_initial_schema.up.sql`). When two matched routes in one run add to the same playlist, the executor keeps only the first in the run's route order (`loadActions` deduplicates by action type and target, `internal/pipeline/executor.go`; `simulateAction` skips an existing row), so one row is recorded under that route and the other route's counts are all zero.
- **Later hauls.** A later haul that continues this haul's decision records its actions under its own run ID. They appear in that haul's `continued_decision_run_ids`, never in this haul's `action_counts`, as in detail.

### Consumer rule for the Delivered reason

- Production `accepted`: `to {route}` for each route summary with `action_counts.succeeded >= 1`, in `evaluation_order`; the design's `+{n} more` after two counts only these routes. Never name a route whose `succeeded` is zero, including one with only `failed`, `deferred` or `not_attempted` rows or one listed only in `unresolved_mutations`.
- Non-empty `continued_decision_run_ids`: `continues haul {N}'s decision`, naming every listed ID (normally exactly one). Name no route.
- Simulation `accepted` (Hypothetical delivered): `would go to {route}` for each route summary with `decision = matched` and `action_counts.not_attempted >= 1`, in `evaluation_order`.
- Production `accepted` with no route at `succeeded >= 1` and no continued ID (for example, every addition was already in its playlist, `already_completed`): name no route and claim nothing beyond the outcome chip. The copy is a designer item.
- Older server (either key absent): treat the fact as unknown. Name no route and claim no continuation.

### Query and cost

One extra read per list page, after `ListRunVideos` and batched over that page's internal video IDs (at most 100, the page-size cap), like the existing batched `ListUnresolvedMutations` and `ListFailedConditionIndexes`:

```sql
SELECT ea.video_id, ea.route_decision_id, rd.run_id, ea.outcome, COUNT(*)
FROM executed_action ea
JOIN route_decision rd ON rd.id = ea.route_decision_id
WHERE ea.run_id = :run AND ea.video_id IN (:v1, …, :vN)
GROUP BY ea.video_id, ea.route_decision_id, rd.run_id, ea.outcome
```

- A row with `rd.run_id = :run` sets that outcome's count on the summary whose decision ID equals `route_decision_id`. A row whose decision is not among that video's returned decisions is ignored, as detail ignores it.
- A row with `rd.run_id <> :run` adds `rd.run_id` to that video's `continued_decision_run_ids`.
- Use parameter placeholders only. An empty page issues no query. The Store method's name and Go types are implementation choices.
- **Index.** The `WHERE` matches the leading columns `(run_id, video_id)` of the automatic index SQLite creates for the unique constraint on `executed_action(run_id, video_id, target_playlist_id, action_type)`; the join uses the `route_decision` primary key. No migration and no new index are needed. A test asserts the plan (below).
- **Existing per-video read.** The list handler still reads route decisions with one query per video (`GetRouteDecisionsForVideoInRun` in a loop, `internal/server/run_handlers.go`), bounded by the page size and already noted in ARD-004. This addition must not add another per-video query. Removing the existing one is optional and outside this amendment.
- **Failure.** Action evidence is mandatory ([ARS-007](ars-007-current-local-run-video-metadata.md) failure table). A query, scan or iteration error returns the existing HTTP 500 `failed to list run videos`, with no partial counts and never zeros or empty arrays as a success. Client aborts follow the existing handling.

### Compatibility

Both keys are additive. Older clients ignore them; they do not satisfy the simplified row. The SPA tolerates their absence from an older server by the consumer rule above. A conforming server emits `action_counts` on every route summary and `continued_decision_run_ids` on every video item, including `[]` and all-zero values.

### Required tests (not executed)

Go, on migrated SQLite through the registered handler with the real Store (not a shaped double):

1. **Mixed production haul, one page.** V1: two matched routes, both `succeeded`. V2: R1 `failed`, R2 `not_attempted`/`prior_action_failed`; no route has `succeeded`. V3: quota-deferred actions show `deferred`. V4: R1 `already_completed` shows `not_attempted: 1`, `succeeded: 0`. V5: two matched routes with the same target; the first shows `succeeded: 1`, the second all zero. V6: not-matched and exclusion summaries are all zero. V7: an unresolved send guard with no success shows `succeeded: 0` and the guard in `unresolved_mutations`.
2. **Continuation.** Run 40 decides and run 41 continues through the real pipeline path (as in `internal/pipeline/continuation_integration_test.go`). Run 41's item has `continued_decision_run_ids: [40]` and `route_decisions: []`; run 40's list counts only its own actions. Repeat with a continued action that failed: the ID is still listed.
3. **Simulation.** A dry run and a backtest with two matched routes show `not_attempted` counts and never `succeeded`; a shared-target second route is all zero.
4. **Parity with detail.** For every fixture video, each summary's counts equal a tally by outcome of the same decision's detail `executed_actions`, and `continued_decision_run_ids` equals the sorted distinct `decision_run_id` values of detail `continued_actions`.
5. **Cost.** With a counting database wrapper, pages of 1, 20 and 100 videos each issue exactly one action-facts query, an empty page issues none, and an outcome-filtered page 2 issues one. `EXPLAIN QUERY PLAN` shows `executed_action` searched by an index constrained on both `run_id` and `video_id`, not scanned.
6. **Failure.** Injected query, scan and iteration errors each return HTTP 500 with no partial body.
7. **Wire shape.** Strict decoding into the SPA types; both keys present with empty values (`"continued_decision_run_ids":[]`, all-zero counts).

Web, mapping a recorded server response (not only hand-shaped fixtures):

8. **Delivered.** Only `succeeded` routes are named, in evaluation order; three give two names and `+1 more`; a route with only `failed`, `deferred`, `not_attempted` or an unresolved mutation is never named; a continuation reads `continues haul 40's decision` with no route; a simulation reads `would go to`; absent keys name no route; `accepted` with no succeeded route names none.
9. **No entry disclosure.** One, two and four excluded routes show no count, `+1` and `+3`; the hidden routes include `not_recorded` and `definition_unavailable`; expanding makes no request, navigation or focus move; absent `route_decisions` shows no count and the incomplete wording.
10. **Turned away (added 2026-12-11, ruling (b)).** All decisions `not_matched` reads `no route matched`. A `not_matched` plus an exclusion (resolved and `not_recorded`), a `disabled`-only skip, a `final_route_matched` skip, an empty array and an absent `route_decisions` each read `no route took it` (or, for the exclusion case, the named exclusion), never `no route matched`.

## Verified source baseline and change surfaces

Read 2026-11-07 in the shared dirty tree, not a frozen revision. Semantic lookup failed with degraded gopls (`Option is not a function` in corpus import); bounded reads supplied evidence. No code, migration, tests, browser or live operations were performed.

| Boundary | Source facts / implementation scope |
|---|---|
| Snapshot/run binding | `config/models.go:28–61`, `config/service.go:210–239`, `pipeline/dryrun.go:240–275` preserve complete arrays with no child identity/provenance. `pipeline/authority.go:40–50` sorts routes/conditions/actions, not exclusions. `dryRunRoutes:115–127` has an unsuitable mutable fallback. Paths are under `internal/`. |
| Predicate/gate | `internal/router/engine.go:135–222` loses the matched occurrence; `ExpectedEvaluations:26–55` has an all-excluded shortcut. `internal/pipeline/exclusion.go:35–110,124–166` drops matches and uses plain inserts in both modes. `dryrun.go:129–163` and `replay.go:152–190` invoke gate then router. |
| State/recovery | `internal/state/{models.go:173–183,machine.go:289–372,store.go:488–559,1021–1039}` and unique tuple in `internal/store/migrations/001_initial_schema.up.sql`. `internal/pipeline/authority.go:162–195` compares whole structs and creates missing legacy evaluations; preserve admission authority. |
| HTTP/SPA | `internal/server/run_handlers.go:83–90,136–145,373–429,483–567` lacks causal fields/label-source attribution, already distinguishes snapshot decode absence from DB failure. `web/src/api/run-videos.ts:14–30,70–87,115–126` drops list decisions. `DecisionDetailView.tsx:32–55,138–200` shows generic exclusion. Run Detail consumes mapped `VideoOutcome` rows; update both views, types/mappers, not the diagnostic classifier. |

These are narrow ownership surfaces for the integrating task-manager, linked by one contract; not assigned tasks or implementation authorization.

**Focused source recheck, 2026-11-07:** `internal/router/engine.go:85–122` now captures match indices but still records live/caller arrays without binding validation. `internal/pipeline/authority.go:34–55` and `dryrun.go:115–126,240–264` now reject missing snapshots/malformed fields before conversion; those fixes do not protect caller-array recording entry points. `pipeline/exclusion.go:35–47` discards the routes reread by production authority, and simulation has no equivalent preflight. `authority.go:135,166–221` uses non-recording expected results for recovery/missing inserts. The preflight section closes this exact contract gap; implementation and runtime proof remain outstanding. Semantic lookup was degraded (`gopls` reported a test transport as not a function), so bounded source reads supplied these observations. The earlier table is the historical planning baseline, not a claim that its already changed omissions still exist.

## Verification and composition

Required proof, **not executed tests**. Distinguish identity, positive value-release permission and full reproduction in verdicts.

| OC-005 case / seam | Falsifiable proof |
|---|---|
| 6 — modes/semantics | Real manual/scheduled and every dry-run/replay/backtest producer → migrated SQLite → reopen → registered HTTP list/detail → real-client SPA. Channel/video/title/word/min/max causes retain actual index/config/route/version/comparison and the configured value exactly as configured, including markup, quotes and non-ASCII text rendered literally. A resolved rule with a null, masked or `withheld` value fails. Test trim/Unicode fold, substring not whole-word, zero/absent duration, strict equality, invalid thresholds and unknown entries. New generic-only skips fail. |
| 7 — occurrence/order/both paths | Two matches, identical type/value occurrences, mixed types, unknown entries before match; fully/partially excluded inputs. Actual full-array first index, never type/equal-value guess. Edit/reorder/delete current rules and rename/delete route afterward: old cause unchanged. Disabled/final skips have null causal object. |
| 8 — scope/outcome | Overall rejected with A condition non-match and B exclusion; repeat with C matched/simulated action. Both surfaces explain A/B independently, preserve video outcome, never infer all-route rejection/target or failed unevaluated conditions. *Amended 2026-12-11 (OC-005 case 8 as amended; Guarantee 8, ruling (b)):* the detail half is unchanged. The list half checks the reason by decision set, through the real list mapping: A `not_matched` plus B exclusion (resolved, then `not_recorded`) reads `no route took it` or names B's exclusion, never `no route matched`; all decisions `not_matched` reads `no route matched`; a `disabled`-only or `final_route_matched` skip, an empty array and an absent `route_decisions` never read `no route matched`. *Replaces the 2026-12-11 open note that this list half awaited the specifier.* |
| 9 — honest limits | Null old rows survive upgrade/reopen/resume unchanged despite one plausible rule; list/detail display “rule unavailable”, identify incomplete explanation and preserve supported skip/overall outcome. This passes the accepted legacy boundary, not reproduction. Missing/corrupt snapshot, duplicate/missing route, index errors and unsupported version/type differ from DB read failure; legacy acceptance does not excuse losing a new rule. Unresolved definitions retain valid identity with value `unavailable`; current title never becomes historical input. Exercise null/discriminator combinations and old-server/unknown extensions. |
| 10 — atomicity/reuse | Fail/cancel before commit; race different indices for one tuple. Successful callers/readers see only persisted winner, never generic-first/mismatched cause. Legacy reuse stays null without authority regression; newly inserted missing decisions capture their own cause. A new decision for a video with generic-only old history still captures actual first occurrence/comparison/configured value. Failed writes use existing handling. |
| Safety/isolation | Separate actual-input and credential/body sentinels from ordinary Unicode configuration. New columns/causal responses/events/logs contain no actual input; configured values appear in run-video responses and in no event or log. Zero provider calls in Backtest/inspection/retry; unchanged production corpus/idempotency/statistics from simulation/inspection. Does not prove old audit lifecycle repaired. |
| End-to-end consumer (amended 2026-12-11) | Real list mapping/page/filter retains every presented route cause, including multiple exclusion routes: the first excluded route's cause is in the row, and every other excluded route's cause is reachable through the in-row control, whose visible count equals the number of exclusion decisions minus one and which expands without navigation, focus move or request. Cover one, two and four excluded routes, with `not_recorded` and `definition_unavailable` among the hidden ones; a response without `route_decisions` shows no count or collapsed completeness. *Previous wording, kept for history: “Real list mapping/page/filter retains all presented route causes, including multiple exclusion routes.”* Direct detail/failure/not-found/retry, optional context failure and late responses preserve identity and terminal feedback. Shipped real-client build plus actual persisted producer output, not only shaped UI fixtures. |

## Remaining owner decisions and limits

- **Resolved legacy scope:** BR-015 AC13 and OC-005 Guarantee 9 record the user's “Yes, that is ok” to old exclusion records saying “rule unavailable”. Existing generic-only rows remain explicitly incomplete and unchanged in list/detail, never reconstructed, including on reuse. No specific historical cause or recovery ability is established. Every new exclusion still requires actual causal capture. No further legacy-scope decision blocks this contract; the acceptance neither reproduces input nor authorizes retention.
- **Resolved 2026-11-10 — configured-value release:** the user decided that the matched rule's configured value is release-eligible as the user's own configuration. No provenance field or classification algorithm is needed. Complete value-display acceptance now depends only on implementation and composed proof.
- **Resolved 2026-11-10 — historical inputs:** the user accepts current/local information for old runs; past inputs are current/local or “unavailable”, with no historical provider snapshots. BR-015 AC7 is amended accordingly. Still open elsewhere: BR-009's durable-title question for duplicate detection and the old condition-audit lifecycle.
- **Resolved 2026-12-11 — counted list disclosure:** [OC-005](../../requirements/obligation-contracts/oc-005-decision-evidence-attribution-and-availability.md) Guarantee 8, ruling (a), recorded by the specifier in `ec6ea6e`: a No entry row may show the first exclusion (route, rule, configured value), a visible exact “(+n more routes)” count and an in-row disclosure listing the rest, under five conditions. The browser rules above realize them. *(Earlier the same day this item cited the ruling as relayed in the architecture assignment, not yet recorded in requirements.)*
- **Resolved 2026-12-11 — rejected rows with an excluded route:** OC-005 Guarantee 8, ruling (b), and the amended verification case 8 (`ec6ea6e`). A rejected row reads `no route matched` only when every recorded decision is a condition non-match; otherwise `no route took it` or named exclusions. The list already carries what the consumer needs (`decision`, `skip_reason`); see “Overall-rejected rows” above. *(This replaces the open item that blocked the list half of case 8.)*
- **Resolved 2026-12-11 — designer items:** the admin design, “Special cases for the reason” (`61e4f0c`), covers a Delivered row with no succeeded addition, several continued hauls, an older server and simulated live status (labelled “last known”, with live status added to the simulation page note, satisfying [ARS-011](ars-011-live-status-read-classification-and-deferral.md) §8.1). The design adopted both rulings in `e96b2e8`. With `route_decisions` missing, a Turned away row reads `no route took it`, and a case 8 row reads `no route took it`, consistent with “Overall-rejected rows” above. An incomplete No entry row shows no count or button and points to the Journey, consistent with rule 3.
- **Designer:** final layout/copy/accessibility within these meanings. Independent critique of this exact contract is recommended before reliance; documentation conformance proves neither runtime behavior nor policy permission.
