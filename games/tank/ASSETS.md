# 시아탱크 그림 · 소리

## 그림 (모두 `public/`, 주소는 `import.meta.env.BASE_URL` 기준)

| 폴더 | 내용 | 크기 · 형식 | 쓰는 곳 |
| --- | --- | --- | --- |
| `tanks/<id>.webp` | 탱크 14장 (12지신 + `cat` + `zodiac`) | 약 110~125 × 126~164, 투명 | `ui/tankSvg.ts` (`tankArtUrl`) |
| `shells/<look>.webp` | 포탄 21장 (치즈 · 당근 · 달걀 …) | 작은 투명 그림 (예: 60 × 52) | `scenes/shells.ts` (`SHELL_LOOKS`) |
| `icons/<id>.webp` | 아이콘 12장: 아이템 4 · 특수 벽 4 (`amp` · `whirl` · `x2` · `x3`) · `crate` · `chute` · `plane` · `wind` | 예: 128 × 110, 투명 | `ui/icons.ts` (`iconUrl`) |
| `bg/<map>.jpg` · `bg/<map>-s.jpg` | 맵 배경 5장 + 썸네일 (`valley` · `sky` · `sphinx` · `ledge` · `target`) | 1600 × 900 · 480 × 270 | `scenes/art.ts` · `ui/icons.ts` (`mapBgUrl`) |
| `tex/soil.webp` · `sand.webp` · `rock.webp` | 땅 질감 | 256 × 256 | `scenes/art.ts` (`TERRAIN_TEX`) |
| `lobby.jpg` | 대기실 빈 화면 그림 | — | `ui/online.ts` |

- `src/data/tankArt.json`: 탱크 그림마다 `w` · `h` · `cx` (가로 중심 비율). 탱크 그림을 바꾸면 같이 고친다.
- 땅 질감: 뒷동산 · 백발백중 = 흙, 모래밭 = 모래, 둥둥섬 · 아슬아슬 = 바위.
- 폭발에는 공용 pixelfx `boom` (`shared/images/pixelfx/`, `shared/pixelfx.js`) 을 불덩이 아래에 함께 띄운다 (`Fx.boom`, `GameScene.preload` 의 `phaserLoadFx`).
- 로비 카드 그림은 `shared/images/card-tank.png`.

## 어떻게 만들었나

- 모두 SpriteCook 으로 그렸다. 원본 asset id 는 `spritecook-assets.json` 에 있다 (탱크 시트 · 열두빛 · 포탄 시트 · 맵 배경 5 · 땅 질감 3 · 아이콘 시트 · 대기실 · 고양이 탱크).
- 원본 시트: `art/tanks-sheet.png` (12지신 탱크), `art/zodiac-raw.png` (열두빛), `art/shells-sheet.png` (포탄), `art/spritecook/icons.png` (아이콘 4×3).
- 고양이 탱크 원본은 저장소 최상위 `art/spritecook/cat/` 에 있다. `public/tanks/cat.webp` 와 `shared/images/zodiac/cat.png` 가 거기서 나왔다.
- 시트를 잘라 `public/` 로 옮기는 스크립트는 저장소에 없다. 다시 만들 때는 같은 asset id 를 참조로 새 그림을 받고, 손으로 잘라 같은 파일 이름 · 크기로 넣는다.

## 못 읽었을 때

- 포탄: 그림마다 코드로 그리는 모양이 있다 (`shells.ts` 의 `drawShell`).
- pixelfx: 못 읽으면 원래 입자 효과만 나온다.
- 배경 그림: 하늘 그라데이션 (맵 `theme`) 이 뒤에 깔려 있다.

## 소리

- 효과음: 공용 `shared/sound.js` (ZzFX) 의 `tankFire` · `tankBoom` · `tankBigBoom` · `tankLaser` · `tankBuild` · `tankHeal` · `tankTurn` · `tankWin` · `lose` · `click` · `tick`. 공용 모듈을 못 불러오면 `ui/sfx.ts` 가 코드로 합성한 음을 낸다.
- 배경음: `shared/audio/bgm/tank/main.mp3` (메뉴 · 보통 판) · `boss.mp3` (서든데스 뒤). 판이 끝나면 공용 `win` / `lose` 곡. 재생은 `ui/music.ts` → `playBgm('tank', …)`.
- 켜기 / 끄기 설정은 HAPPY WORLD 공용 (`sia:sound`).
