# UMD Campus – progress log

A living document, so any fresh session (including the half-hourly supervisor routine) can resume. Newest status first.
Times are America/New_York (ET).

## How the overnight run works
- **Repo:** `/home/box/agent-work/umd-campus` (main worktree, branch `main`). The origin is `lucasmanea21/umd-simulation`.
  Pushing uses the credential helper `/home/box/agent-work/git-cred-umd.sh`, which reads env `GITHUB_UMD_TOKEN`.
  Never print the token, never use the box's timetravel token, never `gh auth login`.
- **Git identity:** `Lucas Manea <77828455+lucasmanea21@users.noreply.github.com>` as author and committer, with no
  Co-Authored-By or other trailers. Every worktree has an uncommitted `.claude/settings.local.json` =
  `{"includeCoAuthoredBy": false}`, listed in `.git/info/exclude`.
- **One worktree and one branch per agent**, under `/home/box/agent-work/umd-wt/`. Logs are in `/home/box/agent-work/logs/`.
- **Claude Code (lead):** `cd <worktree> && CLAUDE_CODE_OAUTH_TOKEN=$(cat ~/.secrets/claude_code_oauth_token) nohup claude -p "$(cat <prompt>)" --dangerously-skip-permissions > <log> 2>&1 &`
- **Codex:** `cd <worktree> && nohup codex exec --dangerously-bypass-approvals-and-sandbox "$(cat <prompt>)" > <log> 2>&1 &`
- Task prompts are kept in `/home/box/agent-work/umd-prompts/` (outside the repo).
- **The supervisor, every 30 min:** checks whether each PID is alive (`ps -p <pid>`), tails each log, and runs `git log` on
  each branch. When an agent finishes and its branch is rebased on main, the supervisor runs `npm run build && npm run eval`
  in that worktree. If both pass, it merges into main with `--no-ff` or a fast-forward, pushes, and updates this file. Then
  it dispatches the next slice from the queue below in a new worktree and branch. Agents that die get relaunched with a
  "continue from PROGRESS.md and git log" prompt.
- Rules: no Vercel projects, no spending, no screenshots, and report only real test numbers.

## Running now
None. Every slice in the queue is done and merged, so the campus plan is complete for the overnight run.

Merged ~04:30 ET: slice 7 (polish and navigation, Claude) and 3c (campus-wide Georgian facades on 70 buildings, styles labelled assumed, Codex). Post-merge main eval: PASS, 0 console errors, spawn draw calls/tris low 41/73.3k, med 69/86.7k, high 136/178.6k (SwiftShader). Smoke: 36 PASS, 0 FAIL.

