# 시아블록 (games/block)

Game-specific notes. Repository-wide rules (deploy, SQL conventions, `shared/*.js`, adding a game) are in the root `CLAUDE.md`. Spec: `PRD.md`. Art: `ASSETS.md`.

One-player 8×8 block puzzle: drag three pieces onto the board, full rows / columns clear, no rotation, no undo. The run ends when no remaining piece fits. The device plays the run; the server re-plays the move log from its own seed and records the score. Lobby id `block`, group 퍼즐·전략, `open: false` by default (an admin opens it).

## Folder map

| Path | What |
| --- | --- |
| `supabase/functions/_shared/block/` | Pure rules shared with the server: `config.ts` (numbers, `BLOCK_RULES`), `shapes.ts` (29 shapes + weights), `engine.ts` (`newGame` · `place` · `replay`), `rng.ts` (mulberry32), `verify.ts` (`verifyRun`), `missions.ts` (daily mission pool + stats) |
| `supabase/functions/block-finish/` | Edge Function: re-plays the log, calls `block_finish_verified` |
| `src/main.ts` | Boot: login, presence (`block-lobby`), state / themes / missions, `?league=1` |
| `src/net/api.ts` · `local.ts` | Server API + local API (`createLocalApi`), pending-report resend; `?local=1` flags |
| `src/net/world.ts` | Runtime loaders for `shared/` modules (auth, sound, ranking, puzzle league, duel) |
| `src/ui/app.ts` | All screens, drag / keyboard input, canvas drawing, result popups |
| `src/ui/fx.ts` · `juice.ts` | Board text / particles; HUD count-up, bump, confetti (presentation only) |
| `src/ui/themes.ts` · `theme-data.ts` · `theme-shop.ts` · `tiles.ts` | Themes (looks only), ids / price, 🎨 dialog, tile cache |
| `src/ui/missions.ts` · `tip.ts` · `logo.ts` | Mission cards + in-play watch, first-run guide, home logo |
| `src/bot.ts`, `scripts/bot.ts` · `pg-check.ts` · `card.html` | Autopilot for balance; PGlite SQL check; lobby card drawing |

Spirit faces and the spirit yard are imported straight from `games/pang` (`src/game/spirits.js`, `src/ui/scene.js`). A pang change shows up here too.

## Commands

Dev port **5302** (`npm run dev`, served at `/games/block/`).

| Command | What |
| --- | --- |
| `npm test` | vitest: `engine` · `api` · `daily` · `league` · `missions` · `sql` (SQL text checks) |
| `npm run build` | `tsc --noEmit` + vite build |
| `npm run bot -- <runs> [noise]` | Autopilot score / length spread (defaults 100, 1) |
| `npm run pgcheck -- <PGlite folder> [migrations folder]` | Applies the migrations in PGlite, compares 120 days of mission picks with TS, runs the whole finish flow. Not in `npm test`; needs `@electric-sql/pglite` ≥ 0.4 there |

## Dev / test flags

- `?local=1` — no login, records only on this device (`localStorage 'siablock:local'`). Dev server or localhost only.
- `&seed=<n>` — fixed piece order. `&coins=<n>` — local 해피코인 (to test buying themes). Both only with `?local=1`.
- `?league=1` (lobby banner) — opens the league confirm dialog after boot, then is removed from the URL. Ignored in local mode.
- `?duel=<id>` (lobby 도전장 card) — read and removed at the end of `startApp`. Ignored in local mode.
- `window.__block` (local mode only): `G`, `phase`, `log`, `place(...)`, `startRun(...)`, `texts`, `result`, `missions`.
- `localStorage`: `sia:block:tip` (guide seen), `sia:block:vibe`, `sia:block:theme`, `siablock:pending:<uid>` (unsent reports, max 5).

## Server

Flow: `block_start()` → `{ run, seed }` → play on the device → `block-finish` `{ rules, runId, log: [slot,row,col][], score }` → `verifyRun(seed, log)` → `block_finish_verified` (service_role only). A score mismatch finishes the run with `verified: false` (no ranking, no coin, no missions). 4xx = rejected, the client drops the report; 5xx = the client keeps it and resends.

Bump `BLOCK_RULES` (`config.ts`) whenever the same seed + same moves could give a different result (scores, shapes, weights, Rng use, mercy rule). The server rejects other versions with `old rules`. Mission stats and `PlaceEvent` fields used only for display do not need a bump.

Latest definition of each SQL object:

