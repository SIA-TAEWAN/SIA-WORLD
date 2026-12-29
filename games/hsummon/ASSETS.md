# 엘리멘탈 소환사 그림 · 소리

기사 · 보스 · 몬스터 1단계 · 배경 · 이펙트 · 읽는 글의 글꼴 (Pretendard) · 소리는 빌드 때 다른 패키지에서 가져온다 — 복사하지 않는다 (`src/battle/looks.ts`). 이 게임에만 있는 그림 (몬스터 2 · 3단계, 천공의 성 몬스터 3종, 지역 8 … 10 의 몬스터 9종 · 보스 3종, 아이콘, 키 그림, 배너, 탑 · 지역 8 … 10 의 전투 배경) 은 `public/art` 에 있다. 이 게임에만 있는 효과음은 `public/sfx` 에, 화면 글꼴 (주아) 은 `src/fonts` 에 있다 (아래 ‘글꼴’).

| 무엇 | 어디서 |
| --- | --- |
| 기사 10 · 보스 10 (단계별 그림, 4단계 각성, 뼈대) | `games/hduel/public/art/units`, `games/hduel/src/board/looks.ts`, `games/idle/public/art/rigs` |
| 몬스터 18 의 1단계 (기본 · 치는 모습 · 맞는 모습) | `games/idle/public/art/mobs` |
| 몬스터 18 의 2 · 3단계 36장, 천공의 성 3종 1 · 2 · 3단계 9장, 지역 8 … 10 의 몬스터 9종 1 · 2 · 3단계 27장 · 보스 3종 1 … 4단계 12장, 보스 넷 (`b_fallen` · `b_sky` · `b_treant` · `b_guardian`) 의 1 · 2단계 8장 (모두 92장) | `public/art/units/<id>_<단계>.webp` (높이 256px, 오른쪽을 보는 전신, 투명 배경) |
| 아이콘 36 · 키 그림 · 장비 뽑기 배너 · 탑 배너 (`tbanner`) · 상점 / 더보기 머리 그림 · 전투 배경 4장 (`towerbg` · `bg_8` … `bg_10`) · 소환 문 4장 (`gate_*`) · 문양 3장 (`em_*`) · 튜토리얼 손 (`hand`) · 안내 인물 표정 12장 (`guide_*`) — 모두 65장 | `public/art/ui/<이름>.webp` (128px · 키 그림은 720×1080 · 배너 `gbanner` 720×480 · 머리 그림 `hd_shop` · `hd_more` 960×320 · 소환 문 448px · 문양 256px · 표정 144px · 손은 높이 160px) — `looks.ts` 의 `UI`, `core.ts` 의 `icon()` 이 먼저 찾는다. 키 그림만은 `KEY_PIC` (public 주소 그대로 — 불러오는 화면이 먼저 받는다) |
| 전투 배경 | 지역 1 … 6: `games/idle/public/art/fields/<n>_{far,ground}.webp` · 천공의 성 · 탑: `public/art/ui/towerbg.webp` (없으면 `games/hduel/public/art/fields/tower.webp`) · 지역 8 … 10: `public/art/ui/bg_<n>.webp` · 일일 던전: `games/idle/public/art/fields/dg_{0,1,2}.webp` |
| 이펙트 · 그 밖의 아이콘 · 장비 · 읽는 글의 글꼴 Pretendard (틀은 그림이 아니라 `src/style.css` 의 CSS — 크림 테마) | `games/idle/public/art/{fx,icons,items}`, `games/idle/public/fonts`, 새 원소 아이콘 · 탑 문양은 `games/hduel/public/art/icons` |
| 효과음 | 이 게임의 소리 52개는 `public/sfx/*.mp3` (43개는 합성 · 9개는 Scenario 로 만든 것 — 아래 ‘효과음’ · ‘소환 문 · 문양 · 표정 · 손 · 보스 3단계 · 만든 효과음’ · 마지막 묶음), 캐릭터마다의 스킬 소리 `sk_*` 는 33개가 여기, 20개가 `games/hduel/public/sfx`, 나머지 (동전 · 때리기 · 불 물 바람 땅 스킬 …) 는 `games/idle/public/sfx`. 같은 이름이면 이 게임의 것을 쓴다 (`src/sfx.ts`) |
| 배경음 | `shared/audio/bgm/hsummon/{main,boss}.mp3` — 이 게임 전용 곡 (Scenario 음악 생성 Lyria 4 로 만들어 끝 3초를 처음에 겹쳐 반복되게 다듬었다. `main` 70초 · `boss` 64초, -18.5 LUFS). 원본 WAV 는 저장소 밖 `hsummon-art/bgm/` |
| 로비 카드 | `shared/images/card-hsummon.png` (`scripts/make-card.py` — 낮 배경 키 그림의 가운데 띠 + 이름) |

**대표 그림 (`<id>_face.webp`)**: 빌려 쓰는 그림 가운데 한쪽에 빈 여백이 있는 것은 카드 · 상세 · 전투에서 캐릭터가 치우치고 작아 보인다 (칸 가운데에 그림 파일의 가운데가 온다). 그래서 여백만 잘라 낸 그림을 따로 둔다 — 새로 그린 것이 아니고 원본은 그대로다. 몬스터 1단계 14장은 `public/art/units/m_<몬스터>_face.webp` (카드와 전투 모두 이것을 쓴다 · 치는/맞는 모습은 키우기 것 그대로), 원작 기사 넷 (`k_fire` · `k_water` · `k_wind` · `k_earth`) 과 보스 넷은 `games/hduel/public/art/units/<id>_face.webp` (듀얼의 카드도 같이 쓴다). 다시 만들기 · 검사: `py -3 scripts/make-trim.py [--check]`. 전투에서 보스(전설 캐릭터)의 키는 단계마다 기사의 1 · 1.08 · 1.16 · 1.24배, 너비는 키 기준의 1.3배까지 (`looks.ts` · `scene.ts`).

`looks.ts` 는 `public/art/units/<id>_<단계>.webp` 가 있으면 그 단계에 그것을 쓴다 (전투 `lookOf` · 카드 `faceOf` 모두). 그 단계의 파일이 없는 보스는 듀얼의 그림 — 카드는 대표 그림 (★3 모습), 4단계는 각성 그림. 제 그림을 쓰는 단계에는 치는 · 맞는 모습이 따로 없다 — 대신 `scene.ts` 가 몸짓으로 보여 준다 (칠 때: 움츠렸다 늘어나며 달려들기, 맞을 때: 밀려나며 젖혀지고 하얗게 번쩍 → 붉게).

## 글꼴

화면 글자는 **주아** (Jua — 배달의민족 주아체, Copyright 2018 The Jua Project Authors, **SIL Open Font License 1.1**, 예약된 글꼴 이름 없음. 라이선스 글은 `src/fonts/OFL-Jua.txt`). 원본은 구글 글꼴 저장소의 `ofl/jua/Jua-Regular.ttf` (2.1 MB, 한글 2,367자 · 굵기 하나) 이고, 저장소에는 원본 대신 `scripts/make-font.py` 가 만든 세 파일만 둔다. 구글 글꼴 서버에는 묻지 않는다.

| 파일 (`src/fonts`) | 크기 | 무엇 |
| --- | --- | --- |
| `Jua-core.woff2` | 88 kB | 게임 글 (이 게임의 코드 · 서버 규칙의 이름과 스킬 · 랭킹 / 소리 창) 에 나오는 한글 623자 + 영문 · 숫자 · 자모 · 기호 152자. 첫 화면이 받는 것 (빌드가 `preload` 로 알리고 `main.ts` 가 기다린다) |
| `Jua-rest.woff2` | 137 kB | 나머지 한글 1,744자. CSS 에서는 다른 이름 (`'Jua Rest'`, `unicode-range` = 한글 음절) 이라, 닉네임 · 우편 제목처럼 서버에서 온 글에 core 에 없는 글자가 있을 때에만 받는다 |
| `Sym.woff2` | 1.3 kB (CSS 에 박힌다) | 주아에 없는 기호 14개 (· × — ‘ ’ … ← ↑ → ↓ ▲ ▶ ▼ ◀). `games/idle/public/fonts/Pretendard-Bold.woff2` (OFL, 예약된 이름 Pretendard — 그래서 안쪽 이름은 `HS Symbols`) 에서 골라낸 것. 이것이 없으면 가운뎃점 하나 때문에 Pretendard 두 파일 (357 kB) 을 받는다 |

스크립트가 원본에서 바꾸는 것 (OFL 이 허락하는 고침, 글자 모양은 그대로):

- **고정폭 숫자**: 주아의 숫자는 너비가 제각각 (1 = 411, 4 = 628) 이고 `tnum` 기능이 없다 → 같은 너비 (628) 의 숫자 글리프를 더하고 `tnum` 으로 이었다. CSS 의 `font-variant-numeric: tabular-nums` 가 듣는다 — 제자리에서 바뀌는 숫자 (재화 줄 · 막대 위 숫자 · 턴 수 · 랭킹 순위) 에만 쓴다. 그 밖의 숫자는 주아의 제 너비.
- **세로 자리**: 글자가 글자 상자 가운데보다 0.065em 위에 그려져 있어 버튼 안에서 떠 보인다 → 상자 (ascent / descent) 를 65 올렸다. 캔버스 (Phaser) 글자에도 똑같이 듣는다.
- **쉼표**: 주아의 쉼표는 글줄 위의 작은 점이라 14px 숫자에서 `30,000` 이 `30.000` 으로 읽힌다 → 105 내렸다.

다시 만들기 (글을 많이 고쳤을 때 — 안 해도 화면은 깨지지 않는다, 새 글자가 `Jua-rest` 에서 올 뿐): 원본 ttf 를 받아 `pip install fonttools brotli` 뒤 `py -3 scripts/make-font.py <Jua-Regular.ttf>` (`--check` 는 글자만 살핀다: core 에 담기는 수, 주아에 없는 한글 — 지금은 없음).

읽는 글 (12.5px 아래의 설명 문장 · 뽑기 확률의 규칙 글 · 랭킹 창의 안내) 만 Pretendard (`games/idle/public/fonts`, `var(--f-text)`). 별 ★ 도 Pretendard 의 것 (주아의 별은 작다).

