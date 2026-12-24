# 시아상자 그림 · 소리

판 그림과 화면 바탕은 SpriteCook 그림, 정령은 시아팡팡 그림, 효과는 코드 그림이다.
그림을 불러오기 전이거나 못 불러오면 **코드 그림이 대신 나온다** (바탕은 테마 그라데이션).

## 무엇이 어디에

| 무엇 | 어디 | 크기 · 모양 |
| --- | --- | --- |
| 기본 테마 판 시트 | `src/ui/art/tiles.webp` | 800×400, 200px 칸 4×2 |
| 파는 테마 5종 판 시트 | `src/ui/art/tiles-<id>.webp` (`jelly` `gem` `wood` `neon` `xmas`) | 800×400, 같은 칸 차례. 8번째 칸은 비어 있다 |
| 기본 화면 바탕 (밤의 정령 창고) | `src/ui/art/bg.webp` | 540×960 |
| 파는 테마 화면 바탕 | `src/ui/art/bg-<id>.webp` | 540×968. 시아블록의 같은 테마와 같은 그림 |
| 정령 9종 (플레이어 · 상자 속 정령) | `games/pang/src/game/spirits.js` + `games/pang/src/game/art/spirits.webp` | 빌드 때 가져온다. 팡팡 정령을 고치면 여기도 바뀐다 |
| 정령 마당 (게임 화면 아래) | `games/pang/src/ui/scene.js` | 시아블록과 같은 방식 |
| 로비 카드 | `shared/images/card-box.png` + `.webp` | 640×400 |
| 배경음 | `shared/audio/bgm/box/main.mp3` · `boss.mp3` | 깨면 공용 `common/win.mp3` |
| 효과음 | `shared/sound.js` 의 `boxStep` `boxBump` `boxPush` `boxIn` `boxOut` `boxUndo` `boxRestart` `boxClear` `boxChapter` | ZzFX (파일 없음) |

판 시트의 칸 차례 (`src/ui/sprites.ts` `CELL`, `art/spritecook/box/build.py` 와 같아야 한다):

| 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 바닥 | 밝은 바닥 | 벽 앞면 | 벽 윗면 | 닫힌 상자 | 열린 상자 | 뚜껑 | 둥지 |

- 둥지는 모든 테마가 기본 시트 것을 쓴다.
- 벽은 아래 칸도 벽이면 윗면, 아니면 앞면을 그린다.
- 닫힌 · 열린 상자는 같은 배율로 칸 아래에 붙어 있다. 테마의 `pic` (`themes.ts`) 으로 맞춘다: `rim` = 열린 상자 앞 테두리 높이, `lid: false` = 뚜껑이 열린 상자 그림에 붙어 있음(보석함).
- 파는 테마 그림은 그 테마를 쓸 때 · 테마 창을 열 때 불러온다. 늦게 온 그림은 `onArt` 로 다시 그린다.
- 화면 바탕은 `sprites.ts` `setPageBg` 가 다 불러온 뒤 `.pagebg` 로 깐다.

## 코드 그림

| 무엇 | 어디 |
| --- | --- |
| 판 그리기 (그림 · 대체 코드 그림), 목적지 위 상자의 정령 + 빛 | `src/ui/art.ts` (`paintStatic` 은 판 · 칸 크기 · 테마가 바뀔 때만, `boxArt`, `nestBase`) |
| 정령 고르기 | `art.ts` `KINDS` · `playerKind(stage)` · `boxKind(stage, i)` — 판 번호로 돌아가며 |
| 테마 6종의 색 · 모양 | `src/ui/themes.ts` (값 · id 는 `theme-data.ts`) |
| 반짝임 · 먼지 · 칭찬 글자 · 고리 · 번쩍 · 색종이 · 숫자 굴림 | `src/ui/fx.ts` |
| 첫 화면 로고 그림 | `src/ui/logo.ts` |
| 산타 모자 (12월) | `shared/season.js` `santaHat` |
| 판 미리 보기 | `scripts/levels.html` (코드 그림, 판마다 자동으로 풀어 볼 수 있다) |

- 둥지와 '목적지 위 상자' 는 모든 테마에서 같은 모양이라 작은 화면에서도 구별된다.
- `artVersion()` 이 바뀌면 판 바탕 캐시를 다시 그린다.
- 기본 테마 색: 판 `#2B2350`, 칸 `#352B5E` / `#3C3268`. 판 둘레는 DESIGN.md 의 크림 판 + 갈색 외곽선.

## 만든 방법 · 다시 만들기

- SpriteCook asset id 와 모델 · 참고 그림은 `spritecook-assets.json` 에 있다 (2026-12-18 제작).
  - 판 시트: `gemini-nano-banana-3`, 2K 투명. 기본 시트는 시아팡팡 ch01 지도를 style 로, 파는 테마 시트는 기본 시트를 reference 로.
  - 기본 바탕: `gemini-nano-banana-3` 1K 9:16. 파는 테마 바탕: `gemini-nano-banana-2.1` 1K 9:16, 시아블록 바탕을 style 로.
- 원본은 `art/spritecook/box/raw/` 에 둔다 (git 에 없음). 이름: `tiles.png` · `bg.png` · `<id>.png` · `bg-<id>.png`.
- 자르기 · 모으기: 저장소 맨 위에서 `python art/spritecook/box/build.py`. 원본이 있는 것만 다시 만든다.
- 로비 카드: `npm run dev` 로 `scripts/card.html` 을 열어 캔버스를 찍고, `python scripts/make-webp.py shared/images/card-box.png`.
- 배경음 받는 곳 · 검색어는 `shared/audio/bgm/README.md`.
