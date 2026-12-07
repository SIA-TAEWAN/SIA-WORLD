# 오픈빌리지 (games/openvillage)

This file holds what is specific to this game. The repository-wide rules (deploy, SQL conventions, shared/*.js, adding a game) are in the root `CLAUDE.md`. Spec: `PRD.md` (원본은 Claude 문서 '오픈 빌리지 PRD'). Art: `ASSETS.md` (코드로 그린 것 = 다시 그릴 목록).

**Planned next (waiting for the owner's go):** `NEXT.md` — 서리 주고받기(현장 잡기 · 복수 · 서리왕) → 이웃 교류(흔적 · 함께 짓는 랜드마크 · 수배판) → 매일 이벤트 · 이웃 순위, with the code plan per step. When the owner says "개발 진행해", build it in that order.

## Commands

Run inside `games/openvillage` (`npm run dev` (port 5312) · `npm test` · `npm run build`). `?local=1` runs without login: the same rules on this device (`localStorage openvillage:local`), with bot neighbours (`bot1` · `bot2` always online, `bot3` away 4 days = 폐가 to try 철거), 시아코인 1000, every 몬스터 game at 50 plays, and the player counted as joined 4 days ago (so 서리 works at once). Delete the key to start over.

## Structure

- **Rules live once in `supabase/functions/_shared/openvillage/`** (CLAUDE.md 'state computed on the server'): `data.ts` (every number and list — buildings by stage, decor · roads, monsters, constants), `rules.ts` (types + actions), `action.ts` (`runAction` = one action on a clone: `{ state, out, spend, coin, worldChanged }`), `state-json.ts` (`cleanWorld` / `cleanProfile` for stored JSON). The client imports them directly; tests in `tests/rules.test.ts`.
- **Two states.** `World` = the one shared land (`ov_world`, a single row: items · `seen` · `joined` · `mail` · `net`), `Profile` = mine (`ov_profiles.state`). An action changes only the caller's Profile and the World. What happens to other people (철거 환불 · 서리 · 알바생 · 잃은 발전도) goes into `World.mail[them]`; their next `settle` moves it into their Profile (money / resources / `keep` dev) and news.
- **Edge Function `openvillage-action`**: `ov_load(user)` (service role: profile + world + nicknames of owners + 시아코인 + plays of defense/survival/card/dungeon from `sia_coin_logs`) → `runAction` with server time and `crypto.randomUUID` ids → `ov_commit(user, version, state, worldVersion, world | null, spend, spendRef, coinRef)` (locks profile, then world; checks both versions → `'conflict'` → the function reloads and retries up to 6 times). `world` is sent only when it changed (`worldChanged`): an action whose only World change is my `seen` time saves the World at most once an hour (any action, not only `state`). Replies carry only my own `World.mail` and an empty `net`; an 알바 reply has `coinGot` (false = `_grant_sia_coin` refused, e.g. the 15 s limit). 시아코인: landmarks (`landmark:<seq>`) and paint (`paint:<seq>`) spend through `_spend_sia_coin`; each 알바 grants one through `_grant_sia_coin('openvillage', 'alba:<day>:<n>')`.
- **부계정 막기**: the function stores SHA-256 tags (12 hex, salted with the service-role key — never a public value) of the device id (`localStorage openvillage:device`) and the IP in `World.net[user]` (up to 4 device tags + only the latest IP tag — phone IPs change and carrier IPs are shared, so old IPs are not kept); `sameNet(owner)` blocks 서리 · 알바 · demolishing a 폐가 between accounts sharing a tag. Raw values are never stored, and `net` is blanked in every reply (only the server sees it). The device id and `x-forwarded-for` come from the client, so this only stops casual second accounts.
- **Time**: everything on server time (`api.now()` = device clock + offset from the last answer). KST day for daily limits, weather, weekday sale (`kstDay` / `kstWeekday` in `data.ts`).
- Client: `src/ui/map.ts` (canvas, pan / pinch / wheel, tap a cell), `src/ui/app.ts` (HUD, sheets, flows, 30 s polling), `src/ui/minigames.ts` (4 알바 games, score 0–100 — trusted from the device but bounded by the daily limit), `src/ui/art.ts` (village / defense / card art through `import.meta.glob`, everything else drawn in code).
- Ranking: view `ov_ranking` (dev desc, `dev_at` asc; players unseen for 3 days are left out — their dev is only recounted when they come back, `20261205062107_ov_ranking_active.sql`), tab `openvillage` in `shared/ranking-dialog.js`.

## Rules worth knowing before changing them

- Placement: an item covers `size × size` cells from its top-left; `fits` checks land bounds and overlaps (a 재건축 to a bigger type covers the new size while building). Decor / roads only within 2 cells (Chebyshev) of my own building.
- Upgrade completion (`finishJobs`) moves `acc` forward so the amount already accumulated keeps its old-level value (the new multiplier applies only after the upgrade ends).
- Dev (발전도) is recomputed on every settle: sum of `item.dev` of my items + `profile.keep` (half of a building's dev kept after someone else demolished it). Stage unlocks never close.
- A shop's income depends on neighbours at the time it is computed (homes within 3 · roads touching · public within 2 · no home → 50%), so it changes when the area changes.
- `taken` > 0 = 서리당함 until the owner collects; ruined owners (3 days unseen) stop accruing.

## Server checks to remember

Migration `20261205053830_openvillage.sql` (tables · `ov_load` · `ov_commit` · `ov_ranking` · `game_open:openvillage` = false). Changing the JSON shape needs only `state-json.ts`; SQL stores it as is.
