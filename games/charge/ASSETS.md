# 시아돌격대 — 그림·소리 현황과 나중에 만들 것

## 지금 쓰는 것

- 대원·대장: **뛰는 뒷모습 시트 `public/art/run-<id>.png`** (13마리, 아래 '4차') 를 대원 38px · 대장 64px 칸으로 여러 장 그린다. 시트를 못 읽으면 예전처럼 공용 십이지 전신 그림 `shared/images/zodiac/full/<id>.webp` 한 장을 작게(대원 34px, 대장 58px) 위아래로 흔든다. 메뉴의 대장 고르기는 `face/<id>`.
- 요괴·보스·이펙트·바닥: **시아디펜스 그림을 그대로 복사**해 `public/art/` 에 두었다 (원래는 시아서바이벌·시아디펜스에서 SpriteCook 으로 만든 것).
  - 요괴 9종 `e-*` (작은 대장은 지역에 따라 방망이 · 물귀신 · 수문장 · 해골 그림을 크게) · 보스 12종 `b-*`
  - 바닥 4종 `tile-field` · `tile-bamboo` · `tile-palace` · `tile-underworld` (3지역씩) · `p-shuriken`(표창) · `fx-pop`(터짐) · `fx-coin`
- **전용 그림 (SpriteCook, 2026-11-20)**: 문 틀 `gate` · 통나무 `o-log` · 칼날 `o-blade` · 구덩이 `o-pit` · 상자 `crate` · 물웅덩이 `h-water` · 흙더미 `h-bamboo` · 메인 그림 `main` · 로비 카드 `shared/images/card-charge.png`. 원본은 `art/*.png`, asset id 는 `spritecook-assets.json`. 문 틀은 build.py 가 가운데 흰 판을 반투명(알파 150)으로 바꾼다.
- **길·길가·불길 그림 (SpriteCook, 2026-11-20 2차)**: 지역 바닥 4종마다 이어 붙이는 길 바닥 `road-field` · `road-bamboo` · `road-palace` · `road-underworld` (512×512, 화면에서는 256px 로 깔고 달리는 만큼 흐른다) 와 길가 장식 2종씩 — 들판 `d-field-1`(꽃 덤불) · `d-field-2`(돌탑), 대숲 `d-bamboo-1`(대나무) · `d-bamboo-2`(이끼 바위), 궁궐 `d-palace-1`(석등) · `d-palace-2`(청사초롱), 저승 `d-underworld-1`(도깨비불 화로) · `d-underworld-2`(마른 나무) — 그리고 강철이 불길 `fx-fire`. 판은 그 지역의 길·장식만 받는다 (`art.ts` 의 `artFor`). 길 바닥은 build.py 의 `TONE` 으로 밝은 색을 섞어 대원·요괴가 잘 보이게 했다 (들판 50% · 대숲 40% · 저승 45%).
- **3차 (SpriteCook Nano Banana 2.1, 2026-12-17 · 7장 84 크레딧)**: 메인 그림 `main` 과 로비 카드를 다시 그렸다 (쥐만 있던 무리 → 십이지 대원 무리 · 통나무 · 상자 · 초가 · 돌탑. 옛 asset id 는 `spritecook-assets.json` 의 label 에). 길 테두리 `edge-field`(돌담) · `edge-bamboo`(대나무 울타리) · `edge-palace`(돌 경계) · `edge-underworld`(수정 바위) — 세로 띠 한 장을 build.py 가 위아래로 뒤집어 이어 붙여 가운데 55% 만 잘라 64×1024 로 만들고, 판은 길 **바깥쪽**에 30px 폭으로 이어 깔아 달리는 만큼 흐르게 한다 (길 폭 · 판정 그대로). 보스 내려찍기 예고 표시 `fx-warn`(과녁 위의 도깨비 방망이) — 빨간 깜빡이는 띠 한가운데에서 두근거린다. 이 5장(edge · fx-warn)의 원본은 저장소에 넣지 않았다.
- **4차 (SpriteCook gpt-image-2.5-flare, 2026-12-18 · 14장 220 크레딧)**: 대원 · 대장이 뛰는 뒷모습 `run-<id>.png` × 13 (십이지 + 고양이). 512×128 = 칸 128 × 4 (왼발 차기 · 웅크림 · 오른발 차기 · 폴짝), 길을 위쪽으로 달리는 판에 맞춰 **뒤에서 살짝 내려다본 모습** (메인 그림 · 로비 카드의 대원과 같은 쪽). 캐릭터마다 공용 옆모습 시트의 asset 을 참고(`reference_asset_id`)로 주고 1K 정사각 한 장에 2×2 로 네 칸을 받아 `python art/build_run.py` 가 자른다 (칸마다 가장 큰 덩어리만, 네 칸 같은 배율, 발끝 y=124, 256색). 원본은 `art/raw/` (git 에 없음). `GameScene` 이 `run-<대장 id>` 시트를 받아 0.09초마다 칸을 넘기고(대원마다 엇갈리게, 폴짝 칸에서 2px 뜬다), 기절하면 웅크린 칸에 멈춘다. 칸 크기 · 화면 크기 · 속도는 `art.ts` 의 `RUN_FRAME` · `RUN_SIZE` · `RUN_STEP`. 첫 시험(gemini-nano-banana-2.1)은 참고 시트의 옆모습 배치를 그대로 따라 그려 버렸다.
- 코드로 그리는 것: 길 테두리 양옆의 가는 갈색 선 · 보스 체력 바 · 보스 공격 예고의 빨간 깜빡이는 띠 · 불길 밑의 옅은 주황 바탕. 테두리 그림을 못 읽으면 굵은 갈색 선, 예고 표시를 못 읽으면 띠만. 전용 그림을 못 읽으면 문·장애물·상자·숨은 자리·길(단색 + 가운데 점선)·불길(주황 띠)도 코드 그림으로 그리고, 길가 장식은 그리지 않는다.
- 소리: 공용 `shared/sound.js` 효과음 (survShot · survPop · survHurt · boost · logHit · tick · survBossWarn · survBossDown · win · lose · click). 소리 파일이 없으면 공용 모듈이 만든 소리를 쓴다 (`shared/sounds/*.ogg` 404 는 정상).

