# 엘리멘탈 듀얼 그림 · 소리

유닛 그림은 `src/board/looks.ts`가 고릅니다. 원작(엘리멘탈 나이츠) 그림은 복사하지 않고 `games/idle/public`의 것을 빌드 때 가져옵니다.

## 어디에 무엇이 있나

| 종류 | 위치 | 모양 |
| --- | --- | --- |
| 유닛 그림 (이 게임 것, 51장) | `public/art/units/<유닛 id>_<★>.webp`, 대표 그림 `<유닛 id>_face.webp` | 256px WebP, 오른쪽을 보는 옆모습, 투명 배경, 발이 아래 선 |
| 새 기사 여섯의 뼈대 (12장) | `public/art/rigs/<키>.webp` + `src/data/rigs.gen.json` | 부위를 한 장에 모은 그림. 키 `k_<원소>` = ★1 · ★2, `k_<원소>_3` = ★3 |
| 뼈대 원본 | `art/rigs/side/` (몸, 높이 256px) · `weapons/` · `specs/<키>.json` (자르는 선) · `faces/<키>/head_*.png` · `faces.json` | `art/rigs/out/`은 만들 때 생기는 폴더 (git 제외) |
| 아이콘 (12장) | `public/art/icons/` — `el_<원소>.webp` 여섯 (96px), `tower` · `cheer` · `medal_1~3` · `replay` (엘리멘탈 소환사의 `auto.webp` 와 같은 그림) | WebP |
| 전장 배경 (한 장짜리, 6장 + 빌린 3장) | `public/art/fields/` — `meadow` (AI 쉬움) · `tower` (탑 1~3단계) · `tower_2` (4~6단계) · `tower_3` (13~15단계) · 엘리멘탈 소환사의 `bg_8` (7~9) · `bg_9` (10~12) · `bg_10` (16단계부터) · `dusk` (AI 어려움) · `arena` (랜덤 상대 · 상대 고르기) | 1024px, 불투명. 그 판의 것 한 장만 받음 (`looks.ts`의 `fieldOf`) |
| 새 원소 여섯의 효과 그림 (24장) | `public/art/fx/<원소>_<bolt · pillar · ring · burst>.webp` | 긴 쪽 256px, 투명 배경. 발사체는 머리가 오른쪽 |
| 유닛별 기술 연출 그림 (기본 20장 + 각성 16장) | `public/art/skill/<유닛 id>.webp` (기본 기술) · `<유닛 id>_4.webp` (각성 기술) | 긴 쪽 256px, 투명 배경. 원작 기사 넷의 각성 그림은 idle의 `fx/ult_{phoenix,deluge,tempest,gaia}.webp` |
| 유닛별 기술 소리 (20개) | `public/sfx/sk_<유닛 id>.mp3` | 1초 이하. 그 판의 두 덱 것만 받음. 엘리멘탈 소환사도 같이 씀 |
| 안내 캐릭터의 목소리 (13줄) | `public/voice/<줄>.mp3` | 연습 판을 시작할 때 받음 |
| 안내 캐릭터 (2장) | `public/art/guide/point.webp` (말풍선 옆) · `cheer.webp` (연습 끝 창) | 높이 224px, 투명 배경 |
| 원작 기사 넷의 뼈대 (★1~★3) | `games/idle/public/art/rigs/{fire,water,wind,earth}*.webp` | 뼈대 코드는 `games/idle/src/battle/rig.ts` |
| 층 보스 여섯의 ★3 | `games/idle/public/art/mobs/{king_slime,old_treant,lake_serpent,sphinx,frost_dragon,fallen_knight}.webp` | |
| 아이콘 · 기술 아이콘 · 기사 얼굴 · 효과 · 전장 배경 | `games/idle/public/art/{icons,skills,knights,fx,fields}` (전장은 `2_far` · `2_ground`) | 화면 틀 · 버튼은 그림이 아니라 크림 스킨 CSS (`games/idle/src/skin/skin.css`) |
| 효과음 (원작) | `games/idle/public/sfx/*.mp3` | |
| 효과음 · 징글 (이 게임 것, 12개) | `public/sfx/` — `vs_search` · `vs_hit` · `win` · `lose` · `draw` · `unit_get` · `skill_<새 원소>` 여섯 | 모노 64kbps MP3, 1.2~4초. `main.ts`의 `makeSfx`가 처음 낼 때 받음 |
| 배경음 | `shared/audio/bgm/hduel/main.mp3` · `boss.mp3` | `idle`과 같은 파일 (원작의 필드 곡 · 보스 곡) |
| 로비 카드 | `shared/images/card-hduel.png` · `.webp` | 위 그림을 모아 만든 것 |
| 화면 시안 | `art/prd-screens.webp` | `PRD.md`에만 쓰임 |

### 유닛마다 쓰는 그림

| 유닛 | ★1 · ★2 · ★3 | ★4 |
| --- | --- | --- |
| 불 · 물 · 바람 · 땅 기사 | idle의 뼈대 (1차 · 2차 · 3차 전직 모습) | `public/art/units/<유닛>_4.webp` |
| 번개 · 자연 · 독 · 중력 · 빛 · 어둠 기사 | 이 게임의 뼈대 (★1 무기 없음, ★2 무기, ★3 새 몸과 무기) | `<유닛>_4.webp` |
| 킹 슬라임 · 고목 트렌트 · 지하 호수의 대뱀 · 태양 스핑크스 · 서리 드래곤 · 타락한 원소 기사 | ★1 · ★2는 `<유닛>_1` · `_2.webp`, ★3은 idle의 `mobs` 그림 | `<유닛>_4.webp` |
| 탑의 주인 · 결정을 삼킨 거인 · 정령성의 수호 거신 | `<유닛>_1` · `_2` · `_3.webp` (★3은 원작 `boss_side.png`) | `<유닛>_4.webp` |
| 천공의 군주 | `b_sky_1` · `_2` · `_3.webp` | `b_sky_4.webp` |

## 그림을 고르는 순서와 대신 쓰는 그림

1. `public/art/units/<유닛>_<★>.webp`가 있으면 그것을 씁니다. 코드 수정이 필요 없습니다.
2. 없으면 기사는 뼈대, 보스는 ★3 그림을 크기만 바꿔 씁니다 (보스 0.66 · 0.82 · 1 · 1.12배).
3. 그래서 뼈대로 움직이는 새 기사 여섯은 `_1`~`_3` 파일을 두지 않습니다. 두면 뼈대 대신 그 그림이 나옵니다.

