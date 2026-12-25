# 시아에이스 (games/ace)

Game-specific notes. Repository-wide rules (deploy, SQL conventions, `shared/*.js`, adding a game) are in the root `CLAUDE.md`. Game spec: `PRD.md`. Art: `ASSETS.md`.

One-player vertical shooter (Phaser 3, 720×1280). 13 ships, 12 arcade stages with one continue, stage practice, boss rush, endless mode, difficulty 보통 / 어려움. The device plays the run; the server re-plays the recorded inputs and counts the result itself.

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
| `src/main.ts` | Menus, HUD, popups, settings, run start/end |
| `src/scenes/StageScene.ts` · `art.ts` | Rendering, input, hit-stop, effects · one runtime atlas (`art`) |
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
| `python art/build.py` · `python art/make_card.py` | See `ASSETS.md` |

Tests: `replay.test.ts` (re-play equals live play, tampered logs rejected; ≈ 10–20 µs per step), `sql.test.ts` (TS constants equal SQL), `m3.test.ts` (stage files equal generator output), `missions.test.ts` (mission table equals SQL).

## URL flags and debug handles

| Flag | Effect |
|---|---|
| `?local=1` | Test mode, dev server or localhost only. No login; records stay on the device; chunks are re-played with the same `replay.ts` (`createLocalApi`). Exposes the scene as `window.__ace` |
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
- The Phaser loop sleeps whenever the scene is paused (title, ship select, pause popup, result popups, first-run coach): `StageScene.setPaused(true)` draws one more frame and calls `game.loop.sleep()`; `setPaused(false)`, `restartWith()` and `rebuildArt()` wake it. A scene restart needs a running loop, so wake before any new `scene.restart()`.
- `syncState()` skips `ace_daily_today` while `DAILY_ON` is false (read at runtime by `dailyOn()` in `net/world.ts`; local mode still asks its local API).
- Start-up (`boot` in `main.ts`): the server state (reads only), the shared modules and the Jua font (waited at most 1.5 s) are fetched while the presence channel is being joined. Only read-only requests may start before the capacity check; anything that writes waits for it.
- First-run coach: `#coach` shows with the sim paused. The first pointerdown (window capture, so the same finger starts dragging) or key starts the run. The E2E start path is `button.mode.arcade` → `#goBtn` → `#coachGo`.
- Playwright: no endless transform animation on a clickable element. Buttons do not animate their own transform.
- The 오늘의 도전 entry is hidden in every game but 시아레이스 (`shared/daily.js` `DAILY_ON = false`, `.daily-entry` in `shared/theme.css`). The ace code and SQL stay.
- `public/art/floor-sea|cloud|castle|lava.png` and `item-clock.png` are imported at build time by 시아트래픽 (`games/traffic/src/ui/floors.ts`) and 시아산책 (`games/walk/src/assets.ts`). Do not delete the PNGs.
- Balance note (2026-12-10, `npm run novice`): easing stage 1 alone did not help novice bots, so no rule was changed.

## Ship together

- Rule change: `_shared/ace/*` + `ACE_RULES` + new migration with `_ace_rules()` + deploy `ace-finish`.
- Mission or daily-ship change: `missions.ts` + SQL `_mission_const('ace')` / `_ace_daily_ship`.
- Server constant change: SQL `_ace_verify_const` / `_ace_const` + `SERVER` (`replay.ts`) / `VERIFY` · `LIMITS` (`src/net/api.ts`).
