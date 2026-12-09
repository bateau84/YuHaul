---
type: user-story
title: "US-002: Import Historical Corpus"
description: "User story US-002 of the YuHaul admin interface design specification."
tags: [design, user-story, us-002]
status: accepted
timestamp: 2026-12-09T00:00:00Z
---

# US-002: Import Historical Corpus

- **Actor:** YuHaul administrator migrating from the previous application
- **Context:** Existing corpus of 10,000+ titles in the prior application's SQLite database must be preserved for duplicate detection
- **Trigger:** User navigates to Settings > Data and uploads a SQLite database file
- **Desired outcome:** Historical titles are imported into the duplicate detection corpus; titles with video identifiers already present are identified and skipped; corpus integrity is preserved
- **Observable success:** Import summary shows, for this import's source rows, how many were newly inserted, how many video identifiers were already present in the destination (skipped), and how many failed; total corpus size reports the actual destination row count after import. Duplicate detection works identically for imported and native titles.
- **Source:** AC 9

## Design specification

Extracted word for word on 2026-12-09 from the User Stories section of the [YuHaul admin interface design specification](../design-spec/yuhaul-admin-ui-design.md), which lists it and whose views, behavior and design decisions realize it. Section references in the text such as “below” or “above” refer to that specification.
