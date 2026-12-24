# 시아디펜스 — 그림과 소리

## 한눈에

| 무엇 | 어디에 | 어떻게 만들었나 |
|---|---|---|
| 요괴 9종 `e-*` · 보스 12종 `b-*` | `public/art/` | 시아서바이벌의 SpriteCook 그림을 그대로 복사 (`games/survival/public/art`). 원본과 만드는 법은 `games/survival/art` |
| 캐릭터 13종 | `shared/images/zodiac/full/<id>.png`(판) · `face/<id>.png`(카드) | 공용 그림 한 장을 코드로 움직인다 (숨쉬기 · 공격할 때 움츠렸다 내밀기 · 좌우 뒤집기) |
| 바닥 무늬 4 · 배치 칸 2 · 투사체 7 · 이펙트 5 | `public/art/` (원본 `art/`) | SpriteCook (Nano Banana 2.1) → `python art/build.py` |
| 메인 그림 `main.webp` · 지역 지도 `map.webp` | `public/art/` (원본 `art/main.png` · `art/map.png`) | 위와 같음 |
| 길가 꾸밈 16종 `deco-<배경>-1~4` · `icon-endless` | `public/art/` (원본은 저장소에 없음) | SpriteCook, 2026-12-17 |
| 로비 카드 | `shared/images/card-defense.png` (원본 `art/card.png`) | `art/build.py` 가 가운데를 16:10 으로 잘라 640×400 으로 |
| 터지는 효과 | `shared/images/pixelfx/<이름>.webp` | pixelfx (MIT). 저장소 맨 위 `art/pixelfx/build.py` |
| 효과음 · 배경음 | `shared/sound.js` · `shared/audio/bgm/defense/` | 공용 |

SpriteCook asset id 는 `spritecook-assets.json` (50개. 앞쪽은 시아서바이벌에서 가져온 요괴·보스, 뒤쪽은 시아디펜스 전용).

## 다시 만드는 법

1. 원본을 `art/<이름>.png` 에 둔다. `art/` 의 원본은 용량 때문에 256색으로 줄여 둔 것이다. 처음 받은 그대로가 필요하면 asset id 로 SpriteCook 에서 다시 받는다.
2. `art/build.py` 의 표(`SIZES` · `TILES` · `ICONS`)에 크기를 적는다.
3. `games/defense` 에서 `python art/build.py` (Pillow 필요). `public/art/` 와 로비 카드가 만들어진다.
4. `src/scenes/art.ts` 의 `ART_FILES`(어느 판에서나 쓰면 `COMMON_ART` 도)에 이름을 적는다.
5. 로비 카드를 다시 만들었으면 저장소 맨 위에서 `python scripts/make-webp.py shared/images/card-defense.png`.

길가 꾸밈과 `icon-endless` 는 원본이 저장소에 없다. 다시 만들 때만 asset id 로 받아 `art/deco-<배경>.png`(2×2 로 4개가 그려진 한 장) · `art/icon-endless.png` 로 두면 build.py 가 넷으로 잘라 만든다 (없으면 건너뛴다).

build.py 가 하는 일:

- 투사체·이펙트·배치 칸: 투명 여백을 잘라 내고 표의 칸 가운데에 94% 크기로 놓는다.
- `slotOn`: 빈 칸 그림을 노란색(`#FFD34D`)으로 물들여 만든다. `slot` 에는 더하기 표시를 그려 넣는다.
- 바닥 무늬: 512×512 로 줄이고 `DESIGN.md` 의 바탕색과 섞어 옅게 한다 (캐릭터·요괴가 잘 보이게).
- `main` · `map`: 가운데를 잘라 webp 로. 나머지는 256색 PNG.

## 규칙

- **그림의 크기는 코드 그림과 같아야 한다** (화면에는 배율로 그린다). 그림은 화면에 그려지는 크기의 2배로 만든다. 바닥 무늬만 예외: 한 장이 판의 4칸(320px)을 덮는다.
- 파일을 넣지 않은 이름은 `ART_FILES` 에 적지 않는다 (판마다 404 요청이 나간다).
- 그림을 못 불러오면 `src/scenes/art.ts` 의 코드 그림으로 대신한다. 길가 꾸밈은 코드 그림이 없어 그냥 빠진다.
- 스타일: 굵은 갈색 외곽선(`#2A1A10`), 밝은 단색, 흐린 그림자 없음, 장난감·스티커 느낌, 2등신 (`DESIGN.md`). 요괴도 무섭지 않고 귀엽게. 배경은 투명.
- 캐릭터·요괴·화살·강아지는 모두 **오른쪽을 보게** 그린다 (코드가 뒤집거나 돌린다).
- 화면 기준: 720×1280. 판은 9×11칸, 한 칸 80px. 길 너비 64px, 배치 칸 68×68px. 위에서 내려다본 3/4 시점.

