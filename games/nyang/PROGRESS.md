# 시아집사 진행 상황 (인계 문서)

PRD: `PRD.md`. 지금 끝난 것: **13장 1단계(서버 규칙) · 2단계(입양 · 방 · 밥/물/똥/쓰다듬기) · 3단계(놀아 주기 · 츄르 · 빗질 · 친밀도 행동 · 선물 · 시간대 행동 · 마중 · 행동 도감 기록) · 4단계(베란다 정원 · 상점 · 보관함 · 엽전 경제 · SpriteCook 방/물건/식물/츄르 그림) · 5단계(꾸미기 · 가구 쓰기 · 추가 입양 · 여러 마리 · 앨범 · 행동 도감) · 6단계(소리 · 집사 랭킹 · SIA-WORLD 연결)**. 디자인 손질 · 서버/화면 검사 반영 끝 (2026-11-27, 아래 '배포 전 손질'). 남은 것: push (게임은 닫힌 채로 시작).
dev 포트 **5303** (`npm run dev`, 폰은 `npm run dev -- --host` → `http://<PC의 IP>:5303/games/nyang/?local=1`).

## 파일 구조

| 파일 | 하는 일 |
|---|---|
| `src/data/balance.ts` | 모든 수치: `CONST` · `LOVE_NEED` · `CAT_NEED` · 성격 5종 `PERSONALITIES` · 털 색 `COLORS` · 사료 `FOODS` · `SPOTS` · `kstDay` · `mix` · `shelterKittens` · 이름 규칙 (147 부터 SQL 사본 없음 — 구경 · 칭찬 값만 SQL 에 있다) |
| `src/data/poses.gen.ts` | `art/build.py` 가 만든 자세 그림 크기 · 발 기준점 (츄르 핥기 `lick-0~7` 포함, 손으로 고치지 않는다) |
| `src/data/world.gen.ts` | `art/build.py` 가 만든 방 · 베란다 · 물건 그림 크기(`WORLD_ART`) · 창 유리 자리(`WINDOW_GLASS`) · 베란다 선반 자리(`VERANDA`) |
| `src/game/rules.ts` | 순수 규칙 (시각 t 는 인자, 초 단위 정수). SQL RPC 와 1:1 |
| `src/game/recolor.ts` | 털 픽셀만 목표 색으로 (순수 함수, `tests/recolor.test.ts`) |
| `src/net/api.ts` | `NyangApi` — 서버(Supabase RPC) / 로컬(`?local=1`, rules.ts + localStorage `siaNyang:local`) 두 구현, `errorText` |
| `src/net/world.ts` | 공용 shared 모듈 런타임 로드 (auth · supabase · sound · 랭킹 창 `openWorldRanking` · 접속 인원 `enterLobby` = `nyang-lobby`) |
| `src/ui/room.ts` | 방 화면 (4단계: 무대 `.stage > .slide` 안에 방 · 베란다를 나란히 두고 옆으로 밀기/🌱 단추로 이동, 벽 · 바닥 · 창 그림 층, 창밖 시간대 풍경, 그림 물건, 사료 봉투 누르기 = 사료 바꾸기, 약 간식 단추, 요약 카드에 수확 가능 · 배치 · 상태 그리기 · 밥 끌기 · 물 · 화장실 확대 · 쓰다듬기 · 정보 창(놀이 · 츄르 · 빗질 고르기) · 선물 줍기 · 바닥 누르면 따라오기 · 설정 · 요약 카드 · 문 앞 마중). 고양이마다 `CatView`(여러 마리 구조, 돌보기 물건은 첫 고양이 것) |
| `src/ui/ctx.ts` | 방 화면 공용 자리 `RoomCtx`(api · 상태 · 좌표 · 물건 · `saw`(도감) · `tray`(아래 띠 바꾸기) · `walkTo`) · `CatView` |
| `src/ui/behavior.ts` | 5단계: 가구 쓰기(캣타워 두 번 폴짝 → 꼭대기 · 숨숨집 쏙(구멍에 눈 반짝) · 방석/쿠션/바구니에서 자기 · 스크래처 긁기 · 책상 컵 떨어뜨리기 · 꽃병 냄새 · 러그 식빵) · 고양이끼리(서로 그루밍 = 혀 낼름 칸 · 꼭 붙어 자기 · 잡기 놀이) — 연출은 `hold/mine/release` 표(token)로 잡고, 쓰다듬기 · 밥 주기가 끼어들면 놓아준다 · `devAct`(개발용). 고양이 머리 `think`: 아픔(재채기) → 밥/물/화장실 → 심심함(등 돌린 식빵, 상자 있으면 상자 속) → 밤엔 80% 잠(10단계면 집사 옆) → 시간대별 비율로 행동 고르기(`PICKS`). `follow`(바닥 누르기, 4단계부터) |
| `src/ui/path.ts` | 바닥 길 찾기(순수 함수, `tests/path.test.ts`): 40 × 26 격자에 가구 발자리(`deco.ts` `furnFoot`) · 그릇 줄 · 화장실을 막힌 칸, 밥 자리 앞을 피하는 칸(걸음 값 4배)으로 두고 A* → 줄 당기기 경유점. 가구 안에서 출발하면 밖으로 나가고, 가구를 쓰러 가면 앞 칸까지 돌아가 마지막에 들어간다(`enter`, 바닥 누르기 따라오기는 앞에서 멈춤). 못 가면 가장 가까운 닿는 칸. `CatActor.planner` 가 걷기를 시작할 때 `via` 를 채운다(room.ts). 고양이끼리는 막힘이 아니다 |
| `src/ui/play.ts` | 놀아 주기 미니게임 30초 (낚싯대 · 레이저 · 공 · 상자), 잡은 수를 서버 상한 안에서만 센다 |
| `src/ui/treats.ts` | 츄르(달려와 조르기 → 누르고 있는 동안 짜기 · 핥기 → 입맛 다시기 · 하트) · 빗질(빗을 끌어 등 쓸기 → 털 뭉치) · 하루 다 먹었으면 고개 돌리기 |
| `src/ui/cat.ts` | `CatActor` — 자세 그림 + 코드 움직임(숨쉬기 · 깜빡임 · 걷기 통통 · 좌우 뒤집기), `Act`(idle · walk(then, arrive) · pose(ms, face) · pet · hold), 말풍선, `spotAt`(쓰다듬는 곳). 3단계: 얼굴 연출 `setFx`(sparkle 눈 반짝 · lick 혀 낼름 · smack 입맛 다시기 — `FACE` 표의 눈 · 입 자리, 정면 그림 beg · sit · sit-blink 만) · `mouthPoint` · `wiggle`(엉덩이 실룩) · `lift`(점프 높이) · `sink`(상자 속으로 가라앉고 바닥 아래는 clip-path 로 자름) · `perky`(꼬리 세우고 통통) |
| `src/ui/catart.ts` | **자세 → 그림 표 `POSE_IMAGE`** · `catArt(color, art, pattern)` 색×자세 캐시(objectURL) · `patternLayer`(무늬 층 자리, 지금은 빈 함수) |
| `src/ui/adopt.ts` | 입양 화면 (보호소 6마리 = 털 색 6 × 그날 성격) |
| `src/ui/props.ts` | 임시 SVG 물건 (밥그릇 · 물그릇 · 화장실 · 봉투 · 삽 · 방석 · 담요 · 3단계: 깃털 · 털실 공 · 상자 · 탁자 + 컵 · 츄르(맛 색) · 빗 · 선물 4종) |
| `src/ui/common.ts` | 소리 `sfx` · 진동 `buzz`(설정 `siaNyang:vibe`) · `toast` · `josa` · `floatAt` |
| `src/ui/gallery.ts` | 개발용 `?local=1&gallery=1`: 털 색 × 자세 전부 (핥기 8칸 포함) |
| `src/ui/art.ts` | 4단계: SpriteCook 그림 `worldUrl` · `artImg(이름, 대신 쓸 코드 그림)`(못 불러오면 SVG 로 바뀜) · `bgLayer`(배경 층, 실패하면 투명 → 아래 코드 배경) · 전체 주소로 만든다 |
| `src/ui/veranda.ts` | 4단계 베란다: 선반 2단 화분(4~12칸) · 빈 화분 → 씨앗 고르기 · 물뿌리개 끌어 기울이기(주둥이가 화분 위 0.65초 → `waterPot`) · 다 자라면 반짝 → 눌러 수확 · 칸 늘리기(＋) · 고양이가 가끔 따라와 냄새 맡기/나비 쫓기 |
| `src/ui/deco.ts` | 5단계 꾸미기: `Furnishing`(배치 → 가구 그림 el · 자리, 격자 칸 → 바닥 발 자리 `cellAt`, 벽 격자) · `applyStyles`(방 `data-wall/floor/window` → style.css 의 CSS 무늬) · `chooseVase`(꽃병 꽂기) · `openDeco`(격자 그리기 · 띠의 가구 끌어 놓기 · 놓인 가구 옮기기 · 아래 띠로 끌어 치우기 · 벽지/바닥/창문 탭 — 없는 것은 두 번 눌러 바로 사기 → [저장] = `nyang_place`) |
| `src/ui/album.ts` | 5단계 앨범(사진 다시 그리기 `photoHtml`: 찍은 시각의 하늘 + 바닥 + 자세 그림 · 같이 찍힌 고양이) · 크게 보기 · 지우기(두 번) · 행동 도감(모든 고양이가 본 것의 합, 못 본 것은 같은 자세의 까만 그림자 · 친밀도가 모자라면 'n단계') · `flash` |
| `src/ui/shop.ts` | 4단계 상점 · 보관함: 탭(사료 · 간식 · 츄르 · 씨앗 · 장난감 · 가구 · 보관함), 해피코인은 두 번 눌러야 삼, 보관함에서 팔기 · 고양이에게 주기(캣그라스/캣닢) · 보름달 등 바꾸기 |
| `art/build.py` | `art/spritecook/poses/*.png` + `assets.json`(foot · scale) → `public/art/cat/<자세>.png`(같은 배율 · 여백) + `poses.gen.ts` |
| `scripts/pace.ts` · `pg-expect.ts` · `pg-action-check.ts` | 친밀도 곡선 · PGlite 대조 (새 길, 147 까지) — `sqlrows.ts` · `pg-check.mjs` 는 147 에서 지움 |

