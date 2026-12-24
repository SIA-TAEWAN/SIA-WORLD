# 시아공성전 그림 · 소리

그림 주소는 한 곳 `src/assets.ts`. 그림은 화면에만 쓰고 규칙 · 서버 검증과는 무관하다. 그림을 못 읽으면 코드 도형(또는 앞모습 그림)으로 대신하니, 코드 그림은 지우지 않는다.

## 빌려 쓰는 그림

| 무엇 | 파일 | 쓰는 법 · 못 읽으면 |
|---|---|---|
| 영웅 13 옆모습 | `shared/images/side/<id>.png` (960×384, 192 칸: 서기 0 · 달리기 1–4 · 오름 5 · 아야 7 · 공격 8) | 실행 중에 읽는다. `src/ui/hero.ts`. 오른쪽 편은 좌우 뒤집기. 없으면 `shared/images/zodiac/full/<id>.png` → 동그란 몸 |
| 영웅 얼굴 | `shared/images/zodiac/face/<id>.png` | 카드 · 덱 고르기 · 결과 |
| 요괴 9 · 보스 12 앞모습 | `games/defense/public/art/e-<id>.png` · `b-<id>.png` | 빌드 때 `import.meta.glob` (`foeUrl`). 도감 · 출전 준비 · 지도 · 메인. 싸움터에서는 옆모습이 없을 때만 |
| 지역 배경 12 | `shared/images/regions/r01~r12.webp` | 길 뒤 시차 배경 (0.45배). 1:1 · AI 연습은 씨앗으로 고른 지역 |
| 효과 | `shared/images/pixelfx/<이름>.webp` (`shared/pixelfx.js`, 굽기 `art/pixelfx/build.py`, MIT — `shared/images/pixelfx/LICENSE.txt`) | `bolt` 번개 · `hit` 맞음 · `poof` 쓰러짐 · `boom` 성 폭발 · `frost` 얼음 · `blunt` 땅울림. 없으면 효과만 빠진다 |

## 전용 그림 — `src/art/*.webp`

빌드 때 `import.meta.glob` → `artUrl(name)` / `foeSideUrl(id, boss)`.

| 무엇 | 파일 | 크기 | 쓰는 곳 · 못 읽으면 |
|---|---|---|---|
| 십이지 성 × 부서짐 4단계 | `castle-a-0..3` (파랑 = 왼쪽 편) · `castle-b-0..3` (같은 그림, 지붕 · 깃발만 빨강) | 판 480×600, 성문이 오른쪽 | `draw.ts` `drawCastleArt` (256×320 으로 그림, 오른쪽 성은 뒤집기). 없으면 코드 성 `drawCastle` |
| 요괴 성 × 4단계 | `castle-y-0..3` | 같음 | 같음 |
| 보스 성 성문 부적 | `seal` | 200×200 | 보스가 쓰러질 때까지 성문 위. 없으면 보라 고리 |
| 기운 단지 5단계 | `jar-1..5` | 160×160 | `battle.ts` 단지 단추. 없으면 `JAR_SVG` |
| 천둥 북 | `drum` | 160×160 | 필살기 단추. 없으면 `DRUM_SVG` |
| 번개 3 | `bolt-1..3` | 160×400 | pixelfx `bolt` 사이사이에. 없으면 코드 번개 |
| 덱 카드 틀 | `card-frame` | 240×292 | `style.css` `.card` 배경. 없으면 크림 판 색 |
| 요괴 9 · 보스 12 옆모습 (오른쪽 보기) | `side/e-<id>` · `side/b-<id>` | 224×224 · 384×384, 아래 가운데 | 싸움터. 없으면 디펜스 앞모습 |
| 투사체 9 + 불꽃 (오른쪽으로 날아감) | `p-cake` · `p-venom` · `p-wool` · `p-arrow` · `p-arrow-y` · `p-water` · `p-fox` · `p-spirit` · `p-dragon` · `p-spark` | 긴 변 128 | `draw.ts` `SHOT_ART`. 왼쪽으로 쏘면 뒤집는다. 없으면 코드 원 · 선 |
| 땅 띠 12 (좌우로 이어짐) | `ground-r01..r12` | 약 1101×241 (화면 기준의 2배) | `draw.ts` `drawGround`. 없으면 코드 띠 |
| 로비 카드 | `shared/images/card-siege.png` · `.webp` | 640×400 | 로비 |

코드로만 그린 것 (전용 그림 없음): 얼음 종 · 보급 나팔 단추 (`battle.ts` `BELL_SVG` · `HORN_SVG`), 그 효과 (`draw.ts` `case 'skill'`), 금지 카드 (`.card.banned`), 다시 보기 표시.

## 요괴 · 보스는 한 장으로 걷는다

요괴와 보스는 옆모습이 **한 장씩**뿐이다. 걷기 그림은 만들지 않았다. `draw.ts` `drawUnit` 이 몸짓으로 걷게 한다: 발을 디딜 때마다 통 튀고 내려설 때 납작, 좌우로 뒤뚱, 가는 쪽으로 살짝 숙임. 하늘 요괴는 늘었다 줄며 기울고, 보스는 더 천천히. 공격할 때 납작, 맞으면 하얗게.

## 화면 맞춤

- 성은 부서짐 단계마다 그림 폭이 다르다 → `assets.ts` `frontPad` 로 성문 쪽 끝을 맞춘다 (단계가 바뀔 때 성문이 옆으로 튀지 않게).
- 땅 띠: 윗줄은 발끝보다 24 위 (`GROUND_TOP`), 그림 위 17.6 (`GROUND_HEAD`) 은 풀 포기 자리. 띠 아래는 `draw.ts` `LOOK[지역].under` 색.
- 깃털 투구 · 갓이 높은 보스는 몸이 작게 보여 그릴 때만 키운다: `BOSS_SCALE` 수문장 대장 1.12 · 저승사자 1.18.
- 영웅의 편 표시는 그림자 둘레의 편 색 고리.

## 다시 만들기

- 만든 곳: SpriteCook (`gemini-nano-banana-2.1`, pixel 아님). asset id · 공통 스타일 글 · 참고 그림 id · 크레딧은 `spritecook-assets.json` 에 있다.
- 원본 PNG 는 `art/siege/raw/` (git 에 없음 — asset id 로 다시 받는다).
- 자르기 · 줄이기는 저장소 맨 위에서 (Pillow + numpy):

| 스크립트 | 만드는 것 |
|---|---|
| `python art/siege/build.py` | 성 · 단지 · 북 · 번개 · 부적 · 카드 틀 · 요괴 / 보스 옆모습 · 로비 카드 |
| `python art/siege/build3.py` | `castle-y-1` 에 1단계의 지붕 해골 · 오른쪽 등불을 옮겨 붙임. **`build.py` 를 돌린 뒤에는 이것도 다시** |
| `python art/siege/build2.py` | 투사체 `p-*` · 땅 띠 `ground-*` (`build.py` 와 따로 돈다) |

- 지역 배경을 바꾸거나 땅 띠를 다시 그리면 `build2.py` 가 출력하는 `under` 색을 `draw.ts` `LOOK` 에 붙여 넣는다.

## 소리

- 배경음: `shared/audio/bgm/siege/main.mp3` (평소) · `boss.mp3` (보스가 나온 뒤 · 연장전). 결과는 공용 승리 · 패배 음.
- 효과음: 전용 파일 없이 `shared/sound.js` 의 공용 소리를 쓴다.
