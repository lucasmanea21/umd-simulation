# claude/npc: students, cyclists, cars and buses

Branch `claude/npc`, merged with `main` @ 7c28388, which includes `codex/live-world` @ 2fb6765. Not pushed and
not merged to main.

## What works

- **Students** walk between building entrances, parking lots and named lawns (McKeldin Mall, Mayer Mall) on the
  OSM footpath network.
  - Each one follows a shortest path, keeps a per-walker lateral offset of up to 0.9 m, varies its speed, follows
    the terrain and footbridge decks, and turns smoothly.
  - They fade in at doors and lots and fade out on arrival, using a screen-door dither, so nobody pops.
- **Cyclists** ride the same graph at 3.6–5.6 m/s and start from mapped bike racks.
- **Cars** use two of the parked-car profiles and drive in right-hand lanes. Their routes go between parking lots
  and the roads that leave the map.
  - Following uses the intelligent-driver model, hard-clamped so no car closes below 2 m to the car ahead.
  - Minor-road approaches stop before entering an intersection, and major-road approaches yield. One platoon (same
    entry and exit lane) holds an intersection at a time.
  - Cars stop for mapped crosswalks while a walker is on them, pitch on slopes and follow bridge decks.
  - Tail lights brighten when braking. Headlights and tail lights glow at night.
- **Buses** are self-made boxy buses with generic colours and no logos. They loop two assumed routes and stop for
  7 s at each waypoint.
- **Time-of-day density** comes from `src/npc/schedule.ts`: the class-change crowd peaks, lunch, evening taper,
  weekend lows, car rush hours and bus service levels. Vehicle lights follow the sun altitude (`src/astro.ts`) for
  the simulated date.
- **Clock:** `src/npc/clock.ts` is now a re-export of the shared `src/clock.ts`, so `?t=HH:MM`, `&tick=1` and
  `&day=` all apply.
- **`?npc=off`** disables the whole layer, for A/B checks.

## How

| Part | Implementation |
| --- | --- |
| Pedestrian graph (`graph.ts`) | footway/path/pedestrian/steps/cycleway polylines. Shared vertices are merged, and an endpoint within 1.5 m of another vertex or segment is snapped or split into it. Segments crossing a building footprint are dropped, as are components under 2% of the largest. **8,056 nodes / 9,091 edges, 640 entrances** linked from a point 0.8 m outside the door, with each link checked against the collision grid. |
| Vehicle graph | Vehicular roads are split into **850 chains** between intersections. Each becomes directed lanes (**1,532 drivable of 1,552**), offset right by a lane width derived from `lanes`/`w`, with `oneway` respected. Lanes are trimmed back at intersections and joined by Bézier turn connectors built on demand. There are 205 sources and 116 sinks (parking lots and map-edge exits). |
| Build time | **~120–160 ms** for both graphs together, measured in headless Chrome (`extra().npc.buildMs`). |
| Routing | Students use bounded Dijkstra trees from ~26 hub places near the player, built incrementally as the player moves. Cars use reverse Dijkstra trees over lanes towards each sink, cached (LRU of 96). |
| Simulation | Walkers are path parametrics. Only those within draw range are evaluated every frame; far ones are evaluated every 8th frame and recycled beyond 330 m. Cars step in 0.1 s substeps. The crowd is centred on the player's position rounded to 1 m, so third-person camera easing cannot change it. A teleport of more than 120 m re-seeds it deterministically. |
| Rendering (`meshes.ts`) | One `MeshLambertMaterial` family on `InstancedBufferGeometry` with per-instance position, yaw, phase, fade and colours, giving **at most 6 draw calls**: animated near students, static mid students, bikes, sedans, crossovers, buses. Legs and arms swing in the vertex shader with no skeleton. Lamps are emissive faces. Shaders are warmed in the first frames, so nothing compiles mid-walk. |
| LOD (medium) | Animated within 60 m, static mid mesh to 250 m, culled beyond that and by frustum. Cars are drawn to 300 m. |
| Determinism | A seeded PRNG keyed by agent id, a 10-minute time slot and the seed. There is no `Math.random`. |

**Tier caps (students / cars / bikes):**

| Tier | Students | Cars | Bikes |
| --- | --- | --- | --- |
| Low / mobile | 200 | 40 | 10 |
| Medium | 400 | 80 | 20 |
| High | 650 | 120 | 30 |

**Hooks:**

- `window.__umd.extra().npc` is a live getter. It returns `{ students, cars, bikes, buses, buildMs, drawn, target,
  alive, night, cpuMs, drawCalls }`. The four counts are agents within draw range; `drawn` is after frustum
  culling.
- `__umdDebug.npc` exposes the graph sizes, `initial()`, `sample()`, `advance(seconds, step)` and `reinit()`.

**Third-person camera and picking.** NPCs are not added to the orbit camera's collision (terrain plus building
grid), to `inspect()` or to the player's collision. That is deliberate: crowds should not shove the camera or
block clicks on buildings.

## Tests

See *Final verification* below for the full suite results.

`npm run npc:test` runs in headless Chrome with SwiftShader and covers:

- **Load and graphs:** zero console errors, graph sizes, and graph build time under 1.5 s.
- **Count ordering:**
  - Night students are fewer than noon students.
  - The Mon 09:55 class change has more students than 10:20.
  - The 17:15 rush has more cars than 23:00 and more than Saturday noon.
  - Saturday has fewer students than weekday noon.
  - Buses are alive at noon.
