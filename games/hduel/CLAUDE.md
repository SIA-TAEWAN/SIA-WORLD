# 해피듀얼 (games/hduel)

This file holds what is specific to this game. The repository-wide rules are in the root `CLAUDE.md`. The spec is `PRD.md` (screens: `art/prd-screens.webp` — layout only: the ordinary monsters in it are placeholders, the real units are the 10 knights and 10 bosses).

Stack: Vite + TypeScript + Phaser 3.90 (the board only; every other screen is HTML). Dev port 5320.

## Commands (run in `games/hduel`)

```bash
npm run dev        # http://localhost:5320/games/hduel/?local=1
npm test           # vitest: rules, same seed → same result, rejected logs, mission table
npm run build      # tsc --noEmit && vite build
node --experimental-strip-types scripts/sim.ts 3000   # AI vs AI balance sweep (win rate per unit, ★4 frequency)
python scripts/copy-art.py <elemental-knights folder>                            # boss pictures from the elemental-knights repository → public/art/units (256 px WebP)
python scripts/make-art.py <folder of 1024 px PNGs from Scenario>                # new unit pictures → public/art/units (256 px WebP, feet on the bottom line)
python scripts/make-faces.py <elemental-knights folder> <folder of face sheets> [rig key ...]  # face sheets → art/rigs/faces/<key>/head_<expression>.png (run make-rigs.py after it)
python scripts/make-rigs.py <elemental-knights folder> [rig key ...]                 # art/rigs/specs/*.json → public/art/rigs/<key>.webp + src/data/rigs.gen.json (the six new knights' skeletons)
# from the repository root: the migration in a real Postgres (PGlite ≥ 0.4 installed in <pg folder>)
node --experimental-strip-types scripts/pg-hduel.ts <pg folder>
```

Dev URL flags (with `?local=1`; state is kept in `localStorage` `sia:hduel:local`): `&reset=1` (wipe the save), `&units=all` (own all 20 units), `&wins=N`, `&seed=N` (fixed match seed).

## Structure

- **Rules** — `supabase/functions/_shared/hduel/` (pure TS, shared with the Edge Function, `.ts` import extensions): `rng.ts`, `data.ts` (20 units, roles, pairs, 12 boosts, every number in `K`, `HDUEL_RULES`), `battle.ts` (`Battle`: integer 20-tick/s engine, cells `row × 3 + col`, column 2 is the front), `match.ts` (`newMatch` · `applyInput` · `verifyRun` · the opponent AI · `botInputs`), `missions.ts`.
- **Inputs** (the log the device sends): `['s']` summon, `['m', from, to]` move or merge, `['p', 0|1]` pick of the 'choose' boost, `['r']` ready (the AI prepares its side, the battle runs), `['b', 0|1|2]` boost pick after round 2.
- **Server** — `supabase/functions/hduel-finish/index.ts` re-plays the log (`verifyRun`) and calls `hduel_finish_verified`. SQL in the `*_hduel.sql` migration: `hduel_profiles` (units · deck · wins · rating · offer), `hduel_runs`, `hduel_rated_days` (one rated match per opponent per day), `hduel_state()` · `hduel_start(p_deck, p_opp, p_rules)` · `hduel_pick(p_unit)`, view `hduel_ranking`. `_hduel_units()`, `_hduel_starters()` and `_hduel_pick_wins()` repeat lists of `data.ts`; `scripts/pg-hduel.ts` checks they match.
- **Own rigs**: the six new knights (`k_lightning` … `k_dark`, `<key>` = ★1/★2, `<key>_3` = ★3) have their own skeletons in `public/art/rigs` + `src/data/rigs.gen.json`, registered into idle's `rig.ts` with `registerRigs` (`looks.ts`). A static `public/art/units/<unit>_<star>.webp` wins over the rig, so those knights have no ★1–★3 static file — only `_4` and `_face`. Pipeline and asset ids: `ASSETS.md`. `dev-rigs.html` / `src/dev-rigs.ts` is a dev-only viewer (not a build input).
- **Ready input and the command**: the screen first plays `previewRound(match)` (a copy; the real match is untouched), and only when the battle ends applies `['r']` or `['r', tick]` (tick = when the player pressed 응원). `Battle(setup, seed, cmd)` must give the same result live and replayed. Opponent kinds `tower` (needs `level`, stored in `hduel_runs.level` and passed to `verifyRun`) and `friend` (`hduel_start(..., p_target)`).
- **Changing a rule**: raise `HDUEL_RULES` (`data.ts`) and `_hduel_rules()` (a new migration) together; a match started under the old number is refused ('old rules').
- **Client** — `src/main.ts` (login, sound, boot), `src/ui/app.ts` (all HTML screens and the match flow), `src/board/scene.ts` (Phaser: the 3×3 prep grid with drag to move / merge, and the battle playback, which steps the same `Battle` and draws its events), `src/board/looks.ts` (which picture a unit uses), `src/net/api.ts` (Supabase or the `?local=1` save), `src/net/world.ts`.
- **Counting**: AI 쉬움 is practice (no win, coin or mission). AI 보통 · 어려움 and saved decks count wins (unit picks), the coin and missions. Only saved-deck matches move the rating (+20 / −10).
- **Art**: `looks.ts` globs `games/idle/public/art` at build time. A file `public/art/units/<unit id>_<star>.webp` is used for that unit and star (`<unit id>_face.webp` for cards). All 59 new stage pictures and 7 card pictures are in (`ASSETS.md`: Scenario asset ids, prompt frames); the six new knights are single pictures, not rigs.
- `vite.config.ts` has `resolve.dedupe: ['phaser']` and `tsconfig.json` maps `phaser` to this package, because `games/idle/src/battle/rig.ts` is imported from another package folder.
- Music: `shared/audio/bgm/hduel/` holds the same two files as `idle` (the original game's field and boss tracks).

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

- 20 units × ★1–★4 = 80 pictures; all exist (21 from the original game, 59 drawn with Scenario, `ASSETS.md`). A missing file falls back to the nearest existing stage scaled / tinted.
- New pictures are made by the owner with Scenario (not SpriteCook), one unit per 1024×1024 picture, strict side view facing right, transparent, legs apart so it can be cut into a rig later — the rules and prompt frames are in the private `elemental-knights` repository, `docs/ART.md` and `docs/art_prompts/` (owner's PC: `C:\Claude\elemental-knights`, read only). Never generate them without being asked: they cost credits.
- Keep the 1024 px originals outside `public/` (they are reused by other games); ship 256 px WebP. Record every asset id and prompt in `ASSETS.md`.
- Boss pictures that exist: `elemental-knights/game/art/monsters/<id>.png` (six floor bosses), `game/art/tower/boss_side.png`, `game/art/wboss/boss_side.png`, `game/art/raid/boss_side.png`.
