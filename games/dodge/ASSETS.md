# 시아피구 그림 메모

## 지금 쓰는 그림 (다른 곳에서 빌림)

- 선수 13명: 공용 옆모습 시트 `shared/images/side/<id>.png` (0 idle · 1–4 run · 5–6 jump · 7 hurt · 8 attack), 얼굴 `shared/images/zodiac/face`, 전신 `shared/images/zodiac/full` (팀 짜기 · 컷인).
- 요괴 팀: 시아열두길 `games/twelve/public/art/e-*.png` · `b-*.png` (빌드할 때 가져옴, `src/assets.ts`). 경기에서는 아래 동작 시트(`cap-` · `act-`)를 쓰고, 이 한 장 그림은 HUD 얼굴 · 컷인과 시트를 못 불렀을 때(기울이기 · 통통 튀기로 흉내)에 쓴다.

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
| 요괴 동작 30명 (주장 8 + 2026-12-18 나머지 22) | `src/art/cap-<id>.webp` (4칸 × 288×240: 달리기 1 · 달리기 2 · 던지기 · 맞음, 왼쪽을 봄, 발끝 y 228, 키 기준 190 — `assets.ts` `CAP`) | `player`: `cap-<요괴 id>.webp` 가 있으면 자동으로 씀 (코드에 목록 없음). 나머지 22명은 열두길 요괴 그림을 reference 로 두 명씩 한 장에 그려 `build.py` `PAIRS` 가 나눔. 서기 · 받기 · 점프 · 숙이기는 아래 `act-` 시트, 시트를 못 부르면 원래 한 장 그림을 기울여 씀 |
| 요괴 서기 · 받기 · 점프 · 숙이기 30명 (2026-12-18 2차) | `src/art/act-<id>.webp` (4칸 × 288×300: 서기 · 받기 · 점프 · 숙이기, 왼쪽을 봄, 발끝 y 288, 배율은 `cap-` 과 같음 — `assets.ts` `ACT`) | `player`: 달리기 · 던지기 · 맞음이 아닐 때. 이미 있는 달리기 시트(`pair<n>` · `cap-<id>`)를 reference 로 두 명씩 한 장에 그려 `build.py` `ACTS` 가 나누고, 크기는 `cap-<id>.webp` 의 달리기 칸 키에 맞춤 (`ACT_K` 로 손봄). 못 부르면 원래 한 장 그림 (숙이기 = 눌러 그리기) |
| 맞음 별 · 탈락 먼지 · 받기 반짝 (2026-12-18 2차) | `src/art/hitfx.webp` (4칸 × 3줄, 칸 192 — `assets.ts` `HIT_FX`) | `scene.ts` `artFx` · `drawArtFx`: 칸마다 5틱. 보통 맞음 · 필살 맞음의 별(pixelfx `hit` · `crit` 자리), 탈락(`poof` 자리), 받기(`collect` + 흰 고리 자리). 못 부르면 예전 pixelfx · 코드 효과 그대로 |
| 필살 맞음 효과 5종 (2026-12-18 3차) | `src/art/spfx.webp` (4칸 × 5줄, 칸 192 — `assets.ts` `SP_FX`: 폭발 · 땅울림 · 기절 · 얼음 · 물보라) | `scene.ts` `SP_HIT` · `artFx(…, 'spfx')`: 필살슛이 맞았을 때 효과별 그림 (폭발 `blast` · 기절 `stun` · 얼음 `freeze` · 물보라 `slow`; 이때는 별을 얹지 않는다 — 효과가 가려짐), 땅울림 `quake` 사건의 먼지 고리. 효과가 없는 필살(`none` · `pierce` · 맞은 선수의 `quake`)은 `hitfx` 별 그대로. 못 부르면 예전 pixelfx (`boom` · `zap` · `frost` · `splash` · `blunt`) + 별 · 코드 고리 |
| 요괴 걷기 30명 (2026-12-18 3차) | `src/art/walk-<id>.webp` (4칸 × 288×240, 왼쪽을 봄, 발끝 y 228, 배율은 `cap-` 과 같음 — `assets.ts` `WALK`) | `player`: 땅에서 걷는 동안 8틱마다 한 칸. `act-<id>.webp` 의 서기 칸을 네 명씩 위에서 아래로 붙여 올린 그림을 reference 로 한 장에 네 명 × 4칸을 그려 `build.py` `WALKS` 가 나누고, 크기는 서기 칸 키에 맞춤 (`WALK_K` 로 손봄, 오른쪽을 보고 나온 줄은 `WALK_FLIP`, 몇 칸만 오른쪽을 본 것은 `WALK_FLIP_CELLS`). 못 부르면 예전처럼 달리기 2칸을 천천히 |
| 조작 버튼 아이콘 | `src/art/ic-run · ic-jump · ic-throw · ic-pass · ic-catch · ic-duck.webp` (96; 숙이기 = 아래 화살표 + 눌린 용수철, 2026-12-18) | `style.css` `.cbtn::before` |
| 결과 트로피 · MVP 별 | `src/art/trophy.webp` (192) · `mvp.webp` (96) | 결과 창 제목(이겼을 때) · MVP 줄 (`app.ts` `resultPop`) |

## 2026-12-18 저녁 검토에서 고친 것

