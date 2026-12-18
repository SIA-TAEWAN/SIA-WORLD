# 시아피구 그림 메모

## 지금 쓰는 그림 (다른 곳에서 빌림)

- 선수 13명: 공용 옆모습 시트 `shared/images/side/<id>.png` (0 idle · 1–4 run · 5–6 jump · 7 hurt · 8 attack), 얼굴 `shared/images/zodiac/face`, 전신 `shared/images/zodiac/full` (팀 짜기 · 컷인).
- 요괴 팀: 시아열두길 `games/twelve/public/art/e-*.png` · `b-*.png` (빌드할 때 가져옴, `src/assets.ts`). 주장 8명은 아래 동작 시트가 있고, 나머지 요괴는 한 장짜리라 기울이기 · 통통 튀기로 움직임을 흉내 냄.

## 시아피구 전용 그림 (SpriteCook, 2026-12-17 — REDRAW-QUEUE 20 · 21)

asset id 는 `spritecook-assets.json`. 원본 PNG 는 git 에 없고, `python games/dodge/art/build.py <원본 폴더>` 가 아래 파일을 만든다. `src/art/*.webp` 는 빌드할 때 가져온다 (`assets.ts` `artUrl`). **그림을 못 부르면 예전 코드 그림이 그대로 나온다** (`scene.ts`).

| 그림 | 파일 | 쓰는 곳 |
| --- | --- | --- |
| 로비 카드 | `shared/images/card-dodge.png` (640×400) | 로비 |
| 체육관 배경 | `src/art/bg-gym.webp` (1280×714) | `paintBg`: 위 67 %(`BG_HORIZON`) = 벽 · 관중석을 먼 쪽 바닥선에 맞춰, 아래 = 나무 바닥. 코트 선 · 팀 색 · 현수막 글자는 코드 |
| 요괴 경기장 (결승) | `src/art/bg-arena.webp` | 같은 곳, `arena` (염라 대왕단) |
| 피구공 | `src/art/ball.webp` (128) | `ballAt` (돌려서 그림, 빛 · 꼬리 색은 코드) |
| 필살슛 꼬리 27종 | `src/art/shotfx.webp` (9×3 칸, 160px, 오른쪽으로 날아가는 모양) | `drawShotFx`: 십이지 · 고양이 13명 × 걸음슛 · 점프슛 = 칸 0~25 (필살 이름으로 찾음), 날아가는 쪽으로 돌려 공 뒤에 그림. 못 부르면 pixelfx 불꽃 꼬리. 2026-12-18: 판에서 거의 안 보이던 추적슛 발자국을 진하게 (`build.py` `FX_FIX`) |
| 요괴 필살슛 꼬리 59종 (2026-12-18) | `src/art/shotfx2.webp` (9×7 칸, 160px) | `drawShotFx`: 요괴 30명 × 걸음슛 · 점프슛 = 칸 0~59, `data.ts` `YOKAI` 순서 (`build.py` `YFX` 가 원본 7장에서 칸을 고름; 큰 살쾡이의 '번개 발톱슛' 은 고양이와 이름이 같아 고양이 칸을 씀). 이름으로 찾으므로 요괴 순서 · 필살 이름을 바꾸면 `YFX` 도 같이 (vitest 가 알려 줌). 머리에 물건이 그려진 꼬리 (도토리 · 불바퀴 · 해골 · 열쇠 …, `scene.ts` `SHOT_FX_LEAD`) 는 공이 물건을 가리지 않게 공 바로 뒤에 붙임. 이 장을 못 부르면 예전처럼 공용 칸 26 (도깨비불) |
| 컷인 집중선 | `src/art/cutin.webp` (검정 바탕 흰 선) | `cutin`: 띠 색 위에 `screen` 으로 얹음 |
| 요괴 동작 30명 (주장 8 + 2026-12-18 나머지 22) | `src/art/cap-<id>.webp` (4칸 × 288×240: 달리기 1 · 달리기 2 · 던지기 · 맞음, 왼쪽을 봄, 발끝 y 228, 키 기준 190 — `assets.ts` `CAP`) | `player`: `cap-<요괴 id>.webp` 가 있으면 자동으로 씀 (코드에 목록 없음). 나머지 22명은 열두길 요괴 그림을 reference 로 두 명씩 한 장에 그려 `build.py` `PAIRS` 가 나눔. 서기 · 받기 · 숙이기 · 점프는 원래 한 장 그림, 시트를 못 부르면 그 그림을 기울여 씀 |
| 조작 버튼 아이콘 | `src/art/ic-run · ic-jump · ic-throw · ic-pass · ic-catch · ic-duck.webp` (96; 숙이기 = 아래 화살표 + 눌린 용수철, 2026-12-18) | `style.css` `.cbtn::before` |
| 결과 트로피 · MVP 별 | `src/art/trophy.webp` (192) · `mvp.webp` (96) | 결과 창 제목(이겼을 때) · MVP 줄 (`app.ts` `resultPop`) |

## 아직 코드 그림 · 안 그린 것

1. 맞았을 때 효과는 pixelfx 그대로.
2. 요괴의 서기 · 받기 · 점프 동작 (원래 한 장 그림을 씀).
3. 팀 유니폼 (색 바뀌는 조끼) — PRD 7 의상, 아직 기능 없음.

## pixelfx 효과 (2026-12-08)

- 그림: `shared/images/pixelfx/<이름>.webp` — pixelfx (MIT, © Patch · Hugo Duprez, https://github.com/patch-gg/pixelfx, 라이선스 `shared/images/pixelfx/LICENSE.txt`) 의 효과를 `art/pixelfx/build.py` 로 구운 것. 원본 id 는 `shared/pixelfx-pack.js` 의 `src`.
- 재생: `shared/pixelfx.js` (`src/ui/scene.ts`). 화면 그리기에만 쓰고 규칙 · 서버 검증과는 무관. 그림을 못 읽으면 효과만 빠지고 원래 코드 효과는 그대로.
- 쓰는 곳: 필살슛 불꽃 꼬리 `fireball` (공 지름의 약 4배, 날아가는 쪽으로 돌림), 맞음 `hit` · 필살 맞음 = 효과별 `crit` / 폭발 `boom` / 땅울림 `blunt` / 기절 `zap` / 얼음 `frost` / 느려짐 `splash`, 받기 `collect`, 탈락 `poof`.
