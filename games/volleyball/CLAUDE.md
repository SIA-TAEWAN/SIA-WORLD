# 시아배구 (games/volleyball)

1:1 실시간 배구 (3점 선승). Phaser 3 화면, Supabase Realtime 방(Presence · Broadcast), 방장(왼쪽) 기기가 공 물리 · 점수를 계산하는 고정 틱(60Hz) 시뮬레이션. 규칙 · 화면 사양은 `PRD.md`, 그림은 `ASSETS.md`.

## 구조

- **경기장 · 공 빠르기 (규칙 판본 4, `20261213011316_volleyball_low_court.sql`, 2026-12-13 주인 요청 "공속도 살짝 느리게 / 맵 높이 절반")**: '맵 높이' = 경기장(`COURT_H`, 하늘 공간) 840 → **420** (바닥 `FLOOR_Y` 776 → 356, 천장 그대로 16). 공 · 캐릭터 · 네트의 그림 크기는 그대로이고 **세로 움직임만 납작하게** 했다: `BALL_VY_SCALE` 0.45 — 캐릭터 · 네트 윗면에 튈 때와 속도 상한(`ballSpeed`)은 세로 속도를 ÷0.45 로 펴서(판본 3의 높은 경기장 기준) 계산하고 결과의 세로에 다시 ×0.45 → 머리의 같은 자리에 맞으면 판본 3과 같은 가로 궤적, 높이만 절반쯤. 빠르기 `BALL_PACE` 0.88 (모든 공 속도 ×0.88, 중력 ×0.88² → 궤적은 같고 시간이 약 14% 길다). 수치(이전 → 이후): 공 중력 0.45 → 0.157 · 최소 튕김 11 → 9.7 · 상한 20 → 17.6 (가속 30 → 26.4, `ballSpeed` 기준) · 네트 200 → 120 · 점프 14/0.8 (약 130) → 6.5/0.38 (약 59) · 서브 높이 바닥에서 446 → 254 · 캐릭터 이동 5 → 4.5 · 서버 움직임 검사 `verify.ts RISE_MAX` 135 → 70 · 받은 캐릭터 값 `net.ts cleanPlayer` 높이 한도 200 → 100, 위로 속도 -14 → `-JUMP_SPEED`. 높은 공은 천장에 자주 튄다 (AI 끼리 한 점에 약 1~4번). 화면: `.court` 720/420 비율로 점수판과 조작 판(높이 400u) 사이 가운데, 배경 그림은 예전 720×840 그대로 땅 윗선을 맞춰 위를 자른다(`backdrop.ts BG_OFF`), 컷인 글씨 150 → 100u. **경기 길이** (후속 요청 "경기 길이 조금 줄여줘"): 이동 5 · AI 가 `leadOf` 를 다 쓰던 첫 판본 4 는 decent 봇과 한 경기 153초 · AI 끼리 한 점 35초 — 랠리 가속을 앞당기기(7초), 점프 타격 세게, 네트 높이기, 치는 힘 더하기는 거의 줄지 않았다(받는 쪽이 공을 거의 다 받아 내서). 그래서 캐릭터 이동을 공처럼 약 10% 줄이고(4.5) AI 는 비스듬한 공을 절반만 앞질러 선다(`AiOptions.leadKeep` 0.5). 측정 (`npm run novice -- 200`, 판본 3 → 4): novice 승률 7.0% → 20.0% · clumsy 2.5% → 2.5% · decent 81.5% → 87.5%, 한 경기 decent 79초 → 111초 · novice 31초 → 78초, AI 끼리 한 점 13.7초 → 22.3초 (천장 1.7번/점). `npm run duel -- 100`: 99% · 87% · 22% · 35% (판본 3: 94 · 82 · 18 · 79). 판본 숫자는 4 그대로.
- 물리 · AI는 한 번만: `supabase/functions/_shared/volleyball/` (`constants` · `rng` · `sim` · `ai` · `net` 패킷 양자화 · `verify` 다시 돌려 보기 · `finish` 결과 정하기). `src/game/{constants,rng,sim,ai}.ts` 는 그 파일들을 다시 내보내기만 한다. Deno 규칙(`.ts` 확장자 import)이고, 기기와 Deno V8 이 같은 값을 내도록 `Math.hypot` 대신 `len()`(sqrt) — 물리에 삼각함수 · hypot 를 새로 넣지 말 것.
- AI (`_shared/volleyball/ai.ts`, 규칙 판본 2 부터 사람처럼): 공 방향이 바뀐 것을 0.15~0.25초 뒤에 알아채고 가끔(`lapseRate`) 0.08~0.2초 더 늦다 · 떨어질 곳 예측 오차 ±`error` 는 공이 다가올수록 다시 보며(8틱마다) `refineKeep` 까지 줄인다 · 가끔(`whiffRate`) 점프 때를 놓친다(`jumpShift`) · 칠 자리(`chooseAim`)는 네트를 여유 있게 넘기는 자리 중 상대가 서 있는 곳에서 먼 곳으로 떨어지는(`hitLanding`) 쪽, 바로 앞과 같은 자리는 덜 · 점수(`mood`): 앞서면 안전하게, 뒤지거나 상대 매치 포인트면 욕심 · 성격 `personaOf(seed)` (신중형 · 공격형 · 변칙형, AI 난수를 쓰지 않는다) · 비스듬히 내려오는 공 앞지르기(규칙 4, `leadOf` × `leadKeep` 0.5: 머리 높이에서 이번 자리로 실제 닿는 높이까지 공이 가로로 더 가는 만큼의 절반을 옮겨 선다 — 하나도 없으면 오차 없는 AI 도 공을 자주 흘리고, 다 쓰면 경기가 너무 길다) · 점프 높이 범위 `jumpDyMin/Max` 78~110 (판본 3: 100~170) · 첫 점 봐주기(규칙 3, `mercyReact` · `mercyError`): 상대가 0점이고 AI 가 앞서면(1:0 · 2:0) 0.3초 더 늦게 알아채고 오차 4배, 욕심 없이 높게 상대 쪽으로 넘긴다 — 상대가 한 점 내면 평소대로라 승률은 그대로(`npm run novice`: 서툰 사람 봇 novice 0점 판 53% → 32%, 승률 10.3% → 10.0%, decent 81.7% → 83.0%). 모두 AI 씨앗의 난수만 쓰므로 서버 `replayAi` 가 같은 수를 둔다. AI 가 고르는 수가 바뀌면 `VOLLEY_RULES` + SQL `_volleyball_rules()` 를 올린다 (마지막: `20261213011316_volleyball_low_court.sql`, 4). 사람 흉내 봇(`tests/helpers.ts chaser` · `tools/ai-duel.ts` · `tools/novice.ts`)의 점프 높이도 판본 4 에 맞춰 줄였다. 강도 비교: `OLD=<예전 ai.ts 복사본> PROXY=old npm run duel -- 200` (사람 흉내 상대 4종 · 예전 AI 승률).
- `src/match/online.ts` (`OnlineMatch`): 방장 = `hostTick` 에서 자기 조작 + 상대 패킷(`normPacket` 으로 1/64px 양자화)으로 한 틱. 상대 = 예측 · 보정. 서버에 올릴 몫(`part()`)을 모은다:
  - 방장 몫 `HostPart { inp: (틱, 조작비트)…, sw: (틱, 상대 패킷 seq)…, pk: 쓴 패킷, end, take?, left?, oppWins?, sc? }`
  - 상대 몫 `GuestPart { pk: 보낸 패킷 전부, sn: 받은 스냅샷 (틱, 공 x·y ×64, 점수) 12틱마다 + 점수 바뀔 때, … }`
  - `taken` 을 받으면 화면은 예전처럼 물러나지만, 서버에 '내가 나갔다'(`left`)는 **내 쪽 연결이 최근 30초 안에 끊겼을 때만**(`ownTrouble`) 알린다.
