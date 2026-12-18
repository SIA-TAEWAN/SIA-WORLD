# 시아보글 그림 (ASSETS)

모든 그림은 `src/assets.ts` 한 곳에서 텍스처 키로 부른다. 그림을 못 불러오면 코드로 그린 대체 그림 (`makeFallbacks` · `makeCodeTextures`).

| 무엇 | 파일 | 어떻게 부르나 | 화면 크기 |
| --- | --- | --- | --- |
| 캐릭터 13종 (십이지 + 고양이) | `shared/images/side/<id>.png` (공용, 시아산책 · 시아대전과 같이 씀) | 실행 중 `../../shared/images/side/` (복사하지 않음), `hero-<id>` 스프라이트시트 | 서 있는 키 ≈ 54px (0.32 배) |
| 지역 배경 12장 | `shared/images/regions/<bg>.webp` (공용, 1920×960) | 실행 중, 지역이 바뀔 때 `loadRegionBg` → `bg-<지역>` | 화면 가득 (cover), 판 안은 판 바탕을 0.62 진하기로 덮음 |
| 간식 8 · 아이템 6 | `public/art/*.png` (이 게임 전용, 96×96) | Boot 에서 `ITEM_ART` 키로 | 판 위 30px, 정보판 28px |
| 요괴 · 저승사자 · 대장 | 시아열두길 `games/twelve/public/art/e-*` · `b-*` | 빌드할 때 `import.meta.glob` | 46px / 대장은 몸 크기 × 1.3 |
| 로비 카드 | `shared/images/card-bubble.png` (640×400) | 로비 | — |
| 발판 12지역 · 거품 · 적 탄 · 하트 · 십자가 · 다이아몬드 · 불꽃 | `public/art/*.webp` (이 게임 전용, SpriteCook 2026-12-17) | Boot 에서 `PLAY_ART` 키로, 아래 "판 그림" | 발판 20px · 거품 44px |
| 보글 전용 동작 13종 (거품 불기 · 만세 · 어질어질 · 앉기) | `public/art/hero/<id>.webp` (이 게임 전용, SpriteCook 2026-12-18) | Boot 에서 `act-<id>` 스프라이트시트, 아래 "보글 전용 동작" | 공용 시트와 같은 배율 |
| 판 테두리 · 정보판 | `public/art/frame.webp` · `panel.webp` (이 게임 전용, SpriteCook 2026-12-18) | `PLAY_ART` 의 `ui-frame` · `ui-panel`, 아래 "판 테두리 · 정보판" | 테두리 660×540 · 정보판 폭 144 |
| 흰 조각 (dot · star · ring · flare) · 글자 거품의 글자 · 레이저 · 물줄기 · 번개 | 코드 그림 | `makeCodeTextures` · `PlayScene` | — |

## 캐릭터 시트 (shared/images/side)

- 960×384, 칸 192, 가로 5 × 세로 2, 오른쪽을 봄 (왼쪽은 `setFlipX`). 그린 기록: `art/spritecook/side/notes.json`.
- 칸: 0 서기 · 1~4 달리기 / 5 뛰어오르기 · 6 떨어지기 · 7 맞음 · 8 공격(빈손, 거품은 코드로) · 9 매달리기(안 씀).
- 땅 칸은 발끝 y=186. 기준점 `HERO_ORIGIN_Y` = 178/192 → 발이 발판 윗면에 살짝 묻힌다. 서 있는 키 168 (닭 152, 뱀 151).
- 쓰는 곳: 서기 · 달리기 `RUN_CYCLE` = 1 · 4 · 2 · 3 · 4 · 2 (5틱마다; run4 웅크리기를 발 디딘 뒤에 넣어 통통 튐), 공중 = 올라가면 5 · 내려오면 6, 거품 쏠 때 8, 죽음 · 물에 떠내려갈 때 7 (흔들림만, 돌리지 않음), 라운드 시작 거품 타기 6. 정보판 얼굴 = 서기 칸 0.44 배. 타이틀 친구들 0.4 배.
- 메뉴(캐릭터 고르기 · 결과 · 둘이 하기 방)는 그대로 `shared/images/zodiac/face|full`.

