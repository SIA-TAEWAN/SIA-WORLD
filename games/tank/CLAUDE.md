# 시아탱크 (games/tank)

This file holds what is specific to this game. The repository-wide rules (deploy, SQL conventions, shared/*.js, adding a game, the landscape helper `shared/orientation.js`) are in the root `CLAUDE.md`. The player-facing feature list and controls are in `README.md`.

## Structure

- `games/tank` — 시아탱크, turn-based artillery (12지신 탱크 + 고양이 + 열두빛, 3 weapons each, destructible bitmap terrain, wind, items, sudden death). Online rooms up to 4 (1:1 / 2:1 / 2:2) over Supabase Realtime Presence/Broadcast, AI 1:1 (쉬움 · 보통 · 어려움), same-device 2P, 백발백중 practice. Landscape-only (가로본능 group): `src/main.ts` wires `mountLandscape` / `enterLandscape` (on `#start` taps) / `exitLandscape` (SIA WORLD link), and the end of `src/style.css` lays out HUD / menus for short landscape screens.
- Pure, deterministic simulation (vitest, no Phaser): `src/physics/terrain.ts` (bitmap terrain), `src/physics/shot.ts` (`fly`: 60 fps fixed-step flight, collisions, per-behaviour logic — normal · drill · laser · build · push · split · roll · homing · skip · meteor · firework; damage itself goes through the `ImpactHandler`), `src/game/match.ts` (`Match`: turns by delay, damage formula + direct bonus in one `splash` helper used by explosions and the 진흙탄 build, zones fire / poison / cloud, items, crates every `DROP_EVERY` turns, teams, `snapshot()` for sync), `src/game/sudden.ts` (sudden-death water numbers), `src/game/rng.ts`. Numbers live in `src/data/tanks.json` · `weapons.json` · `items.json` · `maps.ts`. AI: `src/ai/ai.ts` (simulated angle/power search + per-difficulty error), `autoplay.ts`.
- Rendering: `src/scenes/GameScene.ts` (Phaser; replays the `ShotResult` events), `art.ts` (backgrounds / terrain texture), `fx.ts`, `shells.ts` (`SHELL_LOOKS` = SpriteCook shell images in `public/shells/`, preloaded by name — a look must have a png there; code-drawn fallback per look in `drawShell`).
- Net: `src/net/backend.ts` interface, `supabase.ts` / `local.ts` (`?local=1`: tabs of the same browser talk to each other), `lobby.ts`, `room.ts` (room presence, `CLIENT_VERSION`), `online.ts` (every device computes the same physics from move logs + fire inputs; the host device sends a turn-result fingerprint and devices that differ take its full state; a hidden tab marks presence `away` and stops being host — see the root CLAUDE.md note), `aiRecord.ts` (AI 1:1 normal/hard results → 전적 · 시아코인, `056_ai_matches.sql` / `058`), `world.ts` (shared modules loaded at runtime). UI: `src/ui/` (offline.ts entry / AI setup / result, online.ts lobby / rooms, hud.ts, shop, input, sfx, music, tankSvg.ts).
- SQL: rooms / points / ranking from `001_rooms.sql` on (`035_tank_fixed_points.sql`, `065_tank_room_auth.sql`, AI matches `056` / `058`, cat `071` / `072`). Search `supabase/migrations` for the latest definition before changing a function.

## Rules to keep

- **`CLIENT_VERSION` (`src/net/room.ts`)**: every device in a room computes the same shots, so any change that makes the same inputs give a different result (weapon numbers or behaviour, damage formula, terrain, new tank) must bump `CLIENT_VERSION` and add a line to its comment; rooms with an older device then show the reload prompt. Features that change match rules are turned on only when `allAtLeast(ids, vers, me, need)` says every device knows them (e.g. sudden death needs `SUDDEN_VERSION`). Pure refactors must keep the sim identical — compare `npm run stats` output before / after.
- **Weapon slots**: weapon 1 of every tank is a plain shot (`behavior: 'normal'`, checked by `tests/engine.test.ts`), weapon 2 is the special shot, weapon 3 the 필살기 (ult gauge). No shot falls straight down mid-flight (the old `drop` behaviour was removed; homing replaced it).
- **Accepted exception**: 몽실이(양)'s weapon 1 `sheep_wool` 솜구름탄 is `normal` but leaves a `cloud` zone (`zoneR` / `zoneH`) that stops tanks inside from moving (`Match.inCloud`; clouds do no damage-over-time). This was kept on purpose — don't "fix" it to a plain shot.
- Damage: radius falloff (100 % at the centre → 0 at `radius`), direct hit × `DIRECT_BONUS`; 진흙탄 (`pig_mud`, `build` with damage) hurts with the same formula before building; 양털 방벽 (`build`, damage 0) only builds.

## Commands

Run inside `games/tank`:

```bash
npm run dev                       # http://localhost:5173/games/tank/ (the plugin in vite.config.ts serves the SIA WORLD root, so login works)
npm test                          # engine rules + determinism
npm run build
npm run stats                     # per-tank average damage / miss % (deterministic — use it to prove a refactor changes nothing)
npm run balance:par -- 2 normal   # AI vs AI every pairing, parallel
SUDDEN=30 npm run balance -- 2 easy   # with sudden death: long games / longest game
```

Dev URL flags: `?local=1` (no login / Supabase; localhost only), `?l=<code>` (another lobby), `?cat=0` / `?cat=cond` (local mode: cat locked / progress condition not met; default unlocked). E2E start path: `#ai` → `#start` (landscape).