- `src/net/room.ts`: 둘 다 준비되면 Presence 가 먼저인 기기가 `volleyball_open` 을 부른다. 서버가 'opponent hosts' 면 상대의 시작 알림을 기다린다. 시작 알림에는 서버가 정한 경기 번호 · 씨앗 · 판 id.
- `src/net/record.ts` (`MatchRecorder`): 상대는 시작 때 `volleyball_join`. 끝나면(나갈 때도) `api.submit` → Edge Function `volleyball-finish`. `waiting` 이면 `volleyball_settle` 로 몇 번 더 묻는다. 못 올린 몫은 기기(`siavolley:pending2:<uid>`)에 두었다 로비에서 `settlePending` 이 다시 보낸다. 결과 화면 '기록 확인 중…'.
- AI 대전(`src/net/aiRecord.ts`, 188): `volleyball_ai_start` 가 판(056 `ai_matches`)을 열고 서버 씨앗을 준다. `showMatch` 는 카운트다운을 '1'에서 잡아 두고(`match.hold`) 씨앗이 오면 `match.reseed` (8초 안에 안 오면 기록 없는 판: `abandon`). `Match` 는 내 조작이 바뀐 틱을 모아 `aiPart()` (`AiPart { inp, end, left? }`) → `volleyball-finish { ai, part }` 가 `replayAi`(AI 난수도 `aiSeedOf(seed)`)로 다시 돌린 승패만 `ai_match_finish_verified`(187) 로 기록. [나가기]는 `left` → 패배만. 맡겨 둔 결과는 기록째(`PendingResult.part`).

## 서버 (최신 189, 규칙 판본은 20261213011316 = 4)

