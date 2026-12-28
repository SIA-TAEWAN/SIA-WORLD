# 시아상자 (games/box)

Game-specific notes. Repository-wide rules (deploy, SQL conventions, `shared/*.js`, adding a game) are in the root `CLAUDE.md`. Spec: `PRD.md`. Art: `ASSETS.md`.

One-player box-pushing puzzle (Sokoban rules: the spirit pushes one box at a time, never pulls; all boxes on goals = cleared). 300 levels in 30 chapters of 10. **No stage select**: the server keeps one number per player (`box_profiles.stage` = the stage to play now). A cleared stage can't be replayed or skipped; leaving keeps the same stage. No stars or score; steps and pushes are only shown, and the result compares them with the level's recorded minimum (display only). Portrait, login required, lobby group 퍼즐·전략, id `box`.

## Folder map

| Path | What |
| --- | --- |
| `supabase/functions/_shared/box/` | Rules + levels shared with the server: `config.ts` (`BOX_RULES`, `BOX_LEVELS`, `LOG_CAP`), `engine.ts` (pure step / undo), `verify.ts` (`verifyRun`), `levels.ts`, `missions.ts` (`runStats`) |
| `src/rules.ts` · `src/main.ts` | Re-export of the shared rules · boot (login → capacity → state, themes, missions) |
| `src/net/api.ts` | The only server contract the screen uses (read its top comment); `createLocalApi` |
| `src/net/local.ts` · `resume.ts` · `owed.ts` · `world.ts` | URL flags · [이어서] moves kept on the device · owed-coin claimer · runtime imports of `shared/*.js` |
| `src/ui/app.ts` | Screens, input, draw loop, league, `checkStuck` |
| `src/ui/` others | `art.ts` drawing, `sprites.ts` tile sheets, `themes.ts` + `theme-data.ts` + `theme-shop.ts` themes, `fx.ts` effects, `par.ts` the result's minimum-pushes / steps line (pure) |
| `src/bot.ts` | A* solver (min pushes / min steps); also drives `&solve=1` |
| `scripts/` | Level generator, solver check, SQL rows, PGlite check, `levels.html` (preview), `card.html` (lobby card) |
| `tests/` | `engine` (incl. fingerprint of shipped levels), `api`, `sql`, `owed`, `league`, `missions`, `par` |

## Commands

Dev port **5305** (`npm run dev`, served at `/games/box/`).

| Command | Does |
| --- | --- |
| `npm test` · `npm run build` | vitest · `tsc --noEmit` + vite build |
| `npm run levels -- <n> [--dry] [--pools <dir>]` | Append n generated levels to `levels.ts` and bump `BOX_LEVELS` |
| `npm run levels -- --pool <ch> <dir>/ch<ch>.json [count] [seed]` | Build a candidate pool for one chapter (late chapters are slow; run chapters in parallel, then `--pools <dir>`) |
| `npm run solve [-- <from> <to>]` | Re-solve every level and compare with recorded min pushes / steps (vitest re-solves a sample only) |
| `npm run sqlrows` | Prints the `_box_level_count()` lines for a new migration |
| `npm run pgcheck -- <pg folder> [migrations folder]` | Runs every migration on PGlite and checks state/start/finish/ranking/themes/grants. `<pg folder>` has `@electric-sql/pglite` ≥ 0.4 installed |

## Dev / test URL flags

`?local=1` works only on the dev server or localhost: no login, progress and themes stay on the device (`siabox:local`), verified by the same `verifyRun`. No league.

| Flag | Effect |
| --- | --- |
| `&stage=37` | Start local progress at that stage |
| `&coins=500` | Local 해피코인 (theme buying) |
| `&reset=1` | Wipe local progress |
| `&solve=1` | Solver autoplays each stage (presentation check) |
| `?xmas=1` | Old alias of `?special=xmas` in `shared/season.js` (December look) |
| `?league=1` | Lobby banner link (not dev): opens the league confirm, then drops the flag |

In local mode `window.__box` exposes `G`, `phase`, `stage`, `result`, `step(d)`, `undo`, `restart`, `startRun`.

Device storage: `siabox:pending:<uid>`, `siabox:league-pending:<uid>`, `siabox:resume:<who>`, `sia:box:theme|vibe|pad`.

## Server

- `box-finish` replays the player's current stage (or the admin test / league run's stage) with `verifyRun` and calls `box_finish_verified` (service role only) with `p_stats = runStats(level, verified)`. 4xx = rejected (the screen drops the record); 5xx = kept and resent.
- **`BOX_RULES`** (now 1): bump when the same log gives a different result. **`BOX_LEVELS`** (now 2): bumped by `npm run levels` on every append. A device with older `BOX_LEVELS` is accepted (levels only append); a newer one is rejected (`new levels`).
- **Never edit or reorder a shipped level.** Append only, then add a migration with the `npm run sqlrows` lines. `tests/sql.test.ts` checks the latest SQL count equals `LEVELS.length`.

Latest definition of each SQL object:

| Object | Migration |
| --- | --- |
| Tables `box_profiles` · `box_runs` · `box_weekly`, `_box_const`, `_box_pay_owed`, themes (`box_themes` · `box_buy_theme` · `box_set_theme` · `box_owned_themes` · `box_theme_pick` · `_box_theme_ids`) | `145_box.sql` |
| `box_claim_owed()` | `150_box_pay_owed.sql` |
| `_box_theme_price()` (40; 145 started at 50) | `175_coin_discount.sql` |
| `box_start(p_stage default null)` (145 body + `_require_open('box')`) | `189_require_open.sql` |
| `box_finish_verified(user, run, stage, steps, pushes, log, p_stats)` | `20261207094056_puzzle_league.sql` |
| `_box_level_count()` (300) | `20261207112438_box_300_levels.sql` |
| `box_state()`, views `box_ranking` · `box_weekly_ranking`, `box_weekly_last_top()` (admins left out) | `20261210133708_ranking_no_admin.sql` |
| `puzzle_league_start`, `_pleague_stage` (box: stage 11 – min(60, count)) | `20261215051434_bls.sql` |
| `_mission_const('box')` | redefined by every migration that adds a mission game; latest `20261223080556_hduel.sql` |

