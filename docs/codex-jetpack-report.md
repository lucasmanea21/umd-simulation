# Campus jetpack

Hold **Space** on desktop or **Jet** on mobile to thrust. A tap makes a hop, and releasing lets momentum carry the player before gravity brings them down. The jetpack keeps the selected camera. **F** enables the original first-person noclip controls when the URL contains `?fly=1`.

A tank provides 6.5 seconds of active thrust. Fuel refills on terrain and roofs after a short cooldown. An empty tank requires a fresh press after recharging. The meter hides after two seconds fully fueled on the ground. Thrust tapers between 60 and 70 m above local terrain, and the player's feet stop at 80 m. The 30-second hold test reached 80 m and then landed. Hard landings reduce movement speed for about a quarter second.

Walking and jetting share footprint collision. The player can fly over a roof, land on it, or hit the underside of an elevated structure. Roof surfaces use flat footprint envelopes at estimated heights, so pitched roofs and small decorative features can differ from the collision surface.

WebSocket, WebRTC, and Nostr carry the optional binary jet flag in the pose. Each thrusting avatar shows one six-triangle flame, with geometry and material shared across avatars. The receiver clears the flame after about one second without a pose. The browser checks used the WebSocket server and a signature-verifying mock Nostr relay. Direct public WebRTC pairing remains unverified.

`window.__umdDebug.player.jet` exposes local fuel, vertical speed, thrust state, and altitude. `window.__mp.peers[i].jet` exposes each peer's current flag.

## Checks that passed

- `npm run build`, `npm run eval`, and `npm run smoke`
- `node scripts/doors-test.mjs`, `node scripts/trees-test.mjs`, and `node scripts/terrain-test.mjs`
- `npm run mp:test`, `npm run mobile:test`, and `npm run npc:test`

The full rendering eval passed with a 120-second load timeout. The preceding run timed out at the high tier.

## Medium-tier spawn performance

| SwiftShader measurement | FPS | Draw calls | Triangles |
|---|---:|---:|---:|
| Full eval, base `b554f43` | 5.3 | 81 | 125,831 |
| Full eval, jetpack rerun | 6.0 | 81 | 125,831 |
| Final 14-second pair, base | 5.1 | 81 | 125,689 |
| Final 14-second pair, jetpack | 4.9 | 81 | 125,689 |

The final matched pair was 3.9% below the base, within the 5% budget. Across three 14-second samples at Wednesday 16:33 in-game time, the base measured 1.3, 4.8, and 5.1 FPS, and the jetpack measured 4.9, 5.5, and 4.9 FPS. The medians were 4.8 and 4.9 FPS. Shared host load varied between runs.
