# 시아벌집 (games/hive)

Repository-wide rules are in the root `CLAUDE.md`. Spec: `PRD.md`. Art: `ASSETS.md`.

시아벌집 is a single-player, turn-based tactics puzzle on a hex board. Move one ally one cell; every foe around it becomes an ally; then one foe moves and takes back the allies around it. Turn every foe to win. Same frame as 시아상자 (`games/box`): no stage select, one number per player on the server (`hive_profiles.stage`), no replay or skip of a cleared stage. Lobby group 퍼즐·전략, `open: false` in `shared/games.js` (the owner opens it with `game_open:hive`).

## Folder map

| Path | What |
| --- | --- |
| `supabase/functions/_shared/hive/` | Rules and data for screen and server: `config.ts` (`HIVE_RULES`, `HIVE_LEVELS`, `MAX_W` 7, `MAX_H` 11, `SEC_PER_TURN`), `engine.ts` (pure `step` / `foeMove` / `isDanger`), `verify.ts` (`verifyRun` / `replay`), `levels.ts` (120 levels, 10 per chapter), `missions.ts` |
| `supabase/functions/hive-finish/` | Edge Function: replays the log, then calls `hive_finish_verified` |
| `src/rules.ts` | Re-exports the shared rules |
| `src/net/api.ts` | The only server contract the screen uses (`state` · `start` · `keep` · `finish` · `flush` · `pendingCount` · `claimOwed` · themes · missions · league); `LIMITS`; `createLocalApi` |
| `src/net/` others | `local.ts` flags · `resume.ts` unfinished-stage moves · `owed.ts` late coins · `world.ts` lobby/auth/sound |
| `src/ui/` | `app.ts` whole screen · `geom.ts` board geometry · `art.ts` art + fallbacks · `themes.ts` / `theme-data.ts` / `theme-shop.ts` · `fx.ts` · `logo.ts` · `par.ts` the result's minimum-turns line (pure, `tests/par.test.ts`) |
| `src/bot.ts` | Solver (`solve` BFS, `beamSolve`, `solveAny`, `nextMove`, `badMove`), lazily loaded |
| `scripts/` | `levelgen.ts`, `solve.ts`, `sqlrows.ts`, `pg-check.ts`, previews `levels.html` / `card.html` |
| `art/build.py`, `spritecook-assets.json` | Art pipeline (see `ASSETS.md`) |

## Commands (dev port 5317)

- `npm run dev` · `npm test` · `npm run build`
- `npm run levels -- <n> [--dry] [--pools <dir>]` — append n generated levels and bump `HIVE_LEVELS`. Late chapters are slow: build pools in parallel (`npm run levels -- --pool <ch> <dir>/ch<ch>.json [count] [seed]`), then `--pools <dir>`.
- `npm run solve [-- <from> <to>]` — re-solve, compare min turns, verify the solution.
- `npm run sqlrows` — prints the SQL for a new migration (`_hive_level_count()`).
- `npm run pgcheck -- <pg folder>` — all migrations on PGlite: state / start / finish / ranking / themes / grants (65 checks). `<pg folder>` is a folder with `@electric-sql/pglite` installed. Checks of the per-stage coin subtract the day's mission coins (`playCoins`): the day's missions differ by date, and on a day that picks 판 2개 깨기 the wallet gets 10 more at the second clear.
- Preview: `scripts/levels.html` (all levels, click to play the solution).

## Dev flags

`?local=1` works only on the dev server or localhost: no login, progress kept on the device, same `verifyRun`. No league in local mode.

| Flag | Effect |
| --- | --- |
| `&stage=37` | start from that stage |
| `&coins=500` | test 해피코인 (theme shop) |
| `&reset=1` | wipe local progress |
| `&solve=1` | solver autoplay |
| `&solve=lose` | autoplay that loses on purpose (`badMove`), to see the losing effects |
| `&xmas=1` | season decoration (`shared/season.js`) |
| `?league=1` | not local: set by the lobby banner, opens the league confirm popup |

Local mode also exposes `window.__hive` (`G`, `phase`, `stage`, `result`, `busy`, `center(i)`, `move(from, dir)`, `undo()`, `restart()`, `startRun`).

## Server

- `hive-finish` takes `{ rules, levels, runId | null, stage, log }`, replays the player's current stage (or the test/league run's stage) and calls `hive_finish_verified(user, run, stage, turns, log, stats)` (service role only). `runId` null = a stage the device opened after an unsent clear (timed from the last server-started run). Rejections are 4xx (the screen drops the record); server trouble is 5xx (the screen keeps it and resends in stage order).
- Log = my moves only, `'<cell><a-f>'` joined by commas, at most `maxTurns` moves. Undo is not in the log.
- **Bump `HIVE_RULES`** when the same level + log could give a different result (any foe-AI change counts). Old logs are then rejected (`old rules`).
- **Never edit or reorder a shipped level.** Only append with `npm run levels`, then add a migration from `npm run sqlrows`. `tests/sql.test.ts` checks the count, `tests/engine.test.ts` keeps a fingerprint of the shipped levels.
- Limits: elapsed ≥ turns × 0.3 s, run younger than 24 h. `LIMITS` (`api.ts`) = `SEC_PER_TURN` = SQL `_hive_const()`. `hive_start` reuses an unfinished run younger than 12 h (`REUSE_HOURS`).

Latest SQL definitions:

