# 시아서바이벌 — 그림과 소리

판 위의 그림은 SpriteCook 으로 만든 정식 그림(`public/art/`)을 쓰고, 못 불러오면 코드로 그린 그림(`src/scenes/art.ts`, 아이콘은 `src/ui/icons.ts` 의 SVG)으로 대신한다. 코드 그림은 지우지 않는다.

스타일: 굵은 갈색 외곽선(`#2A1A10`), 밝은 단색, 흐린 그림자 없음, 장난감·스티커 느낌, 2등신 (DESIGN.md). 요괴도 귀엽게. 배경 투명. 캐릭터·요괴는 **오른쪽을 보게** 그린다 (코드가 좌우를 뒤집는다). 그림은 화면에 그려지는 크기의 약 2배로 만든다.

## 1. 한눈에

| 묶음 | 개수 | 파일 | 크기 | 못 불러오면 |
|---|---|---|---|---|
| 내 캐릭터 (판 위) | 13 | `shared/images/side/<id>.png` (공용, 런타임에 불러옴) | 960×384, 192 칸 5×2 | 전신 그림 한 장 + 코드 움직임 |
| 메뉴·도감의 캐릭터 | 13 | `shared/images/zodiac/full/` · `face/` (공용) | — | — |
| 일반 요괴 | 9 | `public/art/e-<id>.png` | 128 (club·guard 192) | 코드 그림 |
| 보스 | 12 | `public/art/b-<id>.png` | 512 (최종 보스와 강철이 640) | 코드 그림 |
| 투사체 12 · 필드 아이템 8 · 장애물 3 | 23칸 | `public/art/atlas.png` + `atlas.json` | 1024×512 한 장 | 코드 그림 |
| 바닥 타일 | 4 | `public/art/tile-<맵>.png` | 512×512 | 코드 그림 256×256 → 바탕색 |
| 아이콘 | 40 | `public/art/icon-<w\|p\|u\|x>-<id>.png` | 96×96 | SVG |
| 범위 이펙트 | — | `slash` `disc` `ring` `beam` (코드 그림만) | — | — |
| 로비 카드 | 1 | `shared/images/card-survival.png` (+ `.webp`) | 640×400 | — |
| 손맛 효과 | 4 | `shared/images/pixelfx/<이름>.webp` (공용) | — | 효과만 빠진다 |
| 배경음 | 2 | `shared/audio/bgm/survival/main.mp3` · `boss.mp3` | — | — |

## 2. 코드와 이어지는 곳

- **한 장짜리 그림** (요괴·보스): 파일 이름(확장자 빼고)을 `art.ts` 의 `ART_FILES` 에 적는다. 파일이 없는 이름을 적으면 판마다 404 가 난다
- **타일**: `TILE_FILES`. 그 판의 맵 한 장만 불러온다. 화면 512px 단위로 이어 붙인다
- **묶음 (`ATLAS`)**: 칸 이름 = 코드 그림의 텍스처 이름 (`p-shuriken` `i-coin` `ob-walls` …). `GameScene.setTex` 가 묶음에 있으면 그 칸을, 없으면 코드 그림을 쓴다. 요괴·투사체·구슬이 수백 개여도 텍스처 한 장이라 그리기 묶음이 덜 끊긴다
- 화면 크기는 판정 반지름(투사체·장애물)과 `ITEM_BOX`(아이템)로 정한다. 그림 칸이 커져도 화면 크기와 판정은 그대로다
- 묶음에 그림을 더하려면 `build_sheets.py` 의 칸 순서 표(`PROJ` `ITEMS` `OBS`)에 이름을 더하고 `GameScene.create` 의 `atlasKeys` 에 들어가는지 본다
- **아이콘**: `icons.ts` 의 `ICON_FILES` 에 적힌 것만 그림을 쓴다 (`tests/icons.test.ts` 가 파일이 있는지 본다). 같은 그림을 쓰는 것은 `ICON_SAME` (`u-pickup` = `p-magnet`, `u-coin` = `x-coin`). 물음표 `x-unknown` 은 SVG 다
- 판정 원 반지름은 `src/data/enemies.ts` · `bosses.ts` 의 `r`. 그림은 판정보다 조금 크게 그린다

## 3. 다시 만드는 법

원본 asset id 는 `spritecook-assets.json` (34건, 화풍 참고로 쓴 십이지 전신 시트 포함). 요괴·보스는 SpriteCook Nano Banana 2.1 로 십이지 전신 시트를 화풍 참고로 삼아 만들었다.

