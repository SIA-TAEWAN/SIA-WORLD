# 시아카드배틀 (games/card)

Game-specific notes; repository-wide rules are in the root `CLAUDE.md`. Spec: `PRD.md`. Art and sound: `ASSETS.md`.

One-player deck-building roguelike (game id `card`, lobby group 모험·RPG, opened by the admin through `game_open:card`): one of 13 zodiac heroes climbs a branching map through 3 acts (+ hidden act 4) with a deck from 87 cards and 30 relics. Modes: normal (mastery 0–2), endless, 오늘의 도전. Portrait 430×860; menus are HTML, the battle is a Phaser 3 canvas.

## Folder map

| Path | What |
|---|---|
| `supabase/functions/_shared/card/` | **All rules and data** (Deno style: relative `.ts` imports, no Node / browser API): `run.ts` (`apply` / `replay`, `RULES_VERSION`), `battle.ts`, `map.ts`, `daily.ts`, `verify.ts`, `missions.ts`, `text.ts` (card text from ops), `rng.ts`, `state.ts`, `data/*.ts` |
| `src/game/rules.ts` · `src/data/*.json` | Re-export of the rules · copies of `data/*.ts` made by `npm run json` (`tests/data.test.ts` compares) |
| `src/ui/` | `app.ts` (every HTML screen, save / resume, tutorial, missions card, sound), `fit.ts`, `cards.ts`, `codex.ts`, `resume.ts` |
| `src/scenes/BattleScene.ts` | Battle canvas: input, event playback, effects |
| `src/art.ts` · `src/net/` | Art list and frames · `api.ts` (RPC, `card-finish`, pending queue), `local.ts` (dev flags) |
| `scripts/` · `tests/` | Bots and checks below; `tests/bot.ts` is the simple fast bot the tests use |

## Commands

Run inside `games/card`. Dev port **5300** (`npm run dev` → `http://localhost:5300/games/card/?local=1`).

| Command | What |
|---|---|
| `npm test` · `npm run build` | vitest · `tsc --noEmit && vite build` |
| `npm run json` | Refresh `src/data/*.json` after editing `data/*.ts` |
| `npm run bot -- <runs> [hero,hero] [--mastery=all] [--endless] [--diag] [--simple] [--workers=9]` | Clear rates with the human-like bot `scripts/smart-bot.ts` (~2 min for 300 runs per hero). `--diag` = deaths per act / region / boss. |
| `npm run novice -- [runs] [hero] [--careful]` | Act 1 with a clumsy beginner and the simple bot: first-battle win, act-1 clear, where they fell |
| `npx vite-node scripts/pg-missions.ts -- <pg folder>` | 하루 미션 SQL on PGlite (a folder with `@electric-sql/pglite` ≥ 0.4) |

## Dev flags

`?local=1` works only on the dev server or localhost: no login, no server, saves under `siacard:local:*` (real saves: `siacard:run:<user>:<mode>`). The rest need `local=1`.

| Flag | Effect |
|---|---|
| `&reset=1` | Clear the device save |
| `&seed=<n>` · `&gold=<n>` · `&relics=moonOrb,whetstone` | New-run seed · gold · relics |
| `&act=2..4` · `&elites=<n>` | Start a new run in that act (4 = hidden act) · elite count. Not replay-safe |
| `&foes=fox,acorn` + `&kind=battle` / `elite` / `boss` + `&hero=dog` | Jump straight into a practice battle (`foes=final&kind=boss` = 어둑시니) |
| `&ending=normal` / `true` | Show the ending screens |

Local-mode handles while a battle is open: `window.__cardGame`, `window.__cardRun()` (run state), `window.__cardFit()` (cards whose text overflows — must be `[]`).

## Server

- Edge Function `supabase/functions/card-finish`: `{ rules, runId, log }` → reads `card_runs` (incl. `start_gold`) → `verifyRun` replays the whole log from the server's seed → `card_finish_verified(p_user, p_run, p_result, p_log, p_stats)`. 4xx with a known reason (`REJECTS` in `api.ts`) = rejected (client drops the upload); 401, a gateway 404 / 429, 5xx or a network error = kept in `siacard:pending:<uid>` and retried. A new 4xx reason must be added to `REJECTS`.
- The client uploads at each act boundary and when the run ends. The server records up to the start of the last act (or the whole run when it is over), so another device resumes from the start of that act.
- `RULES_VERSION` (`run.ts`, now **12**) must equal `_card_const('rules')`. Bump both when the same seed + inputs could give a different result (any card / enemy / hero / map number). SQL holds no card or enemy numbers, so a balance change = `RULES_VERSION` + a new migration redefining `_card_const`. A bump makes in-progress runs unresumable. Screen-only and mission-count changes need no bump.