## 보글 전용 동작 (public/art/hero, 2026-12-18)

공용 시트(다른 게임도 씀)는 그대로 두고, 보글에서만 쓰는 네 칸을 따로 둔다. 원본(raw PNG)은 git 에 없다 — asset id 는 `spritecook-assets.json`, 굽기 `python art/spritecook/bubble/build_hero.py <raw 폴더> [id …] [--view 모아보기.png]`.

- `<id>.webp` 768×192 = 칸 192 × 4, 오른쪽을 봄: 0 거품 불기(blow) · 1 만세(cheer) · 2 어질어질(dizzy) · 3 웅크려 앉기(sit). `assets.ts` 의 `ACT` · `actKey` · `heroAct`.
- 공용 시트와 같은 칸 크기 · 발끝 y=186 · 배율이라 `PlayScene.renderPlayers` 가 텍스처만 바꿔 그린다 (기준점 · 크기 · 뒤집기 그대로, 충돌 크기와 무관).
- 쓰는 곳: 거품 쏠 때(10틱) = 불기 (예전 공용 '공격' 칸의 주먹 내지르기 대신), 쓰러짐 · 물에 떠내려감 = 어질어질, 라운드 시작 거품 타기 = 앉기, 라운드 클리어 동안 가만히 서 있으면 = 만세하며 폴짝. 걷기 · 점프 · 서기는 공용 시트.
- 한 캐릭터의 파일을 못 읽으면 그 캐릭터만 예전처럼 공용 시트 칸(공격 · 맞음 · 떨어지기)으로.
- 그린 방법: 캐릭터마다 공용 시트의 SpriteCook asset 을 참고(`reference_asset_id`)로 주고 네 자세를 한 장에 (gemini-nano-banana-2.1, 2K 16:9, 18 크레딧). 모델이 참고 시트를 따라 두 줄로 그려 오기도 해서 쓸 자세는 `build_hero.py` 의 `PICK` (줄, 칸). 크기는 '불기' 칸의 키 = 공용 '서기' 칸의 키 × 0.97 로 맞추고, 한 칸만 작게 나온 것은 `FRAME_SCALE`, 눈에 파란 빛이 들어간 것은 `BLUE_EYE` 로 고친다.
- **2차 (2026-12-18, 8장 128 크레딧)**: 만세 · 어질어질 칸에서 얼굴을 반쯤 앞으로 돌리던(눈 둘) 캐릭터만 다시 그렸다 — 만세: 쥐 · 소 · 호랑이 · 토끼 · 용 · 개 · 고양이, 어질어질: 돼지 · 고양이. 이제 네 칸 모두 13마리가 옆얼굴(눈 하나). 캐릭터마다 공용 시트 asset 을 참고로 만세 · 어질어질 두 자세를 한 장에 (gpt-image-2.5-flare 1K 1:1, 16 크레딧 — 공용 시트를 그린 모델이라 옆모습을 잘 지킨다. gemini-nano-banana-2.1 은 같은 지시에도 얼굴을 돌렸다). 굽기 `python art/spritecook/bubble/fix_hero.py [id …] [--view 모아보기.png]`: `raw/fix-<id>.png` 에서 `FIX` 에 적힌 칸만 바꾼다 (만세 키 = 공용 '서기' 키 × 1.12 → 칸 높이까지 → `CHEER_FIT` 배, 어질어질은 예전 칸의 폭). 12-18 검토: 다시 그린 일곱 마리의 만세 칸이 칸을 꽉 채워 서기 칸보다 1.1 ~ 1.17 배 커 보이고 발끝이 2px 내려가 있었다 → `CHEER_FIT` 로 줄이고 발끝을 다른 칸과 같은 줄로 (`fix_hero.py --refit`, 원본 없이 webp 에서). `build_hero.py` 를 다시 돌린 캐릭터는 이것도 다시 돌린다.

## 지역 배경 (shared/images/regions)

