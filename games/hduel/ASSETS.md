# 엘리멘탈 듀얼 그림 · 소리

유닛 그림은 `src/board/looks.ts`가 고릅니다. 원작(엘리멘탈 나이츠) 그림은 복사하지 않고 `games/idle/public`의 것을 빌드 때 가져옵니다.

## 어디에 무엇이 있나

| 종류 | 위치 | 모양 |
| --- | --- | --- |
| 유닛 그림 (이 게임 것, 51장) | `public/art/units/<유닛 id>_<★>.webp`, 대표 그림 `<유닛 id>_face.webp` | 256px WebP, 오른쪽을 보는 옆모습, 투명 배경, 발이 아래 선 |
| 새 기사 여섯의 뼈대 (12장) | `public/art/rigs/<키>.webp` + `src/data/rigs.gen.json` | 부위를 한 장에 모은 그림. 키 `k_<원소>` = ★1 · ★2, `k_<원소>_3` = ★3 |
| 뼈대 원본 | `art/rigs/side/` (몸, 높이 256px) · `weapons/` · `specs/<키>.json` (자르는 선) · `faces/<키>/head_*.png` · `faces.json` | `art/rigs/out/`은 만들 때 생기는 폴더 (git 제외) |
| 아이콘 (12장) | `public/art/icons/` — `el_<원소>.webp` 여섯 (96px), `tower` · `cheer` · `medal_1~3` · `replay` (엘리멘탈 소환사의 `auto.webp` 와 같은 그림) | WebP |
| 도전의 탑 배경 | `public/art/fields/tower.webp` | 1024px, 불투명 |
| 원작 기사 넷의 뼈대 (★1~★3) | `games/idle/public/art/rigs/{fire,water,wind,earth}*.webp` | 뼈대 코드는 `games/idle/src/battle/rig.ts` |
| 층 보스 여섯의 ★3 | `games/idle/public/art/mobs/{king_slime,old_treant,lake_serpent,sphinx,frost_dragon,fallen_knight}.webp` | |
| 아이콘 · 기술 아이콘 · 기사 얼굴 · 효과 · 전장 배경 | `games/idle/public/art/{icons,skills,knights,fx,fields}` (전장은 `2_far` · `2_ground`) | 화면 틀 · 버튼은 그림이 아니라 크림 스킨 CSS (`games/idle/src/skin/skin.css`) |
| 효과음 | `games/idle/public/sfx/*.mp3` | |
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
- 새 원소 여섯의 기술 · 타격 효과는 원작 4원소 효과 그림을 빌려 그 원소의 색을 입힙니다 (`looks.ts`의 `FX_ELEM`, 색은 `fx.ts`의 `TONE`): 번개 → 바람, 자연 → 땅, 독 → 물, 중력 → 땅, 빛 → 물, 어둠 → 불. 알갱이 · 빛기둥 · 번개 줄기는 그림 없이 코드로 그립니다 (`hd:*`).

## 만드는 법

새 그림은 주인이 Scenario로 만듭니다 (크레딧이 듭니다. 요청 없이 뽑지 않습니다). 스크립트는 `games/hduel`에서 돌리고 Python + Pillow가 필요합니다. `<ek>`는 원작 저장소 `elemental-knights` 폴더이고 읽기만 합니다.

| 스크립트 | 하는 일 |
| --- | --- |
| `python scripts/make-art.py <PNG 폴더>` | Scenario의 1024px PNG → `public/art/units` 256px WebP. 원본 이름 `<유닛>_<별>.png`, 대표 그림은 `front_<유닛>.png` |
| `python scripts/copy-art.py <ek>` | 원작 `game/art/{tower,wboss,raid}/boss_side.png` → `b_tower_3` · `b_giant_3` · `b_guardian_3.webp` |
| `python scripts/prep-rig-art.py <ek> <PNG 폴더>` | 뼈대용 1024px PNG (`body_k_<원소>_2|3.png`, `weapon_k_<원소>_2|3.png`) → `art/rigs/side` · `art/rigs/weapons` |
| `python scripts/make-rigs.py <ek> [키 ...]` | `art/rigs/specs/*.json`대로 잘라 `public/art/rigs/<키>.webp` + `src/data/rigs.gen.json`. 원작 `tools/gen/rig_cut.py`를 씀 |
| `python scripts/make-faces.py <ek> <시트 폴더> [키 ...]` | 표정 시트 `<키>_1.png`에서 달라진 눈 · 입만 `head.png`에 옮겨 `art/rigs/faces/<키>/`에 둠. 그다음 `make-rigs.py`를 다시 돌림 |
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
