# Lobby (`index.html`)

Read this when you change the lobby page, the game list, the ranking dialog, the news popups, the friend feed or 문의 · 신고 · 차단.
The lobby is one HTML file with inline scripts and no build step; it loads `shared/*.js` directly.

## Game list: `shared/games.js`

- `GAMES` — one row per game: `id` · `name` · `desc` · `path` · `image` · `open` · `channels` (presence channels; `presence.js` `GAME_CHANNELS` is built from it) · optional `tabs` (ranking tab ids, default `[id]`) · optional `plays` (`sia_coin_logs` game ids counted for that tab, default `[id]`) · optional `parts` (카지노's four tables) · optional `hidden`.
- `open` is only the default. The real value is `app_settings` `game_open:<id>`, changed by an admin on the operator page (other repository elemental-knights, `docs/admin/index.html`, 해피월드 menu) through `set_app_setting`. A closed game is not shown and its address sends players back; admins can still enter.
- The server enforces it too: every start / join / resume RPC calls `_require_open('<id>')` (`189_require_open.sql`), which treats a missing row as open — so always insert the row for a new game.
- `scripts/check-games.mjs` lists whatever a game row is missing (`docs/new-game.md`).

### Groups

The lobby first shows group cards (`GROUPS`); a card opens `#g=<group>` (back returns there).

| Group id | Name | Games |
|---|---|---|
| `elemental` | 엘리멘탈 (`top: true`) | `knights` 엘리멘탈 나이츠 · `idle` 엘리멘탈 나이츠 키우기 · `hduel` 엘리멘탈 듀얼 · `hsummon` 엘리멘탈 소환사 · `edungeon` 엘리멘탈 나이츠: 원소의 심연 · `ebell` 엘리멘탈 나이츠: 멈춘 종 |
| `cards` | 카드·카지노 | `matgo` · `gostop` · `casino` — all hidden, so the group is never shown in the lobby (they live on `cards/`) |
| `rpg` | 모험·RPG | `twelve` · `tower` · `finger` · `card` |
| `action` | 액션·슈팅 | `survival` · `ace` · `charge` |
| `sports` | 스포츠 | `race` · `volleyball` |
| `puzzle` | 퍼즐·전략 | `pang` · `block` · `swipe` · `fruit` · `box` · `traffic` · `hive` · `bls` · `wall` · `defense` |
| `grow` | 키우기 | `village` · `nyang` · `openvillage` |
| `landscape` | 가로본능 (`turn: true`) | `tank` · `walk` · `bubble` · `war` · `dungeon` · `yokai` · `dodge` · `siege` · `ace3d` |
| `escape` | 방탈출 | `castle` 캐슬이스케이프 · `photo` 타임 픽쳐 · `overtime` 워크 오버타임 · `nighttrain` 심야 열차 · `dollhouse` 인형의 집 · `dreammart` 꿈속 편의점 (owner 2026-12-29: no ranking, no 해피코인; owner 2026-12-30: one entrance per game; more to come) |
| `love` | 미연시 | `christmas` 크리스마스의꿈 · `valentine` 발렌타인데이 (owner 2026-12-29: no ranking, no 해피코인) |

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
- Players reach the card games from the separate page `cards/index.html` (`…/SIA-WORLD/cards/`, no build step, copied into `_site/` by `scripts/assemble-site.sh`). It is shown as 해피월드 카지노 with its own login · sign-up · new-character screens on the same HAPPY WORLD accounts and session (`docs/card-games.md`), and shows the wallet chips, 맞고 + the four casino games, the 카지노 주간리그 banner and a ranking dialog limited to the card tabs. The card games' back navigation returns to `cards/`, not to the lobby.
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
- Notices the server returns only once go to `#note-rewards` · `#note-invite` · `#note-feed`, which are never folded. A new one-time notice belongs there. `#note-support` next to them holds the 문의 답 notice, which stays until the player opens 내 문의 (below).
- `#note-welcome` (above the game list, never folded) is the first-visit hint: one `.ios-hint.welcome` box telling a new player to press a card and that a finished play gives 해피코인. It is shown only when `my_game_visits()` answers with no visit at all (so never when that read fails, and never again once the player has entered any game), and ✕ stores `sia-world-welcome-closed:<user id>` in localStorage. The lobby E2E fakes answer `null` for that RPC, so the box does not appear in them.
- Waiting and empty states inside the folds: `#rewards:empty::before` says '이벤트를 불러오는 중…' until `mountRewards` has drawn; `#friend-empty` (`.fold-empty`) is visible only while 접속 중 · 도전장 · 친구 소식 are all empty (CSS `:has`), reading '불러오는 중…' and then '아직 친구 소식이 없어요…' once `mountRewards` and `mountFeed` have settled.
- A failed wallet read puts the reason and a '다시 시도' button into `#w-note` (it calls `loadWallet` again — no reload needed).
- When the 해피코인 number goes up (today's attendance, an event or weekend reward, a prize that changed the wallet while the page is open) `renderWallet` counts it up, bumps it and floats '+N' over the 🌟 해피코인 button through `shared/coin-pop.js` (`coinGain`, `docs/client.md`), with the `coin` sound. The first paint and a decrease only set the text. The float is a child of the button, so the button itself stays still (E2E rule).
- A feed line that leads to a closed game is stopped as before and now also says why: `mountFeed({ onClosed })` → toast '지금은 준비 중인 게임이에요'.
- The login · sign-up · new-character buttons show '로그인하는 중…' · '가입하는 중…' · '만드는 중…' while the request runs (label only; the handlers are unchanged).
- Under the game list, `#lobby-foot` holds 📮 문의 · 신고 and 🚫 차단 목록 (see 문의 · 신고 · 차단). Under it — and under the login and sign-up cards — a `[data-legal-links]` row holds the 이용약관 · 개인정보 처리방침 links; it stays hidden while those texts are empty (see 이용약관 · 개인정보 처리방침).
- A card with something to claim or answer sets `data-fold-new` → pink dot on its button. `data-fold-new="once"` = only to be seen (today's attendance): the dot goes when the fold is opened.
- `shared/rewards.js` (`mountRewards`) mounts the reward cards and notices — attendance, weekend event, 함께 이벤트, both league banners, daily-top and coin-gift notices — and calls `mountDuel` last. The feed is mounted after the rewards.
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
- 벽바둑 has two boards in its tab, chosen with a row of buttons above the list (`.wallmodes`, drawn like 대전's `.warmodes`): 승수 (view `wall_ranking`) and ⚡ 실력 점수 (view `wall_rating_ranking`: quick-match rating, players with at least one rated game — `games/wall/CLAUDE.md`). The list is `WALL_MODES`; the choice is kept while the dialog is open, and 전체랭킹 counts only 승수 (the board the tab shows first). 대전 has the same ⚡ 실력 점수 board as the second of its three (`WAR_MODES`: 1:1 대전 승수 · ⚡ 실력 점수 · 어려움 최단 턴; view `war_rating_ranking` — `games/war/CLAUDE.md`), and 탱크 as the second of its two (`TANK_MODES`, `.tankmodes`: 승수 — the wallet-backed board, still drawn by `showWallet` · ⚡ 실력 점수, view `tank_rating_ranking` — `games/tank/CLAUDE.md`). The three rating views have the same columns and are read by one function, `getRatingRanking(view, meId, top)`; another game's rating board should give its view those columns and reuse it. E2E for the three tabs: `e2e/tests/lobby-wall-rating.spec.ts` (fake session + its own Supabase answers).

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

## 문의 · 신고 · 차단 (support tickets, reports, blocks)

`20261225090732_support_block.sql` + `shared/support.js` · `shared/blocks.js` (2026-12-25). The admin side (reading and answering tickets) is on the operator page (other repository elemental-knights, `docs/admin/index.html`, 해피월드 menu), not in this repository.
Checks: `node --experimental-strip-types scripts/pg-support.ts <pglite folder>` (SQL) and `e2e/tests/lobby-support.spec.ts` (screens, fake session).

- Entry points:
  - the foot row `#lobby-foot` under the game list — 📮 문의 · 신고 (`openSupport()`) and 🚫 차단 목록 (`openBlockList()`);
  - the profile dialog of **another** player (`openProfile` in `shared/profile.js`, opened from a ranking row — also inside games and on `cards/` — and from a name in 시아탱크's lobby, chat and room seats) — 🚨 신고 (`openSupport({ kind: 'report', target })`) and 🚫 차단 / 차단 풀기 (blocking asks once more and says what gets hidden);
- The dialogs are fetched on the click (`import()`); only the small data module `blocks.js` loads with the lobby (`index.html` and `feed.js` import it).
- While one of these dialogs is open, the keyboard is its own (`keepKey` in `support.js`): key events stop at the dialog, also when the focus is on the page behind it. The dialogs open inside games, which listen for keys on `window`, and Phaser prevents the default action of the keys it holds — without this, W · A · S · D could not be typed in 시아에이스, and over a running 시아탱크 match nothing could. Only propagation is stopped (typing, Tab and reload work as usual), and the release of a key pressed before the dialog opened is let through, so a game does not keep it held. A new shared dialog with a text field needs the same. A game that takes the focus away on a press must skip `[data-sia-modal]` (`games/tank/src/ui/input.ts`). Checks: `e2e/tests/support-in-game.spec.ts` and the key test in `lobby-support.spec.ts`.
- The dialogs belong to the person who opened them. When the lobby's user goes away — logout, or another tab changed the account and the page came back from the back-forward cache — `clearWallet()` in `index.html` fires the window event `sia:user-gone`, and `support.js` closes its open dialog (문의 · 신고 or 차단 목록) and forgets the half-written text. It also listens for Supabase's `SIGNED_OUT`, which covers pages without that event (games, `cards/`). A new lobby dialog that shows one person's data should listen for `sia:user-gone` too.
- Not built yet: sanctions (정지 · 채팅 금지), a word filter, a server-side chat log. (The only free chat on the site, 시아탱크's, is hooked to `blocks.js` — table below.) The 이용약관 · 개인정보 pages exist only as a shell without text (below). The screens therefore state no reply deadline, contact or legal text — only '운영자가 확인하는 데 시간이 걸릴 수 있어요'. Do not invent any.
- **Security**: ticket bodies, nicknames and replies are written by players and shown to an admin session. In both modules they go into the DOM with `textContent` / `append(string)` only — never `innerHTML`; the E2E test sends `<img src=x onerror=…>` through the player screens (the operator page must follow the same rule). Elements holding player text carry `data-nobrand`; game names do not (so `brand.js` still rewrites them).

### 문의 · 신고 (tickets)

- Table `support_tickets` (RLS, no client access): `user_id` (→ `profiles`, cascade) · `kind` `ask` 문의 / `bug` 오류 제보 / `idea` 건의 / `report` 신고 · `game` (a `games.js` id, format only) · `target` (→ `profiles`, set null) + `target_name` (nickname when reported) · `reason` `chat` / `cheat` / `name` / `etc` · `body` · `status` `open` / `done` · `reply` · `replied_at` · `seen_at`.
- Player RPCs:
  - `support_send(kind, body, game?, target?, reason?)` → `{ id }`. Limits: body 5–500 characters after trimming, **5 tickets a KST day**, **30 s** after the previous one, **one report per target per KST day**. A report needs a real target (not yourself) and a reason; other kinds drop both.
  - `support_mine()` → `{ list, unseen, until }`: my last **30** tickets (latest activity first) with the reply, how many replies I have not seen, and `until` — the time of the latest of those unseen replies (null when none). Read only.
  - `support_seen(until)` → `{ seen, unseen }`: marks as seen only the replies written **up to `until`** and returns how many are still unseen. The screen passes back the `until` of the list it has just drawn, so a reply that arrived after that read keeps its dot instead of being marked without ever being shown. 내 문의 reads the list again every time it is shown (no cache) for the same reason.
  - Error words (the screen turns them into Korean, `supportErrorText`): `need login` · `bad kind` · `bad body` · `bad game` · `need target` · `report self` · `no user` · `bad reason` · `support wait` · `already reported` · `support limit`.
- Admin RPCs (same admin check as `admin_pvp_disputes`; `not admin`):
  - `admin_support_list(status = 'open' | 'done', limit = 50, max 100)` → `{ list, open }`: open tickets oldest first, closed ones latest reply first; each row has the writer's nickname, and for a report the target's current nickname, the nickname when reported (`target_was`) and how many reports / distinct reporters that target got in the last **30 days**.
  - `admin_support_reply(id, reply, done = true)`: reply 1–500 characters, or empty to close without a reply; `done = false` keeps / reopens it (no button for that yet). A new reply clears `seen_at`. Errors `bad status` · `bad reply` · `no ticket`.
- **A report is only information for the operator.** No function here sanctions anyone, and the server stores no chat — so the report form asks the player to write what happened. A report opened from a 시아탱크 chat line is no proof of who wrote that line: the sender shown there is what the sending device said (`games/tank/CLAUDE.md` 차단).
- `openSupport({ kind?, target?: { id, name }, game?, tab? })`: tabs ✏️ 보내기 / 📬 내 문의. Without a `target` a report finds the player by exact nickname (`get_public_profiles`); with one it cannot be changed. The game list is the open games of `VISIBLE_GAMES` (so 맞고 · 카지노 never appear in the main lobby) plus the game the caller passed.
- Unseen reply: the lobby reads `support_mine().unseen` on entry → pink dot on 📮 문의 · 신고 and a notice in `#note-support` with '답 보기'. Both follow the count `support_seen` returns after 내 문의 is opened (normally 0); `support.js` tells the lobby through the window event `sia:support` (`detail.unseen`).
- Admin screen: on the operator page. A ticket closed without a reply shows the player '확인 완료'.

### 차단 (blocks)

- Table `user_blocks (user_id, blocked, created_at)` (RLS, no client access; `user_id` → `profiles`, `blocked` → `auth.users` since `20261226152050_support_retention.sql`, both cascade). RPCs `block_user(user)` → `{ id, name, at }` (idempotent; `block self` · `no user` · `block limit` at **100**), `unblock_user(user)` → boolean, `my_blocks()` → `[{ id, name, at }]` with the current nicknames ('(지운 캐릭터)' while that login has no character, so the row can still be lifted).
- **Hiding is done by the screen**, so only places that ask `blocks.js` are filtered. **The server enforces three things: 도전장 (list under the table), the pairing of 빠른 대전 (시아벽바둑 · 시아대전 · 시아탱크) and joining another player's run in 엘리멘탈 나이츠: 원소의 심연** — `wall-action` and the shared queue function `_quick_seek` (시아대전 · 시아탱크) read `user_blocks` on every pick and never pair two players while either blocks the other (`games/wall/CLAUDE.md`, `games/war/NOTES.md` §3, `games/tank/CLAUDE.md`); `edungeon_party` (`20261226140000_edungeon_party.sql`, 같이 하기) answers as if the run did not exist while either blocks the other. A block made after the two were paired does not end that game, and the game's room list is not filtered.

| Hidden on my screen | Where | By |
|---|---|---|
| 접속 중 목록 and its head-count | `paintOnline` in `index.html` | id |
| 받은 도전장 · 최근 결과 · 결과 알림 · 상대 고르기 목록 (filtered before the red dot and the counts) | `mountDuel` / `openDuelDialog` in `shared/duel.js` | opponent id |
| 친구 소식 lines | `mountFeed` in `shared/feed.js` | owner key `u` |
| 소식 반응 알림 | same | nickname `n` (the notice has no id) |
| 시아탱크 chat: lobby chat and its 들어왔어요 · 나갔어요 notices, room speech bubbles, in-game chat, emotes | `visibleChat` (`net/lobby.ts`, filtered when drawn) · `RoomSession.muted` (`net/room.ts`, dropped on receipt) — `games/tank/CLAUDE.md` 차단 | sender id `from` / `about`; nickname for a message from an older tab |

Enforced by the server — 도전장 (`duel_create` · `_duel_outcome` are redefined and `duels.void_at` is added in the same migration; rules of the duel itself in `docs/daily-and-leagues.md`):

- While either of two players blocks the other, **neither can send the other a 도전장**: `duel_create` raises `duel blocked` → '이 친구에게는 도전장을 보낼 수 없어요' (`duelErrorText`). The wording does not say who blocked whom.
- `block_user` **voids** every pending duel that person sent me and I have **not started** (`void_at`), and marks its result as seen for both sides: no win, no loss, no notice. Without this the duel would sit hidden on my screen and turn into my 기권패 after 3 days.
- Not voided: a duel I already started (blocking must not be a way out of a round I am losing — it is decided within 3 h anyway) and duels I sent (`sent` stays visible: I may still have to play my round, and they count toward the limit of 5).
- Unblocking allows new duels; a voided duel stays void. The sender sees it under 최근 결과 as '무효가 됐어요' (a duel nobody played reads '아무도 하지 않음'), and a sender who was mid-run when it was voided gets '⌛ 무효' on the game's result line.
- A block and a send at the same moment cannot slip past each other: `block_user` takes the pair lock `duel-pair:<smaller id><larger id>` before voiding and `duel_create` takes the same lock before its block check, so that duel is either refused or voided. (`block_user` holds its own `block:<me>` lock first; `duel_create` takes `duel-user:<me>` after the pair lock — no cycle.)

Not hidden — know these before promising more on a screen:

- The other person's screen. They are not told and still see me everywhere; the only thing they can notice is that a 도전장 to me is refused or voided.
- Reaction counts on a feed line (`x` is summed by the server); a blocked person can still react to my lines.
- Rankings, the ranking dialog and the profile dialog itself (차단 풀기 is there), the invite notice, and the card page `cards/` (it has no foot row either; its ranking → profile dialog does show 🚨 신고 · 🚫 차단).
- Inside games, everything except 시아탱크's chat. 시아탱크 does **not remove** a blocked person from its people list, room rows or seats — it dims the name and marks it 🚫 (a room with one says '차단한 사람이 있는 방이에요'), because the player has to see whom a room would put them with; nothing stops the two from being in the same room or match. The other games have no free chat (bubble · dungeon · war · volleyball send fixed emotes and phrases) and filter nothing: not their emotes, not room names typed by players (bubble · dungeon · volleyball), not room or waiting lists.
- A block made in another tab or device shows after the next read: page load, return from the back-forward cache, or opening 🚫 차단 목록 (`loadBlocks({ fresh: true })`). 시아탱크 reads again when its lobby is entered or its tab becomes visible (reads at least 30 s apart; a request inside that time runs when it is up). A nickname-based filter (reaction notices) can be off until then if the blocked person renamed.

Using it from a game (chat, room list, waiting list) — keep this interface:

```js
import { loadBlocks, isBlocked, onBlocksChange } from '<shared>/blocks.js';
void loadBlocks();                               // once on entry; never throws (empty when logged out or unreadable)
if (isBlocked(senderId, senderName)) return;     // when drawing; false until loaded. With an id only the id is used — pass (null, name) when there is none
const off = onBlocksChange(() => redraw());      // list read, or block / unblock — redraw only, do not refetch
```

`blockUser(id)` / `unblockUser(id)` update the cache and notify; they reject with a Korean message ready to show. In the profile dialog a block needs a second press at least 0.5 s after the explanation appeared (`BLOCK_CONFIRM_MS` in `profile.js`), so a double tap only shows the explanation. `BLOCK_HIDES` (what gets hidden) and `BLOCK_STOPS` (what the server refuses — 도전장, 빠른 대전 pairing and 원소의 심연 같이 하기, the three rules above) are the wording the profile dialog and the block list show; `e2e/tests/lobby-support.spec.ts` compares both sentences word for word, so a change to either constant needs the same change there — update them (and the lists above) when a new place starts filtering or a new server rule is added.

### Retention

**Tickets are kept for one year** (owner 2026-12-27, `20261226152050_support_retention.sql`): cron `sia-support-cleanup` runs `_support_cleanup(365)` every day at 05:20 KST and deletes every ticket — open ones too — whose last event (written, or answered) is more than 365 days old. No screen states the period; the 개인정보 처리방침 text (the owner's) should say the same number.
Deleting a character removes that player's tickets and own block list (cascade). When a **reported** player's character is deleted, the ticket stays but `target` and `target_name` are cleared (trigger `support_tickets_target_gone`); a nickname typed inside a body cannot be cleaned.

**Blocks against a player follow the login, not the character** (owner 2026-12-27): `_delete_character` leaves the rows where the player is `blocked`, so with the same login and a new character they are still blocked and show up in the blocker's list under the new nickname. **Reports do not follow**: a deletion unlinks the reports about the player, and the report count in the admin list starts from 0 — keep that in mind before switching self-deletion back on (today only an admin deletes characters).

## 이용약관 · 개인정보 처리방침 (legal pages)

`legal/index.html` + `shared/legal.js` + the texts `legal/terms.txt` · `legal/privacy.txt` (2026-12-25). E2E: `e2e/tests/legal.spec.ts`.

- **The texts are the owner's.** Both files are empty until the owner supplies them: they need facts only the owner has (operator, contact, what is collected, how long it is kept). Never write, complete or 'improve' them from code or from memory — paste what the owner gives.
- A text counts as present only when its file answers `text/plain` with 20 characters or more (`loadLegalText`; asked with `cache: 'no-cache'`, and `sw.js` does not cache it). Anything else — empty, missing, an HTML error page — is 'not there'.
- While a text is not there, **nothing links to it**: `mountLegalLinks(el)` adds an `<a>` only for present texts and hides the row when there is none. The rows are the three `[data-legal-links]` in `index.html` (login card, sign-up card, under `#lobby-foot`). Opened directly, `legal/?doc=terms|privacy` shows '아직 준비 중이에요'.
- The sign-up screen has **no consent sentence or checkbox**. Adding one ('가입하면 … 동의') is a legal statement: do it only with the texts in place and the owner's wording.
- The page draws the text as characters only (`renderLegalText` → `textContent`): `# ` / `## ` lines become headings, `- ` lines a list, blank lines split paragraphs; tags in the file stay visible as text.
- `legalHref(id)` is an absolute address built from the module's own URL, so it works from any page; `cards/index.html` has no row yet. `scripts/assemble-site.sh` copies `legal/` and `scripts/check-shared.sh` checks the inline scripts of `legal/index.html`.

## Admin rows

**The lobby has no admin tools** (owner 2026-12-28). Every management tool — 문의 · 신고 answers, 공지 한 줄, game open / close + last visit, weekend-game and league-game pickers, 엘리멘탈 소환사 events · pickup · coupons, 가입 제한, 해피코인 보내기, 기록되지 않은 대전, 비밀번호 초기화 · 캐릭터 삭제, the 시아탱크 lobby size — is on the operator page (other repository elemental-knights, `docs/admin/index.html`, 해피월드 menu): a local file the owner opens on a PC, with its own login, calling the same RPCs. An admin sees one line in the lobby instead, `#admin-note` ('관리자 일은 운영자 페이지에서 해요.', plain text — the page has no web address), shown only when `my_profile().is_admin`. The `shared/*.js` helpers and screens for those tools were removed with it (`support-admin.js`, `hsummon-admin.js`, the `admin*` functions of `auth.js`, `setGameOpen` / `loadGameActivity`, the three `mount*Admin`). **The SQL stays, and the RPC names, arguments and error words are a contract with that page** (`docs/sql-conventions.md` Admin operations).

Admin play perks are unchanged: admins still see and enter closed games (marked '닫힘'), and the in-game test tools stay in the games.

E2E: `e2e/tests/lobby-admin.spec.ts` opens the lobby with a stored fake session and answers every Supabase request itself (a pattern to reuse for other logged-in lobby tests; `e2e/tests/lobby-support.spec.ts` also fakes the Realtime socket to put people in the online list). It checks that an admin sees the one line, none of the old controls, and that the lobby calls no admin RPC.

- Game activity for the operator page: `admin_game_activity()` (open, 마지막 접속).
- Last visit = `max(game_visits.last_at)` of non-admins. `requireLogin` calls `log_game_visit`, so a game page must call `requireLogin`. Counted from no earlier than `game_open_stamps.opened_at` (a trigger on `app_settings` stamps it whenever a `game_open:` row is written `true`).
- **Auto close is off** (owner 2026-12-18, `20261218004231_auto_close_off.sql`): the pg_cron job `sia-game-auto-close` is removed and `_auto_close_idle_games` closes nothing; games are closed only by an admin (operator page). Old `game_auto_close_log` rows still mark a game the old job closed. Check: `node --experimental-strip-types scripts/pg-auto-close.ts <pglite folder>`.
- ⚖️ 기록되지 않은 대전 (operator page, read only): `admin_pvp_disputes(limit ≤ 50)` (`20261225025137_lock_notice_firsts_disputes.sql`) lists `pvp_disputes` — nickname · game · count · last time, highest count first. It cannot tell which of the two players changed the result (`docs/sql-conventions.md`).
- **Ids are unique across the whole of `index.html`**, not per view: the login, sign-up, character and lobby views are all in the document at once, and `$()` returns the first match. (While an admin form and the sign-up card shared the id `#signup-form`, 2026-12-17 → 12-25, the save handler sat on the wrong form.) `lobby-admin.spec.ts` fails on any duplicated id.

## Nickname and character

- The nickname pill opens the nickname dialog (`changeNickname` in `shared/auth.js` → `set_nickname`, `127_nickname_change.sql`) and reloads.
- `#char-view` (new nickname or 로그아웃) is shown when a login has no profile: after an admin deleted the character, after such a login, and on boot. Game pages send profile-less sessions to the lobby through `requireLogin`. Details: `docs/sql-conventions.md` (캐릭터 삭제).
- Invite links (`?inv=<code>`) open the sign-up screen; `docs/economy.md` (친구 초대).
