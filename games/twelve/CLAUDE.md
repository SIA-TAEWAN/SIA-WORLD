# 시아열두길 (games/twelve)

This file holds what is specific to this game. The repository-wide rules (deploy, SQL conventions, shared/*.js, adding a game) are in the root `CLAUDE.md`.

## Structure

- `games/twelve` (5297) — 시아열두길, 1인 실시간 액션 RPG (12지형 × 8맵 · 장비 · 끝없는 탑; 12지형 + 최종보스맵 `final`(열쇠 12개)까지 열림 — 보통 모드 엔딩·고양이 구매, 그 뒤 어려움 모드(같은 96맵 + `final`, Lv66~99 · `twelve_set_mode`)와 진짜 엔딩까지). Fixed-timestep simulation in `src/game/sim.ts`; maps finish through `twelve_start` / `twelve_finish` and the tower through `twelve_tower_start` / `_floor` / `_end`, all in `078_twelve.sql` (the server recomputes exp · 엽전 · drops from kill counts and the run seed). 078 is live: the data tables (map rows, levels, items, …), `twelve_start` (final map needs 12 keys, hard mode needs the normal final cleared), `twelve_finish` and `_twelve_region_open` are redefined by `094_twelve_full.sql` with `create or replace`, which also adds `twelve_set_mode`.

## Commands

Run inside `games/twelve` (`npm run dev` · `npm test` · `npm run build` as everywhere).

- `games/twelve`: balance numbers live in `src/data` (`economy.ts`, `growth.ts`, `tower.ts`, …) and the tables between `-- <gen:name>` markers are written by `npm run sqlgen` into the file holding each table's latest definition (`blockFile` in `src/data/sqlrows.ts`: the map table `_twelve_maps` in `109_twelve_short_maps.sql`, the rest in `094_twelve_full.sql`; 094 is live and its old `maps` block stays as is) — never by hand; `tests/sql.test.ts` compares 078 + 094 + 109 (the last definition of each function). `npm run gen` regenerates the map files `src/data/maps/r01~r12.ts`, `npm run pace` prints the play-time / level curve with the autopilot (normal + hard, ~4 minutes; `-- 12` normal only, `-- hard` hard only from a `PACE_CACHE` folder, `-- weapons` compares the four weapons), `npm run tower` shows how high the autopilot climbs the endless tower. The rules exist twice — `src/game/progress.ts` · `drops.ts` · `rules.ts` · `tower.ts` and the SQL RPCs — and `scripts/pg-expect.ts` + `scripts/pg-check.mjs` run both against PGlite step by step (PGlite is not in the repo: install it in any folder, see `games/twelve/PROGRESS.md`). Dev: `?local=1` (+ `&map=1-3`, `&lv=`, `&god=1`, `&all=1`, `&hero=`, `&weapon=`, `&mode=hard`).
