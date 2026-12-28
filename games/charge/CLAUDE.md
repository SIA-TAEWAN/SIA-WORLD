# games/charge — 시아돌격대

Single-player crowd runner. The squad runs forward by itself; the player only drags left / right to pick number gates (+N ×N −N ÷N), shoot hordes and dodge boss attacks. 60 stages with stars (12 regions × 5), 끝없는 길 (endless) and 오늘의 길 (daily). Spec in `PRD.md`, art in `ASSETS.md`. Lobby id `charge`, default closed (`open: false`; the admin opens it in the lobby).

## Folder map

| Path | What |
|---|---|
| `supabase/functions/_shared/charge/` | Rules shared with the server: `balance.ts` (numbers, enemies, bosses, leaders), `growth.ts` (upgrades, coins), `stages.ts`, `calib.ts` (generated), `sim.ts`, `autopilot.ts`, `dmath.ts`, `replay.ts` (log, `courseOf`, `verifyWhole`, `CHARGE_RULES`), `missions.ts` |
| `src/data/{balance,growth,stages,calib}.ts`, `src/game/{sim,autopilot,replay}.ts` | Re-exports of the shared files only. Edit the shared files (imports there use `.ts` extensions — Deno) |
| `src/game/progress.ts` | Out-of-run rules (coins, stars, unlocks, cat price). Same rules as the SQL; `?local=1` saves with this file |
| `src/game/{daily,codex,why}.ts` | Daily course / ranking helpers, 요괴 도감 (device only), wipe-cause line |
| `src/net/{api,local}.ts` | Server calls + pending queue, dev flags |
| `src/scenes/GameScene.ts`, `src/scenes/art.ts` | Phaser drawing + fixed-tick loop, optional-art list and sizes |
| `src/ui/app.ts`, `src/ui/missions.ts` | All screens, 하루 미션 card |
| `art/`, `spritecook-assets.json` | Art sources, build scripts, asset ids (see `ASSETS.md`) |

## Commands (dev port 5295)

```bash
npm run dev                   # http://localhost:5295/games/charge/?local=1
npm test                      # vitest: sim, replay determinism, bots through the replay, balance, SQL text checks
npm run build
npm run calib                 # re-measure star calibration → supabase/functions/_shared/charge/calib.ts
npm run sqlrows               # SQL table rows from the game data
npm run novice                # 1-1~1-5 clear rate of human-like bots (UP='{"troops":2}' upgrades, WHY=1 fail causes)
npm run pgcheck -- <pg>       # all migrations in PGlite: start → replay → charge_finish_verified, endless, daily, forgery, grants
```

`<pg>` = a folder with `@electric-sql/pglite` ≥ 0.4 installed.

## Dev URL flags (`src/net/local.ts`)

All need `?local=1`, which works only on the dev server or localhost / 127.0.0.1.

| Flag | Effect |
|---|---|
| `?local=1` | No login, device-only save; the run is still logged and replayed |
| `&stage=7-3` | Skip the menu and start that stage |
| `&speed=4` | Game speed 1–8 |
| `&auto=1` | Autopilot plays |
| `&all=1` | Everything unlocked, nothing recorded (codex too) |
| `&cat=0` / `&cat=cond` | Cat locked with the buy button / locked with the condition unmet (default in local mode: owned) |

No `window` debug handle exists.

## Server side

Edge Function `charge-finish`; RPCs `charge_profile`, `charge_start`, `charge_buy_upgrade`, `charge_stage_tops`.

| Object | Latest definition |
|---|---|
| tables `charge_profiles` · `charge_stages` · `charge_runs` · `charge_endless`, `charge_buy_upgrade`, `_charge_stages`, `_charge_upgrades`, `_charge_profile_json`, open checks | `061_charge.sql` (+ `charge_runs.upgrades / rules / ticks` in 183) |
| `_charge_leaders`, `_charge_unlocked` (cat) | `075_cat_charge.sql` |
| `charge_stages.best_at` + trigger | `079_charge_friends.sql` |
| `_charge_daily_day_ok` | `088_charge_daily_day.sql` |
| `charge_profile` | `102_admin_coins.sql` |
| `_charge_const` (limits + `'rules'`) | `183_charge_verify.sql` |
| `charge_start` | `189_require_open.sql` (= 183 + `_require_open`) |
| `charge_finish_verified` | `20261208072852_charge_missions.sql` |
| `charge_stage_tops`, views `charge_stage_ranking` · `charge_endless_ranking` | `20261210133708_ranking_no_admin.sql` |
| `_mission_const` 'charge' row | `20261223080556_hduel.sql` (latest shared `_mission_const`; every new mission game redefines it — grep) |
| `_coin_min_sec` (charge 20 s) | `20261224234105_sec_coin_lock.sql` (shared, same caveat) |

