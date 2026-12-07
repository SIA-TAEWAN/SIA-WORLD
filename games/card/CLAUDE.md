# 시아카드배틀 (games/card)

This file holds what is specific to this game. The repository-wide rules (deploy, SQL conventions, shared/*.js, adding a game) are in the root `CLAUDE.md`.

## Structure

- `games/card` (5300) — 시아카드배틀, 1인 덱빌딩 로그라이크 (십이지 영웅 13 · 3막 + 숨은 4막 · 끝없는 모드 · 오늘의 도전 · 숙련 단계). Rules in `supabase/functions/_shared/card/` (shared with the `card-finish` Edge Function, which re-plays the whole input log from the seed the server chose and records up to the start of the last act, or the whole run when it is over), SQL in `112_card.sql` (`card_start` / `card_state` / `card_finish_verified`, 해피코인 per cleared act, `card_endless_ranking`); `114_card_tune.sql` holds the latest `_card_run_json` / `card_start` / `card_state` (adds `card_runs.start_gold`: admin accounts start normal/endless runs with 10,000 엽전, which `card-finish` reads back for the replay) and `177_card_rules8.sql` the latest `_card_const` (rules 8: 흉내 cannot copy exhaust / power / curse cards); `128_card_clear_once.sql` made `card_finish_verified` count a normal run as a clear once, on the first upload past act 3 — normal ending or entering the hidden act 4; the latest `card_finish_verified` is `20261207073854_card_mastery_best_at.sql` (same + `card_heroes.best_at` = when `best` last rose, which `card_mastery_ranking` uses as the tie-break 'first cleared at'). Bosses met as elites use 60% HP unless their `eliteMod` (`data/enemies.ts`: HP % / attack %, elite fights only) says otherwise. Bump `RULES_VERSION` (and `_card_const('rules')` in a new migration) when the same inputs give a different result.

## Commands

Run inside `games/card` (`npm run dev` · `npm test` · `npm run build` as everywhere).

- `games/card`: `npm run bot -- <runs> [hero,hero] [--mastery=all] [--endless] [--diag]` measures clear rates with the human-like bot `scripts/smart-bot.ts` (9 worker processes, ~2 minutes for 300 runs per hero; `tests/bot.ts` is the simple, fast bot the tests use). Balance changes only need `RULES_VERSION` + `_card_const('rules')` bumped (SQL holds no card/enemy numbers); `npm run json` refreshes `src/data/*.json`. Dev: `?local=1` (+ `&reset=1`, `&foes=fox&kind=boss&hero=dog`, `&act=`, `&seed=`).
