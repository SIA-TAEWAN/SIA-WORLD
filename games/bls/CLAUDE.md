# 시아블럭스와이프 (games/bls)

Only what is specific to this game. Repository-wide rules (deploy, SQL conventions, `shared/*.js`, adding a game) are in the root `CLAUDE.md`. Spec: `PRD.md`. Art: `ASSETS.md`.

One-player drag puzzle: drag a coloured pit (구덩이, 1–5 cells) over fluffs (솜뭉치) of its own colour until every numbered pit is full. Same frame as 시아상자 (`games/box`): no stage select, the server keeps one number per player (`bls_profiles.stage`), a cleared stage can't be replayed or skipped. No items, no timer, no way to lose — only undo (unlimited) and restart. Lobby id `bls`, group 퍼즐·전략.

## Folder map

| Path | What |
| --- | --- |
| `supabase/functions/_shared/bls/` | Rules and levels, shared by screen and server: `config.ts` (versions, caps, level characters), `engine.ts` (pure `stepIn` / `endMove` / `applyMove` / `replay`), `verify.ts` (`verifyRun`, throws `VerifyError`), `levels.ts` (200 levels, 10 per chapter), `missions.ts` |
| `src/rules.ts` | Re-exports the folder above |
| `src/net/api.ts` | The only server contract the screen uses (doc comment at the top; `LIMITS`); unsent clears are kept on the device and flushed later |
| `src/net/local.ts` | `?local=1` flags; `createLocalApi` runs the same `verifyRun` |
| `src/net/resume.ts` · `owed.ts` · `world.ts` | Unfinished stage log for [이어서] · unpaid 해피코인 · HAPPY WORLD login, lobby, league, sound |
| `src/ui/app.ts` | Screen, input, `TIPS`, result pop-up, league runs |
| `src/ui/art.ts` · `fx.ts` · `logo.ts` · `themes.ts` · `theme-shop.ts` · `theme-data.ts` | Canvas drawing, effects, logo, themes (ids and price in `theme-data.ts`) |
| `src/ui/par.ts` | The result's par line: the clear's drags against the level's `par` (pure) |
| `src/bot.ts` | Beam-search `solve` (gives `par`), `naiveRun` (novice bot) |
| `scripts/` | `levelgen.ts`, `solve.ts`, `sqlrows.ts`, `pg-check.ts`, `art.py`, previews `levels.html` · `card.html` |
| `tests/` | `engine` (level fingerprint), `sql` (level count, limits, themes vs. SQL), `api`, `league`, `missions`, `owed`, `par` |

## Commands

Dev port **5318** (`npm run dev`, served at `/games/bls/`; other paths serve the repo root like production).

| Command | Does |
| --- | --- |
| `npm test` · `npm run build` | vitest · `tsc --noEmit` + vite build |
| `npm run levels -- --pool <ch> <file> [count] [seed]` | Candidates for one chapter (run chapters in parallel) |
| `npm run levels -- --append <dir> <from ch> <to ch>` | Append chapters from `<dir>/ch<n>.json`; bumps `BLS_LEVELS` |
| `npm run levels -- --build <dir>` | Rebuild all levels from scratch — **never after release** |
| `npm run solve [-- <from> <to>]` | Re-solve levels, novice-bot drag counts |
| `npm run sqlrows` | Prints the SQL for `_bls_level_count()` |
| `npm run pgcheck -- <pg folder>` | All migrations on PGlite: state / start / finish / ranking / themes / grants |

Previews: `scripts/levels.html` (every level, click to play the solution), `scripts/card.html` (lobby card, see `ASSETS.md`).

## Dev / test URL

`?local=1` works only on the dev server or localhost. With it: `&stage=37` (start stage), `&coins=500`, `&reset=1` (wipe local progress), `&solve=1` (autoplay with the solver). `?league=1` (real mode) opens the league confirm dialog from the lobby banner. Season preview comes from `shared/season.js` (`?special=xmas`, old `?xmas=1`).

In local mode `window.__bls` exposes `G`, `phase`, `stage`, `result`, `moves`, `geo` (`S`, `ox`, `oy`), `play(move)`, `undo()`, `restart()`, `startRun`.

## Server

