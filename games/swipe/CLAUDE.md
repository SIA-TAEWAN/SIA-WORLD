# 시아스와이프 (games/swipe)

Game-specific notes. Repository-wide rules (deploy, SQL conventions, `shared/*.js`, adding a game) are in the root `CLAUDE.md`. Spec: `PRD.md`. Art: `ASSETS.md`.

## What it is

Single-player 4×4 number-merging puzzle with Threes! rules, portrait, drawn on canvas. Every tile moves one cell, 1+2=3, from 3 up equal numbers double, the run ends when no direction moves. The device plays; the `swipe-finish` Edge Function re-plays the direction log from the server's seed and records the score. Modes on top of the normal run: 오늘의 도전 (entry button hidden since 2026-12-10: `#dailyBtn` has class `daily-entry`, `shared/daily.js` `DAILY_ON` false — `docs/daily-and-leagues.md`; the code and SQL stay), 퍼즐 주간리그, 도전장, 하루 미션. Lobby group 퍼즐·전략, game id `swipe`, presence channel `swipe-lobby`.

## Folder map

| Path | What |
| --- | --- |
| `supabase/functions/_shared/swipe/` | Pure rules for browser and server (`src/rules.ts` re-exports them): `config.ts` (all numbers, `SWIPE_RULES`), `engine.ts`, `rng.ts` (seeded mulberry32), `verify.ts` (`verifyRun`, `parseLog`), `missions.ts` (daily-mission table + run stats) |
| `supabase/functions/swipe-finish/index.ts` | Edge Function: re-plays the log, calls `swipe_finish_verified` |
| `src/main.ts` | Boot: saved theme → login → presence / capacity check at the same time as state · themes · missions (dropped when the lobby is full) → `startApp` |
| `src/ui/app.ts` | Everything on screen: board canvas, drag preview, input queue, effects, result / pause / how-to, daily · league · duel runs |
| `src/ui/themes.ts` · `theme-data.ts` · `theme-shop.ts` | Theme drawing (`paintTile`, `decorateBoard`, `spiritOf`), ids + price, 🎨 dialog |
| `src/ui/art.ts` | Loads the current theme's tile sheet (`needArt`, `loadArt`, `onArt`), `drawTileArt` / `drawCellArt` |
| `src/ui/fx.ts` · `juice.ts` · `hint.ts` · `tiles.ts` · `logo.ts` | Particles and floating text · count-up / bump / confetti · `sameBump` tip · score tiles · home logo |
| `src/net/api.ts` | Server API + local API (`?local=1`), keep-before-finish and resend of unsent runs, request time limits, `LIMITS` |
| `src/net/world.ts` · `local.ts` | Shared modules loaded at runtime from `../../shared/` · dev flags |
| `src/bot.ts` · `scripts/bot.ts` | Autopilot (2-ply lookahead) and its spread report |
| `scripts/pg-check.ts` · `scripts/card.html` + `card.ts` | PGlite check · lobby card painter |
| `src/art/*.webp` · `spritecook-assets.json` | Theme art and its SpriteCook asset ids |

## Commands

- `npm run dev` — port **5304** (strict). `npm run build` = `tsc --noEmit && vite build`.
- `npm test` — `tests/engine.test.ts` (rules + bot games re-played by `verifyRun`), `api`, `sql` (SQL ↔ TS constants, themes), `daily`, `league`, `missions`, `hint`. Test timeout is 60 s in `vite.config.ts`.
- `npm run bot -- <runs> [noise]` — spread of score / moves / max tile.
- `npm run pgcheck -- <pg folder>` — runs every migration in PGlite and checks the swipe SQL (grants, start → finish with a bot run, too fast / too late / wrong score, rankings, themes). `<pg folder>` = a folder with `@electric-sql/pglite` ≥ 0.4 installed.
- Lobby card `shared/images/card-swipe.png`: `npm run dev`, open `/games/swipe/scripts/card.html?xmas=0`, screenshot the 640×400 canvas, then `python scripts/make-webp.py shared/images/card-swipe.png`.

## Dev URL flags

| Flag | Effect |
| --- | --- |
| `?local=1` | No login, no Supabase; records, themes, missions kept on the device (dev server or localhost only). No league, no duel |
| `&seed=123` | Fixed tile order |
| `&coins=500` | Local 해피코인 (theme buying) |
| `&big=1` | Start from `BIG_START` (384 · 192 · 96 · 48 …) to see bonus tiles and big-number effects |
| `&xmas=1` / `&xmas=0` | Season preview, read by `shared/season.js` (also `?season=`, `?special=`) |
| `?league=1` | From the lobby banner: opens the league confirm dialog; read once and removed from the URL (not in local mode) |
| `?duel=<id>` | From a 도전장 card: read and removed at the end of `startApp` (not in local mode) |

In local mode `window.__swipe` exposes `G`, `phase`, `log`, `texts`, `result`, `swipe(dir)`, `startRun()`.