| 무엇 | 원본 | 명령 (`games/survival` 에서) | 하는 일 |
|---|---|---|---|
| 요괴 9 · 보스 12 · 로비 카드 | `art/e-*.png` `art/b-*.png` `art/card.png` (256색으로 줄여 둔 원본) | `python art/build.py` | 여백 정리 → 정사각 칸의 90% 로 가운데 → 256색 PNG. 크기 표는 스크립트의 `SIZES` |
| 타일 4 · 묶음 · 아이콘 | 저장소에 없다. asset id 로 받아 한 폴더에 둔다 (파일 이름은 스크립트 맨 위) | `python art/build_sheets.py <원본 폴더>` | 타일을 절반으로 줄이고 평균색을 맵 바탕색(`MAP_BG`)에 맞춤 · `atlas.png` + `atlas.json` · 아이콘 96×96 |

- `art/build.py` 를 다시 돌리면 색이 아주 조금 달라질 수 있다 (지금 파일은 줄이기 전 원본으로 만든 것)
- 로비 카드를 다시 만들면 저장소 맨 위에서 `python scripts/make-webp.py shared/images/card-survival.png`
- 타일은 SpriteCook `mode='texture'` (이음매 없음). 무늬가 센 대나무 숲·달빛 궁궐은 연하게 눌렀다 (`build_sheets.py` 의 `TILES`)
- 시트 구성: 투사체 4×3 · 아이템 4×2 · 장애물 3×1 · 아이콘 4×4 + 4×3. 표창·달떡·여의주·깃털·강아지·복돼지와 그 진화, 떡·엽전 아이콘은 판 위 그림을 그대로 쓴다 (`ICON_FROM`)

## 4. 내 캐릭터 (공용 옆모습 시트)

규격은 `art/spritecook/side/notes.json`: 192px 칸 5열×2줄, 오른쪽을 본다. 칸 0 idle · 1~4 run · 5 jumpUp · 6 jumpDown · 7 hurt · 8 attack · 9 hang.

`GameScene.drawPlayer` 가 쓰는 칸 (그림만 바꾼다. 판정·계산과 무관):

| 상태 | 칸 | 비고 |
|---|---|---|
| 멈춤 | idle | 숨 쉬듯 위아래로 조금 |
| 이동 | run1 → run4 → run2 → run3 → run4 → run2 | 이동 거리 17px 마다 한 칸 |
| 맞음 (체력이 줄면 0.3초) | hurt | 고양이가 피한 것은 해당 없음 |
| 쓰러짐 | hurt | 뒤로 기울인다 |

- 좌우는 마지막 가로 이동 방향. 서 있는 키는 94px (`SIDE_CHAR_H`)
- attack · jump · hang 칸은 쓰지 않는다 (무기가 자동이다)
- 시트를 못 읽으면 전신 그림(`z-<id>`)을 통통·기울이기·좌우 뒤집기로 움직인다

## 5. 요괴 · 보스

| 파일 | 요괴 | 크기 |
|---|---|---|
| `e-imp` `e-wisp` `e-water` `e-fox` | 꼬마 도깨비 · 도깨비불 · 물귀신 · 여우불 | 128 |
| `e-club` | 방망이 도깨비 | 192 |
| `e-bamboo` | 죽순 요괴 (숨어 있을 때는 같은 그림을 작게) | 128 |
| `e-guard` | 수문장 요괴 | 192 |
| `e-skeleton` | 해골 병사 (쓰러지면 같은 그림을 눕혀서 흐리게) | 128 |
| `e-spirit` | 원혼 | 128 |

| 파일 | 보스 | 크기 |
|---|---|---|
| `b-bigDokkaebi` `b-dueoksini` / `b-bulgasal` | 들판: 큰 도깨비 · 두억시니 / 불가살 | 512 / 640 |
| `b-jangsanbeom` `b-centipede` / `b-gumiho` | 대나무 숲: 장산범 · 왕지네 / 구미호 | 512 / 640 |
| `b-guardCaptain` `b-yagwanggwi` / `b-imugi` | 달빛 궁궐: 수문장 대장 · 야광귀 / 이무기 | 512 / 640 |
| `b-reaper` / `b-gangcheori` `b-yeomra` | 황천길: 저승사자 / 강철이 · 염라대왕 | 512 / 640 |

- 걷는 동작은 한 장을 코드로 통통 튀게 한다. 상태(맞음 흰 번쩍 · 느려짐 하늘빛 · 방패 노란빛 · 숨은 장산범 거의 투명 · 분신과 부하는 작게)도 코드가 한다
- 메인 화면(`.hero-foe`)과 도감도 같은 파일을 쓴다. 도감의 못 만난 항목은 같은 그림을 검게 칠한다

