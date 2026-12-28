# 시아트래픽 (games/traffic)

Game-specific notes. Repository-wide rules (deploy, SQL conventions, `shared/*.js`, adding a game) are in the root `CLAUDE.md`; the daily-mission framework is in `docs/economy.md` and the puzzle league in `docs/daily-and-leagues.md`. Spec: `PRD.md` (code comments cite its sections 7 · 9 · 12-1 · 14 — keep those numbers). Art: `ASSETS.md`.

One-player "clear the road" puzzle (car-escape rules). Rows of zodiac friends (2 or 3 cells) sit on a grid; tapping a row sends it out of the board in the direction it faces; a blocked row bumps and costs a heart (3 hearts, no undo). **No stage select**: the server keeps one number per player (`traffic_profiles.stage`); a cleared stage can't be replayed or skipped. No stars or score; a clear without a bump gets a 무충돌 badge and a device-kept count (display only). 300 levels (30 chapters of 10). Modelled on 시아상자 (`games/box`).

## Folder map

| Path | What |
| --- | --- |
| `supabase/functions/_shared/traffic/` | Rules + data shared with the server: `config.ts` (constants; **level and log formats in the top comment**), `engine.ts` (pure tap function; top comment = API), `verify.ts` `verifyRun`, `levels.ts` (300 levels), `missions.ts` |
| `src/rules.ts` | Re-exports the folder above |
| `src/main.ts` | Boot: saved theme → login → presence capacity (themes + missions, reads only, are fetched meanwhile) → state → connection-failed screen. `api.state()` stays after the capacity check: it also sends kept runs |
| `src/ui/app.ts` | All screens and input; `board.ts` geometry and drawing; `fx.ts` particles; `art.ts` hero sheets; `floors.ts` 40 floors; `themes.ts` · `theme-data.ts` · `theme-shop.ts`; `clean.ts` 무충돌 badge + device-kept count (pure helpers) |
| `src/net/api.ts` | The only server contract the screen uses (doc comment at top). `local.ts` flags, `resume.ts` [이어서], `owed.ts` owed coins, `world.ts` shared modules at runtime |
| `src/bot.ts` | Greedy solver + `levelStats` |
| `scripts/` | `levelgen.ts`, `solve.ts`, `sqlrows.ts`, `pg-check.ts`, `theme-art.py`, previews `levels.html` · `floors.html` · `card.html` |
| `tests/` | engine · levels · sql · api · league · missions · owed · floors · clean |

## Commands

Dev port **5306** (`npm run dev`). `npm test`, `npm run build` (`tsc --noEmit` + vite).

| Command | Does |
| --- | --- |
| `npm run levels -- <n> [--dry]` | Appends n generated levels to `levels.ts` and bumps `TRAFFIC_LEVELS` (slow: 100 late-chapter levels ≈ 280 s) |
| `npm run solve [-- <from> <to>]` | Re-solves levels, compares pieces / rocks / depth / score, runs the server check |
| `npm run sqlrows` | Prints the `_traffic_level_count()` lines for a new migration |
| `npm run pgcheck -- <pg folder>` | Runs every migration on PGlite and checks state / start / finish / ranking / themes / grants. `<pg folder>` has `@electric-sql/pglite` ≥ 0.4 installed |

Previews on the dev server: `http://localhost:5306/games/traffic/scripts/levels.html` (click = auto-solve), `…/scripts/floors.html` (`?theme=neon` etc.), `…/scripts/card.html` (lobby card).

## URL flags and debug handle

| Flag | Effect |
| --- | --- |
| `?local=1` | No login, everything on the device, same `verifyRun`. Only on the dev server or localhost. No ranking, no league |
| `&stage=37` | Local: start from that stage |
| `&coins=500` | Local: test coins for buying themes |
| `&reset=1` | Local: wipe local progress |
| `&solve=1` | Local: the solver plays automatically |
| `&xmas=1` | December look preview (`shared/season.js`) |
| `?league=1` | Set by the lobby banner: opens the league confirm after boot, then removed from the URL |

