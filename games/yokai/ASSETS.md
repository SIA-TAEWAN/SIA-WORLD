# 시아요괴행 그림 · 소리

- 그림 주소는 `src/assets.ts` 한 곳. 요괴 · 보스 → 시트 짝과 테마 모양은 `src/ui/looks.ts` (`FOE_ART` · `BOSS_ART` · `THEMES` · `LIQUID`).
- 그림은 화면에만 쓴다. 판정 크기 (`_shared/yokai/chars.ts` · `enemies.ts`) 와 충돌 칸은 그림과 상관없다.
- 못 읽으면: 이 게임 그림 → 빌려 쓰던 그림 (`artFailed`) → `src/ui/scene.ts` 의 코드 도형. 메뉴 · 지도 카드 · 이야기 배경은 CSS `url()` 을 하나만 쓴다 (`src/ui/app.ts` `bgCss`: 이 게임 그림을 못 읽은 뒤에만 빌려 쓰던 그림으로 바꾼다 — 둘을 겹쳐 두면 가려진 그림까지 받는다).

## 1. 이 게임 그림 (`public/art/`, 실행 중 주소 `ownArt`)

| 폴더 | 파일 | 크기 · 모양 | 쓰는 곳 |
|---|---|---|---|
| (로비) | `shared/images/card-yokai.png` | 640×400, 글자 없음 | 로비 카드 |
| `boss/` | 보스 id 12개 `.webp` (dokkaebi · dueoksini · jangsanbeom · gumiho · imugi · jine · gangcheori · noegong · sumunjang · yagwanggwi · saja · yeomra) | 동작 시트, 칸 정보는 `src/ui/art-meta.json` | `scene.ts drawBossAt` |
| `foe/` | 요괴 id 18개 `.webp` (imp · jiangshi · crow · toad · drowned · snowghost · foxfire · raccoon · serpent · bat · icicle · fireimp · cloud · crab · wraith · archer · guard · mage) | 동작 시트, 같은 `art-meta.json` | 판 · 도감 |
| `bg/` | 테마 12개 `.webp` (graveyard · swamp · snow · bamboo · waterfall · cave · village · sky · castle · ship · underworld · palace) | 높이 810, 좌우가 이어짐 | `bgUrl(theme)`: 화면 높이를 채우고 0.2배로 따라 움직임. 지도 카드 · 메뉴 배경에도 |
| `tile/` | 테마 12개 `.webp` | 384×432: 위 384×384 = 속 무늬 (6×6칸), 아래 왼쪽 192×48 = 겉면 띠 (3칸) | `scene.ts buildSection` |
| `tile/` | `plank · crumble · ladder · spike · ice · conv.webp` | 지형 조각 | 얇은 발판 · 무너지는 바닥 · 사다리 · 가시 · 얼음 겉면 · 밀어내는 바닥 (왼쪽은 뒤집음) |
| `tile/` | `water · water-swamp · water-under · lava.webp` | 384×384, 사방으로 이어짐 | `scene.ts drawLiquid` (무늬 채우기 두 겹 + 물결). 테마마다 어느 물인지는 `LIQUID` |
| `prop/` | `jar · chest · flag-off · flag-on · key · door · door-open · orb-shield · orb-weapon · boulder` | 소품 | 항아리 · 궤짝 · 중간 지점 깃발 · 열쇠 · 문 · 구슬 · 바위 |
| `prop/` | `cave · arrowtrap · flame · drip`, `slab · cloud · log · boat` | 함정 밑동 · 움직이는 발판 | 발판은 폭에 맞춰 늘린다. `drip` 의 물 떨어지는 자리 = 그림 왼쪽 1/4 |
| `shot/` | 캐릭터 9: `shuriken · mochi · pearl · poison · spear · wool · feather · bone · gourd` / 적 8: `fire · arrow · orb · drop · rock · icicle · meteor · shock` / 파도 2: `wave · wave-fire` | 모두 오른쪽으로 날아가는 모양 | `scene.ts sprite` (길이 · 돌림 · 뒤집기), 캐릭터 → 그림 = `SHOT_ART` |
| `story/` | `story-1…3 · ending-1…3.webp` | 1280×720, 글자 없음 | `ownStoryUrl` |

### 시트 규칙 (`art-meta.json`, 시아던전 시트와 같음)

- 같은 크기 칸 격자, 모두 **왼쪽 보기**. 열쇠는 `boss/<id>` · `foe/<id>`.
- `fw` · `fh` = 칸 크기, `foot` = 발 기준선, `cx` = 가운데, `stand` (요괴) · `idleH` (보스) = 서 있는 키, `cells` = 동작 이름 → 칸 번호.
- 보스 칸 이름: idle · walk · ready · charge · jump · slam · sweep · cast · throw · roar · hit · down (보스마다 있는 것만. 없는 이름은 가까운 칸으로 대신한다).
- 요괴 칸 이름: idle · walk · ready · attack · fly · fall · throw · cast · hit.
- 그릴 키 = 판정 키 × `ownScale` (`FOE_ART` · `BOSS_ART`).
- 강시 · 물귀신이 솟을 때는 서 있는 칸을 땅에서 밀어 올린다. 종유석은 뒤집지 않는다. 원혼은 밝은 테두리가 그림에 있어 `lift` 를 쓰지 않는다.
- 원본에 있지만 버린 칸 (`build.py SHEETS` 의 `None`): 강시 · 물귀신의 솟는 칸, 너구리 · 해골 궁수의 둘째 대기 칸, 불도깨비의 떨어지는 칸.

## 2. 만드는 법 · 다시 만들기

