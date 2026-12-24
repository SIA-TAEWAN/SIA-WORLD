# 해피에이스 3D 그림 · 소리

## 어디에 무엇이 있나

| 것 | 있는 곳 | 만든 방법 |
|---|---|---|
| 하늘 · 섬 · 바다 · 구름 · 폭격기 · 함선 · 연기와 불꽃 · HUD | `src/game.js` | 코드로 만든다 (그림 파일 없음) |
| 플레이어 기체 · 적 전투기 · 흑풍 | `public/models/*.glb` | Meshy AI (아래 표) |
| 효과음 · 엔진 소리 · 기본 전투 음악 | `src/game.js` 의 `snd` | 코드로 만든다 (Web Audio) |
| 배경음 | `shared/audio/bgm/ace3d/main.mp3` · `boss.mp3` | 곡 설명은 `shared/audio/bgm/README.md` |
| 로비 카드 | `shared/images/card-ace3d.png` (+ `.webp`) | 게임 화면(`?local=1&test=1`)을 640×400 으로 찍은 것 |

## 기체 모델 (`public/models/*.glb`)

모두 Meshy AI 무료 플랜 (Meshy 6 Lite, 이미지 → 3D, 텍스처 포함), 2026-12-23 주인이 생성.

| 파일 | 쓰는 곳 | 크기 | 줄일 때 쓴 값 |
|---|---|---|---|
| `player.glb` | 적란운 · 청풍(같은 모델에 푸른 색) · 2번기 | 490 KB, 삼각형 2만 | `--simplify-ratio 0.4 --simplify-error 0.0008` |
| `enemy.glb` | 적 전투기 MK-7 (`fighter`) | 337 KB, 삼각형 1.35만 | `--simplify-ratio 0.3 --simplify-error 0.001` |
| `ace.glb` | 에이스 흑풍 (`ace`) · 마지막 임무를 끝내면 고를 수 있는 기체 | 385 KB, 삼각형 1.7만 | `--simplify-ratio 0.35 --simplify-error 0.001` |

원본 이름: `Meshy_AI_Fictional_Jet_Fighter_…` (6.4 MB) · `Meshy_AI_Enemy_Jet_Fighter_Meshy_6_Lite_…` (5.5 MB) · `Meshy_AI_Forward_Swept_Jet_Meshy_6_Lite_…` (5.5 MB).
원본은 저장소에 넣지 않는다 (`.gitignore` 의 `Meshy_AI_*.glb`).

### 라이선스

Meshy 무료 플랜 결과물은 CC BY 4.0 — 출처를 밝혀야 한다.
브리핑 창 아래의 '기체 모델: Meshy AI로 생성 (CC BY 4.0)' 줄(`index.html` 의 `#credit`)을 지우지 않는다.
유료 플랜에서 다시 만든 모델로 모두 바꾸면 지워도 된다.

### 다시 만들기 · 새 모델 넣기

1. Meshy 에서 만든다. 프롬프트에 `fictional, original design, no insignia` 를 넣는다 — 실제 기종 이름 · 마크 · 국적 표시는 쓰지 않는다.
2. 줄인다 (텍스처 1024 WebP):

```bash
npx @gltf-transform/cli optimize <원본.glb> public/models/<이름>.glb --compress quantize --simplify true --simplify-ratio 0.4 --simplify-error 0.0008 --texture-size 1024 --texture-compress webp
```

3. `game.js` 의 `MODELS` 에 한 줄을 넣는다: `file`, `len` (길이), `turn` (기수를 −Z 로 돌리는 각), `glow` (엔진 불빛 자리), 필요하면 `tint` (덧칠 색).
4. `useModel(그룹, id)` 로 끼운다. 적은 `MODELS` 의 id 가 `TYPES` 의 종류 이름과 같으면 `spawn` 이 알아서 끼운다.

## 못 받았을 때

- 모델: 파일은 한 번만 받아 기체마다 clone 한다. 받는 동안 · 못 받으면 코드로 만든 기체(`jet()`)가 그대로 보인다.
- 배경음: `main.mp3` 가 없으면 전투 중에만 코드로 만든 음악이 나온다.
