---
type: requirement
title: BR-044 — Truthful Channel Figures and Advice
description: Channel figures state their true period, rest only on counted production runs and measured signals, hide no channel for small numbers, and never judge for the owner; Low usefulness and Declining yield advisories are retired; any remaining advisory is truthful and current
tags: [requirement, advisories, channels, statistics, user-authority, priority:MUST]
timestamp: 2026-12-11T00:00:00Z
---

# BR-044 — Truthful Channel Figures and Advice

**Status:** proposed 2026-12-10, revised 2026-12-11 after the owner's decisions D-1 to D-4 (see Derived from). Ready for realization, except that AC7 applies only while an advisory type still exists: whether "High duplicate rate" stays is owner question Q-5 in the [index](../index.md#open-questions).
**Priority:** MUST

**In plain words.** The Insights channel table shows numbers, and the owner judges. Every number says which period it covers and is true for that period. A number YuHaul does not measure reads *not measured* with the reason, never 0 and never a copy of another number. Every channel is listed, however few videos it has, with the counts visible so the owner can see how much each rate rests on. YuHaul no longer raises "Low usefulness" or "Declining yield" at all; the funnel and trend of [BR-045](br-045-channel-keep-funnel-and-trend.md) replace them. For example, *Proximity: 2,269 picked up → 2 delivered → 0 kept* is shown as it is, with no badge.

**Why this exists.** On 2026-12-10 every channel on the owner's production Insights page carried both "Low usefulness" and "Declining yield", including the best channels. The diagnosis (debugger, `origin/main` `197c300`) found a retained count that copied the routed count, both advisories testing the same ratio, lifetime counts labelled "90 days", and advisories that never went away. On 2026-12-11 the owner chose to see the numbers instead of flags.

## Statement

The system SHALL present channel figures that state their true period, are counted only from production runs that count for Analytics, use only measured signals, and include every channel regardless of how few videos it has. It SHALL NOT judge a channel for the owner by threshold-based flags, and it SHALL NOT produce "Low usefulness" or "Declining yield" advisories. Any advisory type that remains SHALL be truthful and current.

## Acceptance criteria

1. **True period.** Every channel figure, and every remaining advisory, states the period its counts cover (start and end date, or "all time"). Each count covers exactly that period. A lifetime count is never presented as a windowed count. Falsified by: a figure labelled "last 90 days" that includes videos picked up by runs older than 90 days.
2. **Only counted production runs.** Channel figures follow the Analytics counting rules of [BR-023](br-023-historical-statistics-over-time.md) AC10–AC13: only manual and scheduled runs with status completed, failed or stopped count; a run counts toward "picked up" (discovered) only if its discovery finished; dry runs, replays and backtests never count. Runs are assigned to periods the same way as Analytics period statistics.
3. **Only measured signals.** A figure whose signal is not measured (for example "kept" before keep data exists, [BR-046](br-046-keeper-playlists-as-keep-signal.md)) reads *not measured* with the reason. It is never shown as 0, never replaced by another count (such as routing or delivery counts), and a rate built on it is also *not measured* ([BR-022](br-022-user-retention-and-value-signals.md) AC7–AC8). A rate whose denominator is 0 reads *no data*, not 0 %.
4. **Every channel, no minimum.** Every channel in the channel table is shown with all its figures, however small its counts. No figure is hidden, withheld or marked unreliable because of a small count. Each rate is shown together with, or can be read beside, the counts it is computed from.
5. **No judgement for the owner.** The channel table and channel detail show no threshold-based badge, colour, label or wording that classes a channel as good, bad, useful, declining or "within expected ranges". A trend's direction ([BR-045](br-045-channel-keep-funnel-and-trend.md) AC7) is a fact about two numbers, not a judgement. Falsified by: any channel marked because a rate crossed a fixed or relative threshold. The only exception is an advisory type that the owner keeps under Q-5; it is governed by AC7 and must not mark any figure of [BR-045](br-045-channel-keep-funnel-and-trend.md).
6. **Low usefulness and Declining yield are retired.** The system generates no "Low usefulness" and no "Declining yield" advisory. Such advisories created earlier are no longer shown anywhere, including counts of active advisories, and their stored evidence (a "retained" count that was a routing count, a "90 days" window over lifetime counts) is not shown as evidence of anything.
7. **Any remaining advisory type is truthful and current** (applies only while an advisory type exists; see Q-5):
   1. Its evidence satisfies AC1–AC3.
   2. After every production run that counts under AC2 reaches a terminal status, every channel's advisories are re-evaluated; a run that does not count neither creates nor withdraws one.
   3. When an evaluation finds the condition no longer holds, the advisory is withdrawn (badge and card disappear). Withdrawal is not a dismiss.
   4. A dismissed advisory disappears at once and does not reappear while its condition keeps holding; only after an evaluation has found the condition cleared and a later one finds it holding again may a new one appear.
   5. An ignored advisory disappears for 30 days. At the first evaluation after that, it reappears only if the condition holds then, on evidence for the period ending then; otherwise nothing reappears and the ignore ends.
   6. An advisory created before this requirement is shown only if the first evaluation under these rules confirms it.
