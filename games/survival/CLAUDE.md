# 시아서바이벌 (games/survival)

Game-specific notes. Repository-wide rules (deploy, SQL conventions, `shared/*.js`, adding a game) are in the root `CLAUDE.md`. Spec: `PRD.md` (code comments cite its chapter numbers, e.g. "PRD 7장" — keep the numbering). Art and sound: `ASSETS.md`.

Single-player survival: one zodiac character, auto-firing weapons, move only. A run is 4 minutes on one of 4 maps (bosses at 1:20 · 2:40 · 4:00); modes are 4분 · 헬 · 무한 plus 하루 미션 and 오늘의 도전 (its entry button is hidden since 2026-12-10: class `daily-entry`, `shared/daily.js` `DAILY_ON` false — `docs/daily-and-leagues.md`; the code stays). Phaser 3, portrait 720×1280. The simulation runs on the device; the server only range-checks the reported result in SQL (no Edge Function, no replay).

## Folder map

| Path | What |
|---|---|
| `src/data/` | All numbers: `balance.ts` (`RUN_SEC`, `HELL`, `ENDLESS`, `LIMIT`, `CARD_WEIGHT`), `maps.ts` (spawns, swarms, bosses, hell tuning), enemies, bosses, weapons, passives, sets, evolutions, characters, upgrades, items |
| `src/game/` | Pure simulation (`sim.ts`, `core.ts`, `weapons.ts`, `bosses.ts`, `levelup.ts`, `terrain.ts`, `rng.ts`); `progress.ts` = out-of-run rules mirrored from SQL (`LIMITS`); `daily.ts`; `policy.ts` = bots |
| `src/net/` | `api.ts` (Supabase or local API, `LOCAL_MODE`, `devSetup`, `seedLocal`), `pending.ts` (unsent results), `lobby.ts` · `capacity.ts` (`LOBBY_MAX` 30), `channel.ts`, `characters.ts`, `daily.ts`, `made.ts`, `rank.ts`, `world.ts` |
| `src/scenes/` | `GameScene.ts` (drawing only), `art.ts` (`ART_FILES`, `TILE_FILES`, `ATLAS`, code-drawn fallbacks) |
| `src/ui/` | DOM screens: menus, `gameView.ts` (HUD, input, pause), result, `build.ts` (per-weapon damage table shared by pause + result), upgrade, codex, daily, missions, icons, sfx, music |
| `art/` | SpriteCook sources, `build.py`, `build_sheets.py`; ids in `spritecook-assets.json` |
| `supabase/functions/_shared/survival/missions.ts` | Daily-mission table (the only shared rules file) |

## Commands

Run inside `games/survival`. Dev server port **5292**.

| Command | What |
|---|---|
| `npm run dev` · `npm test` · `npm run build` | As everywhere. Vitest timeouts come from `scripts/vitest-load.ts` (no per-test timeouts) |
| `npm run balance -- <runs> [dps\|chars\|maps\|endless\|hell] [map,map]` | Balance sweep (`scripts/sweep.mjs` → `worker.ts`), one process per CPU core − 1 (max 12), minutes long |
| `npm run novice -- <runs> [novice\|normal\|idle]` | First-run feel: 강화 0, 들판, rat/ox/tiger (`scripts/novice.ts`) |
| `npx vite-node scripts/dps.ts` | Weapon DPS table only |
| `npx vite-node scripts/hist.ts [runs] [upg]` | When runs end, in 30 s buckets |

No `sqlrows` / PGlite check here: `tests/sql.test.ts` reads the migration files as text and compares tables and constants with `src/data` and `LIMITS`.

## Dev URL flags

`?local=1` works only on the dev server or localhost (`LOCAL_MODE` in `net/api.ts`): no login, profile kept on the device (`siasurvival:local`, missions `siasurvival:missions`). The rest need `?local=1`:

