# 시아레이스 (games/running)

Game-specific notes. Repository-wide rules (deploy, SQL conventions, `shared/*.js`, adding a game) are in the root `CLAUDE.md`. The spec with all numbers is `PRD.md` (Korean).

## What it is

A portrait, single-player 146 m obstacle sprint (Phaser 3). One mode: 오늘의 도전 — everyone runs the same track that day, 4 lanes = me + the day's 1st-place ghost + 2 AI (3 AI when there is no ghost). Two buttons (jump / slide). The time is re-played and verified by the `race-finish` Edge Function. The server-side game id is `race` (`running` is only the folder name and the `_daily_record` key).

## Folder map

| Path | What |
|---|---|
| `src/main.ts` | boot: login, presence (`race-lobby`, max 30), cat unlock. `initUnlock` and `getApi` start during the capacity wait and must stay read-only (they are dropped when the lobby is full) |
| `src/ui/menus.ts` · `result.ts` · `raceView.ts` | lobby / character pick, result screen, race screen |
| `src/race/game.ts` | `RaceGame`: one race (fixed-step loop, countdown, false start, tallies, finish upload) |
| `src/scenes/RaceScene.ts` · `art.ts` | Phaser drawing only (`poseSide`, effects, code-drawn fallback art) |
| `src/net/solo.ts` · `api.ts` · `world.ts` | open a round (`race_go`), Supabase / local API, shared-module loaders |
| `src/game/` | device-only logic (AI, ghost, lineup, badges, reaction, coach, cat unlock); `constants.ts` re-exports the rule constants. `sim.ts` · `track.ts` · `rng.ts` · `daily.ts` are re-export shims |
| `supabase/functions/_shared/race/` | the rules, shared with the server: `sim.ts`, `track.ts`, `rng.ts`, `constants.ts`, `daily.ts` (day → track), `verify.ts`, `missions.ts`. Edge Function: `supabase/functions/race-finish/index.ts` |

## Commands

```bash
npm run dev      # port 5290 (strict) → http://localhost:5290/games/running/?local=1
npm test         # vitest; timeouts / workers come from scripts/vitest-load.ts (no per-test timeout args)
npm run build    # tsc --noEmit && vite build
npm run pgcheck -- <pg folder> [migrations folder]
node --experimental-strip-types scripts/skill-sweep.ts [days=30]
```

- `pgcheck` (`scripts/pg-check.ts`) needs `@electric-sql/pglite` ≥ 0.4 installed in `<pg folder>`. It applies all migrations, runs `race_go` → verify → `race_finish_verified`, and checks every table it writes, the rejections, and that the old RPCs are revoked.
- `skill-sweep` prints finish times per bot skill (balance check only).
- `tests/sql.test.ts`, `unlock.test.ts`, `missions.test.ts` compare device constants with the SQL; `verify.test.ts` holds the tamper cases.

## URL flags and debug handles

- `?local=1` — no login, no Supabase (dev server or localhost only). Runs the same `verifyRun` on the device; ghost / missions / best are kept in localStorage; no rankings.
- `&name=<text>` — local player name (8 chars).
- `&cat=0` — cat locked, condition met (shows the buy button). `&cat=cond` — cat locked, condition not met (12/30).
- `?room=<code>` — old invite links: the param is dropped with a toast.
- `window.__race` — the running `RaceGame` (inspection).
- localStorage `siarace:{best150,react,finishes,missions}:<uid>`, `siarace:ghost:<uid>:<day>`; sessionStorage `siarace:cid`.

## Server side

Flow: `race_go(room)` (room key `daily` + 8 chars; GO = ready + 3000 ms) → run → `race-finish` receives `{ rules, room, round, day, char, ms, presses }` (`api.finish`) → re-plays the presses on the day's track (`verifyRun`) and rejects unless the replay equals `ms` → `race_finish_verified` (service role) writes everything in one transaction: `race_runs`, `race_records`, 해피코인, cat play count, the day's ghost, `daily_day`, `_daily_record('running')`, `_mission_add('race')`.

- **Rules version**: `RACE_RULES` (`verify.ts`) = `_race_rules()` (SQL) = **2**. Bump both when the same presses would give a different time (any change to `sim.ts`, `track.ts`, `daily.ts` or the rule constants). Ghosts carry `rules`; `race_ghost_top` returns only current-rules ghosts. A 409 `old rules` opens the reload dialog (`src/ui/outdated.ts`).
- The ghost is the verified press log (≤ 200 presses; the receiving device re-plays it and drops it if off by > 10 ms). It is written **before** `daily_day`, because the weekly trigger fired by `daily_day` reads the ghost's character.
- Time window: `ms` ≤ elapsed since GO + 400 ms, and at most 2 min late. Valid range 22000–90000 ms.
- Upload: 5xx / network is retried 3 times; a 4xx is final. `race-finish` waits at most 15 s (`FN_TIMEOUT_MS`); `race_now` · `race_go` · `race_ghost_top` · `mission_today` at most 8 s (`RPC_TIMEOUT_MS`, `src/net/api.ts`).
- `syncClock()` is memoized (2026-12-25): started once in `getApi`, the first race awaits that same promise, and it is cleared only when the sync failed — do not call `race_now` again per race.

