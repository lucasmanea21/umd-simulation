# UMD Campus – walkable 3D

A walkable, true-scale 3D model of the University of Maryland, College Park campus that runs in the browser
(Vite + TypeScript + Three.js), built from open data: OpenStreetMap (Overpass) for footprints, roads, paths, trees,
water and street furniture, and USGS 3DEP for terrain. The 32 landmark buildings get procedural Georgian / bespoke
massing from a reusable facade kit. No accounts, no sound, and no start screen.

## Run it
```sh
npm install
npm run dev        # http://localhost:5173
npm run build      # typecheck + production bundle (dist/)
npm run preview    # serve dist/
npm run eval       # headless Chrome (SwiftShader) at q=low/med/high: load, console errors, draw calls, triangles, fps -> docs/eval.json
npm run mp:server  # optional local WebSocket relay on 127.0.0.1:8787
npm run mp:test    # built app: two-client multiplayer, isolation, leave, fallback
npm run mobile:test # built app: iPhone-like Chromium touch and layout checks
npm run smoke      # headless behaviour checks: spawn, collision, jetpack, picking, teleport, minimap, debug fly, WebGL fallback
npm run pipeline   # fetch (cached) + build + validate data/world/*  (add -- --refetch to redownload; needs network)
```
The browser tests need system Chrome or Chromium (`CHROME=/path/to/chrome` to override). Build before running `mp:test` or `mobile:test`. Use Node 22 or later.

## Controls
| Key / input | Action |
|---|---|
| Click the view | capture the mouse (Esc releases); mouse looks |
| W A S D / arrows | Walk at 5.5 m/s or hold **Shift** to run at 14 m/s |
| E, or click while standing still | inspect the building / street object under the crosshair (name, height and where it came from, OSM link, landmark sources) |
| **T** | Places list of named campus buildings and landmarks: type to filter (names and abbreviations), ↑↓ + Enter or click to teleport to a standing point outside it, facing it. Esc closes |
| **M** | minimap on/off (off by default): north-up footprints, roads, paths, streams, landmark buildings in gold, red heading arrow |
| **Space** | Hold to thrust with the jetpack. Release to coast and descend. Thrust fades near 70 m and stops at 80 m above the ground. |
| **V** | Switch between third-person and first-person cameras. |
| **F** (`?fly=1`) | Toggle debug noclip at 30 m/s or hold **Shift** for 90 m/s. Forward follows your view. **Space** rises and **C** descends. |
| **H** | help overlay |
| **Enter** | open chat (one line, 200 characters max). Enter sends, Esc cancels. Game keys are ignored while typing |

On a phone, drag from anywhere on the left half of the view to walk. The joystick appears under your thumb. Partial deflection scales your speed, and full deflection reaches 5.5 m/s walking or 14 m/s with **Run** on. Drag on the right to look, or tap a building to inspect it. Hold **Jet** to thrust and release to descend. Tap **View** to switch cameras, **Run** to toggle running, **Places** to teleport, and **Map** to toggle the minimap.
If WebGL is unavailable the page says so in plain text instead of showing a blank screen.

## Multiplayer

Open the campus and share its URL so friends join your room. Everyone starts in `main` unless the URL includes a room, for example `?room=mall-walk&at=mckeldin-library`. The top chip shows your name and how many players are online, including you. Tap your generated `Terp-1234` name to edit it. The browser remembers it and peers see the change. Players in the same room receive your name and pose.

The static site starts WebRTC and a public Nostr pose relay together. Players appear through the relay even on networks where a WebRTC data channel cannot open. Connected peers prefer WebRTC updates. Room names, display names and in-game poses are visible to the public relays. A room link groups players and offers no access control.

