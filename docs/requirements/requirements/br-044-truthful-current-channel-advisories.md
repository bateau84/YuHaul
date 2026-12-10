---
type: requirement
title: BR-044 — Truthful and Current Channel Advisories
description: Every channel advisory rests on true, sufficient evidence for a stated window, disappears when its condition clears, and respects dismiss and ignore; channels without enough data are shown as not assessed
tags: [requirement, advisories, channels, statistics, user-authority, priority:MUST]
timestamp: 2026-12-10T00:00:00Z
---

# BR-044 — Truthful and Current Channel Advisories

**Status:** proposed 2026-12-10. Criteria not marked *pending* are derived from accepted authority (see Derived from) and are ready for realization. AC4's default value is pending owner decision D-4 in the [index](../index.md#open-questions). The conditions that trigger each advisory type are in [BR-045](br-045-low-usefulness-and-declining-yield-conditions.md).
**Priority:** MUST

**In plain words.** An advisory badge on a channel must mean something. It appears only when the channel's own numbers, counted over a stated period, actually meet the advisory's condition, and only when there are enough videos to judge. When the numbers stop meeting the condition, the badge goes away. "Dismiss" and "Ignore for 30 days" do what they say. A channel with too few videos to judge is shown as *not assessed*, not as healthy and not as a problem. For example, a channel with 3 discoveries this quarter gets no badge and says it has too little data; a channel flagged in October whose acceptance recovered in November loses its badge after the next counted run.

**Why this exists (2026-12-10).** On the owner's production Insights page every channel carried both "Low usefulness" and "Declining yield", including the best channels, so the badges carried no information. The diagnosis (debugger, `origin/main` `197c300`) found that the evidence was not true to what it claimed: a "retained" count equal to the routed count, lifetime counts labelled as 90 days, no minimum sample, and advisories that never went away. This requirement makes the accepted promise of *evidence-backed* advice (Anchor AC31, [BR-031](br-031-user-authority-over-policy-decisions.md)) observable.

## Statement

The system SHALL show a channel advisory only while the condition of its type ([BR-045](br-045-low-usefulness-and-declining-yield-conditions.md) for Low usefulness and Declining yield) holds for that channel on evidence that is measured, counted over the stated window and large enough to judge. It SHALL withdraw an advisory whose condition no longer holds, SHALL honour the user's dismiss and ignore choices, and SHALL show a channel that cannot be judged as not assessed rather than as healthy or flagged.

## Acceptance criteria

Applies to every channel advisory type, including High duplicate rate, unless a criterion names a type.

1. **Evidence states its true window.** Each shown advisory states the period its counts cover (start and end date) and every count and rate it relies on. Each count covers exactly that period. A lifetime count is never presented as a windowed count, and a period is never stated that the counts do not cover. Falsified by: an advisory saying "over 90 days" whose discovered count includes videos from runs older than 90 days.
2. **Only counted production evidence.** The counts behind advisories follow the Analytics rules of [BR-023](br-023-historical-statistics-over-time.md) AC10–AC13: only manual and scheduled runs with status completed, failed or stopped count; a run counts toward "discovered" only if its discovery finished; dry runs, replays and backtests never count. Runs are assigned to a period the same way as Analytics period statistics.
3. **Only measured signals.** An advisory condition that depends on a signal the system does not measure (for example retention, when [BR-022](br-022-user-retention-and-value-signals.md) has no accepted retention source) is not evaluated, and no advisory of that kind is shown. An unmeasured signal is never replaced by another count (such as routing successes) or by zero ([BR-022](br-022-user-retention-and-value-signals.md) AC7–AC8).
4. **Minimum sample.** A channel is assessed for an advisory type only when every window that type uses contains at least the minimum number of discovered videos. Below it, the channel gets no advisory of that type. The minimum is a setting the user can change; the system never changes it by itself ([BR-031](br-031-user-authority-over-policy-decisions.md) AC3–AC4). *Pending owner decision D-4: the default minimum (recommended 20 discovered videos per window). Until decided, the recommended value is the default; the owner may replace it.*
5. **Re-evaluated after each counted run.** After every production run that counts under AC2 reaches a terminal status, the system re-evaluates the advisories of every channel. What the Insights page shows after that reflects the latest evaluation. A run that does not count under AC2 neither creates nor withdraws an advisory.
6. **Withdrawal when the condition clears.** When an evaluation finds that a shown advisory's condition no longer holds, or the channel is no longer assessed under AC3–AC4, the advisory is withdrawn: its badge and card disappear. Withdrawal is not a dismiss: if the condition later holds again, a new advisory may appear. Falsified by: a badge still shown after a counted run whose evaluation no longer meets the condition.
7. **Dismiss.** A dismissed advisory and its badge disappear at once and do not reappear while the condition keeps holding. Only after an evaluation has found the condition cleared (AC6) and a later evaluation finds it holding again may a new advisory of that type appear for that channel.
8. **Ignore for 30 days.** An ignored advisory and its badge disappear at once for 30 days. At the first evaluation after the 30 days have passed, the advisory reappears only if its condition holds at that evaluation, on evidence for the window ending then. If the condition does not hold, nothing reappears and the ignore ends. An ignored advisory is never shown again merely because its 30 days expired.
9. **Not-assessed channels are visible as such.** A channel that is not assessed for an advisory type (too few discoveries under AC4, or a signal not measured under AC3) is shown as not assessed for that type, with the reason. It is never shown with that type's badge, and never described as healthy or "within expected ranges". The empty state of the advisory list may claim that all channels are within expected ranges only when every channel was assessed for every advisory type; otherwise it says how many channels were not assessed. Exact wording belongs to the design.
10. **Advice only.** Creating, withdrawing, re-showing or ignoring an advisory changes no subscription, route, exclusion, threshold or playlist ([BR-031](br-031-user-authority-over-policy-decisions.md)).
11. **Earlier advisories are not grandfathered.** An advisory created before this requirement is shown only if the first evaluation under these rules finds its condition holding; otherwise it is withdrawn under AC6. Evidence recorded under the earlier rules (for example a "retained" count that was a routing count, or a "90 days" window over lifetime counts) is not shown as the evidence of any advisory.

