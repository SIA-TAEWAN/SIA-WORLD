// HAPPY WORLD 게임 목록.
// path, image는 HAPPY WORLD 최상위 기준 상대 경로.
// open: 기본 오픈 여부. 실제 값은 운영자 페이지에서 바꾼다 (DB app_settings 의 'game_open:<id>', 없으면 이 값).
//   닫힌 게임은 로비에 보이지 않고 주소로 들어와도 막힌다. 관리자는 닫혀 있어도 들어갈 수 있다.
//   서버도 막는다: 각 게임의 시작 · 들어가기 · 이어하기 SQL 함수 맨 앞의 _require_open(<id>) (189_require_open.sql) — 새 게임도 시작 함수에 넣는다.
// hidden (선택): HAPPY WORLD 본 로비(index.html)와 다른 게임에서는 보이지 않는 게임 — 맞고 · 카지노 (2026-12-24 주인).
//   지우거나 닫은 것이 아니다: 따로 있는 카드 페이지 cards/index.html (같은 로그인 · 같은 지갑)에서 그대로 한다.
//   '카드 쪽' = cards/ 페이지와 숨긴 게임의 페이지 (CARD_SITE). 화면에 게임을 늘어놓는 곳은 VISIBLE_GAMES · isHidden(id) 로 묻는다:
//     본 로비 쪽에서는 숨긴 게임이 빠지고 (로비 카드 · 묶음 · 접속 중 · 랭킹 탭 · 카지노 주간리그 · 친구 소식 · 업적 · 기록 · 주말 이벤트),
//     카드 쪽에서는 거꾸로 숨긴 게임만 남는다 (랭킹 창은 카지노 · 맞고 탭만).
//   오픈 여부(game_open) · 서버 · 패키지 · 빌드는 다른 게임과 똑같다. 카드 게임의 '뒤로' 는 cards/ 로 간다 (lobbyPath).
// channels: 접속 인원 채널 (shared/presence.js 의 GAME_CHANNELS 가 여기서 만든다. 게임이 enterGame 에 주는 이름과 같아야 한다).
// tabs: 랭킹 창 탭 id들 (없으면 [id]. 배구는 'volley') — 탭마다 shared/ranking-dialog.js 의 TAB_INFO · BOARDS · SHOW 에 한 줄씩.
// plays: 해피코인 기록(sia_coin_logs)의 게임 id들 (없으면 [id]) — 랭킹 탭을 '내가 많이 한 게임 순'으로 놓을 때 이 게임의 첫 탭으로 센다.
// 새 게임을 넣고 빠뜨린 곳은 scripts/check-games.mjs 가 알려 준다 (묶음 · 채널 · 랭킹 탭 · game_open 행 · E2E · 배경음 폴더 · PWA 머리말 · 게임 CLAUDE.md).
import { supabase } from './supabase.js';

