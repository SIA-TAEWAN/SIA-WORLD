# 시아핑거 (games/finger)

This file holds what is specific to this game. The repository-wide rules (deploy, SQL conventions, shared/*.js, adding a game) are in the root `CLAUDE.md`.

## Structure

- `games/finger` (5296) — 시아핑거, 1인 턴제 튕기기 RPG. Simulation in `supabase/functions/_shared/finger/` (shared with the `finger-finish` Edge Function, which re-plays the submitted inputs), SQL in `067_finger.sql` (the latest `finger_finish_verified` is `20261208080105_finger_missions.sql`, the latest `_finger_const` `070_finger_limits.sql`).
- **하루 미션** (`20261208080105_finger_missions.sql`, now the latest `finger_finish_verified`: trailing `p_stats jsonb default null`, old 3-arg version dropped; listed in `tests/sql.test.ts` `FILES`). Table `supabase/functions/_shared/finger/missions.ts` (15 rows; stats runs ≥ 3 turns or cleared · clears · stars · star3 · kills · combos (우정 콤보 events) · specials (필살기 events) · floors = tower floors (max)). `replayRun` / `verifyRun` take an optional event sink; `verifyRunStats` = result + stats, used by `finger-finish` (passes `p_stats`) and local mode. Every verified run (daily too) calls `_mission_add('finger')` → `result.missions`; the `_mission_const` 'finger' row comes from a shared migration — until it exists the function skips missions. Screen (`src/ui/missions.ts`): main card `#mis`, toast during play (GameScene hook `onEvents` → `countEvents`), card / line on the stage, tower and daily results. Tests `tests/missions.test.ts`.

## Commands

Run inside `games/finger` (`npm run dev` · `npm test` · `npm run build` as everywhere).

- `games/finger`: `npm run calib` re-tunes stages 2~12 with the autopilot (9 worker processes, minutes long) and `npm run gen` rewrites `_shared/finger/stages-gen.ts`; `npm run tower` measures how high the autopilot climbs the endless tower per level; `npm run sqlrows` prints SQL rows, and `tests/sql.test.ts` checks the finger migrations (its `FILES` list, `067_finger.sql` onwards — add a new migration that redefines them there) against `src/data`. Dev: `?local=1` (+ `&all=1`, `&auto=1`, `&stage=`, `&speed=`).