## 상태 모델 (rules.ts ↔ 123_nyang.sql)

> 기록용: 아래 표의 SQL 쪽(`_nyang_settle` · `_nyang_care` · 옛 RPC …)은 137 에서 Edge Function `nyang-action` 으로 바뀌고 147 에서 지웠다. 지금 규칙은 `_shared/nyang/rules.ts` 한 벌뿐이다.

상태 4가지는 저장하지 않고 '마지막으로 돌본 기록'에서 계산한다 (0~10000):
배부름 `lin(fedAmount, fedAt, full_sec)` · 목마름 `lin(10000, waterAt, water_sec)`(waterAt+12h 면 상함) · 청결 `(4 − 똥) × 2500`, 똥 = `min(4, poopBase + ⌊(t−poopAt)/poop_sec⌋)` · 기분 `lin(moodVal, moodAt, mood_sec)`.
친밀도(1초 = 1점, 네 상태 모두 ≥ 5000 이고 안 아플 때) · 감기(바닥 28h, 나은 뒤에는 나은 때부터 다시) · 나음(cureAt)은 `settle`(SQL `_nyang_settle`)이 `calcAt` 부터 한 번에 반영 — 몇 번에 나눠 불러도 같다.

| rules.ts | SQL |
|---|---|
| `lin` · `linHalfAt` · `linZeroAt` | `_nyang_lin` · `_nyang_half_at` · `_nyang_zero_at` |
| `levelsOf` (화면용) | `_nyang_levels` |
| `settle` · `goodUntil` · `floorSince` | `_nyang_settle` |
| `loveLevel` · `spotKind` | `_nyang_level` · `_nyang_spot_kind` |
| `care`(하루 첫 돌보기 엽전 · 해피코인 하루 5) · `payLocal` | `_nyang_care` · `_nyang_pay` (`_grant_sia_coin(user,'nyang','care:<n>')`, 15초 간격으로 못 주면 `sia_due` 에 두고 다음 요청 때) |
| 5단계 `place` · `vase` · `photo` · `deletePhoto` · `ownsFurniture` · `ownsStyle` | `nyang_place(p_layout)` · `nyang_vase(p_flower)` · `nyang_photo(p_slot, p_behavior, p_pose, p_face, p_mate, p_mate_pose)` · `nyang_photo_delete(p_id)` · `_nyang_owns_furniture` · `_nyang_owns_style` |
| `visit` · `adopt` · `feed` · `water` · `clean` · `pet` · `cure` | `nyang_state(p_entry)` · `nyang_adopt` · `nyang_feed` · `nyang_water` · `nyang_clean` · `nyang_pet` · `nyang_cure` |
| `playStart` · `play` | `nyang_play_start(p_slot, p_toy)` · `nyang_play(p_slot, p_catches)` |
| `brush` · `churu` | `nyang_brush(p_slot)` · `nyang_churu(p_slot, p_flavor)` |
| `rollPresent`(visit 안) · `gift` | `_nyang_roll_present`(nyang_state 안, entry 일 때) · `nyang_gift(p_slot)` |
| `seen` | `nyang_seen(p_slot, p_behavior)` |
| `itemCount` · `addItem` · `hasToy` | `_nyang_item` · `_nyang_add_item` · `_nyang_has_toy` |
| 4단계 `topLevel` · `potGrown` | `_nyang_top_level` · `_nyang_pot_grown` |
| `plant` · `waterPot` · `harvest` · `expandPots` | `nyang_plant(p_pot, p_seed)` · `nyang_water_pot(p_pot)` · `nyang_harvest(p_pot)` · `nyang_expand_pots()` |
| `buy` · `sell` · `exchange` · `treat` | `nyang_buy(p_item, p_n)` · `nyang_sell(p_item, p_n)` · `nyang_exchange(p_id)` · `nyang_treat(p_slot, p_kind)` |
| `feed`(상점 사료면 보관함 `food:<id>` 하나 + 기분) | `nyang_feed` (다시 정의) |

거절 글자(`RuleError` = SQL `raise exception`): `bad color` · `bad personality` · `bad name` · `no room` · `no cat` · `bad food` · `bowl full` · `water fresh` · `no poop` · `bad spot` · `too soon` · `bad cure` · `not sick` · `already curing` · `need care` · `need login` · 3단계: `bad toy` · `no toy` · `no play` · `brushed today` · `bad flavor` · `churu full` · `no churu` · `no present` · `bad behavior` · `too early` · `no medicine` · 4단계: `no food` · `bad seed` · `bad pot` · `pot busy` · `no seed` · `no plant` · `pot ready` · `pot wet` · `not ready` · `max pots` · `no coins` · `not enough coin`(_spend_sia_coin) · `bad item` · `bad amount` · `locked` · `have it` · `no item` · `bad treat` · `treat full` · 5단계: `bad layout` · `not owned` · `bad flower` · `no vase` · `bad pose` · `album full` · `no photo`.

**5단계 규칙 (꾸미기 · 앨범 · 추가 입양)**
- 방 배치 `nyang_profiles.layout` = `{ items: [{id, x, y}], wall, floor, window, vase? }` (한 번도 저장 안 했으면 `{}` → 기본 배치 `DEFAULT_ITEMS` 중 가진 것). 바닥 격자 8 × 5(`grid_cols/rows`, x 0 = 왼쪽, y 0 = 벽 쪽), 벽 격자 8 × 2. 가구 `FURNITURE`(`_nyang_furniture`: 바닥/벽 · 칸 수). 막힌 칸 `BLOCKED`(`_nyang_ids('blocked')`, 'f<x>_<y>' · 'w<x>_<y>'): 밥 자리 = 바닥 0~2열 × 2~3줄, 화장실 = 4~5열 × 0줄, 벽은 창(2~5열) · 문(6~7열) → 벽 가구는 창 왼쪽 2칸 × 2줄. `nyang_place` 는 가구마다 (모양 → 모르는/두 번 'bad layout' → 없는 것 'not owned' → 격자 밖 · 겹침 'bad layout') 순서로, 그다음 wall · floor · window (없거나 null 이면 기본, 종류가 다르면 'bad layout', 없으면 'not owned'). 꽃병의 꽃은 그대로 둔다. 책상 · 방석은 처음부터, 상자는 장난감 상자가 있으면.
- 벽지 · 바닥 · 창문 `STYLES`(`_nyang_styles`): 기본 3개 + 엽전으로 사는 12개(상점 탭 '벽지·바닥' = `style:<id>`, 보관함에 1). 그림 없이 CSS(`style.css` 의 `[data-wall]` · `[data-floor]` · `[data-window]` — 색은 기존 값만: 룰렛 계절 색 · 팡팡 밤하늘 · 크림).
- 꽃병 `nyang_vase('sunflower' | 'rose' | '')`: 보관함의 꽃 하나를 쓴다 (빼면 사라짐). 꾸미기 밖에서 꽃병을 눌러도 된다.
- 사진 `nyang_photo`: 고양이 · 행동(`_nyang_behaviors`, 단계 확인) · 자세(`POSE_IDS` = `_nyang_ids('poses')`) · 방향(음수면 -1) · 같이 찍힌 고양이(0 = 없음, 자기 자신이면 'no cat') → `nyang_album`(user_id, id = `photo_seq`) 에 이름 · 털 색을 그때 것으로. 사람마다 `album_max` 60장('album full'), 지우면 다시. 처음 본 행동이면 그 고양이 `seen` 에도 (added). 상태 JSON 에 `album`(번호 순) · `profile.layout` · `profile.photoSeq`.
- 추가 입양은 1단계부터 서버에 있었다(`nyang_adopt`, `CAT_NEED` 4 · 6 · 8 — 2026-12-18 에 4 · 7 · 10 에서). 화면: 조건이 되면 방 오른쪽 위에 🐱 입양 단추 → 보호소(← 집으로) → 새 고양이와 함께 방을 다시 연다(`main.ts` `openRoom`).

