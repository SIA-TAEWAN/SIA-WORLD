# 시아팡팡 그림 · 소리

## 무엇이 어디에

| 무엇 | 파일 | 모양 |
| --- | --- | --- |
| 정령 9종 · 정령왕 구슬 | `src/game/art/spirits.webp` | 200px 칸 5×4. 순서 = `spirits.js` `SPRITE`. 아래 두 줄은 같은 차례의 **눈 감은 칸** |
| 얼음 2종 · 상자 2종 · 덩굴 · 열매 · 자물쇠 · 안개 · 정령 문 2색 · 빛 바닥 | `src/game/art/blocks.webp` | 200px 칸 4×3. 순서 = `src/ui/blocks.js` `CELL` |
| 기본 테마 보드 칸 두 색 | `src/game/art/cells.webp` | `blocks.js` `cellSprite` |
| 파는 테마 5종 보드 칸 | `src/game/art/theme-cells.webp` | 128px 칸 5×2 (윗줄 밝은 칸 · 아랫줄 어두운 칸). 순서 = `blocks.js` `THEME_CELL` |
| 지도 챕터 카드 20장 | `public/art/maps/ch01~20.webp` | 912×560. 원본 `games/pang/art/spritecook/ch01~20.png` (1376×768) |
| 로비 카드 | `shared/images/card-pang.png` · `.webp` | |

`src/game/art/` 는 빌드 때 묶인다. 전부 SpriteCook 그림이다.

## 코드로 그리는 것

- 정령의 움직임 전부 (`spirits.js` `drawArt` · `artFx`): 그림은 한 프레임에 한 번만 그리고, 정령마다 늘이기 · 기울이기와 점 · 선 몇 개를 얹는다
- 눈 깜빡임: 3.7초마다 0.12초 (`blinking`, 정령마다 때가 다름). `time` 0.4 근처는 언제나 뜬 눈 — 블록 · 스와이프가 그 모습을 미리 그려 둔다
- 강화 정령의 고리 · 화살표 (`spirits.js` `lineMark`), 시한 정령 숫자, 효과 · 파티클 (`src/ui/app.js`)
- 자물쇠는 정령 색으로 물들이고 (`lockSprite`), 덩굴은 가운데를 비워 묶인 정령 얼굴이 보인다 (`vineSprite`)
- 챕터 배경 20종 · 정령 마당 (`src/ui/scene.js` `paintBg`)
- 테마의 판 장식 (`src/ui/themes.js`, 산타 모자 `hat.js`). 네온은 그림 칸 위에 색이 바뀌는 줄(`neonLine`)을 얹는다

## 그림이 없을 때

- 정령 · 장애물 · 칸: 그림을 불러오기 전이나 못 불러오면 코드 그림이 나오고, 불러오면 다음 프레임부터 그림으로 바뀐다. 판은 기다리지 않고 시작한다
  - 대체 그림: 정령 `spirits.js`, 장애물 `app.js` (`drawNut` · `drawLock` · `drawFog` · `drawPaint` · `drawBombBadge` · `drawPortalMark`), 테마 칸 `themes.js` (`artCell` 의 코드 칸)
- `artReady()` · `onArt(fn)` 으로 그림을 불러왔는지 안다 (정령을 미리 그려 두는 캐시용)
- 지도 카드: 그림이 없는 장은 `CH_TINT` 색 띠 (`MAP_ART` = 20, 지금은 모두 그림이 있다)

**블록 · 스와이프 · 상자가 `src/game/spirits.js` 와 `src/ui/scene.js` 를 가져다 쓴다.** 내보내는 이름을 바꾸지 않는다.

## 다시 만들기

asset id 와 모델 · 설정은 `spritecook-assets.json` 에 있다 (`_note` · `_note_s2` · `_note_art` · `_note_art2`).

| 무엇 | 방법 |
| --- | --- |
| 정령 · 장애물 · 칸 · 로비 카드 | 저장소 맨 위에서 `python art/spritecook/pang/build.py`. 원본은 `art/spritecook/pang/raw/` (git 에 없음). 없으면 asset id 의 `sprite_url` 에서 `spirits.png` · `blocks.png` · `cells.png` · `spirits_blink.png` · `theme_cells.png` · `card.png` 이름으로 받아 둔다 |
| 지도 카드 | `python games/pang/art/build_maps.py [--from 11] [--to 20] [--sheet-only] [--sheet 경로]`. 가운데를 912×560 으로 잘라 WebP (품질 92) 로 만든다 |

- 그림체 기준은 ch01 지도 그림이다. 나머지는 ch01 을 `style_asset_ids` 로 넣어 맞췄다
- 지도 카드 구도: 위쪽 두 모서리와 아래 가장자리에만 그림, 가운데 띠는 비운다 (스테이지 버튼 자리)
- 눈 감은 칸은 고쳐 받은 시트에서 눈 둘레만 옮겨 붙인다 (`build.py` `blink`). 그래서 깜빡일 때 몸이 떨리지 않는다
- 칸 순서를 바꾸면 `SPRITE` · `CELL` · `THEME_CELL` 도 같이 바꾼다

## 색

보드 바닥 밤하늘 `#2B2350`, 칸 `#352B5E` / `#3C3268`. 판 테두리는 DESIGN.md 의 크림 판 + 갈색 외곽선.

## 소리

파일은 이 폴더에 없다. 공통 모듈 `shared/sound.js` 를 실행 때 불러 쓴다.

- 효과음: `pang*` 이름들 (`pangSwap` · `pangPop` · `pangMake` · `pangBlast` · `pangOrb` · `pangIce` · `pangBox` · `pangVine` · `pangNope` · `pangTap` · `pangBonus`) 과 공통 소리
- 배경음: `playBgm('pang', scene)`. 파일은 `shared/audio/bgm/pang/main.mp3` · `boss.mp3` (보스 판). 결과 창에서는 `win` · `lose` 장면을 부른다 (이 폴더에 그 파일은 없다)
- 소리 모듈을 못 불러와도 게임은 계속된다
