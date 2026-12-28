# 시아배구 (games/volleyball)

1-on-1 real-time volleyball, first to 3 points, against another player or an AI. Phaser 3 draws the court; the menus are DOM. Online play uses a Supabase Realtime room (Presence + Broadcast): the host (left seat) device runs a fixed 60 Hz simulation of ball and score, the guest predicts and corrects. The server replays every match before it records a result. Spec: `PRD.md`. Art and sound: `ASSETS.md`. Repository-wide rules are in the root `CLAUDE.md`.

## Folder map

| Path | What |
|---|---|
| `supabase/functions/_shared/volleyball/` | The only copy of the rules: `constants` · `rng` · `sim` · `ai` · `net` (packet quantising) · `verify` (replay) · `finish` (decide the result) · `missions` |
| `src/game/{constants,rng,sim,ai}.ts` | Re-exports of the shared files. `sync.ts` (snapshots, link state), `highlight.ts`, `emote.ts`, `unlock.ts` (cat lock) are client-only |
| `src/match/game.ts` · `online.ts` | `Match` (AI match, collects `aiPart()`) · `OnlineMatch` (host tick, guest prediction, `part()`) |
| `src/net/` | `api.ts` (Supabase or local API, `LOCAL_MODE`), `lobby.ts` · `capacity.ts` (lobby, max 30), `room.ts` · `start.ts` · `seats.ts`, `record.ts` (`MatchRecorder`), `aiRecord.ts`, `h2h.ts` |
| `src/scenes/` | `CourtScene.ts` (drawing, effects), `art.ts` (`ART_FILES`, side sheets), `backdrop.ts` |
| `src/ui/` | `menus.ts`, `matchView.ts`, `result.ts`, `missions.ts`, `coach.ts`, `emote.ts`, `music.ts`, `sfx.ts` |
| `tests/` · `tools/` · `scripts/pg-check.ts` | vitest · AI measuring tools · PGlite check |
| `art/` · `public/art/` · `spritecook-assets.json` | Art sources, built files, asset ids (see `ASSETS.md`) |

## Commands (run inside `games/volleyball`)

```bash
npm run dev            # port 5291 (strict), served at /games/volleyball/
npm test               # vitest
npm run build          # tsc --noEmit + vite build
npm run duel -- 200    # AI win-rate table against 4 human-like bots, seats swapped
npm run novice -- 300  # first-match measure: novice · clumsy · decent bots vs the AI (win rate, points, match length)
npm run pgcheck -- <folder with @electric-sql/pglite ≥ 0.4> [migrations folder]
```

- `tests/play.ts` is a helper, not a test: it plays a full match between two fake devices (and one AI match) and feeds the parts to the replay. `verify.test.ts`, `verifyAi.test.ts` and `pgcheck` use it.
- `pgcheck` applies every migration, then open → join → finish (replay) → record, leave, void, takeover (forfeit floor, a `take` flag added to a finished match cannot void, a real takeover part still voids), permissions and the AI match path. 86 / 86 pass (2026-12-25); the rules version is compared with `VOLLEY_RULES`, not a literal.
- Compare with an older AI: `OLD=<copy of old ai.ts> PROXY=old npm run duel -- 200`, `OLD=<copy of old ai.ts> npm run novice -- 300`.

## Dev URL flags

`?local=1` works only on the dev server or localhost. No login, no Supabase, nothing recorded; tabs talk to each other, each tab is a different player.

| Flag (with `?local=1`) | Effect |
|---|---|
| `name=` | Player name (8 chars) |
| `room=` | Enter this room code (also the normal shared room link, without `local`) |
| `lobbymax=` | Lobby capacity, to test the full screen |
| `cat=` | Passed to `initUnlock` to test the cat lock |
| `bg=0..2` | Pick the backdrop |
| `lag=0..1000` | Receive messages this many ms late |
| `h2h=W,L,streak` | Fake head-to-head line (negative streak = losing streak) |

Debug handles: `window.__match` (current match), `window.__lastStats` (online sync stats after a match). In local mode a finished match adds to missions kept on the device (`siavolley:missions`).

## Server

- Edge Function `supabase/functions/volleyball-finish` (online parts and AI parts).
- Rules version: `verify.ts VOLLEY_RULES` = SQL `_volleyball_rules()` = **4**. Bump both in a new migration whenever physics or the AI's choices change so that the same part replays to a different result. Old parts are rejected with `old rules` and the client asks for a reload.
- Not a rules change: missions, effects, UI.

Latest definition of each SQL object:

