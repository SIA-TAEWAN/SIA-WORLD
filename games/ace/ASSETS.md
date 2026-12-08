# 시아에이스 그림 목록

원칙: 기존 그림 재사용 우선. 탄·피격 효과·아이템 반짝임·기체 기울임은 코드(`src/scenes/art.ts`, 한 장 아틀라스 `art`).
보스는 한 장 그림 + 부술 부위는 코드로 위치·판정만. SpriteCook 그림은 아래 "SpriteCook 로 만든 것" 참고 (더 만들 때는 사용자 확인 뒤에만).

## 재사용 판단 (2026-11-27)

| 종류 | 있는 그림 | 탑뷰 슈팅에 그대로? | 쓰는 곳 |
|---|---|---|---|
| 십이지·고양이 얼굴 13 | `shared/images/zodiac/face/*.png` | ○ 그대로 | 조종석, 목숨 칩, 기체 고르기 칸, 랭킹 |
| 십이지·고양이 전신 13 | `shared/images/zodiac/full/*.png` | ○ (정면 그림이라 게임판 밖) | 기체 고르기 정보 판, 해금·컷인 |
| 컷인 13 | `games/card/public/art/cut-*.png` | ○ | 폭탄 컷인 |
| 요괴 잡몹 약 25종 (2026-11-30 부터 안 씀 → 아래 잡몹 11) | `games/{survival,card,twelve}/public/art/e-*.png` | △ 정면 그림 → 위에서 보는 비행 느낌은 아님. 둥근 몸이라 소형·중형기로 충분 | 소형기·중형기·운반기 |
| 보스 12 (+공격·피격 포즈) | `games/{survival,card}/public/art/b-*.png` | △ 중간 보스로 그대로 (구미호·이무기는 스테이지 4·6 보스 몸으로도) | 중간 보스 12, 보스 러시 |
| 최종 보스 | `games/twelve/public/art/b-final.png` | ○ 요괴왕 본체 | 12스테이지 |
| 12지형 바닥 | `games/twelve/public/art/floor-r01~r12.png` | △ 땅 무늬만 있음. 바다·구름·화산·하늘성(2·5·11·12)은 2026-12-01 부터 에이스 전용 바닥 (아래 "스테이지 바닥 4"), 그 그림을 못 불러올 때만 예전 방식 | 스테이지 바닥 (흐르는 TileSprite) |
| 폭발·효과 | `games/card/public/art/fx-*.png` | ○ (boom · coin · shield) | 큰 폭발, 금화 |
| 엽전 | `games/twelve/public/art/ic-coin.png` | ○ | 금화 아이템 |

## SpriteCook 로 만든 것 (2026-11-27)

모델 GPT 2.5 Flare · medium · 2K 투명 배경. 원본 시트 `art/spritecook/*.webp`, asset id 는 `spritecook-assets.json`,
`python art/build.py` 가 잘라서 `public/art/` 에 넣고 `art/preview.png` (전체 미리보기)를 만든다. 게임이 읽는 그림은 `.webp` (2026-12-08 PNG → WebP: 아이템은 무손실, 나머지 품질 88 — 아래 표의 `.png` 이름은 같은 이름의 `.webp`). 시아트래픽·시아산책이 빌드할 때 가져가는 `floor-sea · floor-cloud · floor-castle · floor-lava · item-clock` 은 `.png` 도 같이 둔다 (`build.py` 의 `PNG_TOO`).

| 묶음 | 파일 (`public/art/`) | 크기 | 방법 | 쓴 크레딧 |
|---|---|---|---|---|
| 기체 13 | `ship-<id>.png` — rat ox tiger rabbit dragon snake horse sheep monkey rooster dog pig cat | 너비 200 (뱀·닭은 높이 230 에 맞춤), 기수 위쪽 | 2K 시트 3장 + 얼굴 줄 참조 1장씩 | 3 × 22 = 66 |
| 스테이지 보스 10 | `boss-<n>.png` — 1 게 전함 · 2 해룡 항모 · 3 천년 너구리 · 5 뇌신 비행선 · 7 모래벌레 요새 · 8 회오리 거인 · 9 설인 요새 · 10 해골 장군 비행탑 · 11 화산 거인 · 12 요괴왕 모함 | 480×620 안 (해룡 항모는 길어서 301×620), 얼굴 아래쪽 | 2K 한 장에 2마리 × 5장 + 그림체 참조 1 | 5 × 22 = 110 |
| 지상 목표 9 | `ground-<이름>.png` — bamboo sandtank gunboat harbor ice ruin lava swamp castle | 120×132 안, 포신 아래쪽 | 2K 시트 1장 + 그림체 참조 1 | 22 |
| 아이템 9 | `item-<이름>.png` — p b coin coinbig option life clock shield star | 64×64 안 | 2K 시트 1장 | 14 |
| 합계 | 41장 | | 시트 10장 | 212 (220 → 남은 8) |
| 잡몹 11 (2026-11-30) | `enemy-small-<묶음>.png` sea forest sky sand fire castle · `enemy-medium-<묶음>.png` sea forest sky sand fire · `enemy-carrier.png` | 소형 128 · 중형 192 안, 머리가 아래쪽(위에서 본 모습) | 2K 시트 2장 + 그림체 참조 1 | 2 × 22 = 44 |

