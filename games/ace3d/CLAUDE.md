# 해피에이스 3D (games/ace3d)

This file holds what is specific to this game. The repository-wide rules are in the root `CLAUDE.md`. The game spec (Korean) is `PRD.md`; models and other art are in `ASSETS.md`.

90s console style arcade dogfight in Three.js: a 6-mission campaign (a mission opens when the one before it is cleared), 3 difficulties, one player, landscape only (lobby group 가로본능). Id and SQL prefix `ace3d`.

- **Not `games/ace`**: 시아에이스 (vertical shooter) is shown as 해피에이스 by `shared/brand.js`. This game is named 해피에이스 3D from the start (owner 2026-12-23).
- Don't use real aircraft names, markings, or anything from Ace Combat.
- Starts closed: `open: false` in `shared/games.js`, `game_open:ace3d` = false until an admin opens it.

## Folder map

| File | What |
|---|---|
| `src/main.ts` | Login, presence (full → message), sound, landscape guard; builds the `ctx` for `startGame`. |
| `src/game.js` | Everything on screen, plain JS in one `startGame(ctx)` closure: sky · terrain · sea · clouds, planes, particles, synth sound and music, flight, enemy AI (`stepFoe`), missiles, bullets, HUD (2D canvas `#hud`), `MISSIONS` (waves, radio lines), menu, briefing, result. |
| `src/rules.ts` | The numbers the record uses: `MISSION` (time limit, kill and score ranges), `MUL`, `scoreOf`, `rankOf`. |
| `src/net/api.ts` | `ServerApi` (Supabase RPC) or `LocalApi` (`?local=1`). One unsent result is kept in `sia:ace3d:pending:<uid>` and sent again at the next `state()` / `start()`. |
| `src/net/world.ts` | Shared modules loaded at runtime (auth, sound, ranking, landscape). |
| `public/models/*.glb` | `player.glb` · `enemy.glb` · `ace.glb` (see `ASSETS.md`). |
| `tests/rules.test.ts` | Score, rank, and "same numbers as the latest SQL". |

Device storage: `sia:ace3d:opt` (controls, difficulty, plane, special, `gfx`, `trained`), `sia:ace3d:local` (local-mode bests).

## Commands (run in `games/ace3d`)

```bash
npm run dev        # port 5321 → http://localhost:5321/games/ace3d/?local=1
npm test           # vitest: score, ranks, same numbers as the SQL
npm run build      # tsc --noEmit && vite build
# from the repository root: all migrations in a real Postgres (PGlite ≥ 0.4 installed in <pg folder>)
node --experimental-strip-types scripts/pg-ace3d.ts <pg folder>
```

## URL flags and test handle

Flags work only on the dev server or `localhost` / `127.0.0.1` (`LOCAL_MODE` in `api.ts`).

| Flag | Effect |
|---|---|
| `?local=1` | No login, no server; best scores in `localStorage`; no coins, no ranking. |
| `&all=1` | Every mission (and the 흑풍 plane) open. |
| `&test=1` | The render loop is not started and the season overlay is off. Step by hand through `window.__t`. |

`window.__t` (test mode only): `tick(dt)` · `draw()` · `start(mission)` · `menu()` · `train()` · `hit(foe, dmg)` · `held` · `once` · `G` · `P` · `WM` · `foes` · `mis` · `tgt` · `opt` · `cam` · `scene`, and `model[id] = true` once a `.glb` is fitted.

E2E (`e2e/tests/games.ts`): `button.mission >> nth=0` then `#goBtn`.

## Server

No Edge Function and no re-play: real-time float physics can't be replayed bit-identically (same exception as `games/dodge`, root `CLAUDE.md`). SQL checks ranges and server time, and computes the score itself. There is no rules-version constant.

Latest definition of each object:

| Object | Migration |
|---|---|
| `ace3d_runs` (one open run per player, unique index `ace3d_runs_open`) · `ace3d_best` · view `ace3d_ranking` · `_ace3d_score` · `ace3d_state()` | `20261223091817_ace3d.sql` |
| mission range check 0–5 on both tables · `_ace3d_missions()` · `_ace3d_json()` (`all` = admin) · `ace3d_start(mission, diff)` | `20261223112347_ace3d_campaign.sql` |
| `ace3d_finish(run, won, time, kills, base, hp)` | `20261223120230_ace3d_wingman.sql` |

