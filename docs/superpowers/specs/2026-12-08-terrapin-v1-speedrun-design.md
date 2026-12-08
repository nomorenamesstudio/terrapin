# Terrapin v1: Europe flags speedrun

Narrows `brief.md`. Where the two disagree, this file wins.

## Intent
A browser speedrun people can compete on and show on TikTok and Twitch: spin a globe under a flag on a pin, commit, beat the clock. Zen comes later, possibly as a separate app (Terrapin Zen), on the same engine.

## Goals
- Aiming feels precise and fast on a phone and a desktop.
- What is drawn is exactly what is judged.
- Same seed gives the same flag order for everyone.
- Small enough to finish.

## Non-goals (v1)
Zen mode, cork, relief, paint reveal, sound, world map, regions, jigsaw, trackball/roll, Nightmare, accounts, backend, leaderboards, pole markers.

## Anti-goals
Losing a run to controls or data: a microstate too small to hit, a border that judges differently from how it looks, a timer that keeps wrong time after a tab switch.

## Approaches
1. **three.js with country meshes (chosen by the owner).** Sharp at any zoom, carries over to Zen. Needs a triangulation step.
2. three.js with one map image. Less code, blurry on microstates, drawn and judged can differ.
3. 2D canvas globe with d3-geo. Fastest to play, phone speed unproven, Zen would need a new renderer.

## Countries (owner decided)
46 flags: AL AD AT BY BE BA BG HR CY CZ DK EE FI FR DE GR HU IS IE IT XK LV LI LT LU MT MD MC ME NL MK NO PL PT RO RU SM RS SK SI ES SE CH UA GB VA.
Turkey, Georgia, Armenia, Azerbaijan, Kazakhstan and everything else: grey land, no flag. No England/Scotland/Wales/N. Ireland.
Disputed areas follow the UN position: Crimea is Ukraine. Applying the same rule, northern Cyprus is Cyprus (CTO call). Kosovo is its own country (owner decision, not the UN rule).

## Data
Natural Earth v5.1.2 GeoJSON. Ukraine, Russia and Cyprus come from `ne_10m_admin_0_countries_ukr`; every other country near Europe from `ne_10m_admin_0_countries`; far-away grey land from `ne_50m_admin_0_countries`. Antarctica is dropped. Built once into a committed JSON file. Flags: `flag-icons`.
A country's whole geometry counts, overseas parts included.
Microstates are enlarged (owner decision after the first phone test): VA, MC, SM, LI, MT and AD are scaled up about their own centre until at least 30 km across (CTO value, tunable). The enlarged shape is both drawn and judged, drawn above its neighbours, and wins where they overlap.
Enlargement is tied to difficulty (owner decision): on in Easy and Normal, off in Hard, where microstates have their true size and their hosts keep the real holes. Nightmare (later) is also true size.

## Rules
Levels are one rules object each, chosen before a run, fixed during it.

| Level | Country name | Border lines |
|---|---|---|
| Easy | shown | shown |
| Normal | hidden | shown |
| Hard | hidden | hidden |

- Timer starts when the first flag appears and is shown in `m:ss.t`.
- Correct: flag stays planted, country fills instantly, next flag.
- Wrong: pin pops back, +2000 ms, same flag again. No skipping.
- A commit counts only inside the true border. No tolerance.
- Split recorded every 10th correct flag and at the last one.
- Hard shows coastlines only. Terrain relief is deferred (CTO call).

## Interaction
The flag stays at screen centre with a dot showing where it lands. The player moves the globe: drag to aim (turntable, north up), wheel or pinch to zoom, tap/click/Space/Enter to commit, arrows and +/- for keyboard. A drag or pinch never commits. Releasing a drag lets the globe glide and slow down; a tap during a glide only stops it. No glide under `prefers-reduced-motion`. Maximum zoom makes Vatican City at least 40 px wide on a 390 px phone screen.

## Pins (owner, after trying flags)
Toothpick flags: the stick runs down one side of the flag, not its middle. The flag in hand has a pointed tip and is always above planted flags. Each flag keeps its own proportions.
Restart and a new random order are available by touch during a run and on the end screen. The default seed stays the daily one.

## Look (owner picked mockup B "Atlas")
- Painted school-atlas globe with terrain, toned from NASA Blue Marble (August, topography and bathymetry; public domain), baked at build time. Starry space behind, soft warm glow at the rim.
- Waving flags with folds on wooden toothpicks.
- UI flat and minimal: no drop, offset or emboss shadows. Parchment chips, dark brown text, Alegreya Sans served from the app itself.
- Smaller buttons with icons; the touch area stays at least 44 px.
- Planted countries take a brick-red tint. Hard hides borders; coastlines and terrain remain.
This replaces the earlier "terrain relief is deferred" for painted terrain. 3D relief is still out.

Owner feedback after playing it:
- Borders must be clearly readable.
- In a Europe run, land that is not one of the 46 playable countries is greyed out. Playable countries keep their colour everywhere, overseas parts included.
- No "New order" button during a run; it stays on the end screen. Restart stays.
- The current UI is rejected; a new HUD and screen design is picked from mockups first.

### UI (approved mockup, `2026-12-08-ui-mockup.html`, variant "Mix")
- No boxes during a run: centred timer, count `12 / 46` under it, country name (Easy) above the flag, small round restart button bottom left. Name and HUD always draw above planted flags.
- Cream (`#f6ead0`) Fraunces for timer, title, final time and country name; Figtree for the rest. Fonts served by the app.
- Primary button yellow (`#ffb020`) with dark text; secondary button cream lettering with a thin cream outline. Pill shape, with icons.
- Phosphor icons. Levels are three tiles: Easy (smiley), Medium (smiley-melting), Hard (smiley-x-eyes), selected one yellow, one line of explanation under them. "Normal" is renamed to Medium everywhere, URL included.
- Spacing: 8 px within a group, 16 between related items, 40 between groups.
- Every new run, Restart, Play again and a page reload included, shuffles a new order. A shared link's seed is used for the first run, then removed from the address bar; seeds appear only in share links. This replaces the daily default seed.
- No "New order" button anywhere.
- Every run opens with a 3-2-1 count-in (0.7 s a step): no flag, no clock, no commits until it ends.

## Seed, replay, share
- URL `?seed=<string>&level=<easy|normal|hard>`. Default seed: today's UTC date `YYYY-MM-DD`.
- Replay: camera states and commits with timestamps, plus seed and level. Stored locally for the personal best, playable back in the app. Local only, so share links carry seed and level, not the replay.
- Share: image of the finished globe with time, level and seed, plus the link. Native share sheet, else download and copy link.
- Personal best per level in `localStorage`. Storage failure never breaks a run.

## Constraints
TypeScript, Vite, three.js, no React, static site, no network calls after loading. Phone Safari and Chrome at 60 fps (mid-range). Keyboard playable, `prefers-reduced-motion` respected, HUD meets WCAG AA, axe in e2e tests.

## Left to the builder
Colours and layout within the contrast rule (flat, sharp, high contrast, readable in a vertical video), easing, pin look.

## Open, not blocking
Hosting and domain, licence, name/trademark checks.
