# 엘리멘탈 나이츠 키우기 — 그림과 소리

거의 모든 그림 · 글꼴 · 소리는 원작(엘리멘탈 나이츠, 주인 PC의 비공개 `elemental-knights` 저장소)에서 복사한 것입니다. 원작 폴더는 읽기만 하고 여기서 고치지 않습니다. 폴더에 닿을 수 없으면 주인에게 묻고, 그림을 새로 그리지 않습니다.

## 있는 것

`public/` 아래 (모두 합쳐 약 8MB).

| 폴더 · 파일 | 내용 | 만든 방법 |
| --- | --- | --- |
| `art/rigs/<리그>.webp` (18장) | 기사 부위를 한 장에 모은 아틀라스. 리그: `apprentice`, `apprentice_f`, 원소 넷 × (기본, `_f`, `_3`, `_f_3`) | `copy-art.py` |
| `src/data/rigs.gen.json` | 리그마다 `size` · `scale` · `frames` · `extras`(2차 · 3차 장식) · `parts`(뼈대) | `copy-art.py` |
| `art/knights/` (8장) | 기사 한 장 그림 (원소 넷 × 남녀) | `copy-art.py` |
| `art/mobs/` (78장) | 몬스터 18종 × 자세 넷(기본, `_hit`, `_hurt`, `_wind`) + 지역 보스 6종(기본만) | `copy-art.py` |
| `src/data/mobs.gen.json` | 몬스터 그림마다 `[폭, 높이]` | `copy-art.py` |
| `art/fields/<1~6>_{far,near,ground}.webp` | 지역 배경 세 겹 (높이 far 540 · near 426 · ground 240, 폭은 그림마다 788~968). 옆으로 되풀이해 깔리므로 양 끝이 이어져 있다. 엘리멘탈 듀얼 · 소환사도 쓴다 | `copy-art.py` + `seamless.py` |
| `art/fields/dg_{0,1,2}.webp` | 던전 배경 한 장씩 (골드 · 먹이 · 장비, 1152×768). 코드의 배경 번호 7~9 | Scenario |
| `art/title.webp` | 첫 화면 그림 (768×1152) | Scenario |
| `art/ui/*.png` (19장) | 보석 아이콘 `gem.png` 만 화면에 쓴다. 나머지 아홉 조각 틀 · 버튼은 크림 스킨으로 바꾼 뒤 쓰지 않음 | `copy-art.py` |
| `art/icons/`, `art/items/`, `art/skills/`, `art/fx/`, `art/pets/` | 아이콘 26 · 아이템 12 · 기술 13 · 효과 33 · 펫 6종 × 3단계 | `copy-art.py` |
| `fonts/Pretendard-{Regular,Bold}.woff2`, `OFL.txt` | 한글 2,350자 + 영문 · 숫자 · 기호만 남긴 글꼴과 라이선스 | `copy-art.py` |
| `src/skin/fonts/Jua-{core,rest}.woff2`, `Sym.woff2`, `OFL-Jua.txt` | 화면 글꼴 주아 (이 게임과 엘리멘탈 듀얼이 같이 쓴다)와 라이선스 | `games/hsummon/scripts/make-font.py --skin` |
| `sfx/*.mp3` (17개) | 효과음 | `copy-art.py --ffmpeg` |
| `shared/audio/bgm/idle/{main,boss}.mp3` | 배경음 (원작 필드 곡 · 보스 곡) | `copy-art.py --ffmpeg` |
| `shared/images/card-idle.png` | 로비 카드 | `copy-art.py --card` |
| `art/show/*.webp` (8장) | 연출 그림: 환생 빛기둥 `rebirth` · 펫 성장 화환 `pet_grow` · 안내 손가락 `hand` · 안내 정령 `guide` · 기술 표시 `st_burn` `st_slow` `st_stun` `st_taunt` | Scenario + `make-extra.py` |
| `sfx/idle/*.mp3` (4개) | 이 게임만 쓰는 효과음: 장비 드롭 `drop` · 영웅 등급부터의 드롭 `drop_rare` · 가방 넘침 `bag_full` · 합성 완성 `merge`. `sfx/` 바로 아래에 두지 않는다 (엘리멘탈 듀얼 · 소환사가 `sfx/*.mp3` 를 통째로 가져간다) | Scenario + `make-extra.py --ffmpeg` |
| `bgm/{region,dungeon}/main.mp3` | 지역 보스 · 던전 배경음 (54초 · 57초, 되풀이) | Scenario + `make-extra.py --ffmpeg` |
| `art/prd-screens.webp` (게임 폴더 바로 아래 `art/`) | PRD의 화면 시안. 게임에는 쓰지 않음 | 원작 그림으로 만든 시안 |

