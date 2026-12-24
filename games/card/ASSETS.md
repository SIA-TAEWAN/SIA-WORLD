# 시아카드배틀 그림 · 소리 (ASSETS)

## 소리

- 이 게임만의 소리 파일은 배경음 두 곡뿐이다: `shared/audio/bgm/card/main.mp3` (보통 화면) · `boss.mp3` (정예 · 보스 전투). 이긴 · 진 결과는 공용 곡 (`shared/audio/bgm/common/`). 검색어는 `shared/audio/bgm/README.md`.
- 효과음은 공용 `shared/sound.js` 것만 쓴다 (`app.ts` 의 `sfx` · `bgm`). Phaser 는 `noAudio` 다 — 전투마다 AudioContext 를 만들면 아이폰 배경음과 다툰다.
- 소리 모듈을 못 읽으면 소리 없이 돌아간다.

## 어디에 있고 어떻게 읽나

- 전부 `public/art/<이름>.png|webp` — 318장 (png 210 · webp 108, 약 8MB).
- `src/art.ts` 의 `ART_FILES` 에 적힌 이름만 받는다. `tests/art.test.ts` 가 폴더와 목록이 같은지, 데이터의 그림 이름이 다 있는지 본다.
- 확장자는 `artExt(name)` 가 정한다. webp 인 것: `bg-*` · `ev-*` · `ending-*` · `finale-*` · `tile-*` · `c-*` · `story-4` · `shop` · `forge` · `card-frame` · `map-nodes` · `intent` · `e-water|skeleton|fox|bamboo|spirit|imp` (+ 각 `-hit`) · `e-wisp`. 나머지는 png.
- **png 로 둬야 하는 것**: `b-*-hit` · `e-wisp-hit` · `e-club-hit` · `e-acorn|lynx|firecart|catfish|ferryman|bomber` · `e-fox-elite` 는 시아던전 · 열린마을이 png 로 가져다 쓴다.
- 주소 뒤에 `?v=<빌드 판본>` 이 붙는다 (`vite.config.ts` 의 `__CARD_BUILD__`). 배포 뒤 서비스 워커가 옛 그림을 내주지 않게 하려는 것이다.

## 못 읽었을 때

| 어디 | 대신 |
| --- | --- |
| 캔버스 (전투) | `this.textures.exists` 로 보고 코드 그림 (`src/scenes/art.ts`) |
| HTML | `artImg()` 의 `onerror` → 글자 · 코드 그림 |
| 카드 틀 · 지도 칸 시트 | 처음 화면 전에 `preloadUi()` 로 읽어 본다. 못 읽으면 코드 카드 · 글자 그림 (`artState`) |
| 카드 삽화 `c-<id>` | 예전 아이콘 (데이터의 `art`) → 코드 그림 |
| 영웅 시트 `hero-<id>` | `shared/images/zodiac/full/<id>.png` → 코드 그림 |
| 맞은 모습 `-hit` 이 없는 요괴 | 하얗게 번쩍 (70ms) + 찌그러졌다 돌아옴 (`BattleScene.foeHurt`) |
| 약화 · 힘 상태 아이콘 | 그림 없음 — 코드 그림 (글자 동그라미) |

## 이 게임에서 만든 그림 (SpriteCook)

asset id · 칸 순서는 `spritecook-assets.json` (16줄 = 새 그림 5 + 삽화 시트 11). 모델은 모두 `gemini-nano-banana-2.1`, HD (pixel 아님).

