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
| Agent | Slice | Worktree | Branch | Log | PID | Started (ET) |
|---|---|---|---|---|---|---|
| Claude Code (lead) | 1+2 data pipeline + walkable base | /home/box/agent-work/umd-wt/claude-base | claude/slice1-2-pipeline-base | /home/box/agent-work/logs/claude-slice1-2.log (stream-json) | 303697 (wrapper 303686) | 2026-11-30 22:03 |
| Codex | 3 landmark data + Georgian facade kit | /home/box/agent-work/umd-wt/codex-landmarks | codex/landmarks-facade-kit | /home/box/agent-work/logs/codex-landmarks-kit.log | 303694 (wrapper 303687) | 2026-11-30 22:03 |

The prompts are in `/home/box/agent-work/umd-prompts/claude-slice1-2.md` and `codex-landmarks-kit.md`. Agents commit only
in their own branch, rebase on local `main` before finishing, and do not push. File ownership: Codex owns only
`data/landmarks/**`, `src/kit/**` and `docs/kit/**`, plus appends to SOURCES.md and PROGRESS.md. Claude owns everything else.
Expect PROGRESS.md/SOURCES.md merge conflicts. Resolve them by keeping both entries.

### (Resolved 22:24 ET) push to GitHub
The token is now present. git push to origin works and main tracks origin/main.
`GITHUB_UMD_TOKEN` is not set in the box environment, so `git push` fails ("Invalid username or token"). Main has the
scaffold commit (local only, not on origin yet). Everything is committed locally. The supervisor should retry
`git push -u origin main` (and merged work) each run and keep working locally until the token is present. Lucas needs to
provide the token. Also note: the repo answers anonymous `info/refs` with HTTP 200, so it looks **public** even though it was meant to be private.
Overpass from this box is flaky (TLS resets / 406 without a User-Agent). The pipeline prompt asks for retries, mirrors and a raw cache.

## Slice queue
1. **Data pipeline** (Claude, running): OSM Overpass + USGS 3DEP → compact committed world file `data/world/`.
2. **Walkable base** (Claude, same run as 1): true-scale footprints with heights (inferred values marked), roads,
   paths, terrain, instanced trees, water, WASD + mouse look + run, pointer lock, click-to-inspect with provenance,
   spawn on McKeldin Mall, H help, `?fps=1`, faint OSM attribution, merged geometry.
3. **Landmark data + Georgian facade kit** (Codex, running): `data/landmarks/*.json` (name, year built, what's inside,
   source URLs, Wikimedia Commons reference photos and licenses) plus SOURCES.md entries; `src/kit/` is a standalone procedural
   Georgian facade kit (red brick, white trim, columns, pediments, cupolas, multi-pane windows).
4. **Next: landmark integration** (Claude): apply `src/kit/` to the landmark buildings matched by OSM id or name
   (McKeldin Library, Main Administration, Memorial Chapel, Stamp Student Union, Hornbake, Clarice Smith,
   Testudo statue, the fountain, Xfinity Center, SECU Stadium…). Inspect panel shows landmark metadata and sources.
5. **Next: performance + LOD** (Codex or Claude): quality tiers, frustum/distance culling, chunking, a target of
   ≤ 300 draw calls at spawn, with eval numbers in PROGRESS.md.
6. **Next: street furniture and campus detail:** lampposts, benches, brick paths on the Mall, signage, parking lots,
   sports fields, building entrances.
7. **Next: polish:** sky and lighting, minimap, landmark teleport list, loading screen, mobile fallback message.

## Status log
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
- 2026-11-30 22:50 ET (supervisor): both agents alive and progressing (CPU time growing; Codex log resumed 22:30). Claude has a WIP commit f52a0c4 (pipeline + base, world file pending). Codex is writing data/landmarks with a validator. Nothing to merge yet.
- 2026-11-30 22:24 ET (supervisor): both agents alive. Claude log active; Codex log idle since 22:10 (no CPU growth). If it is still idle next run, relaunch it with a continue prompt. Push works now.
- 2026-11-30 ~22:05 ET: Scaffold committed on main (Vite + TS + Three.js placeholder scene, README, ARCHITECTURE,
  SOURCES, PROGRESS, `npm run eval`). The scaffold eval ran in headless Chrome with SwiftShader and passed: load 472 ms,
  0 console errors, 2 draw calls, 14 triangles, 60.3 fps.
- 2026-11-30 22:03 ET: Worktrees created and both agents launched (see Running now). Both CLIs are authenticated
  (Claude Code via the OAuth token file, Codex logged in with ChatGPT), and both were making tool calls within the first minute.
