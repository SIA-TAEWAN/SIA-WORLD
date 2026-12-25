# 시아요괴행 — engine and server notes

Overflow of `CLAUDE.md`. Read before changing the sim, the camera / boss room, the renderer, or SQL / RPC shapes. Game spec and number tables: `PRD.md`.

## Sim (`supabase/functions/_shared/yokai/`)

- `createRun(map | MapDef, char, seed, { god?, lv?, cp? })`, `step(run, bits, events?)` → `YokaiEvent[]`, `quit(run)`, `cloneState`, `codexOf(s)`, `maxScore(map)`, `mapDef(id)`.
- `run.s.result`: null | `'clear'` | `'fail'`; `why`: `'clear'` | `'gameover'` | `'quit'`. Death causes: `hit` · `pit` · `spike` · `water` · `lava` · `time`.
- Drawing helpers: `bodyBox`, `meleeBox`, `foeBox`, `bossBox`, `shotSpec`, `hazardPhase`; constants `MODE` · `ADIR` · `FST` · `BST`.
- Input bits per tick: `IN_LEFT` 1 · `IN_RIGHT` 2 · `IN_UP` 4 · `IN_DOWN` 8 · `IN_JUMP` 16 · `IN_ATTACK` 32 (held = auto fire).
- Log: segment = `LOG_ABC[bits]` + run length in base 36, joined by `,` (`'C3,S9'` = → 3 ticks, → + jump 9 ticks). Caps `LOG_CAP`: 80 000 segments · 600 000 chars · 40 min of ticks. `play.ts` calls `quit` near the cap. Nothing may be logged after the run ended (`after end`).
- `verifyRun({ map, char, seed }, { log, rules })` → `{ result, why, score, ticks, ms, deaths, kills, treasure, timeBonus, noDeathBonus, codex }`. `VerifyError`: `old rules` · `no level` · `bad log` · `too long` · `after end`.
- Map layout rule used by every map: `sections` of 40-column screens joined left to right, 22 rows (map 5 is 44 rows: vertical waterfall climb); start → two-floor stretch (upper floor row 10 via ladders, lower floor row 18) → mid checkpoint `K` → second two-floor stretch → `K` → boss room `R` (40 columns = `ROOM_W` 1280 px, two `=` ledges 3 tiles up, boss `B`, door `D`). `legend` = moving / sinking platforms (digits), `loot` = container contents in reading order, `zones` = wind, `dark` (map 6).
- Hazards arm when they enter the view; each period starts with `warn` ticks of telegraph. Bosses: every pattern has `warn`; under 50 % hp, warn and rest become ×3/4. Map 12 is a rush: earlier bosses come at `RUSH_HP_PCT` 50 % hp and beaten ones stay beaten after a respawn.
- Respawn at the last `K`: timer refilled, weapon back to 1, shield / baby form dropped, un-killed enemies past that `K` return, boss room resets.
- Terrain (pit · `^` · `~` · `L`) kills through the shield and through `god`. That is why a god bot clear proves every pit / platform / ladder is passable with the real jump.

## Camera and boss room (`camera.ts`, `CAMERA` in `config.ts`)

- x: player kept 320–400 px from the left of the 896 px window.
- y: follows only while standing or on a ladder (eases 6 px/tick so the feet sit 110–360 px from the top); in the air only past 40 / 452 px. So both floors of a 22-row map stay on screen and jumps do not move the camera (owner 2026-12-08: "2층에 올라가면 1층이 안 보여").
- Boss room is wider than the window. When locked, the camera aims at the middle of player and boss, clamped to the room, 8 px/tick, and the player always stays 128 px (`lockEdge`) inside the window.
- While locked, player shots and enemy bullets despawn by the room bounds, not the window (`viewL` / `viewR` in `sim.ts`); boss rain starts at `room.floor − 568` (independent of the camera).
- Boss `leap`: `BossState.lx` = landing x. `scene.ts` shows the spot (follows the player during the warning, fixed during the jump). Off-screen boss = edge arrow (`drawBossEdge`, red `!` during a telegraph).

## Why the numbers are what they are (owner decisions)

