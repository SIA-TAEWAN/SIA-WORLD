# 엘리멘탈 나이츠 키우기 (games/idle)

This file holds what is specific to this game. The repository-wide rules are in the root `CLAUDE.md`. The spec is `PRD.md` (screens: `art/prd-screens.webp`).

## Structure

- `games/idle` (5319) — 방치형 RPG, 세로 화면, 1인용. Up to four element knights fight on their own; the player trains, equips, picks the lead and collects what piled up while away. No stage select: one number per player (`stage`), a boss every 10 stages, a region boss every 20, six regions of 20 stages that repeat as 어려움 / 악몽 after 120.
- **State is computed on the server** (root `CLAUDE.md` 'Server rules for a new game', option 2; model `games/nyang`). Rules live once in `supabase/functions/_shared/idle/`: `balance.ts` (every number: `B`, regions, `EXP`, curves built with `powi` — no `Math.pow`), `rules.ts` (`IdleState`, `advance(s, now)`, `runAction(s, action, args, now)`, `bossOutcome`, `cleanState`), `rng.ts` (seeded, the seed is part of the state). The screen imports the same files for its prediction and for `?local=1`.
- **Time**: `advance` is a closed form of the elapsed time, not a tick loop. A gap ≤ `B.onlineGapMs` (60 s) since the last call is online hunting; anything longer is the first 60 s online + the rest into `pending` at `B.idleRate` (capped at `B.idleCapSec` = 12 h) until the player presses 모두 받기 (`claim`). A clock that goes backwards is ignored. A boss fight is decided when it starts (`fight { start, end, win, why }`) and resolved by the first `advance` after `end`.
- Server: Edge Function `idle-action` (`{ action, args }` with the user's JWT → `{ state, now, paid, sia }`): `idle_load` → `runAction` at the server's `now` → `idle_commit` (optimistic `version`, 'conflict' retried up to 4 times). SQL `20261223053558_idle.sql`: `idle_profiles` (state jsonb, version, best_stage, best_at), `idle_coin_days`, `idle_ranking` (best stage − 1, no admins), `game_open:idle`, `_ach_stats` (+ `idle_coin_days`, `idle_stage`). Both functions are service-role only; the device can't read or write the tables.
- **해피코인**: five daily missions (`MISSIONS`: claim · train 10 · craft 1 · boss 1 · 300 kills), 1 coin each. `runAction` returns how many finished in this call; `idle_commit` caps the KST day at `_idle_coin_day()` = `B.coinDay` = 5 whatever it is sent, pays straight into `wallets.sia_coins` (no `sia_coin_logs` row → `plays: []` in `shared/games.js`, and out of the weekend / community events). Idle time never fills a mission (kills count only while online).
- Client: `src/main.ts` (login or `?local=1`, sound, BGM `main` / `boss`), `src/net/api.ts` (`IdleApi`: server or localStorage), `src/game/store.ts` (`Store`: predicted state = last server state advanced locally with the same rules; actions are applied optimistically and sent one at a time; a ping every 30 s, none while hidden), `src/battle/scene.ts` (Phaser, the top half: three parallax layers, knights, monsters, numbers — a pure view of the predicted state: `acc` < walk part = walking, the rest = fighting, `total` going up = a kill), `src/battle/rig.ts` (the knight skeleton, a port of the original `knight_rig.gd`: gait with knees, attacks, hurt, dead, faces, weapon and stage-2/3 extras), `src/ui/app.ts` (HTML: top strip, action row, five tabs, popups).
- Local test options (`?local=1` plus, applied once): `&reset=1`, `&skip=6h`, `&stage=57`, `&level=50`, `&gold=100000`, `&knights=4`, `&boss=1`, `&pets=1`, `&gear=30`, `&time=10`.

## Decisions that differ from the other games

- **Look**: inside the game the screens use the Elemental Knights skin (navy panels, gold frames, cyan gems, Pretendard), not the cream `DESIGN.md` look. Only the way back to the lobby and the shared ranking dialog keep the HAPPY WORLD look. Follow `PRD.md` '화면 디자인 규칙': pictures before words, one short line per card, a gold button only for what to do now. Nine-patch frames are CSS `border-image` in `src/style.css` with the margins of `SKIN` in the original `ui.gd`; their URLs are absolute (`/art/ui/…`, Vite rewrites them) — don't put relative URLs in CSS variables.
- **Separate from the original game**: no link to the accounts, database, currency or items of `games/knights` / the `elemental-knights` repository. Only pictures, sounds, names and element rules are copied.
- Bump `B.rules` when the same state and time give a different result. Saved states are read through `cleanState`, so a new field needs a default there.

## Where the pictures come from

The private `elemental-knights` repository on the owner's PC (read only: never edit it from here). `scripts/copy-art.py <elemental-knights folder> [--ffmpeg <exe>] [--card]` (Pillow, fonttools + brotli, ffmpeg) rebuilds everything under `public/` and `src/data/*.gen.json`: one WebP atlas per rig (`public/art/rigs/<key>.webp` + `rigs.gen.json`: frames, bones, extras), monsters with their hit / hurt / wind poses, three field layers per region, the UI nine-patches (PNG as they are), icons, pets, Pretendard subset (+ `OFL.txt`), sound effects, and `shared/audio/bgm/idle/{main,boss}.mp3`. `--card` also redraws the lobby card `shared/images/card-idle.png` (then `python3 scripts/make-webp.py`). If the folder is not reachable, ask the owner; do not redraw the art.

## Commands

- `npm test` — rules (`tests/rules.test.ts`).
- `node scripts/pace.ts` — 90 days of a simulated player on the real rules; compare with `PRD.md` '예상 진행' after changing any number in `balance.ts` (the done criterion is within 20%).
- `node --experimental-strip-types scripts/pg-idle.ts <pglite folder>` (repository root) — the migration on a real Postgres: version conflict, 12 h cap, 5 coins a day, ranking, permissions.