## 다시 만들기

```
python games/idle/scripts/copy-art.py <elemental-knights 폴더> [--ffmpeg <ffmpeg 실행 파일>] [--card]
python games/idle/scripts/copy-art.py <elemental-knights 폴더> --fields
```

- 필요한 것: Pillow, fonttools + brotli. `--ffmpeg`을 주면 효과음과 배경음도 mp3로 만듭니다.
- `--card`는 로비 카드도 다시 그립니다. 그 뒤에 `python3 scripts/make-webp.py`를 돌립니다.
- `--fields`는 지역 배경만 다시 만듭니다 (10초쯤). 원작 그림은 양 끝이 맞지 않아 그대로 깔면 세로 줄이 보이므로, 오른쪽 끝을 왼쪽 끝에 겹쳐 잇습니다 (`seamless.py`). 겹치는 폭은 그림마다 `copy-art.py`의 `LAP`에 있습니다. 배경을 바꾸면 두 장을 나란히 놓고 이은 자리를 눈으로 보며 값을 고릅니다.
- 스크립트는 자기가 만드는 파일만 덮어씁니다. `dg_*.webp`와 `title.webp`는 건드리지 않습니다.

## Scenario로 만든 그림

던전 배경 석 장과 첫 화면 그림은 Scenario로 새로 만들었습니다. 원본은 주인 PC의 `C:\Claude\idle-art\dungeon`과 `C:\Claude\idle-art\title`에 있습니다. 프롬프트와 asset id는 저장소에 남아 있지 않습니다.

## Scenario 로 만든 그림과 소리 (2026-12-28)

‘차후 개발 (돈이 드는 것)’ 에 있던 것을 주인이 크레딧을 채운 뒤 만들었습니다. 모두 **68 크레딧** (그림 8장 24 · 효과음 4개 4 · 배경음 2곡 40). 다시 뽑은 것은 없습니다.

- 프로젝트 ‘시아월드’ (팀 `team_NW5UT9Qv7gqJR9W7GnqqRoX2`, 프로젝트 `proj_NTX83ZFtxDSV8TvSrCYhdSjT`).
- 원본 (1024px PNG · MP3 · WAV) 은 저장소에 없습니다. 아래 asset id 로 Scenario 에서 다시 받아 한 폴더에 표의 ‘받는 이름’ 으로 두고 돌립니다. 프롬프트 전문은 Scenario 의 각 asset 에도 남아 있습니다.

```
python games/idle/scripts/make-extra.py <받아 둔 폴더> [--ffmpeg <ffmpeg 실행 파일>]
```

필요한 것: Pillow. `--ffmpeg` 을 주면 소리도 만듭니다 (numpy 가 더 필요합니다).

### 그림 — `model_openai-gpt-image-2-5-sunburst`, quality `medium`, background `transparent`, 한 장 3 크레딧

참고 그림 없이 글로만 그림체를 적었습니다. 앞머리는 모두 `Cute 2D fantasy mobile game art, smooth clean dark-brown lineart, soft cel shading, bright saturated colors`, 끝은 `centered, isolated on a transparent background, no text, no letters, no watermark` 입니다. 작품 · 작가 이름은 넣지 않았습니다.