**4단계 규칙 (정원 · 상점)**
- 화분: `nyang_profiles.pots`(4~12) 칸, `nyang_pots` 는 **심은 화분만** 줄이 있다(수확하면 지움). 자란 시간 = `min(grow_sec, grown + clamp(t − water_at, 0, water_sec))` — 물을 준 뒤 water_sec 동안만 자라고 마르면 멈춘다(시들지 않음). 물은 물이 남아 있으면 못 준다(`pot wet`), 다 자랐으면 `pot ready`. 그림 단계 = 다 자람 3, 아니면 ⌊자란/전체 × 3⌋. 심기 · 물 · 수확도 '하루 첫 돌보기 엽전'을 준다(해피코인은 아님).
- 씨앗은 '내 고양이 중 가장 높은 친밀도 단계'(`topLevel`, 저장된 love 기준)로 열린다. 선물로 받은 씨앗은 단계와 상관없이 심을 수 있다.
- 상점 `SHOP`(`_nyang_shop`): 엽전 · 해피코인 · 한 번에 받는 수(give) · 하나만(once: 장난감 · 가구) · 단계. 해피코인은 `_spend_sia_coin(me, sia×n, 'nyang', 'buy:<buy_seq+1>')`, `buy_seq` 는 해피코인으로 살 때만 오른다. 가구는 `furniture` 배열에 (`furniture:` 를 뗀 id).
- 기본 사료는 공짜 · 무제한(보관함을 쓰지 않음) — 엽전이 0 이어도 밥은 언제나. 참치 · 고급 사료는 5그릇 묶음, 먹으면 기분 +1500 / +3000.
- 팔기 `SELL`(`_nyang_sell`): 꽃 · 풀(보름달꽃 제외) · 털 뭉치(2). 바꾸기 `EXCHANGES`: 보름달꽃 3 → 보름달 등(하나만).
- 풀 주기 `treat`: 캣그라스(기분 +5000 · 친밀도 +1000) · 캣닢(+8000 · +2000, `nip_at` → 화면은 10분 동안 우다다 `behavior.ts`), 고양이마다 하루 2번(`treat_day`/`treat_n`). 아플 때는 친밀도 0.

**3단계 규칙**
- 보관함 `nyang_profiles.items` = `{ 'toy:laser' · 'churu:tuna' · 'seed:daisy' · 'fur' · 'medicine' … : 개수 }` (0 개 이하가 되면 열쇠를 지운다). 가구는 `furniture`(id 배열). 상점(4단계)은 여기에 더하기만 하면 된다.
- 놀아 주기: `nyang_play_start` 가 `play_at` · `play_toy` 를 적고, `nyang_play` 가 잡은 수를 `min(보낸 수, 15, ⌊(지금 − 시작)/2초⌋)` 로 센다 (180초 지나면 `no play`). 잡을 때마다 기분 +700(좋아하는 장난감 +1000), 친밀도 +1200(+1600), 친밀도는 고양이마다 하루 24000 까지. 아플 때는 기분 절반 · 친밀도 0. 낚싯대는 처음부터, 나머지는 `toy:<id>` 가 있어야.
- 빗질: 고양이마다 한국 날짜 하루 한 번, 기분 +3000 · 친밀도 +12000 · 털 뭉치(`fur`) 2~4 (`mix(day*4+slot, 5)`).
- 츄르: 고양이마다 하루 2개, `churu:<맛>` 하나를 쓴다. 기분 +6000(좋아하는 맛 +8000) · 친밀도 +2500(+3500). 아플 때 주면 친밀도 없이 바로 낫기 시작(`cure_at = t + 2h`, cured). 첫 고양이를 입양하면 그 고양이가 좋아하는 맛 3개(`start_churu`).
- 감기 약 간식: `nyang_cure(slot, 'medicine')` — 보관함 `medicine` 하나, 네 상태를 채우지 않아도 된다 (상점 4단계에서 팔면 된다).
- 선물: `nyang_state(true)` 때 고양이마다, 지난번에 굴린 때(`present_at`, 입양 때 = 입양 시각)에서 4시간이 지났고 바닥에 선물이 없고 안 아프면 한 번 굴린다(`pseq` 증가). 확률 20% + 단계 × 6% (1단계 26% · 10단계 80%). 엽전 55%(5 + 단계×2 + 0~10) · 씨앗 25%(데이지 · 캣그라스 · 해바라기 1~2개) · 장난감 15%(없는 것만, 다 있으면 엽전) · 가구 5%(발바닥 러그 · 생선 쿠션 · 털실 바구니 중 없는 것만, 다 있으면 엽전). `present` jsonb 로 바닥에 두고 `nyang_gift` 로 줍는다.
- 행동 도감: `nyang_seen` 이 `seen` jsonb 배열에 처음 본 행동 id 를 더한다 (`_nyang_behaviors()` = `BEHAVIORS`, 단계가 모자라면 `too early`). 화면은 행동을 시작할 때 `ctx.saw` 로 한 번만 부른다 (앨범 · 도감 화면은 5단계).
해피코인 = '필요한 돌보기' = 상태가 절반 아래 → 절반 이상으로 돌아오게 한 것 (똥은 3개 → 2개가 되는 한 번).

## 마이그레이션 `supabase/migrations/123_nyang.sql` (아직 push 안 함 — 뒤 단계 함수도 이 파일에 이어서 쓴다)

> 기록용: 여기 적힌 내부 함수 · 옛 RPC 는 147 에서 지웠다 (남은 것은 아래 '2026-12-02 예전 RPC 지우기').

- 표: `nyang_profiles`(엽전 coins, items · furniture · layout jsonb 는 4·5단계용, visit_at, bonus_day, care_days, sia_*), `nyang_cats`(user_id+slot 키, color, **pattern(나중 무늬, 지금 null)**, 돌보기 기록, love, love_at(랭킹용 예약), sick_at/cure_at, pet_*, seen jsonb(도감 예약)), `nyang_pots`(4단계), `nyang_album`(5단계). 모두 RLS + revoke, 직접 쓰기 없음.
- 내부: `_nyang_const` · `_nyang_table` · `_nyang_ids`(colors · spots · toys · free_toys · churus · present_*) · `_nyang_personalities` · `_nyang_foods` · `_nyang_behaviors` · `_nyang_item` · `_nyang_add_item` · `_nyang_has_toy` · `_nyang_roll_present` · `_nyang_now`(서버 시각, 이것만 씀) · `_nyang_day` · `_nyang_mix` · `_nyang_lin/_half_at/_zero_at` · `_nyang_levels` · `_nyang_settle` · `_nyang_level` · `_nyang_spot_kind` · `_nyang_me`(프로필 만들고 잠금) · `_nyang_cat`(잠그고 settle) · `_nyang_save` · `_nyang_pay` · `_nyang_care` · `_nyang_json`.
- 화면용(authenticated): `nyang_state` · `nyang_adopt` · `nyang_feed` · `nyang_water` · `nyang_clean` · `nyang_pet` · `nyang_cure` · `nyang_play_start` · `nyang_play` · `nyang_brush` · `nyang_churu` · `nyang_gift` · `nyang_seen` · 4단계 `nyang_plant` · `nyang_water_pot` · `nyang_harvest` · `nyang_expand_pots` · `nyang_buy` · `nyang_sell` · `nyang_exchange` · `nyang_treat`. `game_open:nyang` = false.
- 5단계: 표 `nyang_album` 을 다시 정의(사진 번호 · 이름 · 털 색 · 자세 · 방향 · 같이 찍힌 고양이 — 아직 push 전이라 같은 파일에서 고쳤다), `nyang_profiles.photo_seq`, `_nyang_const` 에 grid · wall · album_max, `_nyang_ids` 에 poses · base_furniture · base_styles · blocked · vase_flowers, `_nyang_behaviors` 에 8줄, `_nyang_shop` 에 style 12줄, 새 데이터 함수 `_nyang_furniture` · `_nyang_styles`, `_nyang_json` 에 layout · photoSeq · album.
- 4단계: 표 `nyang_pots` 를 다시 정의(plant · planted_at not null, `calc_at` 없앰 — 아직 push 전이라 같은 파일에서 고쳤다), `nyang_profiles.pots` · `buy_seq`, `nyang_cats.treat_day` · `treat_n` · `nip_at`, `_nyang_foods` 에 mood · pack 열, 새 데이터 함수 `_nyang_plants` · `_nyang_shop` · `_nyang_sell` · `_nyang_exchanges` · `_nyang_treats`, `_nyang_table('pot_prices')`, `_nyang_json` 에 `pots` 배열 · profile.pots/buySeq · 고양이 treat 열.
- 3단계에서 표에 더한 열: `nyang_profiles.pseq` · `nyang_cats.play_at/play_toy/play_day/play_love/brush_day/churu_day/churu_n/present_at/present` (`seen` 은 1단계부터 있던 열을 쓴다).
- 잠금 순서: nyang_profiles → nyang_cats → wallets. 새 RPC 는 `_nyang_me()` → `_nyang_cat()` → 바꾸고 `_nyang_save` → `_nyang_care` → `_nyang_pay` → `_nyang_json` 순서를 따른다.
- **PL/pgSQL 함정**: `if … < case when … then … end then` 은 IF 가 CASE 안의 `then` 에서 끊겨 문법 오류 — 변수로 빼라. 변수 이름이 열 이름(`seq` 등)과 같으면 ambiguous.

## 6단계: SIA-WORLD 연결 · 집사 랭킹 · 소리 (2026-11-27)