| Flag | Effect |
|---|---|
| `map=<field\|bamboo\|palace\|underworld>` + `char=<id>` | Both given → skip the menus and start that run |
| `mode=endless` · `mode=hell` | Run mode (default 4분) |
| `upg=<0–49>` | Permanent-upgrade preset (`presetUpgrades`); also applies to runs started from the menu |
| `t=<sec>` | Skip to that time (max 660; endless 1140). Level is estimated with `DEV_LEVEL_PER_SEC` |
| `seed=<n>` | Fixed run seed |
| `fresh=1` | Reset the local profile |
| `coins=<n>` | Set local 엽전 |
| `unlock=1` | Unlock every character and map |
| `cleared=<map,map>` | Mark those maps as cleared (opens their 헬 · 무한) |
| `name=<nick>` | Local nickname (8 chars) |
| `lobbymax=<n>` | Smaller lobby capacity, to see the "full" screen |
| `cat=0` · `cat=cond` | Cat locked · locked with the purchase condition not met (`net/api.ts`) |

`?debug=1` (any mode) shows a touch/pointer event box at the bottom left of the run. In local mode `window.__surv = { run, game, bench(enemies, projectiles) }` (`src/run/devtools.ts`); `bench` fills the screen for frame-time checks. 오늘의 도전 runs ignore `upg` / `t`.

## Server side (SQL only)

RPCs: `survival_profile` · `survival_start(map, character, mode)` · `survival_finish(...)` · `survival_buy_upgrade` · `survival_reset_upgrades` · `survival_unlock_character` · `survival_now`. Latest definition of each (later files win — check before changing):

| Object | Latest file |
|---|---|
| `survival_finish` | `20261217070733_survival_mission_time.sql` |
| `survival_start` | `189_require_open.sql` (shared file; 084 body + `_require_open('survival')`) |
| `survival_profile`, `_survival_profile_json`, `_survival_const`, table `survival_hell_records` | `055_survival_hell.sql` |
| `_survival_map_cleared` | `045_survival_review.sql` |
| `_survival_endless_coin_cap`, table `survival_endless_records` | `044_survival_endless.sql` |
| `_survival_codex_ids` | `110_survival_codex_passives.sql` |
| `_cat_progress_survival` | `073_cat_survival.sql` |
| `_survival_maps`, `_survival_upgrades`, `_survival_upgrade_cost`, `_survival_character_prices`, buy / reset / unlock RPCs, tables `survival_profiles` · `survival_records` · `survival_runs` | `038_survival.sql` |
| Views `survival_ranking` · `survival_endless_ranking` · `survival_hell_ranking` | `20261210133708_ranking_no_admin.sql` |

Shared functions with a `survival` branch are redefined by other games' migrations, so grep for the latest: `_coin_min_sec` (survival = 60 s between coins), `_grant_sia_coin`, `_mission_add` and `_coin_unverified_games` (all now `20261224234105_sec_coin_lock.sql`), `_mission_const` (now `20261223080556_hduel.sql`), `_mission_pay` (`20261217031117_coin_economy_limits.sql`).

There is no rules-version constant (nothing is replayed). What must match instead:

- `_survival_const` (SQL) ↔ `LIMITS` in `src/game/progress.ts`; `_survival_maps` / `_survival_upgrades` / `_survival_character_prices` / `_survival_endless_coin_cap` / `_survival_codex_ids` ↔ `src/data/*`; mission table ↔ `_shared/survival/missions.ts`. `tests/sql.test.ts` and `tests/missions.test.ts` assert this.
- A new migration that defines any `survival_*`, `_survival_*` or `_cat_progress_survival` function **must be added to `FILES` in `tests/sql.test.ts`** (a test fails otherwise). `189_require_open.sql` is handled separately there (`OPEN_FILE`).
- A weapon or passive id the server list does not know is dropped from the server codex. Put a new weapon in `DEVICE_CODEX` (`data/weapons.ts`, empty now) until a migration adds it to `_survival_codex_ids`.

## Invariants and gotchas

