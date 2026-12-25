# 시아의탑 (games/tower)

Game-specific notes. Repository-wide rules (deploy, SQL conventions, `shared/*.js`, adding a game) are in the root `CLAUDE.md`. Spec: `PRD.md`. Art: `ASSETS.md`.

## What it is

One-player top-view pixel action RPG (Phaser 3.90). Make a character, climb floors 1–100 in ten 10-floor zones, collect 16 orbs (skills), beat the zone bosses and make a wish on floor 100. Game id `tower`, lobby group 모험·RPG, default `open: false` (the admin opens it in the lobby).

## Folder map

| Path | What |
|---|---|
| `supabase/functions/_shared/tower/` | **All rules, once.** `sim.ts` (fixed 1/60 s floor simulation), `floorgen.ts`, `progress.ts` (save shape, clear, death, shop, orbs), `replay.ts` (`Recorder`, `verifyRun`, `TOWER_RULES`), `rng.ts`, `dmath.ts`, `missions.ts`, `data/*.ts` (floors, rooms, enemies, orbs, items, growth) |
| `supabase/functions/tower-finish/` | Edge Function: re-plays one floor's input log and stores the result |
| `src/game/*.ts`, `src/data/index.ts` | Re-export the shared rules only (typed loaders) |
| `src/net/api.ts` | `begin` / `finish` client, one pending log in localStorage, the local API for `?local=1` |
| `src/net/local.ts` | `LOCAL_MODE` and the dev URL flags |
| `src/ui/app.ts` | Screens, HUD, menu, shop, ending; menu / shop actions go through `Recorder.cmd` |
| `src/ui/controls.ts`, `preview.ts`, `music.ts` | Keys + touch, character preview canvas, BGM (`playBgm('tower', …)`) |
| `src/scenes/GameScene.ts` | Phaser drawing of the sim state, effects |
| `src/art/` | `sheets.ts` (specs + code-drawn fallback art), `load.ts` (files, 2-head conversion), `fresh.ts` (rebuilds blanked cache canvases) |
| `art/` | Python art pipeline (see `ASSETS.md`) |
| `tests/` | vitest. Helpers: `bot.ts` (autopilot), `arena.ts` (empty test room), `start.ts` (checkpoint states), `reach.ts` (reachability) |

## Commands

```bash
npm run dev      # port 5298 → http://localhost:5298/games/tower/?local=1
npm test         # vitest (locally the bot climbs run too: several minutes)
npm run build    # tsc --noEmit && vite build
npm run bot   -- <seeds> [last floor] [first seed] [start checkpoint]         # scripts/bot-run.ts
npm run zones -- <seeds> <first seed> <zones> [novice|pro] [old|new] [boss]   # scripts/zone-run.ts
npm run pgcheck -- <pglite dir>                                               # scripts/pg-check.ts
```

- `bot`: per-floor time, level, coins. `zones`: time, damage taken, deaths per zone from its checkpoint (`novice` = never dodges, `old` = values before the 2026-12-10 easing, `boss` = boss floors only, chest-only supplies).
- `pgcheck`: all migrations in PGlite, then begin → bot floor → `tower_finish_verified`, too-fast, stale run, save, permissions. Needs `@electric-sql/pglite` ≥ 0.4 installed in `<pglite dir>` (not in the repo).
- The test timeout comes from `scripts/vitest-load.ts` (`TEST_TIMEOUT`); do not pass per-test timeouts.
- The slow bot files (`tests/bot.test.ts`, `tests/climb*.test.ts`, `tests/novice.test.ts`) are excluded on CI unless `SLOW_TESTS` is set (`vite.config.ts`). `ci.yml` / `deploy.yml` set it only when this package changed directly (a change under `_shared/tower/` or `tower-finish/` counts).

## Dev URL flags (`src/net/local.ts`, dev server / localhost only)

`?local=1` — no login, no Supabase, progress in localStorage `siatower:local`, the same `verifyRun` runs locally. Add:

| Flag | Meaning |
|---|---|
| `&reset=1` | wipe the local record, start at character creation |
| `&floor=<1-100>` | start on that floor (level and the earlier orbs are given) |
| `&lv=<1-99>` | level |
| `&god=1` | invincible |
| `&orbs=rat,ox` / `&orbs=all` | own these orbs (the first is equipped) |
| `&awaken=rat` / `&awaken=all` | awakened orbs |
| `&coins=<n>` `&shards=<n>` | 엽전, orb shards |
| `&ending=1` | ending screen, tower finished |

Console (local mode only): `__towerGame.scene.getScene('tower').run` is the sim state. Other localStorage keys: `siatower:pending2:<uid>` (unsent log), `siatower:tips` (first-floor tips shown).

## Server side

`tower_begin(p_floor)` opens a run (run number, server seed, `run_data` = progress at floor start). The device plays with a `Recorder`: per-tick input (joystick quantised to 1/20, run-length encoded) plus menu / shop actions as commands with their tick. At clear / death — or `save` when the menu or shop changed something mid-floor — it posts the log to `tower-finish`. That re-plays it with `verifyRun` from `run_data` + seed and calls `tower_finish_verified` (service_role only), which stores the progress and opens the next run. The device never sends progress numbers.

Latest definitions:

| Thing | Migration |
|---|---|
| table `tower_profiles`, `_tower_row`, `_tower_sia`, `_tower_int_ok`, `_tower_look_ok` | `104_tower.sql` (run columns: `181_tower_verify.sql`) |
| `tower_state()` | `106_tower_review.sql` |
| `tower_set_look(p_look)` | `107_review_1125.sql` |
| `_tower_look_price()` = 24 | `175_coin_discount.sql` |
| `tower_begin(p_floor)` | `189_require_open.sql` |
| `tower_finish_verified(…, p_stats)` | `20261208070357_tower_missions.sql` |
| `_tower_rules()` = 3 | `20261213005328_tower_rules_boss.sql` |
| view `tower_ranking` | `20261210133708_ranking_no_admin.sql` |

- `tower_save` no longer exists (dropped in 181).
- **Rules version**: `TOWER_RULES` in `replay.ts` = 3 and `_tower_rules()` = 3. Bump both (new migration) whenever the same log would give a different result. Open runs from old clients then get `old rules` (409): the device drops that floor's log, reloads the saved state and the floor starts over.
- Counting only (`countEvents`, `floorStats`, missions) is not a rules change.
- `tower_finish_verified` also grants the first-clear 해피코인 (ref `floor:<n>`, once per floor ever; a floor the grant limits skipped is paid on a later save) and, on clear / dead, calls `_mark_play(user, 'tower', 'run:<n>')` and adds the daily-mission stats `tower-finish` sent as `p_stats`.
- Daily missions: `_shared/tower/missions.ts`; its SQL copy is the `'tower'` row of the shared `_mission_const` (find the latest migration; keep both in step).

## Invariants and gotchas

- **Determinism.** Rules code must not use `Math.sin/cos/atan2/hypot/pow` or `**` (V8 and JavaScriptCore can differ in the last bit, and the replay drifts). Use `dmath.ts` (`sin`, `cos`, `atan2`, `hypot`, `ipow`, `dpow`). `+ - * /` and `Math.sqrt/floor/round/abs/min/max/sign` are fine. All randomness through the passed `Rng`. `tests/replay.test.ts` checks it.
- **Anything that changes run state mid-floor goes through `Recorder.cmd`** (equip, awaken, use item, buy). A direct mutation is not in the log and the server answers `bad log` (the exact replay reason is only in the `tower-finish` function log, not in the reply). The bot does the same (`Bot.act`).
- One floor's log holds at most `MAX_TICKS` (40 minutes of play).
- `too fast`: real time since the run opened must be at least `ticks / 60 × 0.95 − 2 s`.
- One open run per account: a second device or tab makes the first one's log `stale run`.
- Balance knobs are data (`data/growth.ts`, `floors.ts`, `enemies.ts`): `hurtMul`, `bossHurtMul`, `statusMul`, `clearBonusAt`, `runSpeed`, `floors.early`, `enemies.bossHp` (the ten `boss: true` enemies, not elites), `killExp` / `killCoins` / `packAtk`. Changing one is a rules change.
- Boss-room wedge (rules 3): for enemies the corner assist (`slide`) prefers the side the other axis is moving to; a blocked boss walks along the obstacle for `BOSS_DETOUR` 0.8 s (`bossChase`) and jabs within `jabReach`. `tests/bossnook.test.ts` guards it — run it after touching enemy movement.
- Bot climbs are chaotic: a last-bit change in the sim moves every later step, so a fixed seed can land on a different, equally valid run. When a climb test fails on one boss after such a change, try several seeds (`npm run bot`) before touching balance.
- Effects (sprite knock-back, pop-out damage numbers, rings, camera shake, fades, boss-down bursts — `GameScene.ts`, `shared/pixelfx.js`) are drawing only and never touch the sim. `prefers-reduced-motion` drops shake and flashes. The boss-floor result card waits `BOSS_SHOW_MS` for the bursts.
- An art file is loaded only if listed in `public/art/manifest.json`; a missing or wrong-size file falls back to the code-drawn art of the same name.
- New tile kinds go at the **end** of `TILE_ORDER` (`src/art/sheets.ts`).
- Loading / drawing (2026-12-25, `src/ui/app.ts`): `openMenu()` puts the Phaser loop to sleep (`game.loop.sleep()`). Keep its three partners: `setPaused(false)` wakes it; `leavePlay` calls `game.loop.wake()` **before** `game.destroy` (a sleeping loop never runs the destroy); the resize watcher and `guardGl`'s `onRestored` draw one frame with `game.loop.tick()` while it sleeps. A new pause overlay must go through `setPaused`. `src/main.ts` starts `getApi` + `state()` during the lobby-capacity wait, but skips that early `state()` when `api.pending()` (it would upload kept floor logs for a player who is then refused). `music.ts` plays `boss` as `main` (see `ASSETS.md`).
- E2E (Playwright): no endless transform animation on a clickable element (the click never becomes "stable"). Buttons do not animate their own transform.

## Ships together

- A `_shared/tower/**` change that alters replay results + `TOWER_RULES` + a new `_tower_rules()` migration + the client build.
- A new `tower-finish` argument or answer field + the SQL function that takes it + `src/net/api.ts`.
- New art files + `public/art/manifest.json`.
