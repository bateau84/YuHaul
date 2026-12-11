---
type: user-story
title: "US-028: Set up YuHaul with Yu's help"
description: "User story US-028: someone installing YuHaul for the first time is guided by Yu, step by step, from a fresh install to a connected YuHaul with playlists loaded, can stop and resume on any device, gets the exact values to paste and a fix for every Google failure, and can reopen any step later from Settings."
tags: [design, user-story, us-028, setup, onboarding]
status: accepted
timestamp: 2026-12-12T00:00:00Z
relationships:
  design: docs/design/design-spec/first-run-setup-guide.md
---

# US-028: Set up YuHaul with Yu's help

- **Actor:** a person installing YuHaul for themselves for the first time (often the owner's friend). They are willing but have never used Google Cloud. They switch between YuHaul, Google's pages and a terminal, possibly over two sittings and two devices.
- **Trigger:** they open a freshly started YuHaul in the browser.
- **Desired outcome:** they reach a working YuHaul without reading code or guessing settings. They:
  - agree to the terms;
  - create the Google project and client with exact values to paste;
  - give YuHaul Google's file;
  - connect YouTube and load their playlists;
  - optionally make a first route, choose how far back the first scan looks, and turn on scheduled hauls.

  They know where they are, what's done and what's next. Every failure tells them what happened and how to fix it. They can stop at any point and pick up later, anywhere.
- **Observable success:**
  - The first page is Yu's setup guide at step 1, not an error.
  - Every step shows its real state.
  - Each failure has its own message and fix.
  - After a restart or on another device, the guide reopens at the first unfinished required step.
  - When the required steps are done, the Board opens and the guide is in Settings → Setup.
  - No haul runs before setup is done.
- **Source:** owner request of 2026-12-12 ("kind of like the old installation wizards … where Yu can guide the user through a first run/installation steps"), prompted by a friend who found YuHaul hard to install; [BR-049](/docs/requirements/requirements/br-049-guided-first-run-setup.md), [BR-050](/docs/requirements/requirements/br-050-installation-guide-and-setup-script.md).

## Design specification

[First-Run Setup Guide](../design-spec/first-run-setup-guide.md). Scenario: [SC-015](../scenarios/sc-015-a-friend-installs-yuhaul.md).
