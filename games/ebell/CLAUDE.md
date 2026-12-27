# 엘리멘탈 나이츠: 멈춘 종 (`games/ebell`)

1인용 3D 액션 RPG (Three.js, 가로 화면). 여섯 기사가 세 시대(과거 · 현재 · 미래)를 오가며 멈춘 종을 다시 울린다. 8장 56구역 + 숨은 보스방, 보스 9, 엔딩 4, 서브 이야기 12.
사양은 `PRD.md`, 이야기는 `SCENARIO.md`, 그림은 `ASSETS.md`. 화면 모습은 엘리멘탈 묶음의 남색 · 금테 (`src/style.css`).

## 구조

- `src/data/` — 내용 전부 (코드가 아니라 자료). `types.ts` 가 모양, `ch1.ts` … `ch8.ts` 가 장마다 구역 · 장면 · 쪽지, `side.ts` 서브 이야기 12개와 숨은 보스방, `endings.ts` 엔딩 넷, `knights.ts` 기사 여섯, `foes.ts` 적 28종 · 보스 9, `items.ts` 장신구, `index.ts` 가 모아서 내보낸다.
- `src/sim/` — 싸움 규칙 (화면 없이 돈다). `rules.ts` 숫자, `world.ts` 가 한 구역의 싸움 (`World.step(dt, input)` 이 이벤트 `ev` 를 남긴다).
- `src/game/state.ts` — 이야기 규칙: 저장 값(`Save`, `fixSave` 가 읽을 때 검증), 장면 재생(`Play`), 조건 · 보상(`ok` · `apply`), 서브 이야기, 구역 이동, 편성 · 강화, 엔딩 갈래.
- `src/gfx/` — `stage.ts` 구역 모습 (시대 셋 × 주제 12, 뒷벽 너머의 건물 줄과 먼 풍경, 바닥과 뒷벽의 그림), `view.ts` 화면 (직교 카메라, 기사 · 적 · 예고 범위 · 피해 숫자), `boss.ts` 이 게임만의 보스와 잿빛 기사, `own.ts` 이 게임만의 적 · 마을 사람(뼈대로 서서 움직이고, 말할 때 몸짓을 하고, 곁이 비어 있으면 좌우로 거닌다. 멈춘 시간 속의 사람은 굳어 있다) · 건물 모델, `moves.ts` 기사의 새 동작 여덟 (던전 기사 동작 위에 덮어쓴다). 공격 · 피격 · 처치 연출은 `show.ts` (싸움의 이벤트 → 기사 · 스킬마다 다른 연출) 와 `juice.ts` (코드로 만든 빛나는 모양을 풀로 돌려쓴다). 화면만 바꾸고 싸움의 시간에는 손대지 않는다.
- `src/art/` — 이 게임만의 그림과 모델. 무엇이 어디에 쓰이는지와 만드는 법은 `ASSETS.md`.
- `src/ui/` — `app.ts` 본체 (시작 화면 · 구역 · 대화 · 메뉴 · 엔딩을 잇는다. 구역에 들어서면 그림 · 모델을 받는 동안 `#load` 로 가리고 싸움을 세워 둔다, 길어도 6초. '다시 도전' 은 들어설 때(시작 장면을 본 뒤)의 상태 `entered` 로 되돌린다 — 메뉴에서 바꾼 편성 · 강화와 거기서 쓴 골드 · 재료만 `entered` 에도 옮긴다. 쓰러진 창의 '편성 · 장비' 는 메뉴를 닫으면 다시 도전한다), `input.ts` 키보드 · 터치 · 게임패드, `art.ts` 아이콘 · 초상.
- `src/net/` — `api.ts` (서버 판과 `?local=1` 의 localStorage 판), `world.ts` (공용 모듈: 로그인 · 소리 · 랭킹 · 가로 화면).
- 모델 · 효과 · 효과음은 엘리멘탈 나이츠: 원소의 심연에서 빌드 때 가져온다 (`../../edungeon/src/gfx/*`, `../../edungeon/src/sfx`). 던전 패키지를 따로 설치하지 않으므로 `three` 는 `vite.config.ts` 의 alias 와 `tsconfig.json` 의 `paths` 로 이 패키지의 것을 쓴다.


## 화면에서 지킬 것

