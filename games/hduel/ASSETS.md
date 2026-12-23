# 해피듀얼 그림 목록

유닛 그림은 `src/board/looks.ts`가 고릅니다. `public/art/units/<유닛 id>_<★>.webp` 파일을 넣으면 코드 수정 없이 그 유닛 · 단계의 임시 그림을 대신합니다 (256px WebP, 오른쪽을 보는 옆모습, 투명 배경, 발이 바닥). 얼굴 카드는 `<유닛 id>_face.webp`가 있으면 그것을, 없으면 ★3 그림을 씁니다.

## 지금 쓰는 그림

| 유닛 | 그림 | 나온 곳 |
| --- | --- | --- |
| 불 · 물 · 바람 · 땅 기사 (`k_fire` `k_water` `k_wind` `k_earth`) | 기사 뼈대 (★1~★3 = 1차 · 2차 · 3차 전직, ★4 = 3차 + 빛) | `games/idle/public/art/rigs` (빌드 때 가져옴) |
| 번개 · 자연 · 독 · 중력 · 빛 · 어둠 기사 | 위 네 기사 뼈대에 원소 색을 입힌 **임시 그림** | 같음 |
| 킹 슬라임 · 고목 트렌트 · 심연의 바다뱀 · 사막의 스핑크스 · 화염 드래곤 · 타락한 기사 | 원작 보스 그림 한 장 (★에 따라 크기만 다름) | `games/idle/public/art/mobs` |
| 천공의 용 (`b_sky`) | 서리 용 그림에 색을 입힌 **임시 그림** | 같음 |
| 탑의 지배자 · 대지의 거신 · 정령성의 수호 거신 | `public/art/units/b_tower_3.webp` `b_giant_3.webp` `b_guardian_3.webp` | 원작 `game/art/{tower,wboss,raid}/boss_side.png` → `scripts/copy-art.py` |
| 화면 틀 · 아이콘 · 기술 아이콘 · 효과 · 전장 배경 · 글꼴 · 효과음 | — | `games/idle/public` (빌드 때 가져옴) |
| 로비 카드 `shared/images/card-hduel.png` · `.webp` | 위 그림을 모아 만든 것 (새로 뽑지 않음) | — |

## 아직 없는 그림 (59장, `PRD.md` ‘그림 제작’)

Scenario로 뽑은 그림은 아직 없습니다. 뽑으면 아래 표에 asset id와 프롬프트를 적습니다.

| 파일 | Scenario asset id | 모델 | 프롬프트 |
| --- | --- | --- | --- |
| (없음) | | | |
