# Campus live-world report

## What works

- The sim uses real New York time and updates the Sun, Moon, sky, fog, and surface lighting about every two seconds. Use `?t=HH:MM&day=wed` to freeze a local time or add `&tick=1` to advance it.
- At night, the sky shows procedural stars and a phase-shaded Moon when it is above the horizon. Lamp heads, ground pools, generic facade windows, and nearby landmark sashes glow through existing materials and batches. Smoke measured the night framebuffer at 25% of noon brightness from the same spawn view.
- The top-left label resolves named building footprints, nearby buildings, areas, and roads on a spatial grid at up to 4 Hz. The second line shows New York time. The label starts at McKeldin Mall and follows teleports.
- The local and remote students share a one-draw model with rigid limbs, an idle animation, and a speed-based walk/run gait. The default camera follows 4 m behind and 1.2 m above eye level, with terrain and footprint clearance. Press **V** or tap **View** to switch modes. The choice persists locally, and `?cam=fp|tp` sets the starting view. Fly mode uses first person and restores the selected view on exit. Inspection uses the camera ray, with the local student excluded.

## Performance follow-up

The supervisor reproduced a roughly 15% noon regression before the follow-up. In a separate diagnostic, the base rendered at 7.12 FPS in first person and 6.62 FPS when placed at the third-person camera pose. The avatar-hidden and cached-orbit probes each measured 5.75 FPS. Run-to-run variation makes either probe inconclusive on its own. Medium uses baked ground shadows.

- The student uses shared indexed geometry and rotates rigid limbs in its vertex shader with per-avatar sine and cosine values. The opaque mesh writes depth before the terrain.
- The orbit reuses its pose and collision result while the player and view are stationary and follow smoothing has settled.
- Daytime material variants exclude lamp, pool and window emission. The red-channel shadow map stays separate from the lamp mask, so daytime uses one ground-lighting lookup. A running-clock smoke test exercises the switch to night.
- The medium sky samples a 64 KiB cloud mask generated from its three-octave noise at load. Cloud projection, haze and lighting still follow the sky shader.

### Repeated medium-spawn comparison

Both builds used Chrome 156 with SwiftShader, a 1280 × 720 viewport, DPR 1 and render scale 0.85. The runs alternated base `ad789cd` with its default query and this branch at `?t=12:00&day=wed` with default third person. Each run used a fresh browser, a 5,000 ms settle period, and an 8,000 ms sample. Use `UMD_SAMPLE_MS`, `UMD_SETTLE_MS`, and `UMD_EVAL_SPAWN_ONLY=1` with `UMD_URL` to repeat the focused comparison against a prebuilt snapshot.

| Medium spawn | Samples (FPS) | Median FPS | Draw calls | Triangles |
|---|---|---:|---:|---:|
| Base default | 6.9, 7.6, 7.5 | 7.5 | 76 | 122,652 |
| Branch noon third person | 6.9, 7.0, 6.7 | 6.9 | 78 | 123,220 |

The noon median was **8.0% below base** and passed the 10% gate of 6.75 FPS. The branch added two draw calls and 568 triangles. A base browser closed before collecting run 2, which was restarted in the same position in the sequence. These are software-rendered samples.

The full eval's three-second samples reported 7.0 FPS at default medium spawn. The Wednesday noon, rush and night samples were 6.7, 7.0 and 6.3 FPS with solar altitudes of 29.0°, −6.0° and −69.1° respectively. All four samples used 78 calls and 123,220 triangles. NPC comparison activates when the NPC hook is present.

## Verification

- `npm run build` and `npm run eval`
- `npm run smoke` (72 checks, including independent solar references, framebuffer probes, the running-clock shader transition, location, camera collision, and walk animation)
- `node scripts/doors-test.mjs`, `node scripts/trees-test.mjs`, and `node scripts/terrain-test.mjs`
- `npm run mp:test` (9 checks, including remote avatar motion and gait)
- `npm run mobile:test` (27 checks, including touch orbit, HUD layout, view switching, and camera preference)

## Limits and assumptions

Projected ground shadows are baked once and fade as the Sun moves or sets. Sessions started with a low Sun use contact shadows until reload, while high quality also follows the Sun with real-time daytime shadows. The orbit uses footprint collision, so modelled details outside the mapped footprint have approximate clearance. Kit sash glow is limited to near-detail batches. The first clock transition into night may compile the night material variants. The Moon disc size, star pattern, lamps and window occupancy are artistic estimates. [Sources and assumptions](../SOURCES.md)
