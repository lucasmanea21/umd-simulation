# claude/chat — multiplayer text chat

Base: `origin/main` b554f43. Branch: `claude/chat`.

## What works

- **Room chat over every transport.** Each transport has `sendChat(text, msgId?)` and `onChat(listener)` (`src/net/transport.ts`). Events are `{id: sender session, msgId, name, text, at}`.
  - **WebRTC** (`src/net/rtc.ts`): its own Trystero action, `chat-v1`, separate from `pose-v2`. It uses the same session-to-peer binding as poses.
  - **Nostr relay** (`src/net/nostr-relay.ts`): signed events with their own ephemeral kind **24318** (poses use 24317), tag `x = umd-campus-sim/chat/<room>` and subscription `campus-chat`. They go to the same relays and get the same id, signature and time-window checks. A chat event is accepted only from a session whose pubkey is already bound by a verified pose. The subscription uses `since = now`, and events older than the join time are dropped, so there is no history.
  - **WS** (`src/net/ws.ts`, `server/mp.mjs`): new `['c', {t:'chat', id, text, name}]` message, broadcast to the sender's room only and never echoed back. The server strips control characters, clamps text to 200 characters and names to 24, and rate-limits each connection (500 ms gap, 10 per 10 s). `maxPayload` was raised from 512 to 2048 bytes for multi-byte text.
  - **Composite** (`src/net/composite.ts`): sends one `msgId` to both RTC and the relay. Receivers dedupe on `sender id + msgId`, so a line that arrives on both paths shows once.
- **Rules** (`src/chat/rules.ts`): text is trimmed, control characters, newlines and bidi overrides become one space, and lines are clamped to 200 characters. Empty lines are rejected. The sender limit is one line per 700 ms and 8 per 10 s; going over adds a local "Slow down…" line only. Receivers drop lines that are over 200 characters, badly shaped or have a bad id or name, and cap each sender at 10 lines per 10 s. Names come from the sender's name chip (latest pose name) and are checked with `cleanName`.
- **Escaping:** the log uses only `textContent` spans, and the bubble paints with canvas `fillText`. No `innerHTML` anywhere in chat.
- **UI** (`src/chat/index.ts`, `chat.css`):
  - **Enter** opens a one-line input at the bottom left. Enter sends and closes; Esc cancels.
  - While the input is open, `player.setBlocked(true)` is set and key events are stopped at the input, so W/A/S/D, Space, F, V, T, M, H and E do nothing.
  - Pointer lock is released while typing and requested again on close.
  - On touch layouts a 44 px 💬 button sits on the left under Places/Map, clear of the joystick and the Jet/View/Run area. It opens the same input with `enterkeyhint=send`. `visualViewport` lifts the input and log above an on-screen keyboard. On phones, opening chat closes the inspect panel so they never overlap.
  - The log shows at most 6 lines, which fade after about 9 s. They reappear while the input is open. The log has `pointer-events: none` and moves above the minimap when it is shown.
- **Speech bubbles** (`src/chat/bubble.ts`): one fixed 512×112 canvas texture sprite per avatar, created on first use and redrawn only when a new line arrives. Text is cut to 60 characters with an ellipsis and wraps to at most 2 lines. A bubble shows for about 5 s with a fade and is hidden beyond 60 m. `update()` allocates nothing. Remote avatars and your own avatar get one; in first person your own avatar, and so its bubble, is hidden.
- **Test hooks:**
  - `__umdDebug.chat = { log: [{name, text, self, system?}], send(text), open, openInput(), close(submit), receive(id, name, text), bubble }`.
  - `window.__mp.chat` counts received lines; the rest of `__mp` is unchanged.

## Controls

| Input | Action |
|---|---|
| Enter | open chat / send |
| Esc | cancel |
| 💬 (touch) | open chat; tap again to send |

Without multiplayer (`mp=off`) you still get a local echo.

## Tests (all run on the final build)

- `npm run build`: pass.
- `npm run mp:test`: 45 checks pass, up from 18 (27 new). New checks:
  - WS and relay delivery, each with a local echo shown once and no echo back.
  - Newline collapse, the sender's name, the 700 ms limit with its local "slow down", empty/whitespace rejection, the 200-character clamp and the 60-character bubble.
  - The escaping payload `<img src=x onerror=window.__pwned=1><b>hi</b>`: literal text in the log on both sides, no elements created, `__pwned` undefined, and the bubble drawn from a canvas carrying the literal string, on both own and remote avatars.
  - The receiver flood cap, and the rate-limited line never arriving.
  - Room isolation over WS and over the relay.
  - A raw-socket server test for the clamp, burst limit, control-character stripping and room-only delivery.
  - Relay kind and tag separated from poses.
  - Composite unit tests: a line arriving on both RTC and the relay shows once, and one msgId goes to both paths.
  - `readChat` rejection cases.
  - Default composite ↔ relay-only client, each way exactly once.
- `npm run mobile:test`: 48 checks pass. The overlap check now includes the chat button and the open input. New checks: the 💬 button is visible, at least 40 px and overlaps nothing; it opens a focused input in portrait and landscape; a typed line sends and shows; a received line shows as text; log lines never cover a control.
- `npm run smoke`: pass, 0 FAIL. New checks: Enter opens and focuses the input and blocks keys; held W, typed `wasd fvtmhe` and Space neither move the player nor toggle fly, camera, menus, help or minimap; Esc closes without sending; Enter sends literal markup as text; movement works again afterwards.
- `npm run npc:test`, `node scripts/doors-test.mjs`, `trees-test.mjs`, `terrain-test.mjs`, `npm run eval`: pass.

## Performance

SwiftShader, so these are relative numbers. Medium spawn, same machine and time, `UMD_EVAL_SPAWN_ONLY=1 mp=off`:

| | fps | draw calls | triangles | textures |
|---|---|---|---|---|
| base b554f43 | 6.7 / 7.7 / 7.7 | 82 | 125.8–126.1k | 15 |
| chat | 7.0 / 8.0 | 82–83 | 125.8–126.1k | 15 |

The full `npm run eval` with chat gave medium spawn 6.7–7.3 fps, 82–83 draw calls and about 126–127k triangles. The first base run gave 4.7 fps, 81 calls, 125.8k triangles and 14 textures, but it ran earlier in the day with the other agent loading the machine. The rerun above at the same time shows no difference. Draw calls and triangles move with NPC counts and time of day. Chat adds nothing until a line is shown, then one sprite and texture per talking avatar.

## Weak spots / not done

- Not tested on a real phone keyboard; the `visualViewport` lift is untested in emulation.
- WebRTC chat was not run end to end here (no ICE in the sandbox); the composite dedupe is unit-tested with fake transports and end-to-end over the relay.
- A chat line from a remote avatar beyond the nearest 50 shows in the log only, with no bubble.
- Re-locking the pointer after Esc may be refused by the browser because Esc is not a user gesture; one click captures it again.
- The help overlay text (`src/ui.ts`) does not mention Enter. It was left alone to avoid a merge conflict with the jetpack help changes; the README covers it.
- No moderation or profanity filter by design; chat is as public as poses on the public relays.
