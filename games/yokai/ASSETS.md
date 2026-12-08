# 시아요괴행 그림 목록

그림 주소는 `src/assets.ts` 한 곳, 요괴 · 보스 → 시트 짝은 `src/ui/looks.ts` (`FOE_ART` · `BOSS_ART` · `THEMES`). 그림을 못 읽으면 `src/ui/scene.ts` 의 코드 도형으로 그린다.
SpriteCook 으로 다시 그릴 목록은 `art/spritecook/REDRAW-QUEUE.md` 20 (로비 카드) · 21 (게임 안 그림).

## 빌려 쓰는 그림

| 쓰는 곳 | 그림 | 어떻게 |
|---|---|---|
| 캐릭터 13명 (판 · 미리 보기) | `shared/images/side/<id>.png` (960×384, 192px 칸 5×2, 오른쪽 보기) | 실행 중 주소 (`sideUrl`), `ui/hero.ts` 의 `FRAME` (대기 · 달리기 4 · 뛰어오름 · 떨어짐 · 맞음 · 공격 · 매달림 = 사다리) |
| 캐릭터 메뉴 그림 | `shared/images/zodiac/full/<id>.png` | 실행 중 주소 (`fullUrl`) |
| 판 배경 | `shared/images/regions/rNN.webp` | 실행 중 주소 (`regionUrl`), 아래 땅 띠는 `THEMES[].horizon` 높이에서 자르고 테마 색으로 덮음 (`tint` · `tintA`) |
| 요괴 13종 | `games/dungeon/public/art/foe/<시트>.png + .json` | 빌드 때 (`import.meta.glob ?url`): goblin(꼬마 도깨비) · undead(강시) · winged(까마귀 · 박쥐) · slime(물귀신) · wisp(눈귀신 · 여우불) · thrower(너구리) · club(불도깨비) · shadow(원혼) · captain(해골 궁수) · shield(수문장 병사) · caster(도깨비 술사) |
| 보스 12종 | `games/dungeon/public/art/boss/<시트>.png + .json` | 빌드 때: bigWisp(큰 도깨비) · mortar(두억시니) · cloudYokai(장산범) · gumiho(구미호) · imugi(이무기) · windYokai(왕지네) · fireSnake(강철이) · thunderRooster(뇌공) · monkeyKing(수문장 대장) · shadowBoss(야광귀) · shadowDragon(저승사자) · yokaiKing(염라대왕) |
| 아이템 | `games/ace/public/art/item-clock · item-coin · item-coinbig.png`, `games/bubble/public/art/food-pouch · food-treasure.png` | 빌드 때: 시계 · 엽전 · 금괴 · 복주머니 · 보물 |
| 이야기 · 엔딩 | `games/dungeon/public/art/bg/title · map · room · ending-moon-roof · ending-moon-shrine.webp` | 빌드 때 (`storyUrl`) |
| 로비 카드 | `shared/images/card-yokai.png` | 코드로 만든 임시 카드 (REDRAW-QUEUE 20) |

시트 규칙 (시아던전과 같음): 같은 크기 칸 격자, 왼쪽을 봄, `foot` = 발 기준선, `cx` = 가운데, `stand` (요괴) · `idleH` (보스) = 서 있는 키, `cells` = 동작 이름 → 칸 번호. 판에서는 판정 키 × `scale` 로 그린다.

## 코드 도형 (그림 없음)

- 지형: 땅 · 벽 (테마 색 + 겉면 띠 + 들쭉날쭉 끝), 얇은 발판, 사다리, 가시, 얼음, 밀어내는 바닥(노란 화살표), 무너지는 바닥(금 간 널), 물 · 늪 · 용암(출렁임). 화면 하나(40칸)씩 그림 한 장으로 모아 둔다.
- 움직이는 발판 (테마별: 하늘 = 구름, 가라앉는 = 통나무, 늪 · 배 · 저승 = 나룻배, 그 밖 = 돌판), 중간 지점 깃발, 보스 방 문, 항아리 · 궤짝, 열쇠, 방어 구슬 · 무기 구슬.
- 함정: 바위 굴 + 굴러오는 바위, 화살 함정, 떨어지는 물줄기, 불기둥, 파도 — 예고(점선 · 깜빡임 · '!' 표시) 포함.
- 요괴 5종: 두꺼비 · 새끼 이무기 · 종유석 · 구름 요괴 · 게 요괴. 그 밖 그림을 못 읽은 요괴는 보라 덩어리.
- 투사체: 캐릭터마다 (표창 · 당근 · 여의주 · 독 · 창 · 양털 · 깃털 · 뼈다귀 · 수박, 휘두르기 · 발톱 · 충격파), 적 탄 (불덩이 · 화살 · 보라 마법 구슬 · 떨어지는 것 · 굴러오는 바위 · 충격파).
- 보스 예고: 돌진 길 빨간 띠 + 화살표, 휘두르기 높이 띠, 뛰어 찍기 · 충격파 땅 금, 떨어질 자리 빨간 그림자, 기둥 자리 노란 점선, 부르기 보라 고리.
- 날씨 · 연출: 눈 · 비 · 불티 · 반딧불 · 안개 · 물보라, 어두운 동굴(맵 6)은 등불 둘레만 밝게, 알갱이 · 고리 · 점수 글자 · 화면 흔들림 · 번쩍임.

## 다시 그릴 것 (REDRAW-QUEUE 21)

1. 보스 12종 — 이름에 맞는 모습 (지금 그림은 이름과 다른 것이 많다). 시아던전 boss 시트와 같은 규격이면 `looks.ts` 의 `BOSS_ART` 에서 이름만 바꾼다.
2. 요괴: 두꺼비 · 새끼 이무기 · 종유석 · 구름 요괴 · 게 요괴 (코드 도형), 까마귀 · 박쥐 (같은 winged), 눈귀신 · 여우불 (같은 wisp) 을 따로.
3. 맵 테마 12종 지형 타일 + 배경 12장.
4. 소품 (항아리 · 궤짝 · 깃발 · 문 · 열쇠 · 구슬 2 · 함정 받침).
5. 이야기 3장 · 엔딩 3장 (1280×720, 글자 없음).

## pixelfx 효과 (2026-12-08)

- 그림: `shared/images/pixelfx/<이름>.webp` — pixelfx (MIT, © Patch · Hugo Duprez, https://github.com/patch-gg/pixelfx, 라이선스 `shared/images/pixelfx/LICENSE.txt`) 의 효과를 `art/pixelfx/build.py` 로 구운 것. 원본 id 는 `shared/pixelfx-pack.js` 의 `src`.
- 재생: `shared/pixelfx.js` (`src/ui/scene.ts`). 화면 그리기에만 쓰고 규칙 · 서버 검증과는 무관. 그림을 못 읽으면 효과만 빠지고 원래 코드 효과는 그대로.
- 쓰는 곳: 근접 휘두르기 (소 `cleave` · 호랑이 / 고양이 `claw` · 원숭이 `thrust`, 3단계 `spin`; 맞는 상자의 약 1.5배, 위 · 아래 공격은 돌림), 맞음 `hit`, 처치 `poof`, 폭발 `boom`, 아이템 · 열쇠 `collect`, 단계 업 `heal`, 체크포인트 `smite`, 죽음 `crit`, 보스 쓰러짐 `boom` × 3, 클리어 `confetti`.
