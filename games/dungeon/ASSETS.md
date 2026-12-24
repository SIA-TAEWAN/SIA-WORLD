# 시아던전 그림 · 소리

모든 그림은 `src/assets.ts` 한 곳에서 이름으로 부른다. 순서는 **이 게임 그림 → 옛 빌린 그림 → 코드 그림**이라 어떤 파일이 없어도 게임은 돈다.

## 어디에 무엇이 있나 (`public/art/`)

| 폴더 | 무엇 | 형식 |
| --- | --- | --- |
| `hero/` | 주인공 5명 시트 + 얼굴 | `<직업>.webp` (무손실) + `<직업>.json`, `face-<직업>.png` 96×96 |
| `foe/` | 요괴 12종(goblin · thrower · shield · captain · club · winged · undead · caster · slime · shadow · wisp · statueFoe) + 변종 4종(rusher · bomber · wraith · brute) + `rock.png` | `<kind>.png` + `<kind>.json` |
| `boss/` | 보스 13 + `rider`(말 탄 요괴 `gallop` 4칸) | 같은 형식 + `idleH` · `moves` |
| `prop/` | 문(`door`) · 계단(`stairs` · `stairs-down`) · 승강 발판 `lift` · `cloud` · 절벽 턱 `ledge` · 굴 `cave` · 대문(`gate` · `gate-open`) · 종 · 봉인 상자(닫힘 · 열림) · 덫 상자 · 수레 · 통 · 울타리 · 석상 · 불 뿜는 석상 · 발판(꺼짐 · 켜짐) · `rain.png` | PNG 한 장씩 + `props.json`(크기 · 발 기준선), `rain.json` |
| `icon/` | 마법 반지 7 · 망치 · 기름병 · 독침 · 망토 · 큰 포션 · 단검 · 깃털 · 저주받은 무기 · 성검 · 주문 10(`sp-<id>`) | 96×96 PNG + `icons.json` |
| `bg/` | 보스방 7(`boss-<지역>`) · 엔딩 4(`ending-<id>`) · `title` · `map`(갈림길 양피지) · `lift-cave` · `lift-cloud` · 바닥 띠 `floor-*` 19 · 길 `road-*` 7 · `room`(숨은 방) · 벽 `wall-*` 4 | webp + `bg.json`(groundY · meanColor) |

다른 곳의 그림:

- 길 배경과 일부 보스방: 공용 `shared/images/regions/rNN · bNN.webp` (1920×960), 실행 중 주소로 부른다.
- 떨어진 것 · 몇몇 소품 · 아이콘 · 옛 요괴 그림: 열두길 · 카드배틀 등 다른 게임의 `public/art` 를 **빌드 때 가져온다**(`import.meta.glob`, 복사하지 않음).
- 효과 그림: `shared/images/pixelfx/<이름>.webp`.
- 로비 카드: `shared/images/card-dungeon.png` · `.webp` (640×400).
- 배경음: `shared/audio/bgm/dungeon/main.mp3` · `boss.mp3`. 효과음은 `shared/sound.js`.

## 시트 형식

### 주인공 (`hero/`)

- 같은 크기 칸의 격자, 한 줄 8칸, **오른쪽 보기**, 배경 투명. 화면에는 1배 그대로 그린다.
- json: `{ fw, fh, foot, cx, cols, anims: { 이름: { start, count, ms, loop } } }`. `foot` = 발 기준선 y, `cx` = 몸 가운데 x.
- 공중 칸은 띄워 두지 않았다 — 높이는 게임이 더한다.

| 직업 | 칸 | foot · cx | 칸 수 |
| --- | --- | --- | --- |
| knight | 230×204 | 202 · 98 | 62 |
| mage | 190×170 | 168 · 80 | 72 |
| elf | 206×202 | 200 · 80 | 72 |
| cleric | 182×166 | 164 · 87 | 71 |
| thief | 202×150 | 148 · 88 | 69 |

- 공통 동작: `idle walk dash atk1 atk2 atk3 jump jumpAtk downAtk dashAtk slide upper guard throw mega hurt down getup win item potion pickup dead special`.
- 직업별: 기사 말고 모두 `blink`. 마법사 · 엘프 · 성직자 `cast`. 마법사 `bigCast`, 엘프 `heal`, 성직자 `pray`, 도적 `lockpick sneak chest coin`.
- 없는 동작은 `ANIM_FALLBACK` 이 다른 동작으로 잇는다(기사는 `cast` 대신 `item`).

### 요괴 · 보스 (`foe/` · `boss/`)

