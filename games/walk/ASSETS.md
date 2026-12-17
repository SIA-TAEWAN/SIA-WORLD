# 시아산책 그림 (ASSETS)

캐릭터 옆모습 · 지역 배경 · 로비 카드는 SpriteCook 으로 새로 그린 **HAPPY WORLD 공용 그림**이다 (`art/spritecook/side/notes.json`, `art/spritecook/regions/`, `art/spritecook/pack/`). 게임 폴더에 복사하지 않고 실행 중 전체 주소로 읽는다 (`src/assets.ts` 의 `sideUrl` · `regionUrl` · `fullUrl` · `faceUrl`, `new URL('../../shared/images/...', document.baseURI)`).
요괴 옆모습은 이 게임의 그림이다 (`public/art/yokai-*.webp`, 아래). 소품 몇 개(방울 · 모래시계 · 주머니 · 땅 장식)는 아직 다른 게임의 그림을 빌드할 때 가져온다 (`import.meta.glob(..., { query: '?url' })` — 복사하지 않음).
그림을 못 읽으면 그리는 쪽(`src/ui/scene.ts` · `hero.ts`)이 대신한다: 옆모습 시트 → 전신 그림 한 장 → 동그란 몸, 배경 → 하늘 그라데이션. 땅 · 연못 · 덩굴 줄 · 결승 아치 · 언덕 · 대나무 · 돌 울타리 · 구름 발판은 처음부터 코드로 그린다.

## 캐릭터 옆모습 (`shared/images/side/<id>.png`, 13종)

- 960×384, 192px 칸 5×2, 오른쪽 보기. 1줄 `idle · run1 · run2 · run3 · run4`, 2줄 `jumpUp · jumpDown · hurt · attack(빈손) · hang` (`hero.ts` 의 `FRAME`). 시아보글 · 시아대전과 같은 그림.
- 땅 자세의 발끝은 칸 안 y=186, 서 있는 키 168 (닭 152 · 뱀 151 은 그대로 작게). 매달리기는 손이 칸 맨 위(y≈3, `HANG_Y`). 가로는 칸 가운데(96)가 몸 가운데.
- 화면 키 `HERO_H` 70 = 서 있는 키 168 → 배율 70/168 (모든 캐릭터 같은 배율).
- 쓰는 곳: 서기 = 멈춤 · 넘어진 뒤 별 · 결승 · 다음 판 기다림 / 달리기 = `run1 → run2 → run3 → run2` (run4 는 머리가 8~14px 낮은 웅크림이라 돌리면 통통 튀어서 착지 순간 0.09초만) / 공중 = 올라갈 때 `jumpUp`, 꼭대기를 지나면 `jumpDown` / 덩굴 = `hang` (손을 덩굴 끝에, 덩굴 각도로 돌림) / 넘어짐 · 물에 빠짐 · 요괴에 부딪힘 = `hurt`. `attack` 은 쓰지 않는다 (공격하는 때가 없다).
- 뱀: 달리기 = 기어가기, 매달리기 = 꼬리 끝 고리에 머리가 아래. 이 자세가 가늘어 매달리기 칸만 1.4 배로 그린다 (닭 1.1 배, `hero.ts` 의 `HANG_SCALE`; 손 = 덩굴 끝 기준이라 잡은 곳은 그대로).

## 지역 배경 (`shared/images/regions/r01~r12.webp`)

- 1920×960, 좌우가 이어져서 뒤집지 않고 그대로 이어 붙인다 (느린 패럴랙스 0.18). 지역 순서 = `regions.ts` 의 `LOOKS` (`bg` 번호).
- 그림 아래 20~24% 는 밋밋한 땅 색 띠 → `horizon` (지역마다 잰 띠 윗선 비율) 아래를 잘라 내고, 띠 윗선이 코드 땅 윗면 G + 6 에 오게 키운다. 화면 위가 남으면 그림 맨 윗줄 평균색으로 채운다.
- 장애물이 잘 보이게 아래로 갈수록 흐림(`haze` 배율: 장터 지붕 1.9 · 축제 광장 1.3 · 대나무숲 1.2). 밤 그림(달빛 언덕 · 밤의 공원)은 그림이 이미 밤이라 세계 위 밤 그늘(`night`)을 0.1 · 0.12 로 옅게, 요괴 뒤에 옅은 달빛 동그라미.
- 축제 광장(r12)의 큰 북(그림 x 1345~1525)은 놀이의 빨간 튕기는 북과 헷갈려서, 배경 타일을 만들 때 옆 담장 · 나무(그림 x 1245~1345)와 그 좌우 뒤집기로 덮는다 (`regions.ts` 의 `cover`, `scene.ts` 의 `coverPart`, 가장자리는 흐리게 섞음). 공용 그림 파일은 그대로다.
- 지도 카드(`.rpic`)도 같은 그림 (`background-size: auto 124%` 로 땅 띠를 숨김).

## 시아산책 소품 (`public/art/*.webp` — PNG 를 webp 품질 90 으로 바꿈, 크기 그대로; SpriteCook, `spritecook-assets.json`)

