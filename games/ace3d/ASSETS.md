# 해피에이스 3D 그림

하늘 · 섬 · 바다 · 구름 · 폭격기 · 함선 · 효과는 `src/game.js` 가 코드로 만든다. 플레이어 기체(적란운 · 푸르게 칠한 청풍 · 2번기) · 적 전투기 · 흑풍은 모델 파일이다.

- 로비 카드 `shared/images/card-ace3d.png` (+ `.webp`): 게임 화면(`?local=1&test=1`)을 640×400 으로 찍은 것.

## 기체 모델 (`public/models/*.glb`)

| 파일 | 쓰는 곳 | 만든 곳 |
|---|---|---|
| `player.glb` | 플레이어 기체 | Meshy AI (무료 플랜, Meshy 6 Lite, 이미지 → 3D, 텍스처 포함). 2026-12-23 주인이 생성. 원본 `Meshy_AI_Fictional_Jet_Fighter_20261223_image-to-3d-texture.glb` (6.4 MB, 삼각형 5만) |
| `enemy.glb` | 적 전투기 MK-7 (`fighter`) | 같은 방법 (Meshy 6 Lite). 원본 `Meshy_AI_Enemy_Jet_Fighter_Meshy_6_Lite_20261223_image-to-3d-texture.glb` (5.5 MB, 삼각형 4.5만) → 337 KB, 삼각형 1.35만 (`--simplify-ratio 0.3 --simplify-error 0.001`) |
| `ace.glb` | 에이스 흑풍 (`ace`) · 마지막 임무를 끝내면 고를 수 있는 기체 | 같은 방법 (Meshy 6 Lite). 원본 `Meshy_AI_Forward_Swept_Jet_Meshy_6_Lite_20261223_image-to-3d-texture.glb` (5.5 MB, 삼각형 4.8만) → 385 KB, 삼각형 1.7만 (`--simplify-ratio 0.35 --simplify-error 0.001`) |

- **라이선스**: Meshy 무료 플랜 결과물은 CC BY 4.0 — 출처를 밝혀야 한다. 브리핑 창 아래의 '기체 모델: Meshy AI로 생성 (CC BY 4.0)' 줄을 지우지 않는다. 유료 플랜에서 다시 만든 모델로 모두 바꾸면 지워도 된다.
- **줄이기** (원본 → 490 KB, 삼각형 2만, 텍스처 1024 WebP): 원본은 저장소에 넣지 않는다 (`.gitignore` 의 `Meshy_AI_*.glb`).

```bash
npx @gltf-transform/cli optimize <원본.glb> public/models/<이름>.glb --compress quantize --simplify true --simplify-ratio 0.4 --simplify-error 0.0008 --texture-size 1024 --texture-compress webp
```

- **끼우기**: `game.js` 의 `MODELS` 에 한 줄 (`len` 길이, `turn` 기수를 −Z 로 돌리는 각, `glow` 엔진 불빛 자리) + `useModel(그룹, id)` (적은 `MODELS` 의 id 가 `TYPES` 의 종류 이름과 같으면 `spawn` 이 알아서 끼운다). 파일은 한 번만 받아 기체마다 clone 한다. 받는 동안 · 못 받으면 코드로 만든 기체가 보인다.
- 실제 기종 이름 · 마크 · 국적 표시를 넣지 않는다 (프롬프트에 `fictional, original design, no insignia`).
