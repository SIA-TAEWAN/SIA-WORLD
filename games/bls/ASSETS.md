# 시아블럭스와이프 그림

그림 파일은 솜뭉치 몸통 시트 · 로비 카드 (SpriteCook, 2026-12-17 · 36 크레딧) 와 기본 테마 바닥 칸 · 나무 상자와 가시 · 화면 바탕 (2026-12-18 · 36 크레딧) 이고 (asset id `spritecook-assets.json`), 나머지는 캔버스 코드 그림이다 (`src/ui/art.ts`, 로고 장식 `src/ui/logo.ts`).

| 쓰는 곳 | 자리 |
| --- | --- |
| 솜뭉치 8색 몸통 (색마다 머리 장식이 달라 색약이어도 구별: 리본 · 방울 · 잎 · 새싹 · 구름 · 지느러미 · 별 · 하트) | `public/art/fluffs.webp` — 256×256 칸 4×2, `FLUFFS` 순서, **얼굴 없음**. `art.ts` `body` 가 칸을 크기마다 한 번 줄여 둔다. 못 불러오면 예전 코드 그림 (`deco` · 털 뭉치) |
| 솜뭉치 눈 · 입 · 그림자 · 깜빡임 · 신남 · 산타 모자 | 코드 (`art.ts` `drawFluff`) — 보는 쪽 · 표정이 움직여야 해서 그림 위에 얹는다 |
| 구덩이 · 얼음 · 물음표 · 막대 · 화살표 · 문 | 코드 `art.ts` `drawPit` · `drawGate` (구덩이 · 파티클 색은 `FLUFFS` 의 색 그대로 — 그림과 같은 색이다). 구덩이 바닥에는 그 색 솜뭉치의 **머리 장식 표식** (리본 · 방울 · 잎 …, 코드 `deco`) 이 있어 색약이어도 모양으로 짝을 찾는다 (얼음 · 물음표일 때는 숨김) |
| 나무 상자 · 쇠띠 상자 (기본 테마) · 가시 내림 / 올림 (모든 테마) | `public/art/props.webp` — 224×256 칸 넷이 가로로 (몸통 192×192 가 칸의 (16, 48) 에: 위는 솟은 가시, 옆은 쇠 모서리가 넘치는 자리). `art.ts` `prop`. 가시는 내림 판 위에 올림 판을 겹쳐 바꾼다. 못 불러오면 예전 코드 그림. 파는 테마의 상자는 테마 모양 그대로 코드 (`themes.ts` `box`) |
| 판 바닥 칸 (기본 테마: 남보라 누빔 방석) | `public/art/floor.webp` 160×160 — `art.ts` `paintStatic` 이 칸마다 둥글게 잘라 깔고 한 칸 걸러 조금 밝게. 못 불러오면 두 색 칸. 파는 테마는 테마 색 칸 그대로 |
| 판 틀 · 문 집 (테마) | 코드 `art.ts` `paintStatic` + `themes.ts` (판 모양이 판마다 달라 그림으로 깔 수 없다) |
| 화면 바탕 (기본 테마: 하늘 · 솜 구름 · 조각보 언덕과 털실 뭉치) | `src/art/bg.webp` 540×968 — `style.css` `body::before` (넓은 화면에서는 가운데 띠로만). 못 불러오면 하늘 그라데이션. 파는 테마는 자기 바탕 색 |
| 로비 카드 | `shared/images/card-bls.png` / `.webp` 640×400 — 2026-12-18 저녁 게임 그림으로 다시 찍음: 화면 바탕(`src/art/bg.webp` 아래쪽) + 게임과 같은 `paintLevel` 판(누빔 바닥 · 나무 상자 · 구덩이) + 앞의 큰 솜뭉치 둘, 글자 없음 (`scripts/card.ts`) |

- 솜뭉치 시트 다시 만들기: SpriteCook 원본(1376×768, 4×2)을 받아 `python scripts/art.py fluffs <파일>`. 칸마다 몸통(머리 장식을 뺀 아래쪽의 가장 넓은 폭)을 재어 **몸통 가운데 (128, 142) · 몸통 너비 168** 로 맞춘다 = 코드 그림의 몸통 캔버스(130 단위)와 같은 자리라 눈 · 입이 어긋나지 않는다. 새 색을 더하거나 다시 그릴 때는 얼굴 없이 그려 달라고 해야 한다.
- 바닥 칸 · 소품 · 화면 바탕 다시 만들기: 원본을 `art/spritecook/bls/raw/` 에 받아 (git 에 넣지 않는다) `python scripts/art.py floor|props|bg <파일>`. 소품 시트는 2×2 (나무 상자 · 쇠띠 상자 / 가시 내림 · 가시 올림) 로 받는다.
- 로비 카드 다시 만들기: `npm run dev` → `/games/bls/scripts/card.html` 의 `#card` 를 Playwright 로 배율 1 로 찍어(제목이 'ready' 가 되면) `shared/images/card-bls.png` 에 저장 → 저장소 맨 위에서 `python scripts/make-webp.py shared/images/card-bls.png`. (12-17 의 SpriteCook 한 장 카드는 새 바닥 · 상자 · 바탕과 달라 바꿨다; `scripts/art.py card` 는 그런 한 장 그림을 넣을 때 쓴다.)

참고 화면의 캐릭터를 베끼지 않는다.
