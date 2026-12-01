# UMD Campus – walkable 3D

A walkable, true-scale 3D model of the University of Maryland, College Park campus that runs in the browser
(Vite + TypeScript + Three.js), built from open data: OpenStreetMap (Overpass) for footprints, roads, paths,
trees and water, and USGS 3DEP for terrain. Landmark buildings get hand-modelled Georgian detail
(red brick, white trim, columns, cupolas) from a reusable procedural facade kit.

```sh
npm install
npm run dev        # http://localhost:5173
npm run build      # typecheck + production bundle
npm run eval       # headless Chrome: loads world, zero console errors, draw calls, triangles, FPS sample -> docs/eval.json
npm run pipeline   # fetch (cached) + build + validate data/world/*  (add -- --refetch to redownload)
npm run smoke      # headless behaviour test: spawn, collision, picking, terrain following
```

Controls (target, slice 2): click to lock the pointer, WASD + mouse look, Shift to run, click a building to inspect it
(name, height and its provenance), H for help, `?fps=1` for an FPS meter. Spawn: McKeldin Mall.

See `PROGRESS.md` (plan and status), `ARCHITECTURE.md` (how it fits together) and `SOURCES.md` (data and licenses).

Map data © OpenStreetMap contributors, ODbL. Elevation: USGS 3D Elevation Program (public domain).
