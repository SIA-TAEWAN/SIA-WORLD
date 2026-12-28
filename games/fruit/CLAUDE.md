# 시아과일 (games/fruit)

Game-specific notes. Repository-wide rules (deploy, SQL conventions, `shared/*.js`, adding a game) are in the root `CLAUDE.md`. Spec: `PRD.md`. Art: `ASSETS.md`.

시아과일 is a one-player portrait physics puzzle (suika-style): drop fruits into a box, two equal fruits merge into the next of 11 levels (체리 → 수박), and the run ends when a settled fruit stays above the line for 2 s. The shell (home, pause, result, ranking, theme shop, pending-run store) follows 시아블록.

## Folder map

| Path | What |
| --- | --- |
| `src/game/world.ts` (rules via `src/rules.ts` → `_shared/fruit`) | `World`: Matter.js box, fixed 1/60 s step, merge / chain / game over. Pure module (no DOM), tested by vitest |
| `src/ui/app.ts`, `src/ui/missions.ts` | screens, input (`tryDrop`), run kinds (normal / daily / league / duel — the last two only for runs started before the 2026-12-25 removal, see Server), result, first-run coach, effect calls, mission card |
| `src/ui/fx.ts` | particles, rings, baked texts (looks only) |
| `src/ui/art.ts` | fruit pictures: `FILES` (level → file), `ART` (body centre / radius / colour), `unshadow` |
| `src/ui/themes.ts`, `theme-data.ts`, `theme-shop.ts` | box themes, backdrop art loading, shop dialog |
| `src/net/api.ts` | server API + local API (`createLocalApi`), pending-run store (`PENDING_MAX` 5), timeouts 10 s RPC / 20 s finish |
| `src/net/world.ts` | runtime imports of `shared/*.js` (auth, presence `fruit-lobby`, sound, ranking, puzzle league, duel) |
| `supabase/functions/_shared/fruit/` | `config.ts` (numbers, `PHYS`, `LIMITS`, `FRUIT_RULES`), `score.ts`, `verify.ts`, `missions.ts`, `rng.ts`. No Matter.js here (Deno imports it) |
| `supabase/functions/fruit-finish/` | Edge Function that records a finished run |
| `scripts/` | `pg-check.ts`, `novice.ts`, `card.html` + `card.ts` (lobby card) |

## Commands

```bash
npm run dev                 # port 5311 → http://localhost:5311/games/fruit/?local=1
npm test                    # world · api · sql · art · fx · daily · league · missions
npm run build               # tsc --noEmit && vite build
npm run pgcheck -- <pg>     # 201_fruit.sql + missions on PGlite (<pg> = folder with @electric-sql/pglite ≥ 0.4). Not part of npm test
npm run novice [n]          # run length / score of a random-drop bot and a decent bot
```

URL flags:

- `?local=1` — no login, records in `localStorage` (`siafruit:local`), no ranking, no league, no duel. Works only on the dev server or localhost.
- `&seed=123` — fixed fruit order. `&coins=100` — coins for the theme shop. Both local mode only.
- `?league=1` — from the lobby banner: opens the league confirm dialog after boot, then is removed from the URL. No new league run can start since 2026-12-25 (see Server).
- `?duel=<id>` — from a lobby 도전장 card: read and removed at the end of `startApp` (ignored in local mode). Only 도전장 sent before 2026-12-25 exist.

`window.__fruit` (local mode only): `W` (the world), `phase`, `drop(x)`, `startRun()`, `fx`, `effects(ev)`, `texts`, `result`, `missions`.

## Server

The server does **not** re-play a run. Matter.js does not give bit-identical results on the device and on Deno, so this game is the exception to the repository rule "re-play at the end".

- `fruit-finish` reads the run and its seed, then `verifyRun` (`verify.ts`): log shape `[x, level, ms][]`, the level order equals the seed's order (`fruitSequence`), score / merges / top fruit ≤ `maxOutcome`. Bad shape → 4xx (client drops the run). Over a limit → finished with `verified false`, not recorded.
- **Closed for new league and duel runs** (`20261224234106_sec_fruit_league.sql`, because the score is only bounded, not re-played): fruit is out of `_pleague_games` and `_duel_games`, so no fruit league week is picked, `puzzle_league_start` refuses it and no fruit 도전장 can be created. A league run or 도전장 started before that can still finish (the code paths below stay for them), and a week that is still fruit pays no prize (`_pleague_settle`). `shared/puzzle-league.js` / `shared/duel.js` keep the fruit row as `old: true`. Details: `docs/daily-and-leagues.md`.
- `fruit_finish_verified` (service role) adds time checks: elapsed ≥ drops × 0.5 s, the run clock not more than 2 s ahead of real time, started within 24 h (`_fruit_const` = `LIMITS`).
- 수박 팡: `World.pops` (run-clock ms of each 수박 + 수박) → `checkPops` → accepted count `melons`. A failed pop check sets it to 0 and leaves the run alone.
- `FRUIT_RULES` (`config.ts`, now 1): bump when a change alters the score or the fruit order of the same run. Older tabs then get '새 버전이 있어요'. Mission numbers, effects and input feel do not need a bump.

Latest definitions:

