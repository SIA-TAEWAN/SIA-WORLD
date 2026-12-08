# 시아보글 그림 (ASSETS)

모든 그림은 `src/assets.ts` 한 곳에서 텍스처 키로 부른다. 그림을 못 불러오면 코드로 그린 대체 그림 (`makeFallbacks` · `makeCodeTextures`).

| 무엇 | 파일 | 어떻게 부르나 | 화면 크기 |
| --- | --- | --- | --- |
| 캐릭터 13종 (십이지 + 고양이) | `shared/images/side/<id>.png` (공용, 시아산책 · 시아대전과 같이 씀) | 실행 중 `../../shared/images/side/` (복사하지 않음), `hero-<id>` 스프라이트시트 | 서 있는 키 ≈ 54px (0.32 배) |
| 지역 배경 12장 | `shared/images/regions/<bg>.webp` (공용, 1920×960) | 실행 중, 지역이 바뀔 때 `loadRegionBg` → `bg-<지역>` | 화면 가득 (cover), 판 안은 판 바탕을 0.62 진하기로 덮음 |
| 간식 8 · 아이템 6 | `public/art/*.png` (이 게임 전용, 96×96) | Boot 에서 `ITEM_ART` 키로 | 판 위 30px, 정보판 28px |
| 요괴 · 저승사자 · 대장 | 시아열두길 `games/twelve/public/art/e-*` · `b-*` | 빌드할 때 `import.meta.glob` | 46px / 대장은 몸 크기 × 1.3 |
| 로비 카드 | `shared/images/card-bubble.png` (640×400) | 로비 | — |
| 발판 · 거품 · 적 탄 · 하트 · 조각 | 코드 그림 | `makeCodeTextures` · `drawBoard` | — |

## 캐릭터 시트 (shared/images/side)

- 960×384, 칸 192, 가로 5 × 세로 2, 오른쪽을 봄 (왼쪽은 `setFlipX`). 그린 기록: `art/spritecook/side/notes.json`.
- 칸: 0 서기 · 1~4 달리기 / 5 뛰어오르기 · 6 떨어지기 · 7 맞음 · 8 공격(빈손, 거품은 코드로) · 9 매달리기(안 씀).
- 땅 칸은 발끝 y=186. 기준점 `HERO_ORIGIN_Y` = 178/192 → 발이 발판 윗면에 살짝 묻힌다. 서 있는 키 168 (닭 152, 뱀 151).
- 쓰는 곳: 서기 · 달리기 `RUN_CYCLE` = 1 · 4 · 2 · 3 · 4 · 2 (5틱마다; run4 웅크리기를 발 디딘 뒤에 넣어 통통 튐), 공중 = 올라가면 5 · 내려오면 6, 거품 쏠 때 8, 죽음 · 물에 떠내려갈 때 7 (흔들림만, 돌리지 않음), 라운드 시작 거품 타기 6. 정보판 얼굴 = 서기 칸 0.44 배. 타이틀 친구들 0.4 배.
- 메뉴(캐릭터 고르기 · 결과 · 둘이 하기 방)는 그대로 `shared/images/zodiac/face|full`.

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

## pixelfx 효과 (2026-12-08)

- 그림: `shared/images/pixelfx/<이름>.webp` — pixelfx (MIT, © Patch · Hugo Duprez, https://github.com/patch-gg/pixelfx, 라이선스 `shared/images/pixelfx/LICENSE.txt`) 의 효과를 `art/pixelfx/build.py` 로 구운 것. 원본 id 는 `shared/pixelfx-pack.js` 의 `src`.
- 재생: `shared/pixelfx.js` (`src/scenes/PlayScene.ts`). 화면 그리기에만 쓰고 규칙 · 서버 검증과는 무관. 그림을 못 읽으면 효과만 빠지고 원래 코드 효과는 그대로.
- 쓰는 곳: 요괴를 가둔 거품 터짐 `poof` (한 번에 6개까지), 십자가 처치 `smite`, 천둥십자가 번개 `bolt` (판 높이).