export const GAMES = [
  { id: 'tank', name: '시아탱크', desc: '십이지신과 함께하는 포격 대전',
    path: 'games/tank/', image: 'shared/images/card-tank.png', open: true, channels: ['lobby:main'] },
  { id: 'matgo', name: '시아맞고', desc: '십이지신 화투로 즐기는 맞고',
    path: 'games/matgo/', image: 'shared/images/card-matgo.png', open: true, hidden: true, channels: ['card-lobby:matgo'] },
  { id: 'gostop', name: '시아고스톱', desc: '셋이서 치는 십이지신 화투 · 가로 화면 · 최대 3명',
    path: 'games/gostop/', image: 'shared/images/card-gostop.png', open: true, hidden: true, channels: ['card-lobby:gostop'], tabs: ['matgo'] },
  { id: 'casino', name: '시아카지노', desc: '세븐포커 · 텍사스 홀덤 · 블랙잭 · 십이지신 룰렛',
    path: 'games/casino/', image: 'shared/images/card-casino.png', open: true, hidden: true, channels: ['card-lobby:poker', 'card-lobby:holdem', 'card-lobby:blackjack', 'card-lobby:roulette'], plays: ['poker', 'holdem', 'blackjack', 'roulette'],
    // 카드 페이지(cards/)에서는 카지노 카드 대신 이 네 게임 카드로 나온다 (오픈 여부·접속 인원은 casino 하나로 같이)
    parts: [
      { name: '세븐포커', desc: '4장 받고 1장 버리기, 7구 히든까지 · 최대 4명',
        path: 'games/casino/poker/', image: 'shared/images/casino/poker.webp' },
      { name: '텍사스 홀덤', desc: '내 카드 2장 + 공용 카드 5장, 노리밋 · 최대 4명',
        path: 'games/casino/holdem/', image: 'shared/images/casino/holdem.webp' },
      { name: '블랙잭', desc: '딜러와 21을 겨루는 게임 · 최대 4명',
        path: 'games/casino/blackjack/', image: 'shared/images/casino/blackjack.webp' },
      { name: '십이지신 룰렛', desc: '띠 ×12 · 이웃 ×6 · 계절 ×4 · 음양 ×2 · 최대 8명',
        path: 'games/casino/roulette/', image: 'shared/images/casino/roulette.webp' },
    ] },
  { id: 'race', name: '시아레이스', desc: '십이지신 146m 달리기 · 1위 고스트와 대결',
    path: 'games/running/', image: 'shared/images/card-race.png', open: true, channels: ['race-lobby'] },
  { id: 'volleyball', name: '시아배구', desc: '십이지신 1:1 배구 · AI 대전',
    path: 'games/volleyball/', image: 'shared/images/card-volleyball.png', open: false, channels: ['volley-lobby'], tabs: ['volley'] },
  { id: 'survival', name: '시아서바이벌', desc: '몰려오는 요괴를 4분 버텨라 · 1인용',
    path: 'games/survival/', image: 'shared/images/card-survival.png', open: false, channels: ['survival-lobby'] },
  { id: 'defense', name: '시아디펜스', desc: '길목을 지켜 요괴를 막아라 · 십이지 타워 디펜스 · 1인용',
    path: 'games/defense/', image: 'shared/images/card-defense.png', open: false, channels: ['defense-lobby'] },
  { id: 'village', name: '시아마을', desc: '시간이 지나면 쌓이는 자원으로 마을 키우기 · 십이지 주민 · 1인용',
    path: 'games/village/', image: 'shared/images/card-village.png', open: false, channels: ['village-lobby'] },
  { id: 'charge', name: '시아돌격대', desc: '숫자 문으로 대원을 불려 요괴를 뚫어라 · 1인용',
    path: 'games/charge/', image: 'shared/images/card-charge.png', open: false, channels: ['charge-lobby'] },
  { id: 'finger', name: '시아핑거', desc: '당겼다 놓아 튕겨서 요괴를 부숴라 · 십이지 대원 턴제 RPG · 1인용',
    path: 'games/finger/', image: 'shared/images/card-finger.png', open: false, channels: ['finger-lobby'] },
  { id: 'twelve', name: '시아열두길', desc: '열두 지형의 요괴를 베고 열쇠를 모아라 · 십이지 액션 RPG · 1인용',
    path: 'games/twelve/', image: 'shared/images/card-twelve.png', open: false, channels: ['twelve-lobby'] },
  { id: 'tower', name: '시아의탑', desc: '소원을 들어주는 구슬을 찾아 100층 탑을 올라라 · 도트 액션 RPG · 1인용',
    path: 'games/tower/', image: 'shared/images/card-tower.png', open: false, channels: ['tower-lobby'] },
  { id: 'card', name: '시아카드배틀', desc: '십이지 영웅으로 카드 덱을 키우며 요괴를 물리쳐라 · 덱빌딩 로그라이크 · 1인용',
    path: 'games/card/', image: 'shared/images/card-card.png', open: false, channels: ['card-lobby'] },
  { id: 'pang', name: '시아팡팡', desc: '아홉 정령을 셋씩 맞춰 터뜨려라 · 3매치 퍼즐 200스테이지 · 1인용',
    path: 'games/pang/', image: 'shared/images/card-pang.png', open: false, channels: ['pang-lobby'] },
  { id: 'ace', name: '시아에이스', desc: '십이지 비행단으로 요괴 비행단을 막아라 · 세로 슈팅 12스테이지 · 1인용',
    path: 'games/ace/', image: 'shared/images/card-ace.png', open: false, channels: ['ace-lobby'] },
  { id: 'block', name: '시아블록', desc: '정령 블록을 놓아 줄을 지워라 · 8×8 블록 퍼즐 · 1인용',
    path: 'games/block/', image: 'shared/images/card-block.png', open: false, channels: ['block-lobby'] },
  { id: 'swipe', name: '시아스와이프', desc: '1 더하기 2는 3! 같은 숫자 정령을 합쳐 키워라 · 4×4 숫자 퍼즐 · 1인용',
    path: 'games/swipe/', image: 'shared/images/card-swipe.png', open: false, channels: ['swipe-lobby'] },
  { id: 'fruit', name: '시아과일', desc: '과일을 떨어뜨려 같은 과일끼리 합쳐라 · 수박을 만드는 물리 퍼즐 · 1인용',
    path: 'games/fruit/', image: 'shared/images/card-fruit.png', open: false, channels: ['fruit-lobby'] },
  { id: 'nyang', name: '시아집사', desc: '아기 고양이를 입양해 밥 주고 놀아 주며 친해지기 · 고양이 키우기 · 1인용',
    path: 'games/nyang/', image: 'shared/images/card-nyang.png', open: false, channels: ['nyang-lobby'] },
  { id: 'box', name: '시아상자', desc: '정령과 함께 상자를 밀어 제자리에 · 한 판씩 이어지는 상자 밀기 퍼즐 · 1인용',
    path: 'games/box/', image: 'shared/images/card-box.png', open: false, channels: ['box-lobby'] },
  { id: 'traffic', name: '시아트래픽', desc: '꽉 막힌 십이지 친구들을 하나씩 빼내요 · 한 판씩 이어지는 길 비우기 퍼즐 · 1인용',
    path: 'games/traffic/', image: 'shared/images/card-traffic.png', open: false, channels: ['traffic-lobby'] },
  { id: 'hive', name: '시아벌집', desc: '벌집 판 위에서 한 칸씩 · 베어서 뺏고 또 뺏는 십이지 전술 퍼즐 · 1인용',
    path: 'games/hive/', image: 'shared/images/card-hive.png', open: false, channels: ['hive-lobby'] },
  { id: 'bls', name: '시아블럭스와이프', desc: '구덩이를 끌어 같은 색 솜뭉치를 쏙쏙 담는 퍼즐 · 시간 제한 없음 · 1인용',
    path: 'games/bls/', image: 'shared/images/card-bls.png', open: false, channels: ['bls-lobby'] },
  { id: 'wall', name: '시아벽바둑', desc: '말을 움직이고 벽을 세워 더 넓은 땅을 차지해요 · 7×7 전략 보드게임 · 1:1 대전 · 빠른 대전 · AI 대전',
    path: 'games/wall/', image: 'shared/images/card-wall.png', open: false, channels: ['wall-lobby'] },
  { id: 'walk', name: '시아산책', desc: '십이지 친구들과 공원을 달리며 연못 · 울타리를 뛰어넘어요 · 가로 화면 점프 · 1인용',
    path: 'games/walk/', image: 'shared/images/card-walk.png', open: false, channels: ['walk-lobby'] },
  { id: 'bubble', name: '시아보글', desc: '거품으로 요괴를 가두고 톡! 터뜨려요 · 십이지 보글보글 · 가로 화면 · 혼자 또는 둘이 협동',
    path: 'games/bubble/', image: 'shared/images/card-bubble.png', open: false, channels: ['bubble-lobby'] },
  { id: 'war', name: '시아대전', desc: '청군 · 홍군 십이지 부대로 지도를 차지하고 옆에서 보는 전투를 벌여요 · 가로 화면 전략 액션 · 혼자 또는 1:1 대전',
    path: 'games/war/', image: 'shared/images/card-war.png', open: false, channels: ['war-lobby'] },
  { id: 'dungeon', name: '시아던전', desc: '기사 · 마법사 · 엘프 · 성직자 · 도적이 되어 요괴에게 빼앗긴 십이지 땅을 되찾아요 · 가로 화면 벨트스크롤 액션 RPG · 혼자 또는 둘이 협동',
    path: 'games/dungeon/', image: 'shared/images/card-dungeon.png', open: false, channels: ['dungeon-lobby'] },
  { id: 'yokai', name: '시아요괴행', desc: '십이지 친구와 요괴가 들끓는 밤길을 달려 보스를 물리쳐요 · 12맵 · 가로 화면 횡스크롤 액션 · 1인용',
    path: 'games/yokai/', image: 'shared/images/card-yokai.png', open: false, channels: ['yokai-lobby'] },
  { id: 'dodge', name: '시아피구', desc: '십이지 친구들과 팀을 짜서 요괴 팀과 피구 한 판 · 필살슛 · 1:1 대전 · 가로 화면',
    path: 'games/dodge/', image: 'shared/images/card-dodge.png', open: false, channels: ['dodge-lobby'] },
  { id: 'siege', name: '시아공성전', desc: '십이지 영웅을 불러 요괴 성을 무너뜨려요 · 가로 화면 공성 대전 · 혼자 또는 1:1 대전',
    path: 'games/siege/', image: 'shared/images/card-siege.png', open: false, channels: ['siege-lobby'], tabs: ['siege', 'siegepvp'] },
  { id: 'openvillage', name: '오픈빌리지', desc: '모두가 같이 쓰는 넓은 땅에 건물을 지어요 · 알바 · 서리 · 농촌에서 미래 도시까지 · 함께 키우는 마을',
    path: 'games/openvillage/', image: 'shared/images/card-openvillage.png', open: false, channels: ['openvillage-lobby'] },
  // 3D 공중전 (Three.js): 서버가 판을 다시 돌려 보지 않고 범위 · 시간만 본다. '시아에이스 3D' 로 쓰지 않는다 — 처음부터 '해피' 이름
  { id: 'ace3d', name: '해피에이스 3D', desc: '제트기를 몰고 적기를 락온해 격추해요 · 임무 6개 · 가로 화면 3D 공중전 · 1인용',
    path: 'games/ace3d/', image: 'shared/images/card-ace3d.png', open: false, channels: ['ace3d-lobby'] },
  // 아래 여섯은 로비의 '엘리멘탈' 묶음 (엘리멘탈 나이츠 세계관)
  // 방치형 RPG: 상태를 서버가 계산한다 (idle-action). 해피코인은 하루 임무로만 (판 기록 sia_coin_logs 없음 → plays: [])
  { id: 'idle', name: '엘리멘탈 나이츠 키우기', desc: '네 원소 기사가 알아서 싸우고, 꺼 둔 동안 쌓인 보상으로 키우는 방치형 RPG · 세로 화면 · 1인용',
    path: 'games/idle/', image: 'shared/images/card-idle.png', open: false, channels: ['idle-lobby'], plays: [] },
  // 1:1 대결: 판이 끝나면 입력 기록을 서버가 다시 돌린다 (hduel-finish). 상대는 AI 또는 다른 사람이 저장한 덱
  { id: 'hduel', name: '엘리멘탈 듀얼', desc: '네 원소의 기사와 보스 5장으로 덱을 짜고, 소환하고 합쳐 겨루는 1:1 대결 · 세로 화면 · 1인용',
    path: 'games/hduel/', image: 'shared/images/card-hduel.png', open: false, channels: ['hduel-lobby'] },
  // 가챠 RPG: 상태를 서버가 계산한다 (hsummon-action). 해피코인은 쓰기만 한다 (판 기록 sia_coin_logs 없음 → plays: [])
  { id: 'hsummon', name: '엘리멘탈 소환사', desc: '엘리멘탈 나이츠의 기사 · 보스 · 몬스터 53종을 뽑아 4명 팀으로 싸우는 턴제 RPG · 세로 화면 · 1인용',
    path: 'games/hsummon/', image: 'shared/images/card-hsummon.png', open: false, channels: ['hsummon-lobby'], plays: [] },
  // 3D 핵앤슬래시 (Three.js): 상태는 서버가 계산하고(edungeon-action) 전투는 다시 돌려 보지 않고 범위 · 시간만 본다
  { id: 'edungeon', name: '엘리멘탈 나이츠: 원소의 심연', desc: '원소 기사로 몬스터 무리를 쓸고 장비를 모으며 심연을 내려가는 3D 액션 RPG · 세로 화면 · 1인용',
    path: 'games/edungeon/', image: 'shared/images/card-edungeon.png', open: false, channels: ['edungeon-lobby'] },
  // 1인용 3D 액션 RPG (Three.js): 서버가 판을 다시 돌려 보지 않고 구역 순서 · 시간만 본다 (*_ebell.sql). 이야기 8장 · 엔딩 넷
  { id: 'ebell', name: '엘리멘탈 나이츠: 멈춘 종', desc: '여섯 기사가 세 시대를 오가며 멈춘 종을 다시 울리는 3D 액션 RPG · 가로 화면 · 1인용',
    path: 'games/ebell/', image: 'shared/images/card-ebell.png', open: false, channels: ['ebell-lobby'] },
  // 다른 저장소의 게임(Godot 브라우저판): 랭킹 · 해피코인은 없다 (tabs: [])
  { id: 'knights', name: '엘리멘탈 나이츠', desc: '네 원소의 기사가 되어 함께 사냥하고 겨루는 온라인 RPG · 가로 화면 · 파티 · 결투 · 기사단',
    path: 'games/knights/', image: 'shared/images/card-knights.png', open: false, channels: ['knights-lobby'], tabs: [], plays: [] },
  // 방탈출: 다른 저장소의 Godot 게임을 여는 페이지 (shared/godot-page). 랭킹 · 해피코인 · 미션 · 업적 없음 (주인 2026-12-29) → tabs · plays 는 빈 목록
  { id: 'castle', name: '캐슬이스케이프', desc: '시간이 멈춘 마법학교를 마법과 단서로 빠져나가는 1인칭 방탈출 · 가로 화면 · 1인용',
    path: 'games/castle/', image: 'shared/images/card-castle.png', open: false, channels: ['castle-lobby'], tabs: [], plays: [] },
  { id: 'photo', name: '타임 픽쳐', desc: '사진 속으로 들어가 과거를 바꾸면 지금의 방이 달라지는 사진관 방탈출 · 가로 화면 · 1인용',
    path: 'games/photo/', image: 'shared/images/card-photo.png', open: false, channels: ['photo-lobby'], tabs: [], plays: [] },
  { id: 'overtime', name: '워크 오버타임', desc: '퇴근만 하면 되는데 회사가 놓아 주지 않는 코믹 방탈출 · 가로 화면 · 1인용',
    path: 'games/overtime/', image: 'shared/images/card-overtime.png', open: false, channels: ['overtime-lobby'], tabs: [], plays: [] },
  { id: 'nighttrain', name: '심야 열차', desc: '역마다 문이 잠깐 열리는 동안 내려서 단서를 찾아 오는 막차 방탈출 · 가로 화면 · 1인용',
    path: 'games/nighttrain/', image: 'shared/images/card-nighttrain.png', open: false, channels: ['nighttrain-lobby'], tabs: [], plays: [] },
  { id: 'dollhouse', name: '인형의 집', desc: '작은 모형 집을 만지면 내가 있는 방이 똑같이 바뀌는 방탈출 · 가로 화면 · 1인용',
    path: 'games/dollhouse/', image: 'shared/images/card-dollhouse.png', open: false, channels: ['dollhouse-lobby'], tabs: [], plays: [] },
  { id: 'dreammart', name: '꿈속 편의점', desc: '새벽마다 오는 이상한 손님에게 원하는 물건을 골라 주는 방탈출 · 가로 화면 · 1인용',
    path: 'games/dreammart/', image: 'shared/images/card-dreammart.png', open: false, channels: ['dreammart-lobby'], tabs: [], plays: [] },
  // 미연시: 다른 저장소의 게임을 여는 페이지. 방탈출과 같이 랭킹 · 해피코인 · 미션 · 업적 없음 (주인 2026-12-29)
  { id: 'christmas', name: '크리스마스의꿈', desc: '크리스마스 이브까지 21일, 눈 오는 바닷가 동네에서 열 명을 만나는 연애 어드벤처 · 가로 화면 · 1인용',
    path: 'games/christmas/', image: 'shared/images/card-christmas.png', open: false, channels: ['christmas-lobby'], tabs: [], plays: [] },
  { id: 'valentine', name: '발렌타인데이', desc: '밤의 학교에 갇혀 이름을 되찾는 1인칭 공포 게임 · 깜짝 놀라는 장면 있음 · 가로 화면 · 1인용',
    path: 'games/valentine/', image: 'shared/images/card-valentine.png', open: false, channels: ['valentine-lobby'], tabs: [], plays: [] },
];

