# 해피에이스 3D (games/ace3d)

This file holds what is specific to this game. The repository-wide rules are in the root `CLAUDE.md`.

90s console style arcade dogfight in Three.js: a 6-mission campaign (시나리오 — a mission opens when the one before it is cleared; `MISSIONS` in `game.js`: 첫 출격 · 도시 상공 · 함대 사냥 · 이중 요격 · 폭풍의 함대 · 검은 바람), 3 difficulties, one player, landscape only. Dev port 5321.

- **Not `games/ace`**: 시아에이스 (vertical shooter) is shown as 해피에이스 by `shared/brand.js`. This game is named 해피에이스 3D from the start (owner 2026-12-23), id and SQL prefix `ace3d`. Don't use real aircraft names or anything from Ace Combat.

## Commands (run in `games/ace3d`)

```bash
npm run dev        # http://localhost:5321/games/ace3d/?local=1
npm test           # vitest: score, ranks, same numbers as the SQL
npm run build
# from the repository root: the migration in a real Postgres (PGlite ≥ 0.4 installed in <pg folder>)
node --experimental-strip-types scripts/pg-ace3d.ts <pg folder>
```

`?local=1`: no login, best scores in `localStorage` `sia:ace3d:local`; `&all=1` opens every mission. `?local=1&test=1`: the loop is stopped and `window.__t` has `tick(dt)` · `draw()` · `start(mission)` · `held` · `once` · `G` · `P` (step the game by hand, e.g. from Playwright).

## Structure

- `src/main.ts` — login, presence, sound, landscape; builds the `ctx` for `startGame`.
- `src/game.js` — everything on screen (plain JS): sky · terrain · sea · clouds · planes (all built in code, no image or model files), particles, synth sound and music, flight, enemy AI (`stepFoe`), missiles, bullets, HUD (2D canvas), missions (`MISSIONS`: waves, radio lines), menu and result.
- `src/rules.ts` — the numbers the record uses: time limit, kill range, score, rank.
- `src/net/api.ts` — Supabase or the `?local=1` save; one unsent result is kept and sent again later. `src/net/world.ts` — shared modules at runtime.
- Player plane = `public/models/player.glb`, enemy fighter = `enemy.glb` (Meshy AI, CC BY 4.0 — keep the credit line in the briefing card; how to shrink and add a model: `ASSETS.md`), loaded by `useModel`; the code-built `jet()` shows until it arrives and stays if it fails. The ace 흑풍 is `player.glb` tinted dark (story: a stolen prototype of the same plane). Bombers and ships are still code-built.
- Graphics: 높음 = post-processing in `game.js` (`buildPost`: half-float target → `UnrealBloomPass` → `OutputPass` tone mapping → `GRADE` colour + vignette; MSAA ×4 on non-touch). 낮음 = plain render. `opt.gfx` unset = 높음 unless the GPU is software (`soft`) or the first slow-frame check turned it off for this visit; the menu button sets it explicitly. Light values above 2.2 bloom — keep ordinary surfaces below that.
- Controls: 간편 (heading / pitch, levels itself) and 정식 (roll / pitch / yaw); keyboard, touch, gamepad.
- Music: `shared/audio/bgm/ace3d/main.mp3` · `boss.mp3` when present (boss = the ace), else the synth track in `game.js` during battle.

## Server

`*_ace3d.sql` + `*_ace3d_campaign.sql` (latest `_ace3d_missions` · `_ace3d_json` · `ace3d_start`): `ace3d_runs` (one open run per player, unique index), `ace3d_best` (best per mission), `ace3d_state()` (`all` = admin, every mission open) · `ace3d_start(mission, diff)` ('locked mission' unless the mission before has a best; admins pass) · `ace3d_finish(run, won, time, kills, base, hp)`, view `ace3d_ranking` (sum of the best scores). No re-play: SQL checks ranges and server time, and computes the score itself. A win must take 40 s or more.

- Mission flow: menu card → briefing (`openBrief`: story, goal, the mission's sky) → `sortie`. Between waves the player is resupplied (+30 hull, flares refilled; `gap` = seconds before the next wave). Shot-down planes fall burning and ships sink (`wreck` / `stepWrecks`, screen only).
- **Changing a mission** (planes, points, time limit): change `rules.ts` `MISSION` and a new migration's `_ace3d_missions()` together (`tests/rules.test.ts` compares them).
- 해피코인: 1 for a run of 60 s or more with at least one kill (owner 2026-12-23). Not in `_reward_lock` plays, not in the weekend / community events, no daily missions — results come from the device.