- 놓는 크기 (`lookOf`): 제 그림이 있을 때 기사 0.9 · 0.95 · 1.05 · 1.3, 보스 0.7 · 0.85 · 1 · 1.25. 뼈대 기사 0.9 · 0.95 · 1 · 1.08.
- 카드 얼굴 (`faceOf`): `<유닛>_face.webp` → `<유닛>_3.webp` → idle의 기사 얼굴 또는 보스 그림.
- 각성 연출 (`awakenArt`): `<유닛>_4.webp` → 카드 얼굴.
- 새 원소 여섯의 기술 · 타격 효과는 제 그림(`public/art/fx`)을 씁니다. 그 원소 유닛이 나오는 판에서만 받고(`Fx.wants`), 못 받았으면 전처럼 원작 4원소 그림에 그 원소의 색을 입힙니다 (`looks.ts`의 `FX_ELEM`, 색은 `fx.ts`의 `TONE`): 번개 → 바람, 자연 → 땅, 독 → 물, 중력 → 땅, 빛 → 물, 어둠 → 불. 알갱이 · 빛기둥 · 번개 줄기는 그대로 코드로 그립니다 (`src/board/fx.ts`). 자연 · 독 · 중력 · 어둠 그림은 짙어서 빛 더하기 없이 그대로 그립니다 (`SOLID`).
- 기술을 쓰면 그 유닛의 연출 그림(`sk:<유닛>`, ★4는 `sk:<유닛>_4`)이 맞는 자리 위에 크게 떴다 사라집니다 (`Fx.skill`, ★4는 더 크게). `_4`가 없으면 기본 기술 그림을 씁니다. 그림이 없으면 원소 효과만 나옵니다.
- 소리는 이름을 `a|b`로 주면 `a`가 없거나 못 받았을 때 `b`를 냅니다 (`sk_k_dark|skill_dark|skill_fire`, `win|job_up`). 새 소리 파일이 빠져도 예전 소리가 납니다.

## 만드는 법

새 그림은 주인이 Scenario로 만듭니다 (크레딧이 듭니다. 요청 없이 뽑지 않습니다). 스크립트는 `games/hduel`에서 돌리고 Python + Pillow가 필요합니다. `<ek>`는 원작 저장소 `elemental-knights` 폴더이고 읽기만 합니다.

| 스크립트 | 하는 일 |
| --- | --- |
| `python scripts/make-art.py <PNG 폴더>` | Scenario의 1024px PNG → `public/art/units` 256px WebP. 원본 이름 `<유닛>_<별>.png`, 대표 그림은 `front_<유닛>.png` |
| `python scripts/copy-art.py <ek>` | 원작 `game/art/{tower,wboss,raid}/boss_side.png` → `b_tower_3` · `b_giant_3` · `b_guardian_3.webp` |
| `python scripts/prep-rig-art.py <ek> <PNG 폴더>` | 뼈대용 1024px PNG (`body_k_<원소>_2|3.png`, `weapon_k_<원소>_2|3.png`) → `art/rigs/side` · `art/rigs/weapons` |
| `python scripts/make-rigs.py <ek> [키 ...]` | `art/rigs/specs/*.json`대로 잘라 `public/art/rigs/<키>.webp` + `src/data/rigs.gen.json`. 원작 `tools/gen/rig_cut.py`를 씀 |
| `python scripts/make-faces.py <ek> <시트 폴더> [키 ...]` | 표정 시트 `<키>_1.png`에서 달라진 눈 · 입만 `head.png`에 옮겨 `art/rigs/faces/<키>/`에 둠. 그다음 `make-rigs.py`를 다시 돌림 |
| `python -I scripts/make-fx.py <PNG 폴더>` | Scenario의 1024px PNG → `public/art/fx` · `skill` · `guide` (투명 가장자리를 자르고 줄임) · `fields` (1024px 그대로). 원본 이름은 아래 "효과 · 기술 연출 · 배경 · 안내 캐릭터 · 소리" 표 |
| `py -3 scripts/make-basic-skill.py <games> <ek>/game/art public/art/skill` · `make-meadow.py <games> public/art/fields/meadow.webp` | 가진 그림을 겹쳐 기본 기술 그림 13장 · 초원 전장을 만듦 |
| `py -3 scripts/make-skill-sfx.py <생물 소리 폴더> <ek>/game/audio/sfx [이름 ...]` | 유닛마다의 기술 소리 53개 (두 게임의 `public/sfx`에 나눠 넣음). Python + numpy + ffmpeg |
| `py -3 scripts/import-voice.py <wav 폴더> <넣을 폴더>` | 말소리를 다듬어 `public/voice`에 넣음 (두 게임이 같이 씀) |
| `python scripts/rig_grid.py <그림> <나올 그림>` | 자르는 선 좌표를 읽기 위한 눈금 그림 |
| `python scripts/rig_pose.py art/rigs/out/<키> <나올 그림>` | 자른 뼈대를 몇 가지 자세로 맞춰 본 그림 |

눈으로 확인: `npm run dev` 뒤 `/games/hduel/dev-rigs.html?act=idle|walk|hurt|dead|slash|thrust|slam|cast|combo|spin` (빌드에는 들어가지 않음).

원본 1024px PNG는 저장소에 없습니다 (한 장 1~2 MB). 아래 asset id로 Scenario에서 다시 받습니다. 프롬프트 전문은 Scenario의 각 asset에 남아 있습니다.

### Scenario 설정

- 프로젝트 ‘시아월드’, 모델 `model_openai-gpt-image-2-5-sunburst`, 1024×1024, quality `medium`, background `transparent`.
- 값: 참고 그림이 있는 한 장 4 CU, 참고 그림 없는 아이콘 · 무기 한 장 3 CU.
- 한 장에 한 유닛, 오른쪽을 보는 엄격한 옆모습, 두 다리가 앞뒤로 떨어진 선 자세. 규칙은 원작 `docs/ART.md` · `docs/art_prompts/`와 같습니다.

프롬프트 틀 (끝은 모두 `smooth clean lineart, soft cel shading, bright saturated colors, full body, transparent background, centered, no text, no ground shadow`):

- 기사 옆모습: `cute 2D game character, super deformed chibi, 2 heads tall, very big head, short small body, short stubby arms and legs, the same character as the reference image (same face, same hair) redrawn in a strict full side profile view facing right, only one eye visible, [단계 모습], holding [무기] upright in the near hand in front of the body, legs slightly apart front and back with both boots visible on the same ground line`
- 보스 옆모습: `cute 2D game (boss) monster, chibi proportions, same art style and same colors as the reference image, the creature in the reference image as/in [단계 모습], side view facing right`

단계 모습: 기사 ★4 = 원소 날개 · 후광 · 빛나는 무기. 보스 ★1 = 작고 둥근 어린 모습, ★2 = 원작보다 조금 작고 단순한 모습, ★4 = 왕관 · 갑옷 · 원소 기운.