- Edge Function `bls-finish` replays the log of the player's current stage (or the test run's) with `verifyRun`, then calls `bls_finish_verified(user, run, stage, moves, log, stats)` (service role only).
- Log format: one token per drag, pit key + path, e.g. `0rrd3lu` (`logOf` / `parseMoves`). A drag that ends where it began and ate nothing is not recorded.
- `BLS_RULES` (now 1): bump when the same level + log gives a different result. `BLS_LEVELS` (now 1): bump when levels are appended (`--append` does it).
- Limits: `SEC_PER_MOVE` 0.15 s, 24 h per run — `config.ts` / `api.ts` `LIMITS` must equal SQL `_bls_const()` (`tests/sql.test.ts`). `LOG_CAP` 12000 characters, `MOVE_CAP` 1500 drags.

Latest SQL definitions:

| Object | Migration |
| --- | --- |
| Tables `bls_profiles`, `bls_runs`, `bls_weekly`, `bls_owned_themes`, `bls_theme_pick`; `bls_state`, `bls_start`, `bls_finish_verified`, `bls_claim_owed`, `_bls_pay_owed`, `_bls_const`, `_bls_level_count`, views `bls_ranking` / `bls_weekly_ranking`, `bls_weekly_last_top`, `bls_themes` / `bls_buy_theme` / `bls_set_theme`, `_bls_theme_ids` / `_bls_theme_price`, `game_open:bls` | `20261215051434_bls.sql` |
| Puzzle league (`_pleague_timed`, `_pleague_stage`, `_pleague_me`, `puzzle_league_start`, `puzzle_league_forfeit`), `lobby_feed` | `20261215051434_bls.sql` |
| `_pleague_games` (the league's game list) | `20261224234106_sec_fruit_league.sql` |
| `_mission_const` (bls row), `_weekend_games` (bls = 29) | `20261223080556_hduel.sql` |
| `_ach_firsts` | `20261225025137_lock_notice_firsts_disputes.sql` |

The shared functions in the last four rows are redefined whenever a game is added — `git grep` for the newest definition before copying one.

`bls_start(p_stage default null)`: only admins may pick a stage (= test run, not counted). It reuses an unfinished run of the same stage younger than 12 h. `bls_finish_verified` with `run` null = a stage the device opened after an unsent clear. Rankings exclude admins.

## Invariants and gotchas

- **Never edit or reorder a shipped level.** Append only, then a new migration that raises `_bls_level_count()` (`npm run sqlrows`). `tests/engine.test.ts` keeps a fingerprint of the levels, `tests/sql.test.ts` checks the count.
- The engine is pure and has no randomness; the server result must equal the screen's. Anything presentational (shake, flash, rings, `+1` / `×N` text, confetti, count-up, HUD bump — added 2026-12-24) lives in `app.ts` / `fx.ts` / `style.css` and must not touch the state or the log. `REDUCED` (prefers-reduced-motion) skips it.
- `par` = the solver's answer, an upper bound of the true minimum (every one of the 200 levels has one). Used by missions (`lean` ≤ 1.5 × par, `best` ≤ par), previews, and the cleared-stage popup's par line (2026-12-25, `src/ui/par.ts`): `기준 움직임 +N`, `🏅 기준 움직임 달성!`, or `🏅 기준보다 N번 적어요!` when the player beats it. That line is **display only** — nothing is sent, ranked or paid; its medal uses the mission `best` condition (`tests/par.test.ts`), and a league result does not show it.
- While a pit is held the state is stepped on a working copy; one undo step is kept per drag. The pit walks to the finger's target cell one `stepIn` at a time; the drawn position eases after the logic position.
- League runs are test runs with `league` set (timed, stage 11–100). Test runs do not count for progress, ranking, 해피코인 or missions.
- Art files fall back to code drawing when they fail to load; `artVersion()` is part of the static-board cache key.
- Start-up (`main.ts`): state, themes and missions are requested while the presence channel is being joined — but only when `pendingCount()` is 0. With an unsent clear `state()` uploads it first (a write), so it then waits for the capacity check.
- Playwright: a clickable element must not run an endless transform animation. The stuck hint pulses `.btn.nudge::after` (a ring), not the button; the drifting background is `body::after` with `pointer-events:none`.
- E2E start order is in `e2e/tests/games.ts` (`#startBtn`, `canvas#board`).

## Ship together

- Rule change: `_shared/bls/*` + `BLS_RULES` + deploy `bls-finish` + the game build.
- New levels: `levels.ts` + `BLS_LEVELS` + migration for `_bls_level_count()`.
- New theme: `theme-data.ts` + `themes.ts` + migration for `_bls_theme_ids` / `_bls_theme_price` (`tests/sql.test.ts`).
- Mission table change: `missions.ts` + migration redefining `_mission_const`.
