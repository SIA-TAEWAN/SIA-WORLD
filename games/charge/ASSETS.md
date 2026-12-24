# 시아돌격대 — 그림 · 소리

게임이 쓰는 그림은 모두 `public/art/` 에 있다 (67개). 전용 그림의 원본은 `art/`, SpriteCook asset id 는 `spritecook-assets.json` (label 은 그림 이름으로 시작, `sha12` 는 굽는 스크립트가 적는다).

## 1. 지금 쓰는 것

| 묶음 | 파일 (`public/art/`) | 크기 | 출처 |
|---|---|---|---|
| 대원 · 대장 뛰는 뒷모습 | `run-<id>.png` × 13 (십이지 + cat) | 512×128 = 칸 128 × 4 | 전용, `art/build_run.py` |
| 요괴 9종 | `e-imp` `e-wisp` `e-club` `e-water` `e-fox` `e-bamboo` `e-guard` `e-skeleton` `e-spirit` | — | 시아디펜스 그림 복사 |
| 지역 보스 12종 | `b-<보스 id>.png` | — | 시아디펜스 그림 복사 |
| 지역 바닥 4종 | `tile-field` `tile-bamboo` `tile-palace` `tile-underworld` (webp) | — | 시아디펜스 그림 복사 |
| 표창 · 터짐 · 엽전 | `p-shuriken` `fx-pop` `fx-coin` | — | 시아디펜스 그림 복사 |
| 문 틀 | `gate` | 256×140 (늘여 씀, 여백 28) | 전용 |
| 장애물 | `o-log` 280×104 · `o-blade` 240×240 · `o-pit` 360×140 | | 전용 |
| 상자 | `crate` | 184×148 | 전용 |
| 숨은 자리 | `h-water` 400×140 · `h-bamboo` 400×100 | | 전용 |
| 길 바닥 | `road-<지역>` × 4 | 512×512 (화면 256 으로 이어 깐다) | 전용 |
| 길가 장식 | `d-<지역>-1` · `d-<지역>-2` × 4지역 | 160×160 | 전용 |
| 길 테두리 | `edge-<지역>` × 4 | 64×1024 (화면 30px 폭) | 전용 (원본은 저장소에 없음) |
| 불길 · 보스 예고 | `fx-fire` 128×152 · `fx-warn` 192×192 | | 전용 (`fx-warn` 원본은 저장소에 없음) |
| 메인 그림 | `main.webp` | 1080×600 | 전용 |
| 로비 카드 | `shared/images/card-charge.png` (+ `.webp`) | 640×400 | 전용, 원본 `art/card.png` |

- `<지역>` = `field`(1~3지역) · `bamboo`(4~6) · `palace`(7~9) · `underworld`(10~12).
- 요괴 · 보스 · 바닥의 원본 asset id 는 `games/survival/spritecook-assets.json` 과 `games/defense/spritecook-assets.json` 에 있다.
- 작은 대장 요괴는 그 지역 요괴 그림(방망이 · 물귀신 · 수문장 · 해골)을 크게 쓴다.
- 메뉴의 대장 고르기는 공용 `shared/images/zodiac/face/<id>.webp`.
- 전용 그림 파일은 화면 크기의 2배다. 화면 크기는 `src/scenes/art.ts` 의 `ART_SIZE`, 파일 크기는 `art/build.py` 의 `SIZES` · `TILES` · `EDGE` — 서로 같아야 한다.
- 메인 그림과 지역 바닥만 webp 다 (`src/assets.ts` 의 `WEBP_ART`).

### 화면에서 쓰는 방법