| 지역 | 파일 | | 지역 | 파일 |
| --- | --- | --- | --- | --- |
| 1 곳간 | b01 | | 7 초원 | r07 |
| 2 외양간 | b02 | | 8 구름 목장 | r08 |
| 3 대나무숲 | r03 | | 9 산속 사원 | r09 |
| 4 달나라 | r04 (달빛 언덕) | | 10 장터 지붕 | r10 |
| 5 용궁 | b05 | | 11 밤 골목 | r11 |
| 6 동굴 | b06 | | 12 요괴 궁궐 | b12 (가운데 왕좌는 판에 가려짐) |

- 960×540 화면에 꽉 차게 (1080×540, 좌우 60px 잘림). 아래 약 1/5 의 민무늬 땅 띠가 판 아래쪽 · 양옆에 보인다.
- 판 밖 전체에 0.12 진하기 먹색, 판 안은 `BOARD_BG` 0.62 (`BOARD_DIM`) — 밝은 배경(구름 목장)에서도 거품 · 요괴가 읽힌다. 배경이 없을 때는 예전처럼 불투명 판 + 별.
- GPU 메모리(한 장 ≈ 7MB) 때문에 1지역 · 지금 지역 · (대장전이면) 다음 지역만 남기고 지운다. 대장전에 다음 지역을 미리 부른다.
- 타이틀 배경 = 1지역 (Boot 에서 미리 부름), 친구들은 땅 띠 위를 달린다.

## 간식 · 아이템 (public/art, 원본 art/spritecook/pack/bubble)

| 키 | 파일 | | 키 | 파일 |
| --- | --- | --- | --- | --- |
| food-0 (0점~) | food-apple | | item-shoes | item-shoes |
| food-1 (1000) | food-persimmon | | item-candyRange | item-candy-pink (red 를 분홍으로 색만 바꿈, 12-04) |
| food-2 (2000) | food-chamoe | | item-candySpeed | item-candy-blue |
| food-3 (3000) | food-peach | | item-candyRate | item-candy-yellow |
| food-4 (5000) | food-watermelon | | item-umbrella | item-umbrella |
| food-5 (7000) | food-grape | | item-clock | item-clock |
| food-6 (10000) | food-pouch | | | |
| food-7 (대장 보물) | food-treasure | | | |

- 96px 를 30px 로 줄여 그려도 (화면 배율 2 에서 60px) 충분히 선명해 2x(192px)는 복사하지 않았다. 원본 폴더의 여분(떡 · 약과 · 번개 · 하트)은 지금 쓰지 않는다.

## 판 그림 (public/art/*.webp, 2026-12-17)

원본(raw PNG)은 git 에 없다 — asset id 는 `spritecook-assets.json`, 굽기 `python art/spritecook/bubble/build.py <raw 폴더>`.

| 키 (`PLAY_ART`) | 파일 | 크기 | 쓰는 곳 |
| --- | --- | --- | --- |
| tiles | tiles.webp | 256×768 (칸 64) | `drawBoard`: 세로 = 지역 1~12, 가로 = 윗면 A · 윗면 B · 속 A · 속 B. 위가 빈 칸은 윗면 블록, 위에 발판이 있으면(양옆 벽 등) 속 블록, A · B 는 칸 자리로 섞는다 |
| art-bub | bub-empty.webp | 128 | 빈 거품 바탕 (굽을 때 속을 비치게 함). `makeCodeTextures` 가 캐릭터 색(`bub-<id>`) · 가둔 거품(`bub-trap`) · 경고(`bub-warn`) · 글자 거품(`bub-letter-n`, 글자는 코드)을 색 입혀 만든다 |
| bub-water · bub-thunder · bub-fire | 같은 이름 | 128 | 특수 거품 |
| shot-rock · shot-bottle · shot-orb | 같은 이름 | 64 | 적 탄 (돌 · 술병 · 구슬) |
| shot-fire | shot-fire.webp | 192×64 | 불뿜기 (왼쪽이 뾰족 = 요괴 입 쪽, 오른쪽이 퍼진 끝. 엔진이 오른쪽을 보는 요괴의 불을 몸 오른쪽에 놓으므로 그대로, 왼쪽으로 쏘면 뒤집음) |
| fireball | fireball.webp | 144×80 | 불십자가 불꽃 (오른쪽이 머리) |
| heart | heart.webp | 72×66 | 정보판 목숨 (`HEART_W` × `HEART_H` 24×22 로 그림) |
| item-fireCross · item-waterCross · item-thunderCross | item-cross-fire · -water · -thunder | 96 | 십자가 아이템 |
| item-diamond | item-diamond.webp | 96 | 십자가 처치 간식 |