- **Lights:** on at 23:00 and off at noon. In December, 17:15 is already after sunset, so the lights are on then
  as well.
- **Camera:** NPCs render under the default third-person camera.
- **Placement:**
  - No student is ≥ 3 m from a footpath (worst 0.91 m), and no student or car is inside a building footprint.
  - Cars are within their lane offset of a road centreline (+1 m), and no two-way car drives on the centreline.
- **Following:** same-lane bumper gaps stay above 2 m over a 30 s rush-hour run at 0.1 and 0.25 s steps (minimum
  2.55 m over ~7,000 pair samples), and traffic both moves and stops.
- **Determinism:** the same URL gives the same initial NPC positions.
- **Perf:** medium spawn fps against `?npc=off`, median of three alternating runs, and at most 6 extra draw calls.

## Performance (SwiftShader, 1280×720, medium, spawn, `?t=12:00&day=wed`)

The base is `main` @ 7c28388, the exact parent of the merge, in a separate worktree. Runs alternate base, NPC,
NPC, base, base, NPC, with an 8 s sample each.

| | fps (3 runs) | median | draw calls | triangles |
| --- | --- | --- | --- | --- |
| main 7c28388 | 4.37, 5.00, 4.62 | **4.62** | 78 | 123,254 |
| claude/npc | 4.75, 5.50, 4.12 | **4.75 (103%)** | 82 (+4) | ~128,300 (+5k) |

- NPC CPU is about 0.7–1 ms per frame at noon (it shows up to ~3 ms on a loaded machine).
- Software-rendered fps on this shared machine swings ±20% between identical runs. The result is "within noise",
  not a measured speed-up.
- The base was measured at 7c28388, not 2fb6765. 7c28388 is what was merged, so the comparison isolates the NPC
  change.

## ASSUMPTIONS (not verified)

These are recorded in full in the SOURCES.md NPC section:

- the class timetable and crowd curve
- car rush-hour curves
- bus routes, frequency and stops (not the real Shuttle-UM network or timetable)
- stop-sign and yield rules (no traffic signals)
- lane counts when untagged, and speeds
- walker and bike speeds
- hub-based trip generation, which reflects mapped doors rather than building occupancy

## What is still weak

- **Intersections.** One platoon at a time is conservative. Big junctions (Baltimore Ave, University Blvd) queue
  more than reality, and a 30 s stuck timer fades out the rare gridlocked car. There are no signals, turn lanes or
  multi-lane use: cars keep to one lane per direction.
- **Turns.** The Bézier connectors at complex or skewed junctions can look tight. Cars do not yield to cross
  traffic inside an intersection beyond the node claim.
- **Walkers.**
  - Walkers pass through each other, with no avoidance.
  - Crowd size is set by a target count near the player, not per building.
  - There are no queues at doors.
  - Students do not wait for cars at crosswalks; only cars yield.
  - Bikes may route over `steps`.
- **Visual detail.** People are boxes with a 2-joint swing and no faces, and the mid-distance figures are static.
  There are no scooters, only bicycles.
- **Coverage.** Only a ~330 m radius (people) or ~520 m radius (cars) around the player is populated. Far parts of
  campus are empty until you go there, and a teleport re-seeds the crowd.
- **Count semantics.** Live counts are "within draw range", so they depend on where the player stands. The
  density tests use the default Mall spawn.
- **Night.** Night visibility of NPCs relies on Codex's global lighting. Headlights and tail lights are emissive
  only and cast no light on the road.

## Final verification (after merging main @ 7c28388)

| Suite | Result |
| --- | --- |
| `npm run build` | pass |
| `npm run eval` (`UMD_SAMPLE_MS=8000`) | **pass**, all hard checks; soft check `fewerNpcsAtNight: true` |
| `npm run smoke` | pass |
| `node scripts/doors-test.mjs` | pass |
| `node scripts/trees-test.mjs` | pass |
| `node scripts/terrain-test.mjs` | pass |
| `npm run mp:test` | pass |
| `npm run mobile:test` | pass |
| `npm run npc:test` | pass, all checks, after one fix (below) |

**Eval medium spawn:** 83 calls / 125,976 tris, within the 90-call and 180k-triangle budgets.

**Eval time-of-day runs** (medium, Wednesday, NPC counts within draw range):

| Time | Students | Cars | Bikes | Buses | Sun altitude | Draw calls | Triangles |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 12:00 | 291 | 24 | 15 | 1 | +29° | 82 | 128,358 |
| 17:15 | 113 | 41 | 6 | 1 | −6° | 83 | 125,960 |
| 23:00 | 44 | 4 | 2 | 1 | −69° | 81 | 124,028 |

**npc:test perf check.** In the full-suite run, npc:test failed only its fps check, at 81%. That check used 3 s
samples, which at ~5 fps is ~15 frames, so a single frame moves the result by about 7%; the `?npc=off` runs alone
ranged from 4.0 to 5.3 fps. I changed the check to 8 s samples at `?t=12:00&day=wed`, matching the requested
method. The full npc:test re-run then passed every check, with the fps check at 116% (3.62 vs 3.12 fps median).
That figure is noise, not a speed-up. The dedicated A/B against the base worktree in the performance section above
(103%, 8 s samples) is the number to quote.
