# 시아대전 그림 · 소리 (ASSETS)

주소는 모두 `src/assets.ts` 한 곳에서 만든다 (`sideUrl` · `bgUrl` · `propUrl` · `pfxUrl`, 기준점은 `ART`). 그림을 못 읽으면 그리는 쪽(`src/ui/*.ts`)이 코드 그림으로 대신하고, 버튼 그림은 이모지로 돌아간다.

## 어디에 무엇이 있나

| 종류 | 위치 | 비고 |
| --- | --- | --- |
| 병사 (옆모습 동작 시트) | `shared/images/side/<id>.png` | 공용. 실행 중 주소로 읽는다 |
| 전장 · 액션 배경 | `shared/images/regions/*.webp` | 공용. 1920×960, 좌우 이어짐 |
| 지도 말 얼굴 · 메뉴 얼굴 | `shared/images/zodiac/face` · `full` | 공용. 얼굴이 아직이면 시아열두길 `hero-*.png` (빌드 때 가져옴) |
| 게임 전용 소품 | `games/war/public/art/` | 76개. `horse.png` 만 PNG, 나머지 `.webp` (q90) |
| 효과 (pixelfx) | `shared/images/pixelfx/<이름>.webp` | 공용. `shared/pixelfx.js` 로 재생 |
| 로비 카드 | `shared/images/card-war.png` | 640×400 |
| 배경음 | `shared/audio/bgm/war/main.mp3` (지도) · `boss.mp3` (전투) | 승패 음악은 공용 `common` |

- `horse.png` 는 시아던전(`games/dungeon/src/assets.ts`)이 그대로 가져다 쓴다. 이름 · 형식을 바꾸지 않는다.
- 새 소품은 webp 로 넣는다. `propUrl` 은 `PNG` 목록(`horse`)에 없으면 `.webp` 를 읽는다.
- `public/art/map.webp` (12지역 지도)는 남아 있지만 불러오지 않는다.

## 시트 · 크기

**옆모습 시트** `shared/images/side/<id>.png`: 960×384, 192px 칸 5×2, 오른쪽 보기, 발 = 칸 y 186, 서 있는 키 168.

- `drawSide` (`ui/draw.ts`): 크기 인자 `h` 는 예전 칸 높이 뜻 그대로다 (서 있는 키 ≈ 0.964h).
- 달리기 = run1 → run2 → run3 → run2 (run4 는 머리가 낮아 튄다). 쏘기 · 주먹 · 돌진 = attack. 쓰러짐 = hurt. 점프 = jumpUp / jumpDown. 엎드리기 = run4 를 0.8배.
- 왼쪽 보기는 좌우 뒤집기. 진영 색 띠(`drawBand`)와 총 · 칼 위치(`sideHand`)는 코드.
- 칸별 자료: `art/spritecook/side/notes.json`.

**배경**: 들판 `r01` · 숲 `r03` · 산 `r06` · 강 `w-river` · 열차 `r07` · 요새 `r09`. `drawBackdrop` 이 그림 아래 맨땅 띠(`bgBand`)를 땅 줄에 맞춘다.

**소품** (`public/art/`)

| 쓰는 곳 | 파일 | 크기 · 기준 |
| --- | --- | --- |
| 기병 말 | `horse.png` | 1440×256 = 288×256 칸 5개 (idle, run1~4). 안장 (128,150), 땅 y 236 |
| 기병 꾸밈 | `saddle` · `sabre` | 흰 깔개 → 진영 색. 칼자루 (37,32) 를 손 끝에 |
| 총 | `musket` | 224×88, 총구 오른쪽, 총열 줄 y 27 |
| 대포 | `cannon-barrel` · `cannon-wheel` | 포신 축 (61,45). 반동과 진영 띠는 코드 |
| 포탄 · 연기 | `ball` · `puff` | |
| 전투 효과 | `boom` · `flash` · `tracer` · `slash` · `dust` · `shield` | `boom` = 740×194, 185px 칸 4개 |
| 진영 깃발 | `flag` | 144×182, 흰 천 → 진영 색 |
| 산 언덕 | `soil` · `grass-edge` · `boulders` | 흙 무늬 233×230, 풀 띠 1088×73 |
| 풀 포기 | `tuft1`~`tuft4` | |
| 강 다리 | `bridge` · `bridge-broken` · `plank1`~`3` · `water` | 다리 888×198 (화면 444×99, 판 윗선 y 28). 물 무늬 192×190 |
| 요새 방어 흙벽 | `mound` · `stakes` | 홍군이 지키면 뒤집기 |
| 요새 | `wall` · `wall-slit` · `battlement` · `gate` · `flagpole` · `barrel` · `loophole` · `floor` | 폭탄 = `ball` + 코드 심지 |
| 열차 | `train-cargo` · `train-passenger` · `train-loco` | 0.55배, 바퀴 바닥 = 레일 |
| 열차 소품 | `track` · `dirt` · `ladder` · `signal` · `steam` · `pebbles` | 선로 818×64, 흙길 1802×64. 신호 기둥 71×299 (머리 0~70 · 기둥 72~246 · 받침 248~) |
| 지도 바탕 | `map2` | 1440×810, 17지역. 지역 자리 = `REGIONS` cx/cy × 1.5 |
| 지도 표시 | `token` · `plate` · `road` · `rail` | 흰 메달 · 접시 → 진영 색 |
| 그림 글자 | `icon-*` 22개 | 128×128 |
| 처음 화면 | `title` | 1280×720 |

