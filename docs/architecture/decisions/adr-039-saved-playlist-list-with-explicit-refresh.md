---
type: decision
title: ADR-039 — Saved Playlist List With Explicit Refresh — Viewing a Playlist Picker Never Calls YouTube
description: GET /api/playlists serves a saved copy of the connected account's playlist list and never calls YouTube; only a user-activated POST /api/playlists/refresh spends quota. The copy belongs to one authorization, expires after 30 days, survives restarts and stays usable at zero quota.
tags: [architecture, decision, yuhaul, playlists, quota, api, route-editor, settings, backtest]
timestamp: 2026-12-10T00:00:00Z
---

**Status:** accepted technical decision (owner direction, 2026-12-10: fix after the Depot Board redesign). Implemented in PR #17 (migration `033_saved_playlist_list`) and released in `v1.5.2` (`e8b84be`). Independent review of `c46bcc6` accepted it with minor findings, which were fixed on the same branch before merge (focus kept through the follow-up read after an unconfirmed refresh, focus to the connect link after `409`, a `dailyLimitExceeded` test). P1–P14, W1–W5 and the composition check below passed (results in [ARS-001](../spec/ars-001-route-and-playlist-api-contracts.md) Implementation record). The API contract is in [ARS-001](../spec/ars-001-route-and-playlist-api-contracts.md#get-apiplaylists); the picker's wording follows the designer's answers to D1–D5 (see [Designer questions](#designer-questions)).

## Decision

YuHaul saves one copy of the connected account's playlist list in SQLite. `GET /api/playlists` only reads that copy. It never calls YouTube, so opening Settings, a route's delivery sheet or the Backtest editor costs no quota at any quota level. The list is fetched from YouTube only by a new `POST /api/playlists/refresh`, which the web client sends only when the person activates a load/refresh control. A refresh fetches every page as ADR-005 requires and replaces the copy only when all pages succeed. The copy belongs to one authorization: it is not served after Disconnect or after another account is connected. It is not served 30 days after it was fetched, which matches the 30-day rule for Authorized Data in the [compliance analysis (ARD-002)](../design/ard-002-yuhaul-youtube-compliance.md).

**Main reason.** It is the only option that meets the stated outcome without exceptions: viewing never spends quota, and every playlist spend is a request the person made. Because the copy is saved, the pickers keep working after a restart and while YouTube quota is used up.

**Price.** The first time after connecting an account, after a deploy of this change, and every 30 days, the person must press a load control once before a picker has choices. A playlist created on YouTube does not appear until the person refreshes. The change needs a migration, one small store, one endpoint and picker changes in three places.

**Example.** Mats connects the YouTube account and opens a route's delivery sheet. The picker says the list has not been loaded and offers a load control. Mats presses it: YouTube is called once (42 playlists, one page, 1 unit). Later that day the quota is used up and Yu is out of fuel. Mats opens the Keeper playlists section in Settings and the Backtest editor: both show the same 42 playlists from the saved copy, and YouTube receives no request. Mats creates a new playlist on YouTube and presses refresh. YuHaul's own budget refuses the request before sending, so the response is `429 quota_exhausted`, nothing is charged, the 42 playlists stay selectable and the log has no ERROR line.

## Problem

Observed in review on the real Go backend with fake YouTube (ADR-001 seam): opening Settings made one real `playlists.list` call costing 1 unit. Opening a route's delivery sheet called `GET /api/playlists`, which calls YouTube live with no cache. At zero quota each call was refused and logged at ERROR. The Backtest editor uses the same picker.

Source, read on `origin/main` at `197c300`:

- `internal/server/server.go`, `handleListPlaylists`: calls `PlaylistProvider.ListPlaylists` on every GET. Every failure, including an expected quota refusal or a missing account, is logged with `ErrorContext` and returned as `502`.
- `cmd/server/main.go`, `playlistProvider.ListPlaylists`: binds the authorization, then calls `playlists.list` page by page through the ledger-backed read path (`boundReadOptions`, ADR-032/033). Each admitted page records one ledger row; a local budget refusal returns `auth.ErrQuotaRefused` before any request.
- `web/src/components/RouteEditor.tsx`: `loadPlaylists` runs in a mount effect. `RouteEditor` is rendered by `RouteEditorView` (the delivery sheet) and `BacktestView`.
- `web/src/views/SettingsView.tsx`: `loadUserPlaylists` runs whenever the account is connected (Keeper/retention playlists picker).
- `internal/auth/store.go`, `ReplaceAuthorization`: every connect creates a new authorization ID (`uuid.NewString()`). `auth.BindingIdentity` exposes it as an opaque, non-secret value, and `Service.Bind` resolves it from local state without a network call.

