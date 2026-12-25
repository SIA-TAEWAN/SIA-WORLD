# 시아대전 — engine, 1:1 and server notes

Detail that does not fit `CLAUDE.md`. Read the part you are about to change. Numbers live in the code (`config.ts`, `BTL`, `ACT`, `DEF`, `MAP_AI*`, `BATTLE_AI2`); the player-facing tables are in `PRD.md`.

## 1. Rules engine (`supabase/functions/_shared/war/`)

### Versions

| `WAR_RULES` | Migration | What changed |
| --- | --- | --- |
| 2 | `162_war_rules2.sql` | Fort / capital defense in real-time battles (`BTL.fortBlock` 23 %) |
| 3 | `166_war_rules3.sql` | Cannon reload 180 → 360 ticks (owner 12-02: cannons fired too often) |
| 4 | `167_war_rules4.sql` | Slower battles; train raid starts with boarding (owner 12-02); train 50 s |
| 5 | `171_war_rules5.sql` | 4 lanes, formations, volley, 부관 penalty, faction traits; seasons, recruiting, ships, supply lines, ambush; fort / train defense by the player |
| 6 | `172_war_rules6.sql` | 17 regions (north row, mine) |
| 7 | `20261207052538_war_rules7_ai.sql` | Human-like enemy AI (gen 2). Rules themselves equal 6 |

- Accepted today: `WAR_RULES_OK` [6, 7]. `aiGenOf(6)` = 1 (old AI, kept bit for bit), `aiGenOf(7)` = 2.
- A rules-6 solo save resumes with `rules: 6` and is saved / finished as 6. 1:1 has no AI, so 6 and 7 replay the same.
- A tab on an unaccepted version gets `old rules` (409) from war-finish; `rejectText` (api.ts) tells the player to reload and start fresh.

### `config.ts`

`Side` 0 = 청군 (east, team colours blue), 1 = 홍군 (west). `MAP`, `BUY` (index = act number, `BUY_ARMY` 3), `seasonOf(turn)` = `(turn-1) % 4` (turn 1 = spring), `FACTION_MAP`, `FACTION_BATTLE`, `LOG_CAP`. `secondMoney` / `secondForce` are 0 but the code path is kept. `aiFortPct` / `aiRaidPct` are used only by MapAi scoring and `aiActions:'chance'`.

### `map.ts`

- `REGIONS` (17, ids 0–11 are the original map; 12–16 the north row), `ADJ`, `RAIL_LINE` [1,3,5,7,10], `CAPITAL` [10,1], `DIST`, `MIRROR`. Coasts 0 · 2 · 9 · 11 · 12 · 16 — none has a fort; `land` would need a change if one did. Mine = region 14.
- `MapState` is plain JSON. Randomness only through `s.rng`. `s.sea` = armies at sea. `s.log` = append-only `MapEvent[]` for the screen.
- `s.pending.k`: `orders` · `battle` · `fort` · `raid` · `train` · `over`. A `battle` may carry `landing` (fight while landing) and `bridgeHp` (spring river).
- Side-turn start (`s.step` 1 → 5, `runBegin`): ① winter loss for cut-off armies ② ships land (enemy there = landing battle, then continue) ③ ship reinforcements ④ supply train (stops for the raid choice) ⑤ orders.
- `supplyAmount` = stations × (3 + `stationBonus`) − `supplyCut` + autumn harvest + mines × (`mineMoney` + `stationBonus`).
- Raid spot `raidSpot(s, victim)`: an enemy army on the train route (nearest the capital first), else an ambush from a region next to a non-capital route region (`ambushRegions`, mirror-symmetric order). No train when the only station is the capital. `nextTrain` feeds the on-screen schedule.
- Supply line `linked(s, side)` = regions reached from the capital over own land. Cut-off armies cannot recruit, get no ship reinforcements, lose a soldier in winter.
- Winter: `reachable` skips mountains (3 · 7 · 13 · 14 · 15) and gives no rail double step.
- Orders: `move` · `merge` · `split` · `buy {region, kind}` · `ship {army, to}` · `end`. Illegal orders throw `MapError`. A bought unit kind joins the first army there with room under `cap`, else makes a new army; kind 3 always makes a new army (joins one when the army limit is full). Caps hold for merge / recruit / ship reinforcements / landings; several armies defending together may exceed them after a battle.
- A beaten landing army returns to the coast it left if that is still mine and enemy-free, else it is lost.
- Act validation uses `REGIONS.length - 1`.

### `battle.ts`

