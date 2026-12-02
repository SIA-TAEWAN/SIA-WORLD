# 시아산책 그림 (ASSETS)

지금은 새로 그린 그림이 없다. 모두 다른 게임의 그림을 빌드할 때 가져온다 (`src/assets.ts`, `import.meta.glob(..., { query: '?url' })` — 복사하지 않음).
그림을 못 읽으면 그리는 쪽(`src/ui/scene.ts` · `hero.ts`)이 코드 도형으로 대신한다. 땅 · 연못 · 울타리 · 북 · 덩굴 · 발판 · 주머니 · 금주머니 · 결승 아치 · 언덕은 처음부터 코드로 그린다.

## SpriteCook 으로 바꿀 때

새 그림을 `public/art/` 에 넣고 `src/assets.ts` 의 그 이름 주소만 바꾼다. 화면 코드는 이름으로만 부른다.

| 이름 (`assets.ts`) | 지금 쓰는 그림 | 쓰는 곳 | 바꿀 그림 (제안) |
|---|---|---|---|
| `heroUrl(id)` 13종 | `games/twelve/public/art/hero-<id>.png` (960×576, 5×3칸 192px, 둘째 줄 오른쪽 옆모습: 걷기 0~2 · 팔 3 · 몸 말기 4) | 달리기 · 점프 · 덩굴 · 넘어짐 · 결승 | 옆모습 달리기 4칸 + 점프(오름 · 내림) + 매달리기 + 넘어짐, 같은 칸 규격 |
| `yokaiUrl(k)` 12종 | `games/twelve/public/art/e-*.png` (wisp · imp · spirit · fox · bamboo · water · skeleton · club · toad · shade · acorn · bomber) | 지역별 꼬마 요괴 | 지역마다 산책길 요괴 옆모습 2칸 |
| `bgUrl('vb0')` 1 · 11지역 | `games/volleyball/public/art/bg-0.webp` (아래쪽 띠만, `BG_CROP`) | 들판 마을 · 밤의 공원 | 가로 배경 12장 (지역마다 1장, 2:1 이상, 땅은 비워 두기) |
| `bgUrl('target')` 2지역 | `games/tank/public/bg/target.jpg` | 논밭 | 〃 |
| `bgUrl('bamboo')` 3지역 | `games/finger/public/art/bg-bamboo.png` (480×270, 흐림) | 대나무숲 | 〃 |
| `bgUrl('valley')` 4 · 7지역 | `games/tank/public/bg/valley.jpg` (+ 색) | 달빛 언덕 · 넓은 초원 | 〃 |
| `bgUrl('garden')` 5지역 | `games/pang/public/art/maps/ch01.webp` | 연못 정원 | 〃 |
| `bgUrl('ledge')` 6지역 | `games/tank/public/bg/ledge.jpg` | 바위 계곡 | 〃 |
| `bgUrl('sky')` 8지역 | `games/tank/public/bg/sky.jpg` | 구름 목장 | 〃 |
| `bgUrl('tower')` 9지역 | `games/finger/public/art/bg-tower.png` (480×270, 흐림) | 산속 사원 | 〃 |
| `bgUrl('vb1')` 10지역 | `games/volleyball/public/art/bg-1.webp` | 장터 지붕 | 〃 |
| `bgUrl('vb2')` 12지역 | `games/volleyball/public/art/bg-2.webp` | 축제 광장 | 〃 |
| `propUrl('goalFlag')` | `games/running/public/art/flag.png` | 결승 깃발 | 결승 아치 + 깃발 |
| `propUrl('log')` | `games/running/public/art/log.png` | 굴러오는 통나무 · 공 | 통나무 · 공 굴러가는 그림 |
| `propUrl('bell')` | `games/defense/public/art/fx-bell.png` | 방울(잠깐 무적) | 산책 방울 |
| `propUrl('clock')` | `games/ace/public/art/item-clock.png` | 모래시계(시간 +) | 모래시계 |
| `fullUrl` · `faceUrl` | `shared/images/zodiac/full|face/<id>.png` (실행 중 주소) | 친구 고르기 · 지도 얼굴 | 그대로 |
| 로비 카드 | `shared/images/card-walk.png` = `scripts/card.html` 로 놀이 화면을 찍음 | 로비 | SpriteCook 카드 그림 640×400 |
