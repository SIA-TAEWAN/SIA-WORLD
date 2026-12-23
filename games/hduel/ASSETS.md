# 해피듀얼 그림 목록

유닛 그림은 `src/board/looks.ts`가 고릅니다. `public/art/units/<유닛 id>_<★>.webp` 파일을 넣으면 코드 수정 없이 그 유닛 · 단계의 그림으로 씁니다 (256px WebP, 오른쪽을 보는 옆모습, 투명 배경, 발이 바닥). 얼굴 카드는 `<유닛 id>_face.webp`가 있으면 그것을, 없으면 ★3 그림을 씁니다.

## 지금 쓰는 그림

| 유닛 | 그림 | 나온 곳 |
| --- | --- | --- |
| 불 · 물 · 바람 · 땅 기사 (`k_fire` `k_water` `k_wind` `k_earth`) | 기사 뼈대 (★1~★3 = 1차 · 2차 · 3차 전직), ★4 각성은 새로 그린 그림 | `games/idle/public/art/rigs` (빌드 때 가져옴) |
| 번개 · 자연 · 독 · 중력 · 빛 · 어둠 기사 | 새로 만든 뼈대 (★1~★3, `public/art/rigs`), ★4 각성 그림 + 대표 그림 (`public/art/units`) | Scenario (아래 표 · '새 기사 여섯의 뼈대') |
| 킹 슬라임 · 고목 트렌트 · 심연의 바다뱀 · 사막의 스핑크스 · 화염 드래곤 · 타락한 기사 | ★3 = 원작 보스 그림, ★1 · ★2 · ★4 는 새로 그린 그림 | `games/idle/public/art/mobs` |
| 천공의 군주 (`b_sky`) | 새로 그린 옆모습 ★1~★4 + 대표 그림 | Scenario (아래 표) |
| 탑의 지배자 · 대지의 거신 · 정령성의 수호 거신 | `public/art/units/b_tower_3.webp` `b_giant_3.webp` `b_guardian_3.webp` | 원작 `game/art/{tower,wboss,raid}/boss_side.png` → `scripts/copy-art.py` |
| 화면 틀 · 아이콘 · 기술 아이콘 · 효과 · 전장 배경 · 글꼴 · 효과음 | — | `games/idle/public` (빌드 때 가져옴) |
| 로비 카드 `shared/images/card-hduel.png` · `.webp` | 위 그림을 모아 만든 것 (새로 뽑지 않음) | — |

## Scenario로 뽑은 그림 (66장 = 옆모습 59 + 대표 7, 2026-12-23)

- 모델 `model_openai-gpt-image-2-5-sunburst`, 1024×1024, quality `medium`, background `transparent`, 한 장에 4 CU (모두 264 CU, 다시 뽑은 것 없음). 프로젝트 ‘시아월드’.
- 원본 1024px PNG는 저장소에 두지 않습니다 (한 장 1~2 MB). 아래 asset id로 Scenario에서 다시 받아 `python scripts/make-art.py <PNG 폴더>` 로 256px WebP를 만듭니다 (이름: `<유닛>_<별>.png`, 대표 그림은 `front_<유닛>.png`). 프롬프트 전문은 Scenario의 각 asset에 남아 있습니다.
- 프롬프트 틀 (끝은 모두 `smooth clean lineart, soft cel shading, bright saturated colors, full body, transparent background, centered, no text, no ground shadow`):
  - 기사 옆모습: `cute 2D game character, super deformed chibi, 2 heads tall, very big head, short small body, short stubby arms and legs, the same character as the reference image (same face, same hair) redrawn in a strict full side profile view facing right, only one eye visible, [단계 모습], holding [무기] upright in the near hand in front of the body, legs slightly apart front and back with both boots visible on the same ground line`
  - 보스 옆모습: `cute 2D game (boss) monster, chibi proportions, same art style and same colors as the reference image, the creature in the reference image as/in [단계 모습], side view facing right`
- 전투에서 놓는 크기는 `src/board/looks.ts`의 `lookOf` (기사 0.9 · 0.95 · 1.05 · 1.3, 보스 0.7 · 0.85 · 1 · 1.25).
- 새 기사 6종의 ★1~★3 옆모습(`k_<원소>_1~3.webp`)은 뼈대로 바뀌어 지금은 게임에 들어 있지 않습니다 (아래 '새 기사 여섯의 뼈대'). 표의 그 줄은 기록으로 남겨 둡니다.

