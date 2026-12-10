---
type: requirement
title: BR-045 — Low Usefulness and Declining Yield Conditions
description: Low usefulness judges a channel's level over one window; Declining yield judges a significant drop from the channel's own earlier baseline; the two test different things
tags: [requirement, advisories, channels, statistics, usefulness, yield, priority:MUST]
timestamp: 2026-12-10T00:00:00Z
---

# BR-045 — Low Usefulness and Declining Yield Conditions

**Status:** proposed 2026-12-10. AC1–AC2, AC5–AC8 and AC11 are derived from accepted authority and ready. AC3–AC4 (what Low usefulness measures and the rule that flags it) are **pending owner decisions D-1 and D-2**; AC9–AC10's numbers are **pending owner decision D-3**. See the [index](../index.md#open-questions). Until D-1 and D-2 are decided, no Low usefulness advisory is shown (AC3, and [BR-044](br-044-truthful-current-channel-advisories.md) AC3). Until D-3 is decided, Declining yield uses the recommended values in AC9–AC10 marked *pending*, which the owner may replace.
**Priority:** MUST

**In plain words.** The two advisories answer two different questions. *Low usefulness*: over the recent period, does this channel produce little that you value, compared with what the rule says? *Declining yield*: is this channel's acceptance rate now clearly lower than it used to be? A channel can have either, both or neither. For example, a channel whose acceptance went from 12 % (90 days before) to 3 % (last 30 days) has declining yield; a channel steady at 3 % for a year does not, whatever its level.

## Statement

The system SHALL evaluate *Low usefulness* as a judgement of a channel's level of valued output over one recent window, and *Declining yield* as a judgement of a significant drop in the channel's acceptance rate in a recent window compared with its own earlier baseline window. The two conditions SHALL NOT be the same test, and each advisory's evidence SHALL show the numbers its condition was judged on.

## Acceptance criteria

### Both types

1. **Different questions.** Low usefulness depends only on one window's level; Declining yield depends on a comparison of two windows. A channel whose acceptance rate is the same in the baseline and current windows never has Declining yield, whatever that rate is. Falsified by: any channel for which both advisories are produced by thresholds on the same ratio.
2. **Acceptance rate meaning.** A channel's acceptance rate for a window is the number of that channel's discovered videos with final outcome accepted divided by the number of its discovered videos, both counted under [BR-044](br-044-truthful-current-channel-advisories.md) AC2. A window with no counted discoveries has no rate (not 0 %), and the channel is not assessed ([BR-044](br-044-truthful-current-channel-advisories.md) AC4).

### Low usefulness

3. **What it measures.** *Pending owner decision D-1.* Recommended (option A): Low usefulness measures the channel's acceptance rate over the usefulness window (AC5). Under options B or C it measures a retention signal, and is evaluated only once that signal is measured under [BR-022](br-022-user-retention-and-value-signals.md); until then no Low usefulness advisory is shown and the channel is shown as not assessed for it with the reason ([BR-044](br-044-truthful-current-channel-advisories.md) AC3, AC9).
4. **When it flags.** *Pending owner decision D-2.* Recommended (option B, relative): a channel has Low usefulness when its measure is below a user-set fraction (recommended default one quarter) of the median measure of all channels assessed for Low usefulness in the same window, and at least 5 channels are assessed. Alternatives: an absolute user-set threshold (option A), or both must hold (option C).
5. **One window.** Low usefulness uses one window ending at evaluation. Its length is a user setting; the recommended default is 90 days (pending owner decision D-3).
6. **Evidence.** A Low usefulness advisory shows the window dates, the channel's discovered count, the count it measures (accepted, or retained under options B/C), its rate, and the rule it fell below with the value compared against (for option B also the median and the number of channels compared).

### Declining yield

