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

## 이 게임 그림 (SpriteCook, 2026-12-17)

REDRAW-QUEUE 23번으로 SpriteCook(`gemini-nano-banana-2.1`, 14장 168 크레딧)이 그린 그림이다. asset id 는 `spritecook-assets.json`, 원본 PNG 는 `art/raw/` (git 에 넣지 않는다). 다시 만들기: `python games/hive/art/build.py` (전부) 또는 `python games/hive/art/build.py hex|bg|totem|card` (pillow · numpy 필요, 몇 분 걸린다). 결과는 `games/hive/public/art/` (webp), `src/ui/art.ts` 가 `import.meta.env.BASE_URL + 'art/…'` 로 불러온다. `art/raw/` 에 원본이 없는 그림은 건너뛴다 (지금 그림 그대로); `--code` 를 붙이면 그 그림을 예전 방식(2026-12-08 Fable 5.2 가 짠 PIL · numpy 그림)으로 그린다.

| 쓰는 곳 | 파일 | 모양 |
| --- | --- | --- |
| 벌집 칸 (테마 6종) | `hex-<basic·honey·jelly·gem·neon·xmas>.webp` | 가로 4칸 시트 (빈 칸 · 내 편 · 요괴 · 바위 바닥), 한 칸 200×216 안에 반지름 96 인 칸 (`HEX_SHEET`). 원본은 육각 칸 4개가 가로로 놓인 한 장 (기본 테마를 먼저 그리고 나머지는 그 그림을 edit 해 자리 · 크기가 같다) → build.py 가 칸마다 잘라 3% 크게 얹고 **정확한 육각 마스크**(젤리는 둥근 모서리)로 자른 뒤 테두리를 긋는다. 기본 = 크림 밀랍 (빈 칸 안쪽은 반투명 → 밑에 장 바닥 그림이 비친다) · 꿀벌집 = 꿀 광택과 공기 방울 · 젤리 = 굵은 광택 · 보석함 = 깎은 면 · 네온 = 빛나는 관 (바깥 번짐은 코드) · 크리스마스 = 눈 모자 (눈은 칸 밖으로 살짝 나온다) |
| 판 바깥 바탕 (테마 6종) | `bg-<테마>.webp` | 이어 붙는 444×576 (작은 칸 한 변 64 = `BG_CELL`, 화면에서는 판 칸의 0.4배). SpriteCook 재질 그림 (나무 · 밀랍 · 젤리 · 벨벳 · 네온 바닥 · 펠트) 을 가장자리에서 섞어 이어 붙게 하고 평균 색을 테마 판 색에 맞춘 뒤, 작은 벌집 벽 · 그늘 · 반짝임은 코드로 얹는다 (무늬 주기가 정확해야 이어 붙어서) |
| 돌장승 | `totem.webp` | 192×192 두 칸 (보통 · 맞음). 벙거지 쓴 잿빛 화강암 장승, 찌푸린 왕방울 눈 · 주먹코 · 삐죽 나온 이 · 배에 모은 손 · 이끼. 맞음 = 붉어진 돌 · 질끈 감은 눈 |
| 로비 카드 | `shared/images/card-hive.png` (+ `.webp`) | 벌집 판 위에서 호랑이가 회오리 베기, 청록 도깨비 셋 (하나는 분홍으로 바뀌는 중) · 돌장승. 16:9 원본에서 16:10 가운데 640×400. PNG 를 바꾸면 `python scripts/make-webp.py shared/images/card-hive.png` |

- 칸 색(내 편 분홍 · 요괴 청록 · 빈 칸)은 `src/ui/themes.ts` `THEMES` 와 `art/build.py` `THEMES` 가 같아야 한다 (그림을 못 불러올 때 코드가 같은 색으로 그리고, build.py 는 그 색으로 테두리 · 바탕 평균 색을 맞춘다). 색을 바꾸면 둘 다 고치고, 칸 그림은 그 색으로 다시 그린다.
- 갈 수 있는 칸(초록 · 빨강) · 고른 칸 금테 · 막 바뀐 칸 반짝임은 그림 위에 코드로 그린다 (`app.ts` `drawBoard`, `themes.ts` `paintTile` 의 glow).
- `scripts/card.html` (게임 그림을 합성해 찍는 옛 로비 카드) 은 남겨 두었다 — 지금 카드는 SpriteCook 그림이다.
