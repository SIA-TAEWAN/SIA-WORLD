# 시아블럭스와이프 그림

그림 파일은 로비 카드 하나뿐이고 게임 안은 모두 캔버스 코드 그림이다 (`src/ui/art.ts`, 로고 장식 `src/ui/logo.ts`).

| 쓰는 곳 | 자리 |
| --- | --- |
| 솜뭉치 8색 (색마다 머리 장식이 달라 색약이어도 구별) | `art.ts` `FLUFFS` · `drawFluff` (몸통은 색 · 크기마다 한 번 그려 둔다) |
| 구덩이 · 얼음 · 물음표 · 막대 · 화살표 · 문 · 가시 · 상자 | `art.ts` `drawPit` · `drawGate` · `drawSpike` · `drawCrate` |
| 판 바닥 · 테두리 (테마) | `art.ts` `paintStatic` + `themes.ts` |
| 로비 카드 | `shared/images/card-bls.png` / `.webp` 640×400 (`scripts/card.html` 로 만듦, 코드 그림) |

참고 화면의 캐릭터를 베끼지 않는다.