요괴 30명의 동작 칸 12개(서기 · 받기 · 점프 · 숙이기 / 걷기 4 / 달리기 2 · 던지기 · 맞음)를 한 장에 모아 보고, 운영 빌드 경기 화면에서 자세별로 캡처해 확인했다. 원본 PNG 가 없어 아래는 **게임에 든 webp 를 직접** 고쳤고, 같은 내용을 `build.py` 에도 적어 두었다 (원본으로 다시 만들어도 같은 결과).

- 걷기 칸이 서기 · 달리기와 반대쪽(오른쪽)을 보던 것: 숲 정령 `spirit` · 염라대왕 `yeomra` 는 네 칸 모두 (`WALK_FLIP`), 큰 살쾡이 `lynx2` · 큰 숲 정령 `spirit2` 는 2~4번째 칸, 두꺼비 `toad` 는 4번째 칸만 (`WALK_FLIP_CELLS` — 걷는 동안 8틱마다 좌우로 뒤집혀 보였다).
- 수문장 대장 `guard2` 의 던지기 · 맞음 칸이 다른 칸보다 한 치수 작던 것 (키 164 · 167 → 184 · 187px, `CAP_CELL_K`).
- 탈락 먼지(`hitfx` 둘째 줄)를 발 자리가 아니라 쓰러진 몸 한가운데에 (`scene.ts` `out`).

남긴 것 (취향 · 다시 그려야 하는 것): 살쾡이 `lynx` · 큰 살쾡이 · 장산범 `tiger2` 는 네 발로 서 있다가 던질 때 · 맞을 때 두 발로 일어서 키가 1.2~1.4배가 된다 (그림 그대로). 장산범의 서기 칸은 엎드린 자세라 걷다 서면 자세가 크게 바뀐다. 진흙 요괴 `mud` 는 받기 칸에만 다리가 있고 달리기 두 칸의 키가 156 · 199px 로 출렁인다 (덩어리라 통통 튀는 것처럼 보임). 얼음 · 기절 · 느려짐이 이어지는 동안의 표시는 없다 (맞는 순간의 `spfx` 뿐, 쓰러진 자세로만 보임).

## 팀 구분 (2026-12-18 2차)

- 선수 그림 둘레에 팀 색 테두리 (내 팀 파랑 `#3D8BFF` · 상대 빨강 `#FF4D6D`, 화면에서 약 2.6px): `scene.ts` `rimmed` 가 그림 한 칸의 실루엣을 팀 색으로 번지게 깔고 그 위에 그림을 얹어 기억해 둔다 (최대 96칸, 탭이 돌아오면 다시 만듦). 십이지 · 요괴 · 대전의 뒤집힌 화면 모두 같은 규칙 (`col`). 캔버스를 못 만들면 테두리 없이 그림만. 발밑 팀 색 고리는 그대로.
- 색 바뀌는 조끼(PRD 7 의상)는 그리지 않았다: 선수 43명 × 동작 칸마다 조끼를 입힌 그림이 따로 있어야 하고 (공용 옆모습 시트 `shared/images/side` 포함), 이미 있는 캐릭터 모습을 바꾸게 된다.

## 아직 코드 그림 · 안 그린 것

1. 팀 유니폼 (색 바뀌는 조끼) — 위 '팀 구분' 의 테두리로 대신함.
2. 필살슛 불꽃 꼬리 (pixelfx `fireball`) 는 그대로 두었다: 꼬리는 `shotfx` · `shotfx2` 가 필살마다 그리고, 불꽃 꼬리는 그 그림을 못 불렀을 때에만 나오는 대체 그림이다 (원본 `spfx2` 셋째 줄에 스티커풍 불꽃 꼬리 4칸이 있지만 쓰지 않음).
3. 십이지 · 고양이 13명의 걷기는 공용 옆모습 시트의 달리기 4칸을 천천히 돌려 씀 (`shared/images/side` 에 걷기 칸이 없음).

## pixelfx 효과 (2026-12-08)

- 그림: `shared/images/pixelfx/<이름>.webp` — pixelfx (MIT, © Patch · Hugo Duprez, https://github.com/patch-gg/pixelfx, 라이선스 `shared/images/pixelfx/LICENSE.txt`) 의 효과를 `art/pixelfx/build.py` 로 구운 것. 원본 id 는 `shared/pixelfx-pack.js` 의 `src`.
- 저스트 캐치 (2026-12-23): pixelfx `nova` 를 받은 선수 자리에 (그림을 못 읽으면 코드 고리 · 글자만). 새 그림 파일은 없다 — 반격슛 잔상 · '반격 준비!' 표시는 코드 그리기.
- 재생: `shared/pixelfx.js` (`src/ui/scene.ts`). 화면 그리기에만 쓰고 규칙 · 서버 검증과는 무관. 그림을 못 읽으면 효과만 빠지고 원래 코드 효과는 그대로.
- 쓰는 곳: 필살슛 불꽃 꼬리 `fireball` (공 지름의 약 4배, 날아가는 쪽으로 돌림), 필살 맞음 = 효과별 폭발 `boom` / 땅울림 `blunt` / 기절 `zap` / 얼음 `frost` / 느려짐 `splash` 은 2026-12-18 3차부터 `spfx.webp` 를 못 불렀을 때만. 맞음 `hit` · `crit`, 받기 `collect`, 탈락 `poof` 는 2026-12-18 부터 `hitfx.webp` 를 못 불렀을 때만.