- **모든 칸이 왼쪽을 본다** — 오른쪽을 볼 때 뒤집는다.
- json: `{ fw, fh, foot, cx, cols, faces: 'left', stand, cells: { 이름: [칸…] } }`. 화면 배율 = `ENEMY_LOOK.height / stand` (보스는 `idleH`).
- 요괴 칸 이름: `idle walk ready attack hit down`, 종류에 따라 `throw cast grab dive fly move split rise sleep wake guard rush vanish`.
- 보스는 json 의 `moves` 가 엔진 기술 → 칸 이름을 정한다. 칸 고르기는 `PlayScene.foeFrame`.
- 요괴 12종 · 변종 4종 · `rider` 는 처음에 불러오고, **보스 시트는 그 장을 시작할 때** 불러온다(`loadChapterArt`, 다른 장 것은 지운다).
- 변종: `sheetOf(kind)` = 제 시트가 있으면 그것, 없으면 빌린 시트(`ENEMY_LOOK.art`)에 `tint`. 칸 고르는 법은 늘 바탕 종류(`artOf`)를 따른다.
- 요괴 그림을 바꾸면 규칙의 맞는 폭 `HIT_W` 를 다시 잰다(변종 4종은 빌린 시트 때 값 그대로).

### 그 밖

- `prop/rain.png`: 128px 칸 4×2. 칸 순서 = 바위 · 불덩이 · 고드름 · 그림자 조각, 윗줄 떨어짐 · 아랫줄 깨짐.
- `bg/road-*` · 공용 지역 그림: 1920×960. 석 장을 나란히(가운데는 뒤집어) 손으로 옮긴다. **TileSprite 는 쓰지 않는다**(아이폰 메모리).
- `bg/floor-*`: 1920×320, 좌우로 이어짐. 길 그림 땅 색으로 옅게 물들인다. 보스방에서는 쓰지 않는다.
- `bg/lift-*`: 960×1472, 위아래로 이어짐. `bg/wall-*`: 192 높이, 좌우로 이어짐.
- 승강 발판 그림은 밧줄 · 난간(`rig` 프레임)만 쓰고 널은 코드로 깐다.

## 배경 고르기

- 구간마다 `SECTION_LOOK[지역][구간]` = `{ bg, floor, tint }`. 공용 `rNN` · `b06` · `w-river` 와 이 게임 `road-*` 를 섞고 색을 입힌다. 구간이 바뀌면 0.7초 겹쳐 바꾼다(`PlayScene.setBg`).
- 길 테마 4종: `road-cave` · `road-ruin` · `road-shrine` · `road-forest` (`ROAD_THEME`).
- 전용 구간 그림 3장: `road-moon`(토끼 3구간) · `road-coral`(용 2구간) · `road-feast`(돼지 1구간). 하나 더 그리면 `REGION_LOOK` · `FLOOR_MEAN` · `bg.json` 에 넣고 `SECTION_LOOK` 의 `bg` 를 바꾸고 `tint` 를 지운다.
- 보스방: tiger · rabbit · horse · sheep · monkey · rooster · dog 는 이 게임 `boss-<지역>`, 나머지는 공용 `b01 · b02 · b05 · b06 · b12`.
- 좁은 구간 뒤쪽 벽: 호랑이 대나무 · 뱀 바위 · 개 돌담, 나머지 판자.
- 엔딩: `ending-<엔딩 id>`. 못 불러오면 엔진 `ENDINGS.bg` 의 지역 그림.

## 아이콘 · 효과

- 캔버스는 텍스처, HTML(링 칸 · 상점 · 터치 버튼 · 주문 목록)은 `ui/icons.ts iconHtml` — 이모지 위에 그림을 얹고 불러와지면 이모지를 감춘다.
- `icon/rArrow.png` 는 `rHaste.png` 를 코드로 고친 것이다(SpriteCook 자산 아님).
- 성스러운 · 저주받은 무기는 새 시트 없이 코드 효과(금빛 / 보랏빛 테두리와 궤적)로 표시한다.
- pixelfx(`shared/pixelfx.js`, MIT — `shared/images/pixelfx/LICENSE.txt`): 맞음 `hit` · 빈틈 `crit` · 처치 `poof` · 언데드 없애기 `smite` · 회복 `heal` · 줍기 `collect` · 덫 · 불 `boom` · 번개 `bolt`. 주문 가운데 그림: `mana` · `bigboom` · `nova` · `frost` · `wind` · `healaoe` · `grasp` · `blessing` · `pillar`.
- 기본 · 콤보 휘두르기에는 pixelfx 를 쓰지 않는다 — 코드 칼 호 `drawSwing` 만(주인 2026-12-09).
- 나머지 효과(입자 · 고리 · 번개 줄기 · 피해 숫자 · 색종이)는 `scenes/fx.ts` · `spellFx.ts` 의 코드 그림이다.