- `createBattle({seed, terrain, forces, defender, fort?, bridgeHp?, sides?})`, `stepBattle(b, in0, in1)`. Team 0 is left; in solo the human is always team 0. `sides` turns on `FACTION_BATTLE` (`Solo` passes `[human, AI]`, `Duel` `[0, 1]`).
- Input = 14 bits per team (`BITS_MASK` 16383): `SEL` bits 0-1, `GO` 4, `BACK` 8, `UP` 16, `DOWN` 32, `RETREAT` 64, `VOLLEY` 128 (edge), `AUTO_BIT` 256, FORM `(v >> 9) & 3`, TLANE `(v >> 11) & 7`. FORM / TLANE are value fields sent every tick (0 = keep).
- `AUTO_BIT` = 부관 is playing this side: new fire / reload / sabre intervals run ×100/90 (`BTL.autoSpeedPct`). It is recorded, so changing what it does is a rules change.
- Lanes: infantry / cavalry lane = `clamp(slot + b.off[team][k], 0, 3)` (closed formation: lanes 1·2). An UP / DOWN edge moves the whole selected type one lane and takes `BTL.lane.move` 24 ticks × the largest change; that type cannot fire, walk, slash or start a charge meanwhile. Lane input is ignored while moving or while any cavalry is charging / returning. With artillery selected UP / DOWN turn the barrel.
- Shells land in `b.tgt[team]` (start lane 1): kill chance 100 % same lane, 40 % next, 0 beyond (no `rng` draw at 0).
- Infantry fire at the foe with the highest hit chance: base (distance, forest, charging cavalry +34) × (100 − 30 × lane gap) % × formation × volley, all `Math.trunc`.
- Cavalry stops `BTL.gap` short of foe infantry in its lane, fights `engage` 120 ticks, returns. Down a lane without foe infantry it rides through to the guns. Sabres hit the nearest foe in the same lane or a gun in any lane.
- Fort: `BTL.fortBlock` % of hits on the defender are blocked; the extra `rng` draws happen only then.
- Screen / AI helpers: `groundAt`, `shellLanding`, `shellFall`, `blastRadius`, `laneScore`, `densestLane`.
- `autobattle.ts` exists only for old `['b', 0]` acts and the sweep's quick map games. Screens never emit `['b', 0]`.

### `action.ts`

- `createAction({kind, seed, difficulty, capital?})`, `stepAction(a, bits)`, `actionLimit(cfg)`. Bits: `A_RIGHT` 1 · `A_LEFT` 2 · `A_JUMP` 4 (edge) · `A_DUCK` 8 · `A_PUNCH` 16 (edge).
- Train starts in `a.phase` 'board': x is in train coordinates; the train overtakes the soldier by `drift` FP per tick (64; → 40; ← 96). While feet are ≥ `grabY` up and x is inside `grabZone(a, i)` → `grab` → 'climb' 30 ticks → 'run'. Obstacles do not move while boarding; signal beams time from `runT`. Falling `miss` px behind car 0 = fail.
- Roof enemies and beams: `enemyDucks(a, beamId, enemyId)` = `mixSeed(mixSeed(seed, beamId), enemyId) % 100 < enemyDuck[d]`; otherwise the beam knocks the enemy off (`kill {by:'beam'}`, counts as beaten in a defense).
- Defense result `'win'` = held. A log that ends early (`quitAction`) = failed.
- Capital attacks are always hard + `capital` (solo and 1:1). Other 1:1 actions are normal; solo uses the solo difficulty.

### `ai.ts`

- `MapAi(side, diff, seed)`, `BattleAi(team, diff, seed, {retreat?})` (call `next(b)` before each `stepBattle`), `actionBot`, `defenseBot` (test bots), `aiMapGame` (AI vs AI, sweep ⑧).
- `MapAi.nextOrder`: recruit → merge → move / ship. Normal / hard guard the capital against enemies within three steps, coastal enemies that can sail and ships about to land next to it (`capThreat`). Hard routes around unbeatable enemies by the north and treats the mine as a small station. Ships go only to coasts next to the enemy capital.
- `BattleAi`: easy uses no lanes, formations or volleys. Normal aims shells at the `densestLane`, opens order against guns, volleys when closing. Hard also dodges incoming shells by lane and flanks with cavalry.
- Gen 2 (rules 7): `personaOf(seed)` → `attack` · `defend` · `sneak`; `Solo` gives the map AI's persona to every `battleAi()`. Map mood: power ratio < 80 → regroup, > 130 → push. Battle mood: < 70 → fall back, > 140 → push. Late notice, slips, think jitter and aim errors by difficulty are in `MAP_AI2` / `BATTLE_AI2`; hard halves persona offsets and almost never slips.

