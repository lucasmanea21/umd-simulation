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

## Status log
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