| Object | Migration |
|---|---|
| Tables `volleyball_rankings` · `volleyball_matches` | `034_volleyball.sql` |
| `_volleyball_const` (`win_score` 3, `pair_per_day` 30) | `036_hardening.sql` |
| `ai_matches`, `_ai_match_const` (min 15 s, 30/day) | `056_ai_matches.sql` |
| `ai_match_start` (internal only since `20261205064959_ai_match_start_internal.sql`) | `072_cat_versus.sql` |
| `volleyball_h2h` | `090_volley_h2h.sql` |
| `volleyball_part_verified` (service_role), `volleyball_settle`, `_volleyball_settle_one`, `_volleyball_pvp_settle` | `186_volleyball_verify.sql` |
| `volleyball_record_verified` (service_role; `forfeit_at` never before `live_at` + `forfeit_min_sec`; a void adds 1 to `pvp_disputes` for each player who uploaded a part), `_volleyball_pvp_const` (`forfeit_sec` 180, `forfeit_min_sec` 1800) | `20261224234421_volleyball_forfeit_floor.sql` |
| `pvp_disputes` · `_pvp_dispute_add` (service-only; shared with siege · tank · war) | `20261224234417_pvp_disputes.sql` |
| `ai_matches.volley_seed`, `volleyball_ai_load` (service_role) | `188_volleyball_ai_verify.sql` |
| `volleyball_open` · `volleyball_join` · `volleyball_ai_start` (start with `_require_open('volleyball')`) | `189_require_open.sql` |
| `_volleyball_mission`, `ai_match_finish_verified(p_user, p_id, p_won, p_stats)` | `20261208070754_volleyball_missions.sql` |
| `_mission_const('volleyball')` row (shared function) | `20261223080556_hduel.sql` (latest `_mission_const` today; grep before editing) |
| View `volleyball_ranking` | `20261210133708_ranking_no_admin.sql` |
| `_volleyball_rules()` | `20261213011316_volleyball_low_court.sql` |
| `_volleyball_finish` (leave within 30 s of `live_at`: no coin, play count or mission) | `20261218035941_review_2026_12_18.sql` |

`volleyball_begin` · `volleyball_report` are closed. Nobody can call `ai_match_finish`.

Read `NOTES.md` before touching `finish.ts`, `verify.ts`, the part formats, `src/net/` recording, or after an AI/physics change (how a result is decided, part fields, client start/record flow, baseline measurements).

## Invariants and gotchas

- **Determinism**: device and Deno must compute the same values. Use `len()` (sqrt), not `Math.hypot`; add no trig to physics. Shared files follow Deno rules (relative imports with `.ts`). The AI uses only its seeded rng, so the server's `replayAi` plays the same moves; `personaOf(seed)` consumes no rng.
- **Flat court (rules 4)**: only vertical motion is flattened. Bounces off players and the net cap, and the speed cap (`ballSpeed`), are computed with vertical speed ÷ `BALL_VY_SCALE` (0.45) and the result's vertical part is multiplied back. `BALL_PACE` 0.88 scales all ball speeds, gravity by its square. The constants already include these factors.
- **Move checks follow the constants**: `verify.ts RISE_MAX` (70) and `net.ts cleanPlayer` (height limit 100, upward speed `-JUMP_SPEED`) must be revisited when jump height changes.
- **AI `leadKeep` 0.5**: with no lead the AI drops slanted balls; with full lead matches get too long. `MOVE_SPEED` 4.5 exists for the same reason (match length).
- **First-point mercy** (`mercyReact`, `mercyError`): only while the opponent has 0 and the AI leads. It must not change win rates much; check with `npm run novice`.
- **Serve offset** (`SERVE_OFFSET` 12): a serve exactly overhead bounces forever on an idle player. An idle player still loses 0:3 in about 9 s, which is why the serve tip exists.
- Bots that imitate people (`tests/helpers.ts chaser`, `tools/ai-duel.ts`, `tools/novice.ts`) have jump heights tuned to rules 4. Retune them with the court.
- Effects (shake, hit-stop, flash, confetti, winner hop, clouds, count-up numbers; 2026-12-24) are render-only in `CourtScene.ts`, `backdrop.ts`, `result.ts`, `style.css`. The hit-stop skips drawing a frame; the match keeps ticking. They respect `prefers-reduced-motion`.
- AI matches pause when the page is hidden (`matchView.ts` `onHidden`, 2026-12-28): a `.dim` dialog with `[data-resume]` un-pauses. Online matches never pause. The E2E path's `[data-go]` belongs to the coach dialog — keep the two attributes different.
- Loading / network (2026-12-25, `src/net/api.ts` · `lobby.ts`): `syncClock()` is memoized — callers share one running sync, a synced clock is reused for 5 min (`CLOCK_FRESH_MS`) and then refreshed in the background without waiting; do not add per-screen `volleyball_now` calls. `volleyball_now` · `volleyball_open` · `volleyball_join` wait at most 10 s (`RPC_TIMEOUT_MS`, `inTime`) and `open` / `join` return `null` on timeout — callers must treat `null` as a failed call. The lobby capacity check ends early: once my own presence (this join's `seen`) is in the list it waits `GRACE_MS` 300 instead of the full `SETTLE_MS` 900.
- Playwright: never put an endless transform animation on a clickable element. E2E start path is `#ai` → `#start` → `[data-go]` (`e2e/tests/games.ts`).
- `ART_FILES` (`src/scenes/art.ts`) must list only files that exist; a missing name costs a 404 every match.
- The lobby shows [AI 대전 ▶] as the big yellow button and suggests it on an empty room list, so a lone newcomer does not wait in an empty room.

## Ship together

- Physics or AI change: `_shared/volleyball/*` + `VOLLEY_RULES` + a migration redefining `_volleyball_rules()` + the Edge Function deploy + the client.
- Mission table change: `_shared/volleyball/missions.ts` + `_mission_const('volleyball')` in a new migration (`tests/missions.test.ts` and root `scripts/pg-missions.ts` compare them).
- Cat price or condition: `src/game/unlock.ts` (`CAT_PRICE` 80, `CAT_NEED` 30) with `shared/characters.js` and the SQL (`tests/unlock.test.ts` compares).
