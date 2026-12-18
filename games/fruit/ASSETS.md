# 시아과일 그림

화면 그림은 세 갈래다. 모두 못 불러오면 코드로 그린 대체 그림이 나온다.

## 과일 11장 — `assets/fruits/default/NN_name.webp` (+ 같은 이름의 svg)

- 주인이 직접 만든 512×512 그림 (무손실 WebP). **다시 그리거나 다시 내보내지 않는다.**
- 단계 순서 · 몸통 가운데 · 반지름 · 대표 색은 `src/ui/art.ts` 의 `FILES` · `ART` (파일 이름의 번호는 옛 순서).
- 쓰는 곳: 판의 과일 · 매달린 과일, HUD '다음', 아래 진화 순서 고리, 메인 로고(`logo.ts`), 메인 '만들어 본 과일', 결과 창, 테마 가게 미리보기.
- 대체: 대표 색 공에 눈 · 입 (`fallback` in `art.ts`).

## 바탕 · 효과 — `assets/art/*.webp` (SpriteCook, 2026-12-18)

| 파일 | 크기 | 쓰는 곳 | 대체 (못 불러올 때) |
| --- | --- | --- | --- |
| `box.webp` | 600×840 (5:7) | 기본 테마 '나무 상자' 의 상자 안 바탕 (`drawBox` in `themes.ts`, 테마 가게 미리보기도) | 크림색 그라데이션 + 널빤지 선 (`pattern: 'planks'`) |
| `back.webp` | 720×1290 | 기본 테마의 화면 바탕: 과수원 하늘 (`.pageback`, `loadThemeArt` 가 그림을 다 받은 뒤 깐다. 아래를 맞춰 채움) | 공용 하늘 그라데이션 (`body` 배경) |
| `fx.webp` | 640×160, 가로 4칸(160) | 합쳐질 때 효과 (`fx.ts`): ① 과즙 얼룩 — 과일 **뒤** 벽에 과일 색으로 퍼졌다 스러짐 (`drawUnder`) ② 방울 — 큰 과즙 방울 ③ 반짝이 ④ 잎 — 3단계부터 몇 장 날림 | 예전 그대로: 점 · 줄기 · 마름모 반짝이 · 고리 (얼룩 · 잎은 없음) |

- 흰 조각(얼룩 · 방울 · 반짝이)은 화면에서 과일 색을 곱해 입혀 작은 캔버스로 구워 둔다 (`tint`, 갈색 외곽선은 남는다).
- 효과 그림은 모든 테마에서 쓴다.

### 테마 바탕 (2026-12-18 오후) — 모든 테마가 그림 바탕 (`Theme.art`)

| 테마 | 상자 안 (600×840) | 화면 바탕 (720×1290) | 대체 (못 불러올 때) |
| --- | --- | --- | --- |
| 나무 상자 `basic` | `box.webp` | `back.webp` 과수원 + 넓은 화면용 `back-wide.webp` (1376×768) | 널빤지 무늬 · 하늘 그라데이션 |
| 젤리 사탕 `jelly` | `box-jelly.webp` 분홍 젤리 | `back-jelly.webp` 사탕 나라 | 물방울 무늬 · 분홍 그라데이션 |
| 보석함 `gem` | `box-gem.webp` 남색 누빔 벨벳 | `back-gem.webp` 보물 방 | 마름모 누빔 선 · 남보라 그라데이션 |
| 원목 장난감 `wood` | `box-wood.webp` 원목 판 · 장난감 낙서 | `back-wood.webp` 장난감 방 | 널빤지 무늬 · 초록 그라데이션 |
| 네온 오락실 `neon` | `box-neon.webp` 네온 격자 바닥 | `back-neon.webp` 네온 거리 | 격자 선 · 어두운 보라 그라데이션 |
| 크리스마스 `xmas` | `box-xmas.webp` 전나무 무늬 · 눈 더미 | `back-xmas.webp` 눈 내리는 마을 | 전나무 세모 · 남색 → 빨강 그라데이션 |

- 그림은 쓰는 테마 것만 받는다 (`loadThemeArt` / `loadBoxArt` in `themes.ts`; 테마 가게를 열면 미리보기용 상자 그림 6장을 받는다). 금테 · 사탕 지팡이 테두리 · 내리는 눈(`decorateBox`)은 그림 위에 그대로 그린다.
- 화면 바탕 배치 (`.pageback`): 세로 그림을 화면 높이에 맞춘 칸으로 가운데에 놓고, 양옆 칸은 좌우로 뒤집어 이어 붙인다 (이음매 없음, 7칸). 예전에는 `cover` 라 넓은 화면에서 크게 확대돼 언덕만 보였다. 기본 테마는 가로가 더 긴 화면(`min-aspect-ratio: 1/1`)에서 가로 그림 `back-wide.webp` 한 장을 쓴다 (못 받으면 세로 그림).
- 원본 PNG 는 `art/spritecook/fruit/raw/` (git 에 없음). 자르기 · 줄이기: 저장소 맨 위에서 `python art/spritecook/fruit/build.py`. 자산 id · sha12: `spritecook-assets.json`.
- 주소는 Vite `?url` 로 가져온다 (CSS 변수에 상대 `url()` 을 넣지 않는다 — 운영 빌드 `base: './'` 함정).

## 그 밖

- 로비 카드 `shared/images/card-fruit.png`: `scripts/card.html` 화면을 캡처한 것.
