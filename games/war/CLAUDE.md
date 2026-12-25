# 시아대전 (games/war)

Landscape strategy-action game: 청군 vs 홍군 (zodiac armies) on a 17-region turn map, with real-time side-view battles and short action scenes (fort attack, train raid, and defending against both). Solo vs AI (easy / normal / hard) or 1:1 rooms. Canvas 2D + DOM, no Phaser. Repository rules: root `CLAUDE.md`. Spec: `PRD.md`. Art: `ASSETS.md`.

**Read `NOTES.md` before changing the rules engine, the AI, the 1:1 protocol or the war SQL** — it has the engine contracts, the 1:1 message flow, the server match flow, measured balance numbers and known gaps.

## Folder map

| Path | What |
| --- | --- |
| `supabase/functions/_shared/war/` | Rules (pure TS, shared with the server): `config.ts` numbers, `map.ts`, `battle.ts`, `action.ts`, `ai.ts`, `run.ts` (solo), `duel.ts` (1:1), `log.ts`, `autobattle.ts` (old logs only), `missions.ts` |
| `src/rules.ts` | Re-exports the rules for the client |
| `src/main.ts` | Login → presence `war-lobby` → `api.state()` → `startApp` |
| `src/net/api.ts` | `WarApi` (server) and `createLocalApi` (same contract on the device), URL flags |
| `src/net/rooms.ts` · `duelSync.ts` · `channel.ts` · `rejoin.ts` | 1:1 rooms, act / tick sync, transport, rejoin record |
| `src/ui/app.ts` | Screen flow, solo game loop, practice scenes, `window.__war` |
| `src/ui/mapview.ts` · `mapinfo.ts` | Map canvas; season / train strip, recruit popup, feed text |
| `src/ui/battle.ts` · `pilot.ts` | Battle screen; 🤖 자동 (`AutoAi`) and the remote seat |
| `src/ui/action.ts` | Fort / train / fortdef / traindef screen |
| `src/ui/pvp.ts` | Room list, waiting room, `DuelGame` |
| `src/ui/drills.ts` | 연습 (player practice, unrecorded): the drill list, its one-line texts, `DRILL_LABEL`, `drillScene` |
| `src/ui/draw.ts` · `src/assets.ts` | Canvas helpers; every art URL and anchor |
| `scripts/sweep.ts` · `scripts/pg-check.ts` | Balance sweep; SQL check on PGlite |

## Commands

- `npm run dev` — port **5309** (strict). The game is at `/games/war/`.
- `npm test` — vitest. Timeout is `testTimeout: 60_000` in `vite.config.ts` (this package does not use `scripts/vitest-load.ts`).
- `npm run build` — `tsc --noEmit` + vite build.
- `npm run sweep -- [n]` — balance tables ①–⑩ (list in `NOTES.md`). `MAPN=400 npm run sweep -- 0` runs only the map-balance part ⑧.
- `npm run pgcheck -- <pg folder>` — runs every migration on PGlite and checks the war SQL. `<pg folder>` has `@electric-sql/pglite` ≥ 0.4.
- E2E: `e2e/tests/games.ts` line `dir: 'war'`; `e2e/tests/war-pvp.spec.ts` (room → map → reload + rejoin → resign); `war-pvp-battle.spec.ts` only with `WAR_PVP_BATTLE=1`.

## Dev URL flags

`?local=1` works only on localhost / dev builds. Everything else below needs it, except `room` and `lag`.

| Flag | Effect |
| --- | --- |
| `local=1` | No login, records on this device. Two tabs of one browser can play 1:1 (BroadcastChannel) |
| `seed=<n>` · `reset=1` · `coins=<n>` · `cat=1` | Fixed seed · wipe local data · set coins · own the cat |
| `try=battle\|fort\|train\|fortdef\|traindef\|map` | Practice scene straight from boot |
| `terrain=field\|forest\|mountain\|river` · `fort=1` | For `try=battle`: terrain · enemy holds a fort |
| `diff=easy\|normal\|hard` · `capital=1` | For action scenes: difficulty · capital fort (`fort` / `fortdef`) |
| `side=0\|1` · `general=<zodiac\|cat>` | My side and general (art checks) |
| `room=<code>` | Open that 1:1 room (also without local) |
| `lag=<ms>` | Local channel delay |

