# 해피소환사 그림 · 소리

새로 만든 그림은 없다 (로비 카드만 저장소의 그림을 모아 다시 그렸다). 모두 빌드 때 다른 패키지에서 가져온다 — 복사하지 않는다 (`src/battle/looks.ts`).

| 무엇 | 어디서 |
| --- | --- |
| 기사 10 · 보스 10 (단계별 그림, 4단계 각성, 뼈대) | `games/hduel/public/art/units`, `games/hduel/src/board/looks.ts`, `games/idle/public/art/rigs` |
| 몬스터 18 (기본 · 치는 모습 · 맞는 모습) | `games/idle/public/art/mobs` |
| 전투 배경 | 지역 1 … 6: `games/idle/public/art/fields/<n>_{far,ground}.webp` · 천공의 성 · 탑: `games/hduel/public/art/fields/tower.webp` · 일일 던전: `games/idle/public/art/fields/dg_{0,1,2}.webp` |
| 이펙트 · 아이콘 · 장비 · 틀 · 글꼴 | `games/idle/public/art/{fx,icons,items,ui}`, `games/idle/public/fonts`, 새 원소 아이콘은 `games/hduel/public/art/icons` |
| 효과음 | `games/idle/public/sfx` |
| 배경음 | `shared/audio/bgm/hsummon/{main,boss}.mp3` (해피듀얼 곡을 복사해 둔 것 — 새 곡으로 바꿔도 된다) |
| 로비 카드 | `shared/images/card-hsummon.png` (`scripts/make-card.py`) |

## 아직 없는 그림 (대신 쓰는 것)

그림을 만들려면 Scenario / SpriteCook 크레딧이 든다 — 주인이 정하면 만든다. 넣는 곳: `games/hsummon/public/art/units/<id>_<단계>.webp` (256px 안팎, 오른쪽을 보는 전신, 투명 배경). 파일이 있으면 `looks.ts` 가 그 단계에 그것을 쓴다.

- **몬스터 2 · 3단계 36장** (`m_slime_2`, `m_slime_3` …): 지금은 1단계 그림을 조금 크게 그린다.
- **천공의 성 몬스터 3종 9장**: `m_armor` (수호 갑옷) = 얼음 골렘에 보라색, `m_doll` (마법 인형) = 임프에 노란색, `m_crow` (그림자 까마귀) = 박쥐에 남보라색을 입혀 쓴다 (`STAND_IN`).
- 스토리 대화의 배경 그림 · 뽑기 연출 전용 그림은 없다 (창 · 카드 연출로 대신한다).
