<p align="center"><img src="docs/images/header.png" alt="The Terrapin icon, a flag planted at the North Pole, and the Terrapin wordmark, over a darkened globe of Europe" width="100%"></p>

# Terrapin: find the country for the flag

Terrapin is a free, open-source geography game that runs in your browser. A flag on a toothpick waits at the centre of the screen; spin and zoom the globe until the right country is under it, then plant it. There is a quiet practice mode, a no-clock Zen mode that slowly paints the world, and a Timed mode with best times.

**[Open Terrapin](https://terrapin.nomorenames.studio/)**, no install and no account.

## How to play

The flag stays fixed at the centre. A dot under it shows exactly where it will land, and you move the globe, not the flag: line the dot up with the country and commit. North stays up, and the globe never rolls.

- **Touch:** drag with one finger to turn the globe, pinch to zoom and tap to commit. A gesture that uses two fingers never commits.
- **Mouse:** drag to turn, scroll to zoom and click to commit. A quick drag glides to a stop; a click during the glide only stops it.
- **Keyboard:** arrow keys turn, `+` and `-` zoom, and Space or Enter commits.
- **Reduced motion:** a drag doesn’t glide after you let go, and Zen’s paint appears at once.

A correct commit plants the flag and fills the country. A wrong one in Timed pops the pin back, adds 2 seconds and leaves the same flag up. You can’t skip a flag.

<table>
  <tr>
    <td width="33%"><img src="docs/images/start-phone.jpg" alt="The Terrapin main menu on a phone, over the globe: region, Practice, Zen and Timed, difficulty and Start"></td>
    <td width="33%"><img src="docs/images/play-phone.jpg" alt="A Timed run in progress on Europe: Ukraine’s flag in hand, five flags placed, the timer at five seconds"></td>
    <td width="33%"><img src="docs/images/zen-phone.jpg" alt="Zen Easy on the cork globe: country names on the map, fifteen countries painted green and Albania’s flag in hand"></td>
  </tr>
</table>
<p align="center"><sub>The menu, a Timed run on Europe, and Zen Easy on the cork globe.</sub></p>

## Practice

Practice is for learning the map. Country names and borders are on, small states are enlarged, and after ten seconds on one flag the target country blinks as a hint. A clock runs for interest but misses cost nothing. Nothing is saved: no best time, no statistics, no share card.

## Zen

Zen has no timer and no penalty. Place a flag and paint spreads out from the pin with a small cork tap; a wrong flag lifts and floats back while the game tells you what is there. Progress is saved on this device after every placement, per region, level and set of World view extras, so closing the tab and coming back restores the painted countries and the same remaining order.

- **Easy:** names on the globe and on the flag.
- **Normal:** the flag carries the country name.
- **Hard:** flag only.

Zen always uses the carved cork globe. Sound is synthesised in the browser, starts only after a gesture and can be muted; the mute choice is remembered.

## Timed

Timed is the speedrun. Every run opens with a 3-2-1 count-in, then the timer starts and counts in `m:ss.t`. A miss costs 2 seconds and leaves the flag up. At the end you get your time, misses and splits at every tenth flag, plus best times and simple statistics that stay on this device. **Watch replay** plays the run back in real time, camera moves and commits included; the replay never leaves your browser.

## Regions

- **Europe** (46 by default)
- **Africa** (54)
- **Americas** (35), Central America and the Caribbean included
- **Asia & Oceania** (63 by default)
- **World** (197 by default)

Europe is the default and your choice is remembered. Countries outside the chosen region are grey, and the camera opens on the region. Russia plays in both Europe and Asia & Oceania, so the region lists add up to 198 while the full World list has 197 countries.

## Difficulty

In Timed, **Easy** shows country names and borders and enlarges small states, **Medium** keeps borders but drops names, and **Hard** drops names and borders and draws small states at their true size. Practice uses Easy’s names and borders with no penalty. Zen has its own Easy, Normal and Hard ladder, described above.

## Globe styles

Settings has a **Globe style** choice: **Atlas** (painted terrain, borders and coastlines), **Low-poly** (flat faceted colours with soft light, like the loading screen) and **Cork** (carved NOAA relief and a painterly fill, like Zen). Atlas and Low-poly share the same shapes and hit testing. The Cork assets are about 4.6 MB and load only when Cork is chosen or Zen starts; if they cannot load, the game falls back to Atlas and says so.

## World view

Terrapin is a game about maps, not about politics. Borders are contested in many places, and nothing here is meant to take a side or to offend anyone. These are simply the choices that make the game playable, and World view lets you set it up your own way.

The playable list is the 193 UN members plus Vatican City, Palestine, Kosovo and Taiwan. All four are on by default, and each can be switched off in Settings. A place you switch off has no flag of its own and counts as part of another country: Vatican City as Italy, Palestine as Israel, Kosovo as Serbia, Taiwan as China. It is drawn and painted with that country, and the border line between them still shows. Crimea is a choice of Ukraine (the default) or Russia; its fill, borders and hit test change together. Changing any of these applies straight away and keeps best times separate for each set.

## Sharing

At the end of a Timed run, **Share** builds a 1080×1350 PNG with your time, region, level, flag count, misses and seed. The card can be **Dark** or **Light**, and use the **Atlas**, **Low-poly** or **Cork** globe; it starts in the style you were playing. The link carries the seed, level, region and World view extras, so someone can open the same run. For World, the card uses a flat atlas so every flag fits.

If the browser can share files you get the native share sheet; otherwise the image downloads and the link is copied. The game itself uploads nothing.

## Privacy

There is no account, no backend, no analytics and no tracking in the app. The only requests are for the game’s own files from wherever you loaded it, and the only external link is the studio credit, which opens only when you click it.

Everything the game remembers stays in your browser’s local storage on this device: your theme, globe style, mode, region, World view choices, Zen progress, best times and statistics. Clearing site data removes it. Sharing hands the image and link to whichever app you pick; Terrapin does not upload them anywhere.

## Credits and data sources

| Asset | Used for | Licence |
|---|---|---|
| Natural Earth 5.1.2 | country shapes, borders and coastlines | public domain |
| NOAA ETOPO 2022 | Zen and Cork relief and bathymetry | public domain |
| NASA Blue Marble | painted terrain, ocean and the painterly coat | public domain |
| flag-icons | the flags | MIT |
| Phosphor Icons | UI icons | MIT |
| Fraunces | display type | SIL Open Font License 1.1 |
| Figtree | UI type | SIL Open Font License 1.1 |
| three.js | the 3D globe | MIT |
| d3-geo | spherical geometry and point-in-polygon | ISC |
| earcut | triangulation | ISC |

Build and test tools (Vite, TypeScript, sharp, Vitest, Playwright and axe-core) do not ship in the built site.

## Development

You need Node 22.

```bash
npm ci
npm run dev
```

Tests:

```bash
npm test        # Vitest unit tests in tests/
npm run e2e     # Playwright, including the axe accessibility checks
```

The first e2e run needs `npx playwright install`. `npm run e2e` builds a test bundle to `dist-test/` and starts its own preview server.

Build:

```bash
npm run build   # type-checks with tsc --noEmit, then bundles to dist/
npx vite preview
```

The built files live in `public/` and are committed, so the asset scripts are only needed when the data or art changes:

| Script | What it does |
|---|---|
| `npm run data` | Writes `public/data/world.json` from Natural Earth. |
| `npm run flags` | Copies the flags from `node_modules/flag-icons`. |
| `npm run texture` | Bakes the Atlas land and ocean textures from NASA Blue Marble. |
| `npm run cork` | Bakes the Cork globe’s texture set. |
| `npm run zen` | Bakes Zen’s height, normal and painterly paint maps from NOAA ETOPO. |
| `npm run loader` | Bakes the loading screen’s low-poly globe and flag sprites. |
| `npm run cork-loader` | Bakes the loading screen’s cork globe frames. |

Run `data` before `flags` and `loader`. `data`, `texture`, `cork` and `zen` need network access on a fresh checkout.

There is deliberately no service worker: the Cork assets are large, and the app loads what it needs from the network each visit. The phone screenshots and the header are real renders from the app, not mock-ups.

More detail on the map, the data pipeline, storage keys and the test hooks is in [docs/TECHNICAL.md](docs/TECHNICAL.md).

## Licence

MIT, see [LICENSE](LICENSE). The map and texture data are public domain; the fonts and icon sets keep their own licences as listed above.

---

Made with ♥ by [No More Names Studio](https://nomorenames.studio).