- 공용 창(`shared/` 의 소리 설정 · 가로 안내 · 로그인)은 `body` 바로 아래에 붙는 밝은 판이다. 이 게임의 색 이름 `--ink` · `--line` · `--dim` 이 새면 글씨가 판 색에 묻히므로 `style.css` 맨 위에서 되돌린다 (`body > :not(#app):not(#boot)`). 새 색 이름을 `:root` 에 더할 때 `shared/` 가 같은 이름을 쓰는지 본다.
- 대화에서 카이는 왼쪽, 나머지는 오른쪽에 선다. 인물 그림은 왼쪽을 보게 그리고, 왼쪽에 서는 그림은 CSS 가 뒤집는다 (`#dlg.left .face.pic img`).
- 대화 그림은 장면을 틀 때 미리 받고(`warmFaces`), 그림이 바뀌면 `img` 를 갈아 끼운다. 같은 `img` 의 `src` 만 바꾸면 받는 동안 앞사람이 보인다.
- 사람의 모델과 대화 그림은 이름으로 고른다 (`art.ts` 의 `FOLK` · `NAMED`). `look` 이 `knight:<원소>:<남녀>` 면 이름과 상관없이 기사 몸이 서므로, 그림과 남녀 · 나이가 맞는 사람에게만 쓴다.
- 구역을 옮겨도 앞에 서 있던 기사가 앞에 선다 (`enterZone`).

## 규칙 요약

- 구역은 가로 띠 (0 … w, 세로 ±4.5). `field` · `dungeon` 은 정해진 자리를 넘으면 무리가 나오고 길이 막힌다. 다 잡으면 오른쪽 끝으로 나간다. `town` 은 사람 · 탐색 · 저장. `boss` 는 보스 하나.
- 파티는 둘 (마지막 싸움은 여섯). 레벨은 파티가 함께 쓰고, 구역을 처음 깨면 그 구역의 레벨까지 바로 오른다 (노가다 없음).
- 이미 깬 구역은 적 없이 지나간다. 3장 뒤에는 메뉴의 지도로 가 본 마을 · 쉼터에 간다.
- 보스 '기록 도전' 은 모두 같은 조건 (그 구역의 레벨, 첫 무기, 강화 · 장신구 · 숨은 기술 없음, 보통 난이도) 으로 싸우고 랭킹에 오른다.
- 틈에 나오는 말(`barks`)에서 말하는 사람이 기사이면, 그 기사가 편성에 있을 때만 나온다.

## 서버 (Edge Function 없음, SQL 범위 검사)

실시간 전투라 서버가 판을 다시 돌려 보지 않는다 (에이스 3D 와 같은 방식). 마이그레이션 `20261227093000_ebell.sql`:

- 표 `ebell_saves` (저장 칸 0–3, 그 사람만) · `ebell_runs` (열린 판은 한 사람에 하나) · `ebell_cleared` (계정이 처음 깬 구역) · `ebell_best` (보스 기록), 뷰 `ebell_ranking`.
- RPC `ebell_state` · `ebell_save` · `ebell_drop` · `ebell_start` · `ebell_finish` (`ebell_finish` 의 최신 정의는 `20261227100000_ebell_challenge_clear.sql`).
- 서버가 보는 것: 있는 싸움 구역인가, 서버가 잰 시간, 기록 도전은 보스 구역만, 이긴 판의 가장 짧은 시간 (보스 20초 · 그 밖 8초). 기록 도전을 깬 보스에서만 여는 것은 기기다: 깬 것이 서버에 안 적힌 저장(그때 연결이 끊겼던 판)의 도전은 거절하지 않고 깬 것으로 같이 적는다.
- 기기는 앞 구역의 `ebell_finish` 가 끝난 뒤에 다음 구역의 `ebell_start` 를 보낸다 (시작이 먼저 닿으면 끝내지 않은 판으로 지워진다).
- `_ebell_zones()` 는 `src/data` 의 구역 목록과 같아야 한다 → `tests/sql.test.ts` 가 본다. 구역을 더하거나 종류를 바꾸면 새 마이그레이션으로 `_ebell_zones` 를 다시 정의한다.
- 해피코인: 구역을 처음 깼을 때와 보스를 이겼을 때 1개 (`_grant_sia_coin(…, 'ebell', 'run:<id>')`, 서버 시간 60초 미만이면 없음). 저장 값은 돈과 순위에 쓰이지 않는다.
- 여러 게임이 다시 정의하는 함수 `_coin_min_sec` · `_coin_unverified_games` · `_reward_lock` · `_ach_firsts` 의 최신 정의가 이 파일에 있다.

## 명령

```bash
npm run dev      # http://localhost:5324/games/ebell/?local=1  (로그인 · 서버 없이)
npm test         # 자료 검사 · 싸움 규칙 · 이야기 처음부터 끝까지 걷기 · SQL 과 자료 일치
npm run build
node --experimental-strip-types ../../scripts/pg-ebell.ts <pglite 폴더>   # 마이그레이션을 실제 Postgres 에서
```

개발 서버에서는 `window.__ebell` 로 상태를 본다 (`__ebell.go('3-8')` 구역 이동, `__ebell.give((s) => …)` 저장 값 바꾸기, `__ebell.w` 싸움 상태). 배포판에는 없다.

## BGM

`shared/audio/bgm/ebell/main.mp3` · `boss.mp3`. 곡이 없는 동안에는 엘리멘탈 나이츠: 원소의 심연의 곡이 난다 (`vite.config.ts` 의 `__OWN_BGM__`).