## 전용 그림 만들기 (SpriteCook) — 작업 지시

**완료 (2026-11-20)** — 아래 9장을 만들어 넣었다. 다시 만들 때도 이 순서를 따른다 (로비 카드는 `art/card.png` 로 두면 build.py 가 함께 만든다).

**순서**
1. `get_credit_balance` 로 크레딧 확인 (아래 9장 · 모델 `gemini-3.1-flash-image`, `smart_crop_mode="tightest"`, 배경 투명).
2. 모든 그림에 `style_asset_ids` 로 화풍 참고를 넣는다:
   `b1e84f6b-3e8b-4943-bd28-9993fa4eda7e`(꼬마 도깨비) · `57323464-7f94-4d37-bf78-d2dbde2a455e`(표창) · `12011533-d60f-496a-ba2e-814c7796d093`(들판 바닥). 메인 그림만 `878c43af-234d-4b5b-8fb8-ad39ba6fe076`(시아디펜스 메인)도 더한다.
3. 받은 그림을 `games/charge/art/<이름>.png` 로 저장하고, `spritecook-assets.json` 에 `{asset_id, label: "<이름> → …"}` 를 적는다 (label 은 이름으로 시작).
4. `python art/build.py` → `public/art/<이름>.png` 가 생기고 sha12 가 적힌다.
5. `src/scenes/art.ts` 의 `ART_FILES` 에 만든 이름을 적는다 → 게임이 그 그림을 쓴다 (없는 것은 지금 코드 그림 그대로).
6. `npm test` · `npm run build`, `?local=1&all=1&auto=1&stage=1-4` (통나무·상자) · `stage=3-2` (물웅덩이) · `stage=4-2` (흙더미) 로 화면 확인.

