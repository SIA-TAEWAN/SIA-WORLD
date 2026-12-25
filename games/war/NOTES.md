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
- `localStorage` keys: `siawar:side`, `diff`, `battleHint`, `mapHint`, `match:<id>`, `pending:*`, `local`, `quick-seen` (the quick-match notice was read); `sessionStorage` `siawar:tab`, `siawar:pvp-id`. Local mode also keeps the quick-match queue in IndexedDB `siawar-quick`.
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
- **Which `start` a device takes** (2026-12-26, `applyStart`): another device's `start` is taken only when this device is **not in a game**, **is ready**, and both players of the message are the room's two seats as this device sees them (`wanted`). Otherwise it does not join the server match and answers `refuse {no}`. Why: the room channel is open to anyone who knows the code, and a `start` used to be taken at any time — mid-game it replaced `room.current` under the running `DuelGame`, so a `refuse` for that second match (voidable, just joined) folded the game on screen without a report, and the joined second match kept a lone '내가 이김' for its sender. A join that comes back after another game began (two `start`s in flight, or both devices opening at once) is voided (`unuse`) and answered with `refuse` too, so the sender does not sit alone in a game the server no longer has. Two exceptions, where a `refuse` would fold a good game:
  - The `start` is a repeat of the match this device is already joining (`joiningNo`): ignored while the answer is awaited, even when the player un-readied meanwhile; refused again when the join had already failed (the first `refuse` may have been lost).
  - This device is ready but the sender is not in its presence list yet (presence travels apart from messages and can be 1–2 s late, common when both just entered a quick room): the `start` is held up to `START_HOLD_MS` 5 s (`holdStart`) and looked at again when the list shows both players. A held `start` this device gives up (time over, another game, leaving, `linger`) is always answered with `refuse`.
