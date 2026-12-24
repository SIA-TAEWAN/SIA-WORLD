# 시아열두길 — 그림·소리

그림은 화면에만 쓰여요. 판정(`sim.ts`)과 서버 검증은 그림과 무관해요.

## 어디에 있나

| 자리 | 내용 |
| --- | --- |
| `public/art/` | 게임 전용 그림 308개 (PNG, 큰 장면만 WebP) |
| `src/scenes/art.ts` | 쓰는 그림 목록 `ART_FILES`, 칸 규격, 맵마다 받을 그림 `artFor()` |
| `src/assets.ts` | 주소 만들기 `artUrl` (`?v=<판본>` 붙임), 공용 그림 주소 |
| `art/build.py` | SpriteCook 원본 → `public/art` (자르기 · 줄이기 · 시트 묶기) |
| `art/ids.tsv` | `이름<탭>asset_id` 126줄. 원본을 다시 받는 기준 |
| `spritecook-assets.json` | `build.py` 가 적는 목록 (asset id · sha12 · 설명) |
| `shared/images/side/<id>.png` | 공용 옆모습 동작 시트 13종 |
| `shared/images/zodiac/face·full/<id>.webp` | 대원 얼굴 · 전신 (메뉴, 예비) |
| `shared/images/pixelfx/` | 공용 픽셀 효과 |
| `shared/images/card-twelve.png` · `.webp` | 로비 카드 (640×400) |
| `shared/audio/bgm/twelve/` | 배경음 `main.mp3` · `boss.mp3` |

WebP 로 두는 것은 `assets.ts` 의 `ART_WEBP` 에 맞는 이름뿐이에요: `story-*` · `ending-*` · `finale-*` · `main` · `shop` · `forge` · `cat-scene` · `tower-scene` · `camp`.

## 그림 목록

### 대원

| 파일 | 규격 | 쓰임 |
| --- | --- | --- |
| `hero-<id>.png` 13종 | 960×576, 칸 192, 가로 5 (서기 · 걷기 A · 걷기 B · 공격 · 구르기) × 세로 3 (앞 · 옆 · 뒤) | 기본 시트. 왼쪽은 뒤집어요 |
| `walk-<id>.png` 13종 | 1536×384, 칸 192, 가로 8 × 세로 2 (앞 · 뒤) | 앞 · 뒤로 걸을 때 초당 12칸 |
| `shared/images/side/<id>.png` | 960×384, 칸 192, 5×2 | 옆을 볼 때: `idle` · `run1~4` · `attack` · `hurt` |

- 옆모습 시트는 키가 작아서 `sideScale` 로 키우고 발끝을 맞춰요 (`art.ts` 의 `SIDE_FRAMES` · `SIDE_FEET`).
- 구르기는 `hero-<id>` 의 공 모양 칸을 돌려요 (`HERO_ROLL_ORIGIN`).
- 용은 뒷모습 걷기 칸이 없어 뒷줄은 서기 칸을 써요. 뒷모습 공격 칸만 따로 그려 넣었어요.
- 든 무기는 그림 시트가 아니라 코드예요: 공격한 뒤 0.3초 동안 무기 등급 아이콘을 손에 얹어 움직여요 (`GameScene.drawWeapon`).
- **`public/art` 의 PNG 는 다른 게임이 빌드할 때 가져다 써요** (트래픽 · 대전 · 벌집 · 산책 · 보글 · 피구 · 던전). 파일 이름과 칸 규격을 바꾸지 않아요.

### 요괴 · 보스

| 파일 | 규격 | 내용 |
| --- | --- | --- |
| `e-<kind>.png` 9종 | 128×128 | 시아디펜스 그림 복사 (imp · wisp · water · fox · club · bamboo · guard · spirit · skeleton) |
| `e-<kind>.png` 11종 | 192×192 | 지형 전용 요괴 (mud · lynx · shade · catfish · toad · bomber · sleeper · acorn · yaksha · ferryman · firecart) |
| `e-<kind>-elite.png` 9종 | 192×192 | 정예 전용 모습. 없는 종류는 같은 그림을 1.35배로 + 노란 테 |
| `b-<보스>.png` 12종 | 640×640 | 지형 보스 (시아디펜스 그림 복사) |
| `b-final.png` | 512×512 | 최종보스 어둑시니. 단계마다 키워 써요 (230 → 262 → 296) |
| `b-<보스>-atk.png` 13종 | 896×448, 가로 2칸 (예고 · 내려치기) | 예고 동안과 끝난 뒤 0.3초 |
| `bfx-<이름>.png` 16종 | 192×192 | 보스 공격 효과. 예고가 터지는 순간 0.36초 (`art.ts` 의 `BOSS_FX`) |

