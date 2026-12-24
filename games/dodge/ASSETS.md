# 시아피구 그림 · 소리

그림은 화면 그리기에만 쓴다 (규칙 · 서버 확인과 무관). **어떤 그림이든 못 부르면 코드로 그린 그림이나 공용 효과가 대신 나온다.**

## 1. 빌려 쓰는 그림

| 그림 | 위치 | 쓰는 곳 |
| --- | --- | --- |
| 십이지 · 고양이 13명 동작 | `shared/images/side/<id>.png` (칸 192, 발끝 y 186 — `assets.ts` `SIDE`: 0 서기 · 1–4 달리기 · 5–6 점프 · 7 맞음 · 8 던지기) | 경기. 걷기는 달리기 4칸을 천천히 돌린다 |
| 얼굴 · 전신 | `shared/images/zodiac/face` · `zodiac/full` | HUD, 팀 짜기, 컷인 |
| 요괴 한 장 그림 | 시아열두길 `games/twelve/public/art/e-*.png` · `b-*.png` (빌드할 때 가져옴, `assets.ts` `yokaiUrl`) | HUD 얼굴, 컷인, 리그 화면. 동작 시트를 못 부르면 이 그림을 기울여 쓴다 |
| 공용 효과 | `shared/images/pixelfx/<이름>.webp` (재생 `shared/pixelfx.js`) | 아래 4번 |

## 2. 시아피구 전용 그림 (`src/art/*.webp`)

빌드할 때 가져온다 (`assets.ts` `artUrl`). 요괴 시트는 파일이 있으면 자동으로 쓴다 (코드에 목록 없음).

| 그림 | 파일 · 규격 | 쓰는 곳 |
| --- | --- | --- |
| 로비 카드 | `shared/images/card-dodge.png` (640×400) | 로비 |
| 체육관 배경 | `bg-gym.webp` (1280×714) | `paintBg`: 위 67 %(`BG_HORIZON`) = 벽 · 관중석, 아래 = 바닥. 코트 선 · 팀 색 · 현수막 글자는 코드 |
| 요괴 경기장 | `bg-arena.webp` | 리그 8번 팀(염라 대왕단) |
| 피구공 | `ball.webp` (128) | `ballAt` (돌려서 그림, 빛 · 꼬리 색은 코드) |
| 십이지 필살슛 꼬리 | `shotfx.webp` (9×3 칸, 칸 160, 오른쪽으로 날아가는 모양) | `drawShotFx`: 13명 × 걸음슛 · 점프슛 = 칸 0~25, 칸 26 = 요괴 공용 도깨비불. **필살 이름으로 찾는다** |
| 요괴 필살슛 꼬리 | `shotfx2.webp` (9×7 칸, 칸 160) | `data.ts` `YOKAI` 순서 × 걸음슛 · 점프슛. 큰 살쾡이의 '번개 발톱슛'은 고양이 칸을 쓴다. 머리에 물건이 그려진 꼬리(`scene.ts` `SHOT_FX_LEAD`)는 공 바로 뒤에 붙인다 |
| 컷인 집중선 | `cutin.webp` (검정 바탕 흰 선) | 띠 색 위에 `screen` 으로 얹음 |
| 요괴 달리기 · 던지기 · 맞음 | `cap-<id>.webp` × 30 (4칸 × 288×240: 달리기 1 · 달리기 2 · 던지기 · 맞음, 왼쪽을 봄, 발끝 y 228, 키 기준 190 — `CAP`) | `player` |
| 요괴 서기 · 받기 · 점프 · 숙이기 | `act-<id>.webp` × 30 (4칸 × 288×300, 발끝 y 288 — `ACT`) | `player`: 달리기 · 던지기 · 맞음이 아닐 때 |
| 요괴 걷기 | `walk-<id>.webp` × 30 (4칸 × 288×240, 발끝 y 228 — `WALK`) | 걷는 동안 8틱마다 한 칸. 없으면 달리기 2칸을 천천히 |
| 맞음 별 · 탈락 먼지 · 받기 반짝 | `hitfx.webp` (4칸 × 3줄, 칸 192 — `HIT_FX`) | `scene.ts` `artFx`: 칸마다 5틱 |
| 필살 맞음 효과 5종 | `spfx.webp` (4칸 × 5줄, 칸 192 — `SP_FX`: 폭발 · 땅울림 · 기절 · 얼음 · 물보라) | `SP_HIT`: 효과가 있는 필살이 맞았을 때 별 대신. 효과 없는 필살은 `hitfx` 별 |
| 조작 버튼 아이콘 | `ic-run` · `ic-jump` · `ic-throw` · `ic-pass` · `ic-catch` · `ic-duck.webp` (96) | `style.css` `.cbtn::before` |
| 트로피 · MVP 별 | `trophy.webp` (192) · `mvp.webp` (96) | 결과 창 (`app.ts` `resultPop`) |

