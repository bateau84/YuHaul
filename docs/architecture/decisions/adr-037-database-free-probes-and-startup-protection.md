---
type: decision
title: ADR-037 — Database-Free Probes, a Startup Probe and Safe Timing Diagnostics
description: The Deployment's startup, liveness and readiness probes use the database-free GET /api/version, the startup probe allows a 300 s pre-listen budget, and startup stages and slow overviews are logged with safe fields.
tags: [architecture, kubernetes, probes, startup, availability, diagnostics, observability]
timestamp: 2026-12-11T00:00:00Z
---

**Status:** accepted technical contract. Implemented on branch `fix/health-probes-timing-diagnostics` from `origin/main` 7fee2be, independent review pending. Operator conformance (cluster dry-run, a real rollout) is **not** done and nothing here authorizes a deploy. It supersedes only the probe sentence of [ADR-036](adr-036-asynchronous-startup-resume-and-shutdown-interruption.md) §6 and that ADR's required test 9, and (2026-12-11) narrows ADR-036's test for a cancelled classification to the shared interrupted-stage rule in §3; everything else in ADR-036 stands. The §3 amendment for the 1.5.2 startup incident, including the exit-status rule and V7, is implemented in PR #24 (`a857200`, `e245b20`) and passed independent review.

Production run 72 was restarted by a kubelet liveness failure, not by the application. The deployed liveness and readiness probes called `GET /api/overview`, a database-backed handler, with a 1 s timeout and no startup probe. The process builds or repairs the title search index before it listens (video-search ARS-020 §10.4), which took 52.6 s in production. The overview handler reads the run, error and deferred lists, and can be slow or fail for reasons unrelated to whether the process is alive. A probe that depends on all of that turns a slow database or a quota defect into a restart.

For example, a release changes the title key version, so the next start rebuilds the whole search index and needs about 50 s before it listens. With the old manifest the kubelet starts probing after 10 s and refuses three times within about 70 s, so it can kill a container that was only busy. With this decision the startup probe tolerates up to 300 s of that work, and afterwards liveness only asks "does the process answer", so a slow overview can no longer restart it.

## Derived from

- [ADR-036](adr-036-asynchronous-startup-resume-and-shutdown-interruption.md) §1 (classification before listen, background resume) and §6 (grace period, `Recreate`).
- [ADR-034](adr-034-startup-recovery-for-guarded-production-runs.md): one owner process; the container restart terminates the old process first.
- [Video-search ARS-020](../spec/ars-020-video-search-api-and-queries.md) §10.4: the title search index is complete before any worker or listener starts.
- Loom Action `b820f6ca-88c9-4f0f-a28a-a58a88060612`: incident diagnosis `e5c35130-2405-4f90-8e34-e18e76ff23ad` and architecture decision `9c6d4810-2683-46fd-a352-0eb4f17a1ea7`.

## Decision

### 1. Probes

All three probes use `GET /api/version` on the container port `http`. The handler (`internal/buildinfo`) returns static JSON with `Cache-Control: no-store`; its import graph is the standard library only. It depends on no database, quota, queue, authorization, provider or pipeline code, so it answers whenever the process can accept and serve a connection. No new endpoint is added.

| Probe | `periodSeconds` | `timeoutSeconds` | `failureThreshold` | Effect |
|---|---|---|---|---|
| `startupProbe` | 5 | 2 | 60 | 300 s of tolerated failures; liveness and readiness are disabled until it succeeds |
| `livenessProbe` | 30 | 5 | 3 | restart after about 90 s of an unresponsive process |
| `readinessProbe` | 10 | 5 | 3 | unready after about 30 s of an unresponsive process |

No probe sets `initialDelaySeconds`; the startup probe replaces it. The exact YAML is `k8s/deployment.yaml`.

**300 s is the configured Kubernetes budget, not the exact earliest kill time.** It is `failureThreshold` × `periodSeconds`; the kubelet's real timing adds probe timeouts and scheduling jitter. The value was chosen so the budget covers the observed work with margin: production start to listen was 52.6 s, which is about 2.4 to 4.4 times the local existing-index start (11.9 to 22.0 s); a local fresh index backfill took up to 47.2 s, which at those factors is about 113 to 208 s; the startup optimize may run up to the 60 s gate in video-search ARS-020. A title-key version change makes a full rebuild an expected release event. The cost is that a hang before the listener opens is detected after about 5 minutes. A `Recreate` rollout already accepts downtime, so this is the cheaper side of the trade.

### 2. What readiness does not check

Readiness deliberately has no database check. There is one replica, so an unready Pod routes nowhere: a readiness probe that fails when the database is slow would convert slowness into a total outage with nothing to fall back to. The index-before-serving guarantee does not need a probe either: the listener opens only after the index is built, so a successful probe already implies it.

**Accepted consequence:** a wedge confined to the database connection pool, with a process that still answers `/api/version`, is not restarted automatically. It is detected through the slow-overview log (§4), not by Kubernetes.

### 3. Startup timing

`cmd/server` logs one INFO line `startup stage finished` after each stage that precedes the listener:

