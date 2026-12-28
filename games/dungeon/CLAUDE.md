# 시아던전 (games/dungeon)

Landscape belt-scroll co-op action RPG: five classes (knight · mage · elf · cleric · thief), solo or two-player online rooms, one run = 8 chapters out of 12 regions (16 routes) with shops and route choices. Id / folder / SQL prefix `dungeon`, lobby group 가로본능, **closed by default** (`game_open:dungeon` = false). Spec: `PRD.md` (last section = engine traps). Art: `ASSETS.md`.

## Folder map

- `supabase/functions/_shared/dungeon/` — the rules, written once (pure TS, `.ts` import extensions, no enums / parameter properties: Node runs these files directly). `src/rules.ts` re-exports `index.ts`.
  - `config.ts` (`DUNGEON_RULES`, 60 `TPS`, `P` = 16 units per px, `INPUT` 11 bits, `LIMITS`), `data/` (classes · spells/items/shop · enemies/bosses · combat · levels), `chapters/` (12 region files, `index.ts` `ROUTES`, `endings.ts`, `check.ts`).
  - `engine.ts` (`createGame`, `step`, `cloneState`) split over `core.ts` · `hero.ts` · `foes.ts` · `magic.ts` · `stage.ts`; `replay.ts` (log, commands, `hashState`); `server.ts` (chunk helper, `SERVER`); `missions.ts`.
- `supabase/functions/dungeon-finish/` — Edge Function that replays chunks.
- `src/main.ts` — HTML menus over the Phaser canvas, server/local wiring, `cmd()`, result. `src/game/` (`run.ts` 60 Hz accumulator + log, `input.ts`), `src/scenes/` (`BootScene`, `TitleScene`, `PlayScene`, `fx.ts`, `spellFx.ts`), `src/ui/` (hud · screens · touch · icons · debug), `src/assets.ts` (all art + fallbacks).
- `src/net/` — `api.ts` (RPCs), `chunks.ts` (`ChunkSender`), `sync.ts` · `channel.ts` · `p2p.ts` (room netcode), `local.ts` (URL flags), `world.ts` (runtime shared modules). `src/duo/` — rooms, waiting room, emotes, `HostSession` / `GuestSession`.
- `src/bot.ts` (auto player), `src/soak.ts` (stall watchdog), `scripts/`, `tests/`.

## Commands (dev port 5310)

```bash
npm run dev        # http://localhost:5310/games/dungeon/?local=1
npm test
npm run build
npm run chapters   # chapter data checks (chapters/check.ts)
npm run bot -- [runs] [class] [class2] [--start=<region>] [--route=…] [--seed=] [--god] [--quiet] [--sections] [--trace]
npm run boss -- <region> [runs] [class] [class2] [--god]     # boss room only
npm run novice -- [runs] [cls,cls…] [--each] [--pro] [--seed=]   # beginner bot: damage / deaths / clears per chapter
npm run soak -- [runs] [--noise=‰] [--seed=] [--stall=] [--god]  # classes × routes × solo/duo, fails on a 60 s stall
npm run pgcheck -- <folder with @electric-sql/pglite@0.4>      # all migrations in PGlite + the server flow
```

Golden hash: `tests/fixtures/golden.json` holds bot logs + their `hashState`, tagged with `DUNGEON_RULES`. A rules change without a bump fails; after bumping run `GOLDEN_UPDATE=1 npx vitest run tests/server.test.ts -t 규칙`.

## URL flags (`src/net/local.ts`)

`?local=1` works on localhost only: no login, no server. With it: `&class=` `&class2=` (class ids), `&ch=<region id | 1–8>` (level / gold / kit filled for that chapter), `&route=<id,id,…>`, `&seed=`, `&lv=`, `&gold=`, `&god=1`, `&bot=1` (bot plays my hero, starts at once), `&duo=bot` (offline bot partner), `&rooms=1` (room list at once), `&lag=<ms>` (delay the room channel).
Without `&duo=bot`, local [둘이 하기] = rooms over `BroadcastChannel` between two tabs.
Any mode: `?room=<code>` (invite link), `&p2p=0` (no WebRTC), `&debug=1` (netcode line).
`window.__dungeon` (local mode only): `state`, `run`, `game`, `chapters`, `classes`, `botBits()`, `start(cls, duo)`, `duo`, `openRooms()`.
localStorage: `sia:dungeon:tips` (seen tips, not in local mode), `sia:dungeon:local:mis` (local missions).

## Server

- Protocol: `dungeon_start(p_class, p_mode[, admin])` → seed → the device plays `newRunState(seed, classes)` and `Run.cut()`s a piece on `clear`, `continue`, the save points (`shop` / `route` / `chapter` events), `end` / `over`, every `SERVER.cutTicks`, and on quit. `ChunkSender` posts `{ rules, runId, seq, log, cmds, final }` in order to `dungeon-finish`, which replays from `dungeon_runs.state` and calls `dungeon_finish_verified`.
- SQL keeps storage, save point, coins, rankings, pace checks, rules version only. 1 해피코인 per newly verified cleared chapter (`_grant_sia_coin`, ref `run:<id>:<n>`).
- Resume: `dungeon_state()` → `saved` / `savedDuo` / `staleSave`; `dungeon_load(run)` returns `resume_state` (save point, continues not refunded) and bumps `seq` by 2 so old tabs get `stale seq`.
- Duo: only the host sends chunks (inputs `1P | 2P << 11`); guest calls `dungeon_join`. A run continued alone (`alone`) pays coins but enters no ranking.
- Admin mode (`dungeon_runs.admin`, solo only): max level + 9,999,999 gold; no best score, ranking, profile progress or missions; coins and play counts still count.
- Latest definitions:

