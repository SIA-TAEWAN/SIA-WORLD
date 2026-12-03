# 시아던전 (games/dungeon)

This file holds what is specific to this game. The repository-wide rules (deploy, SQL conventions, shared/*.js, adding a game) are in the root `CLAUDE.md`. The spec is `PRD.md` (its 결정 사항 list wins over older text); art notes and the hero sheet format are in `ASSETS.md`. Game id / folder / future SQL prefix `dungeon`, dev port **5310**.

## Status

M1 (2026-12-03): rules engine + chapter 1 (곳간, 2 sections + boss 큰 도깨비불) + 1P screen in local mode. Knight and mage playable; elf / cleric / thief are shown locked ('준비 중'), 둘이 하기 disabled. **No server yet**: no SQL, no Edge Function, not in `shared/games.js` / e2e / presence / ranking, no BGM folder. Planned: M2 둘이 하기 (bubble-style input streaming), later chapters 2–8, shop · map · statues · lifts, server re-play (`dungeon-finish`, root CLAUDE.md option 1).

## Structure

- Rules once in `supabase/functions/_shared/dungeon/` (pure TS, integers only, seeded mulberry32 `rng.ts`, `.ts` import extensions; no enums / parameter properties — Node runs these files directly for `npm run bot`). `src/rules.ts` re-exports `index.ts`.
  - `config.ts` — `DUNGEON_RULES` (bump when the same seed + log gives a different result), 60 `TPS`, units `P` = 16 per screen px, screen 960×540, floor band `FLOOR_TOP` 372 + `DEPTH_PX` 156 (walkable depth), `INPUT` 11 bits (LEFT 1 · RIGHT 2 · UP 4 · DOWN 8 · ATTACK 16 · JUMP 32 · SPECIAL 64 · ITEM 128 · DASH 256 · RING_NEXT 512 · RING_PREV 1024; 2P = `<< 11`), `LIMITS`.
  - `data/` — `classes.ts` (knight · mage numbers: combo len / hit tick / dmg / reach, dash (mage = teleport), dash atk, slide, upper, jump atk, down strike, mega crash (5 % HP, not below 10 %), special guard / orb; `SPELL` windup 16 → freeze 60 → effect → lockout 90; `RING_KINDS` dagger · potion · arrow · fireball), `enemies.ts` (goblin 도깨비 졸개, thrower 돌던지기 도깨비, bigWisp boss, wisp summon; `BOSS1` pattern numbers), `combat.ts` (hitstun, 3 hits → knockdown, wake invulnerability, juggle cap, 20 s wake-all, jump physics, lives / continues), `levels.ts` (XP table, score bonuses).
  - `chapters/` — `ch01_rat.ts` (sections: length, props incl. one chest, waves triggered by the leading player's x, alert waves, tips; boss; Korean tip texts), `index.ts`.
  - `engine.ts` — `createGame({ seed, players: [{ cls }], chapter?, lv?, god? })`, `step(state, inputs[], commands[])` (mutates, one tick), `cloneState` (hand-written per-entity copy for M2 prediction), `chapterOf`, `TIP_IDS`. Camera (`camX`, right-only, locked during waves) is in the state. Phases `intro` (skip with attack / jump / `skip` command / 600 ticks) · `play` · `door` · `dead` (solo: paused until a `continue` command — value 1 = continue at once with full HP, score reset, `best` kept; 0 = end) · `clear` · `over`.
  - `replay.ts` — log = change-only input runs (`LogWriter`), commands encoded `"<tick b36>.<p>.<kind>.<value>"` joined by `;` (kinds `ring` (choose ring slot) · `continue` · `skip`), `replay(opts, log, commands)` → `{ state, result }`, `resultOf`, `hashState` (FNV over JSON without `events`).
  - `types.ts` — `GameState` (JSON-safe): `players[]` (x, y depth, z height, act + actT, combo, hp/lv/xp/gold/score, ring counts + `sel`, inv), `enemies[]` (st + t state machine, hp, juggle, stagger), `shots[]`, `drops[]`, `props[]`, `spawns[]`, `freeze` (spell freeze), `spellLock`, `continues`, `best`, `tips` bitmask, `events[]` (this tick only).
- `src/bot.ts` — auto player (tests, `npm run bot`, `&bot=1`, Playwright). Knight clears chapter 1 with ≤ 2 continues; the mage bot is weak (loses without `god`).
- `tests/engine.test.ts` — determinism, replay == live (with commands), combo timing, knockdown rules, upper / mega, teleport, blocking, spells (windup / freeze / lockout / cancel), aggro + wake-all, continue flow, boss stagger, bot clear.

### Screen (`src/`)

- `main.ts` — HTML menus over the Phaser canvas (title → select → play → result, pause, 쓰러짐 dialog [끝내기] / [이어하기], ring picker, intro lines, tips, HUD: face · HP · Lv/XP · gold · ring slot · 이어하기 count · score, boss bar, GO →). `window.__dungeon` (local mode only): `state`, `run`, `botBits()`. Seen tips in localStorage `sia:dungeon:tips` (not in local mode).
- `scenes/` — `BootScene` (art + hero JSON → sheets + fallbacks), `TitleScene` (r01 backdrop + the five heroes), `PlayScene` (renders `run.s` only: background = region image at 0.5× raised so its ground meets `FLOOR_TOP`, three copies (middle one mirrored) moved by hand — **no TileSprite** — plus a code-drawn floor band; sprites sorted by foot y, z lifts the sprite, shadow stays; boss warnings (charge lane, slam shadow), spell freeze (dim + magic circle + light pillar + name), events → effects / sounds), `fx.ts` (pooled particles, rings, bolts, damage numbers, flash).
- `game/run.ts` — fixed 60 Hz accumulator, `LogWriter`, command queue, previous positions for interpolation. `game/input.ts` — keys (arrows, Z attack, X jump, C item, V special, A/S ring, Shift or double-tap arrow = dash, Esc/P pause) + touch sources, presses latched between ticks.
- `ui/touch.ts` — left 45 % joystick zone (8-way, `ui/joystick.ts` dead zone 12 %), right buttons ⚔️ (biggest) ⤴️ special 💨 💎 + ring slot (tap = next, long press 420 ms = picker); a strip between ⚔️ and ⤴️ presses both (mega crash). Never test `pointerId >= 0` (iPhone ids can be negative).
- `assets.ts` — hero sheets `public/art/hero/<cls>.png/.json` (format in ASSETS.md; `ANIM_FALLBACK` maps missing anims, knight has no `cast` → `item`; mage teleport = `blink`, spell release = `bigCast`), faces `face-<cls>.png` (cropped in the HUD), enemies / props / drops imported at build time from 열두길 · 핑거 · 카드배틀 · 마을 · 보글 · 디펜스 `public/art` (`import.meta.glob`, not copied), region backgrounds `shared/images/regions/r01|b01.webp` at runtime, code fallbacks for everything (cart is code-drawn).
- `net/local.ts` — `?local=1` (localhost) + `&class=knight|mage`, `&seed=`, `&god=1`, `&lv=`, `&bot=1`. `net/world.ts` — runtime `shared/orientation.js` (mount / enter on the start tap / exit on the SIA WORLD link and `pagehide`) and `shared/sound.js`.

## Commands

```bash
npm run dev                      # http://localhost:5310/games/dungeon/?local=1
npm test
npm run build
npm run bot -- [runs] [knight|mage]   # chapter 1 by the bot: result, ticks, µs/tick, replay check
```