| 파일 | 크기 | 내용 |
| --- | --- | --- |
| `card-frame.webp` | 512×712 | 카드 틀. 투명 배경, 밝은 회색 몸통 + 갈색 외곽선. 그림 칸은 투명하게 뚫림 |
| `intent.webp` | 640×128 (5칸 × 128) | 0 공격 · 1 방어 · 2 강화 · 3 방해 · 4 모름 (`INTENT_FRAME`) |
| `energy.png` | 128×128 | 금빛 기력 구슬 (지름 120). 숫자는 코드로 |
| `map-nodes.webp` | 768×128 (6칸 × 128) | 0 전투 · 1 정예 · 2 상점 · 3 쉼터 · 4 보물 · 5 이야기 (`MAP_NODE_FRAME`) |
| `shared/images/card-card.png` | 640×400 | 로비 카드 (불투명). 16:9 원본을 가로 4% 줄이고 왼쪽을 잘라 16:10 |
| `c-<카드 id>.webp` × 63 | 400×322 (quality 86) | 카드 삽화. 목록 = `CARD_PICS` |

- 새 그림 5장 (2026-11-26): 1K, 한 장 12 크레딧. 받은 그림을 PIL 로 크기 · 투명만 정리했다. 시트 두 장은 아이콘을 같은 배율 (가장 큰 변 116px) 로 칸 가운데에 놓았고 칸 사이 선은 없다.
- 카드 삽화 63장 (2026-12-17): 기본 2 · 일반 28 · 고급 21 · 전설 10 · 내림카드 2. 글자 없음. 영웅 전용 26장은 삽화가 없다 (`ic-u-<영웅>` · `cut-<영웅>`).
  - 2K 16:9 (2752×1536) 시트 11장, 한 장 18 크레딧. 시트 한 장 = 3×2 칸, 칸 사이는 흰 띠.
  - 자르기: 흰 띠 (밝기 236 넘는 줄) 로 칸을 찾고, 칸마다 6px 안쪽에서 400:322 로 가운데를 잘라 LANCZOS 로 줄인다.
  - 다시 그릴 때: 같은 시트 규격으로 그리고 같은 방법으로 자른 뒤 `c-<id>.webp` 로 넣는다. `ember` (숯불) · `diamond` (수정 방패) 는 한 번 다시 그린 것이다.
  - 데이터의 `art` (`_shared/card/data/cards.ts`) 는 그대로 둔다. 카드를 쓸 때의 효과 그림 (`fxForCard`) 과 삽화를 못 읽었을 때의 아이콘으로 쓴다.

### 카드 틀 자리 (`art.ts` 의 `FRAME`, 512×712 기준)

| 자리 | 값 |
| --- | --- |
| 그림 칸 | x 57~454, y 57~376 (397×319). 삽화를 먼저 그리고 틀을 위에 덮는다 |
| 기력 원 | 중심 (70, 65), 안쪽 반지름 42. 여기에 `energy.png` + 숫자 |
| 이름 띠 | 가운데 (256, 425), 너비 355 |
| 설명 칸 | x 42~472, y 496~670 |

종류색은 틀에 곱하기로 입힌다 (캔버스 `setTint`, HTML 은 틀 모양으로 가린 `mix-blend-mode: multiply` 층). 설명 칸도 같이 물들어서 그 위에 흰 칸을 코드로 다시 깐다. 등급 테두리는 코드 선 (`RARITY_RING`).

## 다른 게임 · 공용에서 가져온 그림

새로 그리지 않고 복사하거나 잘라 만든 것이다. 원본이 바뀌어도 자동으로 따라오지 않는다.

