# 시아마을 — 그림 · 소리

## 1. 어디에 무엇이 있나

| 곳 | 내용 |
|---|---|
| `public/art/*.png` | 게임이 읽는 그림 263장 (256색 PNG). 목록은 `src/scenes/art-files.ts` 의 `ART_FILES` |
| `art/sheets/*.png` | SpriteCook 원본 시트 61장 (저장소 용량 때문에 256색으로 줄인 것) |
| `art/build.py` | 시트 → `public/art/` · 로비 카드 `shared/images/card-village.png` |
| `spritecook-assets.json` | 시트마다의 SpriteCook asset id (처음 받은 그대로는 이 id 로 다시 받는다) |
| `art/fun/draw.py` | 마을 일 그림의 예전 코드 그림 (Python + PIL). 이름 없이 돌리면 아무것도 그리지 않는다 |
| `src/scenes/art.ts` | 그림을 못 불러올 때의 코드 그림 (`makeTextures`, `MON_MORE`) · 밤에 빛나는 것 `GLOWS` |
| `src/ui/icons.ts` | HUD · 창의 아이콘 (`FILES`, `menuIcon`, `fishIcon`, `titleIcon`, `specialsIcon`). 못 불러오면 SVG · 그림 글자 |
| `shared/images/side/<id>.png` | 주민 옆모습 동작 시트 (공용, 복사하지 않는다) |
| `shared/audio/bgm/village/main.mp3` | 배경음 |

## 2. 화풍과 크기

- 굵은 갈색 외곽선 · 밝은 색 · 스티커 느낌 (`DESIGN.md`). 평화로운 한국 전통 마을: 초가집 → 널지붕 → 기와집.
- 시점은 **정면을 보는 위에서 비스듬한 RPG 시점**이다. 마름모 아이소메트릭이 아니다 (격자가 정사각형).
- 한 칸 = 장면 좌표 96×96. 가장 당기면 1.8배라 그림은 칸의 2배로 만든다.

| 그림 | 크기 |
|---|---|
| 건물 · 장식 1×1 (`b-<종류>-<모습>`) | 192×272, 칸의 아래 변 = 건물 바닥 |
| 2×2 (마을 회관 · 정자 · 잔치 마당 · 사당 · 지신 문 · 호수 — `BIG`) | 384×544 |
| 아이콘 (`icon-*` `menu-*` `fish-*` `title-*` `tre-*`) | 96×96 |
| 수확 방울 `bubble-<자원>` | 128×148 (흰 말풍선은 `build.py` 가 그린다) |
| 손님 얼굴 `guest-*` | 192×192 |
| 찌 `bobber` `bobber-bite` | 128×128 |
| 낚시 창 바탕 `pond` | 640×394 |
| 로비 카드 | 640×400 |

- 모습 3단계: 건물 레벨 1~3 → 1, 4~7 → 2, 8~10 → 3 (`lookOf`). 장식 · 기념물은 모습 1 하나.
- 수박밭만 익은 모습이 따로 있다: `b-melon-<모습>-ripe` (`ripeKey`).

## 3. 시트 → 그림 (`art/build.py`)

`python art/build.py` (games/village 에서, PIL 필요). 통째로 다시 돌려도 지금 파일과 같은 그림이 나온다.

- `SHEET`: 시트 이름 → 칸 모양(`row3` 가로 3칸 · `g32` 3×2 · `g22` 2×2 · `one` 한 장)과 칸마다의 그림 이름. `None` 은 쓰지 않는 칸.
- `BOXES`: 칸이 고르지 않은 시트(`badges` · `fishing` · `guests` · `treasures`)는 자를 네모를 직접 적는다.
- `clean` 이 옆 칸에서 넘어온 조각과 티끌을 지운다. 떠 있는 조각이 그림의 뜻이면 `KEEP_BITS` 에 넣는다 (지금은 보글 분수 하나). 찌는 `clean` 없이 자른다.
- `sprite()` 가 종류마다 크기 규칙을 정한다. 줄일 때 알파를 미리 곱해 가장자리 번짐을 막는다.
- 무늬 타일은 따로 만든다: `yard()` · `meadow()` · `locked()` · `grass()`, 낚시 바탕 `pond()`, 카드 `card()`.

