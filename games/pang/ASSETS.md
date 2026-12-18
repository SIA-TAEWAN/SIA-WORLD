# 시아팡팡 그림

정령 9종 · 정령왕 구슬 · 장애물 · 기본 테마 보드 칸은 SpriteCook 그림이다 (2026-12-18, `src/game/art/*.webp` — 빌드 때 묶인다. asset id 는 `spritecook-assets.json`, 원본은 `art/spritecook/pang/raw/`(git 에 없음), 자르기 · 모으기는 저장소 맨 위에서 `python art/spritecook/pang/build.py`). **코드 그림은 그대로 남아 있다**: 그림을 불러오기 전 · 못 불러오면 예전 코드 그림이 나오고, 불러오면 다음 프레임부터 그림으로 바뀐다 (판은 기다리지 않고 바로 시작). 효과 · 파티클 · 강화 정령의 고리와 화살표 · 시한 정령 숫자 · 테마의 판 장식(눈 · 금테 · 네온 테두리 · 산타 모자)은 코드 그림이다.

지도 챕터 카드 배경 20장(`public/art/maps/ch01~20.webp`, 912×560, 11~20장은 시즌2)도 SpriteCook 그림 — 원본은 `art/spritecook/`, 자르기·WebP 만들기는 `python art/build_maps.py`. 그림을 못 읽으면 크림 판 그대로 보인다.

| 무엇 | 파일 |
| --- | --- |
| 정령 9종 · 정령왕 구슬 | 그림 `src/game/art/spirits.webp` (200px 칸 5×4, 순서 = `spirits.js` `SPRITE`, 아래 두 줄 = 같은 차례의 **눈 감은 칸**). 그리기는 `src/game/spirits.js` `draw(ctx, kind, time, special, look)` — 언제나 바로 그린다 (그림이 없으면 코드 그림 · 몸 반지름 약 20). 그림 정령의 움직임은 전부 코드(`drawArt` · `artFx`): 그림은 한 프레임에 한 번만 그리고, 정령마다 발밑을 잡고 늘이기 · 기울이기(불 일렁임 · 물 출렁임 · 바람 살랑 · 번개 떨림 · 풀 흔들림 · 땅 들썩 · 빛 맥박 · 어둠 꿈틀 · 하트 두근)와 점 · 선 몇 개(불티 · 물빛 · 바람결 · 불꽃 줄 · 도는 잎 · 돌멩이 · 반짝임 · 어둠 알갱이 · 작은 하트)를 얹는다. 3.7초마다 0.12초 눈을 깜빡인다 (`blinking`, 정령마다 때가 다름 · `time` 0.4 근처는 언제나 뜬 눈 — 블록 · 스와이프가 그 모습을 미리 그려 둔다). `look` 쪽으로 조금 기운다. 눈 감은 칸은 고쳐 받은 시트에서 눈 둘레만 옮겨 붙인 것이라(`build.py` `blink`) 깜빡일 때 몸이 떨리지 않는다. `artReady()` · `onArt(fn)` = 그림을 불러왔는지 / 불러오면 한 번 부르기 (정령을 미리 그려 두는 캐시용). **블록 · 스와이프 · 상자가 이 파일을 가져다 쓴다** |
| 강화 정령 (고리 · 화살표 · 두근거리는 빛) | `src/game/spirits.js` `lineMark` (코드) |
| 얼음 2종 · 상자 2종 · 덩굴 · 열매 · 자물쇠 · 어둠 안개 · 정령 문 2색 · 빛 바닥 | 그림 `src/game/art/blocks.webp` (200px 칸 4×3, 순서 = `src/ui/blocks.js` `CELL`). 자물쇠는 정령 색으로 물들이고(`lockSprite`), 덩굴은 가운데를 비워 묶인 정령 얼굴이 보인다(`vineSprite`) |
| 기본 테마 보드 칸 두 색 | 그림 `src/game/art/cells.webp` (`blocks.js` `cellSprite`, `themes.js` `basicCell`) |
| 파는 테마 5종 보드 칸 (젤리 사탕 · 보석함 · 원목 장난감 · 네온 오락실 · 크리스마스) | 그림 `src/game/art/theme-cells.webp` (128px 칸 5×2, 윗줄 밝은 칸 · 아랫줄 어두운 칸, 순서 = `blocks.js` `THEME_CELL`). `themes.js` `artCell(id, 코드 칸, 위에 얹을 것)` — 그림이 없으면 예전 코드 칸(`jellyCell` …), 네온은 그림 칸 위에 색이 바뀌는 네온 줄(`neonLine`)을 코드로 얹는다. 테마 창의 미리보기도 같은 칸 그림 |
| 얼음 · 상자 · 덩굴의 코드 그림(대체) · 특수 효과 · 파티클 | `src/ui/app.js` |
| 시즌2 장애물의 코드 그림(대체) · 시한 정령 숫자: 열매 · 색 자물쇠 · 어둠 안개 · 빛 바닥 · 정령 문 | `src/ui/app.js` (`drawNut` · `drawLock` · `drawFog` · `drawPaint` · `drawBombBadge` · `drawPortalMark`, 색은 `BLOCK`) |
| 챕터 배경 20종 · 정령 마당 | `src/ui/scene.js` (`paintBg`, 10~19 = 시즌2) |
| 시즌2 지도 카드 (11~20장) | SpriteCook (`spritecook-assets.json`), `python art/build_maps.py --from 11 --to 20` |
| 로비 카드 | `shared/images/card-pang.png` · `.webp` (640×400, SpriteCook 그림: 크림 틀 판 + 그림 정령 + 정령 마당. 원본 `raw/card.png` 가 있으면 `build.py` 가 가운데를 잘라 만든다) |

색: 보드 바닥 밤하늘 `#2B2350`, 칸 `#352B5E` / `#3C3268`, 판 테두리는 DESIGN.md 의 크림 판 + 갈색 외곽선.
