# 시아보글 그림 · 소리 (ASSETS)

모든 그림은 `src/assets.ts` 한 곳에서 텍스처 키로 부른다. 그림을 못 불러오면 그것만 코드로 그린 대체 그림을 쓴다 (`makeFallbacks` · `makeCodeTextures`).

## 한눈에

| 무엇 | 파일 | 부르는 곳 | 화면 크기 |
| --- | --- | --- | --- |
| 캐릭터 13종 (십이지 + 고양이) | `shared/images/side/<id>.png` (공용) | 실행 중 `../../shared/`, `hero-<id>` 시트 | 서 있는 키 약 54px (0.32배) |
| 보글 전용 동작 13종 | `public/art/hero/<id>.webp` | Boot, `act-<id>` 시트 | 공용 시트와 같은 배율 |
| 지역 배경 12장 | `shared/images/regions/<bg>.webp` (공용, 1920×960) | 실행 중 `loadRegionBg` → `bg-<지역>` | 화면 가득 (cover) |
| 간식 8 · 아이템 6 | `public/art/*.png` (96×96) | Boot, `ITEM_ART` | 판 위 30px, 정보판 28px |
| 발판 · 거품 · 적 탄 · 하트 · 십자가 · 다이아몬드 · 불꽃 | `public/art/*.webp` | Boot, `PLAY_ART` | 발판 20px · 거품 46px |
| 판 테두리 · 정보판 | `public/art/frame.webp` · `panel.webp` | `PLAY_ART` 의 `ui-frame` · `ui-panel` | 테두리 660×540 · 정보판 폭 144 |
| 요괴 8 · 저승사자 · 대장 12 | 시아열두길 `games/twelve/public/art/e-*` · `b-*` | 빌드할 때 `import.meta.glob` (복사하지 않음) | 46px / 대장은 몸 크기 × 1.3 |
| 효과 (터짐 · 처치 · 번개) | `shared/images/pixelfx/<이름>.webp` (공용) | `shared/pixelfx.js` | — |
| 로비 카드 | `shared/images/card-bubble.png` (640×400) | 로비 | — |
| 흰 조각 (dot · star · ring · flare) · 글자 거품의 글자 · 레이저 · 물줄기 · 번개 | 코드 그림 | `makeCodeTextures` · `PlayScene` | — |

메뉴(캐릭터 고르기 · 결과 · 둘이 하기 방)의 캐릭터는 `shared/images/zodiac/face|full`.

## 다시 만드는 방법

원본(raw PNG)은 git 에 없다. SpriteCook asset id 는 `spritecook-assets.json` 에 있고, 내려받은 원본을 아래 스크립트로 굽는다.

| 그림 | 굽기 | 모델 |
| --- | --- | --- |
| 판 그림 16장 (`public/art/*.webp`) | `python art/spritecook/bubble/build.py <raw 폴더>` | gemini-nano-banana-2.1. 화풍 참고 = 간식 · 아이템 시트, 발판은 1지역 발판 |
| 판 테두리 · 정보판 | `python art/spritecook/bubble/build_ui.py <raw 폴더>` (화면의 2배로 굽는다) | 같음 |
| 보글 전용 동작 | `python art/spritecook/bubble/build_hero.py <raw 폴더> [id …] [--view 모아보기.png]` | 같음 (2K 16:9). 참고 = 캐릭터의 공용 옆모습 시트 asset |
| 전용 동작 중 만세 · 어질어질 다시 그린 칸 | `python art/spritecook/bubble/fix_hero.py [id …] [--view …]`, 원본 없이 크기만 다시 맞추기 `--refit` | gpt-image-2.5-flare 1K 1:1 |
| 간식 · 아이템 | 원본 `art/spritecook/pack/bubble/` (기록 `art/spritecook/pack/notes.json`) | — |
| 공용 캐릭터 시트 · 지역 배경 | 기록 `art/spritecook/side/notes.json` · `art/spritecook/regions/notes.json` | — |
| pixelfx 효과 | `art/pixelfx/build.py`, 원본 id 는 `shared/pixelfx-pack.js` 의 `src` | — |

## 캐릭터 시트 (shared/images/side)

