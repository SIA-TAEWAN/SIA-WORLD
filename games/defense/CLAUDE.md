# 시아디펜스 (games/defense)

Single-player tower defence. Yokai walk a road; the player places zodiac characters (towers) on slots to stop them. 12 regions × 5 stages + an endless mode + a daily challenge. Phaser 3 draws the board, the menus are DOM. Login required. Repository-wide rules (deploy, SQL conventions, `shared/*.js`, adding a game) are in the root `CLAUDE.md`. Spec: `PRD.md`. Art and sound: `ASSETS.md`.

## Folder map

| Path | What |
|---|---|
| `src/data/` | All numbers: `balance.ts`, `characters.ts` (13 towers), `enemies.ts`, `bosses.ts`, `regions.ts`, `stages.ts` (region 1 + types), `stages/r02~r12.ts` (generated), `endless.ts`, `growth.ts` |
| `src/game/` | Pure simulation, no DOM: `sim.ts`, `core.ts`, `towers.ts` (`ATTACKS`), `bosses.ts` (`BOSS_ACTS`), `rng.ts`, `progress.ts` (device copy of the server rules, `LIMITS`), `daily.ts`, `feats.ts`, `policy.ts` (balance bots) |
| `src/run/` | `run.ts` (fixed 1/60 s step loop, speed 1× / 2×), `devtools.ts` (`fillBench`) |
| `src/scenes/` | `GameScene.ts` (draws the state), `art.ts` (`ART_FILES` + code-drawn fallbacks) |
| `src/ui/` | DOM screens: `app.ts` (state, nav), `menus.ts`, `gameView.ts` (HUD, input, pause, coach), `result.ts`, `roster.ts`, `codex.ts`, `daily.ts`, `missions.ts` |
| `src/net/` | `api.ts` (RPC + local test API, `devSetup`), `pending.ts` (unsent results), `lobby.ts` · `capacity.ts` (presence, cap 30), `world.ts` (login, cat shop) |
| `scripts/` · `art/` | See Commands. `art/build.py` turns originals into `public/art/` |

## Commands

Run inside `games/defense`.

| Command | What |
|---|---|
| `npm run dev` | Vite on port **5293** (strict) |
| `npm test` | vitest (`tests/*.test.ts`, includes the SQL ↔ data comparison) |
| `npm run build` | `tsc --noEmit && vite build` |
| `npm run balance -- <runs> [towers\|stages\|levels\|chars\|endless\|journey] [region or stage id]` | Balance sweep in several processes, minutes long. No mode = all |
| `node node_modules/vite-node/vite-node.mjs scripts/gen-stages.ts 2 6` | Regenerate regions 2~6 into `src/data/stages/rNN.ts` (overwrites hand edits) |
| `node node_modules/vite-node/vite-node.mjs scripts/sql-stages.ts [sql file]` | Print the `_defense_stages` value rows, or write them into that file |
| `npx vite-node scripts/leaks.ts <region> [lv=12] [upg=5] [skill=normal] [runs=16]` | Which yokai leak in which wave |
| `python art/build.py` | Originals → `public/art/` |

## Test URLs

`?local=1` works only on the dev server or on localhost / 127.0.0.1 (`LOCAL_MODE` in `src/net/api.ts`). No login. Progress goes to `localStorage` (`siadefense:local`) under the same rules as the server (`createLocalApi`).

| Param (with `?local=1`) | Effect |
|---|---|
| `name=` | Test user name (8 chars) |
| `stage=3-2` · `region=5` · `stage=endless` | Skip the menus and start that stage. Ignores locks; the run is not saved |
| `lv=` (1~12) · `upg=` (0~5) | All characters / all upgrades at that level. Without `stage` they apply to runs started from the menu |
| `squad=rat,tiger` · `seed=` | Squad · fixed seed |
| `fresh=1` · `coins=` · `cleared=1-4` (`&stars=3`) · `unlock=1` | Seed the local profile |
| `ff=1` | Local API skips the time checks (too early · overlap), for fast-forwarded runs |
| `cat=0` · `cat=cond` | Cat locked with the condition met · not met (default: owned) |
| `lobbymax=2` | Shrink the presence cap |
| `day=YYYY-MM-DD` | Date of the daily challenge (otherwise the device clock) |

`window.__def` exists in local mode during a run: `{ run, game, slotAt(i), bench(enemies) }`. `bench` fills the board for frame timing (`run.perf`).

Other `localStorage` keys: `siadefense:pending:<uid>` (unsent results, max 5), `siadefense:squad:<uid>`, `siadefense:speed`.

## Server

No Edge Function. The server does **not** replay runs: `defense_finish` range-checks the device report. For that reason mission rewards are halved (5, bonus 10) and defense runs do not count toward the new-account reward lock. While that lock (`_reward_lock`) is set the account gets no per-run 해피코인 (`_grant_sia_coin`, games in `_coin_unverified_games()`) and 0 mission coins (`_mission_add` returns `locked: true`; the missions still count as done) — both latest in `20261224234105_sec_coin_lock.sql`.

Latest definition of each object (a later file wins):

