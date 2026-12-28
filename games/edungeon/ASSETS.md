# 엘리멘탈 나이츠: 원소의 심연 그림 · 소리

유료 생성은 직업 여섯 × 남녀 12명, 보스 넷, 새 스킬 아이콘 8개입니다. 먼저 만든 기사 넷(남)과 보스 넷은 시나리오 1,140 크레딧, 나중에 더한 8명은 1,124 크레딧 (그림 약 193 · 모델 8 × 80 · 뼈대 8 × 20 · 동작 4 × 32 · 아이콘 3)입니다.

(1,140의 내역: 보스 넷 412 = 하나에 그림 23 + 모델 80. 기사 728: 불 기사 199 · 불 기사 동작 5개 160 · 물 · 바람 · 땅 기사 369 = 한 명에 그림 23 + 모델 80 + 뼈대 20).

| 무엇 | 어디서 |
|---|---|
| 직업 여섯 × 남녀 `src/art/knight-{fire,water,wind,earth,lightning,dark}-{m,f}.glb` · `.webp` | 원작 기사 그림(새 8명은 먼저 만든 기사 그림을 본보기로) → GPT Image 2.5 Sunburst(정면 전신) → Meshy T3(4,700 ~ 5,350 삼각형) → Meshy Rigging. 원본은 `C:\Claude\edungeon-art\<기사>\`, 줄이기는 `scripts/knight-glb.mjs body`, 화면은 `src/gfx/hero3d.ts`. 무기 · 망토는 코드 |
| 기사 동작 `src/art/knight-moves.glb` (열둘이 같이 씀) | Meshy Animation 12개: 89 대기 · 658 달리기 · 105 3연타 · 178 피격 · 8 쓰러짐 · 242 휘둘러 베기 · 240 찌르기 · 102 내려찍기 · 224 활쏘기 · 158 구르기 · 129 주문 · 125 모아서 주문. 합치기는 `scripts/knight-glb.mjs moves` |
| 보스 다섯 `src/art/boss-{0..4}.glb` · `.webp` | 원작 보스 그림 → GPT Image 2.5 Sunburst(전신) → Meshy T3(8,632 ~ 10,502 삼각형). 원본은 `C:\Claude\edungeon-art\boss\raw\`, 줄이기는 `scripts/knight-glb.mjs still`. 뼈와 동작은 코드 (`src/gfx/boss3d.ts`), 태양 고리 · 도는 보석 · 별 고리도 코드. 다섯째(별을 삼킨 자)는 임시 모델의 생김새로 새로 그렸다 |
| 몬스터 31종 `src/art/mob-*.glb` · `.webp` | GPT Image 로 그린 전신 그림 → Meshy T3 → `scripts/knight-glb.mjs mob` (삼각형 4,400 이하, 그림 512px). 뼈 없이 `src/gfx/mob3d.ts` 가 다리와 흔들림을 심는다. 이름 끝에 2 가 붙은 10종은 변종(뛰어 찍기 · 포격)의 모델: 839 크레딧 = 밑그림 3장 39 + 모델 10 × 80, 원본은 `C:\Claude\edungeon-art\mobs2\` |
| 몬스터 20종과 고블린 · 보스 · 거점 인물과 물건의 임시 모델(받는 동안) · 벽 · 바닥 | 코드로 만든 저폴리곤 모델 (`src/gfx/models.ts` · `stage.ts`) |
| 임시 기사 (모델을 받는 동안 · 못 받았을 때) | 코드로 만든 모델 `src/gfx/knight.ts` |
| 궁수 · 법사 스킬 아이콘과 새 스킬 18개 `src/art/sk-*.webp` | GPT Image 로 여러 개를 한 장에 그려 자름 |
| 번개 · 어둠 원소 아이콘 | `games/hduel/public/art/icons` |
| 번개 · 어둠 스킬 소리 | `games/hsummon/public/sfx/skill_{lightning,dark}.mp3` |
| 무기 12가지의 손에 든 모양 `src/art/prop-w-<직업><0,1>.glb` (그림은 `prop-wp{A,B,C}.webp` 를 같이 씀) | 만든 3D 모델 (`src/gfx/prop3d.ts` `PROPS`). 받는 동안 · 못 받았을 때는 코드로 만든 모양 (`src/gfx/knight.ts`) |
| 소품 · 건물 · 거점 사람 · 상자 · 성소 · 소환수 `src/art/prop-*.glb` · `.webp` (작은 소품은 그림 `prop-kit{A..E}.webp` 를 같이 씀) | 만든 3D 모델 (`src/gfx/prop3d.ts` `PROPS`, 삼각형 7,000 이하). 줄이기는 `scripts/knight-glb.mjs mob` · `kit`. 받는 동안은 코드로 만든 모양 |
| 원소 · 메뉴 · 장비 · 스킬 아이콘 | `games/idle/public/art/{icons,items,skills}` 를 빌드할 때 가져옴 |
| 장비 38가지 · 옵션 · 능력치 · 의뢰 · 보석 · 성소 · 조각 · 가방 아이콘 74개 `src/art/ic-*.webp` (144px) | 새로 그린 그림. 화면은 `src/ui/gearart.ts` (장비 이름은 `gear.ts` 의 `pic`), 세트 조각은 같은 그림을 세트 색으로 물들임 |
| 마나 물약 `src/art/ic-mpotion.webp` | 체력 물약 그림의 붉은 부분만 푸르게 바꿈 (크레딧 0) |
| 글꼴 | 주아 `games/hsummon/src/fonts`, Pretendard `games/idle/public/fonts` |
| 효과음 | 목록은 `src/sfx.ts` (다른 게임의 파일을 빌드할 때 가져옴). 이 게임만의 소리 일곱은 `src/snd/ed_*.mp3` (아래 '만든 소리') |
| 배경음 | `shared/audio/bgm/edungeon/main.mp3` · `boss.mp3` (이 게임 전용 곡. Scenario Lyria 4 로 만들어 이음새 없이 반복되게 잘랐다. 파일이 없으면 시아던전 곡을 튼다: `vite.config.ts` 의 `__OWN_BGM__`) |
| 지역 배경음 | `shared/audio/bgm/edungeon/{fire,water,wind,earth,dark}/main.mp3` (아래 '만든 소리'. 공용 모듈은 고치지 않고 `playBgm('edungeon/fire')` 처럼 폴더 이름으로 부른다. 파일이 없는 지역은 `main.mp3`: `__AREA_BGM__`) |
| 창 그림 `src/art/pic-*.webp` 40장 (직업 얼굴 12 · 보스 5 · 펫 10 · 알 5 · 거점 사람과 물건 · 심연 입구) | 이 게임의 3D 모델을 찍은 것 (`scripts/portraits.mjs`, 모델을 바꾸면 다시 돌린다) |
| 의뢰 아이콘 7개 | 위의 `src/art/ic-*.webp` 에 들어 있음 (`ic-kill` · `ic-elite` · `ic-floor` · `ic-boss` · `ic-pure` · `ic-fast` · `ic-chest`, `src/ui/core.ts` `draw`) |
| 로비 카드 `shared/images/card-edungeon.png` (· `.webp`) · 첫 화면 `src/art/title-{p,l,d}.webp` | 새로 그린 그림 (아래 '로비 카드와 첫 화면'). 원본 → 파일은 `scripts/key-art.py`. 전에는 3D 모델을 찍었다 (`scripts/card.mjs`, 이제 안 씀) |

## 만든 소리 (2026-12-28, Scenario 110 크레딧)

지역 곡 다섯은 Google Lyria 4 (`model_lyria-4`, WAV, 한 곡 20 크레딧 = 100), 효과음 일곱은 ElevenLabs Sound Effects v3 (`model_elevenlabs-sound-effects-v3`, 1~2 크레딧씩 = 10). 다시 뽑은 것은 없다. 원본은 `C:\Claude\edungeon-art\bgm2\`.

곡은 `main.mp3` 와 같은 형식이다: MP3 44.1kHz 스테레오 112kbps, -18.9 LUFS. 약 75초로 받은 것에서 마디 수가 딱 맞는 구간을 골라 (같은 가락이 다시 나오는 자리를 숫자로 찾았다) 끝 2초를 처음에 겹쳐 반복되게 잘랐다. 프롬프트는 모두 "Instrumental only, no vocals, no choir. Exploration theme for the … region of a mobile fantasy hack-and-slash action RPG: …" 로 시작하고 "About 75 seconds. Steady energy and volume …, no fade in, no fade out … loops seamlessly as background music." 로 끝난다. 작품 · 사람 이름은 넣지 않았다.

| 파일 | 길이 | 프롬프트의 가운데 (분위기 · 악기 · 빠르기) | asset id |
|---|---|---|---|
| `fire/main.mp3` 불타는 심연 | 63.4초 (28마디, 재 보니 106 BPM) | a burning abyss of lava rivers, scorched desert stone and ember light. Hot, driving and adventurous. Oud and plucked acoustic guitar riff in a Phrygian dominant flavour, low brass and cello melody, hand drums (darbuka, frame drum), deep bass, light shaker. 108 BPM, E Phrygian dominant | `asset_GfaJgAmHTRCe9P8vqLNjQF4h` |
| `water/main.mp3` 가라앉은 심연 | 54.2초 (21마디, 93 BPM) | a sunken castle deep under dark water, dripping halls and glowing bubbles. Mysterious, flowing and a little melancholy but warm. Harp and celesta arpeggios, marimba and kalimba ostinato, warm low strings, soft fretless bass, gentle brushed percussion, airy pads. 92 BPM, F sharp minor | `asset_bUgLLFkHPPveC73v3gpxz3Dv` |
| `wind/main.mp3` 몰아치는 심연 | 57.9초 (28마디, 116 BPM) | a frozen mountain gorge in an endless blizzard, snow wolves and ice. Cold, brisk and adventurous. Wooden flute and tin whistle melody, fast fiddle and hammered dulcimer ostinato, bodhran drum groove, plucked bass, high shimmering string pads. 116 BPM, A minor (Dorian) | `asset_8PHWCbaRQQggDbLNB9kZzJ38` |
| `earth/main.mp3` 무너진 심연 | 50.5초 (20마디, 95 BPM) | an ancient collapsed tower buried upside down in the deepest ground, heavy stone, moss and old guardian armour. Heavy, grounded and determined. Low taiko-like drums and floor toms in a steady march, bassoon and low horn melody, pizzicato double bass, wooden xylophone and plucked lute riff. 96 BPM, C minor | `asset_8Rod3DHYuYErE76N2kpGGfWu` |
| `dark/main.mp3` 별 없는 심연 | 55.4초 (24마디, 104 BPM) | a starless void with no sky and no floor, where something is swallowing the stars. Dark, tense and mysterious with a quiet heroic resolve, eerie but not horror. Music box and glassy bell motif, low pulsing synth bass with cello ostinato, deep sparse drums, airy pads, distant low piano. 104 BPM, B flat minor | `asset_oQZMVEpFdDvwkmW8i5nfNoyd` |

효과음은 MP3 44.1kHz 모노 64kbps 로 줄이고, 끝의 빈 소리를 자르고, 가장 큰 곳을 -3dB 쯤에 맞췄다 (일곱 개 합쳐 116KB). 못 받으면 전에 쓰던 소리가 난다 (`src/sfx.ts` 의 `ALT`).

| 파일 | 어디서 | 프롬프트 | asset id · 크레딧 |
|---|---|---|---|
| `ed_levelup` 1.8초 | 레벨 업 (싸우는 중 · 결과 화면) | Game level up jingle: a quick rising harp glissando into a bright triumphant brass and bell chord with a sparkling shimmer tail. Fantasy RPG, clean, short, no voice. | `asset_a6Eny3JBRw2L5df7eoRxHgus` · 1 |
| `ed_hero` 1.3초 | 영웅 장비가 떨어질 때 · 상자 · 결과 · 조합 | Rare item drop in a fantasy action RPG: a single clear crystal bell ping with a short magical shimmer. Clean game UI sound, no voice. | `asset_dyqzU3wuTK6az6Qc68gKGe3n` · 1 |
| `ed_legend` 2.0초 | 전설 장비 | Legendary item drop in a fantasy action RPG: a heavy metallic gong-like clang followed at once by a golden ringing chime and a beam of light rising whoosh. Rewarding, clean game sound, no voice. | `asset_Tuxrn8gjHWziyaKrku4Cy1Ym` · 1 |
| `ed_myth` 2.4초 | 신화 장비 (결과 화면 · 대장간) | Mythic item revealed in a fantasy action RPG: a deep bass boom, then a swelling magical surge that bursts into a huge shimmering crystal chord with sparkles raining down. Awe-inspiring, clean game sound, no voice. | `asset_uMP1CUKzhDYVAk3TZP8JEorS` · 2 |
| `ed_boss` 2.6초 | 보스 등장 | Boss entrance in a fantasy dungeon action RPG: a deep rumbling ground quake, a massive low war horn blast and a heavy stone impact with a dark reverberating tail. Menacing, cinematic, no voice, no music. | `asset_QfimS3ge5iHRUAbHEdJyAWcF` · 2 |
| `ed_bossdown` 2.1초 | 보스를 쓰러뜨린 순간 | Boss defeated in a fantasy dungeon action RPG: a giant creature collapses with a heavy thud, its magic shatters like breaking crystal and dissolves into a fading airy shimmer. Satisfying, no voice, no music. | `asset_XGJWnPFzz4BWJH5yrXUNwBHv` · 2 |
| `ed_hatch` 1.9초 | 펫의 알이 깨질 때 | A magical egg hatches in a cute fantasy game: two quick eggshell cracks, a soft pop, then a playful sparkling twinkle and a tiny happy magical chime. Light, cute, no voice. | `asset_2LxafKoGX7Gb1AUNDtdqi7hf` · 1 |

사람 귀로 들어 본 것이 아니다: 길이 · 형식 · 크기 · 이음새의 소리 크기만 숫자로 확인했다. 마음에 안 드는 곡은 같은 프롬프트로 다시 뽑아 (20 크레딧) 같은 이름으로 넣으면 된다.

## 로비 카드와 첫 화면 (2026-12-29, Scenario 103 크레딧)

3D 모델을 보랏빛 바탕에 세워 찍은 전의 그림은 던전이 안 보이고, 로비 카드에서는 일곱이 깨알만 했고, 다른 엘리멘탈 게임의 그린 그림과 화풍이 달랐다. 그래서 같은 화풍(밝은 2D 치비 일러스트)으로 새로 그렸다: 심연 던전의 큰 돌문과 아래로 내려가는 계단, 떠 있는 원소 결정을 배경으로 여섯 기사 (불 여 · 물 남 · 바람 여 · 땅 남 · 번개 남 · 어둠 여 — 전의 그림과 같은 여섯).

- 모델: GPT Image 2.5 Sunburst (`model_openai-gpt-image-2-5-sunburst`), quality high, 한 번에 2장씩 네 번 = 8장 (26 + 25 + 26 + 26 = 103). 다시 뽑은 것은 없다.
- 참고 그림 둘: ① 기사 생김새 = 전의 첫 화면 그림 (게임의 3D 모델 여섯, `asset_KP3rEYzR1hvoEdXbCxmDaJdt`) ② 화풍 = 엘리멘탈 소환사 키 그림 (`asset_81jme1LmsUdoK29PoSAgktzG`).
- 프롬프트의 뼈대 (네 장 모두): "… Use the first reference image ONLY for the character designs: redraw its six chibi heroes with exactly the same hair, faces, outfits, colours and weapons. Use the second reference image ONLY for the art style: bright, cheerful 2D anime chibi game illustration … Scene: … a colossal ancient stone archway gate opens onto … a stairway descending into glowing depths, floating elemental crystals … (기사 여섯의 머리 · 옷 · 무기를 하나씩 적음) … Bright and clear …, not scary, nothing murky or dark. Hands drawn correctly, each weapon held properly in a hand … No monsters. No text, no letters, no numbers, no logo, no watermark, no frame, no UI." 글자는 그리지 않고 화면(첫 화면) · `key-art.py`(카드)가 얹는다.
- 원본은 `C:\Claude\edungeon-art\keyart\` (고른 것과 안 고른 것 모두).

| 파일 | 크기 | 구도 (프롬프트에서 다른 부분) | 고른 것 · 안 고른 것 |
|---|---|---|---|
| `shared/images/card-edungeon.png` · `.webp` (640×400, webp 104KB) | 1536×960 | 셋만 크게: 가운데 불 기사, 왼쪽 물 기사, 오른쪽 어둠 법사가 달려드는 모습을 무릎 위로. 위 4분의 1 은 비움 (이름 자리) | `c1` `asset_6vvua3yA4ZC5tsHMDtWVf8EH` · `c2` `asset_pbXqrqTcx7FA8mHVGLhBPh9q` |
| `src/art/title-p.webp` 세로 (780×1600, 231KB) | 1024×2048 | 여섯이 가운데 띠 (높이의 38 ~ 72%) 에. 위 3분의 1 은 돌문과 빛 (제목 자리), 아래 4분의 1 은 계단 (단추 자리) | `p2` `asset_FVAnbZ5XKjH4MHt7W9ghoa3P` · `p1` `asset_3cHsvvtHoQ5YGfv4ftD2WgdH` (기사가 위로 올라와 제목과 겹침) |
| `src/art/title-l.webp` 가로 (1600×760, 262KB) | 2048×976 | 셋씩 왼쪽 · 오른쪽에, 가운데 3분의 1 은 문과 계단뿐 (제목 · 단추 자리) | `l2` `asset_yA5KQhpEV1thXezE7xFmkUCk` · `l1` `asset_VDtorNebD2jVUBnoitrdaStM` (칼끝이 단추 밑으로 들어감) |
| `src/art/title-d.webp` 덜 넓은 가로 (1296×864, 241KB) | 1536×1024 | 위와 같되 셋씩 앞뒤로 모아 3:2 에. 가로:세로가 7:4 보다 좁은 가로 화면 (태블릿 · PC 창) 에서 쓴다 — 넓은 그림은 양 끝 기사가 잘린다 (`style.css` 의 `max-aspect-ratio`) | `d2` `asset_9AgAXknghzsbJDUopPTxXNu6` · `d1` `asset_Ud4QG9J9cd9uqbxLDFcec24h` (화살이 그림 끝에 닿음) |

첫 화면의 배경은 `center 60% / cover` 다: 짧은 화면 (320×568) 에서 위가 아니라 위아래를 고루 잘라야 시작 단추가 기사 얼굴을 덮지 않는다. 카드를 다시 만들면 `python scripts/make-webp.py shared/images/card-edungeon.png` 도 돌린다 (`webp-sources.json`).