| Object | Migration |
| --- | --- |
| all `hive_*` tables, `hive_start`, `hive_finish_verified`, `_hive_const`, `_hive_level_count`, `_hive_pay_owed`, `hive_claim_owed`, theme functions, `game_open:hive`, `set_puzzle_league_game` | `20261208035024_hive.sql` |
| `hive_state`, `hive_weekly_last_top`, views `hive_ranking` / `hive_weekly_ranking` (admins excluded) | `20261210133708_ranking_no_admin.sql` |
| `_pleague_timed` · `_pleague_stage` (hive 11–120) · `_pleague_me` · `puzzle_league_start` · `puzzle_league_forfeit` · `pleague_weeks_game_check` | `20261215051434_bls.sql` |
| `_pleague_games` (the league's game list) | `20261224234106_sec_fruit_league.sql` |
| `_mission_const('hive')`, `_weekend_games` (hive ord 28) | `20261223080556_hduel.sql` |
| `_ach_firsts` (`hive_ranking` 1st = one 전체랭킹 point) | `20261225025137_lock_notice_firsts_disputes.sql` |
| `_ach_defs` (`hive10` · `hive60` · `hive120`) · `_ach_stats` (`hive_cleared`) | `20261225041238_hive_achievements.sql` |

The shared functions in the last five rows are redefined whole by each new game's migration: copy from the latest file, never from `hive.sql`.

Achievements (2026-12-25): three **title-only** ones — `hive10` 벌집 새싹 · `hive60` 벌집 전술가 · `hive120` 벌집 정복자 — on the stat `hive_cleared` = `hive_profiles.stage − 1` (the progress the server confirmed; test and league runs never move it). `check_achievements()` (lobby) only inserts into `user_achievements`; no 해피코인 anywhere on that path. Names, descriptions, titles and emoji are in `shared/achievements.js` (same ids; a `RECORDS` line shows 🐝 깬 판 on the profile). Check: `node --experimental-strip-types scripts/pg-hive-ach.ts <pg folder>` from the repository root (compares the wallet before and after, and the `_ach_stats` body with the previous definition). While the game is closed the lobby lists only achievements already earned.

## Invariants and gotchas

- Rules are pure and have no randomness. Foe-AI ties keep the first found: foe cell index (row × w + col), then direction order a–f (E, SE, SW, W, NW, NE). Odd rows are shifted half a cell right. Distance is straight hex distance, ignoring rocks and holes.
- `minTurns` is exact (BFS) on small boards and a beam-search upper bound on large ones. `maxTurns` = `minTurns × 2 + 4` for every level.
- Result par line (2026-12-25, `src/ui/par.ts`): the cleared-stage popup compares the clear's turns with `minTurns` — `최소 턴 +N`, `🏅 최소 턴 달성!`, or `🏅 최소 턴보다 N턴 빨라요!` when a large board's upper bound is beaten. **Display only**: nothing is sent, ranked or paid; the medal uses the mission stat `best`'s condition (turns ≤ `minTurns`). Normal results only (a league result shows its league record). It is not a hint: it appears after the clear and the hint rules (`HINT_UPTO`) are unchanged.
- Stage 2 can only be solved with a bait (step on a red cell on purpose). Its tip teaches that; do not reword it to "red = never".
- 💡 hint shows on stages ≤ `HINT_UPTO` (10) and never in league runs (they start at 11). Bait toast on stages ≤ `BAIT_UPTO` (5).
- Test runs (admin stage pick) and league runs (`hive_runs.league` set) give no progress, ranking, coin or mission count.
- Theme ids and price live in `src/ui/theme-data.ts` and SQL `_hive_theme_ids` / `_hive_theme_price`; cell colours live in `themes.ts` `THEMES` and `art/build.py` `THEMES`. Each pair must match.
- Character, foe and floor art is imported at build time from `games/twelve` · `card` · `village` · `defense`. Renaming or converting those files silently gives fallback drawings here.
- Sound effects borrow `box*` / `pang*` / `traffic*` from `shared/sound.js`. BGM: `shared/audio/bgm/hive/` `main.mp3`, `boss.mp3`.
- Effects (shake, flash, rings, text) are canvas-only and never touch rules state or the log. Shake is off under `prefers-reduced-motion`.
- Loading / drawing (keep it this way): a board covered by the pause / result / lost popup with no effect left is drawn once and then skipped (`frame` in `app.ts`) — anything that changes what is under the popup (size, art, theme) must set `needRedraw`; tab return does. The home picture is drawn about 20 times a second. Start-up (`main.ts`): state, themes and missions are requested while the presence channel is being joined, but only when `pendingCount()` is 0 — with an unsent clear `state()` uploads it first (a write), so it waits for the capacity check.
- Input is ignored while a turn animation plays (`busy`). Playwright: never put an endless transform animation on a clickable element.
- Code comments cite `PRD 2` (rules), `PRD 9` (progress and verification) and `PRD 13` (level making). Keep those section numbers in `PRD.md`.
- Write 해피코인 in every text shown to players (never 시아코인); code names such as `sia_coins` stay.

## Ships together

- Rules: `_shared/hive/*` + `HIVE_RULES` + `hive-finish` deploy + screen.
- Levels: `levels.ts` + `HIVE_LEVELS` + migration for `_hive_level_count()`.
- Limits: `SEC_PER_TURN` + SQL `_hive_const()`.
- Missions: `_shared/hive/missions.ts` + `_mission_const('hive')` in a new migration.
- Themes: `theme-data.ts` + `themes.ts` + SQL ids/price + art.
- Achievements: a new migration redefining `_ach_defs` / `_ach_stats` whole from their latest definitions + `shared/achievements.js` (same ids) + `scripts/pg-hive-ach.ts`.
