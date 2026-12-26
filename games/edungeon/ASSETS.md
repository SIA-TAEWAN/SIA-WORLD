# 엘리멘탈 던전 그림 · 소리

유료 생성은 기사 넷과 보스 넷입니다 (시나리오 합계 1,140 크레딧. 보스 넷 412 = 하나에 그림 23 + 모델 80. 기사 728: 불 기사 199 · 불 기사 동작 5개 160 · 물 · 바람 · 땅 기사 369 = 한 명에 그림 23 + 모델 80 + 뼈대 20).

| 무엇 | 어디서 |
|---|---|
| 기사 넷 `src/art/knight-{fire,water,wind,earth}.glb` · `.webp` | 원작 기사 그림 → GPT Image 2.5 Sunburst(정면 전신) → Meshy T3(5,200 ~ 5,330 삼각형) → Meshy Rigging. 원본은 `C:\Claude\edungeon-art\<기사>\`, 줄이기는 `scripts/knight-glb.mjs body`, 화면은 `src/gfx/hero3d.ts`. 무기 · 망토는 코드 |
| 기사 동작 `src/art/knight-moves.glb` (넷이 같이 씀) | Meshy Animation 8개: 89 대기 · 658 달리기 · 105 3연타 · 178 피격 · 8 쓰러짐 · 242 휘둘러 베기 · 240 찌르기 · 102 내려찍기. 합치기는 `scripts/knight-glb.mjs moves` |
| 보스 넷 `src/art/boss-{0..3}.glb` · `.webp` | 원작 보스 그림 → GPT Image 2.5 Sunburst(전신) → Meshy T3(9,048 ~ 10,502 삼각형). 원본은 `C:\Claude\edungeon-art\boss\raw\`, 줄이기는 `scripts/knight-glb.mjs still`. 뼈와 동작은 코드 (`src/gfx/boss3d.ts`), 태양 고리와 도는 보석도 코드 |
| 몬스터 16종 · 보스 임시 모델(받는 동안) · 거점 인물과 물건 · 벽 · 바닥 | 코드로 만든 저폴리곤 모델 (`src/gfx/models.ts` · `stage.ts`) |
| 임시 기사 (모델을 받는 동안 · 못 받았을 때) | 코드로 만든 모델 `src/gfx/knight.ts` |
| 원소 · 메뉴 · 장비 · 스킬 아이콘 | `games/idle/public/art/{icons,items,skills}` 를 빌드할 때 가져옴 |
| 보조 무기 · 허리띠 · 목걸이 · 조각 · 가방 · 보석 | `src/ui/core.ts` 의 SVG |
| 글꼴 | 주아 `games/hsummon/src/fonts`, Pretendard `games/idle/public/fonts` |
| 효과음 | 목록은 `src/sfx.ts` (다른 게임의 파일을 빌드할 때 가져옴) |
| 배경음 | `shared/audio/bgm/edungeon/main.mp3` · `boss.mp3` (아직 없음. 없는 동안은 시아던전 곡을 튼다: `vite.config.ts` 의 `__OWN_BGM__`) |
| 창 그림 `src/art/pic-*.webp` 13장 (기사 얼굴 · 보스 · 거점 사람과 물건 · 심연 입구) | 이 게임의 3D 모델을 찍은 것 (`scripts/portraits.mjs`, 모델을 바꾸면 다시 돌린다) |
| 의뢰 아이콘 6개 | 코드로 그린 SVG (`src/ui/core.ts` `DRAW`) |
| 로비 카드 `shared/images/card-edungeon.png` | 이 게임의 보스전 화면 (640×400) |
