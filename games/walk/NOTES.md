# 시아산책 — physics, chunks, level generator

Read this before changing `supabase/functions/_shared/walk/config.ts` · `world.ts` · `sim.ts` or `scripts/levelgen.ts` · `gaps.ts`. Every number here lives in those files; the code wins. Any change here means a `WALK_RULES` bump (see `CLAUDE.md`).

## Movement (rules 5)

| Thing | Value |
|---|---|
| Walk | `PHYS.walkSpeed` 768 = 3 px/tick = 180 px/s. No acceleration: full speed on the first ground tick, stops at once on release |
| Air | No air control. A standing jump lands where it took off, so every pond needs a walking jump |
| Jump | `jumpVy` 2176. Full hold ≈ 68 px high (1.7 × body 40) · 29 ticks · 87 px far while walking (`JUMP_DIST`) |
| Short taps | Release early → `jumpCut` 1408. 1 / 3 / 5-tick press ≈ 21 / 35 / 48 px |
| Gravity | `gravity` 128 only while the button is held and rising (also after a drum bounce); otherwise `fallGravity` 256 — no apex float. A vine release always uses `fallGravity` |
| Forgiveness | Coyote 6 ticks, jump buffer 5 ticks |
| Drum | `drumVy` 3456 → ≈ 175 px high · 138 px far; drum 40 px wide; `DRUMWALL_GAP` 24 |
| Fences | 12 px thick. Low 24 (≥ 4-tick press) · high 44 (≥ 8 ticks; the 20-px wall ≈ 12) · drum-only 104 |
| Stumble | Push back half a tile (24 px) + 90 ticks frozen. In endless a stumble ends the run |
| Vine | `VINE` [length 120, swing 64, period 150]; ponds 9–11 × 16 px (`VINE_W`) |
| Vine release (fling) | `vineBoost` 1792 (7 px/tick up, no gravity on the release tick) and `vineFling` [3, 2] (tip vx × 1.5, up to 6 px/tick) → rises 15–28 px, flies 15–20 ticks, up to ~100 px |

Why the fling exists: before rules 5 a release dropped almost straight down (≤ 40 px of flight).

The bell only stops hazards (yokai · logs · balls), never stumbles or falls.

## Chunks added in rules 4

- `stairs` ['stairs', lead, n, dh, w, gap] — 통나무 계단 over one pond. 2n−1 static plats (`Plat.step = 1`, dx = dy = 0, so the normal one-way landing works unchanged) rise `dh` per step, then come down. n 3 (4 when heat ≥ 50), dh 16–24, step 48–80 px, water 32–64 px. From region 3; endless pool from chunk 6.
- `vine2` ['vine2', lead, w, len, amp, period, phase, gap, dphase, rise] — 덩굴 두 번, numbers in `VINE2` {gap 160, side 72, dphase 75, rise 48}. Vine 1 hangs `rise` px higher; vine 2 is half a period behind. The tips stay ≥ 32 px apart (> `grabX` 26), so a release from vine 1 must fly before vine 2 catches it (`vineLock` only blocks the vine just released). Vine 1 alone never reaches the bank (`tests/sim.test.ts`). From region 6; endless pool from chunk 15.
- Do not shrink `VINE2.gap`: at 128 the tips touched (a swap without flight); 168 left a 1–2 tick window before the fling existed.

## Endless

- `endlessChunk(seed, i)`: tier 1 for chunks 0–9, tier 2 for 10–24, tier 3 after; pond ratio `min(92, 55 + i)` %; heat `min(100, 2i)`. Kinds unlock by chunk index (`ENDLESS_POOL`).
- Time gate: start 30 s; each chunk adds length ÷ `parSpeed` 2.25 px/tick × 130 % → 100 % over 60 chunks; banked time is capped at 45 s. An hourglass every 6th chunk. Start flat 240 px.
- Any miss ends the run: `why` 'fall' · 'hit' · 'fence'.
- Distance m = px ÷ 48. The screen changes the region look every 250 m.

## Level generator (`scripts/levelgen.ts`, `scripts/gaps.ts`)

- Region table `INTRO` (new chunk kinds per region) + everything from earlier regions. Pond ratio caps 80 / 88 / 92 % per tier.
- **Min gap** = time on the ground between the landing of the previous obstacle's shortest clearing jump and the take-off for the next one, at walking speed: 0.6 / 0.5 / 0.35 s (`TIER[n].minGapTicks` 36 / 30 / 21).
- `gaps.ts` finds per chunk the shortest clearing jump → `runup` and `over`. Chunk lead = min gap × 3 px + runup(next) + over(prev) + small slack. Timed chunks (yokai · logs · balls · vine · movers · lift · moveryokai · stairs · vine2) use estimated `TIMED` values. The first chunk keeps the `minLead` floor; endless chunks use `minLead(tier)` too.
- Length: chunks are added until the bot's no-miss time = limit − 25 / 18 / 12 s (`TIER[n].marginSec`), then the remainder is filled with pads ≤ 32 px per chunk (`PAD_MAX`). `REGION_LIMIT` 62–65 / 58–61 / 54–57 s.
- Mid flag in the middle chunk, except tier 3 stage 3. Every stage contains stones.
- Items go on the bot's path: gold pouch on the longest / highest flight, pouches on other jump apexes; tier 1 hourglass + bell, tier 2 one of them (alternating by stage), tier 3 bell only.
- `tests/levels.test.ts` checks every stage (`minSpare` ≥ 0, ≤ +8 px) and replays shortest-jump → exactly min-gap ticks → next obstacle for 8 × 8 jump-kind pairs per tier.

## Bots

- `src/bot.ts`: tick-ordered beam search over run / wait / jump-with-hold-h / vine release; prunes any miss or stumble.
- `scripts/novice.ts` (서툰 사람 봇): keeps walking, sees the next miss within 1 s, aims at the middle of the (wait, hold) window but is off by ±3 / ±6 / ±8 ticks (decent / novice / clumsy) and holds 4–10 ticks short. Static stages only — it never waits for timed hazards.
- Measured 2026-12-10 on stages 1-1 / 1-2 / 1-3: decent 100 / 100 / 100 %, novice 100 / 100 / 100 %, clumsy 60 / 47 / 7 %. Use it as the baseline when early stages change.
