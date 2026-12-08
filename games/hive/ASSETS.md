# 시아벌집 그림

캐릭터 · 요괴 · 바닥은 기존 게임 그림을 **복사하지 않고** 원래 자리에서 빌드할 때 가져온다 (`src/ui/art.ts` 의 `import.meta.glob(... ?url)`, 시아트래픽과 같은 방식). 원래 게임 그림이 바뀌면 다음 빌드에 같이 바뀐다. 그 그림들을 webp 로 바꾸면 여기서는 조용히 대체 그림이 되므로, 바꿀 때 이 게임도 같이 고친다.

| 쓰는 곳 | 그림 | 원래 자리 |
| --- | --- | --- |
| 내 편 (장마다 1장 쥐 … 12장 돼지) | 열두길 대원 시트 (5칸 × 3줄: 서기 · 걷기 A · 걷기 B · 공격 · 구르기 / 앞 · 옆 · 뒤, 칸 192px) | `games/twelve/public/art/hero-<id>.png` |
| 일반 요괴 (판마다 하나) | 카드배틀 요괴 + 맞는 그림 | `games/card/public/art/e-{club,fox,skeleton,water,bamboo,guard,spirit,imp}.png` · `-hit.png` |
| 도깨비불 | 카드배틀 도깨비불 | `games/card/public/art/e-wisp.png` · `-hit.png` |
| 장 마지막 판 대장 (요괴 하나) | 카드배틀 보스 | `games/card/public/art/b-<이름>.png` · `-hit.png` |
| 빈 칸 바닥 (기본 테마) | 열두길 구역 바닥 (장마다) | `games/twelve/public/art/floor-r01~r12.png` |
| 판의 구멍 칸 장식 (기본 테마) | 열두길 구역 장식 시트 (장마다) | `games/twelve/public/art/deco-r01~r12.png` |
| 바위 | 시아마을 바위 | `games/village/public/art/n-rocks.png` |
| 베기 · 쓰러짐 | 시아디펜스 효과 | `games/defense/public/art/fx-slash.png` · `fx-pop.png` |
| 결과 · 메인 얼굴 (그림을 못 불러올 때) | 이모지 | — |

그림을 못 불러오면 코드로 그린 모양으로 대신 그린다 (내 편 = 분홍 동그라미 + 띠 이모지, 요괴 = 뿔 달린 청록 얼굴, 도깨비불 = 푸른 불꽃, 돌장승 = 잿빛 돌기둥 얼굴, 벌집 칸 = 색 육각형 + 광택, 판 바탕 = 테마 색 한 가지, 바위 = 회색 돌 무더기, 베기 = 흰 호).

## 이 게임 그림 (Fable 5.2 가 코드로 그림, 2026-12-08)

SpriteCook 이 아니라 파이썬(PIL · numpy)으로 그린 그림이다. 다시 만들기: `python games/hive/art/build.py` (전부) 또는 `python games/hive/art/build.py hex|bg|totem` (pillow · numpy 필요, 몇 분 걸린다). 결과는 `games/hive/public/art/` (webp), `src/ui/art.ts` 가 `import.meta.env.BASE_URL + 'art/…'` 로 불러온다.

| 쓰는 곳 | 파일 | 모양 |
| --- | --- | --- |
| 벌집 칸 (테마 6종) | `hex-<basic·honey·jelly·gem·neon·xmas>.webp` | 가로 4칸 시트 (빈 칸 · 내 편 · 요괴 · 바위 바닥), 한 칸 200×216 안에 반지름 96 인 칸 (`HEX_SHEET`). 굵은 테두리 + 밝은 밀랍 벽 + 살짝 꺼진 바닥. 기본 = 크림 밀랍(빈 칸 안쪽은 반투명 → 밑에 장 바닥 그림이 비친다) · 꿀벌집 = 꿀 광택과 공기 방울 · 젤리 = 둥근 모서리와 굵은 광택 · 보석함 = 깎은 면과 금테 · 네온 = 빛나는 관 · 크리스마스 = 눈 모자 |
| 판 바깥 바탕 (테마 6종) | `bg-<테마>.webp` | 이어 붙는 작은 벌집 무늬 444×576 (작은 칸 한 변 64 = `BG_CELL`, 화면에서는 판 칸의 0.4배). 테마 판 색 그대로에 옅은 벽 · 그늘만 (꿀벌집 = 꿀 찬 칸 몇 개, 보석함 · 크리스마스 = 반짝임, 네온 = 두 색 빛) |
| 돌장승 | `totem.webp` | 192×192 두 칸 (보통 · 맞음). 벙거지 쓴 잿빛 화강암 장승, 찌푸린 왕방울 눈 · 주먹코 · 삐죽 나온 이 · 배에 모은 손 · 이끼 |

- 칸 색(내 편 분홍 · 요괴 청록 · 빈 칸)은 `src/ui/themes.ts` `THEMES` 와 `art/build.py` `THEMES` 가 같아야 한다 (그림을 못 불러올 때 코드가 같은 색으로 그린다). 색을 바꾸면 둘 다 고치고 그림을 다시 만든다.
- 갈 수 있는 칸(초록 · 빨강) · 고른 칸 금테 · 막 바뀐 칸 반짝임은 그림 위에 코드로 그린다 (`app.ts` `drawBoard`, `themes.ts` `paintTile` 의 glow).
- 나중에 SpriteCook 으로 다시 그릴 후보: `art/spritecook/REDRAW-QUEUE.md` 23번.

## SpriteCook로 그릴 항목

지금은 Fable 이 그렸거나 (위 표) 다른 그림을 빌려 쓰는 것. 크레딧이 생기면 SpriteCook 으로 그려 바꾼다 (그리기 전 미리 보기 승인). 같은 파일 이름 · 같은 칸 크기로 바꾸면 코드는 그대로다.

| 항목 | 지금 모양 | 쓰이는 곳 | 크기 | 영어 프롬프트 | 파일 경로 |
| --- | --- | --- | --- | --- | --- |
| 돌장승 | Fable 이 그린 화강암 장승 (못 불러오면 코드 돌기둥) | 판 위 돌장승 칸 (4장부터) | 192×192 두 칸 (보통 · 맞음), 투명 배경 | cute chibi Korean stone jangseung totem pole with a grumpy carved face, grey granite, thick dark brown outline, soft cel shading, casual mobile game sprite, transparent background | `games/hive/public/art/totem.webp` |
| 벌집 칸 (테마별 6종) | Fable 이 그린 칸 시트 (못 불러오면 코드 육각형) | 판의 모든 칸 | 200×216 한 칸 × 4칸, 투명 배경 | hexagon honeycomb floor tile, pointy top, cream / pink / teal variants, thick dark brown outline, cute casual puzzle game, transparent background | `games/hive/public/art/hex-<theme>.webp` |
| 로비 카드 | `scripts/card.html` 로 칸 그림 + 빌린 그림을 찍음 | 로비 카드 | 640×400 | cute tiger hero spinning a sword whirlwind on a hexagon honeycomb board, slashing three cute teal goblins that turn pink, Korean folk fantasy, bright casual mobile game key art | `shared/images/card-hive.png` |
| 판 바깥 바탕 | Fable 이 그린 벌집 무늬 (못 불러오면 테마 색 한 가지) | 판 뒤 | 444×576 이어 붙는 그림 | soft honeycomb pattern background, warm honey colors, subtle, casual mobile puzzle game | `games/hive/public/art/bg-<theme>.webp` |