## 6. 묶음 (`atlas.png`) 의 칸

| 종류 | 칸 | 칸 크기 |
|---|---|---|
| 투사체 | `p-shuriken` `p-shurikenEvo` `p-cake` `p-cakeEvo` `p-pearl` `p-pearlEvo` `p-foxfire`(여우불의 불) `p-orb`(구미호 구슬) `p-feather` | 96 |
| 투사체 | `p-pig` `p-pigEvo` `p-puppy` | 128 |
| 아이템 | `i-gemS` `i-gemM` `i-gemL` `i-coin` | 64 |
| 아이템 | `i-cake` `i-pouch` `i-talisman` / `i-chest` | 96 / 128 |
| 장애물 | `ob-scatter`(대나무) `ob-walls`(궁궐 담) `ob-pools`(황천길 물) | 192 |

장애물의 판정은 모두 원이다. 반지름은 `src/data/maps.ts` 의 `terrain.r`, 자리는 `src/game/terrain.ts`.

## 7. 코드로만 그리는 것

- `slash`(발톱) · `disc`(장판·독 지대·폭발·보스 범위 공격) · `ring`(충격파 테두리) · `beam`(여의봉): 색·길이·굵기를 코드가 바꾸는 그림이라 코드 그림으로 둔다. 보스 범위 공격은 `disc` 한 장에 색만 바꾼다
- 레벨업 카드 바탕, 맵 고르기 카드, 맵의 분위기(밤·달·안개), 헬 모드의 색조와 불씨, 피격·경고 테두리는 CSS

## 8. 손맛 효과 (pixelfx)

- 그림: `shared/images/pixelfx/<이름>.webp`. pixelfx (MIT, © Patch · Hugo Duprez, https://github.com/patch-gg/pixelfx, 라이선스 `shared/images/pixelfx/LICENSE.txt`) 의 효과를 `art/pixelfx/build.py` 로 구운 것
- 재생: `shared/pixelfx.js` 를 `GameScene` 이 쓴다. 베기 → `claw`, 연기 → `poof`, 폭발 → `boom`, 충격파 → `blunt`
- 2026-12-24 에 더한 처치 연출(눌리며 튕김 · 불꽃 조각 · 보스 연쇄 폭발 · 흔들림 · 번쩍임)은 그림 파일 없이 코드로 그린다
- 모두 화면 그리기만 한다. 규칙·서버 검증과 무관하다

## 9. 소리

효과음은 `shared/sound.js` (ZzFX, 코드로 만든 소리)를 `src/ui/sfx.ts` 로 쓴다. `shared/sounds/<이름>.ogg|.mp3` 를 넣으면 그 파일로 바뀐다.

| 상황 | 이름 |
|---|---|
| 무기: 표창·깃털 / 발톱·여의봉 / 달떡·독안개·양털 구름·말발굽·복돼지 | `survShot` / `survSlash` / `survPop` |
| 맞음 · 레벨업 · 보물상자 | `survHurt` · `survLevel` · `survChest` |
| 보스 경고 / 처치 | `survBossWarn` / `survBossDown` |
| 구슬 / 엽전 / 떡·부활 / 복주머니 | `chip` / `coin` / `tankHeal` / `boost` |
| 부적·보스 범위 공격 / 진화 | `tankBoom` / `newRecord` |
| 클리어 / 게임 오버 / 버튼 | `win` / `lose` / `click` `toggle` |

- 무기 소리는 어느 무기든 합쳐서 0.11초에 한 번만, 작게 낸다 (`weaponSfx`)
- 배경음 (`src/ui/music.ts` → `playBgm('survival', 장면)`): 메뉴·판 = `main.mp3`, 보스가 나와 있는 동안 = `boss.mp3`, 클리어 = `common/win.mp3`, 게임 오버 = `common/lose.mp3`
- 가려진 탭에서는 판과 배경음이 멈춘다

## 10. 아직 안 만든 그림

| 이름 | 내용 | 지금 |
|---|---|---|
| `fx-mist` `fx-bell` `fx-burst` `fx-hoof` `fx-wool` | 무기 범위 이펙트 | `disc` 에 색만 |
| `fx-warn` `fx-poison` `fx-fire` `fx-water` | 보스 범위 공격 | `disc` 에 색만 |
| `card-weapon` `card-passive` `card-bonus` | 레벨업 카드 바탕 | CSS |
| `map-<맵 id>` | 맵 고르기 썸네일 | 단색 카드 |
| 요괴 걷기 2프레임 이상 | — | 한 장 + 코드 움직임 |