- **A device never folds a server match on the other device's word** (2026-12-26). A folded game sends no report, so the match would stay on the server and a lone '내가 이김' from the other side (a log of one `['q', my side]` passes the re-play) would be recorded when it settles — record, rating and coin. So:
  - `refuse` (and `bye` in a quick room) → `WarRoom.dropGame()`: asks `PvpServer.void` (`api.pvpVoid` → `war_pvp_void`) and ends the game only on `true` = the server deleted the match (or it is not there). `false` or no answer (asked 3 times: at once, +1.5 s, +4 s) → the game goes on and the ordinary away rule decides. One question per game (`dropAsked`).
  - A match this device opened or joined but will not play is voided too (`unuse`, fire-and-forget with the same retries): the guest's join that ended in a mismatch, a failure, or after the guest left the room (the request may have landed with only the answer lost), and the host's opened match when the guest left or un-readied meanwhile.
  - A guest who leaves while its join is in flight sends `refuse` for that game on the way out, so the host folds (through the server) instead of waiting 2 min for someone who is gone.
  - What the server accepts (`war_pvp_void`, §4): a match nobody joined yet, or one joined at most `PVP_VOID_MS` 30 s ago in which the caller has not reported. A game cannot be decided that fast (the away rule needs 2 min; a resigned loser's own report is recorded at once and can no longer be voided), so a losing game cannot be voided.
- `rulesGap`: 'mine' → popup with 새로고침; 'theirs' → line asking the opponent to reload.
- `net/duelSync.ts` (pure, transport and clock injected): the host applies each act and broadcasts `act {n}`. The guest sends `req` one at a time (resent after 1.5 s; `['q']` skips the queue), applies acts in order, asks `need` when behind and polls it every 3 s. Host `tick()` enforces `DUEL_TIME`.
- Battles: the host steps the sim with its own `Pilot` and a `RemoteSeat` for the guest, and streams `bt` ticks (`packTick(b0, b1)` = `b0 + b1 × 16384`, run-length). The guest sends `in` bits + `auto` flag on change / 300 ms and steps from received ticks (catch-up ×2 / ×4; backlog > 180 = quiet fast-forward). Team 1 is drawn mirrored.
- `RemoteSeat`: UP · DOWN · VOLLEY taps are latched until the host's next tick. When the guest reports auto or is away, the host runs the guest's `AutoAi` (with the penalty). Stale buttons are dropped when the guest leaves.
- Fort / train: attacker `ActionPlay(…, {onStep})`, watcher `{watch:true, pull}` over `ab` / `aneed` ticks. No pause in 1:1.
- Rejoin after a reload (`net/rejoin.ts`): `siawar:match:<my id>` holds `{code, start, at, title, tab, beat}`, touched every `TOUCH_MS` 3 s, valid `REJOIN_MS` = 110 s. `canRejoin` = same tab, or the playing tab is gone (`beat` older than 6 s). The rejoiner is forced guest, sends `need {re:true}` every 1 s, adopts the `sync` silently; 15 s without one → give up. `lastDone` still answers `need` after the game ended.
- **Coming back without a reload** (2026-12-26: hidden tab, lost connection, or no loop for `FROZEN_MS` 3 s). While away the device is `sync.absent` and never host. A phone stops a hidden page, so it may have missed acts, battle ticks, or the end of the game; going on from the old record used to undo the opponent's moves, rewind a battle that was being lost, or play a finished match alone and report a second result (`disputed`: the winner's record is gone).
  - `back()` → `DuelSync.reask(gone)`: guest again, `need {re, kept}` every 1 s until the opponent's `sync`. In a battle it also asks for the ticks from 0 (`bneed`), which a device answers even when it is not host at that moment, and a device that becomes host sends all its ticks again (`sent = 0`).
  - The opponent's record wins. Acts of my own turn that never reached the opponent (the socket was dead but did not say so) are requested again (`unsent`); a tail that contains the opponent's turn or a battle is dropped.
  - **Who is host then**: the one who stayed. `yieldHost()` moves my `at` back as soon as the cut is noticed, and the answer carries the answerer's own `at` (`sync.at`) → `standBehind(id, at)` puts me after it, and for `BEHIND_MS` 5 s an opponent missing from the presence list still counts as host. The list alone is not enough: right after a reconnect it is stale or empty, the opponent may have hidden and come back meanwhile (a later `at`), and the two device clocks differ — `skew` in `e2e/tests/cut.ts` showed the returning player taking the host seat back.
  - Both came back and ask each other: the longer record answers (equal: 청군). A device that is still away answers only when its record is at least as long as the asker's.
  - Nobody answers for `ASK_SERVER_MS` 4 s → `api.pvpStatus` (`war_pvp_status`, §4): `open` → go on from my record (`keep`); `claimed` = only the opponent's report is there: believed only after `CLAIM_TRUST_MS` 1 min out of touch, otherwise I go on (a changed device could send '내가 이김' first and stay silent; my own report then makes it `disputed`); `win` · `lose` · `none` → the game is over, with the matching text (`LATE_END`). No answer from the server either → asked again every 1.5 s, given up 15 s after coming back. A device that gave up answers no `need` any more and **leaves the room channel at once** (`stopWaiting`), not when its popup is closed: a silent device that stays in the list (present, not away, earlier `at`) is host for an opponent who returns later, and that game stands still. It can still come back with ⚔️ 대전으로 돌아가기.
  - **An ended battle is settled by whoever is host now** (`settleBattle`, called from `onEnd` and from every loop): the host sends `b` only after the 1.8 s end scene, and when it drops out in between it does not get the host seat back. A battle has no time limit, so without this nobody would ever send the result. A battle screen that already ended cannot be re-run; ticks that differ open it anew.
- **The end reaches a player who was cut off at that moment**: a device whose screen shows the end sends `done {g}`. Leaving the room (방으로 → 나가기, ⚡ 다른 상대 찾기, 처음 화면) without having heard the opponent's `done` keeps only the channel open for up to `LINGER_MS` 2 min (`release` → `WarRoom.linger`: no new game can start there) and answers `need` with the finished record. `pagehide` closes it at once; then only the server can tell (`war_pvp_status`).
- Result: both devices call `api.pvpFinish`. `pvpFinish` retries 'not joined' twice.

Known gaps: a changed device can still drop a match without a trace during its first minute (host: before sending `start`, up to 10 per 5 min; guest: join within 30 s in a quick match, then void within 30 s) — enough to pick the first move or the opponent, not to escape a game that is going badly. After that only a conflicting report is left, which counts in `pvp_disputes`. Closing it needs the server to relay the game. Draws are not recorded. No spectators (a third visitor is sent back). A rejoining fort / train attacker restarts the action while its limit keeps running. If both players reload or leave, the game cannot be resumed. UP and DOWN from the guest inside one host tick cancel out. Around a return both may be guest for a moment (nothing is lost; a running battle pauses about a second). If the winner closes the page right at the end and the loser, away for less than a minute, comes back after that, the loser can still play on alone and the match ends `disputed`. Still trusted: the host computes battles from the guest's inputs.

### 빠른 대전 (quick match, 2026-12-26)