### `run.ts` (solo) and `duel.ts` (1:1)

- `Solo(setup {seed, difficulty, side, rules?, events?}, opts?)` runs the AI side until the human must decide. `waiting` = the pending to answer; `defending` = the AI attacks my fort / raids my train.
- Acts: `['m', army, to]` · `['g', a, b]` · `['s', army, inf, cav, art]` · `['p', region, kind]` · `['h', army, coast]` · `['e']` · `['r', 0|1]` · `['b', 1, log]` · `['f'|'t', log]` · `['d', log]` (defense) · `['q']`. `orderAct` / `actOrder` are shared with `Duel`.
- `replaySolo` / `verifySolo`: a log ending early = resign; acts after the end = 'after end'.
- `Duel({seed})`: no AI. `DuelAct` = SoloAct but `['b', 1, log0, log1]` and `['q', side]`. Time-outs are inserted as `['e']` · `['r', 0]` · `['f'|'t', '']`. `DUEL_TIME` = orders 60 s · raid 30 s · action 110 s · away 120 s. No defense screens in 1:1: the attacker plays, the other watches.
- `log.ts`: `'4.1a,0.5'` = value.run-length, base 36. Values up to 16383; old 0–127 logs still read.

## 2. Screens

- Solo loop (`ui/app.ts`): `doAct` → `g.act` → `proceed()` drains `s.log` into the feed and branches on `g.waiting`. After a defense the game is saved at once (`war_save`), so leaving cannot retry it. `['e']` also saves.
- Over → `api.finish(run, acts)`. A failed send is kept in `localStorage siawar:pending:*` and re-sent on the next `state`.
- 🤖 자동 (`ui/pilot.ts`): `Pilot.bits()` = `AutoAi` bits `| AUTO_BIT` while auto, else the buttons. `AutoAi` never retreats, aims with ±`AUTO_AIM_ERR` 4°, delays cavalry `AUTO_CAV_DELAY` 30 ticks, never uses formations, volleys or lane moves. `AutoAi(…, sharp = true)` is the 'good player' stand-in for tests and the sweep.
- Every battle starts manual, except the first solo battle on a device (`siawar:battleHint`), which starts on auto with the `#bHint` panel. Touching a unit / move control takes over.
- First-game helpers (2026-12-10): `#mCoach` on the first map turn (`siawar:mapHint`); a lost battle shows a reason line (`loseTip`); until the first solo win, attacking a stronger stack asks first (`askAttack`, ×1.3 in a fort).
- River battle: the `w-river` backdrop is shifted so its painted bridge hides behind the code bridge. Only x 430–530 falls.
- `localStorage` keys: `siawar:side`, `diff`, `battleHint`, `mapHint`, `match:<id>`, `pending:*`, `local`; `sessionStorage` `siawar:tab`, `siawar:pvp-id`.
- 연습 (2026-12-25, `ui/drills.ts` + the `// ---------- 연습 (처음 화면` section of `ui/app.ts`): `openDrills()` (title screen only) lists `DRILLS` = battle · fort · train · fortdef · traindef. `startDrill(d)` sets `drill`, builds the scene with `drillScene(id, drillSeed(Date.now(), n))` and calls the same `startBattle` / `runAction` as a real game, with `endDrill` as the only end callback.
  - Why nothing is recorded: a real game reaches the server only through `doAct` (→ `api.save`) and `finishGame` (→ `api.finish`), and both need `game`. A drill never calls `api.start`, so `game` stays `null` (no run id); both functions also return while `drill` is set. `BattlePlay` / `ActionPlay` never see the api. A drill writes no `localStorage` key (sound settings changed from its pause popup save as usual).
  - Scene: battle = field, `MAP.baseForce` on both sides, the player attacks, `BattleAi(1, 'normal')`; actions = normal difficulty, no capital. Side and general are the last ones picked on the side screen.
  - `BattleHooks.practice`: the `#bHint` panel is shown without its auto line, `siawar:battleHint` is not written and the battle does not start on auto; `practiceHintShown` (module variable) shows it once per tab.
  - Label '연습 — 기록되지 않아요' (`DRILL_LABEL`): list popup, end popup, `#drillTag` inside `#battle` (z-index 4, so the first-battle hint covers it while it is up), second line of `#aTitle` in action drills (`.dstack`; the next `ActionPlay` rewrites the title). `#bTerrain` reads '연습 · 들판 전투'.
  - Pause popups show [연습 그만하기] in a drill (the action one replaces [포기하기 (실패)]). `leaveDrill()` disposes the scene and goes back to the title.
  - The dev flag `try=` (`practice()`) is unchanged and separate. `try=map` creates a real local game (run `local-try`), so it is not a drill.
