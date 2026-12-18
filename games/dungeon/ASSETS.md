# 시아던전 그림 대응표

2026-12-03 (12-04 새 그림 적용 — 바로 아래 절이 지금 상태). 원칙(PRD 「아트」): 처음 개발할 때는 **기존 SIA-WORLD 게임의 그림을 최대한 활용**하고, 그대로 쓰면 어색한 곳은 **코드로 그려서** 메우며, 그 항목을 맨 아래 「SpriteCook으로 그릴 것」에 남긴다. 개발 중 새로 생기는 것도 그때마다 여기에 추가한다.

- 다른 게임 그림은 복사하지 않고 **빌드 때 가져온다**(`import.meta.glob`, 시아보글 `src/assets.ts` 방식). 공용 그림(`shared/images/…`)은 실행 중 주소로 부른다.
- 모든 그림은 `games/dungeon/src/assets.ts` 한 곳에서 이름으로 부르고, 안 불러와지면 코드 대체 그림.
- '확인' 칸: **봄** = 그림을 직접 열어 봄, **이름** = 파일 이름만 확인(쓰기 전에 열어 볼 것).

## 주인공

| 무엇 | 그림 | 비고 |
| --- | --- | --- |
| 기사·마법사·엘프·성직자·도적 | `art/spritecook/dnd-preview/<직업>-sheets/` 포즈 시트 (직업당 8장 × 10자세) | 칸 자르기(발 기준선) 뒤 `games/dungeon/public/art/hero/`. 1배 그대로, 엘프만 1.06배. 도트 그림 |

## 2026-12-04 — 새 그림 적용 (SpriteCook)

요괴 · 보스 · 소품 · 배경 · 아이콘을 이 게임 그림 (`games/dungeon/public/art/`) 으로 바꿨다. 다른 게임에서 빌려 쓰던 요괴 · 보스 그림 (`twelve e-* / b-*`, `-atk`, `-hit`) 은 **시트를 못 불러왔을 때만** 쓰는 대체 그림으로 남았다 (그다음이 코드 그림). 자산 id · 프롬프트 · 크레딧은 `spritecook-assets.json` (boss · foe · bg), 만드는 스크립트는 `art/spritecook/dungeon/{boss,foe,bg,card}/`.

| 폴더 | 무엇 | 형식 |
| --- | --- | --- |
| `foe/` | 요괴 12종 시트 (goblin · thrower · shield · captain · club · winged · undead · caster · slime · shadow · wisp · statueFoe) + 변종 4종 시트 (rusher · bomber · wraith · brute, 2026-12-17) + `rock.png` (돌던지기 돌) | `<kind>.png` + `<kind>.json` `{ fw, fh, foot, cx, cols, faces:'left', stand, cells: { 이름: [칸…] } }` — `stand` = 서 있는 칸의 키 (화면 키 = `ENEMY_LOOK.height`) |
| `boss/` | 보스 13 시트 + `rider` (말 탄 요괴 달리기 4칸) | 같은 형식 + `idleH` (서 있는 키), `moves` (엔진 기술 → 칸 이름) |
| `prop/` | 보스방 문 (`door`) · 내려가는 계단 (`stairs-down`) · 계단 · 승강 발판 · 구름 발판 · 절벽 턱 · 굴 입구 · 문 (닫힘 / 열림) · 종 · 봉인 상자 (닫힘 / 열림) · 덫 상자 · 수레 · 나무통 · 울타리 · 미는 석상 · 불 뿜는 석상 · 돌 발판 (꺼짐 / 켜짐) | PNG 한 장씩 + `props.json` (크기 · 발 기준선) |
| `icon/` | 반지 6 · 망치 · 기름병 · 독침 · 망토 · 큰 포션 · 단검, 주문 10 (`sp-<id>`), 부활 깃털 · 저주받은 무기 · 성검 | 96×96 PNG + `icons.json` |
| `bg/` | 보스방 7 (`boss-<지역>`: tiger · rabbit · horse · sheep · monkey · rooster · dog), 엔딩 4 (`ending-<id>`), `title.webp`, `map.webp` (갈림길 양피지), `lift-cave` · `lift-cloud` (960×1472, 위아래로 이어짐), `floor-<지역>` 12 (1920×320, 좌우로 이어짐), `room.webp` (숨은 방 한 화면), `wall-plank · bamboo · rock · stone` (좁은 구간 뒤쪽 벽, 192 높이, 좌우로 이어짐) — 로비 카드 바탕은 사이트에 싣지 않고 `art/spritecook/dungeon/card/card-bg.png` | webp + `bg.json` (groundY · meanColor) |

### 화면에서 쓰는 법 (`src/assets.ts` · `PlayScene`)

