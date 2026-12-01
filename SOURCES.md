# Sources and licenses

| Data | Source | License | Used for |
|---|---|---|---|
| Building footprints, heights/levels tags, roads, paths, water, trees, landuse | OpenStreetMap via Overpass API (https://overpass-api.de/) | ODbL 1.0, © OpenStreetMap contributors | world geometry |
| Terrain | USGS 3D Elevation Program (3DEP), 1/3 arc-second or 1 m DEM (https://www.usgs.gov/3d-elevation-program) | Public domain (US Government) | ground heightfield |

Landmark metadata and reference photos (Wikimedia Commons, per-file licenses) are added by the landmarks slice.
List every file, its URL, author and license here.

## Exact queries used by the pipeline (slice 1)
Run 2026-11-30 (US/Eastern evening; timestamps in `data/world/meta.json` → `osmFetched`, `terrain.fetched`, UTC 2026-12-01).
Bounding box (S,W,N,E) = 38.9795,-76.9575,38.9985,-76.9245. User-Agent: `umd-campus-pipeline/0.1`.

| Data | Endpoint | Query | License |
|---|---|---|---|
| OSM (all vector data) | `POST https://overpass-api.de/api/interpreter` (fallbacks: `https://maps.mail.ru/osm/tools/overpass/api/interpreter`, `https://overpass.kumi.systems/api/interpreter`; whichever answered is stored as `_endpoint` in each cache file) | `[out:json][timeout:180]; (…); out geom;` with: `way/relation[building]` + `[building:part]`; `way[highway]`; `way/relation[amenity=parking]`, `way[amenity=parking_space]`; `way/relation[landuse]`, `[leisure]`, `way[natural~wood|scrub|wetland|grassland|heath|sand|bare_rock]`, `way[amenity~grave_yard|school|college|university]`; `way/relation[natural=water]`, `way[landuse=reservoir]`; `way[waterway]`; `node[natural=tree]`, `way[natural=tree_row]`; `way[railway]`; campus relation 14718558 | ODbL 1.0 © OpenStreetMap contributors |
| Terrain | `GET https://elevation.nationalmap.gov/arcgis/rest/services/3DEPElevation/ImageServer/exportImage?bbox=…&bboxSR=4326&imageSR=4326&size=128,128&format=tiff&pixelType=F32&interpolation=RSP_BilinearInterpolation&f=image` (30 tiles, ≈4 m pixels; the service serves the best available 3DEP source) | USGS 3DEP, public domain |

Derived: `data/world/world.json.gz` and `meta.json` are derivative databases of OSM data and must be shared under ODbL with the attribution above
(the app shows it bottom-right). The 3DEP-derived heightfield is public domain.