- **뛰는 시트**: 네 칸은 왼발 차기 · 웅크림 · 오른발 차기 · 폴짝. 0.09초마다 넘기고 대원마다 엇갈린다. 기절하면 웅크린 칸에 멈춘다. 화면 키는 대원 38 · 대장 64 (`RUN_FRAME` · `RUN_SIZE` · `RUN_STEP`).
- **판이 받는 그림**: 그 지역의 길 · 장식 · 테두리만 받는다 (`artFor`).
- **길가 장식**: 길 위치 190 마다 양옆에 한 자리씩, 35% 는 비운다. 크기 68~82px, 오른쪽은 좌우로 뒤집는다 (`GameScene.drawDecor`).
- **문 틀**: 흰 그림을 코드가 파랑 · 빨강으로 물들이고 늘여 쓴다.
- **불길**: 불꽃 한 장을 여러 줄로 깔아 제각기 일렁이게 한다.
- **코드로 그리는 것**: 보스 체력 줄, 예고의 빨간 띠, 불길 밑 바탕, 테두리 옆의 갈색 선, 조각 연출용 흰 네모.
- **연출 (2026-12-24)**: 새 그림 없이 코드로만 만든다.

### 그림이 없을 때

| 못 읽은 것 | 대신 |
|---|---|
| `run-<id>` | 공용 전신 그림 `shared/images/zodiac/full/<id>.webp` 한 장을 작게(대원 34 · 대장 58) 위아래로 흔든다 |
| 문 · 장애물 · 상자 · 숨은 자리 · 길 · 불길 | 코드 그림 (길은 단색 + 가운데 점선, 불길은 주황 띠) |
| 길가 장식 | 그리지 않는다 |
| 길 테두리 | 굵은 갈색 선 |
| 보스 예고 표시 | 빨간 띠만 |

`art.ts` 의 `ART_FILES` 에는 파일이 있는 이름만 적는다. 없는 이름을 적으면 판마다 404 요청이 나간다.

## 2. 전용 그림 만들기 (SpriteCook)

### 순서

1. `get_credit_balance` 로 크레딧을 확인한다.
2. 화풍 참고(`style_asset_ids`)를 넣어 만든다 (아래).
3. 받은 그림을 `art/<이름>.png` 로 저장하고 `spritecook-assets.json` 에 `{asset_id, label: "<이름> → …"}` 를 적는다.
4. `python art/build.py` (Pillow) → `public/art/<이름>.png` 가 생기고 `sha12` 가 적힌다. 원본이 없는 이름은 건너뛴다.
5. 새 이름이면 `art.ts` 의 `ART_FILES` · `ART_SIZE` 와 `build.py` 의 `SIZES`(또는 `TILES`)에 적는다.
6. `npm test` · `npm run build`, `?local=1&all=1&auto=1&stage=1-4` (통나무 · 상자) · `stage=3-2` (물웅덩이) · `stage=4-2` (흙더미) 로 화면을 본다.

로비 카드는 `art/card.png` 로 두면 `build.py` 가 640×400 으로 함께 만든다. 그 뒤 저장소 맨 위에서 `python scripts/make-webp.py shared/images/card-charge.png`.

### 공통

