# Mobile flight

Tap **Fly** beside **View** to enter first-person flight. Hold **↑** or **↓** to change altitude. Releasing the control, losing pointer capture or window focus, or leaving flight clears the vertical input. The joystick follows camera pitch, right-side drag aims, and **Run** boosts flight from 30 to 90 m/s. Exiting restores the preferred camera and terrain-following movement.

The mobile layout hides the desktop fly hint and uses safe-area insets for the movement controls. The iPhone fixture checked control spacing with the location, multiplayer HUD, and inspect panel visible at 390 × 844 and after rotation to 844 × 390.

## Verification

| Command | Result |
| --- | --- |
| `npm run build` | Passed |
| `npm run eval` | Passed all 14 checks |
| `npm run smoke` | Passed all 72 checks |
| `node scripts/doors-test.mjs` | Passed, 436 doors checked |
| `node scripts/trees-test.mjs` | Passed, 7,929 trees checked |
| `node scripts/terrain-test.mjs` | Passed |
| `npm run mp:test` | Passed all 9 checks |
| `npm run mobile:test` | Passed all 43 checks in headless Chrome |

Eval wrote its JSON to a temporary path via `UMD_EVAL_OUT`.