| `stage` | Ends when | Extra field |
|---|---|---|
| `open_database` | `store.Open` (including migrations) returns | none |
| `prepare_search_index` | `metadata.PrepareSearchIndex` returns | none |
| `startup_classification` | `BeginStartupRecovery` returns | `recovered_runs` (count) |

Each line has `stage`, `duration_ms` (the stage) and `since_start_ms` (since `main` began). The `starting http server` line also carries `since_start_ms`. Only fixed names, whole milliseconds and a count are logged. A failed stage logs its existing error and no stage line. `since_start_ms` does not include container creation, image pull or the time before `main` begins. The existing `title search index ready` line is unchanged.

**Amendment (1.5.2 startup incident):** a stage killed before it returned left no line, and signal receipt was not logged, so a kill during startup could not be placed. Therefore:

- Each stage also logs INFO `startup stage started` (`stage`, `since_start_ms`) before it runs.
- `main` logs the moment SIGINT or SIGTERM arrives, from the signal goroutine, so the line appears even if the running stage never returns. During a stage it is WARN `startup interrupted` with `stage`, `signal` (`SIGTERM`, `SIGINT`), `stage_elapsed_ms` and `since_start_ms`; otherwise INFO `shutdown signal received` with `signal` and `since_start_ms`. The `shutting down` line carries `signal`.
- **Exit status of an interrupted stage (decided 2026-12-11).** A pre-listen stage (`open_database`, `prepare_search_index`, `startup_classification`) that returns an error is *interrupted*, not failed, only when both hold: the signal context is cancelled (`ctx.Err() != nil`) **and** the error is that cancellation (`errors.Is(err, context.Canceled)`). An interrupted stage logs no ERROR line (the WARN `startup interrupted` line already names it) and `main` returns, so the process exits **0**. Any other error keeps its ERROR line and exit status **1**, even when a signal arrived during the stage. The same test replaces the bare `ctx.Err() != nil` check that ADR-036 introduced for classification; its `shutdown during startup classification` INFO line and exit 0 are unchanged. The installed SQLite driver (`modernc.org/sqlite` v1.58.0, `stmt.go`) returns `ctx.Err()` for a statement it interrupted, and the reconcile's batch loop and yield return `ctx.Err()`, so a real interruption normally satisfies the test when callers wrap with `%w`. **Known exception:** if SIGTERM lands just before a `*sql.Tx` commits, `database/sql` rolls the transaction back (`Tx.awaitDone`) and `Commit()` returns `sql.ErrTxDone`, not `context.Canceled`. In that narrow window classification (`startup_recovery.go`) or the route-identity backfill in `store.Open` (`route_identity.go`) logs an ERROR and exits 1. The WARN `startup interrupted` line is still logged first, no data is affected (the transaction rolled back), and the container restarts either way. Whether to treat `sql.ErrTxDone` after a signal as an interruption is an open follow-up for the architect.
- While `prepare_search_index` reconciles, INFO `title search reconcile progress` is logged at most every 10 s with `phase` (`fts_orphans`, `doc_check`, `add_missing`, `done`), `batches`, `added`, `purged`, `orphans_removed`, `lock_wait_ms` and `held_ms` (cumulative time waiting for and holding the write lock) and `elapsed_ms`. A slow scan grows `held_ms`; contention grows `lock_wait_ms`. A reconcile shorter than 10 s logs none. `held_ms + lock_wait_ms` does not include the deliberate pause between batches (about half of each hold, 1 to 20 ms per batch, ARS-020 §10.5), so `elapsed_ms` minus both is mostly that pause. No separate field is logged for it because it is derivable and bounded.

The same field rules apply: fixed names, whole milliseconds and counts only.

**Why exit 0 for an interrupted stage.** A shutdown signal is a requested stop, and every stage leaves safe state when cancelled: migrations and classification roll back or commit, and committed reconcile batches stay valid (ARS-020 §10.4). Exit 0 matches the existing graceful-shutdown exit and ADR-036's cancelled classification, so every handled SIGTERM ends the same way. In Kubernetes the Deployment's `restartPolicy` is `Always`, so the container restarts and the startup probe and back-off behave exactly as with exit 1; only `lastState.terminated` changes from `reason: Error, exitCode: 1` to `reason: Completed, exitCode: 0`. The operator signals for a startup kill are the WARN `startup interrupted` line and the kubelet's `Killing`/`Unhealthy` events, not the exit code. Alternatives considered:

| Option | Why not |
|---|---|
| Exit 1 with the ERROR line (the earlier behaviour for open and prepare) | Reports a requested stop as a failure, and the ERROR line carries a bare `context canceled` that hides the real question (why the stage was slow). |
| Exit 143 (128 + SIGTERM) | Distinguishes the case in `lastState`, but would make startup differ from the post-listen shutdown and classification, which exit 0; nothing in this deployment reads the exit code. |
| Treat any error after a signal as interrupted (`ctx.Err() != nil` alone) | A genuine migration or reconcile fault that coincides with the signal would disappear without an ERROR line. The next start would usually repeat it, but a one-off fault would leave no trace. |

### 4. Slow overview