공통 화풍: 굵은 갈색 외곽선(#2A1A10), 밝은 단색, 흐린 그림자 없음, 장난감·스티커 느낌, 귀엽게, 배경 투명, 글자 넣지 않기.
시점: 위에서 비스듬히 내려다본 세로 달리기 길 (대원은 화면 위쪽으로 달린다).

| 이름 | 파일 크기 (build.py) | 화면 | 프롬프트 (영문으로 넣어도 된다) | 쓰는 곳 |
|---|---|---|---|---|
| `gate` | 256×140 (늘여 씀) | 길 폭의 반 × 70 | 가로로 긴 둥근 직사각형 나무 문 틀, 가운데는 **반투명 흰 판**, 테두리 나무 결, 위쪽 모서리 작은 장식. 색은 **흰색·밝은 회색만** (코드가 파랑/빨강으로 물들인다). 가장자리 28px 안에 장식이 몰리게 | 숫자 문 · 긴 문 줄 |
| `o-log` | 280×104 | 140×52 | 옆으로 누워 굴러가는 통나무 하나, 오른쪽 끝에 나이테 단면, 귀여운 나무 결 | 1지역~ 장애물 |
| `o-blade` | 240×240 | 120×120 (코드가 돌린다) | 위에서 본 회전 톱날/바람개비 칼날 4개, 가운데 굵은 나사, 은색·하늘색, 무섭지 않게 | 칼날 장애물 |
| `o-pit` | 360×140 | 180×70 | 위에서 비스듬히 본 납작한 타원 구덩이, 안쪽은 진한 갈색, 가장자리 흙과 작은 돌 | 구덩이 장애물 |
| `crate` | 184×148 | 92×74 | 나무 보물 상자(정면, 살짝 위에서), 금색 모서리 장식, 가운데 자물쇠 | 쏴서 여는 상자 |
| `h-water` | 400×140 | 무리 폭 × 70 | 위에서 본 납작한 물웅덩이, 하늘색 물결 무늬, 작은 거품 두세 개, 물 밑에 희미한 눈 두 개 | 물귀신 숨은 자리 (3지역) |
| `h-bamboo` | 400×100 | 무리 폭 × 50 | 가로로 늘어선 작은 흙더미 6개, 사이로 연두색 죽순 끝이 뾰족 | 죽순 요괴 숨은 자리 (4지역) |
| `main` | 1080×600 | 메뉴 위 그림 | 넓은 흙길을 위쪽으로 우르르 달리는 십이지 쥐 대원 무리, 앞에 파란 숫자 문과 빨간 숫자 문, 멀리 길 끝에 큰 도깨비 보스, 양옆 풀밭 (16:9, 글자 없음) | 메인 화면 맨 위 |
| 로비 카드 | 640×400 | 로비 | `main` 과 같은 장면을 16:10 로. 받은 그림을 `shared/images/card-charge.png` 로 가운데 잘라 640×400 으로 줄인다 (2026-12-17 에 전용 장면으로 다시 그림 — 십이지 대원 무리의 뒷모습 · 숫자 문 · 도깨비) | 로비 |

### 길 · 길가 장식 · 불길 (2차, 2026-11-20)

같은 순서로 만든다. 다른 점만 적는다.

- 길 바닥 `road-<지역>`: `mode="texture"`, `bg_mode="include"`, `smart_crop=false`, 512×512, 화풍 참고는 들판 바닥(`12011533-…`) 하나. 프롬프트 요지: "Seamless tileable top-down ground texture … very flat and calm, low contrast, sparse small details, no shadows, no objects, no text". 받은 그림은 **2×2 로 이어 붙여 이은 자리가 보이는지 확인**하고 쓴다 (대숲 1차는 얼룩 때문에 이은 자리가 보여 버렸다 — "one single perfectly uniform flat colour, no blotches" 를 넣어 다시 만들었다). build.py 의 `TILES` 에 이름을, 색을 차분하게 하려면 `TONE` 에 섞을 색을 적는다.
- 길가 장식 `d-<지역>-1|2`: 투명 배경, 한 개짜리 물건, "seen from slightly above, roadside decoration". 파일 160×160, 화면 68~82px. 길 양옆 80px 풀밭에 `GameScene.drawDecor` 가 길 위치 190 마다 한 자리씩(35% 는 비움) 정해진 순서로 놓는다 (오른쪽은 좌우 뒤집기).
- 불길 `fx-fire`: 불꽃 하나 (128×152). `drawBoss` 가 불길 구역에 엇갈린 4줄로 깔고 제각기 일렁이게 한다.
- 새 지역 바닥을 더하면 `art.ts` 의 `GroundName` · `ART_FILES` · `ART_SIZE` 와 build.py 의 `SIZES` · `TILES` 에 같은 이름을 적는다.

## 더 만들면 좋은 것 (나중에)

- 대원이 뛰는 모습은 2026-12-18 에 그렸다 (`run-<id>`, 위 '4차').
- 보스 공격 예고 · 길 테두리는 2026-12-17 에 그렸다 (`fx-warn` · `edge-<지역>`).
