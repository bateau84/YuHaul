---
type: requirement
title: BR-044 — Truthful Channel Figures and Advice
description: Channel figures state their true period, rest only on counted production runs and measured signals, hide no channel for small numbers, and never judge for the owner; all channel advisories are retired and earlier ones are no longer shown
tags: [requirement, advisories, channels, statistics, user-authority, priority:MUST]
timestamp: 2026-12-11T00:00:00Z
---

# BR-044 — Truthful Channel Figures and Advice

**Status:** proposed 2026-12-10, revised 2026-12-11 after the owner's decisions D-1 to D-4, and again the same day after decision Q-5 retired the last advisory type (see Derived from). Ready for realization.
**Priority:** MUST

**In plain words.** The Insights channel table shows numbers, and the owner judges. Every number says which period it covers and is true for that period. A number YuHaul does not measure reads *not measured* with the reason, never 0 and never a copy of another number. Every channel is listed, however few videos it has, with the counts visible so the owner can see how much each rate rests on. YuHaul no longer raises any channel advisory ("Low usefulness", "Declining yield" or "High duplicate rate"); the funnel, duplicates figure and trend of [BR-045](br-045-channel-keep-funnel-and-trend.md) replace them. For example, *Proximity: 2,269 picked up → 2 delivered → 0 kept* is shown as it is, with no badge.

**Why this exists.** On 2026-12-10 every channel on the owner's production Insights page carried both "Low usefulness" and "Declining yield", including the best channels. The diagnosis (debugger, `origin/main` `197c300`) found a retained count that copied the routed count, both advisories testing the same ratio, lifetime counts labelled "90 days", and advisories that never went away. On 2026-12-11 the owner chose to see the numbers instead of flags.

## Statement

The system SHALL present channel figures that state their true period, are counted only from production runs that count for Analytics, use only measured signals, and include every channel regardless of how few videos it has. It SHALL NOT judge a channel for the owner by threshold-based flags, and it SHALL NOT produce channel advisories.

## Acceptance criteria

1. **True period.** Every channel figure states the period its counts cover (start and end date, or "all time"). Each count covers exactly that period. A lifetime count is never presented as a windowed count. Falsified by: a figure labelled "last 90 days" that includes videos picked up by runs older than 90 days.
2. **Only counted production runs.** Channel figures follow the Analytics counting rules of [BR-023](br-023-historical-statistics-over-time.md) AC10–AC13: only manual and scheduled runs with status completed, failed or stopped count; a run counts toward "picked up" (discovered) only if its discovery finished; dry runs, replays and backtests never count. Runs are assigned to periods the same way as Analytics period statistics.
3. **Only measured signals.** A figure whose signal is not measured (for example "kept" before keep data exists, [BR-046](br-046-keeper-playlists-as-keep-signal.md)) reads *not measured* with the reason. It is never shown as 0, never replaced by another count (such as routing or delivery counts), and a rate built on it is also *not measured* ([BR-022](br-022-user-retention-and-value-signals.md) AC7–AC8). A rate whose denominator is 0 reads *no data*, not 0 %.
4. **Every channel, no minimum.** The channel table lists every channel from which YuHaul has discovered at least one video, whether or not the account still subscribes to it and whatever the selected period; a channel with nothing in the period is listed with 0 picked up and *no data* rates. Channels known only from imported history ([OC-004](../obligation-contracts/oc-004-imported-history-as-duplicate-reference.md)) are not listed. Every listed channel is shown with all its figures, however small its counts. No figure is hidden, withheld or marked unreliable because of a small count. Each rate is shown together with, or can be read beside, the counts it is computed from.
5. **No judgement for the owner.** The channel table and channel detail show no threshold-based badge, colour, label or wording that classes a channel as good, bad, useful, declining or "within expected ranges". A trend's direction ([BR-045](br-045-channel-keep-funnel-and-trend.md) AC7) is a fact about two numbers, not a judgement. Falsified by: any channel marked because a rate crossed a fixed or relative threshold.
6. **Channel advisories are retired.** The system generates no channel advisory of any type: no "Low usefulness", no "Declining yield" and no "High duplicate rate". Advisories created earlier are no longer shown anywhere, including counts of active advisories and badges, and their stored evidence (a "retained" count that was a routing count, a "90 days" window over lifetime counts) is not shown as evidence of anything. No advisory action (take action, dismiss, ignore) is offered.
   *Replaced 2026-12-11 (owner decision Q-5):* this criterion first retired only Low usefulness and Declining yield, and an AC7 kept rules for re-evaluating, withdrawing, dismissing and ignoring any advisory type that remained. With no advisory type left, AC7 is removed; its rules return only if a new advisory type is ever accepted.
