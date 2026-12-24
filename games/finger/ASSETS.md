# 시아핑거 — 그림 · 소리

## 어디에 무엇이 있나

| 무엇 | 어디 | 못 읽으면 |
| --- | --- | --- |
| 판 위 대원 (전신) | 공용 `shared/images/zodiac/full/<id>.webp` (키 `full-<id>`, 높이 = 판정 원 반지름 × 2.6) | 구슬 `h-<id>` |
| 대원 얼굴 | 공용 `shared/images/zodiac/face/<id>.webp` | 흰 구슬에 이름 첫 글자 (`src/scenes/art.ts` `makeBall`) |
| 요괴 9종 `e-*` · 보스 12종 `b-*` · 옛 바닥 `tile-*` 4종 · `fx-pop` · `fx-coin` · `p-shuriken` | `public/art/` — 시아돌격대(= 시아디펜스) `public/art`에서 복사한 파일. asset id는 `games/defense/spritecook-assets.json` | 코드 그림 (`art.ts` `ensureArt`) |
| 전용 그림 87장 | `public/art/` — 아래 "전용 그림" | 코드 그림 · 이모지 · 단색 배경 |
| 로비 카드 | `shared/images/card-finger.png` · `.webp` (640×400, `main`을 16:10으로 자른 것) | — |
| 효과 조각 | 코드가 판을 열 때 만드는 흰 그림 16장 `g-*` (`src/scenes/fx.ts`), 물들여 써요 | — |
| 효과음 | 공용 `shared/sound.js` | 소리 없이 진행 |
| 배경음 | `shared/audio/bgm/finger/main.mp3` · `boss.mp3`, 결과는 공용 `common/win` · `lose` | 소리 없이 진행 |

`public/art`에는 모두 115개 파일(약 3.2MB)이 있어요.

판 위 대원 표시는 코드가 그려요: 발밑 그림자와 타입 색 타원(반사형 파랑 · 관통형 주황), 이번 차례는 노란 타원과 머리 위 화살표, 힘 게이지는 발밑 타원을 따라 도는 호. 판정은 원 그대로예요.

## 전용 그림

**`src/artlist.ts`의 `ART_FILES`에 적은 이름만 게임이 받아요.** `tests/feel.test.ts`가 이름마다 파일과 asset id, 9칸 그림의 파일 크기를 확인해요.

| 이름 | 수 | 파일 크기 | 쓰는 곳 |
| --- | --- | --- | --- |
| `wall-field` · `wall-bamboo` · `wall-palace` · `wall-underworld` | 4 | 312×312, 9칸 (모서리 88 · 변 128) | 방 테두리. 벽 안쪽 선이 방 가장자리에 오게 둘러요 (`WALL_INSET` 64) |
| `o-block` | 1 | 136×136, 9칸 (28 · 72) | 네모 돌기둥 |
| `o-thorn` · `o-board` | 2 | 248×248 (40 · 160) · 232×232 (48 · 128), 9칸 | 가시밭 · 빨래판 |
| `o-pillar` · `o-portal` | 2 | 160×160 | 둥근 돌기둥 · 순간이동 구멍 (흑백, 코드가 짝마다 파랑/분홍으로 물들이고 돌려요) |
| `fx-laser` · `fx-laser-v` | 2 | 256×64 | 가로 레이저(분홍) · 세로 레이저(같은 그림을 파랑으로) |
| `fx-boom` | 1 | 256×256 | 땅 울림 |
| `fx-heal` · `fx-shield` · `fx-poison` · `fx-fang` · `fx-ball` | 5 | 96×96 | 회복 · 보호막 · 독 · 이빨 · 튕김 구슬 |
| `cut-<id>` | 13 | 400×400 | 필살기 컷인 (십이지 + 고양이) |
| `h-<id>` | 13 | 192×192 | 아래 파티 줄 구슬 · 파티 고르기 칸. 테두리 색이 타입 |
| `e-*-hit` | 9 | 원래 요괴 그림과 같은 크기 (128 / 192) | 맞은 직후 잠깐 바꿔 끼우는 표정 |
| `b-*-hit` | 12 | 원래 보스 그림과 같은 크기 (512 / 640) | 보스 맞는 표정 |
| `floor-r01` … `floor-r12` | 12 | 320×320, 이어 붙는 무늬 | 지역마다의 방 바닥. 못 읽으면 옛 `tile-*` → 코드 체크 바닥 |
| `main` | 1 | 1080×600 `.webp` | 메인 화면 그림 |
| `bg-field` · `bg-bamboo` · `bg-palace` · `bg-underworld` | 4 | 480×270 `.webp` | 지역 카드 · 스테이지 목록 머리 · 파티 고르기 배경 (지역 → 바닥은 `groundOf`) |
| `bg-tower` | 1 | 720×405 `.webp` | 끝없는 탑 머리 그림 · 탑 파티 고르기 배경 |
| `ui-go` · `ui-heroes` · `ui-up` · `ui-tower` · `ui-rank` | 5 | 128×128 | 메인 메뉴 버튼 아이콘 (못 읽으면 이모지) |

