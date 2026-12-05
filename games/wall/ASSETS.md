# 시아벽바둑 그림

모든 그림은 코드로 그린다 (주인 요청 2026-12-05). 이미지 파일을 받지 않는다.

| 무엇 | 어디서 | 메모 |
| --- | --- | --- |
| 판 · 칸 · 벽 · 영역 칠하기 | `src/ui/board.ts` `boardSvg` | 크림 판 + 갈색 외곽선, 벽은 팀 색(`--team-a` · `--team-b`)을 진하게 섞은 막대 |
| 말 (귀여운 돌) | `src/ui/board.ts` `stone` | 팀 색 원 + 반짝임 + 눈 · 입, 위에 말 번호 |
| 홈 화면 작은 판 | `src/ui/board.ts` `logoSvg` | |
| 로비 카드 `shared/images/card-wall.png` (640×400) | `art/card.svg` | SVG 를 Playwright 로 PNG 로 찍었다 (같은 크기, 배율 1) |
