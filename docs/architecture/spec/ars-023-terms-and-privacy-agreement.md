---
type: specification
title: ARS-023 — Terms and Privacy Agreement
description: Exact contract for the shipped terms and privacy texts, their content-hash policy version, the append-only agreement record, the legal endpoints, the API gate with its exemptions, and the scheduler, startup-resume and keeper-check waits.
tags: [architecture, specification, yuhaul, compliance, privacy, terms-of-service, api, scheduler]
timestamp: 2026-12-11T00:00:00Z
---

**Status:** proposed 2026-12-11, revised the same day after critic review of `a28adab` (findings 3, 9, 10). Not implemented. Realizes [ADR-041](../decisions/adr-041-terms-and-privacy-agreement-gate.md). The texts are for the owner and the designer; this contract does not depend on their wording.

## 1. Purpose and scope

The server and the web client must agree on which text the owner agreed to and what happens before that. Example: the server ships policy version `9f2c…`; the stored agreement is for `41aa…`. `GET /api/overview` answers `403 {"error":"agreement_required","current_version":"9f2c…"}`; the client shows the agreement screen with the texts from `GET /api/legal`; the owner agrees; `POST /api/legal/agreement {"policy_version":"9f2c…"}` answers `200`, and the same overview request now succeeds.

Out of scope: the texts, the screens and links (BR-047 AC1, AC3, AC4; designer), and withdrawal of agreement (no requirement).

## 2. Documents and version

- Three UTF-8 files embedded in the binary with `go:embed`:
  - `internal/legal/terms.md` and `internal/legal/privacy.md`, Markdown;
  - `internal/legal/policy.json`, `{"label": "1.1", "effective_date": "2027-01-10", "covers": ["youtube_routing", "keeper_playlists"], "summary": ["…"], "change_notes": ["…"]}`. `label` is the human version the agreement screen shows ("version {v}"). `summary` is the agreement screen's "In short" list. `change_notes` is the "What changed" list shown to an owner who agreed to an earlier version, and it may be empty. `covers` declares which data uses this policy version describes, from a closed set defined in code: `youtube_routing` (subscriptions, discovery, routing, playlist additions, run history and statistics) and `keeper_playlists` (reading the keeper playlists and storing counted marks, [ARS-022](ars-022-channel-figures-and-keeper-playlists.md)). A new data use adds a new identifier in the same change that adds the use. Startup fails if `covers` contains an unknown identifier. The designer's [Terms of Use, Privacy Policy and Agreement](../../design/design-spec/yuhaul-admin-ui-design.md) section owns their wording.
- `policy_version` = lowercase hex SHA-256 over the three files, each framed as `name || "\n" || len || "\n" || bytes`, in the order `terms.md`, `privacy.md`, `policy.json`. `len` is the decimal byte length, which keeps the concatenation unambiguous. The version is computed once at startup. Because the summary and the label are inside the hash, the owner agrees to exactly what the screen shows. A text change without a new `label` still makes a new version; a unit test fails the build when `policy_version` changes while `label` does not, so the human label cannot fall behind.
- The web client renders the Markdown without passing raw HTML through; links open as ordinary links.

## 3. Gate

### 3.1 State

Migration "policy agreement" (WP3, number assigned at integration):

```sql
CREATE TABLE policy_agreement (
    id             INTEGER PRIMARY KEY AUTOINCREMENT,
    policy_version TEXT NOT NULL CHECK (length(policy_version) = 64),
    agreed_at      TEXT NOT NULL
);
```

Append-only: no update and no delete. **Current** means the row with the highest `id` has `policy_version` equal to the shipped version. `legal.Gate` loads this once at startup, before the HTTP listener starts and before startup resume or the scheduler. It keeps it in memory: an atomic flag plus a channel that is closed when the flag turns true. The flag only changes from false to true within a process.

**Coverage (BR-047 AC5 in code, critic finding 9).** `legal.Gate.Covers(use)` is true only when the agreement is current and the shipped `policy.json` lists `use` in `covers`. Because only the current shipped version can be agreed (§3.2), the agreed version and the shipped version are the same file. Every component that performs a declared data use asks `Covers` before it starts. Today that means the keeper checker (`keeper_playlists`); the HTTP gate and the run starters are covered by `youtube_routing`, which the first policy version must list. A build that ships keeper checks with a policy that does not list `keeper_playlists` makes no keeper request, even after agreement.

### 3.2 HTTP

A middleware wraps the root handler for every path that starts with `/api/`, including `/api/auth/…`, `/api/account…` and the run SSE stream. Static SPA files are not gated, so the agreement screen can load.

