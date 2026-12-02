# Quality audit, 2026-12-01 (step 1 of the quality overhaul)

**Verdict:** the owner is right. This is a working data viewer with a game camera, not a good stylized campus explorer. The
data, terrain, navigation and provenance are solid. The *look* is not. Almost every building is a flat-shaded box with its
facade painted on, landmark massing is wrong or missing in the places people look first (Stamp, the Chapel, Marie Mount,
Xfinity, SECU), the ground has untextured slabs under your feet, and on a phone the whole frame is rendered at about a
quarter of native resolution with no anti-aliasing. Nothing here was ever checked by eye: README says "Visuals were checked
numerically, not by eye." This audit is the first time anyone looked.

**Owner priority (2026-12-01):** "The buildings look too crappy." Buildings are priority #1 for the whole overhaul. They take
the top of the ranking and all of Workstream A.

## How the shots were made
`node scripts/shots.mjs` (committed) builds, starts `vite preview`, opens headless Chrome with the eval/smoke SwiftShader
flags and renders 38 named viewpoints to `/home/box/agent-work/umd-shots/before/*.png`, plus `manifest.json` (pose, render
scale, buffer size and draw calls per shot). The viewpoints are:
- 23 ground views at 1.7 m eye height: Mall ×3, landmarks, dorms, arena, stadium, roads, Route 1, a parking lot, woods,
  the pond edge and a long vista.
- 9 building close-ups at 15-30 m: Tydings, Francis Scott Key and Marie Mount on the Mall ring, McKeldin's Mall front, the
  Chapel, Stamp, Iribe, Ellicott and Woods Hall (generic).
- 2 fly views.
- 4 phone views at 390×844 CSS px, DPR 3, iPhone UA, touch, with the app's own mobile tier and DRS.

Desktop shots are `q=med` at 1600×900, DPR 1. Options: `--out`, `--tier`, `--views`, `--skip-build`, `--drs 0`,
`--settle`.

