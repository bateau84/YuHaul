---
type: requirement
title: BR-031 — User Authority Over Policy Decisions
description: System provides evidence-backed advice but does not autonomously change policy or unsubscribe channels
tags: [requirement, authority, user-control, policy, autonomy, priority:MUST]
timestamp: 2026-12-11T00:00:00Z
---

# BR-031 — User Authority Over Policy Decisions

**Status:** accepted
**Priority:** MUST

## Statement

The system SHALL provide evidence-backed recommendations and statistics to the user but SHALL NOT autonomously unsubscribe channels, modify routing rules, adjust thresholds, or make other material policy changes without explicit user action.

## Acceptance criteria

1. The system presents channel usefulness data and trends that may inform subscription decisions, but does not automatically unsubscribe from channels.
2. The system presents routing effectiveness data that may inform rule adjustments, but does not automatically modify routing rules.
3. The system presents duplicate detection statistics that may inform threshold tuning, but does not automatically adjust thresholds.
4. All policy changes (route modifications, exclusion changes, threshold adjustments) require explicit user action through the administration interface.
5. The system may surface recommendations (e.g., "this channel has low acceptance rate") but labels them as recommendations, not actions.
6. The system does not autonomously create, enable, or disable routes.
7. The system does not execute subscription to any YouTube channel without the user explicitly performing that action. (From legacy User Authority Statement and AC2.)
8. All automated actions are limited to playlist mutations explicitly authorized by route actions. (From legacy User Authority AC6.)

## Derived from

- Anchor: youtube-discovery-routing.md (AC31, Context: user retains authority over all policy decisions; system automates repetitive work but does not autonomously redefine what user wants)
- User Authority, merged into this requirement on 2026-12-09 and superseded by it (Anchor AC31). Each of its clauses is mapped in the requirements log, 2026-12-09 merge table.

## Verified by

- Integration test: system does not unsubscribe any channel without explicit user action.
- Integration test: routing rules are not modified without explicit user action.
- UI test: recommendations are labeled as such and do not auto-execute.
- Test (AC1, AC7–AC8): the system presents channel or route recommendations but does not act on them automatically; it makes no YouTube subscription or unsubscription call without explicit user action; routing rules are not modified without explicit user action; its automated actions are limited to playlist mutations defined in route actions. (From legacy User Authority.)

## Depends on

- BR-021 (channel usefulness statistics provide recommendation basis)
- BR-022 (retention signals provide recommendation basis)
- [BR-044](br-044-truthful-channel-figures-and-advice.md) and [BR-045](br-045-channel-keep-funnel-and-trend.md) (channel figures shown without judgement; Low usefulness and Declining yield retired; any remaining advisory truthful and current; added 2026-12-10, revised 2026-12-11)
- BR-015 (decision evidence; from legacy User Authority)
- BR-004 (route conditions and actions; from legacy User Authority)
