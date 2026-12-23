# 해피듀얼 (games/hduel)

This file holds what is specific to this game. The repository-wide rules are in the root `CLAUDE.md`. The spec is `PRD.md` (screens: `art/prd-screens.webp` — layout only: the ordinary monsters in it are placeholders, the real units are the 10 knights and 10 bosses).

**Status: spec only, no package yet.** Start with `/new-game hduel 해피듀얼` and follow `PRD.md` '개발 순서'. Replace this section with the real structure once the package exists.

## Decisions that differ from the other games

- **Id `hduel`, not `duel`**: 도전장 already owns `shared/duel.js`, the `duels` table and the `duel_*` / `_duel_*` functions. Every SQL name of this game starts with `hduel_`.
- **Look**: the Elemental Knights skin (navy panels, gold frames, cyan gems, Pretendard), like `games/idle` — not the cream `DESIGN.md` look. Only the way back to the lobby and the shared ranking dialog keep the HAPPY WORLD look.
- **Reuse `games/idle`**: its `public/art/` (ui · icons · skills · fx · knights · rigs), `public/fonts/` and `src/battle/rig.ts` (the knight skeleton) are the starting point. Import them at build time as other packages do (root `CLAUDE.md` 'Packages import from each other'), don't copy.
- **Server**: re-play at the end (root `CLAUDE.md` 'Server rules for a new game', option 1; model `block-finish` + `122_block.sql`). `hduel_start` stores the seed, my deck and the opponent's deck snapshot; the device plays and sends the input log (summon · move · merge · boost pick · ready); `hduel-finish` re-plays it — summons, the opponent AI and the battles all come from the seed — and calls `hduel_finish_verified`.
- The battle must be bit-identical on iPhone Safari, Chrome and Deno: integer fixed-tick engine, seeded `Rng`, no `Math.pow` / `sin` / `cos`. `PRD.md` writes stats as 2× per star: build tables by multiplication.
- **No real-time PvP in the first version.** The opponent is an AI or another player's saved deck driven by the same AI.
- **No gacha, no card levels**: units are unlocked by picking 1 of 3 not-yet-owned units at set win counts; every unit has the same strength for everyone.
- 해피코인: 1 per finished, server-re-played match that lasted 60 s or more of server time, through `_grant_sia_coin` (add the `_coin_min_sec` / `_coin_play_ok` rows), plus the shared daily-mission framework. Ranking joins `rank_profiles`.

## Art

- 20 units × ★1–★4 = 80 pictures; 21 exist, 59 are new (`PRD.md` '그림 제작'). Until a picture exists, draw the nearest existing stage scaled / tinted so the game is playable with the 13 units that have art.
- New pictures are made by the owner with Scenario (not SpriteCook), one unit per 1024×1024 picture, strict side view facing right, transparent, legs apart so it can be cut into a rig later — the rules and prompt frames are in the private `elemental-knights` repository, `docs/ART.md` and `docs/art_prompts/` (owner's PC: `C:\Claude\elemental-knights`, read only). Never generate them without being asked: they cost credits.
- Keep the 1024 px originals outside `public/` (they are reused by other games); ship 256 px WebP. Record every asset id and prompt in `ASSETS.md`.
- Boss pictures that exist: `elemental-knights/game/art/monsters/<id>.png` (six floor bosses), `game/art/tower/boss_side.png`, `game/art/wboss/boss_side.png`, `game/art/raid/boss_side.png`.