`handleOverview` writes one WARN `overview slow` when the handler took at least **500 ms** in total. 500 ms is an engineering diagnostic threshold, set well above the local p99 of about 40 ms; it is not a product latency promise. Fields: `outcome` (`ok`, `error` or `client_aborted`), `total_ms` (including the response write), `provider_ms` and `projection_ms` (the run-control projection of `last_run`). Once the provider has answered, whatever the outcome, also `list_runs_ms`, `quota_budget_ms`, `active_errors_ms`, `pending_deferred_ms` and the list sizes `runs`, `active_errors`, `pending_deferred`. The outcome covers the whole handler: `client_aborted` when the request context ended (during the provider, during projection or while writing), in which case nothing more is written; `error` for a provider failure or a response write that failed while the client was still connected; otherwise `ok`. The write error text is never in this line.

The step timings travel from the provider to the handler in `Overview.Timings`, a field tagged `json:"-"`, so the response body is byte-identical with or without it. The existing ERROR line for a failed overview and the DEBUG line for a client abort are unchanged. Only fixed names, whole milliseconds and counts are logged: no identifier, title, path, token, SQL or error text.

## Preserved

- One replica, `strategy: Recreate` and `terminationGracePeriodSeconds: 60` are unchanged.
- The title search index is built before the listener opens, and classification precedes the listener ([ADR-036](adr-036-asynchronous-startup-resume-and-shutdown-interruption.md) §1); resume stays asynchronous behind the producer gate.
- No probe depends on the database, quota, queue or provider.
- ADR-034's single owner: a probe-triggered restart terminates the old process before the new one starts.

## Alternatives rejected

| Option | Why not |
|---|---|
| A dedicated `/healthz` | Only a naming gain over `/api/version`; the same guarantee is enforced by the dependency test below. |
| A readiness probe that pings the database | With one replica it turns slowness into a total outage. Index-before-serving is already enforced by listener ordering. |
| Keep `/api/overview` and only add a startup probe | Liveness would still restart the process on a slow or failing overview; the overview also returned 500 after a quota expiry defect. |
| A shorter startup budget (120 s) | Does not reliably cover a fresh index backfill at the observed production factor (about 113 to 208 s). |

## Required tests

| ID | Check | Location |
|---|---|---|
| V1 | The probe YAML is the exact block above, no probe uses `/api/overview` or `initialDelaySeconds`, the startup window is at least 300 s, and `Recreate`, one replica and a grace period of at least 60 s hold. | `cmd/server/manifest_test.go` |
| V2 | `go list -deps` of `internal/buildinfo` contains no `database/sql`, SQLite driver or `internal/...` package. | `internal/buildinfo/buildinfo_test.go` |
| V3 | In the real server process, `GET /api/version` answers 200 in under 1 s, 20 times, while another connection holds `BEGIN IMMEDIATE` for 5 s and the overview hangs, and again while the overview fails. | `cmd/server/probe_composition_integration_test.go` (`-tags=integration`) |
| V4 | The real server logs the three stage lines in order, then the listener line, with only the allowed keys and whole-number values, non-decreasing `since_start_ms`, and `recovered_runs` equal to the seeded count. A unit test covers the line builder. | `cmd/server/probe_composition_integration_test.go`, `cmd/server/startup_timing_test.go` |
| V5 | At or above the threshold, one WARN with only the allowed keys; below it, none; the `error` and `client_aborted` outcomes, including a disconnect during projection and a failed response write; the response body carries no timing and equals the body without it. | `internal/server/overview_slow_test.go` |
| V6 | The existing source-order test (`prepare_search_index_order_test.go`), startup composition tests and ADR-036 tests stay green. The order test now also accepts the startup timing statements between `store.Open` and `PrepareSearchIndex`, and nothing else. | `cmd/server/` |
| V7 | For each pre-listen stage: an error that is the signal's cancellation logs no ERROR line and `main` exits 0; a non-cancellation error returned after the signal context was cancelled logs the stage's ERROR line and exits 1. A unit test of the shared predicate covers both, and `TestSigtermDuringClassificationExitsAndNextStartClassifiesOnce` stays green. | `cmd/server/startup_timing_test.go`, `cmd/server/startup_composition_integration_test.go` |

## Not proven

- **Operator conformance:** `kubeconform` or a server-side dry run of the manifest, and a real rollout that shows no `Unhealthy` or `Killing` event during startup, `restartCount` 0, and the logged `since_start_ms` at listen. Revisit the 300 s window if `since_start_ms` at listen exceeds 150 s.
- **The kubelet's real timing** around the 300 s budget.
- **The production cause of the slow overview.** The handler loads the full run, error and deferred lists only to count them; it was reproduced above 1 s locally under a large queue or an expired quota override with a writer, but the production bottleneck is unresolved. The new log fields exist to find it. Reducing that cost is separate work.
- **Migration and reconcile kill-convergence** after a kill during startup is not re-verified: reconcile batches commit, so progress survives a kill, but migration convergence is [unverified].
- The quota GET defect that returns 500 after a reset expires is a separate fix and is not changed here.