- 표 · 전적 · 해피코인: `034_volleyball.sql`, `036_hardening.sql`, `072_cat_versus.sql`(`_volleyball_finish`), `107_review_1125.sql`.
- `186_volleyball_verify.sql`: `volleyball_open` · `volleyball_join` (authenticated), `volleyball_part_verified` · `volleyball_record_verified` (service_role), `volleyball_settle` 은 기록 확인 (때가 지난 '사라진 사람 패'만 여기서 기록). `volleyball_begin` · `volleyball_report` 는 닫았다.
- `volleyball-finish` 의 결정 (`_shared/volleyball/finish.ts decide`): 스스로 나간 몫 → 이탈(나간 사람 패, 남은 사람 승; AI와 혼자였으면 나간 사람 패만) / 두 몫 → `replayMatch`, 어긋나면 무효 / 방장 몫만 + 방장 패 → 기록 / 한쪽 몫만 + 그 기기의 AI 가 상대를 이어받음(take; 상대 몫이면 받은 스냅샷이 그 전에 끊겼어야) → `forfeit_later`: 3분(`forfeit_sec`) 안에 사라진 쪽 몫이 안 오면 `_volleyball_settle_one` 이 사라진 사람 패 · 남은 사람 승 (점수는 이어받은 때: 방장은 `replayHostUntilTake`, 상대는 마지막 스냅샷). 정산은 두 사람의 open · join · 몫 올리기 · settle 과 누구든 open 할 때의 정리(`_volleyball_pvp_settle(null)`)에서 돈다 / 그 밖엔 기다림. 방장 기록이 경기 시작 뒤 흐른 시간 + 10초보다 길면 무효.
- `188_volleyball_ai_verify.sql`: `ai_matches.volley_seed`, `volleyball_ai_start` (authenticated, `ai_match_start` + 씨앗), `volleyball_ai_load` (service_role). `ai_match_finish` 는 아무도 못 부른다 (탱크도 187 의 검증 길). `ai_match_start` 도 `20261205064959_ai_match_start_internal.sql` 부터 기기가 직접 못 부른다 (`volleyball_ai_start` 안에서만).
- `volleyball_open` · `volleyball_ai_start` 의 마지막 정의는 `189_require_open.sql` (186 · 188 그대로 + 맨 앞 `_require_open('volleyball')`).
- 하루 미션 (`20261208070754_volleyball_missions.sql`, 표 `_shared/volleyball/missions.ts`: matches · wins · points · sweeps(3:0 승)): 서버가 정한 결과로만 센다 — 온라인 `_volleyball_finish` (072 그대로 + `_volleyball_mission`: 정상 경기는 두 사람, 이탈은 남은 사람만), AI 대전 `ai_match_finish_verified(p_user, p_id, p_won, p_stats default null)` (187 의 3인자를 지우고 4인자, 전적에 반영된 배구 판만; `volleyball-finish` 가 `decideAi` 의 다시 돌린 점수로 `matchStats` 를 보낸다, 탱크는 그대로). `_mission_const('volleyball')` 가 없으면 넘어간다. 화면 `src/ui/missions.ts`: 로비 카드 · 결과 카드(기록이 끝나면 `mission_today` 를 다시 읽어 경기 전 값과 비교 `diffMissions`) · 경기 중 '점수 내기' 알림. `?local=1` 은 끝까지 한 경기를 기기(`siavolley:missions`)에 더한다. 시험 `tests/missions.test.ts`.
- 물리를 바꿔 같은 몫이 다른 결과를 내면 `verify.ts VOLLEY_RULES` 와 SQL `_volleyball_rules()` 를 함께 올린다 (새 마이그레이션).

## 명령

```bash
npm run dev       # :5291
npm test          # vitest (verify.test.ts · verifyAi.test.ts = 다시 돌려 보기 · 지어낸 기록 거절, tests/play.ts = 두 기기 가짜 통신 경기 · AI 대전 한 판)
npm run build
npm run duel -- 200   # AI 승률표 (사람 흉내 상대 4종, 자리 반씩)
npm run novice -- 300 # 첫 판 측정: 서툰 사람 봇(novice · clumsy · decent) 대 AI 대전의 승률 · 평균 득점 · 1점 이상 낸 판 (OLD=tools/_ai_old.ts 로 예전 AI 와)
npm run pgcheck -- <pglite 설치 폴더>   # 모든 마이그레이션 + open → join → finish(다시 돌리기) → 기록 · 이탈 · 무효 · 권한 · AI 대전 (187 의 ai_match_finish_verified 가 없으면 대역을 둔다)
```

## 처음 하는 사람 (첫 3분 검토 2026-12-10)

- 로비는 [AI 대전 ▶] 이 노란 큰 버튼(왼쪽), [방 만들기] 는 흰 버튼 — 사람이 적어 혼자 들어온 친구가 빈 방에서 기다리다 나가지 않게. 빈 방 목록도 AI 대전을 권한다.
- `src/ui/coach.ts`: 첫 AI 대전 직전 한 번 '이렇게 해요' 창(`coachThen`, `siavolley:coached`; 버튼 `[data-go]` — E2E 시작 경로에 있다) · 처음 3판(`siavolley:aiPlays`)은 실점 큰 글자 아래 요령 한 줄(`missTip`) · AI 대전에 진 결과 화면은 요령 한 줄. 가만히 있으면 내 서브가 내 쪽에 떨어져 9초 만에 0:3 으로 지므로 서브 요령을 꼭 넣었다.

## 개발 URL

- `?local=1` 로그인 · Supabase 없이 (탭마다 다른 플레이어, `?name=` 이름, `?room=` 방 코드, `?lobbymax=` 로비 인원 시험, `?cat=` 고양이). 기록은 하지 않는다.
