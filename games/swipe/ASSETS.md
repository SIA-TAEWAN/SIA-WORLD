# 시아스와이프 그림 · 소리

## 어디에 무엇이 있나

- 그림 파일: `src/art/*.webp` (빌드에 들어간다). 모두 SpriteCook 에서 받았다.
- 자산 id: `spritecook-assets.json` (원본 PNG 는 git 에 없다).
- 만드는 스크립트: `art/spritecook/swipe/build.py`.
- 정령 얼굴 · 정령 마당: 시아팡팡 코드 그림(`games/pang/src/game/spirits.js` · `src/ui/scene.js`)을 그대로 가져다 쓴다. 여기서 고치지 않는다.
- 소리: 효과음은 `shared/sound.js` 의 `swipe*`, 배경음은 `shared/audio/bgm/swipe/` (`main` 평소 · `boss` 최고 기록을 넘긴 뒤).

## 기본 테마 (`basic`)

| 파일 (`src/art/`) | 크기 | 쓰는 곳 | 내용 |
| --- | --- | --- | --- |
| `tiles.webp` | 960×720, 240px 칸 4×3 | `themes.ts` `paintTile` → `art.ts` `drawTileArt` | 숫자 단계마다 한 장 (아래 표). 가운데는 비어 있고 숫자 · 정령 얼굴 · 왕관은 코드가 그린다 |
| `board.webp` | 640² | `app.ts` `drawBoard` | 별 · 구름 · 초승달이 있는 밤하늘 판 바닥. 빈 칸은 그 위에 옅은 흰 칸 |
| `bg.webp` | 720×1290 | `style.css` `body::before` (`data-theme=basic`) | 정령 들판 화면 바탕 |

타일 시트 칸 순서 (왼쪽 위부터):

| 줄 | 1 | 2 | 3 | 4 |
| --- | --- | --- | --- | --- |
| 1 | 1 물 | 2 불 | 3 바람 | 6 잎 |
| 2 | 12 번개 | 24 흙 | 48 하트 | 96 어둠 |
| 3 | 192 물방울 보석 | 384 불꽃 보석 | 768 금테 | 그 위 (금틀) |

## 파는 테마 5종 (`jelly` · `gem` · `wood` · `neon` · `xmas`)

| 파일 (`src/art/`) | 크기 | 쓰는 곳 | 내용 |
| --- | --- | --- | --- |
| `tiles-<id>.webp` | 960², 240px 칸 4×4 | `art.ts` `drawTileArt` (위 세 줄) · `drawCellArt` (맨 아래 줄) | 기본 시트와 같은 자리 · 같은 색에 재질만 다르다. 맨 아래 줄은 판의 빈 칸 (0번 · 2번을 엇갈려 쓴다). 판 바닥은 `Theme.board` 색 |
| `bg-<id>.webp` | 720×1290 | `style.css` `body[data-theme=<id>]::before` | 사탕 나라 · 보물 방 · 장난감 방 · 네온 오락실 · 눈 오는 마을. 가운데는 비어 있다 |

- `bg-wood.webp` 는 받은 그림의 나무 블록에 있던 엉뚱한 글자 · 숫자를 손으로 지운 것이다. 다시 받으면 같은 손질이 필요하다.
- 젤리 타일은 받은 그림이 기본 타일과 거의 같아 보여서 그림 위에만 코드로 윤기 · 속 비침 · 아래 그늘을 얹는다 (`art.ts` `jellyGloss`).

## 다시 만들기

1. `spritecook-assets.json` 의 asset id 로 원본을 받아 `art/spritecook/swipe/raw/` 에 label 에 적힌 이름(`tiles.png`, `board.png`, `bg.png`, `tiles-<id>.png`, `bg-<id>.png`)으로 둔다.
2. `python art/spritecook/swipe/build.py` (전부) 또는 `python art/spritecook/swipe/build.py themes` (파는 테마만) → `src/art/*.webp`.

받을 때 쓴 설정 (`spritecook-assets.json` `_note`):

| 무엇 | 설정 |
| --- | --- |
| 모델 | `gemini-nano-banana-2.1`, 도트 아님, smart_crop 끔 |
| 타일 시트 | 2K (2048², 4×4, 자홍 바탕 → 스크립트가 지운다) |
| 기본 화면 바탕 | 9:16 (768×1376), 시아팡팡 ch01 지도 그림을 `style_asset_ids` 로 넣어 그림체를 맞춤 |
| 테마 타일 시트 | 기본 시트를 `reference_asset_id` 로 넣어 재질만 바꿈 |
| 테마 화면 바탕 | 기본 바탕을 `style_asset_ids` 로 (1K 9:16) |

## 그림이 없을 때 (폴백)

`src/ui/art.ts` 는 지금 쓰는 테마의 시트만 읽는다 (`needArt`). 첫 화면 전에 최대 1.5초 기다리고 (`loadArt`), 늦게 오면 `onArt` 로 다시 그린다. 테마 창을 열 때 나머지 시트를 읽어 미리보기에 쓴다.
그림을 못 읽으면 `themes.ts` 의 테마별 코드 그림이 나온다: 타일 바탕 `body`, 빈 칸 `cell`, 화면 바탕 `page`.

## 코드로 그리는 것

| 무엇 | 어디서 |
| --- | --- |
| 숫자 · 왕관 (768 위) · 끝날 때 점수 타일 | `themes.ts` `paintTile` · `drawCrown`, `tiles.ts` `scoreTile` |
| 판 장식 (보석함 금테 · 크리스마스 사탕 지팡이 테두리와 눈 · 계절) | `themes.ts` `decorateBoard` |
| 합쳐질 때 효과 · 칭찬 글 · 색종이 | `fx.ts`, `juice.ts` |
| 메인 화면 타일 줄 (지금 테마) | `logo.ts` |
| 로비 카드 `shared/images/card-swipe.png` + `.webp` | `scripts/card.html` · `card.ts` (기본 테마 모습) |

숫자 글자 색은 테마의 `ink` (네온만 흰 글자). 크림 바탕 타일의 숫자는 `darkInk` 로 진하게 그린다.

로비 카드 다시 찍기: `npm run dev` → `/games/swipe/scripts/card.html?xmas=0` 의 640×400 캔버스를 찍고 `python scripts/make-webp.py shared/images/card-swipe.png`.