## 효과음

`public/sfx/*.mp3` 가운데 43개는 `scripts/make-sfx.py` 로 **합성**한 것이다 (받아 온 소리 없음, 크레딧 없음). 나머지 9개 (`gate_common` · `gate_hero` · `gate_legend` · `tut_step` · `tut_done` · `gacha_common` · `gacha_rare` · `gacha_hero` · `gacha_legend`) 와 스킬 소리 `sk_*` 의 재료 일부는 Scenario 로 만들어 `scripts/import-sfx.py` 로 다듬은 것이다 — 아래 ‘소환 문 · 문양 · 표정 · 손 · 보스 3단계 · 만든 효과음’. 이 절의 나머지는 합성한 47개의 이야기다. `py -3 scripts/make-sfx.py` 가 다시 만들고 검사표를 찍는다 (`--check` 는 검사만, 이름을 주면 그것만, `--file <mp3>…` 는 빌려 쓰는 파일을 같은 자로 잰다). Python + numpy, PATH 의 ffmpeg 가 필요하다.

- 성격: 밝고 부드러운 종 · 실로폰 소리 (사인 · 삼각파를 겹치고 빠른 어택 + 지수 감쇠), 짧은 음높이 쓸기, 걸러 낸 잡음, 옅은 잔향. 음은 모두 다장조 5음 (도 레 미 솔 라) 이라 겹쳐도 어울린다. 낮은 쿵 소리에도 배음을 얹었다 (휴대폰 스피커는 120 Hz 아래를 못 낸다).
- 누르기 · 화면 소리 열 개는 한 식구다 (`make-sfx.py` 의 `pok`): 나무 실로폰을 톡 친 듯한 둥근 사인 하나가 아주 잠깐 음을 미끄러뜨리며 시작하고 (물방울 느낌), 조용한 옥타브 위 배음과 금방 사라지는 어긋난 배음 (나무 느낌) 이 얹힌다. 어택 4–5ms (딱 소리 없음), 몸통 30–100ms, 5 kHz 위는 걸러 낸다 (-65 dB 아래).
- 모노 44.1 kHz · 64 kbps, 한 파일 1–15 KB (모두 256 KB). 최고 크기: 누르기 -12 dBFS · 화면 소리 -11 · 카드 / 받기 -7.5 · 보상 -6 · 전투 -5 · 팡파르 -4.5 (어느 것도 -3 을 넘지 않는다). 스크립트가 다시 풀어서 길이 · 최고 크기 · 잘림 · 무게중심 · 앞뒤 틱 · 어택 · 몸통 길이 · 5 kHz 위 에너지 · 들리는 크기 (K 가중, 가장 큰 0.1초 — `loud`) 와 틀 때의 크기 (`play` = `loud` + `src/sfx.ts` 의 `VOL`) 를 재고, 누르기 · 화면 소리는 어택 2ms 이상 · 무게중심 350–2500 Hz · 5 kHz 위 -30 dB 아래 · 팡파르보다 6 dB 넘게 작은지 본다.
- 트는 곳은 `src/sfx.ts` 하나: 🔊 효과음을 끄면 조용하고, 첫 누름 전에는 소리를 내지 않는다. 같은 소리는 60ms (전투 ×2 · ×3 이면 120 · 180ms) 안에 다시 나지 않고, 100ms 안에 새로 시작하는 소리는 셋까지 (팡파르 · 등급 소리는 예외). 움직임 줄이기 · 연출 건너뛰기면 카드마다의 소리와 별 세 번이 한 번으로 줄어든다.
- **누르는 소리는 한 번 누름에 하나.** 누른 것이 뜻있는 소리 (받기 · 구매 · 뽑기 · 장착 · 탭 · 스위치 · 안 돼요) 를 냈으면 그것만 나고, 아니면 무엇을 눌렀는지에 따라 `src/sfx.ts` 의 `roleOf` 가 고른다: 금빛 버튼 · 상점 값 버튼 → `tap_main`, 카드 · 칸 · 스테이지 · 던전 · 더보기 칸 · 목록 줄 · 날짜 · 전투 행동 버튼 → `tap_card`, 던전 단계 · 소탕 횟수 · 배속 → `tap_num`, 돌아가기 · 나가기 · ← 로비 · 공용 창의 닫기 → `tap_back`, 지역 · 속성 · 정렬 알약 → `ui_tab`, 그 밖의 버튼 → `tap` (그 누름이 창을 열거나 닫으면 `ui_open` / `ui_close`). 역할이 뚜렷한 누름 뒤 0.25초 안의 창 소리는 내지 않는다 (금빛 '확인' 은 `tap_main` 만). 보상 알림의 소리 (`get_dia` · `get_ticket` · `coin`) 는 `buy` · `claim` · `quest` · `sell` 바로 뒤에는 겹쳐 나지 않는다. 새 버튼은 이 클래스들만 맞게 쓰면 소리가 붙는다.
- 누르기 다섯과 `ui_tab` · `ui_toggle` 은 날 때마다 재생 속도 (음높이) ±3.5% · 크기 ±8% 로 조금씩 다르다 (연달아 눌러도 지겹지 않게). 스위치는 켤 때 제 음, 끌 때 0.84배로 낮게 (`sfx('ui_toggle', 0.84)`), 배속은 ×2 · ×3 으로 갈수록 온음씩 높게 난다.
- 소리 크기 (`VOL`) 의 눈금: 배경음은 -18.5 LUFS × 공용 `BGM_VOLUME` 0.4 ≈ -26.5. 누르기 -29…-27, 창 · 스위치 -27…-25, 전투의 잦은 소리 -30…-26, 스킬 · 보상 -23…-20, 팡파르 -18…-16 (`play`). 원작 소리는 파일이 4–5 dB 커서 동전 · 불 물 바람 땅 스킬 · 레벨업 · 보스 등장을 그만큼 낮춰 튼다. **아이폰은 `audio.volume` 이 듣지 않아 `VOL` 이 먹지 않는다** — 그래서 파일의 최고 크기도 종류마다 다르게 굽는다.
- 배경음 (`sfx.ts` 의 `bgm`): 보스 전투에서만 `boss`, 전투가 끝나 결과 소리가 날 때 `main` 으로 돌아온다. 긴 팡파르 (`victory` · `defeat` · `record` · `gacha_legend` · `region_open` · `awaken`) 가 울리는 0.8–1.6초 동안은 배경음을 내렸다가 (0.6초에 걸쳐 꺼지고) 다시 올린다 — 공용 모듈에 '줄이기' 가 없어 `stopBgm` → `playBgm` 으로 한다. 효과음을 꺼 두면 내리지 않는다.
- 원작 소리를 그대로 쓰는 것: `coin` (골드 보상) · `levelup` (레벨업) · `job_up` (처음 기사 고르기) · `swing` `hit` `hit_heavy` `crit` `hurt` `monster_die` `boss_appear` (보스 등장) · `skill_fire` `skill_water` `skill_wind` `skill_earth`.
- 빗나감 · 회피 소리는 없다 — 전투 규칙에 빗나감이 없다.

