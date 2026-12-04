# Architecture

## Coordinates
- The world uses the main College Park ring of OSM university relation 14718558 and the Fraternity Row / Leonardtown
  and Graham Cracker parcels. A 40 m buffer fits the edge roads. The WGS84 bbox and local rectangle enclose
  that buffer and are recorded in `data/world/meta.json`. The polygon controls feature inclusion.
- Local frame: metres, origin at McKeldin Mall centre (38.98590, -76.94230), checked against OSM: the McKeldin Mall lawn polygon centroid is 0.3 m east, 9.7 m north of it, and it sits midway
  between McKeldin Library (x≈−244) and the Admin Building (x≈+216). x = east, z = south (Three.js, y up),
  equirectangular projection about the origin. That is accurate to centimetres at this scale.
- Elevation: metres above NAVD88 from 3DEP, stored relative to the origin's ground elevation.

## Layout
```
pipeline/        data pipeline (fetch → cache → build); raw downloads go to pipeline/cache/ (gitignored)
scripts/         pipeline.mjs (entry), eval.mjs (headless evaluation)
data/world/      compact committed world file(s) loaded by the app, plus meta.json (bbox, origin, counts, fetch dates)
data/buildings/  ranked building inventory for photo recreation
data/landmarks/  landmark metadata JSON (Codex slice): names, years, contents, source URLs, reference photos + licenses
src/             app: main.ts (bootstrap), world loading/meshing, controls, inspect panel, HUD
src/input/       pointer-based touch controls and mobile layout
src/net/         lazy multiplayer client, transports, presence and avatar rendering
server/          optional local WebSocket relay
src/kit/         reusable Georgian facade kit (Codex slice): self-contained, procedural, no external assets
docs/            eval.json and notes (no screenshots in the overnight run)
```

## Data pipeline (`npm run pipeline`)
`scripts/pipeline.mjs` runs three steps using Node ≥ 20 and the development dependency `clipper-lib`.
1. `pipeline/fetch.mjs` – Overpass queries (buildings, highways, parking, areas, water, waterways, trees, railways, campus,
   landmarks) with 30 s requests, mirror fallback (overpass-api.de → maps.mail.ru → overpass.kumi.systems), retries and backoff. The
   original source box and a small extension cover the selected north tip. The 3DEP `exportImage` requests use
   float32 GeoTIFF tiles sized 128×100 px at ≈4 m. Everything is cached in `pipeline/cache/` (gitignored), so reruns are offline.
   `npm run pipeline -- --refetch` wipes the cache and refetches.
2. `pipeline/build.mjs` projects the data to local metres and assembles multipolygons. It keeps whole building footprints
   with a majority on campus and centroids within 40 m, clips lines and areas to the buffered polygon, and resamples 3DEP to a 5 m
   grid. The elevation blends to level outside the buffer, where fog covers the plain surrounding ground.
   The same cache produces identical `data/world/world.json.gz` and `meta.json` files.
3. `pipeline/validate.mjs` checks campus containment, footprints, heights, terrain, and the McKeldin, Admin, Stamp,
   Chapel, Xfinity, and SECU Stadium spot checks.

### World file (`world.json.gz`, version 1)
Gzipped JSON. All coordinates are integer **decimetres** in the local frame; rings and polylines are delta-encoded
`[dx0,dz0,dx1,dz1,…]`; terrain heights are delta-encoded decimetres relative to the origin ground elevation (`terrain.originElev` m NAVD88).
Top level: `origin, bbox, localRect, campus{marginM,site,buffered}, terrain{res,nx,nz,x0,z0,originElev,h}, buildings[], roads[], areas[], waterways[], rails[], treeRows[], trees[x,z,conifer,height ×N]`.
Building: `id, osm(way|relation), name?, ref?, addr?, type, part?, parent?, hidden?, height, heightSource, defaultNote?, levels?, roofLevels?,
minHeight?, colour?, material?, roof{shape,colour,material,height}?, wikidata?, inherited[]?, fp[ polygon[ outerRing, holeRing… ] … ]`.
The app loads it with `fetch` + `DecompressionStream` (and also accepts an already-decoded response).