What the player sees: 1:1 screen → [⚡ 빠른 대전] (the first time a three-line notice, remembered in `siawar:quick-seen`) → popup '상대를 찾는 중… N초' with [그만 찾기] → '상대를 찾았어요!' + name · tier → the map opens by itself (no waiting room, the server picked the sides) → result popup with the rating line → [나가기] / [⚡ 다른 상대 찾기]. My rating is shown under the button (`#quickMine`).

Server state machine — `_quick_seek`, one row per game + player in `quick_seeks`, every call under the game's advisory lock:

- **Seeking**: a row is alive while it was called within `staleMs` 8 s; only alive rows can be picked. A dead row comes back when called again: within `keepMs` 60 s it keeps `since` (the waited time), later it starts from zero.
- **Pick**: same `ver` (= `ROOM_VERSION`), alive, not in `p_skip` (`war_quick` passes the opponents who already have `pair_per_day` 20 joined matches with me in 24 h — `_war_pvp_open` would refuse them), neither in the other's `avoid`, no `user_blocks` row either way, and a rating gap inside `_quick_fits(gap, waited)` where waited is the longer of the two waits: 150 → 400 after 30 s → anyone after 50 s. Closest rating first, then the longest wait.
- **Paired**: both rows get the same `code` (`q` + 20 hex chars = the room), a `seat` (random; 0 = 청군, 1 = 홍군) and `paired_at`. No match exists yet.
- **Opened**: the two devices meet in room `war:<code>`, and the room's host calls `war_quick_open(code)`: `_quick_open` marks both rows `opened_at`, `_war_pvp_open` creates the match with `quick_at = paired_at` (same limits and clean-up as a room match). If `_war_pvp_open` refuses ('daily limit' · 'busy') the whole call rolls back and the rows stay paired.
- **Not met**: a device that has seen a pair for `QUICK_MEET_MS` 12 s without a game sends `drop = code`; the server also drops a pair by itself after `meetMs` 20 s. Both rows are unpaired and keep their waited time. If the other row was still being called, both get `fails + 1` and `avoid` each other; `maxFails` 3 ends that player's search (`{state:'none', why:'meet'}`). If the other had stopped calling, nothing is counted.
- `stop` deletes my row and `rest` makes it dead; both free the other player if we were meeting, and neither touches an opened match. Rows untouched for `gcMin` 10 min are deleted by the next call of that game.
- Replies: `{state:'none', why?}` · `{state:'wait', waited}` · `{state:'pair', waited, code, peer, seat, opened, fresh}`. `war_quick` adds the peer's `name` · `rating` to a pair and always `mine`.

Client:

- `_shared/quick-search.ts` `createQuickSearch(ask, ver, hooks)` (re-exported by `net/quick.ts`): requests go out one at a time, in order (a promise chain), and a generation counter drops replies that arrive after a stop / rest / restart. `start()` sends `stop` once (a leftover row would repeat the finished pair), then one step now and one every `QUICK_POLL_MS` 2 s. A pair is announced once (`onPair`); `onUnpair` when it dissolves. `fail(code)` (or 12 s without a game) puts `drop` on every call until one is answered, and a dropped code is ignored if a late reply names it again. No opponent for `QUICK_GIVE_UP_MS` 180 s → `onEnd('giveup')`; no answer for `QUICK_LOST_MS` 20 s → 'lost'; 'game closed' → 'closed'; 'old rules' → 'old' (the reload popup of the rooms); any other refusal → 'refused'.
- `ui/pvp.ts` `enterQuickRoom(pair)`: joins `war:<code>` with `server = quickServer(api, me, pair)`, takes the seat's side and sets ready at once, so the ordinary start path runs (`check()` → `server.open` → `start` → guest `server.join`). `open` accepts only the paired code / peer / seat; `join` only a match of that code with both players in their seats. A refused start (`onOpenFailed`, `onRulesRefused`, my own `onRefused`) calls `quick.fail(code)`; the other player's refusal sends me back to searching.
- A hidden tab rests the search (`visibilitychange` → `rest()` / `resume()`), `pagehide` stops it and closes the popup. A pair that was being met when the tab was hidden is given up: it is sent as `drop` with the first call after coming back and never entered again (the server does not dissolve a pair whose match had just opened).
- `{t:'bye', from}` is sent by a player who leaves a quick room before a game started on his device (그만 찾기, hidden tab, a failed meeting) — never after one (`quickPlayed`). The peer fails the pair at once instead of waiting 12 s. If the peer's own game had already opened it calls `room.dropGame()` and folds only when the server voided the match (see §3 'never folds … on the other device's word'); then it searches again. A `bye` that arrives while this device is joining the server match (`room.joining`) is ignored: a host that opened a game does not send one.
- The game writes `?room=<code>` into the address and `quick: true` into the rejoin record; after a reload `enterRoom(code, …, true)` goes straight back into the game and refuses to enter when there is no game to resume (a quick room has no waiting room). The address is cleaned when the game ends; `open()` with a quick code and nothing to resume shows the room list, a toast and a clean address.
- Result popup: the buttons follow what this device knows (`hooks.quick`), the rating line follows the server's answer (`res.quick`, `rateHtml`): `⚡ 실력 점수 1000 → 1016 +16 청동`, or one line saying why nothing moved (draw · the daily 10 with the same opponent · not yet recorded).
- **Pending winner**: when the winner's report arrives first the server answers `pending` (it waits for the loser's report, which normally follows within seconds). For a quick game the popup then re-sends the same report after 3 s and 8 s more (`settledResult`, `RATE_RECHECK_MS`) while it is still open; a repeated report changes nothing on the server and returns the current state, so the coin and rating lines are filled in once the match is recorded. Room games are not re-asked.

