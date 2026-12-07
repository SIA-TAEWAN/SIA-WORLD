# 시아과일 (games/fruit)

This file holds what is specific to this game. The repository-wide rules (deploy, SQL conventions, shared/*.js, adding a game) are in the root `CLAUDE.md`. Spec: `PRD.md`.

## Structure

- `games/fruit` (5311) — 시아과일, 1인 세로 물리 퍼즐 (수박게임 규칙: 과일을 떨어뜨려 같은 과일끼리 합치기, 11단계 체리→수박, 과일이 선 위에 2초 걸치면 끝). The shell (home · pause · result · ranking · 시아코인 · theme shop · pending-run store) is copied from 시아블록; only the board is new.
- **Exception to "re-play at the end"**: the board is a Matter.js physics box (`src/game/world.ts`, fixed 1/60 s step, pure module tested by vitest; feel = `PHYS` in `_shared/fruit/config.ts` — bouncier since 12-05: restitution 0.45, and a merge pops the new fruit up (`pop`) and nudges touching fruits outward (`push`)), and physics does not give bit-identical results on the device and on Deno, so the server does **not** re-play a run. `fruit-finish` only does sanity checks with `supabase/functions/_shared/fruit/verify.ts` (the fruit-level order of the `[x, level, ms]` drop log equals the order from the seed `fruit_start` chose; score · merges · top fruit do not exceed what those drops can produce — `maxOutcome` in `score.ts`), and `fruit_finish_verified` adds the time checks (drops × 0.5 s, the run clock not ahead of real time). A run that fails is finished but not recorded (`verified false`); the log is stored in `fruit_runs.log` for later inspection. Chosen in `PRD.md` "기록과 검증" (casual anti-cheat).
- `supabase/functions/_shared/fruit/` — numbers (`config.ts`: fruit radius / score table, box size, line, drop gap, `LIMITS`, `FRUIT_RULES`), seeded fruit order + scoring (`score.ts`), checks (`verify.ts`). No Matter.js here (Deno imports this folder). Bump `FRUIT_RULES` when numbers change the score or fruit order of the same run (older tabs get '새 버전이 있어요').
- `201_fruit.sql`: `fruit_state` / `fruit_start` (`_require_open('fruit')`) / `fruit_finish_verified` (service role), `fruit_ranking` + `fruit_weekly_ranking` (Monday KST) + `fruit_weekly_last_top`, 도감 = `fruit_bests.top_fruit`, themes `fruit_themes` / `fruit_buy_theme` / `fruit_set_theme` (40 시아코인, ids as 시아블록: jelly · gem · wood · neon · xmas; `basic` = 나무 상자 free). `tests/sql.test.ts` keeps `LIMITS`, theme ids / price and the fruit count equal to the SQL.
- Art: `assets/fruits/default/NN_name.png|svg` (11 fruits, 512×512, made by the owner — **do not redraw or re-export**). `src/ui/art.ts` holds each picture's body centre / radius / colour (PRD table), scales by `physics radius ÷ body radius`, and clips the baked ground shadow away at draw time (it would spin with the fruit). Themes change only the box background (`src/ui/themes.ts`); fruit skins from the PRD are not built yet.
- Fruit order (level 1→11): 체리 · 포도 · 귤 · 딸기 · 배 · 감 · 복숭아 · 사과 · 멜론 · 파인애플 · 수박 — chosen so neighbouring levels never share a colour family (the owner found 체리/딸기 confusing); radius and score belong to the level, so the file-name numbers (`01_cherry`, `02_strawberry` …) are the old order, not the level. Keep `FRUIT_NAMES` in `shared/ranking-dialog.js` equal to `config.ts`.
- Chain: merges since the last drop; from the 2nd on ×1.5 (rounded up). 수박 + 수박 = both vanish, +66.
- Effects (`src/ui/fx.ts`, called from `effects` · `comboFx` · `melonFx` in `src/ui/app.ts`) are looks only — never touch `world.ts` / scores for them. Particles and rings live in fixed pools (`MAX_PARTS` 320 · `MAX_RINGS` 24, oldest slot reused; `tests/fx.test.ts`), no shadows or gradients, big texts (≥ `BAKE_SIZE`) are baked to a small canvas once and drawn as an image, so their pop / wobble costs one image draw (rotating a 90 px outlined text directly re-rasterised it every frame and halved the frame rate in software Chromium). Chain tiers at 2 · 3 · 5 · 8 (`COMBO`, `comboTier`), chain sound climbs `COMBO_SCALE`. `window.__fruit.effects(ev)` / `.fx` (local mode) trigger them for screenshots.
- Ranking tab: `fruit` in `shared/ranking-dialog.js` reuses the 스와이프 tab code (`showSwipe` / `getSwipeRanking(…, 'fruit')`).
- 오늘의 도전 (`20261207020549_daily_more_games.sql`): home 📅 button → `fruit_daily_start()` (`_require_open`, seed `_daily_seed('fruit', day)` = the same fruit order for everyone that day, `fruit_runs.daily` = day, returns today's own best). Physics is still not re-played (same sanity checks as a normal run). `fruit_finish_verified` sends a daily run only to `_daily_record('fruit', score, {fruit, merges})` — no best / weekly / ranking and no 도감 `top_fruit` —, coin as usual, and returns `daily: { day, best, place, total, improved, late }`. Any number of tries a day, best counts; the day's 1st gets 50 시아코인 at 00:10 KST (`20261207020550_daily_top_reward.sql`). Screen: `dailyDay` in `src/ui/app.ts` (HUD '📅 오늘', result 오늘의 도전 N위). Local mode: `dailyStart` seeds from the KST date (`localDailySeed`). Tests `tests/daily.test.ts`.
- Lobby card `shared/images/card-fruit.png` is drawn by `scripts/card.html` (screenshot of the canvas).

## Commands

```bash
npm run dev                 # http://localhost:5311/games/fruit/?local=1  (+ &seed=123  &coins=100)
npm test                    # world (physics · merge · game over) · api · sql
npm run build
npm run pgcheck -- <pg>     # 201_fruit.sql on PGlite (<pg> = folder with @electric-sql/pglite ≥ 0.4)
```

`window.__fruit` (local mode only): `W` (the world), `phase`, `drop(x)`, `startRun()`, `result`, `fx`, `effects(ev)`.
