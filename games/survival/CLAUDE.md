# 시아서바이벌 (games/survival)

This file holds what is specific to this game. The repository-wide rules (deploy, SQL conventions, shared/*.js, adding a game) are in the root `CLAUDE.md`.

## Notes

- 서바이벌 is single-player: the simulation runs on the device and the server validates results in SQL (`survival_start` / `survival_finish`: elapsed-time check, per-second caps, kill floor, overlap check). The validation constants exist twice — `_survival_const` in SQL and `LIMITS` in `games/survival/src/game/progress.ts` — and `tests/sql.test.ts` reads the migration files to assert they match. A new migration that redefines these functions must be added to the list that test reads.

- The player on the field is drawn from the shared side-view action sheet `shared/images/side/<id>.png` (loaded at runtime via `sideUrl`, not copied): idle · run frames in the bubble/race order (1,4,2,3,4,2) by distance moved · hurt for 0.3 s after HP drops and when knocked out (tilted). Falls back to the full zodiac image (`z-<id>`, bob/tilt/flip) if the sheet fails to load. Menus · character select · 도감 keep the full/face zodiac art. Details in `ASSETS.md` §1.

- 하루 미션 (`20261208070813_survival_missions.sql`, shared framework in the root `CLAUDE.md`): table `supabase/functions/_shared/survival/missions.ts` (runs · clears · kills · bosses · cakes · time · long = max). No Edge Function: `survival_finish` counts only accepted runs (`ok and counted`, every mode incl. daily) from the values it already validates, calls `_mission_add('survival')` only when `_mission_const('survival')` exists, and returns top-level `missions`. Client: `src/ui/missions.ts` (main card `#homeMissions`, result card, in-run toast from 20 s), `?local=1` keeps progress on the device (`siasurvival:missions`). Tests: `tests/missions.test.ts`; `tests/sql.test.ts` checks that file is 084 + missions only.

## Commands

Run inside `games/survival` (`npm run dev` · `npm test` · `npm run build` as everywhere).

- `games/survival`: `npm run balance -- <runs> [dps|chars|maps|endless|hell] [map,map]` runs the balance sweep (one worker process per CPU core − 1, up to 12; minutes long). `games/tank` has `npm run balance` / `stats`.
