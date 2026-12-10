# Technical notes

The README is the tour. This file keeps the build and map detail that is useful when changing the game.

## Project layout

- `src/main.ts` wires the menu, run, settings, statistics, sharing and replay together.
- `src/globe/` is the Atlas and Low-poly WebGL globe, the pin layer and the camera controls.
- `src/zen/` is the separate Cork globe, painterly progress and Zen session.
- `src/game/` holds the run rules, seeded shuffle, replay recorder, best times and statistics.
- `src/data/` loads `public/data/world.json`, expands the small-state shapes and does hit testing.
- `src/ui/` is the start, end, settings and statistics screens, the HUD and the share card.
- `e2e/` is the Playwright suite; `tests/` is the Vitest suite.

## Build and test

Node 22 is the target.

```bash
npm ci
npm run dev
npm test
npm run e2e
npm run build
```

`npm run build` type-checks with `tsc --noEmit`, then bundles to `dist/`. `npx vite preview` serves the result. There is no `preview` script, so Vite’s default port is 4173.

`npm run e2e` builds a test bundle to `dist-test/` and starts a preview server on port 4174 itself. The first run needs `npx playwright install`. The suite includes the axe accessibility checks and runs against `dist-test`, never a production build.

`npm run build:test` makes the same test bundle without starting the server, which is useful for screenshot scripts.

## Map and borders

Country shapes, borders and coastlines come from **Natural Earth 5.1.2**. The build uses four files:

- `ne_10m_admin_0_countries_ukr` for Ukraine, Russia, Cyprus, Morocco, Western Sahara and Somalia.
- `ne_10m_admin_0_countries_pse` for Israel, Palestine and Syria.
- `ne_10m_admin_0_countries` for countries near Europe and small states.
- `ne_50m_admin_0_countries` for the rest.

Detail is picked per country: 10m near Europe and for countries under 30,000 km², 50m for the large ones. Antarctica is dropped.

The playable list is **197 by default**: the 193 UN members plus Vatican City, Palestine, Kosovo and Taiwan, each of which can be switched off in Settings. No other territory gets a flag; those land masses are drawn grey. A country’s whole geometry counts, overseas parts included: French Guiana is France, Hawaii is the US. Drawing and hit testing use the same polygons, so the shape on screen is the shape that counts.

Small states are enlarged on Easy and Medium and true size on Hard. The build grows their main islands toward 30 km across. The enlarged shape is drawn above its neighbours and is what the hit test judges, so it wins where they overlap.

### Disputed places

**Judged as** means the country a pinned dot counts for.

| Place | Drawn as | Judged as |
|---|---|---|
| Crimea | as the World view setting says: Ukraine by default, or Russia | the same |
| Northern Cyprus | Cyprus, the whole island | Cyprus |
| Somaliland | Somalia | Somalia |
| Western Sahara | its own territory, grey because it isn’t playable | no target: a commit there is a miss |
| Golan Heights | Syria | Syria |
| Jerusalem | West Jerusalem as Israel, East Jerusalem as Palestine | the same split |
| Palestine | Palestine, the West Bank and Gaza | Palestine |
| Kosovo | Kosovo, its own country | Kosovo |
| Taiwan | Taiwan, its own country | Taiwan |
| Kashmir | as Natural Earth draws it: the Indian- and Pakistan-administered parts and Aksai Chin as India, Pakistan and China | whichever of those countries is under the pin |

Kashmir is left as Natural Earth draws it. The `_ukr` and `_pse` files carry the UN position for Crimea, Cyprus, Western Sahara, Somaliland, the Golan and Jerusalem. Taiwan is its own country when enabled in World view. Crimea’s fill, borders and hit test change together, so what is drawn is always what is judged.

### World view storage

Best times and statistics are kept separately for each set of extras. The old stored bests were set with all four extras on and stay under that set.

## Sharing and replay

At the end of a Timed run, **Share** builds a 1080×1350 PNG of the finished run with the time, region, level, flag count, misses and seed, plus a link with the seed, level, region and extras. A shared link’s extras apply to that visit only and are never saved to your settings; the link never carries the Crimea choice. A share link always opens Timed, whatever mode was last played. The first run uses the link’s seed, then the seed leaves the address bar.

The share card starts in the style of the live globe and remembers only its theme. Its globe can be Atlas, Low-poly or Cork. If Cork cannot load for the card, the card falls back to Atlas and the dialog repaints with Atlas selected. For World, the card uses a flat atlas so all flags fit.

**Watch replay** plays the run back in real time, camera moves and commits included. A new best stores its replay with the best time; the replay on screen never travels in a share link.

