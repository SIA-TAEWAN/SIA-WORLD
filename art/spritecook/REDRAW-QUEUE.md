# SpriteCook 다시 그릴 목록

SpriteCook 크레딧이 없을 때 Fable 5.2 로 손수 그리거나 임시로 둔 그림, 그리고 SpriteCook 으로 다시 그리면 나아질 그림을 모아 둔다.
사용자가 "저장해둔 디자인을 SpriteCook 으로 그려줘" 라고 하면 이 목록을 위에서부터 전부 그린다.
그린 뒤에는 각 게임의 `spritecook-assets.json` 에 asset id 를 적고, 이 목록에서 지우거나 "완료" 로 옮긴다.

## 2026-12-17 크레딧 충전 뒤 한꺼번에 그릴 목록 (주인 요청 2026-12-07)

12월 17일에 SpriteCook 크레딧이 충전되면 아래 9~19번과 위 6~8번을 **전부** 그린다. 새 게임 3개(`games/dodge` · `games/siege` · `games/yokai`, 아직 PRD 만 있음)는 뺀다.
예전에 미뤄 둔 것(시아의탑 6~10구역, 시아산책 요괴 옆모습, 카드배틀 카드 그림)도 이번 요청으로 넣었다. 크레딧 추정은 2K 시트 한 장 18 기준이고 12월 초에 낸 것이라, 시작 전에 `get_credit_balance` 로 잔액을 보고 모자라면 위에서부터 되는 만큼 그린다 (2026-12-07 잔액 110).
코드 그림이 원래 방식인 게임(팡팡 · 블록 · 스와이프 · 상자 · 벽바둑)은 그리지 않는다.

| 번호 | 게임 | 그릴 것 | 자세한 곳 | 추정 크레딧 |
| --- | --- | --- | --- | --- |
| 9 | 오픈빌리지 | 도심 건물 20종 × 3단계 · 미래 건물 20종 × 3단계 · 랜드마크 10종 · 도심/미래 장식 24종 · 바닥/도로 6종 · 공사 울타리 · 강화 비계 · 폐가 덮개 · 알바 미니게임 아이콘 · 로비 카드 (던전 몬스터 주민 · 걷는 주민은 기존 그림을 잘라 쓴다 — 크레딧 0) | `games/openvillage/ASSETS.md` '다시 그릴 목록' | 1,000~1,250 |
| 10 | 시아보글 | 발판 · 거품 · 적 탄 · 하트 · 조각 등 코드 그림 (`makeCodeTextures` · `drawBoard`) | `games/bubble/ASSETS.md` | 1,100~1,500 (캐릭터 동작까지 2,900) |
| 11 | 시아의탑 | 위 7번 (6~10구역 타일 · 적 34종 · 투사체 6종 · 엔딩) + 6번 · 8번 손볼 거리 | 이 파일 6~8번 · `games/tower/ASSETS.md` | 650 + 선택 |
| 12 | 시아카드배틀 | 일반 카드 그림 약 60장 | `games/card/ASSETS.md` | 720 |
| 13 | 시아열두길 | 4방향 부드러운 걷기 · 무기 든 공격 칸 · 전용 그림 없는 보스 공격 효과 · 갑옷 등급 아이콘 · 쉼터 UI | `games/twelve/ASSETS.md` '남은 것' | 455 |
| 14 | 시아서바이벌 | 맵 4종 · 무기 12종 + 진화 7종 · 아이템 · 장애물 · 아이콘 | `games/survival/ASSETS.md` | 290 |
| 15 | 시아산책 | 요괴 옆모습 12종 (지금은 다른 게임 그림을 빌려 씀) | `games/walk/ASSETS.md` '아직 빌린 그림' | 300~400 |
| 16 | 시아디펜스 | 길가 꾸밈 `deco-<배경>-1~4` · `icon-endless` | `games/defense/ASSETS.md` | 110 |
| 17 | 시아돌격대 | 메인 그림 · 로비 카드(지금은 합친 임시 카드) 등 9장 | `games/charge/ASSETS.md` | 추정 전 (9장) |
| 18 | 시아트래픽 · 로비 | 트래픽 테마 5종(젤리 · 보석 · 원목 · 네온 · 크리스마스)의 길 · 판 테두리 · 바위 · 장식, 가로본능 묶음 카드 그림 | `games/traffic/ASSETS.md` · `shared/games.js` `GROUPS` | 트래픽 추정 전 · 묶음 카드 40~110 |
| 19 | 계절 꾸미기 · 추석 | 추석 로비 배너(보름달 · 한복 입은 십이지 친구들 · 송편 · 기와집 마을, 글자 없음) + 소품(송편 접시 또는 보름달 등). 신년 그림과 같은 설정 — `shared/images/spritecook-assets.json` 의 신년 항목 참고. 그린 뒤 `raw/banner-chuseok.png` · `raw/prop-chuseok.png` → `art/spritecook/season/build.py` 목록에 'chuseok' 추가 → `shared/season.js` `SPECIAL_ART.chuseok` 경로를 `banner-chuseok` · `prop-chuseok` 로 (지금은 가을 그림을 빌려 씀). 2026-12-07 주인 요청, 첫 추석 테마 2027-09-08 전에 | `shared/season.js` `SPECIAL_ART` | 38 (배너 22 + 소품 16) |
| 20 | 시아피구 · 로비 카드 | 로비 카드 `shared/images/card-dodge.png` (640×400) — 지금은 코드로 그린 체육관 코트(나무 바닥 · 가운데 선 · 빨간 피구공) 위에 공용 옆모습 시트 캐릭터 4명(던지는 호랑이 · 쥐 / 피하는 토끼 · 소)을 얹은 임시 카드 (`python art/dodge/card.py`). 다른 카드처럼 SpriteCook 한 장 그림(체육관 피구 경기 · 필살슛을 던지는 십이지 친구들, 글자 없음)으로 다시 그린다 | `art/dodge/card.py` | 18 |
| 21 | 시아피구 · 경기 그림 | 코드로 그린 체육관 배경 · 요괴 경기장(결승) · 피구공과 필살슛 효과 26종 · 컷인 집중선 띠 · 요괴 8팀 주장 옆모습 동작(달리기 · 던지기 · 맞음) · 조작 버튼 아이콘 · 결과 트로피. 목록과 크기는 `games/dodge/ASSETS.md` | `games/dodge/src/ui/scene.ts` | 약 150 |