### Height rules
`height` tag → `osm:height`; else `building:levels` × 3.5 m (+ `roof:levels` × 1.5 m) → `osm:levels`; else `inferred:default`
by type (house 7 m, garage/shed 3 m, parking structure 10.5 m, dormitory 14 m, university/other 3 levels = 10.5 m, 4 levels if the footprint > 6000 m², arena/stadium by name and footprint 14–26 m, chapel/church by name 14 m, tiny < 25 m² buildings 3 m).
`building:part` outlines whose area is > 70 % covered by parts are `hidden` (their parts are drawn instead and inherit name/ref/address).
Unnamed buildings inside a named `leisure=stadium` outline inherit its name (marked `inherited`).

## App (`src/`)
`world.ts` load/decode · `heightfield.ts` terrain sampling (same triangulation as the mesh) · `ground.ts` terrain + draped overlays
(roads/paths as ribbons resampled to ≤ 6 m, areas triangulated and subdivided ≤ 12 m, water, rails) merged per 256 m chunk ·
`buildings.ts` extrusions on `min(terrain under footprint)`, flat roofs (gabled/hipped/pyramidal when tagged and the footprint is ≥ 82 % of its oriented rectangle),
one merged mesh per chunk with a per-vertex `bid` attribute (face → building index for picking), plus the 2D `CollisionGrid` ·
`trees.ts` chunked `InstancedMesh` (3 variants; OSM nodes/rows + deterministic scatter in woods, parks, small lawns, never on roads/buildings) ·
`landmarks/` (match.ts: landmarks.json ↔ world by typed OSM id → wikidata → normalized name/alias, height overrides; facades.ts: kit facades fitted to footprints; props.ts: Testudo + fountain; venues.ts: stadium bowl + arena roof; index.ts: wiring/pick resolution) · `sky.ts` gradient dome · `player.ts` pointer lock, WASD, ground following, collision · `ui.ts` panel/help/FPS · `main.ts` wiring and `window.__umd`.

## Provenance
Every building carries provenance in the world file: the OSM id; `height` and its source (`osm:height`,
`osm:building:levels × 3.5 m + roof`, or `inferred:default`); and the fetch date. Inferred values are always marked
`inferred` and shown that way in the inspect panel.

## Eval contract
The app sets `window.__umd = { ready, stats(), sampleFps(ms), extra?() }`. `scripts/eval.mjs` waits for `ready`,
then samples FPS and reads renderer stats. `extra()` can return world counts (buildings, road length, trees…).

