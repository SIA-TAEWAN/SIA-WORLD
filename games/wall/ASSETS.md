# 시아벽바둑 그림

모든 그림은 코드(SVG · CSS)로 그린다 (주인 요청 2026-12-05). 새 이미지 파일을 받지 않는다.
말 얼굴만 이미 있는 십이지 얼굴 그림(`shared/images/zodiac/face/<id>.png`)을 쓰고, 못 읽으면 코드로 그린 돌이 보인다 (2026-12-06 디자인).
색은 `shared/theme.css` 값만 쓴다 — 나무는 시아집사의 단풍나무 · 호두나무 바닥 색(`--nyang-maple` · `--nyang-floor` · `--nyang-walnut` …)을 그대로 쓰거나 섞는다 (`src/style.css` 맨 위).

| 무엇 | 어디서 | 메모 |
| --- | --- | --- |
| 나무 바둑판 · 칸 · 영역 칠하기 | `src/ui/board.ts` `boardSvg` · `defs` · `grain` | 호두나무 틀(아래 두께 + 안쪽 빗면 선) + 단풍나무 판(그라데이션 + 나뭇결 무늬 `<pattern>`), 칸은 얕은 홈. 닫힌 땅은 팀 색을 크림과 섞어 칠한다 (`--own-mine` · `--own-theirs`) |
| 벽 | `board.ts` `wallBar` | 팀 색 벽돌 막대: 외곽선 + 아래 두께 + 이음 줄 + 반짝임. 고를 자리는 노란 점선 막대 |
| 벽 효과 | `board.ts` `dropFx` · `breakFx` + `style.css` 효과 | 새 벽은 통통 내려앉고 먼지 + '쿵!'. 부수면 흔들림 → 번쩍 → 조각이 튄다. 같은 판을 다시 그릴 때는 되풀이하지 않는다 (`Marks.animate` · `fxBreak`) |
| 말 | `board.ts` `stone` · `src/ui/faces.ts` | 팀 색 고리(내 말 파랑 · 상대 분홍) 안에 십이지 얼굴 + 말 번호 딱지. 내 말 = 쥐(찍찍이), 상대 · AI = 판 번호로 정한 다른 띠 (`oppFace`). 그림이 깨지면 `wireFaces` 가 지워서 아래의 눈 · 입 돌이 보인다 |
| 얼굴 아바타 (사람 띠 · 대기실 · 결과 · 차례 알림 · 방 목록) | `faces.ts` `avatar` | 같은 얼굴 + 팀 색 고리 (HTML) |
| 시계 고리 · 결과 색종이 · 땅 수 올라가기 | `src/ui/app.ts` (`tick` · `confetti` · `countUp`) | 모두 코드. 움직임 줄이기(`prefers-reduced-motion`)에서는 꾸밈 움직임을 끈다 |
| 홈 화면 작은 판 | `board.ts` `logoSvg` | |
| 홈 '처음이면 이렇게!' 3단계 그림 | `board.ts` `guideSvg` | 작은 판 3개 (말 고르기 · 두 칸까지 이동 · 벽 세우기), 코드로만 |
| 벽 고르기 막대 · 미리 보기 | `board.ts` `boardSvg` (`.wall-choice`) | 굵은 노란 막대(+ 표시), 손가락이 닿은 자리는 내 벽 색으로 |
| 땅 확정 · 상대 수 강조 · 시간 경고 | `board.ts` (`claimed` · `fx-claim` · `fx-glow` · `b-hurry`) + `style.css` | 칸이 차례로 칠해지고 '+N칸!', 상대 벽 · 말이 1초 빛남, 5초 아래 분홍 틀 |
| 로비 카드 `shared/images/card-wall.png` (640×400) | `art/card.svg` | SVG(십이지 얼굴은 `../../../shared/images/zodiac/face/` 를 가리킨다)를 Playwright 로 `file://` 로 열어 PNG 로 찍었다 (같은 크기, 배율 1) |
