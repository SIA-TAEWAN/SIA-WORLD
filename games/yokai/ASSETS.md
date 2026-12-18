# 시아요괴행 그림 목록

그림 주소는 `src/assets.ts` 한 곳, 요괴 · 보스 → 시트 짝은 `src/ui/looks.ts` (`FOE_ART` · `BOSS_ART` · `THEMES`).
2026-12-17 에 SpriteCook 으로 이 게임 그림을 그렸다 (REDRAW-QUEUE 20 · 21, 840 크레딧, 자산 id = `spritecook-assets.json`), 2026-12-18 에 나머지 요괴 9종 (84 크레딧).
이 게임 그림을 못 읽으면 전에 빌려 쓰던 그림 (`artFailed` → 던전 시트 · 공용 지역 배경 · 던전 장면 그림), 그것도 없으면 `src/ui/scene.ts` 의 코드 도형으로 그린다.

## 이 게임 그림 (`public/art/`, 실행 중 주소 `ownArt`)

만드는 법: SpriteCook 원본을 `art/spritecook/yokai/raw/<name>.png` 에 두고 (git 에 없음, `dl.py` · `get.sh` 로 받음) `python art/spritecook/yokai/build.py [card] [sheet] [bg] [tile] [prop] [story] [fx]`.

| 쓰는 곳 | 파일 | 어떻게 |
|---|---|---|
| 로비 카드 | `shared/images/card-yokai.png` (640×400, 글자 없음) | 로비 |
| 보스 12종 | `boss/<보스 id>.webp` (dokkaebi · dueoksini · jangsanbeom · gumiho · imugi · jine · gangcheori · noegong · sumunjang · yagwanggwi · saja · yeomra) | 칸 정보는 `src/ui/art-meta.json` (build.py 가 만듦). 칸 이름 idle · walk · ready · charge · jump · slam · sweep · cast · throw · roar · hit · down (보스마다 있는 것만 — `scene.ts drawBossAt` 이 없는 이름은 다음 이름으로). 그릴 키 = 판정 키 × `BOSS_ART[].ownScale` |
| 요괴 18종 | `foe/<요괴 id>.webp` (toad · crab · serpent · icicle · crow · bat · snowghost · foxfire · cloud, 2026-12-18 부터 imp 꼬마 도깨비 · jiangshi 강시 · drowned 물귀신 · raccoon 너구리 · fireimp 불도깨비 · wraith 원혼 · archer 해골 궁수 · guard 수문장 병사 · mage 도깨비 술사) | 같은 `art-meta.json`. 칸 이름 idle · walk · ready · attack · fly · fall · throw · cast · hit. 강시 · 물귀신이 솟아오를 때는 서 있는 칸을 땅에서 밀어 올린다. 원혼은 밝은 테두리가 그림에 있어 `lift` 를 쓰지 않는다. 그릴 키 = 판정 키 × `FOE_ART[].ownScale`. 종유석은 뒤집지 않는다 |
| 맵 배경 12장 | `bg/<테마>.webp` (높이 810, 좌우가 이어짐) | `bgUrl(theme)`: 화면 높이를 꽉 채우고 0.2 배로 따라 움직임, 테마 색은 `tintA × OWN_TINT` 만. 지도 카드 · 메뉴 배경도 이 그림 (CSS 겹친 배경: 뒤 = 공용 지역 그림) |
| 지형 12종 | `tile/<테마>.webp` (384×432: 위 384×384 = 속 무늬 6칸 × 6칸, 아래 왼쪽 192×48 = 겉면 띠 3칸 · 걷는 면이 위에서 16) | `scene.ts buildSection`: 칸마다 속 무늬 조각, 위가 열린 칸은 겉면 띠 (윗칸으로 8px 올라옴). 충돌 칸은 그대로 |
| 지형 조각 | `tile/plank · crumble · ladder · spike · ice · conv.webp` | 얇은 발판 (2칸마다 이어짐) · 무너지는 바닥 · 사다리 (한 칸에 가로대 3) · 가시 · 얼음 겉면 · 밀어내는 바닥 겉면 (오른쪽 화살표, 왼쪽은 뒤집음) |
| 소품 | `prop/jar · chest · flag-off · flag-on · key · door · door-open · orb-shield · orb-weapon · boulder.webp` | 항아리 · 궤짝 · 중간 지점 깃발 (꺼짐 / 켜짐) · 열쇠 · 보스 방 문 (닫힘 / 열림) · 방어 구슬 · 무기 구슬 · 굴러오는 바위 |
| 함정 밑동 · 발판 | `prop/cave · arrowtrap · flame.webp`, `prop/drip.webp`, `prop/slab · cloud · log · boat.webp` | 바위 굴 · 화살 함정 · 불기둥 화로 · 떨어지는 물줄기의 이끼 낀 바위 턱 (물 떨어지는 자리 = 그림 왼쪽 1/4), 움직이는 발판 (돌판 · 구름 · 통나무 · 나룻배 — 폭에 맞춰 늘림) |
| 물 · 용암 (2026-12-18) | `tile/water · water-swamp · water-under · lava.webp` (384×384, 사방으로 이어짐 = 6칸) | `scene.ts drawLiquid`: 보이는 칸을 길 하나로 모아 (수면 칸은 물결 `surfY`) 무늬로 채움 — 두 겹이 다른 빠르기로 흐르고, 수면에 물마루 선 · 반짝임 (용암은 열기 · 방울). 테마마다 어느 물 · 얼마나 어둡게 = `looks.ts LIQUID` (늪 = 초록, 저승 · 염라전 = 보라, 밤 맵은 어둡게). 늪 · 저승 물은 파란 물의 색만 돌린 것 |
| 투사체 (2026-12-18) | `shot/<이름>.webp` — 캐릭터 9: shuriken · mochi · pearl · poison · spear · wool · feather · bone · gourd, 적 8: fire · arrow · orb · drop · rock · icicle · meteor · shock, 파도 함정 2: wave · wave-fire | 모두 '오른쪽으로 날아가는' 모양 (`scene.ts sprite`: 긴 쪽 길이 · 돌림 · 뒤집기). 캐릭터 → 그림 = `SHOT_ART`, 보스가 떨어뜨리는 것 = 눈 · 폭포 고드름 / 불 테마 불붙은 돌 / 그 밖 돌, 충격파 = `drawShock` (기운 금빛 칼날 + 잔상), 파도 함정 = 물마루 둘이 솟음 (불 테마 `fireWave` 는 불 파도) |
| 이야기 3 · 엔딩 3 | `story/story-1 · story-2 · story-3 · ending-1 · ending-2 · ending-3.webp` (1280×720, 글자 없음) | `ownStoryUrl` (CSS 겹친 배경: 뒤 = 옛 던전 장면 그림) |