In local mode `window.__war` = `{ game(), map(), reach(id), duel(), battle(), action() }`. `duel().botStep()` plays one AI move in a 1:1 game.

## Server

- Edge Function `supabase/functions/war-finish/index.ts`. Solo: `{rules, runId, log}` → reads `war_runs`, re-plays with `verifySolo`, calls `war_finish_verified`. 1:1: `{mode:'pvp', rules, room:'<code>:<no>', log}` → reads seed and players from `war_pvp_matches`, `checkPvpReport`, calls `war_pvp_report_verified`.
- Rules version: `WAR_RULES` = **7** in `config.ts`, must equal `_war_const().rules`. `WAR_RULES_OK` = [6, 7] (rules-6 solo saves replay with the old AI).
- **Bump `WAR_RULES`** (and `_war_const` in a new migration) whenever the same seed + inputs give a different result. That includes the enemy `MapAi` / `BattleAi` (war-finish re-plays them). It does not include `AutoAi` (its bits are recorded), drawing, or mission tables.
- `game_open:war` is closed by default (`shared/games.js` `open: false`).

Latest definition of each SQL object (`supabase/migrations/`):

| Object | File |
| --- | --- |
| Tables `war_profiles` · `war_runs` · `war_pvp_results`, `war_save`, `_cat_progress_war` | `156_war.sql` (header = contract) |
| `_war_const` | `20261207052538_war_rules7_ai.sql` |
| `war_start` · `war_load` · `war_pvp_open` · `war_pvp_join` | `189_require_open.sql` |
| `war_state`, table `war_pvp_matches` | `178_war_pvp_match.sql` |
| `war_finish_verified` · `_war_pvp_missions` | `20261208070407_war_missions.sql` |
| `war_pvp_report_verified` (a disputed match adds 1 to `pvp_disputes` for both players, or for the one who changed his own claim) | `20261224234420_war_pvp_dispute_count.sql` |
| `pvp_disputes` · `_pvp_dispute_add` (service-only; shared with siege · tank · volleyball) | `20261224234417_pvp_disputes.sql` |
| `_war_pvp_record` | `20261218035941_review_2026_12_18.sql` |
| `war_pvp_record_verified` (internal only) | `169_war_pvp_owed.sql` |
| `_war_pvp_const` · `_war_pvp_settle` | `20261207073856_war_pvp_settle_wait_longer.sql` |
| `_war_pay_owed` | `20261217031117_coin_economy_limits.sql` |
| View `war_ranking` | `20261210133708_ranking_no_admin.sql` |
| Shared: `_mission_const('war')`, `_coin_min_sec('war')` = 30, `_character_price('cat')` = 80 | `git grep` the newest definition before editing |

## Invariants and gotchas