Caveat: SwiftShader is slow, so DRS drops to its floor in every shot (desktop med 0.70 → 1120×630 buffer; phone
0.69-0.79 → **~300×660 buffer for a 1170×2532 screen**). Desktop shots are therefore a bit softer than a real desktop GPU
would give. The phone numbers are close to reality anyway, because the phone *base* ratio is 0.8 (see #3).

Shot names below refer to `before/<name>.png`.

---

## Ranked problems (worst and most visible first)

Effort: S < 1 day, M 1-3 days, L 3+ days of agent time. Perf is relative to the current med spawn (79 draw calls,
119k tris; budget 120 calls).

### 1. Generic buildings are flat boxes with a painted facade: no relief, cornices, sills or depth (BUILDINGS)
- **Seen in:** `close-mall-ring-marie-mount`, `close-mall-ring-tydings`, `mckeldin-library`, `road-campus-drive`,
  `close-generic-academic`, `close-iribe`, `memorial-chapel`, `lefrak`. About 1,950 of the 2,049 buildings use this path.
- **What's wrong:** every wall is one flat quad. Windows, sills, lintels, string courses, the cornice and quoins are
  colour in a fragment shader with a faint bump. At any glancing angle (`mckeldin-library`, `lefrak`) the wall reads as
  wallpaper, with no shadow lines, no reveals and no cornice overhang. Long walls are an unbroken window grid
  (`mckeldin-library`: 25 identical bays). There are no projecting pavilions, no centre bay, no entrance emphasis and no
  base course. Modern buildings get the same treatment: `close-iribe` is a textured cylinder of blue rectangles running
  straight into the grass.
- **Why it looks amateur:** good stylized explorers build silhouette and shadow first. Real depth comes from cornices, a
  plinth, window reveals and the roofline, and colour comes second. Here the silhouette is the OSM extrusion and nothing
  else.
- **Cause:** `src/materials/facade.ts` (shader-only facade, styles 0-12) and `src/buildings.ts`, which emits walls and a
  flat roof only. Parapets, rooftop units and doors are the only real geometry. Detail fades to a flat tint beyond
  `uFar` = 45/70/140 m (low/med/high) (`facade.ts:40`), so mid-distance buildings go flat (`clarice-smith`,
  `road-campus-drive` left side).
- **Fix:**
  1. Add real geometry where it pays off in silhouette: an extruded cornice profile (3-5 quads per edge), a water-table or
     plinth course at the base, a string course at floor 1, and corner quoin strips. This is a cheap per-edge sweep merged
     into the existing chunk meshes.
  2. Fake window depth in the shader with a parallax or inset trick. Offset the glass by about 0.15 m along the view
     vector inside the window rectangle, darken the reveal sides and add a lit sill. That costs one extra branch and no
     extra fetches.
  3. Break up long walls: a centre pavilion projection of 0.3-0.6 m with its own pediment or parapet on Georgian
     buildings over 40 m long, and a bay rhythm with end bays.
  4. Swap the procedural brick for a CC0 brick albedo, normal and roughness set (ambientCG or Poly Haven, 512² or 1k,
     recorded in SOURCES.md).
  5. Push `uFar` to at least 200 m on med by using a mip-filtered window mask texture instead of analytic tests, so
     detail survives at distance.
- **Win:** the largest single improvement to the campus. Every street view gets shadow lines and a readable architecture.
- **Perf:** 0 new draw calls (same material, merged into the chunks), about +30-60k tris campus-wide in visible chunks,
  and a little more fragment work. Fine on med and high. Low keeps the shader-only path.
- **Effort:** L. **Owner:** A.

### 2. Untextured, flat-colour buildings, including Stamp, the dorms and 31 % of the stock (BUILDINGS)
- **Seen in:**
  - `stamp` and `phone-stamp`: the Student Union, the most-visited building on campus, is a **plain maroon box** with no
    windows.
  - `close-dorm-ellicott`, `dorms-south-campus-commons` (right) and `close-generic-academic` (Woods Hall): flat red walls
    with no brick, and windows stuck on as planes.
  - `lefrak`: a solid red 3 m box in the foreground.
  - `secu-stadium`: a black monolith and a mint-green "brick" building.
- **Causes:**
  - `src/landmarks/facades.ts:176-180`: for Stamp, a `prism(..., 0x984d3b)` filler is drawn over the parts of the
    footprint the rectangular wing fit misses. It is a flat vertex colour with no material map.
  - `src/style/facades.ts:26`: all 66 "campus style" buildings (35 academic and 31 residence halls: Ellicott, Denton,
    Woods…) build their shell with `prism(shell, poly, base, eave, brick)`, a flat colour with no brick texture. Only the
    stuck-on window planes are textured.
  - `buildings.ts` style 9 (`plain`): `facadeStats.styles[9]` = **633** buildings (houses, outbuildings and small parts)
    are flat colour.
  - OSM `building:colour` tags pass straight through, which gives the mint brick in `secu-stadium` and pink boxes on
    Route 1.
- **Fix:**
  - Route every wall through a textured material. Either give `prism()` UVs in metres and the kit brick material, or
    better, emit these shells through the generic facade shader with a style ID so they get brick, trim and the #1
    relief.
  - Replace the Stamp filler with real wings: L/T/U decomposition or a straight-skeleton roof over the whole footprint.
  - Give style 9 a proper "small building" style: siding or brick, windows, and a gable roof for houses.
  - Clamp OSM colours into a curated UMD palette (see #10).
- **Win:** removes the most embarrassing frames in the set (`stamp` is the worst image in the set).
- **Perf:** ~0 (material swap).
- **Effort:** M. **Owner:** A.

### 3. Phone rendering at ~27 % of native resolution with no anti-aliasing (RENDERING)
- **Seen in:** `phone-mall-west`, `phone-stamp`, `phone-mckeldin-library`, `phone-regents-drive`. Every edge stair-steps
  and colonnades and lamp posts break up. This matches the owner's "aliased, pixelated, low-res" complaint.
- **Cause, from the numbers:**
  - `src/perf/quality.ts`: a coarse pointer defaults to **`low`**.
  - `low.pixelRatio = 0.8` and `antialias: false`, so `setPixelRatio(min(3, 0.8)) = 0.8`: **312×675 drawing buffer for a
    1170×2532 screen**, upscaled 3.75× by the browser.
  - The DRS floor for low is **0.5** (`main.ts:64`), so it can drop to 195×422.
  - DRS steps by ×0.88 / ×1.06 and calls `setSize` on every step, which reallocates the framebuffer and gives
    non-integer scaling plus hitches.
  - There is no FXAA or SMAA pass anywhere. The "mobile cap 1.5" in `readQuality` never matters, because low is 0.8.
  - Low tier also cuts fog to [95, 350] m, so McKeldin dissolves from the middle of the Mall.
- **Fix:**
  - Add a dedicated `mobile` profile: base ratio `min(DPR, 2)`, DRS floor ≥ 1.0 (never below CSS resolution) with integer-
    friendly steps of 2.0 / 1.5 / 1.25 / 1.0 and hysteresis, and resize only on a step change.
  - Turn MSAA on (`antialias: true`). It is cheap on mobile tile-based GPUs at these sizes. Where MSAA is off or the
    ratio is < 1.5, add one FXAA pass.
  - Desktop med: base 1.0-1.5 with MSAA, DRS floor 0.85. Add FXAA as a `?aa=` option.
  - Pay for it by cutting geometry and distance, not resolution: phone fog [160, 520], lower `nearTrees`, and the cheaper
    ground shader stays.
- **Win:** the whole phone frame goes from Minecraft-blocky to clean. This is the cheapest high-impact fix in the audit.
- **Perf:** fill cost goes up about 2.5-4× on phones. Offset it with the reductions above, and verify `mobile:test` and
  the eval fps do not regress more than 20 %.
- **Effort:** S-M. **Owner:** B.

### 4. Roofs are flat everywhere; Georgian slate roofs, dormers and chimneys are missing (BUILDINGS)
- **Seen in:** `fly-mall-overview` and `fly-north-campus`, where almost every roof is a flat dark-grey slab.
  `close-mall-ring-marie-mount` and `close-mall-ring-tydings` show a parapet line and nothing above it.
  `close-mall-ring-francis-scott-key` is the exception: a kit roof with dormers, and it looks much better.
- **Cause:** `buildings.ts` infers a pitched roof only when OSM tags it, or when the plan fills ≥ 82 % of its oriented
  rectangle on a traditional brick building. Result: `pitchedInferred` = **32** of about 740 traditional-brick
  buildings. The real Mall ring is predominantly hipped and gabled slate with dormers, cupolas and chimneys. Flat roofs
  get a uniform dark membrane, with rooftop units only on some.
- **Fix:**
  - Straight-skeleton (or wing-decomposition) hip and gable roofs for any Georgian or traditional plan, including L, T, U
    and courtyard shapes, using the wing splitter already in `landmarks/facades.ts`.
  - Slate texture (CC0) with ridge caps, gable returns and dormer rows on long roofs.
  - Modern flat roofs: coping on the parapet, gravel or membrane texture with seams, rooftop units, and stair and
    elevator penthouses (some exist; standardise them).
  - Prioritise the Mall ring and other photo-matched buildings with Commons references.
- **Win:** silhouettes from the ground and the fly view finally read as "UMD", which is defined by its red-brick,
  slate-roof Georgian look.
- **Perf:** +10-25k tris visible, 0 draw calls.
- **Effort:** M-L. **Owner:** A.

### 5. Landmark massing is wrong where it matters: Chapel, Stamp, Marie Mount, Xfinity, SECU, Testudo (BUILDINGS)
- **Seen in:**
  - `memorial-chapel` / `close-memorial-chapel`: a 3-storey dormitory block with a brick-textured pyramid and a small
    white spire behind it. The real Chapel is a gabled church nave with a tall white steeple over a columned portico.
  - `close-stamp`: a long blank 2-storey wall with no entrance, and the plain box from #2.
  - `close-mall-ring-marie-mount`: a plain box. The real building has a white portico and cupola facing the Mall.
  - `xfinity-center`: a smooth dark-grey blob dome and a black box.
  - `secu-stadium` / `fly-north-campus`: thin red fins and a red block with window dots. No readable bowl, no stands.
  - `testudo-closeup`: Testudo is a brown blob on a beige box with a lamp post planted next to it.
  - `close-mckeldin-library`: the portico is fine-ish, but the end wings have double the window density of the centre,
    because the annexes are generic shader buildings drawn next to the kit body.
- **Cause:** `src/landmarks/{facades,venues,props,photo,extras}.ts` and `src/kit/**`. Photo-match parameters exist for 33
  buildings, but the massing still comes from OSM footprint wings plus one generic Georgian kit. Nothing models the
  Chapel nave and tower or the arena roof. `Memorial Chapel` uses an inferred height of 14 m.
- **Fix:**
  - A bespoke builder per top landmark, from Wikimedia Commons photos: Chapel (nave, gable, portico, steeple stages),
    Stamp (Georgian main block, cupola, the 1970s wings in matching brick), McKeldin (one consistent facade system
    across the annexes), Main Admin, Marie Mount (portico and cupola), Xfinity (a real stepped-roof arena with a glass
    entry), SECU (bowl with stands, press box, light towers) and a proper Testudo statue.
  - Harmonise any generic building that touches a landmark (same brick, trim and window module).
- **Win:** the photo-op places become recognisable.
- **Perf:** +20-60k tris, at most +4 draw calls (kit batches).
- **Effort:** L. **Owner:** A.

### 6. Untextured flat-green slabs on the ground under the player (GROUND bug)
- **Seen in:** `mall-west-to-mckeldin` (bottom corners), `mall-cross-north-side`, `close-mckeldin-library`,
  `close-memorial-chapel`, `close-mall-ring-francis-scott-key`, `close-mall-ring-marie-mount`,
  `vista-campus-drive-long`, `dorms-south-campus-commons` and `phone-mall-west`. These are large flat-green, sharp-edged
  polygons right at the camera. This is one of the most "broken-looking" things in the set, and the spawn view shows it.
- **Cause:** `src/ground.ts:28-32`. `subdivide()` stops at `depth > 7`, so big lawn polygons (the Mall lawn is about
  460 m long) keep triangles with edges far over 45 m. The area shader computes `vNear` *per vertex*
  (`materials/ground.ts`, `VERT_NEAR`, med uNear = [18, 45]). All three vertices are far, so `vNear` = 0 and the
  triangle has no grass texture or tone even under your feet. The lawn also follows the terrain only at those sparse
  vertices.
- **Fix:** subdivide to a fixed edge length with no depth cap (or grid-clip area polygons into the 5 m terrain cells),
  and/or move the near fade to per-fragment `length(vViewPosition)`.
- **Win:** a large immediate win at spawn and on the Mall.
- **Perf:** more overlay tris (merged, 0 draw calls). Measure it.
- **Effort:** S. **Owner:** B.

### 7. Buildings don't sit on the ground: grey foundation bands, buried windows, no plinth (BUILDINGS)
- **Seen in:**
  - `close-mall-ring-tydings`: a 2-3 m grey concrete band under the brick along the whole slope.
  - `close-dorm-ellicott` and `dorms-south-campus-commons`: ground-floor windows cut off by the grass.
  - `hornbake`: the portico columns stand directly on lawn.
  - `main-admin`: a beige retaining block with no transition.
- **Cause:** `buildings.ts` extrudes from `min(terrain under footprint)`. The exposed part on slopes is drawn as a grey
  base, and the window grid starts at that base, not at the local ground. Kit porticos have no stylobate or steps.
- **Fix:**
  - Draw a real plinth: brick or stone water table 0.6-1.0 m above the *highest* ground point, with stepped foundation
    walls below it in matching brick (not grey).
  - Start floor 1 at the plinth top so windows never sit below grade.
  - Add entrance steps or landings where the door is more than 0.3 m above the ground.
  - Darken the wall base with an AO gradient (0.5-1.5 m, in the shader).
  - Portico: add a stylobate with 3-5 steps.
- **Win:** buildings feel heavy and planted instead of pasted on.
- **Perf:** negligible.
- **Effort:** M. **Owner:** A.

### 8. Porticos, entrances and columns are crude (BUILDINGS)
- **Seen in:**
  - `hornbake`: columns on grass, a muddy olive soffit, a flat entablature with no mouldings, and blank brick behind.
  - `main-admin`: the pediment box ends mid-facade, and the columns stop at the second floor.
  - `close-mckeldin-library` and `close-mall-ring-francis-scott-key`: grey flat pediments, and no door or steps visible
    behind the colonnade.
- **Cause:** `src/kit/components.ts`, `src/landmarks/extras.ts`. The soffit is lit only by the hemisphere ground colour
  `0x7d7a62` (`sky.ts`).
- **Fix:**
  - Column base, shaft taper and capital profiles.
  - An entablature with architrave, frieze and cornice.
  - Pediment raking cornices with a tympanum inset.
  - A stylobate with steps, a lit soffit (a lighter trim material or a bounce term), and a fanlight door with surround
    behind each portico.
- **Win:** the Georgian identity of the Mall.
- **Perf:** small.
- **Effort:** M. **Owner:** A (geometry, materials). B only for the global hemisphere ground colour.

### 9. No shadows or ambient occlusion on low and med, so everything floats and reads flat (LIGHTING)
- **Seen in:** every desktop shot. Trees, buildings, lamps and benches cast nothing, and there is no contact darkening
  where walls meet the ground (`close-*`). Shadows exist only on `high` (`configureShadows`).
- **Fix:**
  - The sun is fixed (`sky.ts`, azimuth 230°, elevation 37°), so **bake static sun shadows**. At load, render buildings
    and tree crowns once from the sun into a campus shadow mask (an orthographic depth pass per 256 m tile, or a CPU
    raster of projected footprints at 0.5-1 m/px) and sample it in the ground shader. That is one texture fetch and 0
    draw calls at runtime.
  - Add a soft dark ring under trees and props (blob decals in the ground overlay).
  - Walls get the AO base gradient from #7 (A).
  - Keep real-time shadows on high only.
- **Win:** large. Shadow on the ground is what makes a stylized world feel solid.
- **Perf:** a one-off bake at load (< 300 ms target) and about 1-4 MB of texture.
- **Effort:** M. **Owner:** B (ground bake). A (wall AO).

### 10. Colour and palette: three different reds, a golf-course green, milky haze (COLOUR GRADING)
- **Seen in:**
  - `mall-cross-north-side`, `vista-campus-drive-long` and `fly-mall-overview`: dark maroon kit brick, orange shader
    brick (Chapel) and flat tomato-red shells side by side, plus mint and pink OSM colours (`secu-stadium`,
    `route1-baltimore-ave`).
  - The lawns are a saturated yellow-green, uniform from edge to edge.
  - The ACES curve at 0.95 exposure crushes brick into brown.
  - Fog (`#c9dced`) washes the fly views to white from about 140 m.
- **Target palette:** UMD Georgian brick is warm mid red-orange with darker headers (about `#8b3a2a` mean, ±10 % per
  building, ±15 % per brick), white or cream trim `#efeadf`, slate roofs `#3e444b`, deeper and cooler lawn
  `#5f8a3c`-`#6f9a45` with mowing variation, and pale concrete walks `#c9c3b6`.
- **Fix:**
  - A (building materials): one shared brick palette with a per-building hue and value jitter, and OSM colours mapped
    into it.
  - B (global):
    - Switch to AgX, or ACES with exposure about 1.05 and a slight saturation lift on mid-tones.
    - Use a less saturated, cooler grass base with large-scale variation.
    - Tint the fog bluer and start it later (med [250, 800]), with an aerial-perspective feel rather than a white wall.
    - Use a warmer sun, and raise the hemisphere ground colour to a light warm grey so soffits and shaded walls are not
      muddy.
- **Win:** large "art-directed" feel for little cost.
- **Perf:** ~0.
- **Effort:** S-M. **Owner:** A and B, split as above.

### 11. Windows: scale, rhythm and module are off (BUILDINGS)
- **Seen in:**
  - `close-dorm-ellicott`: about 2 m wide square 4-pane windows with no frame depth (Ellicott really has small punched
    windows).
  - `close-mall-ring-tydings` and `mall-east-to-admin`: Georgian windows too short, so walls look blank.
  - `close-mckeldin-library`: density changes between wings.
  - `close-iribe`: a uniform 1.6 m glass grid.
- **Numbers:**
  - Shader windows are `wl = clamp(bay×0.38, 0.8, 1.3)` m wide and `wh = clamp(floor×0.46, 1.1, 1.9)` m tall
    (`facade.ts:95`), so about 1.3 × 1.65 m on a 3.6 m floor. UMD Georgian 12-over-12 sashes are about 1.1-1.3 × 2.1-2.4 m
    on 3.8-4.2 m floors.
  - Floors are `levels × 3.5 m`, or 3.6 m in the shader for traditional brick.
  - Bay target 3.4 m is OK.
- **Fix:**
  - Per-style window modules. Georgian: 1.2 × 2.2 m sash, 6/6 or 12/12 muntins, stone sill and a flat-arch or keystone
    lintel. Modern brick: ribbon windows. Dorm: 1.0 × 1.4 m punched. Glass: a mullion grid of 1.5 × floor with
    spandrels.
  - Snap bays to wall length symmetrically, with a centre bay and pier widths at the end.
  - Filter muntins and frames with `fwidth`, so they stop shimmering at a distance.
- **Win:** correct scale reads instantly as "real building".
- **Perf:** ~0.
- **Effort:** S-M (part of #1). **Owner:** A.

### 12. Trees look like 2005 low-poly gems (TREES)
- **Seen in:**
  - `mall-west-to-mckeldin` and `phone-mall-west`: a huge near-black faceted icosahedron right in front of the spawn
    camera.
  - `close-stamp`: a two-stacked-cone pine.
  - `wooded-edge`: smooth bell crowns with visible horizontal slices.
  - `campus-edge-east-pond`: crowns with dark undersides almost black.
- **Problems:** silhouettes are faceted with hard flat shading, the colour range runs from near-black conifers to
  yellow-lime, and the Mall has far fewer and smaller trees than the real allées of big oaks along the walks
  (`fly-mall-overview`).
- **Fix:**
  - Clustered crown geometry with spherized normals (soft stylized shading) and a vertex AO gradient, light top to dark
    bottom but never black.
  - Optionally alpha-tested leaf cards on near LOD using a CC0 leaf atlas.
  - Larger mature canopies on the Mall rows.
  - Clear spawn and landmark standing spots (no trunk within 6 m of a spawn or teleport point facing a landmark).
- **Perf:** keep 12 draw calls; tri budget per tier.
- **Effort:** M. **Owner:** B.

### 13. Roads and paths: asphalt renders as pale concrete, curbs are black lines, brick pavers are oversized (GROUND)
- **Seen in:**
  - `road-regents-drive`, `road-campus-drive` and `xfinity-center`: on med the asphalt is light grey (#c0bdb8). The same
    road on the phone (low) is dark grey with dashes (`phone-mall-west`), so the tiers disagree and med is wrong.
  - Curbs are a flat black stripe with no height. Centre lines are sparse. A dark sheared quad crosses Campus Drive
    (`road-campus-drive`).
  - Brick paver bricks are about 0.4 m long (`testudo-closeup`), roughly 2× too big.
  - Route 1 has no lane markings to speak of, no signals and no sidewalks with tree pits.
- **Fix:**
  - Fix the med/high asphalt branch in `materials/ground.ts` (texture tone or colour space) so asphalt is `#3d3f42`-ish.
  - Draw curbs as 0.15 m geometry (a ribbon side quad).
  - Lane and edge markings by highway class, stop bars and crosswalks at intersections.
  - Halve the paver scale.
  - Find the sheared overlay quad (likely a parking or area polygon draped across the road) and lift or clip it.
- **Effort:** M. **Owner:** B.

### 14. Props are missing or crude: lamps are sticks, no cars, no people, flat grey walls (PROPS)
- **Seen in:**
  - `main-admin`, `close-mall-ring-marie-mount` and `phone-regents-drive`: lamps are black sticks with a flat head.
  - `parking-lot-1c`: 12,232 stall lines and zero cars.
  - `mall-west-to-mckeldin` and `close-generic-academic`: retaining walls are untextured dark-grey slabs.
  - `close-dorm-ellicott`: beige wall fragments.
  - `hornbake`: hedges are dark flat boxes.
  - Nobody is around anywhere. There is no scale reference.
- **Fix:**
  - A small CC0 or procedural prop kit:
    - UMD-style acorn post lamp (black with a white globe).
    - Proper benches.
    - Bike racks with a few bikes.
    - Trash and recycling bins.
    - Bollards.
    - Wayfinding signs at landmark entrances.
    - Instanced parked cars (6 low-poly variants, about 40 % stall occupancy, seeded) in lots and on-street parking
      lanes.
  - Brick or stone texture for retaining and garden walls.
  - Rounded, textured hedges.
  - Optional: a few idle pedestrians as instanced low-poly figures (one draw call) on the Mall for scale.
- **Perf:** +3-6 draw calls (instanced), with a tri budget per tier.
- **Effort:** M. **Owner:** B. Building-attached hedges are in `buildings.ts`, so they belong to A.

### 15. Fog band, LOD popping and the empty horizon (SKY, LOD)
- **Seen in:**
  - `fly-mall-overview` and `fly-north-campus`: a thick white band from about 150 m, with buildings beyond appearing as
    ghosts.
  - `route1-baltimore-ave` and `road-campus-drive`: the horizon ends in pale nothing.
  - Facade detail switches at 65 m on med (kit high to mid LOD, plus the shader `uFar` 70 m), which shows as popping
    window detail when walking.
  - Tree thinning is visible in the distance.
- **Fix:**
  - Later, height-aware fog (exp² with a height falloff), blue-tinted.
  - A distant tree-line and skyline impostor ring at the world edge (a cylinder texture of treeline and low buildings).
  - Dithered LOD cross-fades for kit facades (A) and trees (B).
  - Facade detail out to ≥ 200 m (#1).
- **Effort:** S-M. **Owner:** B (fog, skyline, trees). A (facade LOD).

### 16. Water is a flat blue sheet (GROUND)
- **Seen in:** `iribe` (a pond like a blue rug laid on the grass), `wooded-edge` (a light-blue ribbon creek on the lawn)
  and `campus-edge-east-pond` (triangulated fresnel artefacts).
- **Fix:** sink water 0.3-0.5 m into a bank with a darker muddy rim, add depth tint, a smoother normal and a sky
  reflection with soft ripples, and give creeks stone banks.
- **Effort:** S-M. **Owner:** B.

### 17. Scale references and small errors
- **Doors:** 2.2-2.6 m (fixed last pass), OK.
- **Lamp posts:** about 6-7 m, OK. Benches are OK but blocky.
- **Curb:** 0 m height (#13).
- **Paver bricks:** 2× (#13).
- **Windows:** see #11.
- **Floor height:** 3.5 m from levels. OK for modern buildings, low for Georgian buildings (3.8-4.2 m).
- **Inferred heights:** `inferred:default` heights (196 buildings, Stamp 14 m and the Chapel 14 m) make landmark
  massing wrong. Photo-match overrides should set them (A).
- **People:** there is no people-scale reference (#14).

### 18. Spawn view is bad
- **Problem:** `mall-west-to-mckeldin` is the first frame every visitor sees. A black tree blocks the centre, a flat-green
  slab sits at the feet (#6) and a grey retaining-wall slab lies across the lawn. McKeldin sits small at the horizon.
- **Fix:**
  - B: clear trees from the spawn sight line (#12), fix #6, and texture the walls (#14).
  - A: make McKeldin's Mall front (portico) the hero.
- **Effort:** S. **Owner:** B (with A for McKeldin).

---

## WORK PLAN: two parallel workstreams with disjoint file ownership

### Workstream A: buildings (Opus, the lead, next run)
Everything that makes a building: massing, roofs, facades, windows, materials, entrances, landmarks. Most-seen buildings
come first: the McKeldin Mall ring (McKeldin, Main Admin, Tydings, Taliaferro, Francis Scott Key, Marie Mount, Symons,
Shoemaker, Woods, Morrill), then Stamp, Iribe, the Chapel, the dorms (Ellicott/Denton/Easton/Elkton/Hagerstown/Oakland
and South Campus), then the rest.

**Owns (exclusive):**
- `src/buildings.ts`
- `src/materials/facade.ts`
- `src/kit/**`
- `src/landmarks/**`
- `src/style/**`
- `data/landmarks/**`
- `src/materials/textures.ts`: building textures (brick, stone, shingle, flat roof). B must not edit this file. B puts
  any new ground textures in a new `src/materials/groundTextures.ts`.
- New `src/buildings/**` (if it splits `buildings.ts`) and new `public/textures/buildings/**` (CC0 maps).
- `scripts/doors-test.mjs`, `scripts/facade-probe.mjs`
- `pipeline/**` (height rules only, if needed)

**Order:**
1. **#2:** no untextured walls anywhere. This covers the Stamp filler, `style/facades.ts` prism shells, style-9 plain
   buildings and the OSM colour clamp.
2. **#1 + #11:** facade v2.
   - CC0 brick (ambientCG / Poly Haven) albedo, normal and roughness at 512²-1k, recorded in SOURCES.md.
   - Per-style window modules at correct sizes, inset glass with reveals, sills and lintels, `fwidth`-filtered
     muntins.
   - Cornice, water table and string-course geometry swept along footprint edges.
   - Pavilion and centre-bay breaks on long Georgian walls.
   - Detail range ≥ 200 m.
3. **#4:** hip and gable slate roofs on traditional plans (wing decomposition or straight skeleton), dormers,
   chimneys, ridge caps; flat roofs with coping, membrane and rooftop units.
4. **#7 + #8:** plinth and water table above the highest ground point, no buried windows, entrance steps and landings,
   wall-base AO, proper porticos (stylobate, entablature, capitals, lit soffit, fanlight door).
5. **#5:** bespoke landmarks from Commons photos (Chapel, Stamp, McKeldin consistency, Main Admin, Marie Mount, Xfinity,
   SECU, Testudo).
6. **#10 (building half):** the shared UMD brick, trim and slate palette with per-building jitter. Also facade-side
   LOD cross-fade (#15).

**Acceptance (A):**
- `node scripts/shots.mjs --out /home/box/agent-work/umd-shots/after-A` and a side-by-side review of every `close-*`,
  Mall, landmark and fly shot.
- No flat-colour or untextured building wall within 200 m in any shot.
- Every Mall-ring building and every photo-matched Georgian building has a pitched slate roof where the photo shows one.
- Georgian windows are 1.1-1.3 m × 2.0-2.4 m.
- No window sill below local grade.
- Stamp, the Chapel, Marie Mount, Xfinity and SECU are recognisable against their Commons photos (cite them in
  SOURCES.md).
- `npm run build`, `npm run eval`, `npm run smoke` and `scripts/doors-test.mjs` pass, with 0 console errors.

### Workstream B: rendering, lighting, ground, trees, props (Codex)
Self-contained items that do not touch building code.

**Owns (exclusive):**
- `src/main.ts`: renderer setup and wiring. A may add at most 5 lines of wiring and must say so in its commit message.
- `src/perf/**`
- New `src/post/**` (FXAA/SMAA)
- `src/sky.ts`
- `src/materials/ground.ts`, `src/materials/glsl.ts`, `src/materials/lite.ts`. A copies any helper it needs into
  `facade.ts` rather than editing these files.
- New `src/materials/groundTextures.ts`
- `src/ground.ts`, `src/heightfield.ts`, `src/masks.ts`
- `src/trees.ts`
- `src/detail/**`
- `src/input/**`, `src/nav/**` (spawn clearance)
- New `public/textures/ground/**`, `public/props/**` (CC0)
- `scripts/eval.mjs`, `scripts/smoke.mjs`, `scripts/mobile-test.mjs`, `scripts/trees-test.mjs`,
  `scripts/terrain-test.mjs`

**Shared, append-only:** `PROGRESS.md`, `SOURCES.md` (keep both entries on conflict). `scripts/shots.mjs`: either
workstream may *add* views, not change existing ones.

**Order:**
1. **#3:** rendering quality.
   - A mobile profile: DPR up to 2, DRS floor ≥ 1.0 CSS px, discrete steps with hysteresis, resize only on a step change.
   - MSAA on mobile and med; an FXAA pass when MSAA is off or the ratio is < 1.5.
   - Desktop med at base 1.0-1.5 with a DRS floor of 0.85.
   - Phone fog [160, 520].
   - Keep the low, med and high tiers, and add `mobile` as the coarse-pointer default.
2. **#6:** the area subdivision bug (lawn slabs).
3. **#13:** the asphalt tone bug, curb geometry, markings, paver scale and the sheared quad.
4. **#9:** baked static sun shadows into the ground shader, plus blob shadows under trees and props.
5. **#10 (global half) + #15:** tone mapping and exposure, grass palette and variation, sky and fog colour and range,
   height fog, a skyline and treeline impostor ring.
6. **#12:** trees: soft stylized crowns, a sane colour range, Mall allées, spawn and landmark sight-line clearance.
7. **#14:** prop kit: acorn lamps, benches, bins, racks, bollards, signs, instanced parked cars in lots, textured
   retaining walls, rounded hedges (non-building ones).
8. **#16:** water.

**Acceptance (B):**
- `node scripts/shots.mjs --out /home/box/agent-work/umd-shots/after-B`.
- The phone shots show a drawing buffer ≥ 2× CSS px width at steady state on the mobile profile (`manifest.json`
  `buffer`), or ≥ 1× with FXAA if DRS is pinned by SwiftShader. Report both.
- No visible stair-stepping on building edges in the phone shots.
- No flat-green slab in any shot.
- Med asphalt is darker than the sidewalks.
- Parked cars are visible in `parking-lot-1c`.
- Ground shadows are visible in all desktop shots on med.
- `npm run build`, `npm run eval`, `npm run smoke`, `npm run mobile:test`, `trees-test` and `terrain-test` pass, with
  0 console errors.

### Performance budget (both)
- **Draw calls:** med spawn ≤ 120 (now 79). Headroom is about 40, split **A ≤ +15, B ≤ +20**, with 5 in reserve.
  Low ≤ 70 and high ≤ 180 at spawn.
- **Tiers:** keep the low, med and high tiers. B adds `mobile`.
- **Phones:** must stay playable. SwiftShader low-tier spawn fps must not drop more than 20 % from the current 37 fps on
  the eval harness. Note the numbers in PROGRESS.md and say clearly they are SwiftShader numbers.
- **Triangles at med spawn:** ≤ 250k (now 119k). A ≤ +80k, B ≤ +40k.
- **Download:** total new texture payload ≤ 6 MB (WebP/KTX2, 512²-1k). Load-time regression ≤ 30 %.
- **Licences:** CC0 or other open-licence assets only, each recorded in SOURCES.md with its URL and licence. No paid
  APIs.

## Harsh review, merged buildings, 2026-12-01 evening

**Verdict.** Decent for a walkable campus model. The Mall and several major landmarks are recognizable from the
paths, and the building stock has more depth and variety. It still looks like a low-poly model in close-up and
from the air, especially where the scene needs sculpture, distinctive entrances or convincing grounds.

- **Stamp.** In `after-merged/stamp.png` the hillside plinth reached into the floor grid and ate the windows,
  leaving a full-height brick wall beside Campus Drive. The cap in `09e7546` restores the exposed bays and drops
  windows where the grade still buries them. It also preserves a usable uphill elevation at South Campus Dining
  Hall and other buildings on slopes. `after-review/stamp.png` finally reads as an occupied building, with sills, quoins and
  a visible water table. The front has a portico and fanlight, and `6a22cf1` keeps generic doors off the portico
  stairs. A conifer still blocks the front in `close-stamp.png`, and the long wings have a mechanically even rhythm.
- **Mall ring.** Tydings gains plausible punched sash bays and a lower row on the raised stone base. The same
  base-window fix applies to Main Administration and McKeldin. McKeldin's annexes now read as part of its front,
  and Marie Mount's portico gives the path a destination. The white trim is still chalky, the repeated bays
  flatten long elevations, and McKeldin's pediment is conspicuously blank.
- **Chapel, Iribe and dorms.** Memorial Chapel's tall arched windows, nave, steeple and east portico make it the
  strongest landmark upgrade. Its white trim still reads flat in the sun. Iribe's copper floor bands give the
  glazed wall its identity, though the glass looks opaque head-on. Ellicott's punched windows finally read as a
  dorm facade. The upper floors are repetitive, and the retaining walls still dominate the approach.
- **Xfinity and SECU.** Xfinity's brick, concrete pylons, glass slots and layered roof give the old dome a
  believable arena silhouette. The approach still has a broad blank apron and a crude dark retaining edge.
  SECU's west wall is lighter after `09e7546`, and the colored tiers and aisles read from `fly-secu-stadium.png`.
  The bowl itself is crude. The tiers are continuous striped wedges, and the dark stand and press-box masses
  lack the structure and openings that would give them scale.
- **Testudo.** Still weak. Even in `after-review/close-testudo-statue.png`, the turtle reads as a small lump
  with indistinct head and legs. The base is a stack of rectangular blocks, and the adjacent lamp still
  crowds the statue's silhouette.
- **Generic buildings and roofs.** Woods Hall has a legible entrance, sills and cornice. Garage bays have
  believable depth nearby, but terminate in dark planes. Many modern facades still have nearly identical ribbon
  windows. Opus flagged the flat roofs as plain grey slabs. `6a22cf1` adds membrane seams in the shader, which
  helps the finish when viewed from above. Large uninterrupted roof spans, repeated equipment boxes and a few
  schematic roof joins still make the flyovers look sparse. Faceted trees and abrupt paving ends make the
  surrounding grounds look similarly unfinished.

Compared matching views in `/home/box/agent-work/umd-shots/before/`, `after-merged/` and `after-review/`.
The close front of the Chapel, the Stamp portico, the tight Testudo view and the SECU flyover were added after the
original baseline capture.

The final close-ups in `after-lod/` retain the Stamp windows and portico, the Tydings base windows,
the Chapel arches, Iribe's copper bands and Ellicott's punched windows. Woods Hall still shows the cut
ground-floor sashes and the garage keeps its recessed bays in the close view. The tree trunk still
crosses Stamp's entrance in the frontal view. The archived desktop captures settled at 0.70× render scale.
The final desktop captures ran at 0.85× with Workstream B's lighting and grounds, which also affect the
appearance of the comparisons.

## Photo recreation batch 1 resemblance scores, 2026-12-02

Reviewed 54 building records and the McKeldin Testudo across 60 paired views. The production renderer used
the medium preset at 0.85× on model revision `bce42c4`. Scores reflect massing, roof silhouette, materials,
openings and identifying details. A 5 clearly reads as the same subject. A 4 captures its identifying features
with visible simplifications. A 3 is rough but recognizable. Scores of 1 or 2 indicate a wrong resemblance.

The counts in 5/4/3/2/1 order are **9 / 44 / 2 / 0 / 0**. The shots, `manifest.json`, and `scores.json` are under
`/home/box/agent-work/umd-shots/photo-batch1/`. The twelve numbered sheets are in `compare/`. [Photo credits](SOURCES.md#batch-1-final-comparison-pass-2026-12-02)

| Building or landmark | OSM ID | Sheet | Score | Comparison |
| --- | ---: | --- | ---: | --- |
| Jones-Hill House | 23502754 | 01 | 4 | The glazed stair link and charcoal base identify the renewed wing. The long wall and site grade are simplified. |
| XFINITY Center | 23544340 | 01 | 4 | Pale pylons, Gate A and the stepped metal roof identify the arena across both views. The newer neighboring building changes the approach. |
| Van Munching Hall | 24006939 | 01 | 4 | The banded brick elevation and freestanding two-faced clock are recognizable. Tower placement and plaza planting are approximate. |
| Clarice Smith Performing Arts Center | 9660599 | 01 | 3 | The hip-roofed hall, fly tower and glazed lobby are recognizable. The room map and exterior photo constrain their arrangement, while exterior heights, facade setbacks and roof joins remain uncertain. |
| Theodore R. McKeldin Library | 23408799 | 02 | 5 | The six-column pediment, three-arch limestone base and brick wings clearly identify the library. |
| Adele H. Stamp Student Union | 23543832 | 02 | 4 | The flat four-column portico, balustrade and long brick wings match the Campus Drive view. The entrance axis is clear. |
| Eppley Recreation Center | 23545077 | 02 | 4 | The broad glazing grids and central brick break match. The finished plaza and door sequence are simplified. |
| Jeong H Kim Engineering Building | 23937556 | 02 | 4 | The pale cylindrical atrium and banded brick wings identify the building. Glazing and wing proportions are approximate. |
| Edward St. John Learning and Teaching Center | 476961971 | 02 | 3 | The gabled wing, finned glass junction and limestone court are recognizable. The unified footprint and terrain leave the old and new volumes and the lower terrace too schematic. |
| Hornbake Library | 23580263 | 03 | 4 | The flat stone colonnade and long sash elevation read clearly. The sunken court edge is simplified. |
| Symons Hall | 23937007 | 03 | 4 | The six-column pediment and long brick wings match. The roof dormer and chimney rhythm is less distinct. |
| Marie Mount Hall | 23544831 | 03 | 4 | The stair and pedimented portico match the raised approach. The dormers and stone base lack the photo’s detail. |
| LeFrak Hall | 314901003 | 03 | 4 | The low broad pediment and shallow square-shaft loggia match the court elevation. The terrace and recessed doors are simplified. |
| Brendan Iribe Center for Computer Science and Engineering | 684949095 | 03 | 5 | The rounded copper-banded glazed slab is unmistakable, including the adjoining lower glazed volume. |
| Thurgood Marshall Hall | 958049551 | 04 | 4 | The projecting glass box, rooftop reading room and pale canopy identify the building. The plaza grade is approximate. |
| Jimenez Hall | 23578622 | 04 | 5 | Four columns above a three-bay arcade, the raised stair and the dark dormered roof match the new south-front reference. |
| Tydings Hall | 23546167 | 04 | 4 | The recessed court, raised colonnade, limestone arcade and lower stair now work together. The slope and roof remain simplified. |
| Memorial Chapel | 23579314 | 04 | 5 | The spire, pediment, arched nave glazing and axial stair approach clearly identify the chapel. The steeple mouldings are simplified. |
| Francis Scott Key Hall | 23544871 | 04 | 4 | The six-column pediment and broad raised stair match. The window surrounds and planted approach are schematic. |
| Taliaferro Hall | 24942053 | 05 | 4 | The flat porch, brick attic sash line and wide cornice distinguish the south elevation. Some lower attic glazing meets the cornice, and the landing grade is approximate. |
| Thomas V. Miller, Jr. Administration Building | 23544752 | 05 | 5 | The central and flanking pediments, symmetry and Mall-facing elevation clearly identify the building. |
| Mitchell Building | 23970685 | 05 | 4 | The pale pediment and raised entrance match the long brick frontage. Landscaping and the door surround are simplified. |
| A. James Clark Hall | 363185813 | 05 | 4 | The dark louvered glass corner, brick base and pale head match. The lab volume and entrance detail are simplified. |
| Shoemaker Building | 23579330 | 05 | 4 | The large pediment, six shafts and front stair read as the photographed entry. The carved stone and inscription are simplified. |
| Morrill Hall | 24306090 | 06 | 5 | The projecting arched center bay, dark tower cap and mansard with dormers identify this compact Second Empire block. |
| Rossborough Inn | 23988920 | 06 | 4 | The shuttered brick frontage, fanlight and dormer row match. The modeled side connection and retaining walls are coarser. |
| Rossborough Inn annex | 1499355407 | 06 | 4 | The low dormered annex and taller attached historic block match. The window shutters and wall heights are approximated. |
| SECU Stadium | 980371045 | 06, 07 | 5 | Westgate’s scoreboard and the asymmetric bowl, suites, aluminum bleachers and red seating identify the stadium across three views. |
| Chemistry Building | 2063641 | 07 | 4 | The older limestone pavilion and glass link read separately from the finned Stadium Drive replacement wing. The addition’s exact setbacks are approximate. |
| School of Public Health | 23545670 | 07 | 4 | The tall glass entry, timber-toned sloping canopy and steps match. Adjacent walls and canopy framing are simplified. |
| John S. Toll Physics | 23888747 | 07 | 4 | The flat stone portico and brick window grid identify the main approach. The window shapes and upper setback are simplified. |
| Prince Frederick Hall | 238683607 | 08 | 4 | The wing junction, glazing stack and pale ground-floor base are recognizable. The glazing spacing and canopy are approximate. |
| Glenn L. Martin Hall | 23546641 | 08 | 4 | The large pale entry block and brick wings match. The lettering and recessed entrance depth are simplified. |
| South Campus Commons 3 | 23987843 | 08 | 4 | The enclosed court, slate hips and stacked cream bays match the reference. The dormer sizes and planting are approximate. |
| Tawes Fine Arts Building | 23543131 | 08 | 4 | The broad low pediment and long slate-roofed brick frontage match. The double-door surround and fountain court are simplified. |
| South Campus Commons 1 | 9681950 | 08 | 4 | The taller cream-capped corner and dormered wings identify Commons 1. The ground-floor stair and planting are approximate. |
| Centreville Hall | 23543957 | 09 | 4 | The stepped brick slab and compact sash grid match the photographed face. The rooftop gear and screening are simplified. |
| South Campus Commons 5 | 23891608 | 09 | 4 | The chamfered corner, cream attic and dark hip distinguish the street elevation. The bay glazing and eave profile are approximate. |
| South Campus Commons 6 | 23891618 | 09 | 4 | The hip, cream corner and pale entrance surround match the photographed street corner. The dormer rhythm is sparse. |
| Oakland Hall | 120379719 | 09 | 4 | The full-height framed glass link and limestone base are recognizable between the brick wings. The window spacing and trim are approximate. |
| South Campus Commons 7 | 24942304 | 09 | 5 | The tall flat-topped block, cream upper band and corner stone portal are clearly the same street elevation. |
| LaPlata Hall | 23543912 | 10 | 4 | The asymmetrical stone entrance and stair match the photo. The lintels and handrail layout are simplified. |
| Pyon Chen Hall | 964453319 | 10 | 4 | White cladding, narrow slots, a tall glazed bay and dark entrance canopy distinguish the hall. The ground-floor glazing is simplified. |
| Ellicott Hall | 23502767 | 10 | 4 | The separated double entries and tall stone-sashed pavilion match the close reference. The landing grade is approximate. |
| Cumberland Hall | 23543927 | 10 | 4 | The short four-column entry and stepped brick slab match. Column mouldings and the lower sash details are simplified. |
| South Campus Commons 4 | 23987842 | 10 | 4 | The continuous slate roof, pale attic band and repeated stone-faced projections match the long street wall. Dormer density is lower. |
| South Campus Commons 2 | 23972962 | 11 | 4 | The taller corner, slate roof and cream vertical bays match the apartment block. The dormer run and end profile are approximate. |
| Elkton Hall | 23502736 | 11 | 4 | The brick entrance panel with tall pale arched sashes distinguishes Elkton. The arch profile and lower landscaping are simplified. |
| Denton Hall | 23545038 | 11 | 4 | The deep limestone entrance, paired outer doors and brick stair cheeks distinguish Denton. The ground-floor arches are schematic. |
| Easton Hall | 23545068 | 11 | 4 | The offset entrance and arched sash bays distinguish the pale Easton pavilion. Stair grades and the hidden bays are approximate. |
| Hagerstown Hall | 23502732 | 11 | 4 | The long pale base and widely spaced paired entrances match the frontal reference. The entry trim and inscriptions are simplified. |
| Johnson-Whittle Hall | 964453320 | 12 | 4 | The pale panel walls, narrow slots and deep dark canopy match the photographed entrance. The canopy lettering is absent. |
| Queen Anne's Hall | 23891414 | 12 | 5 | The tall brick gable, white flat colonnade and slate dormers clearly identify this residence hall. |
| Cambridge Hall | 23543940 | 12 | 4 | Six square shafts and the long brick facade match. The door recess is simplified and the camera shows more of the wing. |
| Testudo at McKeldin Library | 259042342 | 12 | 4 | The raised bronze head, shell, splayed feet and engraved pedestal identify the McKeldin statue. The surface relief is simplified. |