| Rules | Date | What and why | Migration |
|---|---|---|---|
| 2 | 2026-12-08 | View 1280×720 → 896×504, a real camera zoom. Owner: "캐릭터가 너무 작음 — 마계촌 화면과 비슷한 사이즈로". Hero drawn 60 px (`HERO_H`) on the unchanged 20×40 body ≈ 12 % of screen height | `20261208072558_yokai_view_zoom.sql` |
| 3 | 2026-12-08 | Slower fire and slower, longer-range shots; rat / cat / dog hits 1 → 2; boss hp cut to match; maps ≈ 30 % shorter (limits 190–240 s); the camera y rule above; leap landing mark | `20261208122303_yokai_rules3.sql` |
| 4 | 2026-12-08 | Owner: "총알속도를 조금 올려줘" (= shorter fire interval) · "근거리 공격 범위를 앞쪽으로 넓히고 이펙트도 키워줘". `cd` 30–54 ticks, melee boxes ≈ 1.4× further forward, boss hp × ≈ 1.3 | `20261208130758_yokai_rules4.sql` |
| 5 | 2026-12-10 | Map 1 only made gentler after the first-3-minutes review (`scripts/novice.ts`): two jiangshi removed, first imp moved to open ground, pits 3 → 1 tile, spikes 2 → 1, 큰 도깨비 hp 20 → 12 · rest 70 → 90 · no summon. Novice bot, 24 players × up to 4 runs: first-run clears 1 → 4, within 4 runs 3 → 13 | `20261210112134_yokai_rules5.sql` |

- Air control is 30 % of run speed on purpose: fully fixed jumps were too harsh on a phone.
- Death is in place, no knockback, so nobody is pushed into a pit.
- Ghost of the map's 1st place is **not built**; input logs are stored (`yokai_runs.log`), so it can be added later.

## Client

- `main.ts`: `requireLogin` → presence `yokai-lobby` (full → message); `loadSound`, `getApi` and `state()` are started before the presence wait and awaited after it (the early `state()` is skipped when `api.pendingCount() > 0`, see `CLAUDE.md`) → `startApp`. Season fx only on menu screens (`body.in-game` off). `mountLandscape` at boot; `exitLandscape` when a link to the lobby is clicked.
- `play.ts`: 60 Hz accumulator, max 8 ticks a frame, one `LogWriter` entry per tick. Touch device held upright or tab hidden → pause popup. `pagehide` (in `app.ts`) → give-up report (or the finish if the run had ended).
- First-play guide: map 1, once per device (`siayokai:guide`), `GUIDE` in `play.ts`. The death banner names the cause.
- Character select preview = the real sim on a tiny flat map (`PREVIEW_MAP` in `app.ts`) with `god`, level tabs 1–3.
- `scene.ts`: static tiles cached per 40-column screen in offscreen canvases (rebuilt when terrain art arrives late); everything else drawn each frame. Map 6 = light circle around the player. Hit flash = redraw with `lighter`.
- localStorage: `siayokai:local` (local-mode progress) · `siayokai:pending:<uid>` · `siayokai:controls` (button size S/M/L, left-handed swap, vibration) · `siayokai:hero` · `siayokai:story` · `siayokai:guide`.
- Sounds: names `yokai*` in `shared/sound.js`. BGM `playBgm('yokai', 'main' | 'boss' | 'win' | 'lose')` (`shared/audio/bgm/yokai/main.mp3` · `boss.mp3`, common win / lose).
- 하루 미션: `api.missions()` = `mission_today('yokai')`; title pill `#tMis`; in-play toast from `createMissionWatch` fed with `liveStats` (kills · treasure · bosses from `s.beat` bits · seconds); result popup shows the card when this run cleared a mission. Local mode counts on the device.
- 연습 (2026-12-25, `ui/drill.ts` + the `// ---------- 연습` section of `ui/app.ts`): the character-select screen of a map the server lists in `cleared` gets `#drillBtn` (`canDrill`; a map that is merely open — next map, admin, `all=1` — does not). `drillSpots(map)` = that map's checkpoints from `buildWorld(…).cps`: every map has 2, the middle one and one 240 px before the boss room (176 px on map 12). `beginDrill` → `createRun(map, char, device seed, { cp })` — the same `cp` option the dev flag uses, rules untouched — with the sim's normal 3 lives, weapon level 1 and the character selected on that screen (not saved as the hero). A death respawns at the chosen checkpoint like any run; game over or clear → `endDrill` popup ([🗺️ 지도로] · [한 번 더 ▶]).
  - Why nothing is recorded: the run lives in `drill`, not `playing`. It never calls `api.start`, so it has no `StartResult`; `reportOf` / `makeReport` need one, and `ended` / `giveUp` / `pagehide` read only `playing`. There is no `onStep` hook (no mission watch), no `applyResult`, no `refresh`. The run writes no localStorage key (`Play` gets `{ guide: false }`, so not `siayokai:guide` either); control / sound settings changed from its pause popup save as usual.
  - Label '연습 — 기록되지 않아요' (`DRILL_LABEL`): choice, pause and end popups, and `#drillTag` inside `#hProg` (small stroked text above the progress bar — inside the HUD strip, so it never covers the field; `.stagetag` is hidden on narrow screens, so the label does not rely on it). `#hStage` reads '연습 · N. 맵 이름'.
  - `.charinfo.drillon` (set in `renderSelect` when the button is shown) tightens the panel on screens up to 385 px high so the extra button is not clipped (checked at 640×360 and 667×375).