- **요괴 · 보스**: `FOE_SHEETS[kind]` (JSON) + 텍스처 `foe-<kind>`. 시트는 **왼쪽을 본다** → 오른쪽을 볼 때 뒤집는다. 발 = `foot`, 몸 가운데 = `cx`, 배율 = `ENEMY_LOOK.height / stand(idleH)`. 칸은 `PlayScene.foeFrame` 이 엔진 상태로 고른다:
  - 요괴: 움직이면 `walk` (날개 요괴는 늘 `fly`, 도깨비불은 `move`), `wind` = `ready` → 끝 20% 는 공격 첫 칸 (돌던지기 = `throw`, 요술 = `cast`), `recover` = 공격 마지막 칸, 잡기 = `grab`, 급강하 = `dive`, 맞음 = `hit`, 쓰러짐 = `down`, 늪 요괴가 갈라질 때 `split`, 망령이 다시 일어날 때 `rise`, 석상 요괴 `sleep` → (`wake` 이벤트 뒤 0.4초) `wake` → 걷기, 방패 · 대장 · 그림자 무사가 막을 때 `guard`.
  - 보스: 예고 = `<기술>Warn` 또는 `ready` (없으면 그 기술 칸), 터지는 순간부터 = `moves[기술]`, 빈틈 처음 0.35초 = 방금 쓴 칸, 굳음 · 어지러움 = `hit`, 쓰러짐 = `down`, 사라지기 = `vanish` → 나타나서 벨 준비 (`BLINK_WARN`: 구미호 `walk` · 그림자 요괴 `cast` · 손오공 `ready`) → `blinkHit`. 구름 요괴는 공중 내내 덮치는 칸 (`AIR_SLAM`).
  - 코드 연출은 맞을 때 떨림 · 돌아설 때 납작해짐 · 사라질 때 흐려짐 · 날아갈 때 기울기 · 보스 쓰러질 때 떨림 + 깜빡임만 남겼다 (흔들기 · 늘이기 · 기울이기는 옛 그림 대체용 `poseOld` 에만).
  - 대장 = `captain` 시트 (깃발이 그림에 있음), 그림자 무사 = `shadow` 시트 (물들이지 않음), 석상 요괴 = `statueFoe` 시트.
  - 보스 시트 · 그 지역 바닥 띠 · 승강 배경은 **장을 시작할 때** 불러온다 (`loadChapterArt`, 다른 장 것은 지움). 오는 동안은 옛 그림 → 코드 그림이 보인다.
- **말 탄 요괴**: `rider` 시트 `gallop` 4칸 (키 190px).
- **소품**: `PROP_LOOK` (수레 · 통 · 울타리 · 문 · 종 · 불 뿜는 석상) + `PROP_EXTRA` (열린 문 · 봉인 상자 · 열린 봉인 상자 · 덫 상자 · 발판 · 계단 · 승강 · 구름 · 절벽 턱 · 굴) + `STATUE_LOOK`. 덫 상자 그림 (붉은 자물쇠) 은 누구에게나 보이고 ☠️ 는 도적에게만. 불 뿜는 석상 그림은 왼쪽을 봐서 오른쪽으로 뿜을 때 뒤집는다. 승강 발판은 그림의 밧줄 · 난간 부분 (`rig` 프레임) 만 쓰고 널은 걷는 폭에 맞춰 코드로 깐다. 구름 승강은 구름 그림을 뒤쪽 끝에 줄지어 놓는다. 보스방 문 = `prop-door` (돌 아치 + 더하기로 얹는 붉은 빛), 내려가는 계단 = `prop-stairs-down` (지금 쓰는 장은 없음), 좁은 구간 뒤쪽 벽 = `wallKey(지역)` (황소 곳간 판자 · 대나무숲 대나무 울 · 동굴 바위 · 밤 골목 돌담, 구간 처음부터 이어 붙이고 구간 끝에서 `setCrop` 으로 자름, 처음에 4장 다 불러옴), 숨은 방 = `bg-room` (방에 들어갈 때 불러옴, `REGION_LOOK.room`). 넷 다 못 불러오면 예전 코드 그림.
- **배경**: 보스방은 12지역 모두 그림 (공용 `b01 · b02 · b05 · b06 · b12` + 이 게임 `boss-<지역>` 7) — 보랏빛으로 어둡게 하던 것은 대체 경로로만 남음. 길 바닥은 `floor-<지역>` 두 장을 손으로 옮기고 (TileSprite 안 씀), 길 그림 땅 색으로 옅게 물들인 뒤 위쪽 이음매를 땅 색이 걷히는 띠로 가린다. **보스방에서는 바닥 띠를 쓰지 않는다** (보스방 그림에 제 바닥이 있어서 풀밭 띠가 곳간 마루를 덮으면 어색했다). 승강 배경 두 장은 `lift.t` 로 위아래로 옮긴다.
- **아이콘**: 캔버스는 텍스처 `ico-<code>`, HTML (링 칸 · 링 고르기 · 상점 · 터치 버튼 · 직업 고르기의 주문 목록) 은 `ui/icons.ts iconHtml` — 이모지 위에 `<img>` (전체 주소) 를 얹고 불러와지면 이모지를 감춘다.
- **타이틀 · 엔딩 · 지도 · 카드**: `TitleScene` 배경 = `title.webp` (왼쪽 위 하늘에 HTML 로고), 엔딩 = `ending-<엔딩 id>` (엔진의 `ENDINGS.bg` 는 못 불러왔을 때), 갈림길 지도 · 지나온 길 = `map.webp` 위에 (`.routemap.parch`), 로비 카드 = `python art/spritecook/dungeon/card/build.py` (`art/spritecook/dungeon/card/card-bg.png` + 다섯 주인공 서기 칸 → `shared/images/card-dungeon.png` 640×400 팔레트 PNG).

### 이름과 그림이 다른 것 · 아쉬운 것 (화면 확인 뒤)

- (2차에서 고침) 큰 도깨비불 = 큰 푸른 도깨비불, 불뱀 = 불꽃 갈기를 두른 붉은 뱀으로 새로 그렸다. 도깨비불 (졸개, `foe/wisp`) 은 처음부터 푸른 불꽃 시트였고 1장 보스가 부르는 것도 `wisp` 다 (2차 화면 확인에서 보스가 부른 것은 푸른 불꽃 셋이었다 — 빨간 아기 도깨비는 다시 보이지 않았고, `goblin` 졸개를 본 것으로 짐작).
- (2차에서 고침) 구미호 = 모든 칸 옆모습 (걷기는 `walk` · `idle` 두 칸), 구름 요괴 `slam` = 배로 덮치는 낮은 칸 (칸 높이 445 → 387).
- 불뱀 `walk2` 는 `walk` 칸을 코드 (build.py `wave`) 로 휜 칸이라 움직임이 작다. 큰 도깨비불 `cast` 칸 왼쪽 위에 작은 점 하나가 남아 있다.
- 주인공은 도트, 요괴 · 보스 · 배경은 매끈한 그림 — 그림체 차이는 그대로.
- 좁은 구간 뒤쪽 벽 · 보스방 문 · 숨은 방 안 · 내려가는 계단은 2차에서 그림으로 바꿨다 (위 「소품」).
- 직업 고르기 화면: 다섯 주인공이 설명 창 뒤에 가려진다 (전부터 그랬음).