| Object | File |
|---|---|
| tables `defense_profiles` · `defense_stages` · `defense_runs` · `defense_endless`; `_defense_stages` · `_defense_regions` · `_defense_level_costs` · `_defense_upgrades`; `defense_profile` · `defense_buy_upgrade`; every other `_defense_*` helper | `048_defense.sql` |
| `_defense_const` · `defense_now` | `060_defense_review.sql` |
| `_defense_extra_ids` · `defense_level_up` · `_cat_progress_defense` | `074_cat_defense.sql` |
| `defense_start` · `defense_daily_start` | `189_require_open.sql` |
| `defense_finish` | `20261217070734_defense_mission_time.sql` |
| views `defense_stage_ranking` · `defense_endless_ranking` | `20261210133708_ranking_no_admin.sql` |
| mission table `_mission_const('defense')` | `20261223080556_hduel.sql` (latest shared `_mission_const` — grep; halved pay `_mission_pay`: `20261217031117_coin_economy_limits.sql`) |

`_coin_min_sec` (defense = 60 s) and `_reward_lock` are shared functions that newer games redefine; grep for the latest file before touching them.

There is no rules-version constant. `tests/sql.test.ts` reads the files in its `FILES` list and compares them with the data files. When a new migration redefines a defense function, add it to `FILES`.

Missions: the table is `supabase/functions/_shared/defense/missions.ts` (stats `runs · clears · stars · star3 · kills · time`; stars = the server's `n_stars`). `defense_finish` adds only `counted` runs whose real elapsed time ≥ run time / 2 − 3 s, and returns top-level `missions`. Client: `src/ui/missions.ts`. Local mode keeps mission progress on the device.

## Invariants and gotchas

- **The simulation is deterministic.** Fixed step `TICK = 1/60`; speed only changes steps per real second. Randomness only through `makeRng(cfg.seed)`. Endless waves come from the wave number, no RNG. All input goes through `Run.cmd()` into `state.log`. `Math.random()` is allowed only in drawing code (`GameScene.ts`).
- **Drawing never changes the state.** Damage numbers, hit recoil, walk wobble, boss-kill bursts and camera shake (added 2026-12-24) read the state and keep their own `seen*` arrays. `prefers-reduced-motion` (`CALM`) removes shake and bursts.
- **Numbers live in two places.** `LIMITS` (`progress.ts`) = `_defense_const`. `LEVEL_COSTS` · `UPGRADES` (`growth.ts`), stage coins, region stars and unlocks, `EXTRA_PRICE` (cat 80) and `CAT_STAGE` (`3-5`) = SQL. `tests/sql.test.ts` fails when they drift. Never edit a pushed migration: redefine in a new file.
- **No per-stage start lives.** The server assumes 20 + the lives upgrade; a `lives` field on a stage fails the test.
- `defense_start` returns the run settings (start lives, upgrades, levels). The screen starts the run from those, not from the device profile.
- A result is stored in `pending` before it is sent. `openGame` uploads pending results first (waits at most 8 s) so the server's open-run cleanup (20 runs, 7 days) does not drop them. The server blocks a double upload with `already finished`.
- Every spawn of a stage wave must fall inside its 30 s (`tests/data.test.ts`).
- List a name in `ART_FILES` only when the file exists in `public/art/` (otherwise a 404 on every run). Art must be the same size as the code-drawn fallback.
- Keep `guardGl(game)` (`shared/gl-guard.js`): it restores canvas textures after a phone backgrounds the tab.
- **Loading / drawing (keep it this way).** The Phaser loop sleeps while the pause popup is up (`rest` / `unrest` in `gameView.ts`; the last frame stays on the canvas). Call `unrest()` before destroying the game: Phaser handles `destroy` on the next frame, so a sleeping game is never removed. `peek()` wakes it for 0.7 s on tab return or resize, and `guardGl`'s `onRestored` draws one frame. Start-up (`main.ts`): the profile (a read) and the open-character list are fetched during the capacity check; pending results are uploaded only after it, and an admin's `defense_profile` (it writes test coins) also waits. On tab return the profile is not re-asked within 30 s or during a run.
- First-timer coach, region 1 stages only: energy left unused for 5 s (`COACH_WAIT`) or a leak shows a hint in `#hint` and marks placeable cards (`.cards.nudge`, `coachTick`). Reason: placing once and waiting cannot clear 1-1 (bot 0/40).
- Playwright: an element with an endless `transform` animation is never "stable". Menu buttons have none. The in-run cards do bob (`card-bob`, under `.cards.pick` and `.cards.nudge`); pick characters with keys 1~5 in tests, and do not add such an animation to any other button.
- The 오늘의 고개 button on the main screen is hidden by `shared/theme.css` (`.daily-entry`). The mode still works; `shared/daily.js` says how to turn it back on.
- Code comments cite `PRD N장`; keep the chapter numbers (1~12) in `PRD.md`.
- Lobby: group 퍼즐·전략, channel `defense-lobby`. E2E start order: `e2e/tests/games.ts`.

## Ship together

- Stage data or coins: `src/data/stages*` + a new migration redefining `_defense_stages` (`scripts/sql-stages.ts`) + `FILES`.
- `_defense_const`: new migration + `LIMITS`.
- Mission table: `_shared/defense/missions.ts` + a migration for `_mission_const('defense')`.
- New art: `art/` original + `art/build.py` table + `public/art/` + `ART_FILES` + `spritecook-assets.json`.
