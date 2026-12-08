# Terrapin — Project Brief

*Terrapin = terra (earth) + pin (the toothpick flags) + a slow turtle (zen mode). Trademark, app store and domain checks are still to do.*

## 1. Vision

A browser game where you rebuild the world on a 3D globe: place flags on countries, or later place the countries themselves. Two ways to play:

- **Zen:** relaxing, no timer, progress that saves.
- **Speedrun:** timer, seeded scrambles, penalties. Think Rubik's Cube competitions, built to be watched and shared on TikTok and Twitch.

Build order: **MVP 0 (Flags)** first, then **MVP 1 (Countries jigsaw)** on the same engine.

**Current focus: Zen mode of MVP 0.** Speedrun builds on the same engine afterwards.

---

## 2. Core interaction (applies to everything)

- **You move the globe, never the piece.** The current piece (a flag or a country) stays fixed at screen center. The player spins and zooms the globe underneath until the right spot is under it, then commits.
- **Globe controls**
  - *Turntable* (easy modes): yaw around the polar axis plus north/south tilt. No roll, so north stays up.
  - *Trackball* (hardcore): free rotation including roll. The globe can end up upside down, and pieces arrive at a random roll.
- **Zoom is part of the skill.** Large pieces (Russia) need you zoomed out, tiny ones (Luxembourg) need you zoomed in. A piece is drawn at true scale on the globe surface under the camera, not as a fixed-size screen overlay.
- **Poles are anchors.** On blank or hardcore globes, the North and South Pole markers (optionally also the equator) are the only fixed reference points.
- **Input**
  - Touch: one finger aims, pinch zooms, two-finger twist rolls (hardcore), tap commits.
  - Desktop: drag aims, wheel zooms, Q/E or right-drag rolls, Space or click commits.
  - Keyboard-only play must be possible: arrow keys rotate, +/- zoom, Enter commits.

---

## 3. Modes and rules

A mode is just a **rules config object**. There is no separate code path per mode.

```ts
type Rules = {
  timer: boolean;
  penaltyMs: number;             // added per wrong commit (0 in zen)
  wrongBehavior: 'return' | 'bounce' | 'lifeLost';
  autoZoomOnArrival: boolean;
  showBorders: boolean;           // draws border lines only; borders are always used for logic
  showLabels: boolean;            // country names on the globe
  showPieceName: boolean;         // country name shown with the flag (Zen Easy)
  showTerrain: boolean;           // relief + painted terrain visible
  surface: 'cork' | 'smooth';     // 'smooth' = Nightmare: featureless sphere
  revealStyle: 'paint' | 'instant';
  showPiecePreview: boolean;      // small fixed-size card showing the piece's shape (jigsaw)
  controls: 'turntable' | 'trackball';
  randomRoll: boolean;            // pieces arrive rotated (hardcore)
  persistProgress: boolean;       // zen saves partial runs
  northUpReset: 'free' | 'costly' | 'disabled';
};
```

**MVP 0 (Flags) presets**

| Preset | Notes |
|---|---|
| **Zen – Easy** | Flag shown **with the country name**. Borders + terrain visible. No timer, wrong flag floats back, paint reveal, progress saves |
| **Zen – Normal** | Flag only, no name. Otherwise the same as Zen Easy |
| **Speedrun – Easy** | Timer. Flag **with country name**, borders + terrain visible |
| **Speedrun – Normal** | Like Easy, but **no country name**, flag only |
| **Speedrun – Hard** | Like Normal, but **borders hidden**. Terrain still visible (coastlines and mountains are the anchors) |
| **Speedrun – Nightmare** *(later)* | Like Hard, but **terrain hidden too**: fully smooth sphere, no pole markers. The first flag can go anywhere and becomes the reference. Extremely precise |

**All speedrun levels:** a wrong placement pops the pin back out with a **+2 s time penalty**. Instant fill on correct placement. Each level strips away one thing: names → borders → terrain.

Terrain is fine in every flags preset: you're placing flags, not country shapes, so terrain is an anchor, not a giveaway.

**Borders always exist; only their visibility changes.** Border geometry and the country ID map are always loaded and always used for hit tests and to keep the paint inside each country. `showBorders` only controls whether border lines are drawn. They're hidden in Speedrun Hard and Nightmare.

Side effect: once a country is placed correctly, its fill (paint or instant) shows its shape, even when borders are hidden. Only placed countries are revealed; unplaced ones stay hidden. That's intended as part of the reward.

**MVP 1 (Jigsaw) adds:** a hardcore preset with trackball controls, random roll and explicit commit (see section 6).

The mode is chosen **before** a run starts and can't change during it (this keeps leaderboards honest).

---

## 4. Events (scopes)

An event = a filter over the dataset + a camera preset.

