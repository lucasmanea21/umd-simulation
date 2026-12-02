# Campus live-world report

## What works

- The sim uses real New York time and updates the Sun, Moon, sky, fog, and surface lighting about every two seconds. Use `?t=HH:MM&day=wed` to freeze a local time or add `&tick=1` to advance it.
- At night, the sky shows procedural stars and a phase-shaded Moon when it is above the horizon. Lamp heads, ground pools, generic facade windows, and nearby landmark sashes glow through existing materials and batches. Smoke measured the night framebuffer at 31% of noon brightness from the same spawn view.
- The top-left label resolves named building footprints, nearby buildings, areas, and roads on a spatial grid at up to 4 Hz. The second line shows New York time. The label starts at McKeldin Mall and follows teleports.
- The local and remote students share a one-draw skinned model with an idle and speed-based walk/run gait. The default camera follows 4 m behind and 1.2 m above eye level, with terrain and footprint clearance. Press **V** or tap **View** to switch modes. The choice persists locally, and `?cam=fp|tp` sets the starting view. Fly mode uses first person and restores the selected view on exit. Inspection uses the camera ray, with the local student excluded.

## SwiftShader performance

Medium spawn at 1280 × 720, DPR 1 and render scale 0.85. The base is `ad789cd` and was measured before implementation. The regular eval still uses the real clock. The three dedicated runs use `day=wed`.

| Run | FPS | Draw calls | Triangles | Sun altitude |
|---|---:|---:|---:|---:|
| Base default | 3.0 | 76 | 122,652 | Fixed |
| Branch default | 4.0 | 78 | 123,220 | 22.8° |
| Branch noon, 12:00 | 5.3 | 78 | 123,220 | 29.0° |
| Branch rush, 17:15 | 5.7 | 78 | 123,220 | −6.0° |
| Branch night, 23:00 | 5.7 | 78 | 123,220 | −69.1° |

The noon run cleared the 2.7 FPS gate. It added two draw calls and 568 triangles. The short software-rendered samples vary with host load. Eval records NPC counts and runs the soft comparison when the NPC hook is present. The hook was absent on this branch.

## Verification

- `npm run build` and `npm run eval`
- `npm run smoke` (71 checks, including independent solar references, framebuffer probes, location, camera collision, and walk animation)
- `node scripts/doors-test.mjs`, `node scripts/trees-test.mjs`, and `node scripts/terrain-test.mjs`
- `npm run mp:test` (9 checks, including remote avatar motion and gait)
- `npm run mobile:test` (27 checks, including touch orbit, HUD layout, view switching, and camera preference)

## Limits and assumptions

Projected ground shadows are baked once and fade as the Sun moves or sets. Sessions started with a low Sun use contact shadows until reload, while high quality also follows the Sun with real-time daytime shadows. The orbit uses footprint collision, so modelled details outside the mapped footprint have approximate clearance. Kit sash glow is limited to near-detail batches. The Moon disc size, star pattern, lamps and window occupancy are artistic estimates. [Sources and assumptions](../SOURCES.md)