- 로비: `shared/games.js` 에 `nyang`(카드 `shared/images/card-nyang.png`, 기본 닫힘 — `game_open:nyang` = false 는 123 끝에). 닫힌 게임 막기 · 한 계정 한 접속(user_sessions)은 `requireLogin()` 이 한다. 방 위 띠 `← HAPPY WORLD` 로 로비.
- 접속 인원: `shared/presence.js` `GAME_CHANNELS.nyang = ['nyang-lobby']`, `main.ts` 가 로그인 뒤 `enterLobby` (정원이 차면 안내 후 들어가지 않는다). 로컬 모드는 하지 않는다.
- 배포: `deploy.yml` 에 캐시 경로 · 테스트 · 빌드 · 사이트 복사는 `scripts/assemble-site.sh` · 스모크 테스트 목록 `e2e/tests/games.ts`. PWA head 블록은 index.html 에 원래 있다 (`tests/sql.test.ts` 'HAPPY WORLD 연결' 이 모두 확인).
- **집사 랭킹**: 뷰 `nyang_ranking` (123 의 6절) = 고양이들의 `love` 합 → `nyang_profiles.care_days`(하루 첫 돌보기를 한 날 수) → 먼저 달성한 순(`max(nyang_cats.love_at)` 이른 순) → user_id. 친밀도 합 0 · 관리자(`profiles.is_admin`, 120 과 같다)는 뺀다. `love_at` 은 `_nyang_save` 가 친밀도가 오를 때 `_nyang_now()` 로 적는다 (기기 규칙에는 없는 서버 전용 열). 친밀도는 들러서 settle 된 만큼만 저장되므로 '마지막으로 들른 때까지'의 값이다. 다른 게임처럼 RPC 가 아니라 뷰(`select` 권한 anon · authenticated)로 두고 `shared/ranking-dialog.js` 의 `getNyangRanking` 이 상위 100명 + 내 줄을 읽는다.
- 랭킹 창: 탭 `🐱 시아집사` (`TAB_ORDER` 에서 card 앞 — card 는 마지막이어야 한다는 card 테스트가 있다), 줄마다 💗 친밀도 합 · n마리 · 돌본 날 n일 · 달성 날짜, 내 순위 줄. 게임 안에서는 위 띠 🏆(로그인했을 때만)로 이 탭을 바로 연다. 해피코인 기록 게임 id 가 `nyang` 이라 `my_play_counts()` 탭 정렬에 그대로 잡힌다 (`PLAY_TAB` 필요 없음).
- 소리: PRD 11장 목록 중 없던 물뿌리개(`nyangSprinkle`) · 수확(`nyangHarvest`) · 엽전(`nyangCoin`)을 `shared/sound.js` 에 ZzFX 로 더했다 (나머지는 3단계에 넣은 `nyangPour` · `nyangWater` · `nyangScoop` · `nyangPurr` · `nyangMeow`(상태마다 rate) · `nyangLick` · `nyangSwish`). 해피코인을 받을 때는 공용 `coin` 그대로. `tests/sound.test.ts` 가 화면이 부르는 소리 이름이 모두 있는지 본다.
- 배경음: 방 `main.mp3` · 밤 `boss.mp3` (`playBgm('nyang', …)`, 파일 없으면 조용히). 방을 열기 전에 소리 모듈을 기다리게 고쳤다 (전에는 첫 화면에서 배경음이 안 나올 수 있었다). ⚙️ 는 공용 `openSoundSettings()` 와 같은 두 줄(🎵 배경음 `setBgmOn` · 🔊 효과음 `setMuted`)에 📳 진동 줄을 더한 자기 창이다 (CLAUDE.md 의 '같은 두 줄을 가진 자기 창' 예외에 적었다).

## 검사

- `npm test`: `rules.test.ts`(시간 계산 · 친밀도 · 쓰다듬기 · 돌보기 · 감기 · 입양) · `sql.test.ts`(147 뒤: 남은 SQL — 구경 · 칭찬 값 · 돈 · 권한 · 랭킹 뷰, 새 마이그레이션이 함수를 다시 정의하면 `FILES` 에 더한다) · `balance.test.ts`(수치끼리 맞는지) · `recolor.test.ts`.
- PGlite (저장소 밖에 설치): `npx vite-node scripts/pg-expect.ts > <pg>/nyang-expect.json && node scripts/pg-check.mjs <pg>` — 001~123 적용 후 권한 · `game_open` · **1600단계를 기기 규칙과 대조 + 마지막 `rank` 단계(집사 랭킹 줄 = 기기 규칙의 친밀도 합 · 고양이 수 · 돌본 날 · 친밀도가 마지막으로 오른 시각, 로그인 안 해도 읽기, 관리자 빠짐)(확인 3335개 모두 통과 — 5단계 꾸미기 무작위 배치 160번 · 꽃병 · 셋째/넷째 입양 · 사진 90번 · 지우기 · 약 간식으로 나은 뒤 다시 감기 · anon 실행 권한 없음 포함, 2026-11-27)**. 엽전 · 해피코인 잔액은 `setcoins` · `setsia` 단계로 SQL 에서 맞추고, 끝에 `sia_coin_spends`('nyang') 수 = `buy_seq` 를 본다. 보관함은 `setitem` 단계로 SQL 에서 맞춘다. `_nyang_now()` 를 설정 값 `nyang.now` 로 바꿔 시각을 맞춘다. 새 RPC 는 `pg-expect.ts` 의 순서와 `pg-check.mjs` 의 `CALL` 에 더한다.
- `npm run pace`: 성격 5종 × 하루 1 · 2 · 3번 × 츄르 0 · 2개(1번은 0 · 1개). 들를 때마다 밥 · 물 · 똥 · 놀이 한 판(낚싯대 10마리) · 쓰다듬기 3번, 하루 한 번 빗질. 들르는 시각은 정해진 무작위로 흔든다(하루 1번은 8~23시 아무 때, 2 · 3번은 ±1.5시간). 감기는 무작위 3가지의 합.
  4단계부터 정원도 돌린다: 들를 때마다 수확 → 모두 팔기 → '하루 들르는 횟수 안에 다 자랄 수 있는 것' 중 이익이 큰 씨앗을 사서 심기 → 물, 엽전이 '다음 칸 값 + 씨앗 값'보다 많으면 화분을 늘린다.
  **엽전 (2026-11-27, 얌전이)**: 하루 2번 — 7일 175냥 · 7칸 / 14일 10칸 / 30일 12칸 · 4천냥, 이후 하루 약 300냥이 쌓임. 하루 3번 — 14일에 12칸. 하루 1번 — 30일 10칸 · 60일 12칸(하루 약 55~80냥). 장난감 · 가구(합 약 920냥 + 해피코인 60)는 하루 2번이면 3주 안팎에 모두 살 수 있다.
  **엽전 조정 (2026-12-02, "화분 수입은 쥐꼬리, 살 건 비싸다" 의견)**: 초반 꽃 판 값 데이지 8→12 · 캣그라스 7→10 · 해바라기 24→32 · 캣닢 32→40 (장미 50 그대로), 하루 첫 돌보기 20→40냥, 숨숨집 200→150 · 캣타워 400→300. pace(얌전이): 하루 1번 — 7일 141냥 · 7칸 / 30일 12칸 · 570냥 / 하루 2번 — 7일 400냥 · 8칸 / 14일 12칸 / 30일 약 6천냥.
  **추가 입양 (5단계에 출력 추가, 첫 고양이 Lv4 · 7 · 10)**: 하루 2번 — 둘째 7일 · 셋째 24~25일 · 넷째 62~66일 / 하루 3번 — 6 · 20~22 · 53~56일 / 하루 1번 — 11~12 · 38~46 · 101~117일 (츄르 2개면 며칠씩 빠름).
  **2026-11-27 결과 (LOVE_NEED 합 4,140,000)**: 10단계 — 하루 2번 62~66일(츄르 2개면 57~59일) · 하루 3번 53~56일(츄르 2개면 48~52일) · 하루 1번 101~117일. 감기 — 하루 1번 94번/1800일(약 19일에 한 번) · 하루 2 · 3번 0번.

## 로컬 모드 · 개발 설정 (localhost / dev 서버만)

`?local=1` 로그인 없이, rules.ts 로 기기 안에서. `&time=10` 시간 10배(저장된 시계를 이어 받아 다시 잰다) · `&skip=6h`(s · m · h · d, 한 번만 — 주소에서 지운다) · `&love=7` 첫 고양이 친밀도 7단계로(한 번) · `&reset=1` 처음부터 · `&gallery=1` 털 색 × 자세 그림 · 3단계: `&toys=1` 장난감 모두 · `&churu=5` 맛마다 츄르 5개 더 · `&gift=1` 첫 고양이가 선물을 물어 온 것처럼 (모두 한 번). 마중은 `&skip=7h`. 4단계: `&coins=500` 엽전 더 · `&sia=50` 해피코인 더 · `&seeds=3` 씨앗 종류마다 3개 더 (모두 한 번). 정원은 `&skip=65m` 처럼 시간을 넘겨 확인. 5단계: `&furn=1` 가구 모두 + 상자 + 해바라기 · 장미 3송이 · `&cats=4` 그 수까지 바로 입양(첫 고양이 친밀도를 올린다) · 입양 단추는 `&love=4` 로. 콘솔 `__nyang.act(slot, 'tower' | 'hide' | 'scratch' | 'knock' | 'groom' | 'cuddle' | 'chase' | 'zoomies' …)` 로 행동을 바로 시킨다.

## 그림