1. SpriteCook 에서 그린다. 모델 · 설정 · **공통 화풍 글 (`style`)** · 자산 id · 크레딧은 `spritecook-assets.json` 에 있다 (모두 972 크레딧: 2026-12-17 에 840, 2026-12-18 에 요괴 9종 84 + 물 · 투사체 48).
2. 원본을 `art/spritecook/yokai/raw/<name>.png` 에 받는다 (git 에 없음). `python art/spritecook/yokai/dl.py <name> <asset_id> <credits> <url> [label]` 또는 `get.sh` — `log.jsonl` 에 한 줄 적힌다.
3. `python art/spritecook/yokai/build.py [card] [sheet] [bg] [tile] [prop] [story] [fx]` (없으면 전부). `public/art/*`, `shared/images/card-yokai.png`, `src/ui/art-meta.json` 을 만든다.
4. `public/art/*`, `art-meta.json`, `spritecook-assets.json` 을 같이 커밋한다.

- `build.py sheet` 는 원본 PNG 가 없는 시트의 옛 칸 정보를 그대로 둔다.
- 늪 · 저승 물은 파란 물의 색만 돌린 것이다 (`build.py fx`).
- 남은 다시 그릴 것 없음. 목록은 `art/spritecook/REDRAW-QUEUE.md`.

## 3. 빌려 쓰는 그림

| 쓰는 곳 | 그림 | 어떻게 |
|---|---|---|
| 캐릭터 13명 (판 · 미리 보기) | `shared/images/side/<id>.png` (960×384, 192 px 칸 5×2, 오른쪽 보기) | `sideUrl`, 칸은 `src/ui/hero.ts` 의 `FRAME` (대기 · 달리기 4 · 뛰어오름 · 떨어짐 · 맞음 · 공격 · 매달림) |
| 캐릭터 메뉴 그림 | `shared/images/zodiac/full/<id>.webp` | `fullUrl` |
| 지도 카드의 십이지 얼굴 | `shared/images/zodiac/face/<id>.webp` | `faceUrl` |
| 아이템 | `games/ace/public/art/item-clock · item-coin · item-coinbig.png`, `games/bubble/public/art/food-pouch · food-treasure.png` | 빌드 때 가져옴 (`itemUrl`): 시계 · 엽전 · 금괴 · 복주머니 · 보물 |
| 효과 | `shared/images/pixelfx/<이름>.webp` | `shared/pixelfx.js` 로 재생 (아래) |
| 이 게임 그림을 못 읽을 때만 | `shared/images/regions/rNN.webp` (배경), 시아던전 foe · boss 시트 (`FOE_ART[].sheet` · `BOSS_ART[].sheet`), 시아던전 `bg/title · map · room · ending-moon-roof · ending-moon-shrine.webp` (`storyUrl`) | 예전 그대로 |

### pixelfx 효과

- pixelfx (MIT, © Patch · Hugo Duprez, https://github.com/patch-gg/pixelfx, 라이선스 `shared/images/pixelfx/LICENSE.txt`) 를 `art/pixelfx/build.py` 로 구운 것. 원본 id 는 `shared/pixelfx-pack.js` 의 `src`.
- 쓰는 곳: 근접 휘두르기 (소 `cleave` · 호랑이 / 고양이 `claw` · 원숭이 `thrust`, 3단계 `spin`), 맞음 `hit`, 처치 `poof`, 폭발 `boom`, 아이템 · 열쇠 `collect`, 단계 업 `heal`, 체크포인트 `smite`, 쓰러짐 `crit`, 보스 쓰러짐 `boom` × 3, 클리어 `confetti`.
- 그림을 못 읽으면 이 효과만 빠지고 코드 효과는 그대로 나온다.

## 4. 코드 도형

- **일부러 코드로 둔 것** (읽기 쉬움이 먼저, 다시 그리지 않는다): 예고 (점선 · 깜빡임 · '!' · 떨어질 길 띠), 불기둥 (높이 120 판정에 맞춰 늘어나야 함), 보스 빛 기둥, 근접 휘두르기 (pixelfx 와 겹쳐 그림), 독 웅덩이 · 여의주 불꽃 자국.
- 보스 예고: 돌진 길 빨간 띠 + 화살표, 휩쓸기 높이 띠, 뛰어 찍기 · 충격파 땅 금, 떨어질 자리 빨간 그림자, 기둥 자리 노란 점선, 부르기 보라 고리.
- 날씨 · 연출: 눈 · 비 · 불티 · 반딧불 · 안개 · 물보라, 6맵은 캐릭터 둘레만 밝게, 알갱이 · 고리 · 점수 글자 · 화면 흔들림 · 번쩍임.
- 2026-12-24 손맛 보강 (화면만): 덩치 큰 요괴 처치 때 고리 + 살짝 흔들림, 무기 단계 업 번쩍임, 클리어 색종이 추가, 점수 숫자 튐, 창이 튀어나옴. 기기의 '움직임 줄이기'가 켜져 있으면 새 흔들림 · 번쩍임은 뺀다.
- 그림을 못 읽었을 때만: 지형 (테마 색 + 겉면 띠), 물 · 용암 (색 면), 투사체, 파도, 소품, 요괴 (두꺼비 · 새끼 이무기 · 종유석 · 구름 요괴 · 게 요괴는 모양이 있고 나머지는 보라 덩어리).

## 5. 소리

- 배경음: `shared/audio/bgm/yokai/main.mp3` (맵) · `boss.mp3` (보스). 승리 · 패배는 공용. `playBgm('yokai', 'main' | 'boss' | 'win' | 'lose')`.
- 효과음: `shared/sound.js` 의 ZzFX, 이름 `yokai*`.
