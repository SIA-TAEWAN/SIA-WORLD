---
name: new-game
description: SIA-WORLD(HAPPY WORLD)에 새 게임 패키지를 추가할 때 쓰는 체크리스트와 순서. "새 게임 추가", "games/<name> 만들어", PRD대로 새 게임 개발을 시작할 때 사용.
argument-hint: <folder> <한글이름>
---

# 새 게임 추가 (games/$0)

정답은 항상 `docs/new-game.md` 와 루트 `CLAUDE.md`("Hard rules", "Server rules for a new game")다. 이 스킬은 순서와 빠뜨리기 쉬운 곳만 묶는다. 두 내용이 다르면 그 문서를 따른다.

## 0. 먼저 읽기
- `games/$0/PRD.md`가 있으면 읽는다. 없으면 사용자에게 사양을 묻는다.
- 비슷한 기존 게임 하나를 모델로 고른다 (1인 기록형 → `games/block` + `block-finish` + `122_block.sql`, 상태 저장형 → `games/nyang` + `nyang-action` + `137_nyang_action.sql`). 그 게임의 `games/<model>/CLAUDE.md`를 읽는다.
- `DESIGN.md`와 `shared/theme.css` / `shared/theme.js`를 따른다. 화면 글은 모두 한국어. (엘리멘탈 묶음의 게임만 제 모습을 쓴다 — 소환사 · 키우기 · 듀얼은 크림 · 금색, 원소의 심연은 어두운 돌 · 불씨 금색, 멈춘 종은 남색 · 금테. `DESIGN.md` 머리말과 각 게임의 `CLAUDE.md`.)

## 1. 서버 규칙 방식 고르기 (규칙은 한 번만 쓴다)
- 기본: **끝에 재생** — 규칙은 `supabase/functions/_shared/$0/`(순수 TS, seeded `Rng`, `.ts` 확장자 import, `Math.sin` 등 대신 `dmath.ts`), Edge Function `$0-finish`, SQL은 `$0_start`(seed 저장)와 `$0_finish_verified`(`security definer`, `service_role`만) — 기록·랭킹·해피코인만.
- 상태가 서버 시간에 따라 바뀌는 키우기류만 **`$0-action`** 방식.
- SQL에 규칙을 복사하지 않는다. 규칙 버전 번호만 둔다.

## 2. 패키지
- `games/$0/` Vite + TS 패키지 (모델 게임의 `package.json`, `tsconfig.json`, `vite.config.ts`, `base: './'` 복사, 새 dev 포트는 기존 최대값 + 1 — `grep -h "port" games/*/package.json` 으로 확인).
- `?local=1`로 로그인·Supabase 없이 돌아가게 한다.
- 페이지에서 `requireLogin` 호출 (로그인 · 관리자 줄의 마지막 접속 기록 · 게임 소식).
- `index.html`에 PWA head 블록 (`games/tank/index.html`에서 복사, 상대 경로 수정).
- CSS 변수에 상대 `url(...)`을 넣지 않는다 (`new URL(rel, location.href).href`).
- Phaser 게임은 `new Phaser.Game` 바로 뒤에 `guardGl(game)`, Canvas 2D 게임은 `src/main.ts` 첫 줄에 `import '../../../shared/canvas-guard.js'` (`docs/client.md`).
- 누르는 단추 자체에 끝없이 도는 `transform` 애니메이션을 걸지 않는다 (E2E 의 Playwright 가 누르지 못한다).
- 규칙 vitest를 패키지 안에 둔다.
- `games/$0/CLAUDE.md`에 게임 고유 내용(구조, 최신 마이그레이션 지도, 명령, dev URL 플래그)을 적는다.

## 3. 마이그레이션
- `node scripts/new-migration.mjs $0` 로만 만든다. 이미 푸시된 파일은 절대 고치지 않는다.
- `game_open:$0` 행을 반드시 insert. 모든 start/join/resume RPC는 `_require_open('$0')`를 먼저 부른다.
- 캐릭터 선택이 있으면 `_check_character`, `_character_games`, `_cat_progress_$0` 정의.
- 판당 해피코인이 있으면 `_coin_min_sec`(판 기록이 있으면 `_coin_play_ok`)과 `_weekend_games()` 행. 하루 미션은 `_mission_const` 행 + `_mission_add`. 미션·보상 테이블을 새로 만들면 `_ach_stats`와 `_mission_cleanup`에도 추가 (`docs/economy.md`).
- 여러 게임이 다시 정의하는 함수는 가장 마지막 정의에서 옮겨 온다 (`docs/sql-conventions.md` 의 지도와 찾는 명령).
- 랭킹은 `rank_profiles` 를 join, 새 테이블의 사용자 열은 cascade FK.

## 4. 공용 파일에 등록
- `shared/games.js`: 한 줄(id·이름·경로·이미지·`open`·`channels`·`tabs`·`plays`) + `GROUPS` 중 하나에 id (엘리멘탈 `elemental` · 모험·RPG `rpg` · 액션·슈팅 `action` · 스포츠 `sports` · 퍼즐·전략 `puzzle` · 키우기 `grow` · 가로본능 `landscape`. `cards` 는 로비에서 숨긴 맞고 · 카지노 전용).
- `shared/ranking-dialog.js`: `TAB_INFO`, `SHOW`, `BOARDS`(`getOverallRanking`) 세 곳.
- `.github/workflows/deploy.yml`: Edge Function이 있으면 `deploy_fn` 줄만 추가 (패키지는 자동으로 찾는다).
- `e2e/tests/games.ts`: 첫 화면 → 실제 플레이까지 버튼 경로.
- BGM: `shared/audio/bgm/$0/.gitkeep` + `shared/audio/bgm/README.md` 표에 행 추가.

## 5. 확인
- `node scripts/check-games.mjs` — 빠진 항목이 없을 때까지.
- `cd games/$0 && npm test && npm run build`
- `bash scripts/check-shared.sh`
- 가능하면 E2E: 빌드 → `bash scripts/assemble-site.sh` → `cd e2e && npx playwright test -g <이름>`.

## 6. 마무리 보고 (한국어)
- BGM 안내: Pixabay Music(https://pixabay.com/music/)에서 받을 main / boss 검색어(모두 `instrumental`로 끝남), 폴더는 이 저장소 맨 위 + `shared\audio\bgm\$0` 의 전체 경로(드라이브는 PC 마다 다르다), 파일 이름 `main.mp3`, `boss.mp3`.
- 배포까지 가려면 `/ship`.
