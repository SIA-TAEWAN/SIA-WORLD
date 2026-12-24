# 시아벽바둑 그림 · 소리

## 한눈에

- 그림 파일: `src/art/*.webp` (빌드에 들어간다). SpriteCook 으로 만들었다.
- 읽는 곳: `src/ui/art.ts` 의 `loadArt` 가 첫 화면 전에 최대 1.5초 미리 읽고, 다 읽은 그림만 `art(key)` 로 내준다.
- **대신 그리기**: 못 읽은 그림은 `src/ui/board.ts` 가 코드 그림(SVG)으로 그린다. 모든 그림에 코드 그림이 남아 있다.
- 말 얼굴: 공용 십이지 얼굴 `shared/images/zodiac/face/<id>.webp`. 깨지면 `wireFaces` 가 지워서 아래의 코드로 그린 돌 얼굴이 보인다.
- 색: 코드로 그리는 색은 `shared/theme.css` 값만 쓴다. 나무는 시아집사의 단풍나무 · 호두나무 색(`--nyang-maple` · `--nyang-floor` · `--nyang-walnut` …)을 쓰거나 섞는다 (`src/style.css` 맨 위).

## 그림 파일 (`src/art/`)

| 파일 | 크기 | 쓰는 곳 | 메모 |
| --- | --- | --- | --- |
| `board.webp` | 1095×1095 | `boardSvg` · `logoSvg` · `guideSvg` | 호두나무 틀(네 귀에 놋쇠 못) + 빈 단풍나무 면. 칸 · 벽 자리 점 · 땅 칠하기는 그 위에 코드로 그린다 |
| `wall-h-a.webp` · `wall-h-b.webp` | 176×69 · 176×68 | `wallBar` (가로 벽) | 벽돌 세 개. a = 내 벽(파랑), b = 상대(분홍) |
| `wall-v-a.webp` · `wall-v-b.webp` | 64×264 · 64×263 | `wallBar` · `wallImg` (세로 벽) | 위에서 내려다본 긴 막대. 화면에서는 24 × 99 단위 |
| `wall-h-c.webp` · `wall-v-c.webp` | 176×66 · 64×263 | `.wall-choice.art` | 금색 벽 = 벽 고르기 자리 (＋ 표시는 코드). 손가락이 닿으면 내 벽 그림으로 바뀐다 |
| `chips-a.webp` · `chips-b.webp` | 256×64 (64px 칸 4개) | `breakFx` `.fx-chip.art` | 부서진 벽돌 조각 (파랑 · 분홍) |
| `base-a.webp` · `base-b.webp` | 176×144 · 176×143 | `stone` | 팀 색 둥근 받침. 그 위에 십이지 얼굴이 올라간다 |
| `bg.webp` | 720×1290 | `style.css` `#stage` | 한옥 마당. 가운데는 비어 있다. 그림 아래에 하늘 그라데이션을 깔아 둔다 |

- 판 크기: 칸 90 · 바깥 여백 50 → 730 × 730 (+ 아래 두께 12). `style.css` 의 `.board-wrap` 비율(730 / 742)과 같이 고친다.
- 받침 그림을 쓸 때는 벽 · 말을 위에서 아래 순서로 그려, 칸 아래쪽 벽이 말 앞에 온다.
- 부술 수 있는 벽은 노란 테두리(`.w-hl`)를 두른다.

## 다시 만들기

1. `spritecook-assets.json` 의 asset id 로 원본 PNG 를 받아 `art/spritecook/wall/raw/` 에 적힌 이름으로 둔다 (원본은 git 에 없다).
2. `python art/spritecook/wall/build.py` → `src/art/*.webp`.

