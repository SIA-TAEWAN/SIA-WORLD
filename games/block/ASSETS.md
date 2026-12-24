# 시아블록 그림 · 소리

모든 테마(기본 + 파는 5종)의 블록 · 판 · 화면 바탕은 그림 파일이다. 나머지는 캔버스 코드 그림이다. 정령 얼굴과 정령 마당은 시아팡팡 코드 그림을 그대로 가져다 쓴다 (`games/pang/src/game/spirits.js` · `src/ui/scene.js`).

## 그림 파일 (`src/art/`)

| 파일 | 크기 | 내용 |
| --- | --- | --- |
| `tiles.webp` · `tiles-<id>.webp` | 384×384 (128 칸 3×3) | 블록 9색. `SPIRITS` 순서: 불 물 바람 / 번개 풀 땅 / 빛 어둠 하트. **얼굴 없음** — 얼굴은 코드가 얹는다 |
| `board.webp` · `board-<id>.webp` | 640×640 | 판 바탕 (기본은 보랏빛 밤하늘 · 구름 · 초승달) |
| `bg.webp` · `bg-<id>.webp` | 540×968 | 화면 바탕 (기본은 하늘 · 구름 · 장난감 블록 언덕) |

`<id>` 는 `jelly` · `gem` · `wood` · `neon` · `xmas`.

## 어디서 쓰나 · 못 불러올 때

| 그림 | 쓰는 곳 | 못 불러오면 |
| --- | --- | --- |
| 기본 블록 | `themes.ts` `basic` 이 칸을 깔고 정령 얼굴을 얹는다 | 예전 코드 블록 (`TILE` 색 그라데이션) |
| 기본 판 | `app.ts` `cellsImage` 가 그림 위에 비치는 칸 64개를 그려 한 장으로 둔다 | 한 색 판 + 두 색 칸 |
| 기본 화면 바탕 | `style.css` `body::before` (넓은 화면에서는 가운데 띠) | 하늘 그라데이션 |
| 테마 블록 · 판 | 그 테마를 쓸 때 · 테마 창을 열 때 불러온다 (`themes.ts` `pic` · `sheetTile` · `boardArt(id)`). 판 위 칸은 테마의 `tint` 두 색. 테마 창의 작은 판도 같은 그림 | `themes.ts` 의 코드 그림, 한 색 판 |
| 테마 화면 바탕 | `style.css` `body[data-theme=<id>]::before` | 테마 그라데이션 |

코드로 그리는 것: 게임 끝 회색 블록 · 놓일 자리 · 지워지는 연출 · 계절 꾸미기 (`tiles.ts` · `app.ts` · `fx.ts` · `themes.ts` `decorateBoard`), 로고 장식 (`logo.ts`, 지금 테마의 블록으로 그린다).

## 어떻게 만들었나 · 다시 만들기

- SpriteCook, 2026-12-18. asset id 는 `spritecook-assets.json` (모델 · 크레딧도 그 파일 `_note` 에 있다). 기본 36 크레딧 + 파는 테마 120 크레딧.
- 테마 화면 바탕은 시아상자 테마와 같은 그림이다 (asset id 는 `games/box/spritecook-assets.json`).
- 테마 블록 시트는 기본 블록 시트를, 테마 판은 기본 판을 `reference_asset_id` 로 주고 만들었다 (화풍 맞추기).

다시 만들 때:

1. 원본을 asset id 로 받아 `art/spritecook/block/raw/` 에 둔다 (git 에 넣지 않는다). 이름은 `tiles.png` · `board.png` · `bg.png`, 테마는 `tiles-<id>.png` · `board-<id>.png` · `bg-<id>.png`.
2. `python art/spritecook/block/build.py` — raw 에 있는 것만 다시 만든다.

지킬 것:

- 블록 시트는 칸마다 불투명한 몸통의 테두리 상자를 잘라 128 칸에 꽉 채운다. 파는 테마는 네온 빛 · 눈 모자까지 담게 옅은 곳도 포함한다.
- 블록을 다시 그리거나 색을 더할 때는 얼굴 · 무늬 없이 그려 달라고 한다.
- 그림 주소는 `new URL('../art/…', import.meta.url)` 또는 CSS 파일 안의 상대 `url()` 로 쓴다. CSS 변수에 상대 주소를 넣지 않는다.
- 다른 게임의 화면 · 캐릭터를 베끼지 않는다.

## 로비 카드

`shared/images/card-block.png` + `.webp` (640×400). `npm run dev` 로 `scripts/card.html` 을 열어 캔버스를 찍는다 (화면 바탕 + 기본 테마 판 · 블록 + 팡팡 정령). 찍은 뒤 `python scripts/make-webp.py shared/images/card-block.png`.

## 소리

- 배경음: `shared/audio/bgm/block/main.mp3` · `boss.mp3`. 판이 끝나면 공용 `win` · `lose`.
- 효과음은 파일이 없고 `shared/sound.js` 의 소리 이름을 쓴다 (`blockPick` · `blockPlace` · `blockNope` · `blockClear` · `blockCombo` · `blockPerfect` · `blockOver` · `newRecord` · `tick` · `coin` · `click` · `pangTap`).
