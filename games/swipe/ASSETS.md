# 시아스와이프 그림

2026-12-18 디자인: 기본 테마의 타일 바탕 · 판 바닥 · 화면 바탕을 SpriteCook 그림으로 바꿨다 (그 전에는 그림 파일 없이 모두 코드 그림). 같은 날 오후 파는 테마 5종(젤리 사탕 · 보석함 · 원목 장난감 · 네온 오락실 · 크리스마스)도 테마마다 타일 시트 한 장 + 화면 바탕 한 장을 받았다.
그림 파일은 `src/art/*.webp` (빌드에 들어간다), 자산 id 는 `spritecook-assets.json`, 원본에서 만드는 법은 `art/spritecook/swipe/build.py` (원본 PNG 는 git 에 없다).
**코드 그림은 그대로 남아 있다**: `src/ui/art.ts` 가 그림을 먼저 읽어 보고 (`loadArt`, 첫 화면 전에 최대 1.5초 · 늦게 오면 `onArt` 로 다시 그린다), 못 읽으면 `themes.ts` 의 테마별 코드 바탕(`body`) · 색 칸(`cell`) · 바탕 색(`page`)이 나온다. 지금 쓰는 테마의 시트만 읽고(`needArt`), 테마 창을 열 때 나머지를 읽어 미리보기에 쓴다.
정령 얼굴 · 정령 마당은 시아팡팡 코드 그림(`games/pang/src/game/spirits.js` · `src/ui/scene.js`)을 그대로 가져다 쓴다 — 여기서 고치지 않는다.

## 받은 그림 (기본 테마)

| 파일 (`src/art/`) | 쓰는 곳 | 메모 |
| --- | --- | --- |
| `tiles.webp` (960×720, 240px 칸 4×3) | `themes.ts` `paintTile` → `art.ts` `drawTileArt` | 숫자 단계마다 한 장 (`artIndex`): 1 물(파랑, 물결) · 2 불(주황, 불꽃) · 3 바람 · 6 잎 · 12 번개 · 24 흙 · 48 하트 · 96 어둠(달 · 별) · 192 물방울 보석 겹테 · 384 불꽃 보석 겹테 · 768 금테 · 그 위 무지개 보석 금틀. 가운데는 비어 있고 그 위에 숫자(위) · 정령 얼굴(아래) · 왕관을 코드로 그린다. 아래 두께가 그림에 들어 있어 숫자 · 얼굴을 조금 올린다 |
| `board.webp` (640²) | `app.ts` `drawBoard` | 별 · 구름 · 초승달이 있는 밤하늘 (`--pang-board` 색). 빈 칸은 그 위에 옅은 흰 칸으로 |
| `bg.webp` (720×1290) | `style.css` `body::before` (`data-theme=basic`) | 정령 들판 (위는 하늘, 아래는 둥근 나무 · 버섯 · 꽃 · 반딧불) |

## 받은 그림 (파는 테마 5종 — `<id>` = `jelly` · `gem` · `wood` · `neon` · `xmas`)

| 파일 (`src/art/`) | 쓰는 곳 | 메모 |
| --- | --- | --- |
| `tiles-<id>.webp` (960², 240px 칸 4×4) | `art.ts` `drawTileArt` (위 세 줄) · `drawCellArt` (맨 아래 줄) | 기본 시트와 같은 자리 · 같은 색(단계 구분 그대로)에 재질만 다르다: 젤리(반들반들) · 깎은 보석(금 물림) · 나뭇결 블록 · 어두운 유리에 네온 줄 · 위에 눈이 쌓인 타일. 맨 아래 줄은 판의 빈 칸 (0번 · 2번을 엇갈려 쓴다). 판 바닥은 `Theme.board` 색 그대로 |
| `bg-<id>.webp` (720×1290) | `style.css` `body[data-theme=<id>]::before` | 사탕 나라 · 보물 방 · 장난감 방 · 네온 오락실 · 눈 오는 마을. 가운데는 비어 있다 (12-18 저녁: `bg-wood.webp` 의 나무 블록에 찍혀 있던 엉뚱한 글자 · 숫자를 손으로 지웠다) |

금테(보석함) · 사탕 지팡이 테두리와 내리는 눈(크리스마스)은 그대로 코드(`decorateBoard`). 숫자 글자 색은 테마의 `ink` 그대로 (네온만 흰 글자). 젤리 타일은 받은 그림이 기본 타일과 거의 같아 보여서 그림 위에만(source-atop) 코드로 윤기 · 속 비침 · 아래 그늘을 얹는다 (`art.ts` `jellyGloss`). 빛 정령(768 부터)의 숫자는 크림 바탕에서 흐려 보여 갈색 쪽으로 진하게 (`darkInk`), 왕관(768 위)은 숫자와 겹치지 않게 작게 그리고 숫자를 조금 올린다.

## 코드 그림

| 무엇 | 어디서 | 메모 |
| --- | --- | --- |
| 타일 바탕 · 빈 칸 · 화면 바탕 (그림을 못 읽을 때) | `themes.ts` `basic` · `jelly` · `gem` · `wood` · `neon` · `xmas` (`body` · `cell` · `page`) | 그림 요청을 막으면 예전 코드 그림 그대로 나온다 |
| 숫자 · 왕관 · 끝날 때 점수 타일 | `themes.ts` `paintTile` · `drawCrown`, `tiles.ts` `scoreTile` | |
| 판 장식 (금테 · 사탕 지팡이 · 눈 · 계절) | `themes.ts` `decorateBoard` | |
| 합쳐질 때 효과 · 칭찬 글 | `fx.ts` | |
| 메인 화면 타일 줄 | `logo.ts` | 지금 테마의 타일 |
| 로비 카드 `shared/images/card-swipe.png` + `.webp` | `scripts/card.html` · `card.ts` | 2026-12-18 오후 다시 찍음: 정령 들판 바탕 그림 + 밤하늘 판 그림 + 받은 타일 (기본 테마 모습). 찍은 뒤 `python scripts/make-webp.py shared/images/card-swipe.png` |
