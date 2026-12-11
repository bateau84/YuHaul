---
type: requirement
title: BR-050 — Installation Guide and Setup Script
description: An install guide with Google's Personal mode as the main route and the Testing-mode route as a fallback with its weekly-expiry warning, and a small script that creates the Google project, enables the YouTube Data API, opens the Personal-mode page and prints the redirect URI
tags: [requirement, setup, installation, documentation, oauth, priority:MUST]
timestamp: 2026-12-12T00:00:00Z
---

# BR-050 — Installation Guide and Setup Script

**Status:** accepted
**Priority:** MUST

**In plain words.** A new owner reads one guide from start to finish and ends with YuHaul running and connected. The fiddly Google part is shortened by a script: it creates the Google project, turns on the YouTube Data API, opens the one Google page that is still manual, and prints the exact redirect address to paste there. The guide says which route to take (Personal mode, in a new project) and what to do if it doesn't work (the older Testing-mode route, which needs reconnecting every week).

## Statement

The project SHALL provide an installation guide and a setup script that together take a new owner from nothing to a configured YuHaul, with Google's Personal mode as the main route and the Testing-mode route as a fallback.

## Acceptance criteria

1. **Guide coverage.** The installation guide covers, in order: prerequisites; creating the Google project and enabling the YouTube Data API v3 (with the script, AC3, and by hand); creating the OAuth client by Personal mode (main route); the fallback route (External app in Testing mode, adding the owner as a test user, a Web OAuth client); the redirect URI `https://<host>/api/auth/callback` and the scopes `youtube.readonly` and `youtube`; downloading Google's client JSON and giving it to YuHaul ([BR-049](br-049-guided-first-run-setup.md) AC5); deploying YuHaul; and finishing in the guided first run (BR-049).
2. **Routes stated truthfully.** The guide presents Personal mode as the main route and says that it needs a new Google project (an existing External project cannot be converted), that only the Google account that created the project can connect (others get `client_user_mismatch`), that it has no weekly expiry and no verification, and that a Google Workspace administrator may have to allow the YouTube scopes. While it is unknown whether a YouTube channel owned by a Brand Account can be authorized in Personal mode, the guide says so and what to do if it fails (take the fallback); when the owner's test settles it, the guide states the result. Weekly reconnection is stated only for the fallback: Google expires YouTube authorizations of apps in External/Testing mode every 7 days, so the owner must reconnect weekly.
3. **Setup script.** A script, run by the owner with `gcloud` signed in:
   - creates a Google Cloud project, or uses an existing one the owner names;
   - enables the YouTube Data API v3 for it;
   - opens the Personal-mode page (`console.cloud.google.com/auth/overview/personal`) for that project, or prints its link when no browser can be opened;
   - prints the exact redirect URI for the host the owner gives it, ready to paste;
   - says that the OAuth client cannot be created from the command line (Google removed those commands in March 2026) and must be created on the opened page.
4. **Safe to rerun.** Running the script again with the same project changes nothing that is already in place and reports each part as already done. It prints no secret and asks for none.
5. **Failures explained.** When a step fails (for example `gcloud` is missing or not signed in, project creation is refused, billing or permissions prevent enabling the API), the script stops with a message that names the step and how to fix it, and a non-zero exit status.

## Verification semantics

- Follow the guide on a fresh Google account and cluster: every step is covered, and the result is YuHaul in the guided first run with credentials ready (AC1).
- The guide shows Personal mode first with the new-project requirement, the creating-account limit and the Brand-Account note, and the 7-day warning only on the fallback (AC2).
- Run the script twice: the first run creates and enables, opens or prints the page and prints the redirect URI; the second reports everything as already done; neither prints a secret (AC3–AC4).
- Run without `gcloud` signed in, and with a project the account may not modify: each stops with a named step, a fix and a non-zero exit (AC5).

## Derived from

- **Owner decisions 2026-12-12:** approved a new install guide with Personal mode as the main route and today's route as a fallback with a weekly-expiry warning, and a small setup script (create the project, enable the API, open the Personal-mode page, print the redirect URI); prompted by a friend who found YuHaul hard to install.
- Research of 2026-12-11 (relayed): `gcloud` can create projects and enable APIs but, since March 2026, not OAuth consent screens or clients; Testing-mode authorizations expire after 7 days; Personal mode's YouTube-scope support is untested.
- Google's help pages, fetched 2026-12-12 (critic): no 7-day expiry and no verification for Personal mode (answers 15544987, 15549945, 7454865, 15549049); creating account only (`client_user_mismatch`); no conversion of an existing External project; Brand-Account channels unknown (answer 7001996) — AC2.
- *Specification choices:* AC4's rerun safety and AC5's exit status, so the script can be run again after fixing a problem.

## Depends on

- [BR-049](br-049-guided-first-run-setup.md) (the guided first run the guide ends in; credentials format)
- [BR-001](br-001-secure-youtube-account-connection.md) (scopes and connection)
