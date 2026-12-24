# 시아보글 — 둘이 하기 (rooms, sync, direct connection, diagnostic log)

Technical reference for `src/duo/`, `src/net/sync.ts`, `src/net/p2p.ts`, `src/net/channel.ts`, `src/net/diag.ts`. Short rules are in `CLAUDE.md`; the player-facing spec is `PRD.md`.

**Rule: do not change how duo messages travel without a test on two real phones.** A second unreliable DataChannel ("fast path", #204) worked in two local Chromium / WebKit tabs and dropped at once on iPhone host + Android guest. It was reverted (#209).

## Rooms (`duo/room.ts`)

- Rooms are Realtime channels only, no SQL table.
- List channel `bubble-rooms` (`DuoLobby`): everyone on the duo screens tracks `{ room, title, lock, busy }`.
- Room channel `bubble:<code>` (`DuoRoom`): Presence `RoomMeta` (name, char, ready, at, lock, pw hash, reg, start, away, busy, ok) + Broadcast messages.
- Seats = first two by `at`. A joiner sets `at` after the first presence sync.
- Leader = first seated `ok` member that is not `away` (a hidden tab never leads). It gatekeeps (`welcome` / `deny` 'full' | 'pw') and starts when both are ok + ready + have different characters.
- Password: only a `sha-256(bubble:code:pw)` prefix goes into presence. Casual, not secure.
- Runs always start at region 1. The `start` / `reg` fields remain; only the dev flag `&region=` uses them.
- Invite link `?room=<code>`.
- No sweeper: presence drops vanish by themselves.

### Presence rate limit

The server closes a channel with `Client presence rate limit exceeded` when one client tracks too often. This caused real-device drops at game start.

- `SupaChannel.track` goes through `TrackPacer` (`net/channel.ts` `TRACK`: 3 at once, then one per 10 s, latest only, identical JSON skipped).
- Frequently changing picks (`SOFT` = char, ready, start, away, busy; counter `v`) are also broadcast as `me`. Higher `v` wins over presence. Seats / `ok` / `at` / `pw` trust presence only.
- Never call `track` in a loop or per frame.

## Start handshake (`duo/ui.ts`)

1. Leader calls `bubble_start(char, region, 'duo')`.
2. Leader sends `go { r, seed, region, chars, ids, names, jump }` every 1 s.
3. Guest calls `bubble_join(r, char)` and answers `joined` (or `joinFail` + reason).
4. Leader opens the run. 12 s without an answer → `abort`.

Local mode: `api.partnerJoined` builds the 2-player run in the fake server.

## Sync (`net/sync.ts`): input streaming, not snapshots

The engine is deterministic, so both devices run it from the same seed.

- Host → guest `in { k, l, q, h? }`: the combined inputs it used per tick (1P | 2P << 4), RLE like the log, a state hash every `HASH_EVERY` 120 ticks.
- Guest → host `gi { q, l }`: its own inputs.
- Batching: every tick over the direct connection; every 4 ticks over Realtime (15 messages / s, limit 20).
- Gap or hash mismatch → guest sends `need` → host sends `full` (state JSON ≈ 5 KB).
- What the host used goes into its `LogWriter`, so `bubble-finish` replays exactly what both screens showed.

### Guest screen = predicted world (rollback)

- `GuestSession.update` runs received host inputs on the confirmed `run` at once (no buffer).
- Every local tick `repredict()` clones the confirmed state and steps it with the guest's not-yet-used inputs and the host's last input (≤ `PREDICT_MAX` 90 ticks). The result is `GuestSession.view`, and the scene renders `view`.
- The host's character is **not** drawn from the prediction (extrapolating it rubber-banded). `view.override` = `RemoteTrack.sample`, which plays the host's real positions from confirmed ticks, delayed.
- `REMOTE`: window 8 s, delay = 99th-percentile lateness + 2 ticks, clamped 2–16 ticks, rate ±15 %, snap beyond 30 ticks. When the host goes quiet for more than 1.5 × its usual gap and fewer than 6 ticks are left ahead, playback slows (down to 10 %) instead of freezing.
- Events fire once per (tick, JSON) key. What the other player did inside the prediction window is fired from the confirmed run unless the prediction fired the same event within `NEAR_TICKS`.
- A `full` resync adopts quietly (no pop bursts).
- Game flow (`regionClear`, `over`, `ending`) comes only from the confirmed run.

### Host side: guest input queue

- `GuestInputQueue`: one input per host tick, repeat last when empty, 0 after `STALE_MS` 500 ms silence, cap `QUEUE_MAX` 8 (fire / jump presses kept).
- Backlog drain: when the queue never went below `DRAIN_KEEP` 2 for `DRAIN_TICKS` 12 ticks (`DRAIN_TICKS_SLOW` 120 over Realtime), one input is skipped. Its press is merged into the next input.
- `holdFire`: a guest fire press that lands up to `FIRE_HOLD` 8 ticks before the cooldown ends is held until it can fire. The guest's `predictAll` uses the same rule so both screens agree.

## Direct connection (`net/p2p.ts`)

- `DuoRoom` opens a `P2PLink` (RTCDataChannel, negotiated id 0, ordered + reliable) as soon as both seats are `ok`.
- Signalling (`rtc`: `hi`, `offer`, `answer`, `ice`) rides the room channel. The smaller user id is the offerer; it restarts on every `hi`.
- STUN only (Google + Cloudflare), no TURN.
- No open within `OPEN_TIMEOUT_MS` 10 s, or a drop → messages fall back to the room channel. The offerer retries after `RETRY_MS` 4 s, up to `RETRY_MAX` 3 times.
- Fallback also applies while the connection is `disconnected` or more than `MAX_BUFFERED` 16 KB waits (`P2PLink.usable`, `DuoRoom.fast()`).
- Only `DIRECT` = `in`, `gi`, `need`, `full`, `hold` use the data channel. Start, result, chat and gatekeeping stay on the room channel.
- Switching paths mid-run can reorder `in` → `need` → `full` (handled).
- Waiting room shows `⚡ 친구와 바로 연결됨` / `친구와 바로 잇는 중…` / `🌐 서버를 거쳐 연결`.
- `?p2p=0` turns it off. Two tabs with `?local=1&lag=300` show the difference (the lag applies to the channel, not WebRTC).
- The partner sees your IP address (inherent to P2P; friends-only game).

## Disconnects (`main.ts` `watchDuo`, every 0.4 s)

| Who | Condition | Result |
| --- | --- | --- |
| Host | partner gone from presence and 4 s silent, `leave`, or 12 s silent | Run pauses; 혼자 계속 (`drop`: 2P input fixed to 0, log stays valid) or 끝내기 (final chunk) |
| Guest | host gone and 4 s silent, or 15 s silent | '방장과 연결이 끊겼어요' → waiting room |

- The run can't continue without the host's JWT. The unfinished run is cleaned by that host's next `bubble_start` after 2 days.
- Hidden tab: no pause in 2P. Phaser sleeps, so the 0.4 s timer calls `PlayScene.pump()` (≤ 1 s catch-up per call) on both roles.

## Result and chat

- Host sends the final chunk, then `rec { ok, players[{ user, score, gotCoin, best, rank }], duoRank }`. 'quit' by the host sends `end`.
- True ending (`s.ending === 'true'`) has its own card (`.true-end`).
- 다시 하기 = back to the waiting room with ready on. 나가기 = leave the room.
- Chat: `duo/emote.ts` `EMOTES` (10 entries; the index goes on the wire), send gap 1.2 s, receive gap 0.8 s. In game: 💬 button or keys 1–0.

## On-screen debug log (`ui/debug.ts`, `?debug=1` only)

Build id (`__BUILD__`), channel status, member count, direct-link state, drop decisions, uncaught errors, slow frames (`끊긴화면`), guest prediction window (`예측`), host backlog (`손님줄` / `줄임`), `1P늦춤=<delay>/<lag>틱`. It tells a slow phone from a late network.

## 진단 기록

Every device in a duo room records what happens on the connection and uploads it. The owner only has to play 둘이 하기 as usual. **When the owner says "기록 확인해줘"**, run the queries below (read-only) and analyse.

### Queries

```
npx supabase db query --remote=yusssvwpkbnqgdrgnvpc --read-only -o csv -f games/bubble/scripts/diag/sessions.sql
```

| File | Shows |
| --- | --- |
| `sessions.sql` | Sessions of the last 3 days: room, role, nickname, device, version, error counts, path switches, median rtt, max heartbeat, clock offset, reasons |
| `timeline.sql` | Host + guest events of one room merged by time (`p.room` empty = latest room recorded by two devices; `with_st` false hides the 2 s summaries) |
| `before-drop.sql` | Both devices 30 s before (+5 s after) the first `judge` / `lost`; `p.at_kst` 'HH24:MI:SS' picks another moment |

Device clocks differ: use `rtt` `off` / `clock_off` when ordering the two devices' events closer than ~1 s.

### Recorder (`net/diag.ts`, `duo/diag-setup.ts`)

- `DiagRecorder` (singleton `diag`) knows nothing about 시아보글; another game can reuse it with its own RPC name.
- Session = one device in one room: `DuoRoom.join` → `diag.begin(code)`, `DuoRoom.leave` → `diag.end('leave')`. Solo play records nothing.
- Event = `[ms since session t0, kind, data]`. Ring buffer 3000 events, one event's data ≤ 1000 chars (`DIAG_LIMITS`).
- Upload: every 20 s, at run end, on disconnect decisions, on leaving, and as a beacon on hidden / `pagehide`. Batch ≤ 48 KB. `end` sends at most `END_BATCHES` 6 batches, newest first.
- A failed normal upload is retried first next time. Beacons are not retried.
- Production uploads through RPC `bubble_diag_put` with `fetch(..., { keepalive: true })`. `?local=1` keeps batches in `window.__bubbleDiag.sent`.
- Off switches: `DIAG_ON` constant, `?diag=0` (this device), `app_settings` `bubble_diag` = `false` (the RPC answers `off`).
- Ping: `dp` → `dq` every 5 s over the data channel and every 10 s over the room channel, only while recording.

### SQL (`20261207020831_bubble_diag_logs.sql`)

- Table `bubble_diag_logs`: RLS on, no policies, no grants. App users can neither read nor write it.
- `bubble_diag_put(session, room, role, run, version, device, part, body)`: authenticated only, never raises. Returns `ok`, `off`, `login`, `bad`, `big` (> 64 KB), `limit` (per user 20 / minute, 3000 / day, 40 MB / day).
- pg_cron `sia-bubble-diag-cleanup` deletes rows older than 10 days at 04:30 KST.

### Event kinds

| Kind | Meaning |
| --- | --- |
| `begin` | room, role, `dev` label, `env` (UA, platform, screen, cores, memory, connection type, tz) |
| `role` | `join` → `leader` / `member` → `host` / `guest` + run id |
| `ch` | channel `c` (`R` room, `L` list), subscribe status `s`, error `e` |
| `sys` | server system message (e.g. presence rate limit) |
| `ps` · `pj` · `pl` | presence count / join / leave |
| `tr` · `trx` | presence track sent (bytes) / not ok |
| `rtc` | `k` = start, offer, answer, sig.<kind>, gather, gathered, ice, conn, dcOpen (ms), dcErr, fail (`why`), close, addIceErr |
| `p2p` | link state |
| `rtcPath` | selected candidate pair, rtt, bytes, buffered (at open and every 10 s) |
| `path` | `d` 1 = DIRECT messages on the data channel, 0 = room channel |
| `rtt` | ping round trip: `p` path d / c, `ms`, `off` = partner clock − mine |
| `hb` | Realtime heartbeat latency / status |
| `tx` · `rx` | non-frequent room messages (go, joined, welcome, rec, leave, drop, need, full, emo …) |
| `start` · `handshake` · `apiErr` · `chunkErr` | run start and errors |
| `judge` · `lost` · `drop` · `runEnd` | disconnect decision (who, here, quiet ms), why, outcome |
| `vis` · `pagehide` · `pageshow` · `freeze` · `resume` · `net` · `orient` | page and network state |
| `err` · `rej` | uncaught JS errors |
| `end` | session end |
| `st` (every 2 s) | Summary, below |

`st` fields:

- Room: `n` members, `up` channel, `p2p`, `fast`, `lead`, `ok`, `away`, `hid`.
- Game: `tick`, `ps` paused, `fs` / `fmax` slow frames in the last 8 s, `rd` round.
- Guest: `vn` view tick, `skip`, `back`, `desync`, `dly` RemoteTrack delay, `lag` actual lag, `stall`, `pmax`.
- Host: `q` guest backlog, `drain`.
- `pk` = peaks since the last `st` (`pred` ms, `ahead` ticks, `heard` ms silent, `q`, `gone`, `rtt.d` / `rtt.c`, `hb`).
- `m` = message counts `{ "<i|o>.<d|c>.<type>": [count, bytes] }` (i received, o sent, d data channel, c room channel). Also `rtc.lcand.<type>` / `rtc.rcand.<type>`, `rtc.candErr.<code>`, `sendx.<result>`.

### Checks

`tests/diag.test.ts` and `npm run diagcheck -- <pg folder>`.
