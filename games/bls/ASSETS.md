# 시아블럭스와이프 그림

그림 파일은 솜뭉치 몸통 시트와 로비 카드 둘이고 (SpriteCook, 2026-12-17 · 36 크레딧 — asset id `spritecook-assets.json`), 나머지는 모두 캔버스 코드 그림이다 (`src/ui/art.ts`, 로고 장식 `src/ui/logo.ts`).

| 쓰는 곳 | 자리 |
| --- | --- |
| 솜뭉치 8색 몸통 (색마다 머리 장식이 달라 색약이어도 구별: 리본 · 방울 · 잎 · 새싹 · 구름 · 지느러미 · 별 · 하트) | `public/art/fluffs.webp` — 256×256 칸 4×2, `FLUFFS` 순서, **얼굴 없음**. `art.ts` `body` 가 칸을 크기마다 한 번 줄여 둔다. 못 불러오면 예전 코드 그림 (`deco` · 털 뭉치) |
| 솜뭉치 눈 · 입 · 그림자 · 깜빡임 · 신남 · 산타 모자 | 코드 (`art.ts` `drawFluff`) — 보는 쪽 · 표정이 움직여야 해서 그림 위에 얹는다 |
| 구덩이 · 얼음 · 물음표 · 막대 · 화살표 · 문 · 가시 · 상자 | `art.ts` `drawPit` · `drawGate` · `drawSpike` · `drawCrate` (구덩이 · 파티클 색은 `FLUFFS` 의 색 그대로 — 그림과 같은 색이다) |
| 판 바닥 · 테두리 (테마) | `art.ts` `paintStatic` + `themes.ts` |
| 로비 카드 | `shared/images/card-bls.png` / `.webp` 640×400 (SpriteCook 한 장 그림, 글자 없음) |

- 솜뭉치 시트 다시 만들기: SpriteCook 원본(1376×768, 4×2)을 받아 `python scripts/art.py fluffs <파일>`. 칸마다 몸통(머리 장식을 뺀 아래쪽의 가장 넓은 폭)을 재어 **몸통 가운데 (128, 142) · 몸통 너비 168** 로 맞춘다 = 코드 그림의 몸통 캔버스(130 단위)와 같은 자리라 눈 · 입이 어긋나지 않는다. 새 색을 더하거나 다시 그릴 때는 얼굴 없이 그려 달라고 해야 한다.
- 로비 카드 다시 만들기: `python scripts/art.py card <파일>` → 저장소 맨 위에서 `python scripts/make-webp.py shared/images/card-bls.png`. 예전 코드 그림 카드는 `scripts/card.html` 에 남아 있다.

참고 화면의 캐릭터를 베끼지 않는다.