### 2차 (2026-12-04, 144 크레딧 — `spritecook-assets.json` 의 `art2`)

| 무엇 | 파일 | 만든 법 |
| --- | --- | --- |
| 큰 도깨비불 새 디자인 | `boss/bigWisp` | 졸개 `wisp` 시트를 참고로 5×2, 초록 바탕 (`tol` · `erase` — 칸 아래 글자 지움) |
| 불뱀 새 디자인 | `boss/fireSnake` | 4×2 + `walk2` (`wave`) |
| 구미호 옆모습 | `boss/gumiho` | 옛 시트의 `walk` 칸 하나만 참고로 올려 4×2 (시트 전체를 참고로 주면 앞을 보고 앉는 칸이 다시 나온다) |
| 구름 요괴 덮치기 | `boss/cloudYokai` | 옛 시트 참고로 4×2 전체를 다시 |
| 보스방 문 · 내려가는 계단 | `prop/door` · `prop/stairs-down` | `props3` 시트 (2칸), `foe/build.py prop` (있던 소품의 `props.json` 항목은 그대로 둠) |
| 좁은 구간 벽 4종 · 숨은 방 | `bg/wall-*` · `bg/room` | `python art/spritecook/dungeon/bg/build.py extra` (그 항목만 `bg.json` 에 넣음) |

### 던전풍 길 배경 (2026-12-04)

길이 마을처럼 보인다는 말에, 공용 지역 그림 (`shared/images/regions/r01–r12`) 대신 이 게임만 쓰는 어두운 길 그림 4종과 그 바닥 띠를 만들었다 (공용 그림은 그대로). 기록은 `spritecook-assets.json` 의 `road` (102 크레딧: 길 22 × 4 — 보스방 `boss-dog` 을 그림체 참고로, 바닥 띠 시트 14).

| 파일 | 내용 | 크기 |
|---|---|---|
| `bg/road-cave` · `road-ruin` · `road-shrine` · `road-forest` | 동굴 · 무너진 성터 · 지하 사당 · 어두운 숲. 보스방과 같은 자르기 (아래 맨 바닥 띠, `bg.json` 의 `groundY` 730 · 744 · 698 · 706, `meanColor` = 바닥 위쪽 평균, `groundColor` = 맨 바닥 평균). 석 장을 나란히 (가운데는 뒤집어) 그려도 되게 양 끝에 큰 물건이 걸치지 않게 그렸다 | 1920×960 webp |
| `bg/floor-cave` · `floor-ruin` · `floor-shrine` · `floor-forest` | 그 길의 바닥 띠 (바위 · 돌판 · 마루 · 숲 흙), 좌우로 이어짐, `meanColor` | 1920×320 webp |

다시 만들기: `art/spritecook/dungeon/bg/raw/road-<theme>-raw.png` · `floors-d-raw.png` (커밋 안 함) 을 두고 `python art/spritecook/dungeon/bg/build.py road` (그 항목만 `bg.json` 에 넣고 옛 결과물은 건드리지 않음). 프롬프트 · 자산 id = `art/spritecook/dungeon/bg/roadprompts.py` (`write` 를 붙이면 `spritecook-assets.json` 의 `road` 부분을 씀). 이음매 확인 그림은 `art/spritecook/dungeon/bg/seam/road-*.jpg` · `floor-*.jpg`.

### 규칙 19 의 그림 (2026-12-13 빌린 그림으로 시작 → 2026-12-17 제 그림, `art/spritecook/REDRAW-QUEUE.md` 24번)

규칙 19 는 새 그림 없이 있는 그림에 색만 입혀 먼저 넣었고, 12-17 에 SpriteCook 으로 그렸다 (164 크레딧, `spritecook-assets.json` 의 `variant`). **빌린 그림 + 색은 제 그림을 못 불러왔을 때의 대체로 남아 있다.** 있던 파일 (시트 칸 · json 이름) 은 그대로이고 전부 새 파일이다 — 시아요괴행이 빌려 쓰는 시트와 무관.

| 무엇 | 제 그림 (지금) | 못 불러오면 (대체) |
|---|---|---|
| 돌진 도깨비 `rusher` | `foe/rusher.png + .json` — 머리띠 두른 붉은 졸개. 칸 `idle · walk×3 · ready(뒷발 긁기) · rush×2 · attack(멈춰 서기) · hit · down` | `foe/goblin` 시트 + 주황 색 (`ENEMY_LOOK.rusher.art/tint`) |
| 불씨 도깨비 `bomber` | `foe/bomber` — 검은 앞치마 · 불씨 화로. `idle · walk×3 · ready(불씨 셋) · throw×3 · hit · down` | `foe/thrower` 시트 + 노란 색 |
| 푸른 망령 `wraith` | `foe/wraith` — 두건 쓴 푸른 해골 유령. `idle · walk×2 · ready · attack×2 · vanish · hit · down · rise` | `foe/undead` 시트 + 하늘색 |
| 큰 방망이 도깨비 `brute` | `foe/brute` — 검붉은 큰 몸, 쇠테 가시 방망이 (화면 키 178 그대로). `idle · walk×3 · grab · ready · attack×2(둘째 = 땅 내려찍기) · hit · down` | `foe/club` 시트 + 붉은 색 |
| 보스 '떨어지는 것' `rain` | `prop/rain.png + .json` — 128 칸 4×2, 칸 = `look` 순서 (바위 `rock` · 불덩이 `fire` · 고드름 `ice` · 그림자 조각 `dark`), 윗줄 떨어짐 · 아랫줄 깨짐, 기준점 = 칸 아래 가운데 | 코드 그림: 색 공 (`RAIN_COL`). 바닥의 그림자 원 · 고리 · 터지는 입자는 늘 코드 |
| 달토끼 사당 (토끼 3구간) | `bg/road-moon.webp` + `bg/floor-moon.webp` | 그 장의 공용 지역 그림 (`ch.bg`, 물들임 없음) |
| 산호 동굴 (용 2구간) | `bg/road-coral.webp` + `bg/floor-coral.webp` | 〃 |
| 버려진 잔치 마당 (돼지 1구간) | `bg/road-feast.webp` + `bg/floor-feast.webp` | 〃 |