| 파일 (`public/sfx/<이름>.mp3`) | 길이 · 크기 | 언제 |
| --- | --- | --- |
| `tap` | 0.14초 · 1.7 KB | 여느 버튼 (다른 소리를 내지 않은 누름). 솔 음의 둥근 '폭' — 몸통 49ms, 어택 2.6ms. 예전 이름 `button` 으로 불러도 이 소리 |
| `tap_main` | 0.34초 · 3.3 KB | 금빛 버튼 (전투 시작 · 확인 · 다음 · 모두 받기 …) · 상점 값 버튼: 낮은 '폭' + '딩' (도 → 솔 · 높은 도). 받기 · 구매 · 뽑기처럼 제 소리가 있으면 그 소리가 대신 난다 |
| `tap_back` | 0.18초 · 1.9 KB | 돌아가기 · 전투 나가기 · ← 로비 · 소리 / 랭킹 창 닫기: 낮게 내려앉는 '폭' (미) |
| `tap_card` | 0.10초 · 1.3 KB | 캐릭터 · 장비 카드, 팀 자리, 스테이지 · 던전 칸, 더보기 칸, 목록 줄, 날짜, 전투의 공격 · 스킬 · 필살기 버튼: 가벼운 '틱' (높은 미) |
| `tap_num` | 0.11초 · 1.5 KB | 던전 단계 · 소탕 ×1 ×5 ×10 · 전투 배속 (×2 · ×3 으로 갈수록 온음씩 높게): 아래에서 올라오는 '뽁' (라) |
| `ui_open` | 0.30초 · 2.9 KB | 창이 뜰 때 (`pop()` — 잠근 창은 빼고, 카드 · 금빛 버튼처럼 제 누르는 소리가 있는 것을 눌러 뜬 창은 빼고): 솔 → 높은 도 |
| `ui_close` | 0.28초 · 2.7 KB | 창이 닫힐 때 (`closePop()` — ✕ · 취소 · 바깥 누르기): 높은 도 → 솔 |
| `ui_tab` | 0.16초 · 1.9 KB | 아래 탭 다섯 · 화면 안의 작은 탭 (`onSeg`) · 지역 / 속성 / 정렬 알약: 나무 느낌의 '톡' (높은 도) |
| `ui_toggle` | 0.19초 · 2.1 KB | 설정 스위치 · 연출 건너뛰기 · 자동 · 잠금: '또-독' (미 → 라), 끌 때는 낮게 |
| `ui_deny` | 0.36초 · 3.3 KB | 안 될 때: 서버가 거절한 동작 (`call()` 의 알림 — 부족 · 잠김 · 횟수 끝), 해피코인 · 다이아가 모자란 구매, 누를 수 없는 버튼, 기록 오류. 낮은 '둡-둡' (솔 → 미) |
| `gacha_pull` | 0.76초 · 6.7 KB | 뽑기 버튼을 누른 순간 (×1 · ×10 · 무료 10번) |
| `gacha_flip` | 0.20초 · 2.1 KB | 결과 창의 카드 한 장마다 (90ms 간격, 한 장에 0.7 반음씩 올라간다) · 소환 연출에서 빛의 색이 한 단계 올라갈 때 (더 높은 음으로) |
| `gacha_common` | 0.74초 · 6.5 KB | 결과의 가장 높은 등급이 일반 |
| `gacha_rare` | 0.79초 · 6.9 KB | 가장 높은 등급이 희귀 (장비) |
| `gacha_hero` | 1.14초 · 9.6 KB | 가장 높은 등급이 영웅 (캐릭터) · 전설을 이미 크게 보여 준 뒤의 결과 창 |
| `gacha_legend` | 1.64초 · 13.6 KB | 전설 캐릭터를 크게 보여 줄 때 (`spotlight`) · 연출 없이 전설이 나온 결과 창 |
| `gacha_result` | 0.60초 · 5.2 KB | 뽑기 결과 창이 뜰 때 |
| `victory` | 1.26초 · 10.7 KB | 전투 승리 (결과 창) |
| `defeat` | 1.10초 · 9.4 KB | 전투 패배 |
| `star` | 0.40초 · 3.8 KB | 결과 창의 별 하나마다 (180ms 간격, 온음씩 올라간다) |
| `ult_cutin` | 0.66초 · 5.8 KB | 아군 필살기 컷인 |
| `ult_boss` | 0.83초 · 7.1 KB | 적 필살기 컷인 |
| `boss_charge` | 0.71초 · 6.3 KB | 보스가 힘을 모을 때 (행동 3) |
| `heal` | 0.65초 · 5.6 KB | 회복 |
| `buff` | 0.46초 · 4.2 KB | 좋은 효과 (도발 · 방어↑ · 피해↓ · 가속 · 공격↑) |
| `debuff` | 0.50초 · 4.6 KB | 나쁜 효과 (화상 · 독 · 기절 · 속박 · 둔화 · 공격↓) · 끌려옴 |
| `dot` | 0.18초 · 1.9 KB | 독 · 화상이 체력을 깎을 때 |
| `shield` | 0.50초 · 4.6 KB | 보호막 |
| `revive` | 0.89초 · 7.5 KB | 다시 일어남 |
| `skill_lightning` | 0.53초 · 4.8 KB | 번개 속성의 스킬 · 필살기 |
| `skill_nature` | 0.58초 · 5.2 KB | 자연 속성 |
| `skill_poison` | 0.56초 · 5.0 KB | 독 속성 |
| `skill_gravity` | 0.81초 · 7.1 KB | 중력 속성 |
| `skill_light` | 0.69초 · 6.1 KB | 빛 속성 |
| `skill_dark` | 0.83초 · 7.1 KB | 어둠 속성 |
| `get_dia` | 0.52초 · 4.8 KB | 보상 알림에 다이아가 있을 때 (`gotToast`) |
| `get_ticket` | 0.46초 · 4.2 KB | 보상 알림에 뽑기권 · 선택권이 있을 때 (다이아가 없으면) |
| `claim` | 0.38초 · 3.6 KB | 받기: 우편 · 출석 · 도감 · 패스 · 신규 7일 · 이벤트 보상 (오픈 출석 · 누적 뽑기) · 쿠폰이 맞았을 때 |
| `enhance` | 0.70초 · 6.1 KB | 장비 강화 · 한번에 강화 |
| `promote` | 0.97초 · 8.4 KB | 진급 · 한번에 진급 |
| `awaken` | 1.45초 · 12.1 KB | 4단계 각성 · 초월 |
| `equip` | 0.19초 · 2.1 KB | 장비 끼우기 · 벗기 (느리게) · 자동 장착 · 팀 바꾸기 |
| `sell` | 0.51초 · 4.6 KB | 캐릭터 내보내기 |
| `quest` | 0.65초 · 5.6 KB | 미션 · 업적 보상 받기 |
| `region_open` | 1.50초 · 12.5 KB | 새 지역이 열렸을 때 |
| `record` | 0.90초 · 7.7 KB | 탑 최고 층을 새로 썼을 때 (승리 0.7초 뒤) |
| `buy` | 0.61초 · 5.4 KB | 상점 구매 |

## 전투 이펙트

새 그림 파일은 없다. `src/battle/fx/core.ts` 가 전투를 처음 열 때 1024×512 캔버스 한 장 (`hsfx`) 에 흰 모양 15개 — 빛 알갱이 · 구슬 · 불꽃 줄기 · 돌 조각 · 잎 · 물방울 · 가는 고리 · 물결 고리 · 육각 방패 · 화살표 · 초승달 베기 · 네 갈래 별 · 연기 · 색종이 · 더하기 — 를 그려 두고, 원소 색 (`elements.ts` 의 `PAL`) 을 입혀 쓴다. 번개와 땅의 금은 선으로 그린다. 원작 이펙트 그림 (`games/idle/public/art/fx` 의 기둥 · 폭발 · 베기 · 고리, 기사 넷의 필살기 그림) 은 전처럼 그 위에 겹쳐 쓴다. 필살기 컷인은 카드에 쓰는 캐릭터 그림과 CSS (`src/ui/cutin.css`) 뿐이다. 소리는 그대로 (새 소리 없음). Canvas 로 그릴 때 (WebGL 을 못 쓰는 기기) 는 색 입히기가 듣지 않아 알갱이가 흰색으로 보인다.

## 아직 없는 그림 (대신 쓰는 것)

- 몬스터 2 · 3단계와 천공의 성 3종의 치는 · 맞는 모습 (기본 모습 하나를 `scene.ts` 가 늘이고 · 밀고 · 물들여 움직인다 — 90장을 더 그리지 않기로 했다).
- 스토리 대화의 배경은 그 지역의 전투 배경을 크림빛으로 씻어 쓴다 (`pop()` 의 `scene`). 뽑기 연출에는 소환 문 그림이 있다 (`gate_*` — 못 받으면 코드로 그린 마법진만 돈다).
- 지금 코드 · 다른 그림으로 대신하는 것: 튜토리얼 안내 인물의 목소리 (없음 — 소리 둘뿐), 처음 고르는 넷이 아닌 기사의 표정 그림 (카드 얼굴 그림), 지역마다의 지도 그림 (새 지역 문양 하나를 같이 쓴다).
- 역할 · 능력치 · 전투 버튼 (자동 · 배속 · 소리) 은 아이콘으로 보여 준다 (아래 표의 뒤쪽 16개). 기본 공격 · 스킬 버튼의 그림과 체력 · 공격 능력치는 `games/idle` 의 것 (`skills/basic` · `icons/skill` · `icons/stat_vit` · `icons/stat_str`), 근접 역할은 `items/weapon` 을 쓴다.

## 그림 만들기 (Scenario)

새 그림은 크레딧이 든다 — 주인이 정하면 만든다. 원본 1024px PNG 는 저장소에 없다 (한 장 1~2 MB). 아래 asset id 로 Scenario 에서 다시 받아 한 폴더에 `m_<몬스터>_<단계>.png` · `ic_<이름>.png` · `key.png` 로 두고 `py -3 scripts/make-art.py <폴더>` 를 돌린다 (Python + Pillow). 프롬프트 전문은 Scenario 의 각 asset 에 남아 있다.

### Scenario 설정

- 프로젝트 ‘시아월드’ (팀 `team_NW5UT9Qv7gqJR9W7GnqqRoX2`, 프로젝트 `proj_NTX83ZFtxDSV8TvSrCYhdSjT`), 모델 `model_openai-gpt-image-2-5-sunburst`, 1024×1024, quality `medium`, background `transparent` (키 그림만 1024×1536 · `opaque`).
- 값: 참고 그림이 있는 한 장 4 CU (같은 프롬프트로 두 장을 한 번에 뽑으면 7 CU), 참고 그림 없는 아이콘 한 장 3 CU, 키 그림 5 CU. 한 번에 7장까지 돌릴 수 있다.
- 2026-12-24 에 65장을 만들었고 242 CU 를 썼다 (몬스터 45장 180 · 아이콘 19장 57 · 키 그림 5). 같은 날 화면 손질 때 아이콘 16장 (48 CU) 을 더 만들고, 3단계 그림 2장 (불꽃 임프 · 미라, 8 CU) 을 옆모습으로 다시 뽑았다 (앞을 보고 있어서 — 전투에서 뒤집으면 어색했다). 모두 298 CU. 그 뒤 크림 테마 손질 때 키 그림을 낮 배경으로 다시 그리고 (10 CU), 장비 뽑기 배너 · 상점 머리 그림 · 더보기 머리 그림을 두 장씩 뽑아 하나씩 골랐다 (21 CU) — 모두 329 CU.

### 프롬프트 틀

몬스터의 끝은 모두 `full body fully visible, (strict) side view facing right, (standing) idle pose, transparent background, centered, single creature, no text, no ground shadow` (나는 것은 `flying` / `floating`).

- 2단계: `cute 2D game monster, chibi proportions, exact same art style and same colors as the reference image (smooth clean lineart, soft cel shading, bright saturated colors). The same creature as the reference image, evolved one step: noticeably bigger and sturdier, slightly more detailed, with [더한 것]`
- 3단계: `… The same creature as the reference image in its final evolved form: clearly grown up, large and imposing but still cute, [갑옷 · 왕관 등] and [제 원소의 기운] around it as an aura`
- 천공의 성 1단계 (참고 그림은 원작 몬스터 둘, 그림체만): `cute 2D game monster in the exact same art style as the reference monsters (smooth clean lineart, soft cel shading, bright saturated colors, chibi proportions), [모습], … do not draw the reference monsters`. 2 · 3단계의 참고 그림은 그 몬스터의 1단계.
- 아이콘 (참고 그림 없음): `game UI icon, glossy cartoon fantasy style, smooth clean lineart with a dark navy outline, soft cel shading, bright saturated colors: [물건], bold simple silhouette readable at very small size, single object, centered, filling the frame, transparent background, no text, no letters, no frame, no ground shadow`
- 키 그림: 별이 뜬 남보라 밤하늘의 금빛 소환진에서 불 기사 · 킹 슬라임 · 슬라임 · 서리 드래곤이 튀어나오는 세로 그림, 아래 3분의 1은 구름과 하늘의 성 (글자 없음). 지금 쓰는 것은 그것을 낮 하늘로 다시 그린 판.
- 배너 · 머리 그림 (참고 그림은 낮 배경 키 그림 — 그림체 · 빛깔만, `opaque`, 글자 · 사람 없음): 처음에 `… in the exact same art style, palette and lighting as the reference image (cute anime fantasy game art, smooth clean lineart, soft cel shading, bright saturated colors, warm golden daylight, blue sky with cream clouds)` 를 두고 장면을 적는다. 머리 그림은 1536×512 로 뽑고 `Everything important sits in the central horizontal band … the top and bottom edges … can be cropped away` 를 붙인다 (화면에서는 17:4 로 잘린다). 배너는 1536×1024 에 `The bottom quarter of the picture is calm and simple` (이름 띠가 덮는다).