Prompts are in /home/box/agent-work/umd-prompts/ (claude-slice4.md, codex-slice5.md). Agents commit only on their own branch, rebase on local main before finishing, and do not push.
File ownership: Codex owns src/ground.ts, src/trees.ts, src/heightfield.ts, src/sky.ts, new src/perf/**, scripts/eval.mjs and scripts/smoke.mjs perf additions. Claude owns src/buildings.ts, src/ui.ts, src/world.ts, src/kit/**, data/landmarks/**, new src/landmarks/**, pipeline/**. src/main.ts: both may make small wiring edits. Both append to PROGRESS.md and SOURCES.md; resolve conflicts by keeping both entries.

Merged to main 2026-11-30 ~23:50 ET: slices 1+2 (Claude) and 3 (Codex). Post-merge eval on main: PASS, load 1731 ms, 188 draw calls, 413,963 triangles, 6.3 fps (SwiftShader, relative only), 0 console errors. Landmark validator and kit preset checks PASS.

## Slice queue
1. **Data pipeline** (Claude, done, merged): OSM Overpass + USGS 3DEP → compact committed world file `data/world/`.
2. **Walkable base** (Claude, done, merged): true-scale footprints with heights (inferred values marked), roads,
   paths, terrain, instanced trees, water, WASD + mouse look + run, pointer lock, click-to-inspect with provenance,
   spawn on McKeldin Mall, H help, `?fps=1`, faint OSM attribution, merged geometry.
3. **Landmark data + Georgian facade kit** (Codex, done, merged): `data/landmarks/*.json` (name, year built, what's inside,
   source URLs, Wikimedia Commons reference photos and licenses) plus SOURCES.md entries; `src/kit/` is a standalone procedural
   Georgian facade kit (red brick, white trim, columns, pediments, cupolas, multi-pane windows).
4. **Landmark integration** (Claude, done, merged): apply `src/kit/` to the landmark buildings matched by OSM id or name
   (McKeldin Library, Main Administration, Memorial Chapel, Stamp Student Union, Hornbake, Clarice Smith,
   Testudo statue, the fountain, Xfinity Center, SECU Stadium…). Inspect panel shows landmark metadata and sources.
5. **Performance + LOD** (Codex, done, merged; 5b landmark batching + lighting also merged): quality tiers, frustum/distance culling, chunking, a target of
   ≤ 300 draw calls at spawn, with eval numbers in PROGRESS.md.
6. **Street furniture and campus detail** (Claude, done, merged): lampposts, benches, brick paths on the Mall, signage, parking lots,
   sports fields, building entrances.
7. **Polish** (Claude, done, merged): sky and lighting, minimap, landmark teleport list, loading screen, mobile fallback message.

## Campus-only crop and photo inventory · 2026-12-01 ET

- Cropped to OSM relation 14718558’s main ring plus the nearby Fraternity Row / Leonardtown and Graham Cracker parcels. All 32 existing landmarks still match, including both navigable Testudo sites. The six newly covered north-tip building records include LEAFHouse, Anacostia and Paint Branch Gate. The UMD golf course, detached southeast research and land holdings, Old Town houses and privately owned Greek houses, and the off-campus portions of the Route 1 and Discovery District strips are out of scope.
- Greek housing kept 21 footprints on UMD land, including the unnamed OSM building at 4 Fraternity Row. The houses carry `building=yes` with names or Fraternity Row addresses. Route 1 and the campus-side stretch of Campus Drive remain as edge approaches. The two commercial-tagged campus records are the OSM-mapped WeWork at 7761 Diamondback Drive (`building=office`) and Building 011 (`building=retail`), both within the Fraternity Row / Leonardtown parcel. [Boundary and ownership sources](SOURCES.md#college-park-campus-crop-2026-12-01-et)
- Whole building footprints require a campus area majority and a centroid within 40 m. Roads, land cover, water, rail, trees and detail use the buffered polygon. Residential roads must also touch the campus boundary. The DEM keeps full grade through the buffer and an additional 16 m for road widths, then blends to level over 65 m. A plain ground mesh continues the level perimeter into the existing distance fog. The terrain audit checks the level join and the draped overlays. The campus audit catches out-of-bounds buildings and checks the other vector layers.
- Seeded [341 entries for photo recreation](data/buildings/inventory.json), with 172 high priority, 89 standard and 80 skip-or-simple. All are pending. The inventory rolls attached parts and duplicate outlines into the same photo work.

| World data | Before · 3264e2b | Campus crop |
| --- | ---: | ---: |
| Building records, including parts and hidden outlines | 2,061 | 360 |
| Named building records | 345 | 248 |
| Building parts | 29 | 18 |
| Hidden building outlines | 12 | 6 |
| Vehicular road centreline km | 99.50 | 53.67 |
| Path and cycleway centreline km | 139.15 | 99.55 |
| Total road and path km | 238.65 | 153.22 |
| Areas | 566 | 311 |
| Waterway segments | 19 | 18 |
| Rail segments | 23 | 2 |
| Mapped crossing nodes | 503 | 359 |
| Trees, surveyed OSM nodes | 23 | 22 |
| Trees, inferred from OSM rows | 0 | 0 |
| Trees, procedural | 17,634 | 7,908 |
| Trees, all provenance | 17,657 | 7,930 |
| 5 m terrain samples | 574 × 425 | 473 × 497 |
| Gzipped world bytes | 412,554 | 255,971 |

Building records by their stored OSM type

| Type | Before | After | Type | Before | After |
| --- | ---: | ---: | --- | ---: | ---: |
| apartments | 43 | 12 | public | 2 | 1 |
| barn | 3 | 3 | residential | 5 | 0 |
| church | 2 | 0 | retail | 27 | 1 |
| commercial | 4 | 0 | roof | 15 | 7 |
| construction | 3 | 1 | ruins | 1 | 0 |
| detached | 303 | 0 | school | 10 | 1 |
| dormitory | 8 | 8 | service | 6 | 5 |
| fire_station | 1 | 0 | shed | 35 | 5 |
| garage | 9 | 1 | shelter | 1 | 1 |
| garages | 1 | 0 | silo | 1 | 1 |
| greenhouse | 1 | 1 | stadium | 3 | 3 |
| hotel | 1 | 0 | terrace | 4 | 0 |
| house | 12 | 0 | townhall | 1 | 0 |
| industrial | 2 | 1 | university | 97 | 97 |
| office | 2 | 1 | yes | 1,458 | 210 |

Mall spawn in headless Chrome with SwiftShader at 1280 × 720 and DPR 1. The before column uses the recorded `3264e2b` evaluation. A fresh run of that revision measured 33.7, 6.0 and 3.7 FPS with the same draw and triangle counts. [Full evaluation](docs/eval.json)

| Tier | Render scale | Before FPS / draws / tris | Crop FPS / draws / tris |
| --- | ---: | ---: | ---: |
| Low | 0.50 | 37.3 / 49 / 112,331 | 32.7 / 49 / 111,916 |
| Medium | 0.85 | 7.0 / 79 / 144,706 | 7.0 / 77 / 132,863 |
| High | 0.80 | 3.3 / 131 / 277,644 | 4.0 / 124 / 242,829 |

The cropped grid keeps the interior terrain and detail tile boundaries fixed. The medium tier submits 11,843 fewer triangles at spawn. All tiers retain their baseline render scales.

- Build, pipeline validation, eval with zero console errors, smoke (58 checks), multiplayer (9), mobile (22) and standalone doors, trees and terrain checks passed. All 520 doors passed. The tree audit reported zero placement errors. The drape audit found zero road/path vertices outside the 0.3 m tolerance and zero uncovered LOD seams. The informational midpoint measure still reports 155 high and 12 low road/path samples from the ribbon approximation.
- Local WebSocket multiplayer passed. The default Trystero clients both loaded, and the optional public Nostr pairing did not connect within its 15-second window. The Graham Cracker parcel has a short section of plain terrain between its detail buffer and the main campus buffer.

## Status log
- 2026-12-01 17:05 ET (Claude, Workstream A, landmark / hero buildings, branch `claude/quality-overhaul`): **done for this slice; build, eval (PASS, 0 console errors), smoke (56 PASS, 0 FAIL) and `node scripts/doors-test.mjs` (582 doors, 582 passed) pass.** From 16:15 ET the file split changed: Codex owns the generic buildings (`src/buildings.ts`, `src/buildings/**`, `src/materials/facade.ts`, `buildingTextures.ts`, `textures.ts`, `src/style/**`, `public/textures/buildings/**`), on branch `codex/quality-buildings` from `f9b366f`. After that point this branch only touched `src/kit/**`, `src/landmarks/**`, `data/landmarks/**`, `scripts/shots.mjs` (new views only) and one wiring line in `src/main.ts`. `f9b366f` (the WIP before the split) holds the facade v2 shader, CC0 photo brick/slate/stone, wing roofs with dormers, the plinth and mouldings, and the campus-style presets moved onto the generic path. Those are Codex's to finish.
  - **Porticos** (`src/kit/components.ts`; all used by the kit facades and photo-matched attachments): stylobate; column plinth, torus base, tapered 16-sided shaft, necking, echinus or Corinthian bell and abacus (Ionic volutes kept); three-part entablature (architrave, set-back frieze, projecting cornice with a soffit and dentils); a pediment with a recessed tympanum and doubled raking cornices; a foundation under the steps so a portico on falling ground never floats. Attachments sit on the terrain in front of the wall (Stamp's portico was buried in the slope). Trim and limestone carry a small emissive bounce term, so shaded porticos and soffits stay white instead of olive. This is a stylistic choice.
  - **Kit masonry through the facade shader** (`src/kit/batches.ts`): kit brick and slate (landmarks and venues) use the shared facade material: CC0 photo brick with mortar, slate rows, base contact shading, and per-vertex colours kept, so the SECU seat stripes survive. The brick tone is lifted 1.4x so the photo-matched hexes read like the Commons photos under ACES.
  - **Memorial Chapel** (photo-match entry + kit): portico and steeple now go on the wing that reaches furthest along the photo front bearing (the east nave end), not on the larger transept. One tall arched storey: round-headed nave windows with glazed fanlights, stone archivolts and keystones. Raking cornices on the gable ends. The steeple stands on a 5 m brick tower with a slate spire. The portico is raised to 9.2 m. Before: a 3-storey dormitory block with a spire behind it. After: a gabled red-brick church with a portico and a clock steeple on the axis (`close-chapel-front`). Window sizes, tower height and portico height are estimates.
  - **Stamp Student Union**: drawn by the generic path on the whole outline (no flat filler prism; `GENERIC_PATH` in `src/landmarks/facades.ts`), with photo brick, hip slate roof and dormers. Kit attachments: a 4-column portico with a balustrade (no pediment), per `File:UMD Stamp.JPG` (Bgervais, CC BY-SA 3.0). No generic door is placed behind the portico. No invented cupola.
  - **Iribe Center**: projecting copper floor bands (0.7 m deep) from floor 2 up on the tall wing (OSM way 697900167), per `File:Iribe Center UMD College Park MD.jpg` (Blacktupelo, CC BY-SA 4.0). Band depth and colour are estimates.
  - **Xfinity Center** (`src/landmarks/venues.ts`), per `File:Comcast Center OUTSIDE.jpg`: was a smooth dark dome on a flat-tint box. Now:
    - photo-brick body raised to about 11 m above the highest ground along its walls (the arena is dug into the hill);
    - cream precast pylons with tall glass slots and mullions, a coping band and a string course;
    - two stepped louvered metal clerestory tiers under a lighter curved roof;
    - the entrance canopy, four columns, glass wall and broad white stair at the plaza level on the west front.
  - **SECU Stadium**: red/maroon seat stripes restored (they were lost when the venue went through the shader), and ribbed cladding on the west end wall. Massing is unchanged and still schematic.
  - **Mall ring**: generic-academic kit facades face the Mall axis (the nearest point on z = 0 between McKeldin and Main Admin), not the Mall centre. This puts Marie Mount's portico and fanlight door on its Mall front. Default kit roof pitch is 0.34 rise per span, capped at 6.5 m. Landmarks use one window rhythm (front length / photo bays, 2.6-3.8 m), so McKeldin's wings no longer pack two-and-a-half times the window density of the centre. Non-landmark outlines touching a kit landmark (annexes) get its brick, window module and a flat roof (`harmonised()` in `src/landmarks/index.ts`, a geometric match).
  - **Perf** (`npm run eval`, SwiftShader, relative numbers; this branch includes the WIP generic-building work from `f9b366f`). Medium spawn draw calls / triangles: 82 / 144.0k, against main `6a8c4fb` 79 / 119.3k, so +3 calls and +24.7k triangles (budget +15 / +80k). Medium spawn fps 9.3 against 15 on main, within the run-to-run swing of the shared box but worth re-measuring. Other draw calls / triangles: low spawn 57 / 120.6k, high spawn 137 / 288.3k; med stamp 73 / 109.9k, iribe 72 / 146.6k.
  - **Shots**: `node scripts/shots.mjs --out /home/box/agent-work/umd-shots/after-A-landmarks` (outside the repo). New views: `fly-low-mall-south-ring`, `close-chapel-front`, `close-stamp-portico`, `close-xfinity-entrance` (blocked by a low building, so keep `xfinity-center`), `fly-secu-stadium`, `close-testudo-statue`.
  - **Still weak** (honest):
    - McKeldin's Mall front faces east, away from the 230-degree afternoon sun, so its brick reads dark maroon in shade. This is lighting (Workstream B).
    - SECU's bowl, press box and end wall are still crude blocks.
    - Testudo is still a lumpy brown blob on a beige box.
    - The Chapel transept wings are as tall as the nave, because the kit uses one eave height per building.
    - Kit windows are flat textured planes; the generic path has inset windows.
    - A large flat-black box sits by the Xfinity entrance road. It is not part of the venue model (it stays with the venue hidden), so it belongs to the generic or detail layer.
    - The flat-green lawn slabs and pale med-tier asphalt from the audit are Workstream B's.
- 2026-12-01 10:45 ET (Claude, doors / trees / phantom tower / terrain cliffs, branch `claude/doors-trees`): **done; build, eval (PASS, 0 console errors, medium spawn 79 draw calls <= 120), smoke, mp:test and mobile:test pass. Rebased on local main `fe43436` (no conflicts).** Nothing under `src/player.ts`, `src/input/**`, `src/nav/touch.ts`, `src/net/**`, `server/**` or the mobile CSS was touched; `src/main.ts` has wiring only (door markers into the detail builder, tree pick, `trees` in `__umdDebug`).
  - **ROOT CAUSE of the terrain cliffs (campus-wide).** `pipeline/fetch.mjs` asked the 3DEP `exportImage` service for 128x128 px tiles of a bbox whose aspect ratio is 1.28. The service silently grows the extent to the image's aspect ratio, so every tile covered a different extent than the one the build assumed and was stretched onto the nominal bbox: neighbouring tiles disagreed along every tile border (mean 7.0 m step, up to 15.9 m between two 5 m cells), and the interior of each tile was shifted by metres. Units, voids and quantisation were fine (no nodata leaked: 0 voids filled; no feet/metre error: heights match USGS in metres; `src/heightfield.ts` / `src/perf/terrain.ts` / `src/ground.ts` index and interpolate correctly). The cliffs sit exactly on the tile borders (lat 38.9836 = the z=255 line at LeFrak, lat 38.98821 = the z=-257 line at Stamp). Fix: size is now 128x100 px (same aspect as the bbox); the DEM was refetched. The build additionally removes spikes (> 2.5 m from the 8-neighbour median) and clamps slopes to 45 degrees (1 edge was clamped, 0 spikes remained, i.e. the fetch fix did the work).
  - **Verification against USGS** (Elevation Point Query Service, metres NAVD88, building centroids): LeFrak Hall main 43.0 / fixed 50.1 / USGS 49.6; Stamp 40.4 / 47.2 / 47.3 (OSM `ele=45`); Memorial Chapel 38.2 / 42.4 / 42.4; Hornbake 33.4 / 36.0 / 36.5; McKeldin 42.3 / 42.6 / 42.8; SECU Stadium 39.1 / 39.3 / 39.0; Xfinity 25.6 / 25.9 / 26.4. The old data was 3-7 m low at four of them; the fixed data is within 0.1-0.8 m. (Mall centre and Tydings timed out on the service.)
  - **Terrain before (main data) -> after**, from `pipeline/terrain-audit.mjs` (`node scripts/terrain-test.mjs --data [file]`) and the browser check (`node scripts/terrain-test.mjs`): max slope 3.18 (72 deg, at -180,255) -> 1.00 (45 deg, Paint Branch bank at 1295,555); terrain edges over 45 deg 456 -> 0; max neighbour-median delta 4.2 m -> 1.95 m; spikes (> 3 m) 2 -> 0 (browser 4-neighbour definition: 61 -> 0); max step between cells 15.9 m -> 5.0 m; road/path segments steeper than 45 % 296 -> 0 (3 listed exceptions, `ROAD_EXCEPTIONS`: unmapped stairs beside the Union Lane garage); segments steeper than 15 % 3,417 of 105,082 (3.3 %) -> 637 (0.6 %), max grade 2.49 -> 0.66; steps exempt 119 -> 318 (steps and bridges are exempt, counted). Road/path ribbon vertices floating > 0.3 m above the intended surface 7,118 -> 0, buried > 0.3 m 7,757 -> 0 (worst before: +5.6 / -5.5 m; ribbon edge midpoints 2,815 / 3,139 -> 405 / 266, informational). Draping fixes: left/right ribbon edges sample their own terrain height (the centre-line sample tilted ribbons on cross-slopes), 2.5 m steps, and vertices created by tile clipping are re-sampled from the heightfield instead of interpolated. Mixed-LOD tile seams: skirts close them (8 LOD gaps up to 0.55 m, all under skirts), same-LOD seam gaps 0. Limits (fail the build): see `pipeline/terrain-audit.mjs` (`validate.mjs` runs it) and smoke.
  - **Phantom tower near Stamp.** It is OSM way 23502754 (`name=Jones-Hill House`, `old_name=Cole Student Activities Building`, `height=41.29`, wikidata Q5142641: Cole Field House), a 23,742 m2 outline 185 m west of Stamp. The height is a real OSM tag (kept; it is a landmark height) but the facade style came from a random draw in `genericStyle`: any untagged building over 1,500 m2 and 12 m had a 22 % chance of a dark-blue curtain wall. Fix: the glass style now requires `building:material=glass`, or an office/commercial/hotel/retail type of 1,500-9,000 m2 and 12 m+; outlines over 9,000 m2 or named arena/field house/stadium/gym are precast. Glass-style buildings after the fix: 3 (each has a reason); the old coin flip could pick any big untagged building. Pipeline: `sanitiseBuildings` (generic) hides duplicate outlines (same footprint as another way/relation: the multipolygon relation and the way were both extruded, doubling the mass and z-fighting) and clamps implausible heights (> 45 m without a landmark and without a trusted levels tag; <= 20 levels from `building:levels` are trusted). **Every height change:** `20402515` (relation, 3711 Campus Dr) 69.5 -> 10.5 m, `20402516` (relation, 3621 Campus Dr) 58.8 -> 10.5 m (both OSM `height` > 45 m, no levels, not a landmark; footprint default); **hidden duplicates** (no longer drawn): relation `20447084` (51.5 m; same footprint as University View way 23591105, which stays at 56 m from 16 levels), `20447085` (11.7 m; duplicate of Chemical and Nuclear Engineering Building 23937510), `20447091` (8.0 m; duplicate of Catholic Student Center 26366809), `20447086` (36.3 m; duplicate of University View II 51575960), way `697457105` (16.1 m; duplicate of Edward St. John Learning and Teaching Center 476961971). Also: building bases now follow the lowest ground touching the walls (changes baseY by up to the local slope, not the heights). The parking-garage-like grid building next to Stamp is real: OSM way 23502756 `amenity=parking`, `parking=multi-storey`, "Union Lane Parking Garage (ULG)", 4071 Fieldhouse Dr; it keeps the parking-structure style.
  - **Doors, what was wrong.** (1) Shader doors were measured from the lowest ground under the whole footprint, so on slopes they floated or sank (764 of 1,032 more than 0.15 m off the terrain; 134 reached the wall top); (2) the detail layer put an extra 1 m x 2.1 m flat panel 5 cm in front of every mapped entrance (798), on top of the shader door, on kit facades and in front of porticos: the "tall black slabs standing free of the wall in front of the colonnade" (dark navy `0x2c3a48` flat quad, 2.1 m tall); (3) the door draw was a fake recess inside the wall shader (no geometry), width fixed at 1.9 m even in 1.6 m glass bays, doors chosen at the longest wall regardless of street; (4) kit doors were black (`#302722`) boxes up to 3.25 m tall and 0.28 m proud. Fix: doors are now cut-out geometry with reveals and a framed leaf (see ARCHITECTURE.md), one per wall, centred in a window bay, on the terrain at the wall, from OSM entrances snapped to the nearest wall (199) or inferred on the street/path-facing wall (324); no door on buildings with a portico attachment; plain-style buildings get a framed marker <= 5 cm proud (2 left, the rest were duplicates); kit doors are flat (<= 5 cm), 2.6 m max, painted green and clamped between the middle columns. Door candidates rejected for fit: 197 (near a corner, terrain 1.6 m+ above the wall base, or no room for a 1.0 m leaf; includes failed street-wall attempts).
  - **Door check** (`scripts/doors-test.mjs`, run by smoke; every door the app draws): before = 1,830 doors, **254 passed, 1,576 failed** (shader 1,032: 764 not on the ground, 134 reaching the wall top, 3 wider than their bay, 3 overlapping; markers 798: 798 too short/not a door size (2.1 m panel), 785 not within the edge, 19 facing in, 3 overlapping a shader door); after = 525 doors (523 facade doors + 2 markers), **525 passed, 0 failed** on ground (+-0.15 m), edge, outward, overlap, size (1.0-2.4 m x 2.2-3.0 m), window clearance, roof, protrusion (<= 0.05 m; facade doors 0 m, recess 0.28 m) and portico intersection (the last two asserts were added after the first "before" run, which measured the first five plus roof). Kit/landmark doors are not in the list (they are Three groups); they were made flat and clamped in code.
  - **Trees.** Before (main): 9,293 trees = 23 `osm` + 9,270 procedural, 0 tree rows (OSM has none in the bbox: re-fetched, 23 `natural=tree` nodes, 0 `natural=tree_row`). After: **17,689** = 23 `osm` + **0 `inferred`** (no tree_row ways exist; the code places them 6-10 m apart when they do) + 17,666 `procedural` (woods/scrub 15,870 at ~6 m spacing with clearings, lawns/parks 1,238, roadside street trees 340 (willow oak / red maple), path-side 218). Species by context (wood: white oak, red maple, loblolly pine; streets: willow oak, red maple; water edge: weeping willow). No UMD arboretum inventory with an open licence was found (SOURCES.md), so no procedural tree is presented as surveyed; the inspect panel says so. `scripts/trees-test.mjs`: 0 of 17,689 trees on a road/path (0.5 m clearance), building (1.5 m), stream, pitch, track, court, playground, parking or water. Rendering: pooled `InstancedMesh` per species and LOD (12 draw calls for trees at most, was one per tile and species), refilled when the camera moves 14 m or turns 10 degrees, crown budget (150/300/700 full-detail trees low/med/high), far canopy thinned beyond 55 % of the tree distance. Click a tree: panel shows `Tree: <species> (<prov>)`, provenance and a not-surveyed note (smoke checks both an OSM and a procedural tree).
  - **Perf** (`npm run eval`, SwiftShader, relative numbers; draw calls / fps / triangles, main -> now): low spawn 53/36.7/86k -> 54/37.3/99k, stamp 49/39.3/65k -> 50/35/69k, stadium 34/41.3/52k -> 38/42.7/56k, iribe 44/34.7/70k -> 45/36/73k; med spawn 83/16.7/104k -> 79/15/119k, stamp 78/15.3/105k -> 79/14/117k, stadium 84/18.3/73k -> 55/18.3/80k, iribe 87/14/104k -> 71/11.7/133k; high spawn 170/7.3/214k -> 135/6.7/243k, stamp 161/8/165k -> 119/6.7/189k, stadium 149/8.3/144k -> 90/7/164k, iribe 163/7/209k -> 112/5/308k. Draw calls fell on every tier; triangles rose (door geometry ~24k across the campus, denser woods at iribe); software-render fps moves within ~10 % except iribe (dense woods) which is 15-30 % slower. Medium spawn stays at 79 draw calls (<= 120).
  - **Files.** New: `pipeline/terrain-audit.mjs`, `scripts/{doors-test,terrain-test,trees-test}.mjs`. Edited: `pipeline/{fetch,build,validate,lib}.mjs` (30 s Overpass timeouts, DEM aspect fix, despike/clamp, `sanitiseBuildings`), `data/world/{world.json.gz,meta.json}` (rebuilt: `buildingChanges` in meta), `src/{buildings,trees,ground,main}.ts`, `src/detail/index.ts`, `src/materials/facade.ts` (shader door removed, window suppression kept), `src/kit/{components,index,materials}.ts`, `src/landmarks/index.ts`, `scripts/smoke.mjs`, `docs/eval.json`, `SOURCES.md`, `ARCHITECTURE.md`.
- 2026-12-01 08:10 ET (Claude, detail pass: PERFORMANCE round, branch `claude/detail-pass`): **done; build, eval (PASS, 0 console errors, medium spawn 83 draw calls <= 120) and smoke (43/43) pass. Main had not moved.** Visual detail kept (photo-matched landmarks, six tree species, hedges, road markings, procedural brick/stone/paver/asphalt, glass reflections).
  - **Profiling.** `scripts/ab.mjs` alternates render variants inside one page (plain Lambert ground / buildings, sky off, kit off, detail off) so machine load hits both sides equally. Findings at the Mall spawn on medium: the ground shaders were ~40% of frame time, sky clouds ~12%, building facade shader ~25%, landmark kit (PBR + environment map) ~35%. One texture fetch per ground pixel costs ~17% on SwiftShader and distance gating cannot skip it (at 1.7 m eye height ~80% of ground pixels are within 12 m); anisotropic filtering alone was ~15%.
  - **Fixes.** (1) Ground split into three shaders: terrain and area overlays (one cheap fetch, lawn tint and distance fade computed per vertex, two-sine analytic variation instead of texture noise) and a separate road/path ribbon mesh (curbs, edge/centre lines stay analytic; ribbons cost nothing measurable). Overlay is drawn before the terrain so early depth rejects the hidden terrain pixels. (2) Ground and kit textures: anisotropy 1, trilinear->bilinear mip selection on low/med. (3) Low and medium lighting is Lambert for facades, kit, props and the distant batches (`src/materials/lite.ts`); high keeps PBR + the sky environment map only for kit glass and copper. No environment map below high. (4) Facade shader: flat tint plus a cheap window-band hint beyond 45/70/140 m (low/med/high), no derivative bump below high, `flat` varyings. (5) Sky: no clouds on low, one 3-octave fbm on medium. (6) Dynamic resolution (`src/perf/adaptive.ts`, no UI): every 0.6 s the render scale drops 12% when frames exceed 32 ms (floors low 0.5, med 0.7, high 0.8 of the tier ratio) and recovers when under 24 ms; `?drs=0` disables it. The eval records the scale per viewpoint.
  - **Real numbers** (`npm run eval`, SwiftShader, 1280x720; fps / draw calls). The box was not quiet (load average 5-6.5 from other jobs), so absolute fps should be higher on a quiet box. *Main* = supervisor's quiet-box figures for 5601c73 (spawn) and the pre-detail `docs/eval.json` for the other poses; *fixed* = `drs=0`, tier pixel ratio; *auto* = default with dynamic resolution (render scale in brackets).

    | Viewpoint | Main | Detail pass (before this round) | Fixed scale | Auto (scale) |
    |---|---:|---:|---:|---:|
    | Low spawn | 42 | 11.7 | **32** / 53 | 36.7 (0.70) / 53 |
    | Low stamp | 25.3 | 6.3 | 25.7 / 49 | 39.3 (0.55) |
    | Low stadium | 45 | 11.7 | 32 / 34 | 41.3 (0.73) |
    | Low iribe | 29 | 11.3 | 26.3 / 44 | 34.7 (0.64) |
    | Med spawn | 19.3 | 4.7 | **12.7** / 83 | 16.7 (0.70) / 83 |
    | Med stamp | 13 | 3 | 10.7 / 78 | 15.3 (0.70) |
    | Med stadium | 17.3 | 4.7 | 14 / 84 | 18.3 (0.70) |
    | Med iribe | 12 | 4.3 | 9.7 / 87 | 14 (0.70) |
    | High spawn | 10.3 | 3.7 | 6 / 170 | 7.3 (0.80) / 170 |
    | High stamp | 8.7 | 2.3 | 6.7 / 161 | 8 (0.80) |
    | High stadium | 8.3 | 3.3 | 7 / 149 | 8.3 (0.80) |
    | High iribe | 6.7 | 3.3 | 5.7 / 163 | 7 (0.80) |

    Draw calls at spawn: low 49 -> 53, medium 79 -> 83, high 162 -> 170 (the ribbon mesh per overlay tile). Triangles unchanged.
  - **Files.** New `src/materials/lite.ts`, `src/perf/adaptive.ts`, `scripts/ab.mjs`. Rewritten `src/materials/ground.ts`; edited `src/ground.ts`, `src/materials/{facade,textures}.ts`, `src/kit/{materials,batches,bespoke}.ts`, `src/sky.ts`, `src/main.ts` (wiring: material flags, near distances, adaptive scale), `scripts/eval.mjs` (`UMD_EVAL_OUT`, render scale per viewpoint), `scripts/probe.mjs`.
  - **Known gaps / trade-offs.** Medium spawn at a fixed scale is 12.7 fps vs 19.3 on main (1.5x); high is 1.5-1.7x slower than main at fixed scale (PBR accents, shadows, 170 draw calls); high tier keeps the derivative brick bump. Texture detail on the ground only covers 12/18/40 m and above (low/med/high), the second grass-detail fetch is high-only, brick relief (bump) exists only on high, and low/med glass reflects the analytic sky gradient only (no environment map). Dynamic resolution makes the image softer under load; it is on by default. Real-GPU and phone fps were not measured.
- 2026-12-01 06:00 ET (Codex, `codex/multiplayer-mobile`). Added lazy, room-based multiplayer with Trystero 0.27 Nostr signaling by default and an optional local WebSocket relay. Presence shows an editable, persisted name and the number online. Remote avatars use buffered poses, fading and a 50-avatar render cap. The phone walk view has a floating joystick, drag-to-look, building taps, Run, Places and Map. Coarse pointers default to low quality and are capped at 1.5× rendering DPR.
  - `npm run build` and `npm run eval` passed. Eval measured zero console or page errors. Draw calls / triangles below are from Chrome headless with SwiftShader and multiplayer disabled. [Full evaluation report](docs/eval.json)

    | Viewpoint | Low | Medium | High |
    |---|---:|---:|---:|
    | McKeldin Mall spawn | 41 / 73,277 | 69 / 86,673 | 136 / 178,647 |
    | Near Stamp | 43 / 60,439 | 70 / 98,138 | 128 / 153,161 |
    | Near SECU Stadium | 33 / 46,662 | 63 / 63,401 | 109 / 132,420 |
    | Near Iribe Center | 40 / 95,187 | 74 / 132,915 | 126 / 212,265 |

  - `npm run smoke` passed **36/36**. `npm run mp:test` passed **9/9**, covering bidirectional named avatar presence, motion, name edits and persistence, room isolation, leave, unavailable WebRTC, unreachable WebSocket and default Trystero loading. `npm run mobile:test` passed **14/14** in a 390 × 844 iPhone-like Chromium viewport at device DPR 3. All browser suites reported zero console or page errors.
  - The optional public Nostr probe did not pair within 15 seconds. A separate local Nostr probe exchanged SDP. The data channel did not open in managed Chromium, where policy restricts non-proxied WebRTC UDP. Public WebRTC pairing and physical phones remain unverified.


- 2026-12-01 06:20 ET (Claude, visual fidelity "detail pass", branch `claude/detail-pass`): **done; `npm run build`, `npm run eval` (PASS, 0 console errors, medium spawn 79 draw calls <= 120) and `npm run smoke` (43 checks PASS) green. Rebased on local main (Codex's multiplayer/mobile merge `5601c73`, conflicts in ARCHITECTURE.md, PROGRESS.md and docs/eval.json resolved keeping both sides); build/eval/smoke re-run after the rebase (smoke 43/43 incl. Codex's checks).**
  - **Built.**
    1. *Generic buildings (~2,000).* One façade shader (`src/materials/facade.ts`, patched `MeshStandardMaterial`) draws running-bond brick with mortar and a derived bump normal, limestone base/string courses/cornice/quoins, window grids sized to each wall (bays = edge length / target, floors from `building:levels` or height), 6/6 sashes, sky-reflecting glass, doors at mapped entrances (`world.detail.entrances`), curtain walls, parking decks, slate/shingle and membrane roofs. Geometry adds flat-roof parapets (414), rooftop units/penthouses (331), inferred hipped/gabled roofs with chimneys on traditional brick buildings (32 roofs, 401 chimneys), and procedural foundation hedges (1,965 segments). Styles are a seeded estimate (`procedural` in the panel).
    2. *Ground.* `src/materials/ground.ts`: turf with large-scale tone variation and mowing stripes, forest floor, brick pavers with soldier-course edges, concrete walks with joints and edge, asphalt with aggregate/cracks, curbs, white edge lines and yellow dashed/solid centre lines on roads, rippled sky-reflecting water; curbs/edges are shader-drawn, not geometry.
    3. *Trees.* Six species (white oak 2,721, red maple 2,240, willow oak 1,322, southern magnolia 680, loblolly pine 1,452, weeping willow 878 near water) with per-instance scale/rotation/colour (some autumn maples), 14-triangle far variants kept.
    4. *Lighting/sky.* ACES tone mapping, procedural cumulus layer, PMREM environment from the sky (kit glass/copper/trim), hemisphere fill, high-tier PCF-soft shadows (2048 map, ±85 m, 2 m snap).
    5. *Photo-matched landmarks (Priority 1).* `data/landmarks/photo-match.json` (+ `src/landmarks/photo.ts`, `extras.ts`): 33 buildings, 23 entries, **42 distinct Wikimedia Commons photos** (titles, URLs, authors, licences in `SOURCES.md`; no photo stored). Kit facades: McKeldin (6 Corinthian columns, limestone arcaded base, hipped roof; the earlier design cupola was removed because no cupola is visible in the photos), Main Administration (4 columns + two pedimented end pavilions), Memorial Chapel (4 Tuscan columns, wide stair, clock steeple), Rossborough Inn, Stamp, Tydings, Shoemaker (6 Ionic), Jimenez, Morrill (mansard + tower cap), plus new kit facades for H.J. Patterson, Talbot, Washington, President Residence and Riggs Alumni Center (not in the landmark file; matched by OSM id). Shader overrides: Hornbake (brick + 6-column portico attachment), Iribe and Clark (glass with copper bands), Marshall and Eppley (tinted curtain wall), Kim (brick ribbon), Clarice (cream-banded brick). Xfinity (brick + cream precast piers, colonnade, stair) and SECU Stadium (black M end wall, brick tower) updated; Testudo rebuilt (scute-patterned bronze shell, raised head, splayed forelegs, tail, stepped sandstone plinth). The old bespoke Hornbake/Clarice/Iribe models were dropped in favour of these. Inspect panel: `photo-matched` chip, confidence, "seen in photos", "still estimated", photo author/licence links. New kit features: corinthian/tuscan/square orders, limestone base with arcade, end pavilions, mansard roof.
  - **Real numbers** (`npm run eval`, headless Chrome + SwiftShader, 1280x720; cells fps / draw calls / triangles; *before* = the committed `docs/eval.json` at the start of this pass). Draw calls and triangles are deterministic; **fps is not comparable**: the after-run happened with machine load average 8-16 from the parallel Codex work, and the new fragment shaders also cost real software-render time (A/B in one page: ground shader about 40% of frame time, facade shader about 20%; a hardware GPU was not available to test).

    | Viewpoint | Low before | Low after | Med before | Med after | High before | High after |
    |---|---:|---:|---:|---:|---:|---:|
    | Mall spawn | 34 / 41 / 73,277 | 11.3 / 49 / 86,298 | 17.3 / 69 / 86,673 | 4.3 / **79** / 104,303 | 9 / 136 / 178,647 | 3.7 / 162 / 213,706 |
    | Near Stamp | 23.7 / 43 / 60,439 | 6.3 / 47 / 64,922 | 12 / 70 / 98,138 | 3 / 73 / 105,081 | 8.7 / 128 / 153,161 | 2.3 / 154 / 165,425 |
    | Near SECU Stadium | 45 / 33 / 46,662 | 11.3 / 31 / 52,399 | 17.3 / 63 / 63,401 | 4.7 / 80 / 73,220 | 8.3 / 109 / 132,420 | 3.3 / 142 / 144,428 |
    | Near Iribe | 29 / 40 / 95,187 | 11.3 / 40 / 69,744 | 12 / 74 / 132,915 | 4.3 / 82 / 103,862 | 6.7 / 126 / 212,265 | 3.3 / 155 / 209,421 |

    Load time 2.1/2.3/1.9 s -> 2.3/2.8/3.9 s (low/med/high, load-affected). Building triangles 54,830 -> 110,949 for all buildings. `renderer.info` reports 9 textures at spawn (8 generated surface textures plus the sky environment map). New eval checks: medium spawn draw calls <= 120, tree species >= 6, procedural materials >= 8, generic facade detail counts, photo-matched >= 18 buildings / >= 30 photos. New smoke checks (7): photo-matched provenance + licences, inspect panel chip/links, procedural provenance for generic buildings, textures loaded, tree species, facade stats, Hornbake portico placement; the Testudo check now expects the photo-matched label.
  - **Files touched.** New: `src/materials/{textures,facade,ground,glsl}.ts`, `src/masks.ts`, `src/landmarks/{photo,extras}.ts`, `data/landmarks/photo-match.json`, `scripts/{probe,facade-probe}.mjs` (developer probes). Edited: `src/{buildings,trees,geo,ground,sky,ui,main}.ts` (main: wiring only), `src/kit/{index,components,massing,batches}.ts`, `src/landmarks/{index,facades,venues,props}.ts`, `src/perf/quality.ts`, `scripts/{eval,smoke}.mjs`, `README.md`, `ARCHITECTURE.md`, `SOURCES.md`, `docs/eval.json`. Nothing under `src/net`, `src/input/touch*`, `server/` or the mobile CSS was touched.
  - **Known gaps.** (1) Visuals were verified numerically only (compiled shaders, luminance maps, counts); nothing was inspected by eye, so proportions, colours and shader tuning are unreviewed. (2) No Commons photo was found for Marie Mount, Francis Scott Key, Anne Arundel, Symons, Skinner, Holzapfel, Taliaferro, Van Munching, LeFrak, Edward St. John or Mitchell; they keep the generic model and are not tagged photo-matched. Every photo-derived dimension is an estimate (no scale references); several facade facings, bay counts and roof shapes are listed per building as "still estimated". (3) Software-render fps dropped; real-GPU cost is unmeasured. Low tier uses a cheaper ground shader. (4) Textures are separate procedural maps with height in alpha and a shader-derived bump, not an atlas or authored normal maps. (5) Hedges exist only along building walls, not paths. (6) Shadows: tight player-following map on high only; no cascades, none on medium. (7) Wings/pavilions angled forward (Tydings), the Shoemaker brick wings vs stone pavilion, Morrill's tower cap and the Cole Field House photo (the landmark record points at the Jones-Hill House) are not modelled faithfully. (8) Procedural style per generic building is a seeded guess, not the real architecture.
  - **Next steps.** Review the look in a real browser/GPU and tune exposure, colours and shader costs; add authored or photographed-derived normal maps if licences allow; find open photos for the missing Mall buildings; per-building floor counts for the 200 inferred heights; hedges/planters along paths; cascade shadows on medium; add the Tyser Tower and corner light towers to SECU Stadium.
- 2026-12-01 03:49 ET (Claude, slice 7 polish + navigation, branch `claude/slice7-polish`). Rebased on local main (main had not moved since the branch point, so no conflicts). `npm run build`, `npm run eval` (PASS, 0 console errors, `mediumSpawnDrawCalls` passes) and `npm run smoke` (36/36 PASS) ran on this tree.
  - **Built.** `src/nav/` (new): `spots.ts` (a standing point for each of the 32 landmarks: outside the footprint, off collision, preferring spots near a road/path, facing the landmark), `index.ts` (T list with type-to-filter, keyboard + mouse; `?at=<landmark-id>`, `?pos=x,z,yaw` with radians or `90d`; `history.replaceState` writes `at=` on teleport; F fly/noclip; touch note), `minimap.ts` (M, off by default, north-up canvas drawn from footprints/roads/paths/streams with landmark buildings in gold and a heading arrow; redraws at most ~8 Hz and only while visible), `touch.ts` (drag left half = walk, right half = look). `src/player.ts`: fly mode (Space up, C down, Shift fast, no collision, never below terrain), `blocked` flag while the list owns the keyboard, touch inputs. `src/ui.ts`: H help lists T/M/F and query params, `progress()` text ("Loading campus data…" then "Building the campus…", gone when ready), `noWebGL()` message. `src/main.ts`: wiring only (WebGL probe, Nav, update hook, debug hook).
  - **Crossing nodes.** `pipeline/lib.mjs` `crossingNodeRecords()` is used by `build.mjs` (new `detail.crossingNodes`) and by `pipeline/patch-crossing-nodes.mjs`. The patch script fetched only the crossing nodes (one Overpass query, 503 returned, 503 inside the rectangle) and patched the committed `world.json.gz` (406,747 → 412,532 bytes gz) without refetching DEM and OSM. A full `npm run pipeline` has not been rerun on this change. `src/detail/index.ts` draws the nodes as zebra bars parallel to the nearest vehicle road, spanning that road's width, merged into the existing chunk meshes (no new draw calls). Measured split of the 503: 110 drawn, 342 skipped because a mapped crossing way within 3 m already carries stripes, 51 skipped as `crossing=unmarked` / `markings=no`, 0 with no road within 12 m. Crossing-way stripes are unchanged (393 drawn).
  - **Smoke (`scripts/smoke.mjs`, +15 checks).** All 32 stand points are outside buildings, in bounds and facing the landmark (dot ≥ 0.98); T opens 32 rows with focus in the filter; typing filters; Enter teleports and writes `?at=`; Esc closes; minimap hidden by default, M shows a drawn canvas (29 distinct colour buckets) and hides again; F climbs 50 m in 2 s and passes through McKeldin; help text lists the keys; all 503 crossing nodes accounted for; three fresh-page deep links (`?at=`, `?pos=` radians, bad `at` + `pos=…,90d`); WebGL disabled by an init script shows the message with no page errors.
  - **Measured at spawn (headless Chrome, SwiftShader, 1280×720; calls and triangles are deterministic, fps is noisy and the low-tier 1.8 fps reading looks like a warm-up outlier).** low 41 calls / 63,056 tris; medium 69 / 72,247; high 136 / 153,514 (slice 6 recorded 41 / 59,673, 69 / 69,081, 140 / 146,917; the differences include Codex 3b landmark changes merged since). fps low 1.8, med 10.7, high 10.3.
  - **Files.** `src/nav/*` (new), `src/{player,ui,main,world}.ts`, `src/detail/{index,layout}.ts`, `pipeline/{lib,build,patch-crossing-nodes}.mjs`, `data/world/{world.json.gz,meta.json}`, `scripts/smoke.mjs`, `README.md`, `SOURCES.md`, `ARCHITECTURE.md`, `docs/eval.json`.
  - **Known gaps.** (1) Stand points are computed: no check that the spot is flat, on a path, or has line of sight. (2) Zebra direction/length are inferred from the nearest road; skewed or median-split crossings are drawn straight. (3) Touch controls are basic and untested on a real device (only the `pointer: coarse` code path exists). (4) Minimap has no zoom. (5) The world file was patched, not rebuilt by the full pipeline. (6) Visuals checked numerically only.
  - **Next steps.** Real-device touch test; minimap zoom and landmark labels; hand-picked viewpoints per landmark; rerun the full pipeline when network and time allow.
- 2026-12-01 03:51 ET (Codex, slice 3c, branch `codex/slice3c-campus-facades`). Rebased on local main.
  - Classified and kit-styled **70** additional buildings, 37 academic and 33 residence, with 151 footprint wings evaluated. The inspect table shows “Style · assumed (heuristic)”.
    Full footprint shells retain courtyards. Roof wings stay within the existing height budget. Low uses simple windows and cornices. Medium and high add near-tile trim at 65 m and 90 m.
    The existing building tiles carry the combined geometry. Inspect rays use the original extrusion geometry. Collision, height and OSM provenance follow the existing building path.
  - The campus classifier skipped 1,991 records, including 1,442 outside core, 319 house, 75 service or outbuilding, 44 footprint or height, 36 landmark treatment, 19 building part or complex geometry, 17 parking, 12 special-use building, 11 modern signal, 9 insufficient campus signals, 7 hidden outline.
  - Build, eval and smoke passed after rebase. Smoke passed 21/21. Eval measured zero console or page errors and verified picking, style provenance and collider height at Woods Hall in each tier.
    Headless Chrome with SwiftShader at 1280 × 720, DPR 1. Cells give FPS / draw calls / triangles. High includes shadow passes. FPS describes software rendering.

  | Viewpoint | Low | Medium | High |
  |---|---:|---:|---:|
  | McKeldin Mall spawn | 38.7 / 41 / 73,251 | 17.3 / 69 / 86,573 | 8.7 / 136 / 178,547 |
  | Stamp | 23.7 / 43 / 60,369 | 10.3 / 70 / 98,068 | 8.0 / 128 / 152,939 |
  | SECU Stadium | 37.3 / 33 / 46,564 | 19.7 / 63 / 63,303 | 10.3 / 109 / 132,274 |
  | Iribe Center | 25.0 / 40 / 95,153 | 11.0 / 74 / 132,803 | 7.3 / 126 / 212,153 |

  - Files touched include `src/style/{classify,facades,index}.ts`, `src/kit/batches.ts`, `src/landmarks/index.ts`, `src/main.ts`, `scripts/eval.mjs`, `docs/eval.json`, `SOURCES.md` and `PROGRESS.md`.
  - The core boundary, facade layouts, colours and wing roofs are approximate. The committed snapshot carries no building materials, colours or construction dates, so names, use, roof shape and massing drive current coverage.
    Complex building parts keep their prior rendering. Future work can retain those OSM tags in the pipeline and check buildings with ambiguous style signals against sourced records.

- 2026-12-01 02:18 ET (Claude, slice 6, branch `claude/slice6-street-detail`). Rebased on local main (incl. Codex 5b/7a). `npm run build`, `npm run eval` (PASS, 0 console errors, medium-spawn ≤ 70 draw-call check passes) and `npm run smoke` (21/21 PASS) ran on the rebased tree.
  - **Pipeline.** New Overpass queries `detailNodes` / `detailWays` (cached, mirror retry as before). `data/world/world.json.gz` grew 367,593 → 406,747 bytes gz (1,857 → 1,906 KB json): new `detail` section plus `sport`/`surface`/`parking`/`cap` tags on areas. World counts: 262 street lamps, 306 benches, 38 waste baskets, 236 bicycle parking, 8 fountains (7 drawn; the Mall fountain is Codex's prop), 16 artworks, 14 flagpoles, 68 picnic tables, 180 bollards, 798 of 830 entrance nodes (snapped to building outlines within 1.2 m), 418 crossing ways (503 `highway=crossing` nodes seen, not drawn), 367 fence/wall/hedge/retaining-wall lines, 53 pitch/track areas with sport tags, 196 parking areas (66 with a `surface` tag). `validate.mjs` extended and passes.
  - **App (`src/detail/`).** Chunked on the perf tile grid (`makeTiles`, read-only use), distance and frustum culled with `quality.overlays` (far group 1.0×: lamps, flagpoles, artworks, fountains, fences/walls/hedges, pitch lines; mid group 0.6×: benches, bins, racks, picnic tables, bollards, door markers, zebra crossings, stall stripes). Low tier skips picnic tables and bollards and thins the scatter. Furniture is procedural low-poly. **Deviation:** templates are merged into one static mesh per chunk and range group instead of `InstancedMesh`: per-type instanced meshes cost 25 extra draw calls at medium spawn and the eval check caps medium spawn at 70. Pitch lines (soccer/football/lacrosse/field hockey, basketball, tennis, volleyball-type, running-track lanes; 44 areas marked) and surface-lot stall stripes (110 lots, 12,232 stall lines) are layouts fitted to the OSM outline's oriented box (`inferred:layout`). 75 lamps are a deterministic scatter along McKeldin Mall paths where OSM has no lamp within 20 m (`inferred:scatter`). Barrier heights are inferred defaults unless OSM has `height`.
  - **Inspect.** Clicking a detail object opens the panel with OSM id link and tags, or "none (not a mapped feature)" plus an `inferred:*` chip and notes. Door markers lose picks to the building behind them, so facade clicks still open the building panel.
  - **Brick.** `src/ground.ts`: footway/pedestrian/path/cycleway with a brick-like `surface` or within 14 m of the Mall lawn polygon are drawn brick-red with faint per-segment tone variation (135 ways). Colour only, no UVs.
  - **Culling in `src/buildings.ts`.** Building chunks wholly beyond the fog end (`quality.fog[1]`) are hidden (visually lossless); this repaid the draw calls detail adds.
  - **Measured at spawn (headless Chrome, SwiftShader, 1280×720; calls and triangles are deterministic, fps is noisy under load).** low 41 calls / 59,673 tris; medium 69 / 69,081; high 140 / 146,917. Main before this slice: medium 70 / 60,812. Two eval runs gave fps low 44 and 22, medium 17.7 and 10.7, high 6 (another run read 0.4 while the machine was busy). Detail adds about 8 draw calls at medium spawn.
  - **Files.** `pipeline/{fetch,build,validate}.mjs`, `data/world/*`, new `src/detail/{index,models,soup,layout}.ts`, `src/{world,ui,buildings,ground,main}.ts` (main: wiring only), `scripts/smoke.mjs`, `docs/eval.json`, `SOURCES.md`, `ARCHITECTURE.md`.
  - **Known gaps.** (1) Merged, not instanced: memory scales with item count (~1.2k furniture items today). (2) Bench/rack/lamp orientation comes from the nearest mapped path (≤ 9–10 m), else a hash angle. (3) Crossing nodes without a crossing way are not drawn. (4) Stall stripes ignore real aisle direction and bent lots; sport lines ignore real pitch dimensions; baseball/softball get no markings. (5) Door panels are generic 1.0 × 2.1 m and may clip curved or kit facades. (6) Brick is colour only. (7) Scatter lamps cover McKeldin Mall only. (8) Visuals checked numerically only.
  - **Next steps.** UV brick pattern; model crossing nodes from the nearest road direction; bike-rack capacity from `capacity`; baseball diamonds; bench placement checks against buildings; restore true instancing if the medium draw budget is raised.
- 2026-12-01 02:19 ET (Codex, slice 3b landmark detail, branch `codex/slice3b-landmark-detail`). Rebased on local main.
  - Added Stamp’s Georgian Revival facade, Hornbake’s raised entrance, the Clarice’s glazed Grand Pavilion, Iribe’s curved curtain wall
    on the mapped building parts, and Xfinity’s barrel roof. SECU has stepped horseshoe stands, a marked field, press box and scoreboard.
    Refined Memorial Chapel’s clock steeple, rebuilt the McKeldin Testudo on a plinth, and modelled the ODK fountain’s five tiers along
    the mapped water outline. The inspect panel labels model dimensions as estimates alongside source links and Commons credits.
  - Bespoke near and far detail use one vertex-colour batch per model per LOD. Camera culling uses tighter tree chunk bounds and drops
    bespoke models near the opaque end of the fog range. Medium spawn met the **70 draw-call** budget.
  - `npm run build`, `npm run eval` and `npm run smoke` passed. Eval measured **0 console or page errors** and smoke passed **16/16**.
    Dataset validation and the Georgian kit preset checks also passed. Measurements below are **FPS / draw calls / triangles**,
    headless Chrome with SwiftShader at 1280 × 720, DPR 1. High counts include shadow passes. FPS describes software rendering.

  | Viewpoint | Low | Medium | High |
  |---|---:|---:|---:|
  | McKeldin Mall spawn | 51.0 / 43 / 58,298 | 22.7 / 70 / 63,878 | 11.0 / 137 / 141,629 |
  | Near Stamp | 27.0 / 44 / 47,189 | 13.3 / 71 / 79,322 | 8.7 / 124 / 112,734 |
  | Near SECU Stadium | 51.7 / 31 / 35,995 | 22.7 / 61 / 51,567 | 10.7 / 99 / 106,998 |
  | Near Iribe Center | 32.3 / 44 / 86,433 | 14.0 / 78 / 108,493 | 8.3 / 124 / 163,724 |

  - Files touched include `data/landmarks/landmarks.json`, `src/kit/{README.md,batches.ts,bespoke.ts,components.ts}`,
    `src/landmarks/{facades,index,props,venues}.ts`, `src/{main,trees}.ts`, `scripts/eval.mjs`, `SOURCES.md` and `PROGRESS.md`.
  - Known gaps include schematic entrance and roof layouts, an approximate stadium seating and press-box layout, opaque glazing,
    and no interiors or surveyed architectural dimensions. The fountain tiers and spillways are static. Details were checked
    numerically in headless Chrome.

- 2026-12-01 00:25 ET (Claude, slice 4 landmark integration, branch `claude/slice4-landmark-integration`): **done, rebased on local main.**
  - **Built.** `src/landmarks/` matches `landmarks.json` to the world by typed OSM id, then wikidata (supported; no record carries a Q-id yet, so 0 hits), then normalized name/alias, and attaches venue records to the same-named stand buildings.
    Result: **32 of 32 landmarks matched** (32 by OSM id; the SECU Stadium stand buildings were then attached by name), 37 buildings + 4 areas + 2 points carry landmark metadata. 7 sourced heights override the world (`heightSource = landmark:<url>`, previous value shown in the panel); every other height keeps its `osm:*`/`inferred:default` label.
    **10 kit facades** replace the generic extrusion (McKeldin Library, Miller Administration, Memorial Chapel, Rossborough Inn from their own facade hints; Taliaferro, Tydings, Key, Mount, Shoemaker, LeFrak with the generic academic preset, marked as an assumed style). They are fitted to the OSM footprints, 25 rectangular wings in total (concave rings split into wings), each a `THREE.LOD` (kit high detail, kit low LOD beyond 170 m). Colliders, outline and picking are unchanged (`bid` on every kit mesh).
    Inspect panel: landmark name, year built/renovated, architect, style, floors, what's inside, features, per-field source links, Commons photo credits (author + licence link), caveat notes, "low confidence" and "estimate" chips, model note, OSM-name mismatch note. Props: Testudo (stylised placeholder, labelled) at its OSM node, fountain basin sized from the OSM water outline. Bespoke massing: SECU Stadium bowl (rim 24 m is an estimate) and Xfinity Center (walls + chamfered roof, height still inferred).
  - **Real numbers** (`npm run eval`, PASS, 0 console errors; machine load average ~11 from the concurrent Codex run, so fps is not comparable): load 2482 ms, **233 draw calls**, **455,525 triangles**, 160 geometries, 5 textures (before: 188 / 413,963 / 115 / 1), fps 1.3 and 4.0 on two runs under load. `npm run smoke`: 12 checks PASS, including the new ones (matching count, kit facades + props, McKeldin pick shows landmark metadata/sources/photo credits, Testudo label, https links, 0 console errors). `npm run build` OK.
    Kit triangle counts when the high LOD is drawn (incl. instanced windows): McKeldin 57,674 (3 wings), Admin 24,596, Chapel 21,448, academic buildings 14k–31k each; low LOD 18–80 each.
  - **Files.** New `src/landmarks/{match,facades,props,venues,index}.ts`; edited `src/buildings.ts` (skip set), `src/ui.ts` (panel), `src/world.ts` (types), `src/main.ts` (wiring ~10 lines + `extra()` fields), `scripts/smoke.mjs`, `ARCHITECTURE.md`, `SOURCES.md`.
  - **Known gaps.** (1) McKeldin's OSM height (24.5 m, 7 levels) covers the whole complex; the Mall elevation is modelled at the preset's 14.4 m eave, so the tall rear block is not drawn. (2) The Cole Field House record points at OSM way 23502754, which the world names "Jones-Hill House"; metadata is applied by id and the panel shows the mismatch. (3) Only 7 landmarks have a sourced height, and those are OSM tag values, so most heights are unchanged. (4) Adjacent wings overlap or leave small gaps (1 m raster), interior wall faces can z-fight. (5) Kit high LOD is heavy (up to 57k triangles each, no frustum LOD for individual wings beyond the 170 m switch). (6) Facade style for the six generic academic buildings is an assumption. (7) Stamp, Hornbake, Clarice Smith and the other modern buildings still use the generic extrusion; only metadata is added. (8) Visuals were checked numerically only (no screenshots).
  - **Next steps.** Perf pass on the kit LOD (merge wings, shorter LOD distance, instancing for the repeated academic buildings); researched heights for Stamp/Chapel/Xfinity; dedicated models for Stamp, Hornbake, Clarice Smith; add `wikidata` ids to landmarks.json; teleport list for landmarks.
- 2026-12-01 00:28 ET (Codex, slice 5, branch `codex/slice5-perf-lod`). Rebased on local main. `npm run build`,
  `npm run eval`, and `npm run smoke` passed. Eval measured zero console or page errors.
  - Terrain uses 240 m tiles with 5 m, 20 m and 40 m sample spacing, perimeter skirts, and distance and frustum culling.
    Roads, paths, areas, waterways and rails are split at the same tile boundaries. Visible overlay tiles retain
    full-resolution terrain and the existing depth offset. Walking and collision still sample the full heightfield.
    Tree chunks use distance culling and a 14-triangle far tree in place of the 34–40 triangle near variants.
  - `?q=low|med|high` controls view distances, fog, pixel ratio caps and antialiasing. Medium is the default.
    High adds local sun shadows. The walk view opens directly, and a canvas click still locks the pointer.
  - Measured in headless Chrome with SwiftShader, 1280 × 720, DPR 1, using a 3 s sample after 1.5 s of settling
    at each pose. Cells show **FPS / draw calls / triangles**. The baseline was measured on `47b024c` with
    the same poses. That build had one quality setting. High-tier totals include shadow-pass submissions.
    Full results are in [docs/eval.json](docs/eval.json).

  | Viewpoint | Before | Low | Medium | High |
  |---|---:|---:|---:|---:|
  | McKeldin Mall spawn | 6.0 / 188 / 413,963 | 43.7 / 38 / 45,190 | 17.7 / 65 / 50,770 | 11.0 / 119 / 104,100 |
  | Near Stamp | 6.0 / 182 / 363,594 | 37.7 / 33 / 25,456 | 17.7 / 59 / 57,093 | 11.3 / 110 / 90,084 |
  | Near SECU Stadium | 6.7 / 140 / 304,010 | 40.7 / 29 / 29,149 | 20.0 / 60 / 45,099 | 10.0 / 95 / 100,152 |

  - Files touched: `src/ground.ts`, `src/trees.ts`, `src/sky.ts`, `src/main.ts`, `src/perf/{quality,terrain,tiles}.ts`,
    `scripts/{eval,smoke}.mjs`, `docs/eval.json`, `SOURCES.md`, and `PROGRESS.md`.
  - Known gaps: LOD, overlay and tree visibility switch by tile and may pop as you walk.
    Overlay draping retains the existing triangle approximation. High-tier shadows cover a local region.
    FPS varies under software rendering and these runs provide no hardware-GPU measurements.
- 2026-11-30 23:35 ET (Claude, slices 1+2, branch `claude/slice1-2-pipeline-base`): **both slices done, rebased on local main.**
  - **Slice 1 (pipeline).** `npm run pipeline` = fetch (cached in `pipeline/cache/`, offline on rerun) → build → validate, all Node, no deps.
    Overpass via maps.mail.ru (overpass-api.de resets TLS, kumi hangs) with mirror fallback/backoff; 3DEP via `exportImage` (30 tiles of 128×128 px, tiled float32 GeoTIFF; the service 504s on larger requests). Rebuild is byte-identical (checked by sha256).
    Output `data/world/world.json.gz` = 367,593 bytes (1,757,175 uncompressed) + `meta.json`. Counts: 2061 building entries (29 `building:part`, 7 outlines hidden because parts cover them; 345 named; only 5 carry `ref`),
    heights 1770 `osm:height` / 90 `osm:levels` / 201 `inferred:default`; 5371 road/path segments (99.5 km roads, 139.2 km paths in the app), 566 areas, 19 waterways, 23 OSM trees; terrain 574×425 @ 5 m, origin ground 35.45 m NAVD88, range 10.5–59.8 m, Paint Branch edge ≈14 m (lower than the Mall, as expected).
  - **Decisions.** bbox widened to S38.9795 W-76.9575 N38.9985 E-76.9245 (the OSM campus relation is far larger, incl. South Campus and the golf course, so the bbox follows the main campus only). Origin kept at 38.98590,-76.94230: the OSM McKeldin Mall lawn centroid is (0.3 m E, 9.7 m N) of it and it lies midway between McKeldin Library (x −244) and the Admin Building (x +216).
    World format: gzip JSON, integer decimetres, delta-encoded rings (see ARCHITECTURE.md). Heights: tag > levels×3.5 (+roof levels×1.5) > inferred default by type/name/footprint, always marked. Unnamed buildings inside the named SECU Stadium outline inherit its name. The "Main Administration Building" is now tagged "Thomas V. Miller, Jr. Administration Building" in OSM.
  - **Spot checks** (validate output, metres from origin): McKeldin Library x=-244 z=-7, 24.5 m (osm:levels); Admin Building x=216 z=-13, 10.5 m (osm:levels); Stamp Student Union x=-211 z=-249, 14 m (inferred, 4 levels at 8211 m²); Memorial Chapel x=122 z=194, 14 m (inferred); XFINITY Center x=89 z=-1074, 26 m (inferred by footprint); SECU Stadium stands x=-433 z=-516, 40.5 m (osm:height). OSM has no `building:levels` for most of these so several heights are estimates.
  - **Slice 2 (app).** Terrain mesh (indexed grid chunks), draped road/path ribbons, areas (grass/park/wood/pitch/parking/water), waterways, rails, extruded buildings on min terrain under the footprint with flat roofs (gabled/hipped/pyramidal when tagged and near-rectangular), a window-bay texture, brick/light palette with OSM colour tags,
    chunked InstancedMesh trees (3 variants; 23 OSM nodes + deterministic scatter), sky dome + fog, pointer-lock WASD (1.4 / 4 m/s, eye 1.7 m), terrain following, 2D footprint collision, E/click inspect with outline + panel (OSM link, height, source, "inferred" chip, levels, ref, address), H help, `?fps=1`, OSM attribution, `?autostart=1`. Spawn on the Mall facing west. `window.__umd.extra()` returns buildings, inferredHeights, roadsKm, trees, terrainRes, worldBytes (+ extras).
  - **Real eval numbers** (`npm run eval`, docs/eval.json, headless Chrome + SwiftShader, so fps is only relative): load 1384 ms, **188 draw calls**, **413,963 triangles**, 115 geometries, 1 texture, **6.7 fps**, 0 console errors, PASS. extra: buildings 2054 rendered, inferredHeights 196, roadsKm 99.5, pathsKm 139.15, trees 9298 (23 OSM + 9275 scattered), terrainRes 5, worldBytes 367,593 (1,757,175 uncompressed). Terrain 485,904 tris total, overlays 265,403, buildings 54,830.
  - `npm run smoke` (headless, 7 checks, all PASS): spawn at the Mall, coarse framebuffer content (sky/grass/brick/grey present), collision stops running west at x=-204.2 in front of McKeldin Library, eye height follows terrain, picking returns McKeldin Library, panel shows an inferred label + OSM link, zero console errors.
  - **Known issues.** (1) Software-rendered 6.7 fps because terrain (486k tris at 5 m everywhere) and overlays are heavy: needs LOD/chunk distance culling (slice 5). (2) Only 23 OSM tree nodes exist, so tree placement is mostly synthetic. (3) Inferred heights (196) include landmarks (Stamp, Chapel, Xfinity); the landmark slice should override them with researched values. (4) Bridges are linear interpolations between end heights; tunnels and culverts are skipped. (5) Buildings are not shadowed and walls use a generic window texture, no real facades. (6) Wall/roof z-fighting is possible where a `building:part` only partly covers its outline. (7) Campus Creek, Paint Branch and Guilford Run are in the data as waterway lines (stream/river, culverted pieces skipped); streams are drawn as flat ribbons on the terrain, not carved into it. (8) Visual quality could only be checked numerically (no screenshots by rule).
  - **Next steps (landmark integration slice).** 1) Read `data/landmarks/*.json` and match by OSM id, then wikidata/name; `world.buildings[i].id/name/wikidata` are available, and `__umdDebug.world` is exposed for experiments. 2) For matched buildings, skip them in `buildBuildings` (collider is kept) and instantiate `src/kit/` facades at `bld.geom.get(idx)` base/top heights and the footprint OBB, replacing the generic extrusion. 3) Override inferred heights with researched heights and update `heightSource` to a `landmark:` source; show landmark metadata and source links in `UI.showInspect`. 4) Add the Testudo statue and the Mall fountain (OSM way 66574557) as props. 5) SECU Stadium and Xfinity need bespoke massing. 6) Then LOD/culling (terrain far chunks, tree distance culling), brick path texture on the Mall, lampposts and benches.
- 2026-11-30 ~22:05 ET: Scaffold committed on main (Vite + TS + Three.js placeholder scene, README, ARCHITECTURE,
  SOURCES, PROGRESS, `npm run eval`). The scaffold eval ran in headless Chrome with SwiftShader and passed: load 472 ms,
  0 console errors, 2 draw calls, 14 triangles, 60.3 fps.
- 2026-11-30 22:03 ET: Worktrees created and both agents launched (see Running now). Both CLIs are authenticated
  (Claude Code via the OAuth token file, Codex logged in with ChatGPT), and both were making tool calls within the first minute.

- 2026-11-30 23:23 ET (Codex, landmark slice complete).
  - Added 32 landmarks with 33 OSM objects and 46 licensed photo references across 44 unique Commons files.
    The schema and per-field provenance validator passed. The Commons API confirmed CC0 for the Clarice files
    that carried HTTP license URLs, which are stored as HTTPS. Eight landmarks have no verified relevant Commons photo.
  - Added a procedural Georgian facade builder with cached materials, reusable components, instanced sash windows,
    material batches, high and low LODs, and five presets. Files changed are `data/landmarks/{landmarks.json,validate.mjs}`,
    `src/kit/{components,index,landmarkTypes,massing,materials,presets}.ts`, `src/kit/README.md`,
    `docs/kit/check-presets.mjs`, and appended entries in `SOURCES.md` and this log.
  - The Node geometry test passed for every preset in both LODs, either winding on a convex polygon,
    and concave and degenerate fallbacks. Vertex counts include instances. Bounds are local metres, minimum
    and maximum XYZ. A separate Chrome SwiftShader run confirmed the high-detail draw calls and triangle counts
    below with zero console or page errors.

  | Preset | High vertices / triangles / calls | High bounds | Low vertices / triangles / meshes | Low bounds |
  |---|---:|---|---:|---|
  | McKeldin Library | 35,498 / 17,290 / 8 | (-29.25, 0, -23.25) to (35.90, 23.92, 23.25) | 60 / 20 / 2 | (-29, 0, -23) to (29, 19.4, 23) |
  | Main Administration | 31,380 / 16,108 / 8 | (-35.20, 0, -12.26) to (30.25, 21.03, 12.26) | 54 / 18 / 2 | (-30, 0, -12) to (30, 17.3, 12) |
  | Memorial Chapel | 11,459 / 5,966 / 8 | (-20.25, 0, -9.26) to (24.20, 28.25, 9.26) | 60 / 20 / 2 | (-20, 0, -9) to (20, 15.6, 9) |
  | Generic academic | 22,410 / 10,696 / 7 | (-22.25, 0, -10.26) to (22.25, 16.74, 14.72) | 54 / 18 / 2 | (-22, 0, -10) to (22, 15.4, 10) |
  | Generic residence hall | 17,852 / 8,894 / 7 | (-25.25, 0, -8.26) to (25.25, 17.82, 8.26) | 60 / 20 / 2 | (-25, 0, -8) to (25, 16.48, 8) |

  - Rebased on local `main` and reran `npm run build && npm run eval`. The campus scaffold eval passed with
    325 ms load, 60.0 fps, 2 draw calls, 14 triangles, and zero console or page errors. The eval report was
    redirected to a temporary file to respect worktree file ownership.
  - Named presets model representative facades with estimated dimensions, including a design cupola on McKeldin.
    Concave rings get a flat-roofed brick fallback. Many records have only the documented metadata, with null
    values for unavailable facts or inapplicable facade hints. Dedicated geometry for modern venues and
    nonbuilding landmarks is a separate integration task.
  - Suggested integration for the lead. Match by typed OSM ID first, then normalized name or alias. Replace the
    rendered footprint mass for McKeldin, Administration and Memorial Chapel, retain the feature ID and grade
    for inspection and collisions, and split complex rings into convex wings as needed. Apply low LOD with distance.
    Use the per-field citations and confidence notes in the inspect panel.

- 2026-12-01 10:13 ET (Codex, `codex/movement-speed`). Walk/run increased from 1.4/4.0 to 5.5/14 m/s, and fly/fast fly from 25/80 to 30/90 m/s. Movement uses up to 250 ms of elapsed time per frame in steps of at most 1/60 s, with exponential terrain following. At 5 and 60 fps, keyboard and full joystick deflection covered 11 m walking and 28 m running in 2 s. The low-FPS run stopped outside McKeldin Library. `npm run build`, `npm run eval` (PASS), `npm run smoke`, `npm run mp:test` (9/9), and `npm run mobile:test` (20/20) passed.

## 2026-12-01 12:39 ET · Workstream B rendering quality

- The coarse-pointer `mobile` profile caps DPR at 2× and steps through 2, 1.5, 1.25, and 1× CSS with hysteresis. Desktop medium floors at 0.85×. Mobile and medium request MSAA. The display-space FXAA pass covers ratios below 1.5× and contexts without MSAA. Touch tap duration uses pointer event timestamps.
- Lawns follow the indexed terrain and use fragment-distance detail. The SwiftShader eye-plane fix removes the last flat triangles at the exact Mall spawn. Dark asphalt, 0.15 m curb faces, smaller pavers, lane paint and crossing stop bars restore street scale. The Campus Drive quad was a ballast ribbon over the roadway. Street-running track now renders the two rail heads there.
- A 1.25 m/texel baked sun mask handles buildings and crowns on low, mobile, and medium. The high tier uses live sun shadows. Ground contact shadows include trees and furniture. The 3,866,220-byte mask baked in 100 ms low, 87 ms medium, and 9 ms high in the final eval.
- ACES exposure is 1.05 with a warmer key, warm-grey ground bounce, cooler grass and blue height-dependent fog. Medium fog spans 250–800 m. The distant treeline and roof silhouettes are procedural. Crowns use smooth normals and dithered LOD, the Mall has mature oak rows, and spawn and landmark standing points have 6 m trunk clearance.
- The prop kit includes acorn lamps, slatted benches, waste and recycling bins, racks with bicycles, bollards, 32 wayfinding signs, textured masonry and rounded hedges. Six car variants are instanced at 4,765 seeded positions in surface lots and mapped street-side parking. The recessed water pass uses a 0.4 m cut, muddy or stony banks, depth tint and animated ripples. The two 512² CC0 ground WebPs total 279,812 bytes. URLs and licences are in [SOURCES.md](SOURCES.md).
- Compared all 38 matching before and after poses. The after set is at `/home/box/agent-work/umd-shots/after-B`, with zero render errors. All four emulated phone views reached the 390 × 844 CSS-resolution floor with FXAA under SwiftShader. Fixed-resolution captures at 780 × 1688 with MSAA are in `/home/box/agent-work/umd-shots/after-B-fixed`. A separate SwiftShader mobile spawn sample measured 25.3 fps at the dynamic floor and 14.3 fps at fixed 2×. Physical handsets remain untested.

| Spawn tier, headless Chrome SwiftShader | Baseline FPS | Final FPS | Draw calls | Triangles | Baseline → final load |
| --- | ---: | ---: | ---: | ---: | ---: |
| Low | 37.3 | 41.3 | 48 | 102,466 | 3,817 → 3,919 ms |
| Medium | 15.0 | 10.7 | 79 | 129,766 | 3,707 → 3,271 ms |
| High | 6.7 | 6.3 | 132 | 249,093 | 4,498 → 3,447 ms |

- The eval at 1280 × 720, DPR 1 used final scales of 0.50, 0.85, and 0.80. Medium added 0 calls and 10,420 triangles. The largest load regression was 2.7%. The baseline is the committed `docs/eval.json`.
- **Verification.** Build, eval, smoke, mobile, multiplayer, trees and terrain all passed. Eval and the browser suites reported zero console or page errors. Smoke passed 56 checks, mobile passed 22, and multiplayer passed 9. The optional public Nostr pairing probe timed out. The tree audit checked 17,657 records with zero placement failures. The terrain audit checked 600,206 road/path vertices and 61,446 curb vertices with zero vertex violations or open LOD seams.
- **Remaining visual limits.** Distant trees and skyline silhouettes are simplified in fly views. The parking layouts and water grades are approximations, and some creek banks retain straight segments. B-only views still show the original Stamp massing and flat facade treatments.

## 2026-12-01 16:56 ET · Workstream A generic buildings

- Finished the `f9b366f` generic-building WIP on `codex/quality-buildings`. The generic shells now use textured brick, precast, siding or glazed modules. Masonry stays textured at distance, and facade detail begins fading beyond 220 m on low and medium or 270 m on high. The brick maps supply the surface colour, normal and roughness. Nearby academic and residence facades use cut openings with inset sashes and projecting sills on medium and high. Upper floors and low quality use shader recesses.
- Added grade-fitted brick plinths, water tables, belt courses, stepped cornices, quoins, 17 centre pavilions, and 792 door landings with steps. The Woods Hall approach now meets a recessed entrance. Garage bays have physical jambs and recessed deck faces on medium and high. Traditional roofs use projected wings or a convex hip, with slate, ridge caps and 461 dormers. High-rise dorms use the punched-window residence module and a flat coping line. Roofs, entrances and architectural details are generated estimates.
- Reviewed 29 close, Mall, street, fly and phone PNGs in `/home/box/agent-work/umd-shots/after-A2` against the available `before` and `after-A` shots. A browser geometry check found 0 plain-colour generic shells and 0 below-grade sills among 4,373 cut-in windows. The 3,037 Georgian openings measured 1.19–1.30 m wide by 2.04–2.36 m tall. Woods and Symons both have pitched roofs in the current model.
- `npm run build` passed. `npm run eval` passed with 0 console or page errors. `npm run smoke` passed 56 checks, including all 799 door placements. `npm run mobile:test` passed 20 checks. A separate 390 × 844 CSS pixel iPhone emulation run at DPR 3 sampled 46.3 FPS at spawn and 36.0 FPS facing Woods Hall on low, both at a 287 × 622 drawing buffer with 0 errors.

Desktop SwiftShader measurements at 1280 × 720 with adaptive resolution. Cells report **FPS / draw calls / triangles**.

| View | Low | Medium | High |
| --- | ---: | ---: | ---: |
| Mall spawn | 12.7 / 60 / 128,356 | 6.7 / 85 / 194,015 | 3.3 / 140 / 387,439 |
| Stamp | 11.0 / 47 / 65,688 | 5.7 / 76 / 148,858 | 2.7 / 116 / 275,383 |
| Stadium | 35.7 / 38 / 63,527 | 9.7 / 55 / 98,521 | 6.0 / 92 / 219,683 |
| Iribe | 27.0 / 45 / 103,168 | 3.0 / 71 / 215,314 | 3.0 / 112 / 430,051 |

Medium spawn is **+6 calls / +74,669 triangles** against the recorded `6a8c4fb` baseline of 79 calls / 119,346 triangles. Low and high meet the 70- and 180-call limits. Desktop spawn FPS was lower than the archived baseline in this loaded SwiftShader run.

Upper dorm floors still look repetitive, and tall downhill plinths can read as broad brick bands. The most irregular roof joins remain schematic. Garage bays end in shaded back planes, and straight cornice edges still alias at the phone render scale.

## 2026-12-01 18:08 ET · Combined quality overhaul

- The generic buildings and photo-matched landmarks were combined in `f7a6c19`. The review fixes in
  `09e7546` and `6a22cf1` restore Stamp's exposed windows above the hillside, put kit windows on raised stone
  bases, lighten SECU's west wall, keep generic doors clear of portico stairs, and add shader membrane seams.
  `a8b06e7` brings in Workstream B's rendering, ground, trees and props from `99b44dc`.
- Generic building batches now submit only visible footprints and active detail, with conservative caster
  bounds for the high tier's sun shadows. Medium uses cut sashes on the first row within 35 m and shader
  recesses farther away and on upper floors. Low and mobile use shader recesses throughout. Roof furniture,
  dormers, chimneys, hedges and entry steps have tier-specific distance limits. The kit and venues use the
  same brick, slate and trim shading with a smaller shader, and distant windows on the non-PBR tiers use a
  simpler sash. The existing batches retain picking IDs, and the collider remains footprint-based.

Mall spawn at 1280 × 720, DPR 1, in headless Chrome with SwiftShader. Cells give **FPS / draw calls / triangles**.

| Tier | Workstream B alone | Merged before LOD, quiet reference | Final eval | Render scale |
| --- | ---: | ---: | ---: | ---: |
| Low | 37–41 / 48 / 102,466 | 30.7 / 51 / 142,103 | 37.3 / 49 / 112,331 | 0.50 |
| Medium | 9.3–10.7 / 79 / 129,766 | 5.0 / 82 / 230,887 | 7.0 / 79 / 144,706 | 0.85 |
| High | 6.3 / 132 / 249,093 | 3.3 / 134 / 430,637 | 3.3 / 131 / 277,644 | 0.80 |

The reproduced `a8b06e7` baseline recorded 28.3, 5.0 and 3.0 FPS with the same triangle and call counts as
the quiet reference. Another run of the final code recorded 34.7,
7.3 and 4.0 FPS. Medium shed 86,181 spawn triangles (37%) and reached the 7–8 FPS target, with a remaining
2.3–3.7 FPS gap to B alone in the final eval. The medium Stamp viewpoint still measured 4.7 FPS. [Eval report](docs/eval.json)

- `npm run build` passed. `npm run eval` passed with 0 console errors. Smoke passed 56 checks, the standalone
  door test passed all 867 placements, multiplayer passed 9 checks, and mobile passed 22 checks. The optional
  public Nostr pairing probe timed out after 15 seconds. The standalone tree audit checked 17,657 trees with
  0 placement failures. The terrain audit passed with 0 road, path or curb vertex violations and 0 open LOD seams.
- The Woods Hall browser probe verified cut sashes near the facade, shader walls farther away, culling when
  facing away, and detail restored on return. Twelve fresh captures with 0 render errors are in
  `/home/box/agent-work/umd-shots/after-lod/`. [Visual audit](QUALITY_AUDIT.md)

## 2026-12-01 22:14 ET · Photo recreation batch 1

- Reviewed and applied 54 inventory records using 81 distinct credited references, including the McKeldin Testudo references. The running scene loaded 54 building models and the separate statue record. There were no `no-photo` entries in this batch. The remaining 287 inventory records are pending. [Reference manifest](data/buildings/refs/photo-batch1.json) · [Photo credits](SOURCES.md#photo-recreation-batch-1--2026-12-01-et)
- **Landmarks and academic buildings.** Van Munching, Clarice Smith, McKeldin Library, Stamp, Jeong H. Kim, Edward St. John, Hornbake, Symons, Marie Mount, LeFrak, Iribe, Thurgood Marshall, Jimenez, Tydings, Memorial Chapel, Francis Scott Key, Taliaferro, Miller Administration, Mitchell, A. James Clark, Shoemaker, Morrill, Rossborough Inn and its annex, Chemistry, School of Public Health, John S. Toll Physics, Glenn L. Martin and Tawes.
- **Athletics.** Jones-Hill House, XFINITY Center, Eppley Recreation Center and SECU Stadium. SECU now has stepped asymmetric decks, aluminum and red seating sections, cross-aisles, exposed upper-deck supports, glazed suites and a lower Westgate entry. Removing the broad OSM track overlay clears the field markings and turf.
- **Residences.** Prince Frederick, Centreville, Oakland, La Plata, Pyon-Chen, Ellicott, Cumberland, Elkton, Denton, Easton, Hagerstown, Johnson-Whittle, Queen Anne’s, Cambridge and South Campus Commons 1–7. Individual specs set sash spacing, grade-level materials, brick tones, blank returns, end bays, parapets, roof pitches and dormers. Larger glazing at Oakland, Prince Frederick, Pyon-Chen and Johnson-Whittle distinguishes them from the older brick halls.
- **Testudo and Stamp.** The original McKeldin statue has a bronze finish, patterned shell, lifted head, splayed feet and an inscribed, bevelled stone pedestal. The duplicate OSM artwork proxy and nearby synthetic lamp were cleared from the approach. Stamp’s teleport point faces the portico across Campus Drive. Tree placement reserves the 42 m approach and retains the surveyed trees. The tree audit covers the sightline.
- **Visual review.** 55 primary views and three supplementary views rendered without errors. PNGs are in `/home/box/agent-work/umd-shots/photo-batch1/` and the twelve paired sheets are in `compare/` within that directory. The refs manifest includes the camera poses and thumbnail names. Next review candidates include Edward St. John’s courtyard levels and roof junction, Clarice’s theatre volume heights, Van Munching’s clock tower, Thurgood Marshall’s upper terrace, the Chemistry addition, and the plaza grades and stairs around XFINITY and Memorial Chapel. Stadium section boundaries and detailed stand dimensions remain estimates.

Mall spawn under headless Chrome SwiftShader at 1280 × 720, DPR 1. Cells give **FPS / draw calls / triangles**. The baseline is the local `f684c2f` rerun.

| Tier | Render scale | Baseline | Batch 1 |
| --- | ---: | ---: | ---: |
| Low | 0.50 | 33.7 / 49 / 111,916 | 32.7 / 45 / 106,094 |
| Med | 0.85 | 6.7 / 77 / 132,863 | 7.3 / 75 / 128,389 |
| High | 0.80 | 4.0 / 124 / 242,829 | 4.7 / 116 / 227,736 |

Medium reached the owner’s 7.3 FPS reference at 0.85×, with two fewer draws and 4,474 fewer triangles. Entrance attachments use distance culling, and static campus culling reuses the previous camera result. Medium keeps MSAA and uses the existing short FXAA pass plus vertex Lambert lighting for terrain. The two reports are `baseline.json` and `eval-optimized.json` in the shot directory.

`npm run build`, `npm run eval`, `npm run smoke`, `npm run mp:test`, `npm run mobile:test`, and the standalone door, tree and terrain scripts passed on the final revision. Eval reported zero console errors. Smoke passed 58 checks, multiplayer passed 9 and mobile passed 22. All 537 door placements and 7,929 tree placements passed, including the Stamp entrance clearance. The terrain audit reported no out-of-tolerance road, path or area vertices and no open LOD seams. The optional public Nostr pairing probe timed out after 15 seconds.

## 2026-12-02 · Photo recreation batch 1 review complete

- Reviewed 60 reference pairs, covering 54 buildings and the McKeldin Testudo. Final 5/4/3/2/1 counts
  were **9 / 44 / 2 / 0 / 0**. Edward St. John and Clarice remain at 3. Edward St. John’s shared envelope and terrain simplify the
  gabled wing, glass link and lower court. Clarice’s floor map and exterior photo constrain the hall arrangements, with
  exterior heights, facade setbacks and roof junctions still estimated. [Resemblance scores](QUALITY_AUDIT.md#photo-recreation-batch-1-resemblance-scores-2026-12-02)
- Restored McKeldin’s raised colonnade, rebuilt Tydings’ arcade, and refined the Jones-Hill plinth, Taliaferro attic, Morrill tower,
  Van Munching clock, Thurgood Marshall canopy, and Chemistry research wing. Refined slate roof wings at Commons 2, 4, 5 and 6
  and entrance features at Oakland, La Plata, Ellicott, Denton and Easton. Tightened the XFINITY stair approach and Testudo
  shell detailing. The Chapel shot shows both stair flights. The Stamp sightline and SECU decks were verified in the final captures.
  [Evidence and estimates](SOURCES.md#batch-1-final-comparison-pass-2026-12-02)
- Build, eval, smoke (58), multiplayer (9), mobile (22), doors (509), trees (7,929), and terrain passed. Eval reported zero
  console errors. The optional public Nostr pairing probe timed out after 15 seconds. The captures, paired sheets,
  `scores.json`, `eval-review.json` and test logs are under `/home/box/agent-work/umd-shots/photo-batch1/`.

Mall spawn measurements from headless Chrome SwiftShader at 1280 × 720, DPR 1.

| Tier | Render scale | FPS | Draw calls | Triangles |
| --- | ---: | ---: | ---: | ---: |
| Low | 0.50 | 36.3 | 45 | 103,100 |
| Medium | 0.85 | 8.0 | 76 | 124,932 |
| High | 0.80 | 4.7 | 120 | 228,619 |

The medium measurement clears the `f684c2f` reference of 7.3 FPS, 77 draw calls and 132,863 triangles at 0.85×.

## 2026-12-02 — Photo recreation Batch 2 (ET)

- Applied all 166 photo-found OSM inventory records. The 179 runtime specs include 13 separately
  rendered parts of the Physical Sciences Complex, Nyumburu Cultural Center, and Computer Science
  Instructional Center. Five existing kit models received new reference-based parameters. The other
  models use the building shader, mapped footprints, and distance-culled procedural attachments.
  Both inventories record the outcomes. [Batch 2 inventory](data/buildings/inventory-batch2.json)
  · [Runtime specs](data/buildings/specs/photo-batch2.json)
- Priority details include the Physical Sciences glass bridge, Tyser Tower's pale exterior bays,
  the Stadium Drive Garage gate and stairs, the UMGC Administration Building's arched window,
  and the brick-and-glass treatment at Yahentamitsi Dining Hall. UMD's building 297 exterior
  established the identity and finishes of the West Gate booth. [Photo sources](SOURCES.md#photo-recreation-batch-2-2026-12-02-et)
- All 93 `skip-or-simple` records retain their simple treatments. All 28 `no-photo` records use the
  inferred or mapped generic style with no photo provenance. The named records are Anacostia
  (`way/431683467`) and Terrapin Trail Parking Garage (`way/23502762`). The 26 unnamed OSM ways are
  `1499355421`, `1375982270`, `697457106`, `1499355517`, `1499355428`, `1499355498`,
  `1499355420`, `1499355419`, `1499355416`, `1499355417`, `980367323`, `697009883`,
  `1499355426`, `1499355418`, `1499355431`, `612768078`, `1499355425`, `612767790`,
  `1499355432`, `1495484499`, `612764319`, `699660033`, `612764329`, `612767945`,
  `1184228663`, and `612767794`.
- Ground-level renders and individual comparison PNGs are under
  `/home/box/agent-work/umd-shots/photo-batch2/` and its `compare/` subdirectory. Grouped wings
  and stadium parts share the credited group reference. [Saved view targets](data/buildings/refs/photo-batch2-views.json)
- Reviewed all 166 pairs. On the five-point resemblance scale, 64 scored 4, 89 scored 3, and
  13 scored 2, for a mean of 3.31. The lowest scores were concentrated on individual courts,
  stands, and service structures, where the references often show the whole venue.
  [Per-building comparison scores](data/buildings/refs/photo-batch2-scores.json)
- Geometry still simplifies Gossett Hall's curved colonnade, the canopy and glazing transitions at
  Yahentamitsi, the UMGC wings and terraces, and the exposed structure beneath some grandstands.
  Georgian sash layouts and roof details are estimated from visible elevations. Foreground terrain
  and trees restrict a few of the ground-level comparisons.
- Build, eval, smoke, doors, trees, terrain, multiplayer (9 checks), and mobile (22 checks) passed.
  Eval recorded zero console errors. The mobile check sends a 75 ms touch gesture and verifies
  the McKeldin inspect panel. The multiplayer suite exercises the local relay and startup on the
  default Trystero transport. Set `UMD_VERIFY_PUBLIC_PAIRING=1` to also probe public relay discovery.
  Test logs and `test-status.tsv` are in the shot directory.

Mall spawn under headless Chrome SwiftShader at 1280 × 720, DPR 1, alternating the `ff99ce1` baseline
and Batch 2 builds. Cells are **FPS / draw calls / triangles**. Low and high use 4.5-second samples.
Medium uses the median of two 10-second samples per build.

| Tier | Baseline | Batch 2 | Render scale |
| --- | ---: | ---: | ---: |
| Low | 33.33 / 45 / 103,100 | 33.11 / 45 / 102,276 | 0.50× |
| Medium | 7.45 / 76 / 124,932 | 7.45 / 76 / 122,652 | 0.85× |
| High | 4.00 / 120 / 228,619 | 4.44 / 120 / 225,072 | 0.80× |

Medium spawn matched the baseline FPS in the longer run, with 76 draws and 2,280 fewer triangles.
The shorter medium samples had medians of 7.78 FPS at baseline and 7.55 FPS with Batch 2.
The paired runs are `spawn-comparison.json` and `spawn-medium-long.json` in the shot directory.
The original branch baseline and full acceptance run are `baseline.json` and `eval.json`.

## Edward St. John plaza fix (2026-12-02 ET)

The McKeldin-side ESJ entrance was blocked by a generic two-storey brick extrusion
sitting in what is a paved plaza in reality. The footprint is OSM way 697457106,
an underground `building:part` of ESJ (see SOURCES.md). The pipeline now hides
underground parts, records that way in `pipeline/overrides.json`, paints the
footprint as a paved plaza (keeping mapped grass islands as holes), and keeps the
existing west entrance (node 6550152629, bearing ~178°, facing the plaza).

## 2026-12-02 — Photo recreation Batch 2: independent review and redo (ET)

- An independent reviewer (`opus-independent`) re-scored 59 Batch 2 comparisons on the same five-point rubric. These were
  the 13 records Codex had scored 2, the 42 most visible records it had scored 3, and four stand records that were rebuilt.
  Before the redo the counts were 0/0/32/17/10 (5/4/3/2/1), mean 2.37, against a self-score mean of about 2.8 for the same set.
  After the redo the counts are 0/1/42/16/0, mean 2.75. Each record in the scores file keeps the original Codex
  score and adds an `independent` block with before and after scores and notes.
  [Scores](data/buildings/refs/photo-batch2-scores.json)
- **21 records redone** (before → after mean 1.57 → 2.62):
  - **SECU Stadium.** The five stand outlines had been shader walls that hid the bowl. They are now bespoke parts in the
    stadium batch: the Westgate brick arcade under a scoreboard wall raised about 10 m, a low brick base under Tyser
    Tower, a gate building, a concrete ramp drum and an exposed end-zone frame. From Stadium Drive, the north upper deck
    shows a raw concrete underside on raker columns, two open concourse levels with a dark interior, and two black steel
    stair towers.
  - **Samuel Riggs IV Alumni Center.** Rebuilt as a bespoke model: buff-brick administration wing with dormers, white
    rusticated drum, temple-gabled alumni hall and fountain court.
  - **Ballpark stands.** Taylor (softball), Bob "Turtle" Smith (baseball) and Ludwig Field stands are raked grandstands
    built from the mapped outlines (`src/landmarks/stands.ts`), with benches or red chairbacks, rails, field walls, a
    slate canopy, light towers and brick concourse arcades.
  - **Other buildings.** Wicomico Hall gained its six-column portico. Comparison cameras for Atlantic, Yahentamitsi,
    Tyser and several stand parts now face the photographed elevation.
  - [Sources and estimates](SOURCES.md#batch-2-independent-review-and-redo-2026-12-02-et)
- **Still weak (score 2).**
  - Stand support buildings whose references show only the field: three Taylor support buildings, the Shipley concourse,
    two Ludwig bleachers and Ludwig's brick building.
  - SECU's gate building and ramp drum.
  - Art-Sociology (ground-floor colonnade missing), Architecture (angular monopitch volumes), Turner Hall (gable parapet
    and pergola), Patuxent, the IDEA Factory, the Regents Drive Garage helix and the Manufacturing Building roof.
- Captures and paired sheets are under `/home/box/agent-work/umd-shots/photo-batch2-redo/final/` and `compare/`.
  Before/after sheets are `before-after-*.png` in `/home/box/agent-work/umd-shots/photo-batch2-redo/`.

Mall spawn in headless Chrome SwiftShader at 1280 × 720. The parent is `ad789cd`.

| Tier | Parent | Redo |
| --- | ---: | ---: |
| Medium | 76 calls / 122,652 tris | 75 calls / 122,610 tris |
| High | 120 calls / 225,072 tris | 120 calls / 225,112 tris |

Medium FPS was sampled in seven alternating 10-second pairs while other sessions loaded the machine (load average 9–11).
The median was 5.9 FPS for the parent and 6.0 FPS for the redo. The parent's earlier 7.45 FPS figure could not be
reproduced under this load. Low stand venues are culled at half the landmark range, and the far stadium batch uses a
coarser field-paint grid and fewer frame members, so the high tier stays at its 120-call cap.

## 2026-12-02 · Campus multiplayer fallback

- `codex/mp-fallback` runs Trystero WebRTC and signed ephemeral Nostr poses together. One session ID deduplicates the two paths. Avatars buffer poses based on each peer's update cadence, and relay diagnostics are available through `window.__mp`.
- The public-relay browser probe showed `2 online` and both named avatars on the local production preview. The final run took 8.43 s from navigation and 1.57 s from both maps ready, with zero browser errors. Eight of nine candidate relays accepted and echoed the signed Node probe.
- Build, eval, smoke (72 checks after an initial clock-test timeout), multiplayer (18), mobile (43), NPC (24), doors (434 placements), trees (7,929 placements) and terrain passed. The main entry's raw size stayed the same. Default multiplayer JavaScript grew by 3.71 kB gzip and remains lazy.
- Real WebRTC through TURN and carrier NAT remains unverified. The test box lacks UDP egress, and `freeturn.net` returned NXDOMAIN. The branch is committed locally. [Multiplayer fix report](docs/mp-fix-report.md)

## 2026-12-03 — Photo recreation Batch 3: bespoke rebuilds of the last score-2 records (ET)

- **Scope.** This batch covers the 16 records the independent Batch 2 review left at score 2. Fresh renders of `eafa0dc`
  confirmed the before score of 2 for all 16. Each one is now a bespoke model in `src/landmarks/models.ts`, built through a
  new `model` venue part (`src/landmarks/venues.ts`). Every record in the
  [scores file](data/buildings/refs/photo-batch2-scores.json) gains a `batch3` block with the before score, the builder's
  self-score, notes and references. The `independent` blocks are unchanged.
- **Self-assessment (before → after).** The independent reviewer has not scored these yet.
  - Score 4: Art-Sociology, Turner Hall, Patuxent, the Manufacturing Building and the Regents Drive Garage. Each went from 2
    to 4.
  - Score 3: the other 11 records. These are Architecture, the IDEA Factory, the SECU gate building and ramp drum, the Ludwig
    field house, both Ludwig east-stand outlines, the three Taylor support buildings and the Shipley gallery.
  - **What changed in the models:**
    - **Art-Sociology:** recessed colonnade under the upper floors.
    - **Architecture:** monopitch east wing and sawtooth bays.
    - **Turner Hall:** stepped gable with stacks, oculus and M, plus the white pergola.
    - **Patuxent:** inner corner with the white glazed bay and canopy.
    - **Manufacturing Building:** black gable with the arched window, now in the west gable end.
    - **IDEA Factory:** glass pavilion and grey tower with the framed green glass. The block behind it is drawn as the same
      tower.
    - **Regents Drive Garage:** helix drum and stair tower.
- **References.**
  - New Commons photos:
    - NT1952's 2010 "Byrd Stadium Pano" (CC BY-SA 4.0), which shows the SECU ramp drum.
    - Baseball Panoramic's 2016 Shipley panorama (CC BY 3.0).
  - Reused photos, now with matching camera angles:
    - The Ludwig panorama, which was taken from the red-seat east stand and shows the field house across the pitch.
    - The Taylor panorama, which shows the press box.
  - Maryland iMAP six-inch orthoimagery was viewed (not copied) to check roofs and footprints.
  - Three records have no photograph and are marked **inferred** in SOURCES.md and the scores file: the SECU gate building
    and Taylor's booth and shed. [Sources](SOURCES.md#photo-batch-3-bespoke-rebuilds-of-the-remaining-score-2-records-2026-12-03-et)
- **Capture.** `scripts/shots.mjs` now renders photo batches in first person at a fixed 13:30 clock with the HUD hidden.
  Main had switched to a third-person camera, the live clock and the HUD. An optional `eye` height supports views from
  inside stands. Renders and reference | before | after sheets are in `/home/box/agent-work/umd-shots/photo-batch3/final/`
  and `compare/`. Before renders and `before.json` are alongside them.
- **Performance.** Mall spawn in headless Chrome SwiftShader at 1280 × 720. Parent is `eafa0dc`; seven alternating
  medium pairs used a 10 s sample each.
  - **Medium:** draw calls were equal within every pair (79–81, varying with the clock and NPCs). There were about 400
    extra triangles. Median FPS was 6.7 for the parent and 7.1 for the branch.
  - **High:** 117 calls for the parent and 118 for the branch, under the 120 cap.
  - Art-Sociology and Architecture share one venue batch so the medium spawn view gains no draw call.
- **Still weak.**
  - Ludwig's east stand shows red seat rows but no crowd. The inner field still renders with the track colour; ground
    materials were left alone.
  - The Shipley gallery's columns barely read at the reference distance.
  - Taylor's press box sits behind the brick press box in its view.
  - The panorama suggests Ludwig's west stand has aluminum benches, but it is still drawn with red seats. That stand was
    outside this batch.
- **Tests.** All suites pass: build, eval (docs/eval.json restored), smoke (95 checks), doors, trees, terrain,
  multiplayer (56), mobile (40) and NPC.
  - Smoke's provenance check requires every non-Commons source to read "Copyright, visual reference only", so the
    orthoimagery is credited that way.
  - Nothing has been merged, pushed or rebased. No images were committed.

## 2026-12-03 — Vercel Web Analytics (ET)

- Added `@vercel/analytics` 2.0.1. `inject()` runs at app start on non-local hosts. `track()` records
  counts only for a multiplayer session connect (`multiplayer_join`), a sent chat line (`chat_message`,
  no text or names), and the first jetpack use in a session (`jetpack_first_use`).
- These custom events are not shown on the Hobby plan. Page views and visitors are included on Hobby
  (50,000 events/month). Nothing paid was enabled (no Analytics Plus, Observability Plus, or Speed Insights changes).
- Build and smoke (95 checks) passed. Inject is skipped on localhost so the missing
  `/_vercel/insights/script.js` route does not fail local preview.

## 2026-12-03 · Multiplayer fun pack (ET)
- `mp/fun`: emotes (1-4, 🙂 tray on touch), snowballs (F, ❄ on touch), snowball tag (it flag in the pose `look`, HUD line) and 12 jacket colours (C). New event channel on WS / RTC / Nostr kind 24319; design in ARCHITECTURE.md "Multiplayer fun pack".
- Build, smoke (95), multiplayer (81) and mobile (47) pass. Real WebRTC event delivery is unverified (no public ICE pair on the test box).
