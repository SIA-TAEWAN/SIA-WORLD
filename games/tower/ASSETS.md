# 시아의탑 — 그림 · 소리

## 한눈에

| 무엇 | 어디 | 규격 | 만드는 것 |
|---|---|---|---|
| 캐릭터 레이어 18장 | `public/art/char/` | 512×320 (64×80 칸, 가로 8 × 세로 4) | `art/build.py` |
| 칼 레이어 4장 | `public/art/char/sword*_{m,f}.png` | 768×320 (96×80 칸) | `art/sword.py` (코드 도트) |
| 타일 시트 10장 | `public/art/tiles.png` · `tiles-<theme>.png` | 736×16 (16×16 × 46칸) | `art/build.py` |
| 적 65장 | `public/art/enemy/<id>.png` | size×size × 4칸 (16 · 24 · 32, 어둑시니 48) | `art/build.py` |
| 구슬 아이콘 16개 | `public/art/orb/<id>.png` | 16×16 | `art/build.py` |
| 투사체 6종 | `public/art/proj/<이름>.png` | 아래 | `art/build.py` |
| 엔딩 배경 | `public/art/ending-bg.png` | 360×270 | `art/build.py` |
| 로비 카드 | `shared/images/card-tower.png` | 640×400 | `art/build.py` |
| 불러올 파일 목록 | `public/art/manifest.json` | | `art/draw.py` |
| 효과 그림 | `shared/images/pixelfx/*.webp` (공용) | | 저장소 맨 위 `art/pixelfx/build.py` |
| 배경음 | `shared/audio/bgm/tower/main.mp3` · `boss.mp3` (지금은 main 과 같은 파일) | | |

게임에 들어가는 그림은 SpriteCook 그림이다(얼굴 · 턱 · 칼만 코드에 적은 손도트). 받은 원본 시트는 `art/spritecook/*.png`, asset id 와 설명은 `spritecook-assets.json`.

## 다시 만들기

```bash
python games/tower/art/build.py            # art/spritecook/*.png → public/art/** + 로비 카드 (Pillow · numpy)
python games/tower/art/build.py <폴더>      # 확인용 확대 그림(contact-*.png)도 만든다
python games/tower/art/sword.py            # 칼 레이어 4장. build.py 를 돌린 뒤에는 꼭 다시 돌린다
python games/tower/art/draw.py             # manifest.json 을 다시 쓴다 (그림 파일은 건드리지 않는다)
python games/tower/art/chest_open.py       # 열 장의 chestOpen 칸만 다시 그린다
python games/tower/art/guide.py <폴더>      # SpriteCook 에 올릴 자리 틀 (enemy-guide-<n> · tiles-guide · small-guide)
python games/tower/art/guide.py --char <원본> <나올 파일>   # 받은 캐릭터 원본 → 512 너비 · 배경 투명 시트
```

