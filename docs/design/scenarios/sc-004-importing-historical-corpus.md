---
type: scenario
title: "SC-004: Importing Historical Corpus (Desktop, 10 minutes)"
description: "Design scenario SC-004 of the YuHaul admin interface design specification."
tags: [design, scenario, sc-004]
status: accepted
timestamp: 2026-12-09T00:00:00Z
---

# SC-004: Importing Historical Corpus (Desktop, 10 minutes)

**Context:** The user is migrating from the old YuHaul application and has a SQLite database file containing 12,000 historical video titles with their video identifiers.

**Goal:** Import the historical corpus so duplicate detection works from day one.

**Task sequence:**
1. User navigates to Settings > Data
2. User sees "Historical Corpus Import" section
3. User clicks "Import" — file picker appears
4. User selects the SQLite database file
5. System validates the database schema (expects one table with `video_id` and `title` columns, optional `channel_id`) and shows preview: "12,000 titles found in source database. 847 video identifiers already exist in corpus (will be skipped). First 10 sample titles shown for confirmation."
6. User confirms import
7. Progress indicator shows: "Importing: 3,200 of 12,000 titles (27%) — ~180 titles/sec — estimated 49 seconds remaining"
8. Import completes: toast "Imported 11,153 new historical titles (847 already present, 0 errors). Total corpus: 12,000 titles."
   - Note: "inserted" (11,153), "already present" (847), and "errors" (0) reconcile the 12,000 source rows from this import. "Total corpus" (12,000) is the actual destination row count after import. This example assumes the destination held only the 847 already-present rows before import; when other destination rows exist, total may exceed inserted + already-present.

**Outcome:** Historical corpus imported, already-present video identifiers skipped, processing errors reported, corpus integrity preserved.

**Edge condition:** If the database schema is invalid (no table with both `video_id` and `title` columns, or multiple tables match), the system shows a clear error: "Expected SQLite database with exactly one table containing video_id and title columns" without losing the user's context. If the user cancels mid-import, already-committed titles are preserved (import is append-only; there is no mode choice).

## Design specification

Extracted word for word on 2026-12-09 from the Scenarios section of the [YuHaul admin interface design specification](../design-spec/yuhaul-admin-ui-design.md), which lists it and whose views, behavior and design decisions realize it. Section references in the text such as “below” or “above” refer to that specification.
