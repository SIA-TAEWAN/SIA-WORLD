# 시아공성전 그림 목록

그림 주소는 한 곳 `src/assets.ts`. 그림을 못 읽으면 그리는 쪽이 코드 도형(또는 앞모습 그림)으로 대신한다 — 코드 그림은 지우지 않는다.

## 빌려 쓰는 그림

| 무엇 | 파일 | 어떻게 |
|---|---|---|
| 영웅 13 옆모습 (서기 0 · 달리기 1–4 · 오름 5 · 아야 7 · 공격 8) | `shared/images/side/<id>.png` (960×384, 192px 칸) | 실행 중 전체 주소. `src/ui/hero.ts` (시아산책과 같은 코드). 오른쪽 성 편은 좌우 뒤집기. 시트를 못 읽으면 `shared/images/zodiac/full/<id>.png` 한 장 → 그것도 없으면 동그란 몸 |
| 영웅 얼굴 (덱 카드 · 고르기 · 결과) | `shared/images/zodiac/face/<id>.png` | 실행 중 전체 주소 |
| 요괴 9 · 보스 12 **앞모습** (도감 · 출전 준비 · 지도 · 메인) | `games/defense/public/art/e-<id>.png` · `b-<id>.png` (시아디펜스) | 빌드 때 `import.meta.glob ?url` (`foeUrl`). 싸움터에서는 아래 옆모습을 쓰고, 옆모습이 없을 때만 이 그림을 뒤집어 쓴다 |
| 지역 배경 12 | `shared/images/regions/r01~r12.webp` | 길 뒤 시차 배경 (0.45배), 그림의 땅 띠를 길 높이에 맞춘다. 대전 · AI 연습은 씨앗으로 고른 지역 |

## 전용 그림 (SpriteCook, 2026-12-17 — REDRAW-QUEUE 22)

`src/art/*.webp` (빌드 때 `import.meta.glob ?url` → `artUrl(name)` / `foeSideUrl(id, boss)`, 모두 약 1 MB). asset id 는 `spritecook-assets.json`, 원본 PNG 는 `art/siege/raw/` (git 에 없음), 자르기 · 줄이기는 `python art/siege/build.py` (저장소 맨 위에서, Pillow + numpy).

| 무엇 | 파일 | 쓰는 곳 · 못 읽으면 |
|---|---|---|
| 십이지 성 × 부서짐 4단계 (멀쩡 · 금 감 · 반쯤 무너짐 · 무너진 터) | `castle-a-0..3` (파란 지붕 = 화면 왼쪽 편) · `castle-b-0..3` (같은 그림의 지붕 · 깃발 색상만 빨강 = 오른쪽 편). 판 480×600, 성문이 오른쪽, 아래 가운데 | `draw.ts` `drawCastleArt` (256×320 으로, 오른쪽 성은 뒤집기, 맞으면 흰 실루엣 번쩍 · 2단계부터 연기). 못 읽으면 `drawCastle` 의 코드 성 |
| 요괴 성 × 4단계 | `castle-y-0..3` (보라 지붕 · 빨간 뿔 · 노란 눈 창 · 송곳니 성문). 2단계(`castle-y-1`)의 지붕 해골(살짝 기울임) · 오른쪽 등불은 1단계 그림에서 옮겨 붙인 것 — `python art/siege/build3.py` (2026-12-18, 크레딧 0. `build.py` 를 다시 돌리면 그 뒤에 이것도 다시) | 같은 함수 |
| 보스 성 성문 부적 · 결계 | `seal` (200×200, 글자 아닌 무늬) | 보스를 쓰러뜨릴 때까지 성문 위에서 깜빡임. 못 읽으면 보라 고리 |
| 기운 단지 5단계 | `jar-1..5` (160×160, 단계가 오를수록 커지고 금테 · 보석 · 빛) | `battle.ts` 단지 버튼 아이콘 (단계가 바뀌면 그림도 바뀜). 못 읽으면 `JAR_SVG` |
| 천둥 북 | `drum` (160×160) | 북 버튼 아이콘. 못 읽으면 `DRUM_SVG` |
| 번개 3종 | `bolt-1..3` (160×400) | 북을 치면 pixelfx `bolt` 6줄 사이사이에 한 줄 걸러 그림 번개 (pixelfx 가 없으면 줄마다). 못 읽으면 예전 코드 번개 줄 |
| 덱 카드 틀 | `card-frame` (240×292, 금테 + 구름 무늬 모서리) | `style.css` `.card` 배경 (CSS 외곽선 · 비용 알약 · 키 배지는 그대로). 못 읽으면 크림 판 색 |
| 요괴 9 · 보스 12 **옆모습** (오른쪽 보기, 디펜스 그림과 같은 모습) | `side/e-<id>` (224×224) · `side/b-<id>` (384×384), 아래 가운데 | 싸움터 (`foeSideUrl`): 걸을 때 통통 · 공격할 때 납작 · 맞으면 하얗게는 코드 그대로. 못 읽으면 디펜스 앞모습 |
| 로비 카드 | `shared/images/card-siege.png` · `.webp` (640×400, 글자 없음) | 로비 |

## 전용 그림 2차 (SpriteCook, 2026-12-18 — 투사체 · 땅 띠)

`src/art/p-*.webp` · `ground-r01..r12.webp` (합쳐 약 300 KB). 원본 `art/siege/raw/shots.png` · `ground.png` (git 에 없음), 만들기 `python art/siege/build2.py` (1차 `build.py` 와 따로 돈다).