어려움 모드 보스는 같은 그림에 분홍빛을 입혀요 (`HARD_BOSS_TINT`).

### 맵

| 파일 | 규격 | 내용 |
| --- | --- | --- |
| `floor-r01~r12.png` | 320×320, 이어 붙는 무늬 | 지형 바닥 (시아핑거 그림 복사) |
| `wt-r01~r12.png` | 480×480, 4×4, 칸 120 | 벽 오토타일셋 (dual-grid 15조각, `DUAL_FRAME`) |
| `st-water·mud·poison·fire.png` | 480×480, 4×4 | 느린 바닥 오토타일셋 |
| `deco-r01~r12.png` | 512×512, 4×4, 칸 128 | 앞 8칸 바닥 장식 · 뒤 8칸 큰 장식 |
| `wall-r01~r12.png` · `slow-*.png` | 240×240, 이어 붙는 무늬 | 오토타일셋을 못 읽을 때의 예비 |
| `exit.png` · `exit-tower.png` | 360×180, 가로 2칸 (잠김 · 열림) | 봉인 문 · 탑의 위층 계단 |
| `chest.png` | 128×128 | 숨은 상자 |
| `floor-tower` · `wt-tower` · `deco-tower` | 위와 같은 규격 | 끝없는 탑 전용 |
| `tile-*.png` 4종 | 512×512 | 예비 바닥 (지금은 받지 않아요) |

- 맵은 16줄짜리 조각 캔버스에 한 번만 그려요 (`GameScene.makeChunk`): 바닥 무늬 → 바닥 장식 → 느린 바닥 → 벽 → 큰 장식.
- 장식 자리는 맵과 칸 번호로 정해져 늘 같아요. 충돌은 없어요.
- 탑의 요괴 · 보스 · 느린 바닥은 그 층 지형의 것을 써요.

### 효과 · 아이콘 · 화면

| 파일 | 내용 |
| --- | --- |
| `fx-*.png` 14종 (192×192) | slash · thrust · spin · rain · wind · poison · bolt · pool · flame · gust · arrowfall · claw · shock · pop |
| `p-*.png` 7종 | 날아가는 것 (오른쪽을 봐요): arrow · spear · orb · fire · pollen · burr · foxorb |
| `ic-*.png` (96×96) | 무기 4 · 무기 등급 48 (`ic-w-<종류>-<0~11>`) · 갑옷 등급 12 (`ic-a-<0~11>`) · 장신구 5 · 스킬 8 · 고유 스킬 13 (`ic-u-<id>`) · 구르기 · 물약 2 · 강화석 · 열쇠 · 엽전 · 별 · 쉼터 4 (shop · forge · bag · camp) |
| `story-1~4` · `ending-1~4` · `finale-1~4` · `main` (720×400) | 시작 장면 · 보통 엔딩 · 진짜 엔딩 · 메인 화면 |
| `cat-scene` · `shop` · `forge` · `tower-scene` (720×320), `camp` (720×240) | 고양이 등장 · 상점 · 대장간 · 탑 입구 · 쉼터 |
| `ui-panel` (420×203, 9조각 테두리 34px) · `ui-btn` (240×81) · `ui-btn-gold` · `ui-sign` (240×145) | 쉼터 · 대원 · 가방 · 상점 · 대장간의 나무 틀과 단추 |

- 아이콘은 `src/ui/icons.ts` 가 자료의 글자 그림(이모지)을 그림으로 바꿔 보여 줘요.
- 나무 틀은 `src/ui/skin.ts` 가 넉 장을 모두 받았을 때만 `html.ui-art` 를 켜요. `.screen.skin` 이 붙은 화면과 거기서 뜬 창에 입혀요.
- 공용 픽셀 효과 (`shared/pixelfx.js`, 그림 `shared/images/pixelfx/<이름>.webp`): 처치 `poof`, 보스 처치 · 폭발 `boom`, 치명타 `crit`. pixelfx (MIT, © Patch · Hugo Duprez) 를 `art/pixelfx/build.py` 로 구운 것이에요. 라이선스는 `shared/images/pixelfx/LICENSE.txt`.
- 코드로만 그리는 것: 공격 예고 범위, 체력 바, 피해 숫자(BitmapText), 맞은 자리 불꽃, 색종이, 달그림자 · 새벽빛 · 졸음(Z).