- 지역 발판: 1 나무 상자 · 2 짚단 · 3 대나무 묶음 · 4 달 바위 · 5 바다 돌(조개 · 산호) · 6 동굴 바위(수정) · 7 풀 덮인 흙 · 8 구름 · 9 붉은 사원 나무 · 10 기와 · 11 밤 벽돌(창 · 등) · 12 궁궐 금장식.
- 하나라도 못 불러오면 그것만 예전 코드 그림 (`makeCodeTextures` 의 `!loaded(key)` · `drawBoard` 의 색 블록 `REGIONS[].tile/top/edge`).

## 판 테두리 · 정보판 (public/art/frame.webp · panel.webp, 2026-12-18)

원본은 git 에 없다 — asset id 는 `spritecook-assets.json`, 굽기 `python art/spritecook/bubble/build_ui.py <raw 폴더>`. 둘 다 화면 크기의 2배로 굽는다.

- `frame.webp` 1320×1080 = 판 테두리 한 장: 나무 액자(9조각으로 늘린 것, 줄이면서 가늘어진 외곽선은 1px 굵게) + 네 모서리 방울 뭉치. 판(640×520) 밖 10px + 안쪽 10px 을 덮는다 (`FRAME_EDGE`). `PlayScene.create` 가 depth 8 로 그려 아래 구멍으로 떨어지는 캐릭터 · 거품이 액자 뒤로 지나간다. 화면 960×540 에서 위아래 여백이 10px 뿐이라 판 밖으로는 더 두껍게 못 한다. 모서리 방울은 늘 벽인 모서리 칸 위에만 온다.
- `panel.webp` 146×146 = 정보판 9조각 원본 (모서리 `PANEL_SLICE` 53 그림 px): 나무 테 약 7px + 크림 바탕 + 아래 두께. `PlayScene.panel` 이 `nineslice` 로 늘려 절반 크기로 그린다 (1P · 2P 정보판 144×300, 혼자 하기 라운드 판 144×246, 둘이 하기 라운드 판 144×84). 원본 그림의 방울 붙은 두 모서리는 쓰지 않고 깨끗한 두 모서리를 뒤집어 쓴다.
- 정보판 왼쪽 x 는 `HUD_L` 4 · `HUD_R` 812 (테두리 그림과 겹치지 않게 예전 8 · 808 에서 옮김), 글자 칸 · 아이템 칸은 나무 테 안쪽에 들어가게 조금 좁혔다.
- 못 불러오면 예전 코드 그림 (갈색 줄 테두리 · 크림 둥근 판). '서둘러' 붉은 테는 그림 테두리 안쪽에 그린다.

## pixelfx 효과 (2026-12-08)

- 그림: `shared/images/pixelfx/<이름>.webp` — pixelfx (MIT, © Patch · Hugo Duprez, https://github.com/patch-gg/pixelfx, 라이선스 `shared/images/pixelfx/LICENSE.txt`) 의 효과를 `art/pixelfx/build.py` 로 구운 것. 원본 id 는 `shared/pixelfx-pack.js` 의 `src`.
- 재생: `shared/pixelfx.js` (`src/scenes/PlayScene.ts`). 화면 그리기에만 쓰고 규칙 · 서버 검증과는 무관. 그림을 못 읽으면 효과만 빠지고 원래 코드 효과는 그대로.
- 쓰는 곳: 요괴를 가둔 거품 터짐 `poof` (한 번에 6개까지), 십자가 처치 `smite`, 천둥십자가 번개 `bolt` (판 높이).