| 무엇 | 파일 | 크기 | 원본 | 화면에서 |
| --- | --- | --- | --- | --- |
| 영웅 시트 13 | `hero-<id>` | 960×576 (5칸 × 3줄, 칸 192) | 열두길 | 전투 영웅 — 서기 0번 · 공격 3번 칸 |
| 영웅 컷인 13 | `cut-<id>` | 400×400 | 핑거 | 전설 카드 컷인 · 영웅 고르기 큰 그림 · 전용2 카드 그림 |
| 영웅 아이콘 13 | `ic-u-<id>` | 96×96 | 열두길 | 전용1 카드 그림 |
| 보스 12 + 어둑시니 | `b-<boss>` · `b-final` | 640 · 512 | 열두길 (원본은 디펜스) | 전투 · 지도 맨 위 보스 얼굴 |
| 보스 공격 동작 13 | `b-<boss>-atk` · `b-final-atk` | 896×448 (2칸 × 448) | 열두길 | 보스 · 정예의 공격 (예고 → 내려치기) · 2단계 컷인 |
| 보스 맞은 모습 12 | `b-<boss>-hit` | 640 | 핑거 | 맞으면 잠깐 이 그림 (`b-final` 은 없음) |
| 요괴 16 | `e-<id>` | 192 (png) · 384 (webp) | 열두길 | 전투 요괴. 저승 원귀 = `e-shade` |
| 요괴 맞은 모습 9 | `e-<id>-hit` | 기본 그림과 같은 크기 | 핑거 | `setTexture` 로 바꾸므로 기본과 늘 같은 크기로 둔다 |
| 정예 모습 9 | `e-<id>-elite` | 192 | 열두길 | 쓰는 것: `e-fox-elite` (천년 여우) · `e-guard|spirit|water|skeleton-elite` (사나운 요괴). 나머지 4장 (`bamboo` · `club` · `lynx` · `wisp`) 은 안 쓴다 |
| 아이콘 87 | `ic-*` | 96×96 | 열두길 | 부적 · 물약 · 삽화 없는 카드. `ic-pot-swift` 는 `ic-mp` 의 물빛을 연두로 바꾼 것 |
| 효과 19 | `fx-*` | 여러 크기 | 열두길 14 · 핑거 5 (`boom` `coin` `fang` `heal` `shield`) | 카드 효과 (`fxForCard`) · 맞음 `fx-claw` · 방어 `fx-shield` · 회복 `fx-heal` · 쓰러짐 `fx-pop` · 승리 `fx-coin` |
| 날아가는 것 7 | `p-*` | 여러 크기 | 열두길 | 카드 · 부적 그림 |
| 상태이상 4 | `st-fire|mud|poison|water` | 480×480 (4×4, 칸 120) | 열두길 | 꽉 찬 6번 칸을 동그랗게 잘라 상태 아이콘 (`makeStatusIcons`) |
| 전투 배경 5 | `bg-bamboo|field|palace|underworld|abyss` | 840×960 | `shared/images/regions/*.webp` (1920×960) 가운데를 세로로 자름 — r03 · r02 · r09 · b12 · b06 | 전투 배경 (위 580 을 꽉 채움) · 지도 보스 칸 뒤 · 처음 화면 |
| 이야기 장면 9 | `ev-<사건>` | 720×400 | 같은 지역 배경의 위 82% 를 1.8:1 로 자름 — 장승 r01 · 주막 r11 · 우물 b05 · 화가 r05 · 서낭당 r04 · 산삼 밭 r06 · 굿 r12 · 탁발승 r09 · 문지기 b12 | 이야기 칸 |
| 장면 | `story-4` · `ending-1~4` · `finale-1~4` | 720×400 | 열두길 | 갈림길의 여우 `story-4` · 도깨비 씨름 `finale-3` · 일반 엔딩 `ending-2 → 3` · 4막 입구 `ending-4` · 진짜 엔딩 `finale-1 → 2 → 4`. `ending-1` 은 안 쓴다 |
| 상점 · 쉼터 | `shop` · `forge` | 720×320 | 열두길 | 상점 · 쉼터 · 대장간 노인 |
| 보물 · 출구 | `chest` (128) · `exit` (360×180) | | 열두길 | 보물 칸. `exit` 는 안 쓴다 |
| 지도 바닥 4 | `tile-<지역>` | 512 | 열두길 | 지도 바탕 |
| 지도 소품 4 | `deco-bamboo|field|palace|underworld` | 512×512 (4×4) | 열두길 `deco-r04 · r01 · r07 · r10` | `mapDeco` (`src/ui/app.ts`) 가 판 씨앗으로 길 · 칸을 피해 흩어 놓는다. 0~7 작은 풀 · 돌, 8~15 큰 소품 |
| 카드 뒷면 | `back` | 360×512 | `shared/images/cards/back.png` | 뽑을 더미 · 카드 보상 아이콘 |