| 받는 이름 → 게임 파일 | 크기 (원본 → 게임) | 프롬프트의 가운데 부분 | asset id | 쓰는 곳 |
| --- | --- | --- | --- | --- |
| `rebirth.png` → `rebirth.webp` | 1024×1536 → 320×480 (위 14% 는 서서히 지움) | a round translucent silver-white crystal orb (a spirit stone) with a soft violet inner glow, floating in the middle of a tall vertical pillar of golden and violet light rising from a small glowing ring of magic runes; a pair of small white feathered wings of light behind the orb; sparkles and tiny four-point stars drift upward | `asset_QyizNbaANZvzyjLqAkRMeFkU` | 환생한 순간 전투 화면의 큰 축하 뒤 (`celebrate` 의 `pic`) |
| `pet_grow.png` → `pet_grow.webp` | 1024² → 360² | a round celebratory wreath frame: a ring of golden sparkles, four-point stars, small green leaves and a few pink blossoms, a wide blank red-and-gold ribbon banner across the bottom with two golden paw-print medals; the whole middle is empty and transparent | `asset_d4Sj1q5PXfVHqDL4KPT1St2z` | ‘펫 성장’ 창 (화환 안에 새 모습) |
| `hand.png` → `hand.webp` | 1024² → 144×174 (손끝이 가로 한가운데) | a single cartoon hand in a cream-white glove pointing straight up with its index finger, a small golden cuff with one blue gem at the wrist, thick outline | `asset_ia6GyaDvzX24ZJub6rUiKvwK` | 첫 안내의 손가락 (`coach.ts`) |
| `guide.png` → `guide.webp` | 1024² → 168² | an original tiny guide spirit: a round glowing pale-gold wisp creature with a flame-like tuft, big friendly eyes, two tiny green leaf wings, a sky-blue scarf, holding a short wooden pointer stick and waving | `asset_SmnY9ox3SZBWSD8LjTz6rveu` | 첫 안내 말풍선 위 모서리 |
| `st_burn.png` → `st_burn.webp` | 1024² → 96² | status effect icon, BURN: one lively orange-red flame with a bright yellow core and two tiny embers | `asset_Ys6j9NBCzCbP5Z33zoErXZ7A` | 불 기술이 맞은 몬스터 위 |
| `st_slow.png` → `st_slow.webp` | 1024² → 96² | status effect icon, SLOW: a small cute blue snail with a big light-blue spiral shell and two water droplets | `asset_ePJCrTNuVf8q7sacMiYyrqjo` | 물 기술 |
| `st_stun.png` → `st_stun.webp` | 1024² → 96² | status effect icon, STUN (dizzy): three bright yellow stars circling a white-and-mint spiral swirl | `asset_QFWXzYhxmJtfZ842De4H4DaY` | 바람 기술 |
| `st_taunt.png` → `st_taunt.webp` | 1024² → 96² | status effect icon, TAUNT: a sturdy round brown-and-gold shield with a big red cartoon anger symbol in its middle, two short red impact lines | `asset_XhxW5GLNei5zcXmXv6L1VaSk` | 땅 기술 |

기술 표시 넷은 보이기만 합니다. 규칙에는 화상 · 둔화 · 기절 · 도발이 없습니다 (`PRD.md` ‘아직 안 만든 것’).

### 효과음 — `model_elevenlabs-sound-effects-v3`, `promptInfluence` 0.5, `mp3_44100_128`, 하나 1 크레딧

받은 것의 앞뒤 무음을 자르고 원작 소리와 비슷한 크기로 맞춰 모노 64 kbps 로 줄입니다 (0.6~0.9초, 5~7 KB).

| 받는 이름 → 게임 파일 | 길이 (요청) | 프롬프트 | asset id | 나는 때 |
| --- | --- | --- | --- | --- |
| `drop.mp3` → `sfx/idle/drop.mp3` | 0.9초 | Short bright game sound: a small treasure item pops out and lands with a soft sparkle chime. Cute fantasy mobile RPG loot drop. Clean, dry, no voice, no music. | `asset_6v1rAz9QLSKg7v3ET8oBke9h` | 사냥 중 장비가 떨어졌을 때 (희귀 등급까지) |
| `drop_rare.mp3` → `sfx/idle/drop_rare.mp3` | 1.4초 | Short magical game sound for a rare treasure drop: a quick rising shimmer ending in a bright bell sparkle. Fantasy mobile RPG rare loot. Clean, no voice, no music. | `asset_tqs91DEoz1qY2Rcx82QZqGTt` | 영웅 등급부터의 장비가 떨어졌을 때 |
| `bag_full.mp3` → `sfx/idle/bag_full.mp3` | 1.2초 | Short soft game notification: a stuffed leather bag thump, then a few gold coins clinking as spare items are sold. Cute fantasy mobile game. Clean, no voice, no music. | `asset_AtohmmeE3LhtkHZAMSQnhqJ4` | 가방이 넘쳐 골드로 바꿨다는 알림 |
| `merge.mp3` → `sfx/idle/merge.mp3` | 1.3초 | Short game crafting success sound: three quick metallic clinks merge into one bright anvil ting with a magical sparkle. Fantasy mobile RPG item fusion complete. Clean, no voice, no music. | `asset_97mJ6SWLrMpQVV2tYszL3wrn` | 합성 · 모두 합성 |

