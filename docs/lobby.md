# Lobby (`index.html`)

Read this when you change the lobby page, the game list, the ranking dialog, the news popups or the friend feed.
The lobby is one HTML file with inline scripts and no build step; it loads `shared/*.js` directly.

## Game list: `shared/games.js`

- `GAMES` — one row per game: `id` · `name` · `desc` · `path` · `image` · `open` · `channels` (presence channels; `presence.js` `GAME_CHANNELS` is built from it) · optional `tabs` (ranking tab ids, default `[id]`) · optional `plays` (`sia_coin_logs` game ids counted for that tab, default `[id]`) · optional `parts` (카지노's four tables) · optional `hidden`.
- `open` is only the default. The real value is `app_settings` `game_open:<id>`, changed by an admin in the lobby. A closed game is not shown and its address sends players back; admins can still enter.
- The server enforces it too: every start / join / resume RPC calls `_require_open('<id>')` (`189_require_open.sql`), which treats a missing row as open — so always insert the row for a new game.
- `scripts/check-games.mjs` lists whatever a game row is missing (`docs/new-game.md`).

### Groups

The lobby first shows group cards (`GROUPS`); a card opens `#g=<group>` (back returns there).

| Group id | Name | Games |
|---|---|---|
| `elemental` | 엘리멘탈 (`top: true`) | `knights` 엘리멘탈 나이츠 · `idle` 엘리멘탈 나이츠 키우기 · `hduel` 엘리멘탈 듀얼 · `hsummon` 엘리멘탈 소환사 |
| `cards` | 카드·카지노 | `matgo` · `casino` — both hidden, so the group is never shown in the lobby (they live on `cards/`) |
| `rpg` | 모험·RPG | `twelve` · `tower` · `finger` · `card` |
| `action` | 액션·슈팅 | `survival` · `ace` · `charge` |
| `sports` | 스포츠 | `race` · `volleyball` |
| `puzzle` | 퍼즐·전략 | `pang` · `block` · `swipe` · `fruit` · `box` · `traffic` · `hive` · `bls` · `wall` · `defense` |
| `grow` | 키우기 | `village` · `nyang` · `openvillage` |
| `landscape` | 가로본능 (`turn: true`) | `tank` · `walk` · `bubble` · `war` · `dungeon` · `yokai` · `dodge` · `siege` · `ace3d` |

- `top: true` pins a group above everything else (before NEW and most-played order). 엘리멘탈 is the only one (owner 2026-12-24; it replaced the one-game `knights` group of 2026-12-18).
- A group's picture is `image` = `shared/images/group-<id>.webp` (made by `art/spritecook/lobby/build.py`). Without one, or when it fails to load, the lobby draws a collage of the members' card images — 엘리멘탈 has no picture of its own.
- A group with no visible game is hidden. A group with exactly one visible game is drawn like that game's card and goes straight to the game.
- A game in no group is listed loose after the group cards (`check-games.mjs` requires exactly one group).
- Group names never contain '시아' (so `shared/brand.js` leaves them alone).
- 가로본능 = landscape-only games (`shared/orientation.js`, `docs/client.md`). Membership only changes where the card is shown; address, id, `game_open`, channels and rankings stay.
- Lobby card pictures: `image` stays `.png` in `GAMES`; `cardImage()` asks for the `.webp` next to it (`scripts/make-webp.py`, checked by `scripts/check-webp.mjs`) and the screen falls back to the PNG.

### Hidden games (`hidden: true`) and the separate page `cards/`

맞고 (`matgo`) and 카지노 (`casino`) are hidden from the main lobby since 2026-12-24 (owner). Nothing was deleted and nothing was closed.

- A row with `hidden: true` is shown nowhere in the main lobby, to admins either: no game card, ranking tab, online list, league banner, news or feed line. The `cards` group therefore never appears.
- Hidden is not closed: `game_open:matgo` / `game_open:casino` stay as they are, the start / join RPCs work and the 카지노 주간리그 keeps running.
- Players reach the card games from the separate page `cards/index.html` (`…/SIA-WORLD/cards/`, no build step, copied into `_site/` by `scripts/assemble-site.sh`). It uses the same HAPPY WORLD login and session and shows the wallet chips, 맞고 + the four casino games, the 카지노 주간리그 banner and a ranking dialog limited to the card tabs. The card games' back navigation returns to `cards/`, not to the lobby.
- Packages, builds, tests, tables and Edge Functions are unchanged (`docs/card-games.md`).
- A new lobby screen that lists games, rankings, rewards or events must leave hidden games out the same way; anything card-only belongs on `cards/`.
- One screen keeps their rows but not their names: 📒 코인 내역 (below). 해피코인 earned in a hidden game is still the player's money and the list must add up to the wallet, so those rows are worded without a game (`다른 게임 N판`, `주간리그 N등 상금`).

## Fold buttons and one-time notices

Everything between the 공지 and the game list is folded behind three buttons (`#folds`):

| Button | Fold | Holds |
|---|---|---|
| 🎁 이벤트·출석 | `#fold-event` | attendance, event / league banners, invite card (`#invite-slot`) |
| 👥 친구 | `#fold-friend` | online list, duel card, feed (`#feed`) |
| 🌟 해피코인 | `#fold-coin` | wallet (the count is on the button, `#fold-coins`); `#w-lock` = the new-account reward-lock notice, shown only while locked (`docs/economy.md`); `#coinlog-btn` 📒 코인 내역 → the coin history dialog `#coinlog-dim` |

- All closed on entry, one open at a time, not remembered.
- Notices the server returns only once go to `#note-rewards` · `#note-invite` · `#note-feed`, which are never folded. A new one-time notice belongs there.
- A card with something to claim or answer sets `data-fold-new` → pink dot on its button. `data-fold-new="once"` = only to be seen (today's attendance): the dot goes when the fold is opened.
- `shared/rewards.js` (`mountRewards`) mounts the reward cards and notices — attendance, weekend event, 함께 이벤트, both league banners, daily-top and coin-gift notices, the three admin rows — and calls `mountDuel` last. The feed is mounted after the rewards.
- 📒 코인 내역 (`#coinlog-btn` in the wallet pill → `#coinlog-dim`): the player's own 해피코인 history of the last 30 days, read-only (`my_coin_history()`; kinds, rules and the wording of hidden games in `docs/economy.md` 코인 내역).
  - `shared/coin-history.js` is not imported with the page: the first press loads it with `import()`, so a fault in that file cannot stop the lobby. `historyPanel(data)` returns the element put into `#coinlog-body`; every text goes in through `textContent`.
  - A failed load (file or RPC) shows `불러오지 못했어요` + `다시 시도`; after a failed file load the next try asks for `…?retry=N`.
  - The dialog follows the other lobby dialogs: 닫기 · Esc · a click outside close it and focus returns to the button; logging out closes and empties it (`clearWallet`). The answer's `balance` also refreshes the wallet number.
  - `#coinlog-dim` fixes its grid row to the screen height so the long list scrolls inside the box, and leaves room at the bottom for the ⚙️ button on narrow screens.
  - E2E: `e2e/tests/lobby-coin-history.spec.ts` (fake session + its own Supabase answers, like `lobby-admin.spec.ts`).

## Ranking dialog (`shared/ranking-dialog.js`)

- One tab per `tabs` id. Three places per tab: `TAB_INFO` (label · note), `SHOW` (the function that draws it) and its all-time board in `BOARDS` inside `getOverallRanking`. Wallet-backed tabs are drawn by `RANKINGS` in `shared/wallet.js` instead of `TAB_INFO` / `SHOW`.
- The tab list and the maps tab → game and play id → tab come from `games.js` (`RANK_TABS` · `TAB_GAME` · `PLAY_TAB`). Tabs are sorted by the viewer's own play counts (`my_play_counts()`, `115_my_play_counts.sql`); the game-list order is only the fallback.
- Tab labels use the bare name without '시아' (💣 탱크, 💖 팡팡, 🗼 탑).
- 🏆 전체랭킹 is always first: per open game, 1 point if the player is 1st on that game's **one representative board** — the board its tab shows first. Endless / 무한 modes, duo boards, other maps, daily and weekly boards are not counted (owner 2026-12-06). 카드배틀 counts its 숙련 board `card_mastery_ranking`.
- 🧩 퍼즐리그 comes right after 전체랭킹 and is not counted there (`docs/daily-and-leagues.md`).
- Every ranking leaves admins out (`docs/sql-conventions.md`).

## 게임 소식 (news popups)

`20261218014428_admin_ops.sql` + `shared/news-popup.js` (owner 2026-12-18). Check: `node --experimental-strip-types scripts/pg-admin-ops.ts <pglite folder>`.

- Picture popups per game. Files live in the public Storage bucket `game-news` (jpeg · png · webp ≤ 1 MB; upload / delete only for admins via `_is_admin_me()`); rows in `game_news` (game = `'lobby'` · `'all'` · a game id, path = file name in the bucket, memo ≤ 60, `starts_at` / `ends_at` at most 60 days apart; RLS, no client access).
- They are created from the Elemental Knights admin page (another repository's static HTML, logged in to this Supabase project as an admin account) through RPCs:
  - `admin_game_news_create(game, path, starts, ends, memo)` → `{ id }`; errors 'bad game' · 'bad path' · 'bad time' · 'bad memo' are words agreed with that page (it uploads `<uuid>.jpg`).
  - `admin_game_news_list()` (not ended, newest first), `admin_game_news_end(id)` (ends now; the page deletes the file itself — SQL can't).
  - `game_news_list(game)` for players: live rows, that game's own before `'all'`, each newest first, at most 20, `[{ id, path }]`.
- Screen: `showGameNews(game, { firstScreen })` shows them one at a time (picture only), keeping at most 3 after dropping hidden / closed ones. '일주일간 보지 않기' hides that id for 7 days in localStorage; '닫기' hides it for the tab session — both kept per user id.
- The lobby calls it with `'lobby'` after login; every game through `requireLogin()` in `shared/auth.js` with its `games.js` id.
- Skipped for `knights` (own news window), `?local=1`, `requireLogin({ news: false })` and pages that go straight into play (`?room=` · `?league=` · `?duel=`).
- On game pages it shows only if the pictures are ready within 6 s and the player hasn't tapped or pressed a key yet; while it is open only keys from inside the popup are kept from the game.

## 친구 소식 (feed)

`20261210020310_lobby_feed.sql` + `shared/feed.js` (lobby card `#feed`). Check: `node --experimental-strip-types scripts/pg-feed.ts <pglite folder>`.

- `lobby_feed(p_limit)` only reads existing records of the last 7 days (latest body: `20261215051434_bls.sql`):
  - achievements (`user_achievements`, one line per person + `more`),
  - cleared stage (pang · traffic · box · hive · bls),
  - best record (block · swipe · fruit score, tower floor, walk endless m),
  - league prizes,
  - today's finished plays per game from `sia_coin_logs` (10 or more).
- Never the caller or admins, at most 3 lines per person, newest first; `b` = higher than my own record.
- No new table and no per-game hook: a new source is one more `union all` branch there plus its wording in `feedLine`.
- Reactions (`20261210091739_feed_reactions.sql`):
  - Each line returns its stable key `u` (owner) + `r` (ref: '' for ach, `v` for stage · best, KST date of `at` for prize · hot; with `k` · `g`), `x` (count per emoji) and `mine`.
  - `feed_react(target, k, g, ref, emoji)` — emoji names `clap` 👏 · `fire` 🔥 · `wow` 😮 · `heart` 💖 (`REACTS` in `feed.js`). One per presser per line (same again = cancel, other = change), not on your own or an admin's line, key checked by format only, 100 presses a KST day (`feed_react_days`), no 해피코인.
  - Table `feed_reactions` (RLS, no client access). `feed_reaction_notices()` returns unseen reactions on my lines grouped by presser + emoji and marks them seen (shown once at the top of the feed card; a changed emoji notifies again).
  - pg_cron `sia-feed-react-cleanup` 05:10 KST → `_feed_react_cleanup()` (reactions older than 14 days).
  - A new feed source needs its `ref` rule in `lobby_feed`'s `top` CTE and in `feed_react`'s key check.

## Admin rows

Everything an admin can change in the lobby is in `#admin-box` ('🔧 관리자 설정', shown only when `my_profile().is_admin`): 공지 한 줄, 게임 오픈 설정, 주말 이벤트 · 리그 rows (`shared/rewards.js`), 🎪 엘리멘탈 소환사 이벤트 · 쿠폰 (`#admin-hsummon`, `shared/hsummon-admin.js`: the two events, 🌟 기간 한정 픽업 and the coupons — details in `games/hsummon/CLAUDE.md` Events · Pickup), 가입 제한, 해피코인 보내기, ⚖️ 기록되지 않은 대전, 비밀번호 초기화 · 캐릭터 삭제. E2E: `e2e/tests/lobby-admin.spec.ts` opens the lobby with a stored fake session and answers every Supabase request itself (a pattern to reuse for other logged-in lobby tests).

- Game rows (open / close, 마지막 접속) read `admin_game_activity()` (`loadGameActivity` in `games.js`).
- Last visit = `max(game_visits.last_at)` of non-admins. `requireLogin` calls `log_game_visit`, so a game page must call `requireLogin`. Counted from no earlier than `game_open_stamps.opened_at` (a trigger on `app_settings` stamps it whenever a `game_open:` row is written `true`).
- **Auto close is off** (owner 2026-12-18, `20261218004231_auto_close_off.sql`): the pg_cron job `sia-game-auto-close` is removed and `_auto_close_idle_games` closes nothing; games are closed only by an admin. Old `game_auto_close_log` rows still mark a game the old job closed. Check: `node --experimental-strip-types scripts/pg-auto-close.ts <pglite folder>`.
- ⚖️ 기록되지 않은 대전 (`#dispute-log`, read only, no buttons): `admin_pvp_disputes(limit ≤ 50)` (`20261225025137_lock_notice_firsts_disputes.sql`; `adminPvpDisputes` in `shared/auth.js`) lists `pvp_disputes` — nickname · game · count · last time, highest count first. It cannot tell which of the two players changed the result (`docs/sql-conventions.md`).
- 관리자 설정 also holds 🚪 가입 제한 (`docs/sql-conventions.md`), 🎁 해피코인 보내기 (`docs/economy.md`), weekend-game and league-game rows, and account rows with '캐릭터 삭제'.
- **Ids are unique across the whole of `index.html`**, not per view: the login, sign-up, character and lobby views are all in the document at once, and `$()` returns the first match. The 가입 제한 form is `#signup-guard-form` because `#signup-form` is the sign-up card — while both had that id (2026-12-17 → 12-25) the save handler sat on the sign-up form and pressing 저장 only reloaded the page. `lobby-admin.spec.ts` saves the limits and fails on any duplicated id.

## Nickname and character

- The nickname pill opens the nickname dialog (`changeNickname` in `shared/auth.js` → `set_nickname`, `127_nickname_change.sql`) and reloads.
- `#char-view` (new nickname or 로그아웃) is shown when a login has no profile: after an admin deleted the character, after such a login, and on boot. Game pages send profile-less sessions to the lobby through `requireLogin`. Details: `docs/sql-conventions.md` (캐릭터 삭제).
- Invite links (`?inv=<code>`) open the sign-up screen; `docs/economy.md` (친구 초대).
