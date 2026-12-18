# 시아벽바둑 그림

2026-12-18 디자인: 나무 판 · 벽 · 말 받침 · 배경을 SpriteCook 그림으로 바꿨다 (그 전에는 모두 코드 그림, 2026-12-05).
그림 파일은 `src/art/*.webp` (빌드에 들어간다), 자산 id 는 `spritecook-assets.json`, 원본에서 만드는 법은 `art/spritecook/wall/build.py` (원본 PNG 는 git 에 없다).
**코드 그림은 그대로 남아 있다**: `src/ui/art.ts` 가 그림을 먼저 읽어 보고 (`loadArt`, 첫 화면 전에 최대 1.5초), 다 읽은 그림만 `art(key)` 로 내준다. 못 읽은 것은 `board.ts` 가 예전 코드 그림(SVG)을 그린다. 배경은 CSS 에서 그림 아래에 하늘 그라데이션을 깔아 둔다.
말 얼굴은 이미 있는 십이지 얼굴 그림(`shared/images/zodiac/face/<id>.webp`)을 쓰고, 못 읽으면 코드로 그린 돌 얼굴이 보인다.
코드로 그리는 색은 `shared/theme.css` 값만 쓴다 — 나무는 시아집사의 단풍나무 · 호두나무 바닥 색(`--nyang-maple` · `--nyang-floor` · `--nyang-walnut` …)을 그대로 쓰거나 섞는다 (`src/style.css` 맨 위).

## 받은 그림

| 파일 (`src/art/`) | 쓰는 곳 | 메모 |
| --- | --- | --- |
| `board.webp` (1095²) | `board.ts` `boardSvg` · `logoSvg` | 호두나무 틀(네 귀에 놋쇠 못) + 빈 단풍나무 면. 칸 · 벽 자리 점 · 땅 칠하기는 그 위에 코드로 그린다 (칸 선은 `.board.has-art` 에서 조금 진하게). 아래 두께 · 시간 경고 띠는 코드 |
| `wall-h-a.webp` · `wall-h-b.webp` (176×69) | `board.ts` `wallBar` (가로 벽) | 벽돌 세 개, a = 내 벽(파랑) · b = 상대(분홍). 부술 수 있는 벽은 노란 테두리(`.w-hl`) |
| `wall-v-a.webp` · `wall-v-b.webp` (64×264) | `wallBar` · `wallImg` (세로 벽) | 2026-12-18 오후 새로 받은 세로 벽: 위에서 내려다본 긴 막대 (벽돌 셋의 윗면 + 아래 끝의 짧은 앞면, 원근 없음). build.py 가 벽돌마다 가운데 민무늬를 덜어 내 길이를 칸에 맞춘다. 화면에서는 24 × 99 단위 |
| `wall-h-c.webp` (176×66) · `wall-v-c.webp` (64×263) | `boardSvg` `.wall-choice.art` | 금색 벽 = 벽 고르기 자리 (＋ 표시는 코드). 손가락이 닿은 자리는 내 벽 그림(`.wc-mine`)으로 바뀐다 |
| `chips-a.webp` · `chips-b.webp` (256×64, 64px 칸 4개) | `breakFx` `.fx-chip.art` | 부서진 벽돌 조각 (파랑 · 분홍). 번쩍 · 금 · 튀는 움직임은 코드 |
| `base-a.webp` · `base-b.webp` (176×144) | `board.ts` `stone` | 팀 색 둥근 받침. 그 위에 십이지 얼굴이 올라앉는다. 받침 그림을 쓸 때는 벽 · 말을 위에서 아래 순서로 그려, 칸 아래쪽 벽이 말 앞에 온다 |
| `bg.webp` (720×1290) | `style.css` `#stage` | 한옥 마당 (하늘 · 마루 · 돌담 · 소나무). 가운데는 비어 있다 |

판 크기: 칸 90 · 바깥 여백 50 → 730 × 730 (+ 아래 두께 12). `style.css` 의 `.board-wrap` 비율(730 / 742)과 같이 고친다.