- 자세 그림 13장(`art/spritecook/poses/`, assets.json 의 foot · scale) → `python art/build.py` → `public/art/cat/`. 모든 자세가 같은 배율이라 화면 배율 하나(`cat.floor.scale`)로 그리고 foot 을 바닥 점에 둔다. `jump` 는 anchor `air` (40px 띄움).
- 게임 속 자세 → 그림: `src/ui/catart.ts` 의 `POSE_IMAGE` (sit · blink · walk1/2 · loaf · sleep · eat · drink(=eat) · stretch · pounce · jump · beg · knead · belly). 새 자세 그림이 오면 assets.json 에 넣고 build.py → 이 표에 한 줄.
- 털 색: `recolorFur` — 털(불투명 · min>185 · r−b<14)을 목표색 × (원래색/흰털)로, 작고(220px 미만) 둘레 70% 이상이 어두운 털 덩어리(눈 반짝임)는 그대로, 털 옆 2px 경계는 밝기로 섞인 정도만큼. 검정(92,90,104)도 외곽선 · 눈이 보이는 것을 화면으로 확인했다.
- 무늬(줄무늬)는 `catArt(color, art, pattern)` 의 `patternLayer` 에서 색을 바꾼 canvas 위에 그리면 된다 (DB `nyang_cats.pattern`).
- 4단계 방 · 물건 · 식물 · 가구 · 츄르: `art/spritecook/<room|veranda|objects|plants|furniture|churu|card>/` + `assets-world.json`(용도 · 크기 · 자리) → `python art/build.py` → `public/art/world/*.webp`(물건 200px · 식물 160×248 같은 캔버스 · 가구 260px · 배경 768) + `public/art/cat/lick-0~7.png` + `world.gen.ts`. 방 배경은 벽(줄무늬 42px × 9 = 378px 를 가로 되풀이) · 바닥(늘림) · 창(유리 투명 + 뒤에 `view-<시간대>`) 세 조각으로 나눠 방 비율이 달라도 창이 잘리지 않게 했다. `_sheets/` · `*.html` · `lick-sheet` · `lick.webp` · `card-original` · `room/room.png` 은 `art/spritecook/.gitignore` 로 커밋하지 않는다. asset id 는 `spritecook-assets.json`.
- 코드 그림(`props.ts` SVG · CSS 벽/바닥/창/베란다 하늘)은 그림을 못 불러올 때 대신 보인다 (`artImg` · `bgLayer`).
- 츄르: 누르고 있는 동안 `lick0~7`(8fps)을 돌리고 `objects/churu-<맛>` 그림을 입 앞에(뜯은 입구 78% · 8% 를 축으로 222~230° 돌려 몸통이 오른쪽으로) 겹친다. 털 색 바꾸기는 핥기 칸에도 그대로 — 입 · 혀 분홍은 물들지 않는 것을 갤러리에서 6색 모두 확인했다.
- 엽전 그림(`objects/coin`)은 장식 한자가 있어 크게 쓰지 않는다 — 위 띠 · 선물 주머니는 코드 그림 그대로.
- 로비 카드 `shared/images/card-nyang.png` (640×400) 는 넣어 두었다 (로비 연결은 6단계).

## 다음 단계에서 붙일 자리

- 디자인 검토(Fable): 가구 · 고양이 크기 비, 커튼 · 벽지 무늬가 DESIGN.md 와 맞는지. 무늬(줄무늬)는 `catArt` 의 `patternLayer`.
- 5단계에서 '지난 단계에서 붙일 자리'로 적었던 것(꾸미기 · 앨범 · 여러 마리)은 모두 끝났다.

- (4단계 끝남) 상점: 장난감은 `items['toy:<id>'] = 1`, 츄르는 `items['churu:<맛>'] += n`(해피코인 4개씩 `_spend_sia_coin`), 약 간식 `items.medicine`. 받은 씨앗(`seed:<id>`) · 털 뭉치(`fur`)는 보관함에 이미 쌓인다. 정보 창 장난감 · 츄르 고르기의 '상점에서 (곧)' 글을 상점 단추로 바꾼다.



- (6단계 끝남) 로비 · 접속 인원 · 랭킹 · 배포 · 소리. 남은 것: 디자인 검토(가구 · 고양이 크기 비, 커튼 · 벽지 무늬, 위 띠 단추 5개 — 360px 에서 넘치지 않는 것은 확인), 사진 찰칵 · 긁기 · 가구 효과음은 기존 ZzFX 재사용 그대로.

## 배포 전 손질 (2026-11-27)

- **디자인**: 위 띠는 ← HAPPY WORLD(360px 미만이면 ← 만) · 엽전 · 해피코인 · ⚙️ 만. 베란다 · 상점 · 꾸미기 · 사진 · 앨범 · 랭킹은 아래 엄지 띠 `.nav`(48px 이상, 베란다에서는 꾸미기 · 사진을 숨김, 놀이 · 츄르 · 빗질 · 꾸미기 중에는 띠 전체를 숨김). 무대 단추는 입양만 남았다. 📷 고르기 중에는 `#camBtn.on`. 방석 · 쿠션 위에서 자는 고양이는 가구 앞에 그린다(`CatActor.bedLift`), 츄르 · 빗질 · 풀 주기 연출 중인 고양이도 가구 앞(`front`, 츄르 · 접시도 그만큼 올림). 말풍선은 방 양 끝에서 잘리지 않게 안쪽으로 밀고 꼬리만 머리 위(`--tail`). 물그릇 ! 는 밥그릇 ! 와 겹치지 않게 오른쪽 옆. 방석 이름 '방석'. 화장실 똥 그림도 대체 그림(`artImg`). 360×640 · 393×659 · 1280×800 에서 넘침 · 44px 미만 단추 없음 확인.
- **감기**: 약 간식 · 츄르로 나은 뒤에도 상태가 바닥이면 바로 다시 걸리던 것 → `nyang_cats.well_at`(rules `wellAt`, 마지막으로 나은 때)을 두고 '바닥인 채 sick_sec' 를 `max(바닥 시각, well_at)` 부터 센다 (나눠 불러도 같다).
- **하루 상한**: 날짜 비교를 `<`(빗질은 `>=`)로 — 서버 시각이 거꾸로 가도 하루 첫 돌보기 엽전 · 해피코인 · 쓰다듬기 · 놀이 · 빗질 · 츄르 · 풀 상한이 풀리지 않는다.
- **선물**: 가구도 아직 없는 것에서만(다 있으면 엽전). 줍는 사이 같은 장난감 · 가구가 생겼으면(다른 고양이의 선물 · 상점) 엽전 `present_coin_min + 단계×2` 로 바꿔 준다.
- **권한**: 화면용 RPC 25개 모두 `revoke all … from public, anon` (당시 `sql.test.ts` · `pg-check.mjs` 가 확인 — 147 에서 옛 RPC 는 지웠다).
- **화면**: 늦게 온 상태는 버린다(state 의 서버 시각 `now` 가 더 작으면 · 60초 refresh 는 그사이 다른 답이 왔으면). 탭이 3시간 넘게 숨겨졌다 돌아오면 `state(true)` + 마중 · 요약. 밤 배경음 전환은 `paint` 가 시간대마다 `bgm()`(마지막으로 튼 곡과 비교). 봉투는 첫 손가락만, 약 간식 · 꽃병 · 화분 늘리기 · 물 주기 연타 막기, 똥 퍼내기 통신 실패면 덩어리를 되돌림, 옛 배율 고양이 그림 objectURL 해제, 방을 닫으면 베란다 rAF · 방문 타이머 · 마중 타이머 정리, `overscroll-behavior:none` · `-webkit-touch-callout:none`.
- **남긴 것**: 랭킹 `love_at` 은 '친밀도가 마지막으로 오른 때'라 동점 기준 '먼저 달성한 순'과 엄밀히는 다르다 — 친밀도 합이 같은 사람이 사실상 없어 그대로 둔다. 4마리 + 가구가 많으면 밥 자리 앞(캣타워 등)에 놓인 가구가 그릇을 가릴 수 있다(배치는 집사 선택).

## 다락방 (두 번째 방, 2026-11-30 · `134_nyang_attic.sql`)