7. **Two windows, no overlap.** Declining yield compares a *current* window ending at evaluation with a *baseline* window immediately before it. The windows do not overlap. Both must meet the minimum sample of [BR-044](br-044-truthful-current-channel-advisories.md) AC4; otherwise the channel is not assessed for Declining yield.
8. **Evidence.** A Declining yield advisory shows both windows' dates, each window's discovered and accepted counts, both acceptance rates and the size of the drop, as in "Acceptance fell from 12.0 % (Jun 1 – Aug 31) to 3.0 % (Sep 1 – Sep 30)".
9. **Significant drop.** The channel has Declining yield when its current rate is lower than its baseline rate by at least a user-set relative drop. *Pending owner decision D-3: recommended default 50 %, that is current rate at most half the baseline rate.* A baseline rate of 0 % never yields a Declining yield advisory.
10. **Window lengths.** *Pending owner decision D-3: recommended defaults current = 30 days, baseline = the 90 days before it.* Both lengths are user settings.
11. **User authority.** Every threshold, fraction and window length in this requirement is changed only by the user ([BR-031](br-031-user-authority-over-policy-decisions.md) AC3–AC4); the system never tunes them itself (Anchor, Not This: automatic threshold optimization).

## Verification semantics

- A channel at 3 % in both windows: no Declining yield (AC1, AC9). A channel at 12 % baseline and 3 % current with enough discoveries in both: Declining yield, with evidence showing both windows, counts and rates (AC7–AC9).
- A channel with enough current discoveries but too few baseline discoveries: not assessed for Declining yield (AC7).
- A baseline rate of 0 %: no Declining yield (AC9).
- Under the chosen D-1/D-2 rule: construct channels around the rule boundary and check only those beyond it are flagged, with evidence naming the compared value (AC3–AC4, AC6).
- If D-1 is option B or C and retention is not measured: no Low usefulness advisory; channels show not assessed with the reason (AC3).
- Changing a threshold or window in Settings changes the outcome of the next evaluation; no evaluation changes a setting (AC11).

## Derived from

- Anchor: youtube-discovery-routing.md AC21 (channel usefulness statistics), AC31 (evidence-backed advice), Not This (no automatic threshold optimization).
- [BR-031](br-031-user-authority-over-policy-decisions.md) AC5, whose example recommendation is "this channel has low acceptance rate" — the basis of D-1 option A.
- Accepted [admin interface design](../../design/design-spec/yuhaul-admin-ui-design.md), Advisory System: "Declining yield: Channel's acceptance rate has dropped significantly over time" and evidence "(metrics, trend)"; and accepted [ARD-001](../../architecture/design/ard-001-yuhaul-system-architecture.md) Advisory Generation: "Yield rate decreased significantly from historical baseline". AC1, AC7–AC8 are necessary consequences: a drop needs an earlier and a later rate. The meaning of "significantly" (AC9) and the windows (AC10) are not sourced and are owner decision D-3.
- The same design defines Low usefulness as "few retentions in designated rotation playlists". That definition rests on the legacy designated-playlist retention criteria that the user superseded on 2026-12-09 ([BR-022](br-022-user-retention-and-value-signals.md#superseded-legacy-designated-playlist-criteria), [BR-021](br-021-source-and-channel-usefulness-statistics.md#superseded-legacy-retention-criteria)). So what Low usefulness measures has no current accepted answer: owner decision D-1.
- *Specification choice:* AC2's acceptance rate uses the same counts as the Analytics acceptance rate ([BR-023](br-023-historical-statistics-over-time.md) AC13), so the advisory and the charts agree.
- *Specification choice:* AC9's rule that a 0 % baseline cannot decline, and the requirement of at least 5 assessed channels for a median (AC4 option B), avoid advisories with no meaningful comparison.

## Depends on

- [BR-044](br-044-truthful-current-channel-advisories.md) (counting, minimum sample, lifecycle, not-assessed display)
- [BR-022](br-022-user-retention-and-value-signals.md) (retention signals, if D-1 chooses them)
- [BR-023](br-023-historical-statistics-over-time.md) (acceptance rate counting)
- [BR-031](br-031-user-authority-over-policy-decisions.md) (user-set thresholds)