Latest definition of each SQL object (never edit a pushed file; add a new migration on top of the latest):

| Object | File |
|---|---|
| `_race_rules`, `_race_const`, `race_go`, `race_finish_verified` (9 args, `p_stats` last), `race_ghost_top`, `race_records` min check 22000 | `20261213004849_race_skill.sql` |
| views `race_ranking`, `race_weekly_ranking`; `race_weekly_last_top` | `20261210133708_ranking_no_admin.sql` |
| `race_weekly` table, `_race_week`, triggers `race_runs_weekly` / `race_ghosts_weekly` | `096_race_weekly.sql` |
| `race_ghosts` table | `095_race_ghost.sql` |
| `race_records`, `race_rounds`, `race_runs` tables, `race_now` | `029_race.sql` |
| `_cat_progress_race` (30 finished runs) | `072_cat_versus.sql` |
| `_mission_const('race')` row — shared function, redefined by every game that adds missions; grep for the newest file | `20261223080556_hduel.sql` at the time of writing |
| `race_submit`, `race_daily_submit`, `race_ghost_submit` | revoked from anon / authenticated in `182_race_verify.sql` — dead paths |

## Invariants and gotchas

- **Determinism**: the sim runs on a fixed tick of 1/120 s and uses only + − × ÷, min, max, round on doubles, so browser and Deno agree bit for bit. No transcendental functions; compare distances as `d ≤ t × v` instead of dividing. All randomness through the seeded `rng.ts`.
- Rule values live in `_shared/race/constants.ts`; device-only values (AI, reaction, false-start penalty) in `src/game/constants.ts`.
- The device records only presses that took effect (`GhostRecorder`, max 400; a ghost needs ≤ 200). Pre-GO presses never reach the log, so the false-start penalty (auto start at GO + 0.5 s = step 60) is device-enforced and the server simply sees a later start. `foul()` in `sim.ts` is kept for tests only.
- Mission seconds (`FAST_MS` 30 s, `ROCKET_MS` 27 s) live in `missions.ts` and in the no-`p_stats` fallback inside `race_finish_verified`.
- Values that must match SQL: `COUNT_MS` (`api.ts`) and `COUNTDOWN` = `_race_const('count_ms')` 3000; `CAT_NEED` (`unlock.ts`) = 30; `MIN_VALID_MS` = `_race_const('min_ms')` = the `race_records` check.
- Beginner help (`coach.ts`: no finish on this device and no server best) is screen-only. A "press now" timing cue was measured with a novice bot and rejected (it made quick and slow reactors fall more). Do not re-add it.
- Effects (camera shake, boost speed lines, zoom punch, confetti, counting-up time) are presentation only and are skipped under `prefers-reduced-motion` (`CALM` in `RaceScene.ts`). They must not touch `RaceGame` timing.
- Playwright (E2E, `e2e/tests/games.ts`): no endless transform animation on a clickable element — it never becomes "stable". The start button pulses with `box-shadow` (`btn-pulse`) for this reason.

## Art and sound

- Runners: shared side-view sheets `shared/images/side/<id>.png` (960×384, 192 px cells, 5×2, facing right), loaded at runtime via `sideUrl` (`src/assets.ts`), not copied. Cells `SIDE`, run cycle `SIDE_RUN`, feet y 186 and standing height 168 (snake 151) are in `src/scenes/art.ts`. If a sheet fails to load, the scene falls back to the full-body picture `shared/images/zodiac/full/<id>.webp` moved by code.
- Race art `public/art/<name>.webp` (`ART_FILES` in `src/assets.ts`). `flag.png` and `log.png` stay PNG because `games/walk` imports them. Each has a code-drawn fallback in `ensureArt` (`art.ts`).
- Sources: SpriteCook. Asset ids and which sheet became which file are in `spritecook-assets.json`; the uncut sheets are in `art/` (`obs.png` 3×2, `fx.png` 4×2, …). There is no slicing script in the repo.
- Sound: effects through `shared/sound.js` (`src/ui/sfx.ts`); music from the shared files `shared/audio/bgm/running/main|boss.mp3` and `common/win|lose.mp3` (`src/ui/music.ts`). Settings keys `sia:sound`, `sia:bgm`.

## Ship together

- Rule change → `RACE_RULES` + a migration bumping `_race_rules()` (and `min_ms` if the fastest possible time moves) + the `race-finish` deploy, in one push.
- `missions.ts` rows ↔ `_mission_const('race')`.
- `api.finish` payload ↔ `race-finish/index.ts` ↔ `race_finish_verified` arguments.