## Landmark integration (`src/landmarks/`)
`createLandmarks(world, hf, wallMat)` matches, applies height overrides (`heightSource = landmark:<url>`, previous value kept in `heightBeforeLandmark`) and
returns the set of building indices drawn elsewhere (`skip`). `buildBuildings(..., skip)` still builds their collider, ground and top heights, so collision,
the selection outline and the `bid` picking id keep working. `finish(geom)` then adds: kit facades (one `THREE.LOD` per footprint wing: high detail, kit low LOD beyond 170 m; each carries `userData.bid`),
props and venue meshes. Concave footprints are split into up to six rectangular wings (greedy maximal rectangles in the footprint's oriented frame); convex rings of ≤ 14 vertices are used as is.
Only the largest wing gets the portico/cupola/dormers/chimneys. Eave height: the landmark's own hint, the McKeldin preset, `height − roof rise` when the height is a total (`osm:height`, `landmark:`), or the height itself for levels/inferred values.
Generic-academic buildings (an explicit id list) use the kit's academic preset facing the Mall; the panel marks the style as an estimate.

## Street furniture and detail (`src/detail/`)
`pipeline/fetch.mjs` queries `detailNodes`/`detailWays`; `build.mjs` writes `world.detail` (points `[id,x,z,isWay,tags?]` in decimetres, `entrances [id,x,z,angleDeg,kind,buildingId]` snapped to building outlines, `crossings`, `lines` for fence/wall/hedge/retaining wall) and adds `sport/surface/parking/cap/lei` to areas.
`src/detail/index.ts` builds, per perf tile, two static merged meshes (far group: lamps, flagpoles, artworks, fountains, fences, pitch lines; mid group: benches, bins, racks, picnic tables, bollards, door markers, zebra crossings, stall stripes). Every triangle carries a `fid` that indexes a `DetailItem` (kind, OSM id/tags, provenance `osm | inferred:layout | inferred:scatter`, notes) used for picking (`detail.raycast`) and the inspect panel (`UI.showDetail`).
`layout.ts` holds the oriented-box fit, sport markings, track lanes, stall stripes and the nearest-path lookup used for orientation. Distance culling uses `quality.overlays` (far 1.0×, mid 0.6×). `buildings.ts` also hides building chunks beyond the fog end.

## Navigation (slice 7, `src/nav/`)
`Nav` owns the T Places list, M minimap, F debug fly shortcut (`?fly=1`) and the `?at=` / `?pos=` deep links; `spots.ts` / `places.ts` derive one standing point per named building (and the non-building landmarks) from the OSM footprint, preferring a mapped entrance; `minimap.ts` draws world data to a 176 px canvas only while visible. `Player.blocked` stops movement keys while the list is open. `highway=crossing` nodes are in `world.detail.crossingNodes` and are drawn by `src/detail/index.ts` oriented to the nearest vehicle road.

## Touch input (`src/input/`)

`touch.ts` captures the walking and looking pointers independently. A left-side radial joystick supplies analog stride and strafe to `Player`. Right-side deltas change yaw and pitch. A short single-finger tap within the drag threshold uses the shared scene raycaster and inspect panel at the tap coordinates. Run toggles the same speed used by Shift. Holding Jet applies the same thrust as Space. Places and Map call the existing `Nav` and `Minimap` controls. The canvas owns its touch gestures and desktop pointer lock is gated to mouse events with a fine primary pointer.

The viewport and CSS handle safe areas, orientation changes and page gesture suppression. Inspect and landmark lists have internal scrolling. Resize clears active touch movement and the main renderer resizes the camera and canvas. `readQuality` defaults coarse pointers to low, honors an explicit tier, and caps coarse-pointer pixel ratio at 1.5.

## Multiplayer (`src/net/`)

After the walk view is ready, `main.ts` imports the multiplayer module and delegates its frame updates. `?mp=off` skips the import. The module handles identity display, room selection, presence, sending and remote avatars. Transport modules load on demand. Peer events contain an ID and a validated pose on updates.

- **WebRTC** uses Trystero 0.27's Nostr strategy, app ID `umd-campus-sim`, and four of its default public signaling relays. The `pose-v2` action sends `[sid, state]`, where `sid` is a random per-session UUID shared with the pose relay. The ICE config retains the default Google and Cloudflare STUN servers and adds freeTURN UDP and TCP on port 3478 and TLS on port 5349. The free community development service can change or disappear. Its hostname returned NXDOMAIN and a TURN data connection remains unverified from the test box. [freeTURN](https://freeturn.net/)
- **Nostr pose relay** opens up to four of six probed public relays. It publishes signed ephemeral kind `24317` events with the `x` tag `umd-campus-sim/pose/<room>` and subscribes using that tag with a 30-second lookback. The content is `{v:1,sid,s,seq}` or `{v:1,sid,bye:1}`. The per-session key is generated locally. The receiver verifies the event hash and signature, validates the pose and deduplicates events across relays. The pose sequence orders a session's updates within the same Nostr second. Changed poses and heartbeats go to at most three relays per event, up to four events per second. The heartbeat is normally two seconds and drops to 500 ms during thrust. Publish rejections trigger per-relay backoff.
- **Default composition** runs both paths and keys peers by `sid`. A recent RTC update takes precedence for two seconds. A signed relay goodbye removes the peer, and otherwise the combined presence expires after 15 seconds of silence. Use `?mp=rtc` or `?mp=relay` to select a single path. `?nostr=` overrides only the pose relay pool, accepting `wss://` URLs and local `ws://` endpoints on `localhost` or `127.0.0.1`.
- **Optional WebSocket relay** uses `?mp=ws://…` or the Vite default `VITE_MP_WS_URL`. Client messages are `["j",room,name]` and `["s",state]`. The relay assigns IDs and relays `["j",id]`, `["s",id,state]`, and `["l",id]` within each room. Joining clients receive current membership and cached poses. `server/mp.mjs` validates messages, bounds room capacity and payload size, and uses WebSocket ping/pong to reap closed connections.
- A shared dedicated worker owns the text WebSockets, keeping native connection diagnostics out of the campus page. A scoped Vite transform binds Trystero 0.27's signaling socket constructor to that adapter. WebRTC data channels and rendering stay in the page.

On all transports, `state` is `[x,y,z,yaw,name,jet?]` with eye position in local metres rounded to centimetres, yaw in radians rounded to milliradians, and a display name of up to 24 characters. The optional jet flag is `0` or `1`. A five-element pose means thrust is off. The client checks for changes every 80 ms and sends heartbeats after 1.5 seconds of silence on RTC and the optional WebSocket path, or after 500 ms during thrust. The interpolation buffer follows each peer's recent pose spacing, using 1.5 times the median gap clamped to 125–500 ms. Position extrapolates for up to 90 ms, and avatars fade out over 350 ms. A jet flame expires after one second without a fresh pose. The room count includes the local player. The renderer allocates avatars for up to the 50 nearest peers. `window.__mp` exposes the active mode, presence, each peer's current pose source (`via`) and jet flag (`jet`), `relayOpenCount` and `lastRelayError`.

### Multiplayer fun pack (`src/fun/`)
Emotes (1-4: wave, dance, jump-cheer, point), snowballs (F; G when `?fly=1` keeps F for fly), snowball tag and jacket colours (C, 12-colour palette in `localStorage` `umd.colour`). Touch layouts get a 🙂 button beside 💬 that opens a tray (4 emotes + colour) and a ❄ button placed just left of the Jet/View/Run row. Everything works solo; `initNet` attaches the network.
- **Pose `look`** (optional 7th state element, integer 0..31): bits 0-3 colour index (0 = default red, 1..12 palette), bit 4 = "it". Clients send it only when non-zero (older 5/6-element readers keep working); `readState`, `server/mp.mjs` and every transport accept 5, 6 or 7 elements. Late joiners and reconnects get colour and tag state from the cached/next pose.
- **Event channel**: discrete events next to chat in every transport, never echoed, no history. Shapes: `{t:'emote',id,e:0..3}`, `{t:'snow',id,o:[x,y,z],v:[vx,vy,vz]}` (centimetre/0.01 m/s quantized), `{t:'hit',id,by:<thrower session id>}`; `id` is a `[0-9a-z]{4,16}` message id. RTC uses the Trystero action `event-v1` (`[sid, event]`, accepted only once a pose bound the peer to that sid); Nostr uses signed ephemeral kind `24319`, tag `x = umd-campus-sim/event/<room>` and its own `campus-events` subscription (no lookback), bound to the pose key like chat; WS uses `["e",event]` → `["e",id,event]`, validated and rate-limited by `server/mp.mjs` (emote 3/1.5 s, snow 3/s, hit 6/s per connection), which also sends `["i",ownId]` on join so a WS client knows its id. `readEvent` (`src/fun/rules.ts`, mirrored on the server) drops anything with extra keys, wrong types, non-finite numbers, positions beyond 100 km or speeds over 40 m/s. The composite dedupes events by sender + message id across RTC and relay and drops events from unknown or departed sessions; the client also drops events from peers without an active pose and applies per-sender receiver limits (snow 3/s, emote 3 per 1.5 s, hit 6/s). Senders limit themselves below that (0.6 s throw cooldown).
- **Snowballs**: one throw event; every client simulates the arc with a fixed 1/60 s step (gravity 9.8, 18 m/s along the camera with a 0.18 upward bias, 2.5 s life) against the heightfield and the building collision grid, drawn from one `InstancedMesh` (cap 24, oldest recycled) plus one poof `InstancedMesh`. Hits are authoritative on the victim: its own client tests balls against its body, applies a knockback shove, hop and 0.6 s stumble, and broadcasts `hit`. Other clients only poof balls against the rendered avatars. Balls of a departed thrower are dropped.
- **Tag rules** (convergent, no server state): (1) a victim hit by a ball from the current "it" (flag seen at throw or hit time) sets its own it bit unless it lost "it" in the last 3 s (no tag-backs); (2) the thrower, on a `hit` naming it while it is "it", clears its bit once the victim's pose shows the flag (within 3 s, else it keeps it); (3) with ≥ 2 players and nobody "it" for 5 s, the lowest session id among the active peers sets it — the k-th lowest after 5·(k+1) s, so an older client that never takes it cannot stall the game; this also covers "it" leaving; (4) if two "it"s have both held it for ≥ 3 s, the one with the higher session id clears. Solo: no game, no HUD line. The HUD line (`.fun-tag`, own CSS) reads "❄ You’re IT — hit someone!" or "❄ <name> is IT"; remote "it" players carry a ❄ marker over the name tag.
- **Avatar rig**: `Student` gained per-arm emote pitch/raise uniforms (layered over the gait, with `armOverride` fading the swing) and a jacket colour uniform applied to vertices marked by a `studentJacket` attribute. `EmoteView` (`src/fun/emote.ts`) drives the procedural ~2.5 s emotes (wave/point cancel on movement), a short throw swing, the emoji pop sprite and the it marker; it is shared by the local player and remote avatars and disposed with them.

`Nav` owns the T Places list, M minimap, F debug fly shortcut (`?fly=1`) and the `?at=` / `?pos=` deep links; `spots.ts` / `places.ts` derive one standing point per named building (and the non-building landmarks) from the OSM footprint, preferring a mapped entrance; `minimap.ts` draws world data to a 176 px canvas only while visible; `touch.ts` feeds `Player.touchFwd/touchStrafe/look`. `Player.blocked` stops movement keys while the list is open. `highway=crossing` nodes are in `world.detail.crossingNodes` and are drawn by `src/detail/index.ts` oriented to the nearest vehicle road.

## Detail pass (materials, façades, ground, trees)
- `src/materials/textures.ts` generates tileable procedural textures (brick, ashlar/precast, shingle, membrane roof, turf, pavers, concrete, asphalt) as RGBA `DataTexture`s: R tone, G joint mask, B per-cell random, A height. `glsl.ts` holds shared shader helpers (noise, SDF box, sky colour, derivative bump).
- `src/materials/facade.ts`: one `MeshStandardMaterial` patched with `onBeforeCompile` for every generic building. Geometry stays plain (walls + roofs); per-vertex `aFacA = (bayWidth, floorHeight, wallHeight, style)` and `aFacB = (doorBay, seed, edgeLength)` plus metre UVs let the fragment shader draw brick with mortar, stone base/cornice/string courses/quoins, window rhythm (bays sized to the edge length so windows never straddle corners), sashes and muntins, glass that reflects the sky gradient (fresnel), recessed openings with a bump normal, doors at mapped entrances, curtain walls, parking decks, roof membranes and slate. Styles 0–12 are listed at the top of the file.
- `src/buildings.ts` chooses a style per building (`genericStyle`, seeded by OSM id, an estimate), floors from `building:levels`/height, bay counts from edge lengths, doors from `world.detail.entrances`, flat-roof parapets, rooftop units and penthouses, inferred hipped/gabled roofs with chimneys on traditional brick buildings that have a near-rectangular plan, and procedural foundation hedges (style 10). `buildBuildings(..., overrides)` applies photo-matched shader overrides (style, wall colour, floor height, bay size).
- `src/materials/ground.ts`: terrain and overlay share a patched Lambert shader. Overlay triangles carry `aFacA = (kind, across, along, halfWidth)` and `aFacB.x = flags`; kinds are turf, forest floor, brick paver, concrete, asphalt, parking, water, pitch, track, bare. Ribbons draw curbs, white edge lines and dashed/solid yellow centre lines in the fragment shader.
- `src/trees.ts`: six species (white oak, red maple, willow oak, southern magnolia, loblolly pine, weeping willow near water) as merged blob geometry with a cheap far variant; `src/masks.ts` holds the road and water proximity masks.
- Photo-matched landmarks: `data/landmarks/photo-match.json` → `src/landmarks/photo.ts`. Kit entries override the landmark facade hints (`kit/*` gained corinthian/tuscan/square orders, a limestone base with arcade, end pavilions and a mansard roof); shader entries override the generic style; `extras.ts` adds monumental porticos. `UI.showFacadeProvenance` and `UI.showProp` render the `photo-matched` / `procedural` provenance rows.
- Lighting: ACES tone mapping, sky dome with a procedural cloud layer, a PMREM environment generated from the sky, hemisphere fill, a night visibility floor (cool fill light, lifted navy fog/sky, slightly higher night exposure), high-tier PCF-soft shadows (2048 map, ±85 m around the player, snapped to a 2 m grid).

## Doors, trees and terrain checks (2026-12-01 fix pass)
- **Doors** (`src/buildings.ts`, `planDoors`/`addDoor`): real geometry, one per wall at most. The wall quad is cut around the opening; reveals, head, sill and a framed leaf (painted wood with panels, or dark-framed glass with a transom; double leaves for large/public buildings) sit 0.28 m behind the facade plane, so nothing protrudes and nothing z-fights. A door is centred in a ground-floor window bay (windows stay clear), 1.0-2.4 m wide, 2.2-2.6 m tall, on the terrain at that wall (the wall base follows the lowest ground touching the walls). Positions: OSM entrance nodes snapped to the nearest wall; a building with no mapped entrance gets one door on its street/path-facing wall. Photo-matched buildings with a portico attachment, kit facades (own door, behind the columns, clamped between the middle columns) and plain-style buildings (framed marker, <= 5 cm proud, `src/detail`) never get a second door. `scripts/doors-test.mjs` checks every door.
- **Trees** (`src/trees.ts`): `generateTrees` produces records with provenance (`osm` surveyed node, `inferred` along a `natural=tree_row`, `procedural` forest/lawn/street/path-side fill) kept off roads, paths, buildings, water, pitches, tracks, courts and parking; rendering is one `InstancedMesh` per species and LOD (12 draw calls max) refilled from 128 m tiles when the camera moved 14 m or turned 10 degrees, with a full-crown budget and thinning of the far canopy. Click-to-inspect shows the provenance. `scripts/trees-test.mjs` re-checks placement with independent geometry.
- **Terrain** (`pipeline/fetch.mjs`, `build.mjs`, `terrain-audit.mjs`): 3DEP tiles are requested with the bbox's own aspect ratio, voids are filled, spikes (> 2.5 m from the neighbour median) removed and slopes clamped to 45 degrees. `pipeline/terrain-audit.mjs` (run by `validate.mjs`, `scripts/terrain-test.mjs --data` and smoke) fails on slopes > 45 degrees, spikes > 3 m, road/path grades > 45 % (listed exceptions) or > 1 % of segments over 15 %; `scripts/terrain-test.mjs` checks the mesh in the browser (road/path vertices within 0.3 m of the terrain, LOD seams).
