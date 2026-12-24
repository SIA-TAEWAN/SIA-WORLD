# 오픈빌리지 그림 · 소리

그림은 세 갈래다: 다른 게임에서 가져다 쓰는 것, 이 게임의 SpriteCook 그림 (`src/art/*.webp`), 코드로 그리는 것. 그림을 못 불러오면 모두 코드 그림으로 떨어진다.

## 가져다 쓰는 그림 (새로 그리지 않음)

| 무엇 | 어디서 | 방법 |
| --- | --- | --- |
| 농촌 건물 14종 (1 · 2 · 3단계) | `games/village/public/art/b-<이름>-<단계>.png` (단계 그림이 없는 허수아비 · 우물은 1단계 그림) | `art.ts` 의 `import.meta.glob` (빌드 때 가져온다) |
| 농촌 장식 18종 | 시아마을 장식물 `b-<이름>-1.png` | 같음 |
| 몬스터 주민 (디펜스 · 서바이벌 · 카드배틀) | `games/defense/public/art/e-* · b-*`, `games/card/public/art/e-* · b-final` | 같음 (`monsterArt`) |
| 기본 주민 얼굴 (십이지 + 고양이) | `shared/images/zodiac/face/<id>.png` | 실행 중 주소 |
| 걸어 다니는 주민 | `shared/images/side/<id>.png` (192px 칸, 0 서기 · 1 ~ 4 달리기, 150ms 마다) | 실행 중 주소 (`walkers.ts`) |

던전 몬스터 주민 20종은 그림이 없어 👾 로 나온다.

## SpriteCook 그림 (`src/art/*.webp`, 189장 · 약 2.6 MB)

- 모델 `gemini-nano-banana-2.1` · 16:9 · 1K · smart_crop 끔 · 투명 배경. 시트 37장 (버린 시안 1장 포함), asset id 는 `spritecook-assets.json`.
- 화풍: 시아마을과 같은 굵은 갈색 외곽선 · 밝은 색 스티커 느낌, **정면을 보는 위에서 비스듬한 시점** (마름모 아이소메트릭 아님). 그림에 글자는 없다.
- 화풍 맞추기: 시아마을 `house2` · `market` · `hall2`, 그 뒤로는 아파트 시트 (도심) · 드론 배송센터 시트 (미래)를 `style_asset_ids` 로 넣는다.

다시 만드는 법:

1. 원본 시트를 asset id 로 받아 `art/sheets/<이름>.png` 에 둔다 (git 에 없다 — `.gitignore`).
2. `games/openvillage` 에서 `python art/build.py` → `src/art/*.webp` + `shared/images/card-openvillage.png · .webp`.
3. 시트 → 칸 이름은 `build.py` 의 `SHEET`. 그림 속 글자 지우기는 `ERASE` (식당 2단계 세로 간판).

화면은 `art.ts` 의 `import.meta.glob('../art/*.webp')` 로 읽는다 (빌드 때 해시 이름).