- 같은 이름이 열두길 · 핑거에 다 있으면 열두길 것이다.
- 지도의 지금 있는 칸 · 처음 화면의 십이지는 복사하지 않고 `shared/images/zodiac/face|full` 을 바로 읽는다.

### 손본 것

- **업스케일** (2026-12-01): 전투 캔버스를 기기 픽셀 배율 (최대 3배) 로 그리면서 128px 요괴 14장 (`e-bamboo|fox|imp|skeleton|spirit|water|wisp` + 각 `-hit`) 을 384 로 키웠다. Real-ESRGAN anime 6B (ONNX, 4배) → LANCZOS 로 3배 크기. 투명 그림은 투명 자리를 이웃 색으로 채워 색을 키우고 알파는 따로 키웠다 (가장자리 검은 테 방지).
- **webp** (2026-12-08): 큰 그림을 같은 크기의 webp (quality 88) 로 바꿨다. 목록은 맨 위 `artExt`.

## 복사한 그림의 원본 asset id

복사한 그림의 SpriteCook id 는 원본 게임의 `spritecook-assets.json` 에 있다 (`games/twelve` · `games/finger` · `games/defense`). 아래는 파일 해시 (`sha12`) 가 같은 항목, '(이름)' 은 라벨로 찾은 항목이다. '디펜스' 는 열두길 · 핑거가 시아디펜스에서 복사해 온 그림이다. `back` · `bg-*` · `ev-*` · `deco-*` · `e-shade` · `ic-pot-swift` 는 목록에 없다.

시트에서 잘라 쓴 그림은 그 시트의 id 다.

| 시트 asset id | 찾은 목록 | 잘라 쓴 그림 |
| --- | --- | --- |
| `d8716a84-295b-4696-b6d8-9e7dc8a64401` | 열두길 | `chest` · `e-ferryman` · `e-firecart` |
| `a673b512-10b2-4812-a405-f86fcaf17e21` | 열두길 | `e-acorn` · `e-bomber` |
| `d2fd563a-4da5-4d8b-a392-e5841ed5e274` | 열두길 | `e-bamboo-elite` · `e-club-elite` · `e-fox-elite` · `e-water-elite` |
| `a48b878b-4ac6-4c47-b841-c3be9c2a185e` | 열두길 | `e-catfish` · `e-lynx` |
| `b72a5b14-9f2a-48c6-be41-10d79d20896f` | 열두길 | `e-guard-elite` · `e-lynx-elite` · `e-spirit-elite` · `e-wisp-elite` |
| `52f2b05f-c5a1-4c65-b265-6c24c969a127` | 열두길 | `exit` · `fx-slash` · `ic-sk-bolt` · `ic-sk-dash` · `ic-sk-fork` · `ic-sk-rain` · `ic-sk-spin` · `ic-sk-throw` · `ic-sk-tornado` · `ic-sk-triple` · `p-arrow` · `p-fire` · `p-orb` |
| `c7a76e6d-13df-405c-9a47-178faf735dcb` | 열두길 | `fx-arrowfall` · `fx-bolt` · `fx-claw` · `fx-flame` · `fx-gust` · `fx-poison` · `fx-pool` · `fx-rain` · `fx-shock` · `fx-spin` · `fx-thrust` · `fx-wind` · `p-burr` · `p-foxorb` · `p-pollen` · `p-spear` |
| `edf52e75-9ecb-4132-80d2-354dadd9d7ec` | 열두길 | `ic-acc-coin` · `ic-acc-crit` · `ic-acc-mp` · `ic-acc-potion` · `ic-acc-speed` · `ic-armor` · `ic-bow` · `ic-coin` · `ic-fan` · `ic-hp` · `ic-key` · `ic-mp` · `ic-spear` · `ic-star` · `ic-stone` · `ic-sword` |
| `52e095ff-e701-421d-877f-f526f16e5299` | 열두길 | `ic-u-<영웅>` 13 · `ic-roll` |
| `9e865c9c-8a41-45b4-a66b-707bfe8dca32` | 열두길 | `ic-w-<sword·spear·bow·fan>-0~3` |
| `190c9487-37a3-4f26-b03c-3b81bd74e215` | 열두길 | `ic-w-<sword·spear·bow·fan>-8~11` |
| `c5e8a9a7-b1c6-4192-b3ba-ca681045e686` | 열두길 | `ic-w-<sword·spear·bow·fan>-4~7` |