Shared functions with an ace3d row: `_coin_min_sec` (ace3d = 60 s; latest `20261224234105_sec_coin_lock.sql`), `_reward_lock` (ace3d plays don't count; latest `20261223091817_ace3d.sql`) and `_ach_firsts` (latest `20261225025137_lock_notice_firsts_disputes.sql`) — later migrations may hold newer copies of those; find the latest before editing.

- `ace3d_start`: `'locked mission'` unless the mission before has a best (admins pass). It deletes the player's unfinished run, so the client waits for the pending `finish` (`saving` in `game.js`) before starting the next run.
- `ace3d_finish` errors: `no run` · `already finished` · `bad result` · `too early` · `too late`. `api.ts` `REJECT` treats these as final (no retry).
- 해피코인: 1 for a run of 60 s or more with at least one kill (owner 2026-12-23). None while the account's new-account reward lock (`_reward_lock`) is set: `_grant_sia_coin` holds the coin for the games in `_coin_unverified_games()` (`20261224234105_sec_coin_lock.sql`; the play is still marked). Not counted in `_reward_lock` plays, not in the weekend / community events, no daily missions — results come from the device.

## Invariants and gotchas

- **Changing a mission** (planes, points, time limit): change `rules.ts` `MISSION`, the waves in `game.js` `MISSIONS`, and a new migration's `_ace3d_missions()` together. `tests/rules.test.ts` compares `MISSION` and the score formula with the latest SQL.
- A win must take 25 s or more in SQL (lowered from 40 s when the wingman and specials were added). Faster kills → re-check this floor.
- Per-kill score must stay between 500 and the mission's `top` (SQL checks `kills × 500 ≤ base ≤ kills × top`). A new enemy type worth less than 500 breaks every result.
- Hull is always reported 0–100. Plane stats (`PLANES`) change only flight, damage taken and missile count, so loadout needs no SQL.
- Wingman kills and special-weapon kills count as the player's (`hit()` adds to `G.kills` / `G.score`).
- 훈련 비행 opens no server run (`G.run = null`), has no record and no damage.
- Models: the code-built `jet()` shows until the `.glb` arrives and stays if loading fails. Bombers and ships are code-built only. Keep the credit line `#credit` (CC BY 4.0, `ASSETS.md`).
- Graphics 높음 = `buildPost` (half-float target → `UnrealBloomPass` → `OutputPass` → `GRADE` colour + vignette; MSAA ×4 on non-touch). 낮음 = plain render. `opt.gfx` unset = 높음 unless the GPU is software (`soft`) or the slow-frame check turned it off for this visit (`autoLow`); the menu button sets it explicitly. Light values above 2.2 bloom — keep ordinary surfaces below that.
- Loading / drawing (keep it this way): while paused the 3D scene is drawn once, then again only on resize or when the tab comes back — never every frame, and the slow-frame check rests too. Every RPC is cut at 10 s (`RPC_TIMEOUT_MS` in `api.ts`) and then follows the network-failure path (kept on the device, sent again). `main.ts` fetches the sound module, the HUD font and the server module during the presence wait; `state()` is pre-fetched there only when `hasPending()` is false, because with an unsent result `state()` sends it first (a write) and must wait for the capacity check.
- Juice (kill pop-up and streak, camera shake, rank stamp, score count-up, confetti) is screen only and is skipped under `prefers-reduced-motion` (`calm`). It must not touch `G.score` / `G.kills`.
- Buttons move only on `:active`; no endless transform animation on a clickable element (Playwright waits for it to be stable).
- Music: `shared/audio/bgm/ace3d/main.mp3` · `boss.mp3` (boss = the ace wave) when `hasBgm()` finds them, else the synth track in `game.js` during battle.

## What ships together

- Mission change: `rules.ts` + `game.js` + new migration (+ `PRD.md` table).
- New model: `public/models/<name>.glb` + a `MODELS` line + `ASSETS.md`.
- Mission count or name change: also the lobby text in `shared/games.js` and the ranking note in `shared/ranking-dialog.js`.
