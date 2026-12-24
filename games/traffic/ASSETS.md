# 시아트래픽 그림 · 소리

이 게임만을 위해 새로 그린 그림은 **파는 테마 5종의 길 · 바위 · 모서리 장식**뿐이다. 캐릭터 · 바닥 · 기본 테마 장식은 다른 게임 그림을 **복사하지 않고 빌드 때 가져다 쓴다** (`import.meta.glob(..., { query: '?url', eager: true })` → 이 패키지의 해시 붙은 파일로 나간다). 원래 게임 그림이 바뀌면 다음 빌드에 같이 바뀌고, 다른 게임이 빌드되지 않아도 깨지지 않는다.

## 무엇이 어디에 있나

| 무엇 | 어디서 | 코드 |
| --- | --- | --- |
| 십이지 친구 (대장 · 아기, 걷기 · 부딪힘 · 바라보는 쪽) | 시아열두길 영웅 시트 `games/twelve/public/art/hero-<id>.png` (12장) | `src/ui/art.ts` `drawFriend` |
| 얼굴 아이콘 (결과 · 오늘 빼낸 친구들) | `shared/images/zodiac/face/<id>.png` — 실행 중에 불러온다 | `src/ui/art.ts` |
| 판 바닥 40가지 | 열두길 12 · 디펜스 4 · 돌격대 4 · 에이스 4 · 마을 4 · 집사 2 · 시아의탑 도트 10 (목록은 `PRD.md` 12-1) | `src/ui/floors.ts` `FLOORS` · `FLOOR_ORDER` |
| 기본 테마 '마을 마당' 길 · 바위 · 모서리 장식 | 시아마을 `games/village/public/art/` `tile-yard` · `n-rocks` · `n-tree` · `n-pine` · `n-flowers` · `n-bush` | `src/ui/themes.ts` `roadBasic` · `rockBasic` · `decoBasic` |
| 파는 테마 5종 길 · 바위 2모양 · 모서리 장식 4개 | `src/art/themes/<id>-road · rock0 · rock1 · deco0~3.webp` (테마마다 7장, 모두 35장) | `src/ui/themes.ts` `packRoad` · `packRock` · `packDeco` |
| 판 테두리 (모든 테마) | 코드 그림 (젤리 분홍 띠 · 보석 금테 · 네온 빛 · 크리스마스 사탕 지팡이 띠) | `src/ui/themes.ts` |
| 먼지 · 반짝임 · 하트 조각 · 칭찬 글자 | 코드 | `src/ui/fx.ts` |
| 첫 화면 로고 | 코드 | `src/ui/logo.ts` |
| 로비 카드 | `shared/images/card-traffic.png` (640×400) | `scripts/card.html` · `card.ts` |

## 시트 모양

| 그림 | 모양 |
| --- | --- |
| 영웅 시트 | 칸 192px, 5열(서기 · 걷기 A · 걷기 B · 공격 · 구르기) × 3줄(앞 · 옆(오른쪽) · 뒤). 열두길 `HERO_FRAME` / `HERO_ROWS` / `HERO_FRAMES` 와 같다 |
| 판 위 크기 | 대장 = 칸의 1.36배 (`LEAD_SIZE`), 아기 = 1.12배 (`BABY_SIZE`), 둘레 길 폭 = 칸의 0.9배 (`ROAD`) — `src/ui/board.ts` |
| 탑 도트 바닥 | 16px 타일 줄의 칸 1번을 잘라 픽셀 그대로 키운다 |
| 바닥별 값 | 그림자 · 체크 · 칸 선 진하기 (기본 0.32 · 0.07 · 0.16)를 `floors.ts` 에서 바닥마다 바꿀 수 있다 |

## 파는 테마 그림 다시 만들기

- 2026-12-17 SpriteCook (`gemini-nano-banana-2.1`, pixel 아님)으로 만들었다. 150 크레딧.
- 테마마다 두 장: **시트** (2K 16:9 투명 바탕, 3열 × 2줄 = 바위 2 · 모서리 장식 4)와 **길 무늬** (1K texture 모드, 이어 붙는 무늬).
- asset id 는 `spritecook-assets.json`. 원본 PNG 는 git 에 없다.
- 다시 받으면 `<id>-sheet.png` · `<id>-road.png` 로 한 폴더에 두고 `python scripts/theme-art.py <폴더>` → `src/art/themes/*.webp` (바위 · 장식은 긴 변 224px, 길은 384px).
- 판 테두리를 그림으로 바꾸지 않은 까닭: 판 크기가 5×5 ~ 8×10 으로 바뀌어 선으로 그리는 쪽이 깔끔하다.

## 로비 카드 다시 만들기

`scripts/card.html` 을 dev 서버에서 열어 Playwright 로 찍고 256색으로 줄인다.

## 못 불러올 때

| 그림 | 대신 |
| --- | --- |
| 영웅 시트 | 얼굴 그림 → 그것도 안 되면 동그라미 + 이모지 |
| 파는 테마 그림 | 코드 그림 · 이모지 (불러오기 전에도 이것이 보인다). 바위 밑에는 늘 회색 돌을 그린다 |

`tests/floors.test.ts` 가 바닥 · 테마 그림 파일이 다 있는지 본다.

## 소리

| 무엇 | 어디 |
| --- | --- |
| 효과음 (나가기 · 쿵 · 하트 깨짐 · 실패) | `shared/sound.js` 의 `trafficGo` · `trafficThud` · `trafficHeart` · `trafficFail` (ZzFX). 나머지는 시아상자 소리를 같이 쓴다 |
| 배경음 | `shared/audio/bgm/traffic/main.mp3` · `boss.mp3` (각 장의 10번째 판) + 공용 승리 · 패배 음악 |

## 미리 보기 (dev 서버, 포트 5306)

- 판: `scripts/levels.html` (그 판의 바닥 위에, 누르면 자동으로 풀기)
- 바닥: `scripts/floors.html` (`?theme=neon` 등)

## 알아 둘 것

- 8×10 판은 작은 휴대폰(412×915 · 360×740)에서 칸이 약 32~37px 다. 대장 그림이 이웃 칸에 겹쳐 빽빽해 보이지만 줄 방향과 친구 구별은 된다 (2026-12-02 확인).
- 깬 뒤 둘레 길 행진(최대 14마리)은 모서리 장식 위로 지나간다. 잠깐이라 그대로 둔다.
