# 오픈빌리지 추가 개발 계획 (2026-12-23 개발 끝)

**1 ~ 3단계를 모두 만들었다 (2026-12-23, 추천값 그대로).** 지금 동작은 `CLAUDE.md` 의 'Fun features' 와 `PRD.md` 13장이 기준이고, 아래는 그때의 계획 기록이다.
같이 만든 것: 다른 게임 트로피 장식 4종 (시아피구 우승컵 · 시아공성전 깃발), 지도에서 걸어 다니는 주민.

계획과 다르게 한 것:
- 복수 서리는 따로 고르지 않는다 — 복수 기회가 있는 이웃에게 서리할 때, 하루 횟수 제한에 걸릴 때에만 저절로 쓴다 (안 걸리면 기회가 남는다).
- 수배는 지난 주 서리를 2번 넘게 한 1위만. 수배된 사람의 건물은 서리 비율이 2배 (최대 100%).
- 함께 짓는 랜드마크는 종류를 고르지 않고 '마을 축제탑' 하나 (3×3, 마을 것). 다 지으면 7일 뒤 다음 탑이 시작된다.
- 하루 이벤트의 위치는 서버가 확인하지 않는다 (지도에서 찾아 누르는 것은 화면의 일). 이웃 순위는 화면에서만 계산한다 (서버 변경 없음).
- 이번 주 서리왕 · 잡기왕은 랭킹 창 오픈빌리지 탭의 모드로만 있고 전체랭킹에는 넣지 않았다.
- 새 기능은 해피코인을 주지도 쓰지도 않는다 (해피코인 1개 = 100원).

---

2026-12-07 주인이 고른 추가 기능. 숫자는 추천값.
배경: 시아마을에서 서리를 가장 즐거워했다 → 서리를 '주고받는 놀이'로 키우는 것이 1단계.

모든 규칙은 지금처럼 `supabase/functions/_shared/openvillage/` 한 곳에만 쓴다 (`rules.ts` 동작 · `data.ts` 숫자 · `action.ts` 액션 표 · `state-json.ts` 저장 모양).
다른 사람에게 생기는 일은 지금처럼 `World.mail[그 사람]` 으로 보내고, 그 사람의 다음 `settle` 에서 Profile 로 옮긴다 (남의 Profile 은 직접 못 고친다).
새 필드는 모두 `cleanWorld` / `cleanProfile` 에서 기본값을 채워 **옛 저장본이 그대로 열리게** 한다 → SQL 표는 바꾸지 않는다 (랭킹 뷰만 새로).

---

## 공통 바탕: 이번 주 기록 `World.week` (1 · 2단계가 같이 쓴다)

```ts
// rules.ts
interface Week { key: number; seori: Record<string, number>; caught: Record<string, number>; robbed: Record<string, number> }
World.week: Week   // key = KST 주 번호 (월요일 시작) — data.ts 에 kstWeek(t) 추가
```
- `settle` 맨 앞에서 `key` 가 이번 주와 다르면: 지난 주 `seori` 1위를 `World.wanted = { uid, key }` 로 남기고(2단계 수배판) `week` 를 비운다.
- 서리 성공 → `seori[도둑]++`, `robbed[주인]++` · 현장 잡기 → `caught[주인]++`.
- 크기: 사람 수만큼만 (주마다 비움).

---

## 1단계 — 서리를 주고받게 (PR 하나)

### 1-1. 현장 잡기 (서리는 30초 걸린다)
- `data.ts` CONST: `heist_ms: 30_000`, `catch_fine_pct: 50`.
- `Placed.heist?: { by: string; at: number; n: number; res: Res }` — 지금 서리하는 중.
- `seori()` 를 **시작**으로 바꾼다: 검사(지금 것 그대로) → 가져갈 양 `n` 을 지금 계산해 `b.heist` 에 적고 `taken += n` (다른 사람이 같이 못 털게), `seoriN++` · `seoriDone` 추가. 아직 아무에게도 주지 않는다. 답: `{ n, res, pct, until: t + heist_ms }`.
- `finishHeists(w, t)` (finishJobs 처럼 **누구의 settle 에서나** 돈다): `at + heist_ms <= t` 인 heist →
  도둑에게 mail `{ money|wood|stone: n, text: '서리 성공! …' }`, 주인에게 mail `{ by: 도둑, text: '…서리당했어요', revenge: true }`, `week` 기록, `delete b.heist`.
- 새 액션 `catch(id)` (주인만, heist 가 끝나기 전): `taken -= n`, `delete b.heist`, 주인 `money += 벌금`(= n × 50%, 돈으로 환산: 목재 · 돌은 1개 = 10원),
  도둑에게 mail `{ money: -벌금, text: '서리하다 붙잡혔어요! 벌금 …' }` (settle 에서 0 아래로 안 내려가게 자르기), `caught[주인]++`.
