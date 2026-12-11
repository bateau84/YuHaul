---
type: decision
title: ADR-041 — Terms and Privacy Agreement Gate
description: The server ships the terms of use and privacy policy, uses the SHA-256 of their text as the policy version, records each agreement in an append-only table, and blocks the API, the scheduler, startup resume and keeper checks until the owner has agreed to the current version.
tags: [architecture, decision, yuhaul, compliance, privacy, terms-of-service, youtube-policy, scheduler]
timestamp: 2026-12-11T00:00:00Z
---

**Status:** proposed 2026-12-11; revised the same day after critic review of `a28adab`: slot handling made exact, keeper loop separated, and covered data uses declared and enforced. Not implemented. The policy and terms text is for the owner and the designer to write ([BR-047](../../requirements/requirements/br-047-terms-of-use-and-privacy-policy.md) Status). This decision does not depend on its wording, but no release may ship the gate with placeholder text. Exact contract in [ARS-023](../spec/ars-023-terms-and-privacy-agreement.md).

## Decision

The terms of use and the privacy policy are two Markdown files embedded in the server binary, with a small metadata file: the human label ("version 1.1"), the effective date, the agreement screen's summary and the change notes. Their **policy version** is the SHA-256 of all three, so any change to the texts, the summary or the label is a new version. The label is what the owner sees; the hash is what the server compares. An agreement is one row (`policy_version`, `agreed_at`) in an append-only table. The agreement is **current** when the latest row's version equals the shipped version. Until it is current:

- every `/api/` request answers `403 agreement_required`, except `GET /api/version`, `GET /api/legal` (the texts and the agreement state) and `POST /api/legal/agreement`;
- the scheduler starts no scheduled run. A due slot is marked handled first and then dropped, not saved for later ([ARS-023](../spec/ars-023-terms-and-privacy-agreement.md) §3.4, for both the current scheduler and PR #22's);
- the keeper loop starts no keeper check (it still clears expired item counts);
- startup resume of interrupted production runs waits (the producer gate stays closed, as it does today until resume finishes).

When the owner agrees, the server records the row and opens the gate for the rest of the process's life. The version cannot change while the process runs, because the texts are compiled in.

**Main reason.** It enforces BR-047 AC2 and AC5 at the boundaries that start work, from authoritative state, and a text change can never be shown under an old agreement.

**Price.** Every text change, even a typo fix, asks the owner to agree again. An upgraded installation does nothing on schedule until the owner opens YuHaul and agrees once ([BR-047](../../requirements/requirements/br-047-terms-of-use-and-privacy-policy.md) accepts this cost). A run interrupted by the upgrade deploy resumes only after agreement.

**Example.** Version 1.6 ships the policy with hash `9f2c…`. The schedule is enabled. At 03:00 the scheduler finds the 03:00 slot due, marks it handled, finds no current agreement, logs one INFO line ("scheduled run skipped, agreement required") and starts nothing. At 08:15 the owner opens YuHaul and sees only the agreement screen. The screen's request to `GET /api/overview` got `403 agreement_required`. The owner reads both documents and agrees. `POST /api/legal/agreement {"policy_version":"9f2c…"}` records the row. The 08:16 tick starts nothing, because the 03:00 slot was already handled and dropped, and the next slot runs as usual. Version 1.7 adds keeper checks and their paragraph to the policy. After that deploy the hash differs, and nothing runs until the owner agrees again. So keeper checks cannot start under a policy that does not mention them (AC5). This is also enforced in code: `policy.json` declares the data uses it covers (`covers`), and the keeper checker refuses to start unless the agreed version lists `keeper_playlists`. A text that forgot the paragraph but kept the flag would pass this check, so the review of the text against AC4 remains the owner's.

## Problem

BR-047 AC2: before the owner has agreed to the current privacy policy, no feature can be used, no account connected, nothing changed or started from the interface, and no scheduled run started. The agreement records version and time and survives restarts. AC5: a new data use starts only after agreement to a policy that covers it. Nothing in the codebase gates features today. Source read 2026-12-11: the HTTP root is assembled in `cmd/server/main.go:283–289`; the scheduler starts runs from `Scheduler.tick` (`internal/scheduler/scheduler.go:140–181`); startup resume runs in one goroutine before `openProducers` (`cmd/server/main.go:313–326`).

## Decision drivers

1. Deterministic enforcement at every place that starts work, not a client-side screen alone.
2. The agreed text is exactly the text shown.
3. No new failure path in the middle of a run.
4. Small: one table, one middleware, two checks.

## Options and comparison

| Option | Mechanism | Fails on | Result |
|---|---|---|---|
| **A. Embedded texts, content-hash version, gates at HTTP, scheduler, startup resume, keeper check (chosen)** | Above. | Typo fixes need re-agreement. | Meets all drivers. |
| B. Same, with a hand-maintained version constant | A developer bumps a constant when the text changes. | A text change without a bump leaves the owner agreed to a text they never saw (driver 2). | Rejected. |
| C. Gate only in the web client | The SPA shows the agreement screen; the API stays open. | The scheduler still runs (AC2); any request bypasses it (driver 1). | Rejected. |
| D. Gate only at the YouTube dispatch boundary | Refuse every YouTube request without agreement. | The interface still shows data pages (AC2); runs already started would fail mid-way (driver 3). | Rejected as the main gate. It is not added as a second gate either: the work-starting gates make it unreachable, and it would add a new failure class to every caller. |
| E. Per-data-use consents | Record agreement per use (keeper checks, routing…). | AC2 requires agreement to the whole current policy anyway; more state for no requirement. | Rejected. |

**Startup resume (accepted by the owner as the default, 2026-12-11; first written as a reading to confirm).** AC2 names scheduled processing. Its specification choice says that it gates scheduled runs "because it is a feature acting for the user". Resuming an interrupted run at startup is the same kind of work, done without a new request by the owner, so it waits too. The owner accepted this on 2026-12-11: interrupted runs wait until agreement.

## Consequences

- **Positive.** One place answers "may YuHaul act?". Later uses of data (keeper checks first) are automatically gated by their policy change. The texts are versioned with the code that does what they describe.
- **Negative.** The web client must handle `403 agreement_required` from any call by showing the agreement screen. Policy text changes need care, because each one asks for agreement again.
- **Operational.** On upgrade, scheduled runs and interrupted-run resume wait for the owner. The agreement screen says why (BR-047 AC2; copy by the designer).
- **Follow-ups not made harder.** A future "withdraw agreement" or data-deletion request (§III.D.2.c, §III.E.4.g) adds a state the gate already reads. Today agreement cannot be withdrawn, because no requirement asks for it.

## Confirmation

- ARS-023 §6 tests A1–A12 (A11 slot handling, A12 coverage): exempt paths, 403 on every other path including `/api/auth/initiate`; version mismatch `409`; persistence across restart; scheduler skip and INFO line; startup resume waits and then resumes; shutdown while waiting leaves the run `interrupted`; text change ⇒ new version ⇒ gate closed.
- Composition (assembled binary): before agreement, fake YouTube receives zero requests while a schedule is enabled and an interrupted run exists; after agreement, the run resumes and the next scheduled firing runs.
- **Revisit when:** the owner wants typo fixes without re-agreement (then version only a semantic part of the text); several users or accounts are supported; a requirement adds withdrawal of agreement.

## Satisfies

- [BR-047 — Terms of Use and Privacy Policy](../../requirements/requirements/br-047-terms-of-use-and-privacy-policy.md) AC2 and AC5. AC1, AC3 and AC4 are satisfied by the texts and the interface (owner and designer); the server serves the texts (ARS-023).

## Derived from

- [BR-047 — Terms of Use and Privacy Policy](../../requirements/requirements/br-047-terms-of-use-and-privacy-policy.md)
- [ARD-012 — Channel Figures and the Keeper-Playlist Keep Signal](../design/ard-012-channel-figures-and-keeper-keep-signal.md)

## Depends on

- [ADR-036 — Asynchronous Startup Resume and Shutdown Interruption](adr-036-asynchronous-startup-resume-and-shutdown-interruption.md)
- [ADR-037 — Database-Free Probes and Startup Protection](adr-037-database-free-probes-and-startup-protection.md)
