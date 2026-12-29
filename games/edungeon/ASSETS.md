# 엘리멘탈 나이츠: 원소의 심연 그림 · 소리

2026-12-29 에 더한 변종 · 보스 · 펫 · 소리 (2,928 크레딧) 는 아래 '변종 30종 · 악몽과 지옥의 보스 · 펫'. 그 전의 유료 생성은 직업 여섯 × 남녀 12명, 보스 넷, 새 스킬 아이콘 8개입니다. 먼저 만든 기사 넷(남)과 보스 넷은 시나리오 1,140 크레딧, 나중에 더한 8명은 1,124 크레딧 (그림 약 193 · 모델 8 × 80 · 뼈대 8 × 20 · 동작 4 × 32 · 아이콘 3)입니다.

(1,140의 내역: 보스 넷 412 = 하나에 그림 23 + 모델 80. 기사 728: 불 기사 199 · 불 기사 동작 5개 160 · 물 · 바람 · 땅 기사 369 = 한 명에 그림 23 + 모델 80 + 뼈대 20).

| 무엇 | 어디서 |
|---|---|
| 직업 여섯 × 남녀 `src/art/knight-{fire,water,wind,earth,lightning,dark}-{m,f}.glb` · `.webp` | 원작 기사 그림(새 8명은 먼저 만든 기사 그림을 본보기로) → GPT Image 2.5 Sunburst(정면 전신) → Meshy T3(4,700 ~ 5,350 삼각형) → Meshy Rigging. 원본은 `C:\Claude\edungeon-art\<기사>\`, 줄이기는 `scripts/knight-glb.mjs body`, 화면은 `src/gfx/hero3d.ts`. 무기 · 망토는 코드 |
| 기사 동작 `src/art/knight-moves.glb` (열둘이 같이 씀) | Meshy Animation 12개: 89 대기 · 658 달리기 · 105 3연타 · 178 피격 · 8 쓰러짐 · 242 휘둘러 베기 · 240 찌르기 · 102 내려찍기 · 224 활쏘기 · 158 구르기 · 129 주문 · 125 모아서 주문. 합치기는 `scripts/knight-glb.mjs moves` |
| 보스 다섯 `src/art/boss-{0..4}.glb` · `.webp` | 원작 보스 그림 → GPT Image 2.5 Sunburst(전신) → Meshy T3(8,632 ~ 10,502 삼각형). 원본은 `C:\Claude\edungeon-art\boss\raw\`, 줄이기는 `scripts/knight-glb.mjs still`. 뼈와 동작은 코드 (`src/gfx/boss3d.ts`), 태양 고리 · 도는 보석 · 별 고리도 코드. 다섯째(별을 삼킨 자)는 임시 모델의 생김새로 새로 그렸다 |
| 몬스터 31종 `src/art/mob-*.glb` · `.webp` | GPT Image 로 그린 전신 그림 → Meshy T3 → `scripts/knight-glb.mjs mob` (삼각형 4,400 이하, 그림 512px). 뼈 없이 `src/gfx/mob3d.ts` 가 다리와 흔들림을 심는다. 나머지 변종 30종은 `foe-*` (아래). 이름 끝에 2 가 붙은 10종은 변종(뛰어 찍기 · 포격)의 모델: 839 크레딧 = 밑그림 3장 39 + 모델 10 × 80, 원본은 `C:\Claude\edungeon-art\mobs2\` |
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
| 효과음 | 목록은 `src/sfx.ts` (다른 게임의 파일을 빌드할 때 가져옴). 이 게임만의 소리 일곱은 `src/snd/ed_*.mp3` (아래 '만든 소리'), 타격 · 스킬 소리 열아홉은 `src/snd/own/*.mp3` (아래 '타격 · 스킬 소리') |
| 배경음 | `shared/audio/bgm/edungeon/main.mp3` · `boss.mp3` (이 게임 전용 곡. Scenario Lyria 4 로 만들어 이음새 없이 반복되게 잘랐다. 파일이 없으면 시아던전 곡을 튼다: `vite.config.ts` 의 `__OWN_BGM__`) |
| 지역 배경음 | `shared/audio/bgm/edungeon/{fire,water,wind,earth,dark}/main.mp3` (아래 '만든 소리'. 공용 모듈은 고치지 않고 `playBgm('edungeon/fire')` 처럼 폴더 이름으로 부른다. 파일이 없는 지역은 `main.mp3`: `__AREA_BGM__`) |
| 거점 배경음 | `shared/audio/bgm/edungeon/town/main.mp3` (54.2초). 엘리멘탈 나이츠의 마을 곡 `game/audio/music/town.ogg` (`asset_nQR3bWExf3PTzdjrAfHhbGiK`) 를 MP3 44.1kHz 스테레오 112kbps 로 바꾼 것 (0 크레딧). 못 받으면 공용 모듈이 로비 곡을 튼다 |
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

## 변종 30종 · 악몽과 지옥의 보스 · 펫 (2026-12-29, Scenario 2,904 크레딧)

있는 것을 먼저 썼다: 변종 30종 가운데 열둘은 엘리멘탈: 멈춘 종의 모델이고, 새로 만든 것도 원작 엘리멘탈 나이츠의 그림이 있으면 그 그림으로 만들었다. 내역은 그림 26장 104 (한 장 4) + 모델 35개 2,800 (하나 80: 변종 18 + 다시 만든 2 · 보스 10 · 펫 5).

- 그림: GPT Image 2.5 Sunburst (`model_openai-gpt-image-2-5-sunburst`, 1024², quality medium). 프롬프트의 뼈대: 본보기 그림을 붙이고 "Full-body picture of one cute but fierce fantasy game monster for image-to-3D conversion, in exactly the same bright 2D cartoon style … solid chunky shapes, everything attached to the body … Plain flat grey background, no ground, no shadow, no text". 보스는 지금 보스의 그림을 붙이고 "Keep the SAME character as the reference image … but as its NIGHTMARE (HELL) form, clearly more menacing … same body proportions"
- 모델: Meshy T3 (`model_meshy-t3-smart-topology`). 원본은 `C:\Claude\edungeon-art\{mobs3,boss-wild,pets}\raw\`, 줄이기는 `scripts/knight-glb.mjs mob` · `still`. 뼈와 동작은 코드 (`src/gfx/more3d.ts`)

| 다시 쓴 모델 (0 크레딧) | 어디서 |
|---|---|
| `foe-0-shield2` 거인 · `foe-1-shoot3` 히드라 · `foe-2-rush3` 그리폰 · `foe-3-shield3` 골렘 | 멈춘 종의 보스 원본 (`C:\Claude\ebell-art\boss\raw\`) 을 몬스터 크기로 줄임 |
| 땅 돌격 · 사격 · 방패 · 자폭, 어둠 돌격 · 사격 · 방패 둘 | `games/ebell/src/art/foe/{vwolf,vlizard,sentinel,spark,nrush,nshoot,nshield,nfly}` 를 빌드할 때 가져옴 (`more3d.ts` 의 `KIN`) |

| 변종 `src/art/` `.glb` · `.webp` | 무엇 | 그림 | 그림 asset id | 모델 asset id |
|---|---|---|---|---|
| `foe-0-rush3` | 불 황소 | 새로 그림 | `asset_gJo8AaxNrjoUJj146ZNM9BJx` | `asset_TTKZ2NBc86syhSWsek64ACaN` |
| `foe-0-shoot3` | 전갈 | 있던 그림 | `asset_MxcDeV4TawF6tREoy55d4pYw` | `asset_wavCQ5Qb8vPxdFaTTdXxEbju` |
| `foe-0-shield3` | 아누비스 문지기 | 새로 그림 | `asset_h8tn42vQYgK1H9SDgsJDHd4Q` | `asset_nEWGFUUsJXygH2DeCqFHG6KQ` |
| `foe-0-bomb2` | 불씨 항아리 | 새로 그림 | `asset_JUowJFdgYretonCJEVdx7WGT` | `asset_KU2pQuR4dSnkgs73gPYZGwhY` |
| `foe-0-bomb3` | 불 선인장 | 새로 그림 | `asset_MpQoEtLgySVkpw37iPmzNoNT` | `asset_81PaX8xwUGe9rqnvENxMpFn5` |
| `foe-1-rush3` | 아기 바다뱀 | 있던 그림 | `asset_czC4eS7kauDnkWoG6d8U5nrt` | `asset_m8BwnnDk5pi2EtM1rnmsZV1L` |
| `foe-1-shield2` | 바다코끼리 | 새로 그림 | `asset_BiA7oNUzxDaUbMgoE4Fg3Ehr` | `asset_X5nh1aktMUjqeGvTRhdQUVM7` |
| `foe-1-shield3` | 불가사리 | 새로 그림 | `asset_CpFDrE4eW19bg8VQYnS7NRkm` | `asset_RGgLTALvqcw4LNbYbKymfEFv` |
| `foe-1-bomb2` | 아귀 | 새로 그림 | `asset_GJyuXBGNByZD354rU2cNr2fw` | `asset_SWeeo5pSFLq6daa94gxauLsN` |
| `foe-1-bomb3` | 해파리 | 다시 그림 (첫 모델 `asset_Zxt4ttu48VN6YjLDWHBx7FU7` 은 납작해서 버림) | `asset_zucY52embfQZz7EHqx4S8jzz` | `asset_B2aNdCSC5aU7JSDTR6vmW5cs` |
| `foe-2-shoot3` | 눈 올빼미 | 새로 그림 | `asset_TFDL7SEgwUXvR3YA2dPAs2wX` | `asset_nonVaeAQBDVKLP965LKF3oQF` |
| `foe-2-shield2` | 아기 매머드 | 새로 그림 | `asset_G6dTa42RaDX6YgQHMULPh7AJ` | `asset_VEV4hpLC3GTUgGNjW1oDxmG8` |
| `foe-2-shield3` | 얼음 고슴도치 | 새로 그림 | `asset_bpBGTKcSbnnzYADJ77TSVULJ` | `asset_gm2jhzajg2FeprBjZUcQJV3Y` |
| `foe-2-bomb2` | 눈사람 | 새로 그림 | `asset_CMUnkcEgf7eV4ULUHc8Kt1r6` | `asset_PvNrZycgH7U4GGgb9EmaM74b` |
| `foe-2-bomb3` | 구름 양 | 새로 그림 | `asset_Y5D13VYppjcsRUM91rt5zytV` | `asset_vdw7brFJ4gpe8LteQqa6JeiF` |
| `foe-3-bomb2` | 미라 | 있던 그림 | `asset_RVxi2ccV7Rsy3n9QYhi9JLUT` | `asset_bRxA4FLnDN68PV6xTERkDUsZ` |
| `foe-4-bomb2` | 도깨비불 | 다시 그림 (첫 모델 `asset_R7PJaG1m1GPv8DoLZifMjzs1` 은 입이 둘이라 버림) | `asset_bB4dpvn1cutQB32brpgMxQy2` | `asset_6G2dHFzUnEB4Qmmcu14vE98Z` |
| `foe-4-bomb3` | 박쥐 | 있던 그림 | `asset_f57Dqy3Nh3VyCWP2XD8ZMqEd` | `asset_4J4Zw1W11gSaV8LD3W5Sf6xo` |

| 보스 (n 악몽 · h 지옥) | 그림 asset id | 모델 asset id |
|---|---|---|
| `wild-0n` | `asset_UybFfvAdRW4TpiN34SQK4TLo` | `asset_U2tvTmkEzdhQw1GLsg9mG4Mv` |
| `wild-0h` | `asset_urhJaXxmSUzBwXakmPbJqDRZ` | `asset_cCDyvZS4eWD3WZ3tpC4FB4Dr` |
| `wild-1n` | `asset_TEpuTrGokdrusxUXKxbpX89k` | `asset_D5Z67mPWuyE5VgqP2nqWPEzd` |
| `wild-1h` | `asset_vDDxc2fnzee9BUCGKiP39Lis` | `asset_TXriJdjMDQXYeSxnRgVQb9yS` |
| `wild-2n` | `asset_PcrwRA2drf8tej9m8JFHBqNW` | `asset_fzWxz2UppUB2BnL7mGDgamqu` |
| `wild-2h` | `asset_ycGcUSGh8Udor6kRKMdFjUTe` | `asset_GvgXcvA25odDRBbF5hWZDXDZ` |
| `wild-3n` | `asset_683RPQtkqsrdMehQSyRrv3yX` | `asset_S21YNbzb3dDiioRrteXm1c3R` |
| `wild-3h` | `asset_sq5Qz2ebQdKZBJGTsEUiv5Lp` | `asset_2vXN2nwgQ4i3ZyLqBmbeBpne` |
| `wild-4n` | `asset_LUTtNonUe1SEAMqRA91m81uj` | `asset_NjC4YmAYY37jG5JjsLieBB3v` |
| `wild-4h` | `asset_wfZsd82MbBSvvfNhUfxbDcmu` | `asset_8ZGGXhyyXCe5hR74LqNQ6xE8` |

| 펫 | 그림 | 그림 asset id | 모델 asset id |
|---|---|---|---|
| `pet-0` | 새로 그림 | `asset_6nn5ETQFmphVoJg4rp62DEhp` | `asset_uLz3qDx3ENiRBcbKYPpoovaS` |
| `pet-1` | 있던 그림 | `asset_YwLAkhun9oFd2ekCRFJXfbzM` | `asset_N5u8pLyRb9HhuhEu2uabDXif` |
| `pet-2` | 있던 그림 (`b_dragon_1`) | — | `asset_aMyEqvQvMQ4hkhnUchkWTwBP` |
| `pet-3` | 있던 그림 | `asset_M5yxoqGYWH69nR9Jrhyb5sxq` | `asset_Mfyvf77ptEjoDdxmVgTJWpiW` |
| `pet-4` | 새로 그림 | `asset_eYBjtz43354ecqiwmMKh8Cst` | `asset_xUuMPBHXEufznG1Toy9NPY6C` |

펫 0 의 첫 그림 `asset_PSst65FmqMHqxtkYj4GktPJv` 은 쓰지 않았다. 희귀한 색은 같은 파일의 색을 코드로 돌린 것.

## 타격 · 스킬 소리 (2026-12-29, Scenario 24 크레딧)

ElevenLabs Sound Effects v3, 하나에 1 크레딧. 스무 가지를 뽑고 넷을 다시 뽑았다 (불 · 휘두르기 · 함정 · 바람). 휘두르는 소리는 둘 다 쓸 만하지 않아 전의 것을 그대로 쓰고, 바람은 처음 것이 나았다. 쓴 것은 열아홉이다. 원본은 `C:\Claude\edungeon-art\sfx3\`. 자르고 MP3 44.1kHz 모노 64kbps, 가장 큰 곳 -3dB 로 맞췄고 (합쳐 92KB), 크기는 전의 소리와 같은 세기가 되게 숫자로 맞췄다 (`src/own.ts`). 파일 이름이 `sfx()` 의 이름이다. 못 받으면 전의 소리가 난다. 사람 귀로 들어 본 것이 아니다.

| `src/snd/own/` | 어디서 | 프롬프트의 가운데 | asset id |
|---|---|---|---|
| `hit` 0.26초 | 맞힘 | one sword slash landing on a monster, sharp blade cut with a fleshy thud | `asset_1sFNyXsK9PG3SQT29R3DBhre` |
| `hit_heavy` 0.45초 | 정예 · 보스 처치, 큰 공격 | heavy greatsword blow into an armoured monster, crunching armour | `asset_Qb5VBZ3WWzmEJetJ9y5DPDGo` |
| `crit` 0.33초 | 치명타 | bright metallic blade ring with a hard snapping impact | `asset_a9cE7Yfad6iWjbZ63iLcp27z` |
| `monster_die` 0.45초 | 처치 | small monster bursts into magic dust, soft crunch and puff | `asset_oFgPt5Lq1sgoRfpnE9fiHHtB` |
| `hurt` 0.33초 | 내가 맞음 | knight in plate armour takes one blow, body thud and armour rattle | `asset_uWuSDcKqvmr99LXFpCAmbPSU` |
| `w_bow` 0.28초 | 활 · 석궁 | tight bowstring twang and the arrow whistling away | `asset_6PkQhCa8W64vxzchfZ756s7m` |
| `w_magic` 0.27초 | 지팡이 · 마도서 | small magic bolt leaving a staff, airy shimmer and soft pop | `asset_JG5nom9Py82wUbVf5LyK8mFT` |
| `skill_fire` 0.75초 | 불 스킬 | loud fireball whoosh, crackling flames flare up and roar past | `asset_GpWiTGEk3tacoDPbnfU1Md3r` |
| `skill_water` 0.9초 | 물 스킬 | strong wave surges and splashes with a liquid shimmer | `asset_11gfLVetmWHjLrEGd9YfLE1D` |
| `skill_wind` 0.8초 | 바람 스킬 | sharp icy gust and spinning wind blade whooshing past | `asset_A8ebRPG1f9rza7oaWiryqMgS` |
| `skill_earth` 0.9초 | 땅 스킬 | rock spikes burst out of the ground, deep stone crack and rubble | `asset_S4LeuSFmzRPzgQJREwX29Xod` |
| `ult_cutin` 0.9초 | 비기 | ultimate sword technique, short rising charge then a huge magical blast | `asset_GT8ceMkA5wBcevgqJ8MSnW5Q` |
| `boss_charge` 1.0초 | 보스의 분노 | giant boss gathers power, low menacing growl with rumbling energy | `asset_7RLrYw4gA62wGvgaq1Wm31Fw` |
| `roll` 0.3초 | 구르기 | quick dodge roll on stone, cloth and light armour rustle | `asset_qBDehYwzPbKATv7CsJQnx3EY` |
| `shield` 0.42초 | 막기 스킬 | blow blocked by a heavy metal shield, one solid clang | `asset_mXYhq32STgV36LcoMn4U1eM5` |
| `warp` 0.38초 | 순간 이동 | quick inward swoosh and a crystal-like shimmer pop | `asset_ZmABdCFYXGimiVL8u61pLLj7` |
| `trap` 0.3초 | 함정 | metal spikes snapping up, hard metallic shing and clank | `asset_DX3SpVZGHorzmpahoJMiHUkG` |
| `chest` 0.8초 | 상자 | old wooden chest opens, latch, creak, coins and a sparkle | `asset_zox7jeUDAgRTqo2YfZB7S9jx` |
| `strike` 0.33초 | 대장간 망치 | blacksmith hammer strike on glowing steel, bright clang | `asset_RJe5DuJnUUrYbCbgbb3AHEFE` |

고르지 않은 것: `asset_w3jgAmK1SSdakysMtjEiJc4Q` (불, 웅웅거림뿐) · `asset_Xqv4xwyT59UnHaqVMEN7hag7` · `asset_uJkqjThCzwCBEQ9hXCFgDCSH` (휘두르기) · `asset_fkVKihPGT9E2vxENCBs2iG8J` (함정, 너무 작음) · `asset_eWRuMx36k4qrBGsEDYR7ofxj` (바람).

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
