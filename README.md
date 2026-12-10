# Terrapin

Terrapin is a flag and geography speedrun game on a 3D globe, in the browser. A flag on a toothpick waits at the centre of the screen; you spin and zoom the globe until the right country is under it, then plant it as fast as you can.

## How to play

The flag stays fixed at the centre of the screen. A dot under it shows exactly where it will land. You move the globe, not the flag: line the dot up with the country and commit. North stays up, and the globe never rolls.

### Controls

- **Touch:** drag with one finger to turn the globe, pinch to zoom and tap to commit. A gesture that uses two fingers never commits.
- **Mouse:** drag to turn, scroll to zoom and click to commit. Release a quick drag and the globe glides to a stop; a click during the glide only stops it.
- **Keyboard:** arrow keys turn, `+` and `-` zoom, and Space or Enter commits. Space and Enter pressed on a focused button stay with that button.
- **Reduced motion:** a drag doesn’t glide after you let go.

Every run opens with a 3-2-1 count-in. The timer starts when the first flag appears and counts in `m:ss.t`. A correct commit plants the flag and fills the country. A wrong one pops the pin back, adds 2 seconds and leaves the same flag up. You can’t skip.

### Levels

| Level | Country name | Borders | Small states |
|---|---|---|---|
| Easy | shown | shown | enlarged |
| Medium | hidden | shown | enlarged |
| Hard | hidden | hidden | true size |

Hard keeps the painted coastlines and terrain; it only drops the country border lines. A wrong commit costs 2 seconds at every level.

### Globe style

