---
type: scenario
title: "SC-015: A friend installs YuHaul (desktop one evening, phone the next morning)"
description: "Design scenario SC-015: Kari installs YuHaul with Docker, agrees to the terms, uses the setup script and Personal mode, gets the redirect address wrong once and fixes it from the exact message, stops for the night, resumes on her phone at Connect YouTube, loads playlists, makes one route, turns on hauls and reaches the Board; branches cover a refused account (Brand Account, Testing-mode fallback), a Google error page that never returns, YouTube's quota, and a broken client file after setup."
tags: [design, scenario, sc-015, setup, onboarding]
status: accepted
timestamp: 2026-12-12T00:00:00Z
relationships:
  stories: [docs/design/user-stories/us-028-set-up-yuhaul-with-yu.md]
  design: docs/design/design-spec/first-run-setup-guide.md
---

# SC-015: A friend installs YuHaul (desktop one evening, phone the next morning)

**Context:** Kari has started YuHaul with Docker on her home server, with the data folder mounted at `/data`, and opens it on her laptop. She has `gcloud` installed and signed in on her laptop but no source checkout. Her YouTube channel belongs to her personal Google account.

**Goal:** a working YuHaul that delivers new "lofi" videos to her "Chill" playlist twice a day.

**Task sequence:**
1. The guide opens at **Step 1 of 5: Before you start**. Yu, holding a clipboard, greets her. She reads the summary and presses **Agree and continue**. Focus moves to **Step 2 of 5: Create your Google project**.
2. Personal mode is pre-chosen. She selects **Download setup script**, saves it on her laptop, and runs the displayed command there with signed-in `gcloud`. It opens Google's Personal-mode page. There she creates a Web application client, pastes the redirect address copied from the guide, downloads Google's client file and presses **I have the file**. Step 3 opens even though step 2 is not yet done. If she leaves before Check succeeds, she returns to step 2 and can reach step 3 again.
3. She copies the file into `/data` and presses **Check the file**. *"⚠ The file doesn't list this installation's address."* It shows `https://yuhaul.kari.example/api/auth/callback` with **Copy**, and "The file lists: http://localhost:8080/api/auth/callback". She adds the address on Google's page, downloads the file again, replaces it and checks again: *"✓ YuHaul is using this client."* She closes the laptop.
4. The next morning she opens YuHaul on her phone. The guide opens at **Step 4 of 5: Connect YouTube**; under **All steps**, steps 1–3 read "● DONE". She presses **Connect YouTube**, signs in at Google, keeps both boxes ticked and returns: *"✓ Connected as Kari’s Channel."*
5. **Step 5:** **Load playlists from YouTube**, then *"✓ Loaded 12 playlists from YouTube."* and the note that the required steps are done.
6. She makes the route Chill ("lofi" → Chill), skips **How far back**, turns on scheduled hauls at 06:00 and 18:00, and presses **Finish**. **YuHaul is ready** lists what's set. **Go to the Board** opens the Board.

**Observable success:**
- At every point the setup board shows what's done.
- The one mistake was fixed from the message alone.
- Stopping overnight and switching devices cost nothing.
- No haul ran before step 5, and the first scheduled haul runs at 18:00.

**Failure and edge branches:**
- **Script download fails:** she retries the browser download or follows the manual Console instructions; she can continue without a source checkout or a script. Downloading alone never completes a setup step.
- **Wrong account / Brand Account:** her channel belongs to a Brand Account and Google refuses. *"⚠ Google didn't let this account connect."* The Personal-mode paragraph names the creating-account rule and the Brand-Account possibility. **Use Testing mode instead** takes her to step 2 with Testing mode chosen, including its weekly reconnection warning.
- **Google shows an error and never returns:** she comes back to the tab herself. The guide, still at step 4 with an attempt pending, says *"Google didn't send you back to YuHaul."* and lists the two common causes, with the exact address to add.
- **YouTube's quota is used up at step 5:** Yu is out of fuel. *"YouTube's quota for today is used up, so the list can't be loaded now. Try again after the reset at 09:00. Nothing is lost."*
- **Later, the client file is deleted while the client is active:** there is no promised immediate detection. On **Check the file**, the missing-file result appears and the current client remains in use; the result and repair appear only in step 3 and Settings, with no Board-wide credential notice. If a different valid client is checked instead, `restart_required` explains that restarting uses it, while Yu stays Ready. Startup also revalidates. If no client is active after onboarding, the Board setup notice links to step 3. No new haul gate is assumed.
- **She presses Haul Now with no route:** *"Haul with no routes?"* opens, with focus on **Add a route**.

## Derived from

- [US-028: Set up YuHaul with Yu's help](../user-stories/us-028-set-up-yuhaul-with-yu.md)
- [BR-049](/docs/requirements/requirements/br-049-guided-first-run-setup.md) AC1–AC9, [BR-050](/docs/requirements/requirements/br-050-installation-guide-and-setup-script.md) AC3