- 960×384, 칸 192, 가로 5 × 세로 2, 오른쪽을 봄 (왼쪽은 `setFlipX`).
- 칸: 0 서기 · 1~4 달리기 / 5 뛰어오르기 · 6 떨어지기 · 7 맞음 · 8 공격 · 9 매달리기(안 씀).
- 발끝 y=186. 기준점 `HERO_ORIGIN_Y` = 178/192 라서 발이 발판 윗면에 살짝 묻힌다.
- 달리기 `RUN_CYCLE` = 1 · 4 · 2 · 3 · 4 · 2 (5틱마다). 공중 = 올라가면 5, 내려오면 6.
- 정보판 얼굴 = 서기 칸 0.4배. 타이틀 친구들도 0.4배.
- 다른 게임(시아산책 · 시아대전)도 쓰는 시트라 여기서 고치지 않는다.

## 보글 전용 동작 (public/art/hero)

- `<id>.webp` 768×192 = 칸 192 × 4, 오른쪽을 봄: 0 거품 불기(blow) · 1 만세(cheer) · 2 어질어질(dizzy) · 3 웅크려 앉기(sit). `assets.ts` 의 `ACT` · `actKey` · `heroAct`.
- 공용 시트와 칸 크기 · 발끝 · 배율이 같아 `PlayScene.renderPlayers` 가 텍스처만 바꿔 그린다. 충돌 크기와 무관하다.
- 쓰는 곳: 거품 쏠 때(10틱) = 불기, 쓰러짐 · 물에 떠내려감 = 어질어질, 라운드 시작 거품 타기 = 앉기, 라운드 클리어 동안 가만히 서 있으면 = 만세하며 폴짝.
- 한 캐릭터의 파일을 못 읽으면 그 캐릭터만 공용 시트 칸(공격 · 맞음 · 떨어지기)으로.
- 굽기 규칙 (`build_hero.py`): 모델이 두 줄로 그려 오기도 해서 쓸 자세는 `PICK` (줄, 칸). '불기' 칸의 키 = 공용 '서기' 칸의 키 × 0.97. 한 칸만 작게 나온 것은 `FRAME_SCALE`, 눈에 파란 빛이 들어간 것은 `BLUE_EYE`.
- 네 칸 모두 옆얼굴(눈 하나)이어야 한다. gemini-nano-banana-2.1 은 만세 · 어질어질에서 얼굴을 앞으로 돌리는 일이 있어, 그런 칸은 gpt-image-2.5-flare 로 다시 그려 `fix_hero.py` 의 `FIX` 로 그 칸만 바꿨다.
- 만세 칸은 `CHEER_FIT` 로 줄여 서기 칸과 키 · 발끝을 맞춘다. `build_hero.py` 를 다시 돌린 캐릭터는 `fix_hero.py` 도 다시 돌린다.

## 지역 배경 (shared/images/regions)

| 지역 | 파일 | | 지역 | 파일 |
| --- | --- | --- | --- | --- |
| 1 곳간 | b01 | | 7 초원 | r07 |
| 2 외양간 | b02 | | 8 구름 목장 | r08 |
| 3 대나무숲 | r03 | | 9 산속 사원 | r09 |
| 4 달나라 | r04 | | 10 장터 지붕 | r10 |
| 5 용궁 | b05 | | 11 밤 골목 | r11 |
| 6 동굴 | b06 | | 12 요괴 궁궐 | b12 |

- 960×540 화면에 꽉 차게 그린다 (1080×540, 좌우 60px 잘림).
- 판 안은 판 바탕색을 `BOARD_DIM` 0.62 진하기로 덮어 밝은 배경에서도 거품 · 요괴가 읽힌다. 배경이 없으면 불투명 판 + 별.
- GPU 메모리(한 장 약 7MB) 때문에 1지역 · 지금 지역 · 다음 지역만 남기고 지운다. 대장전에 다음 지역을 미리 부른다.
- 타이틀 배경 = 1지역 (Boot 에서 미리 부름).

## 간식 · 아이템 (public/art/*.png)

| 키 | 파일 | | 키 | 파일 |
| --- | --- | --- | --- | --- |
| food-0 (0점~) | food-apple | | item-shoes | item-shoes |
| food-1 (1000) | food-persimmon | | item-candyRange | item-candy-pink (원본 red 의 색만 바꿈) |
| food-2 (2000) | food-chamoe | | item-candySpeed | item-candy-blue |
| food-3 (3000) | food-peach | | item-candyRate | item-candy-yellow |
| food-4 (5000) | food-watermelon | | item-umbrella | item-umbrella |
| food-5 (7000) | food-grape | | item-clock | item-clock |
| food-6 (10000) | food-pouch | | | |
| food-7 (대장 보물) | food-treasure | | | |

원본 폴더의 여분(떡 · 약과 · 번개 · 하트)과 2x 는 쓰지 않는다.

## 판 그림 (public/art/*.webp)