## 어떻게 만들었나 · 다시 만들기

SpriteCook 으로 그렸다. 자산 id · 프롬프트 · 크레딧은 **`spritecook-assets.json`** 에 있다(묶음: `boss` · `foe` · `bg` · `art2` · `road` · `variant`). 원본(`raw/`)은 커밋하지 않는다.

| 무엇 | 다시 만들기 |
| --- | --- |
| 요괴 · 소품 · 아이콘 | `python art/spritecook/dungeon/foe/build.py [foe \| prop \| icon \| rain \| <요괴 종류>…]` (인자가 없으면 foe · prop · icon). 원본 `foe/raw/<종류>.png` |
| 보스 시트 | `python art/spritecook/dungeon/boss/build.py [보스 종류…]` |
| 보스방 · 엔딩 · 바닥 띠 | `python art/spritecook/dungeon/bg/build.py` |
| 벽 4종 · 숨은 방 | `… bg/build.py extra` |
| 길 테마 4종 + 바닥 띠 | `… bg/build.py road` (원본 `bg/raw/road-<테마>-raw.png` · `floors-d-raw.png`, 프롬프트 `bg/roadprompts.py`) |
| 전용 구간 3장 | `… bg/build.py section` (원본 `road-<moon\|coral\|feast>-raw.png` · `floors-e-raw.png`) |
| 로비 카드 | `python art/spritecook/dungeon/card/build.py` (`card/card-bg.png` + 다섯 주인공 서기 칸) |
| pixelfx 효과 추가 | `python art/pixelfx/build.py <pixelfx 폴더> 이름,이름` |

- `build.py` 의 `extra` · `road` · `section` 은 그 항목만 `bg.json` 에 넣고 옛 결과물은 건드리지 않는다.
- 같은 그림체로 더 그릴 때: 길은 `boss-dog` 을, 큰 도깨비불은 졸개 `wisp` 시트를 참고 그림으로 썼다. 구미호는 옛 시트의 `walk` 칸 하나만 참고로 준다(시트 전체를 주면 앞을 보고 앉는 칸이 나온다).
- 주인공 시트는 포즈 시트(`art/spritecook/dnd-preview/`)를 `game-export/export.py` 로 자른 것이다. **그 폴더는 저장소에 없다** — 다시 자르려면 원본을 가진 기기에서 해야 한다. 엘프는 시트마다 키가 달라 시트별 배율로 맞췄다.
- 새 그림이 필요하면 `art/spritecook/REDRAW-QUEUE.md` 에 적는다.

## 대체 그림

- **옛 빌린 그림**: 열두길 `e-*` · `b-*`(+ `-atk`), 카드배틀 `-hit`. 시트를 못 불러왔을 때만 쓴다(`ENEMY_LOOK.key / hit / atk`, `loadOldArt`, 옛 코드 동작 `poseOld`).
- **코드 그림**: `fb-<kind>` 캔버스와 `makeFallbacks` · `makeCodeTextures`. `CODE_DRAWN` 에 든 텍스처는 보는 쪽 · 기준점이 그림과 다르다.
- 길 그림을 못 불러오면 그 장의 공용 지역 그림(`ch.bg`), 떨어지는 조각은 색 공, pixelfx 는 효과만 빠진다.

## 알려진 아쉬운 점

- 주인공은 도트, 요괴 · 보스 · 배경은 매끈한 그림이다.
- 주인공: 기사 · 도적은 `cast` 없음, `guard` 1칸, 도적 걷기 4칸, 엘프의 늘린 칸(`special` · `cast` · `mega` · `upper` 등)은 점이 거칠다, 마법사 `jump` 내림 칸에 단검이 보인다.
- 불뱀 `walk2` 는 코드로 휜 칸이라 움직임이 작다. 큰 도깨비불 `cast` 칸에 작은 점이 남아 있다.
- 돌진 도깨비 `ready` · `attack` 칸에 움직임 선이 남아 있다. 불씨 도깨비 `down` 칸은 옷이 다르다.
- 달토끼 사당은 석 장을 나란히 그려 달이 둘 보일 때가 있다.
- 로비 카드는 다시 그리지 않는다(주인 확인 2026-12-18) — 주인공을 새로 지어내면 게임 속 도트와 달라진다.
