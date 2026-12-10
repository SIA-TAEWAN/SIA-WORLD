# 시아서바이벌 (games/survival)

This file holds what is specific to this game. The repository-wide rules (deploy, SQL conventions, shared/*.js, adding a game) are in the root `CLAUDE.md`.

## Notes

- 서바이벌 is single-player: the simulation runs on the device and the server validates results in SQL (`survival_start` / `survival_finish`: elapsed-time check, per-second caps, kill floor, overlap check). The validation constants exist twice — `_survival_const` in SQL and `LIMITS` in `games/survival/src/game/progress.ts` — and `tests/sql.test.ts` reads the migration files to assert they match. A new migration that redefines these functions must be added to the list that test reads.

- The player on the field is drawn from the shared side-view action sheet `shared/images/side/<id>.png` (loaded at runtime via `sideUrl`, not copied): idle · run frames in the bubble/race order (1,4,2,3,4,2) by distance moved · hurt for 0.3 s after HP drops and when knocked out (tilted). Falls back to the full zodiac image (`z-<id>`, bob/tilt/flip) if the sheet fails to load. Menus · character select · 도감 keep the full/face zodiac art. Details in `ASSETS.md` §1.

- 하루 미션 (`20261208070813_survival_missions.sql`, shared framework in the root `CLAUDE.md`): table `supabase/functions/_shared/survival/missions.ts` (runs · clears · kills · bosses · cakes · time · long = max). No Edge Function: `survival_finish` counts only accepted runs (`ok and counted`, every mode incl. daily) from the values it already validates, calls `_mission_add('survival')` only when `_mission_const('survival')` exists, and returns top-level `missions`. Client: `src/ui/missions.ts` (main card `#homeMissions`, result card, in-run toast from 20 s), `?local=1` keeps progress on the device (`siasurvival:missions`). Tests: `tests/missions.test.ts`; `tests/sql.test.ts` checks that file is 084 + missions only.

- First-run help (첫 3분 검토 2026-12-10, screen only — no rule / SQL change): when the map screen has nothing to pick (only 들판 open and its 헬 · 무한 locked = a new player, also a fresh `?local=1`), the character screen's button reads '들판으로 출전 ▶' and starts the 4분 run directly (`nothingToPick` in `src/ui/menus.ts`; the E2E start path is `#go` → `#next`). In the run, a hint card (`#howto`, '화면을 누른 채 끌면 움직여요') shows until the player has moved for 1 s of game time, then never again on that device (`siasurvival:howto`). A game over shows why on the result screen (`lostTo` on `GameResult`: the boss being fought, else the crowd, with one tip) and the note says how many 엽전 are left to the cheapest upgrade. Novice numbers (`npm run novice`, `novicePolicy` in `src/game/policy.ts`): 강화 0 들판 — 서툰 사람 avg 1:34, 100 % reach 1:00, 0 % past 2:00 (dies to 큰 도깨비 / the 1:33–2:00 waves), ≈28 엽전 a run; the first minute was not eased (all bots survive it).

## Commands

Run inside `games/survival` (`npm run dev` · `npm test` · `npm run build` as everywhere).

- `games/survival`: `npm run balance -- <runs> [dps|chars|maps|endless|hell] [map,map]` runs the balance sweep (one worker process per CPU core − 1, up to 12; minutes long). `npm run novice -- <runs> [novice|normal|idle]` measures a first run (강화 0, 들판, rat/ox/tiger) for a clumsy player, the normal bot and a player who never moves (one process; ~2 min per 60 runs per bot). `games/tank` has `npm run balance` / `stats`.