/**
 * 로비 묶음. 로비 첫 화면은 묶음 카드이고, 누르면 그 묶음의 게임 카드가 나온다.
 * 이름에는 '시아'를 넣지 않는다 (shared/brand.js 가 닉네임으로 바꾸지 않게).
 * 보이는 게임이 없는 묶음은 로비에 나오지 않는다 (카드·카지노: 두 게임 모두 hidden 이라 본 로비에는 묶음째 없다 — cards/ 페이지가 그 자리).
 * image (선택): 묶음 카드 전용 그림 (저장소 맨 위 기준 주소, 16:10). 없거나 못 불러오면 로비가 멤버 카드 콜라주를 그린다.
 * 가로본능: 가로 화면 전용 게임 (shared/orientation.js 로 세로면 '가로로 돌려주세요' 안내). 시아탱크가 첫 게임, 시아산책 · 시아보글 · 시아대전 · 시아던전 · 시아요괴행 · 시아피구 · 시아공성전 · 해피에이스 3D가 뒤를 잇는다.
 *   게임 주소(games/tank/)·id·game_open:tank·접속자 채널·랭킹은 그대로 — 로비에서 보이는 묶음만 바뀐다.
 * top (선택): 로비 맨 위에 고정 (NEW · 많이 한 순서보다 앞). 엘리멘탈 = 엘리멘탈 나이츠 · 엘리멘탈 나이츠 키우기 · 엘리멘탈 듀얼 · 엘리멘탈 소환사 · 엘리멘탈 나이츠: 원소의 심연 · 엘리멘탈 나이츠: 멈춘 종 (2026-12-24 주인.
 *   그 전에는 엘리멘탈 나이츠 하나뿐인 묶음 'knights' 였다). 전용 그림이 없어 멤버 카드 콜라주로 그린다.
 *   다른 묶음처럼 누르면 #g=elemental 로 그 묶음의 열린 게임들이 나온다. 보이는(열린) 게임이 하나뿐이면 그 게임 카드처럼 그리고 바로 게임으로 간다.
 */
