# 시아스와이프 그림

2026-12-18 디자인: 기본 테마의 타일 바탕 · 판 바닥 · 화면 바탕을 SpriteCook 그림으로 바꿨다 (그 전에는 그림 파일 없이 모두 코드 그림).
그림 파일은 `src/art/*.webp` (빌드에 들어간다), 자산 id 는 `spritecook-assets.json`, 원본에서 만드는 법은 `art/spritecook/swipe/build.py` (원본 PNG 는 git 에 없다).
**코드 그림은 그대로 남아 있다**: `src/ui/art.ts` 가 그림을 먼저 읽어 보고 (`loadArt`, 첫 화면 전에 최대 1.5초 · 늦게 오면 `onArt` 로 다시 그린다), 못 읽으면 `themes.ts` 의 `basic` 바탕 · 밤하늘 색 판 · 하늘 그라데이션이 나온다.
정령 얼굴 · 정령 마당은 시아팡팡 코드 그림(`games/pang/src/game/spirits.js` · `src/ui/scene.js`)을 그대로 가져다 쓴다 — 여기서 고치지 않는다.

## 받은 그림 (기본 테마에서만)

| 파일 (`src/art/`) | 쓰는 곳 | 메모 |
| --- | --- | --- |
| `tiles.webp` (960×720, 240px 칸 4×3) | `themes.ts` `paintTile` → `art.ts` `drawTileArt` | 숫자 단계마다 한 장 (`artIndex`): 1 물(파랑, 물결) · 2 불(주황, 불꽃) · 3 바람 · 6 잎 · 12 번개 · 24 흙 · 48 하트 · 96 어둠(달 · 별) · 192 물방울 보석 겹테 · 384 불꽃 보석 겹테 · 768 금테 · 그 위 무지개 보석 금틀. 가운데는 비어 있고 그 위에 숫자(위) · 정령 얼굴(아래) · 왕관을 코드로 그린다. 아래 두께가 그림에 들어 있어 숫자 · 얼굴을 조금 올린다 |
| `board.webp` (640²) | `app.ts` `drawBoard` | 별 · 구름 · 초승달이 있는 밤하늘 (`--pang-board` 색). 빈 칸은 그 위에 옅은 흰 칸으로 |
| `bg.webp` (720×1290) | `style.css` `body::before` (`data-theme=basic`) | 정령 들판 (위는 하늘, 아래는 둥근 나무 · 버섯 · 꽃 · 반딧불) |

## 코드 그림

| 무엇 | 어디서 | 메모 |
| --- | --- | --- |
| 타일 바탕 (그림을 못 읽을 때 · 파는 테마) | `themes.ts` `basic` · `jelly` · `gem` · `wood` · `neon` · `xmas` | 파는 테마 5종(해피코인 40)은 판 · 타일 · 화면 바탕을 모두 코드로 그린다 (`Theme.page` · `board` · `cell`) — 받은 그림을 쓰지 않는다 |
| 숫자 · 왕관 · 끝날 때 점수 타일 | `themes.ts` `paintTile` · `drawCrown`, `tiles.ts` `scoreTile` | |
| 판 장식 (금테 · 사탕 지팡이 · 눈 · 계절) | `themes.ts` `decorateBoard` | |
| 합쳐질 때 효과 · 칭찬 글 | `fx.ts` | |
| 메인 화면 타일 줄 | `logo.ts` | 지금 테마의 타일 |
| 로비 카드 `shared/images/card-swipe.png` | `scripts/card.html` | 예전 코드 타일로 찍은 것 (이번에 바꾸지 않음) |
