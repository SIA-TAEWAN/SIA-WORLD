# 엘리멘탈 던전 그림 · 소리

유료 생성은 불 기사 하나입니다 (시나리오 199 크레딧: 기준 그림 2장 23 · 모델 80 · 동작 3개 96).

| 무엇 | 어디서 |
|---|---|
| 불 기사 `src/art/knight-fire.glb` · `.webp` | 원작 불 기사 그림 → GPT Image 2.5 Sunburst(정면 전신) → Meshy T3(5,207 삼각형) → Meshy Animation(89 대기 · 658 달리기 · 105 3연타). 원본은 `C:\Claude\edungeon-art\fire\`, 합치기는 `scripts/knight-glb.mjs`, 화면은 `src/gfx/hero3d.ts`. 칼 · 망토는 코드 |
| 물 · 바람 · 땅 기사 · 몬스터 16종 · 보스 4종 · 거점 인물과 물건 · 벽 · 바닥 | 코드로 만든 저폴리곤 모델 (`src/gfx/knight.ts` · `models.ts` · `stage.ts`) |
| 원소 · 메뉴 · 장비 · 스킬 아이콘 | `games/idle/public/art/{icons,items,skills}` 를 빌드할 때 가져옴 |
| 보조 무기 · 허리띠 · 목걸이 · 조각 · 가방 · 보석 | `src/ui/core.ts` 의 SVG |
| 글꼴 | 주아 `games/hsummon/src/fonts`, Pretendard `games/idle/public/fonts` |
| 효과음 | 목록은 `src/sfx.ts` (다른 게임의 파일을 빌드할 때 가져옴) |
| 배경음 | `shared/audio/bgm/edungeon/main.mp3` · `boss.mp3` (아직 없음, 없으면 조용하다) |
| 로비 카드 `shared/images/card-edungeon.png` | 이 게임의 보스전 화면 (640×400) |