시트 규칙 (시아던전과 같음): 같은 크기 칸 격자, 왼쪽을 봄, `foot` = 발 기준선, `cx` = 가운데, `stand` (요괴) · `idleH` (보스) = 서 있는 키, `cells` = 동작 이름 → 칸 번호. 판에서는 판정 키 × 배율로 그린다 — 판정 크기 (`_shared/yokai/enemies.ts`) 는 그림과 상관없이 그대로다.

## 빌려 쓰는 그림

| 쓰는 곳 | 그림 | 어떻게 |
|---|---|---|
| 캐릭터 13명 (판 · 미리 보기) | `shared/images/side/<id>.png` (960×384, 192px 칸 5×2, 오른쪽 보기) | 실행 중 주소 (`sideUrl`), `ui/hero.ts` 의 `FRAME` (대기 · 달리기 4 · 뛰어오름 · 떨어짐 · 맞음 · 공격 · 매달림 = 사다리) |
| 캐릭터 메뉴 그림 | `shared/images/zodiac/full/<id>.png` | 실행 중 주소 (`fullUrl`) |
| 아이템 | `games/ace/public/art/item-clock · item-coin · item-coinbig.png`, `games/bubble/public/art/food-pouch · food-treasure.png` | 빌드 때: 시계 · 엽전 · 금괴 · 복주머니 · 보물 |
| 이 게임 그림을 못 읽을 때만 | `shared/images/regions/rNN.webp` (배경, `THEMES[].bg · horizon`), 던전 foe `winged` · `wisp` · goblin(꼬마 도깨비) · undead(강시) · slime(물귀신) · thrower(너구리) · club(불도깨비) · shadow(원혼, `lift` 로 밝게) · captain(해골 궁수) · shield(수문장 병사) · caster(도깨비 술사) 와 boss 시트 12종 (`FOE_ART[].sheet` · `BOSS_ART[].sheet`), 던전 `bg/title · map · room · ending-moon-roof · ending-moon-shrine.webp` (`storyUrl`) | 예전 그대로 |