| 무엇 | 파일 | 쓰는 곳 · 못 읽으면 |
|---|---|---|
| 투사체 9 + 닿는 불꽃 (모두 **오른쪽으로 날아가는** 그림, 긴 변 128) | `p-cake` 토끼 달떡 · `p-venom` 뱀 독 · `p-wool` 양 털뭉치 · `p-arrow` 성 화살 · `p-arrow-y` 요괴 성 뼈 화살 · `p-water` 물귀신 물방울 · `p-fox` 여우불 · `p-spirit` 원혼 구슬 · `p-dragon` 용 빛 구슬 · `p-spark` 불꽃 | `draw.ts` `SHOT_ART` (종류 → 그림 · 폭 · 도는지 / 기우는지) + `drawShots`: 왼쪽으로 쏘면 뒤집고, 달떡 · 털뭉치는 돌고 나머지는 날아가는 기울기만큼 기운다. 용은 빛 구슬이 앞서 달리고 뒤에 빛줄기(코드 선)가 남는다. 닿은 자리에 불꽃 0.13초. 못 읽으면 예전 코드 원 · 선 |
| 땅 띠 (지역 12, 좌우로 이어짐, 약 1101×241 = 화면 기준의 2배) | `ground-r01..r12` — 바탕 4종: 풀밭(r01 · 02 · 03 · 04 · 05 · 07) · 돌길(r06 · 09 · 10 · 11) · 구름(r08) · 모래(r12), 지역 배경 아래쪽 땅 색에 맞춰 색을 옮긴 것 | `draw.ts` `drawGround`: 띠 윗줄 = 발끝보다 24 위 (`GROUND_TOP`, 유닛 · 성이 윗면 안쪽에 선다), 그림 위 17.6 (`GROUND_HEAD`) 은 풀 포기가 배경 위로 올라오는 자리. 띠 아래는 `LOOK[지역].under` 색 (build2.py 가 출력). 못 읽으면 예전 코드 띠 |

지역 배경을 바꾸거나 띠를 다시 그리면 `build2.py` 를 다시 돌리고 출력된 `under` 색을 `draw.ts` `LOOK` 에 붙여 넣는다.

## 화면 맞춤 (2026-12-18)

- 성 부서짐 단계마다 그림 폭이 다르다 (요괴 성 3 · 4단계는 훨씬 좁다) → `assets.ts` `frontPad` 로 성문 쪽 끝을 멀쩡한 성에 맞춰 그린다 (단계가 바뀔 때 성문이 옆으로 튀지 않게).
- 영웅의 편 표시는 발밑 막대 대신 그림자 둘레의 편 색 고리.
- 보스 그림은 모두 같은 네모 칸(384)에 꽉 차게 구워져 있어 깃털 투구 · 갓이 높은 수문장 대장 · 저승사자는 몸이 작게 보였다 → `draw.ts` `BOSS_SCALE` (수문장 대장 1.12 · 저승사자 1.18) 로 그릴 때만 키운다 (발끝은 그대로 땅에, 규칙 · 판정과 무관).

## pixelfx 효과 (2026-12-08)

- 그림: `shared/images/pixelfx/<이름>.webp` — pixelfx (MIT, © Patch · Hugo Duprez, https://github.com/patch-gg/pixelfx, 라이선스 `shared/images/pixelfx/LICENSE.txt`) 의 효과를 `art/pixelfx/build.py` 로 구운 것. 원본 id 는 `shared/pixelfx-pack.js` 의 `src`.
- 재생: `shared/pixelfx.js` (`src/ui/draw.ts`). 화면 그리기에만 쓰고 규칙 · 서버 검증과는 무관. 그림을 못 읽으면 효과만 빠지고 원래 코드 효과는 그대로.
- 쓰는 곳: 천둥 북 번개 `bolt` 6줄 (못 읽으면 예전 코드 번개), 근접 맞음 `hit`, 쓰러짐 `poof`, 성 큰 피해 `boom`, 얼음 `frost`, 땅울림 `blunt` (한 번에 36개까지).

## 판본 2 그림 (2026-12-23 — 코드 그림, SpriteCook 다시 그리기 후보)

새 그림 파일은 없다. 모두 코드로 그렸고, 나중에 SpriteCook 으로 다시 그릴 후보다.

| 무엇 | 어디 | 메모 |
|---|---|---|
| 얼음 종 · 보급 나팔 단추 그림 | `src/ui/battle.ts` `BELL_SVG` · `HORN_SVG` (48×48 SVG, 천둥 북은 기존 `drum.webp`) | 출전 준비 · 대기실의 고르기 단추는 이모지 🥁 🔔 📯 |
| 얼음 종 효과 | `src/ui/draw.ts` `case 'skill'` — 내 성 앞 5곳에 얼음색 고리 + pixelfx `frost`, 약한 흔들림 | pixelfx 그림을 못 읽으면 고리만 |
| 보급 나팔 효과 | 같은 곳 — 내 성 위에 금색 고리 3개 + '기운 +35' 글자 | |
| 금지된 카드 | `src/style.css` `.card.banned` (회색 + 🚫 + '금지'), 밴 창 `.bancard` | 영웅 얼굴은 기존 `faceUrl` |
| 다시 보기 표시 | `#repTag` (분홍 알약 '🎬 다시 보기'), `#repExit` | |