원소의 기운: 물 = 물 고리, 바람 = 초록(눈) 바람, 자연 = 잎 · 꽃잎, 독 = 보라 포자 · 독, 땅 = 떠 있는 돌 · 모래, 어둠 = 보라 그림자, 번개 = 노란 번개, 빛 = 금빛 후광, 중력 = 보라 고리와 떠 있는 조각, 불 = 불길.

## Scenario asset id

### 몬스터 2 · 3단계

참고 그림은 원작(`elemental-knights/docs/art_prompts/monsters.md`)의 그 몬스터 그림이다.

| 몬스터 | 참고 그림 | 2단계 | 3단계 | 2단계에 더한 것 | 3단계에 더한 것 |
| --- | --- | --- | --- | --- | --- |
| 슬라임 `m_slime` | `asset_zqFQN6fbeeT55s7Fb6CJNQYZ` | `asset_yeP6w7d3Z9z486jgKTrjuusE` | `asset_WNUPqgwwtGM9tYp4fG4DHMto` | 젤리 새싹 둘 · 물방울 | 산호 왕관 · 물 고리 |
| 뿔토끼 `m_rabbit` | `asset_f9hsYHcVooyfUniSQf7BpXCG` | `asset_gpTd3RJsDKnoXQDbzBQh83jc` | `asset_7ChCnBDEeDkwh1X5QEW27bbv` | 긴 뿔 · 초록 목도리 | 나선 뿔 · 은 가슴 갑옷 · 바람 |
| 꽃벌 `m_bee` | `asset_8AXXUhzdrKzTi2jDUhy2buie` | `asset_gtd3BtMhyBs2rdgw7ruy6P5R` | `asset_cePnPz2A5HAqDmWtsjMwefNP` | 큰 날개 · 화관 | 금 왕관 · 꽃잎 깃 · 잎과 꽃잎 |
| 버섯 요정 `m_mushroom` | `asset_8fGekiJam65ZBfTceZtCY35k` | `asset_NHdC22JFQL2vnjBBM4WSWLxv` | `asset_tiZxQGSdxppkxy4Jjgawv9BJ` | 갓 위의 작은 버섯 · 잎 망토 | 층진 갓 · 버섯 왕관 · 보라 포자 |
| 나무 정령 `m_treant` | `asset_S3Phq3Z9LW7kNaSBKe929U3V` | `asset_hQJFew2TGpnacHt8EZFj4fCD` | `asset_zz3BhHSLQeHTp2URbKVFkpZa` | 굵은 줄기 · 분홍 꽃 | 나무껍질 갑옷 · 뿔 가지 · 빛나는 잎 |
| 멧돼지 `m_boar` | `asset_Nt6f3ysUwNqR3bgxUp15MX9M` | `asset_5DH8qVa5AzdvsvGUSvU91ogK` | `asset_mim7ipCHiTSYiEsTGxj93UoW` | 긴 엄니 · 돌 팔찌 | 바위 갑옷 · 떠 있는 돌 |
| 박쥐 `m_bat` | `asset_4a7239LMpZC4jkZ2PEijED7j` | `asset_f57Dqy3Nh3VyCWP2XD8ZMqEd` | `asset_7apBqTqZRz5fZiYf4U9vWYYH` | 큰 날개 · 보석 목걸이 | 작은 왕관 · 초승달 · 그림자 |
| 동굴 거미 `m_spider` | `asset_SfyFF3GZNP2rxJRjMFGmHbaB` | `asset_13jsbuC5UXGwX5XPutQHPtLN` | `asset_Z267S1hovvj7M3XtDaFtigze` | 굵은 다리 · 보라 무늬 | 갑각 · 가시 왕관 · 독 |
| 물방울 정령 `m_droplet` | `asset_m8iikBMSAKERDt3gjYT8J74Q` | `asset_HuY3CEpjUQYN4xLih6Xjs1wP` | `asset_1mvP4NzJ6NPp6DoGw5QVAw2E` | 물결 볏 · 도는 물방울 | 물결 왕관 · 물 고리 |
| 전갈 `m_scorpion` | `asset_YbbrZrjnaokSq7szF2J4LRnw` | `asset_MxcDeV4TawF6tREoy55d4pYw` | `asset_Lf5Cy86yQjSagtjdjDd61pWN` | 큰 집게 · 빛나는 침 | 금 갑옷 · 볏 · 번개 |
| 모래 도마뱀 `m_sand_lizard` | `asset_uUVP68y3GR1R1odtda8fyqJj` | `asset_TN8qjT6CPPpdp318Drvu3Exq` | `asset_ZNmUo5WBo4V7hNLvyyeCbiAU` | 긴 뿔 · 등 가시 | 뿔 둘 · 사암 갑옷 · 모래 바람 |
| 미라 `m_mummy` | `asset_FRgADzWLfFn4n41Mu485uDUe` | `asset_RVxi2ccV7Rsy3n9QYhi9JLUT` | `asset_wbj8EQ9P4j2p3cRgYgY569Td` | 금 목걸이 · 부적 | 파라오 관 · 금 팔찌 · 빛 |
| 눈 늑대 `m_snow_wolf` | `asset_vavxy6iReNDhmKWnC212t7os` | `asset_Sn9uY7jKWkXfHSVTCBacafMy` | `asset_aoKLVuyLHqyfkTZP9bbJAjyj` | 긴 갈기 · 큰 꼬리 | 은청 갑옷 · 눈바람 |
| 얼음 골렘 `m_ice_golem` | `asset_sqqsnXvGN7c6TBv4bt2eLwuA` | `asset_Ly3decJH4xEZ2ry8Hc9Ka5CW` | `asset_Z4ismHFt3sPjynBxf22bZKew` | 큰 어깨 결정 · 밝은 핵 | 결정 왕관 · 도는 얼음 · 보라 중력 고리 |
| 설인 `m_yeti` | `asset_pLYNB8SDf7wDf2rUiqiwZW8A` | `asset_ASB66m9Zrp1GwPytxRpmMRRC` | `asset_wpvbpm6HUZsXwL6UqfphjL9o` | 긴 뿔 · 얼음 목걸이 | 금빛 뿔 · 금 왕관 · 빛 |
| 용암 슬라임 `m_lava_slime` | `asset_GJUfBZhdXpbh75n7BhinTdkN` | `asset_2EsKcFBZXnWFM4GWJUE6vQAX` | `asset_LJ5kw8e48bwdJFLykE3SY3xE` | 큰 불꽃 · 돌 조각 | 흑요석 왕관 · 불 고리 |
| 화염 도마뱀 `m_fire_lizard` | `asset_8enBxiJr1Qufmsc4r754EykX` | `asset_qareeu3DjyhfbGJFJwbCDBAJ` | `asset_KA9AqChJERux8EiJjQdwXAMV` | 높은 볏 · 큰 꼬리 불 | 불 날개 · 뿔 볏 · 불길 |
| 불꽃 임프 `m_imp` | `asset_XYjnuCBAFvosYo55PFgYUTB2` | `asset_REN43wDdcnYHb9o8KN47umE1` | `asset_KKJd17fYtc7hMbiaasDuNXBn` | 큰 날개와 뿔 · 손의 불덩이 | 불 왕관 · 양손 불덩이 · 불길 |

### 천공의 성 몬스터 3종

1단계의 참고 그림: 수호 갑옷 = 얼음 골렘 · 미라, 마법 인형 = 불꽃 임프 · 버섯 요정, 그림자 까마귀 = 박쥐 · 뿔토끼.

| 몬스터 | 모습 | 1단계 | 2단계 | 3단계 |
| --- | --- | --- | --- | --- |
| 수호 갑옷 `m_armor` | 속이 빈 은 · 보라 판금 갑옷, 투구 안의 보라 빛, 방패 (3단계: 왕관 볏 · 망토 · 떠 있는 돌 · 중력 고리) | `asset_8Syyc8rv1mgSAmPs2QsrMJsw` | `asset_cYfxcPyDePZXtQqd2jGiK468` | `asset_K3G26iZqoqNgoSSvEc5njsmJ` |
| 마법 인형 `m_doll` | 단추 눈의 헝겊 인형, 노란 털실 머리, 별 달린 남색 마녀 모자, 지팡이 (3단계: 왕관 · 드레스 · 번개) | `asset_D7Zwhk9q2gx5nFgmciHPo9an` | `asset_zrUymPEEQt74XrSifyopxKyr` | `asset_58b9E97eiAqywH8heYbSonLw` |
| 그림자 까마귀 `m_crow` | 남보라 깃털, 보라 눈, 날개 끝의 그림자 연기 (3단계: 왕관 · 은 발톱 · 초승달 · 그림자 불꽃) | `asset_hymLLz2W87FzDEzLbEG3uNUu` | `asset_4bGTzuTvvMQzo8APgnHeFmCQ` | `asset_jcr74FYxXGD62VjSrh3CLoma` |

### 아이콘 (`public/art/ui`)

