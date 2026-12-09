---
type: requirement
title: Historical Title Persistence
description: Historical video titles must be persisted and the existing corpus must be importable.
tags: [requirement, duplicates, MUST]
timestamp: 2026-12-09T00:00:00Z
---

**Status:** superseded
**Priority:** MUST

**Superseded on 2026-12-09.** This legacy requirement was merged into [BR-009](../requirements/br-009-historical-title-persistence-and-corpus-import.md) at the user's direction. Its text below is unchanged and kept so that existing links still resolve; the BR is now the normative home. The clause-by-clause mapping is in the requirements log, 2026-12-09 merge table. Clauses that conflict with accepted text were not dropped: they are carried word for word in the BR's conflict or awaiting-reconciliation section and remain open for the product owner.

## Statement
The system SHALL persist the titles of all previously processed videos and SHALL support importing the existing historical corpus of titles from a prior installation.
## Acceptance criteria

1. Every processed video's title is stored and retained indefinitely for audit and inspection
2. All historically observed titles — regardless of processing outcome — are retained and inspectable
3. Only titles from videos that were routed to at least one playlist participate in the duplicate-reference corpus used by duplicate detection
4. The system provides a mechanism to import the existing corpus of titles from a prior installation
5. Imported titles are treated identically to titles captured by the current system

## Derived from

- Anchor: YuHaul — YouTube Subscription Discovery & Routing — relative path `../../../anchors/youtube-discovery-routing.md` (AC 9)

## Verified by

- Test: a video processed in a prior run has its title available for duplicate detection in a later run
- Test: imported historical titles produce the same duplicate detection results as titles captured natively

## Depends on

- duplicate-detection.md

## Superseded by

- [BR-009](../requirements/br-009-historical-title-persistence-and-corpus-import.md)