- Title menu: `.menu .pair` holds `#pvpBtn` + `#drillBtn`. Up to 520 px of height they sit in one row (two-line buttons, 40 px), so the column is exactly as tall as before the practice button; measured at 640×360 with 이어하기 showing: fits (logo 66 → row 338 of 352).

## 3. 1:1 대전

- `net/rooms.ts`: `WarLobby` (channel `war-rooms`, the room list; separate from the `war-lobby` count channel) and `WarRoom` (channel `war:<code>`, presence meta `{name, side, general, ready, at, away, title, busy, rules}`). Side = first come. Host = earliest-joined player that is not `away`; a hidden tab gives up host. Invite link = `?room=<code>`.
- Presence meta from the other device is cleaned where it is received (a non-string name or an unknown general id used to freeze the room screen).
- Start: host `WarRoom.check()` → `api.pvpOpen` (`war_pvp_open`: server picks `no` + seed) → `start {no, seed, players, rules}` (resent 3×). Guest `applyStart` → `api.pvpJoin` (`war_pvp_join`) and starts only if seed + players match, else `refuse {no}`. `WarRoom.server` null (tests) = device-chosen start.
- `rulesGap`: 'mine' → popup with 새로고침; 'theirs' → line asking the opponent to reload.
- `net/duelSync.ts` (pure, transport and clock injected): the host applies each act and broadcasts `act {n}`. The guest sends `req` one at a time (resent after 1.5 s; `['q']` skips the queue), applies acts in order, asks `need` when behind and polls it every 3 s. Host `tick()` enforces `DUEL_TIME`.
- Battles: the host steps the sim with its own `Pilot` and a `RemoteSeat` for the guest, and streams `bt` ticks (`packTick(b0, b1)` = `b0 + b1 × 16384`, run-length). The guest sends `in` bits + `auto` flag on change / 300 ms and steps from received ticks (catch-up ×2 / ×4; backlog > 180 = quiet fast-forward). Team 1 is drawn mirrored.
- `RemoteSeat`: UP · DOWN · VOLLEY taps are latched until the host's next tick. When the guest reports auto or is away, the host runs the guest's `AutoAi` (with the penalty). Stale buttons are dropped when the guest leaves.
- Fort / train: attacker `ActionPlay(…, {onStep})`, watcher `{watch:true, pull}` over `ab` / `aneed` ticks. No pause in 1:1.
- Rejoin (`net/rejoin.ts`): `siawar:match:<my id>` holds `{code, start, at, title, tab, beat}`, touched every `TOUCH_MS` 3 s, valid `REJOIN_MS` = 110 s. `canRejoin` = same tab, or the playing tab is gone (`beat` older than 6 s). The rejoiner is forced guest, sends `need {re:true}` every 1 s, adopts the `sync` silently; 15 s without one → give up. `lastDone` still answers `need` after the game ended.
- Result: both devices call `api.pvpFinish`. `pvpFinish` retries 'not joined' twice.

Known gaps: draws are not recorded. No spectators (a third visitor is sent back). A rejoining fort / train attacker restarts the action while its limit keeps running. If both players leave, the game cannot be resumed. UP and DOWN from the guest inside one host tick cancel out. If a stale presence of the rejoiner lingers, both may be guest for a moment (nothing is lost). Still trusted: the host computes battles from the guest's inputs.

## 4. Server flow