## Scenario asset id

### 원작 기사 넷의 ★4 각성 (`<유닛>_4.webp`)

| 유닛 | ★4 | 참고 그림 |
| --- | --- | --- |
| 불 기사 `k_fire` | `asset_mHMN8pGLcsNX1nGo2inGnXb8` | `asset_dvui5UxRYdyVPPzkSZM1MjRU` |
| 물 기사 `k_water` | `asset_HjekPeLSD2QTCD7hxQsnC4ph` | `asset_mvu8iR4MrK28Nqjmg8XC24j3` |
| 바람 기사 `k_wind` | `asset_jivWk2DTtLmw6fMU3VMgMvYe` | `asset_aVfXrnjN5vKaVPgMNBkYSJR2` |
| 땅 기사 `k_earth` | `asset_37JZoLBpyFhtvj2MjAqT9qYe` | `asset_eL8gJ8bERvM7jpzYK6BhxoCs` |

### 새 기사 여섯 (`<유닛>_face.webp` · `<유닛>_4.webp`)

대표 그림의 참고 그림은 원작 기사 그림 2장(`asset_kson47xM6hVrRzixcETWm7vZ`, `asset_2Qn93ANPyu9ZYopkR2X6M92y`)이고, 옆모습의 참고 그림은 그 유닛의 대표 그림입니다. ★1~★3 옆모습은 뼈대로 바뀌어 게임에 들어 있지 않습니다 (★2는 뼈대 몸 그림의 참고 그림으로 썼습니다).

| 유닛 | 모습 | 대표 그림 | ★4 | ★1 (안 씀) | ★2 (안 씀) | ★3 (안 씀) |
| --- | --- | --- | --- | --- | --- | --- |
| 번개 기사 `k_lightning` | 남 · 뾰족한 금발 · 남색+노랑 갑옷 · 번개 망토 · 금빛 투창 | `asset_qkxi1hvM8FdSmHP3oQ4CW18v` | `asset_94aetsPcrpYpPE4FKf7ZmWyW` | `asset_CXgKZ75CdAAeUWjk7DpJnPRZ` | `asset_sahAfhhE8j38hN2v23vng2BD` | `asset_uoT1Y921Ytiu9KmAT5c1Vhon` |
| 자연 기사 `k_nature` | 여 · 땋은 연두 머리 · 잎 망토 · 덩굴 활 | `asset_PrjKv4oxSAiSgdPePuDjuX62` | `asset_zgB2JyK2wCbtRQ6uTFGeCzyc` | `asset_8QXis6TU2cPuR4e7aNbqtU48` | `asset_zcujvR71ffjZKiqkzkymFBL1` | `asset_nLR8hjDgtuSsE6pPgkHW2UMA` |
| 독 기사 `k_poison` | 여 · 짧은 보라 머리 · 두건 · 초록 날 단검 둘 | `asset_LBYi4KT5Jv7eAQMcmAwGLKRr` | `asset_BFizN2vXaJjS4kjSDjcZWyJg` | `asset_vuTCap5e275szG1ia2vG77gx` | `asset_tWKYNR1uHxmrSiBuhVvvVHja` | `asset_oJvvw9SbN6aEpuUqm4zW9y1P` |
| 중력 기사 `k_gravity` | 남 · 짙은 남색 머리 · 무거운 갑옷 · 철퇴 · 떠 있는 돌 | `asset_kY1TUtCbDDU2GUFvtFLH4fUk` | `asset_1qEWWWWb53c8djWy71x4uhGD` | `asset_bQEKBVvP1MJK2DkY76d4Jihr` | `asset_qzeHsbbiVV7RPjkjDCB2CRQq` | `asset_JcF5iiFR25SkWrUCkHsQhDrc` |
| 빛 기사 `k_light` | 여 · 물결치는 금발 · 흰색+금 갑옷 · 작은 날개 · 지팡이 창 | `asset_5Tn4QErCQahcLVkYxKNtGt6M` | `asset_qGcdfnJUpPz4WTzTy5rTRbA8` | `asset_XdZRUQjE3PDBnravhL2HmiQx` | `asset_zhqnoCTy2jh7m9psaJy5HyYv` | `asset_jYUFvY7TQywNQz3hYQUBinBi` |
| 어둠 기사 `k_dark` | 남 · 은발 · 검정+보라 갑옷 · 찢긴 망토 · 큰 낫 | `asset_RCXSggDnRdWvSWRwisQFkSnn` | `asset_Qjyg9NNUEjzhami1xATFezyN` | `asset_SWpBvPAXodiXPaec5RU9LZWG` | `asset_v6esQXKN9XuNWoP6SmhtyqcP` | `asset_o4spqbnwnj5TJioX3RJnwDUe` |

### 보스 (`<유닛>_1.webp` · `_2.webp` · `_4.webp`)

참고 그림은 원작 보스 그림(★3으로 쓰는 것)입니다.

| 유닛 | 참고 그림 | ★1 | ★2 | ★4 |
| --- | --- | --- | --- | --- |
| 킹 슬라임 `b_slime` | `asset_LMmYpa4YPwXVfG7iEsSYpbCt` | `asset_YwLAkhun9oFd2ekCRFJXfbzM` | `asset_U6wE87eWxXAyvKWfSUcKaHv6` | `asset_9HPiHfNjRyJQpQ8GaTYZ787W` |
| 고목 트렌트 `b_treant` | `asset_GqbF4hsv3CRneSgUN4ggbTey` | `asset_nQfDphcJ8PquHsPTw3pYJCAf` | `asset_ztQeggzZ6c1c67U3BvpSsDYK` | `asset_xCvFx9xFiWQXgpzHXJ92eEBE` |
| 지하 호수의 대뱀 `b_serpent` | `asset_NccSiZbEx3HUibuoMpcnqU3d` | `asset_czC4eS7kauDnkWoG6d8U5nrt` | `asset_QACPTV9FqTt3Ay2gmMeTv7J2` | `asset_yHySV9T3ZLYHaskd44k2qXo4` |
| 태양 스핑크스 `b_sphinx` | `asset_7THw6G7wQDqagLbcNvkNR9eQ` | `asset_PSst65FmqMHqxtkYj4GktPJv` | `asset_X76yXSgWubXuvuvw8ZmDFSib` | `asset_EdFts6U8dy8AZyyRA6mCbEMD` |
| 서리 드래곤 `b_dragon` | `asset_t45fa5HJkRkdjQwsf3f82w2S` | `asset_PdPHLfhGYoXs2rMHP16Zdtdj` | `asset_KqujCNunN3GDXbAQweD1yQ6a` | `asset_EArhDJN3y2AJ56jjDisdH1J3` |
| 타락한 원소 기사 `b_fallen` | `asset_hPCo65K3Wh9GfDumfHE4CvWr` | `asset_3z11pgqRU5TsQGiKTY74qGwP` | `asset_A9Shg1Q7Z39M5ndogpsPbiJK` | `asset_VDjQd7QbU93jicypXHmmeC8C` |
| 탑의 주인 `b_tower` | `asset_TE23HiEeJckc4vuBpUHCHihA` | `asset_M5yxoqGYWH69nR9Jrhyb5sxq` | `asset_tMyKSnZNpfLF6fmpQ6NAeoKu` | `asset_whQTpo8KmtTRZz1tuvFsFbFP` |
| 결정을 삼킨 거인 `b_giant` | `asset_bi7aDK6d5wyYxWcXx338CC8B` | `asset_iqzxQrHLZCHyeRKzkcPMiozT` | `asset_uidC55FYB1euMHcGjxD9QGvP` | `asset_tZi2chdxQhvPnan48tV5z58a` |
| 정령성의 수호 거신 `b_guardian` | `asset_ccT1wK4mTFjkWWvm6WGdJvAf` | `asset_AfxWP1284nhoMQHqHaKNY2Zt` | `asset_1ao7yPsdYVC4wxDKJLHyUXsU` | `asset_Shg9BGvEA2pxjmNwRTgZTc7G` |