| Object | Migration |
| --- | --- |
| tables `fruit_runs` / `fruit_bests` / `fruit_weekly`, `fruit_start`, `_fruit_const`, themes (`fruit_themes` / `fruit_buy_theme` / `fruit_set_theme`, `_fruit_theme_ids`, `_fruit_theme_price`) | `201_fruit.sql` |
| `fruit_finish_verified` | `20261210091849_duel.sql` |
| `fruit_state`, `fruit_weekly_last_top`, views `fruit_ranking` / `fruit_weekly_ranking` (admins excluded) | `20261210133708_ranking_no_admin.sql` |
| `fruit_daily_start`, `fruit_runs.daily` | `20261207020549_daily_more_games.sql` |
| table `fruit_missions`, `_fruit_missions_of`, `_fruit_mission_view` | `20261207055342_fruit_melon_missions.sql` |
| `fruit_missions()` (adds `locked: true` while the account's `_reward_lock` is set; the card then shows `MISSION_LOCK_TEXT`) | `20261225025137_lock_notice_firsts_disputes.sql` |
| `_fruit_mission_add` (pays 0 while the account's `_reward_lock` is set) | `20261224234105_sec_coin_lock.sql` |
| `_fruit_mission_const`, `_mission_day_cap` (150) | `20261217031117_coin_economy_limits.sql` |
| `_coin_min_sec` (`fruit` = 30 s), `_grant_sia_coin` (no per-run coin while `_reward_lock` is set: fruit is in `_coin_unverified_games()`), `_pleague_settle` | `20261224234105_sec_coin_lock.sql` |
| `_pleague_record` | `20261207094056_puzzle_league.sql` |
| `puzzle_league_start`, `puzzle_league_forfeit` | `20261215051434_bls.sql` |
| `_pleague_games`, `_duel_games` (fruit removed) | `20261224234106_sec_fruit_league.sql` |

## Keep equal (tests check most of these)

- `LIMITS`, theme ids / price (`theme-data.ts`), fruit count ↔ SQL: `tests/sql.test.ts`.
- `MISSION_POOL` and rewards in `missions.ts` ↔ `_fruit_mission_const`: `tests/missions.test.ts`, `npm run pgcheck`.
- Fruit names / order: `FRUITS` in `config.ts` ↔ `FILES` / `ART` in `art.ts` ↔ `FRUIT_NAMES` in `shared/ranking-dialog.js`.
- Mission id `total8k` has need 4,000. Do not rename it: `fruit_missions.done` is keyed by id, and a rename pays today's clearers again.

## Invariants and gotchas

- Fruit level order is 체리 · 포도 · 귤 · 딸기 · 배 · 감 · 복숭아 · 사과 · 멜론 · 파인애플 · 수박. Radius and score belong to the level. File-name numbers (`01_cherry`, `02_strawberry` …) are an older order — map through `FILES` in `art.ts`.
- The 11 fruit pictures are the owner's. **Do not redraw or re-export them.**
- `art.ts` removes the baked ground shadow at load (`unshadow`: below body centre + r/2, alpha ≤ `SHADOW_ALPHA` 140 → 0), because the shadow would spin with the fruit. Do not clip to a circle instead: that cut the sides off wide fruits (감 · 사과). 감 is flatter, so `ART[].round` 1.11 draws it narrower and taller.
- Polish pass (2026-12-28, screen only): `.wait` (style.css) puts a spinning ring on the button just pressed while the server answers — `pressedBtn` / `waitOn` in `app.ts` (start, 다시 하기, 랭킹, 테마; theme rows in `theme-shop.ts`). Pill buttons and ← HAPPY WORLD shrink on press.
- Effects are looks only. `fx.ts`, `effects` / `comboFx` / `melonFx`, score count-up, landing squash and dust, ring pop must never touch `world.ts` or scores. They honour `prefers-reduced-motion` (`CALM`).
- `fx.ts` uses fixed pools (`MAX_PARTS` 320, `MAX_RINGS` 24, oldest slot reused), no shadows or gradients. Texts ≥ `BAKE_SIZE` are baked to a small canvas once: rotating a large outlined text directly halved the frame rate in software Chromium.
- No endless transform animation on a clickable element (Playwright waits for it to be stable). `.bestbox.beat` animates only brightness and the inner number.
- `tryDrop` remembers a press during the drop gap only when ≤ `QUEUE_TICKS` (9 ticks = 0.15 s) of the gap is left. Earlier presses are dropped, so a double click does not drop a second fruit.
- Start-up (`main.ts`): state, themes and missions (reads) are requested while the presence channel is being joined. Only reads may start before the capacity check.
- League and duel runs (old ones only; new ones are closed, see Server): one attempt, no 처음부터 in the pause menu, no mission watch, result by `renderLeagueResult` / `renderDuelResult`; best, weekly, 도감, missions and coins are not touched. A duel run that fails the check scores 0.
- Daily runs go only to `_daily_record('fruit', …)` (no best / weekly / 도감) but do count for missions and the run coin. The entry button `#dailyBtn` has class `daily-entry`, hidden site-wide while `DAILY_ON` in `shared/daily.js` is false; the server side still works.
- Mission and 수박 팡 coins go straight to `wallets` and `fruit_missions.coins` / `melon_coins`, never `sia_coin_logs`. The `+5 🪙` on the 수박 팡 text is a local guess; the server decides.
- Art rules (theme art loaded per theme, no relative `url()` in CSS variables, no painted walls in box art) are in `ASSETS.md`.

## Ships together

- Numbers that change score or fruit order: `config.ts` + `FRUIT_RULES` bump + deploy `fruit-finish` + the game build.
- `LIMITS`, themes, mission table or rewards: TS + a new migration in the same change (never edit an applied migration).
- Lobby card: `scripts/card.html` screenshot → `shared/images/card-fruit.png`, then `python scripts/make-webp.py shared/images/card-fruit.png` from the repository root.
