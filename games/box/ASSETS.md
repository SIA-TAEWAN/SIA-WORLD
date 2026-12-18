# 시아상자 그림

모든 테마(기본 + 파는 5종)의 바닥 · 벽 · 상자와 화면 바탕, 정령 둥지는 SpriteCook 그림이다 (2026-12-18, 기본 `src/ui/art/tiles.webp` · `bg.webp`, 파는 테마 `tiles-<id>.webp` · `bg-<id>.webp` — 빌드 때 묶이고 파는 테마 것은 그 테마를 쓸 때 · 테마 창을 열 때 불러온다. asset id 는 `spritecook-assets.json`, 원본은 `art/spritecook/box/raw/`(git 에 없음), 자르기 · 모으기는 저장소 맨 위에서 `python art/spritecook/box/build.py`). **코드 그림은 그대로 남아 있다**: 그림을 불러오기 전 · 못 불러오면 예전 코드 그림(화면 바탕은 하늘 · 테마 그라데이션)이 나온다. 정령은 시아팡팡 그림을 그대로 가져다 쓴다. 효과는 코드 그림.

| 무엇 | 어디서 |
| --- | --- |
| 정령 9종 (플레이어 · 상자에서 고개 내미는 정령) | `games/pang/src/game/spirits.js` (+ 그림 `games/pang/src/game/art/spirits.webp`) 를 빌드 때 가져옴 (`src/ui/art.ts` `KINDS` · `playerKind(stage)` · `boxKind(stage, i)` — 판 번호로 돌아가며 고른다). 팡팡 정령을 고치면 여기도 바뀐다 |
| 정령 마당 (게임 화면 아래) | `games/pang/src/ui/scene.js` (시아블록과 같은 방식) |
| 기본 테마 바닥 2색 · 벽(앞면 · 윗면) · 닫힌 상자 · 열린 상자 · 뚜껑, 정령 둥지 | 그림 `src/ui/art/tiles.webp` (200px 칸 4×2, 순서 = `src/ui/sprites.ts` `CELL`). 테마의 `art: true` 일 때 쓴다 (`art.ts` `paintStatic` · `boxArt` · `nestBase`). 벽은 아래 칸도 벽이면 윗면, 아니면 벽돌 앞면. `artVersion()` 이 판 바탕 캐시를 다시 그리게 한다 |
| 파는 테마 5종 (젤리 · 보석 · 원목 · 네온 · 크리스마스) 의 바닥 2색 · 벽(앞면 · 윗면) · 닫힌 상자 · 열린 상자 · 뚜껑 | 그림 `src/ui/art/tiles-<id>.webp` (같은 200px 칸 4×2, 8번째 칸은 비어 있다 — 둥지는 모든 테마가 기본 시트 것). 닫힌 · 열린 상자는 같은 배율로 칸 아래에 붙어 있고, 테마의 `pic` (`themes.ts`: `rim` 열린 상자 앞 테두리 높이 · `lid: false` 뚜껑이 열린 상자 그림에 붙어 있음 = 보석함) 으로 맞춘다. 테마 창의 작은 판도 같은 그림 (`theme-shop.ts`, 늦게 온 그림은 `onArt` 로 다시 그린다) |
| 화면 바탕 (기본 = 밤의 정령 창고, 파는 테마 = 사탕 나라 · 보물 방 · 놀이방 · 네온 오락실 거리 · 크리스마스 밤) | 그림 `src/ui/art/bg.webp` (540×960) · `bg-<id>.webp` (540×968, 시아블록의 같은 테마와 같은 그림) — `sprites.ts` `setPageBg` (테마를 바꿀 때 `useTheme` 이 부른다) 가 다 불러온 뒤 `.pagebg` 로 깐다. 그 전 · 실패하면 body 의 테마 바탕 |
| 위의 코드 그림(대체: 모든 테마의 바닥 · 벽 · 상자) · 목적지 위 상자의 정령 + 빛 | `src/ui/art.ts` (`paintStatic` 은 판 · 칸 크기 · 테마가 바뀔 때만 한 번, 움직이는 것은 매 프레임). 둥지와 '목적지 위 상자'는 모든 테마에서 같은 모양이라 작은 화면에서도 구별된다 |
| 테마 6종 (기본 밤하늘 창고 · 젤리 · 보석 · 원목 · 네온 · 크리스마스) | `src/ui/themes.ts` (판 · 바닥 · 벽 · 상자 모양과 페이지 배경만, 정령 · 둥지는 그대로). 값 · 가격은 `src/ui/theme-data.ts` |
| 반짝임 · 먼지 · 칭찬 글자 | `src/ui/fx.ts` |
| 첫 화면 로고 그림 | `src/ui/logo.ts` |
| 산타 모자 (12월) | `shared/season.js` `santaHat` |
| 로비 카드 | `shared/images/card-box.png` + `.webp` (640×400) — `npm run dev` 로 `scripts/card.html` 을 열어 캔버스를 찍었다 (지금 게임 모습: 화면 바탕 그림 + 기본 테마 판 그림 + 팡팡 정령 그림. 찍은 뒤 `python scripts/make-webp.py shared/images/card-box.png`) |

색: 기본 테마 판 바닥 밤하늘 `#2B2350`, 칸 `#352B5E` / `#3C3268` (= `shared/theme.js` `PANG`), 판 둘레는 DESIGN.md 의 크림 판 + 갈색 외곽선.
판 미리 보기: `scripts/levels.html` (코드 그림, 판마다 자동으로 풀어 볼 수 있다).