| 원본 | 내용 | 만들어지는 파일 |
| --- | --- | --- |
| `raw/board.png` | 나무 판 (1024²) | `board.webp` (틀을 9조각으로 얇게, 면은 나뭇결을 눌러서) |
| `raw/parts.png` | 가로 벽 2색 + 받침 2색 시트 (회색 바탕을 지운다) | `wall-h-a/b` · `base-a/b` |
| `raw/parts2.png` | 세로 벽 3색 + 금색 가로 벽 + 조각 2색 (자홍 바탕, `parts` 를 참고 그림으로) | `wall-v-a/b/c` · `wall-h-c` · `chips-a/b` |
| `raw/bg.png` | 한옥 마당 (768×1376) | `bg.webp` |

- 모델: gemini-nano-banana-2.1 (벽 · 받침 시트 `parts` 만 gemini-nano-banana-3). 도트 아님, smart_crop 끔.
- 세로 벽은 build.py 가 벽돌마다 가운데 민무늬를 덜어 내 길이를 칸에 맞춘다.
- `spritecook-assets.json` 의 `walls-v` 시안은 쓰지 않는다 (원근이 어색했다).

## 늘 코드로 그리는 것

| 무엇 | 어디서 |
| --- | --- |
| 칸 선 · 벽 자리 점 · 닫힌 땅 칠하기 (`--own-mine` · `--own-theirs`) | `board.ts` `boardSvg` |
| 벽 효과: 내려앉기 + 먼지 + '쿵!', 부수기 흔들림 → 번쩍 → 조각 | `board.ts` `dropFx` · `breakFx` + `style.css` |
| 말 번호 딱지 · 팀 색 고리 | `board.ts` `stone` |
| 얼굴 아바타 (사람 띠 · 대기실 · 결과 · 차례 알림 · 방 목록) | `faces.ts` `avatar` |
| 땅 확정 '+N칸!' · 상대 수 빛남 · 5초 아래 분홍 틀 | `board.ts` (`claimed` · `fx-claim` · `fx-glow` · `b-hurry`) + `style.css` |
| 시계 고리 · 결과 색종이 · 빛살 · 땅 수 올라가기 · 판 흔들림 | `app.ts` (`tick` · `confetti` · `countUp` · `thud`) |
| 홈 3단계 안내의 손가락 · 화살표 · 칸 칠 | `board.ts` `guideSvg` |

움직임 줄이기(`prefers-reduced-motion`)에서는 꾸밈 움직임을 끈다.

## 그림을 못 읽을 때의 코드 그림

| 무엇 | 코드 그림 |
| --- | --- |
| 판 | 호두나무 틀 + 단풍나무 면(그라데이션 + 나뭇결 `<pattern>`), 칸은 얕은 홈 (`boardSvg` · `defs` · `grain`) |
| 벽 | 팀 색 벽돌 막대: 외곽선 + 아래 두께 + 이음 줄 + 반짝임 |
| 벽 고르기 자리 | 굵은 노란 막대(+ 표시), 닿은 자리는 내 벽 색 |
| 말 | 팀 색 돌 + 눈 · 입 |
| 부서지는 조각 (팀 색 없는 벽도) | 팀 색 네모 |
| 홈 안내 그림 | 단풍나무 색 면 · 파란 돌 · 파란 막대 |

## 말 얼굴

- 내 말 = 쥐. 상대 · AI = 판 번호로 정한 다른 띠 (`faces.ts` `oppFace`).

## 로비 카드

- `shared/images/card-wall.png` + `.webp` (640×400): 한옥 마당 바탕 + 게임과 같은 `boardSvg` 판(땅이 칠해진 중반) + 양옆 큰 말.
- 다시 찍기: `npm run dev` → `/games/wall/scripts/card.html` 의 `#card` 를 Playwright 로 배율 1 로 찍고 `python scripts/make-webp.py shared/images/card-wall.png`.

## 소리

- 효과음 · 배경음은 공용 소리 모듈을 쓴다 (`src/net/world.ts` `loadSound`). 이 게임만의 효과음 파일은 없다.
- 배경음: `shared/audio/bgm/wall/main.mp3` · `boss.mp3`. 코드는 `main` 만 튼다 (`playBgm('wall', 'main')`).