## 코드 그림 (그림을 못 읽을 때 + 늘 코드인 것)

| 무엇 | 어디서 | 메모 |
| --- | --- | --- |
| 나무 바둑판 · 칸 · 영역 칠하기 | `src/ui/board.ts` `boardSvg` · `defs` · `grain` | 호두나무 틀(아래 두께 + 안쪽 빗면 선) + 단풍나무 판(그라데이션 + 나뭇결 무늬 `<pattern>`), 칸은 얕은 홈. 닫힌 땅은 팀 색을 크림과 섞어 칠한다 (`--own-mine` · `--own-theirs`) |
| 벽 | `board.ts` `wallBar` | 팀 색 벽돌 막대: 외곽선 + 아래 두께 + 이음 줄 + 반짝임. 고를 자리는 노란 점선 막대 |
| 벽 효과 | `board.ts` `dropFx` · `breakFx` + `style.css` 효과 | 새 벽은 통통 내려앉고 먼지 + '쿵!'. 부수면 흔들림 → 번쩍 → 조각이 튄다. 같은 판을 다시 그릴 때는 되풀이하지 않는다 (`Marks.animate` · `fxBreak`) |
| 말 | `board.ts` `stone` · `src/ui/faces.ts` | 팀 색 고리(내 말 파랑 · 상대 분홍) 안에 십이지 얼굴 + 말 번호 딱지. 내 말 = 쥐(찍찍이), 상대 · AI = 판 번호로 정한 다른 띠 (`oppFace`). 그림이 깨지면 `wireFaces` 가 지워서 아래의 눈 · 입 돌이 보인다 |
| 얼굴 아바타 (사람 띠 · 대기실 · 결과 · 차례 알림 · 방 목록) | `faces.ts` `avatar` | 같은 얼굴 + 팀 색 고리 (HTML) |
| 시계 고리 · 결과 색종이 · 땅 수 올라가기 | `src/ui/app.ts` (`tick` · `confetti` · `countUp`) | 모두 코드. 움직임 줄이기(`prefers-reduced-motion`)에서는 꾸밈 움직임을 끈다 |
| 홈 화면 작은 판 | `board.ts` `logoSvg` | |
| 홈 '처음이면 이렇게!' 3단계 그림 | `board.ts` `guideSvg` | 작은 판 3개 (말 고르기 · 두 칸까지 이동 · 벽 세우기). 판 면 = 받은 나무 판의 한 귀퉁이, 말 = 받침 그림 + 쥐 얼굴, 벽 = 세로 벽 그림. 못 읽으면 예전 코드 그림 (단풍나무 색 면 · 파란 돌 · 파란 막대). 손가락 · 화살표 · 칸 칠은 늘 코드 |
| 벽 고르기 막대 · 미리 보기 (그림을 못 읽을 때) | `board.ts` `boardSvg` (`.wall-choice`) | 굵은 노란 막대(+ 표시), 손가락이 닿은 자리는 내 벽 색으로 |
| 부서지는 조각 (그림을 못 읽을 때 · 팀 색 없는 벽) | `breakFx` `.fx-chip` | 팀 색 네모 |
| 땅 확정 · 상대 수 강조 · 시간 경고 | `board.ts` (`claimed` · `fx-claim` · `fx-glow` · `b-hurry`) + `style.css` | 칸이 차례로 칠해지고 '+N칸!', 상대 벽 · 말이 1초 빛남, 5초 아래 분홍 틀 |
| 로비 카드 `shared/images/card-wall.png` + `.webp` (640×400) | `scripts/card.html` · `card.ts` | 2026-12-18 오후 다시 찍음 (지금 게임 화면 모습): 한옥 마당 바탕 + 게임과 같은 `boardSvg` 판(땅이 칠해진 중반) + 양옆 큰 말. `npm run dev` → `/games/wall/scripts/card.html` 의 `#card` 를 Playwright 로 배율 1 로 찍고 `python scripts/make-webp.py shared/images/card-wall.png` (예전 `art/card.svg` 는 지웠다) |