Server checks in SQL (`_box_const` = `LIMITS` in `src/net/api.ts`): own run, not finished, started < 24 h ago, elapsed ≥ steps × 0.08 s. `box_start` reuses an unfinished run of the same stage only if younger than 12 h (`REUSE_HOURS`), and deletes unfinished runs older than 2 days. `p_stage` is admin-only (test run: no progress, ranking, coins or missions).

## Invariants and gotchas

- The engine is pure and has no randomness: same level + same log = same result. Server verification rests on that.
- `run` null in a finish = the device played on after an unsent earlier clear. The server then takes the current stage and checks time since the last server-started run ≥ (its steps + run-null steps since + these steps) × 0.08 s.
- A clear is kept on the device **before** the clear animation. Unsent clears are resent in stage order on the next `state()` / `start()` / `finish()`. While some are unsent, `start()` opens the next stage on the device (`offline: true`, sent with `runId: null`). Once a kept clear is rejected, later run-null clears are dropped too (`lost`).
- [이어서] moves are replayed only when `box_start` returns the same run id (`resumeFits`). A new run id has a new start time, so replayed moves would trip `too fast`.
- The device enforces `logCap` (notice at 90 %, no more moves at the cap) so a real clear is never rejected as `bad log`.
- 해피코인: 1 per first clear via `_grant_sia_coin(user, 'box', 'stage:<n>')`, so the shared 15-second / 100-a-day limits apply. Missed coins are paid by `_box_pay_owed` from `box_start` / `box_finish_verified` only — **never from `box_state`** (frequent calls would block every game's coins), and not on admin test runs. After all levels are cleared `box_start` raises, so the home screen calls `box_claim_owed()` through `createOwedClaimer` (`src/net/owed.ts`): only while home is visible, at most once per 60 s, stopping at `owed` 0 or after 2 misses.
- League run = a test run with `league: true` (`makeReport` → `test` + `league`, finished through `box-finish`). The result's `stage` / `cleared` are normal progress and are not applied. Its moves live under `<who>:league` in `resume.ts`, its unsent record in `siabox:league-pending:<uid>` — never mixed with the normal slots. The HUD clock is display only; the server measures time.
- Stuck warning uses **dead squares** (`stuckBoxes(st, 'dead', deadSquares(board))`, cached per board), not corners only: corner-only missed 32 % of a novice bot's hopeless states on stages 1–30 (2026-12-10 review). Screen only, no rule.
- Theme ids and price live in `src/ui/theme-data.ts` and must equal `_box_theme_ids()` / the latest `_box_theme_price()` (`tests/sql.test.ts`).
- Start-up (`main.ts`): state, themes and missions are requested while the presence channel is being joined — but only when `pendingCount()` is 0. With an unsent clear `state()` uploads it first (a write), so it then waits for the capacity check.
- Spirit art and the spirit yard are imported from `games/pang` at build time. Changing pang's spirits changes this game.
- Juice (2026-12-24: clear ring / flash / shake, HUD number pop, result confetti and count-up) is presentation only and follows `prefers-reduced-motion` (`REDUCED` in `fx.ts`).
- Result par line (2026-12-25, `src/ui/par.ts`): `parOf(level, result)` compares the clear's pushes / steps with `LEVELS[n].minPushes` / `minSteps` — the exact A* minimums, recorded for all 300 levels. Over the minimum it reads `최소 밀기 +N` / `최소 걸음 +N`; at the minimum `🏅 최소 밀기 달성!` / `🏅 최소 걸음 달성!`, and `👑 완벽한 풀이예요!` when both. **Display only**: nothing is sent, ranked or paid, and it gives no hint during play (shown after the clear). The two medals use the same condition as the mission stats `bestPush` / `bestStep` (`tests/par.test.ts`). The two minimums are searched separately (`bot.ts`: the fewest-steps answer need not be a fewest-pushes answer), so on some levels no single solution reaches both and the crown cannot appear there — the solver's own two answers reach both on 194 of the 300 levels, the other 106 are not known either way. Normal results only — a league result shows its league record instead.
- Polish pass (2026-12-28, screen only): `.wait` (style.css) puts a spinning ring on the button just pressed while the server answers — `pressedBtn` / `waitOn` in `app.ts` (start, 다음 판, 랭킹, 테마; theme rows in `theme-shop.ts`). Pill buttons and ← HAPPY WORLD shrink on press. A tap that cannot be done (a box that is not next to the spirit, a floor with no way to it) shows a one-line reason through `whyNot` (each line at most 3 times per visit).
- Playwright: never put an endless transform animation on a clickable element (it never becomes "stable"). The ↩️ pulse is a ring on `.btn.nudge::after`, not the button itself.

## Ship together

- New levels: `levels.ts` + `BOX_LEVELS` + a new `_box_level_count()` migration + `box-finish` deploy + the site build.
- Rule change: `BOX_RULES` + `box-finish` deploy + the site build.
- Mission table change: `_shared/box/missions.ts` + a new `_mission_const` migration (`tests/missions.test.ts`).