- **World** (main event; nobody has a home advantage)
- **Continents:** Europe, Africa, Asia, Americas, Oceania. The rest of the world is shown as grey filled land for context.
- **Subdivisions** (later): US States, Japan Prefectures, France Départements, Mexico States, Germany, Australia.

**Launch set:** World, Europe, US States.

Antarctica is excluded from MVPs.

---

## 5. MVP 0 — Flags ("toothpick flags")

The fastest way to validate timer, seeding, controls, zoom, share and replay.

**Gameplay**
- The globe shows country fills and borders.
- A flag on a toothpick appears at screen center. The pin projects a **laser dot** onto the globe surface showing exactly where it will land. The player never taps on the country: they only move and zoom the globe until the dot is on the right spot, then commit (tap anywhere / Space / Enter).
- Hit test: raycast from the screen center to the globe → lon/lat → point-in-polygon against country geometry.
- Correct: the flag stays planted, with a "thunk" sound, a small wobble and a gentle waving shader.
- Wrong: the pin pops back out. Speedrun adds +2 s at every level; zen just returns the flag.
- Crowding in Europe: flag size scales with zoom, and neighbouring toothpicks splay slightly apart.
- Zen Easy shows the country name next to the flag; Zen Normal shows only the flag.
- **The real border always counts, in every mode.** A commit is correct only if the pin lands inside the country's true border (point-in-polygon, no extra tolerance). Hiding borders changes what you see, never what counts.
- Nightmare (later): no absolute positions, and it has to be **extremely precise**. A wrong commit pops the pin back out with a **+2 s penalty**; only correct placements stay. Checking works like this:
  1. **First flag:** goes anywhere and is always accepted. It fixes one point.
  2. **Second flag:** only its distance from the first is checked (anywhere on the correct ring is valid). Its placement fixes the globe's orientation.
  3. **Third flag onwards:** the first two flags define a full frame, so every later commit is a normal point-in-polygon hit test against the true country shape, moved into that frame. Errors can't build up, because everything is measured against the frame and not against the previous flag.
  - Precision comes naturally: Luxembourg is a tiny target, Russia a big one. The real border counts, with no slack.

**End screen:** the globe covered in flags, like a pincushion. This is the share image.