| 스테이지 바닥 4 (2026-12-01) | `floor-sea.png` (2 넓은 바다 · 1 의 바다 띠) · `floor-cloud.png` (5 구름 위 · 끝없는 모드) · `floor-lava.png` (11 불타는 화산) · `floor-castle.png` (12 요괴 하늘성 · 보스 러시) | 너비 512 (높이 430~503), 위아래·좌우로 이어짐 | 1K 한 장씩, `mode="texture"` · 배경 포함 · 참조 없음 | 4 × 8 = 32 |

### 스테이지 바닥 (2026-12-01)

- 프롬프트 요지: "Seamless tileable top-down texture of … seen from high above, for the scrolling background of a vertical shooter game … cute flat cartoon style, calm and uniform, low contrast, no objects, no shadows, no text". `pixel=false`, `bg_mode="include"`, `smart_crop=false`.
- 받은 그림은 가장자리가 딱 맞지 않았다 (구름은 위아래 이음매에서 구름이 잘림, 하늘성은 돌판 간격이 어긋남). `art/build.py` 의 `floors()` 가 **가장 닮은 너비만큼 가장자리를 겹쳐 섞어**(`wrap`) 이음매를 없애고, 총알·적이 잘 보이게 한 가지 색을 섞어(`FLOORS` 의 색·정도) 차분하게 한 뒤 256색 PNG 로 줄인다. 만든 뒤 `art/floor-check.png` (2×2 로 이어 붙인 확인용)를 본다.
- 쓰는 곳: 스테이지의 `floor` 값 (`scripts/stages.ts` 테마 → `npm run stages -- gen`, 러시·끝없는 모드는 `src/data/stages/index.ts`). `StageScene` 이 원래 크기(배율 1)로 흘린다. 못 불러오면 바다 = 코드 물결 무늬, 구름 = 코드 하늘 무늬, 화산·하늘성 = 열두길 `floor-r10` · `floor-r12` (`FLOOR_BACKUP`).
- 화산의 아래쪽 붉은 기운(`.weather.lava`)은 그림과 어울려 그대로 둔다. 스테이지 연습 칸도 같은 그림을 쓴다.

- 보스의 포대 위치(부술 부위)와 핵 위치: `supabase/functions/_shared/ace/boss-parts.ts` (서버 다시 돌려 보기와 같이 쓴다 · `boss-<n>`: 포대 2~4개, `_core`: 핵). 미리보기의 분홍 동그라미가 그 위치.
- 조종사는 위에서 본 뒤통수라 얼굴이 안 보인다 (귀·뿔·갈기로 구분). 얼굴이 필요한 곳(기체 고르기 등)은 `shared/images/zodiac/face` 를 같이 쓴다.
- 구미호·이무기(스테이지 4·6)는 기존 그림 + 코드 비행선 그대로.

## 잡몹 묶음 (2026-11-30)

`src/data/looks.ts`: 스테이지 → 그림 묶음. 1·2 바다(날치 · 거북 포대) / 3·4·6 숲·늪(벚꽃 나비 · 두꺼비 연) / 5·8 하늘(구름 도깨비불 · 뇌공 북 비행선) /
7·9 사막·얼음(모래 박쥐 · 눈덩이 기구) / 10·11 불(해골 까마귀 · 불 도깨비 비행선) / 12 소형만 부적 요괴. 보스 러시 · 끝없는 모드는 편대 8개마다 다음 묶음.
판정 크기 · 체력은 그대로. 그림을 못 불러오면 예전 코드 도형.

## pixelfx 효과 (2026-12-08)

- 그림: `shared/images/pixelfx/<이름>.webp` — pixelfx (MIT, © Patch · Hugo Duprez, https://github.com/patch-gg/pixelfx, 라이선스 `shared/images/pixelfx/LICENSE.txt`) 의 효과를 `art/pixelfx/build.py` 로 구운 것. 원본 id 는 `shared/pixelfx-pack.js` 의 `src`.
- 재생: `shared/pixelfx.js` (`src/scenes/StageScene.ts`). 화면 그리기에만 쓰고 규칙 · 서버 검증과는 무관. 그림을 못 읽으면 효과만 빠지고 원래 코드 효과는 그대로.
- 쓰는 곳: 요괴 격추: 작은 요괴 `boom`, 중간 요괴 `plasma` (가벼운 화면에서는 끔).
