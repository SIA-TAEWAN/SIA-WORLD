# 시아대전 그림 (ASSETS)

주소는 모두 `src/assets.ts` 한 곳에서 만든다. 그림을 못 읽으면 그리는 쪽(`src/ui/*.ts`)이 예전 코드 그림으로 대신한다 (말 · 대포 · 벽 · 성가퀴 · 깃발 · 통 · 폭탄 · 열차 · 배경 모두).

| 쓰는 곳 | 그림 | 어떻게 쓰나 |
| --- | --- | --- |
| 병사 · 기수 · 포병 · 요새 · 열차의 내 병사 · 사수 · 열차 위 적 · 요새 개 | 공용 옆모습 동작 시트 `shared/images/side/<id>.png` (실행 중 주소, 보글 · 산책과 같은 파일). 960×384, 192px 칸 5×2, 오른쪽 보기, 발 = 칸 y 186, 서 있는 키 168 | `drawSide` (`ui/draw.ts`): 크기 인자 h 는 예전 열두길 칸 높이와 같은 뜻 (서 있는 키 ≈ 0.964h → 화면 크기 그대로). 달리기 = run1 → run2 → run3 → run2 (run4 는 머리가 30~40px 낮아 너무 튐), 쏘기 · 주먹 · 돌진 = attack (빈손, 총 · 칼은 코드로 손 끝 `sideHand` 에), 쓰러짐 = hurt, 점프 = jumpUp / jumpDown, 엎드리기 = run4 를 0.8 배. 왼쪽 보기(홍군 쪽 · 적)는 좌우 뒤집기. 진영 색 띠(`drawBand`)는 코드 |
| 총 | 코드 (`drawMusket`) | 쏠 때는 뻗은 손에 겨눔, 아니면 등에 멘 총 (몸보다 먼저 그려 머리 뒤로 끝만) |
| 기병 말 | `public/art/horse.png` (SpriteCook, 288×256 칸 × 5: idle run1..run4, 안장 가운데 (128,150), 땅 y 236) | 기병은 보병보다 1.24 배(`CAV_SIZE`)로 그리고, 줄마다 6px 더 내리고 뒷줄일수록 적 쪽으로 앞서게 엇갈려(`CAV_STAGGER` 24 · 8 · −8 · −24) 네 줄이 겹쳐도 말 머리가 하나씩 보인다 (그리기만, 계산 위치 그대로). 말 크기 = h × 0.0046 배. 기수(옆모습 0.74h)는 안장 아래를 잘라 앉은 모습, 안장 아래 진영 색 깔개(코드). 돌진 = attack 칸 + 코드 칼 |
| 대포 | `public/art/cannon-barrel.png` (축 (61,45)) · `cannon-wheel.png` | 포신을 각도대로 돌리고 쏜 직후 뒤로 7px 밀렸다 돌아오는 반동(코드), 포신에 진영 색 띠. `cannon-sheet.png` 는 포신이 안 돌아가 쓰지 않음 |
| 포탄 · 포구 연기 | `public/art/ball.png` · `puff.png` | 날아가는 포탄 14px, 쏠 때 연기가 커지며 사라짐. 터짐 · 총알 · 칼 빛은 코드 |
| 전장 배경 | 공용 지역 배경 `shared/images/regions/*.webp` (실행 중 주소, 1920×960, 좌우 이어짐): 들판 `r01` · 숲 `r03` · 산 `r06` · 강 `w-river` | `drawBackdrop`: 그림 아래 맨땅 띠의 시작(`bgBand`)이 땅 줄(GROUND − 4)에 오게 높이 540 으로 그리고 옆으로 이어 붙임. 산 = 계산과 같은 높이의 코드 언덕(띠 색 + 풀 등성이). 강 = 그림을 내리고(맨땅 띠 윗선 y 468) 왼쪽으로 35 밀어 그림의 나무다리(화면 x 265~694, y 364~436)가 코드 나무다리(258~702, 줄 4개를 덮는 판 + 끝 기둥, 그림 다리 나무 색) 바로 뒤에 숨게 함 → 다리는 하나만 보인다. 앞쪽 물은 그림 다리 아래 물이 띠에 닿는 곳(y 456, x 300~662)부터 코드. 계산에서 못 건너는 곳은 가운데 430~530 뿐이라 무너지면 가운데만 빠지고(빈 곳은 코드 물로 덮어 뒤의 그림 다리를 가림, 부러진 끝은 들쭉날쭉) 양 끝은 남는다 |
| 요새 | 배경 `regions/r09` (궁궐, 0.25 배로 흐름) + `public/art/wall.png` · `wall-slit.png` (두 줄 타일, 윗줄 다섯 칸마다 총구멍) · `battlement.png` · `gate.png` (목표 뒤) · `flagpole.png` (흰 깃발을 내 진영 색으로 multiply) · `barrel.png` (가운데 기준으로 돌림) · 폭탄 = `ball.png` + 코드 심지 | 사수 총구멍 · 바닥 · 총알 · 터짐은 코드 |
| 열차 | 배경 `regions/r07` (0.3 배로 흐름) + `public/art/train-cargo.png` (맨 뒤) · `train-passenger.png` · `train-loco.png` (맨 앞), 모두 0.55 배, 바퀴 바닥 = 레일(y 452) | 계산의 지붕은 평평하지만 그림 윗선 높이가 칸마다 달라 (기관차 운전실이 객차보다 높고 화차는 돈자루) `PROFILE` (그림 윗선 8px 마다, 연결 고리 · 굴뚝은 밟지 않게 고침)로 발밑 높이를 정해 그리기만 맞춘다. 내 병사는 부드럽게 따라가고, 신호 다리 아래 끝은 내 발밑 기준. 적 진영 깃발(코드)은 기관차 앞 · 화차 뒤 |
| 지도 말 | 시아열두길 `games/twelve/public/art/hero-*.png` 앞모습 (빌드 때 가져옴, 복사 안 함) | 지도는 그대로 |
| 메뉴 얼굴 | `shared/images/zodiac/face|full` (실행 중 주소) | — |
| 로비 카드 `shared/images/card-war.png` | SpriteCook `art/spritecook/pack/cards/card-war.png` (640×400) | — |

- 소품 원본 · 기준점 · 프레임 순서: `art/spritecook/pack/war/README.md` · `map.json`. 쓰는 것만 `public/art/` 로 복사했다 (게임 전용).
- 옆모습 시트 칸별 자료: `art/spritecook/side/notes.json`. 손 끝 좌표(`sideHand`)는 attack 칸의 가장 오른쪽 불투명 픽셀에서 잰 값.
- 확인용 주소 (localhost): `?local=1&try=battle&terrain=field|forest|mountain|river&side=0|1&general=<띠|cat>`, `&try=fort`, `&try=train`.