- **Determinism**: every sim is integer, 60 ticks/s, positions in FP (1/16 px), integer sine table `SIN1024`. No `Math.random`, `Date` or float trig in the rules. Randomness only through the seeded `Rng`. The browser and Deno must re-play bit for bit.
- Rules files follow Deno imports: relative paths with `.ts`.
- New AI behaviour goes behind `gen >= 2` (`aiGenOf(rules)`); gen 1 must stay bit-identical. `tests/human-ai.test.ts` pins it with fingerprints.
- `SoloOptions.aiActions` is a constructor option, never part of the setup, so a log cannot switch defenses to dice.
- Mid-game saves start with `['v', rules]` (`packSaved` / `unpackSaved`). A save of a version not in `WAR_RULES_OK` is not resumed. SQL `logChars` 600000 (on `jsonb::text`) pairs with client `LOG_CAP.json` 400000.
- 1:1 rooms pair only on equal `ROOM_VERSION` = `WAR_RULES × 100 + PVP_PROTO`. Change `PVP_PROTO` when the messages change without a rules bump.
- 1:1 seed and players come from the server (`war_pvp_open` / `war_pvp_join`); war-finish ignores those fields in the request body.
- Drawing never changes the sim: lane stagger, cavalry falls, roof `PROFILE`, screen shake, flash, confetti, region flash and count-up are render-only. They are skipped under `prefers-reduced-motion`.
- Loading / drawing (2026-12-25): the map canvas draws only while the map screen is shown — `MapView.setActive(on)` (`mapview.ts`) stops / restarts its ticker. Solo: `app.ts` `show()` calls `mapView?.setActive(s === 'map')`. 1:1: `pvp.ts` turns it off when a battle or action view opens and on again in `closeView`. A new screen over the map, or a new way back to it, must call it, or the map stays frozen (or keeps drawing behind the battle).
- Keep writing emoji in code. `watchEmojiArt()` swaps them for `icon-*` pictures; it never touches inputs or `data-nobrand` text.
- `public/art/horse.png` stays PNG — `games/dungeon` imports it. Everything else there is `.webp`.
- `src/main.ts` line 1 must import `shared/canvas-guard.js` (`scripts/check-games.mjs` checks it).
- Playwright: no endless `transform` animation on a clickable element (the click never becomes stable). `.endbtn.glow` pulses its shadow, not its transform.
- Local 1:1: `pvpJoin` re-reads the match up to 10 × 100 ms, because the host tab's `localStorage` write can arrive after the `start` broadcast.
- **연습 is never recorded** (2026-12-25): title `#drillBtn` (or 📖 하는 법 → `#helpDrill`) → `openDrills()` → `startDrill()` in the `// ---------- 연습 (처음 화면` section of `app.ts`. It runs the normal `startBattle` / `runAction` scenes with `drill` set and `game` still `null`: no `api.*` call, no run id, no `localStorage` write for the scene, and the only end callback is `endDrill`. `doAct` and `finishGame` also return while `drill` is set. Keep it that way — `tests/drills.test.ts` scans that section for server / record calls (keep the section header text). `BattleHooks.practice` stops a practice battle from marking the first-battle hint as seen or starting on 🤖 자동. The dev flag `try=` (`practice()`) is a separate path; `try=map` starts a real local game and is deliberately not in `DRILLS`.
- A battle can be disposed while its first-battle hint is still up (연습 그만하기 from the pause popup, which sits outside `#battle`). `showHint` in `battle.ts` therefore registers its own clean-up in `off`: `dispose()` clears the 15 s timer, removes the `pointerdown` listener and hides `#bHint` **without** calling `done` — otherwise the disposed battle's '전투 준비!' banner, sound and draw loop start later on another screen. Anything else a `Battle*` view schedules (timers, listeners outside `bind`) must be pushed to `off` the same way.
- Title menu: `#pvpBtn` and `#drillBtn` share `.menu .pair`, one row on screens up to 520 px high, so the menu is no taller than before the practice button. The practice label is `#drillTag` inside `#battle` (under `.bhint`); action drills write it as the second line of `#aTitle` instead, because a floating tag would cover the hero on the wall in 요새 지키기.

## Ship together

- Rule change: `_shared/war/*` + `WAR_RULES` + new migration with `_war_const` + deploy `war-finish` + this game's build. Old tabs get 'old rules' (409) and a reload message.
- Mission table change: `_shared/war/missions.ts` + the shared `_mission_const` row.
- New prop art: file in `public/art/` + entry in `src/assets.ts` (+ `ASSETS.md`).
- Site wiring lives outside this folder: `shared/games.js` (group 가로본능, channel `war-lobby`), `shared/ranking-dialog.js` (tab '⚔️ 대전', modes `pvp` · `hard`), `shared/characters.js` `CHARACTER_GAMES`, `.github/workflows/deploy.yml`, `e2e/tests/games.ts`, `shared/audio/bgm/war/`.