## 그리는 법에서 알아 둘 것

- 흰 그림을 진영 색으로 물들이기: `tinted(k, color, clip?)`. 되풀이 무늬: `pattern(ctx, k)`.
- 기병은 보병의 1.24배(`CAV_SIZE`)로 그리고 줄마다 엇갈린다(`CAV_STAGGER` 24 · 8 · −8 · −24). 그리기만 바꾸고 계산 위치는 그대로다.
- 열차 지붕은 계산에서 평평하다. 그림 윗선이 칸마다 달라 `PROFILE` 로 발밑 높이를 그릴 때만 맞춘다.
- 강: `w-river` 그림을 내리고 옆으로 밀어 그림 속 다리가 코드 다리 뒤에 숨는다. 무너지면 가운데(x 430~530)만 빠진다.
- 지도: `MAP_ART = 'map2'` (`null` 이면 코드 지도). 그림 위에 주인 색 막(`buildTint`)을 얹는다. `map2` 의 경계는 `buildTint` 와 같은 "가장 가까운 지역" 배치다.
- 글자 속 이모지: `watchEmojiArt()` 가 화면 글자의 이모지를 `icon-*` 그림으로 바꾼다. 코드에서는 계속 이모지로 쓴다. 입력 칸과 `data-nobrand` 글은 건드리지 않는다.
- 전투 버튼 · 처음 화면 바탕: `index.html` 의 `[data-art]` 를 `mountArt()` 가 채운다. 못 읽으면 `data-emo` 이모지.
- pixelfx: 근접 공격이 맞으면 `hit` (팀 1 은 좌우 반전), 포탄 터짐에 `boom`. 한 번에 30개까지.
- 손맛 효과(화면 흔들림 · 번쩍임 · 승리 색종이 · 지역 차지 고리 · 결과 숫자 올라가기)는 그림 파일 없이 코드다. '움직임 줄이기' 설정이면 뺀다.
- 아직 코드로 그리는 것: 진영 색 띠, 갈 수 있는 곳 고리, 병력 수, 포 조준선, 다리 금, 객차 이음새, 사다리 테.

## 만든 방법 · 다시 만들기

- 소품 · 지도 · 처음 화면 · 로비 카드는 SpriteCook 으로 만들었다. asset id 와 시트별 설명은 `games/war/spritecook-assets.json` (기본 모델 `gpt-image-2.5-flare`, 17지역 지도만 `gemini-nano-banana-2.1` 2K).
- 원본 · 기준점 · 프레임 순서: `art/spritecook/pack/war/README.md` · `map.json`. 쓰는 것만 `public/art/` 로 복사했다.
- 3차 소품 자르기 · 타일 만들기: `art/spritecook/pack/war/slice3.py` (pack 폴더에서 `python war/slice3.py`). 원본 시트 `raw/war3-*.png` 는 저장소에 없다.
- 스타일 참고 그림: 대포 · 요새 시트 `a5143399…`, 로비 카드 `25f7456d…`.
- **17지역 지도 다시 그리기**: 코드로 만든 지역 배치 도면(지형별 색 + 자리 동그라미, asset `cf8ff532…`)을 **edit 원본**으로 주고, 예전 지도(`787885c0…`)를 스타일 그림으로 준다 → `ebe04a85…` (2752×1536) → 16:9 가운데 자르기 → 1440×810 webp q85. 도면을 참고 그림으로만 주면 예전 12지역 배치를 따라간다.
- pixelfx: MIT, © Patch · Hugo Duprez (https://github.com/patch-gg/pixelfx, 라이선스 `shared/images/pixelfx/LICENSE.txt`). `art/pixelfx/build.py` 로 굽고, 원본 id 는 `shared/pixelfx-pack.js` 의 `src`.
- 배경음: Pixabay Music. 검색어 main — `marching drum strategy instrumental`, boss — `epic battle drums instrumental`.

## 확인용 주소 (localhost)

`?local=1&try=battle&terrain=field|forest|mountain|river&side=0|1&general=<띠|cat>` · `&try=fort` · `&try=train` · `&try=fortdef` · `&try=traindef`.