| 묶음 | 시트 | 만드는 그림 |
|---|---|---|
| 건물 (모습 3단계) | `hall2` `house2` `paddy` `lumber` `storage` `market` `quarry` `mill` `jar` `pavilion` `feast` `shrine` `jisin` `orchard` `kiln` `drying` `brewery` `potter` `hangwa` | `b-<종류>-1~3` |
| 수박밭 | `melon` | 윗줄 덜 익은 3 · 아랫줄 익은 3 |
| 화살 망루 · 마을 일 장식 | `funA` `funB` `funC` | `b-watchtower-1~3` · `b-snare-1` · `b-prize_*` 6 · `b-fest_*` 4 |
| 장식물 | `decoA` `decoB` `decoC` `decoD` `lake` `misc` | 장식 14종 · 소품 7종 · 낚시 · 도감 상 3종 · 호수 · 길 `b-road-1` · 짓는 터 `site-1` `site-2` |
| 주민 선물 | `giftA` `giftB` `giftC` | `b-gift_<주민>-1` 13종 |
| 기념물 | `monA` ~ `monK` | `b-mon_*-1` 59종. `monG` ~ `monK` 는 윗줄 쉬운 것 · 아랫줄 어려운 것 |
| 아이콘 | `icons` `iconsB` `iconsC` `menu` `badges` `fishdex` `treasures` | 자원 14 · 메뉴 7 · 칭호 5 · 물고기 6 · 보물 8 · `icon-specials` |
| 손님 | `guests` | `guest-*` 8 |
| 땅 | `yard` `meadow` `locked` `grass` `doldam` `yardbits` `nature` `vfx` | `tile-*` 4 · 돌담 `w-*` 3 · 풀 · 자물쇠 `g-*` 4 · 자연물 `n-*` 6 · 강화 효과 `fx-*` 4 |
| 낚시 | `fishing` | `pond` · `bobber` · `bobber-bite` |
| 로비 카드 | `card` | `shared/images/card-village.png` |

- 된장 아이콘은 `icon-special` 이다 (`iconsC` 의 된장 칸은 쓰지 않는다).
- `tile-grass` 는 지금 쓰지 않는다. 파일과 `grass()` 는 남겨 두었다.
- 시트에 남은 안 쓰는 칸은 `SHEET` 의 주석에 적혀 있다.

## 4. 새 그림을 더할 때

1. SpriteCook 으로 시트를 만든다. 모델 Nano Banana 2.1, 투명 배경, 16:9 · 1K · smart_crop 끔 (호수 같은 큰 한 장은 1:1). 3×2 시트가 기본이다.
2. 화풍 참고(`style_asset_ids`)로 같은 묶음의 기존 시트를 넣는다. asset id 는 `spritecook-assets.json` 에 있다.

   | 새 그림 | 참고 시트 |
   |---|---|
   | 건물 | `house2` · `paddy` · `mill` · `market` |
   | 장식 · 기념물 · 상 | `monA` · `monB` · `decoB` · `decoD` |
   | 아이콘 | `icons` · `menu` · `badges` |
   | 손님 얼굴 | `monB` · `decoD` · `menu` |

3. 시트를 256색으로 줄여 `art/sheets/<이름>.png` 로 두고, `SHEET` (또는 `BOXES`)에 줄을 더한 뒤 `python art/build.py`.
4. `spritecook-assets.json` 에 asset id 를 적는다.
5. 코드: 그림 이름이 `ART_FILES` 에 들어가는지 본다. 아이콘은 `icons.ts` 의 `FILES`, 수확 방울은 `BUBBLE_RES` · `build.py` 의 `BUBBLES`.

- 기념물은 쉬운 것(번영도 20)은 돌 받침 · 소박하게, 어려운 것(40)은 금빛 받침 · 반짝임.
- 그림에 한글 글자를 넣지 않는다 (모델이 틀리기 쉽고, 게임 이름의 '시아'는 화면에서 닉네임으로 바뀐다).

