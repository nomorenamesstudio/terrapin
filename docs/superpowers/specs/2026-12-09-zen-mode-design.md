# Zen mode, first version

Source: brief.md sections 3, 5 and 7. Built while the owner is away; these are the lead's calls, open to veto.

## Scope
- Same app, a Speedrun / Zen switch on the start screen. Zen code and art load only when Zen is chosen, so it can become Terrapin Zen later.
- Zen Easy (flag with name) and Zen Normal (flag only). Same regions and world view options. No timer, no penalty, a wrong flag floats back. Progress saves per region, level and set of extras.
- Cork globe with elevation and bathymetry from NOAA ETOPO (public domain), exaggerated so it reads; vertex displacement plus a normal map. Low, warm raking light so mountains shade.
- Paint reveal: paint spreads from the pin with a noisy, wet edge, stops at the border, takes about 1.5-2 s for any size, starts glossy and dries matte. Underneath: a painterly version of NASA Blue Marble.
- Pins and flags sit on the relief. Slow easing.
- Synthesised sound (Web Audio, no audio files): cork tap, a soft note per placement, quiet ambient bed, with a mute button.
- Not now: gyro light, depth of field, bloom, KTX2.

## Rules
- The paint is drawn on the same country polygons that are judged (no separate ID texture).
- The camera looks straight down at the aim point, so radial displacement never moves what is under the dot. The camera must never enter the terrain at closest zoom.
- Reduced motion: paint appears without the spread, no flag waving.
- Phone budget: textures at most 4k, 60 fps target, report triangles and download size.