| Request | Before agreement | After agreement |
|---|---|---|
| `GET /api/version` | Served | Served |
| `GET /api/legal` | Served | Served |
| `POST /api/legal/agreement` | Served | Served |
| Any other `/api/` request | `403 {"error":"agreement_required","current_version":"<hex>"}`; handler not called | Served |

`GET /api/legal` → `200`:

```json
{
  "current_version": "9f2c…",
  "label": "1.1", "effective_date": "2027-01-10",
  "summary": ["…"], "change_notes": ["…"],
  "terms":   {"markdown": "…"},
  "privacy": {"markdown": "…"},
  "agreement": {"agreed_version": "41aa…", "agreed_at": "…", "current": false},
  "scheduled_runs_waiting": true
}
```

`agreement` fields are `null` when no row exists. `agreement.agreed_label` gives the label of the agreed version when it is the current one, else `null`: the server keeps no texts of earlier versions. `scheduled_runs_waiting` is true when the agreement is not current and the saved schedule is enabled.

`POST /api/legal/agreement` with body `{"policy_version": "<hex>"}`:

| Condition | Response |
|---|---|
| Body missing or malformed | `400 {"error":"invalid_request"}` |
| Version differs from the shipped version | `409 {"error":"version_mismatch","current_version":"<hex>"}`; nothing written |
| Already current with this version | `200` with the `agreement` object; no new row |
| Otherwise | Insert the row (`agreed_at = now`), then open the gate; `200` with the `agreement` object |

The row is committed before the gate opens. A crash between the two leaves the row, and the next start loads it as current.

### 3.3 Work starters

| Starter | Behavior before agreement |
|---|---|
| Scheduler tick (`internal/scheduler`) | Starts no scheduled run; see §3.4 for exactly how a due slot is consumed. |
| Keeper loop ([ARS-022](ars-022-channel-figures-and-keeper-playlists.md) §3.2) | Starts no keeper check (needs `Covers("keeper_playlists")`); still clears 30-day-old item counts. |
| Startup resume (`cmd/server/main.go`, the background goroutine) | Calls `gate.Wait(ctx)` before `pl.ResumeRecovered`. If `ctx` ends first, it returns without resuming: the runs stay `interrupted` and the producers stay closed, which is the existing shutdown path ([ADR-036](../decisions/adr-036-asynchronous-startup-resume-and-shutdown-interruption.md)). |
| Manual keeper check | Unreachable before agreement (HTTP gate); after agreement it still needs `Covers("keeper_playlists")` (`409 not_covered_by_policy`). |
| Run Now, dry run, replay, backtest, Stop, Discard, re-queue, corpus import, playlist refresh, Connect | Unreachable: HTTP gate. |

### 3.4 Scheduled slots while agreement is pending (critic finding 3)

The rule is the same for both scheduler versions. On `origin/main` (`686d426`), the scheduler remembers its last firing in `lastFiring`. PR #22 (`fix/scheduler-restart-catch-up`, in review) instead derives due slots from the run history and remembers the newest acted-on slot in the in-memory `handledSlot`, under [BR-016](../../requirements/requirements/br-016-configurable-scheduled-runs.md) AC4 as amended on that branch.