| Object | Migration |
| --- | --- |
| Tables `block_runs` · `block_bests` · `block_weekly`, `_block_const` (0.3 s per move, 24 h), `_block_week` | `122_block.sql` |
| `block_start` (`_require_open`) | `189_require_open.sql` |
| `block_daily_start` | `20261207020549_daily_more_games.sql` |
| `block_finish_verified` | `20261210091849_duel.sql` |
| `block_state`, views `block_ranking` · `block_weekly_ranking`, `block_weekly_last_top` | `20261210133708_ranking_no_admin.sql` |
| `block_missions` table, `block_missions()`, `_block_mission_const` · `_block_fnv` · `_block_missions_of` · `_block_mission_view` | `20261207045257_block_daily_missions.sql` |
| `_block_mission_add` (all-games daily cap) | `20261217031117_coin_economy_limits.sql` |
| `block_owned_themes` · `block_theme_pick`, `block_themes` · `block_buy_theme` · `block_set_theme`, `_block_theme_ids` | `129_block_themes.sql` |
| `_block_theme_price` (40) | `175_coin_discount.sql` |

Per-run coin: `_coin_min_sec('block')` = 30 s (`docs/economy.md`, 해피코인 limits).

Modes inside `block_finish_verified`, in order: league run (`block_runs.league`) → only `_pleague_record`; duel run (`.duel`) → only `_duel_record`; daily run (`.daily`) → only `_daily_record` + coin; normal run → best / weekly / coin. Missions are added for every verified daily or normal run.

## Invariants and gotchas

- Rules are pure: state + move → new state, randomness only through the Rng state inside `BlockState`. Deno rules in `_shared/block`: relative imports with `.ts`.
- Mission pool exists twice: `MISSION_POOL` in `missions.ts` and JSON in SQL `_block_mission_const()`; picking is `fnv('block-mission:<day>:<tier>')` in TS and `_block_fnv` / `_block_missions_of` in SQL. Change both (`tests/missions.test.ts` compares the JSON, `pgcheck` compares the picks).
- Theme ids and price exist twice: `src/ui/theme-data.ts` and SQL `_block_theme_ids` / `_block_theme_price` (`tests/sql.test.ts`).
- Mission coins go straight into `wallets.sia_coins` (not `sia_coin_logs`); `_ach_stats` adds `block_missions.coins`.
- A league or duel run has no 처음부터 in the pause menu, no mission watch, no best / coin; its `res.best` / `weekBest` must not be copied into the home info. Leaving a league run uses the attempt with no record; leaving a duel run counts as 0 points after 3 h.
- 오늘의 도전 is hidden on every game except 시아레이스 since 2026-12-10 (`shared/daily.js` `DAILY_ON = false`, `shared/theme.css` `.daily-entry`). The button, SQL and tests stay; while hidden the day's 1st gets no reward for block (`_daily_top_games` = running only).
- Start-up (`main.ts`): state, themes and missions are requested while the presence channel is being joined. Only reads may start before the capacity check.
- Pictures fall back to code drawing when they fail to load. `onArt` clears the tile cache and `artVersion()` is part of the cells cache key in `app.ts` — keep both when adding pictures.
- Picture URLs: `new URL('../art/…', import.meta.url)` or a relative `url()` inside the CSS file. Do not put a relative URL into a CSS variable.
- Effects (2026-12-24: score count-up, bump, line sweep, landing pop, shake, confetti) are render-side only; `prefers-reduced-motion` turns most of them off. Confetti fires only after the server confirmed a new best.
- Polish pass (2026-12-28, screen only): `.wait` (style.css) puts a spinning ring on the button just pressed while the server answers — `pressedBtn` / `waitOn` in `app.ts` (start, 다시 하기, 랭킹, 테마; theme rows in `theme-shop.ts`). Pill buttons and ← HAPPY WORLD shrink on press. A drop that does not fit shows a one-line reason (at most 3 times per visit). The result shows why the run ended and the points left to the best.
- Playwright: never put an endless transform animation on a clickable element (the click never becomes stable). `.bump` runs once.

## Ships together

- `_shared/block/*` rule change → `BLOCK_RULES` bump + deploy of `block-finish` + the game build (same push).
- Mission pool / reward change → `missions.ts` + a new migration redefining `_block_mission_const`.
- New theme → `theme-data.ts`, `themes.ts`, pictures + `style.css` `body[data-theme=<id>]`, and a new migration for `_block_theme_ids`.
- SQL function change → copy its latest definition (table above) into a new migration; never edit an applied one.