- **변종 시트 쓰는 법** (`src/assets.ts`): `VARIANT_KINDS` 4종을 처음에 요괴 12종과 같이 불러온다. `sheetOf(kind)` = 제 시트가 올라와 있으면 그 종류, 아니면 `artOf(kind)` (빌린 종류) — `PlayScene` 은 `sheetOf` 로 그리고 **빌린 시트일 때만** `tint` 를 입힌다. 칸 고르는 법 (던지기 = `throw`, 잡기 = `grab` …) 은 늘 `artOf` (바탕 종류) 를 따르고, 새 칸 둘만 더 본다: 돌진 중 = `rush` (없으면 `walk`), 망령이 사라질 때 = `vanish` (없으면 `ready`). 형식은 다른 요괴 시트와 같다 (5칸 한 줄, 왼쪽 보기, `stand`).
- **떨어지는 조각**: `RAIN_KEY` 스프라이트시트 (`queueArt`). 예고 끝 무렵 내려오는 것 = 윗줄 칸 (`drawBossWarn`), 땅에 닿는 `rain` 이벤트 = 아랫줄 칸이 0.38초 커지며 사라짐. 크기 = `radius / 80` 배 (최소 0.55).
- **구간 배경**: `SECTION_LOOK` 의 그 칸이 `road-moon · road-coral · road-feast` (물들임 없음), `REGION_LOOK` (`groundAt` 700 · 730 · 711 / 960) · `FLOOR_MEAN` · `bg.json` 에 들어 있다. 다른 구간은 여전히 공용 그림 · `road-*` 4종에 색을 입혀 쓴다 — 하나 더 그리면 같은 식으로 `REGION_LOOK` · `bg.json` 에 넣고 `SECTION_LOOK` 의 `bg` 를 바꾸고 `tint` 를 지운다. 구간이 바뀌면 0.7초 동안 겹쳐 바꾼다 (`PlayScene.setBg` · `bgKeep`).
- 다시 만들기: 원본을 `art/spritecook/dungeon/foe/raw/<rusher|bomber|wraith|brute|rain>.png` · `bg/raw/road-<moon|coral|feast>-raw.png` · `floors-e-raw.png` (커밋 안 함) 에 두고 `python art/spritecook/dungeon/foe/build.py rusher bomber wraith brute rain` · `python art/spritecook/dungeon/bg/build.py section`.
- 아쉬운 것: 돌진 도깨비 `ready` · `attack` 칸에 작은 흙먼지 · 움직임 선이 남아 있다. 불씨 도깨비 `down` 칸은 앞치마 대신 호피 바지. 달토끼 사당은 석 장을 나란히 그려서 달이 화면에 둘 보일 때가 있다. 맞는 폭 `HIT_W` (규칙) 는 빌린 시트 때 값 그대로 — 새 시트의 몸 폭도 비슷하게 그렸다.

## 옛 그림 (대체용으로만 남음)

아래 표는 2026-12-03 첫 개발 때 빌려 쓴 그림이다. 지금은 위의 새 그림을 못 불러왔을 때만 쓰인다 (`ENEMY_LOOK.key / hit / atk`, `loadOldArt`).

### 요괴 9종

열두길 요괴 그림(`games/twelve/public/art/e-*.png`, 128 또는 192px, 치비 일러스트). 맞는 자세는 `games/finger/public/art/e-*-hit.png` · `games/card/public/art/e-*-hit.png`에 있는 것만. 화면에서는 키 110~130px로 줄이고, 걷기·공격은 코드 연출(흔들기·늘이기·기울이기).

