# 시아벌집 그림

새로 그린 그림은 없다. 기존 게임 그림을 **복사하지 않고** 원래 자리에서 빌드할 때 가져온다 (`src/ui/art.ts` 의 `import.meta.glob(... ?url)`, 시아트래픽과 같은 방식). 원래 게임 그림이 바뀌면 다음 빌드에 같이 바뀐다. 그 그림들을 webp 로 바꾸면 여기서는 조용히 대체 그림이 되므로, 바꿀 때 이 게임도 같이 고친다.

| 쓰는 곳 | 그림 | 원래 자리 |
| --- | --- | --- |
| 내 편 (장마다 1장 쥐 … 12장 돼지) | 열두길 대원 시트 (5칸 × 3줄: 서기 · 걷기 A · 걷기 B · 공격 · 구르기 / 앞 · 옆 · 뒤, 칸 192px) | `games/twelve/public/art/hero-<id>.png` |
| 일반 요괴 (판마다 하나) | 카드배틀 요괴 + 맞는 그림 | `games/card/public/art/e-{club,fox,skeleton,water,bamboo,guard,spirit,imp}.png` · `-hit.png` |
| 도깨비불 | 카드배틀 도깨비불 | `games/card/public/art/e-wisp.png` · `-hit.png` |
| 장 마지막 판 대장 (요괴 하나) | 카드배틀 보스 | `games/card/public/art/b-<이름>.png` · `-hit.png` |
| 돌장승 | 열두길 1구역 장식 시트의 장승 칸 (넷째 줄 첫째)을 잿빛으로 | `games/twelve/public/art/deco-r01.png` |
| 빈 칸 바닥 (기본 테마) | 열두길 구역 바닥 (장마다) | `games/twelve/public/art/floor-r01~r12.png` |
| 판의 구멍 칸 장식 (기본 테마) | 열두길 구역 장식 시트 (장마다) | `games/twelve/public/art/deco-r01~r12.png` |
| 바위 | 시아마을 바위 | `games/village/public/art/n-rocks.png` |
| 베기 · 쓰러짐 | 시아디펜스 효과 | `games/defense/public/art/fx-slash.png` · `fx-pop.png` |
| 결과 · 메인 얼굴 (그림을 못 불러올 때) | 이모지 | — |

그림을 못 불러오면 코드로 그린 모양으로 대신 그린다 (내 편 = 분홍 동그라미 + 띠 이모지, 요괴 = 뿔 달린 청록 얼굴, 도깨비불 = 푸른 불꽃, 돌장승 = 잿빛 돌기둥 얼굴, 바위 = 회색 돌 무더기, 베기 = 흰 호).

## SpriteCook로 그릴 항목

지금은 코드로 그리거나 다른 그림을 빌려 쓰는 것. 크레딧이 생기면 SpriteCook 으로 그려 바꾼다 (그리기 전 미리 보기 승인).

| 항목 | 지금 모양 | 쓰이는 곳 | 크기 | 영어 프롬프트 | 파일 경로 |
| --- | --- | --- | --- | --- | --- |
| 돌장승 | 열두길 나무 장승 칸을 잿빛으로 덮음 (못 불러오면 코드 돌기둥) | 판 위 돌장승 칸 (4장부터) | 192×192, 투명 배경 | cute chibi Korean stone jangseung totem pole with a grumpy carved face, grey granite, thick dark brown outline, soft cel shading, casual mobile game sprite, transparent background | `games/hive/public/art/totem.png` |
| 벌집 칸 (테마별 6종) | 코드 육각형 (색 · 광택) | 판의 모든 칸 | 128×128 한 칸, 투명 배경 | hexagon honeycomb floor tile, pointy top, cream / pink / teal variants, thick dark brown outline, cute casual puzzle game, transparent background | `games/hive/public/art/hex-<theme>.png` |
| 로비 카드 | `scripts/card.html` 로 코드 + 빌린 그림을 찍음 | 로비 카드 | 640×400 | cute tiger hero spinning a sword whirlwind on a hexagon honeycomb board, slashing three cute teal goblins that turn pink, Korean folk fantasy, bright casual mobile game key art | `shared/images/card-hive.png` |
| 판 바깥 바탕 | 테마 색 한 가지 | 판 뒤 | 480×800 | soft honeycomb pattern background, warm honey colors, subtle, casual mobile puzzle game | `games/hive/public/art/bg.webp` |