한 장씩 그린 그림:

| 그림 | 찾은 목록 | asset id |
| --- | --- | --- |
| `b-<보스>-atk` | 열두길 | bigDokkaebi `81b54b4f-ad13-4477-869d-23ea05429eaa` · bulgasal `40165d01-6a64-41e2-ba8b-1b1ffddde91c` · centipede `7d683636-c7e3-42f3-a32b-38080cb625be` · dueoksini `cacd713b-d265-4eda-94bd-cfce4e226627` · final `a236ca0d-8573-460a-b0ca-b132ea70904a` · gangcheori `fc2a461c-0da4-43f9-8745-bb59590085cc` · guardCaptain `c126d325-22ab-41be-99b6-dcca9c049d77` · gumiho `d86888b5-c29b-485a-ba72-5043e4d62222` · imugi `0db1f889-6376-4e15-bf87-ee47a66dd6a7` · jangsanbeom `39902e26-6f8a-4db2-be68-8ea5192cd141` · reaper `f37ae72f-6957-4eec-82bd-c59c1da353d7` · yagwanggwi `4ad446ec-36a0-48f4-8741-a9ad3f57acd0` · yeomra `b57a072c-649f-4ad3-b360-0ed4faf46be4` |
| `b-<보스>-hit` | 핑거 (이름) | bigDokkaebi `ac0551d9-2061-4660-9164-70ff722491bb` · bulgasal `d44ef59b-73cd-4441-8325-1ac3d0b6f575` · centipede `a9362050-8391-42a6-bdfc-494c1fa79287` · dueoksini `3125c9ad-1b8d-4074-836b-a7d426217a27` · gangcheori `fa5ea4d6-46a2-4d89-9dba-1b2ab6a27cec` · guardCaptain `d154c55f-d36d-4f0e-b2fe-9a2ee486183f` · gumiho `ab43a3e7-2159-4c7a-a70c-22e18c20993a` · imugi `68ba5fcf-684d-498b-977b-32decca339df` · jangsanbeom `c69d2e64-773a-4a12-b8c0-6a478c617134` · reaper `888fac95-b9f3-4dfb-9b5c-ba98d460c972` · yagwanggwi `204abb50-8700-4026-b6ad-d46f3edf9ef2` · yeomra `8d27b7aa-c852-473d-97af-71cd252baf1a` |
| `b-<보스>` | 디펜스 (이름) | bigDokkaebi `993f3a16-07d7-4965-a00a-97b517281e2c` · bulgasal `8f821b7c-583f-461d-b7e2-1cf385858018` · centipede `2721618d-053e-4602-9868-6fb4b286880f` · dueoksini `94bb1654-a1bc-4244-babc-02994a5504f7` · gangcheori `1981ae1f-a195-4918-9ade-5e0f61f4d4d8` · guardCaptain `2b994bef-1cdf-43d9-8579-dddbcf5fb96f` · gumiho `dc032871-6e0e-45bf-b355-0734dd8a4420` · imugi `8a736dd3-f0be-4cfe-8b3a-e5575866cad2` · jangsanbeom `ffdd573c-54c4-4f37-9e39-09d4572ebb05` · reaper `0db263b3-0e95-43d0-8f17-979eed089828` · yagwanggwi `c048f379-e201-4289-bb8c-602d3b704915` · yeomra `80eb8231-bcc4-4799-898f-b7c62e04e4ea` |
| `b-<보스>` | 열두길 | final `b95d130f-e387-476f-a179-24857b250a97` |
| 그 밖 | 카드배틀 | card-frame `b7fb98dd-6d74-46e6-b358-352c1afd7f49` · energy `d7bd6070-3134-402a-9ebc-367951d1ff11` · intent `5a1317c1-02b7-40f7-b993-a6df9d3fb81a` · map-nodes `a9388425-7c2f-4757-8bc8-baa01b38a2ad` |
| `cut-<영웅>` (이름이 같은 항목 둘) | 핑거 (이름) | cat `22f459d3-627c-47b7-a97f-943125774330` `4b3ae64a-9a50-48a2-9451-e0fc5d5f42ef` · dog `e96f60c2-a988-49c4-a9ae-16bb99c71ca7` `f2870d57-044a-48b9-b26c-1e554a7be70b` · dragon `d9a9bddd-898a-4c23-a627-2091db7748ec` `16ef52e3-7076-4ad5-b951-6601626c7675` · horse `e10a654c-9872-49c5-92fe-93495a9f5bab` `59b4e125-18ec-49cc-bbd7-4742c55011c6` · monkey `0a2dd3fb-9201-4879-b208-0f6136e5cbd9` `74bfe249-0047-47da-a31a-7fd1c0278337` · ox `dc9c62d0-0f58-4ef0-b235-7087a6900e89` `523df5ae-ea75-4a05-8687-2d755c0ef00c` · pig `dd5b5bed-3332-4fe7-b959-bec948aabdf1` `eec9b534-38b9-4086-a6b0-b13a3dc0ff76` · rabbit `b79acc56-c452-4e58-b2c6-de6796d190a5` `2fffc97e-a29c-408c-8550-db1724903d17` · rat `165c2478-29f1-4e4d-8a49-b9b8e740f0c0` `d08e55e9-08e2-448c-97ec-0534751b3884` · rooster `626ff7ea-e35a-4203-b885-2544b06db362` `c6ed60e4-1bcf-486a-b45b-90c9ad2e70a9` · sheep `938dbc60-e3d0-4a5b-8eb6-ebbd78df0d3a` `2b8746b5-6b27-434f-a5be-edb4a5ffdb21` · snake `b88d466d-9ae0-4ff4-b5a8-ac06487ca892` `40965d49-0868-4c7e-805b-b7405d5125b2` · tiger `a6261882-f731-4903-97e4-fd5e5ecddfa1` `94a98ed8-dd79-4fa5-a72c-f2d63c0df509` |
| `e-<요괴>-hit` | 핑거 (이름) | bamboo `78583847-b59d-4b18-b2c8-8580ea69e4e0` · club `0712999d-4d7d-43a4-8a04-a6e9aee9e06a` · fox `3be8be95-be13-4f7e-8722-92b89c1e8e2c` · guard `d6544ea5-4320-4395-94fe-17d512284eff` · imp `0978eee4-96de-4224-bec2-781193f34df2` · skeleton `0cd94af8-8723-4a00-accc-a378f088f61b` · spirit `550729a1-31fd-4124-9dd1-cd28fe61a0be` · water `a8a394cd-72cb-42f2-9280-77d0d79ddc73` · wisp `8b35619b-4453-4799-9874-7051fa4e931e` |
| `e-<요괴>` | 디펜스 (이름) | bamboo `3aab5e5d-8ba8-4082-aeb0-926d3f4aad06` · club `62b7b590-300c-420b-9261-911fc1626dca` · fox `81394565-9af2-44e3-8797-8fab12c56ebe` · guard `b6214211-0b92-4350-8ca1-e043a8a2f158` · imp `b1e84f6b-3e8b-4943-bd28-9993fa4eda7e` · skeleton `03a1b633-3273-4df7-9adf-ac45c37f1bba` · spirit `c9d323f1-53d8-4302-ad67-b5c0506fe3cb` · water `5a2aea58-d06c-40c2-870a-daf2a26903bb` · wisp `194a7edb-df1f-436a-86dd-d95e9c313709` |
| `e-<요괴>` | 열두길 | skeleton-elite `91db11eb-cc81-44ec-becb-3f23c9586cad` |
| 그 밖 | 열두길 | ending-1 `daf13b25-7698-4334-b8a4-e8d757916b71` · ending-2 `96c8186d-e177-48a3-9ec4-cd278978a46d` · ending-3 `be5dfd56-ebbd-4417-98e6-8a40512e61c0` · ending-4 `c3e5cdd5-3b61-4afc-b355-a3c57c6f9798` · finale-1 `eb7b3dad-67ba-4913-8213-bac9249f875c` · finale-2 `739545d1-aad6-4d80-83d6-9936761f8dea` · finale-3 `17ba50b9-0236-4684-8697-53a37058eaf5` · finale-4 `40d306b6-eb22-4512-9ab2-598c203bc2a8` · forge `bd6cc827-d3a0-4f7e-b023-87af3063c7ac` · shop `09c0ebed-24ee-45a3-9e08-0b8ad6329317` · story-4 `c53b5b20-d3a4-49e9-8bff-fb7a719b7e96` |
| `fx-<이름>` | 핑거 (이름) | boom `c9b05ab2-9c41-427f-8ca7-853fa27cc61e` · fang `22566317-0aed-49fd-b4a5-68c75b60b3c9` · heal `f2ea7a8b-44a6-4442-a662-5ac47026dabb` · shield `898ac736-4ff5-45e4-9671-28d074c99231` |
| `fx-<이름>` | 디펜스 (이름) | coin `20c9a483-1caf-4a27-8133-008407c1d199` · pop `fd452770-a657-46ba-ac04-ce1e0ef489ee` |
| `hero-<영웅>` | 열두길 | cat `ca929c47-3f23-4da6-8ca1-76fe5397e376` · dog `55162a3a-2908-4e1d-9a72-0527612cdcfe` · dragon `53e27989-372e-4b93-b5ed-3b466b377cc5` · horse `8a477761-0df7-4cee-8f27-e7da229e1693` · monkey `394de4bf-22da-4aa2-bea8-6a39f3acbd4e` · ox `a5bc2269-63b8-45ff-82f9-98791a78b2f2` · pig `12718e23-77b6-4069-87fc-918685d6f305` · rabbit `4be311ae-5120-442e-b84c-ca8f5419e190` · rat `30980fd8-2548-429b-852c-27af978932dd` · rooster `2a79a650-6cd9-45d0-98d2-b3561473f6e7` · sheep `3697c679-a7d8-4406-9733-a41b3a663944` · snake `4c87d45c-b359-4c5f-85e6-aff10834fb05` · tiger `9dc334d3-ed1d-4986-bfdd-f91c5ff7fd63` |
| `st-<상태>` | 열두길 | fire `b7e13507-98e3-43c1-a7ae-6a842185b738` · mud `d6c2d9ac-829a-41a2-a879-e76f8a9ffc4f` · poison `2bfbb15d-370d-427c-a4d1-ec6cb55cc904` · water `d9effd1b-d182-40a8-bf9b-ad609f13f568` |
| `tile-<지역>` | 디펜스 (이름) | bamboo `6f24295c-9825-45d7-8893-4a6220ca656f` · field `12011533-d60f-496a-ba2e-814c7796d093` · palace `9dfb4f17-c6b9-4a71-ac53-7a9235056a72` · underworld `740e5a0f-f316-4d64-a1b6-f7fffb6e033a` |