| 요괴 | 그림 | 맞는 자세 | 확인 | 어색한 점 → 코드로 메우기 |
| --- | --- | --- | --- | --- |
| 도깨비 졸개 | `twelve e-imp` (빨간 아기 도깨비) | `e-imp-hit` 있음 | 봄 | 무기가 없음 → 베기 대신 박치기·할퀴기 연출 |
| 돌던지기 도깨비 | `twelve e-acorn` (밤송이 든 원숭이) + 투사체 `twelve p-burr` | 없음 | 봄 | 돌이 아니라 밤송이 — 이름은 그대로 두고 던지는 것만 밤송이 |
| 방패 도깨비 | `twelve e-guard-elite` (창 + 방패 든 갑옷 병사) | 없음 (`e-guard-hit`을 대신) | 봄 | 일반 `e-guard`는 방패가 없어서 정예 그림을 씀. 대장 = 같은 그림 1.3배 + 깃발(코드) |
| 방망이 도깨비 | `twelve e-club` (가시 방망이 도깨비), 강한 것은 `e-club-elite` | `e-club-hit` 있음 | 봄 | 잡아 던지기 자세 없음 → 코드 연출 |
| 날개 요괴 | `twelve e-shade` (검푸른 그림자 유령, 시아보글도 날개 요괴로 씀) | 없음 | 봄 | 날개가 없음 → 떠다니기·급강하 연출 |
| 망령 | `twelve e-skeleton` (칼 든 해골), 섞어 쓰기 `e-spirit` (아기 유령) | 둘 다 `-hit` 있음 | 봄 | 다시 일어나기 = 쓰러진 그림을 눕혔다 세우기 |
| 요술 요괴 | `twelve e-ferryman` (삿갓 쓴 등불 유령) + 주문 `twelve p-fire` · `p-orb` | 없음 | 봄 | 순간이동 = 사라졌다 나타나기(코드) |
| 늪 요괴 | `twelve e-mud` (진흙 덩어리) | 없음 | 봄 | 갈라진 조각 = 같은 그림 0.6배 |
| 그림자 무사 | `twelve e-guard` (창 든 갑옷 병사)를 **어둡게 물들임** + 보라 테두리 | `e-guard-hit` 있음 | 봄 | 방패 도깨비와 닮음 → 색으로만 구분. 전용 그림 필요 |
| 석상 요괴 (기믹) | `twelve b-bulgasal`을 줄이고 회색으로 | — | 봄 | 석상 그림과 다르게 보임 |
| 도깨비불 (1장 보스가 부름) | `twelve e-wisp` (파란 불) | `e-wisp-hit` 있음 | 봄 | — |

### 보스 13

시아보글 지역표(`games/bubble/src/assets.ts` `REGIONS`)와 같은 그림. 모두 `games/twelve/public/art/b-<id>.png`(512~640px) + 공격 자세 `b-<id>-atk.png`, 맞는 자세 `games/card/public/art/b-<id>-hit.png`(`b-final`만 없음 → 깜빡임으로 대신). 주인공 키의 2~3배(290~430px)로 쓴다.

| 장 | 보스 | 그림 id | 확인 |
| --- | --- | --- | --- |
| 곳간 | 큰 도깨비불 | `b-bigDokkaebi` (분홍 씨름꾼 도깨비) | 봄 |
| 외양간 | 바위 거인 | `b-bulgasal` (쇠 가시 짐승) | 봄 |
| 대나무숲 | 구미호 | `b-gumiho` | 봄 |
| 달나라 | 방아 요괴 | `b-dueoksini` | 봄 |
| 용궁 | 이무기 | `b-imugi` | 봄 |
| 동굴 | 불뱀 | `b-gangcheori` | 봄 |
| 초원 | 바람 요괴 | `b-centipede` | 봄 |
| 구름 목장 | 구름 요괴 | `b-jangsanbeom` | 봄 |
| 산속 사원 | 손오공 요괴 | `b-guardCaptain` | 봄 |
| 장터 지붕 | 번개 닭 요괴 | `b-yagwanggwi` | 봄 |
| 밤 골목 | 그림자 요괴 | `b-final` (보랏빛 그림자 덩어리) | 봄 |
| 요괴 궁궐 | 요괴 왕 | `b-yeomra` (붉은 옷의 왕) | 봄 |
| 요괴 궁궐 2단계 | 그림자 용 | **없음** — `b-imugi`를 어둡게 + 보라 오라(코드)로 시작 | — |

- 이름과 그림이 안 맞는 것(시아보글에서도 그대로 씀): 큰 도깨비불 = 불이 아니라 도깨비, 바위 거인 = 쇠 짐승. 1장 패턴은 그림에 맞춰 '배치기·내려찍기 + 도깨비불 부르기'로 썼다.
- '이름'으로 남은 8장은 M3a·M3b에서 그 장을 만들 때 열어 보고, 패턴을 그림에 맞춘다.
- 2026-12-03 화면 작업: 13 보스 모두 화면에 올림 (`src/assets.ts` `ENEMY_LOOK` · `ATK_FILES`). 공격 시트(`-atk`, 448×448 두 칸: 준비 · 공격)는 칸마다 보는 쪽이 달라 `atkFaces` 로 적어 둠. 방아 요괴(`b-dueoksini`)의 공격 시트는 다른 짐승(고릴라)이라 쓰지 않고 코드 연출만. 그림자 용 = `b-imugi` 보라 색조 + 발밑 고리 · 어둠 입자(`aura`). 그림자 요괴(`b-final`)는 맞는 그림이 없어 깜빡임.
- 말 탄 요괴(초원) = 시아대전 `horse.png`(288×256 다섯 칸) 위에 도깨비 졸개 그림을 얹음.

#### 새로 그리면 가장 좋아질 것 (2026-12-03 — 12-04 에 1~7 모두 그림)

1. **그림자 용** — 지금은 이무기 색만 바꾼 것. 최종 보스라 전용 그림 (서기 · 준비 · 공격 · 맞음) 이 가장 급함.
2. **방아 요괴 공격 자세** — 공격 시트가 다른 짐승이라 서 있는 그림 한 장을 기울여 씀.
3. **보스 패턴별 자세** — 불길(입 벌림) · 번개(팔 들기) · 사라지기 · 휩쓸기가 모두 같은 '준비 · 공격' 두 칸. 불뱀 · 이무기 · 번개 닭 · 그림자 요괴부터.
4. **말 탄 요괴** — 말 + 얹은 졸개가 따로 놀아 보임. 말 탄 요괴 한 장(달리기 4칸).
5. **계단 · 승강 발판 · 절벽 턱 · 봉인 상자 · 종** — 모두 코드 그림 (도형). 소품 세트 한 장.
6. **보스방 배경 없는 지역 7곳** (r03 · r04 · r07 · r08 · r09 · r10 · r11) — 지금은 같은 배경을 보랏빛으로 어둡게.
7. **엔딩 그림 4장** — 지금은 지역 배경 + 파티 승리 자세 + 햇살 · 색종이(코드).