export const GROUPS = [
  { id: 'elemental', icon: '🔮', name: '엘리멘탈', top: true, games: ['knights', 'idle', 'hduel', 'hsummon', 'edungeon', 'ebell'] },
  { id: 'cards', icon: '🃏', name: '카드·카지노', image: 'shared/images/group-cards.webp', games: ['matgo', 'gostop', 'casino'] },
  { id: 'rpg', icon: '⚔️', name: '모험·RPG', image: 'shared/images/group-rpg.webp', games: ['twelve', 'tower', 'finger', 'card'] },
  { id: 'action', icon: '🔥', name: '액션·슈팅', image: 'shared/images/group-action.webp', games: ['survival', 'ace', 'charge'] },
  { id: 'sports', icon: '🏃', name: '스포츠', image: 'shared/images/group-sports.webp', games: ['race', 'volleyball'] },
  { id: 'puzzle', icon: '🧩', name: '퍼즐·전략', image: 'shared/images/group-puzzle.webp', games: ['pang', 'block', 'swipe', 'fruit', 'box', 'traffic', 'hive', 'bls', 'wall', 'defense'] },
  { id: 'grow', icon: '🌱', name: '키우기', image: 'shared/images/group-grow.webp', games: ['village', 'nyang', 'openvillage'] },
  { id: 'landscape', icon: '📱', turn: true, name: '가로본능', image: 'shared/images/group-landscape.webp', games: ['tank', 'walk', 'bubble', 'war', 'dungeon', 'yokai', 'dodge', 'siege', 'ace3d'] },
  // 방탈출 (주인 2026-12-29): 랭킹 · 해피코인과 상관없는 게임. 계속 늘어난다 — 넣는 법은 docs/new-game.md '방탈출'. 하나뿐일 때는 묶음 카드를 누르면 바로 그 게임으로 간다
  { id: 'escape', icon: '🗝️', name: '방탈출', games: ['castle', 'photo', 'overtime', 'nighttrain', 'dollhouse', 'dreammart'] },
  // 미연시 (주인 2026-12-29): 랭킹 · 해피코인과 상관없는 게임
  { id: 'love', icon: '💝', name: '미연시', games: ['christmas', 'valentine'] },
];