- 9칸 그림은 한 장에 [모서리][틈 4][변][틈 4][모서리]로 놓여 있어요. 판은 변을 늘이지 않고 되풀이해 붙여요 (`art.ts` `tiled9`). 크기는 `ART_SLICE`와 `art/build.py`의 `SLICES`가 같아야 해요.
- 그림 파일은 화면의 2배 크기예요.
- 맞는 표정 그림은 원래 그림과 크기 · 자리가 같아야 해요 (같은 배율로 바꿔 끼워요).

### 언제 받나

| 때 | 받는 것 |
| --- | --- |
| 판을 열 때 (`artFor`) | 데려간 대원의 구슬, 나오는 요괴 · 보스의 맞는 표정, 방 테두리, 첫 방의 지역 바닥, 장애물 · 효과 |
| 필살기 게이지가 2턴 남았을 때 (`CUT_AHEAD`) 또는 쓸 때 | 그 대원의 컷인. 지나가면 텍스처에서 빼요. 아직 못 받았으면 얼굴 그림 컷인 |
| 끝없는 탑에서 지역이 바뀔 때 | 그 지역 바닥. 지나간 바닥은 빼요 |
| 탑에서 보스가 나올 때 | 보스 맞는 표정. 쓰러지면 빼요 |
| 판 밖 HTML 화면 | `main` · `bg-*` · `ui-*` (판에서는 받지 않아요) |

나중에 받는 것은 `GameScene.fetchArt`가 맡아요. 아이폰 메모리를 아끼려는 것이에요.

## 다시 만드는 법

SpriteCook 원본은 저장소에 없어요 (`art/raw/`는 `.gitignore`).

1. `art/ids.tsv`(이름 → asset id, 86줄)의 id로 원본을 받아 `art/raw/<이름>.png`에 둬요: `sh art/get.sh <이름> <asset_id> <url>`.
2. `python art/build.py` (games/finger에서, Pillow 필요). 만드는 것:
   - `public/art/*.png` (256색 팔레트). `main` · `bg-*`는 `.webp` (`src/assets.ts` `WEBP_ART`).
   - `spritecook-assets.json` (asset id 목록).
   - 로비 카드 `shared/images/card-finger.png`.
3. 로비 카드를 다시 만들었으면 저장소 맨 위에서 `python scripts/make-webp.py shared/images/card-finger.png`.
4. 새 이름이면 `src/artlist.ts`의 `ART_FILES`에 적어요. 새 바닥 종류면 `GroundName`과 build.py에도 적어요.

그 밖의 파일:

- `art/refs.tsv`: 십이지 전신 참고 그림의 SpriteCook asset id (13줄).
- `art/up.sh`: 전신 그림을 SpriteCook에 참고 그림으로 올릴 때 쓴 스크립트.
- `art/sheet.py <out> <이름...>`: `art/raw`의 원본 여러 장을 한 줄로 이어 붙여 한눈에 보는 그림을 만들어요.