### 배경·바닥

| 무엇 | 그림 | 확인 | 비고 |
| --- | --- | --- | --- |
| 길 배경 12 | `shared/images/regions/r01`~`r12.webp` (1920×960) | `r02` 봄, 나머지 이름 | 아래 약 20%가 민무늬 땅. 위로 올려 그리고 바닥을 이어 그림(PRD 「걷는 폭」) |
| 보스방 배경 | `regions/b01` · `b02` · `b05` · `b06` · `b12` | 이름 | 없는 지역은 길 배경을 어둡게 |
| 이어 그리는 바닥 | 코드(지역 바닥색 + 옅은 가로 무늬). 후보: `twelve floor-r01`~`r12`, `ace floor-r*` | 이름 | 위에서 본 타일이라 옆에서 본 길에 어울리는지 M1에서 확인 |
| 앞쪽 장식 | `twelve deco-r01`~`r12` | 이름 | 맞으면 길 앞·뒤에 드문드문 |

### 소품

| 무엇 | 그림 | 확인 |
| --- | --- | --- |
| 보물 상자 | `twelve chest` (128px, 금 테 상자) | 봄 |
| 나무 상자 (부수는 것) | `charge crate` | 이름 |
| 짚더미 · 쌀가마니 | `village b-haystack-1` · `b-straw-1` · `b-storage-1` | 이름 |
| 항아리 · 장독 | `village b-jar-1` · `b-jangdok-1` | 이름 |
| 우물 · 허수아비 · 돌탑 | `village b-well-1` · `b-scarecrow-1` · `b-stonetower-1` | 이름 |
| 석상 (미는 것) | `village b-jangseung-1` (장승) 또는 `tower enemy/jangseung` | 이름 |
| 종 | `defense fx-bell` | 이름 |
| 수레 · 나무통 · 울타리 · 발판 · 덫 표시 · 불 뿜는 석상 | **코드 그림** | — |

### 아이템·아이콘

| 무엇 | 그림 | 확인 |
| --- | --- | --- |
| 금화 | `twelve ic-coin` (엽전), 주울 때 `card fx-coin` | 봄 / 이름 |
| 금화 주머니 · 큰 보물 | `bubble food-pouch` · `food-treasure` | 이름 |
| 보석 | `twelve ic-stone` (파란 보석) | 봄 |
| 음식 (체력 회복) | `bubble food-apple` · `peach` · `grape` · `persimmon` · `chamoe` · `watermelon` | 이름 |
| 포션 · 큰 포션 | `twelve ic-hp` (하트 물약), 큰 것은 1.3배 | 봄 |
| 갑옷 · 무기 · 장신구 | `twelve ic-armor` · `ic-sword` / `ic-bow` / `ic-spear` · `ic-acc-*` | 봄 / 이름 |
| 열쇠 (상자 따기 표시) | `twelve ic-key` | 봄 |
| 던지는 단검 · 화살 | `defense p-shuriken`(표창을 단검 대신) · `twelve p-arrow` | 이름 |
| 가속 · 치유 · 방패(축복) 아이콘 | `twelve ic-acc-speed` · `card fx-heal` · `card fx-shield` | 이름 |
| 부활 깃털 | `defense p-feather` | 이름 |
| 마법 반지 7종 · 망치 · 기름병 · 독침 · 투명 망토 · 주문 아이콘(마법 화살·번개·얼음 폭풍·대폭발·붙잡기·망령 쫓기·성스러운 일격) | **코드 그림 / 이모지** | — |

### 이펙트

| 무엇 | 그림 | 확인 |
| --- | --- | --- |
| 베기 · 찌르기 · 회전 | `twelve fx-slash` · `fx-thrust` · `fx-spin` | 이름 |
| 불 · 번개 · 충격 · 독 · 바람 | `twelve fx-flame` · `fx-bolt` · `fx-shock` · `fx-poison` · `fx-wind` / `fx-gust` | 이름 |
| 폭발 · 치유 · 방패 | `card fx-boom` · `fx-heal` · `fx-shield` | 이름 |
| 터짐 (요괴 쓰러짐) | `twelve fx-pop` | 이름 |
| 얼음 폭풍 · 빛 칼날 · 성검/저주 테두리 빛 · 화면 멈춤 연출 · 피해 숫자 · 체력 막대 | **코드 그림** | — |

### UI

- 메뉴·정보판·상점·결과 창: `DESIGN.md` + `shared/theme.*` (그림 없음, CSS).
- 직업 얼굴(정보판): 포즈 시트의 서 있는 칸에서 머리 부분.
- 갈림길 지도: 점과 선 + `regions/rNN` 조각(코드).
- 타이틀: `art/spritecook/dnd-preview/party-x3.png` 배치.
- 로비 카드 `shared/images/card-dungeon.png` · `.webp` (640×400): 전용 장면 — 요괴 궁궐 문 배경(`art/spritecook/dungeon/card/card-bg.png`, SpriteCook 2026-12-04) 위에 다섯 주인공의 실제 도트 그림을 놓은 것 (`python art/spritecook/dungeon/card/build.py`). 임시 카드가 아니다 (2026-12-18 확인: 다시 그리지 않음 — 주인공을 새로 지어내면 게임 속 도트와 달라진다).

### SpriteCook으로 그릴 것 (2026-12-03 목록 — 1~9 는 12-04 에 그려서 적용, 10 만 남음)

처음 개발에서는 코드 그림·기존 그림으로 두고, 출시 뒤 바꾼다. 어색한 정도가 큰 순서.