- **열림**: 첫 고양이(1번 자리)의 저장된 친밀도가 `CONST.attic_need`(6, 2026-12-18 에 7 → 6) 단계 이상 — rules `atticOpen` (147 부터 이것뿐: SQL `_nyang_attic_open` 과 상태 JSON 의 `atticOpen` 은 지웠다). 상태 JSON 에는 `profile.attic`. 잠겨 있으면 무대 단추 🪜 에 🔒, 누르면 "첫 고양이 친밀도 6단계에 열려요" (`CONST.attic_need` 로 쓴다).
- **배치**: `nyang_profiles.attic = { items }` (벽지 · 바닥 · 창문 없음) — 동작 `place_attic` ('locked' → 'bad layout' · 'not owned', 가구 확인은 거실과 같은 rules `checkItems`). 같은 가구는 한 방에만: 다락방에 놓으면 거실 `layout.items` 에서, 거실(`place`)에 놓으면 다락방에서 빠진다. (134 의 SQL `nyang_place_attic` · `_nyang_place_items` · `_nyang_drop_items` 는 147 에서 지웠다.) 거실을 한 번도 저장하지 않았으면(기본 배치) 화면의 `layoutItems` 가 다락방에 놓인 것을 뺀다.
- **막힌 칸** `ATTIC_BLOCKED` = 벽 `w3_0 · w4_0 · w5_0 · w6_0` (가운데 창 · 오른쪽 지붕창 — 방 화면 가로세로 비 1.5~2.1 에서 두 창이 늘 이 칸 안). 바닥 칸은 모두 빈다(그릇 · 화장실 없음, 사다리 그림 없음 — 방 옮기기는 무대 단추).
- **가구 12개** (`ATTIC_FURNITURE`, 상점 '가구' 탭은 다락방이 열린 뒤에만 보이고 서버 `nyang_buy` 도 'locked'): 해먹 침대 2×1 bed 300 · 캣휠 2×1 **wheel**(새: 휠 안으로 폴짝 → 걷기 칸을 돌려 제자리 달리기, 휠이 흔들림) 500 · 2인 소파 2×1 bed 350 · 열린 트렁크 2×1 box(상자처럼 쏙 — `boxFurn`) 200 · 어항 받침대 1×1 **watch**(새: 옆에 앉아 구경하다 앞발로 톡) 250 · 흔들의자 1×1 bed 250 · 벽 캣워크 계단 벽 2×1 shelf 300 · 별 꼬마전구 벽 2×1 shelf 150(밤에 빛남) · 책 더미 스탠드 1×1 lamp 120(밤에 빛남) · 계단 화분대 1×1 shelf 150(꽃병처럼 냄새 맡기) · 니트 러그 2×1 rug 100 · 담요 둥지 1×1 bed 150. 잘 때 자리는 `behavior.ts` 의 `BED`(그림 속 눕는 면 `surf` · 가로 `cx`, 해먹 · 소파 · 흔들의자는 `raised` — 가구 바로 뒤 바닥에 발을 두고 눕는 면 높이만큼 올린다, 걸으면 내려온다). 도감에 `wheel`(캣휠 달리기) · `fish`(어항 구경) 2개를 더해 30개.
- **화면**: 다락방 코드는 `src/ui/attic.ts` (단추 · 방 옮기기 · 벽 층 자리 · 안내 글 · 가구 그림 `ATTIC_ART`), `room.ts` 에는 연결만. 고양이들은 집사를 따라 지금 보는 방에(같은 상태) — 옮기면 연출을 놓아주고 방 앞쪽에 모인다. 다락방에서는 밥그릇 · 물그릇 · 화장실 · 문 · 거실 창 · 트리를 CSS 로 숨기고, 돌봐야 하면 고양이는 그 자리에서 조르고(`think`) 안내 글은 "🛋️ 거실로 내려가 돌봐 줘요", 사료 봉투를 누르면 거실로 내려간다. 마중은 거실에서만. 꾸미기는 `openDeco({ where })` — 다락방이면 가구 탭만, 다른 방에 놓인 가구에 '거실' / '다락방' 표가 붙고 끌어 오면 옮겨진다.
- **그림**: `art/spritecook/room/room-attic.png`(af87f323…) → `build.py` 가 하늘색 유리를 투명하게 오리고 양옆에 판자 벽을 304px 씩 덧대 `attic-wall`(1376×688, 벽 높이에 맞춰 가운데 · 넓으면 위를 자름) · `attic-floor`, 유리 자리 `ATTIC_GLASS`(world.gen.ts) 뒤에 시간대 창밖 풍경(12월엔 눈). 가구 12장은 `art/spritecook/furniture/*.png`(시트 3장, `assets-world.json`). build.py 가 12월 눈 풍경 사본(`view-*-snow.webp`)을 지우지 않게 고쳤다.
- 개발: `?local=1&attic=1` (첫 고양이 6단계 · 다락방 가구 12개 · 다락방에서 시작, 한 번). PGlite 대조에 다락방 단계(잠김 거절 · 열린 뒤 사기 · 무작위 배치 160번(거실 · 다락방 섞어) · 두 방 사이 옮기기)를 더해 **1780단계 · 확인 4531개 모두 통과** (성격 시간 0.8배 뒤) (집사 랭킹 확인은 132 대로 '관리자도 들어간다'로 고쳤다).

## 여러 마리 · 가구 겹침 손보기 (2026-11-30, #122 에 함께)

- **크기**: 고양이 `catScale`(CAT_SIZE 0.6 — 앉은 키 ≈ 방 너비 0.19, 잠든 몸 ≈ 0.22)에 맞춰 `ATTIC_ART.w` 해먹 0.29→0.34 · 소파 0.31→0.42 · 트렁크 0.21→0.27 · 흔들의자 0.18→0.3 · 담요 둥지 0.27→0.3 (캣휠 0.36 · 어항 0.14 그대로), 거실 생선 쿠션 · 털실 바구니 0.15→0.2. 캣휠 발판 높이 0.14→0.2.
- **상자 안**: 상자 · 트렁크는 같은 그림을 두 장 — 전체(고양이 뒤)와 앞판만 오린 `front`(고양이 앞, `.furn-front-*` clip) — 이라 고양이가 상자 안쪽 벽에 통째로 가려지던 것(고양이 0.6배 뒤)이 머리 · 어깨가 보이게. 자리 · 가라앉는 정도는 `BOX_IN` (상자 dy 0.06 · sit 0.18, 트렁크 0.08 · 0.05).
- **예약** (`src/ui/mind.ts` `Claims`, 시험 `tests/mind.test.ts`): 가구 하나 · 창가 · 무릎 · 부비부비 자리에 한 번에 한 마리 (쓰러 가는 중도). 예약한 고양이가 그 자리를 떠나면 저절로 풀리고, 방을 옮기면 모두 푼다(`clearClaims`). 놀이 상자는 놀이하는 고양이 것(`claimFor`).
- **잠자리 자리싸움**: 잠자리도 한 마리. 빈 잠자리를 먼저 고르고, 가끔(12%) · 빈 곳이 없으면 누가 자는 잠자리로 가서 그 앞에 멈춘 순간 50:50 — 진 쪽은 화난 얼굴(`angry` 자세, 화면 전용 · 사진에는 sit) + 💢 + 부르르 · 꼬리 탁 1.7초 → 기지개 → 다른 빈 잠자리, 없으면 다른 고양이와 떨어진 바닥. 이긴 새 고양이는 진 쪽이 비킨 뒤에 눕는다.
- **성격별 행동**: `BEHAVIOR_TASTE` · `BEHAVIOR_PACE` (balance.ts) — 장난꾸러기 캣휠 · 캣타워 · 우다다, 얌전이 창가 · 잠자리에 올라가 쉬기(`rest`) · 식빵, 먹보 밥그릇 근처 조르기(`beg`), 겁쟁이 상자 · 트렁크 · 숨숨집, 게으름뱅이 낮잠 · 배 보이기. 고양이별 seed 흔들림(0.75~1.35) · 방금(10초) 다른 고양이가 시작한 행동은 0.15배 · 쉬는 틈은 성격 × 고양이별.
- **그 밖**: 돌아다니기 · 우다다 목적지는 가구 칸을 피한다(`freeSpot`), 러그 식빵은 러그 그림 가운데, 같이 자기는 잠자리 바로 앞 바닥, 다락방 무대 단추는 가로로(입양 단추가 벽 w6_1 을 가리지 않게).
- 확인: 고양이 4마리 · 가구 가득 거실 · 다락방 각 150초(0.25초마다 570번 검사) — 같은 잠자리 · 같은 가구에 두 마리가 있는 순간 0번.

## 알려진 문제 · 임의로 정한 것