합계는 보글 캐릭터 동작을 빼고 대략 4,700~5,500 + 추정 전 항목.

## 남은 항목

### 6. 시아의탑 1~5구역 — 남은 손볼 거리 (선택)
- 2026-11-25 SpriteCook 으로 다시 그리고 같은 날 손볼 거리(머리 · 옆 눈 · 돌갑옷 무사 · 손그림 타일 6칸 · 1층 바닥)도 고침 (`games/tower/art/build.py` 의 `fix` · `HAIR2`). 남은 것:
- 상투·올림 머리 장식은 칸 안에 넣으려고 1px 눌렀다 (생성본도 장식이 낮아지지 않았다)
- 3구역 무늬 바닥(눈 조각 · 반짝이)이 22층에서 아직 자주 보인다
- 1구역 물건 칸 바탕 바닥에 흰 점이 남았다 · 돌갑옷 무사 맞음 칸에 흰 점
- 타일·적은 손그림 구도를 고쳐 그린 것이라 변화가 작다 — 크게 바꾸려면 틀 없이 새로 그린다 (약 400~500 크레딧)

- 2026-11-25 캐릭터 레이어는 64×80 칸(표시 0.5배)의 고전 한국풍 그림으로 바꿨다. 남은 것: 정면 공격 2·3칸이 같은 자세 · 옆모습 공격 1칸 몸이 정면 쪽 · 로비 카드와 엔딩 그림 속 대원은 예전 모습
- 2026-11-27 얼굴 4종(`char/face_0~3.png`: 동글 · 방긋 · 초롱 · 다부진)은 Fable 5.2 손도트로 바꿨다 (`games/tower/art/build.py` 의 `FACE_ART`, 규격 · 주의할 점은 `games/tower/ASSETS.md` 의 "얼굴 손도트"). SpriteCook 으로 다시 그린다면: 64×80 칸 · 눈은 앞 26줄 / 옆 25줄부터 · 맨 아랫점(턱 끝 테두리) 앞 33줄 / 옆 32줄 · 좌우 대칭을 지킬 것. 남은 아쉬움: 걷기 · 공격 칸도 대기 칸 얼굴을 그대로 옮긴 것(표정 변화 없음) · 눈 색이 모두 갈색 · 옆모습 눈이 작다(2×3)
  - 머리 · 옷 레이어에 남아 있던 옛 얼굴 조각(눈 · 눈썹 · 볼 · 턱 선, 옷 속 점)은 `build.py` 의 `HAIR_FACE` · `outfit_clean` 으로 지웠다 (2026-11-27)
  - 턱도 Fable 5.2 손도트로 다시 찍었다 (2026-11-27, `build.py` 의 `JAW_ART` — 몸 레이어 머리의 아래쪽: 앞은 둥근 U, 옆은 뺨에서 턱 끝으로 둥글게. 턱 끝 테두리까지가 머리라 2등신에서도 턱이 닫힌다). SpriteCook 으로 기준 시트(`char2-base.png`)를 다시 그린다면 턱 아래 테두리를 닫고 목 · 옷깃과 떨어뜨릴 것. 남은 아쉬움: 옆모습 이마~뺨 선이 일자 · 귀(옷 레이어)가 좌우로 1px 다르다