| 순서 | 무엇 | 지금 | 그릴 것 |
| --- | --- | --- | --- |
| 1 | 그림자 용 (최종 보스 2단계) | 이무기를 어둡게 | 전용 보스 그림 + 공격 자세 |
| 2 | 그림자 무사 | 병사 그림에 색만 | 전용 요괴 그림 |
| 3 | 방패 도깨비 · 돌던지기 도깨비 · 날개 요괴 | 이름과 조금 다른 그림(갑옷 병사 · 원숭이 · 그림자 유령) | 이름에 맞는 그림, 걷기·공격·맞음 |
| 4 | 요괴 9종 동작 | 한 장 + 코드 연출 | 걷기·공격·맞음 프레임 |
| 5 | 벨트스크롤 바닥 · 앞쪽 장식 | 코드로 이어 그린 바닥 | 지역별 길 바닥 12 |
| 6 | 마법 반지 6 · 주문 아이콘 · 망치 · 기름병 · 독침 · 망토 | 코드 / 이모지 | 아이콘 세트 한 장 |
| 7 | 수레 · 나무통 · 울타리 · 발판 · 덫 · 불 뿜는 석상 · 미는 석상 | 코드 / 마을 장승 | 도트 소품 세트 |
| 7-2 | 승강 구간의 발판 · 난간 · 세로로 흐르는 벽(동굴) · 구름 띠(구름 목장), 층 넘어가기의 계단, 동굴의 절벽 턱 + 보랏빛 굴 입구 · 숨은 방 안 | 코드 그림 | 이어 붙는 세로 배경 2종 + 발판·계단 + 절벽 턱·숨은 방 |
| 8 | 보스 12 전용 동작 | 서기·공격·맞음 3장 | 패턴별 자세 |
| 9 | 갈림길 지도 · 타이틀 · 로비 카드 | 점과 선 / 파티 그림 | 두루마리 지도, 타이틀 일러스트, 카드 |
| 10 | 주인공에 모자란 동작 | 있는 자세로 대신 | 그때 필요한 시트만 |

- 주인공(도트)과 요괴·배경(매끈한 일러스트)의 그림체가 다르다. "다른 세계에서 온 모험가" 설정으로 두되, 어색함이 크면 4번(요괴 동작)을 도트로 뽑는 것을 먼저 검토한다.

## 주인공 시트 형식

2026-12-03. 포즈 시트(`art/spritecook/dnd-preview/<직업>-sheets/clean/`)를 잘라 `public/art/hero/`에 직업마다 세 파일을 둔다. 새로 그린 것은 없다.

- `<직업>.webp` (무손실 WebP, 옛 PNG 와 픽셀이 같다) — 같은 크기 칸(`fw`×`fh`)의 격자, 한 줄 8칸, 줄 순서대로 번호. 오른쪽 보기, 배경 투명, 최근접 확대만.
- `<직업>.json` — `{ fw, fh, foot, cx, cols, anims: { 이름: { start, count, ms, loop } } }`. `foot` = 칸 안의 발 기준선 y, `cx` = 칸 안의 몸 가운데 x(모든 칸 공통이라 제자리에서 돌려도 안 흔들림). `ms`(칸마다 보여 줄 시간)와 `loop`는 참고 값 — 안 써도 된다.
- `face-<직업>.png` — 96×96, 서기 첫 칸의 머리~허리.
- 다시 만들기: `python art/spritecook/dnd-preview/game-export/export.py [직업…]` (자르기는 `tools/slicelib.py` 그대로 씀). 확인용은 같은 폴더의 `<직업>/all.png`(칸 테두리 + 이름) · `<직업>/<동작>.gif`.

| 직업 | 칸 | foot · cx | 칸 수 |
| --- | --- | --- | --- |
| knight | 230×204 | 202 · 98 | 62 |
| mage | 190×170 | 168 · 80 | 72 |
| elf | 206×202 | 200 · 80 | 72 |
| cleric | 182×166 | 164 · 87 | 71 |
| thief | 202×150 | 148 · 88 | 69 |

동작 이름과 칸 뜻 (괄호는 칸 수, 직업마다 다르면 기사/마법사/엘프/성직자/도적 순):

- `idle`(4) · `walk`(6, 도적 4) · `dash`(4) — 되풀이. `dash`만 시트에 그려진 만큼 통통 뛴다(최대 13px).
- `atk1`(2/3/3/3/2) · `atk2`(3) · `atk3`(3/4/4/4/5) — 서기 칸 없이 바로 휘두르는 칸부터.
- `jump`(4) = 구르기 · 오름 · 내림 · 착지. `jumpAtk`(2/3/2/3/3), `downAtk`(2) = 떨어짐 · 꽂힘, `upper`(3) = 웅크림 · 올려침 · 꼭대기. **공중 칸은 띄워 두지 않았다** — 가장 아래 점이 기준선에 있으니 높이는 게임이 더한다.
- `dashAtk`(2/3/3/2/2) · `slide`(2) · `guard`(1) · `throw`(3) · `mega`(5 = 모으기 · 돌기 3 · 마무리) · `hurt`(2) · `down`(2 = 날아감 · 누움) · `getup`(2) · `win`(3/2/2/2/2).
- `special`: 기사 = `guard`와 같은 칸, 마법사 = 손가락으로 겨누는 빠른 주문 2칸, 엘프 = 활 3칸(화살 뽑기 · 당기기 · 놓기), 성직자 = 성물 내밀기 → 메이스·팔 들어 올림 2칸, 도적 = `throw`와 같은 칸.
- `cast`(2): 마법사 · 엘프 · 성직자만. 기사 · 도적은 없음(게임 대체 동작).
- 덤(모든 직업): `item`(3) · `potion`(2) · `pickup`(1) · `dead`(1, 무릎 꿇고 쓰러짐), 기사 빼고 `blink`(1). 직업별: 마법사 `bigCast`(2), 엘프 `heal`(2), 성직자 `pray`(2), 도적 `lockpick`(2) · `sneak`(2) · `chest`(1) · `coin`(1).

