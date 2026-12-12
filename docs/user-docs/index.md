# User and operator documentation

- [Using YuHaul](user-guide.md): the Depot Board, the depot words on screen (haul, Haul Now, test drive, holding bay, delivered, turned away, no entry, journey), the menu, what Yu's moods mean, outfits, sky and the Motion and chattiness settings, hauls and journeys, restart and catch-up behaviour, loading the saved playlist list, and the Insights channel figures. Marks what is still coming.
- [Installation and Google setup](installation.md): Google project, OAuth Web client, credentials and deployment from the v1.17.0 release.
- [Deploying YuHaul](deployment.md): Kubernetes setup, operator-provided login and HTTPS, optional Traefik, YouTube authorization, persistent data, container-only use and upgrades.
- [Upgrade notes](upgrade-notes.md): which release uses which database version, and what an operator must do before or after deploying a release that changes the database, including backups and rollback. Covers the saved playlist list (database version 33, `v1.5.2`; press **Load playlists from YouTube** once after deploying), the retirement of channel advisories with the advisory-notes export (version 34, `v1.8.0`) and discovery keeping what it found (version 35, `v1.8.1`).
- [Change log](log.md)