Known limits (quick match):

- If 'bye' is lost, the host can sit up to 2 min (the away timer) in a game the other never joined; nothing is recorded — the same gap as rooms.
- Rating rests on the same two-device check as every 1:1 record (§4): a changed device can turn its own loss into `disputed` (no record, no rating; counted in `pvp_disputes` for an admin to see), can void a match in its first 30 s (the other player then plays a game that ends 'not recorded'), and — when it is the acting host — can write the other side's forfeit, which the honest guest device accepts. Closing these needs a server-relayed 1:1 (not built).
- With few players online, two friends who press at the same moment can meet. Bounded by the 10 rated games a day per pair and by Elo (repeated wins against the same person pay less and less).
- A game left by closing the tab is rated when it is settled (about 12 h later), not at once.
- One account searching on two devices shares one queue row and can tangle.
- A player sees the opponent's name while meeting and can press 그만 찾기 (no penalty; three failed meetings in one search end it).
- Local mode has no blocks and no per-day caps, and records at the first report (no `pending`).

## 4. Server flow

- Solo: `war_start(difficulty, side, general)` (general must be of that side's six zodiac or `cat`; starting drops the unfinished saved run) → `war_save` / `war_load` → war-finish → `war_finish_verified`. `_war_const`: turns 12, `logChars` 600000, `maxDays` 14, `minWinSec` 60, `catNeed` 3.
- Coins: 1 per finished run or recorded 1:1 match through `_grant_sia_coin`. A run shorter than `_coin_min_sec('war')` 30 s (1:1: 30 s since both joined) gets none and counts no missions. `_war_pay_owed` pays coins that were refused earlier (solo runs and 1:1 results).
- 1:1 limits (`_war_pvp_const`): `pair_per_day` 20 joined matches per pair per 24 h ('daily limit'), `open_max` 10 unjoined matches per host ('busy' — a match the host voided keeps counting for `join_min`: `war_profiles.void_n` · `void_at`, so opening and voiding cannot be repeated to pick a seed), `join_min` 5 min to join a room match, `quick_join_sec` 30 s to join a quick match (an unjoined match is never recorded, so a longer window let a changed guest play first and decide later), `pending_min` 3, `settle_min` 720, `void_sec` 30 (= `PVP_VOID_MS` in `duel.ts`; `npm run pgcheck` compares them). Local mode (`createLocalApi`) has none of these caps.
- `war_pvp_void(room)` (either player of the match, `authenticated`): deletes a match that is still `open` and either not joined yet, or joined at most `void_sec` ago with no report from the caller — also when the other player's report is already there. Returns `true` when the match is gone (also for an unknown room or someone else's match, which is left alone) and `false` when it stays (too late, the caller reported, or the match is recorded / disputed / a draw). It only closes, so it skips `_require_open`. A voided match takes no report afterwards ('no game') and a late `war_pvp_join` fails the same way. A void by the match's host adds 1 to his `void_n` (see the limits above).
- `war_pvp_status(room)` (`authenticated`, read-only, no `_require_open`): `win` · `lose` (recorded, from `war_pvp_results`, so also after the match row is cleaned up) · `claimed` (open, the other player's report is there) · `open` · `none` (unknown, voided, disputed, a draw, or someone else's match — it does not say that such a match exists).
- 1:1 reports (`war_pvp_report_verified(room, user, claim, turns, stats)`): each player's first claim is kept. The loser's own report or two matching reports record at once. Conflicting reports = `disputed`, never recorded; each such match adds 1 to `pvp_disputes` (game `war`) for both players (only the reporter when he contradicts his own first claim), so an admin can see who keeps voiding losses. The match is not rebuilt from 'each player's own moves': battles are stepped by the host from the guest's latched inputs, so the guest has no log of its own that replays, and an act rewritten afterwards cannot be told from one the other side invented. The winner alone = `pending`, settled by `_war_pvp_settle` after `pending_min` **and** `settle_min` since `joined_at`.
- Why 12 h: a resign log for the opponent sent at the start used to win while the real game went on. The longest game by the rules is about 9 h 44 min (12 turns × 2 sides × (raid 30 s + train 110 s + 6 battles × 150 s + 7 × 60 s orders)). The result popup says '열두 시간쯤'.
- A draw claim records nothing and waits for the other (both draw = `draw`).
- Missions (`_shared/war/missions.ts`, stats `runs` · `wins` · `strong` · `battles` · `regions` (max) · `turns`): war-finish builds them from its own replay (`missionStats`). A resigned loss gives no `runs` / `turns`. 1:1: the first report's `[청, 홍]` array is stored in `war_pvp_matches.mission_stats` and added for both players once, when the match is recorded.
- Ranking view `war_ranking`: mode `pvp` (most wins) · `hard` (fewest turns).
- Quick match (`20261225145711_war_quick.sql`, header = contract): `war_quick(ver, how, drop)` is one step of the search (searching needs `ver` = `_war_const().rules × 100 + _war_pvp_const('proto')`, else 'old rules'), `war_quick_open(code)` opens the paired match. A quick match differs from a room match in one column, `war_pvp_matches.quick_at`; everything after that (join, reports, settle, coin, missions, disputes) is the same code.
- Rating (`_war_rate`, called only by `_war_pvp_record` after `war_pvp_record_verified` returned `recorded`): takes a per-pair advisory lock, counts today's (KST) rated matches of the pair (`pairPerDay` 10 → `{"skip":"pair"}`), locks both `war_profiles` rows in id order, then winner `+g` / loser `−g` with `g = _rating_gain(winner, loser)` and a floor of 0. Writes `rated` · `rated_at` on the match and `rating` · `rated_wins` / `rated_losses` · `rating_at` on the profiles. A second call for the same match returns the stored `rated`.
- `war_pvp_report_verified` adds `quick` and `rated` to its answer — `{before, after}` for the caller's seat, `{skip}`, or null while the match is not recorded; war-finish passes both through. `war_state` adds `rating` · `ratedWins` · `ratedLosses`.
- Ranking view `war_rating_ranking`: players with at least one rated match, by rating, then who reached it first; admins left out.

