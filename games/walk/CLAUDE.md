# 시아산책 (games/walk)

Game-specific notes. Repository-wide rules (deploy, SQL conventions, `shared/*.js`, adding a game) are in the root `CLAUDE.md`. Spec: `PRD.md`. Art: `ASSETS.md`. Physics / chunk / level-generator detail: `NOTES.md` — read it before changing `config.ts`, `world.ts`, `sim.ts` or `scripts/levelgen.ts`.

시아산책 is a 1-player landscape side-scrolling jump game: 12 regions × 3 stages + 끝없는 산책 (endless). You walk at one speed and jump; jump height = how long the button is held; no air control. No Phaser: a pure integer fixed-tick simulation drawn on one Canvas 2D + DOM menus. The server re-plays the input log at the end of every run.

## Folder map

| Path | What |
|---|---|
| `supabase/functions/_shared/walk/` | Rules, shared by screen and server (re-exported by `src/rules.ts`) |
| `…/config.ts` | All numbers, `WALK_RULES`; **level format and input-log format in its top comment** |
| `…/world.ts` | Chunk builder (stages and endless), position functions `platAt` · `vineTip` · `emittedAt` · `yokaiAt` of tick `t` — the screen draws with the same functions |
| `…/sim.ts` | `createRun(stageDef \| { endless: true, seed })`, `step(run, bits, events?)` → `WalkEvent[]`, `MODE`, `RESULT` |
| `…/log.ts` · `verify.ts` | `LogWriter` / `encodeLog` / `decodeLog`; `verifyRun` |
| `…/levels/stages.ts` | 36 generated stages — never hand-edit |
| `…/missions.ts` · `rng.ts` | Daily-mission table + `runStats`; RNG (endless chunk order only) |
| `supabase/functions/walk-finish/` | Edge Function: re-play → `walk_finish_verified` |
| `src/main.ts` | Boot: login → `enterLobby` → `getApi` → `startApp`; season effects, landscape lock |
| `src/net/api.ts` | The only server contract for the screen (doc comment at the top); `createLocalApi` runs the same `verifyRun` |
| `src/ui/` | `app.ts` screens · lives · pops · guide · `TIPS`; `play.ts` 60 Hz loop over `step()` · keys · joystick (`joystick.ts`) · HUD · sounds; `scene.ts` · `hero.ts` · `regions.ts` drawing |
| `src/assets.ts` | Name → URL for every image |
| `src/bot.ts` | Beam-search bot (used by the level generator and tests) |
| `scripts/` | `levelgen.ts` (+ `gaps.ts`), `novice.ts`, `pg-check.ts` |
| `tests/` | `sim` · `verify` · `levels` (fingerprint) · `bot-stages` · `bot-endless` · `api` · `sql` · `missions` · `joystick`; bot logs in `fixtures/bot.json` |

## Commands

| Command | What |
|---|---|
| `npm run dev` | Dev server, port **5307** (strict), served at `/games/walk/` |
| `npm test` | vitest (`vite.config.ts` `testTimeout` 60 s; the two live-bot files set 120 s per test) |
| `npm run build` | `tsc --noEmit` + vite build |
| `npm run levels` | Regenerate all 36 stages + `tests/fixtures/bot.json` (8 processes, ~5 min) |
| `npm run levels -- --one <n>` / `--only 13,23` / `--check` / `--stats` | One stage as JSON / regenerate only those / re-run the bot on shipped stages / length · bot time · empty ground · min-gap spare |
| `npm run novice -- --stages 1,2,3 --n 60` | Clumsy-player bot on static stages (slow) |
| `npm run pgcheck -- <pg folder> [migrations folder]` | All migrations on PGlite, then state / start / finish / lives / unlocks / cat / endless / rankings / coins / daily / missions. `<pg folder>` has `@electric-sql/pglite` ≥ 0.4 |

## Dev / test flags

All read in `src/net/api.ts`; they work only on the dev server or localhost.

- `?local=1` — no login, progress on this device (`localStorage['siawalk:local']`).
- `&all=1` — everything open, lives never drop (like an admin).
- `&coins=<n>` — local 해피코인. `&reset=1` — wipe local progress.
- Local mode exposes `window.__walk = { feed(log), run }` — feed a bot log from `tests/fixtures/bot.json`.
- Device keys: `siawalk:hero` (chosen character), `siawalk:guided` (first-play guide seen), `siawalk:pending:<uid>` (unsent finishes, max 20).

## Server

- Flow: `walk_start` / `walk_daily_start` (RPC) → play → `walk-finish` reads `walk_runs` (stage, seed), re-plays the log, calls `walk_finish_verified` (service role only). Quits go the same way (a log that stops early = fail).
- `walk-finish` rejects with 4xx `{ error }` (the screen drops the report) and answers 5xx on server trouble (the screen keeps the report and resends on the next `state()` / `finish()`).
- No run reuse: every start costs a life (admins: none). Clear gives the life back (cap 5). 20 min per life.
- Every finished run: 1 해피코인 `run:<id>` through `_grant_sia_coin`, only if the run lasted ≥ 20 s in server time **and** ≥ 1200 re-played ticks (`_coin_min_sec('walk')`). Missed coins are paid by `_walk_pay_owed`.
- Daily runs (`walk_runs.daily`) go only to `_daily_record` (score = distance m); they never touch endless best, weekly rows, rankings or lives.
- Every verified finish calls `_mission_add('walk')` with `p_stats` counted by `verifyRun`.

