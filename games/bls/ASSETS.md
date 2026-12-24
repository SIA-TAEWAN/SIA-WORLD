# 시아블럭스와이프 그림 · 소리

그림 파일은 다섯 가지이고 모두 SpriteCook 으로 만들었다. 나머지는 캔버스 코드 그림이다 (`src/ui/art.ts`, 로고 장식 `src/ui/logo.ts`, 효과 `src/ui/fx.ts`). 참고 화면의 캐릭터를 베끼지 않는다.

## 그림 파일

| 쓰는 곳 | 파일 | 모양 | 못 불러오면 |
| --- | --- | --- | --- |
| 솜뭉치 8색 몸통 | `public/art/fluffs.webp` | 1024×512, 256×256 칸 4×2, `FLUFFS` 순서, **얼굴 없음** | 코드 몸통 (`deco` · 털 뭉치) |
| 기본 테마 바닥 칸 (남보라 누빔 방석) | `public/art/floor.webp` | 160×160 | 두 색 칸 |
| 나무 상자 · 쇠띠 상자 · 가시 내림 · 가시 올림 | `public/art/props.webp` | 896×256, 224×256 칸 넷이 가로로 | 코드 그림 |
| 기본 테마 화면 바탕 (하늘 · 솜 구름 · 조각보 언덕 · 털실 뭉치) | `src/art/bg.webp` | 540×968 | 하늘 그라데이션 |
| 로비 카드 | `shared/images/card-bls.png` / `.webp` | 640×400, 글자 없음 | — |

- 솜뭉치는 색마다 머리 장식이 달라 색약이어도 구별된다: 리본 · 방울 · 잎 · 새싹 · 구름 · 지느러미 · 별 · 하트.
- 소품 칸 안에서 몸통 192×192 는 (16, 48) 에 있다. 위는 솟은 가시, 옆은 쇠 모서리가 넘치는 자리다.
- 상자 그림은 기본 테마에만 쓴다. 파는 테마의 상자는 테마 모양대로 코드가 그린다 (`themes.ts` `box`). 가시 그림은 모든 테마가 쓴다.
- 바닥 · 화면 바탕 그림도 기본 테마만 쓴다. 파는 테마는 자기 색 그대로.
- 화면 바탕은 `style.css` `body::before` 가 깐다 (넓은 화면에서는 가운데 띠로만). 그 위에 떠다니는 솜털은 `body::after` 의 CSS 다.

## 코드 그림

| 그리는 것 | 자리 |
| --- | --- |
| 솜뭉치 눈 · 입 · 그림자 · 깜빡임 · 신남 · 산타 모자 | `art.ts` `drawFluff` — 보는 쪽과 표정이 움직여야 해서 몸통 그림 위에 얹는다 |
| 구덩이 · 얼음 · 물음표 · 막대 · 화살표 | `art.ts` `drawPit`. 색은 `FLUFFS` 의 색 그대로 |
| 구덩이 바닥의 머리 장식 표식 | `art.ts` `deco` — 색약이어도 모양으로 짝을 찾는다 (얼음 · 물음표일 때는 숨김) |
| 문 | `art.ts` `drawGate` |
| 판 틀 · 바닥 깔기 · 문 집 | `art.ts` `paintStatic` + `themes.ts` (판 모양이 판마다 달라 그림 한 장으로 깔 수 없다) |
| 고정된 판 한 장 (테마 가게 · 로비 카드 · 판 미리보기) | `art.ts` `paintLevel` |
| 고리 · 번쩍 · 반짝이 · 글자 · 색종이 · 숫자 굴림 | `fx.ts` + `style.css` (움직임 줄이기 설정이면 건너뛴다) |

`art.ts` `body` 가 솜뭉치 칸을 크기마다 한 번 줄여 캐시한다. `artVersion()` 이 고정 판 캐시 열쇠에 들어 있다.

## 다시 만들기

asset id 는 `spritecook-assets.json` 에 있다. 모델은 gemini-nano-banana-2.1 (1K, 도트 아님, smart_crop 끔). 원본 PNG 는 저장소에 없다. `art/spritecook/bls/raw/` 에 받아 쓴다 (git 에 넣지 않는다).

| 그림 | 원본 | 명령 |
| --- | --- | --- |
| 솜뭉치 시트 | 1376×768, 4×2, 투명 배경, 얼굴 없음 | `python scripts/art.py fluffs <파일>` |
| 바닥 칸 | 1:1, 배경 포함 | `python scripts/art.py floor <파일>` |
| 소품 시트 | 2×2 (나무 상자 · 쇠띠 상자 / 가시 내림 · 가시 올림), 투명 배경 | `python scripts/art.py props <파일>` |
| 화면 바탕 | 9:16, 배경 포함 | `python scripts/art.py bg <파일>` |

- `fluffs` 는 칸마다 몸통(머리 장식을 뺀 아래쪽의 가장 넓은 폭)을 재어 **몸통 가운데 (128, 142) · 몸통 너비 168** 로 맞춘다. 코드 그림의 몸통 자리와 같아서 눈 · 입이 어긋나지 않는다.
- 새 색을 더하거나 다시 그릴 때는 얼굴 없이 그려 달라고 해야 한다. 소품과 화면 바탕은 솜뭉치 시트를 화풍 기준으로 넣는다.
- 지금까지 쓴 크레딧: 2026-12-17 에 36 (솜뭉치 · 카드), 2026-12-18 에 36 (바닥 · 소품 · 바탕).

### 로비 카드

게임 그림으로 찍는다 (`scripts/card.html` + `scripts/card.ts`): 화면 바탕 아래쪽 + 게임과 같은 `paintLevel` 판 + 앞의 큰 솜뭉치 둘.

1. `npm run dev` → `/games/bls/scripts/card.html`.
2. 제목이 `ready` 가 되면 `#card` 를 Playwright 로 배율 1 로 찍어 `shared/images/card-bls.png` 에 저장.
3. 저장소 맨 위에서 `python scripts/make-webp.py shared/images/card-bls.png`.

`python scripts/art.py card <파일>` 은 한 장짜리 그림을 카드로 넣을 때 쓴다 (지금 카드는 이 길이 아니다. asset 파일의 카드 두 장은 쓰지 않는다).

## 소리

- 효과음은 `shared/sound.js` 의 `bls*` (`blsGrab` · `blsDrop` · `blsNope` · `blsEat` · `blsClose` · `blsCrate` · `blsGate` · `blsThaw` · `blsSpike` · `blsUndo` · `blsRestart` · `blsClear` · `blsChapter` · `blsTheme`).
- 배경음은 `shared/audio/bgm/` (표는 그 폴더의 `README.md` 의 bls 줄).
