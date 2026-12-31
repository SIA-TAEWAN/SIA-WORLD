# 시아팡팡 (games/pang)

Game-specific notes. Repository-wide rules (deploy, SQL conventions, `shared/*.js`, adding a game) are in the root `CLAUDE.md`. Spec: `PRD.md`. Art: `ASSETS.md`.

## What it is

One-player match-3 puzzle. Nine spirits, powered spirits + 정령왕 구슬, 200 move-limited stages (1–100 season 1: ice / box / vine; 101–200 season 2: nut / colour lock / fog / paint floor / timed spirit / portals). The board runs on the device; at the end the server re-plays the swap log with the same engine and records only the re-played result.

## Folder map

| Path | What |
| --- | --- |
| `supabase/functions/_shared/pang/engine.ts` | Rules engine (seeded `rng`, `createGame`, `swap`, `stepClear`, `gravity`, `settle`, `bonusStep`, `botMove` / `hint` / `playBot`) |
| `…/_shared/pang/levels.json` (+ `levels.ts`) | The 200 stages (generated — do not hand-edit) |
| `…/_shared/pang/verify.ts` | `PANG_RULES`, `runUntilInput`, `parseLog`, `replay`, `verifyRun` |
| `…/_shared/pang/missions.ts` | Daily-mission table and the stats counted while re-playing (`addClear`, `runStats`) |
| `supabase/functions/pang-finish/index.ts` | Edge Function: re-play, then `pang_finish_verified` |
| `src/ui/app.js` | Map, start / pause / result popups, board drawing, input, effects, league / duel runs |
| `src/ui/scene.js` | Chapter backgrounds + 정령 마당 under the board (`paintBg`) |
| `src/game/spirits.js`, `src/ui/blocks.js` | Spirit / obstacle / cell sprites (image, code drawing as fallback) |
| `src/ui/themes.js`, `theme-data.js`, `theme-shop.js`, `hat.js` | Board themes (looks only) and the 🎨 테마 dialog |
| `src/net/api.ts` | Server API + local-mode API (`createLocalApi`), `LIMITS`, `LIVES`, `LAST_STAGE` |
| `src/main.ts`, `src/net/local.ts`, `world.ts`, `league.ts` | Boot; `LOCAL_MODE`; runtime loading of `shared/*.js`; league helpers |

**Other packages import from here at build time**: block · swipe · box import `src/game/spirits.js` and `src/ui/scene.js`. Keep the exports (`spirits.js`: `draw`, `heartPath`, `PC`, `EYE`, `artReady`, `onArt`, default `api`; `scene.js`: `create`).

## Commands

```bash
npm run dev      # port 5299 (strict) — open /games/pang/?local=1
npm test         # vitest run --testTimeout=60000
npm run build    # tsc --noEmit && vite build
npm run levels -- 101 200   # scripts/calibrate.mjs: regenerate + tune that range, merge into levels.json (a few minutes)
npm run stars    # scripts/easystars.mjs: re-tune star thresholds only (moves and boards unchanged)
npm run sqlrows  # rewrite the `-- <gen:stages>` block of SQL_FILE from levels.json
npm run pgcheck -- <pglite folder>   # scripts/pg-check.ts: all migrations in PGlite (folder with @electric-sql/pglite ≥ 0.4)
```

- `npm run levels` with no range rebuilds every stage including season 1. **Do not re-tune 1–100.**
- Map backgrounds: `python games/pang/art/build_maps.py`; sprites: `python art/spritecook/pang/build.py` (see `ASSETS.md`).

## Dev URL flags

| Flag | Effect |
| --- | --- |
| `?local=1` | No login / Supabase; progress in localStorage; finishes go through the same `verifyRun`. Dev build or localhost only |
| `&all=1` | Local only: all 200 stages open |
| `&admin=1` | Local only: act as admin (lives never drop, everything open) |
| `&coins=<n>` | Local only: wallet starts at n 해피코인 |
| `?league=1` | Logged in only: opens the league confirm on arrival, then drops the param |
| `?duel=<id>` | Logged in only: opens the 도전장 confirm, then drops the param |

`window.__pang` exists in local mode only: `G`, `phase`, `texts`, `lives`, `admin`, `LEVELS`, `startStage`, `showStart`, `trySwap`, `hint()`.

## Server side

Flow: `pang_start(p_stage, p_try)` picks and stores the seed → `{ run, seed, lives, nextLife }`. The device records each successful swap (`moveLog` in `app.js`) and posts `{ rules, runId, log, won, score }` to `pang-finish`. It re-plays from the seed (`verifyRun`) and calls `pang_finish_verified` (service_role only). Claimed ≠ re-played → the re-played result is recorded, `match: false`, the client reloads state.
The result is stored on the device before it is sent (`src/net/pending.ts`, `siapang:pending:<uid>`, max 3), removed once the server accepts or rejects it, and re-sent on the next page load before `pang_state` (`api.flush()` in `main.ts`).

Latest definitions (later files `create or replace`; find the latest before changing):

