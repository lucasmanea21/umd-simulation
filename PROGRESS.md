# UMD Campus – progress log

A living document, so any fresh session (including the half-hourly supervisor routine) can resume. Newest status first.
Times are America/New_York (ET).

## How the overnight run works
- **Repo:** `/home/box/agent-work/umd-campus` (main worktree, branch `main`). The origin is `lucasmanea21/umd-simulation`.
  Pushing uses the credential helper `/home/box/agent-work/git-cred-umd.sh`, which reads env `GITHUB_UMD_TOKEN`.
  Never print the token, never use the box's timetravel token, never `gh auth login`.
- **Git identity:** `Lucas Manea <77828455+lucasmanea21@users.noreply.github.com>` as author and committer, with no
  Co-Authored-By or other trailers. Every worktree has an uncommitted `.claude/settings.local.json` =
  `{"includeCoAuthoredBy": false}`, listed in `.git/info/exclude`.
- **One worktree and one branch per agent**, under `/home/box/agent-work/umd-wt/`. Logs are in `/home/box/agent-work/logs/`.
- **Claude Code (lead):** `cd <worktree> && CLAUDE_CODE_OAUTH_TOKEN=$(cat ~/.secrets/claude_code_oauth_token) nohup claude -p "$(cat <prompt>)" --dangerously-skip-permissions > <log> 2>&1 &`
- **Codex:** `cd <worktree> && nohup codex exec --dangerously-bypass-approvals-and-sandbox "$(cat <prompt>)" > <log> 2>&1 &`
- Task prompts are kept in `/home/box/agent-work/umd-prompts/` (outside the repo).
- **The supervisor, every 30 min:** checks whether each PID is alive (`ps -p <pid>`), tails each log, and runs `git log` on
  each branch. When an agent finishes and its branch is rebased on main, the supervisor runs `npm run build && npm run eval`
  in that worktree. If both pass, it merges into main with `--no-ff` or a fast-forward, pushes, and updates this file. Then
  it dispatches the next slice from the queue below in a new worktree and branch. Agents that die get relaunched with a
  "continue from PROGRESS.md and git log" prompt.
- Rules: no Vercel projects, no spending, no screenshots, and report only real test numbers.

## Running now
| Agent | Slice | Worktree | Branch | Log | PID | Started (ET) |
|---|---|---|---|---|---|---|
| Claude Code (lead) | 1+2 data pipeline + walkable base | /home/box/agent-work/umd-wt/claude-base | claude/slice1-2-pipeline-base | /home/box/agent-work/logs/claude-slice1-2.log (stream-json) | 303697 (wrapper 303686) | 2026-11-30 22:03 |
| Codex | 3 landmark data + Georgian facade kit | /home/box/agent-work/umd-wt/codex-landmarks | codex/landmarks-facade-kit | /home/box/agent-work/logs/codex-landmarks-kit.log | 303694 (wrapper 303687) | 2026-11-30 22:03 |

The prompts are in `/home/box/agent-work/umd-prompts/claude-slice1-2.md` and `codex-landmarks-kit.md`. Agents commit only
in their own branch, rebase on local `main` before finishing, and do not push. File ownership: Codex owns only
`data/landmarks/**`, `src/kit/**` and `docs/kit/**`, plus appends to SOURCES.md and PROGRESS.md. Claude owns everything else.
Expect PROGRESS.md/SOURCES.md merge conflicts. Resolve them by keeping both entries.

### (Resolved 22:24 ET) push to GitHub
The token is now present. git push to origin works and main tracks origin/main.
`GITHUB_UMD_TOKEN` is not set in the box environment, so `git push` fails ("Invalid username or token"). Main has the
scaffold commit (local only, not on origin yet). Everything is committed locally. The supervisor should retry
`git push -u origin main` (and merged work) each run and keep working locally until the token is present. Lucas needs to
provide the token. Also note: the repo answers anonymous `info/refs` with HTTP 200, so it looks **public** even though it was meant to be private.
Overpass from this box is flaky (TLS resets / 406 without a User-Agent). The pipeline prompt asks for retries, mirrors and a raw cache.

## Slice queue
1. **Data pipeline** (Claude, running): OSM Overpass + USGS 3DEP → compact committed world file `data/world/`.
2. **Walkable base** (Claude, same run as 1): true-scale footprints with heights (inferred values marked), roads,
   paths, terrain, instanced trees, water, WASD + mouse look + run, pointer lock, click-to-inspect with provenance,
   spawn on McKeldin Mall, H help, `?fps=1`, faint OSM attribution, merged geometry.
3. **Landmark data + Georgian facade kit** (Codex, running): `data/landmarks/*.json` (name, year built, what's inside,
   source URLs, Wikimedia Commons reference photos and licenses) plus SOURCES.md entries; `src/kit/` is a standalone procedural
   Georgian facade kit (red brick, white trim, columns, pediments, cupolas, multi-pane windows).
4. **Next: landmark integration** (Claude): apply `src/kit/` to the landmark buildings matched by OSM id or name
   (McKeldin Library, Main Administration, Memorial Chapel, Stamp Student Union, Hornbake, Clarice Smith,
   Testudo statue, the fountain, Xfinity Center, SECU Stadium…). Inspect panel shows landmark metadata and sources.
5. **Next: performance + LOD** (Codex or Claude): quality tiers, frustum/distance culling, chunking, a target of
   ≤ 300 draw calls at spawn, with eval numbers in PROGRESS.md.
6. **Next: street furniture and campus detail:** lampposts, benches, brick paths on the Mall, signage, parking lots,
   sports fields, building entrances.
7. **Next: polish:** sky and lighting, minimap, landmark teleport list, loading screen, mobile fallback message.

## Status log
- 2026-11-30 22:50 ET (supervisor): both agents alive and progressing (CPU time growing; Codex log resumed 22:30). Claude has a WIP commit f52a0c4 (pipeline + base, world file pending). Codex is writing data/landmarks with a validator. Nothing to merge yet.
- 2026-11-30 22:24 ET (supervisor): both agents alive. Claude log active; Codex log idle since 22:10 (no CPU growth). If it is still idle next run, relaunch it with a continue prompt. Push works now.
- 2026-11-30 ~22:05 ET: Scaffold committed on main (Vite + TS + Three.js placeholder scene, README, ARCHITECTURE,
  SOURCES, PROGRESS, `npm run eval`). The scaffold eval ran in headless Chrome with SwiftShader and passed: load 472 ms,
  0 console errors, 2 draw calls, 14 triangles, 60.3 fps.
- 2026-11-30 22:03 ET: Worktrees created and both agents launched (see Running now). Both CLIs are authenticated
  (Claude Code via the OAuth token file, Codex logged in with ChatGPT), and both were making tool calls within the first minute.
