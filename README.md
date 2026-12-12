# UMD Campus: walk it in your browser

A first-person, true-scale 3D model of the University of Maryland, College Park, built from open map data. No install, no sign-up, no sound. Open the link and start walking.

**[Live demo: umd-simulation.vercel.app](https://umd-simulation.vercel.app/)**

![McKeldin Mall at midday](docs/screenshots/day-mall.jpg)

| | |
|---|---|
| ![Memorial Chapel at golden hour](docs/screenshots/golden-hour-chapel.jpg) | ![McKeldin Mall at night](docs/screenshots/night-mall.jpg) |
| Golden hour (`?t=16:15`) | Night (`?t=23:00`) |
| ![McKeldin Library and Testudo](docs/screenshots/mckeldin-library.jpg) | ![Tydings Hall](docs/screenshots/tydings-golden.jpg) |
| McKeldin Library and Testudo | Tydings Hall |

*Screenshots come from the high quality tier. The sun and moon follow the real time in College Park, so what you see depends on when you visit.*

## By the numbers

| | |
|---|---|
| **360** | OpenStreetMap building footprints (248 named) |
| **217** | places you can teleport to (press `T`) |
| **32** | landmarks with sourced notes, plus **60** facade specs matched to open-licensed photos |
| **415** | doors, all checked against footprint, terrain and facade |
| **7,927** | trees: 21 mapped in OSM, the rest scattered procedurally, 6 species |
| **153 km** | of roads and paths, over about **5 km²** |
| **235,081** | USGS terrain samples (473 × 497 at 5 m) |
| **258 KB** | the whole campus as one gzipped file |
| **~18k** | lines of TypeScript and CSS across 104 modules |

## How it works

1. **Data.** `npm run pipeline` pulls footprints, roads, water, trees and street furniture from OpenStreetMap (Overpass) and a 5 m elevation grid from USGS 3DEP. It projects everything to local metres around McKeldin Mall and writes `data/world/world.json.gz`.
2. **Buildings.** Footprints are extruded to their mapped height. Where OSM has no height, one is inferred and labelled that way. Landmarks get hand-tuned massing from a small Georgian facade kit. Everything else uses a single facade shader: brick, trim, windows sized to each wall, doors at mapped entrances.
3. **Look.** Procedural sky with real sun and moon positions, shadows, bloom and colour grading, glass that glows at night, and water and trees that move. Three quality tiers (low, medium, high) pick the effects, and an FPS watchdog steps down automatically.
4. **Multiplayer.** There is no game server. Players meet over WebRTC (Trystero), with public Nostr relays as a fallback when a direct connection can't open. Poses, chat, snowballs and emotes go over whichever link is up.
5. **Provenance.** Press `E` on a building or object and it tells you where its data came from, and marks what is inferred or procedural rather than surveyed.

Built with AI coding agents (Claude Code and Codex) working in parallel git branches, with a headless-browser test suite gating every merge.

## Tech stack

- **Rendering:** Three.js 0.170, custom GLSL, TypeScript, Vite
- **Data:** OpenStreetMap, USGS 3DEP, Node scripts, `clipper-lib` for polygon work
- **Multiplayer:** Trystero (WebRTC), Nostr relays via `@noble/secp256k1`, optional WebSocket relay
- **Hosting:** Vercel static site with Vercel Web Analytics
- **Tests:** Playwright driving headless Chrome (smoke, multiplayer, mobile, NPC, trees, terrain)

## Run locally

```sh
npm install
npm run dev      # http://localhost:5173
npm run build    # typecheck + production bundle
npm run smoke    # headless behaviour checks (needs Chrome or Chromium, Node 22+)
```

More commands, URL parameters, multiplayer details and known limits are in [docs/DETAILS.md](docs/DETAILS.md).

## Controls

| | |
|---|---|
| `WASD` / arrows, `Shift` | walk, run |
| `Space` | jetpack |
| `V` / `M` | switch camera / minimap |
| `T` | places list, then Enter to teleport |
| `E` | inspect what's under the crosshair |
| `F`, `1`–`4`, `C`, `Enter` | snowball, emotes, jacket colour, chat |

On a phone, drag the left half to walk and the right half to look.

## Data and credits

- Map data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/). The derived `data/world/` files are shared under the same license.
- Elevation: [USGS 3D Elevation Program](https://www.usgs.gov/3d-elevation-program) (public domain).
- [three.js](https://threejs.org/) (MIT); the day sky adapts its `Sky.js`. [Trystero](https://github.com/dmotz/trystero) and [noble-secp256k1](https://github.com/paulmillr/noble-secp256k1) (MIT).
- Textures: [ambientCG](https://ambientcg.com/) (CC0). Font: [Oswald](https://github.com/googlefonts/OswaldFont) (SIL OFL 1.1).
- Landmark facts and reference photos (Wikimedia Commons, per-file licenses) are listed in [SOURCES.md](SOURCES.md).

**Unofficial.** This is a fan project. It is not affiliated with, endorsed by or sponsored by the University of Maryland. Names are used only to describe real places.

## License

Code is licensed under the [MIT License](LICENSE). Map data derived from OpenStreetMap (`data/world/`) remains under [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/).
