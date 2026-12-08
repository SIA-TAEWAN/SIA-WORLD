# 시아공성전 (games/siege)

This file holds what is specific to this game. The repository-wide rules (deploy, SQL conventions, shared/*.js, adding a game) are in the root `CLAUDE.md`. The spec is `PRD.md` — its last section "1단계에서 정한 규칙" overrides the older text, and the numbers below override both.

## Structure

- `games/siege` (dev port 5312) — 시아공성전, 가로본능 lane siege battle: my castle on the left, the opponent's on the right, summoned zodiac heroes walk along one lane (ground + air layers) and fight. Solo = 12 regions × 3 stages against a yokai castle; 1:1 = friend room / quick match / AI practice (lockstep, inputs only).
- **Rules live once in `supabase/functions/_shared/siege/`** (pure TS, 20 ticks/s integer engine, seeded `Rng`, `.ts` imports; only `+ − × ÷ Math.floor/min/max/abs/imul`, so iPhone Safari, Chrome and Deno agree bit for bit). The browser (`src/rules.ts` re-exports it), the Edge Function `siege-finish` and `scripts/balance.ts` all import the same files.
  - `data.ts` — every number: `SIEGE_RULES`, time/lane constants, energy `JAR` (5 levels), `DRUM`, `CASTLE`, `HEROES` (13, Korean names, cost / cooldown / hp / atk / range / speed / special flags, role, strong/weak, unlock), `FOES` (9 yokai, art `games/defense/public/art/e-<id>.png`), `BOSSES` (12, `b-<id>.png`), `REGIONS`, `STAGE_POW` (per-stage yokai power, calibrated) + `STAGE_TUNE` → `STAGES` (36), growth (`LEVEL_PCT`, `UPGRADE_PCT`), `ECON` + `levelCost` / `upgradeCost` / `soloCoins`, `TIERS` / `tierOf`.
  - `sim.ts` — `createSim` / `stepSim` / `hashState` / `resultOf`, the yokai director (solo side 1), all combat. Top comment lists the order of one tick.
  - `replay.ts` — `validateInputs` / `replay` / `runToEnd` / `groupInputs`.
  - `ai.ts` — `SiegeAi` (easy / normal / hard) that only produces inputs, `MATCHUP` table, `playAi` helper.
  - `rng.ts` — mulberry32 `Rng` + `mixSeed` (same as 시아대전).
  - `index.ts` — the public API (everything below).
- `scripts/balance.ts` (`npm run balance`), `scripts/calibrate.ts` (stage power search), `scripts/solo-deck.ts` (the bot's deck per region).
- `tests/` — vitest: `rules.test.ts` (energy, jar, summon, cap, drum, arrows, air/melee, overtime, ratio, quit, config), `heroes.test.ts` (every hero special + yokai specials), `replay.test.ts` (determinism, per-tick hash, equal-tick order, validation, speed < 1 s), `solo.test.ts` (stage data, unlocks, ECON, boss gate, region 1 cleared by a naive player, levels needed for 7-2, stars), `ai.test.ts` (inputs replay, determinism, easy < normal < hard).
- Screens (`index.html`, `src/` UI, SQL, `siege-finish`) are built by other sessions on top of this engine — keep their details in this file when they land.

## Public API (`supabase/functions/_shared/siege/index.ts`)

```ts
type Side = 0 | 1;                                   // 0 = left (me in solo), 1 = right (yokai in solo)
type InputKind = 'summon' | 'jar' | 'drum' | 'quit';
type Input = readonly [tick: number, side: Side, kind: InputKind, arg?: number]; // arg = deck slot 0..5, summon only

interface MatchConfig {
  mode: 'solo' | 'pvp';
  seed: number;                                       // uint32, chosen by the server
  stage?: string;                                     // solo: '1-1' … '12-3'
  decks: readonly [readonly string[], readonly string[]]; // 6 different hero ids each; solo ignores decks[1] ([] ok)
  levels?: Readonly<Record<string, number>>;          // solo side 0 only, 1..12 (+4 % hp/atk per level above 1)
  upgrades?: Partial<Upgrades>;                       // solo side 0 only, each 0..5: castle +5 %, energy (start) +5 %, regen +3 %, drum −3 % charge, coin +5 %
}

createSim(cfg): Sim                                   // throws ConfigError('bad mode'|'bad seed'|'bad stage'|'bad deck'|'bad level'|'bad upgrade')
stepSim(sim, inputs?: readonly Input[]): SimEvent[]   // applies this tick's inputs (their tick field is not read), advances one tick, returns the tick's events
hashState(sim): number                                // uint32 FNV-1a of tick, energy, jar, drum, castles, cooldowns, every unit, rng states
resultOf(sim): SiegeResult
replay(cfg, inputs: unknown): ReplayOutput            // validate + run to the end; throws ReplayError / ConfigError
validateInputs(cfg, inputs): asserts inputs is Input[]
runToEnd(cfg, inputs, onTick?): Sim                   // same loop as replay, with a per-tick callback (tests, desync logs)
groupInputs(inputs): Map<tick, Input[]>
placeUnit(sim, side, id, xPx): Unit                   // tests / dev only: put a hero, yokai or boss on the lane without energy
// read helpers for the HUD (same judgement as the sim):
energyOf(sim, side) → whole energy; energyMax · energyRegen (milli) · jarCost(sim, side) → energy for the next jar step (0 = max)
summonBlock(sim, side, slot) → null | 'cooldown' | 'energy' | 'cap' | 'over';  drumReady(sim, side); fieldCount(sim, side)
dirOf(side) → +1 | −1;  toPx(x) / toSub(px)
class SiegeAi { constructor(side, level: 'easy'|'normal'|'hard', seed, opts?: { favor?: heroId }); think(sim): Input[] }
playAi(sim, ais, step, extra?): Input[]               // run to the end with AIs (+ extra inputs), returns the recorded log
MATCHUP[heroId][heroOrFoeId] → counter score;  AI_LEVELS
SIEGE_RULES, ECON, levelCost(L), upgradeCost(step), soloCoins(win, region, firstClear, newStars, coinUpgrade), TIERS, tierOf(rating)
HEROES / HERO / HERO_IDS / START_HEROES / REGION_UNLOCK, FOES / FOE / FOE_ORDER, BOSSES / BOSS, REGIONS, STAGES / STAGE, constants (TPS, SUB, LANE_PX, CASTLE_FRONT_PX, MATCH_TICKS, END_TICKS, STAR3_TICKS, BOSS_OUT_TICK, FIELD_CAP, …)
```

`SiegeResult` = `{ winner: 0|1|-1, ticks (end tick), castle: [[hp, max], [hp, max]], stars (solo 0..3), heroes: [stats side 0, stats side 1] (per unit type: dmgUnits, dmgCastle, kills, summons), mvp: [id|null, id|null] (score = dmgUnits + 2·dmgCastle + 30·kills; side 0 heroes only), foesSeen (solo: yokai/boss ids in first-seen order, for the codex), bossKilled, overtime, quitBy? }`. `ReplayOutput` adds `lateInputs` (inputs after the end, not applied) and `hash`.

`Sim` fields the renderer reads: `tick`, `over`, `winner`, `overtime`, `energy` (milli), `jar` (0..4, show +1), `cd[side][slot]` (ticks left), `drum` / `drumMax`, `castle` / `castleMax`, `decks`, `boss { type, id, out, killed }`, `units[]` — `Unit { id, side, type, isBoss, isFoe, air, x (1/16 px), hp, maxHp, act: 'walk'|'attack'|'idle'|'stun'|'leap'|'hidden', atkAt (tick of last attack), tgt (unit id, −2 castle, −1 none), stun, slow, poisonT, hidden, … }`. Never mutate them from the screen.

`SimEvent` (one array per tick): `spawn {id, side, type, x, air, boss}` · `summon {side, slot, type, n}` · `denied {side, kind, slot?, why: cooldown|energy|cap|max|notready}` · `hit {id, from (unit id, −1 castle/drum/poison), side (attacker side), dmg, x, kind: melee|shot|splash|beam|poison|arrow|drum|stomp|burn}` · `shot {from, side, type, x0, x1}` (projectile / beam / arrow — damage is applied the same tick, the screen just animates) · `death {id, side, type, x, by}` · `revive` · `heal {id, amount, x}` · `leap {id, x0, x1}` · `castle {side (owner), dmg, hp, blocked}` · `jar {side, level}` · `drum {side, hits}` · `ability {id, kind: stomp|summon|freeze|burn|blink|trip, x}` · `overtime` · `boss {id, type}` · `gate` (boss died, castle gate open) · `end {winner, quitBy?}`.

## Input format and validation

- Inputs `[tick, side, kind, arg?]`, ticks non-decreasing (several per tick allowed). Solo: only side 0 is sent; the yokai side is driven inside the sim from the seed (`foeRng = mixSeed(seed, 1)`). PvP / AI practice: both sides are inputs (the practice AI just produces side-1 inputs — record them like a human's).
- Inside one tick the sim sorts inputs canonically (side 0 first, then quit → drum → jar → summon by slot), so arrival order never matters.
- **Rejected** (`ReplayError.code`): `bad inputs` (not an array), `bad input` (shape, non-integer / negative tick, side not 0/1, unknown kind, an arg on a non-summon), `out of order`, `past end` (tick ≥ `END_TICKS` 4800), `bad slot` (summon without 0..5), `side` (side 1 in solo), `too many` (> `MAX_INPUTS` 6000).
- **Ignored deterministically** (only a `denied` event): summon on cooldown / not enough energy / field full (20; rat spawns as many of its 3 as fit), jar at max or not affordable, drum not charged. Inputs after the match ended (castle 0 or quit) are not applied and counted in `lateInputs` — lockstep peers may already have sent them. A `quit` ends the match at that tick (that side loses; both sides in the same tick = draw); other inputs of that tick are not applied.
- Lockstep: send inputs for `currentTick + delay` (4 ticks), call `stepSim(sim, inputsFor(sim.tick))` only when both sides' inputs for that tick are known, compare `hashState` every 100 ticks.

## Rules summary (numbers in `data.ts`)

- 20 ticks/s. Lane 2400 px (castle fronts at 200 and 2200 px → 2000 px of walking), positions in 1/16 px. The screen shows part of the lane; lane length never depends on the screen.
- Match 3:00 (3600 ticks) + overtime 1:00 (energy ×2, castle damage ×1.5); at 4:00 the higher castle-hp **ratio** wins (`hp0·max1` vs `hp1·max0`), equal = draw. A castle at 0 ends the match that tick.
- Energy (milli): start 50; jar levels 1–5 regen 4.0 / 4.8 / 5.6 / 6.4 / 7.2 per s, max 120 / 160 / 200 / 250 / 300, upgrade costs 40 / 60 / 80 / 100 energy. Kill bounty = the victim's `bounty` (heroes ≈ 40 % of cost; rat 4 each).
- Castle 2000 hp (solo yokai castle 1900 + 100/region), arrows 14 dmg every 20 ticks at the nearest enemy within 380 px (yokai castle 18 + 2/region). Thunder drum: charges 800 ticks (40 s; yokai castle 1.5×, regions ≥ 4 only), hits every enemy within 600 px of my castle front for 150 (bosses 75), knock back 200 px, stun 30 ticks.
- Units stop when an enemy they can hit is in range ahead (−8 px…range), attack every `atkCd` ticks; otherwise walk; at the enemy castle front they hit the castle. Melee (range < 100) can't hit air; lob (rabbit) can't hit air; other ranged can. All damage of a tick is decided from the tick-start state and applied together (no order bias between units).
- Hero specials: rat 3 per card + trips a dashing horse (2 s stun); ox −50 % from melee (`armor`); tiger cleaves 2 neighbours (≤ 40 px) for 50 %; rabbit splash 70 px 60 % ground only; dragon beam hits everything in range incl. air, ignores shields; snake poison (1 + 1.2 % max hp) per 0.5 s × up to 2 stacks for 4 s, ignores shields, poisons castles (5 per 0.5 s); horse dashes at 172 px/s past everything but rat / dog / ranged / bosses, first hit ×3; sheep heals allies within 150 px by 10 every 2 s and its hits slow (half speed, ¾ attack speed, 2 s); monkey leaps once over the front line onto the nearest ranged unit behind (≤ 450 px), landing hit ×2, ×2 vs air and vs ranged, hits air within 140 px around it; rooster flies, ignores ground units, pecks castles for 50; dog knocks back 25 px, ×1.5 attack and −20 % damage within 700 px of its own castle; pig ignores units and hits castles for 150; cat jumps on the lowest-hp enemy within 260 px (air too).
- Solo: the yokai director spends the stage's energy (`regen` / `start`) on the weighted `pool` with a style (`steady` · `rush` · `burst` · `turtle`) plus a fixed `script`; foe cap 24 (+ boss summons). Stage 3 of each region = boss castle: the boss walks out at 1:30 (tick 1800) and the castle takes no damage (`castle` events with `blocked`) until the boss dies (`gate`). Stars = 1 (win) + 1 (own castle ≥ 50 %) + 1 (won by 2:00) — cumulative count, 0 on loss.
- Unlocks: rat ox tiger rabbit dragon snake at start; horse sheep monkey rooster dog pig when regions 1..6 are cleared (`REGION_UNLOCK`); cat = shared cat purchase (`unlock: 'cat'`, SQL `_cat_progress_siege` = 3 regions).
- Economy (`ECON`, SQL must use the same numbers): solo win 20 + 6·(region−1), loss 5, first clear + 40 + 10·(region−1), + 15 per newly earned star, × (100 + 5·coin upgrade) / 100, floor. PvP 30 / 10 / 15 (win / loss / draw), 10 games a day. Level L→L+1 costs 20·L + 5·L² (L = 1..11). Common upgrade step s (1..5) costs 100·s. Elo K 32 from 1000; tiers 나무 <900 · 돌 <1000 · 청동 <1100 · 은 <1200 · 금 <1300 · 옥 <1450 · 용.

**`SIEGE_RULES`**: bump it (and the SQL rules version in a new migration) whenever the same config + inputs can give a different result — any number in `data.ts`, the tick order, targeting, the director or the AI used for anything recorded. Old clients then must reload.

## Balance (`npm run balance`, ~40 s with 9 threads)

- Options: `-- --pvp-only | --mono-only | --pairs-only | --solo-only`, `--pvp 600 --mono 2 --pairs 4 --solo-seeds 3 --threads N`.
- Tables: (1) random-deck hard-vs-hard win rate per hero (draw = ½; target 40–60 %), (2) single-hero duels (each side only summons that hero) with a check that the PRD's "강한 상대" pairs show up, (3) hero-heavy deck vs hero-heavy deck (`SiegeAi` `favor`), (4) solo sweep: hard bot, no upgrades, region deck from `scripts/solo-deck.ts`, hero level 1..region+3, wins per seeds and best stars, then the lowest level that clears every stage of a region.
- Results at rules 1 (800 / 6×78 / 36×12×6 games): random decks 43–59 % for every hero, draws 22 %, average 3:43; single-hero duels show 12 of 13 PRD counter pairs (tiger > monkey is 50 %); hero-heavy decks are noisier (4/13); solo: region 1 at Lv1 (also by a naive no-jar player), region N at Lv ≈ N (2→2, 3→4, 4→3, 5→5, 6→5, 7→7, 8→8, 9→7, 10→9, 11→10, 12→11), region 3 at Lv1 not cleared.
- Stage power: `STAGE_POW` comes from `node --experimental-strip-types scripts/calibrate.ts --seeds 12 --target 9` (highest power the bot at level = region beats 9 of 12 times, minus 3 / 2 / 0 for sub-stages; region 1 lowered to 150 · 150 · 95 by hand for beginners). Re-run it after changing heroes, foes, bosses or the AI, paste the array, bump `SIEGE_RULES`. +4 %/level is a mild effect: two levels move a stage's win rate by roughly 25–35 points, so the gate is soft.

## Commands

- `npm test` (vitest, ~10 s), `npx tsc --noEmit -p .`, `npm run balance`, `npm run dev` (port 5312, once the screens exist; `?local=1`, `&stage=`, `&lv=`, `&ai=` per PRD).
- Performance: a full 4-minute replay takes ~40 ms in Node on the dev machine (`tests/replay.test.ts` asserts < 1 s, also for a both-sides rat flood).
