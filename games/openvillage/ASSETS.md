# 오픈빌리지 그림

지금 쓰는 그림. 도심 · 미래 · 랜드마크 · 장식 · 바닥 · 공사 터 · 비계 · 폐가 덮개 · 알바 아이콘 · 로비 카드는 2026-12-17 에 SpriteCook 으로 그렸다 (아래 'SpriteCook 그림').
그림을 못 불러올 때 쓰는 코드 그림은 그대로 남아 있다: `src/ui/art.ts` (건물 `codeBuilding` · 공사 중 `codeSite` · 강화 비계 `drawScaffold` · 폐가 `drawCracks` · 장식 `drawDeco` · 바닥 `drawRoad`), 미니게임은 `src/ui/minigames.ts` (이모지 · 색 상자).

## 가져다 쓰는 그림 (새로 그리지 않음)

| 무엇 | 어디서 | 방법 |
| --- | --- | --- |
| 농촌 건물 14종 (1 · 2 · 3단계) | 시아마을 `games/village/public/art/b-<이름>-<단계>.png` (단계 그림이 없는 허수아비 · 우물은 1단계 그림) | `art.ts` 의 `import.meta.glob` (빌드 때 가져온다) |
| 농촌 장식 18종 | 시아마을 장식물 그림 | 같음 |
| 기본 주민 (십이지 + 고양이) | `shared/images/zodiac/face/<id>.png` | 실행 중 주소 |
| 몬스터 주민 (디펜스 · 서바이벌 · 카드배틀) | `games/defense/public/art/e-* · b-*`, `games/card/public/art/e-* · b-final` | `import.meta.glob` |

## SpriteCook 그림 (2026-12-17)

`gemini-nano-banana-2.1` · 16:9 · 1K · smart_crop 끔 · 투명 배경, 시트 37장(버린 시안 1장 포함) × 12 = **444 크레딧**. asset id 는 `spritecook-assets.json`.
화풍: 시아마을과 같은 굵은 갈색 외곽선 · 밝은 색 스티커 느낌, **정면을 보는 위에서 비스듬한 시점**(마름모 아이소메트릭 아님 — 첫 시안은 그래서 버렸다). 처음에는 시아마을 `house2` · `market` · `hall2` 를, 그 뒤로는 아파트 시트(도심) · 드론 배송센터 시트(미래)를 `style_asset_ids` 로 넣어 맞췄다. 그림에 글자는 없다 (식당 2단계의 세로 간판 글자만 `build.py` 의 `ERASE` 로 지웠다).

만드는 법: 원본 시트를 `art/sheets/<이름>.png` 에 두고 (git 에 없다 — `.gitignore`. asset id 로 다시 받는다) `python art/build.py` → `src/art/*.webp` (189장 · 약 3 MB) + `shared/images/card-openvillage.png · .webp`. 시트 → 칸 이름은 `build.py` 의 `SHEET`. 화면은 `art.ts` 의 `import.meta.glob('../art/*.webp')` 로 읽는다 (빌드 때 해시 이름, 화면에 나올 때만 받는다).

| 무엇 | 파일 | 크기 · 시트 | 넣은 곳 |
| --- | --- | --- | --- |
| 도심 건물 20종 × 3단계 | `b-<id>-1~3` | 256×352 (2×2 칸, 아래 가운데). 아파트 · 오피스텔 · 카페 · 시청은 가로 3칸 시트, 나머지는 3×2 시트에 건물 둘 (윗줄 · 아랫줄 = 1 · 2 · 3단계) | `buildingArt` → `drawBuilding` · `thumb` |
| 미래 건물 20종 × 3단계 | `b-<id>-1~3` | 같음 (3×2 시트 10장) | 같음 |
| 랜드마크 10종 | `b-<id>-1` | 384×448 (3×3 칸), 가로 3칸 시트 `landA` ~ `landD` | 같음 |
| 도심 장식 12 · 미래 장식 12 | `d-<id>` | 160×224, 3×2 시트 `decoUA` · `decoUB` · `decoFA` · `decoFB` | `decoArt` → `drawDeco` · `thumb` |
| 바닥 · 도로 6종 | `f-<id>` | 96×96 (칸을 꽉 채우는 위에서 본 무늬, 3×2 시트 `floors`). 이어지는 조각을 따로 그리지 않고 무늬만 그림으로: 아스팔트의 노란 점선 · 빛나는 라인 도로의 하늘색 선은 지금처럼 이웃 칸 쪽으로 코드가 덧그린다 | `drawRoad` · `thumb` |
| 공사 터 1칸 · 2×2 · 3×3 | `site-1` · `site-2` · `site-3` | 폭 160 · 256 · 384 (`misc` · `landD` 시트). '공사 중' 꼬리표(내 것은 노란색)는 코드가 얹는다 — 팻말 그림은 비어 있다 | `drawSite` (`cells`) |
| 강화 비계 · 망치와 톱 | `fx-scaffold` · `fx-hammer` | 폭 256 · 96×96 (`misc`) | `drawScaffold` (건물 그림 위에 덮는다) |
| 폐가 덮개 | `ruin-vines` · `ruin-boards` · `ruin-web` | 폭 160 (`misc`). 회색 필터 위에 덩굴 · 널빤지 · 거미줄을 작게 얹고 '폐가' 글자는 코드 | `drawCracks` |
| 알바 주문 음식 12 | `food-0` ~ `food-11` | 96×96, 4×3 시트 `foods`. 순서 = `minigames.ts` 의 `FOODS` | `ico()` (이모지 자리의 `<img>`, 못 불러오면 이모지) |
| 알바 계산대 물건 8 · 상자 | `goods-0` ~ `goods-7` · `box` | 96×96, 3×3 시트 `goods` (1:1). 순서 = `GOODS` | `ico(e, GOODS_ICON)` · 상자 쌓기의 상자 |
| 로비 카드 | `shared/images/card-openvillage.png` · `.webp` | 640×400 (16:9 원본의 가운데를 16:10 으로), 농촌 · 도심 · 미래가 한 땅에 이어진 풍경, 글자 없음 | `shared/games.js` |

