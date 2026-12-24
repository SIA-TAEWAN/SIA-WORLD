# 시아산책 그림 · 소리 (ASSETS)

그림 이름 → 주소는 `src/assets.ts` 한 곳에 있다. 그리는 곳은 `src/ui/scene.ts` · `hero.ts`, 지역별 모습은 `src/ui/regions.ts` 의 `LOOKS`.

## 어디에 무엇이 있나

| 그림 | 위치 | 읽는 법 |
|---|---|---|
| 캐릭터 옆모습 13종 | `shared/images/side/<id>.png` | 실행 중 전체 주소 (`sideUrl`) |
| 지역 배경 12장 | `shared/images/regions/r01~r12.webp` | 실행 중 전체 주소 (`regionUrl`) |
| 친구 전신 · 얼굴 | `shared/images/zodiac/full\|face/<id>.webp` | 실행 중 전체 주소 (`fullUrl` · `faceUrl`) |
| 효과 | `shared/images/pixelfx/<이름>.webp` | 실행 중 전체 주소 (`pfxUrl`) |
| 이 게임 소품 31개 | `public/art/<이름>.webp` | `walkArt` |
| 요괴 옆모습 12종 | `public/art/yokai-<이름>.webp` | `yokaiUrl` |
| 빌린 소품 6개 · 땅 장식 | 다른 게임의 `public/art/` | 빌드할 때 `import.meta.glob ?url` (복사하지 않음) |
| 로비 카드 | `shared/images/card-walk.png` | 로비 |

공용 그림은 게임 폴더에 복사하지 않는다. 다른 게임 그림을 실행 중 `../other/` 주소로 읽으면 배포 모양에 따라 깨지므로 빌드할 때 가져온다.

## 못 읽을 때

| 그림 | 대신 그리는 것 |
|---|---|
| 옆모습 시트 | 전신 그림 한 장 → 동그란 몸 |
| 배경 | 하늘 그라데이션 |
| 요괴 | 하늘색 동그라미 (판정 크기) |
| 소품 · 땅 · 울타리 · 발판 · 결승문 | 코드 도형 (결승문은 분홍 기둥 + "도착" 판 + 레이스 깃발) |
| 효과 | 그 효과만 빠진다 |

연못 · 덩굴 줄은 처음부터 코드로 그린다.

## 캐릭터 옆모습 (공용)

- 960×384, 192px 칸 5×2, 오른쪽 보기. 1줄 `idle · run1 · run2 · run3 · run4`, 2줄 `jumpUp · jumpDown · hurt · attack · hang` (`hero.ts` 의 `FRAME`). 시아보글 · 시아대전과 같은 그림.
- 발끝은 칸 안 y=186, 서 있는 키 168 (닭 152 · 뱀 151 은 그대로 작게). 매달리기는 손이 칸 맨 위(`HANG_Y`).
- 화면 키 `HERO_H` 70 → 배율 70/168, 모든 캐릭터 같은 배율.

| 때 | 칸 |
|---|---|
| 멈춤 · 결승 | `idle` |
| 걷기 | `run1 → run2 → run3 → run2` (`run4` 는 웅크림이라 착지 순간에만) |
| 공중 | 올라갈 때 `jumpUp`, 내려올 때 `jumpDown` |
| 덩굴 | `hang` (손을 덩굴 끝에, 덩굴 각도로 돌림) |
| 넘어짐 · 빠짐 · 부딪힘 | `hurt` |

`attack` 은 쓰지 않는다. 뱀은 매달리기 칸만 1.4배, 닭은 1.1배로 그린다 (`HANG_SCALE`).

만든 기록: `art/spritecook/side/notes.json`.

## 지역 배경 (공용)

- 1920×960, 좌우가 이어져 뒤집지 않고 이어 붙인다. 번호는 `LOOKS` 의 `bg`.
- 그림 아래쪽은 밋밋한 땅 색 띠다. `horizon`(지역마다 잰 비율) 아래를 잘라 내고 그 선을 코드 땅 윗면에 맞춘다.
- `haze`: 장애물이 잘 보이게 아래로 갈수록 흐리게 (장터 지붕 1.9 · 축제 광장 1.3 · 대나무숲 1.2, 나머지 1).
- `night`: 달빛 언덕 0.1 · 밤의 공원 0.12. 요괴 뒤에 옅은 빛을 깐다.
- `cover`: 축제 광장(r12)의 큰 북은 튕기는 북과 헷갈려서, 타일을 만들 때 옆 그림과 그 좌우 뒤집기로 덮는다 (`scene.ts` `coverPart`). 공용 파일은 그대로다.
- 메뉴 화면 뒤에는 r01 이 천천히 흐른다 (`.menubg`). 지도 카드도 같은 배경 그림을 쓴다.