## 3. 팀 구분

- 선수 그림 둘레에 팀 색 테두리를 두른다 (`scene.ts` `rimmed`, 한 칸씩 만들어 기억, 최대 96칸).
- 내 팀 색 = 고른 유니폼 색 (`data.ts` `UNIFORMS`, 기본 파랑 `#3D8BFF`), 상대 = 빨강 `#FF4D6D` 또는 상대 유니폼 색 (`teamColors`).
- 조끼 그림은 없다. 선수 43명 × 동작 칸마다 따로 그려야 해서 테두리로 대신한다.

## 4. 공용 효과 (pixelfx)

- pixelfx (MIT, © Patch · Hugo Duprez, https://github.com/patch-gg/pixelfx, 라이선스 `shared/images/pixelfx/LICENSE.txt`). `art/pixelfx/build.py` 로 구웠고 원본 id 는 `shared/pixelfx-pack.js`.
- 늘 쓰는 것: 저스트 캐치 `nova`, 필살슛 불꽃 꼬리 `fireball` (꼬리 그림을 못 불렀을 때).
- 전용 그림을 못 불렀을 때만 쓰는 것: 맞음 `hit` · `crit`, 받기 `collect`, 탈락 `poof` (`hitfx` 대신), 필살 맞음 `boom` · `blunt` · `zap` · `frost` · `splash` (`spfx` 대신).
- 반격슛 잔상, '반격 준비!' 표시, 맞는 순간의 멈칫 · 번쩍임은 코드 그리기다.

## 5. 만드는 법

- 모두 SpriteCook `gemini-nano-banana-2.1` (1K)으로 그렸다. asset id 와 원본 파일 이름은 `spritecook-assets.json`.
- 원본 PNG 는 git 에 없다. SpriteCook 에서 받아 한 폴더에 두고 아래를 돌린다.

```
python games/dodge/art/build.py <원본 PNG 폴더>
```

- 원본이 없는 단계는 건너뛴다. 새 그림만 받아 두고 돌려도 된다.
- 일관되게 그리는 법:
  - 배경: 체육관 그림을 style 로 요괴 경기장을 그렸다.
  - 요괴 동작 시트: 열두길 요괴 그림을 reference 로, 두 명씩 한 장에 그려 `PAIRS` 가 나눈다.
  - `act-` 시트: 이미 있는 달리기 시트를 reference 로, 두 명씩 한 장 (`ACTS`). 크기는 `cap-<id>.webp` 의 달리기 칸 키에 맞춘다 (`ACT_K` 로 손봄).
  - `walk-` 시트: `act-` 의 서기 칸을 네 명씩 세로로 붙인 그림을 reference 로, 한 장에 네 명 × 4칸 (`WALKS`). 크기는 서기 칸에 맞춘다 (`WALK_K`).
  - 맞음 효과: `hitfx` 를 style 로 `spfx` 를 그렸다.
- `build.py` 안의 손본 값 (원본으로 다시 만들어도 같은 결과가 나오게 적어 둔 것):

| 이름 | 내용 |
| --- | --- |
| `YFX` | 요괴 필살슛 꼬리를 원본 7장의 어느 칸에서 가져올지. 요괴 순서 · 필살 이름을 바꾸면 같이 고친다 (vitest 가 알려 줌) |
| `FX_FIX` · `YFX_BOOST` | 판에서 잘 안 보이던 꼬리를 진하게 (추적슛 발자국 등) |
| `WALK_FLIP` · `WALK_FLIP_CELLS` | 오른쪽을 보고 나온 걷기 줄 · 칸 뒤집기 (`gumiho` · `spirit` · `yeomra` 전체, `lynx2` · `spirit2` 2~4번째, `toad` 4번째) |
| `CAP_CELL_K` | `guard2` 의 던지기 · 맞음 칸 키 맞추기 |

- 로비 카드를 코드로 그리는 예전 스크립트 `art/dodge/card.py` 가 남아 있다. 지금 카드는 SpriteCook 그림이다 (`build.py` `card`).

## 6. 그림 그대로 둔 것

- 살쾡이 `lynx` · 큰 살쾡이 `lynx2` · 장산범 `tiger2` 는 네 발로 서 있다가 던질 때 · 맞을 때 두 발로 일어서 키가 1.2~1.4배가 된다.
- 장산범의 서기 칸은 엎드린 자세라 걷다 서면 자세가 크게 바뀐다.
- 진흙 요괴 `mud` 는 받기 칸에만 다리가 있고 달리기 두 칸의 키가 출렁인다.

## 7. 소리

- 배경음: `shared/audio/bgm/dodge/main.mp3` (경기), `boss.mp3` (리그 8번 팀 · 연장전). 메뉴와 결과는 공용 `common`.
- 효과음은 `shared/sound.js` 의 공용 소리를 쓴다.