- 성격 5종의 수치 · 좋아하는 곳, 털 색 RGB, 친밀도 표, 감기 낫는 기준(네 상태 모두 70% 이상 · 물 안 상함), 쓰다듬기 간격 8초 · 하루 1800점, 하루 첫 돌보기 엽전 20, 모래 선물 20% · 3~10엽전은 모두 내가 정했다.
- 감기 조건을 '바닥인 채 24시간' → **28시간(`sick_sec` 100800)** 으로 늘렸다 (3단계 pace: 하루 1번이면 감기를 가장 먼저 부르는 건 기분이 아니라 물(6~7시간에 바닥)이었다. 24시간이면 하루 1번 방문자가 약 6일에 한 번 걸려 '숙제' 느낌 → 28시간이면 약 19일에 한 번, 하루 2번이면 0번). 기분 감소 속도는 그대로.
- 3단계 수치(놀이 · 빗질 · 츄르 · 쓰다듬기 친밀도, 선물 확률 · 종류, 첫 츄르 3개, 행동 단계: 무릎 3 · 따라다니기 4 · 배 보여 주기 6 · 꾹꾹이 8 · 같이 자기 10)는 모두 내가 정했다. 친밀도는 '하루 상한이 있는 돌보기(놀이 24000 · 쓰다듬기 6000 · 빗질 12000)'가 큰 몫이 되게 해서, 하루 2번이면 상한을 거의 채우고 3번째 방문은 조금만 빨라지게 했다 (2번 ≈ 64일, 3번 ≈ 55일).
- 미니게임 점수는 서버가 잡은 수만 상한(15개 · 2초에 하나)으로 자른다 — 화면을 고쳐 15개를 보내면 그대로 받는다 (친목용, 상한만).
- 선물은 '들어올 때' 굴린다 — 화면을 켜 둔 채로는 새 선물이 오지 않는다 (다음 입장 때). `&gift=1` 은 로컬 모드 전용 강제 선물.
- 상자 장난감: 고양이가 상자 속에 있을 때 귀 끝 · 꼬리가 상자 옆으로 조금 보일 수 있다 (자세 그림이 상자보다 넓음).
- 츄르 연출은 코드 연출(눈 반짝 ✦ · 분홍 혀 · 입맛 다시기 혀 흔들기)이다. 다른 에이전트가 만드는 `art/spritecook/churu/` 그림이 오면 `props.ts` 의 `churuTube` · `cat.ts` 의 `FACE` 자리를 바꾸면 된다.
- 보호소 고양이 목록은 서버가 확인하지 않는다 (아무 털 색 · 성격으로 입양 가능 — 친목용 규칙).
- 같은 고양이의 밥그릇 · 물그릇 · 화장실이 고양이마다 따로라는 모델이다 (여러 마리일 때 그릇을 나눌지 5단계에서 정할 것).
- 자세 그림의 쓰다듬는 곳(`spotAt`)은 정면 앉은 그림 비율로 어림한다. 담요 · 물 주전자 위치는 대강이다.
- 진동은 `navigator.vibrate` — 아이폰 사파리는 없음.
- 실제 Supabase 서버에서는 아직 돌려 보지 않았다 (PGlite 와 로컬 모드만).
- 4단계에서 내가 정한 것: 식물 값(씨앗 4 · 5 · 10 · 15 · 25 · 50 / 팔 값 8 · 7 · 24 · 32 · 50 · 없음), 화분 값 100~800(합 3120), 사료 2종 값 · 기분, 약 간식 8, 장난감 60 · 40 · 30, 가구 40~400 · 십이지 선반 해피코인 60, 털 뭉치 2냥, 풀 주기 하루 2번 · 수치, 보름달꽃 3송이 = 보름달 등. 방석 · 책상은 기본 가구라 상점에서 뺐다.
- 엽전은 하루 2~3번 성실히 정원을 돌리면 한 달쯤 뒤 쓸 곳(화분 · 장난감 · 가구)보다 많이 쌓인다 (pace 하루 2번 약 300냥/일). 5단계 꾸미기(벽지 · 바닥 · 창문)를 엽전 쓸 곳으로 더하면 된다.
- 고양이가 베란다에 따라오는 것은 화면만의 연출이다 (방 쪽 고양이는 그대로 방에 있다고 본다). 아플 때 · 연출 중에는 오지 않는다.
- (5단계 고침) 베란다 화분 열을 왼쪽으로 모아(`0.085 + 열 × 0.13` W) 6번째 열의 큰 꽃이 오른쪽 위 무대 단추와 겹치지 않는다 (393×659 · 12칸 모두 장미/보름달꽃으로 확인, 겹침 0).
- 5단계에서 내가 정한 것: 격자 8 × 5 · 벽 8 × 2, 밥 자리 · 화장실 막힌 칸, 가구 칸 수 · 그림 크기(`deco.ts` 의 `ART`), 기본 배치(책상 0,0 · 방석 3,4 · 상자 6,3), 문을 오른쪽 벽으로 옮기고 창을 가운데로(왼쪽 벽 = 벽 가구 자리), 벽지 · 바닥 · 커튼 15종과 값(600~2,000냥, 합 12,500냥 — pace 하루 2번 30일 뒤 하루 약 350냥이 남으니 한 달쯤 모아 다 산다), 앨범 60장, 꽃병의 꽃은 빼면 사라짐, 사진은 하루 상한 없음, 도감에 sit · walk · tower · hide · scratch · groom · cuddle · chase 8개를 더해 28개.
- 여러 마리 화면: 밥그릇 · 물그릇은 고양이 수만큼 밥 자리(왼쪽 가운데)에 나란히(밥 뒤 · 물 앞 두 줄, 2마리부터 그릇 아래 털 색 점), 사료 봉투는 가장 가까운 밥그릇에 붓는다. 화장실은 하나에 모두의 똥 합(4개 넘으면 ×n), 확대 화면의 덩어리마다 주인이 있어 퍼내면 그 고양이의 청결. 아래 띠 고양이 단추는 '고양이 n마리' → 정보 창 위 이름표로 고양이를 바꾼다. 📷 는 한 마리면 바로, 여러 마리면 '찍을 고양이를 눌러요' 후 누른 고양이. 바닥 누르기는 따라오기 단계가 된 고양이 모두가 조금씩 비켜서 따라온다. 마중은 아프지 않은 고양이 모두가 문 앞으로.
- 성능 (393×659, Playwright WebKit = 소프트웨어 그리기): 고양이 4마리 update 스크립트는 한 장면에 0.02ms. 기기 픽셀 배율 1 에서는 4마리 우다다 중에도 63~64fps(95% 16ms). 배율 3(아이폰 흉내)에서는 고양이 없이도 34fps 인 환경이라 4마리 20fps 안팎 — GPU 로 그리는 실제 폰에서는 차이가 작을 것으로 보지만 실기기 확인이 필요하다. 줄인 것: 고양이 그림을 화면 크기 × 기기 배율 × 1.2 로 줄여 만든다(`setArtScale`), 바뀐 스타일만 쓴다(`CatActor.set`), 0.5초마다 하던 가구 자리 다시 잡기를 배치가 바뀔 때만.
- 고양이 행동 · 가구 연출은 화면만의 것이다 (서버는 도감 · 사진에 남는 행동 id 만 확인).
- 캣타워 꼭대기 높이(그림 높이의 74%) · 숨숨집 구멍 자리 · 꽃병 꽃(식물 그림 윗부분 잘라 쓰기)은 그림 기준 대강이다.
- 물뿌리개 주둥이 위치는 그림 기준 대강(손가락 왼쪽 45px)이다.

## 2026-11-30 방 화면 다듬기 (fix/nyang-path)

- 길 찾기 `path.ts` (위 표) · 머물 자리(`ctx.freeFloor` = 가구 · 그릇 · 화장실 발자리 밖, 밥 자리 앞 아님 — `freeSpot` · 바닥 잠자리 · 조르기 자리가 쓴다)
- 말풍선 · 💢 · 하트 · 숫자 뜨기는 모두 그림 속 머리 꼭대기(`CatActor.headTop` = 자세 그림의 맨 위 불투명 줄 `ART_TOP`, `tests/cat-head.test.ts` 가 PNG 와 대조) 기준. 말풍선은 고양이 층 밖(방, z 3900)에 두고 무대 단추 밑으로 들어가지 않게 왼쪽으로 민다
- 그릇: 밥 자리 x1 0.28 → 0.36 · 너비 min(0.17, 0.34/n) → min(0.17, 0.27/n) (4마리도 안 겹침), 먹을 때는 그릇 줄 바로 뒤(그릇이 고양이 앞), 배고프면 밥 자리 오른쪽에서 조르기 · 화장실은 고양이마다 다른 자리에서 기다리기, 그릇 · 물그릇 · 화장실 · 선물 누르기가 위를 가린 고양이 · 가구보다 먼저
- 캣타워 0.32 → 0.35 · 해먹 0.34 → 0.4 · 흔들의자 0.3 → 0.36 (눕는 자리 흔들의자 cx 0.41 · surf 0.33, 소파 surf 0.36 · 같이 자기 두 자리 pair, 해먹 surf 0.28)
- 개발용: `__nyang.act(slot, 'sleep:<가구 id>')` (`loaf:` · `knead:`) · `__nyang.room('attic' | 'living')` · `__nyang.grid()`

## 이웃집 구경 · 칭찬 (2026-11-30, 135)

- 시아마을 구경(052 · 091)과 같은 방식. SQL `135_nyang_visit.sql`: 새 표 `nyang_praises`(from · to · 한국 날짜 · 초, 기본 키 from+to+day, RLS 내 줄만 읽기) · `nyang_profiles.praise_seen_at`(초, 0부터) · 새 함수 `nyang_visit` · `nyang_praise` · `nyang_praise_inbox` · `nyang_praise_seen` (+ 내부 `_nyang_praise_per_day` · `_nyang_room_items` · `_nyang_visit_json`). 다시 정의한 함수 없음.
- `nyang_visit` 은 방 그리기에 필요한 것만 (닉네임 · 거실 배치 · 고양이 모습 · 성격 · 친밀도 · 칭찬 정보) — 엽전 · 보관함 · 정원 · 돌보기 기록은 없다. 배치를 저장한 적 없는 집은 기본 배치 중 가진 것 (`layoutItems` 와 같다). 고양이가 없으면 'no home'.
- 칭찬: 같은 집은 하루 한 번, 모두 하루 5번 ('self' · 'no home' · 'already praised' · 'praise limit'). 마을과 달리 엽전 · 해피코인은 없다. 받은 칭찬은 들어올 때 방 무대 왼쪽 위 한 줄 알림 (한 사람 → 그 집 구경, 여러 사람 → 받은 칭찬 목록), 누르거나 ✕ 면 다 봤음.
- 규칙 `src/game/visit.ts` (테스트 모드 · PGlite 대조 · `tests/visit.test.ts`), 화면 `src/ui/home-visit.ts`: 내 방과 같은 `Furnishing` · `CatActor` · `think` 를 읽기 전용 `RoomCtx` 로 돌린다 (그릇 가득 · 화장실 깨끗, 고양이는 돌보기가 모두 찬 것으로 — 배고픔 · 감기는 안 보인다). 고양이를 누르면 이름 · 성격 · Lv 말풍선. 다락방은 구경하지 않는다.
- 들어가는 곳: HAPPY WORLD 랭킹 창 집사 탭의 줄마다 [구경] (`games/nyang/?visit=<id>`, `shared/ranking-dialog.js`) · 받은 칭찬 알림. 테스트 모드는 랭킹 대신 아래 띠 🏘️ 이웃 (가짜 이웃 '보리언니' · '달빛냥이', `api.ts` 의 `NEIGHBOURS`), `?local=1&visit=nb-1`.
- PGlite: 사람 7명(a 집 없음 · b 본 집 · c~g 한 마리씩)으로 구경 · 칭찬 · 받은 칭찬 · 다 봤음 · 다음 날을 기기 규칙과 대조 — **1812단계 · 확인 4575개 모두 통과**. 390×844 · 360×640 에서 구경 · 칭찬 · 돌아오기 확인.
- 남긴 것: 같은 초에 목록을 받은 뒤 들어온 칭찬은 '다 봤음'에 묻힐 수 있다 (초 단위). 구경 중에도 고양이가 '(무릎 위) 골골' 같은 집사 행동을 한다 (화면만).

## 2026-11-30 꾸미기 손보기 · 가구 좌우 뒤집기 (fix/nyang-deco, `136_nyang_flip.sql`)