| 무엇 | 파일 | 크기 · 시트 | 쓰는 곳 |
| --- | --- | --- | --- |
| 도심 · 미래 건물 40종 × 3단계 | `b-<id>-1~3` | 256×352 (2×2 칸, 아래 가운데). 가로 3칸 시트 (아파트 · 오피스텔 · 카페 · 시청) 또는 3×2 시트에 건물 둘 | `buildingArt` → `drawBuilding` · `thumb` |
| 랜드마크 10종 | `b-<id>-1` | 384×448 (3×3 칸), 시트 `landA` ~ `landD` | 같음 |
| 도심 · 미래 장식 24종 | `d-<id>` | 160×224, 3×2 시트 `decoUA` · `decoUB` · `decoFA` · `decoFB` | `decoArt` → `drawDeco` · `thumb` |
| 바닥 · 도로 6종 | `f-<id>` | 96×96 무늬 (시트 `floors`). 아스팔트 점선 · 빛나는 라인 도로의 선은 이웃 칸 쪽으로 코드가 덧그린다 | `drawRoad` · `thumb` |
| 공사 터 1칸 · 2×2 · 3×3 | `site-1` · `site-2` · `site-3` | 폭 160 · 256 · 384 (`misc` · `landD`). '공사 중' 꼬리표는 코드 | `drawSite` |
| 강화 비계 · 망치 | `fx-scaffold` · `fx-hammer` | 폭 256 · 96×96 (`misc`) | `drawScaffold` |
| 폐가 덮개 | `ruin-vines` · `ruin-boards` · `ruin-web` | 폭 160 (`misc`). 회색 필터 위에 얹고 '폐가' 글자는 코드 | `drawCracks` |
| 알바 주문 음식 12 | `food-0` ~ `food-11` | 96×96, 4×3 시트 `foods`. 순서 = `minigames.ts` 의 `FOODS` | `ico()` (못 불러오면 이모지) |
| 알바 계산대 물건 8 · 상자 | `goods-0` ~ `goods-7` · `box` | 96×96, 3×3 시트 `goods`. 순서 = `GOODS` | `ico(e, GOODS_ICON)` · 상자 쌓기 |
| 로비 카드 | `shared/images/card-openvillage.png` · `.webp` | 640×400, 시트 `card` | `shared/games.js` |

건물 · 장식을 더할 때: `data.ts` 의 id 로 칸 이름 (`b-<id>-<단계>` · `d-<id>`)을 `SHEET` 에 적고 `python art/build.py`. 그림이 없는 종류는 저절로 코드 그림이 된다.

## 코드 그림 (그림 파일 없음, `src/ui/art.ts` 의 Canvas)

굵은 갈색 외곽선 (`#2a1a10`) + 단색 면. SpriteCook 그림으로 바꾸려면 아래 함수 안에서 그림을 먼저 찾고 없을 때 지금 코드를 쓰게 한다.

| 무엇 | 함수 | 쓰는 곳 |
| --- | --- | --- |
| 건물 · 공사 터 대신 그림 | `codeBuilding` · `codeSite` | 그림이 없거나 못 불러올 때 |
| 서리 중인 도둑 (복면 + 자루 + 남은 초) | `drawThief` | 지도: `heist` 가 있는 건물 위 |
| 하트 · 낙서 3가지 (남긴 사람 id 해시로 고름) | `drawMarks` | 지도 · 건물 창 |
| 수배 전단 | `drawPoster` | 수배된 사람의 건물 지붕, 수배판 창 |
| 마을 축제탑 3×3 | `drawFestival` | 지도 · 축제탑 창. 짓는 동안은 `drawSite` + 꼬리표 |
| 하루 이벤트 (금빛 이삭 / 줄무늬 차양 수레 + 깜빡이는 별) | `drawEvent` | 지도: 오늘의 이벤트 칸 |
| 트로피 장식 4종 | `drawTrophy` | 지도 (`drawDeco`). 짓기 창 카드는 이모지 🏆 🥇 🚩 🛡️ |
| 걸어 다니는 주민 대신 그림 | `walkers.ts` `draw` | 옆모습 시트를 못 불러올 때 작은 사람. 몬스터 주민은 `monsterArt` 한 장이 까딱까딱 |
| 타이밍 맞추기 미니게임 | CSS 막대 · 바늘 | 그림 없음 |

화면 효과 (떠오르는 숫자 · 날아가는 아이콘 · 색종이 · 흔들림)는 `src/ui/fx.ts` 와 `style.css` 의 `.fx-*` — 그림 파일 없음, 움직임 줄이기 설정이면 줄인다.

## 소리

- 효과음은 공용 소리 모듈 (`shared/` 의 sound, 실행 중에 불러온다): `click` · `coin` · `win` · `goal` · `error`.
- 배경음: `playBgm('openvillage')` → `shared/audio/bgm/openvillage/` (목록 · 프롬프트는 `shared/audio/bgm/README.md`).
