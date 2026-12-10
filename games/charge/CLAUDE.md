# games/charge — 시아돌격대

1인 무리 달리기 (스테이지 60개 + 별 · 끝없는 길 · 오늘의 길). Spec in `PRD.md`, art notes in `ASSETS.md`. Dev port 5295.

## Where things live

- **Rules and data are shared with the server** in `supabase/functions/_shared/charge/` (`balance.ts`, `growth.ts`, `stages.ts`, `calib.ts`, `sim.ts`, `autopilot.ts`, `dmath.ts`, `replay.ts`). `src/data/{balance,growth,stages,calib}.ts`, `src/game/sim.ts`, `src/game/autopilot.ts`, `src/game/replay.ts` only re-export them. Edit the shared files; imports there use `.ts` extensions (Deno).
- `src/game/progress.ts` — out-of-run rules (coins, stars, unlocks). The server applies the same rules in SQL; local mode (`?local=1`) uses this file.
- `src/net/api.ts` — server calls; `src/scenes/GameScene.ts` — Phaser drawing + the fixed-tick loop; `src/ui/app.ts` — screens.

## Server verification (183_charge_verify.sql, Edge Function `charge-finish`)

- `charge_start(stage, leader, mode, day)` (latest `189_require_open.sql` = 183 + `_require_open`) stores the run's upgrades snapshot and rules version on `charge_runs` and returns `{ run, upgrades, rules }`. The device builds the run with **those** upgrades (falls back to its profile only when the start call failed = unrecorded run).
- The only player input is the finger's x target. Each tick `GameScene` does `aim = aimOf(s.targetX)` (integer px) → `tick(s, aim)` → `LogWriter.push(aim)`. The log is RLE text (`replay.ts` header). Nothing else may change the sim from the screen, or replays diverge.
- At the end (clear / wipe / quit) the device sends `{ runId, log, rules }` to `charge-finish`, which rebuilds the course from the run row (`courseOf`: stage id, endless, or daily seed from `daily_day`), replays with `verifyWhole`, and calls `charge_finish_verified` (service_role only; body = 120's `charge_finish` with `me = p_user`, time = ticks ÷ 60, rules check, coin upgrade multiplier from the run's stored `upgrades` — never the current profile). The old client-trusting `charge_finish` is dropped. A log that stops before the run ends = quit (fail); input after the end = `after end`.
- One request, no chunks: replay costs ≈1.4 µs/tick, so the longest run (endless 1 h = 216,000 ticks) is ≈0.3 s (`tests/replay.test.ts` measures it).
- **Determinism:** the sim uses only + − × ÷, `Math.floor/ceil/round/min/max/abs/sqrt` and `dpow` (`dmath.ts`, basic-ops-only pow). Never use `Math.pow/exp/log/sin/...` in the shared rule files (a test scans for them): JavaScriptCore (iPhone) and V8 (server) may differ in the last bit.
- **Rules version:** a change that makes the same log give a different result (sim, stage data, balance numbers, upgrade effects) must bump `CHARGE_RULES` in `replay.ts` **and** `_charge_const('rules')` in a new migration (`tests/sql.test.ts` compares). Runs started under the old version get `old rules`.
- Client shows "기록 확인 중…" while `charge-finish` runs. 4xx answers are rejections (dropped, toast); 401 / 5xx / network → kept in `siacharge:pending:<uid>` (max 5) and re-sent before the next start. Pending entries without a `log` (pre-183) are discarded.

## 하루 미션 (20261208072852_charge_missions.sql)

- Shared framework (root CLAUDE.md). Table `supabase/functions/_shared/charge/missions.ts` (15 rows; stats runs ≥ 20 s or cleared · clears · stars · star3 · kills · peak troops (max) · far = endless/daily m (max)). `verifyWhole` returns `stats` (`missionStats(s, ticks, true)`), `charge-finish` passes `p_stats`; `charge_finish_verified` (trailing `p_stats jsonb default null`, old 11-arg version dropped) calls `_mission_add('charge')` for every verified run (quits too) and returns `result.missions`. The `_mission_const` 'charge' row comes from a shared migration — until it exists the function skips missions.
- Screen (`src/ui/missions.ts`): main-screen card `#mis`, toast during play (`onFrame` → `missionStats(s, log.ticks, false)`), result card / line. Local mode keeps progress on the device (`<key>:missions`, `addRun`). Tests `tests/missions.test.ts`.

## First-run help (screen only, no rules)

- The crowd starts at x = 0, exactly in the gap between a two-gate row, so a player who never drags passes no gate and is wiped in 1-1 (`tests/why.test.ts`). Until the crowd has moved once (`|x| > 40`) the game screen keeps the hint '누른 채 좌우로 끌어 파란 문을 지나세요' plus a swaying 👆 (`#hand`); after that `siacharge:dragged` is stored and later runs show the old 3-second hint.
- Result card on a wipe: `src/game/why.ts` collects the last loss cause from sim events (clash · fire · obstacle · bossHit · burn · red gate, or "no blue gate passed") → `.why` line with a tip. A failed run also shows '💪 강화하기' when some upgrade is affordable.

## Commands

```bash
npm test                      # vitest (replay determinism, bot runs through the replay, SQL text checks)
npm run build
npm run calib                 # re-measure stage calibration → supabase/functions/_shared/charge/calib.ts
npm run sqlrows               # SQL table rows from the game data
npm run novice                # 1-1~1-5 clear rate of human-like bots (idle / novice / casual; UP='{"troops":2}' for upgrades, WHY=1 for fail causes)
npm run pgcheck -- <pg>       # all migrations in PGlite: start → replay → charge_finish_verified, endless, daily, forgery, grants
```

`<pg>` = a folder with `@electric-sql/pglite` ≥ 0.4 installed. Dev URL flags: `?local=1` (no login, device-only save, still replays the log), `&stage=7-3`, `&speed=4`, `&auto=1`, `&all=1` (nothing recorded).
