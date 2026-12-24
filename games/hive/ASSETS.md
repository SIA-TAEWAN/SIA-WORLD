# 시아벌집 그림 · 소리

그림은 두 갈래다. 캐릭터 · 요괴 · 바닥은 **다른 게임 그림을 빌려 쓰고**, 벌집 칸 · 판 바탕 · 돌장승 · 로비 카드는 **이 게임 그림**이다.

## 1. 빌려 쓰는 그림

복사하지 않고 빌드할 때 원래 자리에서 가져온다 (`src/ui/art.ts` 의 `import.meta.glob(... ?url)`, 시아트래픽과 같은 방식).
원래 게임 그림이 바뀌면 다음 빌드에 같이 바뀐다.
**그 그림의 이름이나 형식(webp 등)을 바꾸면 여기서는 조용히 대체 그림이 되므로, 바꿀 때 이 게임도 같이 고친다.**

| 쓰는 곳 | 그림 | 원래 자리 |
| --- | --- | --- |
| 내 편 (1장 쥐 … 12장 돼지) | 열두길 대원 시트. 5칸 × 3줄 (서기 · 걷기 A · 걷기 B · 공격 · 구르기 / 앞 · 옆 · 뒤), 칸 192px (`HERO_FRAME`) | `games/twelve/public/art/hero-<id>.png` |
| 일반 요괴 (판마다 하나) | 카드배틀 요괴 + 맞는 그림 | `games/card/public/art/e-{club,fox,skeleton,water,bamboo,guard,spirit,imp}.png` · `-hit.png` |
| 도깨비불 | 카드배틀 도깨비불 | `games/card/public/art/e-wisp.png` · `-hit.png` |
| 장 마지막 판 대장 | 카드배틀 보스 | `games/card/public/art/b-<이름>.png` · `-hit.png` |
| 빈 칸 바닥 (기본 테마) | 열두길 구역 바닥 (장마다) | `games/twelve/public/art/floor-r01~r12.png` |
| 구멍 칸 장식 (기본 테마) | 열두길 구역 장식 시트 (장마다) | `games/twelve/public/art/deco-r01~r12.png` |
| 바위 | 시아마을 바위 | `games/village/public/art/n-rocks.png` |
| 베기 · 쓰러짐 | 시아디펜스 효과 | `games/defense/public/art/fx-slash.png` · `fx-pop.png` |

## 2. 이 게임 그림

결과물은 `games/hive/public/art/` (webp 13장). `src/ui/art.ts` 가 `import.meta.env.BASE_URL + 'art/…'` 로 불러온다.

| 쓰는 곳 | 파일 | 모양 |
| --- | --- | --- |
| 벌집 칸 (테마 6종) | `hex-<basic·honey·jelly·gem·neon·xmas>.webp` | 가로 4칸 시트 (빈 칸 · 내 편 · 요괴 · 바위 바닥). 한 칸 200×216 안에 반지름 96 인 칸 (`HEX_SHEET`) |
| 판 바깥 바탕 (테마 6종) | `bg-<테마>.webp` | 이어 붙는 444×576. 작은 칸 한 변 64 (`BG_CELL`), 화면에서는 판 칸의 0.4배 |
| 돌장승 | `totem.webp` | 192×192 두 칸 (보통 · 맞음) |
| 로비 카드 | `shared/images/card-hive.png` (+ `.webp`) | 640×400. 벌집 판 위에서 호랑이가 회오리 베기, 청록 도깨비 셋, 돌장승 |

테마별 칸 느낌: 기본 = 크림 밀랍 (빈 칸 안쪽이 반투명이라 장 바닥 그림이 비친다) · 꿀벌집 = 꿀 광택과 공기 방울 · 젤리 = 굵은 광택, 둥근 모서리 · 보석함 = 깎은 면 · 네온 = 빛나는 관 (바깥 번짐은 코드) · 크리스마스 = 눈 모자.