### 천공의 군주 `b_sky` (새 보스)

대표 그림 `b_sky_face.webp` = `asset_sfqjjb4PzGHw9c7voLuZe2cp` (참고 그림: 타락한 원소 기사 `asset_hPCo65K3Wh9GfDumfHE4CvWr`, 서리 드래곤 `asset_t45fa5HJkRkdjQwsf3f82w2S`). 옆모습 넷의 참고 그림은 이 대표 그림입니다.

| ★1 | ★2 | ★3 | ★4 |
| --- | --- | --- | --- |
| `asset_3FapMBsgbahGNxVhvMAw4dkA` | `asset_nDm8cShuqzZZ8Mn1MuNYVULL` | `asset_q3GQ7i9bgkqo916gh3CgvtMv` | `asset_9gDJ1Hf7fXJNJhbSMUDvBrnm` |

### 새 기사 여섯의 뼈대 그림

몸은 무기 없이 빈손으로 선 옆모습이고 무기는 따로 한 장입니다. 몸의 참고 그림은 그 기사의 ★2 옆모습입니다.

| 기사 | 몸 ★1·★2 | 몸 ★3 | 무기 ★2 | 무기 ★3 | 원소 아이콘 |
|---|---|---|---|---|---|
| 번개 | asset_CvbCWf712GbneXdD4ULLaFAn | asset_xhNhBsa2E7Jen7u8bh3bDoQi | asset_tXvdsnrUXEy83DAZH3iwrAaP | asset_XBaLniJoavQgRaVSZwqMHY2C | asset_p8as7rUiyNFLGtWxSSGhXtoT |
| 자연 | asset_5CTHfEGs7L9FvG3wQBYEcUGk | asset_X4pGfvzePaKkGcgtKUnF1cY2 | asset_Dr3wkuF3JWz7GUESBkMA1psc | asset_HX14Km6RttyK9tfQyrBzh1ce | asset_FjSkfiYcg62Hr7rp48YY7tsu |
| 독 | asset_J31g7xKeLw5Abbob4tDnd3Xd | asset_4j5HashFgSEjs3wA4srNMRgR | asset_SJAKA2gCFTPQiXjKooUCvyse | asset_RdX4gHUd27MTfk4VxbQiDSJC | asset_YAKCpdDDGuysymFZgM3Hzo3V |
| 중력 | asset_AdUm84N5FH2PyZG6KNN4pabk | asset_vZE4oaQ2G6Jm2E2a2Nm8xq3X | asset_Rw5Tu3ayywzbxTw8dZ5kRY7g | asset_ZvheZUBcU4MfbWXcospETRUq | asset_7EJMNQNx8iAvTF1gvdtd3muK |
| 빛 | asset_4Zx36GYrx9tbYztMrkB1rqzW | asset_ELKeTnmvR53CcXG7Y1yaNNx3 | asset_3tvYskqnkf76mViSur24GAZi | asset_5qGxTNL465mAgnj3dLtTE86t | asset_AjLL2Kp1ekmhR9KSru5sVg6x |
| 어둠 | asset_ocB2qx8aHfdPxPqKjkCUGSEc | asset_PquSsYxsyMuuoG6wRHN2oXSG | asset_wQ56Z8fbZQHv19WC1jdXvio7 | asset_84JVG3Rzw5wUafvaGTPzFzhU | asset_FvmfChYYCwhFUAsPYHCFWLuw |

알려진 아쉬운 점: 팔을 높이 들면 몸통의 팔 밑이 단색으로 보입니다.

### 새 기사 여섯의 표정 머리

뼈대마다 머리 그림 다섯(`head_blink` · `head_attack` · `head_hurt` · `head_happy` · `head_dead`)이 있고, 고르는 것은 `rig.ts`가 합니다. 표정 시트는 머리 6개(3 × 2) 한 장이고 참고 그림은 그 뼈대의 몸 그림입니다. 문구는 원작 `docs/art_prompts/knights_faces.md`와 같습니다.

손으로 맞춘 값은 `art/rigs/faces.json`에 있습니다. 빛 ★3 · 자연 ★3은 자동 맞춤이 어긋나 크기 · 자리를 적었고, 자연 ★3의 `attack`은 얼룩이 남아 뺐습니다 (모두 59장).

| 뼈대 | 표정 시트 | 작업 |
|---|---|---|
| `k_lightning` | asset_TAe6qmgU8urVYLJ7xQKoLGu6 | job_wNNsyEeH9kSahfrLpmfn2taF |
| `k_lightning_3` | asset_Zv3yb5kkXReZY8R4VugYEUv8 | job_5tqmWKtWVKUaU4TEpexaAeiX |
| `k_nature` | asset_w58s1AdGCFRDh5npRZHpf7or | job_QNRKvNz8PkvyRZqvcMRGczd3 |
| `k_nature_3` | asset_xYyeU6yJSJJuNELXWmJPLGkv | job_GNUYDBJGWApTc4vqk5SGd8m8 |
| `k_poison` | asset_CBNGT2DLNMByT5zy1ZPxQRJi | job_i4jgpKX7UJ64NipFpiXYKrix |
| `k_poison_3` | asset_YQqNSVyVRBfR285JfHjYBM94 | job_qLyNo7Gpt7VT2DA1GYuEthB7 |
| `k_gravity` | asset_CgVENYUYYpMG24Pmj8kH1sKe | job_SEtvTUewCG7qJrkL2VCUFef2 |
| `k_gravity_3` | asset_zwdkKbp7YdsH6b1una5HZa6e | job_PMcCqZjJuqZg5A9CVBDC5MEi |
| `k_light` | asset_mojXyC49xmxwWX38CZL7NU9X | job_QpJTUgzCMgZZ8K4HbH4TkRMa |
| `k_light_3` | asset_vEKZgZNzLnZ1vUvTEbTRSaWT | job_6gXnEKJvbNeV5VirkH69edbp |
| `k_dark` | asset_DSx1qfPMizbG1zBFaypw1Giv | job_TkNsc1nTN1eftwSsKd1szkrL |
| `k_dark_3` | asset_5qKaqpDcgCjsW2rEVXXtMXDT | job_MpCF2dKP6GFzkM3gksbcx2rZ |