### 7. 시아의탑 6~10구역 그림 — 타일 새 8칸 + 테마 5장 · 적 34종 · 투사체 6종 · 엔딩 그림 (필수)
- 지금: Fable 5.2 손그림 (2026-11-25, 6번과 같은 `python games/tower/art/draw.py`). 규격·넣을 곳·확인 방법은 6번과 같다 (`games/tower/ASSETS.md`)
- 타일: 시트 10장 모두 688×16 (43칸). 뒤에 붙은 8칸 — 뇌석 2(돌기둥 + 쇠 갓 / 번개 감김) · 구름 덩이 · 쇠창살 · 거울 2(/ · \) · 짙은 구름 · 받침 위 소원 구슬
  - `tiles-thunder.png` 천둥 마루(먹구름 위 푸른 기와) · `tiles-galaxy.png` 은하 나루(오작교 다리 널 · 은하수) · `tiles-flower.png` 서천 꽃밭(풀밭 · 꽃 울타리 · 연못) · `tiles-storm.png` 칠성 폭풍단(제단 돌 · 북두칠성 · 폭풍 구름) · `tiles-wish.png` 소원의 정상(금빛 바닥 · 옥빛 궁궐 벽 · 금빛 구름) — 색은 `ASSETS.md` 의 6~10구역 항목
- 적 `enemy/<id>.png` (가로 4칸: 걷기 2 · 준비 · 맞음, 오른쪽을 본다. 준비 칸의 모습은 `ASSETS.md`):
  - 6구역: `drumimp` · `thunderbird` · `raincloud` · `flagspirit` · `drum` 16, `thunderGeneral` 24, `noegong` 32
  - 7구역: `magpie` · `starslime` · `starlet` · `weaver` · `comet` 16, `crowKnight` 24, `crowKing` 32 (`crowDecoy` 가 빌려 쓴다)
  - 8구역: `thornhand` · `butterfly` · `beetle` · `fairy` 16, `peacock` 24, `ggotgamgwan` 32
  - 9구역: `stormimp` · `hailjar` · `starshard` · `hawk` 16, `jangseung` 24, `heukryong` 32
  - 10구역: `skysoldier` · `crane` · `lantern` · `jadelion` · `wishlight` 16, `skygeneral` 24, `eodugsini` **48** (192×48, 마지막 보스)
- 투사체 `proj/<이름>.png`: `web` 8×8 · `crowfeather` 10×6 · `pollen` 6×6 · `petal` 8×6 · `storm` 12×12 · `shade` 10×10 (아직 코드가 읽지 않는다 — 연결 방법은 `ASSETS.md`)
- 엔딩 `ending.png` · `ending-bg.png` 120×90: 별 하늘 · 초승달 · 옥빛 궁궐 꼭대기 · 소원 구슬(을 든 대원). 다시 그릴 때는 더 큰 그림(예: 480×360)으로 그려도 된다 — 아직 코드가 읽지 않는다
- 문제: 새 테마 5장은 벽·물·문턱을 같은 틀에 색만 바꿔 그려 구역마다 개성이 약하고, 물건 칸은 1구역 그림 그대로다. 정예 3종(뇌우 장수 · 까마귀 무사 · 천상 장군)은 같은 뼈대의 색·무기 바꾸기, 새 3종(뇌조 · 까치 · 폭풍 매)과 도깨비 3종(북 · 혜성 · 바람)도 같은 뼈대다. 흑룡은 이무기 색 바꾸기. 베틀 거미는 보라색 토큰이 없어 연보라(`--charge-stun-tint`)로 그렸다. 꽃나비 날개가 네모지다
- 넣은 뒤: 6번과 같다