| 파일 | 쓰는 곳 | 그린 것 | asset |
| --- | --- | --- | --- |
| `dia.webp` | 다이아 (재화 줄 · 보상 · 값) | brilliant-cut cyan-blue diamond | `asset_uAzwh4MUcEBLG48Gt3QTab1f` |
| `stone.webp` | 강화석 | rough orange-red ore crystal with a gold hammer mark | `asset_GwVb1DRJ3dTPkLwVHqBHc38n` |
| `tc.webp` | 캐릭터 뽑기권 | blue ticket with a gold knight helmet | `asset_ZweeYqPMaUmMF4FAc9Ame35i` |
| `tg.webp` | 장비 뽑기권 | purple ticket with a gold sword and shield | `asset_E46oQeT9ehBspsgFKGJKXTpN` |
| `hsel.webp` | 영웅 선택권 | gold ticket with a crown and star | `asset_EF73V67f5JFeNE1z5zEszUBF` |
| `gacha.webp` | 뽑기 탭 | gold ring portal with swirling purple light and a star | `asset_dTkTtHnWPUJo19ELTQNqW8yZ` |
| `shop.webp` | 상점 탭 | shop stall with a striped awning and a diamond | `asset_CwQh7NkZQCstZ72sMqGkW1e1` |
| `more.webp` | 더보기 탭 | four gold-framed jewel tiles, two by two | `asset_Np9XQVrRYqegz4QsC327jUZz` |
| `mail.webp` | 우편함 버튼 | cream envelope with a red wax seal | `asset_JzVDdHUa3akJJcdNWYnSzMVR` |
| `pass.webp` | 시즌 패스 (더보기 · 상점 일반 패스) | blue shield medal with a silver star and ribbons | `asset_FzP7xC2fJyye8CvqhjczxcKP` |
| `pass_p.webp` | 상점 프리미엄 패스 | purple and gold shield medal with a crown and star | `asset_wmMswKmpC7LqcoLt5YePNEvD` |
| `dex.webp` | 도감 | teal book with a gold paw print | `asset_9EiUM9tjXDuUgbUc2iRTw5BG` |
| `story.webp` | 지난 이야기 | open storybook with a pop-up castle | `asset_8i35LYM766eojqx7cXkws8Ub` |
| `sub_n.webp` | 일반 월정액 | blue calendar card with one diamond | `asset_7hid9hjGFhzwcAYVEK3yRPgo` |
| `sub_p.webp` | 프리미엄 월정액 | purple and gold calendar card with a crown and diamonds | `asset_u6uobsEmC8uRztmQKvoHcVgX` |
| `dia_1.webp` | 다이아 30 | three diamonds | `asset_z8YbGNSMGbzU9UE926inGJhc` |
| `dia_2.webp` | 다이아 110 | leather pouch of diamonds | `asset_dx8A76miaAtyX7fsBjY9X9qB` |
| `dia_3.webp` | 다이아 345 | treasure chest of diamonds | `asset_Mk4NFZUXBtif8JJvbB4K5NKt` |
| `dia_4.webp` | 다이아 600 | heap of diamonds on a cushion with a crown | `asset_psYFq1Z87xmzd5ACGLE2qD9L` |
| `def.webp` | 방어 능력치 · 탱커 역할 | steel-blue kite shield with a silver boss | `asset_9xKLA2mqGdjDLrBERUU3Ri8h` |
| `spd.webp` | 속도 능력치 · 빠른 딜러 역할 | green boot with a white wing | `asset_DiZvtmZSSTTScQzxchR4TRh3` |
| `crit.webp` | 치명 능력치 | red bullseye target hit by a gold arrow | `asset_rxcpfuMn2PY7bK3dGhnWCb9s` |
| `power.webp` | 전투력 (기사단 · 전투 준비 · 캐릭터 창) | two crossed swords over a flame | `asset_PkQKZG2rYQMSFMckTzst5K74` |
| `ult.webp` | 필살기 (전투 버튼 · 스킬 줄 · 설정) | gold four-point star burst | `asset_8Uc7T6M5yv1iybVGQatbn8yK` |
| `auto.webp` | 자동 전투 버튼 · 움직임 줄이기 | two blue loop arrows around a play triangle | `asset_GDxAsHw5vg11bEAsNJDhZgcF` |
| `speed.webp` | 배속 버튼 | two gold fast-forward triangles with speed lines | `asset_C1bdSm5XNfHa2vS7PoK6jdno` |
| `sound.webp` | 소리 버튼 · 설정 | lilac loudspeaker with blue sound waves | `asset_U4xsmT2DyPGEJnc4uZscpTBC` |
| `ranged.webp` | 원거리 딜러 역할 | wooden bow with a nocked arrow | `asset_cbHuwGiNqzZavg4juYsiWQ5p` |
| `support.webp` | 지원 역할 | gold staff with a green heart and a plus | `asset_bD7yVbzdFGLkrD8Zw5iAuqaN` |
| `control.webp` | 제어 역할 | purple orb wrapped in silver chains | `asset_qbxs4tE5rSnafYCLs3sYNCZn` |
| `pxp.webp` | 패스 경험치 | blue star token with a green up arrow | `asset_ZCr7LL7ZRYRWmUoGdBKKBG7Z` |
| `sweep.webp` | 소탕 | sparkling broom | `asset_zz9bcZfTRJMfrP2o5wCvU8q9` |
| `reco.webp` | 추천 편성 · 자동 장착 | gold star wand | `asset_NDLT4xc7pd2KZq4jr45M45Cr` |
| `release.webp` | 내보내기 | open wooden door with a red arrow going out | `asset_dbuNsjWEcHqxof2c4fao5rg2` |
| `promote.webp` | 진급 (카드의 표시 · 버튼 · 한번에 진급) | two gold chevrons with a star on top | `asset_pMbyRDvU8gbyekFENfQdqD6M` |

### 키 그림

`public/art/ui/key.webp` — 불러오는 화면 (`#boot`) 과 뽑기 배너의 배경. 낮 배경판 `asset_aYHNtV2ShYTpqRR3cexNC2W8` (크림 테마에 맞춰 밤 배경판 `asset_U6z1b5jtSFJkuU6kvpvTz3pt` 을 참고 그림으로 다시 그림, 5 CU · 두 장 뽑아 10 CU) (참고 그림: 불 기사 `asset_kson47xM6hVrRzixcETWm7vZ`, 킹 슬라임 `asset_LMmYpa4YPwXVfG7iEsSYpbCt`, 서리 드래곤 `asset_t45fa5HJkRkdjQwsf3f82w2S`, 슬라임 `asset_zqFQN6fbeeT55s7Fb6CJNQYZ`). 로비 카드에는 쓰지 않았다.

### 배너 · 머리 그림 (`public/art/ui`)

원본 이름은 `gbanner.png` · `hd_shop.png` · `hd_more.png` (`make-art.py` 가 가로 720 / 960px WebP 로 줄인다).

| 파일 | 쓰는 곳 | 그린 것 | asset (고른 것 · 안 쓴 것) |
| --- | --- | --- | --- |
| `gbanner.webp` | 뽑기 → 장비 배너 (`.gbanner.gear`, 캐릭터 배너와 같은 크기 · 아래 이름 띠) | 하늘 성의 밝은 대장간 · 보물 방, 금빛 소환진 위에 뜬 결정의 대검 · 수호 갑옷 · 날개 달린 반지 | `asset_i9szdCgJXJTVuKA9hnjBRk2o` · `asset_UX68EH2x5Lin9XyrY5gdhPtY` |
| `tbanner.webp` | 모험 → 탑 배너 (`.hero.tower`) | 하늘 섬에서 구름 위로 솟은 끝없는 탑, 금빛 마법진 고리, 밝은 낮 하늘 (참고 그림: 낮 배경 키 그림) | `asset_garDCAf36gC3m7AcSDEXZTyH` · `asset_Z7Gk5gzYMzuzjrRsf8G2eQy9` (7 CU) |
| `towerbg.webp` | 탑 · 천공의 성 전투 배경 (`looks.ts` 의 `bgOf`; 없으면 hduel 의 `tower.webp`) | 하늘 성 꼭대기의 열린 전당, 크림색 돌기둥과 청록 깃발, 밝은 낮 하늘, 아래 절반은 빈 크림색 돌바닥 (참고 그림: 탑 배너) | `asset_rQ46RTzUikJVSpLpryAQeuQa` · `asset_RkdZk97w8E8YSdkmogjujR9C` (7 CU) |
| `hd_shop.webp` | 상점 머리 그림 (`.vhead`, 아래 띠에 해피코인 안내) | 하늘 섬의 줄무늬 차양 가게, 다이아가 가득한 보물 상자 둘 | `asset_SVuAa3wDYZ95ykS2BtneEtLb` · `asset_zmG8zm5pGJukLmXSbiJ3yUTE` |
| `hd_more.webp` | 더보기 머리 그림 (`.vhead`) | 창가의 모험가 책상: 발자국 책 · 두루마리 · 금 트로피 · 봉인 편지 · 깃펜 · 메달 | `asset_QjMigvgCWTzKCPJ5DmEHE4vd` · `asset_bAU8GH3fhY8Q7GKgfFbwQLm3` |

## 새 지역 8 … 10 · 지옥 난이도의 그림 (2026-12-25)