### 탑 · 메달 · 응원 그림

참고 그림 없이 뽑았습니다.

| 파일 | 쓰는 곳 | asset |
| --- | --- | --- |
| `public/art/fields/tower.webp` | 도전의 탑 전장 배경 (불투명) | `asset_3rfEPddxm8Dzj8xLL7W5fcRT` |
| `public/art/icons/tower.webp` | 상대 고르기의 탑 문양 | `asset_dLVVzMGxKeidSGb7WEY7rTRt` |
| `public/art/icons/medal_1.webp` | 숙련 동 | `asset_E1FxtmxJrMGJLSawZ29kwdn9` |
| `public/art/icons/medal_2.webp` | 숙련 은 | `asset_AXYfsnbFiP5UH1tZCv19VF8T` |
| `public/art/icons/medal_3.webp` | 숙련 금 | `asset_nvJ5bonG2gvSD8FZECHuTRqN` |
| `public/art/icons/cheer.webp` | 응원 버튼 | `asset_skWNUBJWMetXDqxXqz55Y9N3` |

### 효과 · 기술 연출 · 배경 · 안내 캐릭터 · 소리 (차후 개발 목록을 만든 것)

모두 Scenario. 그림은 위와 같은 모델 · 설정(참고 그림 한 장, 한 장 4 CU), 소리는 `model_elevenlabs-sound-effects-v3` (`promptInfluence` 0.5, 한 개 1~2 CU). 든 크레딧은 모두 202 CU입니다: 효과 그림 96 · 기술 연출 64 · 배경 16 · 안내 캐릭터 12 (쓰지 않은 첫 시안 한 장 포함) · 소리 14. 다시 뽑은 것은 안내 캐릭터 한 번뿐입니다.

참고 그림은 원작 효과 그림(`fire_bolt` · `fire_pillar` · `fire_ring` · `fire_burst` · `ult_phoenix`)과 `tower.webp`를 Scenario에 올린 것입니다: bolt `asset_CLk9c8SMb5cJW8oX8hijMMQa` · pillar `asset_KNPfnqKJK3GPZ1YU3f1o7TmT` · ring `asset_fQpZhkaATPkcgDukWHqKuktX` · burst `asset_R6PS3u6KD7vNZa6EgYuWYfPs` · 기술 `asset_9618YjHaUEgE8f5Jt9VuLwP8` · 배경 `asset_Y1qkdfAG8oQvRKeDDVDa4bCS`.

프롬프트 틀:

- 효과: `2D game visual effect sprite, a single [원소] [bolt · pillar · ring · burst 모양], [그 원소의 색과 재질]. Painterly glowing game VFX, same art style, same rendering and same level of detail as the reference image, one isolated effect, bright saturated colors, soft glow, transparent background, centered, no text, no character, no ground, no shadow`
- 기술 연출: `2D game ultimate skill effect sprite, [기술 이름을 옮긴 말]: [모양]. ` + 효과와 같은 끝 (`no face, no human character` 추가)
- 배경: `2D fantasy game battle background, same painterly art style, same camera angle and same composition as the reference image: [장소]. Upper third: [먼 풍경]. Lower two thirds: a wide, flat, empty [바닥] floor, nothing standing on the floor. No characters, no people, no text, no logos, no UI` (background `opaque`)
- 안내 캐릭터: `cute 2D game guide mascot, same art style as the reference image but a completely new original creature, not a human: a small plump round elemental spirit animal, like a fluffy baby owl mixed with a fox cub, cream and apricot fur, amber eyes, leaf-shaped ears with green tips, a tail split into four tufts coloured red, blue, green and gold, a four-colour gem on its chest, tiny round glasses, a teal neckerchief, holding up a small wooden pointer stick. Full body, transparent background, centered, no text, no weapon, no ground shadow` (참고: 새 기사 그림. `cheer`는 `point`를 참고 그림으로 "both paws raised, eyes closed in a big smile")
- 소리: 영어 한 문장 (`Fantasy game [원소] spell cast: [소리 묘사], punchy, no voice` · `Short triumphant fantasy victory fanfare jingle ...`). 받은 뒤 `ffmpeg`로 가장 큰 소리를 −1.5 dB에 맞추고 모노 64kbps로 다시 묶었습니다.

효과 그림 `public/art/fx/<원소>_<종류>.webp` (원본 이름 `<원소>_<종류>.png`):

| 원소 | bolt | pillar | ring | burst |
| --- | --- | --- | --- | --- |
| `lightning` | `asset_C5kkUeUbgFvB9CWSTgqnNNS1` | `asset_vUqbscJRSkZbzB7J3fKQxuYk` | `asset_t4Z2KtcgVaxpbFnvgbXCPYXz` | `asset_2DCz1sRzYE9SA5YVCTCKQBH7` |
| `nature` | `asset_wpmquAvN7dxkhGCDSomARySR` | `asset_c5mKQuzfwaKknUyQV7SqRjhH` | `asset_HsnrvwZGati5NiuUdZDsrHtm` | `asset_M3XTpbhTXHDfwgSiqZ94KwNb` |
| `poison` | `asset_uXpBdRao4bk6CoFRqBtqNA8e` | `asset_CctH4XgMnLxAxLfXhqEUUbwu` | `asset_1iezbXeEtmHaFrt21xeMYch5` | `asset_uRm3g6U4JrPPBouuVwFcpG6o` |
| `gravity` | `asset_CWKvcAVzjGgofx55caVxHdri` | `asset_gC4XcjSPCCp7zod9W4oUMwEF` | `asset_JHpQt3MRf6NC2HS8UFBR9tYC` | `asset_NU62Y83M66y2tL7MMQ625V1d` |
| `light` | `asset_bznTaXniW5FMyS2FzaTVJihK` | `asset_rFgc1e8rGXrouaNpXKvJxrdH` | `asset_dpN5cLF8g3nwdjFxPbexbQgN` | `asset_quHvqBJpmipUedsRmahBjf2U` |
| `dark` | `asset_hzTZXooENRZwshp5B8QqiB7x` | `asset_EYEoXQVYVhi5LoV7hbfchEjo` | `asset_ipNdyTo7ce1PC2NKzSAUQwYy` | `asset_FA3QsJ6BE2TMTtyG1KZ8jpcP` |

