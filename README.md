# UMD Campus – walkable 3D

A walkable, true-scale 3D model of the University of Maryland, College Park campus that runs in the browser
(Vite + TypeScript + Three.js), built from open data: OpenStreetMap (Overpass) for footprints, roads, paths, trees,
water and street furniture, and USGS 3DEP for terrain. The 32 landmark buildings get procedural Georgian / bespoke
massing from a reusable facade kit. No server, no accounts, no sound, no start screen.

## Run it
```sh
npm install
npm run dev        # http://localhost:5173
npm run build      # typecheck + production bundle (dist/)
npm run preview    # serve dist/
npm run eval       # headless Chrome (SwiftShader) at q=low/med/high: load, console errors, draw calls, triangles, fps -> docs/eval.json
npm run smoke      # headless behaviour checks: spawn, collision, picking, teleport, deep links, minimap, fly, WebGL fallback
npm run pipeline   # fetch (cached) + build + validate data/world/*  (add -- --refetch to redownload; needs network)
```
`eval` and `smoke` need a system Chrome/Chromium (`CHROME=/path/to/chrome` to override). Node 20+.

## Controls
| Key / input | Action |
|---|---|
| Click the view | capture the mouse (Esc releases); mouse looks |
| W A S D / arrows | walk (1.4 m/s); **Shift** runs (4 m/s) |
| E, or click while standing still | inspect the building / street object under the crosshair (name, height and where it came from, OSM link, landmark sources) |
| **T** | landmark list: type to filter, ↑↓ + Enter or click to teleport to a standing point outside it, facing it. Esc closes |
| **M** | minimap on/off (off by default): north-up footprints, roads, paths, streams, landmark buildings in gold, red heading arrow |
| **F** | fly / noclip on/off: no collisions, pitch-directed forward, Space up, C down, Shift = fast |
| **H** | help overlay |

Touch devices get a short "best on desktop" note and basic touch controls (drag the left half to walk, the right half to look).
If WebGL is unavailable the page says so in plain text instead of showing a blank screen.

## URL parameters
| Param | Meaning |
|---|---|
| `?at=<landmark-id>` | spawn at that landmark's standing point (ids are the `id` fields in `data/landmarks/landmarks.json`, e.g. `?at=mckeldin-library`, `?at=secu-stadium`). Unknown ids are ignored with a console warning. Teleporting with T rewrites `at=` in the address bar. |
| `?pos=x,z,yaw` | spawn at local metres x (east), z (south) from McKeldin Mall centre; `yaw` in radians as in `player.yaw` (0 faces north, π/2 faces west), or degrees with a `d` suffix (`90d`). yaw optional. Moved out of a building if it lands inside one. `at` wins when both are valid. |
| `?q=low\|med\|high` | quality tier (draw distance, shadows, detail). Default `med`. |
| `?fps=1` | small FPS counter |

## Data provenance (summary; full detail in `SOURCES.md`, `ARCHITECTURE.md`, `data/world/meta.json`)
- **OpenStreetMap** (ODbL, © OpenStreetMap contributors, fetched through Overpass): building outlines/parts and their `height` / `building:levels` tags, roads and paths, areas, water, trees, street lamps, benches, bins, bike racks, entrances, fences/walls, pitches, parking, and 503 `highway=crossing` nodes plus 393 crossing-way segments. The committed derivative is `data/world/world.json.gz` (shared under ODbL). Attribution is shown bottom-right.
- **USGS 3DEP** (public domain): the 5 m terrain grid, relative to the origin elevation (NAVD88).
- **Landmarks**: `data/landmarks/landmarks.json` – 32 landmarks with per-field sources and Wikimedia Commons photo credits (licences recorded per file).
- **Provenance tags.** Anything not read directly from a source is labelled in the inspect panel: `inferred` heights (buildings with no height/levels tag get a default by type), `inferred:scatter` lamps, `inferred:layout` pitch lines and parking stripes, and "estimate" for every kit facade and bespoke landmark model. Zebra stripes on crossing nodes are drawn at the OSM node position with direction and length taken from the nearest road centreline and its width, which are inferred, not surveyed.

## Known limitations
- Building shapes are OSM extrusions (flat or simple roofs); only landmarks have facade detail, and that is procedural and approximate. Heights marked "inferred" are estimates.
- OSM mapping gaps show through: only 23 tree nodes are mapped, so most trees are scattered; unmapped lamps/benches are absent.
- Terrain is a 5 m grid; stairs, kerbs, ramps and bridge undersides are not modelled; bridges are straight interpolations; streams are flat ribbons.
- Collision is a 2D footprint test (no interiors, no stairs). Fly mode ignores it.
- Crossing stripes are generic zebra bars; crossings without a mapped node/way are missing; the minimap is a north-up overview, not a navigation aid.
- Frame rates have only been measured on a software renderer (SwiftShader); real-GPU performance is untested. Visuals were checked numerically, not by eye.
- Touch support is basic (no pinch, no inspect gesture).

Map data © OpenStreetMap contributors, ODbL. Elevation: USGS 3D Elevation Program (public domain).
See `PROGRESS.md` (status log), `ARCHITECTURE.md` and `SOURCES.md`.