8. **Advice only.** No figure, trend or advisory, and no change to any of them, changes a subscription, route, exclusion, threshold, setting or playlist ([BR-031](br-031-user-authority-over-policy-decisions.md)).

## Verification semantics

- Seed counted runs inside and outside a period: the shown counts equal the in-period counts and the stated dates match (AC1). A dry run, replay, backtest or a production run whose discovery did not finish changes no "picked up" count (AC2).
- With no keep data, kept and both keep rates read *not measured* with a reason; a channel with 0 picked up shows *no data* for its rates (AC3).
- A channel with 3 picked-up videos is listed with all its figures (AC4).
- No channel shows a badge or judgement wording, whatever its rates (AC5). No "Low usefulness" or "Declining yield" advisory exists after a counted run; earlier ones are gone from every view and count (AC6).
- While High duplicate rate exists: flag, clear and re-trigger its condition across counted runs, dismiss, and ignore past 30 days, and observe AC7.2–AC7.6.
- No subscription, route, setting or playlist change is observable after any of the above (AC8).

## Derived from

- Anchor: youtube-discovery-routing.md AC21 (channel usefulness statistics), AC31 (evidence-backed advice, user decides).
- **Owner decisions 2026-12-11** (relayed by the parent session): **D-2** "no Low usefulness advisory at all; show the numbers per channel so the owner judges; no threshold, no flag" — AC5, AC6; **D-3** "no Declining yield advisory; a small per-channel trend instead; no threshold, no flag" — AC5, AC6; **D-4** "no minimum sample; every channel is shown, with its counts visible" — AC4. These replace the 2026-12-10 proposals of this requirement (minimum sample, Low usefulness and Declining yield conditions), which were never accepted.
- [BR-022](br-022-user-retention-and-value-signals.md) AC7–AC8 (no fabricated signals) — AC3.
- [BR-023](br-023-historical-statistics-over-time.md) AC10–AC13 — AC2; chosen so that channel figures and Analytics never disagree about the same counts (specification choice).
- AC1 and AC7.6 are necessary consequences of "evidence-backed" (Anchor AC31): figures shown over a false period, or advisories kept on obsolete evidence, are not evidence.
- AC7 (any remaining advisory type) is carried from the 2026-12-10 proposal and rests on the accepted [admin interface design](../../design/design-spec/yuhaul-admin-ui-design.md), "Advisory interaction — dismiss / ignore" ("reappears after 30 days if conditions persist"). *Specification choice:* the design's "does not reappear for this specific finding" is read as "until the condition has cleared once" (AC7.4). Withdrawal (AC7.3) is a necessary consequence of evidence-backed advice.
- Diagnosis of 2026-12-10 (debugger, `origin/main` `197c300`): `internal/pipeline/pipeline.go:1274-1280`, `internal/advisory/service.go:67,111`, `ExpireIgnoredAdvisories`. Evidence of the gap only, not a source of meaning.

## Depends on

- [BR-045](br-045-channel-keep-funnel-and-trend.md) (the figures and trend that replace the two advisories)
- [BR-046](br-046-keeper-playlists-as-keep-signal.md) (when "kept" is measured)
- [BR-022](br-022-user-retention-and-value-signals.md) (no fabricated signals)
- [BR-023](br-023-historical-statistics-over-time.md) (which runs count, period assignment)
- [BR-031](br-031-user-authority-over-policy-decisions.md) (advice only)
