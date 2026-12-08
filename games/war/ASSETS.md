# 시아대전 그림 (ASSETS)

주소는 모두 `src/assets.ts` 한 곳에서 만든다. 그림을 못 읽으면 그리는 쪽(`src/ui/*.ts`)이 예전 코드 그림으로 대신한다 (말 · 대포 · 벽 · 성가퀴 · 깃발 · 통 · 폭탄 · 열차 · 배경 · 지도 · 총칼 · 효과 모두, 버튼 그림은 이모지로).

| 쓰는 곳 | 그림 | 어떻게 쓰나 |
| --- | --- | --- |
| 병사 · 기수 · 포병 · 요새 · 열차의 내 병사 · 사수 · 열차 위 적 · 요새 개 | 공용 옆모습 동작 시트 `shared/images/side/<id>.png` (실행 중 주소, 보글 · 산책과 같은 파일). 960×384, 192px 칸 5×2, 오른쪽 보기, 발 = 칸 y 186, 서 있는 키 168 | `drawSide` (`ui/draw.ts`): 크기 인자 h 는 예전 열두길 칸 높이와 같은 뜻 (서 있는 키 ≈ 0.964h → 화면 크기 그대로). 달리기 = run1 → run2 → run3 → run2 (run4 는 머리가 30~40px 낮아 너무 튐), 쏘기 · 주먹 · 돌진 = attack (빈손, 총 · 칼은 코드로 손 끝 `sideHand` 에), 쓰러짐 = hurt, 점프 = jumpUp / jumpDown, 엎드리기 = run4 를 0.8 배. 왼쪽 보기(홍군 쪽 · 적)는 좌우 뒤집기. 진영 색 띠(`drawBand`)는 코드 |
| 총 | `public/art/musket.png` (224×88, 총구 오른쪽, 총열 줄 y 27) | `drawMusket`: 예전 코드 총과 같은 줄(개머리 → 총구, 손 끝 `sideHand` 기준)에 그림을 돌려 놓는다. 쏠 때는 뻗은 손에 겨눔, 아니면 등에 멘 총 (몸보다 먼저 그려 머리 뒤로 끝만, 위아래 바로잡음) |
| 진영 깃발 (전장 양 끝 · 열차 · 요새 대신 그림) | `public/art/flag.png` (144×182, 흰 천 → 진영 색 multiply `tinted`) | `drawFlag`: 받침돌은 잘라 내고 깃대 + 천만, 살짝 흔들림 |
| 기병 말 | `public/art/horse.png` (SpriteCook, 288×256 칸 × 5: idle run1..run4, 안장 가운데 (128,150), 땅 y 236) | 기병은 보병보다 1.24 배(`CAV_SIZE`)로 그리고, 줄마다 6px 더 내리고 뒷줄일수록 적 쪽으로 앞서게 엇갈려(`CAV_STAGGER` 24 · 8 · −8 · −24) 네 줄이 겹쳐도 말 머리가 하나씩 보인다 (그리기만, 계산 위치 그대로). 말 크기 = h × 0.0046 배. 기수(옆모습 0.74h)는 안장 아래를 잘라 앉은 모습, 안장 아래 깔개 = `saddle.png` (흰 깔개 → 진영 색 multiply). 돌진 = attack 칸 + `sabre.png` (자루 (37,32) 를 손 끝에) |
| 대포 | `public/art/cannon-barrel.png` (축 (61,45)) · `cannon-wheel.png` | 포신을 각도대로 돌리고 쏜 직후 뒤로 7px 밀렸다 돌아오는 반동(코드), 포신에 진영 색 띠. `cannon-sheet.png` 는 포신이 안 돌아가 쓰지 않음 |
| 포탄 · 포구 연기 | `public/art/ball.png` · `puff.png` | 날아가는 포탄 14px, 쏠 때 연기가 커지며 사라짐 |
| 전투 효과 | `public/art/boom.png` (185px 칸 4개: 번쩍 → 불꽃 → 불꽃 + 연기 → 연기 고리) · `flash.png` (총구 불꽃) · `tracer.png` (총알 줄) · `slash.png` (칼 빛) · `dust.png` + `shield.png` (요새 방어 막음) | `BattlePlay.effects`: 포탄 터짐은 시간에 따라 칸을 넘기고 마지막 칸에서 흐려짐, 불꽃 · 칼 빛은 쏜 쪽으로 뒤집음 (`Fx.d`). 요새 폭탄 터짐 · 총알도 같은 그림 (`ActionPlay`) |
| 전장 배경 | 공용 지역 배경 `shared/images/regions/*.webp` (실행 중 주소, 1920×960, 좌우 이어짐): 들판 `r01` · 숲 `r03` · 산 `r06` · 강 `w-river` | `drawBackdrop`: 그림 아래 맨땅 띠의 시작(`bgBand`)이 땅 줄(GROUND − 4)에 오게 높이 540 으로 그리고 옆으로 이어 붙임. 산 = 계산과 같은 높이의 코드 언덕(띠 색 + 풀 등성이). 강 = 그림을 내리고(맨땅 띠 윗선 y 468) 왼쪽으로 35 밀어 그림의 나무다리(화면 x 265~694, y 364~436)가 코드 나무다리(258~702, 줄 4개를 덮는 판 + 끝 기둥, 그림 다리 나무 색) 바로 뒤에 숨게 함 → 다리는 하나만 보인다. 앞쪽 물은 그림 다리 아래 물이 띠에 닿는 곳(y 456, x 300~662)부터 코드. 계산에서 못 건너는 곳은 가운데 430~530 뿐이라 무너지면 가운데만 빠지고(빈 곳은 코드 물로 덮어 뒤의 그림 다리를 가림, 부러진 끝은 들쭉날쭉) 양 끝은 남는다 |
| 요새 | 배경 `regions/r09` (궁궐, 0.25 배로 흐름) + `public/art/wall.png` · `wall-slit.png` (두 줄 타일, 윗줄 다섯 칸마다 총구멍) · `battlement.png` · `gate.png` (목표 뒤) · `flagpole.png` (흰 깃발을 내 진영 색으로 multiply) · `barrel.png` (가운데 기준으로 돌림) · 폭탄 = `ball.png` + 코드 심지 | 사수 총구멍 = `loophole.png` (뚫린 곳 안에만 적이 보이게 자름, 적은 돌 턱 위에 서서 총 높이 ≈ 총알 높이) · 바닥 = `floor.png` (이어지는 돌바닥, 아래는 흙색) · 총알 = `tracer.png` · 터짐 = `boom.png` |
| 열차 | 배경 `regions/r07` (0.3 배로 흐름) + `public/art/train-cargo.png` (맨 뒤) · `train-passenger.png` · `train-loco.png` (맨 앞), 모두 0.55 배, 바퀴 바닥 = 레일(y 452) | 계산의 지붕은 평평하지만 그림 윗선 높이가 칸마다 달라 (기관차 운전실이 객차보다 높고 화차는 돈자루) `PROFILE` (그림 윗선 8px 마다, 연결 고리 · 굴뚝은 밟지 않게 고침)로 발밑 높이를 정해 그리기만 맞춘다. 내 병사는 부드럽게 따라가고, 신호 다리 아래 끝은 내 발밑 기준. 적 진영 깃발(코드)은 기관차 앞 · 화차 뒤 |
| 지도 바탕 | `public/art/map2.webp` (1440×810, 17지역, 지역 자리 = `REGIONS` cx/cy × 1.5; `src/assets.ts` `MAP_ART = 'map2'`, `null` 이면 코드 지도). 2026-12-03 SpriteCook `gemini-nano-banana-2.1` 2K: 코드로 만든 지역 배치 도면(가까운 지역 = `buildTint` 와 같은 경계, 지형별 색 + 자리 동그라미, asset `cf8ff532…`)을 edit 로 다시 칠하고 예전 `map.webp` (`787885c0…`) 를 스타일 그림으로 → `ebe04a85…` (2752×1536 → 16:9 가운데 자르기 → 1440×810 webp q85). 첫 시도 `225dfa73…` 은 도면을 참고 그림으로만 줘서 예전 12지역 배치를 따라가 버림 (안 씀). 합계 36 크레딧. 북쪽 광산 입구 · 광차는 14번 자리 오른쪽. 예전 `public/art/map.webp` (12지역 땅 모양) 은 남아 있지만 불러오지 않는다 | `MapView`: 그림 위에 주인 색 막(`buildTint`: 가까운 지역의 주인 색, 파란 바다 · 강은 비움, 지역 경계 쪽으로 옅어짐)을 'color' 섞기 + 옅은 한 겹으로 얹는다. 길 · 철도 · 👑 🏰 🚉 · 이름 · 갈 수 있는 곳은 예전대로 코드. 960 밖 양옆은 그림의 바다 색 |
| 지도 말 | 받침 `public/art/token.png` (흰 메달 + 리본 → 진영 색 multiply) + 얼굴 = 공용 `shared/images/zodiac/face/<id>.png` (실행 중 주소; 아직이면 시아열두길 `hero-*.png` 앞모습 — 빌드 때 가져옴) | 캐릭터는 새로 그리지 않고 기존 얼굴을 안쪽 원에 잘라 넣는다. 병력 수 · 💤 · 고름 표시는 코드 |
| 전투 버튼 | `public/art/icon-inf|cav|art|auto|retreat.png` (128×128) | `index.html` 의 `<i class="ico" data-art data-emo>` 를 `mountArt()` 가 채운다. 못 읽으면 img 를 지워 CSS 가 `data-emo` 이모지를 보여 준다. 글자(보병 · 기병 · 포병 · 자동 · 후퇴)는 그대로 |
| 타이틀 바탕 | `public/art/title.webp` (1280×720, 청군 · 홍군 진영 풍경, 캐릭터 없음) | `#title .titlebg` (`mountArt`, object-fit cover). 못 읽으면 예전 바탕색 |
| 메뉴 얼굴 | `shared/images/zodiac/face|full` (실행 중 주소) | — |
| 로비 카드 `shared/images/card-war.png` | SpriteCook `art/spritecook/pack/cards/card-war.png` (640×400) | — |