| 키 (`PLAY_ART`) | 파일 | 크기 | 쓰는 곳 |
| --- | --- | --- | --- |
| tiles | tiles.webp | 256×768 (칸 64) | `drawBoard`. 세로 = 지역 1~12, 가로 = 윗면 A · 윗면 B · 속 A · 속 B |
| art-bub | bub-empty.webp | 128 | 빈 거품 바탕. `makeCodeTextures` 가 색을 입혀 `bub-<id>` · `bub-trap` · `bub-warn` · `bub-letter-n` 을 만든다 (글자는 코드) |
| bub-water · bub-thunder · bub-fire | 같은 이름 | 128 | 특수 거품 |
| shot-rock · shot-bottle · shot-orb | 같은 이름 | 64 | 적 탄 |
| shot-fire | shot-fire.webp | 192×64 | 불뿜기. 왼쪽이 요괴 입 쪽, 왼쪽으로 쏘면 뒤집는다 |
| fireball | fireball.webp | 144×80 | 불십자가 불꽃 (오른쪽이 머리) |
| heart | heart.webp | 72×66 | 정보판 목숨 (`HEART_W` × `HEART_H` 24×22) |
| item-fireCross · item-waterCross · item-thunderCross | item-cross-fire · -water · -thunder | 96 | 십자가 |
| item-diamond | item-diamond.webp | 96 | 십자가 처치 간식 |

- 발판: 위가 빈 칸은 윗면 블록, 위에 발판이 있으면 속 블록. A · B 는 칸 자리로 섞는다.
- 지역 발판: 1 나무 상자 · 2 짚단 · 3 대나무 묶음 · 4 달 바위 · 5 바다 돌 · 6 동굴 바위 · 7 풀 덮인 흙 · 8 구름 · 9 붉은 사원 나무 · 10 기와 · 11 밤 벽돌 · 12 궁궐 금장식.
- 못 불러오면 `drawBoard` 가 `REGIONS[].tile/top/edge` 색 블록으로 그린다.
- 글자 거품 · 정보판 글자 칸 색은 `LETTER_COLORS` 한 곳.

## 판 테두리 · 정보판

- `frame.webp` 1320×1080 = 나무 액자 + 네 모서리 방울 뭉치. 판(640×520) 밖 10px + 안쪽 10px 을 덮는다 (`FRAME_EDGE`).
- 테두리는 depth 8 이라 아래 구멍으로 떨어지는 캐릭터 · 거품이 액자 뒤로 지나간다.
- 화면 위아래 여백이 10px 뿐이라 판 밖으로 더 두껍게 할 수 없다.
- `panel.webp` 146×146 = 정보판 9조각 원본 (`PANEL_SLICE` 53). `PlayScene.panel` 이 `nineslice` 로 늘려 절반 크기로 그린다.
- 정보판 왼쪽 x: `HUD_L` 4 · `HUD_R` 812.
- 못 불러오면 코드 그림 (갈색 줄 테두리 · 크림 둥근 판). '서둘러' 붉은 테는 그림 테두리 안쪽에 그린다.

## 효과

- 조각 효과는 `scenes/fx.ts` 의 `Particles` (한꺼번에 220개까지, 코드로 그린 흰 조각에 색을 입힘).
- pixelfx (MIT, © Patch · Hugo Duprez, https://github.com/patch-gg/pixelfx, 라이선스 `shared/images/pixelfx/LICENSE.txt`): 요괴를 가둔 거품 터짐 `poof`, 십자가 처치 `smite`, 천둥십자가 번개 `bolt`. 못 읽으면 이 효과만 빠진다.
- 2026-12-24 에 넣은 손맛 효과 (아이템 먹기 고리, 쓰러진 자리 터짐, 대장 맞음 · 격파 연쇄 터짐, 결과 점수 올라가기, 창 튀어나오기)는 새 그림 없이 위 조각으로 그린다. '움직임 줄이기'를 켠 기기에서는 뺀다.
- 효과는 모두 화면 그리기만이고 규칙 · 서버 검증과 무관하다.

## 소리

- 배경음: `shared/audio/bgm/bubble/main.mp3` (라운드) · `boss.mp3` (대장전 · 서둘러). Pixabay Music. 검색어는 `shared/audio/bgm/README.md` 표.
- 효과음: `shared/sound.js` 의 `bubble*` (Shoot · Trap · Pop · Eat · Item · Letter · Extend · Die · Escape · Hurry · Clear · Water · Thunder · Fire · BossHit · Cross · Flood · Strike). 대장 격파는 `survBossDown`.