`window.__traffic` (local mode only): `G`, `phase`, `stage`, `result`, `tap(piece, dir)`, `restart`, `startRun`.

## Server

Level / log formats, the tap API, daily missions, the puzzle league and device storage keys: read `NOTES.md` before touching `engine.ts`, `api.ts`, `resume.ts` or the league code.

- Edge Function `traffic-finish` replays the log of the player's current stage (or the test/league run's stage) with `verifyRun`, then calls `traffic_finish_verified` (service role only) with `p_stats = runStats(level, verified)`.
- Rejections from the replay: `old rules` · `bad levels` · `new levels` · `wrong stage` · `no level` · `bad log` · `bad piece` · `bad move` · `after failed` · `after solved` · `not solved`.
- `TRAFFIC_RULES` (now 1): bump when the same log would give a different result. `TRAFFIC_LEVELS` (now 2): bumped by `npm run levels`.
- SQL limits: own unfinished run, < 24 h, elapsed ≥ taps × 0.15 s (`_traffic_const` = `LIMITS` in `api.ts`), bumps ≤ 2. `traffic_start` reuses an unfinished run of the same stage younger than 12 h (`REUSE_HOURS`). `run` null = a stage played on the device after an unsent earlier clear.
- 해피코인: 1 per first clear (`_grant_sia_coin(user, 'traffic', 'stage:<n>')`). Missed ones are paid by `_traffic_pay_owed` from start / finish (never state). After all levels are cleared `traffic_start` raises `'all cleared'`, so the home screen calls `traffic_claim_owed()` through `src/net/owed.ts` (at boot, on return to home, when the tab becomes visible; then every 60 s while visible; stops at `owed` 0 or after 2 misses).
- Themes: ids `jelly gem wood neon xmas` + free `basic`, price **40** (`src/ui/theme-data.ts`, checked by `tests/sql.test.ts`).
- `game_open:traffic` starts closed. Not a character-select game.

Latest definition of each SQL object:

| Object | Migration |
| --- | --- |
| Tables, `_traffic_const`, `_traffic_week`, `_traffic_pay_owed`, theme functions (`traffic_themes` / `traffic_buy_theme` / `traffic_set_theme`, `_traffic_theme_ids`) | `146_traffic.sql` |
| `traffic_claim_owed`, `_traffic_owed_count` | `151_traffic_pay_owed.sql` |
| `_traffic_theme_price` (40) | `175_coin_discount.sql` |
| `traffic_start` | `189_require_open.sql` |
| `_traffic_level_count` (300) | `20261207073426_traffic_300_levels.sql` |
| `traffic_finish_verified` (7 args, missions + league) | `20261207094056_puzzle_league.sql` |
| `traffic_state`, `traffic_ranking`, `traffic_weekly_ranking`, `traffic_weekly_last_top` (admins left out) | `20261210133708_ranking_no_admin.sql` |
| `_mission_const('traffic')` | `20261223080556_hduel.sql` |
| `puzzle_league_start` / `_forfeit`, `_pleague_stage` | `20261215051434_bls.sql` |
| `puzzle_league_status` / `_board` / `_notices` · `_pleague_settle` · `_pleague_games` | `20261207094056_puzzle_league.sql` · `20261224234105_sec_coin_lock.sql` · `20261224234106_sec_fruit_league.sql` |

## Invariants and gotchas