## What is stored

Everything is in `localStorage` on this device. Reads are validated and writes are failure-safe, so blocked or full storage only means the game stops remembering; it never stops a run.

- `terrapin.theme` — System, Light or Dark.
- `terrapin.globeStyle` — Atlas, Low-poly or Cork.
- `terrapin.mode` — Practice, Zen or Timed (stored as `practice`, `zen`, `speedrun`).
- `terrapin.region` — the last region you picked.
- `terrapin.extras` — the optional World view countries you turned on.
- `terrapin.crimea` — Ukraine or Russia.
- `terrapin.reticle` — Dot, Laser, Crosshair or Shadow.
- `terrapin.hints` — whether Practice hints are on.
- `terrapin.cardLook` — the share card theme, Dark or Light.
- `terrapin.zen.muted` — whether Zen sound is muted.
- `terrapin.zen.progressMigrated` — one-time marker for the Zen level rename.
- `terrapin.zen.progress.<region>.<level>.<extras>` — Zen’s saved order, placed flags and pins. The all-four extras set uses their codes joined by hyphens, e.g. `va-ps-xk-tw`; `none` means no extras.
- `terrapin.best.<level>` for Europe and `terrapin.best.<region>.<level>` for the other regions — bests with all four extras on. Every other set uses `terrapin.best.<region>.<level>.<extras>`, Europe included. Each best includes its replay: seed, camera positions, commits and time.
- `terrapin.stats` or `terrapin.stats.<extras>` — runs started and finished, total misses, and up to 500 finished runs for that set of extras. The unsuffixed key is the all-four set.

The reset in Statistics clears the history and best times; Zen progress is separate and is cleared by **Start over** inside Zen. `sessionStorage` holds `terrapin.reloaded`, the one-shot guard that reloads a page once after a new deploy.

## Asset pipeline

The built files live in `public/` and are committed, so the scripts are only needed when the data or art changes.

| Script | What it does |
|---|---|
| `npm run data` | Downloads Natural Earth 5.1.2 when it isn’t cached in `.cache/`, then writes `public/data/world.json` with all land, 197 playable countries and the enlarged small-state variants. |
| `npm run flags` | Copies the flags from `node_modules/flag-icons` to `public/flags/`. Switzerland and Vatican City use their square variants. |
| `npm run texture` | Downloads NASA Blue Marble once, then bakes `public/textures/land.jpg` and `ocean.jpg`. |
| `npm run cork` | Bakes the Cork globe’s albedo and normal texture set. |
| `npm run zen` | Downloads NOAA ETOPO 2022 once, then bakes the Zen height, normal and painterly paint maps into `public/zen/`. |
| `npm run loader` | Bakes the loading screen’s low-poly globe and the Europe flag sprites into `public/loader/`. |
| `npm run cork-loader` | Bakes the loading screen’s cork globe frames. |

Run `data`, then `flags`, then `loader`; `texture`, `cork` and `zen` are independent. `data`, `texture`, `cork` and `zen` need network access on a fresh checkout. The Cork assets are about 4.6 MB and load only when Cork is chosen or Zen starts; there is no service worker, so they are fetched again on a later visit.

## Loading screen

The loader is inline in `index.html` so its art paints before the app script or stylesheet. It picks a flag from the saved World view, so the optional extras stay hidden by default, and it talks to the same saved theme. The wordmark and all app type use Fraunces and Figtree served by the app. Icons come from Phosphor; flags from flag-icons.

The app header has the PWA manifest, icons, iOS home-screen tags and the Open Graph and Twitter card metadata. The app icon is `public/icon.svg` (a flag planted at the North Pole); the PNG sizes and `favicon.ico` are rendered from it.

## Test hooks

Test and dev builds expose hooks that are absent from production:

- `window.__terrapin` — `setView`, `view`, `project`, `snapshot`, `stats`, `setStyle`, `bench` and `state`. This is the Timed app.
- `window.__zen` — the Zen session’s `state`, `setView`, `view`, `stats`, `project`, `paint`, `holdPaint` and `idGrid`.
- `#pins.__pins` and `#zen-pins.__pins` — the pin layers, so a screenshot script can plant a dense cluster without touching the app’s own surface.
- `?debug` — shows a **Debug: end** button that places every remaining flag and finishes the run. The run is not saved.
- `window.__terrapinCountMs` — shortens or skips the 3-2-1 count-in.

The phone screenshots in `docs/images/`, the header and the social card are real renders of these builds. The header and social card place the app’s globe render beside the wordmark; they are not mock-ups of the UI.