## 이 게임 소품 (`public/art/*.webp`)

SpriteCook 으로 만들었다. 생성 설정 · asset id · 쓴 크레딧은 `spritecook-assets.json`.

| 이름 | 크기 | 쓰는 곳 |
|---|---|---|
| `drum` · `drum-hit` | 240×146 · 264×141 | 튕기는 북, 튕긴 뒤 0.25초. 가죽 윗면 = 판정 윗면 |
| `vine-anchor` | 440×206 | 덩굴 걸이 가지. 매듭 `VINE_KNOT` (45.5 %, 80 %)이 덩굴 뿌리, 가지는 코드가 화면 위까지 잇는다 |
| `plat-stone` + `plat-pillar` | 384×56 · 64×181 | 오르내리는 발판 · 통나무 계단 칸 + 기둥(이어 붙임) |
| `plat-raft` · `plat-cloud` · `plat-plank` | 384×67 · 384×73 · 384×83 | 옆으로 움직이는 발판: 뗏목 / 구름 목장 / 장터 지붕. 양 끝 20 % 는 늘리지 않는 3조각 |
| `fence-low` · `fence-high` | 200×111 · 211×320 | 나무 울타리 (`fence: 'wood'`) |
| `fence-bamboo-low` · `-high` | 200×132 · 168×320 | 대나무 울타리 |
| `fence-stone-low` · `-high` | 220×146 · 264×320 | 돌 울타리 |
| `ground-<grass\|stone\|plaza\|cloud\|roof>` | 256×128 | 땅 타일 (좌우 이어짐) |
| `ground-…-edge` | 폭 73~114 × 128 | 오른쪽 둑 |
| `goal-arch` · `goal-flag` | 400×300 · 88×130 | 결승문(빈 간판에 "도착" 글자) · 깃발 |
| `checkpoint` · `checkpoint-on` | 77×140 | 중간 깃발 (지나면 금빛) |
| `mound` · `mound-basket` | 280×103 · 100×78 | 통나무 · 공이 나오는 언덕, 공 바구니 |
| `ball` | 128×128 | 통통 공 (돌려 그림) |

- 높은 울타리 그림 하나를 높이 44 울타리와 104 담에 크기만 바꿔 쓴다. 낮은 울타리는 1.25:1 로 눌러 그린다.
- 땅: `GROUND_ART` 에 타일마다 밟는 선 y · 배율 · 아래 채울 색이 있다. 타일은 오른쪽 둑에서 왼쪽으로 깔고, 왼쪽 절반은 오른쪽 절반을 통째로 뒤집는다.

### 다시 만들 때

- 모델 `gpt-image-2.5-flare`, medium, 2K 16:9, 투명 배경.
- 스타일 문장: `cute chibi cartoon sticker, thick dark brown outlines (#2A1A10), flat cel shading, soft highlights`.
- 참고 그림(style asset): 1차는 `ac8b2027-…` (r01 배경 + 쥐 옆모습 + 레이스 허들 + 보글 복주머니), 2차는 여기에 1차 시트 한 장을 더했다. id 전체는 `spritecook-assets.json`.
- 한 장에 여러 소품을 그린 시트를 잘라 PNG → webp 품질 90 으로 바꿨다. 원본 시트와 자르는 도구는 저장소 밖 로컬에 있다 (`art/spritecook/walk-preview`, `walk-preview2`).

## 요괴 옆모습 (`public/art/yokai-<이름>.webp`)

- 288×144 = 144px 칸 2개(움직임 A · B), 오른쪽 보기, 투명. 왼쪽으로 갈 때는 코드가 뒤집는다 (`drawYokai`).
- 0.2초(12틱)마다 칸을 바꾼다. 칸을 60px 로 그린다. 판정은 그림과 상관없이 반지름 18 원 (`SIZES.yokaiR`).

