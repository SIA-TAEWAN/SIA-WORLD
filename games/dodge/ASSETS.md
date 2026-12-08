# 시아피구 그림 메모

## 지금 쓰는 그림 (다른 곳에서 빌림)

- 선수 13명: 공용 옆모습 시트 `shared/images/side/<id>.png` (0 idle · 1–4 run · 5–6 jump · 7 hurt · 8 attack), 얼굴 `shared/images/zodiac/face`, 전신 `shared/images/zodiac/full` (팀 짜기 · 컷인).
- 요괴 팀: 시아열두길 `games/twelve/public/art/e-*.png` · `b-*.png` (빌드할 때 가져옴, `src/assets.ts`). 한 장짜리라 달리기 · 던지기 동작 없이 기울이기 · 통통 튀기로 움직임을 흉내 냄.
- 로비 카드 `shared/images/card-dodge.png` = `art/dodge/card.py` 로 기존 그림을 합성.

## 코드로 그린 것 → 나중에 SpriteCook 으로 (REDRAW-QUEUE 20)

1. 체육관 배경 (관중석 · 관중 · 현수막 · 나무 바닥) — `scene.ts` `drawBg`. 960×540 이상, 코트 원근과 맞게.
2. 요괴 경기장 결승 배경 (염라 대왕단) — 같은 곳, `arena`.
3. 피구공 (빨간 고무공) + 필살슛 효과 26종 (불꽃 · 물결 · 번개 · 분신 등) — 지금은 색 · 꼬리 · 잔상만.
4. 필살슛 컷인 배경 띠 (집중선) — 지금은 코드 집중선 + 전신 그림.
5. 요괴 옆모습 동작 (달리기 · 던지기 · 맞음) — 리그 8팀 주장 먼저.
6. 팀 유니폼 (색 바뀌는 조끼) — PRD 7 의상, 아직 기능 없음.
7. 조작 버튼 아이콘 (던지기 · 패스 · 받기 · 점프 · 달리기), 결과 화면 트로피 · MVP 별.

## pixelfx 효과 (2026-12-08)

- 그림: `shared/images/pixelfx/<이름>.webp` — pixelfx (MIT, © Patch · Hugo Duprez, https://github.com/patch-gg/pixelfx, 라이선스 `shared/images/pixelfx/LICENSE.txt`) 의 효과를 `art/pixelfx/build.py` 로 구운 것. 원본 id 는 `shared/pixelfx-pack.js` 의 `src`.
- 재생: `shared/pixelfx.js` (`src/ui/scene.ts`). 화면 그리기에만 쓰고 규칙 · 서버 검증과는 무관. 그림을 못 읽으면 효과만 빠지고 원래 코드 효과는 그대로.
- 쓰는 곳: 필살슛 불꽃 꼬리 `fireball` (공 지름의 약 4배, 날아가는 쪽으로 돌림), 맞음 `hit` · 필살 맞음 = 효과별 `crit` / 폭발 `boom` / 땅울림 `blunt` / 기절 `zap` / 얼음 `frost` / 느려짐 `splash`, 받기 `collect`, 탈락 `poof`.
