# 시아벽바둑 — AI and client notes

Overflow from `CLAUDE.md`. Read before changing `supabase/functions/_shared/wall/rules.ts` or `ai.ts`, the move / animation flow in `src/ui/app.ts`, or polling.

## Board and turn model (`rules.ts`)

- Cells `c = y*7+x`. 84 inner edges: 0..41 vertical (`y*6+x`, between `(x,y)` and `(x+1,y)`), 42..83 horizontal (`42+y*7+x`). `walls[e]` = 0 / 1 (seat 0) / 2 (seat 1). `pieces[seat] = [c, c]`.
- Placement order: first → second → second → first (`placeTurn`). First seat = `state.first` (option: random by seed / host / guest).
- A turn is one `Move` `{k:'move', p, to, w, b?}`: optional break `b` (once per player when `opts.breaker`, a wall touching one of my pieces), move 1–2 steps (`reach` leaves out the start cell — no staying in place), then a required wall on a free side of the destination.
- `{k:'timeout'}`: the server plays a seeded-random legal move + wall. `MAX_TIMEOUTS` (3) in a row loses.
- End: no region holds pieces of both players. Score = cells of regions holding only my pieces. Equal = draw. A player who cannot move is skipped.

## Time constants

| Constant | Value | Meaning |
| --- | --- | --- |
| `TURN_MS` | 20 s | One turn |
| `GRACE_MS` | 1.5 s | After deadline + this, anyone calling `state` / `timeout` makes the late player time out |
| `ROOM_STALE_MS` | 40 s | Host not polling → room leaves the lobby list |
| `INVITE_STALE_MS` | 10 min | An invite-link `join` is still accepted (the host's tab is often hidden while sharing) |
| `REMATCH_MS` | 60 s | A 1:1 rematch vote later than this after the end is refused ('rematch expired') |
| `RECORD_RETRY_MS` | 5 s | A finished game with `recorded = false` is recorded again after this |
| `PER_DAY` | 30 | AI games recorded per day (KST) |
| `SHORT_MS` | 20 s | A game that ended sooner than this after its start is not recorded (record, 해피코인, rating). The rule is SQL (`wall_record`); this copy only picks the text of the leave dialog. `npm run pgcheck` compares the two |
| `QUICK_POLL_MS` | 2 s | The quick-match search screen calls `quick` this often |
| `QUICK_STALE_MS` | 8 s | A search row whose owner has not called for this long is dead: nobody is paired with it. A row is marked dead at once (`touched_at` = now − `QUICK_STALE_MS` − 1) when its owner missed a confirmation and when its owner's tab was hidden (`quick { rest: true }`). A dead row comes back to life on its owner's next call |
| `QUICK_KEEP_MS` | 60 s | Coming back to my dead row within this of its `touched_at` keeps my waited time (`quick_at`); later the search counts from that moment (`quick_at` is rewritten) — an abandoned row must not return with a day of 'waited time'. After a rest the row's `touched_at` is already `QUICK_STALE_MS` old, so a rest keeps the time for about 52 s. The same limit applies to the `quick_at` I take over from a row I entered (`keptSince`): only while that row's confirmation `deadline` is at most this old |
| `QUICK_TOUCH_MS` | 3 s | A search row's `touched_at` is rewritten at most this often |
| `QUICK_CONFIRM_MS` | 6 s | After someone enters my search row I must call `quick` within this for the game to start; otherwise they are put out |
| `QUICK_CANDS` | 100 | Candidate rows one `quick` call looks at (other people's live rows that started no later than mine, oldest first) |
| `PAIR_WINDOW` · `PAIR_WIDEN_MS` (`_shared/rating.ts`) | 150 → 400 after 30 s → anyone after 50 s | Rating gap a quick-match pairing accepts; the longer wait of the two counts |
| `RATED_PAIR_DAY` (`_shared/rating.ts`, SQL `_rating_const`) | 10 | Quick games of the same two people that count for rating per KST day |

## AI (`ai.ts`, `WALL_AI` = 2)

`decideMove(state, seat, level, rng)` scores every candidate move and picks one.

- Score: Voronoi `evaluate` (who is nearer to each cell, walking around walls; the real score once the game is over).
- Opening (fewer than 8 walls): + 0.15 × (my − opponent's cells within two steps, `room`).
- − 0.8 for moving a piece back to the cell it just left (`prevCells`, from the log).
- Hard re-scores its best 16 (`look`) with the opponent's best reply, and also considers wall breaks.
- A winning closing move is taken with `finishPct`. Normal / hard drop moves that close the game with a loss (`avoidLoss`).
- Pick (`soft`): candidates within `margin` of the best, weight `((margin − gap) / margin) ^ sharp`.
- Easy sometimes plays a 'careless' move: any move within `carelessMargin` of the best.
- All levels sometimes answer near the opponent's last move (`reactPct`, within `reactMargin`).
- Placement: `placeScore` + random shake (easy 3 · normal 0.8 · hard 0.3).

`STYLE`:

| | easy | normal | hard |
| --- | --- | --- | --- |
| `margin` | 10 | 1.5 | 0.6 |
| `sharp` | 1 | 3 | 3 |
| `reactPct` / `reactMargin` | 30 % / 8 | 14 % / 2 | 6 % / 1 |
| `finishPct` | 70 % | 100 % | 100 % |
| `avoidLoss` | no | yes | yes |
| `look` | 0 | 0 | 16 |
| `carelessPct` / `carelessMargin` | 65 % / 30 | 0 | 0 |
| `thinkBase` (ms) | 650 | 800 | 950 |
| `learn` | 0.1 | 0.5 | 1 |

Mistake memory:

- A pick more than `SLIP` (1.5) below the best is returned as `slip`: `'n'` (noise / careless) or `'r'` (reactive).
- `runAi` in `server.ts` stores it as `x` on that log entry, with `t` = think ms (`Played.t` / `Played.x` in `rules.ts`).
- `slipsOf` counts them. Margin and careless % are divided by `1 + learn × noise slips`; react % by `1 + 4 × learn × react slips`.

Think time (clamped to `THINK_MIN`–`THINK_MAX`, 500–2000 ms):

| Case | ms |
| --- | --- |
| Placement | 500–900 |
| Winning close | 500–750 |
| Only one move | 500–700 |
| Otherwise | `thinkBase` + 70 per extra candidate within 1 point of the best (≤ 700) − 150 in the opening + 0–300 |

The client waits it in `send` (first AI answer) and between steps in `apply`. The server adds the summed think ms to my next `deadline` (move · overdue settle · AI-first new game).

Measured balance (80 games each, seeds 1000+, breaker on every other game, seats alternating): normal beats easy 79 %, hard beats normal 79 %.

Novice measurement (2026-12-10; a bot that looks at ~6 random moves and takes the best-looking one, 30 % any move; 200 games, seeds 5000+): 48 % wins vs easy, 5 % vs normal. A game is ~18–20 of my moves, ~2 min. This is why the AI sheet starts on 쉬움.

Tests: `tests/rules.test.ts` 'AI' (determinism + think range, finishing / avoiding a losing close, mistake memory, hard speed), `tests/server.test.ts` (log `t` on AI moves only).

## Client flow (`src/ui/app.ts`)

Move and animation:

- My move shows at once: `send(..., local)` puts `play(state, me, move)` on screen before the server answers (`ahead`).
- When a reply holds several moves (my move + AI answer, opponent move + timeouts), `apply` rebuilds the in-between states from `state.log` with `play` (`stepsBetween`) and shows them one by one, input locked.
- In AI games the AI answer waits the think time `t` from its log entry (700 ms for entries without `t`), minus the time the server took.
- While a move is being sent or steps are animating the board is locked (`myTurn()` = `!sending && !animating && myTurnRaw()`, hint '잠깐만요…'); a rejected move snaps back to the server state.
- A turn banner ('내 차례!' / 'AI 차례' / '상대 차례') pops whenever the turn changes.
- A piece that cannot move anywhere cannot be picked (toast). No territory shading during placement.

Polling and Realtime:

| Where | Interval |
| --- | --- |
| Home room list (`lobby`) | 8 s (`HOME_POLL_MS`); skipped while the tab is hidden or a sheet (`.sheet-wrap`) is open; at once when the tab becomes visible |
| Waiting room | 4.5 s while the Realtime channel is connected (`ROOM_POLL_LIVE_MS`); 1.5 s before it connects and while it is down |
| Game (`state`) | 2 s in 1:1, 2.5 s vs AI; at once when the tab becomes visible |
| Quick-match search (`quick`) | 2 s (`QUICK_POLL_MS`), at once when a ping arrives on the row's channel. When the tab is hidden the search **rests**: one `quick { rest: true }` makes my row dead on the server and nothing is polled; when it is visible again it polls at once and goes on in the same row. Stops by itself 180 s after the search began (`QUICK_GIVE_UP_MS`; a short rest counts, a long one restarts the count) |
| Result popup of a quick game without `rated` yet | the game poll goes on for up to 20 s (`RATE_WAIT_MS`) so the rating line appears when the other device ended the game |
| Timer ring `tick` | 250 ms |

- 1:1: after every action the mover sends a Realtime broadcast `ping` on `wall-game:<id>` (`api.listen` / `api.ping`, broadcast only, no DB). The other device reads `state` at once — also on my own turn, so an opponent leaving mid-turn ends the game at once. Polling is the fallback.
- `api.listen(id, onPing, onReady, onDown)`: `onReady` fires on every (re)connect, `onDown` when the channel drops. The waiting room keeps `live` from these two and slows its poll only while `live` — a `listen` change must keep calling `onDown`, or a dropped channel leaves the room on the slow interval. Home writes `#stats` / `#rooms` only when the HTML changed.
- `leaveTo` waits ≤ 0.4 s for the ping before leaving the channel, so the opponent sees the game end at once.
- A ping that arrives while busy is read right after (`again`).

Wall choice input (`board.ts`):

- Choices are golden wall art (`.wall-choice.art`: `wall-h-c` / `wall-v-c`), swapped for my wall art while aimed; thick yellow bars when the art is missing.
- Hit zones `polygon.wall-hit[data-wall]` cover the destination cell's quarter on that side plus about half a cell beyond the edge. Only a small square at the piece's centre is left for re-picking the piece.
- `pointerdown` / `pointermove` on `#board` mark the choice under the finger (`.aim`). Releasing on the same zone is the normal `click`; sliding to another zone and releasing commits through `commitWall`. The board has `touch-action: none`.

Effects (presentation only):

- Territory: `paint` compares `territory().owner` with the last painted one and passes newly owned cells as `Marks.claimed`. Cells pop in order from the new wall, '+N칸!' floats in the owner's colour, sfx `coin` (mine) / `fold`. When the game ends with a claim, the result card waits 1.3 s (`resultPending`).
- Opponent's move glows ~1 s (`.fx-glow`, `.stone.spot`).
- My last 5 s: `.board-wrap.hurry` (pink frame pulse) + sfx `tick` once a second.
- Board shake `thud(el, hard)`: light when a wall lands, harder when a wall breaks.
- Screens rise in slightly when they change (`screen-in`). A win shows rotating rays behind the result card and one more confetti burst.
- Toasts on the game screen sit on the hint row under the board (`.toast.low`); the hint is hidden meanwhile. `toast` is exported only so a dev script can show one.

Layout:

- `#app` is a size container. Board width = `min(100%, (100cqh − 250px) × 730 / 742)`. Screens taller than 780 px get bigger bars / hint / buttons (`@container`).
- Home: the room list shrinks to its content and the 3-step guide (`guideSvg`) sits under it. On short screens the subtitle is hidden. With the mission card the home scrolls at 360 × 640; the three main buttons (AI 대전 · 방 만들기 · ⚡ 빠른 대전, the last one full width with my rating inside it, `#qrate`) stay above the fold — do not add a row above them.
- Result popup: `.result-wrap` (dim layer) > `.result-scroll` > `.result`. The card is centred when it fits and starts at the top and scrolls when it does not (a quick-match result has one more button row; at 360 × 640 it is taller than the screen). Confetti and rays stay direct children of `.result-wrap`.

Quick match (`showQuick`):

- `#quick` on the home → (first-time players: `coachSheet` first) → `.screen.quick` (me VS ?, seconds waited, `#out` 그만 찾기). Each `quick` answer is either `quick: { matched, id }` (still searching; `id` = the row whose Realtime channel to listen on) or `game` (started → `enter`). The host pings the row's channel when the game starts so the guest reads at once.
- 그만 찾기 waits for the request in flight, then sends `quick { stop: true }` (the server closes my search row, or takes me out of the row I entered — it finds them itself). If the answer carries a game, it started in that moment: one that started less than `SHORT_MS / 2` ago is left at once (it ends unrecorded), an older one — a game I was already playing — is entered instead of resigned.
- Hidden tab / `pagehide` (`rest`): `quick { rest: true }`, sent without waiting, and again when a `quick` answer arrives while resting (the request in flight may have created or revived a row after the rest). The server makes my row dead (nobody can enter it) and takes me out of a row I had entered (leaving a dead row of mine with that row's `quick_at`); a game that had already started is left alone — coming back enters it. While resting the seconds counter stands still.
- Visible again (`onVis`, also on `pageshow` for a page restored from the back/forward cache): polls at once; `once` first waits for the rest requests still on their way (`rests`, at most `REST_WAIT_MS` 1.5 s each) so a rest that arrives late cannot undo the resumed search. The counter goes on from when the search began, the rest included — the server counts the same way (`quick_at` is kept). After a rest longer than `QUICK_KEEP_MS − QUICK_STALE_MS` (52 s) the counter and the note restart, because the server restarts `quick_at` then.
- An answer that arrives after the screen was closed is not shown; errors `game closed` · `need login` · `bad action` (an Edge Function that does not know `quick` yet) go back home with a toast.
- In the game a quick game shows the tag `⚡ 빠른 대전` on the opponent bar and the leave dialog adds '실력 점수도 내려가요'. In the first `SHORT_MS` of any recorded game (1:1, quick, AI normal · hard) the leave dialog says the game ends unrecorded instead (`#leaveWhat`; `View.started` + `api.now()`). The text is re-evaluated every 250 ms while the dialog is open, and from `LEAVE_MARGIN_MS` (3 s) before the boundary it already shows the loss text — the server judges by when the leave arrives, so the dialog must never promise more than the player gets. The result popup shows the rating line (`#resRate`, from `g.rated.by[g.seat]`, or the reason it was skipped), `⚡ 다른 상대 찾기` (`#requeue` → `leaveTo(showQuick)`) as the main button and 재대결 as `재대결 (점수 없이)`.

First-game helper:

- The AI sheet starts on 쉬움 the first time, then remembers the last level (`siawall:level`). Beating 쉬움 switches the remembered level to 보통 and the result line suggests 보통 (records and 해피코인 start there).
- Before the first AI game (`siawall:coached` unset) `coachSheet` shows the 3-step guide + three rule lines.
- A territory loss shows a tip line in the result (`why`).

Missions on screen:

- Home card `#homeMissions`; result card `#resMis` (`record.missions[me]`, else `mission_today` again — in 1:1 the other device may have done the recording); in-play toast for walls / breaks (`liveStats`).
- `?local=1`: `memoryStore(…, mission)` hook → `addRun`, saved in localStorage `siawall:local-missions`.

Sound: `shared` sound module via `loadSound()` (`src/net/world.ts`); `playBgm('wall', 'main')` on start; sfx names used: `click` `toggle` `step` `slap` `chip` `turn` `coin` `fold` `tick`.