## Server side

- Log = a string of `'0'`–`'3'` (up / right / down / left). `swipe-finish` rejects `rules !== SWIPE_RULES` with 409 `old rules`. Rejections are 4xx (the device drops the run); 5xx means the device keeps it and resends.
- **Bump `SWIPE_RULES`** (`config.ts`, now 1) whenever the same seed + log would give a different result. Mission stats and visuals do not need a bump.
- `_swipe_const` (`secPerMove` 0.05, `maxHours` 24) must equal `LIMITS` in `src/net/api.ts`; `_swipe_theme_ids` / `_swipe_theme_price` must equal `src/ui/theme-data.ts` (`tests/sql.test.ts`).

Latest definition of each SQL object (find it there before changing):

| Object | File |
| --- | --- |
| Tables (`swipe_runs`, `swipe_bests`, `swipe_weekly`, `swipe_owned_themes`, `swipe_theme_pick`), `_swipe_const`, `_swipe_week`, `swipe_themes` / `swipe_buy_theme` / `swipe_set_theme`, `_swipe_theme_ids` | `142_swipe.sql` |
| `_swipe_theme_price` (40) | `175_coin_discount.sql` |
| `swipe_start` (`_require_open`) | `189_require_open.sql` |
| `swipe_daily_start` | `20261207020549_daily_more_games.sql` |
| Daily 1st-place reward (`_daily_top_coins` 50) — **not paid for swipe**: `_daily_top_games()` is `running` only (`20261217031117_coin_economy_limits.sql`); `_daily_top_settle` is now `20261224234105_sec_coin_lock.sql` | `20261207020550_daily_top_reward.sql` |
| Mission table `_mission_const('swipe')` row (shared function) | `20261223080556_hduel.sql` (latest `_mission_const` today; grep before editing) |
| `puzzle_league_status` / `_board` / `_notices` | `20261207094056_puzzle_league.sql` |
| `puzzle_league_start` / `_forfeit`, `_pleague_stage` | `20261215051434_bls.sql` |
| `_pleague_settle` · `_pleague_games` | `20261224234105_sec_coin_lock.sql` · `20261224234106_sec_fruit_league.sql` |
| `swipe_finish_verified` (normal · daily · league · duel branches) | `20261210091849_duel.sql` |
| `swipe_state`, `swipe_ranking`, `swipe_weekly_ranking`, `swipe_weekly_last_top` (admins left out via `rank_profiles`) | `20261210133708_ranking_no_admin.sql` |

## Invariants and gotchas

- Rules are pure functions; all randomness through the seeded Rng. The next tile is drawn ahead (`state.next`, `nextHi` > 0 = bonus with its top value) so the preview and the server agree.
- A move that moves nothing is refused and is **not** logged.
- `swipe-finish` did not change for daily / league / duel: the run row (`daily`, `league`, `duel`) decides the branch inside `swipe_finish_verified`. Daily runs go only to `_daily_record` (no best / bestTile / weekly) but still pay the coin. Mission stats (`verifyRun` → `stats`) count for normal and daily runs, only when the claimed score equals the re-played one. League and duel runs give no best, coin, weekly rank or missions, and are recorded with the server's re-played score even if the device's differs.
- League and duel runs have no 처음부터 in the pause menu (one attempt). `best` / `weekBest` / `bestTile` are not copied from a league or duel finish.
- Spirit art and the spirit yard are imported straight from `games/pang` (`src/game/spirits.js`, `src/ui/scene.js`), not copied — a pang change shows up here; do not edit them for swipe.
- Shared modules (`auth`, `sound`, `puzzle-league.js`, `duel.js` …) are loaded at runtime through `src/net/world.ts`, never bundled.
- Theme art is optional: if an image is missing or late, the code-drawn `body` / `cell` / `page` of the theme shows and `onArt` redraws later. Themes are looks only and are bought per game.
- Polish pass (2026-12-28, screen only): `.wait` (style.css) puts a spinning ring on the button just pressed while the server answers — `pressedBtn` / `waitOn` in `app.ts` (start, 다시 하기, 랭킹, 테마; theme rows in `theme-shop.ts`). Pill buttons and ← HAPPY WORLD shrink on press. The result shows why the run ended and the points left to the best.
- Effects in `juice.ts` / `fx.ts` are presentation only and respect `prefers-reduced-motion`. Playwright: never put an endless transform animation on a clickable element (buttons do not animate their own transform).

## Ships together

- `_shared/swipe/` rule change + `SWIPE_RULES` bump + `swipe-finish` deploy + client build.
- `LIMITS` ↔ `_swipe_const`; `theme-data.ts` ↔ `_swipe_theme_ids` / `_swipe_theme_price`; `missions.ts` ↔ `_mission_const('swipe')` (new migration each time).
- A changed first screen or start button → update `swipe`'s `start` path in `e2e/tests/games.ts`.