정한 것:

- 걷기: 기사 = B안(s2b 0·1·3·4 + s2c 2·1). 마법사 · 엘프 · 성직자 = s2 0~5. **도적은 s2 윗줄이 낮은 자세로 발만 바꾸는 그림이라 걷기로 안 읽혀서** s1 아랫줄의 큰 걸음 · 모은 발(6·7·8·7)로 바꿨다.
- 엘프 크기: 재 보니 시트마다 서 있는 키가 달랐다(머리 꼭대기 기준 s1 148 · s2 146 · s3·s4·s8 142 · 다시 뽑은 s5b·s6b 120). 전체 1.06배 한 번으로는 활 쏘기 · 주문 · 메가크래시 칸만 15% 작게 남아서, **시트별 배율**(s1 1.02 · s2 1.03 · s3·s4·s7·s8 1.06 · s5b·s6b 1.25, `ELF_SCALE`)로 서 있는 키 약 150px에 맞췄다. 다른 직업은 1배(139~145px).
- 시트는 원래 배경이 투명해서 회색 테두리를 지울 일이 없었다. 색이 6만~17만 가지라 팔레트로 줄이면 손실이 생겨 일반 PNG 그대로(직업당 약 1MB, 합 5.1MB).

모자라거나 아쉬운 자세 (나중에 SpriteCook으로 뽑을 후보):

| 직업 | 무엇 | 지금 |
| --- | --- | --- |
| 기사 · 도적 | `cast` 없음 | 게임 대체 동작 |
| 마법사 | 지팡이에서 구슬을 쏘는 자세가 따로 없음 | `special` = 손가락으로 겨누는 빠른 주문. 지팡이를 앞으로 내미는 2~3칸 |
| 성직자 | 빛을 퍼뜨리는 전용 자세 없음 | `special` = 망령 쫓기 + 축복 두 칸을 이음. `mega` 첫 칸은 메이스가 시트 가장자리에 잘림, `dashAtk`는 2칸뿐 |
| 엘프 | s5b·s6b가 작게 그려져 1.25배로 늘림 → `special` · `cast` · `mega` · `upper` · `jumpAtk` · `downAtk` · `dashAtk` 칸의 점이 조금 거칠다. `jumpAtk` 둘째 칸은 칼을 두 자루 들고 있음 | 키를 맞춰 s5·s6 다시 뽑기 |
| 도적 | 걷기 4칸(모은 발 칸을 두 번 씀), `atk1` 2칸, 서기는 숨쉬기 폭이 7px로 큼 | 걷기 6칸 |
| 마법사 | `jump` 내림 칸에 단검을 들고 있음. `item` 둘째 칸은 지팡이 아래 끝 약 25px이 없음(승리 자세의 보석과 겹쳐 그려져 떼어 냄) | 그 칸만 |
| 기사 | `atk1` 2칸, `jumpAtk` 2칸(첫 자세는 칼끝이 시트에서 잘려 안 씀), 긴 치마라 걷기 다리 차이가 작음 | — |
| 모두 | `guard` 1칸, 맞고 날아가는 칸 1개, 얼굴 그림이 머리~허리라 HUD에서 작게 보일 수 있음 | 필요해지면 |

- 2026-12-06: `public/art/icon/rArrow.png` (마법 화살 반지) — 새로 만들지 않고 `rHaste.png` 반지의 보석을 보라색으로 칠하고 흰 화살을 그려 넣은 것 (코드로 합성, SpriteCook 자산 아님). 다른 반지와 같은 96×96.

## pixelfx 효과 (2026-12-08)

- 그림: `shared/images/pixelfx/<이름>.webp` — pixelfx (MIT, © Patch · Hugo Duprez, https://github.com/patch-gg/pixelfx, 라이선스 `shared/images/pixelfx/LICENSE.txt`) 의 효과를 `art/pixelfx/build.py` 로 구운 것. 원본 id 는 `shared/pixelfx-pack.js` 의 `src`.
- 재생: `shared/pixelfx.js` (`src/scenes/PlayScene.ts`). 화면 그리기에만 쓰고 규칙 · 서버 검증과는 무관. 그림을 못 읽으면 효과만 빠지고 원래 코드 효과는 그대로.
- 쓰는 곳 (기본 · 콤보 공격의 휘두르기에는 쓰지 않는다 — 코드 칼 호 `drawSwing` 만, 주인 2026-12-09): 맞음 `hit` / 다운 · 빈틈 `crit`, 처치 `poof`, 사제의 언데드 없애기 · 레벨업 `smite`, 회복 `heal`, 줍기 `collect`, 함정 · 불붙음 `boom`, 번개 `bolt` (코드 효과 위에 겹침).
- 마법 (2026-12-09, `src/scenes/spellFx.ts` — 가운데 그림만 pixelfx, 맞는 범위 고리 · 번쩍임 · 흔들림 · 날아가는 화살 · 불덩이 · 유성은 코드 그림. 그림을 못 읽으면 예전 코드 그림): 마법 화살 꽂힘 `mana`, 화염구 폭발 `bigboom` + 둘레 `boom`, 번개 `bolt` (맞은 요괴 · 화면 곳곳), 얼음 폭풍 `nova` (쓰는 사람 발밑) + 요괴마다 `frost`, 가속 `wind`, 대폭발 유성 `boom`, 치유 `healaoe`, 붙잡기 `grasp` (요괴 키에 맞춘 크기), 축복 `blessing`, 성스러운 일격 `pillar`. `status/haste` · `ice/freeze` 는 그림에 예시 캐릭터가 들어 있어 쓰지 않았다. 효과를 더할 때는 `python art/pixelfx/build.py <pixelfx 폴더> 이름,이름` (그 효과만 굽는다).