## 5. 못 불러올 때

- 장면은 `public/art/<이름>.png` 를 먼저 읽고, 못 읽은 이름만 코드 그림으로 채운다. 그림이 아직 없는 새 건물 종류는 `art.ts` 의 `NO_FILE` 에 넣는다 (지금은 빈 목록).
- 늦게 오는 건물 그림은 코드 그림(`fb:<이름>`)으로 먼저 보이고 도착하면 바뀐다 (`NOTES.md` 6장).
- 창 안의 작은 그림은 파일 주소 그대로(`loading="lazy"`)이고, 못 불러오면 코드 그림.
- 아이콘: 자원은 SVG, 메뉴 · 물고기 · 칭호는 그림 글자. 찌는 CSS 로 그린 찌, 낚시 바탕은 CSS 그라데이션.
- 풀포기 · 자물쇠 팻말은 없으면 찍지 않는다. 땅 무늬가 없으면 단색.
- 해피코인 · 경험치 · 시간 아이콘은 원래 SVG 다.

## 6. 주민

- 공용 옆모습 시트 `shared/images/side/<id>.png` 를 실행 중에 읽는다. 규격은 저장소 맨 위 `art/spritecook/side/notes.json`: 192px 칸, 오른쪽을 봄, 발끝 y = 186. 고양이도 같다.
- 걷기 = run1~4 를 145ms 마다, 쉬기 = idle, 일터에서는 attack ↔ idle, 기쁜 일 = jumpUp → jumpDown.
- 키는 장면에서 `WALK_H` 84. 뱀은 키우고 닭은 작게 둔다.
- 시트를 못 읽으면 전신 그림 `shared/images/zodiac/full/<id>.png` 한 장을 코드로 움직인다.

## 7. 낮 · 저녁 · 밤과 효과

- `src/scenes/sky.ts`: 한국 시간으로 낮(7~17시)은 그대로, 새벽 · 저녁은 노을빛, 밤(20~5시)은 남색을 곱한다. 사이는 부드럽게 바뀐다. 테스트 모드에서 `?hour=22`.
- 밤에는 `GLOWS` 의 건물에 등불 빛(코드로 그린 노란 동그라미)이 켜진다.
- 화면 효과는 모두 코드다 (`src/ui/fx.ts` · `style.css`): 거둔 자원 아이콘이 자원 줄로 날아가기, 자원 숫자 굴리기, 색종이, 습격 화면 흔들림. 움직임 줄이기 설정이면 하지 않는다.
- 공용 철 꾸미기(`shared/season.js` 의 `mountSeason`, 12월 눈)가 옅게 깔린다. 건물을 놓는 중에는 끈다.

## 8. 소리

공용 효과음(`shared/sound.js`)의 `click` `toggle` `chip` `coin` `win` `fold` 를 빌려 쓰고, 마을 전용 소리는 `src/ui/vsound.ts` 가 코드로 만든다. `shared/sounds/<이름>.ogg|.mp3` 를 넣으면 그 파일로 바뀐다.

| 상황 | 이름 |
|---|---|
| 수확 | `villHarvest` (방울 하나하나는 `chip`) |
| 건설 · 업그레이드 · 가공 시작 | `villBuild` |
| 건설 · 업그레이드 끝 | `villDone` |
| 레벨업 | `villLevel` |
| 부탁 · 마을 목표 완료 | `villRequest` |
| 주민 이사 환영 | `villWelcome` |
| 배경음 | `shared/audio/bgm/village/main.mp3` (공용 `playBgm`, 한 곡) |

소리 버튼은 오른쪽 아래 원형 버튼이다. 효과음 설정(`sia:sound`)과 배경음 설정(`sia:bgm`)을 따른다.

## 9. 아직 안 만든 그림

길이 이웃과 이어지는 모양, 마을 전용 일하기 동작(괭이질 · 물 주기), 하트 · 부탁 표시 · 말풍선, 레벨업 창 배경.