| 파일 | Scenario asset id | 참고 그림 | 모습 |
| --- | --- | --- | --- |
| `k_lightning_face.webp` | `asset_qkxi1hvM8FdSmHP3oQ4CW18v` | 원작 기사 그림 2장 (asset_kson47xM6hVrRzixcETWm7vZ, asset_2Qn93ANPyu9ZYopkR2X6M92y) | 대표 그림 (비스듬한 앞모습): 남 · 뾰족한 금발 · 남색+노랑 갑옷 · 번개 망토 · 금빛 투창 |
| `k_nature_face.webp` | `asset_PrjKv4oxSAiSgdPePuDjuX62` | 원작 기사 그림 2장 (asset_kson47xM6hVrRzixcETWm7vZ, asset_2Qn93ANPyu9ZYopkR2X6M92y) | 대표 그림 (비스듬한 앞모습): 여 · 땋은 연두 머리 · 잎 망토 · 덩굴 활 |
| `k_poison_face.webp` | `asset_LBYi4KT5Jv7eAQMcmAwGLKRr` | 원작 기사 그림 2장 (asset_kson47xM6hVrRzixcETWm7vZ, asset_2Qn93ANPyu9ZYopkR2X6M92y) | 대표 그림 (비스듬한 앞모습): 여 · 짧은 보라 머리 · 두건 · 초록 날 단검 둘 |
| `k_gravity_face.webp` | `asset_kY1TUtCbDDU2GUFvtFLH4fUk` | 원작 기사 그림 2장 (asset_kson47xM6hVrRzixcETWm7vZ, asset_2Qn93ANPyu9ZYopkR2X6M92y) | 대표 그림 (비스듬한 앞모습): 남 · 짙은 남색 머리 · 무거운 갑옷 · 철퇴 · 떠 있는 돌 |
| `k_light_face.webp` | `asset_5Tn4QErCQahcLVkYxKNtGt6M` | 원작 기사 그림 2장 (asset_kson47xM6hVrRzixcETWm7vZ, asset_2Qn93ANPyu9ZYopkR2X6M92y) | 대표 그림 (비스듬한 앞모습): 여 · 물결치는 금발 · 흰색+금 갑옷 · 작은 날개 · 지팡이 창 |
| `k_dark_face.webp` | `asset_RCXSggDnRdWvSWRwisQFkSnn` | 원작 기사 그림 2장 (asset_kson47xM6hVrRzixcETWm7vZ, asset_2Qn93ANPyu9ZYopkR2X6M92y) | 대표 그림 (비스듬한 앞모습): 남 · 은발 · 검정+보라 갑옷 · 찢긴 망토 · 큰 낫 |
| `b_sky_face.webp` | `asset_sfqjjb4PzGHw9c7voLuZe2cp` | 타락한 기사 · 서리 드래곤 (asset_hPCo65K3Wh9GfDumfHE4CvWr, asset_t45fa5HJkRkdjQwsf3f82w2S) | 대표 그림 (비스듬한 앞모습): 떠 있는 흰색+남색 옷의 군주 · 깨진 결정 왕관 · 중력 고리 |
| `k_fire_4.webp` | `asset_mHMN8pGLcsNX1nGo2inGnXb8` | `asset_dvui5UxRYdyVPPzkSZM1MjRU` | ★4 각성: 원소 날개 · 후광 · 빛나는 무기 |
| `k_water_4.webp` | `asset_HjekPeLSD2QTCD7hxQsnC4ph` | `asset_mvu8iR4MrK28Nqjmg8XC24j3` | ★4 각성: 원소 날개 · 후광 · 빛나는 무기 |
| `k_wind_4.webp` | `asset_jivWk2DTtLmw6fMU3VMgMvYe` | `asset_aVfXrnjN5vKaVPgMNBkYSJR2` | ★4 각성: 원소 날개 · 후광 · 빛나는 무기 |
| `k_earth_4.webp` | `asset_37JZoLBpyFhtvj2MjAqT9qYe` | `asset_eL8gJ8bERvM7jpzYK6BhxoCs` | ★4 각성: 원소 날개 · 후광 · 빛나는 무기 |
| `b_slime_1.webp` | `asset_YwLAkhun9oFd2ekCRFJXfbzM` | `asset_LMmYpa4YPwXVfG7iEsSYpbCt` | ★1 어린 모습: 작고 둥글게, 장식 거의 없음 |
| `b_slime_2.webp` | `asset_U6wE87eWxXAyvKWfSUcKaHv6` | `asset_LMmYpa4YPwXVfG7iEsSYpbCt` | ★2 자란 모습: 원작보다 조금 작고 단순하게 |
| `b_slime_4.webp` | `asset_9HPiHfNjRyJQpQ8GaTYZ787W` | `asset_LMmYpa4YPwXVfG7iEsSYpbCt` | ★4 각성: 왕관 · 갑옷 · 원소 기운 |
| `b_treant_1.webp` | `asset_nQfDphcJ8PquHsPTw3pYJCAf` | `asset_GqbF4hsv3CRneSgUN4ggbTey` | ★1 어린 모습: 작고 둥글게, 장식 거의 없음 |
| `b_treant_2.webp` | `asset_ztQeggzZ6c1c67U3BvpSsDYK` | `asset_GqbF4hsv3CRneSgUN4ggbTey` | ★2 자란 모습: 원작보다 조금 작고 단순하게 |
| `b_treant_4.webp` | `asset_xCvFx9xFiWQXgpzHXJ92eEBE` | `asset_GqbF4hsv3CRneSgUN4ggbTey` | ★4 각성: 왕관 · 갑옷 · 원소 기운 |
| `b_serpent_1.webp` | `asset_czC4eS7kauDnkWoG6d8U5nrt` | `asset_NccSiZbEx3HUibuoMpcnqU3d` | ★1 어린 모습: 작고 둥글게, 장식 거의 없음 |
| `b_serpent_2.webp` | `asset_QACPTV9FqTt3Ay2gmMeTv7J2` | `asset_NccSiZbEx3HUibuoMpcnqU3d` | ★2 자란 모습: 원작보다 조금 작고 단순하게 |
| `b_serpent_4.webp` | `asset_yHySV9T3ZLYHaskd44k2qXo4` | `asset_NccSiZbEx3HUibuoMpcnqU3d` | ★4 각성: 왕관 · 갑옷 · 원소 기운 |
| `b_sphinx_1.webp` | `asset_PSst65FmqMHqxtkYj4GktPJv` | `asset_7THw6G7wQDqagLbcNvkNR9eQ` | ★1 어린 모습: 작고 둥글게, 장식 거의 없음 |
| `b_sphinx_2.webp` | `asset_X76yXSgWubXuvuvw8ZmDFSib` | `asset_7THw6G7wQDqagLbcNvkNR9eQ` | ★2 자란 모습: 원작보다 조금 작고 단순하게 |
| `b_sphinx_4.webp` | `asset_EdFts6U8dy8AZyyRA6mCbEMD` | `asset_7THw6G7wQDqagLbcNvkNR9eQ` | ★4 각성: 왕관 · 갑옷 · 원소 기운 |
| `b_dragon_1.webp` | `asset_PdPHLfhGYoXs2rMHP16Zdtdj` | `asset_t45fa5HJkRkdjQwsf3f82w2S` | ★1 어린 모습: 작고 둥글게, 장식 거의 없음 |
| `b_dragon_2.webp` | `asset_KqujCNunN3GDXbAQweD1yQ6a` | `asset_t45fa5HJkRkdjQwsf3f82w2S` | ★2 자란 모습: 원작보다 조금 작고 단순하게 |
| `b_dragon_4.webp` | `asset_EArhDJN3y2AJ56jjDisdH1J3` | `asset_t45fa5HJkRkdjQwsf3f82w2S` | ★4 각성: 왕관 · 갑옷 · 원소 기운 |
| `b_fallen_1.webp` | `asset_3z11pgqRU5TsQGiKTY74qGwP` | `asset_hPCo65K3Wh9GfDumfHE4CvWr` | ★1 어린 모습: 작고 둥글게, 장식 거의 없음 |
| `b_fallen_2.webp` | `asset_A9Shg1Q7Z39M5ndogpsPbiJK` | `asset_hPCo65K3Wh9GfDumfHE4CvWr` | ★2 자란 모습: 원작보다 조금 작고 단순하게 |
| `b_fallen_4.webp` | `asset_VDjQd7QbU93jicypXHmmeC8C` | `asset_hPCo65K3Wh9GfDumfHE4CvWr` | ★4 각성: 왕관 · 갑옷 · 원소 기운 |
| `b_tower_1.webp` | `asset_M5yxoqGYWH69nR9Jrhyb5sxq` | `asset_TE23HiEeJckc4vuBpUHCHihA` | ★1 어린 모습: 작고 둥글게, 장식 거의 없음 |
| `b_tower_2.webp` | `asset_tMyKSnZNpfLF6fmpQ6NAeoKu` | `asset_TE23HiEeJckc4vuBpUHCHihA` | ★2 자란 모습: 원작보다 조금 작고 단순하게 |
| `b_tower_4.webp` | `asset_whQTpo8KmtTRZz1tuvFsFbFP` | `asset_TE23HiEeJckc4vuBpUHCHihA` | ★4 각성: 왕관 · 갑옷 · 원소 기운 |
| `b_giant_1.webp` | `asset_iqzxQrHLZCHyeRKzkcPMiozT` | `asset_bi7aDK6d5wyYxWcXx338CC8B` | ★1 어린 모습: 작고 둥글게, 장식 거의 없음 |
| `b_giant_2.webp` | `asset_uidC55FYB1euMHcGjxD9QGvP` | `asset_bi7aDK6d5wyYxWcXx338CC8B` | ★2 자란 모습: 원작보다 조금 작고 단순하게 |
| `b_giant_4.webp` | `asset_tZi2chdxQhvPnan48tV5z58a` | `asset_bi7aDK6d5wyYxWcXx338CC8B` | ★4 각성: 왕관 · 갑옷 · 원소 기운 |
| `b_guardian_1.webp` | `asset_AfxWP1284nhoMQHqHaKNY2Zt` | `asset_ccT1wK4mTFjkWWvm6WGdJvAf` | ★1 어린 모습: 작고 둥글게, 장식 거의 없음 |
| `b_guardian_2.webp` | `asset_1ao7yPsdYVC4wxDKJLHyUXsU` | `asset_ccT1wK4mTFjkWWvm6WGdJvAf` | ★2 자란 모습: 원작보다 조금 작고 단순하게 |
| `b_guardian_4.webp` | `asset_Shg9BGvEA2pxjmNwRTgZTc7G` | `asset_ccT1wK4mTFjkWWvm6WGdJvAf` | ★4 각성: 왕관 · 갑옷 · 원소 기운 |
| `b_sky_3.webp` | `asset_q3GQ7i9bgkqo916gh3CgvtMv` | `asset_sfqjjb4PzGHw9c7voLuZe2cp` (대표 그림) | ★3 원작 모습의 옆모습 |
| `b_sky_1.webp` | `asset_3FapMBsgbahGNxVhvMAw4dkA` | `asset_sfqjjb4PzGHw9c7voLuZe2cp` (대표 그림) | ★1 어린 모습: 작고 둥글게, 장식 거의 없음 |
| `b_sky_2.webp` | `asset_nDm8cShuqzZZ8Mn1MuNYVULL` | `asset_sfqjjb4PzGHw9c7voLuZe2cp` (대표 그림) | ★2 자란 모습: 원작보다 조금 작고 단순하게 |
| `b_sky_4.webp` | `asset_9gDJ1Hf7fXJNJhbSMUDvBrnm` | `asset_sfqjjb4PzGHw9c7voLuZe2cp` (대표 그림) | ★4 각성: 왕관 · 갑옷 · 원소 기운 |
| `k_lightning_1.webp` | `asset_CXgKZ75CdAAeUWjk7DpJnPRZ` | `asset_qkxi1hvM8FdSmHP3oQ4CW18v` (대표 그림) | ★1 수습: 장식 없는 기본 갑옷, 작은 무기 |
| `k_lightning_2.webp` | `asset_sahAfhhE8j38hN2v23vng2BD` | `asset_qkxi1hvM8FdSmHP3oQ4CW18v` (대표 그림) | ★2: 어깨 장식 · 망토 · 제 무기 |
| `k_lightning_3.webp` | `asset_uoT1Y921Ytiu9KmAT5c1Vhon` | `asset_qkxi1hvM8FdSmHP3oQ4CW18v` (대표 그림) | ★3: 화려한 갑옷 · 긴 망토 · 원소 기운 |
| `k_lightning_4.webp` | `asset_94aetsPcrpYpPE4FKf7ZmWyW` | `asset_qkxi1hvM8FdSmHP3oQ4CW18v` (대표 그림) | ★4 각성: 원소 날개 · 후광 · 빛나는 무기 |
| `k_nature_1.webp` | `asset_8QXis6TU2cPuR4e7aNbqtU48` | `asset_PrjKv4oxSAiSgdPePuDjuX62` (대표 그림) | ★1 수습: 장식 없는 기본 갑옷, 작은 무기 |
| `k_nature_2.webp` | `asset_zcujvR71ffjZKiqkzkymFBL1` | `asset_PrjKv4oxSAiSgdPePuDjuX62` (대표 그림) | ★2: 어깨 장식 · 망토 · 제 무기 |
| `k_nature_3.webp` | `asset_nLR8hjDgtuSsE6pPgkHW2UMA` | `asset_PrjKv4oxSAiSgdPePuDjuX62` (대표 그림) | ★3: 화려한 갑옷 · 긴 망토 · 원소 기운 |
| `k_nature_4.webp` | `asset_zgB2JyK2wCbtRQ6uTFGeCzyc` | `asset_PrjKv4oxSAiSgdPePuDjuX62` (대표 그림) | ★4 각성: 원소 날개 · 후광 · 빛나는 무기 |
| `k_poison_1.webp` | `asset_vuTCap5e275szG1ia2vG77gx` | `asset_LBYi4KT5Jv7eAQMcmAwGLKRr` (대표 그림) | ★1 수습: 장식 없는 기본 갑옷, 작은 무기 |
| `k_poison_2.webp` | `asset_tWKYNR1uHxmrSiBuhVvvVHja` | `asset_LBYi4KT5Jv7eAQMcmAwGLKRr` (대표 그림) | ★2: 어깨 장식 · 망토 · 제 무기 |
| `k_poison_3.webp` | `asset_oJvvw9SbN6aEpuUqm4zW9y1P` | `asset_LBYi4KT5Jv7eAQMcmAwGLKRr` (대표 그림) | ★3: 화려한 갑옷 · 긴 망토 · 원소 기운 |
| `k_poison_4.webp` | `asset_BFizN2vXaJjS4kjSDjcZWyJg` | `asset_LBYi4KT5Jv7eAQMcmAwGLKRr` (대표 그림) | ★4 각성: 원소 날개 · 후광 · 빛나는 무기 |
| `k_gravity_1.webp` | `asset_bQEKBVvP1MJK2DkY76d4Jihr` | `asset_kY1TUtCbDDU2GUFvtFLH4fUk` (대표 그림) | ★1 수습: 장식 없는 기본 갑옷, 작은 무기 |
| `k_gravity_2.webp` | `asset_qzeHsbbiVV7RPjkjDCB2CRQq` | `asset_kY1TUtCbDDU2GUFvtFLH4fUk` (대표 그림) | ★2: 어깨 장식 · 망토 · 제 무기 |
| `k_gravity_3.webp` | `asset_JcF5iiFR25SkWrUCkHsQhDrc` | `asset_kY1TUtCbDDU2GUFvtFLH4fUk` (대표 그림) | ★3: 화려한 갑옷 · 긴 망토 · 원소 기운 |
| `k_gravity_4.webp` | `asset_1qEWWWWb53c8djWy71x4uhGD` | `asset_kY1TUtCbDDU2GUFvtFLH4fUk` (대표 그림) | ★4 각성: 원소 날개 · 후광 · 빛나는 무기 |
| `k_light_1.webp` | `asset_XdZRUQjE3PDBnravhL2HmiQx` | `asset_5Tn4QErCQahcLVkYxKNtGt6M` (대표 그림) | ★1 수습: 장식 없는 기본 갑옷, 작은 무기 |
| `k_light_2.webp` | `asset_zhqnoCTy2jh7m9psaJy5HyYv` | `asset_5Tn4QErCQahcLVkYxKNtGt6M` (대표 그림) | ★2: 어깨 장식 · 망토 · 제 무기 |
| `k_light_3.webp` | `asset_jYUFvY7TQywNQz3hYQUBinBi` | `asset_5Tn4QErCQahcLVkYxKNtGt6M` (대표 그림) | ★3: 화려한 갑옷 · 긴 망토 · 원소 기운 |
| `k_light_4.webp` | `asset_qGcdfnJUpPz4WTzTy5rTRbA8` | `asset_5Tn4QErCQahcLVkYxKNtGt6M` (대표 그림) | ★4 각성: 원소 날개 · 후광 · 빛나는 무기 |
| `k_dark_1.webp` | `asset_SWpBvPAXodiXPaec5RU9LZWG` | `asset_RCXSggDnRdWvSWRwisQFkSnn` (대표 그림) | ★1 수습: 장식 없는 기본 갑옷, 작은 무기 |
| `k_dark_2.webp` | `asset_v6esQXKN9XuNWoP6SmhtyqcP` | `asset_RCXSggDnRdWvSWRwisQFkSnn` (대표 그림) | ★2: 어깨 장식 · 망토 · 제 무기 |
| `k_dark_3.webp` | `asset_o4spqbnwnj5TJioX3RJnwDUe` | `asset_RCXSggDnRdWvSWRwisQFkSnn` (대표 그림) | ★3: 화려한 갑옷 · 긴 망토 · 원소 기운 |
| `k_dark_4.webp` | `asset_Qjyg9NNUEjzhami1xATFezyN` | `asset_RCXSggDnRdWvSWRwisQFkSnn` (대표 그림) | ★4 각성: 원소 날개 · 후광 · 빛나는 무기 |

