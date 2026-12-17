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
| 요괴 성 × 4단계 | `castle-y-0..3` (보라 지붕 · 빨간 뿔 · 노란 눈 창 · 송곳니 성문) | 같은 함수 |
| 보스 성 성문 부적 · 결계 | `seal` (200×200, 글자 아닌 무늬) | 보스를 쓰러뜨릴 때까지 성문 위에서 깜빡임. 못 읽으면 보라 고리 |
| 기운 단지 5단계 | `jar-1..5` (160×160, 단계가 오를수록 커지고 금테 · 보석 · 빛) | `battle.ts` 단지 버튼 아이콘 (단계가 바뀌면 그림도 바뀜). 못 읽으면 `JAR_SVG` |
| 천둥 북 | `drum` (160×160) | 북 버튼 아이콘. 못 읽으면 `DRUM_SVG` |
| 번개 3종 | `bolt-1..3` (160×400) | 북을 치면 pixelfx `bolt` 6줄 사이사이에 한 줄 걸러 그림 번개 (pixelfx 가 없으면 줄마다). 못 읽으면 예전 코드 번개 줄 |
| 덱 카드 틀 | `card-frame` (240×292, 금테 + 구름 무늬 모서리) | `style.css` `.card` 배경 (CSS 외곽선 · 비용 알약 · 키 배지는 그대로). 못 읽으면 크림 판 색 |
| 요괴 9 · 보스 12 **옆모습** (오른쪽 보기, 디펜스 그림과 같은 모습) | `side/e-<id>` (224×224) · `side/b-<id>` (384×384), 아래 가운데 | 싸움터 (`foeSideUrl`): 걸을 때 통통 · 공격할 때 납작 · 맞으면 하얗게는 코드 그대로. 못 읽으면 디펜스 앞모습 |
| 로비 카드 | `shared/images/card-siege.png` · `.webp` (640×400, 글자 없음) | 로비 |

## 아직 코드 그림인 것

| 무엇 | 지금 (코드) | 바라는 그림 |
|---|---|---|
| 투사체 | 캔버스 원 · 선: 토끼 달떡(크림 원, 포물선), 용 광선(노랑 + 흰 심), 뱀 독(초록), 양 털(흰), 성 화살, 물귀신 물방울, 여우불, 원혼 구슬 | 시아디펜스 `p-cake` · `p-venom` 등 같은 결의 투사체 |
| 땅 띠 | 지역별 풀 색 + 흙길 + 점선 무늬 | 지역 4종 땅 타일 (좌우 이어짐) |

## pixelfx 효과 (2026-12-08)

- 그림: `shared/images/pixelfx/<이름>.webp` — pixelfx (MIT, © Patch · Hugo Duprez, https://github.com/patch-gg/pixelfx, 라이선스 `shared/images/pixelfx/LICENSE.txt`) 의 효과를 `art/pixelfx/build.py` 로 구운 것. 원본 id 는 `shared/pixelfx-pack.js` 의 `src`.
- 재생: `shared/pixelfx.js` (`src/ui/draw.ts`). 화면 그리기에만 쓰고 규칙 · 서버 검증과는 무관. 그림을 못 읽으면 효과만 빠지고 원래 코드 효과는 그대로.
- 쓰는 곳: 천둥 북 번개 `bolt` 6줄 (못 읽으면 예전 코드 번개), 근접 맞음 `hit`, 쓰러짐 `poof`, 성 큰 피해 `boom`, 얼음 `frost`, 땅울림 `blunt` (한 번에 36개까지).
