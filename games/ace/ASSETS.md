# 시아에이스 그림 · 소리

## 원칙

- 탄 · 피격 효과 · 아이템 반짝임 · 기체 기울임 · 비행선 몸통은 코드로 그린다 (`src/scenes/art.ts`).
- 판을 시작할 때 필요한 그림과 코드 그림을 한 장의 런타임 아틀라스 `art` 로 묶는다.
- 그림을 못 불러오면 같은 칸을 코드 그림으로 채운다. 게임은 멈추지 않는다.
- SpriteCook 로 더 만들 때는 주인 확인 뒤에만 (크레딧이 든다).

## 게임이 읽는 그림

모두 `.webp`. 판 그림은 `public/art/`, 얼굴 · 효과는 `shared/images/`.

| 묶음 | 파일 | 크기 | 쓰는 곳 |
|---|---|---|---|
| 기체 13 | `ship-<id>` — rat ox tiger rabbit dragon snake horse sheep monkey rooster dog pig cat | 200×230 안, 기수 위쪽 | 판, 기체 고르기 |
| 스테이지 보스 10 | `boss-<n>` — 1 게 전함 · 2 해룡 항모 · 3 천년 너구리 · 5 뇌신 비행선 · 7 모래벌레 요새 · 8 회오리 거인 · 9 설인 요새 · 10 해골 장군 비행탑 · 11 화산 거인 · 12 요괴왕 모함 | 480×620 안, 얼굴 아래쪽 | 스테이지 보스, 보스 러시 |
| 탄 요괴 12 | `rider-<이름>` — bigDokkaebi bulgasal centipede dueoksini gangcheori guardCaptain gumiho imugi jangsanbeom reaper yagwanggwi yeomra | 정면 그림 | 중간 보스 12와 스테이지 4 · 6 보스(구미호 · 이무기): 코드로 그린 몸통(비행선 · 요새 · 연 · 꽃 · 구름) 위에 얹는다 |
| 잡몹 12 | `enemy-small-<묶음>` sea forest sky sand fire castle · `enemy-medium-<묶음>` sea forest sky sand fire · `enemy-carrier` | 소형 128 · 중형 192 안, 머리 아래쪽 | 소형기 · 중형기 · 운반기 |
| 지상 목표 9 | `ground-<이름>` — bamboo sandtank gunboat harbor ice ruin lava swamp castle | 120×132 안, 포신 아래쪽 | 지상 포대 |
| 아이템 9 | `item-<이름>` — p b coin option (판에서 씀) · coinbig life clock shield star (판에서는 안 씀) | 64×64 안 | P · B · 금화 · 보조기 |
| 에이스 바닥 4 | `floor-sea` · `floor-cloud` · `floor-lava` · `floor-castle` | 너비 512, 위아래 · 좌우로 이어짐 | 스테이지 2 · 5 · 11 · 12, 스테이지 1의 바다 띠, 끝없는 모드(cloud), 보스 러시(castle) |
| 땅 바닥 11 | `floor-r01`~`r08` · `r10`~`r12` | 이어지는 땅 무늬 | 나머지 스테이지 |
| 얼굴 · 전신 13 | `shared/images/zodiac/face/<id>` · `full/<id>` | | 목숨 칩, 기체 고르기, 해금 알림 |
| 폭발 2 | `shared/images/pixelfx/boom` · `plasma` | 21프레임 시트 | 작은 요괴 격추 = boom, 중간 요괴 = plasma |
| 로비 카드 | `shared/images/card-ace.png` (+ 같은 이름 `.webp`) | 640×400 | 로비 |

- `floor-sea · floor-cloud · floor-castle · floor-lava · item-clock` 은 `.png` 도 같이 둔다. 시아트래픽(`games/traffic/src/ui/floors.ts`)과 시아산책(`games/walk/src/assets.ts`)이 빌드할 때 가져간다. 지우면 그 게임 빌드가 깨진다.
- `rider-*` 와 `floor-r*` 는 다른 게임(열두길 · 서바이벌 · 카드배틀)을 위해 먼저 만든 그림을 이 폴더에 복사해 둔 것이다. `art/build.py` 가 만들지 않는다.
- 조종사는 위에서 본 뒤통수라 얼굴이 안 보인다. 얼굴이 필요한 곳은 `shared/images/zodiac/face` 를 쓴다.

### 잡몹 묶음 (`src/data/looks.ts`)

| 스테이지 | 소형 | 중형 |
|---|---|---|
| 1 · 2 | sea | sea |
| 3 · 4 · 6 | forest | forest |
| 5 · 8 | sky | sky |
| 7 · 9 | sand | sand |
| 10 · 11 | fire | fire |
| 12 | castle | fire |