WebRTC keeps the public STUN servers and includes the freeTURN community development endpoints. Community services can change or disappear. The freeTURN hostname returned NXDOMAIN during verification, and TURN and carrier-NAT WebRTC were unverified from the test box. [freeTURN](https://freeturn.net/) · [Multiplayer verification](docs/mp-fix-report.md)

**Chat.** Press **Enter** (or tap the 💬 button on a phone) to type a line to everyone in your room. Lines appear at the bottom left, fade after about nine seconds and show as a speech bubble over the sender for about five seconds. Late joiners get no history. Lines are capped at 200 characters and rate-limited to one every 0.7 s and eight per 10 s; receivers and the WS relay enforce the same caps. Chat text is as public as poses: it goes to the same public Nostr relays (separate ephemeral kind 24318 and `umd-campus-sim/chat/<room>` tag) and WebRTC peers. There is no moderation or profanity filter.

For local multiplayer, run `npm run mp:server` in one terminal and `npm run dev` in another, then open the same URL in both browsers, for example `http://localhost:5173/?room=practice&mp=ws://127.0.0.1:8787`. The relay accepts `MP_PORT` and `MP_HOST`. For LAN testing, bind it to a reachable interface and open both the site and relay using that machine's LAN address from the phones. Use `wss://` for a remote relay from an HTTPS page.

## URL parameters
| Param | Meaning |
|---|---|
| `?at=<landmark-id>` | spawn at that landmark's standing point (ids are the `id` fields in `data/landmarks/landmarks.json`, e.g. `?at=mckeldin-library`, `?at=secu-stadium`). Unknown ids are ignored with a console warning. Teleporting with T rewrites `at=` in the address bar. |
| `?pos=x,z,yaw` | spawn at local metres x (east), z (south) from McKeldin Mall centre; `yaw` in radians as in `player.yaw` (0 faces north, π/2 faces west), or degrees with a `d` suffix (`90d`). yaw optional. Moved out of a building if it lands inside one. `at` wins when both are valid. |
| `?q=low\|med\|high` | quality tier (draw distance, shadows, detail). Defaults to `low` on coarse-pointer devices and `med` elsewhere. Mobile rendering is capped at 1.5× DPR. |
| `?fps=1` | small FPS counter |
| `?fly=1` | enable the F debug noclip shortcut |
| `?room=<room>` | multiplayer room name. Defaults to `main`. |
| `?mp=off` | disable multiplayer, including loading its client code |
| `?mp=relay` | diagnose multiplayer through public Nostr pose relays alone |
| `?mp=rtc` | diagnose multiplayer through Trystero WebRTC alone |
| `?mp=ws://host:port` | select a WebSocket relay. Set `VITE_MP_WS_URL` at build time or in the Vite dev environment to set the default relay. The URL parameter takes precedence. |
| `?nostr=<url>` | override the Nostr pose relay pool with a single `wss://` relay or a `ws://localhost` / `ws://127.0.0.1` test relay |

## Data provenance (summary; full detail in `SOURCES.md`, `ARCHITECTURE.md`, `data/world/meta.json`)
- **OpenStreetMap** (ODbL, © OpenStreetMap contributors, fetched through Overpass): building outlines/parts and their `height` / `building:levels` tags, roads and paths, areas, water, trees, street lamps, benches, bins, bike racks, entrances, fences/walls, pitches, parking, and 503 `highway=crossing` nodes plus 393 crossing-way segments. The committed derivative is `data/world/world.json.gz` (shared under ODbL). Attribution is shown bottom-right.
- **USGS 3DEP** (public domain): the 5 m terrain grid, relative to the origin elevation (NAVD88).
- **Landmarks**: `data/landmarks/landmarks.json` – 32 landmarks with per-field sources and Wikimedia Commons photo credits (licences recorded per file).
- **Photo-matched models** (`data/landmarks/photo-match.json`, credits in `SOURCES.md`): 33 buildings, the Testudo statue, Xfinity Center and SECU Stadium got their façade parameters (bays, floors, porticos and column order, roofs, dormers, chimneys, colours) from openly licensed Wikimedia Commons photos. The inspect panel shows the `photo-matched` tag, what was seen, what is still an estimate, and each photo's author and licence. Dimensions read from photos are estimates.
- **Procedural detail** (`procedural` tag): the ~2,000 other buildings are drawn by one façade shader (running-bond brick, trim, window rhythm sized to each wall, doors at mapped entrances, parapets, rooftop units, inferred pitched roofs with chimneys, foundation hedges); ground, paths, road markings and six tree species are generated at start-up with no external assets.
- **Provenance tags.** Anything not read directly from a source is labelled in the inspect panel: `inferred` heights (buildings with no height/levels tag get a default by type), `inferred:scatter` lamps, `inferred:layout` pitch lines and parking stripes, and "estimate" for every kit facade and bespoke landmark model. Zebra stripes on crossing nodes are drawn at the OSM node position with direction and length taken from the nearest road centreline and its width, which are inferred, not surveyed.

## Known limitations
- Building shapes are OSM extrusions; façade detail (windows, doors, trim, roofs, hedges) is procedural and approximate everywhere, and photo-matched only for the buildings listed in `SOURCES.md`. Heights marked "inferred" are estimates.
- OSM mapping gaps show through: only 23 tree nodes are mapped, so most trees are scattered; unmapped lamps/benches are absent.
- Terrain is a 5 m grid; stairs, kerbs, ramps and bridge undersides are not modelled; bridges are straight interpolations; streams are flat ribbons.
- Collision uses building footprints and approximate roof heights. Roof landings use a flat top for each footprint.
- Crossing stripes are generic zebra bars; crossings without a mapped node/way are missing; the minimap is a north-up overview, not a navigation aid.
- Frame rates have only been measured on a software renderer (SwiftShader); real-GPU performance is untested. Visuals were checked numerically, not by eye.
- WebRTC connectivity depends on the public relays and the peers’ network routes. The campus does not run a TURN service.

Map data © OpenStreetMap contributors, ODbL. Elevation: USGS 3D Elevation Program (public domain).
See `PROGRESS.md` (status log), `ARCHITECTURE.md` and `SOURCES.md`.