기술 연출 그림 `public/art/skill/<유닛>.webp` (이 가운데 `k_nature` · `k_poison` · `k_gravity` · `k_light` · `k_dark` · `b_serpent` · `b_dragon` · `b_giant` · `b_guardian` 은 2026-12-29 에 각성 그림 `<유닛>_4.webp` 가 됐습니다):

| 유닛 | 기술 (각성) | 그림 | 원본 이름 | asset |
| --- | --- | --- | --- | --- |
| `k_lightning` | 연쇄 번개 (뇌신 강림) | 달리는 번개 늑대 | `sk_lightning.png` | `asset_xHQMGmzh44j4wqJ8tQxXPBFo` |
| `k_nature` | 덩굴 화살 (숲의 분노) | 가시 덩굴과 큰 꽃 | `sk_nature.png` | `asset_4rXsknc5fhmMG8XkJc5iwMCe` |
| `k_poison` | 독안개 (맹독의 늪) | 독 늪에서 솟는 뱀 | `sk_poison.png` | `asset_s26uoRyBVPQE2wDPQu7AsY6x` |
| `k_gravity` | 중력장 (블랙홀) | 바위를 삼키는 검은 구멍 | `sk_gravity.png` | `asset_j5zAjA5MD3GZ2L8uJFApmzbb` |
| `k_light` | 빛의 가호 (여명) | 날개 달린 해 | `sk_light.png` | `asset_MHtguot5qRyTaMtXGnQZpDFd` |
| `k_dark` | 그림자 베기 (월식) | 월식과 초승달 베기 | `sk_dark.png` | `asset_XFatVHuM7LwEyy9kYynmCHTs` |
| `b_slime` | 몸통 박치기 | 왕관 모양 젤리 물결 | `b_slime.png` | `asset_PcCxKL84gwF2eAdrNnyJ8hN6` |
| `b_treant` | 뿌리 묶기 | 오므라드는 고목 뿌리 | `b_roots.png` | `asset_tC3SRpuTZqr1f1oe12WJVfXt` |
| `b_serpent` | 독 뱉기 | 옆으로 퍼지는 독 숨결 | `b_venom.png` | `asset_gd2TYMVod1QxtYKbRddfvP7T` |
| `b_sphinx` | 태양 광선 | 해에서 내리꽂는 광선 | `b_sun.png` | `asset_jrPYS4Xk8HVGNkMekCENn7KH` |
| `b_dragon` | 서리 숨결 | 눈보라 소용돌이 | `b_blizzard.png` | `asset_Tydkt4FRByUvftVzTLW2ktZL` |
| `b_fallen` | 타락의 일격 | 내리꽂는 그림자 대검 | `b_ruin.png` | `asset_yEwrAKcPzMnV95Ce9eYySFE7` |
| `b_tower` | 내려찍기 | 룬이 새겨진 돌 주먹 | `b_tower.png` | `asset_7HZV7aFZzHZc26pzfZvP7QJq` |
| `b_giant` | 방전 | 번개가 이어진 결정 폭풍 | `b_crystal.png` | `asset_b2gc635Q9o4fgVV6CyGiD8by` |
| `b_guardian` | 수호의 빛 | 빛의 둥근 보호막 | `b_sanct.png` | `asset_Ej7K6rtCG4kaeS89hiuvVF9c` |
| `b_sky` | 추락 | 구름 고리에서 떨어지는 별빛 창 | `b_sky.png` | `asset_Zdrw4dsiUJUnFZGQm8cEZEMn` |

배경 · 안내 캐릭터:

| 파일 | 쓰는 곳 | 원본 이름 | asset |
| --- | --- | --- | --- |
| `public/art/fields/arena.webp` | 랜덤 상대 · 상대 고르기 (돌 경기장, 낮) | `f_arena.png` | `asset_nVppfpp4ykVKBDR1uAQsaMU9` |
| `public/art/fields/dusk.webp` | AI 어려움 (해 질 녘 유적) | `f_dusk.png` | `asset_W8WcXt5jCafbJEhVGNZ1pEBz` |
| `public/art/fields/tower_2.webp` | 도전의 탑 4~6단계 (얼음 전당) | `f_tower_2.png` | `asset_oDaaZzAXeYCwBmDnho35F9yp` |
| `public/art/fields/tower_3.webp` | 도전의 탑 13~15단계 (새벽의 꼭대기) | `f_tower_3.png` | `asset_JnDYwWuLJWFiq7fAU9TPJGyo` |
| `public/art/guide/point.webp` | 연습 판 말풍선 옆 | `guide2.png` | `asset_GgUXrQ8Uo87TS7d6QXHbXFAx` |
| `public/art/guide/cheer.webp` | "연습 끝!" 창 | `guide_cheer.png` | `asset_MQqzAftKoaBsoSJ4hCNaW4Xz` |
| (쓰지 않음) | 안내 캐릭터 첫 시안 — 사람 아이 모습이라 기사들과 헷갈려 동물 정령으로 다시 뽑음 | `guide.png` | `asset_HD8DPqz8gGz5yhDdSrZ5hagV` |

소리 `public/sfx/<이름>.mp3`:

| 이름 | 나는 때 | 길이 | CU | asset | 없을 때 대신 |
| --- | --- | --- | --- | --- | --- |
| `vs_search` | 대결 시작을 눌러 맞대결 화면이 뜰 때 | 2.0초 | 1 | `asset_y2VLZjPpGj12jUjFVM6VypTa` | (없음) |
| `vs_hit` | 상대가 정해져 VS가 뜰 때 | 1.5초 | 1 | `asset_hvXTPTg89fRzjhFXKXZh8qmh` | `boss_appear` |
| `win` | 판을 이겼을 때 (연습 판 포함) | 4.0초 | 2 | `asset_4k82o34HuXhS5DJhdhwzf7ey` | `job_up` |
| `lose` | 판을 졌을 때 | 3.5초 | 2 | `asset_XCweeJQUBsyDJmrfgBNUyUTq` | (없음) |
| `draw` | 판을 비겼을 때 | 2.5초 | 1 | `asset_amEU1i4hNuzWce2npqJZc6ZX` | (없음) |
| `unit_get` | 새 유닛을 골라 얻었을 때 | 2.5초 | 1 | `asset_v51r7j7B4w8EQMJ2vSyhVrqh` | `levelup` |
| `skill_lightning` | 번개 유닛의 기술 | 1.2초 | 1 | `asset_ftYxrRapaMd6BHXzeuaMKQfQ` | `skill_wind` |
| `skill_nature` | 자연 유닛의 기술 | 1.2초 | 1 | `asset_RHPM6pGKKzG1UQpEvu9H3UEz` | `skill_earth` |
| `skill_poison` | 독 유닛의 기술 | 1.2초 | 1 | `asset_chBsLAQFZWHpo1k7H5NQwdVS` | `skill_water` |
| `skill_gravity` | 중력 유닛의 기술 | 1.2초 | 1 | `asset_fgvMtuoyWD1rMq3WViGLtBYY` | `skill_earth` |
| `skill_light` | 빛 유닛의 기술 | 1.2초 | 1 | `asset_XH67FvMu5X5LLEery8bH9u63` | `skill_water` |
| `skill_dark` | 어둠 유닛의 기술 | 1.2초 | 1 | `asset_fQdTvvGLz8Dh8dCJoXZh8npV` | `skill_fire` |