1. The agreement check runs **after** the scheduler has found a due slot and marked it handled (setting `handledSlot` on PR #22, or `lastFiring = now` on `686d426`), and **before** any catch-up, active-run or quota check and before `StartRun`. If the agreement is not current, the tick returns. The slot counts as handled and is **dropped**, like a catch-up dropped under BR-016 AC4(d). It is not saved for later. One INFO line is written, "scheduler: scheduled run skipped, agreement required", with `cause` (`slot` or `catch_up`) and `slot`. This replaces the earlier sentence in this specification and ADR-041 (`a28adab`), "the firing is not saved for later", which neither scheduler version guarantees on its own. On `686d426`, for example, returning before `lastFiring` is set would make the same slot fire on the first tick after agreement. Marking the slot handled first is what makes the drop true.
2. **Agreeing later in the same process** starts nothing at once. The next slot after agreement runs as usual.
3. **A slot missed across a restart while agreement is pending.** On PR #22, the first tick after start finds the missed slot as a catch-up (BR-016 AC4(a)) and drops it under rule 1. `handledSlot` is in memory, so if the process restarts again, BR-016 AC4 decides again from the run history: while agreement is still pending, the catch-up is dropped again. If the owner has agreed before that restart, at most one catch-up starts, as AC4 allows for any missed time. On `686d426` there is no catch-up logic, and the first tick's behavior is unchanged by this specification.
4. **Integration.** Whichever of `fix/channel-advisories` (WP3) and `fix/scheduler-restart-catch-up` merges second places the agreement check at the point rule 1 names, in the scheduler as it then stands. Test A11 is written against the merged scheduler.

## 4. Coverage and failure behavior

- The agreement read at startup fails (database error): startup fails like any other startup read (ADR-037 startup protection). The server does not start with an unknown gate state.
- The insert fails: `500`, one ERROR line, and the gate stays closed.
- Two concurrent agreement requests for the current version: at most two rows, both valid. Current is unaffected.
- The texts change between the client's `GET` and `POST` (a deploy in between): `409 version_mismatch`; the client fetches again.

## 5. Security and compatibility

- No secret is involved. The endpoints sit behind ingress BasicAuth (ADR-010) like the rest of the API.
- A client that ignores `403 agreement_required` can do nothing, because the server enforces the gate.
- Deploying this release closes the gate on an existing installation until the owner agrees once (BR-047 AC2 accepts this). The WP3 coder adds an [upgrade note](../../user-docs/upgrade-notes.md) that says so, says that scheduled runs and the resume of interrupted runs wait, and gives the **recovery path** for an operator who cannot use the interface (for example, a broken agreement screen):
  1. `GET /api/legal` and read `current_version`;
  2. `POST /api/legal/agreement` with `{"policy_version":"<current_version>"}`, after reading the texts in the same response;
  3. expect `200` with `agreement.current: true`; a `409 version_mismatch` means a different build is serving, so repeat from step 1.

  Both calls go through the ingress BasicAuth like every other request. The note must also say that rolling back to a pre-WP3 image leaves the `policy_agreement` table unused but harmless.

## 6. Conformance verification

The coder owns these tests. None has been run.

- A1. Before agreement, each exempt route is served, and a sample covering every handler family answers `403` without calling the handler (runs, routes, analytics, settings, keepers, errors, deferred, videos, corpus, `/api/auth/initiate`, `/api/auth/status`, `/api/account`, SSE).
- A2. `POST` with a wrong version → `409`, no row. With the current version → `200`, one row; repeating it → `200`, still one row.
- A3. After agreement and a restart, the gate is open (the row is loaded).
- A4. Changing any embedded file changes `policy_version`, and the old agreement is no longer current (unit test over the hash function). A build whose `policy_version` differs from the recorded one in the test fixture while `label` is unchanged fails the label test.
- A5. Scheduler: with an enabled schedule and no agreement, a due firing starts no run and logs one INFO line. After agreement, the next due firing starts a run.
- A6. Startup with an interrupted run and no agreement: no provider request and the run stays `interrupted` until agreement, then it resumes. Shutdown while waiting leaves it `interrupted`, and the drain finishes within ADR-036's bound.
- A7. A keeper check is not started by the scheduler or by `POST /api/keepers/check` before agreement (the endpoint answers `403`).
- A8. Before agreement, an assembled binary with fake YouTube receives zero requests while a schedule is enabled and an interrupted run exists.
- A9. `GET /api/legal` reports `scheduled_runs_waiting` correctly for an enabled and a disabled schedule.
- A10. Web (Vitest): any `403 agreement_required` response routes to the agreement screen; the agreement screen sends the version it displayed.
- A11. Scheduler, controlled clock: with the schedule enabled and no agreement, a due slot is consumed and logged as skipped, and no run starts. Agreeing one minute later starts nothing until the next slot, which then runs. On the merged PR #22 scheduler, additionally: a slot missed while down is dropped as a catch-up on the first tick while agreement is pending.
- A12. Coverage: a `policy.json` without `keeper_playlists`, agreed → `Covers("keeper_playlists")` is false, the keeper loop makes no request and the manual check answers `409 not_covered_by_policy`. An unknown identifier in `covers` fails startup.

## Satisfies

- [BR-047 — Terms of Use and Privacy Policy](../../requirements/requirements/br-047-terms-of-use-and-privacy-policy.md) AC2, AC5

## Derived from

- [ADR-041 — Terms and Privacy Agreement Gate](../decisions/adr-041-terms-and-privacy-agreement-gate.md)

## Depends on

- [ADR-036 — Asynchronous Startup Resume and Shutdown Interruption](../decisions/adr-036-asynchronous-startup-resume-and-shutdown-interruption.md)
- [ADR-037 — Database-Free Probes and Startup Protection](../decisions/adr-037-database-free-probes-and-startup-protection.md)
