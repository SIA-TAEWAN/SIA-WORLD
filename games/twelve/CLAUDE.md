# 시아열두길 (games/twelve)

Game-specific notes. Repository-wide rules (deploy, SQL conventions, `shared/*.js`, adding a game) are in the root `CLAUDE.md`.
Spec: `PRD.md`. Art and sound: `ASSETS.md`. Server re-play details, PGlite check, where to add content, known issues: `NOTES.md` (read it before changing rules, balance or SQL).

## What it is

Single-player real-time action RPG, top-down, portrait (Vite + TypeScript + Phaser 3). 12 regions × 8 maps (8th = region boss) + final map `final` (12 keys), normal then hard mode (same maps, Lv66–99), an endless tower, gear, level 1–99, 12 zodiac heroes + cat. Combat is a fixed-step (1/60 s) deterministic simulation that runs on the device and is **re-played by the server** from the input log.

## Folder map

| Path | What |
| --- | --- |
| `supabase/functions/_shared/twelve/` | **All rules and data, one copy.** `sim.ts` (combat), `replay.ts`, `action.ts` (`ACTIONS`, `runAction`, `buildReply`), `progress.ts`, `drops.ts`, `rules.ts` (shop / smith / bag), `tower.ts`, `stars.ts`, `missions.ts`, `state-json.ts`, `dmath.ts`, `data/` (balance, economy, growth, regions, enemies, bosses, heroes, weapons, items, tower, acts, `maps.ts`, `maps/r01~r12.ts`, `maps/final.ts`, `maps/easy-par.ts`) |
| `supabase/functions/twelve-action/` | Edge Function: `{ action, args }` → `twelve_load` → `runAction` → `twelve_commit` |
| `src/game/*.ts`, `src/data/*.ts` | Re-exports of the shared files. Only `src/data/mapgen.ts` is real code (map generator) |
| `src/scenes/GameScene.ts`, `art.ts` | Rendering only (Phaser); `art.ts` holds `ART_FILES` and frame tables |
| `src/ui/app.ts` | Every screen. `playRun` is shared by maps (`startMap`) and tower floors (`playFloor`) |
| `src/ui/controls.ts`, `icons.ts`, `skin.ts` | Input, icon images, wooden-frame skin |
| `src/net/api.ts`, `upload.ts`, `local.ts` | Server / local API, chunk upload, dev flags |
| `tests/bot.ts` | Autopilot used by tests and the pace / tower / novice scripts |

## Commands (run in `games/twelve`)

| Command | What |
| --- | --- |
| `npm run dev` | Port **5297** → `http://localhost:5297/games/twelve/?local=1` |
| `npm test` | vitest (`--testTimeout=60000` in the script; this package does not use `scripts/vitest-load.ts`) |
| `npm run build` | `tsc --noEmit` + vite build |
| `npm run gen [region…]` | Regenerates `_shared/twelve/data/maps/rNN.ts` from `src/data/mapgen.ts` |
| `npm run pace` | Play-time / level curve with the autopilot (normal + hard, ~4 min). `-- 12` normal only, `-- weapons` compares weapons; more in the header of `scripts/pace.ts` |
| `npm run tower [-- seeds]` | How high the autopilot climbs the tower per level |
| `npm run novice` | Every normal map with the novice bot. `-- 1 2 5` = regions 1–2, 5 seeds. `-- par` rewrites `maps/easy-par.ts` |
| PGlite check | `npx vite-node scripts/pg-expect.ts > <pg>/expect.json` then `npx vite-node scripts/pg-action-check.ts -- <pg>` (setup in `NOTES.md`) |

Do not run `scripts/make-card.py` (old placeholder; it overwrites `shared/images/card-twelve.png`).

## Dev flags and debug handles

`?local=1` works only on the dev server or localhost: no login, saved on the device (`sia-twelve-local-v2`). Add-ons (`src/net/local.ts`):

- `&map=1-3` (or `final`) starts that map, `&lv=50` sets the level, `&god=1` is invincible.
- `&all=1` opens all maps and heroes, `&mode=hard` shows hard mode, `&hero=tiger` / `&weapon=bow` pick hero and weapon kind.

A run with any add-on is not saved. In local mode `window.__twelve` is the current `RunState` and `window.__twelveGame` the `Phaser.Game` (e.g. set `__twelve.phase = 'clear'` to end a run). Handy: `?local=1&map=1-8&god=1`.

## Server side

- Every server call goes through `twelve-action`. Actions (`ACTIONS` in `action.ts`): `state`, `set_mode`, `set_hero`, `start`, `run_chunk`, `finish`, `tower_start`, `tower_floor`, `tower_end`, `tower_run`, `equip`, `unequip`, `lock`, `claim`, `sell`, `scrap`, `enhance`, `buy`.
- A new action goes into `ACTIONS`, `call()` in `src/net/api.ts` and `scripts/pg-expect.ts`; SQL only if it touches money or new tables.
- **`TWELVE_REPLAY`** (`replay.ts`, now `2`): bump it whenever the same inputs give a different result (sim, map data, enemy / boss numbers, input packing). Runs started under another number get `'old version'` and the device reloads.
- SQL keeps only storage, permissions and money. No SQL copy of rules or balance exists.