## 그림 목록

### 요괴 · 보스

| 이름 | 내용 | 화면 크기 |
|---|---|---|
| `e-imp` `e-wisp` `e-club` `e-water` `e-fox` `e-bamboo` `e-guard` `e-skeleton` `e-spirit` | 꼬마 도깨비 · 도깨비불 · 방망이 도깨비 · 물귀신 · 여우불 · 죽순 요괴 · 수문장 요괴 · 해골 병사 · 원혼 | 54~84 |
| `b-bigDokkaebi` `b-dueoksini` `b-bulgasal` `b-jangsanbeom` `b-centipede` `b-gumiho` `b-guardCaptain` `b-yagwanggwi` `b-imugi` `b-reaper` `b-gangcheori` `b-yeomra` | 1~12지역 보스 | 120~148 |

한 장 그림을 코드로 움직인다: 걷는 몸짓, 맞으면 움찔, 숨은 죽순은 작고 흐리게, 쓰러진 해골은 눕혀서 흐리게, 무적인 원혼은 흐리게. 왕지네의 마디와 구미호의 분신은 보스 그림을 작게 쓴다.

### 투사체 · 이펙트 (`public/art/`)

| 이름 | 내용 | 파일 크기 |
|---|---|---|
| `p-shuriken` | 쥐의 표창 | 48×48 |
| `p-cake` | 토끼의 달떡 | 64×64 |
| `p-venom` | 뱀의 독 방울 | 48×48 |
| `p-arrow` | 말의 화살 (나는 쪽으로 돌린다) | 64×32 |
| `p-stone` | 원숭이가 던지는 복숭아 | 48×48 |
| `p-feather` | 닭의 깃털 | 48×48 |
| `p-puppy` | 개가 보내는 강아지 | 64×64 |
| `fx-pop` | 요괴가 쓰러질 때의 번쩍임. 공격하는 순간의 별, 강화 별, 보스 처치 별에도 쓴다 | 192×192 |
| `fx-wool` | 흰 연기 (되살아남 · 독 번짐 · 되팔기) | 192×192 |
| `fx-coin` | 돼지가 기운을 벌 때 떠오르는 엽전 | 64×64 |
| `fx-slash` | 호랑이의 발톱 자국 (못 받으면 코드의 흰 호 세 줄) | 256×256 |
| `fx-bell` | 소의 방울 (퍼지는 고리는 코드 `ring`) | 96×96 |

`art/p-fire.png` (불덩이)는 원본만 있고 쓰지 않는다.

코드로만 그리는 것: `ring`(흰 고리) · `disc`(흰 원판) · `beam`(용의 광선) · `dizzy`(멈춘 요괴의 별) · 강화 별 · 체력 바 · 사거리 원 · 피해 숫자. 흰 그림에 색을 입혀 쓴다.

### 판 바닥

| 이름 | 내용 | 파일 크기 |
|---|---|---|
| `tile-field` | 들판 (1~3지역), 바탕 `#7CC08A` | 512×512 이음매 없는 타일 |
| `tile-bamboo` | 대숲 (4~6지역), 바탕 `#6CC6B5` | 512×512 |
| `tile-palace` | 궁궐 (7~9지역), 바탕 `#7FB8E8` | 512×512 |
| `tile-underworld` | 저승 (10~12지역), 바탕 `#C9D1DD` | 512×512 |
| `slot` · `slotOn` | 빈 배치 칸 · 캐릭터가 놓인 칸 | 136×136 |
| `deco-<배경>-1~4` | 길가 꾸밈. 들판: 꽃 덤불 · 돌탑 · 그루터기 · 장승 / 대숲: 대나무 · 이끼 바위 · 죽순 · 이끼 석등 / 궁궐: 석등 · 청사초롱 · 해태 · 소나무 화분 / 저승: 푸른 불 화로 · 마른 나무 · 비석 · 수정 바위 | 128×128 |

- 길은 코드로 그린 굵은 선(테두리 + 바닥색 + 가운데 점)이다 (`GameScene.drawBoard`). 스테이지마다 길 모양이 달라 타일 세트보다 선이 깔끔하다.
- 입구·출구 표지판도 코드 그림이다 (분홍 '요괴' · 노랑 '마을').
- 길가 꾸밈은 `GameScene.drawDecor` 가 길(공중 경로 포함)과 배치 칸에서 떨어진 빈 칸에 띄엄띄엄 놓는다. 길보다 아래에 그리고 판정은 없다. 자리는 길 모양으로 정해져 같은 판은 늘 같다.