Calls made by the picker are outside a run, so the run quota stop of [ARS-012](../spec/ars-012-provider-quota-stop-pacific-reset.md) does not apply to them (ARS-012 §1.1 names "the playlist picker" as unscoped).

## Satisfies

| Authority | How |
|---|---|
| Owner direction 2026-12-10 and North Star "minimize wasted API quota"; the General's rule in the [Depot Board redesign](../../design/design-spec/depot-board-redesign.md) §9.4 that viewing a page never spends YouTube quota just to label something | `GET /api/playlists` has no provider dependency. Every spend comes from a user-activated refresh. |
| [Anchor](../../anchors/youtube-discovery-routing.md) AC19 (avoid unnecessary external expenditure), AC18 (consumption accounted for), constraint "quota exhaustion is operational state, not error" | No call on view. Refresh pages are accounted through the existing ledger path. A quota refusal is a `429` with no ERROR log. |
| [OC-001](../../requirements/obligation-contracts/oc-001-youtube-api-quota-and-failure-semantics.md) G6, G7 and the invariant that quota exhaustion is never an error | Refresh keeps ADR-032/033 admission and per-attempt accounting unchanged; a known-exhausted budget refuses before sending. |
| [BR-018](../../requirements/requirements/br-018-api-consumption-accounting-and-visibility.md) AC1 | One ledger row per admitted page, unchanged from ADR-005. |
| Anchor AC4 and the [admin interface design](../../design/design-spec/yuhaul-admin-ui-design.md) §Route Editor playlist selector (loading, empty, error states) | The picker still lists the user's real playlists. The new "not loaded" and freshness states need designer wording (D1–D5). |
| [ARD-002](../design/ard-002-yuhaul-youtube-compliance.md) §III.E.4.c, 30-day limit for non-statistical Authorized Data | Playlist titles are served for at most 30 days after the fetch and are then deleted. |

BR-019 AC1–AC7 concern calls within a run and are not changed by this decision.

## Decision drivers

1. **Viewing spends nothing.** This holds at every quota level and whether or not an account is connected.
2. **Every spend is explicit or rare and bounded.** One refresh costs one unit per 50 playlists.
3. **The pickers work at zero quota and after a restart.** Editing routes and Backtest are local work; YouTube quota must not gate them.
4. **Truthful states.** "Not loaded", "not connected", "quota used up" and a real failure must be distinguishable, and a stale list must not look current.
5. **No ERROR spam.** An expected refusal is not an error.
6. **Compliance.** Titles are Authorized Data with a 30-day limit.
7. **Keep ADR-005's guarantees.** Complete list or nothing, and per-page accounting.

## Options and comparison

| Option | Viewing spends? | Works at zero quota / after restart? | Cost and risks | Result |
|---|---|---|---|---|
| **A. Saved server copy, explicit refresh only (chosen)** | Never | Yes / yes | Migration, small store, POST endpoint, picker states. One press needed after connect, after this deploy and every 30 days. | Meets every driver. |
| B. Saved server copy, fetched automatically on a miss or when stale | Yes, on the first view after connect, expiry or deploy | Yes / yes | Same machinery plus an implicit spend on view. A view at zero quota is refused, so it still needs the refusal handling. | Fails driver 1. |
| C. In-memory server cache (automatic or explicit fill) | Automatic: once per process start. Explicit: never | No / no: lost on every restart | No migration. After each deploy the pickers have no choices until someone presses load, and at zero quota they stay empty until the reset. | Fails driver 3. |
| D. Browser cache (memory or `localStorage`) | Memory: every reload. Storage: once per browser | Per browser only | Each device fetches its own copy. The server cannot tie the copy to the authorization, so after Disconnect or a different account the browser can show another account's playlists. | Fails drivers 1 and 4. |
| E. Fill the saved copy automatically after a successful Connect (variant of A) | Never | Yes / yes | Rare and bounded (once per connection). Couples the OAuth callback to the playlist store and spends quota the person did not ask for. A refusal at connect time still needs the explicit path. | Not adopted. Revisit if the designer or user finds the first press unacceptable (D5). |
| F. Refresh during production runs | Never | Yes / yes | Spends run quota that inserts need, without the user asking. Runs today have no reason to read playlist titles. | Rejected. |

