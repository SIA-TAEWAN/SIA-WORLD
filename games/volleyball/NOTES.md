# 시아배구 — result decision, client flow, measurements

Overflow of `CLAUDE.md`. Read it before changing `supabase/functions/_shared/volleyball/finish.ts` · `verify.ts`, the part formats in `src/match/`, the start/record flow in `src/net/`, or after an AI/physics change.

## How a result is decided (`finish.ts decide`)

- A part that says "I left" → leave: leaver loses, stayer wins (if the stayer was alone with the AI, only the leaver's loss).
- Both parts → `replayMatch`; mismatch → void. A `take` on a part (2026-12-25, `liveAfterTake` in `finish.ts`): if that part still shows the other device alive **after** its own `take` tick (guest part: a received snapshot with tick > `take`; host part: a swapped-in guest packet with tick > `take`), it was not a takeover — the parts are replayed with `take` removed and a full match is recorded, so the loser cannot void a finished match by adding `take`. A part with nothing after `take` (the shape of a real takeover) voids the match as `takeover` without any replay, exactly as before: the honest device's `take` is the only evidence that the other side went silent near the end, and replaying the silent side's log alone would let a modded host stop sending snapshots and upload an invented ending inside the 90-tick snapshot sample gap. A part with trimmed snapshots or changed packets still voids the match: the two parts cannot show who changed them, so each uploader gets +1 in `pvp_disputes`.
- Host part only and the host lost → record.
- One part only and that device's AI took over the opponent (`take`; for a guest part the received snapshots must have stopped before) → `forfeit_later`: if the missing part does not arrive within 180 s (`forfeit_sec`) **and** before the match is 30 min old (`forfeit_min_sec` 1800 = `MAX_TICKS`, the longest a log can be — 2026-12-25), `_volleyball_settle_one` records the missing player's loss. Before that floor, a part with `take` uploaded early in a match made the other player lose while he was still playing (his part arrives only when his match ends). Score is the score at takeover (`replayHostUntilTake` for the host, last snapshot for the guest).
- Otherwise wait. A host record longer than time since start + 10 s (`TICK_SLACK`) is void.
- Settling runs on both players' open · join · part upload · settle, and on anyone's open (`_volleyball_pvp_settle(null)`).

## Parts

- `HostPart { inp, sw, pk, end, take?, left?, oppWins?, sc? }`: own input changes by tick, which guest packet seq was used at which tick, the packets used.
- `GuestPart { pk, sn, … }`: every packet sent, and received snapshots (tick, ball x·y ×64, score) every 12 ticks and on score change.
- `AiPart { inp, end, left? }` → `replayAi` with AI rng `aiSeedOf(seed)`; `decideAi` returns the replayed score, sent as `matchStats` to `ai_match_finish_verified`.
- The client reports "I left" only on its own leave button or when **its own** link dropped within the last 30 s (`ownTrouble`, `OWN_TROUBLE_MS`). Receiving `taken` from the opponent is not enough.

## Client flow

- `room.ts`: when both are ready, the device first in Presence calls `volleyball_open`. On `opponent hosts` it waits for the other side's start message. The start message carries the server's match number, seed and match id. The guest calls `volleyball_join`.
- `record.ts`: on end (also on leave) `api.submit` → `volleyball-finish`. On `waiting` it asks `volleyball_settle` a few more times. Unsent parts stay on the device (`siavolley:pending2:<uid>`) and `settlePending` resends them from the lobby.
- AI match (`aiRecord.ts`): `volleyball_ai_start` opens the `ai_matches` row and returns the seed. `showMatch` holds the countdown at "1" (`match.hold`) until the seed arrives, then `match.reseed`. No seed within 8 s (`SEED_WAIT_MS`) → unrecorded match (`abandon`). A pending result is kept with its part (`siavolley:ai-pending:<uid>`).
- Missions (`src/ui/missions.ts`): lobby card, result card (re-reads `mission_today` after recording and compares with `diffMissions`), in-match "points" notice.
- First-timers (`src/ui/coach.ts`): one "how to play" dialog before the first AI match (`siavolley:coached`, button `[data-go]`), a tip under the miss text for the first 3 AI matches (`siavolley:aiPlays`), a tip on a lost AI result.

## Reference measurements (rules 4, 2026-12-13)

Use these as the baseline after an AI or physics change.

| Measure | Value |
|---|---|
| `npm run novice -- 200` human-bot win rate: novice · clumsy · decent | 20.0% · 2.5% · 87.5% |
| Match length: decent · novice | 111 s · 78 s |
| AI vs AI, one point | 22.3 s (ceiling hits 1.7 per point) |
| `npm run duel -- 100` | 99% · 87% · 22% · 35% |