/** 카드 페이지 주소 (HAPPY WORLD 최상위 기준) */
export const CARDS_PATH = 'cards/';
/**
 * 지금 페이지가 '카드 쪽' 인가: cards/ 페이지이거나 숨긴 게임(hidden)의 페이지.
 * (이 파일은 빌드에 넣지 않고 shared/ 에서 그대로 불러 쓴다 → 최상위 = 이 파일의 한 칸 위. 브라우저 밖 · 알 수 없으면 false)
 */
export const CARD_SITE = (() => {
  try {
    if (typeof location === 'undefined') return false;
    const root = new URL('../', import.meta.url).href;
    const here = location.href.split(/[?#]/)[0];
    if (!here.startsWith(root)) return false;
    const rel = decodeURIComponent(here.slice(root.length));
    return rel.startsWith(CARDS_PATH) || GAMES.some((g) => g.hidden && rel.startsWith(g.path));
  } catch {
    return false;
  }
})();
/** 이 페이지에서 보이는 게임: 본 로비 쪽은 숨긴 게임을 뺀 것, 카드 쪽은 숨긴 게임만 */
const shownHere = (g) => !!g.hidden === CARD_SITE;
export const VISIBLE_GAMES = GAMES.filter(shownHere);
/** 이 페이지에서 보이지 않는 게임인가 (게임 id. 목록에 없는 id 는 false) */
export const isHidden = (id) => { const g = GAMES.find((x) => x.id === id); return !!g && !shownHere(g); };
/** 그 게임에서 '뒤로 · 나가기' 로 돌아갈 곳 (HAPPY WORLD 최상위 기준): 숨긴 게임은 카드 페이지, 나머지는 본 로비 */
export const lobbyPath = (game) => (game?.hidden ? CARDS_PATH : 'index.html');

/** 랭킹 창 탭 id들 (게임 목록 순서. 모든 게임 — 랭킹 창이 isHidden 으로 이 페이지에 보일 것만 고른다) */
export const RANK_TABS = [...new Set(GAMES.flatMap((g) => g.tabs ?? [g.id]))];
/** 랭킹 탭 → 게임 id (여러 게임이 같이 쓰는 탭은 목록에서 먼저 나온 게임: 냥 랭킹 'matgo' = 맞고 · 고스톱) */
export const TAB_GAME = Object.fromEntries(GAMES.flatMap((g) => (g.tabs ?? [g.id]).map((t) => [t, g.id])).reverse());
/** 그 탭을 쓰는 게임이 하나라도 열려 있나 (open: 게임 id → 열림) */
export const tabOpen = (tab, open) => GAMES.some((g) => (g.tabs ?? [g.id]).includes(tab) && !!open[g.id]);
/** 해피코인 기록의 게임 id → 랭킹 탭 (그 게임의 첫 탭). 목록에 없는 id(예전 백발백중 'target')는 그 이름의 탭 (탭이 없으면 세지 않는다) */
export const PLAY_TAB = Object.fromEntries(GAMES.flatMap((g) => (g.plays ?? [g.id]).map((p) => [p, (g.tabs ?? [g.id])[0]])));

/**
 * 로비 카드 그림 주소: image 가 .png 면 옆의 같은 이름 .webp (scripts/make-webp.py 가 만든다, 4분의 1 크기).
 * image 는 .png 로 둔다 — 그림 생성 스크립트 · 다른 브랜치 · 테스트가 PNG 경로를 쓴다. webp 가 없으면 화면은 onerror 로 PNG 를 다시 받는다.
 */
export const cardImage = (g) => g.image.replace(/\.png$/, '.webp');

/** 로비 카드로 펼친 목록: parts 가 있는 게임(카지노)은 그 게임들로 (id·open 은 원래 게임 것) */
export function expandParts(games) {
  return games.flatMap((g) => g.parts ? g.parts.map((p) => ({ ...g, ...p, parts: undefined })) : [g]);
}

/** 게임이 속한 묶음 (없으면 null) */
export function groupOf(id) {
  return GROUPS.find((c) => c.games.includes(id)) ?? null;
}

const KEY = 'game_open:';

/**
 * 게임별 오픈 여부 { tank: true, ... }. DB에 값이 없는 게임은 목록의 기본값.
 * 서버에서 못 읽으면 예외 (부르는 쪽에서 정한다).
 */
export async function loadGameOpen() {
  const { data, error } = await supabase.from('app_settings').select('key,value').like('key', `${KEY}%`);
  if (error) throw error;
  const saved = new Map((data ?? []).map((r) => [String(r.key).slice(KEY.length), r.value]));
  return Object.fromEntries(GAMES.map((g) => [g.id, typeof saved.get(g.id) === 'boolean' ? saved.get(g.id) : g.open]));
}

/** HAPPY WORLD 최상위 기준 상대 경로(예: 'games/casino/poker/')가 속한 게임. 게임 페이지가 아니면 null */
export function gameForPath(rel) {
  return GAMES.find((g) => rel.startsWith(g.path)) ?? null;
}