### 배경음 — `model_lyria-4` (엘리멘탈 소환사의 전용 곡과 같은 방식), `outputFormat` `wav`, 한 곡 20 크레딧

60초로 받아 끝맺는 소리를 잘라 내고, 끝 3초를 처음 3초에 겹쳐 되풀이되게 다듬은 뒤 원작 곡과 같은 크기 (-18.8 LUFS) 의 96 kbps MP3 로 만듭니다.

| 받는 이름 → 게임 파일 | 프롬프트 | asset id | 나는 때 |
| --- | --- | --- | --- |
| `region.wav` → `bgm/region/main.mp3` (54초) | Instrumental only, no vocals, no singing. Epic fantasy role-playing game boss battle theme for a cute elemental knights mobile game, used against the great boss of a region: driving orchestral string ostinato, bold heroic brass melody, taiko and snare drums, timpani hits, wordless pad chords, heroic but tense. 150 BPM, D minor. Starts immediately at full energy with no intro and no fade in, keeps steady energy all the way, and ends without a fade out or final hit so it can loop seamlessly. Duration: 60 seconds. | `asset_2aJswJjsBQ5yBJWAskNH27dA` | 지역 보스 (20스테이지마다) 와 싸우는 동안 |
| `dungeon.wav` → `bgm/dungeon/main.mp3` (57초) | Instrumental only, no vocals, no singing. Mysterious and adventurous fantasy dungeon exploration theme for a cute elemental knights mobile game: pizzicato strings, marimba and harp arpeggios, light hand percussion and shaker, a soft flute melody, low cello pulse, curious and slightly tense but playful. 110 BPM, A minor. (끝은 위와 같음) | `asset_Bcdoi7at8fBwTi3aPQq3LJn3` | 던전 창이 떠 있거나 던전 장면을 보는 동안 |

두 곡은 `shared/audio/bgm/idle/` 이 아니라 이 게임 폴더 (`public/bgm/`) 에 있습니다. 공통 재생기 (`shared/sound.js` 의 `playBgm`) 가 `shared/audio/bgm/<game>/main.mp3` 를 찾으므로, `main.ts` 가 `<game>` 자리에 거기서 본 이 폴더의 길 (`../../../games/idle/bgm/region`) 을 넘깁니다. 공통 재생기가 이름을 걸러 내게 바뀌면 곡을 `shared/audio/bgm/idle/` 로 옮기고 장면 이름을 받게 고쳐야 합니다.

## 그림이 없을 때

- 기사: 3차 리그(`<원소>_3`)가 `rigs.gen.json`에 없으면 기본 리그에 장식을 얹은 모습을 씁니다 (`hasRig`, `scene.ts`).
- 효과: `fx:<이름>` 텍스처가 없으면 그 효과만 건너뜁니다 (`scene.ts`의 `burst` 등).
- 효과음: 파일이 없거나 재생이 막히면 조용히 넘어갑니다 (`main.ts`의 `makeSfx`). `sfx/idle/` 의 소리를 못 받으면 다음부터는 전에 쓰던 원작 소리 (`enter` · `levelup`) 가 납니다 (`SFX_BACKUP`).
- 연출 그림 (`art/show`): 환생 그림을 못 받으면 전처럼 빛줄기와 글자만, 펫 성장 화환을 못 받으면 펫 그림만, 안내 손가락을 못 받으면 코드로 그린 손가락이 나오고 안내 정령은 빠집니다. 기술 표시는 그 그림만 건너뜁니다. 손가락 · 정령 · 환생 · 화환은 쓰일 때 받고, 기술 표시는 전투 화면이 뒤에서 받아 둡니다 (첫 화면에서는 받지 않습니다).
- 배경음 (`bgm/`): 시작할 때 파일이 있는지 머리만 확인합니다. 없으면 지역 보스는 `boss`, 던전은 그때 나던 곡이 그대로 납니다.
- 대장(10스테이지마다의 보스)은 그 지역 몬스터 그림을 키워서 씁니다. 지역 보스만 자기 그림이 있습니다.