- **무대 단추 → 아래 띠**: 🪜 다락방 / 🛋️ 거실 · 🐱 입양 단추를 방 오른쪽 위에서 아래 띠(`.nav`, 베란다 옆 · 입양은 맨 앞, 입양할 수 있을 때만)로 옮겼다 — 오른쪽 위 6~7열 0줄 캣타워 꼭대기 고양이 · 키 큰 가구를 가렸다. 말풍선이 단추를 피하던 `CatActor.avoid` · `bubbleAvoid` · 다락방 `row-reverse` 는 지웠다. 360px 에서 단추 8개(입양 · 랭킹/이웃 포함)면 간격 4px · 글자 11px.
- **그림 겹침** (`src/ui/furn-geo.ts` `artClashes`, 꾸미기 `deco.ts` `decoIssues`): 같은 줄(바닥은 바닥끼리 · 벽은 벽끼리) 가구 그림이 옆 가구 그림과 **방 너비의 2%(`ART_TOL`) 넘게** 겹치면 놓을 수 없다(끄는 칸 빨강 · "옆 가구와 그림이 겹쳐요" · 저장도 막음). 그림 너비는 방 너비 비율 × 원근이라 화면 가로세로 비와 상관없고, 높이마다의 윤곽(`src/data/furn-profile.gen.ts`, `python scripts/furn-profile.py` — 아래에서 위로 10띠의 불투명한 [왼쪽, 오른쪽])을 같은 바닥선에서 맞대 본다. 러그는 겹쳐도 되고, 앞뒤 줄이 다른 가구는 원근으로 가리는 것이라 보지 않는다. 결과: 방석 · 소파 · 해먹 · 캣휠 · 캣타워 · 흔들의자 · 담요 둥지 같은 큰 가구는 옆 가구와 대개 한 칸(흔들의자 · 소파는 두 칸) 띄워야 한다. 예전에 저장된 겹친 배치는 그대로 그리고, 꾸미기를 열면 빨갛게 표시한다.
- **닿기 검사** (`checkReach`, 길 찾기와 같은 `FloorGrid` — 가구 발자리 + 거실 그릇 줄 · 화장실): 빈 칸을 이웃끼리 묶어 밥 자리 둘레(다락방은 가장 넓은) 묶음을 '다니는 바닥' 으로 본다. 밥 자리 · 화장실에 못 가면 저장을 막고, 쓰러 갈 수 없는 가구(주황) · 갇힌 빈 바닥(8칸 이상, 빨간 빗금) · 문 앞(거실 0.86,0.06 · 다락방 올라오는 자리 0.5,0.86 둘레 0.15 안)에 못 가면 경고 — ✓ 를 한 번 더 누르면 저장. 지금 발자리(그림 너비 70% · 칸 깊이 80%)로는 줄 사이에 늘 한 칸 통로가 남아 그림이 겹치지 않는 배치에서는 거의 생기지 않는다 (무작위 배치 2만 번에서 0번 — 한 줄을 벽에서 벽까지 큰 가구로 겹쳐 막은 옛 배치에서만).
- **좌우 뒤집기**: 꾸미기에서 놓인 가구를 누르면(새로 놓은 가구는 저절로) 위에 ↔ 단추 → 배치 항목 `flip: true`. 서버 `_nyang_place_items`(136)는 불리언만 받고(아니면 'bad layout' — 모양 확인과 같은 때) true 일 때만 남긴다 = rules `checkItems`. 화면은 그림만 거울(`.mirror .pic>*` — `.pic` 의 흔들기 애니메이션과 따로), 책상 컵 · 숨숨집 눈 자리도 거울. 고양이 자리는 `behavior.ts` 가 거울로: 잠자리 `BED` cx · pair, 흔들의자는 바라보는 쪽(`face`)도, 캣타워 발판 x, 숨숨집 입구, 책상(컵 쪽에 앉아 툭), 스크래처(공 반대쪽) · 꽃병 · 화분대(낮은 계단 쪽) · 어항(왼쪽)은 뒤집으면 반대쪽 — 그쪽이 방 끝이면 다시 반대쪽(`sideOf`). 겹침 검사도 뒤집힌 윤곽으로. 십이지 선반은 인형 순서가 거꾸로 되어 ↔ 를 내지 않는다(`NO_FLIP`). 구경 화면(home-visit)도 같은 `Furnishing` 이라 뒤집혀 보인다 (로컬 이웃 '달빛냥이' 의 책상 · 숨숨집이 뒤집힘).
- PGlite: 무작위 배치에 flip(true/false/없음/'yes'/null/1) · 확실한 배치에 flip · 불리언 아닌 flip 거절 4단계를 더해 **1816단계 · 확인 4519개 모두 통과**.
- 남긴 것: 화장실 · 밥그릇 그림과 가구 그림의 겹침은 보지 않는다 (예: 캣타워 6~7열 0줄은 화장실 그림 옆에 조금 겹친다).

## 규칙 한 벌로 — Edge Function nyang-action (2026-12-01, 137)

- 규칙 `rules.ts` · 수치 `balance.ts` 를 `supabase/functions/_shared/nyang/` 로 옮김 (`src/game/rules.ts` · `src/data/balance.ts` 는 다시 내보내기만). 서버 JSON → 상태 변환 `cleanState` 도 `_shared/nyang/state-json.ts` 로 (화면 · 함수가 같이 씀).
- 상태를 바꾸는 26개 동작은 이제 Edge Function `nyang-action`: `nyang_load` → `runAction`(`_shared/nyang/action.ts`, 서버 시각) → `nyang_commit`(version 낙관적 잠금, 'conflict' 면 다시). SQL 에 남은 것은 해피코인 쓰기 · 주기, 랭킹 `love_at`, 관리자 1만 맞추기, 이웃 구경 · 칭찬 · 랭킹 뷰.
- 고친 버그: 화면의 서버 상태 풀기(`cleanLayout`)가 가구 `flip` 을 버리고 있었다 → 다시 들어오면 뒤집은 가구가 원래 방향으로 보였다. 이제 `flip: true` 를 남긴다 (`tests/action.test.ts` 가 JSON 왕복으로 확인).
- PGlite: `scripts/pg-action-check.ts` (새 길) **1816단계 · 확인 4494개 모두 통과** (화분 · 앨범까지 비교, 권한 · 낡은 version → conflict · 예전 RPC 도 version 올림 · 관리자 1만 · 해피코인 받은/쓴 기록). 예전 RPC `pg-check.mjs` 도 137 위에서 1816단계 모두 통과. PGlite 는 0.5.x (0.3.x 에는 pgcrypto 묶음이 없다).
- 남은 것: 예전 RPC(nyang_feed …)는 137 전에 열린 탭을 위해 남겨 둠 → 147 에서 지웠다 (아래).

## 2026-12-02 예전 RPC 지우기 (`147_nyang_drop_old_rpcs.sql`, chore/nyang-drop-old-rpcs)

- 137 전 탭용으로 남겨 둔 예전 RPC 26개(`nyang_state` · `nyang_feed` … `nyang_place_attic`)와 규칙 SQL(수치 · 표 함수 13개, 계산 도우미 23개: `_nyang_me` · `_nyang_settle` · `_nyang_care` · `_nyang_roll_present` · `_nyang_place_items` …)을 지웠다. 규칙 · 수치는 `_shared/nyang/` 한 벌뿐 — 값을 바꿔도 마이그레이션이 필요 없다.
- 다시 정의: `_nyang_json`(`atticOpen` 뺌 — 화면 · 함수는 읽지 않고 규칙 `atticOpen` 으로 계산) · `_nyang_room_items`(구경의 기본 배치, 가진 가구 확인을 `_nyang_owns_furniture` 없이 풀어 씀 = rules `ownsFurniture`).
- 남은 SQL: 표 5개 · `nyang_load` · `nyang_commit` · `_nyang_json` · `_nyang_pay` · `_nyang_now` · `_nyang_day` · 구경 · 칭찬(135) · 랭킹 뷰.
- 구경 · 칭찬은 아직 SQL 이라 값 몇 개가 SQL 에도 있다: `DEFAULT_ITEMS` · `BASE_FURNITURE` · 상자 소유(`_nyang_room_items`, 147) · `BASE_STYLE`(`_nyang_visit_json`) · `PRAISE_PER_DAY` · `PRAISE_LIST_MAX`(135). 바꾸면 새 마이그레이션.
- 지운 도구: `scripts/pg-check.mjs`(예전 RPC 대조 — 그 안의 권한 · RLS 확인은 `pg-action-check.ts` 로 옮김) · `scripts/sqlrows.ts`(`npm run sqlrows`) · `balance.ts` 의 `SQL_IDS`. `tests/sql.test.ts` 는 남은 SQL(147 이 KEEP 밖의 함수를 같은 인자로 모두 지우는지, 남은 함수가 지운 함수를 안 부르는지 — `public.` 없이 부른 것도, 구경 값 · 돈 · 권한 · 랭킹 뷰)만 보고, 수치끼리 맞는지(화분 값 수 · 막힌 칸 · 다락방 가구 · 츄르 값 · 기본 사료 · attic_need)는 `tests/balance.test.ts`.
- PGlite `pg-action-check.ts`: 147 까지 적용, **1816단계 · 확인 3631개 모두 통과** (147 뒤 남은 nyang 함수 목록 · 예전 RPC 없음 · 상태 JSON 에 atticOpen 없음 · anon 권한 · 표 직접 읽기/쓰기 거절 · 내부 함수 거절 · 칭찬 표 내 줄만 · 랭킹 로그인 없이 읽기 · game_open 도 확인).