| 지역 | 이름 | 요괴 |
|---|---|---|
| 들판 마을 | `wisp` | 도깨비불 |
| 논밭 | `acorn` | 밤송이 원숭이 |
| 대나무숲 | `bamboo` | 죽순 |
| 달빛 언덕 | `spirit` | 유령 |
| 연못 정원 | `water` | 물귀신 |
| 바위 계곡 | `toad` | 두꺼비 |
| 넓은 초원 | `fox` | 불여우 |
| 구름 목장 | `cloud` | 먹구름 |
| 산속 사원 | `club` | 몽둥이 도깨비 |
| 장터 지붕 | `bomber` | 폭탄 도깨비 |
| 밤의 공원 | `shade` | 그림자 |
| 축제 광장 | `imp` | 꼬마 도깨비 |

- 모험 1 · 2지역에는 요괴가 없어 `wisp` · `acorn` 은 끝없는 산책에서만 나온다.
- 시아열두길 잡몹(`e-*.png`, 앞모습)과 같은 캐릭터를 옆에서 다시 그린 것이다. 구름 목장만 새 요괴.
- `spirit` · `club` 은 얼굴이 반쯤 앞을 본다. 몸과 진행 방향은 오른쪽이라 그대로 쓴다.

### 다시 만들 때

- 모델 `gemini-nano-banana-2.1`, 2K 16:9, 투명. 스타일 문장은 소품과 같다.
- 한 장에 요괴 4마리 × 2줄(윗줄 A, 아랫줄 B), 오른쪽 보기. 참고 그림 = 공용 옆모습 시트 + 열두길 요괴 앞모습 묶음.
- 자를 때: 첫 칸 몸 넓이 sqrt(w·h) = 104px 로 맞추고, 두 칸의 아랫선을 맞추고, 가로는 알파 무게중심을 칸 가운데에. webp 품질 88.
- asset id 는 `spritecook-assets.json` 의 `yokai`.

## 빌린 그림

| 이름 (`assets.ts`) | 원래 그림 | 쓰는 곳 |
|---|---|---|
| `propUrl('log')` | `games/running/public/art/log.png` | 굴러오는 통나무 |
| `propUrl('bell')` | `games/defense/public/art/fx-bell.png` | 방울 |
| `propUrl('clock')` | `games/ace/public/art/item-clock.png` | 모래시계 |
| `propUrl('pouch')` · `propUrl('treasure')` | `games/bubble/public/art/food-pouch.png` · `food-treasure.png` (96×96) | 복주머니 · 금 복주머니 |
| `propUrl('goalFlag')` | `games/running/public/art/flag.png` | `goal-arch` 를 못 읽었을 때의 결승 깃발 |
| `decoUrl(n)` | `games/twelve/public/art/deco-r01~r12.png` (4×4, 128px 칸) | 땅 위 작은 장식. 앞 8칸 중 지역마다 고른 칸 (`LOOKS` 의 `deco`), 구름 · 지붕 땅에는 없음 |

저 게임들에서 이 파일을 지우거나 이름을 바꾸면 시아산책 빌드에서 그림이 빠진다(코드 도형으로 바뀜).

## 효과 (pixelfx)

- `shared/images/pixelfx/` — pixelfx (MIT, 라이선스 `shared/images/pixelfx/LICENSE.txt`)를 `art/pixelfx/build.py` 로 구운 것. 재생은 `shared/pixelfx.js`.
- 쓰는 곳: 요괴에 맞음 `crit` · 걸려 넘어짐 `blunt` · 물에 빠짐 `splash` · 줍기 `collect` · 방울이 막음 `heal` · 깃발과 결승 `confetti`.
- 그 밖의 손맛(화면 흔들림 · 번쩍임 · 결승 별, 점수 숫자 튀기)은 코드로 그린다. 움직임 줄이기를 켠 기기에서는 흔들림 · 번쩍임 · 결승 색종이를 뺀다.
- 모두 그리기만 한다. 규칙 · 서버 확인과 상관없다.

## 로비 카드

`shared/images/card-walk.png` — 원본은 `art/spritecook/pack/cards/card-walk.png` (SpriteCook).

## 소리

- 배경음: `shared/audio/bgm/walk/main.mp3` (메뉴 · 1~11지역), `boss.mp3` (12지역 · 끝없는 산책).
- 효과음: `shared/sound.js` 의 `walk*` 이름 (`walkBell` · `walkDrum` · `walkFlag` · `walkPouch` · `walkSplash` · `walkStumble` · `walkVine` · `walkWarn` 등)과 공용 이기고 지는 소리.