- 실시간 알림: 도둑 화면이 서리 시작 뒤 로비 채널(`openvillage-lobby`, `src/net/lobby.ts`)에 broadcast `{ type: 'heist', owner, item, until }`.
  주인이 접속해 있으면 화면 위에 **"🚨 ○○이(가) 내 논밭을 털고 있어요! [잡으러 가기] (27초)"** → 누르면 그 건물로 이동 + `catch`. broadcast 는 알림일 뿐, 판단은 서버(`catch` 가 heist 시각으로 확인).
- 지도: heist 중인 건물에 도둑 아이콘 + 남은 초 (art.ts 코드 그림, ASSETS.md 에 추가).

### 1-2. 복수 서리
- `Mail.revenge?: true` → settle 이 받으면 `Profile.revenge[도둑] = t + 24h` (`Profile.revenge: Record<string, number>`, 지난 것은 settle 에서 지움).
- `seori(s, id, t, sameNet, { revenge: true })`: `revenge[b.o] > t` 이면 **하루 3번 · 같은 이웃 하루 한 번 · 신규 보호(상대가 도둑이었으므로 이미 지남)** 검사를 건너뛴다. 방어(허수아비 · CCTV · 희귀 주민)와 '털린 건물 다시 못 텀'은 그대로. 쓰면 `delete revenge[b.o]` (한 번).
- 소식판: 서리당함 소식에 **[복수하기]** — 그 도둑의 건물 중 지금 쌓인 것이 가장 많은 곳으로 이동 (`pendingOf` 최대).

### 1-3. 서리 왕 · 내 땅 표시
- 랭킹 탭 `openvillage` 에 판 2개 추가 (`shared/ranking-dialog.js` 의 `getOpenVillageRanking` / `showOpenVillage` / `BOARDS`): **이번 주 서리왕**(`week.seori`) · **이번 주 잡기왕**(`week.caught`).
  새 마이그레이션 `node scripts/new-migration.mjs ov_week_ranking`: 뷰 `ov_week_seori` · `ov_week_caught` = `ov_world.state->'week'` 를 `jsonb_each` 로 펼쳐 profiles 닉네임과 잇기 (anon · authenticated select, 폐가 3일 빼기는 ov_ranking 과 같게).
- 내 건물 창 · 이웃 창에 "이번 주 3번 털림 · 2번 잡음" (week 에서 바로).

### 1단계 시험 (`games/openvillage/tests/rules.test.ts`)
서리 시작 → 30초 전엔 아무도 안 받음 → 30초 뒤 누구의 settle 이든 도둑 mail · 주인 mail · week 기록 / 그 사이 주인 catch → 벌금 · 도둑 mail 음수 · 0 아래로 안 감 / heist 중 다른 사람 서리 = already taken /
복수: 하루 3번 다 써도 됨 · 24시간 뒤 · 두 번째는 막힘 / 주가 바뀌면 week 비움 · wanted 남김 / 옛 저장본(heist · revenge · week 없음)이 cleanWorld/cleanProfile 로 열림.
PGlite: 새 뷰 두 개 (20261205062107 때처럼 `/tmp` 스크립트로).

---

## 2단계 — 이웃끼리 얽히게 (PR 하나)

### 2-1. 흔적 남기기 (하트 · 낙서)
- `Placed.marks?: { by: string; k: 'heart' | 'doodle'; t: number }[]` (건물마다 최대 3, 같은 사람은 건물당 하나).
- 액션 `mark(id, k)`: 남의 건물만, 하루 5번 (`Profile.markN`), 같은 기기 계정 막기(sameNet). 주인에게 mail 소식 "💗 ○○이(가) 하트를 남겼어요".
- 하트: 그 건물 수입 +2% (하트 수만큼, 최대 3 → +6%) — `rateOf` 맨 끝에 곱. 7일 지나면 저절로 사라짐 (settle).
- 낙서: 꾸밈만 (건물 위에 코드로 그린 낙서 — 그림 3종, ASSETS.md). 주인이 액션 `wipe(id)` 로 지운다 (하트는 안 지워짐).

### 2-2. 함께 짓는 랜드마크 (마을 축제탑)
- `World.coop?: { id; x; y; need: Spent; got: Spent; donors: Record<string, number>; start: number }` — 한 번에 하나.
- 시작: 마을 땅 사용률이 50% 넘고 coop 가 없으면 settle 이 땅 가운데에서 가장 가까운 빈 3×3 칸을 잡아 시작 (그 칸은 '공사 중' 표시 · 아무도 못 지음).
  필요: 돈 200,000 · 목재 1,500 · 돌 1,500 (혼자는 어렵게).