- **Never edit or reorder a shipped level.** Levels are append-only. `tests/levels.test.ts` fingerprints the first 200 (`FINGERPRINT_200`) and 300 (`FINGERPRINT_300`); never update either — a new batch adds its own `FINGERPRINT_<n>`.
- Don't change `scoreOf` in `bot.ts`: recorded scores are compared by `npm run solve`.
- Changing `chapterRule` in `levelgen.ts` only affects levels generated afterwards. The generator places pieces in exit order so every level is solvable.
- Rules are pure and have no randomness. A tap goes into the rules at once; walk-out / bump animations trail behind per piece. A piece still bouncing back ignores taps.
- A solved stage is kept (`api.keep`) before the exit animation ends. Keep/resend, run-null stages, lost counts and `already finished` / `wrong stage` acceptance behave like box.
- [이어서] replays stored taps only when `traffic_start` returns the same run (`resumeFits`).
- Art from other games is **imported at build time** (`import.meta.glob(..., { query: '?url', eager: true })`), not loaded from `../twelve/art/` at runtime — that would 404 in PR CI when the other game isn't rebuilt. `scripts/changed-packages.mjs` rebuilds this package when `games/<x>/public/` changes. Face icons load at runtime from `shared/images/zodiac/face/`.
- Polish pass 2026-12-28 (same list as the Elemental games): press reactions on `.topbar .back` and the `.soundpill` pills; `#startBtn` reads '판 여는 중…' when `traffic_start` takes longer than 0.4 s; in the theme popup the tapped [쓰기] / [사기] button reads '바꾸는 중…' / '사는 중…' until the server answers.
- Effects added 2026-12-24 (hop at departure, edge sparkle, streak praise, confetti, number pop) are screen-only, never in the log, and are skipped under `prefers-reduced-motion`. Buttons must not carry an endless transform animation (Playwright can't click a moving element).
- 무충돌 badge and count (2026-12-25, `src/ui/clean.ts`): a normal clear with `bumps === 0` (no heart lost — the same test as the mission stat `perfect`) shows `🛡️ 무충돌!` on the result, plus `🔥 N판 연속` from the second in a row; the home box line 무충돌 reads `아직 없어요` / `N판` / `N판 · 🔥 M판 연속`. **Display only and device-only.** The server state carries no such count (`traffic_state()` has none; `traffic_runs.bumps` is one number per run), so the screen keeps one character per stage in `localStorage` `sia:traffic:clean:<who>` (`1` clean · `0` bumped · `-` not known on this device) and derives total / streak from the first `cleared` characters only — a clear the server rejected, a stage played again or a wiped progress is never counted twice, and a stage is rewritten when it is cleared again. Another device, or cleared browser data, starts from `아직 없어요`; stages cleared elsewhere are unknown here and end the streak. Nothing is sent, ranked or paid. Admin test runs show the badge without a streak and are not counted; a result the server did not accept also shows the badge without the streak (that stage is played again); league results show neither.
- `src/main.ts` first line must stay `import '../../../shared/canvas-guard.js'` (`scripts/check-games.mjs`).
- Loading / drawing (2026-12-25, `frame()` in `src/ui/app.ts`): on a still screen (paused / result / failed with nothing moving) the board is drawn once and again only when `boardDirty` is set; the home logo is redrawn only when its frame key (`logoKey`) or the theme changes. Whatever must repaint a still screen sets `boardDirty = true` / `logoKey = -1` (as resize, `redrawStatic` and `onArtLoad` do) or is added to the `still` test — otherwise a new effect there never shows.
- World wiring: ranking tab `'traffic'`, presence channel `'traffic-lobby'`, sounds `trafficGo` · `trafficThud` · `trafficHeart` · `trafficFail` in `shared/sound.js`, BGM `shared/audio/bgm/traffic/main.mp3` · `boss.mp3` (every chapter's 10th stage).

## Ship together

- New levels: `levels.ts` + `TRAFFIC_LEVELS` (both by `npm run levels`) + a new migration with the `npm run sqlrows` lines + a new `FINGERPRINT_<n>` + redeploy `traffic-finish`. `tests/sql.test.ts` fails if the SQL count ≠ `LEVELS.length`.
- Rule change: `engine.ts` / `verify.ts` + `TRAFFIC_RULES` + redeploy `traffic-finish` with the site.
- Theme list or price: `theme-data.ts` + a new migration (`_traffic_theme_ids` / `_traffic_theme_price`).
- Mission table: `missions.ts` + a new `_mission_const` migration.
- `LIMITS` / `REUSE_HOURS` in `api.ts` + the matching SQL.