- 화풍: 굵은 갈색 외곽선(#2A1A10), 밝은 단색, 흐린 그림자 없음, 장난감 · 스티커 느낌, 귀엽게, 배경 투명, 글자 없음.
- 시점: 위에서 비스듬히 내려다본 세로 달리기 길 (대원은 화면 위쪽으로 달린다).
- 화풍 참고 asset: `b1e84f6b-3e8b-4943-bd28-9993fa4eda7e`(꼬마 도깨비) · `57323464-7f94-4d37-bf78-d2dbde2a455e`(표창) · `12011533-d60f-496a-ba2e-814c7796d093`(들판 바닥). 메인 그림은 `878c43af-234d-4b5b-8fb8-ad39ba6fe076`(시아디펜스 메인)도 더한다.
- 처음 9장은 모델 `gemini-3.1-flash-image`, `smart_crop_mode="tightest"`, 배경 투명으로 만들었다.

### 그림별 프롬프트

| 이름 | 프롬프트 요지 |
|---|---|
| `gate` | 가로로 긴 둥근 직사각형 나무 문 틀, 가운데는 반투명 흰 판, 위쪽 모서리 작은 장식. 색은 **흰색 · 밝은 회색만**. 장식은 가장자리 28px 안에. (`build.py` 가 가운데 판을 알파 150 으로 바꾼다) |
| `o-log` | 옆으로 누워 굴러가는 통나무 하나, 오른쪽 끝에 나이테 단면 |
| `o-blade` | 위에서 본 회전 칼날 4개, 가운데 굵은 나사, 은색 · 하늘색, 무섭지 않게 (코드가 돌린다) |
| `o-pit` | 위에서 비스듬히 본 납작한 타원 구덩이, 안쪽 진한 갈색, 가장자리 흙과 작은 돌 |
| `crate` | 나무 보물 상자(정면, 살짝 위에서), 금색 모서리 장식, 가운데 자물쇠 |
| `h-water` | 위에서 본 납작한 물웅덩이, 하늘색 물결, 거품 두세 개, 물 밑에 희미한 눈 두 개 |
| `h-bamboo` | 가로로 늘어선 작은 흙더미 6개, 사이로 연두색 죽순 끝 |
| `main` · 로비 카드 | 넓은 흙길을 위쪽으로 달리는 십이지 대원 무리의 뒷모습, 파란 숫자 문과 빨간 숫자 문, 길 끝의 큰 도깨비 (글자 없음. 메인 16:9, 카드 16:10) |
| `road-<지역>` | `mode="texture"`, `bg_mode="include"`, `smart_crop=false`, 512×512, 참고는 들판 바닥 하나. "Seamless tileable top-down ground texture … very flat and calm, low contrast, sparse small details, no shadows, no objects, no text" |
| `d-<지역>-1\|2` | 투명 배경, 물건 하나, "seen from slightly above, roadside decoration" |
| `fx-fire` | 불꽃 하나 |
| `edge-<지역>` | 위에서 아래로 곧게 뻗은 띠 한 장 (돌담 · 대나무 울타리 · 돌 경계 · 수정 바위) |
| `fx-warn` | 과녁 위의 도깨비 방망이 |
| `run-<id>` | 아래 '뛰는 뒷모습' |

- 길 바닥은 받은 그림을 2×2 로 이어 붙여 이은 자리가 보이는지 확인한다. 얼룩이 있으면 "one single perfectly uniform flat colour, no blotches" 를 넣어 다시 만든다.
- 길 바닥은 `build.py` 의 `TONE` 으로 밝은 색을 섞어 대원 · 요괴가 잘 보이게 한다 (들판 50% · 대숲 40% · 저승 45%).
- 길 테두리는 `build.py` 가 여백을 자르고 위아래로 뒤집은 것을 이어 붙여 가운데 55% 만 64×1024 로 만든다.
- 메인 그림 · 로비 카드 · 길 테두리 · `fx-warn` 은 2026-12-17 에 SpriteCook Nano Banana 2.1 로 만들었다. 메인 · 카드의 옛 asset id 는 `spritecook-assets.json` 의 label 에 있다.

### 뛰는 뒷모습 `run-<id>` (2026-12-18)

- 모델 `gpt-image-2.5-flare`, 1K 정사각 한 장에 2×2 로 네 칸. 캐릭터마다 공용 옆모습 시트의 asset 을 `reference_asset_id` 로 준다.
- 길을 위쪽으로 달리는 판에 맞춰 **뒤에서 살짝 내려다본 모습** (메인 그림의 대원과 같은 쪽).
- 원본은 `art/raw/run-<id>.png` (1024×1024, git 에 없음). 다시 받을 때는 `spritecook-assets.json` 의 id 로 받아 그 자리에 둔다.
- `python art/build_run.py [id ...] [--view 모아보기.png]` (Pillow + numpy) → 칸마다 가장 큰 덩어리만 남기고, 네 칸 같은 배율, 발끝 y=124, 256색.
- `gemini-nano-banana-2.1` 은 참고 시트의 옆모습 배치를 그대로 따라 그려서 쓰지 않았다.

## 3. 소리

- 효과음: 공용 `shared/sound.js` — `survShot` · `survPop` · `survHurt` · `survChest` · `survBossWarn` · `survBossDown` · `boost` · `logHit` · `coin` · `tick` · `click` · `newRecord` · `win` · `lose`. 소리 파일이 없으면 공용 모듈이 만든 소리를 쓴다.
- 배경음: `shared/audio/bgm/charge/main.mp3` · `boss.mp3`, 승패는 `common/win|lose.mp3`.