- `build.py` 는 자홍(#ff00ff) 배경 지우기 → 칸 나누기 → 칸 크기에 맞추기 → 색을 `shared/theme.css` 값에 맞추기 → 1px 테두리를 한다. 무작위가 없어 몇 번 돌려도 같은 파일이 나온다.
- 시트를 더하려면 `art/spritecook/` 에 두고 `build.py` 의 `ENEMY_SHEETS` · `NEW_SHEETS` · `TILE_THEMES` 에 줄을 더한다.
- `draw.py` 는 예전 손그림 코드다. 지금은 `manifest.json` 쓰기와, `build.py` 가 빌려 쓰는 몇몇 타일 칸에만 남아 있다.

## 대체 그림

- `src/art/load.ts` 는 `manifest.json` 의 `files` 에 적힌 파일만 불러온다(없는 파일로 콘솔 오류가 나지 않게).
- 파일을 못 읽거나 크기가 다르면 `src/art/sheets.ts` 의 코드 그림(같은 이름 · 같은 규격)으로 돌아간다. 칼 파일이 없으면 칼만 빈다.
- 화면은 `pixelArt: true` + 정수 배율이라 그림은 1배로 그린다.
- 휴대폰이 백그라운드에서 캐시 캔버스를 비우면 `src/art/fresh.ts` 가 다시 만든다.

## 캐릭터 레이어

- 가로(칸): `0` 대기 · `1~4` 걷기 · `5~7` 공격. 세로(줄): `0` 아래 · `1` 왼쪽 · `2` 오른쪽 · `3` 위. 왼쪽 줄은 오른쪽 줄을 뒤집은 것.
- 발끝 테두리 y=78, 가로 가운데 x=32. 게임은 칸 아래 가운데를 발 위치에 놓는다.
- 화면에는 0.5배로 그린다(`sheets.ts` 의 `FRAME_W` · `FRAME_H` · `CHAR_SCALE`). 카메라 배율이 짝수면 또렷하게, 홀수면 부드럽게(`GameScene.heroFilter`).
- 그리는 순서(`sheets.ts` `layerNames`): `swordBack` → 몸 → 얼굴 → 옷 → 머리 → `sword`. 모든 레이어가 같은 칸에 같은 자세여야 한다.
- `load.ts` 가 불러온 뒤 2등신으로 바꾼다(`CHIBI`: 머리를 키우고 몸을 줄임). 얼굴 레이어의 아래 끝을 턱으로 써서 머리와 몸을 나눈다.
- `thinHeadTop`(`load.ts`)은 머리카락 레이어의 윗선이 2px 로 두꺼워진 것을 1px 로 되돌린다.

| 파일 | 내용 |
|---|---|
| `body_m` · `body_f` | 민머리 몸 + 신발. 남녀는 신발 색만 다르다 |
| `face_0~3` | 동글 · 방긋 · 초롱 · 다부진. 위를 보는 줄은 비운다. `build.py` 의 `FACE_ART` 손도트 |
| `outfit_0~3` | 파랑 도포 · 분홍 저고리 · 노랑 조끼 · 초록 무복. 손은 옷 레이어에 있다 |
| `hair_m0~m3` | 짧은 머리 · 삐죽 머리 · 상투 · 바가지 머리 |
| `hair_f0~f3` | 긴 생머리 · 양갈래 · 올림 머리 · 단발 |

원본: `art/spritecook/char2-base.png` · `char2-outfit1~3.png` · `char2-hair.png`. 공격 칸 둘(정면 셋째 칸, 옆모습 첫 칸)만 `char2-*-atk.png` 에서 가져온다(`ATK_CELLS`). `char2-faces.png` 는 쓰지 않는다.

얼굴 · 턱을 고칠 때:
- 앞모습은 왼쪽 절반만 적고 뒤집어 붙인다. 옆모습은 오른쪽을 보는 그림 하나.
- 눈은 앞 26줄 · 옆 25줄부터. 그 위는 앞머리에 가린다.
- 맨 아랫점은 앞 33줄 · 옆 32줄 고정(`FACE_CHIN`). 그 아래로 찍으면 턱이 내려가 목이 어긋난다(`face_hand` 가 막는다).
- 턱은 `JAW_ART` 로 둥글게 닫는다. 코드 대체 그림 `sheets.ts` `facePaint` 도 같은 생김새로 맞춘다.

### 칼 레이어

`char/swordBack_{m,f}.png`(몸 뒤) · `char/sword_{m,f}.png`(맨 위). 허리에 차는 환도. 남녀 시트는 같은 그림이다.

- 칸이 사람 레이어보다 양옆 16px 넓다. `load.ts` 의 `widen` 이 사람 레이어를 96 폭 가운데에 놓는다(칼 x = 사람 x + `FRAME_PAD`). 768×320 이 아니면 칼 없이 나온다.
- 0~4 칸은 허리에 찬 칼(걷기 칸마다 칼집과 술이 흔들린다, `WORN`), 5~7 칸은 손에 쥔 칼(`HELD` 의 손 자리).
- 시트는 2등신으로 바꾸기 전 좌표다. `sword.py` 는 바꾼 뒤의 모습을 정하고 거꾸로 계산해 그리므로 시트를 그대로 보면 찌그러져 보인다.
- **`load.ts` 의 `CHIBI`(`sword.py` 에도 적혀 있다), 턱 높이(`FACE_CHIN`), 옷의 손 자리, 공격 칸 자세가 바뀌면 `sword.py` 를 다시 돌린다.**
- 바꾼 뒤 칼이 칸 가장자리에 닿으면 `sword.py` 의 `check` 가 멈춘다.
- 휘두를 때는 화면이 칼 자국을 같이 그린다(pixelfx `slash`, 못 읽으면 `GameScene.drawSlash`).

## 타일

- 한 줄 46칸. 순서는 `sheets.ts` 의 `TILE_ORDER` (`build.py` 에도 같은 표). **새 칸은 뒤에만 붙인다.**
  - 1~22: `floor` `floor2` `wallTop` `wallFace` `doorOpen` `doorLocked` `water` `pillar` `gate` `rock` `switch` `switchOn` `vine` `stairs` `chest` `chestOpen` `pedestal` `pedestalEmpty` `shop` `fountain` `rubble` `fountainDry`
  - 23~27: `plate` `plateOn` `brazier` `brazierLit` `post`
  - 28~35: `coldWater` `ice` `bell` `bellOn` `gong` `gongOn` `boulder` `pit`
  - 36~43: `rod` `rodOn` `puff` `bars` `mirrorA` `mirrorB` `fog` `wish`
  - 44~46: `floor3` `floor4` `floor5` (무늬 바닥 변형)
- 테마마다 한 장: 1구역 `stone` = `tiles.png`, 나머지 `tiles-<theme>.png` (`load.ts` `tileFile`). 칸 순서는 같다.
- 찬물 · 얼음은 모든 테마가 1구역 시트의 것(`COLD`).
- `chestOpen` 은 `chest_open.py` 가 같은 시트의 `chest` 칸에서 그린다.
- 무늬 바닥은 화면이 `floor2~5` 중 하나를 칸 자리로 고른다(`sheets.ts` `WORN_FLOORS`, `GameScene.visual`). 그림만의 일이고 층 생성과 무관하다. 변형 그림은 1구역만 따로 있고(`TILE_THEMES['stone']['more']`, 원본 `tiles2-stone-floors.png`) 다른 구역은 `floor2` 를 베낀다.

| 테마 | 원본 | 모습 |
|---|---|---|
| `stone` `moss` `frost` `cloud` `ember` | `tiles2-<theme>.png` | 돌 복도 · 이끼 회랑 · 눈 덮인 누각 · 단청 기둥과 구름 바다 · 달아오른 성채와 용암 |
| `thunder` | `tiles-thunder.png` | 잿빛 돌판, 푸른 기와, 먹구름 |
| `galaxy` | `tiles-galaxy.png` | 오작교 널 바닥, 밤하늘 벽, 은하수 |
| `flower` | `tiles-flower.png` | 풀밭, 꽃 울타리, 연못 |
| `storm` | `tiles-storm.png` | 흰 제단 돌(북두칠성 새김), 폭풍 구름 |
| `wish` | `tiles-wish.png` | 금빛 바닥, 옥빛 벽, 금빛 구름 바다, 소원 구슬 |

받은 시트는 줄 · 칸 수가 틀리게 오므로 `TILE_THEMES` 에서 맞춘다:
- 1~5구역: `grid`(줄마다 칸 이름, `None` = 버림) · `copy` · `bolt`(뇌석에 번개를 덧그림) · `tint` · `recolor_skip`.
- 6~10구역: `skip`(덧그려진 칸 수) · `pick`(칸 번호 직접) · `take`(다른 테마 · 손그림 칸을 이 바닥 위에) · `navy` · `soft`(무늬 바닥을 옅게).
- 물건 칸의 바탕은 민바닥 칸의 점으로 바꾼다(`refloor`, 줄눈이 옆 칸과 이어진다).
- 예전 1~5구역 설정은 `OLD_TILE_THEMES` 에 적어만 두었다(쓰지 않는다). `tiles-<1~5구역>.png` · `*-fix.png` 원본도 그때 것이다.

## 적

- 가로 4칸: `0·1` 걷기 · `2` 공격 준비(예고) · `3` 맞음. 오른쪽을 본다(왼쪽은 뒤집는다).
- 크기: 일반 16, 정예 24, 보스 32, 어둑시니 48(192×48). id 는 `data/enemies.ts` 그대로.
- `crowDecoy` 는 파일이 없고 `crowKing` 시트를 쓴다(`enemies.ts` 의 `art`).
- 원본과 표:

| 원본 | 내용 | `build.py` |
|---|---|---|
| `new-small1~3.png` | 16px 적 (한 줄에 세 마리 × 4칸) | `NEW_SHEETS` |
| `new-big1~2.png` | 정예 · 보스 (한 줄에 두 마리 × 4칸) | `NEW_SHEETS` |
| `enemy1~10.png` · `enemy-fix.png` · `enemy-fix2.png` · `enemy-knight.png` | 구역별 옛 시트. `NEW_SHEETS` 에 없는 적이 아직 쓴다 | `ENEMY_SHEETS` |

- `NEW_SHEETS` 의 적은 같은 id 의 옛 시트 결과를 덮는다(1~5구역 전부와 6~10구역의 16px 적 일부).
- 칸에 꽉 차게 맞춘다(`ENEMY_CAP`: 16px 적 15 · 정예 23 · 보스 32).
- 빛나는 준비 칸 둘레의 분홍 띠는 `GLOW_SHEETS` 로 지운다. 몸이 먹빛인 적은 `INKY_ENEMIES` 로 먹색을 지킨다.

## 투사체 · 엔딩 · 구슬 · 카드

- 투사체(`art/spritecook/proj.png`, `build_proj`): `web` 8×8 · `crowfeather` 10×6 · `pollen` 6×6 · `petal` 8×6 · `storm` 12×12 · `shade` 10×10. `GameScene` 의 코드 그림과 같은 이름 · 크기이고, 크기가 다르면 코드 그림을 쓴다. `web` 만 `new-small3.png` 에서 가져온다.
- 엔딩: `art/spritecook/ending.png`(16:9)의 가운데를 4:3 으로 자른 것이 `ending-bg.png` (`build_ending`). 엔딩 화면의 `.ending-bg` 배경이고(`load.ts` `endingBgUrl`), 없으면 CSS 별 하늘. `public/art/ending.png` 는 쓰지 않는다.
- 구슬 아이콘(`art/spritecook/orbs.png`): 원소 색 구슬 안에 동물 얼굴, 전설 구슬은 금테. 없으면 글자 그림(`orbs.ts` 의 `icon`).
- 로비 카드: `art/spritecook/card.png`(16:9)의 가운데를 16:10 으로 자른다.

## 코드로만 그리는 것

- 초승달 참격 · 독 포자 · 돌 투사체 · 피해 숫자 · 공격 예고(원 · 선 · 네모) · 영체 팔 · 수호 거인 · 적 체력 바, 손맛 연출(흔들림 · 고리 · 반동)은 `GameScene.ts`.
- 캐릭터 만들기 · 처음 화면 미리보기는 같은 시트를 DOM 캔버스로 겹친다(`src/ui/preview.ts`, 64×80 비율).

## pixelfx 효과

- pixelfx (MIT, © Patch · Hugo Duprez, https://github.com/patch-gg/pixelfx, 라이선스 `shared/images/pixelfx/LICENSE.txt`). 재생은 `shared/pixelfx.js`.
- 쓰는 것(`GameScene.ts` `PFX`): `slash` · `cleave` · `hit` · `crit` · `poof` · `boom` · `bolt` · `frost` · `shatter` · `heal` · `confetti`.
- 화면 그리기에만 쓴다. 그림을 못 읽으면 효과만 빠지고 코드 효과는 그대로다.

## 소리

- 배경음: `src/ui/music.ts` 가 `playBgm('tower', main|boss|win|lose)` 로 공용 파일을 튼다. 처음 화면 · 보통 층 · 휴식층 = main, 보스층 = boss (지금은 `boss.mp3` 가 `main.mp3` 와 같은 파일이라 `music.ts` 의 `track()` 이 boss 를 main 으로 바꿔 튼다 — 진짜 보스 곡을 넣으면 그 바꿔치기를 지운다), 보스층 돌파 · 엔딩 = win, 쓰러짐 = lose.
- 효과음은 새 파일 없이 공용 `shared/sound.js` 의 이름을 쓴다: `twelveSlash` · `survPop` · `survSlash` · `twelveHurt` · `twelveLevel` · `survChest` · `twelveRare` · `tankBuild` · `toggle` · `tankBoom` · `boost` · `cutin` · `survBossWarn` · `survBossDown` · `tankHeal` · `newRecord` · `coin` · `goal` · `lose` · `click`. 구슬 스킬 소리는 `app.ts` 의 `SKILL_SFX`.

## SpriteCook 으로 새로 받을 때

지금 방법(2026-12-18 부터): 손그림을 틀로 올리지 않는다. 자리와 크기만 표시한 그림(`guide.py`)을 `edit_asset_id` 로 주고 칸마다 무엇을 그릴지 글로 적는다. 화풍은 지금 쓰는 시트를 `style_asset_ids` 로 준다.

```
generate_game_art(edit_asset_id=<자리 틀>, model=gemini-nano-banana-2.1, resolution=2K, aspect_ratio=16:9,
                  width=256, height=144, bg_mode=include, smart_crop=false, style_asset_ids=[<지금 시트>])
```

- 자리 틀은 256×144 를 8배(2048×1152)로 키워 올린다. 적은 32px 칸 가로 8, 타일은 16px 네모 20px 간격 12개씩 4줄(43칸).
- 타일 글: "칸은 그대로, 16×16 큰 도트, 재질마다 3~4색", "글자 · 룬 금지". "더 잘 그려 달라" 만 쓰면 세밀한 그림과 덧칸이 온다.
- 16px 적은 12칸 자리 틀(`small-guide.png`)에 "아주 단순하게 · 2등신 · 큼직한 도트" 로 받는다. 8칸 틀에 받으면 26px 로 와서 줄이면 뭉개진다.
- 빛나는 칸은 "no glow halos" 를 적는다. 안 적으면 자홍 바탕에 분홍 띠가 번진다.
- 모델이 맨 위에 줄을 하나 덧그리는 일이 잦다(`skip` · `pick` · `grid` 로 맞춘다). 시키지 않은 칸도 바꾸므로 고친 시트로 통째로 바꾸지 말고 정한 칸만 가져온다.
- 캐릭터 자세 고치기: 기준 시트를 `edit_asset_id` 로 주고 "이 두 칸만 새 자세로" → 그 결과에 "옷만 바꿔 달라" 를 옷마다. 옛 옷 시트를 `style_asset_ids` 로 주면 고친 칸이 옛 자세로 돌아가므로 옷은 글로만 적는다.
- 닳은 바닥 변형을 더 받을 때는 43칸 자리 틀(`tiles-guide.png`)에 받아야 16px 로 온다.
- 받은 뒤: `art/spritecook/` 에 넣고 → `build.py` 표 맞추기 → `build.py <폴더>` 로 확인 → `sword.py`. 새 파일은 `draw.py` 의 목록(적 · 구슬 · 테마 · 투사체 이름)에 있어야 `manifest.json` 에 오른다.