### 8. 시아의탑 칼 레이어 — 허리에 차는 환도 (선택)
- 지금: Fable 5.2 손도트 (2026-11-30, `python games/tower/art/sword.py`). 규격 · 앞뒤 나눔은 `games/tower/ASSETS.md` 의 "칼 레이어"
- 넣을 곳: `games/tower/public/art/char/swordBack_m.png` · `swordBack_f.png` · `sword_m.png` · `sword_f.png` (+ `public/art/manifest.json` 에 이미 적혀 있다). **768×320 (96×80 칸, 가로 8 × 세로 4)** — 몸 · 옷 레이어(64×80 칸)를 칸마다 양옆으로 16px 넓힌 칸이다 (칼 시트의 x = 사람 시트의 x + 16, 같은 자세). 칼만 있고 나머지는 투명. 크기가 다르면 칼이 안 나온다
- 앞/뒤 레이어 규칙: `swordBack` 은 몸 뒤, `sword` 는 몸 · 옷 · 머리 위에 그려진다. 0~4 칸은 칼집째 허리에 (손잡이 = `sword`, 몸 뒤로 넘어가는 칼집 = `swordBack`, 위를 보는 줄은 등에 찬 칼이 통째로 `sword`), 5~7 칸은 손에 쥔 칼 (아래 · 옆 줄 = `sword`, 위를 보는 줄 = `swordBack`). 왼쪽 줄은 오른쪽 줄을 뒤집는다
- 그릴 때: 몸 + 옷 시트를 밑그림으로 주고 칼만 받는다. 실행할 때 2등신으로 바뀌므로(턱 위는 커지고 아래는 세로로 줄어든다) 받은 칼을 그대로 넣으면 꺾이고 굵기가 달라진다 — 바꾼 뒤의 모습으로 받아 `sword.py` 의 `Zone` 셈으로 되돌려 넣을 것. 턱 위는 칸 가운데 64 폭만 남고, 바꾼 뒤 칼이 칸 가장자리에서 1px 넘게 떨어져야 한다 (`sword.py` 의 `check`)
- 아쉬움: 칼집 · 손잡이가 작아 장식이 금빛 점 몇 개뿐 · 옆모습 6번 칸은 손이 칸 끝 가까이라 앞으로 겨눈 칼이 다른 칸보다 조금 짧다(21 → 18) · 아래를 보는 6 · 7번 칸은 몸 자세가 같아 칼 방향만 다르다 · 걷는 칸에서 칼이 흔들리지 않는다

## 완료

- 시아마을 선물 장식물 `gift_cat` — SpriteCook `gemini-nano-banana-2.1` 로 다시 그림 (2026-11-25, asset `5bbada7d-86fb-430b-a62a-45db032af1ed`)
- 시아마을 새 기념물 7종 · 열두 지신 문 3단계 — SpriteCook (2026-11-25, `monE` · `monF` · `jisin` 시트, `games/village/spritecook-assets.json`). 함께 돌격대·핑거 기념물 6종 `monD` 도 그림
- 고양이 얼굴·전신 — SpriteCook 으로 외곽선 굵게·머리 약 62% (2026-11-25, asset `4b3ae64a-9a50-48a2-9451-e0fc5d5f42ef`)
- 시아핑거 고양이 `h-cat` · `cut-cat` — `gemini-3.1-flash-image` 로 다시 그림 (2026-11-25, `games/finger/spritecook-assets.json`)
- 시아탱크 고양이 탱크 — 귀 둘 + 금관, `tankArt.json` cx 다시 잼 (2026-11-25, asset `fa2aad45-0196-457d-a9b9-86ade525ac03`)
- 시아의탑 1~5구역 그림 전부 (캐릭터 레이어 18 · 타일 5장 · 적 32 · 구슬 16 · 로비 카드) — SpriteCook `gemini-nano-banana-2.1` (2026-11-25, 남은 손볼 거리는 6번)