Latest definition of each SQL object:

| Object | Migration |
|---|---|
| tables `card_runs` · `card_heroes` · `card_endless`, `_card_pay_owed`, `_cat_progress_card`, the `game_open:card` row | `112_card.sql` (later columns: `start_gold` 114, `card_heroes.best_at` `20261207073854`, `mission_stats` `20261208033041`) |
| `card_state`, `_card_run_json` | `114_card_tune.sql` |
| `_card_prune` | `117_card_cleanup.sql` |
| `card_start` (6 args, last is `p_retry`) | `189_require_open.sql` |
| `card_finish_verified` (5 args, last is `p_stats`) | `20261208033041_card_missions.sql` |
| `_card_const` | `20261210070527_card_rules12.sql` |
| view `card_mastery_ranking` | `20261209055124_card_mastery_cap.sql` |
| view `card_endless_ranking` | `20261210133708_ranking_no_admin.sql` |

`tests/sql.test.ts` reads the last definition of each function and compares `_card_const` with the TS constants. Add a new card migration to its `CARD_FILES`.

## Invariants and gotchas

- **Determinism**: same seed + same `Input[]` = same state. All randomness is the seeded `Rng`. Each map node has its own stream (`hashSeed(seed, kind, act, row, col)`) and a battle has three (`draw` / `ai` / `fx`), so one choice never shifts another node's rolls. No `Math.random`, clock or `Math.pow` in rules — the endless scale is integer percent, `(100 + 15×(act−1)) / 100`.
- Only accepted inputs go into `run.log`; `run.actStart[]` marks each act's start. The device save skips battle inputs, so quitting mid-battle restarts that battle with the same hand.
- Mastery is 0–2 (owner 2026-12-09). The literal 2 lives in `MASTERY_OPEN`, `_card_const('mastery_open')`, the view `card_mastery_ranking` (`least(best, 2)`), the achievement `card5` and the 마을 monument `mon_card5`. Change them together. Old `card_heroes` rows may still hold 3–5.
- A boss met as an elite has 60% HP unless its `eliteMod` says otherwise. `bossMod` applies only when it is the act boss (`data/enemies.ts`).
- A normal run counts as a clear once, on the first upload past act 3 (normal ending or entering act 4), even if the player then falls to 어둑시니.
- 해피코인: 1 per cleared act (ref `<run>:<act>`). Acts refused by the 15-second rule or the daily cap are paid later by `_card_pay_owed` (next upload or next `card_start`).
- 하루 미션: `p_stats` is cumulative per run; SQL adds only the increase over `card_runs.mission_stats`, and nothing while `_mission_const('card')` is missing.
- Admin accounts start normal / endless runs with 10,000 엽전 (`card_runs.start_gold`, `ADMIN_START_GOLD` = `_card_const('admin_gold')`). `card-finish` replays with the DB value, never the client's.
- Card text is generated from ops (`text.ts`) and must fit the frame at ≥ 9px (`DESC_MIN`). `tests/fit.test.ts` checks every card, plain and upgraded.
- Canvas Hangul: `vite.config.ts` collects the characters of `BattleScene.ts`, `text.ts` and the data files so `main.ts` preloads those Jua subsets. Canvas text written elsewhere falls back to the default font.
- Closing the battle destroys Phaser and calls `WEBGL_lose_context.loseContext()` (iPhone context limit). Phaser runs with `noAudio`; sound goes through `shared/sound.js`. Input is ignored while events play (`busy`).
- Effects (2026-12-24) are presentation only. `hitStop` slows tweens (`tweens.timeScale`), not the scene clock that orders events. Everything is skipped under `prefers-reduced-motion`. HTML effects run once — keep it so: Playwright cannot click an element with an endless transform animation, and buttons must not animate their own transform.
- Start-up (`main.ts` → `boot(user, admitted)`): the server state (a read) and the sounds are fetched while the presence channel is being joined; kept uploads (`siacard:pending`) are sent only after `admitted` resolves true.
- Art names must be in both `ART_FILES` and the folder (`tests/art.test.ts`). Some `e-*` / `b-*-hit` PNGs are also used by 시아던전 · 열린마을 — do not convert them to webp (`ASSETS.md`).

## Ship together

- Rule or data change → `npm run json`, `RULES_VERSION`, a new `_card_const` migration, `CARD_FILES`; `card-finish` deploys with the same commit.
- New card → `data/cards.ts` (+ optional `c-<id>.webp` listed in `CARD_PICS`); its text must pass `fit.test.ts`.
- New mission row → `_shared/card/missions.ts` + the shared `_mission_const` in a new migration (latest `20261223080556_hduel.sql`; framework in `docs/economy.md`).