7. *(Removed 2026-12-11; see AC6.)*
8. **Advice only.** No figure or trend, and no change to any of them, changes a subscription, route, exclusion, threshold, setting or playlist ([BR-031](br-031-user-authority-over-policy-decisions.md)).

## Verification semantics

- Seed counted runs inside and outside a period: the shown counts equal the in-period counts and the stated dates match (AC1). A dry run, replay, backtest or a production run whose discovery did not finish changes no "picked up" count (AC2).
- With no keep data, kept and both keep rates read *not measured* with a reason; a channel with 0 picked up shows *no data* for its rates (AC3).
- A channel with 3 picked-up videos is listed with all its figures; a channel discovered only before the selected period is listed with 0 picked up; a channel the account no longer subscribes to is still listed; a channel known only from an imported corpus is not listed (AC4).
- No channel shows a badge or judgement wording, whatever its rates (AC5). No channel advisory of any type exists after a counted run; earlier ones are gone from every view and count, and no advisory action is offered (AC6).
- No subscription, route, setting or playlist change is observable after any of the above (AC8).

## Derived from

- Anchor: youtube-discovery-routing.md AC21 (channel usefulness statistics), AC31 (evidence-backed advice, user decides).
- **Owner decisions 2026-12-11** (relayed by the parent session): **D-2** "no Low usefulness advisory at all; show the numbers per channel so the owner judges; no threshold, no flag" — AC5, AC6; **D-3** "no Declining yield advisory; a small per-channel trend instead; no threshold, no flag" — AC5, AC6; **D-4** "no minimum sample; every channel is shown, with its counts visible" — AC4. **Q-5 = A** (retire High duplicate rate, show a duplicates figure instead) — AC6. These replace the 2026-12-10 proposals of this requirement (minimum sample, advisory conditions and lifecycle), which were never accepted.
- [BR-022](br-022-user-retention-and-value-signals.md) AC7–AC8 (no fabricated signals) — AC3.
- [BR-023](br-023-historical-statistics-over-time.md) AC10–AC13 — AC2; chosen so that channel figures and Analytics never disagree about the same counts (specification choice).
- *Specification choice (clarified 2026-12-11 after design and architecture review):* AC4's channel set is the channels YuHaul has discovered videos from, because every figure counts discovered videos; a channel known only from imported history has no picked-up videos to show. Its earlier wording, "every channel in the channel table", named a screen, not a set.
- AC1 is a necessary consequence of "evidence-backed" (Anchor AC31): figures shown over a false period are not evidence.
- The accepted [admin interface design](../../design/design-spec/yuhaul-admin-ui-design.md) describes an Advisory System with take action, dismiss and ignore; with no advisory type left after Q-5, the designer retires it (see the index).
- Diagnosis of 2026-12-10 (debugger, `origin/main` `197c300`): `internal/pipeline/pipeline.go:1274-1280`, `internal/advisory/service.go:67,111`, `ExpireIgnoredAdvisories`. Evidence of the gap only, not a source of meaning.

## Depends on

- [BR-045](br-045-channel-keep-funnel-and-trend.md) (the figures, duplicates figure and trend that replace the advisories)
- [BR-046](br-046-keeper-playlists-as-keep-signal.md) (when "kept" is measured)
- [BR-022](br-022-user-retention-and-value-signals.md) (no fabricated signals)
- [BR-023](br-023-historical-statistics-over-time.md) (which runs count, period assignment)
- [BR-031](br-031-user-authority-over-policy-decisions.md) (advice only)