- Solo: `war_start(difficulty, side, general)` (general must be of that side's six zodiac or `cat`; starting drops the unfinished saved run) → `war_save` / `war_load` → war-finish → `war_finish_verified`. `_war_const`: turns 12, `logChars` 600000, `maxDays` 14, `minWinSec` 60, `catNeed` 3.
- Coins: 1 per finished run or recorded 1:1 match through `_grant_sia_coin`. A run shorter than `_coin_min_sec('war')` 30 s (1:1: 30 s since both joined) gets none and counts no missions. `_war_pay_owed` pays coins that were refused earlier (solo runs and 1:1 results).
- 1:1 limits (`_war_pvp_const`): `pair_per_day` 20 joined matches per pair per 24 h ('daily limit'), `open_max` 10 unjoined matches per host ('busy'), `join_min` 5 min to join, `pending_min` 3, `settle_min` 720.
- 1:1 reports (`war_pvp_report_verified(room, user, claim, turns, stats)`): each player's first claim is kept. The loser's own report or two matching reports record at once. Conflicting reports = `disputed`, never recorded; each such match adds 1 to `pvp_disputes` (game `war`) for both players (only the reporter when he contradicts his own first claim), so an admin can see who keeps voiding losses. The match is not rebuilt from 'each player's own moves': battles are stepped by the host from the guest's latched inputs, so the guest has no log of its own that replays, and an act rewritten afterwards cannot be told from one the other side invented. The winner alone = `pending`, settled by `_war_pvp_settle` after `pending_min` **and** `settle_min` since `joined_at`.
- Why 12 h: a resign log for the opponent sent at the start used to win while the real game went on. The longest game by the rules is about 9 h 44 min (12 turns × 2 sides × (raid 30 s + train 110 s + 6 battles × 150 s + 7 × 60 s orders)). The result popup says '열두 시간쯤'.
- A draw claim records nothing and waits for the other (both draw = `draw`).
- Missions (`_shared/war/missions.ts`, stats `runs` · `wins` · `strong` · `battles` · `regions` (max) · `turns`): war-finish builds them from its own replay (`missionStats`). A resigned loss gives no `runs` / `turns`. 1:1: the first report's `[청, 홍]` array is stored in `war_pvp_matches.mission_stats` and added for both players once, when the match is recorded.
- Ranking view `war_ranking`: mode `pvp` (most wins) · `hard` (fewest turns).

## 5. Checks and measured numbers

`npm test` files: log, battle, autobattle, action, map, run, api, duel (engine + sync over an in-memory bus + pvp report check), rooms, rejoin, pilot, fort, depth (rules-5 map), defense, human-ai (gen-1 fingerprints), missions, drills (practice list, scene configs, and a source scan of the practice section of `app.ts` for server / record calls). `helpers.autoplay` defends with `defenseBot` or an empty `['d', '']`.

`npm run sweep` parts: ① hard AI vs idle ② unit mixes ③ difficulty match-ups ④ action bots ⑤ AI-vs-AI map games with dice actions ⑥ 부관 vs each difficulty ⑦ fort defense ⑧ map balance (`MAPN` games) ⑨ lanes / formations ⑩ AI gen 1 ↔ 2.

Numbers measured when the rules were set (not re-run since):

| What | Result |
| --- | --- |
| 부관 win % vs easy / normal / hard (equal 6·3·1, rules 7) | 80 / 51 / 31 |
| Sharp `AutoAi` win % (rules 7) | 92 / 78 / 51 |
| Idle player win % | 4 / 0 / 0 |
| Fort effect, equal forces (attack win %) | field auto vs normal 60 → 40; hard vs hard 47 → 30 |
| Map AI vs AI, rules 6, 2400 games | hard: first mover 46 %, 청군 51 %, 9.6 turns; normal: 53 % / 49 %, 8.8 turns |
| Easy AI vs AI | first mover 67 % (easy leaves its capital open; irrelevant for human vs AI, left as is) |
| Bot solo games, rules 7 (60 games) | player wins 98 / 95 / 63 % vs easy / normal / hard |
| Action bots (n = 100, before the fort limits rose to 29 / 26 / 26.5 s) | fort 100 / 88 / 87 %, capital 99 / 91 / 68 %; fortdef 99 / 89 / 72 %; traindef 100 / 88 / 73 % |
| Novice bot, first battle on normal (2026-12-10) | manual 5 %, 부관 43 % → the reason the first solo battle starts on auto |

Game length: about 7–8 turns and 7 battles of 30–40 s, 15–20 min.

`pgcheck` note: 90 / 90 pass (2026-12-25). The 1:1 pending-settle checks follow the `joined_at` wait (`settle_min` 720 min: still waiting at 4 min and at 719 min, recorded at 721 min), and the 1:1 mission check backdates `joined_at` (missions count only for matches older than `_coin_min_sec('war')` since both joined).

## 6. Open points

- No human success rates for actions. `ACT.fort.limit` is the first knob if the fort attack feels too tight; the fort-defense numbers are the first knob if players lose the capital defense.
- Easy `BattleAi` often cannot beat an idle player within 150 s (it stands at max range).
- The battle screen does not show 'spring: weak bridge'. The 1:1 waiting room does not show faction traits.
- Not checked on a real device: whether the five infantry buttons fit on short landscape phones (only 844×390 desktop).
- The mine has no picture badge (emoji ⛏️).