Settings has a **Globe style** choice: **Atlas** (the default painted globe), **Low-poly** (the loader's faceted look) and **Cork**. Atlas and Low-poly share the same shapes, borders and hit testing as before. Cork reuses Zen's carved cork relief and painterly fill for Speedrun: a correct commit fills instantly instead of spreading, countries outside the chosen region become grey-brown cork, and Hard keeps the relief and blue sea but drops the country border lines. The Cork assets (NOAA ETOPO relief, normal map, paint and cork tiles, about 4.6 MB) load only when Cork is chosen or Zen starts; a failed load falls back to Atlas with a message. The share card is always the dark Atlas poster whatever style you play.

### Zen mode

The start screen has a **Speedrun / Zen** switch. Speedrun is the default and your choice is remembered. A share link always opens Speedrun.

Zen has two levels: **Easy** (the flag with the country name) and **Normal** (the flag only). It uses the same regions and World view options as Speedrun. There is no timer and no penalty. A correct flag plants with a cork tap, a small wobble and paint spreading out from the pin. A wrong flag lifts and floats back while the HUD gently says what is there. The count is `12 / 44`, never a clock.

Progress is saved on this device after every placement, per region, level and set of World view extras. Reopening Zen restores the painted countries, the planted flags and the same remaining order. **Start over** asks for confirmation; the back arrow does not, because progress is already saved. Zen never writes Speedrun best times or statistics.

Zen's code and textures load only when you choose it, so the Speedrun start stays light. Its cork relief is NOAA ETOPO, exaggerated so mountains read, with a normal map for detail. The same cork renderer can be chosen as Speedrun's Cork globe style in Settings. Sound is synthesised with Web Audio only: a cork tap, a rising pentatonic note per placement and a very quiet ambient pad. It starts only after a gesture, the mute button is remembered, and sound sleeps when the tab is hidden. Under reduced motion the paint appears at once and there is no wobble.

### Regions

- **Europe** (44 by default; 46 with Vatican City and Kosovo)
- **Africa** (54)
- **Americas** (35), Central America and the Caribbean included
- **Asia & Oceania** (61 by default; 63 with Palestine and Taiwan)
- **World** (193 by default; 197 with all four extras)

Europe is the default and your choice is remembered. Countries outside the chosen region are grey, and the camera opens on the region. Russia plays in both Europe and Asia & Oceania, so the region lists add up to 198 while the full World list has 197 countries.

### World view

Settings has a **World view** part. The playable list is the 193 UN members plus Vatican City, Palestine, Kosovo and Taiwan, which are checkboxes, all on by default. Crimea is a choice of Ukraine (default) or Russia. Changing either applies straight away.

An unchecked extra has no flag and counts as part of another country: Vatican City as Italy, Palestine as Israel, Kosovo as Serbia, Taiwan as China. It is drawn and painted with that country; the border line between them still shows. Crimea's fill, borders and hit test change together, so what is drawn is always what is judged.

Best times and statistics are kept separately for each set of extras. The old stored bests were set with all four extras on and stay under that set.

### Share and replay

At the end you get your time, misses and splits at every 10th flag and at the last. **Share** builds a 1080×1350 PNG of the finished run with the time, region, level, flag count, misses and seed, plus a link with the seed, level, region and extras. A shared link's extras apply to that visit only and are never saved to your settings; the link never carries the Crimea choice. If the browser can share files, you get the native share sheet; otherwise the image downloads and the link is copied. For World, the card uses a flat atlas so all flags fit. **Watch replay** plays the run you just finished back in real time, camera moves and commits included. The replay stays on your device and never travels in a share link.

Every run shuffles a new order. A shared link’s seed seeds the first run only, then leaves the address bar.

## Run it

```bash
npm install
npm run dev
```

Open the URL Vite prints.

```bash
npm run build
npx vite preview
```

`npm run build` type-checks with `tsc --noEmit` and bundles to `dist/`. There’s no `preview` script, so `npx vite preview` serves `dist/` on port 4173 by default.

```bash
npm run test
npm run e2e
```

`npm run test` runs the Vitest unit tests in `tests/`. `npm run e2e` runs Playwright: it builds a test bundle to `dist-test/` and starts a preview server on port 4174 itself. The first time, install the browser with `npx playwright install`. The e2e run also includes the axe accessibility checks.

### Asset scripts

The built files live in `public/` and are committed, so you only need these when the data or art changes.

| Script | What it does |
|---|---|
| `npm run data` | Downloads Natural Earth 5.1.2 when it isn’t cached in `.cache/`, then writes `public/data/world.json` with all land, 197 playable countries and the enlarged small-state variants. |
| `npm run flags` | Copies the 197 flag SVGs from `node_modules/flag-icons` to `public/flags/`. Switzerland and Vatican City use their square variants. |
| `npm run texture` | Downloads NASA Blue Marble once, then bakes `public/textures/land.jpg` and `ocean.jpg`. |
| `npm run zen` | Downloads NOAA ETOPO 2022 once, then bakes the Zen height, normal and painterly paint maps into `public/zen/`. |
| `npm run loader` | Bakes the loading screen’s low-poly globe and all 46 Europe flag sprites into `public/loader/`, using `public/data/world.json` and `public/flags/`. Its Europe flag pool follows the active World view, so the optional extras stay hidden by default. |

Run `data`, then `flags`, then `loader`; `texture` and `zen` are independent. `data`, `texture` and `zen` need network access on a fresh checkout.

## Map and borders

Country shapes, borders and coastlines come from **Natural Earth 5.1.2**. The build uses four files:

- `ne_10m_admin_0_countries_ukr` for Ukraine, Russia, Cyprus, Morocco, Western Sahara and Somalia.
- `ne_10m_admin_0_countries_pse` for Israel, Palestine and Syria.
- `ne_10m_admin_0_countries` for countries near Europe and small states.
- `ne_50m_admin_0_countries` for the rest.

Detail is picked per country: 10m near Europe and for countries under 30,000 km², 50m for the large ones. Antarctica is dropped.

The playable list is **197 by default**: the 193 UN members plus Vatican City, Palestine, Kosovo and Taiwan, each of which can be switched off in Settings. No other territory gets a flag; those land masses are drawn grey. An unchecked extra counts as the country it joins (see World view). A country’s whole geometry counts, overseas parts included: French Guiana is France, Hawaii is the US. Drawing and hit testing use the same polygons, so the shape on screen is the shape that counts.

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

Kashmir is left as Natural Earth draws it. The `_ukr` and `_pse` files carry the UN position for Crimea, Cyprus, Western Sahara, Somaliland, the Golan and Jerusalem. Taiwan is its own country when enabled in World view.

## Privacy

The game runs entirely in your browser. There’s no account, backend, analytics or tracking. The only requests are for the app’s own files (HTML, JS, CSS, fonts, `world.json`, flags, textures and loader art) from wherever you loaded it. The only external link is the studio credit, and it opens only when you click it.

Everything the game remembers sits in `localStorage` on this device:

- `terrapin.theme` — System, Light or Dark.
- `terrapin.globeStyle` — Atlas, Low-poly or Cork.
- `terrapin.mode` — Speedrun or Zen.
- `terrapin.region` — the last region you picked.
- `terrapin.extras` — the optional World view countries you turned on.
- `terrapin.crimea` — Ukraine or Russia.
- `terrapin.zen.muted` — whether Zen sound is muted.
- `terrapin.zen.progress.<region>.<level>.<extras>` — Zen's saved order, placed flags and pins for that region, level and extras set.
- `terrapin.best.<level>` for Europe and `terrapin.best.<region>.<level>` for the other regions — bests with all four extras on. Other sets add `.<extras>` to those names; `none` is the default set. Each best includes its replay (seed, camera positions, commits and time).
- `terrapin.stats` or `terrapin.stats.<extras>` — runs started and finished, total misses, and up to 500 finished runs for that set of extras. The unsuffixed key is the all-four set.

The reset in Statistics clears the history and best times; Zen progress is separate and is cleared by **Start over** inside Zen. A blocked or full storage just means the game stops remembering; it never stops a run. When you share, the image and link go to whatever app you pick; the game doesn’t upload them anywhere itself.

## Credits

| Asset | Used for | Licence |
|---|---|---|
| Natural Earth 5.1.2 | country shapes, borders and coastlines | public domain |
| NOAA ETOPO 2022 60 arc-second | Zen and Cork relief and bathymetry | public domain |
| NASA Blue Marble Next Generation, August 2004, topography and bathymetry | painted terrain, ocean and the Zen/Cork painterly coat | public domain |
| flag-icons 7.6.0 | the 197 flags | MIT |
| Phosphor Icons 2.1.1 | UI icons | MIT |
| Fraunces 5.3.1 | display type | SIL Open Font License 1.1 |
| Figtree 5.3.1 | UI type | SIL Open Font License 1.1 |
| three.js 0.187.0 | 3D globe | MIT |
| d3-geo 3.1.2 | spherical geometry and point-in-polygon | ISC |
| earcut 3.2.4 | triangulation | ISC |

Build and test tools (Vite, TypeScript, sharp, Vitest, Playwright and axe-core) don’t ship in the built site.

---

Made with ♥ by [No More Names Studio](https://nomorenames.studio).