## 새 기사 여섯의 뼈대 (2026-12-23)

번개 · 자연 · 독 · 중력 · 빛 · 어둠 기사도 불 · 물 · 바람 · 땅 기사처럼 뼈대로 움직입니다 (★1 = 무기 없음, ★2 = 무기, ★3 = 3차 전직 몸과 무기. ★4 각성은 여전히 한 장 그림).

- 몸은 무기 없이 빈손으로 선 옆모습, 무기는 따로 한 장. 몸 4 CU(★2 옆모습을 참고 그림으로) · 무기 3 CU, 모두 84 CU. 원소 아이콘 여섯은 3 CU씩 18 CU.
- 만드는 순서: `python scripts/prep-rig-art.py` (1024 px PNG → `art/rigs/side` · `art/rigs/weapons`) → `art/rigs/specs/<이름>.json` 에 자르는 선을 적음 → `python scripts/make-rigs.py <elemental-knights 폴더>` (`public/art/rigs/<이름>.webp` 한 장과 `src/data/rigs.gen.json`). 자르는 도구는 elemental-knights 의 `tools/gen/rig_cut.py` 를 그대로 씁니다 (그 저장소는 읽기만).
- 눈으로 확인: `npm run dev` 뒤 `/games/hduel/dev-rigs.html?act=idle|walk|slash|thrust|cast` (빌드에는 들어가지 않음), 한 뼈대의 자세는 `python scripts/rig_pose.py art/rigs/out/<이름> <그림.png>`.
- 아쉬운 점: 팔을 높이 들면 몸통의 팔 밑이 단색으로 보입니다.