소리는 길이와 크기만 재서 확인했습니다 (귀로 들어 보지는 못했습니다). 마음에 들지 않는 것은 같은 이름의 파일만 바꾸면 됩니다.

### 각성 기술 그림 · 초원 · 유닛마다의 기술 소리 · 안내 목소리 (2026-12-29)

주인 요청: 차후 개발에 남아 있던 것을 다 만들되, 엘리멘탈 게임들이 이미 가진 것으로 되는 것은 그것을 쓴다. 엘리멘탈 소환사의 몫까지 모두 **101 CU** (이 게임 그림 28 · 목소리 14 · 두 게임이 같이 쓰는 생물 소리 27, 소환사의 수호 거신 8 · 뽑기 소리 4 · 기사 목소리 20). 다시 뽑은 것은 목소리 시험 한 줄 (말투 지시 `<...>` 를 소리 내어 읽어서 버림, 1 CU) 뿐이다.

**각성 (★4) 기술 그림 20장** — `public/art/skill/<유닛>_4.webp`. 없으면 기본 기술 그림 (`<유닛>.webp`) 을 크게.

- 이미 있던 13장이 각성 기술의 이름과 맞아 그대로 각성 그림이 됐다: 원작 궁극기 넷 (피닉스 강림 · 대해일 · 천공의 회오리 · 대지의 분노 — idle 의 `ult_*`, 복사하지 않음) 과 이 게임의 아홉 (`k_gravity` 블랙홀 · `k_dark` 월식 · `k_light` 여명 · `k_poison` 맹독의 늪 · `k_nature` 숲의 분노 · `b_dragon` · `b_giant` · `b_guardian` · `b_serpent`).
- 그 13종의 **기본** 기술 그림은 가진 효과 그림을 겹쳐 만들었다 (0 CU): `scripts/make-basic-skill.py` — 키우기 `fx`, 이 게임 `fx`, 엘리멘탈 나이츠의 `fire_blade` · `wind_cross`.
- 새로 그린 일곱 (한 장 4 CU, 참고 그림 = 그 유닛의 기본 기술 그림, 다시 그린 것 없음). 프롬프트는 위 '기술 연출' 틀에 각성 기술의 이름과 모양:

| 유닛 | 그림 | asset |
| --- | --- | --- |
| `k_lightning` | 창끝의 뇌신과 북 다섯 | `asset_4krQPvXm6e9w3APewtap3iXU` |
| `b_slime` | 왕관을 얹은 큰 물결 | `asset_mQGnpiAEicR3Upo5jUxbzDgN` |
| `b_treant` | 룬이 빛나는 큰 뿌리들 | `asset_ny4aetJR8ZCpExduBPZRpGbo` |
| `b_sphinx` | 해에서 내리꽂는 광선 다섯 | `asset_UzphHPz62XiK2U1HRYxZRogr` |
| `b_fallen` | 붉은 십자 베기와 대검 | `asset_1jNVwcpuYdrySCidcotSZXVV` |
| `b_tower` | 땅에서 솟는 탑과 룬 고리 | `asset_NgMANru8a1LnhjxnTEVLSpWa` |
| `b_sky` | 별구름에서 쏟아지는 결정 창 | `asset_35gBAUgQGrfiqvmbrUjrduWe` |

**전장** (0 CU) — `meadow.webp` (AI 쉬움): 키우기 1지역의 하늘 · 나무 + 버섯 던전의 돌바닥 (`scripts/make-meadow.py`). 탑의 7~9 · 10~12 · 16단계부터는 엘리멘탈 소환사의 전투 배경 `games/hsummon/public/art/ui/bg_{8,9,10}.webp` 를 빌린다 (복사하지 않음). 이 셋은 밝아서 조금 어둡게 그리고, 기술 그림도 빛 더하기 대신 그대로 얹는다 (`BRIGHT_BG`).

**유닛마다의 기술 소리 53개** — `sk_<캐릭터>.mp3`. 듀얼의 20종은 `public/sfx`, 소환사에만 나오는 33종은 `games/hsummon/public/sfx`. 소환사는 두 곳을 다 읽는다. 속성 소리 (키우기 · 이 게임 · 소환사) + 무기 · 발소리 (`games/ebell/src/art/sfx`) + 엘리멘탈 나이츠의 소리를 겹치고, 생물 소리 27개만 새로 만들었다 (`model_elevenlabs-sound-effects-v3`, 1초, `promptInfluence` 0.5, 한 개 1 CU). 어느 소리에 무엇을 겹쳤는지는 `scripts/make-skill-sfx.py` 의 `R`. 1초 이하 · 모노 64 kbps · 가장 큰 0.1초의 크기 약 -17 dBFS · 최고 -3 dBFS 이하 (전의 원소 소리보다 크지 않다), 5 kHz 위를 눌러 자동 전투에서 덜 피곤하게.

프롬프트 틀: `Short cute fantasy game creature skill sound: [모양], punchy. No human voice, no music.`