| Thing | File |
| --- | --- |
| `pang_start(int, uuid)` | `20261205064854_pang_start_retry.sql` |
| `pang_finish_verified` | `20261210091849_duel.sql` |
| `pang_state`, `_pang_refill`, `_pang_lives_const`, `_pang_is_admin` | `113_pang_lives.sql` |
| `_pang_last`, `_pang_open`, `_pang_stages` rows (`<gen:stages>`) | `144_pang_season2.sql` |
| `_pang_rules` | `179_pang_verify.sql` |
| `_pang_const`, `_pang_row`, tables `pang_profiles` · `pang_runs` · `_pang_stages` | `111_pang.sql` (columns added by later files) |
| `pang_ranking` view (admins excluded) | `20261210133708_ranking_no_admin.sql` |
| Themes: `pang_themes` · `pang_buy_theme` · `pang_set_theme`, tables | `130_pang_themes.sql`; `_pang_theme_price` `175_coin_discount.sql` |
| Daily-mission config `_mission_const('pang')` | `20261223080556_hduel.sql` (shared function — every game's row; framework in `docs/economy.md`) |
| Puzzle weekly league | `20261207094056_puzzle_league.sql` and later; `docs/daily-and-leagues.md` "퍼즐 주간리그" |

- **Rules version**: `PANG_RULES` (verify.ts) = `_pang_rules()` (SQL), both 1. Bump both in the same push whenever the same log would give a different result.
- `pang_start` retry: the client makes a `p_try` uuid per start and re-sends the same one only when no answer came back → same run, same seed, no extra life. A different / missing `p_try` is a new run (one life).
- Constants compared by `tests/sql.test.ts`: stage table ↔ `levels.json`, `LIMITS` ↔ `_pang_const`, `LIVES` ↔ `_pang_lives_const`, `LAST_STAGE` ↔ `_pang_last`, theme ids / price ↔ `theme-data.js`, `PANG_RULES` ↔ `_pang_rules`.
- League and duel runs use the same screen / engine path (`enterStage(stage, seed)` with `leagueRun` / `duelRun`): no life, no stage lock, no 다시 하기, no local stars / best. `pang_finish_verified` sends them only to `_pleague_record` / `_duel_record` (no coin, missions or records). Neither exists in `?local=1`.
- Missions: runs / clears / stars / star3 / fresh come from the SQL record; specials / orbs / breaks / combo from `p_result.stats`, counted by `verifyRun` only while `G.state === 'play'` (bonus time does not count). `app.js` `step` counts the same way for the in-play toast.

## Invariants and gotchas

- **Determinism**: all randomness through the engine's seeded `rng` (`G.R`). The engine runs on iPhone Safari, Chrome and Deno. The test bot (`tests/autoplay.ts`) never touches `G.R`.
- `verify.ts` `runUntilInput` must keep the same engine call order as `app.js` `step` / `afterSettle` / `bonusTick` (including `bonusCount`). Change both together.
- An engine change must not alter season-1 bot play (season-2 scores in `botMove` are 0 on season-1 boards).
- Pushed migrations are never edited. A stage re-tune needs a **new** migration holding the `-- <gen:stages>` block, and `SQL_FILE` in `scripts/sqlrows.mjs` moved to it (now `144_pang_season2.sql`).
- Sprites draw synchronously: code drawing until the image loads, the image from the next frame. One `drawImage` per spirit; motion and blink are code (`drawArt`).
- The map shows a chapter only after all 10 stages of the previous one are cleared. `revealNext()` scrolls the next-stage button into view on load and when returning from a run (small phones).
- Playwright: no endless transform animation on a clickable element. The next-stage bob animates the inner `<b>`, not the button. The E2E start path is `button.stage.next` → `시작` (`e2e/tests/games.ts`).
- Polish pass (2026-12-28, screen only): a locked stage button is `aria-disabled` (not `disabled`) so a tap can answer '앞 스테이지를 깨면 열려요'; a refused swap says why through `whyNot` (each line at most 3 times per visit); `.wait` (style.css) puts a spinning ring on 시작 · 랭킹 · 테마 while the server answers, and `startStage` toasts '판을 여는 중…' when the answer takes over 0.4 s. Stage circles press through the inner `<b>` (the button itself still never moves).
- Juice (score bump, result count-up, confetti, combo shake) is presentation only and is skipped under `prefers-reduced-motion`.
- Loading / drawing (2026-12-25, `frame()` in `src/ui/app.js`): while a pause / result overlay covers the board and nothing in the `covered` test moves (`dying`, `parts`, `texts`, `shake`), the board and spirit yard are drawn only every 30th frame; `step(dt)` still runs. A new animation that must play under an overlay has to be added to that test, or it runs at ~2 fps.

## Ship together

- Engine / `levels.json` / `verify.ts` change that alters results: client + `pang-finish` + `PANG_RULES` + new `_pang_rules()` migration.
- `levels.json` change: new migration with the stage rows (`npm run sqlrows`), same push.
- `LIMITS` / `LIVES` / `LAST_STAGE` / theme list or price: the matching SQL function in a new migration.
- Mission table (`missions.ts`): `_mission_const` in a new migration (`docs/economy.md`, daily missions).