| 기사 | 몸 ★1·★2 | 몸 ★3 | 무기 ★2 | 무기 ★3 | 원소 아이콘 |
|---|---|---|---|---|---|
| 번개 | asset_CvbCWf712GbneXdD4ULLaFAn | asset_xhNhBsa2E7Jen7u8bh3bDoQi | asset_tXvdsnrUXEy83DAZH3iwrAaP | asset_XBaLniJoavQgRaVSZwqMHY2C | asset_p8as7rUiyNFLGtWxSSGhXtoT |
| 자연 | asset_5CTHfEGs7L9FvG3wQBYEcUGk | asset_X4pGfvzePaKkGcgtKUnF1cY2 | asset_Dr3wkuF3JWz7GUESBkMA1psc | asset_HX14Km6RttyK9tfQyrBzh1ce | asset_FjSkfiYcg62Hr7rp48YY7tsu |
| 독 | asset_J31g7xKeLw5Abbob4tDnd3Xd | asset_4j5HashFgSEjs3wA4srNMRgR | asset_SJAKA2gCFTPQiXjKooUCvyse | asset_RdX4gHUd27MTfk4VxbQiDSJC | asset_YAKCpdDDGuysymFZgM3Hzo3V |
| 중력 | asset_AdUm84N5FH2PyZG6KNN4pabk | asset_vZE4oaQ2G6Jm2E2a2Nm8xq3X | asset_Rw5Tu3ayywzbxTw8dZ5kRY7g | asset_ZvheZUBcU4MfbWXcospETRUq | asset_7EJMNQNx8iAvTF1gvdtd3muK |
| 빛 | asset_4Zx36GYrx9tbYztMrkB1rqzW | asset_ELKeTnmvR53CcXG7Y1yaNNx3 | asset_3tvYskqnkf76mViSur24GAZi | asset_5qGxTNL465mAgnj3dLtTE86t | asset_AjLL2Kp1ekmhR9KSru5sVg6x |
| 어둠 | asset_ocB2qx8aHfdPxPqKjkCUGSEc | asset_PquSsYxsyMuuoG6wRHN2oXSG | asset_wQ56Z8fbZQHv19WC1jdXvio7 | asset_84JVG3Rzw5wUafvaGTPzFzhU | asset_FvmfChYYCwhFUAsPYHCFWLuw |