Latest definitions:

| Object | Migration |
|---|---|
| Tables `walk_profiles` · `walk_runs` · `walk_weekly`; `walk_state` · `_walk_refill` · `_walk_ranks` · `_walk_unlocked` · `_cat_progress_walk` | `152_walk.sql` |
| `_walk_const` (rules 5) | `170_walk_rules5.sql` |
| `walk_start(p_stage, p_character, p_rules)` | `20261207075100_walk_start_rules.sql` |
| `walk_daily_start`, `walk_finish_verified` (9 args, trailing `p_stats`), `walk_runs.daily` | `20261208032947_walk_daily_missions.sql` |
| Views `walk_ranking` · `walk_weekly_ranking` (column `mode` = 'adventure' \| 'endless', admins excluded) | `20261210133708_ranking_no_admin.sql` |
| `_walk_pay_owed` | `20261217031117_coin_economy_limits.sql` |
| `_grant_sia_coin`, `_mission_add` (shared) | `20261224234105_sec_coin_lock.sql` |
| `_coin_min_sec`, `_mission_const` ('walk' row) | shared, redefined whenever a game is added — `git grep` for the newest (now `20261224234105_sec_coin_lock.sql` and `20261223080556_hduel.sql`) |

## Rules version

`WALK_RULES` (`config.ts`, now **5**) = `rules` in SQL `_walk_const`. Bump it whenever the same input could give a different result: any `config.ts` physics / size / score number, `world.ts` / `sim.ts` logic, or a regenerated stage. Missions and drawing do not need a bump.

Ship together in one deploy: `config.ts` change + regenerated `levels/stages.ts` + `tests/fixtures/bot.json` + new fingerprint in `tests/levels.test.ts` + a new migration redefining `_walk_const` + the `walk-finish` function. `LIMITS` in `src/net/api.ts` must equal `_walk_const` (`tests/sql.test.ts`). The mission table in `missions.ts` must equal `_mission_const('walk')` (`tests/missions.test.ts`).

An old tab is refused: `walk_start` raises 'old rules' before taking the life, `walk-finish` answers 409 'old rules'; the screen shows '새 버전이 나왔어요' + 새로고침.

## Invariants and gotchas

- **Determinism**: 60 ticks/s, positions in 1/256 px, integers only (+ − × ÷ `Math.floor/abs/min/max/sqrt`), so iPhone JSC and server V8 agree bit for bit. Randomness only in endless chunk order (`rng.ts`, seed + chunk index).
- Input bits per tick: 1 ← · 2 → · 4 jump held. The screen pushes every tick into a `LogWriter` and stops at `run.s.result`; ticks after the end are rejected ('after end').
- Shipped stages are never edited by hand; `tests/levels.test.ts` holds a fingerprint and checks min-gap spare for every stage.
- The live-bot tests are split into two files (separate workers) and call `yieldBetweenTests()` (`tests/bot-yield.ts`). Seconds-long synchronous tests back to back starve the worker RPC and end `npm test` with `Timeout calling "onTaskUpdate"` although every test passed.
- `vite.config.ts` finds the repository root from the package folder, not `import.meta.url` (the bundled config lives in `.vite-temp`; that broke `/shared/*.js`).
- Shared art is read at runtime by full URL (`sideUrl` · `regionUrl` · `fullUrl` · `faceUrl` · `pfxUrl`), never copied. Other games' props come in at build time with `import.meta.glob ?url` — a runtime `../other/` address breaks depending on deploy shape.
- `src/main.ts` line 1 must stay `import '../../../shared/canvas-guard.js'` (`scripts/check-games.mjs`).
- The 960-px view is pinned to the **right** edge (`play.ts` `resize`): wide screens show more of the road already passed, never more ahead (`VIEW_W` 960, `CAMERA_LEAD` 320).
- A touch device held upright opens the pause pop (from `resize` / the frame loop), so time and hazards stop.
- `pagehide` sends giveUp/finish and marks the run hidden; a bfcache restore drops that paused run and reloads `state()`.
- `enterLandscape()` is called synchronously inside the start taps (Android orientation lock needs the tap).
- Effects are drawing only (`scene.ts`: pixelfx, shake, flash, confetti; `#hScore.bump`); `prefers-reduced-motion` turns shake / flash / confetti off. They never touch the sim.
- Polish pass 2026-12-28 (same list as the Elemental games): press reactions on `.back`, `.heropill`, `.mispill`, `.titlehero`, `.ch`; a locked stage button is no longer `disabled` (`aria-disabled` + class `locked`) and a tap toasts why ('앞 판을 먼저…' / '앞 지역을 모두…'); the pause popup has [📖 조작 안내], which clears `siawalk:guided` so the first-play guide returns in the next adventure run.
- Playwright: no endless `transform` animation on a clickable element (the click never becomes "stable"). Buttons do not animate their own transform.
- 오늘의 도전 entry (`#dailyBtn.daily-entry`) is hidden by `shared/theme.css` while `shared/daily.js` `DAILY_ON` is false (since 2026-12-10); the server side and code stay.
- Lobby: `shared/games.js` id `walk`, group 가로본능. E2E start order in `e2e/tests/games.ts`: `#advBtn` → first `button.stage` → `#goBtn` — keep those selectors.
- BGM `playBgm('walk', 'main' | 'boss')` (boss = region 12 + endless). Sound names `walk*` in `shared/sound.js`.
