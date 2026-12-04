# 시아스와이프 (games/swipe)

This file holds what is specific to this game. The repository-wide rules (deploy, SQL conventions, shared/*.js, adding a game) are in the root `CLAUDE.md`. The spec is `PRD.md`.

## Structure

- `games/swipe` (5304) — 시아스와이프, 1인 4×4 숫자 합치기 퍼즐 (Threes! rules: every tile moves one cell, 1+2=3, from 3 up equal numbers double, a move that moves nothing is refused, the new tile enters at the far end of one moved line, a 12-card bag of 1·2·3 ×4, a bonus tile (6 … max/8) with chance 1/21 once the board max is ≥ 48, 9 start tiles, game over when no direction moves, score = Σ 3^(log₂(v/3)+1) over tiles ≥ 3). The next tile is drawn ahead (`state.next`, `nextHi` > 0 = bonus with its top value) for the preview. Pure rules in `supabase/functions/_shared/swipe/` (`engine.ts`, numbers in `config.ts`, seeded mulberry32 `rng.ts`, `verify.ts`); `src/rules.ts` only re-exports them. The `swipe-finish` Edge Function re-plays the direction log (a string of `'0'`–`'3'` = up/right/down/left) from the seed `swipe_start` chose and records only when the device's score matches (`142_swipe.sql`: `swipe_state` / `swipe_start` / `swipe_finish_verified` (service role), `swipe_ranking` + `swipe_weekly_ranking` (Monday KST) + `swipe_weekly_last_top`, admins included (132 rule), 시아코인 per finished run (game id `swipe`), the sanity limit `_swipe_const` = `LIMITS` in `src/net/api.ts` (0.05 s per move, 24 h)). Bump `SWIPE_RULES` when the same log gives a different result.
- Screen: `src/ui/app.ts` (board canvas, drag preview — tiles that would move follow the finger halfway and the cells where the next tile may enter light up —, input queue during the 70–120 ms slide, merge bounce + pang particles, praise / '정령 폭풍!' (3+ merges in one move), '처음 만났어요!' for a number above the player's `bestTile`, end: tiles flip one by one to their points, result / pause / how-to (first start, `sia:swipe:howto`)). Spirits: 1 = water, 2 = fire, 3 … 768 = wind, leaf, bolt, earth, heart, dark, water, fire, light (`spiritOf` in `src/ui/themes.ts`), above 768 a crowned light spirit. Spirit art and the spirit yard are imported straight from `games/pang` (`src/game/spirits.js`, `src/ui/scene.js`) — pang changes show up here too. Sounds `swipe*` in `shared/sound.js`.
- Themes (looks only) are `src/ui/themes.ts` (`paintTile` draws body → spirit face → crown → number shrunk to fit), ids/price in `theme-data.ts` (40 시아코인 each, `basic` free, bought per game — block themes don't carry over), bought from the home 🎨 테마 dialog (`theme-shop.ts`) through `swipe_themes` / `swipe_buy_theme` / `swipe_set_theme` (same file 142, checked by `tests/sql.test.ts`).
- Net: `src/net/api.ts` (local API for `?local=1`, keep-before-finish + resend of unsent runs, request time limits), `src/net/world.ts` (shared modules loaded at runtime from `../../shared/`), `src/net/local.ts` (dev flags).

## Commands

- `npm test` — engine (`tests/engine.test.ts`, incl. bot games re-played by `verifyRun`), API (`tests/api.test.ts`), SQL ↔ TS constants (`tests/sql.test.ts`).
- `npm run bot -- <runs> [noise]` — autopilot spread of score / moves / max tile (`src/bot.ts`, 2-ply lookahead). On 2026-12-01, 200 runs: noise 0 → median score ≈ 23k, max tile 768 (1536 in 18%); noise 1 → median ≈ 9.8k, max tile 384.
- `npm run pgcheck -- <pg folder>` — runs every migration in PGlite and checks 142 (grants, start → finish with a re-played bot run, too fast / too late / mismatched score, ranking incl. admin, last week's top, themes). `<pg folder>` = a folder with `@electric-sql/pglite` ≥ 0.4 installed.
- Lobby card `shared/images/card-swipe.png`: `npm run dev`, open `/games/swipe/scripts/card.html?xmas=0`, screenshot the 640×400 canvas (CSS scale).
- Dev: `?local=1` (+ `&seed=123`, `&coins=500`, `&big=1` = start from a board with 384 · 192 · 96 · 48 (bonus tiles + big-number effects), `&xmas=1`).

## Summary (moved from the root CLAUDE.md, 2026-12-04)

`games/swipe` (5304) — 시아스와이프, 1인 4×4 숫자 합치기 퍼즐 (Threes 규칙). Rules in `supabase/functions/_shared/swipe/` (`config.ts` = numbers), re-played by `swipe-finish` (`142_swipe.sql`); themes `src/ui/themes.ts`; `npm test`, `npm run bot -- <runs> [noise]`, `npm run pgcheck -- <pg>`; dev `?local=1&seed=&coins=&big=1`. Imports spirit art from `games/pang`.