건물 · 장식을 더할 때: `data.ts` 의 id 로 시트 칸 이름(`b-<id>-<단계>` · `d-<id>`)을 `SHEET` 에 적고 `python art/build.py`. 그림이 없는 종류는 저절로 코드 그림이 된다.

## 코드 그림 (2026-12-23 추가 기능 — 그림 파일 없음, 모두 `src/ui/art.ts` 의 Canvas 그림)

굵은 갈색 외곽선(`#2a1a10`) + 단색 면으로 다른 그림과 맞췄다. SpriteCook 그림으로 바꾸려면 아래 함수 안에서 그림을 먼저 찾고 없을 때 지금 코드를 쓰게 하면 된다.

| 무엇 | 함수 | 모양 | 쓰는 곳 |
| --- | --- | --- | --- |
| 서리 중인 도둑 | `drawThief` | 복면 쓴 얼굴 + 자루, 아래에 남은 초 꼬리표 | 지도: `heist` 가 있는 건물 위 |
| 하트 · 낙서 흔적 | `drawMarks` | 분홍 하트, 낙서 3가지(남긴 사람 id 의 해시로 고름) — 건물 아래쪽에 작게 최대 3개 | 지도 · 건물 창 |
| 수배 전단 | `drawPoster` | 작은 전단 종이 모양 (지붕 위 표시) | 지도: 수배된 사람의 건물 지붕, 🏴 수배판 창 |
| 마을 축제탑 (3×3) | `drawFestival` (`codeBuilding` 의 `festival`) | 단 위의 3층 탑 + 깃발 줄 + 등 | 지도 · 축제탑 창. 짓는 동안은 공사 터 그림(`drawSite` + '축제탑' 꼬리표 · 모인 %) |
| 하루 이벤트 표시 | `drawEvent` | 황금 작물 = 금빛 이삭 세 줄기, 떠돌이 상인 = 빨강 · 흰 줄무늬 차양 수레. 둘 다 빛 무리 + 깜빡이는 네 갈래 별 | 지도: 오늘의 이벤트 칸 |
| 트로피 장식 4종 | `drawTrophy` | `dodgecup` 은빛 컵 + 빨간 피구공 · `dodgegold` 금빛 컵 + 별 · `siegeflag` 빨간 삼각 깃발(성 무늬) · `siegecrest` 남색 세로 군기(금 방패) | 지도 (`drawDeco`). 짓기 창의 카드는 이모지 🏆 🥇 🚩 🛡️ |
| 걸어 다니는 주민 | `src/ui/walkers.ts` `draw` | 십이지 · 고양이 = 공용 옆모습 시트 `shared/images/side/<id>.png` (192px 칸, 0 서기 · 1~4 달리기를 150ms 마다), 내 몬스터 주민 = `monsterArt` 그림 한 장이 까딱까딱. 못 불러오면 코드로 그린 작은 사람 | 지도 |

## 남은 것 (새로 그리지 않고 있는 그림을 가져다 쓰기 — 화면 코드만)

| 무엇 | 지금 | 메모 |
| --- | --- | --- |
| 던전 몬스터 주민 21종 | 👾 | 던전 `public/art/foe/*` · `boss/*` 시트의 서 있는 칸을 잘라 쓰면 된다 (자르는 코드만) |
| 타이밍 맞추기 미니게임 | 막대 · 바늘 (CSS) | 그림이 필요 없는 화면이라 그대로 |