**Known tricky flags** (they're a feature): Chad/Romania, Indonesia/Monaco, Ireland/Ivory Coast, the Nordic crosses, the pan-African tricolours.

**Chad/Romania is a deliberate luck factor.** In modes without country names, the player has to guess; only the actual country counts, and a wrong guess gets the normal penalty. Use the real flag art: Chad's blue is a slightly darker shade, so a sharp-eyed expert can tell them apart. That's a tiny skill ceiling hidden inside the luck.

**Data precision:** what's drawn and what's judged must be the **same polygons**, so the player always aims at exactly what counts. Small countries only need to be detailed enough to recognize. Make sure the relief coastlines and country polygons line up, since in Hard/Nightmare players aim using terrain.

**Acceptance criteria**
- [ ] Spinnable, zoomable globe at 60 fps on a mid-range phone in Safari and Chrome
- [ ] Seeded run: the same seed gives the same flag order for everyone
- [ ] Zen and Speedrun presets working from the rules config
- [ ] Timer with continent splits
- [ ] Replay stored as an input log, can be played back
- [ ] Share card (image + link to the same seed + event + mode)
- [ ] Zen progress persists locally

---

## 6. MVP 1 — Countries jigsaw

**Gameplay**
- The globe starts empty: an ocean sphere, plus borders/labels depending on the mode.
- Countries arrive one at a time in random order, from a seeded scramble with no pool to choose from.
- Each piece is a mesh built at its **true location** on the sphere. Placing it means finding the globe orientation that lines the piece up with where it belongs.
- **Placement check:** the angular difference between the piece's frame and the globe's frame (one quaternion comparison). Position and roll are checked together.
  - Easy: auto-snap under the threshold (~1–2°, tune per piece size).
  - Hardcore: explicit commit; outside tolerance = penalty.
- **Hardcore blank sphere:** with pole markers only, the first piece needs the correct latitude, and its longitude becomes the reference for everything after. Optional "blindfolded" tier: no pole markers at all.

**Map styles**
- *Flat fill* (classic political colours)
- *Satellite* (NASA Blue Marble texture). UVs come from each vertex's original lon/lat, so the texture travels with the piece.
- Satellite gives terrain clues, so **leaderboards are separate per style**.

**Acceptance criteria**
- [ ] All World-event countries render as correct pieces, including multipolygons
- [ ] Antimeridian countries (Russia, Fiji) render without artifacts
- [ ] Snap/commit logic covers position + roll
- [ ] Both map styles; leaderboard keyed by style

---

## 7. Look and feel

The mode toggle changes the whole feel, not just the timer. Reference for zen mode: **Zen Bound** (tactile materials, slow pace, ambient sound).

**Zen**
- **Cork globe with relief:** elevation + bathymetry from NOAA ETOPO (public domain), exaggerated ~20–50x so it's readable. Gentle vertex displacement on a dense sphere for the shape, plus a normal map for detail. Flags and pieces sample the height so they sit on the surface.
- **Toothpicks go into cork:** soft "pin into cork" tap sound, small wobble.
- **Paint reveal (the core reward):** when a flag goes in correctly, paint spreads outward from the pin, like Zen Bound, and reveals a **painterly satellite-style world** under the cork. The globe goes from bare cork to a finished painting, and that's the progress indicator.
  - *Painting texture:* NASA Blue Marble (public domain) stylized into a painterly look, e.g. with a Kuwahara/oil filter or a hand-painted pass. Baked once into a 4k texture.
  - *Country ID map:* an equirectangular texture where each pixel's colour encodes its country.
  - *Placement data:* a small data texture (e.g. 256×1) with one entry per country: placed or not, pin lat/lon, start time.
  - *Spread:* in the fragment shader, if the pixel's country is placed, reveal the painting where the great-circle distance from the pin < current radius. Add noise (fbm) to the radius so the edge bleeds and feathers like wet paint.
  - *Borders stop the paint:* the ID map keeps it inside the country, so it floods up to the border and stops.
  - *Normalize by time:* every country fills in ~1.5–2 s regardless of size (radius grows toward the country's farthest point from the pin).
  - *Wet to dry:* freshly painted areas start slightly glossy and fade to matte over a few seconds.
  - *Every globe is unique:* the paint radiates from wherever the player stabbed, so each finished painting has its own brushwork. That's the share image.
- **Raking light:** low, warm light so mountains cast shadows. On phones, gyro tilt moves the light (iOS needs a one-time permission).
- **Sound:** slow ambient bed. Each placement adds a note or layer, so a finished continent sounds fuller.
- **Camera:** warm, soft lighting, optional shallow depth of field, slow easing on all movement. No snaps or hard cuts.

**Speedrun**
- Flat, sharp, high-contrast, built to be read on a stream. Instant fill instead of the paint spread. No post-processing.

**Notes**
- Terrain is fine for the flags game in every mode. In MVP 1 (jigsaw), terrain and satellite give shape hints, so leaderboards there are separate per map style.
- Polish budget: depth of field and bloom are optional and off on low-end devices. Use 4k compressed textures (KTX2/Basis); 8k can crash iOS Safari.
- Build order inside MVP 0: get the core loop working with plain visuals first, then add the zen look (cork, relief, paint reveal, sound), since zen is the focus of the first release.

## 8. Tech

- **Rendering:** three.js (plain or react-three-fiber, dev's choice). Don't use globe.gl as the core: it isn't flexible enough for the piece mechanics.
- **Data**
  - `world-atlas` / Natural Earth (public domain). Use 50m resolution as the default. Small countries (e.g. Luxembourg, Monaco, Caribbean islands) get more detail only where needed to keep them recognizable when zoomed in. The rendered polygon is always the hit-test polygon.
  - Natural Earth admin-1 for subdivisions later.
  - `flag-icons` (MIT) for flag SVGs.
  - NASA Blue Marble for the satellite texture.
- **Mesh pipeline:** triangulate polygons in lon/lat (`earcut`) → subdivide long edges → project to the sphere (otherwise triangles cut through the globe). Split polygons at the antimeridian when loading. Preprocess everything at build time and ship compact binaries or JSON.
- **RNG:** seeded PRNG (e.g. mulberry32) with a seed string encoded in the share URL. Daily seed = date string.
- **Replays:** a timestamped input log (rotations, zoom, commits) plus the seed and rules. Deterministic playback. Used for ghosts, sped-up clips and anti-cheat checks later.
- **Persistence:** localStorage for zen progress and personal bests in MVP 0. No backend until leaderboards.
- **Accessibility:** must be keyboard-playable, respect `prefers-reduced-motion` (no auto-spin, no flag waving), and labels/HUD must meet WCAG AA contrast. Run axe in e2e tests.

---

## 9. HUD (built to be streamed)

The timer, pieces left and current piece must be readable at a glance on a phone screen and in a stream overlay. Show continent splits as they're completed.

---

## 10. Later (not in MVPs)

- Global leaderboards + a "World Traveller" all-round ranking (combined score across continents)
- Leaderboard filter by player country
- Head-to-head live races (two clients on one seed). Seeded runs + input-log replays make this mostly a sync problem.
- Mirror-flip tier (pieces arrive mirrored)
- iPad build

## 11. Non-goals for now

Accounts, backend, monetization, Antarctica, multiplayer.

## 12. Open questions

None right now.