## Verification semantics

- With counted production runs giving a channel 3 discoveries in the window and a minimum of 20, the channel shows *not assessed* with the reason and no badge (AC4, AC9).
- Seed runs older than the window and inside it: the advisory's stated counts equal the in-window counts only, and its stated dates match the window (AC1).
- A dry run, replay or backtest, or a production run whose discovery did not finish, does not change discovered counts behind any advisory (AC2).
- With no accepted retention source, no channel shows a retention-based advisory and no evidence shows a retained count (AC3).
- Flag a channel, then add counted runs that clear the condition: after the next counted run the badge is gone; make the condition hold again: a new advisory appears (AC5–AC6).
- Dismiss an advisory whose condition keeps holding over several counted runs: it never reappears; clear then re-trigger the condition: a new advisory appears (AC7).
- Ignore an advisory, advance time past 30 days: with the condition holding, it reappears at the next evaluation; with it cleared, nothing reappears (AC8).
- With one channel not assessed, the advisory list's empty state does not claim all channels are within expected ranges (AC9).
- No subscription, route, setting or playlist change is observable after any advisory transition (AC10).
- Advisories created under the old rules that do not meet BR-045 disappear at the first evaluation (AC11).

## Derived from

- Anchor: youtube-discovery-routing.md AC31 ("evidence-backed advice"). An advisory shown on false, out-of-window or insufficient evidence, or kept after its condition cleared, is not evidence-backed; AC1–AC6 and AC11 are necessary consequences.
- [BR-031](br-031-user-authority-over-policy-decisions.md) AC5 (recommendations labelled as such), AC3–AC4 (thresholds changed only by the user) — AC4's user-set minimum and AC10.
- [BR-022](br-022-user-retention-and-value-signals.md) AC7 (no fabricated retention signals) — AC3.
- [BR-023](br-023-historical-statistics-over-time.md) AC10–AC13 (which runs count) — AC2, chosen so that advisories and Analytics never disagree about the same counts (specification choice for consistency).
- Accepted [admin interface design](../../design/design-spec/yuhaul-admin-ui-design.md), Advisory System and "Advisory interaction — dismiss / ignore": dismiss removes the badge and the advisory does not reappear for this finding; ignore hides it for 30 days and it "reappears after 30 days if conditions persist". AC7–AC8 make these precise. The 2026-10 reconciliation (requirements change log, finding D-1) classed dismiss and ignore as design-level; the owner's 2026-12-10 request to settle withdrawal and ignore-expiry gives them requirement weight here. *Specification choice:* "this specific finding" in the design is read as "until the condition has cleared once" (AC7).
- *Specification choice:* AC5 ties re-evaluation to counted production runs, matching the existing generation point at the end of a production run ([ARD-001](../../architecture/design/ard-001-yuhaul-system-architecture.md), Advisory Generation), without choosing a mechanism.
- *Specification choice:* AC9's not-assessed display answers the 2026-12-10 question "what the UI says when data is insufficient"; the design's empty-state sentence "All channels are performing within expected ranges" would otherwise be false.
- Diagnosis of 2026-12-10 (debugger, `origin/main` `197c300`): `internal/pipeline/pipeline.go:1274-1280`, `internal/advisory/service.go:67,111`, `ExpireIgnoredAdvisories`. Evidence of the gap only, not a source of meaning.

## Depends on

- [BR-045](br-045-low-usefulness-and-declining-yield-conditions.md) (conditions of Low usefulness and Declining yield)
- [BR-022](br-022-user-retention-and-value-signals.md) (which signals are measured)
- [BR-023](br-023-historical-statistics-over-time.md) (which runs count, period assignment)
- [BR-031](br-031-user-authority-over-policy-decisions.md) (advice only, user-set thresholds)