| SQL object | Latest definition |
| --- | --- |
| Tables `twelve_profiles`, `twelve_items`, `twelve_maps`, `twelve_keys`, `twelve_pity`, `twelve_codex`, `twelve_tower`, `twelve_runs`, `twelve_tower_runs`; `game_open:twelve` | `078_twelve.sql` (+ `version` in 139, `sim jsonb` on both run tables in 184) |
| `twelve_load(user, run, tower)` | `189_require_open.sql` |
| `twelve_commit(user, version, t, state, grants, entry, missions)` | `20261208070358_twelve_missions.sql` |
| `_twelve_profile_init`, `_twelve_check_hero`, `_cat_progress_twelve` | `149_twelve_drop_old_rpcs.sql` |
| `_twelve_state_json` | `078_twelve.sql` |
| Views `twelve_level_ranking`, `twelve_tower_ranking` | `20261210133708_ranking_no_admin.sql` |
| `_mission_const('twelve')` row | shared `_mission_const` (latest `20261223080556_hduel.sql`) |

- 149 hard-codes a few rule values in SQL: starting bag 40, starting potions and items, max run time 3600 (overlap window), the hero list with join regions. `tests/sql.test.ts` compares them with `BAG`, `POTION.start`, `STARTER_ITEMS`, `LIMITS.maxTime`, `HEROES`. If one changes, redefine that function in a new migration.
- `twelve_commit`: optimistic lock on `twelve_profiles.version` (`'conflict'` → up to 4 retries), 해피코인 through `_grant_sia_coin` (ref = map run id, or `<tower run>:<floor>`), `_mark_play` (weekend event), `_mission_add('twelve')`, admin accounts reset to 10,000 coins / stones / 해피코인 on `state`.
- Run seeds never leave the server except the new run's seed returned by `start` / `tower_start`.

## Invariants and gotchas

- **Change rules and numbers only in `_shared/twelve/`.** Imports there use relative paths with `.ts` (Deno).
- **Determinism:** `sim.ts` must not call `Math.sin/cos/tan/atan*/hypot/exp/log/pow` — use `dmath.ts` (`dsin`, `dcos`, `datan2`, `dhypot`), so V8, JavaScriptCore and Deno agree bit for bit. No `Math.random` in the sim; environment effects depend on time and position only. Render-only state must never feed back into the sim.
- Juice (hit sparks, enemy gait, boss death blasts, pickup fly-in, number pop, result count-up, confetti) is render-only in `GameScene.ts` / `app.ts` and is skipped under `prefers-reduced-motion`.
- `final` is region 12, map no 9 in the data. Never use `regionOf(map.region).boss` directly — use `bossIdOf(map)`, `envOf(map)`, `homeRegionOf(map)`, `mapPar(map, mode)`.
- A tower floor is a `MapDef` with id `0-<floor>`; `mapOf('0-5')` is null. Do not call map functions (`mapReward`, `checkReport`) on tower rooms. Tower runs always use normal-mode rules.
- Tests that check mechanics build runs with `RunOpts.plain` (un-eased scale). Never pass it from the game or the server.
- Changing enemy HP / kinds or map pieces changes star times: run `npm run gen`, then `npm run novice -- par` (normal-mode par table), then bump `TWELVE_REPLAY`.
- `public/art/*.png` is imported at build time by other games (traffic, war, hive, walk, bubble, dodge, dungeon). Do not rename files or change cell layouts (`hero-<id>.png` is 5 × 3 cells of 192).
- `shared/ranking-dialog.js` copies region names in `TWELVE_REGIONS`; keep them in step with `regions.ts`. Game CSS classes must not collide with the dialog's (`.note`, `.tabs`, `.list`, `.modes`, `.subs`) — the HUD notice is `.hud-note` for that reason.
- Battle canvas height differs per device (720 × 1280–1600): in `GameScene` use `this.vh` and `camTargetY()`. Touch targets ≥ 44 px.
- Loading / drawing (2026-12-25): `GameScene.paused` is a setter — while paused, `update` draws one more frame and calls `game.loop.sleep()`. Anything that must redraw during a pause calls `scene.nudge(ms)` (it wakes the loop until then); un-pausing nudges by itself. In `closeGame` (`src/ui/app.ts`) `game.destroy(true)` is queued **first** and `game.loop.wake()` comes after it — woken first, the next `update` puts the loop back to sleep and the game is never destroyed. `guardGl`'s `onRestored` ticks one frame when the loop is asleep. `src/main.ts` starts `getApi` and `loadOwnedCharacters` (reads only) during the lobby-capacity wait; the profile read (it leaves an entry record) and the resend of kept results stay in `boot`, after the verdict.
- Playwright: never put an endless transform animation on a clickable element (the click never becomes stable). Buttons do not animate their own transform.
- A disabled button that should explain itself gets `off('<reason>')` (`src/ui/app.ts`) instead of a bare `disabled`: it adds `data-why`, CSS (`button:disabled[data-why]`) lets the tap fall through, and one document click listener finds the button by position and toasts the reason.

## Ships together

- Rules or data in `_shared/twelve/` → deploy `twelve-action` and the game build together; bump `TWELVE_REPLAY` if results change.
- Mission table (`missions.ts`) ↔ SQL `_mission_const('twelve')` (new migration) — `tests/missions.test.ts`, `tests/sql.test.ts`.
- New art: `ASSETS.md` (`tests/art.test.ts` checks `ART_FILES` against files and asset ids).