## 5. Checks and measured numbers

`npm test` files: log, battle, autobattle, action, map, run, api, duel (engine + sync over an in-memory bus + pvp report check), rooms, rejoin, pilot, fort, depth (rules-5 map), defense, human-ai (gen-1 fingerprints), missions, drills (practice list, scene configs, and a source scan of the practice section of `app.ts` for server / record calls). `helpers.autoplay` defends with `defenseBot` or an empty `['d', '']`. Quick match: `quick` (the scenario set on the TS pairing + boundary cases), `quick-search` (the search controller and `settledResult` on a fake server and clock), `quick-sql` (reads the newest migrations: the version `war_quick` accepts = `ROOM_VERSION`, numbers shared by SQL and TS — CI has no `pgcheck`), `quick-api` (local mode end to end with two `WarRoom`s, reply normalisers, `SavedMatch.quick`).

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

`pgcheck` note: 191 / 191 pass (2026-12-26; 101 of them are quick match: the scenario set on the SQL, the numbers against the TS, pairing → open → rating → caps → ranking). The 1:1 pending-settle checks follow the `joined_at` wait (`settle_min` 720 min: still waiting at 4 min and at 719 min, recorded at 721 min), and the 1:1 mission check backdates `joined_at` (missions count only for matches older than `_coin_min_sec('war')` since both joined). The quick-match checks pair two test players regardless of rating by backdating the first one's `since` 60 s; scenario waits are applied by moving the row's timestamps into the past, never by sleeping.

## 6. Open points

- No human success rates for actions. `ACT.fort.limit` is the first knob if the fort attack feels too tight; the fort-defense numbers are the first knob if players lose the capital defense.
- Easy `BattleAi` often cannot beat an idle player within 150 s (it stands at max range).
- The battle screen does not show 'spring: weak bridge'. The 1:1 waiting room does not show faction traits.
- Not checked on a real device: whether the five infantry buttons fit on short landscape phones (only 844×390 desktop).
- The mine has no picture badge (emoji ⛏️).