- `drum` 240×146 · `drum-hit` 264×141 (튕긴 뒤 0.25초): 가죽 윗면이 그림 맨 위 = 판정 윗면, 폭 = 판정 + 8.
- `vine-anchor` 440×206: 매듭(`VINE_KNOT` 45.5%, 80%)이 덩굴 뿌리. 그림 윗변 왼쪽(0~60px)으로 나가는 가지는 코드가 화면 위까지 같은 색 막대로 잇는다.
- `plat-stone` 384×56 + `plat-pillar` 64×181 (돌 3칸, 이어 붙임): 오르내리는 발판. `plat-raft` 384×67 (아래에 물결 포함): 옆으로 움직이는 뗏목. 양 끝 20% 는 늘리지 않는 3조각.
- `fence-low` 200×111 (가로로 눌러 1.25:1) · `fence-high` 211×320 (44 · 104 담): 나무 울타리 지역(`fence: 'wood'`)만. 대나무 · 돌 지역은 코드 그림.
- `ball` 128×128: 굴러오는 공 (돌림).
- 미리보기 · 원본 시트: 로컬 `art/spritecook/walk-preview/` (66 크레딧).

## 요괴 옆모습 (`public/art/yokai-<이름>.webp`, 12종 — SpriteCook 2026-12-17, `spritecook-assets.json` 의 `yokai`)

- 288×144 = 144px 칸 2개 (움직임 A · B), **오른쪽 보기**, 투명. 왼쪽으로 갈 때는 코드가 뒤집는다 (`scene.ts` `drawYokai`). 두 칸은 아랫선이 같고, 0.2초(12틱)마다 바꾼다 (요괴마다 `phase` 만큼 어긋남).
- 칸을 60px 로 그린다 → 몸이 약 43px (첫 칸 몸 넓이 sqrt(w·h) = 104px 로 맞춰 둠). **판정은 그대로** 반지름 18 원 (`SIZES.yokaiR`), 가운데 = `yokaiAt`.
- 지역 → 요괴 (`regions.ts` 의 `yokai`): 들판 마을 `wisp` 도깨비불 · 논밭 `acorn` 밤송이 원숭이 · 대나무숲 `bamboo` 죽순 · 달빛 언덕 `spirit` 유령 · 연못 정원 `water` 물귀신 · 바위 계곡 `toad` 두꺼비 · 넓은 초원 `fox` 불여우 · 구름 목장 `cloud` 먹구름(새 요괴, 전에는 유령을 같이 씀) · 산속 사원 `club` 몽둥이 도깨비 · 장터 지붕 `bomber` 폭탄 도깨비 · 밤의 공원 `shade` 그림자 · 축제 광장 `imp` 꼬마 도깨비. 모험 1 · 2지역 판에는 요괴가 없어 `wisp` · `acorn` 은 끝없는 산책에서만 나온다.
- 시아열두길 잡몹(`e-*.png`, 앞모습)과 같은 캐릭터를 옆에서 다시 그린 것. `wisp` 는 둘째 칸이 앞모습으로 나와 첫 칸을 살짝 누른 것을 둘째 칸으로 쓴다. `spirit` · `club` 은 얼굴이 반쯤 앞을 본다 (눈 둘, 몸과 진행 방향은 오른쪽).
- 못 읽으면 하늘색 동그라미 (판정 크기).

## 로비 카드

- `shared/images/card-walk.png` (640×400, 256색) = `art/spritecook/pack/cards/card-walk.png`. 예전 `scripts/card.html` (놀이 화면을 찍던 도구)은 지웠다.

## 아직 빌린 그림

| 이름 (`assets.ts`) | 지금 쓰는 그림 | 쓰는 곳 | 바꿀 그림 (제안) |
|---|---|---|---|
| `propUrl('goalFlag')` | `games/running/public/art/flag.png` | 결승 깃발 | 결승 아치 + 깃발 |
| `propUrl('log')` | `games/running/public/art/log.png` | 굴러오는 통나무 · 공 | 통나무 · 공 굴러가는 그림 |
| `propUrl('bell')` | `games/defense/public/art/fx-bell.png` | 방울(잠깐 무적) | 산책 방울 |
| `propUrl('clock')` | `games/ace/public/art/item-clock.png` | 모래시계(시간 +) | 모래시계 |
| `propUrl('pouch')` · `propUrl('treasure')` | `games/bubble/public/art/food-pouch.png` · `food-treasure.png` | 주머니 · 금주머니 | 그대로 |
| `decoUrl(n)` | `games/twelve/public/art/deco-r01~r12.png` 앞 8칸 (지역마다 고른 칸: `regions.ts` 의 `deco`) | 땅 위 작은 장식 (풀 · 꽃 · 버섯 · 반딧불) | 그대로 |
| `fullUrl` · `faceUrl` | `shared/images/zodiac/full|face/<id>.png` (실행 중 주소) | 친구 고르기 · 지도 얼굴 · 옆모습 시트가 없을 때 | 그대로 |

## pixelfx 효과 (2026-12-08)

- 그림: `shared/images/pixelfx/<이름>.webp` — pixelfx (MIT, © Patch · Hugo Duprez, https://github.com/patch-gg/pixelfx, 라이선스 `shared/images/pixelfx/LICENSE.txt`) 의 효과를 `art/pixelfx/build.py` 로 구운 것. 원본 id 는 `shared/pixelfx-pack.js` 의 `src`.
- 재생: `shared/pixelfx.js` (`src/ui/scene.ts`). 화면 그리기에만 쓰고 규칙 · 서버 검증과는 무관. 그림을 못 읽으면 효과만 빠지고 원래 코드 효과는 그대로.
- 쓰는 곳: 요괴에 맞음 `crit`, 걸려 넘어짐 `blunt`, 물에 빠짐 `splash`, 줍기 `collect` (금화는 크게), 방울이 막음 `heal`, 깃발 `confetti`. 한 번에 16 개까지.