- **파일 형식 (2026-12-08)**: 위 표의 `public/art/*.png` 는 `horse.png` 만 PNG 로 남고 나머지는 같은 이름의 `.webp` (q90, 크기 · 투명 그대로, 2.7MB → 0.65MB). `horse.png` 는 시아던전이 그대로 가져다 써서 바꾸지 않았다. 새 소품도 webp 로 넣는다 (`propUrl` 은 `PNG` 목록 밖이면 `.webp`).
- 소품 원본 · 기준점 · 프레임 순서: `art/spritecook/pack/war/README.md` · `map.json` (2차 그림은 '2차' 절). 쓰는 것만 `public/art/` 로 복사했다 (게임 전용). 새 소품 기준점은 `src/assets.ts` 의 `ART`, 흰 그림을 진영 색으로 물들이는 것은 `tinted(k, color, clip?)`.
- 아직 코드: 진영 색 띠(`drawBand`), 갈 수 있는 곳 고리, 병력 수 동그라미, 포 조준선, 다리 금, 객차 이음새. 🪙 ⚙️ 💾 같은 HAPPY WORLD 공통 이모지는 그대로.

## 3차 (2026-12-03) — 남아 있던 코드 그림

| 쓰는 곳 | 그림 (`public/art/`) | 어떻게 쓰나 |
| --- | --- | --- |
| 산 전투 언덕 | `soil.png` (233×230, 이어지는 흙 무늬) · `grass-edge.png` (1088×73, 좌우로 이어지는 풀 띠) · `boulders.png` | `BattlePlay.draw`: 언덕 모양(계산과 같은 `hillTop`)을 화면 아래까지 흙 무늬(`pattern`)로 채우고, 등성이를 따라 풀 띠를 46px 조각으로 기울여 잇는다 (`turf`). 양쪽 기슭에 바위 |
| 풀 포기 (들 · 숲 · 강) | `tuft1..3.png` | 예전 코드 풀 줄 자리의 세 곳에 하나 |
| 강 다리 | `bridge.png` · `bridge-broken.png` (888×198 = 게임 444×99, 판 윗선 y 28) · `plank1..3.png` · `water.png` (192×190 물 무늬) | 원본 다리의 판(걷는 곳)만 세로로 늘려 줄 4개를 덮게 만든 그림 (`art/spritecook/pack/war/slice3.py`). 무너지면 가운데(x 430~530)가 빠진 그림 + 물에 뜬 널빤지. 앞쪽 물 = 물 무늬가 천천히 흐름. 금은 코드 줄 |
| 요새 · 수도 방어 흙벽 | `mound.png` · `stakes.png` (오른쪽으로 기움, 홍군이 지키면 뒤집기) | `earthwork`: 강에서는 다리 끝 기둥과 안 겹치게 34px 물림 |
| 열차 | `track.png` (818×64, 침목 사이에서 잘라 그대로 이어짐, 레일 윗면 y 2) · `dirt.png` (1802×64 흙길) · `tuft4.png` · `pebbles.png` · `ladder.png` · `signal.png` (71×299: 등 머리 0~70 · 줄무늬 기둥 72~246 · 받침 248~) · `steam.png` | 선로 0.5배 (레일 윗면 = 바퀴 바닥), 흙길은 병사 발이 밝은 윗면에 오게. 사다리 폭 = 잡는 칸 (16~34px 사이), 잡는 칸 안이면 금빛 테. 신호 기둥 = 머리 + 기둥 되풀이 + 받침(아래 끝 = 숙여야 하는 높이). 굴뚝 김 |
| 지도 | `road.png` (돌길 조각) · `rail.png` (선로 조각) · `plate.png` (흰 접시 → 주인 색 multiply) · `icon-crown|fort|station|battle|train.png` · `icon-sleep.png` | `MapView.frame`: 조각을 줄을 따라 돌려 놓는다 (`along`). 지역 받침은 살짝 투명. 지도 그림이 없으면 전부 예전 코드 |
| 글자 속 이모지 | `icon-*.png` 17개 (128×128) + 2차 버튼 그림 | `watchEmojiArt()` (`assets.ts`): 화면 글자의 ⚔️ 🤝 🏆 📖 📜 💰 🚩 🎖️ 🏅 ⛵ 💤 💬 ⏱ 🔗 👑 🏰 🚉 🚂 🔫 🐎 💣 🤖 🏳️ 를 `<i class="ico" data-art data-emo>` 로 바꾼다 (MutationObserver, 뒤에 바뀌는 글자도). 못 읽으면 이모지 그대로. 입력 칸 · `data-nobrand`(남이 쓴 글)는 건드리지 않는다. **코드에서는 계속 이모지로 쓰면 된다** |
- 옆모습 시트 칸별 자료: `art/spritecook/side/notes.json`. 손 끝 좌표(`sideHand`)는 attack 칸의 가장 오른쪽 불투명 픽셀에서 잰 값.
- 확인용 주소 (localhost): `?local=1&try=battle&terrain=field|forest|mountain|river&side=0|1&general=<띠|cat>`, `&try=fort`, `&try=train`.

## pixelfx 효과 (2026-12-08)

- 그림: `shared/images/pixelfx/<이름>.webp` — pixelfx (MIT, © Patch · Hugo Duprez, https://github.com/patch-gg/pixelfx, 라이선스 `shared/images/pixelfx/LICENSE.txt`) 의 효과를 `art/pixelfx/build.py` 로 구운 것. 원본 id 는 `shared/pixelfx-pack.js` 의 `src`.
- 재생: `shared/pixelfx.js` (`src/ui/battle.ts`). 화면 그리기에만 쓰고 규칙 · 서버 검증과는 무관. 그림을 못 읽으면 효과만 빠지고 원래 코드 효과는 그대로.
- 쓰는 곳: 근접 공격이 맞으면 `hit` (팀 1 은 좌우 반전), 폭발 `boom` (반지름에 맞춰 크기). 한 번에 30 개까지.