- 액션 `donate(kind, n)`: 내 것에서 뺀다. `donors[me]` += 돈 환산값 (목재 · 돌 1 = 10원).
- 다 모이면: `items` 에 주인 `'*'`(마을 것 — 철거 · 서리 · 폐가 대상 아님, `ageOf` · `other()` 에서 '*' 제외) 인 `festival` 건물 3×3 를 놓고,
  기부자마다 mail `dev: 기부 비율 × 60` (최소 1) + 소식. 건물 창에 기부자 이름 목록(많이 낸 순). 그 뒤 다음 coop 은 7일 뒤부터.
- `data.ts` 에 `festival` 정의 (kind 'public', size 3, 근처 2칸 가게 +10%). 그림은 코드 (ASSETS.md).

### 2-3. 도둑 수배판
- `World.wanted = { uid, key }` (공통 바탕에서 매주 정함 = 지난 주 서리왕).
- 수배된 사람의 건물을 서리하면 가져가는 양 2배 (`seoriPctOf` 결과 × 2, 최대 100%). 수배된 사람은 자기가 서리할 때 표시가 뜬다.
- 화면: 지도 위 '📜 수배' 버튼 → 수배 전단(닉네임 · 지난 주 서리 수 · [그 집 보러 가기]). 수배된 사람 건물 지붕에 📜 표시.

### 2단계 시험
하트 수입 +2% · 최대 3 · 7일 / 같은 사람 두 번 막힘 / 낙서 wipe / coop 시작 위치 · 기부 · 완성 시 dev mail 비율 · '*' 건물은 철거 · 서리 불가 / 수배 2배 · 주가 바뀌면 다음 수배.

---

## 3단계 — 매일 들어올 이유 (PR 하나)

### 3-1. 마을 이벤트 (하루 한 번)
- `World.event?: { day: number; k: 'gold' | 'merchant'; x: number; y: number; by?: string }`.
- 하루가 바뀐 뒤 첫 settle 이 정한다: 종류 · 위치 = 그날 날짜로 만든 씨앗(`kstDay` → 간단한 정수 해시, Math.random 안 씀)으로 빈 칸 하나. 한국 시간 낮 12시 ~ 자정에만 보인다.
- **황금 작물** (`gold`): 액션 `grab()` — 먼저 누른 한 사람이 돈 = 내 단계 기준 (농촌 2,000 · 도심 6,000 · 미래 20,000). 다른 사람은 '이미 누가 가져갔어요 (○○)'.
- **떠돌이 상인** (`merchant`): 하루 동안 누구나 한 번씩 `trade(kind)` — 목재 ↔ 돌 1:1 교환 50개까지, 또는 돈으로 목재 · 돌 20% 싸게 100개까지.
- 지도에 반짝이는 표시 + HUD 에 "✨ 오늘 마을 어딘가에 황금 작물이!" (위치는 지도에서 찾아야 함 — 화면을 둘러보는 재미).

### 3-2. 이웃 순위
- 서버 변경 없음 (화면만): 내 건물에서 10칸 안에 건물이 있는 사람들 = 이웃. 이웃별 '땅 위 발전도' = World.items 의 dev 합 (keep 제외 — 화면에 "땅 위 기준" 표기).
- HUD 메뉴 '🏘️ 이웃' → 나 포함 순위 목록 · 이웃 건물로 이동.

### 3단계 시험
같은 날 같은 위치(씨앗) · 빈 칸만 · 먼저 grab 한 사람만 / 상인 하루 한 번 · 한도 / 낮 12시 전엔 grab 막힘.

---

## 단계마다 할 일 (공통)
- `action.ts` 액션 표에 새 액션 + 인자 검사, `src/net/api.ts` `reasonText` 에 새 거절 이유 한국어.
- 로컬 모드(`?local=1`): 봇 이웃이 가끔 내 건물을 서리하게 해 현장 잡기를 시험할 수 있게 (bot1 이 5분마다).
- `games/openvillage/CLAUDE.md` · `ASSETS.md`(새 코드 그림) · `PRD.md` 에 반영, E2E 시작 경로가 바뀌면 `e2e/tests/games.ts`.
- 시험: vitest · build · `bash scripts/check-shared.sh` · deno check `openvillage-action` · (뷰가 있으면) PGlite.
- 각 단계 PR → CI 초록 → 머지 → 배포 `migrate` 확인 (루트 CLAUDE.md 대로).