- The sim is a fixed 1/60 s tick with a seeded RNG (`game/rng.ts`). Speed ×2 only runs more ticks per frame, so the result does not depend on speed. `src/game` must stay free of DOM/Phaser — tests and bots run it headless.
- Per-weapon damage (2026-12-25): `hurtEnemy` (`game/core.ts`) adds each hit to `s.dmgByWeapon[weapon]` and `s.dmgDealt` — bookkeeping only (no RNG, no branch reads them; `tests/build.test.ts` runs a fixed seed with both counters broken and expects the same outcome). `game/build.ts` (`runBuild` → `damageShares` · `damageTotal` · `dmgText`) turns them into the table; a removed pre-evolution weapon's damage is merged into its evolved weapon. `ui/build.ts` `dmgTableHtml` draws it in the pause dialog (live) and on the result screen. `build` is never sent to the server or stashed (`build: undefined`). A new damage source must call `hurtEnemy` with a weapon number, or the "sums to total" test fails.
- `GameScene` and the "juice" (kill squash, sparks, boss chain explosion, shake, flash, damage-number pop; off or softer under `prefers-reduced-motion`) only draw. They must not touch sim state.
- Server time check: real elapsed ≥ `time / 2 − 15 s`; finished runs of one user may not overlap; 해피코인 needs 60 s survived **and** 60 s real time, and — because the server does not replay runs (survival is in `_coin_unverified_games()`) — `_grant_sia_coin` pays nothing while the account's new-account reward lock (`_reward_lock`: first 3 days or fewer than 10 finished plays of replayed games) is set; the run is still marked as played (`docs/economy.md`). A speed above ×2 would need SQL changes too (`max_speed`).
- Kill floor: `kills < (time − 120) × 1` → the run is not counted (no 엽전, record, unlock, codex, 해피코인) but is not "invalid". Client copy: `killFloor` in `progress.ts`.
- Results are stored on the device before sending (`net/pending.ts`) and re-sent before the next run, after the next success and on the next visit. `survival_start` keeps up to 5 unfinished runs for 7 days; do not make it delete them.
- `ART_FILES` / `ICON_FILES` list only files that exist (a missing name is a 404 on every run; `tests/icons.test.ts` checks icons). Atlas frame names equal the code-drawn texture names, so `GameScene.setTex` falls back by itself.
- 오늘의 도전 (hidden, see the top): conditions come only from the server date string (`dailyChallenge`); `dailySeed` must equal `shared/daily.js` (`tests/daily.test.ts`). The 엽전 multiplier is 1 on both sides (`DAILY_COIN_MUL`).
- 하루 미션 pays half (5 / bonus 10, `_mission_pay`) because the server does not replay runs, and 0 while the reward lock is set (`_mission_add` returns `locked: true`; the mission still counts as cleared); `survival_finish` counts only accepted runs and returns top-level `missions`.
- First-run help: when only 들판 is open and its 헬 · 무한 are locked, the character screen starts the run directly (`nothingToPick` in `ui/menus.ts`). The E2E start path is `#go` → `#next` (`e2e/tests/games.ts`) — update it if that screen changes.
- Admin accounts (`profiles.is_admin`) get 엽전 and 해피코인 set to 10,000 on every `survival_profile` call (test aid, 055).
- Loading (2026-12-25, `src/main.ts`): `refreshOwned(false)` (owned characters) starts right after login beside `getApi`, and the first screen waits for it at most 4 s (a late answer repaints). `loadProfile` (a read) runs while the lobby-capacity check runs; `api.resend()` of kept results runs only after the check passed and after the read profile is set (not awaited by the first screen; each sent run's newer profile arrives through `api.onProfile`, and the mission card is re-read when something was sent) — nothing is uploaded for a player the full lobby turns away. On returning to the tab the owned list is re-read at most once per 30 s and never while a run is on screen (`#app canvas`).
- Polish pass 2026-12-28 (same list as the Elemental games): press reactions on `.bar .back`, `.seg button`, `.char`, `.map`, `.mode` (`:active` only, closed cards excepted); 설정 has a [다시 보기] row that removes `siasurvival:howto` (the `HOWTO_KEY` of `ui/gameView.ts`), so the first-run move hint shows again in the next run.
- Playwright: never put an endless transform animation on a clickable element (the click never becomes "stable"). Keep the looping animations in `style.css` on images and badges, not on buttons.

## Ship together

- A change to validation numbers, maps, upgrade table, character prices, endless coin caps, codex ids or missions: client data + a new migration + the `FILES` list in `tests/sql.test.ts`, in one push.
- A new selectable character: also the `_check_character` / `shared/characters.js` steps in `docs/client.md` and `docs/new-game.md`.
