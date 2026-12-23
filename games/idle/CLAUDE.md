# 엘리멘탈 나이츠 키우기 (games/idle)

This file holds what is specific to this game. The repository-wide rules are in the root `CLAUDE.md`. The spec is `PRD.md` (screens: `art/prd-screens.webp`).

**Status: spec only, no package yet.** Start with `/new-game idle 엘리멘탈 나이츠 키우기` and follow `PRD.md` '개발 순서'. Replace this section with the real structure once the package exists.

## Decisions that differ from the other games

- **Look**: inside the game the screens use the Elemental Knights skin (navy panels, gold frames, cyan gems, Pretendard), not the cream `DESIGN.md` look. Only the way back to the lobby and the shared ranking dialog keep the HAPPY WORLD look. Follow `PRD.md` '화면 디자인 규칙': pictures before words, one short line per card, a gold button only for what to do now.
- **Separate from the original game**: no link to the accounts, database, currency or items of `games/knights` / the `elemental-knights` repository. Only pictures, names and element rules are copied.
- **Server**: state computed on the server (root `CLAUDE.md` 'Server rules for a new game', option 2). Model: `games/nyang` (`nyang-action`). Rules live once in `supabase/functions/_shared/idle/`, numbers in its `balance.ts`.
- `PRD.md` writes the growth curves as powers (1.15^s …). Rule code may not use `Math.pow` (root `CLAUDE.md`): build the tables by repeated multiplication.
- 해피코인: at most 5 a KST day, only for actions the server checked, never for idle time. 키우기 games stay out of the weekend and community events.

## Where the pictures come from

The private `elemental-knights` repository, on the owner's PC at `C:\Claude\elemental-knights` (read only: never edit it from here). Copy what is needed from `game/art/`, `game/fonts/` and `game/audio/`, and shrink pictures to WebP. If that folder is not reachable, ask the owner; do not redraw the art.

- Nine-patch margins of the UI skin: `SKIN` in `game/scenes/ui.gd`.
- Knight parts, pivots and draw order: `game/art/rigs/<key>/rig.json`; how they move: `game/scenes/knight_rig.gd`.
- Skill, monster and floor data: `game/data/balance.json`.

## Commands

- `python3 games/idle/scripts/pace.py` prints the pace table of `PRD.md` '예상 진행'. It leaves out crits, pets, rebirth picks and knights dying. Replace it with a run of the real rules when they exist, then settle monster and boss attack.
