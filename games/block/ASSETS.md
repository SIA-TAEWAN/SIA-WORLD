# 시아블록 그림

기본 테마의 블록 · 판 · 화면 바탕이 그림 파일이고 (SpriteCook, 2026-12-18 · 36 크레딧 — asset id `spritecook-assets.json`), 나머지는 캔버스 코드 그림이다. 정령 얼굴과 정령 마당은 시아팡팡 코드 그림을 그대로 가져다 쓴다 (`games/pang/src/game/spirits.js` · `src/ui/scene.js`).

| 쓰는 곳 | 자리 |
| --- | --- |
| 기본 테마 블록 9색 (정령마다 한 색, 아래쪽에 두께 띠가 있는 장난감 블록) | `src/art/tiles.webp` — 128×128 칸 3×3, `SPIRITS` 순서 (불 물 바람 / 번개 풀 땅 / 빛 어둠 하트), **얼굴 없음**. `themes.ts` `basic` 이 칸을 깔고 그 위에 정령 얼굴(코드)을 얹는다. 못 불러오면 예전 코드 블록 (`TILE` 색 그라데이션) |
| 기본 테마 판 바탕 (보랏빛 밤하늘 · 구름 · 초승달) | `src/art/board.webp` 640×640. `app.ts` `cellsImage` 가 그림 위에 비치는 칸 64개를 그려 한 장으로 둔다. 못 불러오면 한 색 판 + 두 색 칸 (`--pang-board` 색) |
| 기본 테마 화면 바탕 (하늘 · 구름 · 장난감 블록 언덕) | `src/art/bg.webp` 540×968 — `style.css` `body::before` (넓은 화면에서는 가운데 띠로만, 양옆은 흐려진다). 못 불러오면 하늘 그라데이션 |
| 파는 테마 5종 (젤리 · 보석함 · 원목 · 네온 · 크리스마스) 의 블록 · 판 · 화면 바탕 | 코드 (`themes.ts`) — 그림을 쓰지 않는다. 화면 바탕 그림은 `body[data-theme]` 가 basic 이 아니면 숨긴다 |
| 게임 끝 회색 블록 · 놓일 자리 · 지워지는 연출 · 계절 꾸미기 | 코드 (`tiles.ts` · `app.ts` · `fx.ts` · `themes.ts` `decorateBoard`) |
| 로고 장식 | 코드 (`logo.ts`, 지금 테마의 블록으로 그린다) |
| 로비 카드 | `shared/images/card-block.png` — `scripts/card.html` 이 그린다 |

- 다시 만들기: 원본을 asset id 로 받아 `art/spritecook/block/raw/` 에 `tiles.png` · `board.png` · `bg.png` 로 두고 (git 에 넣지 않는다) `python art/spritecook/block/build.py`. 블록 시트는 칸마다 불투명한 몸통의 테두리 상자를 잘라 128 칸에 꽉 채운다.
- 블록 그림을 다시 그리거나 색을 더할 때는 얼굴 · 무늬 없이 그려 달라고 해야 한다 (얼굴은 코드가 얹는다).
- 그림 주소는 `new URL('../art/…', import.meta.url)` · CSS 파일 안의 상대 `url()` 로 Vite 가 묶는다 (CSS 변수에 상대 주소를 넣지 않는다).

다른 게임의 화면 · 캐릭터를 베끼지 않는다.