- `openControls(onClose)`: from the title it is a `dismiss` popup; from a pause popup (real run or practice) it is not, because closing it by a tap outside skipped `onClose` and left the run paused with nothing on screen (fixed 2026-12-25).
- `bot.ts`: beam search over macro moves (always attacking); progress = flood-fill distance to the boss room → boss damage → key → door. `tests/fixtures/bot.json` = one god clear per map (rat) + rat clears without god for maps 1–3.

## Server shapes

- `_yokai_const()` (jsonb): `rules`, `maps` 12, `tickHz` 60, `realRatio` 0.9 + `slackSec` 2 (`too fast` when real seconds < ticks ÷ 60 × 0.9 − 2), `maxHours` 6 (`too late`), `coinTicks` 900 (15 s), `catNeed` 3, `maxScore[12]`.
- Tables (RLS on, no client access): `yokai_profiles` (`cleared int[]`, `codex jsonb {kind: [id…]}`, `total` + `total_at`, `character`, `plays`), `yokai_runs` (map, character, seed, started / finished, result, ticks, deaths, score, log ≤ 600 000 chars), `yokai_best` (user, map → best ticks + its character / deaths / at, best score + at; clears only).
- `yokai_state()` → `{ maps, rules, cleared, unlocked, best: {"<map>": {ticks, deaths, character, at, score, scoreAt}}, total, codex, character, plays, siaCoins, isAdmin, totalRank, catHave, catNeed }`.
- `yokai_start(p_map, p_character default 'rat', p_rules default null)` → `{ run, seed, map, character, rules }`. Rejects: `game closed` · `need login` · `old rules` · `bad map` · `bad character` · `locked character` · `locked map`. Admins have every map and zodiac open, but must buy the cat. Every start is a new run; it also pays owed coins and deletes the caller's unfinished runs older than 2 days.
- `yokai_finish_verified(p_user, p_run, p_result, p_ticks, p_deaths, p_score, p_codex, p_log, p_stats)` → `{ verified, result, map, ticks, deaths, score (clamped), newBestTime, newBestScore, bestTicks, bestScore, unlocked (new zodiac id | null), cleared, newClear, total, coin, siaCoins, mapRank, totalRank, missions }`. Rejects: `no run` · `already finished` · `too late` · `too fast` · `bad result`. Codex is merged on clear **and** fail.
- `yokai-finish` maps rejections to 4xx (`already finished` 409, `old rules` 409, `no run` 404, others 400, not logged in 401) and returns the SQL result plus `{ why, kills, treasure, timeBonus, noDeathBonus, rawScore }`. Auth outage → 503, other failures → 500 (client keeps and resends).
- 해피코인: run ≥ 900 ticks → `_grant_sia_coin(user, 'yokai', 'run:<id>')` (shared time / daily limits apply). Coins those limits blocked are paid one at a time by `_yokai_pay_owed` on the next start / finish, for runs of the last 3 days. Shorter runs only `_mark_play`.
- Missions: `missionStats` (runs = clear or ≥ 600 ticks, bosses = `codex.boss` length, score only on a clear) → `p_stats` → `_mission_add('yokai')` on every verified finish (clear · fail · give-up).
- Rankings: `yokai_map_ranking(p_map, p_limit default 100)` → `{ map, rows: [{place, userId, nickname, ticks, deaths, character, achievedAt}], mine, total }`; `yokai_total_ranking(p_limit default 100)` → `{ rows: [{place, userId, nickname, score, maps, achievedAt}], mine, total }`. `yokai_score_ranking` is the board used by the lobby ranking dialog and `_ach_firsts`.
- Cat: `_cat_progress_yokai` = cleared maps / 3; `buy_character('yokai', 'cat')`; `yokai` is in `_character_games` (= `CHARACTER_GAMES` in `shared/characters.js`).
