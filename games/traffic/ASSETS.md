# 시아트래픽 그림

새로 그린 그림은 파는 테마 5종의 길 · 바위 · 모서리 장식뿐이다 (2026-12-17, SpriteCook 150 크레딧). 캐릭터 · 바닥 · 기본 테마 장식은 다른 게임의 그림을 **복사하지 않고 빌드 때 가져다 쓴다** (`import.meta.glob(..., { query: '?url', eager: true })` → 이 패키지의 해시 붙은 파일로 나간다). 원래 게임 그림이 바뀌면 다음 빌드에 같이 바뀌고, 다른 게임이 빌드되지 않아도 깨지지 않는다.

| 무엇 | 어디서 | 코드 |
| --- | --- | --- |
| 십이지 친구 (줄의 앞장 · 아기들, 걷기 · 부딪힘 · 바라보는 쪽) | 시아열두길 영웅 시트 `games/twelve/public/art/hero-<id>.png` (고양이 빼고 12장, 칸 192px · 5열 × 3줄 = 열두길 `HERO_FRAME` / `HERO_ROWS` / `HERO_FRAMES`) | `src/ui/art.ts` (`drawFriend`), 크기 `src/ui/board.ts` `LEAD_SIZE` · `BABY_SIZE` |
| 얼굴 아이콘 (결과 · 오늘 빼낸 친구들) | `shared/images/zodiac/face/<id>.png` — 실행 중에 불러옴. 못 읽으면 동그라미 + 이모지 | `src/ui/art.ts` |
| 판 바닥 40가지 | 열두길 바닥 12 · 디펜스 타일 4 · 돌격대 길 4 · 에이스 바닥 4 · 마을 타일 4 · 집사 마루 2 · 시아의탑 도트 타일 10 (타일 줄의 칸 1번 16px 를 잘라 픽셀 그대로 키움). 판 번호로 `FLOOR_ORDER[(판 − 1) % 40]` | `src/ui/floors.ts` (`FLOORS` — 바닥마다 그림자 · 체크 · 칸 선 진하기), `tests/floors.test.ts` 가 파일이 다 있는지 본다 |
| 기본 테마 '마을 마당' 길 · 모서리 장식 | 시아마을 `games/village/public/art/` `tile-yard` · `n-rocks` · `n-tree` · `n-pine` · `n-flowers` · `n-bush` | `src/ui/themes.ts` (`roadBasic` · `decoBasic` · `rockBasic`) |
| 파는 테마 5종 (젤리 · 보석 · 원목 · 네온 · 크리스마스) 길 무늬 · 바위 2모양 · 모서리 장식 4개 | SpriteCook 그림 `src/art/themes/<id>-road · rock0 · rock1 · deco0~3.webp` (테마마다 7장, 모두 35장 약 430 KB, 빌드 때 해시 붙은 파일로). 테마마다 시트 한 장(3열 × 2줄) + 길 무늬 한 장을 받아 `python scripts/theme-art.py <raw 폴더>` 로 자른다 — asset id 는 `spritecook-assets.json`, 원본 PNG 는 git 에 없다. 못 불러오면(불러오기 전에도) 예전 코드 그림 · 이모지. **판 테두리는 그대로 코드 그림** (젤리 분홍 띠 · 보석 금테 · 네온 빛 · 크리스마스 사탕 지팡이 띠) — 판 크기가 5×5 ~ 8×10 으로 바뀌어 선으로 그리는 쪽이 깔끔하다 | `src/ui/themes.ts` (`packRoad` · `packRock` · `packDeco`), 값 · 가격 `src/ui/theme-data.ts`, 파일이 다 있는지 `tests/floors.test.ts` |
| 먼지 · 반짝임 · 부딪힘 효과 · 칭찬 글자 | 코드 | `src/ui/fx.ts` |
| 첫 화면 로고 그림 | 코드 | `src/ui/logo.ts` |
| 로비 카드 | `shared/images/card-traffic.png` (640×400) — `scripts/card.html` 을 Playwright 로 찍고 256색으로 줄였다 | |

미리 보기 (dev 서버): 판 `scripts/levels.html` (판마다 그 판의 바닥 위에, 누르면 자동으로 풀기), 바닥 `scripts/floors.html` (`?theme=neon` 등).

보아 둘 것 (2026-12-02, Pixel 7 크기 412×915 · 360×740 에서 8×10 판 확인): 칸이 약 32~37px 라 앞장 그림(칸의 1.36배)이 이웃 칸에 겹쳐 빽빽해 보이지만 줄 방향 · 친구 구별은 된다. 깬 뒤 둘레 길 행진(최대 14마리)은 모서리 장식 위로 지나간다 (잠깐이라 그대로 둠).