### 메뉴

| 이름 | 내용 | 파일 크기 |
|---|---|---|
| `main.webp` | 메인 화면 그림 (못 받으면 CSS 로 그린 길 + 캐릭터 3 + 요괴 4) | 540×960 |
| `map.webp` | 지역 지도 맨 위 그림: 들판 → 대숲 → 궁궐 → 저승 | 960×400 |
| `icon-endless` | 끝없는 고개 입구 단추 (못 받으면 ♾️ 이모지) | 128×128 |
| `shared/images/card-defense.png` | HAPPY WORLD 로비 카드 | 640×400 |

스테이지 축소 그림, 스테이지 단추, HUD 아이콘(❤️ ✨ 🪙 ⭐)은 코드와 이모지다.

### pixelfx 효과

- 그림: `shared/images/pixelfx/<이름>.webp`. pixelfx (MIT, © Patch · Hugo Duprez, https://github.com/patch-gg/pixelfx, 라이선스 `shared/images/pixelfx/LICENSE.txt`).
- 재생: `shared/pixelfx.js` 를 `src/scenes/GameScene.ts` 가 부른다. 화면 그리기에만 쓰고 규칙과 무관하다. 그림을 못 읽으면 이 효과만 빠진다.
- 쓰는 곳 (`PFX_OF`): 처치 · 연기 → `poof`, 베기 → `hit`, 폭발 → `boom`, 번개 → `bolt`. 강화할 때 `poof`, 보스 처치 연쇄 폭발에 `boom`.

## 소리

효과음은 `shared/sound.js` 에 이미 있는 이름을 빌려 쓴다 (`src/ui/gameView.ts` 의 `run.onEvent`, `src/ui/sfx.ts`). 공용 모듈은 고치지 않았다.

| 쓰는 곳 | 소리 |
|---|---|
| 배치 · 강화 · 되팔기 | `tankBuild` · `survLevel` · `coin` |
| 판 시작 · 웨이브 시작 | `raceGo` · `turn` |
| 요괴 통과 (+ 화면 가장자리 번쩍) | `survHurt` |
| 보스 경고 · 특수 행동 · 처치 | `survBossWarn` · `cutin` · `survBossDown` |
| 클리어 · 실패 · 결과의 별 | `win` · `lose` · `coin` |
| 결과의 새 기록 · 순위 | `newRecord` · `rankShow` |
| 버튼 | `click` · `toggle` |

캐릭터 공격음은 합쳐서 0.11초에 한 번만, 작게 낸다 (`attackSfx`). 양·돼지는 없다. 숫자는 높낮이.

| 소리 | 캐릭터 |
|---|---|
| `survShot` | 쥐 1.3 · 말 0.7 · 원숭이 1.6 |
| `survSlash` | 호랑이 1 · 닭 1.7 · 고양이 1.45 |
| `survPop` | 토끼 0.85 · 뱀 1.4 · 개 1.1 |
| `tankTurn` | 소 0.8 |
| `tankLaser` | 용 1.4 |

배경음 (`src/ui/music.ts` → `playBgm('defense', 장면)`):

| 장면 | 파일 |
|---|---|
| 메뉴 · 지도 · 판 | `shared/audio/bgm/defense/main.mp3` |
| 보스 경고부터 보스가 남아 있는 동안 | `shared/audio/bgm/defense/boss.mp3` |
| 클리어 (끝없는 고개는 끝난 판) · 실패 | 공용 `common/win` · `common/lose` (결과 화면까지. 포기하면 메인 곡) |

배경음과 효과음은 ⚙️ 공용 설정 창과 일시정지 창에서 따로 켜고 끈다 (`sia:bgm` · `sia:sound`).

## 아직 안 만든 것

없어도 게임은 돈다. 만들면 `GameScene` 이 시트를 쓰도록 바꿔야 한다.

| 그림 | 지금 |
|---|---|
| 캐릭터 서 있기 · 공격 시트 (`char-<id>-idle` · `char-<id>-attack`) | 전신 그림 한 장 + 코드 움직임 |
| 요괴 걷기 시트, 숨은 죽순 · 쓰러진 해골 · 무적 원혼, 왕지네 마디 · 구미호 분신 | 같은 그림을 코드로 바꿔 그림 |
| 길 타일 세트, 입구·출구 표지판 | 코드 그림 |
| 지역별 스테이지 지도, 스테이지 단추, 캐릭터 카드 그림, HUD 아이콘 | 코드 · 얼굴 그림 · 이모지 |
| 시아디펜스 전용 효과음 | 공용 효과음을 빌려 씀 |
