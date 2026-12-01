# Georgian facade kit

`buildGeorgianBuilding(footprint, params)` returns a Three.js `Group` at local grade `y = 0`. The builder only depends on Three.js. Materials use shared, generated textures and work in both the browser and Node. The campus presets read their named landmark hints from the project dataset.

```ts
import { buildGeorgianBuilding } from './kit';
import { facadePresets } from './kit/presets';

const { footprint, params } = facadePresets.memorialChapel;
const chapel = buildGeorgianBuilding(footprint, params);
scene.add(chapel);
```

## Footprint and parameters

Pass `{ width, depth }` for a centered rectangle, or pass an ordered `Vector2[]` ring in metres. Each point represents `(x, z)`, with east at positive x and south at positive z. Either winding works. Convex footprints get a detailed facade. Concave rings get a brick volume, belt course and flat roof, with the fallback recorded in `group.userData.kitFallback`. Supply simple rings without holes or self-intersections. Degenerate rings produce an empty group.

| Parameters | Effect |
|---|---|
| `height`, `floors`, `floorHeight` | `height` sets wall height to the eaves. The roof and tower add to this height. If height is omitted, the builder uses floors times floor height, with defaults of 3 and 3.6 m. |
| `bays`, `windowSpacing`, `windowWidth`, `windowHeight`, `lintel` | Front bay count sets the spacing for the other elevations. Explicit spacing takes precedence. Storeys and bay widths constrain the window sizes. Lintels are flat by default and accept `'keystone'`. |
| `frontEdge`, `frontBearing` | Select a ring edge by zero-based index or by a north-based bearing in degrees. Bearing selection favors longer edges that face the heading. The longest edge is the default. |
| `brickColor`, `trimColor`, `brickBond`, `panes`, `shutters` | Hex palette overrides, running or Flemish bond, 6-over-6 or 12-over-12 sash, and optional green or black shutters. |
| `portico` | Set `{ columns: 2 \| 4 \| 6 }` and optionally set `order` (`doric` or `ionic`), `width`, `height`, `depth`, `stepRise`, `pediment` and `oculus`. Omit or set to false for a fanlight entrance. |
| `roofType`, `roofRise`, `dormers`, `chimneys` | Gable, hip or flat roof. Dormer count is per long slope of a suitable rectangle. Chimney count is per building. |
| `cupola` | Use `type` (`octagonal`, `square` or `steeple`), plus optional `roof`, `finish`, `height`, `width`, `weathervane`, `clock` and `offsetTowardFront`. |
| `balustrade`, `quoins`, `lod` | Optional perimeter balustrade and stone corner quoins. `'high'` is the default. `'low'` retains the textured mass and roof with at most two meshes for convex rings. |

Linear dimensions are in metres. Individual components are also exported, including `windowWall`, `beltCourse`, `dentilCornice`, `cornerQuoins`, `entrancePortico`, `columnedFront`, `roof`, `chimney`, `cupola`, `balustrade` and `fanlightDoor`. Wall parts face local +z. The standalone roof expects its long axis along x and starts at the eaves at y = 0.

The builder batches solid pieces by material and instances the sash planes. Dispose building geometries and call `dispose()` on their `InstancedMesh` objects when removing buildings. Call `disposeKit()` after all kit buildings are gone to release the shared materials and textures.

## Campus integration

1. Index `data/landmarks/landmarks.json` by typed OSM ID such as `way/23408799`. Match normalized names and aliases when an ID match is unavailable. Confirm the correct object and orientation before applying a facade to a name-only match.
2. Start with McKeldin Library, the Administration Building and Memorial Chapel. Project the matched exterior ring into local x/z metres, subtract an anchor for placement and pass the ring with `landmark.facadeHints` to the builder. Place the group at that anchor and at the building's terrain elevation. Set `height` from the world data if it represents the eaves, or subtract an estimated roof allowance from total height.
3. Replace the plain rendered building mesh while keeping the world feature ID, picking, collisions and height provenance. Keep the plain mass for records with null hints. Model nonbuilding landmarks with their own geometry.
4. Use building metadata and per-field sources in the inspect panel. Treat preset massing, target colors and many architectural dimensions as estimates. McKeldin's modeled cupola is a design approximation. The site's footprint and attached wings can require separate convex sections for detailed facades.

The headless check runs with `node docs/kit/check-presets.mjs`. It builds both LODs for each preset and checks geometry, estimated draw calls and bounds without a WebGL context. Run `node data/landmarks/validate.mjs` for the dataset.

## Bespoke pieces

`bespoke.ts` provides curtain walls for straight or faceted edges, a segmented barrel roof, and stepped stadium strips. Each accepts near or far detail. The landmark integration combines each model's pieces into a single vertex-colour batch per LOD using `batchFacade`. Distances follow the selected quality tier.