보스 러시 · 끝없는 모드는 편대 8개마다 다음 묶음으로 넘어간다. 판정 크기와 체력은 그림과 상관없다.

### 보스 부위

포대(부술 부위)와 핵의 위치는 `supabase/functions/_shared/ace/boss-parts.ts` 에 있다. 서버 다시 돌려 보기도 같은 값을 쓰므로 고치면 규칙 판본을 올려야 한다. `art/preview.png` 의 분홍 동그라미가 그 위치다.

## 만드는 법

### SpriteCook 시트 → `public/art/`

- 원본 시트: `art/spritecook/*.webp` (2048×2048, 품질 95). 처음 받은 PNG 가 필요하면 `spritecook-assets.json` 의 asset id 로 SpriteCook 에서 다시 받는다. 프롬프트 전체도 그 asset 에 남아 있다.
- 모델: `gpt-image-2.5-flare` · medium · 2K · 1:1 · 도트 아님 · 투명 배경 · smart_crop 끔. 참조 그림은 한 장씩 (`reference_asset_id`).
- 참조 그림: `python art/make_refs.py` → `art/refs/` (얼굴 줄 3장 + 보스 그림체 1장).
- 자르기: `games/ace` 에서 `python art/build.py`.
  - 시트의 빈 틈으로 나눠 자르고 투명 여백을 없앤 뒤 칸 크기에 맞춘다 (`SHEETS`).
  - 아이템은 무손실, 나머지는 품질 88 WebP. `PNG_TOO` 에 든 이름은 `.png` 도 쓴다.
  - 끝에 `art/preview.png` (전체 미리보기)를 만든다.

| 시트 | 장 수 | 담긴 것 |
|---|---|---|
| `ships-a` · `ships-b` · `ships-c` | 3 | 기체 13 |
| `boss-1-2` · `boss-3-5` · `boss-7-8` · `boss-9-10` · `boss-11-12` | 5 | 보스 10 (한 장에 2마리) |
| `ground` | 1 | 지상 목표 9 |
| `items` | 1 | 아이템 9 |
| `enemies-s` · `enemies-m` | 2 | 잡몹 12 |
| `floor-sea` · `floor-cloud` · `floor-lava` · `floor-castle` | 4 | 바닥 (1K, `mode="texture"`, 배경 포함, 참조 없음) |

### 바닥

- 프롬프트 틀: "Seamless tileable top-down texture of … seen from high above, for the scrolling background of a vertical shooter game … cute flat cartoon style, calm and uniform, low contrast, no objects, no shadows, no text". `pixel=false`, `bg_mode="include"`, `smart_crop=false`.
- 받은 그림은 가장자리가 딱 맞지 않는다. `build.py` 의 `floors()` 가 가장자리를 겹쳐 섞어(`wrap`) 이음매를 없애고, 탄이 잘 보이게 한 가지 색을 섞은 뒤(`FLOORS` 의 색 · 정도) 너비 512 로 줄인다.
- 만든 뒤 `art/floor-check.png` (2×2 로 이어 붙인 확인용)를 본다.
- 스테이지의 `floor` 값은 `scripts/stages.ts` 테마에서 정한다 (`npm run stages -- gen`). 러시 · 끝없는 모드는 `supabase/functions/_shared/ace/stages/index.ts`.

### 로비 카드 · 폭발

- `python art/make_card.py` → `shared/images/card-ace.png`. 다시 만들면 저장소 맨 위에서 `python scripts/make-webp.py shared/images/card-ace.png`.
- pixelfx 폭발: pixelfx (MIT, © Patch · Hugo Duprez, https://github.com/patch-gg/pixelfx, 라이선스 `shared/images/pixelfx/LICENSE.txt`)의 효과를 저장소 맨 위 `art/pixelfx/build.py` 로 구운 것. 원본 id 는 `shared/pixelfx-pack.js` 의 `src`, 재생은 `shared/pixelfx.js`.

## 못 불러올 때

| 그림 | 대신 |
|---|---|
| 기체 · 잡몹 · 지상 목표 · 아이템 · 보스 | 코드 도형 (`art.ts` 의 `either`) |
| `floor-sea` | 코드 물결 무늬 |
| `floor-cloud` | 코드 하늘 무늬 |
| `floor-lava` · `floor-castle` | `floor-r10` · `floor-r12` (`FLOOR_BACKUP`) |
| pixelfx 폭발 | 원래 코드 효과만 (가벼운 화면에서도 끈다) |

## 소리

- 배경음: `shared/audio/bgm/ace/main.mp3` · `boss.mp3` (`shared/audio/bgm/README.md` 에 만든 프롬프트).
- 효과음: 공용 소리 모듈 (`click` · `coin` · `lose` · 맞는 소리 `logHit` 등). 이 게임만의 소리 파일은 없다.
