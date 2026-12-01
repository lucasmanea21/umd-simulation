# Architecture

## Coordinates
- Campus bbox (WGS84): south 38.9800, west -76.9560, north 38.9975, east -76.9250. It covers Route 1 (Baltimore Ave)
  and the east-of-Route-1 Discovery District to Paint Branch Pkwy, north to University Blvd, west past Stadium Dr /
  Campus Dr to Adelphi Rd, and south to the campus edge. The pipeline may widen it slightly and must record the final value
  in `data/world/meta.json`.
- Local frame: metres, origin at McKeldin Mall centre (38.98590, -76.94230). x = east, z = south (Three.js, y up),
  equirectangular projection about the origin. That is accurate to centimetres at this scale.
- Elevation: metres above NAVD88 from 3DEP, stored relative to the origin's ground elevation.

## Layout
```
pipeline/        data pipeline (fetch → cache → build); raw downloads go to pipeline/cache/ (gitignored)
scripts/         pipeline.mjs (entry), eval.mjs (headless evaluation)
data/world/      compact committed world file(s) loaded by the app, plus meta.json (bbox, origin, counts, fetch dates)
data/landmarks/  landmark metadata JSON (Codex slice): names, years, contents, source URLs, reference photos + licenses
src/             app: main.ts (bootstrap), world loading/meshing, controls, inspect panel, HUD
src/kit/         reusable Georgian facade kit (Codex slice): self-contained, procedural, no external assets
docs/            eval.json and notes (no screenshots in the overnight run)
```

## Provenance
Every building carries provenance in the world file: the OSM id; `height` and its source (`osm:height`,
`osm:building:levels × 3.5 m + roof`, or `inferred:default`); and the fetch date. Inferred values are always marked
`inferred` and shown that way in the inspect panel.

## Eval contract
The app sets `window.__umd = { ready, stats(), sampleFps(ms), extra?() }`. `scripts/eval.mjs` waits for `ready`,
then samples FPS and reads renderer stats. `extra()` can return world counts (buildings, road length, trees…).