| What | Migration |
| --- | --- |
| tables `dungeon_runs` · `dungeon_run_logs` · `dungeon_profiles` · `dungeon_duo_best`, `_dungeon_pay_owed`, `_dungeon_save_alone`, `_dungeon_class_ok`, `_dungeon_profile`, `_dungeon_drop_stale` | `176_dungeon.sql` (later columns: 190, 199) |
| `dungeon_state` · `dungeon_load` · `dungeon_join` | `190_dungeon_fixes.sql` |
| `dungeon_start` · `_dungeon_run_json` | `199_dungeon_admin_mode.sql` |
| `dungeon_finish_verified` (12 args, `p_stats`) | `20261208070359_dungeon_missions.sql` |
| `dungeon_solo_ranking` · `dungeon_duo_ranking` (admins left out) | `20261210133708_ranking_no_admin.sql` |
| `_dungeon_const` (`rules` 19 · `chapters` 8 · `chunkTicks` 36000 · `maxDays` 14) | `20261213052825_dungeon_rules19.sql` |

- **Rules version**: bump `DUNGEON_RULES` (`config.ts`) whenever the same seed + log gives a different state, add a migration that redefines `_dungeon_const` with the same number, and regenerate the golden file. `tests/server.test.ts` compares `SERVER` and `DUNGEON_RULES` with the latest `_dungeon_const`. Old saves answer `old rules`; rooms need equal versions.
- Ships together: `_shared/dungeon/**` + `dungeon-finish` deploy + the `_dungeon_const` migration + the client build.

## Invariants and gotchas

- Determinism: integers only (`idiv`), every random draw from the state's seeded rng, `GameState` JSON-safe (the server round-trips it through jsonb). Never remove or reorder an rng draw without a rules bump (dead rolls such as `goblinFoodPct` stay to keep the order).
- Screen-only work must not touch `_shared/dungeon`. `events[]` live for one tick.
- Hit-stop is render-side (`PlayScene.stopMs`, 20–75 ms) and **solo only**: in rooms the two devices' ticks must not drift. Clear / shop / result effects are presentation only and skipped under `prefers-reduced-motion`.
- Loading / drawing (keep it this way): in a solo run the Phaser loop sleeps while the pause menu is up (`setPauseMenu` in `main.ts`; never in rooms, the host keeps stepping). Anything that must redraw or destroy the game while paused has to wake the loop first; on tab return it wakes for 0.7 s and sleeps again, and `guardGl`'s `onRestored` draws one frame. Start-up: the font and Phaser (`BootScene`) start in parallel with `connect()`, the menu opens when both are done, and a refused connection destroys the game. During the presence wait only the Supabase module is fetched — `dungeon_state` clears the 'stale save' notice (a write), so it is called after the capacity check.
- Chunks are cut inside `Run.tick` (`pieceAfterTick`), so a hidden host tab driven by `watchDuo` still cuts them.
- SQL pace check: ticks / 60 must not outrun wall time; idle time banks at most 10 min. `ChunkSender` waits 30 s and retries on `too fast` (40 times). A first-try `stale seq` means another tab resumed the run.
- Room messages are accepted only when `from` is the partner. Presence `track` goes through `TrackPacer` (Supabase closes channels that track too often).
- Guest input queue (`GuestInputQueue`) drops only an entry equal to the one before it, so mashed presses are never merged.
- Backgrounds: **no `TileSprite`** (iPhone memory) — copies moved by hand; region art is loaded per chapter (`loadChapterArt`) and the rest freed. Never test `pointerId >= 0` (iPhone ids can be negative).
- Foe / boss sheets face **left**; hero sheets face right. Boss sheets are loaded per chapter, not in `BootScene`.
- `Enemy.summons` packs count (bits 0–7), phase (8–15), summons this phase (16+) and `OPENER_BIT` (1<<24): mask what you read.
- The bot reads engine values perfectly; the game is for children — do not tune difficulty up to the bot.
- Playwright: no endless transform animation on a clickable element (buttons do not animate their own transform). Headless Chromium needs `--use-angle=d3d11 --enable-gpu` for a usable frame rate. E2E start order: `#solo` → `#go`.
- Rooms were checked with vitest network sims and two local Chromium pages only — **not yet on real phones**.
- Shop items that cannot be bought carry `data-why` (`ui/screens.ts`, texts in `WHY`; `shopBlock` itself is unchanged) and are `pointer-events:none`, so the tap reaches the shop panel, which finds the item by position and toasts the reason.