## 코드 도형

- 일부러 코드 도형으로 둔 것 (읽기 쉬움이 먼저): 예고 (점선 · 깜빡임 · '!' 표시 · 떨어질 길 띠), 불기둥 (세 겹 불꽃 — 높이 120 판정에 맞춰 늘어나야 해서), 보스 빛 기둥, 근접 휘두르기 (pixelfx 와 겹쳐 그림), 독 웅덩이 · 여의주 불꽃 자국.
- 그림을 못 읽었을 때만: 물 · 용암 (색 면), 투사체 (캐릭터마다 · 적 탄), 파도, 물줄기 밑동.
- 보스 예고: 돌진 길 빨간 띠 + 화살표, 휘두르기 높이 띠, 뛰어 찍기 · 충격파 땅 금, 떨어질 자리 빨간 그림자, 기둥 자리 노란 점선, 부르기 보라 고리.
- 날씨 · 연출: 눈 · 비 · 불티 · 반딧불 · 안개 · 물보라, 어두운 동굴(맵 6)은 등불 둘레만 밝게, 알갱이 · 고리 · 점수 글자 · 화면 흔들림 · 번쩍임.
- 그 밖에 그림을 못 읽었을 때: 지형 (테마 색 + 겉면 띠), 발판 · 사다리 · 가시 · 깃발 · 문 · 항아리 · 궤짝 · 열쇠 · 구슬 · 바위 · 함정 밑동, 요괴 5종 (두꺼비 · 새끼 이무기 · 종유석 · 구름 요괴 · 게 요괴), 그 밖 요괴는 보라 덩어리.

## 다시 그릴 것

- REDRAW-QUEUE 20 · 21 은 2026-12-17 에 모두 그렸다. 2026-12-18: 물 · 용암 · 투사체 · 파도 · 물줄기 밑동을 그림으로 바꿨고, 빌려 쓰던 요괴 9종도 이 게임 시트로 새로 그렸다 (REDRAW-QUEUE 26, 84 크레딧 — 원혼은 밝은 테두리). 남은 것 없음 (예고 표시 · 불기둥은 일부러 코드 그림).
- 새 요괴 시트에서 쓰지 않고 버린 칸: 강시 · 물귀신의 땅 / 물에서 솟는 칸, 너구리 · 해골 궁수의 둘째 대기 칸, 불도깨비의 떨어지는 칸 (원본에는 있음 — `build.py SHEETS` 의 `None`).
- 보스 시트에 없는 동작은 가까운 칸으로 대신한다 (예: 염라대왕 `cast` = 방망이 든 칸, 장산범 `slam` = 웅크린 칸).

## pixelfx 효과 (2026-12-08)

- 그림: `shared/images/pixelfx/<이름>.webp` — pixelfx (MIT, © Patch · Hugo Duprez, https://github.com/patch-gg/pixelfx, 라이선스 `shared/images/pixelfx/LICENSE.txt`) 의 효과를 `art/pixelfx/build.py` 로 구운 것. 원본 id 는 `shared/pixelfx-pack.js` 의 `src`.
- 재생: `shared/pixelfx.js` (`src/ui/scene.ts`). 화면 그리기에만 쓰고 규칙 · 서버 검증과는 무관. 그림을 못 읽으면 효과만 빠지고 원래 코드 효과는 그대로.
- 쓰는 곳: 근접 휘두르기 (소 `cleave` · 호랑이 / 고양이 `claw` · 원숭이 `thrust`, 3단계 `spin`; 맞는 상자의 약 1.5배, 위 · 아래 공격은 돌림), 맞음 `hit`, 처치 `poof`, 폭발 `boom`, 아이템 · 열쇠 `collect`, 단계 업 `heal`, 체크포인트 `smite`, 죽음 `crit`, 보스 쓰러짐 `boom` × 3, 클리어 `confetti`.