지역 8 … 10 의 몬스터 9종 (1 · 2 · 3단계) · 보스 3종 (1 · 2 · 4단계 — 3단계는 2026-12-28 에 따로 그렸다, 맨 아래 절) · 전투 배경 3장 · 원소 정수 아이콘. 모두 `model_openai-gpt-image-2-5-sunburst` (quality medium, 1024 × 1024), 한 장 4 CU 로 40장 **160 CU** (다시 그린 것 없음). 원본은 `C:\Claude\hsummon-art\regions\` (`manifest.txt` 에 이름 → asset id), `py -3 scripts/make-art.py <원본 폴더>` 로 바꾼다 (`b_*` 는 몬스터와 같은 꼴, `bg_<지역>` 은 가로 1024px).

- 참고 그림: 몬스터 1단계는 기존 몬스터 원본 두 장, 2 · 3단계와 보스 2 · 4단계는 그 캐릭터의 1단계, 보스 1단계는 서리 드래곤 · 천공의 군주 원본, 배경은 `towerbg` 원본, 아이콘은 `stone` · `dia`.
- 프롬프트 틀은 위 '프롬프트 틀' 과 같다 (오른쪽을 보는 전신, 투명 배경, 굵은 외곽선).

| 캐릭터 (`public/art/units/<id>_<단계>.webp`) | 이름 | asset (단계: id) |
| --- | --- | --- |
| `m_crab` | 거품 소라게 (물) | 1: `asset_v9qxTe4zjqwenq7D4tcJE89C` · 2: `asset_Ct2XpTABXKuyyNXy5DD4VsEq` · 3: `asset_YcRGEgWRi3ey1onuNmbESpy9` |
| `m_jelly` | 전기 해파리 (번개) | 1: `asset_UH3hWJTxWVU9R5yYT9Cigpv7` · 2: `asset_xFG5PSPCCkzVyJgnGmJ6k6Xj` · 3: `asset_6wFEMqLyBJvpp1vgEjDfofUp` |
| `m_puffer` | 가시 복어 (독) | 1: `asset_vTPPq4T1nEymXCccWLABeTWM` · 2: `asset_AUjpjAkUW3E9dD2LVXADED9s` · 3: `asset_eWAtemH9iQnUFXKSmwfcvNbn` |
| `m_fairy` | 꽃 요정 (자연) | 1: `asset_VXNrvXZBCbhV3A1eQsc7NRVA` · 2: `asset_CR1occmjfCQo9MnjGwJKKQmM` · 3: `asset_nGw2vunNrYrkaGk67V1Qo6mY` |
| `m_sylph` | 바람 정령 (바람) | 1: `asset_D4fcYC4LqrcHQe4EoQtHUGVo` · 2: `asset_8MZZoaeqxdz9RSBrxL97GPta` · 3: `asset_tbKZsZ5ZxRS9SWrpWsBRSwvM` |
| `m_deer` | 빛 사슴 (빛) | 1: `asset_waZfkEjE9E3vkzotquAjLmNh` · 2: `asset_7Tc1Q5xB2UZDF85RYNtJWwoF` · 3: `asset_sJVBDt3r1Dn3qCWL94fDkUR8` |
| `m_prism` | 프리즘 골렘 (땅) | 1: `asset_VvC3FnZjT1KucgnANuWJZcmX` · 2: `asset_dnT2Pk9hhao6sKoAVtrx4HB5` · 3: `asset_v5LDebtF2gTK9edtLvh9HR8o` |
| `m_wisp` | 중력 위습 (중력) | 1: `asset_VGzi8Abkyi48VMhd4QaSk41J` · 2: `asset_SFj4nzJZppUFHBoA76nvUuVb` · 3: `asset_ZQmC6Qrbv7aZVFKx2F4MUUrV` |
| `m_shadow` | 그림자 궁수 (어둠) | 1: `asset_LUsndQ2EpYS9CqWWDD8R1CBP` · 2: `asset_HDkzpMufDmvqVPMebWz7iGZR` · 3: `asset_rFYuFYKYCehB5PxtwXmVTwkh` |
| `b_kraken` | 심해의 크라켄 (물) | 1: `asset_MUzN9q1T2a41gQPxxPmAp6ta` · 2: `asset_ETYKPo8xVAVWLcPy6Mgrq7Y7` · 3: `asset_4M75xYs8SPXetwJqeUgsbwVm` (2026-12-28) · 4: `asset_9aVJVE2SPpzWifNPWEQM5fML` |
| `b_queen` | 정원의 여왕 (자연) | 1: `asset_osgaHHuJVbsqhCkH1jPkauER` · 2: `asset_zWwPHcSMF9bfzu9DaK83mccq` · 3: `asset_S1sbQGjSfFFaUZWFroc6qUZK` (2026-12-28) · 4: `asset_oMqX297MQNfKLam3v12TgbRd` |
| `b_shade` | 결정의 그림자 (어둠) | 1: `asset_ehFV7fyMpgbuyDg9LapBWYwG` · 2: `asset_awrDFvV8PaHBzJEgYn3rjoGk` · 3: `asset_yMczq6TWc9bXtc9vSkpjBBCj` (2026-12-28) · 4: `asset_EzBe8vUsRCH1iGA5HCKY9JZW` |

| 파일 (`public/art/ui`) | 쓰는 곳 | 그린 것 | asset |
| --- | --- | --- | --- |
| `bg_8.webp` | 심해 신전 전투 배경 · 지역 배너 · 이야기 (`bgOf`) | 공기 방울에 싸인 바다 밑 신전의 열린 전당, 청록 물빛 | `asset_6wNZpzDJJ6c7RySEenNA3Ujg` |
| `bg_9.webp` | 정령의 정원 | 구름 위에 뜬 꽃 정원의 전당, 분홍 · 연두 | `asset_rTjVsRk9mhMaPmrwPATbSkiD` |
| `bg_10.webp` | 결정의 심장 | 보라 · 흰 결정으로 된 거울 전당 (아주 밝다 — `bright` 로 바닥을 눌러 쓴다) | `asset_VHPgKZLktZwcyMj94EUxyrcd` |
| `ess.webp` | 원소 정수 (지옥 보상 · 초월 재료) | 보라 · 하늘 · 금빛이 소용돌이치는 물방울 보석 | `asset_TRPWxajLX2VmE3STVGgjWS2w` |

여기까지 쓴 Scenario CU 는 모두 489 (앞의 329 + 이번 160).

## 소환 문 · 문양 · 표정 · 손 · 보스 3단계 · 만든 효과음 (2026-12-28)

PRD 의 '차후 개발 (돈이 드는 것)' 에 모아 둔 것을 만들었다. 그림 23장 (다시 뽑은 것까지 26장 **94 CU**) + 효과음 5개 (**5 CU**) = **99 CU**. 그림은 모두 `model_openai-gpt-image-2-5-sunburst` (1024 × 1024, quality medium, background transparent — 참고 그림이 있으면 한 장 4 CU · 없으면 3 CU · 같은 프롬프트로 두 장이면 7 CU), 효과음은 `model_elevenlabs-sound-effects-v3` (한 개 1 CU). 원본은 저장소 밖에 두고 (`<원본 폴더>/` 에 아래 이름의 PNG · mp3), `py -3 scripts/make-art.py <원본 폴더>` · `py -3 scripts/import-sfx.py <원본 폴더>` 로 바꾼다.

모든 그림 · 소리는 **없어도 게임이 돈다**: 주소가 없거나 받지 못하면 전에 쓰던 것 (코드로 그린 마법진 · SVG 손가락 · 카드 얼굴 그림 · 글자만) 이 그대로 남는다. 첫 화면에서는 하나도 받지 않는다 — 소환 문은 뽑기 화면에 들어올 때, 표정 · 손은 튜토리얼을 시작할 때, 문양은 그 창이 뜰 때 받는다.

### 소환 문 (`public/art/ui/gate_<이름>.webp`, 448px, 19 CU)

뽑기 연출 (`app.ts` 의 `summon` · `style.css` 의 `.summon.art`): 코드 마법진 앞에 닫힌 문이 떨다가 열리며 빛이 쏟아진다. 빛의 색이 이번에 나온 가장 높은 등급 — 일반은 은빛, 영웅은 은빛 → 파랑, 전설은 은빛 → 파랑 → 금빛으로 한 장씩 겹쳐 뜬다. 네 장이 같은 자리에 겹치도록 여백을 자르지 않는다.

| 파일 | 그린 것 | asset | CU |
| --- | --- | --- | --- |
| `gate_gold.webp` | 크림빛 돌 아치 · 금 테 · 별 보석 · 청록 깃발 · 돌계단의 소환 문, 두 문짝이 활짝 열려 금빛이 쏟아진다 (참고 그림: 낮 배경 키 그림 — 그림체 · 빛깔만) | `asset_w6CX32upHzWVphRHirQ94MJE` (고른 것) · `asset_o6FayDmeTrg4iANbAVgwg7Km` (안 쓴 것) | 7 (두 장) |
| `gate_closed.webp` | 같은 문, 두 문짝이 닫혀 틈으로 흰 빛이 샌다 (참고 그림: `gate_gold`) | `asset_HVKsnc4L5QM3iDHFuM7Uwcpk` | 4 |
| `gate_silver.webp` | 같은 문, 빛만 은빛 (참고 그림: `gate_gold`) | `asset_DR7YvPQdNhtKF6G2LycLkVHr` | 4 |
| `gate_blue.webp` | 같은 문, 빛만 파랑 (참고 그림: `gate_gold`) | `asset_Lxnj8N3MqEAsEQw8p7FoRTaR` | 4 |

- `gate_gold` 프롬프트: `Game art prop in the exact same art style, palette and lighting as the reference image (cute anime fantasy game art, smooth clean lineart with a dark brown outline, soft cel shading, bright saturated colors): a grand magical summoning gate seen straight from the front. A tall arched double door set in a cream-white stone arch with gold trim, a glowing star-shaped gem at the top of the arch, a small teal banner on each pillar, three low stone steps at the bottom. Both wooden door leaves are swung wide open and brilliant warm golden light pours out of the doorway with rays and sparkles; the inside of the doorway is pure glowing golden light. Do not draw any characters or creatures. Single object, centered, the whole gate fully visible with a margin around it, transparent background, no text, no letters, no ground shadow.`
- 나머지 셋: `The exact same gate as the reference image: same cream stone arch, same pillars, banners, star gem, (open doors and) steps, same size and position in the frame, same art style and lineart. Change only …` + 닫힌 문 (`the two wooden door leaves are now fully closed … A thin line of soft white light leaks through the gap between the doors. No light rays, no sparkles`) / 빛의 색 (`soft silver-white with a pale grey tint` · `bright sapphire blue and white`).

### 문양 (`public/art/ui/em_<이름>.webp`, 256px, 9 CU)

참고 그림 없이 아이콘 틀 (`game UI emblem, glossy cartoon fantasy style, smooth clean lineart with a dark navy outline, soft cel shading, bright saturated colors: …, bold simple silhouette readable at small size, single object, centered, filling the frame, transparent background, no text, no letters, no frame, no ground shadow`) 로 한 장씩 (3 CU).

| 파일 | 쓰는 곳 | 그린 것 | asset |
| --- | --- | --- | --- |
| `em_win.webp` | 전투 결과 창의 '승리!' 위 (`fight.ts` · `.pop .emb`) | 금 월계관에 싸인 파란 방패, 뒤에 엇갈린 칼 둘, 위에 큰 금별, 아래 빨간 리본 | `asset_oE4oxVHjJA7g44QviJU5E3yK` |
| `em_lvup.webp` | 레벨 업의 큰 글자 띠 위 (`team.ts` → `fx.ts` 의 `bigText` · `.bigfx img`) | 흰 날개 달린 큰 금 화살표 (위쪽), 뒤에 별빛 | `asset_iTGiRkDicK3ztRGwcDxTohxU` |
| `em_region.webp` | 새 지역이 열릴 때의 큰 글자 띠 위 (`fight.ts`) — 지금은 지역 풍경 `map_*` 이 없을 때만 | 펼친 양피지 지도: 섬 사이의 빨간 점선 길 · 빨간 깃발 · 금 나침반 | `asset_Qj6kn6PEVQR5DSrxSMMe4Hot` |

### 튜토리얼 손 (`public/art/ui/hand.webp`, 높이 160px, 6 CU)

`ui/tut.ts` 가 다 받으면 SVG 손가락 자리에 넣는다 (아래를 짚을 때는 CSS 로 뒤집는다). 금 테 · 파란 보석의 갈색 가죽 건틀릿이 검지를 곧게 위로 든 모습: `asset_hUYuvRaJhfkbsyewKoAQSuxS` (3 CU). 처음 뽑은 흰 장갑 `asset_FxhgRbVpBGYSGvEAmutpSQY7` (3 CU) 은 쓰지 않았다 — 손등에 줄이 셋 있는 흰 만화 장갑이라 다른 작품의 캐릭터를 떠올리게 했다.

- 프롬프트: `game UI icon, glossy cartoon fantasy style, smooth clean lineart with a dark brown outline, soft cel shading: a tutorial pointing hand wearing a brown leather knight gauntlet with gold trim and a small blue gem on the gold cuff, index finger stretched straight up pointing to the top of the picture, the other fingers curled into the palm, perfectly upright and vertical, bold simple silhouette readable at very small size, single object, centered, filling the frame, transparent background, no text, no letters, no frame, no ground shadow`

### 안내 인물의 표정 (`public/art/ui/guide_<기사>_<표정>.webp`, 144px, 48 CU)

튜토리얼의 말풍선 얼굴. 처음 고르는 기사 넷 (불 · 물 · 바람 · 땅) 에게 세 장씩: `talk` 웃으며 말하기 (여느 줄) · `wow` 놀람 (새 동료 · 가득 찬 게이지 · 레벨업) · `cheer` 응원 (출발 · 승리 · 잘했어). 어느 줄에 어느 표정인지는 `src/tut.ts` 의 `tutMood`. 참고 그림은 원작의 그 기사 그림 두 장 (앞모습 설계 그림 + 옆모습 — `elemental-knights/docs/art_prompts/knights_side.md`), 한 장 4 CU, 다시 그린 것 없음.

| 기사 | 참고 그림 | `talk` | `wow` | `cheer` |
| --- | --- | --- | --- | --- |
| 불 기사 `k_fire` → `guide_fire_*` | `asset_ZYDKDrArdNLnCSeRo16ZHDyM` · `asset_8zH5yXjeWcioLHRchpPzLhqk` | `asset_RUYeM8safD1tEKLiUUtyq8vF` | `asset_rWsEkinJH24jN4N3LkDUeami` | `asset_f8zWJAgYu8oUK5ReGfEU2N8a` |
| 물 기사 `k_water` → `guide_water_*` | `asset_c3nW4JFq2WDvKpj1rHFRwts7` · `asset_W1vDYG9GsPeckVTj5RC4qQa7` | `asset_FYETLeecHbTiXzoD4GqMGyUY` | `asset_ixxcqjiLf2Amr6AWi58WBysM` | `asset_5oyTv54yb4MFM2MU1phiHVzP` |
| 바람 기사 `k_wind` → `guide_wind_*` | `asset_2Qn93ANPyu9ZYopkR2X6M92y` · `asset_1xBoiypen8HXofLP9qTFtrbj` | `asset_59aTKkSECb8pTMuKjyWa54bV` | `asset_YqMQADMRKDpKXneRjTqvaxos` | `asset_CSpVfb3en46PRFGRmS25PV5q` |
| 땅 기사 `k_earth` → `guide_earth_*` | `asset_yALqgJxC1q8GnnZhHpPL3zXh` · `asset_sNJkN3e2WrSiMzDqJAUnjCmo` | `asset_WVkWDW2gjTYFaWVSUjS2TshR` | `asset_HHABRV1ccUD2SHEfSw52RFQ6` | `asset_Wi6xrirdG9SSVhHp8iwKmaHB` |

- 프롬프트 틀: `Bust portrait (head and shoulders only, cropped at the chest) of the exact same character as the reference images: same face, same hair, same armor, same colors, exact same art style (cute chibi anime game art, smooth clean lineart, soft cel shading, bright saturated colors). The character is turned three-quarters toward the viewer, [표정]. Large head filling the frame, readable at very small size. transparent background, centered, single character, no text, no speech bubble, no ground shadow`
- 표정: `talk` = `with a warm friendly open-mouth smile and bright eyes, looking at the viewer as if kindly explaining something` · `wow` = `surprised and amazed: wide round sparkling eyes, raised eyebrows and a small round open mouth` · `cheer` = `cheering with joy: eyes closed in happy arcs, a big open grin, and one fist raised up next to the head`

### 보스 3종의 3단계 (`public/art/units/b_<보스>_3.webp`, 12 CU)

asset id 는 위 '새 지역 8 … 10' 표의 3단계 칸. 참고 그림은 그 보스의 2단계 · 4단계 두 장, 한 장 4 CU. `looks.ts` 가 파일이 있으면 그 단계에 쓴다 (없으면 2단계 그림).

- 프롬프트 틀: `cute 2D game boss monster, chibi proportions, exact same art style and same colors as the reference images (smooth clean lineart with a bold dark outline, soft cel shading, bright saturated colors). The same creature as the reference images. The first reference is its second form and the second reference is its final awakened form: draw the form in between them, clearly bigger and more imposing than the first reference, with [더한 것], and only a small hint of its [원소] element near it ([기운]), without the full swirling aura of the awakened form. full body fully visible, strict side view facing right, idle pose, transparent background, centered, single creature, no text, no ground shadow`
- 더한 것 · 기운: 크라켄 = 더 높은 산호 왕관과 진주 · 진주 조개 갑옷, 물방울 몇 개와 가는 물 고리 / 여왕 = 더 큰 왕관 · 더 화려한 드레스, 꽃잎과 잎 몇 장 / 그림자 = 더 큰 결정 뿔 · 결정 갑옷, 보라 결정 조각과 그림자 연기.

### 만든 효과음 (`public/sfx`, 5 CU)

`model_elevenlabs-sound-effects-v3` (`promptInfluence` 0.5, `mp3_44100_128`), 한 개 1 CU · 다시 만든 것 없음. `scripts/import-sfx.py` 가 모노 44.1 kHz 로 풀어 앞뒤의 조용한 부분을 자르고 · 앞 3ms 뒤 45ms 를 부드럽게 · 최고 크기를 맞춰 · 합성한 소리와 같은 설정 (64 kbps, 꼬리표 없음) 으로 굽는다. 합성한 소리의 다장조 5음에 맞춘 것은 아니다 — 귀로 들어 보고 어울리지 않으면 그 파일만 지우면 된다 (없는 이름은 조용히 넘어간다).

| 파일 | 길이 · 크기 · 최고 크기 | 언제 | 프롬프트 (`durationSeconds`) | asset |
| --- | --- | --- | --- | --- |
| `gate_common` | 0.80초 · 6.9 KB · -7.5 dBFS | 소환 연출이 시작될 때, 가장 높은 등급이 일반 | `Short cute fantasy game sound effect: a small magic door opens with a soft whoosh, then one gentle bright bell chime. Light and simple. No voice, no music.` (0.9) | `asset_6efoN2o9PygvUz6NerXMiKaP` |
| `gate_hero` | 0.95초 · 8.1 KB · -6 dBFS | 〃 영웅 (장비는 희귀) | `Fantasy game sound effect: a heavy magical gate swings open with a rising shimmering whoosh, then a bright sparkling bell chord. Exciting and cute. No voice, no music.` (1.2) | `asset_5UipCaQ1ukBVwZdP2rHzErEB` |
| `gate_legend` | 1.16초 · 9.8 KB · -4.5 dBFS | 〃 전설 | `Epic fantasy game sound effect: a great stone gate bursts open with a deep boom, a rising magical shimmer, then a triumphant bright golden bell burst with sparkles. No voice, no music.` (1.6) | `asset_GRVFaQXsqrgU7v3Hnor8Xujf` |
| `tut_step` | 0.40초 · 3.8 KB · -11 dBFS | 튜토리얼의 말이 다음 줄로 넘어갈 때 (누른 단추의 소리 0.19초 뒤) | `Very short soft cute game UI notification: one gentle wooden marimba pop with a tiny sparkle. Quiet and friendly. No voice.` (0.5) | `asset_BbQBD2yS2D3pG7EfGuGCgFiP` |
| `tut_done` | 1.10초 · 9.2 KB · -6 dBFS | 튜토리얼을 끝까지 따라왔을 때 (건너뛰기에는 없다) | `Short cheerful cute game jingle sound effect: four quick rising marimba and glockenspiel notes ending in a bright sparkle. Congratulations, well done. No voice.` (1.4) | `asset_xQ7SVxuXyn5NXBjmPj8t85wE` |

지금까지 쓴 Scenario CU 는 모두 588 (앞의 489 + 이번 99).

## 보스 넷의 1 · 2단계 다시 그리기 (2026-12-29)

듀얼에서 빌려 쓰던 1 · 2단계 그림이 문제였다: 타락한 원소 기사 · 천공의 군주는 1단계가 머리 큰 꼬마 모습이라 카드 (★3 모습) 와 딴 캐릭터 같았고, 고목 트렌트 · 수호 거신은 그림이 가늘어 (너비가 키의 50 ~ 75%) 전투에서 왜소했다. 그래서 ★3 그림을 참고 그림으로 **같은 캐릭터의 덜 자란 모습** (얼굴 · 색 · 상징은 같고 장식과 기운만 적게, 넓고 묵직한 몸집) 을 새로 그려 이 게임에만 둔다. 듀얼 · 키우기의 그림은 그대로다. 3 · 4단계는 전처럼 듀얼의 것을 쓴다. 카드도 이제 그 단계의 그림이라 카드와 전투가 같은 모습이다 (단계를 적지 않은 자리 — 선택 창 · 지도의 보스 얼굴 · 뽑기 배너 — 는 1단계 모습).

`model_openai-gpt-image-2-5-sunburst`, 1024 × 1024, quality medium, background transparent, 여덟 프롬프트를 두 장씩 = 16장 **56 CU** (한 번에 7). 다시 뽑은 것은 없다. 원본을 `b_<보스>_<단계>.png` 로 두고 `py -3 scripts/make-art.py <원본 폴더>`.

| 파일 (`public/art/units`) | 너비 / 키 (전 → 후) | 참고 그림 | 고른 것 | 안 쓴 것 |
| --- | --- | --- | --- | --- |
| `b_fallen_1.webp` | 0.94 → 1.03 | `asset_hPCo65K3Wh9GfDumfHE4CvWr` | `asset_H2XAq8N2RJBABL71SS34bTRJ` | `asset_7UYTW9bUki7csDqu9BWLXNXM` (너비 1.10) |
| `b_fallen_2.webp` | 1.00 → 1.05 | 〃 | `asset_ruBRTUiZbzaADX8Lc7hWBdQM` | `asset_MEP9roMKYnMYhwKqxyuRzfUr` (어깨 갑옷이 얼굴처럼 보인다) |
| `b_sky_1.webp` | 0.77 → 0.99 | `asset_q3GQ7i9bgkqo916gh3CgvtMv` · `asset_sfqjjb4PzGHw9c7voLuZe2cp` | `asset_e1oct62nnrHWoy44t1zJphDx` | `asset_YUgtcPCqbhd5w99pFwWUjCDT` |
| `b_sky_2.webp` | 0.86 → 0.98 | 〃 | `asset_aYgNc9jqzs1haMUWkzVUj47C` | `asset_qbBSqeNacXMFmrxLsScvvrbz` |
| `b_treant_1.webp` | 0.49 → 1.01 | `asset_GqbF4hsv3CRneSgUN4ggbTey` | `asset_zowGy3eUBCHvyAQgapMGGByg` | `asset_w5pgFBMuwatZR9kzahpHt2BQ` |
| `b_treant_2.webp` | 0.70 → 0.93 | 〃 | `asset_RcmTzxSEYnv1M8MWBdSPneSv` | `asset_fmpSjujGCxPEbFdWrdgds2Qp` |
| `b_guardian_1.webp` | 0.75 → 0.92 | `asset_ccT1wK4mTFjkWWvm6WGdJvAf` | `asset_fQCS5Ykn755BqhgsmE6p2NtC` | `asset_rEoPUZWn4tGH6Ko1wjfEwkS4` |
| `b_guardian_2.webp` | 0.67 → 0.85 | 〃 | `asset_grrjQH2kVPcHy1rk3vq1y9LQ` | `asset_QKyNnGPvjuQGrJvtVbeGzq9i` |

프롬프트 틀: `cute 2D game boss monster, the very same character as the reference image at its FIRST, least powerful stage (2단계: at its SECOND stage, one step before the reference): the same [얼굴 · 색 · 상징], same proportions as the reference (not a baby, not big-headed). [묵직한 몸집: Massive and heavy, broad shoulders, thick arms, wide stance], silhouette about as wide as it is tall. Simpler than the reference: [덜어 낸 것]. Side view facing right, both feet flat on the same ground line, smooth clean lineart, soft cel shading, same colors and rendering as the reference, full body fully visible, transparent background, centered, single character, no text, no logo, no ground shadow`

| 보스 | 1단계에서 덜어 낸 것 | 2단계에서 덜어 낸 것 |
| --- | --- | --- |
| 타락한 원소 기사 | 민무늬 어깨 갑옷 · 투구 끝의 작은 보라 불꽃 · 짧은 망토 · 넓고 민무늬인 대검 | 중간 크기의 가시 어깨 · 불꽃 없는 넓은 망토 · 보라 빛이 도는 톱니 대검 |
| 천공의 군주 | 머리 위 결정 셋 · 손 위의 돌 하나 · 빛 고리 없음 | 결정 다섯 · 허리의 빛 고리 하나 · 떠 있는 돌 셋넷 |
| 고목 트렌트 | 낮고 작은 잎 · 짧은 뿔 가지 둘 | 중간 크기의 잎 · 중간 뿔 가지 |
| 정령성의 수호 거신 | 작은 푸른 결정 · 금은 팔찌와 허리띠뿐 | 중간 결정 · 금 어깨 · 팔 · 허리 갑옷, 가슴은 맨 돌 |

## 지역 풍경 · 캐릭터마다의 스킬 소리 · 기사 목소리 · 뽑기 소리 · 수호 거신 3단계 (2026-12-29)

차후 개발에 남아 있던 것을 마저 넣었다. 엘리멘탈 게임들이 이미 가진 것으로 되는 것은 그것을 쓰고 (주인 요청) 없는 것만 만들었다. 듀얼과 합쳐 **101 CU**, 이 게임만의 몫은 32 CU (수호 거신 8 · 뽑기 소리 4 · 목소리 20), 두 게임이 같이 쓰는 생물 소리가 27 CU (표는 `games/hduel/ASSETS.md`). 다시 뽑은 것은 없다.

- **지역 풍경 10장** `public/art/ui/map_1 … map_10.webp` (720 × 432, 0 CU): `scripts/make-maps.py` 가 키우기 들판의 먼 그림 · 가까운 그림 · 땅 (지역 1 … 6), 탑 배너 `tbanner` (7), 전투 배경 `bg_8 … bg_10` 을 겹치고 잘라 만든다. 새 지역이 열릴 때의 큰 글자 위와 '지난 이야기' 목록에 쓴다 (없으면 전의 두루마리 문양 `em_region` · 먼 배경).
- **캐릭터마다의 스킬 소리 53개** `sk_<캐릭터>.mp3`: 20종은 `games/hduel/public/sfx` 의 것을 같이 쓰고 33종이 여기 있다. 만드는 법 · 재료 · asset 은 `games/hduel/scripts/make-skill-sfx.py` 와 `games/hduel/ASSETS.md`. 없으면 속성 소리 `skill_<속성>`.
- **수호 거신 3단계** `public/art/units/b_guardian_3.webp` (한 번에 두 장 8 CU): 2단계 · 듀얼의 3단계 · 4단계를 참고 그림으로 (`asset_grrjQH2kVPcHy1rk3vq1y9LQ` · `asset_ccT1wK4mTFjkWWvm6WGdJvAf` · `asset_Shg9BGvEA2pxjmNwRTgZTc7G`). 고른 것 `asset_WnEQwQjdAHEpCzmwH9FthWLE`, 안 쓴 것 `asset_RzrCouc1zhuR3hPQYXx24BsB`. 너비 / 키 1.00 → 0.88. 프롬프트는 위 틀의 `at its THIRD stage`, 더한 것 = 더 큰 푸른 결정 · 온몸의 금 갑옷 (날개 · 후광 · 기운 없음).
- **뽑기 결과의 등급 소리 넷** (`scripts/import-sfx.py`, 한 개 1 CU): 합성한 소리를 문 소리와 한 벌이 되는 것으로 바꿨다. `gacha_common` `asset_jN2Pcg8otMS25b5nBCTgZobD` 0.74초 · `gacha_rare` `asset_tuiqwLebtuoxcB2mAUUcRsmK` 0.79초 · `gacha_hero` `asset_SK5wLUvBYk7tSVRQswnKf5S2` 1.14초 · `gacha_legend` `asset_rccFjsE5YHPrhCt4UkNHPhmF` 1.64초. 최고 크기는 전과 같은 눈금 (-8 · -6.5 · -6.5 · -4.5 dBFS). 프롬프트 틀: `Short cute fantasy game sound effect for a gacha reveal of a [common · rare · heroic · legendary] character: [모양]. No voice, no music.`
- **튜토리얼 기사 넷의 목소리** `public/voice/<기사>_<줄>.mp3` (`model_google-gemini-3-8-flash-tts`, `ko-KR`, 한 줄 1 CU, `games/hduel/scripts/import-voice.py`): 불 = `Puck` · 물 = `Aoede` · 바람 = `Zephyr` · 땅 = `Orus` (모두 모델의 기본 목소리).

| 줄 | 말 | 불 | 물 | 바람 | 땅 |
| --- | --- | --- | --- | --- | --- |
| `hello` | 소환사, 먼저 함께 싸울 동료를 부르자! | `asset_6QAD68aTzHDEt8nLDHvoSGmQ` | `asset_iFcuCf4z2R5oiD1mP99jiw8H` | `asset_C83DhbmjCUXTrNCDr2X8s5S6` | `asset_qcDLJFD4n2wMAoxF6ZysgGV5` |
| `friends` | 든든한 동료들이 왔어! | `asset_Jty9eVUysWcppCZCtDfhGtuo` | `asset_XWTDDtrsCSZjduTL5hFA68cV` | `asset_A6qc6yZygoSASYJxVGh8YDRz` | `asset_mP3KwTULPHnQttaW9QhC9MYB` |
| `go` | 팀은 이대로 좋아. 전투 시작! | `asset_Zgb9wqG6EpGRiSJucYKGVeYG` | `asset_6Knngx7n7xgwYnn1kMrNtVeK` | `asset_c5RX7JyF6WLqPeZEZPYrojvR` | `asset_5gB2PHyHgMnX9qk6yqAhxz4P` |
| `ult` | 게이지가 가득 찼어. 금빛 필살기를 눌러! | `asset_6jwGvfjkHkJQRUMXBPhVTM3q` | `asset_MAkvZWjveLLVhiJw1CttWWfB` | `asset_PFq4B8CjhDSNVawGGZRGvLnd` | `asset_JEkdYbjGbu7SbocT5xuYuNYv` |
| `bye` | 이제 혼자서도 할 수 있지? 가자! | `asset_VK4gUMRPLrFvUJnzc635i4Ud` | `asset_EU6VAMXFXy2KTK9LyK338joR` | `asset_FUQMuZpWLamEo1RAaNk5aH2n` | `asset_Ajhpoq4cUu9PBCej76VKen1a` |

소리와 목소리는 길이 · 크기 · 잘림만 재서 확인했다 (귀로 들어 보지는 못했다). 마음에 들지 않으면 그 파일만 바꾸거나 지우면 된다.
