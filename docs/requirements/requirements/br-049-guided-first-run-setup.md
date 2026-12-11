---
type: requirement
title: BR-049 — Guided First-Run Setup
description: On a fresh install Yu guides the owner step by step from no Google credentials to a connected account with playlists loaded, plus optional first route, schedule and lookback; progress follows the real state, so the owner can leave and resume, and every failure says what went wrong and how to fix it
tags: [requirement, setup, first-run, onboarding, oauth, installation, priority:MUST]
timestamp: 2026-12-12T00:00:00Z
---

# BR-049 — Guided First-Run Setup

**Status:** accepted
**Priority:** MUST

**In plain words.** Someone installs YuHaul for the first time and opens it. Instead of an error about missing settings, Yu greets them and walks them through setup like an old installation wizard: agree to the terms, create a Google project and a YouTube client, give YuHaul the file Google downloads, connect YouTube, load playlists, and optionally make a first route, choose when hauls run and how far back the first scan looks. They can stop halfway and come back tomorrow; Yu picks up where they left off. If something goes wrong, for example Google refuses the sign-in because the redirect address is wrong, Yu says what happened and exactly what to change. No haul runs until setup is done and the owner has turned hauls on.

**Open questions** (see the [index](../index.md#open-questions)): how the owner gives YuHaul the client credentials and where they are stored is for the architect (AC5); whether a YouTube channel owned by a Brand Account can be authorized through Personal mode is unknown (AC4).

## Statement

The system SHALL guide the owner, through Yu, from a fresh installation with no Google OAuth client configured to a working setup, through ordered steps whose completion is read from the system's actual state, SHALL let the owner leave and resume at any point, SHALL let them reopen any step later, and SHALL report every setup failure with what went wrong and how to fix it.

## Acceptance criteria

### Starting point and steps

1. **A fresh install starts the guide.** When YuHaul starts with no OAuth client configured, it starts normally and the administration interface opens the setup guide instead of failing or showing an unexplained error. The guide is presented by Yu, step by step, in the order of AC2. Yu follows the owner's existing animation and motion settings.
2. **Steps, in order.** Required steps come first; each depends on the ones before.
   1. *Agree to the terms of use and privacy policy* ([BR-047](br-047-terms-of-use-and-privacy-policy.md)). Required, because BR-047 AC2 allows nothing else before agreement.
   2. *Create the Google project and OAuth client.* YuHaul cannot do this itself; the step explains what to do in Google Cloud and shows the exact values the owner needs from YuHaul: the redirect URI of this installation (`https://<host>/api/auth/callback`), the scopes YuHaul asks for, and that the YouTube Data API v3 must be enabled. It points to the setup script and install guide ([BR-050](br-050-installation-guide-and-setup-script.md)). Routes per AC4. Required.
   3. *Give YuHaul the client credentials* (AC5). Required.
   4. *Connect YouTube* ([BR-001](br-001-secure-youtube-account-connection.md)). Required.
   5. *Load playlists* from YouTube into YuHaul's saved playlist list (the explicit load of the playlist pickers). Required, because routes and keeper playlists choose from that list.
   6. *Optional:* create a first route ([BR-003](br-003-multiple-ordered-route-definition.md), [BR-004](br-004-route-conditions-and-playlist-actions.md)); set the initial upload lookback ([BR-002](br-002-subscription-discovery-without-live-monitoring.md) AC12); choose the schedule and its time zone and turn scheduled hauls on ([BR-016](br-016-configurable-scheduled-runs.md) AC7). Each optional step can be skipped and done later in Settings or the route editor.
   Keeper playlists ([BR-046](br-046-keeper-playlists-as-keep-signal.md)), corpus import ([BR-009](br-009-historical-title-persistence-and-corpus-import.md)) and other settings are not guide steps; the end of the guide may point to them.
3. **No haul before setup is finished.** On a fresh install no production run starts, scheduled or by Haul Now, before steps 1–5 are complete for the first time (*setup finished*). Once setup has finished, this criterion no longer applies; a step that later lapses (AC8) stops hauls only where that step's own requirement does. Scheduled hauls stay off until the owner turns them on (in step 6 or in Settings). When steps 1–5 are complete and no route exists, the guide says that a haul without routes would reject every video it finds, and rejected videos are final ([BR-039](br-039-final-outcomes-are-never-reprocessed.md)); Haul Now stays available, the owner decides. Falsified by: a run started on a fresh install before the account was connected and playlists loaded, or a scheduled run started before the owner turned scheduled hauls on.

### Google client routes

4. **Personal mode first, fallback available.** Step 2 presents Google's Personal mode (one page that creates the app and its client in a new project, usable only by the Google account that created the project, with no test users, no weekly token expiry and no verification or unverified-app warning) as the main route, and the established route (an External app in Testing mode with the owner added as a test user and a Web OAuth client) as the fallback, reachable from the same step without leaving the guide.
   - Personal mode needs a new Google project; an existing External project cannot be converted. The step says so.
   - In Personal mode, the account that signs in at step 4 must be the Google account that created the project; the step says so. While it is unknown whether a YouTube channel owned by a Brand Account can be authorized this way, the step says that too, next to the main route ("not yet known whether channels owned by a Brand Account work; if yours is one and it fails, use the fallback").
   - Weekly reconnection applies only to the fallback: the fallback route states that Google expires YouTube authorizations of apps in External/Testing mode every 7 days, so the owner will have to reconnect weekly, and how to recognize and do that. Personal mode has no such expiry, and the guide does not warn of one there.
   - For a Google Workspace account, the step says that the Workspace administrator may have to allow the YouTube scopes.
   - If step 4 fails in a way that Personal mode explains (AC9), the guide offers the fallback route.

### Credentials

5. **Google's client file, as downloaded.** YuHaul accepts the OAuth client JSON file that Google offers for download, unmodified, as the way to give it the client ID and secret. It checks that the file is a Web application client, that it lists this installation's redirect URI, and that it contains a client ID and secret, and reports any mismatch under AC9 before it is used.
   - The secret is never shown back in the interface, in logs or in error messages after it has been given ([BR-001](br-001-secure-youtube-account-connection.md) AC4, AC11). The guide shows only that a client is configured, its client ID and the redirect URIs it lists.
   - An installation configured the existing way (the client ID, secret and redirect URI provided to the server's environment, for example from the `yuhaul-oauth` Kubernetes secret) keeps working, and the guide shows step 3 as complete.
   - *Open for the architect (security-sensitive):* how and where the owner enters or places the client file and how YuHaul stores it. YuHaul has no login of its own; the administration interface is protected only by BasicAuth at the ingress, so a page that accepts secrets is a security decision. This requirement does not choose between, for example, an upload through the interface, a file or secret mounted by the operator, or another way.

### Resuming and re-entry

6. **Progress follows the real state.** Each step shows as complete exactly when the system's state satisfies it (agreement recorded, credentials configured and valid, account connected, playlist list loaded, route saved, lookback saved, schedule saved), not because the owner clicked through it. Steps done outside the guide (in Settings, or by the operator for credentials) count.
7. **Leave and resume.** The owner can leave the guide at any step, close the browser, restart YuHaul or open YuHaul from another browser. On return, the guide opens at the first incomplete required step, with completed steps shown as done; nothing completed is lost or repeated. Until setup has finished (AC3), every page the owner opens leads back to the guide while a required step is incomplete (BR-047's terms and privacy pages stay reachable). After setup has finished, AC8 applies instead.
8. **Re-entry after setup.** After steps 1–5 are complete, the guide closes and the normal interface (the Board) opens. The guide stays reachable from Settings, showing each step's current status. Reopening it changes nothing by itself; from it the owner can redo a step (for example replace the client credentials, reconnect YouTube, reload playlists) through the same actions as elsewhere. If a required step later stops being satisfied, the interface says which step needs attention and links to it, with a prominence that matches its effect:
   - **A lapse that stops hauls** (the client credentials missing or invalid, the account disconnected or needing reconnection, or a new privacy policy version not yet agreed, [BR-047](br-047-terms-of-use-and-privacy-policy.md) AC5) is shown where the owner sees what needs them on the Board, as well as in the guide's status in Settings.
   - **A lapse that does not stop hauls** is shown where it matters and in the guide's status in Settings, not on every page. The case today is the saved playlist list, which expires after 30 days: hauls keep running and delivering to the playlists already chosen; only choosing a playlist needs the list. It is shown in the guide's status in Settings and on the load/refresh line of every playlist picker, each with the action to reload.
   - No lapse after setup sends every page back to the guide.
   Falsified by: an expired playlist list shown as a Board-wide problem or redirecting pages to the guide, or a missing client or disconnected account shown only in Settings.

### Errors

9. **Every failure says what and how to fix.** Each failure in a guide step names, in plain words, what went wrong and what the owner should do, and keeps the step's progress. At least these cases are told apart:
   - the client file is not valid JSON, not a Google OAuth client file, or a client of the wrong type (not a Web application);
   - the client does not list this installation's redirect URI (show the exact URI to add);
   - Google rejects the redirect URI at sign-in (`redirect_uri_mismatch`);
   - the YouTube Data API v3 is not enabled for the project (link to enable it);
   - Google refuses access because the signed-in account is not allowed: in Testing mode the account is not a test user; in Personal mode the account is not the one that created the project (Google's `client_user_mismatch`). For the Personal-mode case the message says to sign in with the creating account, and, if the YouTube channel belongs to a Brand Account, that such channels may not work in Personal mode and the fallback route is the alternative;
   - the owner declined or unticked a required scope;
   - the owner cancelled the Google sign-in;
   - Google is unreachable or YouTube's quota is used up while loading playlists (the step can be retried later; nothing is lost);
   - anything else: a general failure with a safe reason and a retry, never a raw provider message, token or secret.

## Verification semantics

- Start a fresh install with no client: the server starts, the interface opens the guide at the terms; no other page is reachable before agreement; no run starts (AC1–AC3).
- Walk steps 1–5 with a valid client file; stop after step 3, restart YuHaul and open another browser: the guide resumes at step 4 with steps 1–3 done (AC6–AC7).
- With steps 1–5 complete and no route, no scheduled run starts; the guide warns before Haul Now; turning scheduled hauls on starts runs at the next scheduled time (AC3).
- Feed each AC9 case (wrong file type, missing redirect URI, disabled API, non-test-user account, declined scope, cancelled sign-in, quota exhausted): each shows its own message and fix, and progress is kept; no secret appears in the interface or logs (AC5, AC9).
- An installation configured through the environment shows step 3 complete; its secret is never displayed (AC5).
- After setup, reopen the guide from Settings: statuses match the real state and nothing changes. Disconnect the account: the Board says it needs attention and points to step 4. Let the saved playlist list expire: hauls still run; Settings → Setup and the playlist pickers show step 5 needs a reload; the Board does not, and no page redirects to the guide (AC7, AC8).
- Step 2 shows Personal mode first, with the new-project, creating-account and Brand-Account notes and no expiry warning, and the fallback with the weekly-expiry warning (AC4). Signing in with another account in Personal mode gives the `client_user_mismatch` message with the Brand-Account hint (AC9).

## Derived from

- **Owner decisions 2026-12-12:** a first run "kind of like the old installation wizards", with Yu guiding the owner through the first-run and installation steps; Google's Personal mode as the main route with today's route as a fallback carrying a weekly-expiry warning; YuHaul reads Google's downloaded client JSON directly. Prompted by a friend who found YuHaul hard to install.
- Research of 2026-12-11 (relayed): the Google steps (project, YouTube Data API v3, consent screen with test users in External/Testing mode, whose YouTube authorizations expire after 7 days; Web OAuth client with redirect `https://<host>/api/auth/callback` and scopes `youtube.readonly` and `youtube`); `gcloud` can create the project and enable the API but no longer the consent screen or OAuth client; Personal mode at `console.cloud.google.com/auth/overview/personal`.
- Google's help pages, fetched 2026-12-12 (critic): Personal-mode apps "are not subject to the OAuth user cap or 7-day test user token expiration" (answers 15544987, 15549945) and need no verification and show no unverified-app warning, stated for all scopes, YouTube not named (answers 7454865, 15549049); Workspace accounts may need admin configuration for restricted scopes; only the account that created the project can authorize, others get `client_user_mismatch`; an existing External project cannot be converted; no source says whether a Brand-Account channel can be authorized (many channels are Brand Accounts, answer 7001996) — AC4, AC9.
- [BR-047](br-047-terms-of-use-and-privacy-policy.md) AC2 — agreement first. [BR-001](br-001-secure-youtube-account-connection.md) — connection, secret handling. [BR-016](br-016-configurable-scheduled-runs.md) AC7 — schedule and its zone. [BR-002](br-002-subscription-discovery-without-live-monitoring.md) AC12 — lookback. [BR-039](br-039-final-outcomes-are-never-reprocessed.md) — why a haul before routes is harmful.
- *Specification choices:*
  - AC2: steps 1–5 are required because each later feature depends on them; route, lookback and schedule are first-run settings the owner meets anyway, so they are offered but skippable; keeper playlists and corpus import are later refinements.
  - AC3 keeps scheduled hauls off on a fresh install until the owner turns them on, because a haul before routes exist would finally reject everything it finds and spend quota for nothing.
  - AC8 grades a lapse by its effect: a lapse that stops hauls must be seen at once; an expired playlist list stops nothing, so a Board-wide alarm every 30 days would teach the owner to ignore it. Raised by the designer (`94d61b8`).
  - AC6 reads progress from state rather than a separate wizard record, so steps done in Settings or by the operator count and resuming survives restarts and other browsers.
  - AC9's list follows the failures the researched setup steps can produce.

## Depends on

- [BR-047](br-047-terms-of-use-and-privacy-policy.md) (agreement before use)
- [BR-001](br-001-secure-youtube-account-connection.md) (account connection, credential protection)
- [BR-050](br-050-installation-guide-and-setup-script.md) (install guide and setup script)
- [BR-016](br-016-configurable-scheduled-runs.md), [BR-002](br-002-subscription-discovery-without-live-monitoring.md), [BR-003](br-003-multiple-ordered-route-definition.md), [BR-004](br-004-route-conditions-and-playlist-actions.md) (optional first-run settings)
- [BR-039](br-039-final-outcomes-are-never-reprocessed.md) (final outcomes)
- [BR-029](br-029-responsive-administration-interface.md) (desktop and mobile)