## 새 기사 여섯의 표정 머리 (2026-12-23)

뼈대마다 머리 그림 다섯(`head_blink` 눈 깜빡임 · `head_attack` 공격 · `head_hurt` 맞을 때 · `head_happy` 기쁨 · `head_dead` 쓰러짐)을 더했습니다. 고르는 것은 `rig.ts` 가 스스로 합니다 (원작과 같은 방식, 원작 docs/ART.md 16절).

- 뼈대마다 표정 시트 한 장 (머리 6개 3 × 2, 참고 그림 = 그 뼈대의 몸 그림, 4 CU) = 12장 48 CU. 문구는 원작 `docs/art_prompts/knights_faces.md` 와 같습니다.
- `python scripts/make-faces.py <elemental-knights 폴더> <시트 폴더>` 가 시트에서 달라진 눈 · 입만 `head.png` 위에 옮겨 그려 `art/rigs/faces/<키>/` 에 두고, `make-rigs.py` 가 함께 묶습니다. 머리를 다시 자르면 표정도 다시 만듭니다.
- 손으로 맞춘 값은 `art/rigs/faces.json`: 빛 ★3 · 자연 ★3 은 자동 맞춤이 어긋나 크기 · 자리를 적었고, 자연 ★3 의 `attack` 은 얼룩이 남아 뺐습니다 (59장).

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

## 재미 더하기 그림 (2026-12-23)

같은 모델 · 1024×1024 · quality `medium`, 참고 그림 없이 한 장에 3 CU (모두 18 CU). 원본은 `C:\Claude\hduel-art\fun\`.

| 파일 | 쓰는 곳 | asset |
| --- | --- | --- |
| `public/art/fields/tower.webp` | 도전의 탑 전장 배경 (불투명) | `asset_3rfEPddxm8Dzj8xLL7W5fcRT` |
| `public/art/icons/tower.webp` | 상대 고르기의 탑 문양 | `asset_dLVVzMGxKeidSGb7WEY7rTRt` |
| `public/art/icons/medal_1.webp` | 숙련 동 | `asset_E1FxtmxJrMGJLSawZ29kwdn9` |
| `public/art/icons/medal_2.webp` | 숙련 은 | `asset_AXYfsnbFiP5UH1tZCv19VF8T` |
| `public/art/icons/medal_3.webp` | 숙련 금 | `asset_nvJ5bonG2gvSD8FZECHuTRqN` |
| `public/art/icons/cheer.webp` | 응원 버튼 | `asset_skWNUBJWMetXDqxXqz55Y9N3` |
