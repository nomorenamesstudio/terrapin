# Regions, settings, statistics

Owner request of 2026-12-08, to be built overnight. Builds on the v1 spec; where they differ, this file wins. Order: A, B, C, D. Each is reviewed with screenshots, committed and pushed before the next.

Usage limits (owner): before each worker run check `orca account list --json` → `result.rateLimits.opencodeGo` (session, weekly, monthly). If DeepSeek is out, **wait for the reset**; Claude does not do the building itself, to save Claude tokens. If only a reset days away would help (weekly or monthly), stop and report.
**Hard caps for this project (owner): Claude weekly 80%, OpenCode monthly 95%. At either, stop and wait for the owner.** Check before starting any worker.

Git: the owner authorised pushing to the private repo `nomorenamesstudio/terrapin` (token via `.envrc`/sops). Nothing is deployed; the repo's visibility is not changed.

## A. Regions
Start screen choice: **Europe, Africa, Americas, Asia & Oceania, World**. Europe is the default; the choice is remembered. Share links carry `region`.

**Country list (owner): the 193 UN members plus Vatican City, Palestine, Kosovo and Taiwan = 197.** The list "purely": no other territories get flags.
- In-between countries (owner accepted default): Russia plays in Europe and in Asia & Oceania. Turkey, Georgia, Armenia, Azerbaijan, Kazakhstan are Asia. Cyprus stays Europe. Egypt is Africa (builder default: the UN geoscheme decides any other case).
- Americas includes Central America and the Caribbean. Oceania includes Australia, New Zealand and the Pacific states.
- Europe stays exactly the current 46.
- Everything not in the chosen region is greyed. The camera starts on the region.
- Data: same sources as v1. Disputed areas follow the UN position as before. Use point-of-view variants only where needed to match it; report every disputed area and how it ends up drawn (Western Sahara, Golan, Kashmir, Taiwan, Palestine among them) in the README and to the owner. Do not decide silently.
- Small states get the v1 microstate treatment (enlarged on Easy and Medium, true size on Hard). Island states of many islets must be findable; flag any that still are not.
- Flags: all 197 from flag-icons.
- Splits: every 10th correct flag and the last.
- Best times are kept per region and level. Existing Europe bests carry over.
- The share card shows the region and is framed on it; World needs a framing that shows planted flags sensibly (builder's design, reviewed).

## B. Settings (cog, top corner of the menu screen)
- Theme: **System (default), Light, Dark**. Switches UI and globe. Dark is today's look. Light: pale sky instead of starry space, brighter globe, cream interface with dark text. WCAG AA in both.
- Globe style: **Atlas (default), Low-poly**, built so more styles can be added. Low-poly matches the loader's faceted look. Borders, hit testing and shapes are identical in every style.
- Map sources: a short "About the map" part naming the data sources and the country-list and border rule (owner wants this).
- Footer on the menu and in settings, as in the other studio projects: "Made with ♥ by No More Names Studio", pink filled heart, studio name linked to https://nomorenames.studio, and the version from package.json.

## C. Statistics (chart icon, other top corner)
A page with everything kept about the game, **this device only**: best time per region and level, runs played and finished, misses, a graph of times over runs (per region and level) showing whether they improve, and a reset with confirmation. History is recorded from now on. Storage failure never breaks the game.

## D. Release checks (v1 Task 7)
README with how to run and credits.

## Decided later, not now
Per-viewer border variants. The settings "map sources" part leaves room for it.