돌장승: 벙거지 쓴 잿빛 화강암 장승. 찌푸린 왕방울 눈, 주먹코, 삐죽 나온 이, 배에 모은 손, 이끼. 맞음 = 붉어진 돌과 질끈 감은 눈.

### 만든 방법 (SpriteCook, 2026-12-17)

- 모델 `gemini-nano-banana-2.1`, 14장, 168 크레딧.
- asset id 는 `spritecook-assets.json` 에 있다 (그림마다 label · 원본 sha12).
- 원본 PNG 는 `art/raw/` 에 둔다. git 에 넣지 않는다 (`art/.gitignore`). 없으면 asset id 로 SpriteCook 에서 다시 받는다.
- 칸 그림은 기본 테마를 먼저 그리고, 나머지 테마는 그 그림을 edit 해서 자리 · 크기를 같게 했다.

### 다시 만들기

```
python games/hive/art/build.py            # 전부
python games/hive/art/build.py hex|bg|totem|card
```

- pillow · numpy 가 필요하다. 몇 분 걸린다.
- `art/raw/` 에 원본이 없는 그림은 건너뛴다 (지금 그림 그대로).
- `--code` 를 붙이면 원본이 없는 그림을 코드(PIL · numpy)로 그린다.

build.py 가 하는 일:

| 원본 | 처리 |
| --- | --- |
| `raw/hex-<테마>.png` (육각 칸 4개가 가로로) | 칸마다 잘라 3% 크게 얹고 정확한 육각 마스크로 자른 뒤 테두리를 긋는다 |
| `raw/bg-<테마>.png` (재질 그림) | 가장자리를 섞어 이어 붙게 하고 평균 색을 테마 판 색에 맞춘다. 작은 벌집 벽 · 그늘 · 반짝임은 코드로 얹는다 (무늬 주기가 정확해야 이어 붙는다) |
| `raw/totem.png` (보통 · 맞음이 가로로) | 192px 두 칸으로 맞춘다 |
| `raw/card.png` (16:9) | 16:10 가운데 640×400 으로 잘라 `shared/images/card-hive.png`. 그 뒤 `python scripts/make-webp.py shared/images/card-hive.png` |

### 지킬 것

- 칸 색 (내 편 분홍 · 요괴 청록 · 빈 칸) 은 `src/ui/themes.ts` `THEMES` 와 `art/build.py` `THEMES` 가 같아야 한다. 색을 바꾸면 둘 다 고치고 칸 그림을 다시 만든다.
- 갈 수 있는 칸 (초록 · 빨강), 고른 칸 금테, 막 바뀐 칸 반짝임은 그림 위에 코드로 그린다 (`app.ts`, `themes.ts` `paintTile`).
- `scripts/card.html` 은 게임 그림을 합성해 찍던 옛 로비 카드다. 지금 카드는 SpriteCook 그림이다.

## 3. 그림을 못 불러올 때

코드로 그린 모양으로 대신한다.

| 무엇 | 대체 모양 |
| --- | --- |
| 내 편 | 분홍 동그라미 + 띠 이모지 |
| 요괴 | 뿔 달린 청록 얼굴 |
| 도깨비불 | 푸른 불꽃 |
| 돌장승 | 잿빛 돌기둥 얼굴 |
| 벌집 칸 | 색 육각형 + 광택 |
| 판 바탕 | 테마 색 한 가지 |
| 바위 | 회색 돌 무더기 |
| 베기 | 흰 호 |

## 4. 소리

- 배경음: `shared/audio/bgm/hive/main.mp3` (평소), `boss.mp3` (장 마지막 판). 찾을 때 쓴 검색어는 `shared/audio/bgm/README.md` 에 있다.
- 효과음: 새 소리 없이 `shared/sound.js` 의 상자 (`box*`) · 팡팡 (`pang*`) · 트래픽 (`traffic*`) 소리를 빌려 쓴다.