## 못 읽을 때 (예비)

| 못 읽은 것 | 대신 |
| --- | --- |
| `walk-<id>` | `hero-<id>` 의 걷기 A · B 두 칸 |
| 옆모습 공용 시트 | `hero-<id>` 의 옆 줄 |
| `hero-<id>` | 공용 전신 그림 한 장 |
| 벽 · 느린 바닥 오토타일셋 | `wall-r*` · `slow-*` 무늬 + 코드 테두리 → 그것도 없으면 바닥색과 코드 그림 |
| 탑 전용 그림 | 그 층 지형의 바닥 · 벽 · 장식 · 봉인 문 |
| 정예 · 보스 공격 동작 · 보스 효과 | 기본 그림 크게 · 동작 없음 · 충격 고리만 |
| 아이콘 | 글자 그림 |
| `ui-*` 넉 장 중 하나라도 | 공용 카드 · 버튼 |
| `b-final` | 코드 그림 |

## 다시 만들기

1. `art/ids.tsv` 의 asset id 로 SpriteCook 에서 원본을 받아 `art/raw/<이름>.png` 로 둬요. `art/raw` 는 저장소에 없어요 (`.gitignore`).
2. `games/twelve` 에서 `python art/build.py`. 원본이 없는 그림은 건너뛰고 기존 파일을 그대로 둬요.
3. 새 이름이면 `art.ts` 의 `OptionalArt` 와 `ART_FILES` 에 적어요. 적지 않은 그림은 게임이 받지 않아요.
4. `npm test` — `tests/art.test.ts` 가 `ART_FILES` 의 이름마다 파일과 asset id 가 있는지 봐요.
5. 로비 카드를 다시 만들면 저장소 맨 위에서 `python scripts/make-webp.py shared/images/card-twelve.png`.

만든 방법 (같은 화풍으로 더 그릴 때):

| 그림 | 방법 |
| --- | --- |
| 대원 시트 | `shared/images/zodiac` 의 십이지 그림을 reference 로. 서기 시트(4명 × 앞 · 옆 · 뒤) + 대원마다 동작 시트 12칸 |
| `walk-<id>` | 서기 칸을 키워 `animate_game_art` (detailed · 8칸). `build.py` 의 `walk_ground` 가 발끝 줄을 맞춰요 |
| 벽 · 느린 바닥 | `generate_tileset` (detailed · topdown · 15-piece · 128px). 손본 목록은 `build.py` 의 `TS_FIX` (3 · 7 · 10지형) |
| 장식 · 아이콘 · 효과 | 한 장에 4×4 칸 시트 (2K). `build.py` 가 칸으로 나눠요 |
| 장면 | 한 장씩 (1K), 비율에 맞게 잘라요 |
| 쉼터 UI | 한 장(`ui-kit`, mode ui)을 덩어리로 나눠요 |
| `floor-r*` | `games/finger/public/art` 에서 복사 (같은 열두 지형) |

`build.py` 의 기본 모델은 `gemini-nano-banana-2.1` 이에요. `b-final` 만 `gpt-image-2` 로 그렸어요.

## 소리 · 진동

- 효과음은 공용 `shared/sound.js`. 열두길 전용 6개: `twelveSlash` · `twelveBow` · `twelveMagic` · `twelveHurt` · `twelveRare` · `twelveLevel`. 나머지는 기존 소리 이름을 써요.
- `tests/sound.test.ts` 가 게임이 쓰는 이름이 모두 목록에 있는지 봐요.
- 배경음: 쉼터 · 지도 · 판 = `main`, 보스가 깨어난 뒤 · 최종보스맵 = `boss`. 결과 화면은 `win` / `lose` 장면을 부르는데 그 파일은 폴더에 없어요.
- 진동: 피격 30ms, 레어 드랍 40-40-80ms. 설정에서 끌 수 있어요. 아이폰 사파리는 진동이 없어요.

## 아쉬운 점 (그대로 둔 것)

- 한 보스의 둥근 공격은 모두 같은 효과 그림이에요 (범위 모양으로 골라요).
- 물 · 불바닥 타일셋은 넓은 면에서 칸 자국이 옅게 보여요.
- 7지형 벽은 앞면이 거의 안 보이고, 3지형 대각 조각은 그늘 방향이 반대예요.
- 탑 전용 요괴와 탑의 느린 바닥 그림은 없어요.
- 메인 · 지도 · 탑 · 결과 · 설정 화면은 공용 UI 그대로예요.
