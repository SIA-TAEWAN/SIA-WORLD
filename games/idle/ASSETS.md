# 엘리멘탈 나이츠 키우기 — 그림과 소리

거의 모든 그림 · 글꼴 · 소리는 원작(엘리멘탈 나이츠, 주인 PC의 비공개 `elemental-knights` 저장소)에서 복사한 것입니다. 원작 폴더는 읽기만 하고 여기서 고치지 않습니다. 폴더에 닿을 수 없으면 주인에게 묻고, 그림을 새로 그리지 않습니다.

## 있는 것

`public/` 아래 (모두 합쳐 약 6.5MB).

| 폴더 · 파일 | 내용 | 만든 방법 |
| --- | --- | --- |
| `art/rigs/<리그>.webp` (18장) | 기사 부위를 한 장에 모은 아틀라스. 리그: `apprentice`, `apprentice_f`, 원소 넷 × (기본, `_f`, `_3`, `_f_3`) | `copy-art.py` |
| `src/data/rigs.gen.json` | 리그마다 `size` · `scale` · `frames` · `extras`(2차 · 3차 장식) · `parts`(뼈대) | `copy-art.py` |
| `art/knights/` (8장) | 기사 한 장 그림 (원소 넷 × 남녀) | `copy-art.py` |
| `art/mobs/` (78장) | 몬스터 18종 × 자세 넷(기본, `_hit`, `_hurt`, `_wind`) + 지역 보스 6종(기본만) | `copy-art.py` |
| `src/data/mobs.gen.json` | 몬스터 그림마다 `[폭, 높이]` | `copy-art.py` |
| `art/fields/<1~6>_{far,near,ground}.webp` | 지역 배경 세 겹 (높이 far 540 · near 426 · ground 240, 폭은 그림마다 788~968). 옆으로 되풀이해 깔리므로 양 끝이 이어져 있다. 엘리멘탈 듀얼 · 소환사도 쓴다 | `copy-art.py` + `seamless.py` |
| `art/fields/dg_{0,1,2}.webp` | 던전 배경 한 장씩 (골드 · 먹이 · 장비, 1152×768). 코드의 배경 번호 7~9 | Scenario |
| `art/title.webp` | 첫 화면 그림 (768×1152) | Scenario |
| `art/ui/*.png` (19장) | 보석 아이콘 `gem.png` 만 화면에 쓴다. 나머지 아홉 조각 틀 · 버튼은 크림 스킨으로 바꾼 뒤 쓰지 않음 | `copy-art.py` |
| `art/icons/`, `art/items/`, `art/skills/`, `art/fx/`, `art/pets/` | 아이콘 26 · 아이템 12 · 기술 13 · 효과 33 · 펫 6종 × 3단계 | `copy-art.py` |
| `fonts/Pretendard-{Regular,Bold}.woff2`, `OFL.txt` | 한글 2,350자 + 영문 · 숫자 · 기호만 남긴 글꼴과 라이선스 | `copy-art.py` |
| `src/skin/fonts/Jua-{core,rest}.woff2`, `Sym.woff2`, `OFL-Jua.txt` | 화면 글꼴 주아 (이 게임과 엘리멘탈 듀얼이 같이 쓴다)와 라이선스 | `games/hsummon/scripts/make-font.py --skin` |
| `sfx/*.mp3` (17개) | 효과음 | `copy-art.py --ffmpeg` |
| `shared/audio/bgm/idle/{main,boss}.mp3` | 배경음 (원작 필드 곡 · 보스 곡) | `copy-art.py --ffmpeg` |
| `shared/images/card-idle.png` | 로비 카드 | `copy-art.py --card` |
| `art/prd-screens.webp` (게임 폴더 바로 아래 `art/`) | PRD의 화면 시안. 게임에는 쓰지 않음 | 원작 그림으로 만든 시안 |

## 다시 만들기

```
python games/idle/scripts/copy-art.py <elemental-knights 폴더> [--ffmpeg <ffmpeg 실행 파일>] [--card]
python games/idle/scripts/copy-art.py <elemental-knights 폴더> --fields
```

- 필요한 것: Pillow, fonttools + brotli. `--ffmpeg`을 주면 효과음과 배경음도 mp3로 만듭니다.
- `--card`는 로비 카드도 다시 그립니다. 그 뒤에 `python3 scripts/make-webp.py`를 돌립니다.
- `--fields`는 지역 배경만 다시 만듭니다 (10초쯤). 원작 그림은 양 끝이 맞지 않아 그대로 깔면 세로 줄이 보이므로, 오른쪽 끝을 왼쪽 끝에 겹쳐 잇습니다 (`seamless.py`). 겹치는 폭은 그림마다 `copy-art.py`의 `LAP`에 있습니다. 배경을 바꾸면 두 장을 나란히 놓고 이은 자리를 눈으로 보며 값을 고릅니다.
- 스크립트는 자기가 만드는 파일만 덮어씁니다. `dg_*.webp`와 `title.webp`는 건드리지 않습니다.

## Scenario로 만든 그림

던전 배경 석 장과 첫 화면 그림은 Scenario로 새로 만들었습니다. 원본은 주인 PC의 `C:\Claude\idle-art\dungeon`과 `C:\Claude\idle-art\title`에 있습니다. 프롬프트와 asset id는 저장소에 남아 있지 않습니다.

## 그림이 없을 때

- 기사: 3차 리그(`<원소>_3`)가 `rigs.gen.json`에 없으면 기본 리그에 장식을 얹은 모습을 씁니다 (`hasRig`, `scene.ts`).
- 효과: `fx:<이름>` 텍스처가 없으면 그 효과만 건너뜁니다 (`scene.ts`의 `burst` 등).
- 효과음: 파일이 없거나 재생이 막히면 조용히 넘어갑니다 (`main.ts`의 `makeSfx`).
- 대장(10스테이지마다의 보스)은 그 지역 몬스터 그림을 키워서 씁니다. 지역 보스만 자기 그림이 있습니다.
