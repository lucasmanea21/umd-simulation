# Campus multiplayer fallback

## Root cause

Both browsers used the same `main` room and Trystero app ID. The supervisor's live-site probe observed Nostr announcements and WebRTC offers and answers. The data channels never opened. The old ICE configuration supplied public STUN only, which left no relay candidates for networks that blocked direct ICE connectivity. Presence depended on an open data channel, so each browser showed `1 online`.

## Changes

- The default client runs Trystero WebRTC and a WebSocket-based Nostr pose transport concurrently. Both paths use the same per-tab session UUID. Presence deduplicates by that UUID, prefers RTC poses for two seconds after the last RTC update, and expires a silent session after 15 seconds. A signed relay goodbye removes a peer sooner.
- Pose events use NIP-01 kind `24317`, are scoped to a room tag and are signed with a fresh session key. The client verifies incoming IDs, signatures and poses. It connects through the existing WebSocket worker, publishes changed poses or two-second heartbeats to at most three relays per event, and backs off on relay rejections. Six relays from the successful probes form the pool. [Relay probe results](../SOURCES.md#multiplayer-services-and-protocol)
- Avatar interpolation follows recent per-peer sample gaps within a 125–500 ms range. The existing presence HUD needs no new controls. `window.__mp` reports the selected mode, each peer's pose source, the open pose relay count and the last pose relay error.
- The ICE config retains the prior Google and Cloudflare STUN servers and adds the requested freeTURN UDP, TCP and TLS endpoints. The existing WebSocket override and multiplayer-off mode remain available. `?mp=relay` and `?mp=rtc` select one path for diagnostics, and `?nostr=` selects a pose relay. [URL parameters](../README.md#url-parameters)

## Verification

Browser tests used `/usr/bin/google-chrome` 156 with SwiftShader. The multiplayer suite uses an in-process Nostr mock that independently checks event IDs and signatures before broadcasting to matching subscribers. Synthetic RTC peer events exercise dual-path deduplication and preference without ICE.

| Command | Result |
|---|---|
| `npm run build` | Passed TypeScript and Vite production build |
| `npm run eval` | All checks passed, including zero console or page errors |
| `npm run smoke` | 72 checks passed, including zero console errors. The first run alongside other tests timed out on the day-to-night transition. A standalone rerun passed. |
| `node scripts/doors-test.mjs` | 434 placements passed |
| `node scripts/trees-test.mjs` | 7,929 placements, zero failures |
| `node scripts/terrain-test.mjs` | 398,866 road and path vertices, zero out-of-tolerance vertices or open LOD seams |
| `npm run mp:test` | 18 checks passed, including zero console or page errors |
| `npm run mobile:test` | 43 checks passed, including zero console or page errors |
| `npm run npc:test` | 24 checks passed, including zero console errors. Medium-spawn median was 7.25 FPS with NPCs and 7.87 FPS with them off. |

Two independent Chrome instances using `?mp=relay` paired through real public Nostr relays on the built local preview. Both displayed `2 online` and rendered the other player's named avatar. On the final build the first avatar appeared **7.83 s** after navigation began. Both were visible after **8.43 s**, or **1.57 s** after both maps reported ready. The clients reported four and three open pose relays and zero console or page errors. An earlier run paired both sides in 4.51 s from navigation and 0.54 s after map readiness. Each run used a unique room. [Public browser probe](../scripts/mp-public-test.mjs)

## Bundle

Compared with a production build of `e8ada13`. Sizes are bytes. Gzip totals sum the separately compressed files.

| JavaScript | Baseline raw / gzip | Updated raw / gzip | Delta raw / gzip |
|---|---:|---:|---:|
| Lazy multiplayer entry | 5,843 / 2,861 | 6,942 / 3,342 | +1,099 / +481 |
| Default multiplayer files including the worker | 164,414 / 61,187 | 171,564 / 64,896 | +7,150 / +3,709 |
| Main entry | 1,436,441 / 382,625 | 1,436,441 / 382,628 | 0 / +3 |

The HTML loads the main JavaScript entry, and the multiplayer entry is reached by a dynamic import after the walk view is ready. Multiplayer-off mode skips that import.

## Unverified

- Real WebRTC data channels through TURN and carrier NAT remain unverified. The test box lacks UDP egress, and managed Chrome disables non-proxied WebRTC UDP. The requested freeTURN community development service can change or disappear. Google and Cloudflare public resolvers returned NXDOMAIN for `freeturn.net` on 2026-12-02, so the public fallback verified here is the Nostr pose transport. [freeTURN](https://freeturn.net/) · [Google DNS response](https://dns.google/resolve?name=freeturn.net&type=A)
- The verification used the branch's local production preview. The public Vercel deployment was outside this task's local commit workflow.
