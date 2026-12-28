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
| 효과음 | 목록은 `src/sfx.ts` (다른 게임의 파일을 빌드할 때 가져옴) |
| 배경음 | `shared/audio/bgm/edungeon/main.mp3` · `boss.mp3` (이 게임 전용 곡. Scenario Lyria 4 로 만들어 이음새 없이 반복되게 잘랐다. 파일이 없으면 시아던전 곡을 튼다: `vite.config.ts` 의 `__OWN_BGM__`) |
| 창 그림 `src/art/pic-*.webp` 40장 (직업 얼굴 12 · 보스 5 · 펫 10 · 알 5 · 거점 사람과 물건 · 심연 입구) | 이 게임의 3D 모델을 찍은 것 (`scripts/portraits.mjs`, 모델을 바꾸면 다시 돌린다) |
| 의뢰 아이콘 7개 | 위의 `src/art/ic-*.webp` 에 들어 있음 (`ic-kill` · `ic-elite` · `ic-floor` · `ic-boss` · `ic-pure` · `ic-fast` · `ic-chest`, `src/ui/core.ts` `draw`) |
| 로비 카드 `shared/images/card-edungeon.png` · 첫 화면 `src/art/title-{p,l}.webp` | 이 게임의 3D 모델(여섯 직업과 심연의 보스)을 찍은 것 (`scripts/card.mjs`) |