- `charge_start(stage, leader, mode, day)` stores the run's upgrades snapshot and rules version on `charge_runs` and returns `{ run, upgrades, rules }`. The device builds the run with **those** upgrades (its own profile only when the start call failed = unrecorded run).
- The only input is the finger's x target. Each tick `GameScene` does `aim = aimOf(s.targetX)` (integer px) → `tick(s, aim)` → `LogWriter.push(aim)`. The log is RLE text (`replay.ts` header).
- At the end (clear / wipe / quit) the device sends `{ runId, log, rules }`. `charge-finish` rebuilds the course from the run row (`courseOf`: stage id, endless, or daily seed from `daily_day`), replays with `verifyWhole`, and calls `charge_finish_verified` (service_role only). Time = ticks ÷ 60; the coin multiplier comes from the run's stored `upgrades`, never the current profile. A log that stops before the run ends = quit (fail); input after the end = `after end`. The old client-trusting `charge_finish` is dropped.
- One request, no chunks: the longest run (endless 1 h = 216,000 ticks) fits the CPU limit (`tests/replay.test.ts` measures it).
- Client: "기록 확인 중…" while `charge-finish` runs. 4xx = rejection (dropped, toast). 401 / 5xx / network → kept in `siacharge:pending:<uid>` (max 5) and re-sent before the next start; entries without a `log` are discarded.
- 하루 미션 (shared framework, `docs/economy.md`): `verifyWhole` returns `stats` (`missionStats(s, ticks, true)`), `charge-finish` passes `p_stats`, `charge_finish_verified` calls `_mission_add('charge')` for every verified run (quits too) and returns `result.missions`. Local mode keeps progress on the device (`addRun`).
- 오늘의 길: recorded through `_daily_record` from the verified finish, under the day the run started. The date comes only from `dailyTodayStrict()`. The menu button has class `daily-entry`, hidden by `shared/theme.css` while `DAILY_ON` is false in `shared/daily.js` (owner 2026-12-10); server and records still work.

## Invariants and gotchas

- **Nothing on screen may change the sim.** Only `tick(s, aim)` moves the run, or replays diverge. All effects (gate puff, hit flinch, boss stomp, confetti, shakes — added 2026-12-24) read the state and draw; they are skipped under `prefers-reduced-motion` (`CALM`).
- **Determinism:** shared rule files use only + − × ÷, `Math.floor/ceil/round/min/max/abs/sqrt` and `dpow`. Never `Math.pow/exp/log/sin/…` there (a test scans for them): JavaScriptCore (iPhone) and V8 (server) may differ in the last bit. No randomness, fixed 1/60 s tick.
- **Rules version:** a change that makes the same log give a different result (sim, stage data, balance numbers, upgrade effects) must bump `CHARGE_RULES` in `replay.ts` **and** `_charge_const('rules')` in a new migration (`tests/sql.test.ts` compares). Runs started under the old version get `old rules`. Mission stats do not need a bump.
- Out-of-run numbers live twice: `growth.ts` / `progress.ts` and the SQL tables. `tests/sql.test.ts` compares; `npm run sqlrows` prints the rows.
- The crowd starts at x = 0, exactly in the gap of a two-gate row, so a player who never drags passes no gate and is wiped in 1-1 (`tests/why.test.ts`). Hence the first-run hint and swaying 👆 (`#hand`) until the crowd has moved once (`|x| > 40`, then `siacharge:dragged`), and the `.why` line on a wipe (`src/game/why.ts`).
- **Loading / drawing (keep it this way).** The Phaser loop sleeps behind the pause popup and, once the confetti is over, the result popup (`restGame` / `wakeGame` in `app.ts`; the last frame stays on the canvas). A sleeping game must be woken before it is destroyed (`closeGame` does it): Phaser handles `destroy` on the next frame. On tab return it wakes for 0.7 s and sleeps again, and `guardGl`'s `onRestored` draws one frame, so a canvas the phone cleared is repainted. Start-up (`main.ts`): the profile and owned characters (reads) are fetched during the presence wait; kept results are uploaded only after the capacity check, and an admin's `charge_profile` (it writes test coins) also waits. Owned characters are re-asked on tab return at most every 30 s (`OWNED_FRESH_MS`).
- Art listed in `ART_FILES` (`art.ts`) must exist in `public/art/`, otherwise every run requests a 404. Missing art falls back to code drawing.
- Polish pass 2026-12-28 (same list as the Elemental games): press reactions on `.bar .back`, `.leader`, `.region`; an upgrade the player cannot afford is no longer `disabled` but `.btn.lack` (dimmed) and a tap toasts '엽전이 N닢 모자라요' without calling the server (`data-cost` on the button).
- Playwright: never put an endless transform animation on a clickable element (buttons may glow, they must not move).
- Code comments cite `PRD.md` chapters (6 대장 · 7 요괴 · 8 스테이지 · 9 성장 · 10 화면 · 11 랭킹 · 12 서버) and `ASSETS.md` 2장 — keep those numbers when editing the docs.

## Ship together

- Rule change → shared files + `CHARGE_RULES` + new migration with `_charge_const('rules')` + deploy `charge-finish`.
- Stage / upgrade / leader data → `npm run calib` (stars), `npm run sqlrows` → SQL rows in a new migration, `npm test`, `npm run pgcheck`.
- Mission table (`missions.ts`) → the `_mission_const` 'charge' row in a new migration.