build.py가 하는 손질:

- 낱개 그림은 투명 여백을 잘라 칸 가운데에 맞춰요.
- 9칸 그림의 변과 가운데는 반쪽을 거울처럼 붙여 이음매를 없애요.
- 바닥은 이어 붙는 1024 원본을 320으로 줄이고 채도 · 대비를 조금 낮춰요. 어두운 바닥(6 · 11 · 12지역)은 조금 밝혀요.
- `fx-laser-v`는 `fx-laser`를 파랑으로 바꿔 만들어요.

화풍: 굵은 갈색 외곽선, 밝은 단색, 장난감 · 스티커 느낌, 글자 없음. 보스 맞는 표정은 원래 보스 그림을 SpriteCook `edit_asset_id`로 표정만 바꾼 것이에요.

## 소리 · 진동

효과음은 공용 `shared/sound.js`의 것만 써요 (`play(name, { rate, volume })`의 `rate`로 높낮이). 소리 설정(⚙️)은 판 밖 화면의 버튼과 판 안 일시정지 창에서 열어요.

| 때 | 소리 |
| --- | --- |
| 발사 | `volleyServe` |
| 벽 튕김 · 요괴 타격 | `volleyWall` · `survPop`. 한 발사 안에서 이어질수록 5음 음계로 한 음씩 높아져요 (`src/ui/feel.ts` `chainRate`, 두 옥타브까지). 약점은 `chip`도 |
| 쓰러뜨림 | `survSlash`, 보스 `survBossDown` |
| 우정 콤보 | 표창 `survShot` · 땅 울림 `tankBoom` · 레이저 `tankLaser` · 회복 `tankHeal` · 독 `mud` · 날려차기 `volleyHit` · 보호막 `tankBuild` · 구슬 `jump` · 지우기 `volleySpeed` · 이빨 `survSlash` · 엽전 `coin` |
| 필살기 | 컷인 `cutin`, 그 뒤 종류마다 다른 소리 |
| 요괴 공격 | `survHurt`, 큰 공격 `tankBoom`, 예고 `survBossWarn` |
| 대원 쓰러짐 · 일어남 | `volleyMiss` · `survChest` |
| 웨이브 · 클리어 · 실패 | `survLevel` · `goal` · `bust`, 결과 창 `win` / `lose` / `newRecord` |
| 장애물 | 가시밭 `survHurt` · 빨래판 `slide` · 순간이동 `boost` |

배경음: 메뉴와 판은 `main`, 보스가 있는 웨이브 · 층은 `boss`, 결과는 `win` / `lose`.

진동 (`feel.ts` `makeBuzzer`): `navigator.vibrate`가 있고 화면을 누른 적이 있을 때만. 0.11초에 한 번, 한 번에 60ms까지. 아이폰 사파리는 진동이 없어 아무 일도 없어요.

## 화면 효과

모두 화면에만 있는 것이고 판 결과와는 상관없어요.

- 타격 숫자, 요괴 맞음 · 쓰러짐, 큰 공격 예고(빨간 원 + 느낌표), 상태 아이콘, 웨이브 띠 글자, 클리어 색종이.
- 필살기 컷인 0.75초. 그동안 화면에서만 발사를 멈춰요.
- 타격 멈춤: 약점 30ms, 쓰러뜨림 40ms(보스 90ms). 빨리 감기 중에는 하지 않아요.
- 화면 흔들림은 세기 0.006까지(쓰러뜨릴 때만 0.009), 0.2초에 한 번.
- 주운 엽전은 판 위 엽전 숫자로 날아가요. 결과 창의 숫자는 0에서 올라가요.
- '움직임 줄이기'를 켠 기기에서는 흔들림 · 타격 멈춤 · 숨쉬기 움직임 · 화면 들어오는 움직임을 빼요.
- 가볍게: 떠 있는 효과 조각 48개까지, 떠오르는 글자 14개를 돌려 써요. 바닥은 반 크기로 만들어 2배로 늘여요.
