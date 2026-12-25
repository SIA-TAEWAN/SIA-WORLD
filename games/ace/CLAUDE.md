# 시아에이스 (games/ace)

Game-specific notes. Repository-wide rules (deploy, SQL conventions, `shared/*.js`, adding a game) are in the root `CLAUDE.md`. Game spec: `PRD.md`. Art: `ASSETS.md`.

One-player vertical shooter (Phaser 3, 720×1280). 13 ships, 12 arcade stages with one continue, stage practice, boss rush, endless mode, difficulty 보통 / 어려움. The device plays the run; the server re-plays the recorded inputs and counts the result itself. A finished run can be watched again on the device from the same input log (다시 보기, viewer only).

## Folder map

| Path | What |
|---|---|
| `supabase/functions/_shared/ace/` | **The rules, once.** Shared with the `ace-finish` Edge Function |
| ↳ `sim.ts` | Fixed-step sim (1/60 s), pools `CAP`, circle collisions, `snapshot()` / `Sim.restore()` |
| ↳ `patterns.ts` · `ships.ts` · `bosses.ts` · `boss-parts.ts` · `waves.ts` | Bullet patterns, ship stats, bosses, turret/core positions (also read by `art/build.py`), wave types |
| ↳ `stages/stage<n>.ts` · `stages/index.ts` | Stage scripts, `RUSH_STAGE`, `ENDLESS_STAGE` |
| ↳ `dmath.ts` | Deterministic `sin` · `cos` · `atan2` · `hypot` |
| ↳ `replay.ts` | Input log format, `RunReplay`, `simOptions`, `ACE_RULES`, `SERVER` |
| ↳ `missions.ts` | Daily mission table, `missionStats`, `dailyShip` |
| `src/game/` · `src/data/` | Re-exports of the above, plus `data/looks.ts` (stage → enemy art set) and `game/progress.ts` (local progress, unlock rules) |
| `src/game/playback.ts` | Replay viewer, no Phaser / DOM: `Playback` (a finished run's chunks stepped one tick at a time over `RunReplay`: `open` · `advance` · `run`), `checkReplay` (headless check before showing) |
| `src/main.ts` | Menus, HUD, popups, settings, run start/end, the replay viewer section (`다시 보기`) |
| `src/scenes/StageScene.ts` · `art.ts` | Rendering, input, hit-stop, effects, the playback mode (`startPlayback` · `stopPlayback` · `playSkip`) · one runtime atlas (`art`) |
| `src/net/api.ts` · `chunks.ts` · `local.ts` · `world.ts` | Server API + `createLocalApi`, `ChunkSender`, `LOCAL_MODE`, HAPPY WORLD login/sound |

## Commands

Run in `games/ace`. Dev server: `npm run dev` → http://localhost:5301/games/ace/

| Command | What |
|---|---|
| `npm test` · `npm run build` | vitest · `tsc --noEmit` + Vite build |
| `npm run stages -- gen [n,n] \| check \| show <n>` | Generates stages 2–12 from the themes in `scripts/stages.ts`. Stage 1 is hand-made |
| `npm run balance [-- mid]` | Seconds each ship needs per boss. Must stay under the boss time limit (stage bosses 90 s, mid-bosses 40 s) |
| `npm run novice -- [runs] [ship]` | Human-like bots (decent · novice · clumsy) on arcade stages. Env: `STAGE=1,5,12`, `LV=novice`, `CONT=1`, `S1_BS=<stage-1 bullet speed>` |
| `npm run pgcheck -- <pg folder> [migrations folder]` | All migrations in PGlite (`npm i @electric-sql/pglite@0.4` in that folder), then start → re-play chunks → `ace_finish_verified` (unlock, record, coin, ranking, rejections, permissions) |
| `node --experimental-strip-types scripts/pg-ace-replay.ts <pg folder>` (repository root) | All migrations in PGlite, then the replay viewer RPCs: list contents and its limit of 3, chunks in `seq` order, anon / another user's run / unfinished run refused, runs with missing logs left out, nothing written |
| `python art/build.py` · `python art/make_card.py` | See `ASSETS.md` |

Tests: `replay.test.ts` (re-play equals live play, tampered logs rejected; ≈ 10–20 µs per step), `sql.test.ts` (TS constants equal SQL), `m3.test.ts` (stage files equal generator output), `missions.test.ts` (mission table equals SQL), `playback.test.ts` (the on-screen playback path equals `replayAll` across a stage change and a continue; `checkReplay` refusals), `replay-view.test.ts` (source scan: the viewer reaches no record / payout path; local replay list; `REPLAY_KEEP` equals the SQL limit).

## URL flags and debug handles

| Flag | Effect |
|---|---|
| `?local=1` | Test mode, dev server or localhost only. No login; records stay on the device; chunks are re-played with the same `replay.ts` (`createLocalApi`). Exposes the scene as `window.__ace`. The replay list (`지난 판 다시 보기`) is kept in memory only, so it is empty after a reload |
| `&all=1` | With `local`: everything unlocked (admins get this from the server). 고양이호 still needs to be owned |
| `&stage=<n>` | With `all`: arcade starts at stage n |
| `&at=<sec>` · `&power=<1-4>` | With `all`, **practice only**: skip ahead / set power |
| `&stress=1` | Bullet stress test (off in server runs) |
| `&fps=1` | FPS and bullet count chip |
| `&canvas=1` | Phaser Canvas renderer instead of WebGL |
| `&proto=1` | Practice runs use the old prototype wave script (`PROTO`) |

`window.ACE_ALL = true` (set before load) acts as offline + all open. `localStorage` keys: `ace:progress`, `ace:coach`, `ace:lite`, `ace:sens`, `sia:ace:bombSide`, `sia:ace:vibrate`.

## Server

- Edge Function `ace-finish` `{ rules, runId, seq, log, final }`: re-plays the chunk from `ace_runs.state` with `RunReplay`, then calls `ace_finish_verified` (service_role only).
- The device sends a chunk at each arcade stage clear, every `SERVER.cutTicks` (14,400 = 4 min) and at the end (`ChunkSender`: in order, with retries). One chunk holds at most `chunkTicks` 28,800.
- Practice never calls the server.
- Replay viewer (read-only RPCs, `authenticated` only, no `_require_open`): `ace_replay_list()` → my last 3 finished runs whose log rows are all still there `[{ id, mode, difficulty, ship, firstStage, daily, rules, result, finishedAt }]`; `ace_replay_get(p_run)` → one of them + `{ seed, chunks }` (chunks in `seq` order). Another user's, a missing or an unfinished run raises `no run`; missing log rows raise `no log`. Retention is unchanged: `ace_start` deletes the caller's runs older than 14 days and their logs go with them.

Latest definitions:

| Object | Migration |
|---|---|
| Tables `ace_profiles` · `ace_records` · `ace_runs`, `ace_state`, `_ace_ship_unlock`, `_ace_row` | `121_ace.sql` |
| `ace_runs` verify columns, `ace_run_logs` (14 days), `_ace_verify_const` | `180_ace_verify.sql` |
| `_ace_const` (only `catNeed` is still used) | `133_review_1130c.sql` |
| `ace_start` → `{ run, seed, rules }` | `189_require_open.sql` |
| `ace_finish_verified`, `ace_daily_today`, `ace_daily_start`, `_ace_daily_ship` | `20261208033418_ace_daily_missions.sql` |
| `_ace_rules()` (= 4) | `20261213005131_ace_rules4_patterns.sql` |
| View `ace_ranking` (admins excluded) | `20261210133708_ranking_no_admin.sql` |
| `ace_replay_list`, `ace_replay_get` (replay viewer, read-only) | `20261225061211_ace_replay.sql` |

Shared: the per-run coin goes through `_grant_sia_coin`; `_coin_min_sec('ace')` is 30 s. `_coin_min_sec` is redefined whenever a game is added, so find its latest definition with `git grep`.

`140_ace_no_easy.sql` removed 쉬움 on the server; the later `ace_start` keeps the check. The old trusting `ace_clear` / `ace_finish` were dropped in `180_ace_verify.sql`.

## Invariants

- **Determinism.** The sim must give bit-identical results on V8 (Chrome, Deno) and JavaScriptCore (Safari). In rules use only `dmath.ts`, never `Math.sin/cos/atan2/hypot/pow` or `**`. Randomness only through `Sim.rand()`. No time, no `Math.random`.
- Drag input is rounded to integer px (−127..127) by `StageScene.input_` (`quantize`) before it reaches the sim; the same value is logged.
- **Rules version.** Any change that gives a different result for the same inputs (sim, patterns, ships, bosses, stages) must bump `ACE_RULES` in `replay.ts` **and** `_ace_rules()` in a new migration, shipped together. Runs started on the old version are rejected with `old rules`.
- The mission table and `missionStats` do not affect results, so they need no rules bump.
- `MISSION_MIN_TICKS` = `SERVER.coinMinSec` × 60 = `_ace_verify_const.coinMinSec` × 60. Keep them equal.
- Stages 2–12: edit the theme in `scripts/stages.ts` and regenerate. Never edit the generated files.
- Dev shortcuts (`at`, `power`, `stress`) must stay out of server runs, or the re-play differs.
- Presentation never touches the sim. Hit-stop (`STOP` in `StageScene.ts`, 65–210 ms) only stops stepping the sim on screen. Hit glow `HIT_GLOW` = 6 steps is screen-side; the sim's own `flash` stays 3. HUD bump, confetti, boss bob and staged boss explosions (2026-12-24) are skipped in `lite`.
- `lite` (가벼운 화면) turns on from the pause menu, from `prefers-reduced-motion`, or automatically after 4 s under 45 fps.
- WebGL context restore (`Phaser.Renderer.Events.RESTORE_WEBGL`): code-drawn canvases may come back empty, so `StageScene.rebuildArt()` restarts the scene with `keepSim` and the same `Sim` and input log carry on. Check with Playwright: `WEBGL_lose_context.loseContext()`, clear the off-DOM 2D canvases, `restoreContext()`.
- The Phaser loop sleeps whenever the scene is paused (title, ship select, pause popup, result popups, first-run coach): `StageScene.setPaused(true)` draws one more frame and calls `game.loop.sleep()`; `setPaused(false)` and `remake()` (every scene restart: `restartWith()`, `rebuildArt()`, `stopPlayback()`) wake it. A scene restart needs a running loop. After a wake (`loop.resetDelta()`) Phaser caps each frame's delta at 16.7 ms for 120 frames (`TimeStep._coolDown`), so below 60 fps the sim runs slower than real time for a few seconds after every resume, in real runs and replays alike: when timing either with Playwright, wait until `game.loop._coolDown <= 0`.
- `syncState()` skips `ace_daily_today` while `DAILY_ON` is false (read at runtime by `dailyOn()` in `net/world.ts`; local mode still asks its local API).
- Start-up (`boot` in `main.ts`): the server state (reads only), the shared modules and the Jua font (waited at most 1.5 s) are fetched while the presence channel is being joined. Only read-only requests may start before the capacity check; anything that writes waits for it.
- First-run coach: `#coach` shows with the sim paused. The first pointerdown (window capture, so the same finger starts dragging) or key starts the run. The E2E start path is `button.mode.arcade` → `#goBtn` → `#coachGo`.
- Playwright: no endless transform animation on a clickable element. Buttons do not animate their own transform.
- The 오늘의 도전 entry is hidden in every game but 시아레이스 (`shared/daily.js` `DAILY_ON = false`, `.daily-entry` in `shared/theme.css`). The ace code and SQL stay.
- `public/art/floor-sea|cloud|castle|lava.png` and `item-clock.png` are imported at build time by 시아트래픽 (`games/traffic/src/ui/floors.ts`) and 시아산책 (`games/walk/src/assets.ts`). Do not delete the PNGs.
- Balance note (2026-12-10, `npm run novice`): easing stage 1 alone did not help novice bots, so no rule was changed.
- Every scene restart goes through `StageScene.remake()`: at most one restart is queued at a time, and `create()` skips a start whose settings changed while its art was loading (`gen` / `bootGen`). `keepSim` says whether the next `create()` keeps the current `Sim` (WebGL restore, closing a replay) or makes a new run (`restartWith`). Do not call `this.scene.restart()` anywhere else: two queued restarts run `create()` twice and the second one replaces the run.

### Replay viewer (다시 보기)

- **Never recorded.** Watching a run must not reach any record or payout path: no `over` / `clear` reporting, `sendPiece`, `endRun`, `finishRun`, `recordClear`, `saveProgress`, mission watch, coin, `localStorage` write. It holds by construction: the scene gets `PlaybackHooks` (no `over` / `clear` / `cut`), `update()` branches to `playUpdate()` before the input / log / result code, and the real-run functions in `main.ts` return on their first line while `replay` is set. `tests/replay-view.test.ts` pins all of it by scanning the two sections headed `다시 보기 (기록되지 않는다)` in `main.ts` and `StageScene.ts`: keep those header lines, and put new viewer code inside them.
- **Faithful or nothing.** `checkReplay` runs the chunks headlessly before anything is shown and refuses a log that is not of the current `ACE_RULES`, is incomplete (the run is still `playing`: a pause-menu quit sends no final chunk) or does not reproduce the stored result → `이 판은 다시 볼 수 없어요`. Rows of another rules version are listed disabled as `이전 버전`.
- Playback draws the `Sim` that `Playback.open()` hands over; the scene neither creates nor steps a `Sim` itself. Stage changes and the continue come from the log (`Playback.advance()` → `'stage'` / `'continue'`), with none of the real popups. Speed (1× · 2× · 4×) multiplies the frame delta, hit-stop included; `playSkip` fast-forwards headlessly to the next stage start.
- The just-finished run's chunks (`tape` → `lastRun` in `main.ts`) and the local API's replay list live in memory only. `showTitle()` drops `lastRun`; from the title the list comes from `api.replayList()`.
- `stopPlayback()` puts back the `Sim` and options that were on screen before (the finished run behind the result popup, or the title's idle run).
- `REPLAY_KEEP` (`src/net/api.ts`) equals the `limit` in `ace_replay_list` (checked by `replay-view.test.ts`).
- The viewer needed no rules change: `ACE_RULES` stays 4.

## Ship together

- Rule change: `_shared/ace/*` + `ACE_RULES` + new migration with `_ace_rules()` + deploy `ace-finish`.
- Mission or daily-ship change: `missions.ts` + SQL `_mission_const('ace')` / `_ace_daily_ship`.
- Server constant change: SQL `_ace_verify_const` / `_ace_const` + `SERVER` (`replay.ts`) / `VERIFY` · `LIMITS` (`src/net/api.ts`).
- Replay viewer: the client and `20261225061211_ace_replay.sql` (no Edge Function change). A change to the list size: SQL `limit` + `REPLAY_KEEP`.
