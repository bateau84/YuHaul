# YuHaul web interface

The Depot Board: YuHaul's admin interface, a React and TypeScript single-page app built with Vite. The Go server serves the built files and the REST API on one port. How to use it is in the [user guide](../docs/user-docs/user-guide.md); the accepted design is the [Depot Board design specification](../docs/design/design-spec/depot-board-redesign.md).

## Commands

Node 24 is used in CI.

```sh
npm ci          # install the locked dependencies
npm run dev     # Vite dev server on http://localhost:5173, /api proxied to http://localhost:8080
npm test        # Vitest (jsdom)
npm run lint    # Oxlint
npm run build   # type-check and build into dist/
npm run test:after-hours  # real-Chrome check of the animated postcard art (not part of npm test)
```

`npm run test:after-hours` drives Chrome (`/usr/bin/google-chrome`, or set `CHROME_BIN`) through the postcard art of all 14 themes and the Board's postcard stack. Set `AFTER_HOURS_EVIDENCE_DIR` to keep its screenshots.

`npm run dev` needs a YuHaul server on port 8080 for the API. The tests use a fetch mock (`src/test/setup.ts`) over the demo data in `src/api/mock.ts`, so they need no server.

## Where things are

| Path | Contents |
|---|---|
| `src/views/` | One component per page (Board is `Overview.tsx`, journeys are `DecisionDetailView.tsx`) |
| `src/components/ui/` | Shared parts: `YuStage`, `Board`, `Panel`, `Chip`, `Switch` and others |
| `src/yu/` | Yu: the drawing (`Yu.tsx`), its scene, moods, speech, calendar outfits, sky and the "Yu & looks" preferences |
| `src/api/` | API client; `mock.ts` holds demo data for tests |
| `src/index.css` | Design tokens (colours, radii, type) as CSS custom properties |

The Yu images in `docs/assets/` were rendered once from `src/yu/Yu.tsx` (v1.8.1); they do not update when Yu's drawing changes.
