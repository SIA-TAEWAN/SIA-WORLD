# 시아대전 (games/war)

This file holds what is specific to this game. The repository-wide rules (deploy, SQL conventions, shared/*.js, adding a game) are in the root `CLAUDE.md`. The spec is `PRD.md` (its "1단계에서 정한 규칙" section wins over the older text above it).

## Status

- **Stage 1 (done)**: rules engine, tests, balance sweep, SQL `154_war.sql`, Edge Function `war-finish`.
- **Stage 2 (done)**: solo (AI) game screens + site wiring (`shared/games.js` 가로본능, presence `war-lobby`, ranking tab '⚔️ 대전' with `WAR_MODES` pvp · hard + `BOARDS`, `CHARACTER_GAMES`, `deploy.yml` test + build + `war-finish`, E2E line, lobby card `shared/images/card-war.png` = a zoomed battle screenshot).
- Stage 3: 1:1 room (tank-style rooms, volleyball-style host sim) + `war_pvp_record_verified`. The title's `#pvpBtn` only shows '준비 중'.

## Screens (`src/`, Canvas 2D + DOM, no Phaser)

- `main.ts` — login → presence (`war-lobby`) → `api.state()` → `startApp`. Season effect only on menus (`body.in-game` off), `mountLandscape`, `exitLandscape` on the SIA WORLD link.
- `net/world.ts` (shared modules at runtime, like walk), `net/api.ts` (`WarApi`: `state` · `start` · `save` · `finish` (pending store like walk, re-sent on next `state`) · cat; `createLocalApi` = same contract on this device, re-plays with `verifySolo`).
- `ui/app.ts` — flow: title → side (진영 · 난이도 · 장군 띠 + cat lock / buy) → map. `doAct(SoloAct)` → `g.act` → `proceed()`: drains `s.log` into the feed, shows the AI turn for ~1 s when enemy armies moved, then by `g.waiting`: orders (map), battle (popup: 직접 = `BattlePlay`, 자동 = `['b',0]`), fort (popup → `ActionPlay`), raid (popup 습격 / 보내 주기), train (`ActionPlay`). `['e']` saves with `war_save`; menu = 저장하고 나가기 · 항복 (`['q']`). Over → `api.finish(run, acts)` → result popup (stars per difficulty, 시아코인 +1, hard record). Resume = new `Solo` + re-feed saved acts.
- `ui/mapview.ts` — 960×540 map: territory image (nearest region per pixel, owner tint), roads, rail, region badges (👑 🏰 🚉), army tokens (general face from the hero sheet, team ring, troop count, 💤 moved), reachable targets (yellow = move, red = fight / fort). Tokens slide to new places.
- `ui/battle.ts` — `BattlePlay`: 60 Hz `stepBattle`, team-0 bits recorded with `LogWriter`; soldiers = hero sheet side frames + team band, cavalry on a code horse, cannon + aim preview (same integer arc as `shellLanding`), shells, tracers, booms, bridge, forest, hill. Controls `#bInf/#bCav/#bArt`, `#bGo` (hold), `#bBack`, `#bUp/#bDown`, `#bRetreat` (confirm). Keys 1 2 3 · → / Space · ← · ↑ ↓ · R · Esc.
- `ui/action.ts` — `ActionPlay` for fort / train (camera follows, code-drawn wall · shooter loophole · barrel · dog (hero sheet) · bomb with blast ring · cars · locomotive · roof enemies · signal beams). Buttons ◀ ▶ 엎드리기 주먹 점프, keys ← → Space/↑ ↓ Z. 포기 = end the log early (= fail).
- `ui/draw.ts` — `fitCanvas` (960×540 centered, side extra drawn as more background), `Ticker` (fixed 60 Hz), `Pad` (hold + latched tap per finger), `drawHero`, `drawBand`, `drawFlag`, `drawBackdrop`.
- `assets.ts` — 열두길 `hero-*.png` sheets, backgrounds 탱크 target / valley / sky + 핑거 bamboo / palace, imported at build time (not copied). Missing art → code shapes. Notes in `ASSETS.md`.

## Dev URL flags (localhost only)

`?local=1` (no login, this device only) `&seed=<n>` (fixed seed) `&reset=1` `&coins=<n>` `&cat=1` (own the cat) `&try=battle|fort|train|map` (practice scene straight from boot, `&terrain=field|forest|mountain|river` for battle). In local mode `window.__war` exposes `{ game(), map(), reach(id) }` for scripted checks.

## Rules (`supabase/functions/_shared/war/`, re-exported by `src/rules.ts`)

All sims are integer fixed-tick (60 ticks/s, positions in FP = 1/16 px, integer sine table `SIN1024`, no Math.random / Date / float trig), so the browser and Deno re-play bit for bit. Bump `WAR_RULES` (+ `_war_const.rules` in a new migration) when the same inputs give a different result.

- `config.ts` — `WAR_RULES`, `Side` (0 청군 = east, 1 홍군 = west), `Difficulty`, `Force {inf,cav,art}`, `Terrain`, `MAP` numbers (turns 12, base force 6·3·1, caps 12·6·3, max 6 armies, supply every 2 turns × 5 per station, unit cost 10, ship 25 % × 3 inf, second-mover bonus), `LOG_CAP`.
- `map.ts` — `REGIONS` (12, with `cx/cy` for drawing, terrain, capital/fort/station/coast), `ADJ`, `RAIL_LINE` [1,3,5,7,10], `CAPITAL` [10,1], `DIST`, `MIRROR`. `MapState` is plain JSON; randomness only through `s.rng`. `s.pending` says who decides what: `orders` · `battle` (attacker `side`, `army`, `from`, `region`, `def` ids, `terrain`, `seed`) · `fort` · `raid` (raider decides) · `train` · `over`. Mutators: `order(s, side, {t:'move'|'merge'|'split'|'end'})`, `resolveBattle(s, {attackerWon, att, def})`, `resolveFort(s, ok)`, `decideRaid(s, go)`, `resolveTrain(s, ok)`, `resign(s, side)`; helpers `reachable`, `battleForces`, `trainRoute`, `firstSide`. `s.log` is an append-only `MapEvent[]` for the screen (turn, ship, supply, raided, buy, move, capture, battle, fort, end). Illegal orders throw `MapError`.
- `battle.ts` — side-view battle. `createBattle({seed, terrain, forces:[team0, team1], defender})`, `stepBattle(b, in0, in1)` per tick, `b.result` = `{winner, why:'wipe'|'retreat'|'time', survivors, ticks}`, `b.ev` = this tick's events (shot / slash / fire / boom / die / charge / bridge). Input bits per team: `SEL` 0-1 (0 inf · 1 cav · 2 art), `GO` 4, `BACK` 8, `UP` 16, `DOWN` 32, `RETREAT` 64. Draw with `b.soldiers` (`x` FP, `lane` 0-3 depth, `type`, `st`, `alive`), `b.shells`, `b.angle`, `b.bridge`, `groundAt(terrain, x)`; `shellLanding(...)` gives the aim preview. Team 0 is left; in solo the human is always team 0.
- `autobattle.ts` — `autoBattle(seed, terrain, forces, defender, fort?)` → same `BattleResult` shape.
- `action.ts` — `createAction({kind:'fort'|'train', seed, difficulty})`, `stepAction(a, bits)`; bits `A_RIGHT` 1 · `A_LEFT` 2 · `A_JUMP` 4 (edge) · `A_DUCK` 8 · `A_PUNCH` 16 (edge). Draw with `a.x/y/duck/punchT/stunT`, `a.obs` (shooter, bullet, barrel, dog, bomb, enemy, beam), `a.cars` (train), `a.goal`, `a.ev`.
- `ai.ts` — `MapAi(side, diff, seed).nextOrder(s)` / `.raid(s)`, `BattleAi(team, diff, seed).next(b)` (call before each `stepBattle`), `actionBot(a)` (test bot).
- `log.ts` — per-tick input logs: `LogWriter.push(bits)` / `toString()`, `encodeLog`, `decodeLog`, `LogReader` (`'4.1a,0.5'` = value.run-length, both base 36).
- `run.ts` — `Solo(setup {seed, difficulty, side, events?})`: runs the AI side until the human must decide; `waiting` = the pending the human answers; `act(SoloAct)` records into `acts`. For a battle the screen builds `createBattle(g.battleConfig())` + `g.battleAi()`, records team-0 bits with a `LogWriter` and calls `act(['b', 1, log])` (or `['b', 0]` auto); fort / train: `createAction(g.actionConfig())` → `act(['f'|'t', log])`; raid choice `['r', 0|1]`; orders `['m', army, to]` · `['g', a, b]` · `['s', army, inf, cav, art]` · `['e']`; resign `['q']`. `replaySolo` / `verifySolo(setup, {rules, log})` re-play `acts` from the start (log ending early = resign; acts after the end = 'after end'). Mid-game save = store `acts` (`war_save`), resume = `war_load` → `replaySolo`-style re-feed into a new `Solo`.

## Server

- `154_war.sql` (header comment = contract): `war_state()`, `war_start(difficulty, side, general)` (general must be of the chosen side's six zodiac or `cat`; `_check_character(..., 'war')`; starting drops the unfinished saved run), `war_save(run, acts)` / `war_load()`, `war_finish_verified` (service role: stars per difficulty on first win, fewest turns on hard win, 1 시아코인 per finished run + `_war_pay_owed`), `war_pvp_record_verified(room, winner, loser, turns)` (service role, once per room, wins + coins), view `war_ranking` (mode `pvp` most wins · `hard` fewest turns), `_cat_progress_war` (solo + pvp wins / 3), `_character_games` (+ walk, bubble, war), `game_open:war` closed.
- `supabase/functions/war-finish/index.ts`: `{rules, runId, log}` → reads `war_runs`, `verifySolo`, calls `war_finish_verified`.

## Commands

- `npm test` (vitest: log, battle, autobattle, action, map, run, api), `npm run build`.
- `npm run sweep -- [n]` — balance: hard AI vs idle per terrain, unit-mix win rates, difficulty match-ups, action bot success/time, AI-vs-AI map games (blue/red wins, average turns) and hard AI vs an idle player.
- `npm run pgcheck -- <pg folder>` — runs every migration on PGlite and checks start/save/load/finish/stars/hard best/pvp/cat/ranking/grants (`<pg folder>` has `@electric-sql/pglite` ≥ 0.4).
- Dev port 5309.