| 소리 | 쓰는 캐릭터 | asset |
| --- | --- | --- |
| `slime` | 킹 슬라임 · 슬라임 · 용암 슬라임 | `asset_tVTUNdtL19LN3vdp6QdcmsZ7` |
| `dragon` | 서리 드래곤 | `asset_ZFDbvd6RPqwWCY7sQHoNdCds` |
| `snake` | 지하 호수의 대뱀 | `asset_7pNiwHtDTT85Tbv4jRbVRN8m` |
| `growl` | 태양 스핑크스 | `asset_pQqmjW1jq6ePiomkMENXNd9j` |
| `tree` | 고목 트렌트 · 나무 정령 | `asset_Ebm3kozFAgU4rtKFVmVJ2K61` |
| `roar` | 타락한 원소 기사 | `asset_RcVMntzpZnchPYhb3K8pEuXo` |
| `crystal` | 거인 · 천공의 군주 · 결정의 그림자 · 프리즘 골렘 | `asset_kt3TnQnjVEUF6JMZZB1QwGyF` |
| `tentacle` | 크라켄 · 전기 해파리 | `asset_w4W4Fj3oJn398gc6a9hQ1AkL` |
| `bloom` | 정원의 여왕 · 꽃 요정 | `asset_jvYErZVsoYHMQkZXMNWi5scc` |
| `bee` | 꽃벌 | `asset_8UmRD3PJ8LkicgeAkEjoWix9` |
| `spore` | 버섯 요정 | `asset_fKbctbsWCCoHKb1hDq52kwqs` |
| `boar` | 멧돼지 | `asset_jVz1eeuZbD7tprk46EpqCTh5` |
| `bat` | 박쥐 | `asset_zmYfTcxFzAVn7nrzDVa2kwne` |
| `web` | 동굴 거미 | `asset_izT9kDMVEAo7BZUiL6p5PVzs` |
| `bubble` | 거품 소라게 · 가시 복어 | `asset_CuCcz2PL2RCtFLQ6FtTokQuc` |
| `sand` | 모래 도마뱀 | `asset_TkUpntta1haa4vy9Qd7mwgSN` |
| `wrap` | 미라 | `asset_iJ7ggDjas2CejmSRpw5epVnT` |
| `wolf` | 눈 늑대 | `asset_BZtHKxM3JvtCg3ayxa1UBQNK` |
| `ice` | 서리 드래곤 · 얼음 골렘 | `asset_LHavF7WuFJ8YWDgA9ANmbDtB` |
| `snowball` | 설인 | `asset_VzP9TUHnwiMS45Sj7RPGcCqc` |
| `flame` | 화염 도마뱀 | `asset_HHk66nzeB4VeXPLZzJpi6NtF` |
| `imp` | 불꽃 임프 | `asset_W5NkH3aYr3YhcFGgUSDtxDwo` |
| `doll` | 마법 인형 | `asset_AUa9q2BmFZs7edXWh111WsKh` |
| `crow` | 그림자 까마귀 | `asset_6D32cdLSGY1ZeruHW1yPQhmK` |
| `chime` | 빛 사슴 | `asset_4MUbYMm1Dn6zB5j9CbqZLW7J` |
| `wisp` | 중력 위습 | `asset_v31Xv9cyG3oSsvYriUdbj9WL` |
| `hop` | 뿔토끼 | `asset_ZGjAdf4XZbJRM1hkXwbKLsdP` |

**안내 캐릭터의 목소리 13줄** — `public/voice/<줄>.mp3` (`model_google-gemini-3-8-flash-tts`, 기본 목소리 `Leda`, `ko-KR`, 한 줄 1 CU). 말풍선의 글에서 숫자 · 기호를 뺀 짧은 말. 말투 지시를 `<...>` 로 붙이면 그것까지 읽으므로 글만 넣는다. `scripts/import-voice.py` 가 앞뒤를 자르고 크기를 맞춘다.

| 줄 | 말 | asset |
| --- | --- | --- |
| `summon` | 소환을 눌러 유닛을 불러요! | `asset_LitTGp7M3Lk4C7vknvimU5s8` |
| `again` | 한 번 더! 같은 유닛이 또 나오면 합칠 수 있어요. | `asset_rssgjiZmCQgB5wVAd2DYeNs9` |
| `merge` | 같은 유닛을 끌어서 겹쳐요. 합치면 별이 오르고 더 강해져요! | `asset_Ny97gjcTEiNcTnQ5Ym63jsZq` |
| `more_pair` | 또 같은 유닛이 나왔어요. 끌어서 합쳐요! | `asset_ebbWghrgx1T22uWxXLsMxkTS` |
| `more` | 마나가 남았어요. 다 쓸 때까지 소환해요. | `asset_dAZuxX1cxK7EX8BzuFKfH2Rz` |
| `place` | 끌어서 자리를 잡아요. 오른쪽 줄이 상대와 맞닿는 앞줄! 튼튼한 유닛은 앞에, 쏘는 유닛은 뒤에 두세요. | `asset_NUPd2TjH4ACixLnHyJSoYiZT` |
| `edge` | 내 카드의 위쪽 화살표는 상대 덱에 유리, 아래쪽 화살표는 불리하다는 뜻이에요. 유리한 원소를 치면 피해가 커져요! | `asset_ZbNcBeY4iLiwwGDiihEaDpZP` |
| `ready` | 준비 끝! 준비 완료를 누르면 전투가 시작돼요. | `asset_4YTXafqzmBwww37Ez8tkMXq8` |
| `cheer` | 응원을 눌러 보세요! 내 유닛이 회복하고 기술이 빨리 차요. | `asset_dxiE84XptdQPU7YoTqGb7SqP` |
| `watch` | 전투는 저절로 흘러가요. 잘 지켜보세요! | `asset_RePJkfMnybMec1fgTcvaCVx7` |
| `cheered` | 잘했어요! 상대를 모두 쓰러뜨리면 라운드 승리! | `asset_2SUpMWbCj6UU9Wn4zJBuByG3` |
| `end_win` | 연습 끝! 첫 라운드 승리예요! | `asset_ZhCCzzGibB3PGDdXr49pPnLC` |
| `end` | 연습 끝! 이제 실력을 보여 줄 차례예요! | `asset_J1e71E384WsE4sVCYG8ptFsH` |

소리와 목소리는 길이 · 크기 · 잘림만 재서 확인했다 (귀로 들어 보지는 못했다). 마음에 들지 않는 것은 그 파일만 바꾸거나 지우면 된다: `sk_*` 를 지우면 원소 소리가, 목소리를 지우면 글만 남는다.

카드 · 목록용 대표 그림 `b_fallen_face` · `b_treant_face` · `b_serpent_face` · `b_dragon_face` (.webp): 키우기의 몬스터 그림(`games/idle/public/art/mobs`)을 빈 여백만 잘라 낸 것입니다 (새로 생성하지 않음). 원본은 한쪽에 여백이 있어 카드에서 치우쳐 보였습니다. 원작 기사 넷의 `k_fire_face` · `k_water_face` · `k_wind_face` · `k_earth_face` 도 같은 방법으로 키우기의 기사 그림(`games/idle/public/art/knights`)에서 만든 것입니다 (`games/hsummon/scripts/make-trim.py`). 전투 그림(뼈대)은 그대로입니다.