Within option A, a `refresh=1` query parameter on GET was rejected: a GET with a quota-spending side effect can be repeated by prefetching, caching layers or retry logic, and it would mix a free read with a paid operation in one handler.

## Rules this decision sets

These rules are normative. Exact wire shapes are in [ARS-001](../spec/ars-001-route-and-playlist-api-contracts.md#get-apiplaylists).

1. **Read is local.** `GET /api/playlists` reads only local state: `auth.Service.Bind` plus the saved copy. It must not depend on the playlist provider or the YouTube client. It answers `200` with `status` `loaded`, `not_loaded` or `not_connected`.
2. **One copy per authorization.** The saved copy carries the authorization ID it was fetched under (`auth.BindingIdentity`). It is served only while that ID is the current binding. Disconnect and every new connection (a new ID) make it unservable.
3. **30-day limit.** A copy is served only while `now < fetched_at + 30 × 24 h` (UTC). `fetched_at` is the time the last page succeeded.
4. **Deletion.** An unservable copy (expired, another authorization, or no effective binding, including disabled auth) is deleted when GET, refresh or process startup sees it. No other background job is added. Apply the current-binding and exact-copy checks below to every cleanup path.
5. **Refresh is the only spender.** `POST /api/playlists/refresh` binds the account, fetches every page through the existing ledger-backed read path (unchanged accounting: one row per admitted page, 0 for a pre-admission refusal, 1 unit for a provider quota refusal per ARS-012 §2), and on full success atomically replaces the copy. On any failure the previous copy stays unchanged and servable. Units already recorded for successful pages stay recorded.
6. **One refresh at a time.** At most one refresh sequence runs at a time. A refresh that arrives while one is in flight waits for it. If that one succeeded, the waiting refresh returns the new copy without calling YouTube.
7. **The client spends only on explicit activation.** The web client sends the POST only when the person activates a load or refresh control. It never sends it on mount, focus, navigation, timers, polling, or a Retry after a failed GET (Retry repeats the free GET). The control is disabled while a refresh is in flight.
8. **Logging.** Not connected: no log line. Quota refusal (local admission or YouTube `quotaExceeded`/`dailyLimitExceeded`): at most one INFO line per request. Provider, transport or authorization failure: one WARN line. Local faults (store read/write, quota accounting failure): one ERROR line. GET never logs for `not_loaded` or `not_connected`.
9. **Not run-scoped.** A refresh carries no run scope and does not set or read the ARS-012 run stop.

### Authority at the cleanup effect

Use the auth service's existing authority mutex for a short local binding-and-cleanup operation. Under the mutex, determine the effective binding using the same rules as `Bind`: auth must be configured, not locally disconnected, and have a current stored authorization. A disabled or locally disconnected service has no binding even if a prior token remains in SQLite; do not attempt to read a disabled service's token store. A store error is not evidence of no binding and does not authorize a delete. Keep binding semantics: reconnect-required or expired access is not by itself an absent binding.

Acquire the auth mutex **before** database access and hold it through the cleanup decision and any delete. Auth owns configuration and binding checks; share its internal binding logic without relocking through public `Bind` or `Configured`. In the single-server authority model, the same mutex orders account replacement, local disconnect, and later in-process activation where supported. The playlist owner reads the current row and checks its identity and strict age bound against that protected view. If unservable, delete atomically only if the singleton still matches the observed identity, raw fetch timestamp and payload. Concurrent refresh can replace the copy without taking this mutex; if the delete matches no row, re-observe before reporting the outcome instead of treating the earlier row as current. This narrow exact-copy write does not reserve the SQLite writer for a normal loaded GET. It needs no persisted mirror of auth state, and a SQL-only check of `auth_tokens` is not an alternative to effective binding. Do not hold a SQLite transaction or the playlist state mutex while acquiring auth. Refresh may already own its sequence slot; cleanup never acquires or waits for that slot under auth. Release auth before provider work, renewal, refresh waits or sending a response. Aborted waits do not authorize cleanup.

The no-account refresh branch must make its refusal and cleanup under the same protected observation, not delete all rows after a prior `Bind` refusal. With no effective binding, the copy is unservable without decoding its timestamp or playlist payload; use SQLite-derived storage classes and lossless values for exact deletion and re-observation, including empty BLOBs. A zero-row delete followed by the same row is a local error, not a reason to retry indefinitely under the auth mutex. With a binding, malformed data remains a local read error. Keep existing fetch-failure guarantees for a prior usable copy and error/reporting behavior for true local faults. Setup's non-destructive observation is separate: it does not trigger this cleanup.

**Evidence and scope.** At `f8db88769864f3bab1e355c5ea5f3c59f9494b47`, `cmd/server/main.go` constructs disabled auth without opening a token store, and `internal/auth/service.go` marks disconnect in memory before durable token deletion. That revision's auth configuration is fixed for the process. The separate first-run candidate `a0e0ad50dc536f40df0b28d359e7a261ddb100b4` adds one-time activation under the same auth mutex. The cleanup rule preserves the existing retention behavior in both modes. It does not change refresh publication, permission to fetch, quota, or first-run completion.

## Consequences

- **Positive.** Opening any page with a playlist picker costs nothing; the observed 1-unit view spend and the ERROR lines at zero quota disappear. Route editing, Keeper playlist selection and Backtest work at zero quota and after a restart. Several pickers share one copy, so one refresh serves all three pages.
- **Negative.** One press is needed before first use, after this deploy, after reconnecting (even to the same Google account, because the authorization ID changes) and after 30 days. A playlist created or renamed on YouTube appears only after a refresh. One migration, one store and one endpoint are added.
- **Neutral.** ADR-005's page aggregation, "complete or nothing" and per-page accounting now apply to the refresh instead of to every GET. ADR-005's endpoint table and its "fetched live on editor open" consequence are superseded by this decision.
- **Compatibility.** The GET response gains `status` and `fetched_at`, and "not connected" changes from `502 not authenticated` to `200 not_connected`. ARS-001 records that this bundled, same-origin API has no external-client compatibility guarantee; the web client and `web/src/api/mock.ts` change in the same release.
- **Migration number.** Shipped as `033_saved_playlist_list` in v1.5.2. At the 2026-12-10 branch check, main ended at `032_run_dispatch_stop` and the playlist-capacity branch had no `033`; the former second-merge renumbering instruction is historical, not a current action.

## Designer questions

**Answered 2026-12-10 by the designer** in the admin interface design, “Playlist Pickers — Saved List and Explicit Refresh” (DD-21, [SC-008](../../design/scenarios/sc-008-choosing-a-playlist-from-the-saved-list.md)): one load/refresh line per editing surface; the absolute "as of" time; "Playlist {id}" with "(not in the list)" only when a loaded list lacks it; outcome copy for every refresh response; option E not adopted. Where that design differs from the recommendations below (the picker stays in place in "not loaded" instead of being replaced by the button; no tooltip), the design governs. The questions are kept as asked.

These change what the person sees. The architecture does not depend on their answers, but the picker changes in `RouteEditor.tsx` (delivery sheet and Backtest editor) and `SettingsView.tsx` (Keeper playlists) should not ship with invented copy. Recommendations are the architect's, not decisions.

- **D1. The load/refresh control.** Wording and placement in the delivery sheet, the Backtest editor and Keeper playlists. Is it one control per picker or one per sheet? Should it mention the quota cost? *Recommendation:* in `not_loaded`, replace the empty select with a button "Load my playlists from YouTube". In `loaded`, put a small "Refresh from YouTube" control beside the picker label. Mention the cost only in the tooltip or help text.
- **D2. Freshness.** Show the time of the saved copy? *Recommendation:* show "Playlists as of {date, time}" next to the refresh control when loaded.
- **D3. A saved target that is not in the list.** Today it is labelled "{id} (unavailable)". With a saved, possibly old list, or no list at all, "unavailable" may be false. *Recommendation:* when loaded, "{id} (not in your loaded list)". When not loaded or not connected, show the ID with no claim.
- **D4. Refresh outcomes.** Copy for `quota_exhausted` (in Yu's out-of-fuel vocabulary, perhaps with the reset time from the overview), `not_connected` (link to the account section) and failure. In every case the previous list stays selectable.
- **D5. Empty list and first use.** The empty state "No playlists found. Create a playlist on YouTube first." now needs a "then refresh" step. Also: is one press after connecting acceptable, or should Connect also load the list (option E)? *Recommendation:* keep the press.

## Confirmation

These are the implementation's obligations. See Status for the recorded verification and the follow-up below for the open refresh issue.

**Go, server and store** (fake provider that counts requests; real migrated SQLite):

- P1. GET with a loaded copy: `200 loaded`, same order, `fetched_at`; zero provider requests and zero ledger rows. Build the server with a provider that fails the test if called.
- P2. GET, connected, no copy: `200 not_loaded`, `playlists: []`, `fetched_at: null`; zero requests.
- P3. GET with no account and with auth not configured: `200 not_connected`; zero requests; no ERROR or WARN line.
- P4. GET with the local budget at zero and a loaded copy: `200 loaded`; zero requests.
- P5. 30-day boundary: served at `fetched_at + 30 d − 1 s`. At `+ 30 d`: `not_loaded`, and the row is deleted.
- P6. Account replacement (new authorization ID): `not_loaded`, old row deleted. After Disconnect: `not_connected`, row deleted.
- P7. Refresh success over at least 51 playlists on two pages: `200 loaded` in upstream order; exactly one ledger row per page; a later GET returns the new copy with no request.
- P8. Refresh with a later-page failure: `502`; previous copy unchanged and still returned by GET; earlier page row retained.
- P9. Refresh with the local budget exhausted: `429 quota_exhausted`; zero requests and zero ledger rows; copy unchanged; no ERROR line.
- P10. Refresh with YouTube `403 quotaExceeded`: `429 quota_exhausted`; one ledger row with category `quota` at 1 unit; copy unchanged; no ERROR line.
- P11. Refresh with no account: `409 not_connected`; zero requests.
- P12. Two concurrent refreshes, first page held open: one page sequence upstream; both return `200` with the same copy.
- P13. Store write failure after a successful fetch: `500`, one ERROR line, page rows retained, previous copy unchanged.
- P14. Startup deletes an expired copy and a copy of a non-current authorization.
- P15. **Disabled with retained credentials.** Seed migrated SQLite with A's retained token and an unexpired A list, then use the real disabled auth service. From a fresh fixture for each touch, assert startup cleanup removes the list; GET returns `200 not_connected` and removes it; refresh returns `409 not_connected` and removes it. The token row remains and all three paths make zero provider requests and record zero quota. With auth enabled and A still bound, GET keeps and serves the same fresh list. Also pause a real disconnect after its in-memory flag changes and before token deletion: GET must treat the list as unservable and remove it even though that token row remains.
- P16. **Replacement before cleanup.** Use barriers, a controlled clock and real migrated SQLite. Delay the cleanup before its protected decision after any preliminary A observation; accept B and save B's fresh list, then resume. Assert the picker returns B's list and leaves its exact row present, with no provider work caused by GET. In the reverse order, pause an A-held cleanup at the decision; show replacement cannot publish a new binding across that guard. Resume, then accept B and save the new list; it survives and the next GET serves it. Repeat the stale-fact case with an early no-account observation on the refresh refusal path; it must not delete B's row. Keep P5's exact expiry boundary and P6's obsolete-copy deletion as positive cleanup controls.

**Cleanup correction readiness:** the protected effect is implemented in `auth.Service.WithBinding` and `playlists.Service`'s local observation. P15–P16 have focused service and server tests with migrated SQLite and fake external providers, including controlled replacement orderings and a same-timestamp payload replacement. Independent review of the lock order, deletion paths and assembled product remains open. The previous P1–P14 evidence does not attest to this correction; unrelated setup and playlist preparation do not depend on that verification.

**Web (Vitest):**

- W1. Mounting the delivery sheet, the Backtest editor and Settings (connected and not connected) issues only `GET /api/playlists`, never the POST, including after Retry of a failed GET.
- W2. In `not_loaded`, activating the load control sends one POST and fills the picker from its response.
- W3. A `429` refresh keeps the previous list selectable and shows the quota message.
- W4. While a refresh is in flight the control is disabled; a double activation sends one POST.
- W5. A stored target with no loaded list is shown without "(unavailable)" (exact copy per D3).

**Composition (assembled binary, fake YouTube through ADR-001):** repeat the review's evidence. Open Settings, a delivery sheet and the Backtest editor: fake YouTube receives zero `playlists.list` requests and the ledger gains no rows. Press load: exactly one request per page. Set the budget to zero and press refresh: zero requests, `429`, no ERROR line in the server log.

**Follow-up for the architect (2026-12-10, from the independent review; not decided).** A dropped `POST /api/playlists/refresh` can be repeated by the browser or the ingress: under fault injection the reviewer saw 5 upstream refresh sequences for one press. Rule 6 only coalesces refreshes that overlap in time. A short server-side reuse of a refresh that has just succeeded would close this, but it changes rule 6 and needs a decision.

**Revisit when:** the user finds the explicit press too much friction (consider option E); several accounts or replicas are supported (the copy and the single-flight rule assume one process and one account); YouTube changes the Authorized Data retention rule; or a new feature needs playlist titles outside a picker.

## Open risks

- **Retention playlists store titles indefinitely.** The existing `retention_playlist.playlist_name` column (migration 001) keeps a YouTube playlist title with no 30-day limit. This predates this decision and is outside it. Route to the owner of ARD-002's compliance questions. Not blocking. *Addressed 2026-12-11 (proposed, not implemented):* [ARD-012](../design/ard-012-channel-figures-and-keeper-keep-signal.md) and [ARS-022](../spec/ars-022-channel-figures-and-keeper-playlists.md) §2.2 move the designations to `keeper_playlist`, which has no title column, and drop `retention_playlist`. Keeper names are shown from this saved list.
- **Deletion happens on the next touch.** If the process runs for a long time after a copy expires and nobody opens a picker, the expired row stays in the database until the next GET, refresh or restart. It is never served. This matches ARD-002's handling of expired Store A metadata (not used after expiry). If the compliance owner requires deletion within a fixed time, add the check to an existing periodic job.
- **The designer questions block the UI wording, not the backend.** Answered 2026-12-10 (see [Designer questions](#designer-questions)).

## Depends on

- [ADR-005 — Complete `GET /api/playlists` Listing](adr-005-playlist-listing-endpoint.md): page aggregation and per-page accounting, now applied to refresh.
- [ADR-032 — Read Adapter Owns Actual-Call Accounting](adr-032-read-adapter-owns-actual-call-accounting.md) and [ADR-033 — Atomic Quota Admission and Single-Attempt Transport](adr-033-atomic-quota-admission-and-single-attempt-transport.md): unchanged accounting and admission for refresh pages.
- [ARS-012 — Run Quota Stop and Refused-Call Charging](../spec/ars-012-provider-quota-stop-pacific-reset.md): 1-unit charge for a provider quota refusal; the picker is outside run scope.
- [ARS-021 — Authorization State, Dispatch and Send Guard](../spec/ars-021-authorization-state-dispatch-and-send-guard.md): authorization binding and identity.
- [ARD-002 — YouTube API Compliance Analysis](../design/ard-002-yuhaul-youtube-compliance.md): the 30-day limit.

## Derived from

- [Anchor — YouTube Subscription Discovery & Routing](../../anchors/youtube-discovery-routing.md)
- [Depot Board redesign](../../design/design-spec/depot-board-redesign.md) §9.4 (the General's 2026-12-10 rule)
- [Admin Interface Design Specification](../../design/design-spec/yuhaul-admin-ui-design.md) §Route Editor
- [OC-001 — YouTube API Quota and Failure Semantics](../../requirements/obligation-contracts/oc-001-youtube-api-quota-and-failure-semantics.md)
