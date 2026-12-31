/**
 * 스모크 테스트할 게임 목록. 새 게임을 만들면 여기에 한 줄 넣는다.
 *  dir       games/ 아래 폴더 (맞고·카지노는 games/dist 안의 matgo · casino)
 *  query     주소 뒤에 붙일 것 (기본 '?local=1' — 로그인 없이 도는 테스트 모드, localhost 에서만 켜진다)
 *  landscape 가로 화면으로 연다
 *  start     처음 화면에서 차례로 누를 것 (Playwright 선택자). 없으면 처음 화면만 본다
 *  settle    처음 화면을 기다리는 ms (기본 2500),  play 시작 뒤 돌려 보는 ms (기본 3000)
 *  wait      start 의 버튼 하나가 보일 때까지 기다리는 ms (기본 10000). 그만큼 테스트 제한 시간(60초)도 늘어난다
 *  own       브라우저를 혼자 쓴다 (playwright.config.ts 가 묶음을 따로 만든다). GPU 없이 그리면 너무 무거워, 같은 브라우저를
 *            이어 쓰는 다음 게임의 화면 찍기가 'Unable to capture screenshot' 으로 실패하던 게임에만
 *  glLoss    시작한 뒤 '휴대폰에서 오래 다른 앱에 갔다 오기'를 흉내 낸다: 숨김 → 2D 캔버스 비우기 + WebGL 잃기 → 되살림 → 보임,
 *            그 뒤 비웠던 그림이 다 돌아왔는지 본다 (shared/gl-guard.js). Phaser 게임 하나 · Canvas 2D 게임 하나 이상
 */
export interface SmokeGame {
  dir: string;
  name: string;
  query?: string;
  landscape?: boolean;
  start?: string[];
  settle?: number;
  play?: number;
  wait?: number;
  own?: boolean;
  glLoss?: boolean;
}

export const GAMES: SmokeGame[] = [
  // 맞고·카지노는 로그인 없이는 로비로 돌려보낸다 → 열리면서 오류가 없는지만 본다
  { dir: 'matgo', name: '맞고', query: '' },
  { dir: 'gostop', name: '고스톱', query: '', landscape: true },
  { dir: 'casino', name: '카지노', query: '' },
  { dir: 'tank', name: '탱크', landscape: true, start: ['#ai','#start'] },
  { dir: 'running', name: '레이스', start: ['#run','#go'] },
  { dir: 'volleyball', name: '배구', start: ['#ai','#start','[data-go]'] },
  { dir: 'survival', name: '서바이벌', start: ['#go','#next'] },
  { dir: 'defense', name: '디펜스', start: ['#go','button.region >> nth=0','text=1-1 들판 어귀','#start'] },
  { dir: 'village', name: '마을', start: ['text=짓기'] },
  { dir: 'charge', name: '돌격대', start: ['#go','text=쥐의 들판'] },
  { dir: 'finger', name: '핑거', start: ['#go','#start'] },
  { dir: 'twelve', name: '열두길', start: ['#skip','#go','text=들머리'] },
  { dir: 'tower', name: '의탑', start: ['#next','#next','#next','#next','#go'], glLoss: true },
  { dir: 'card', name: '카드배틀', start: ['#new'], glLoss: true },
  { dir: 'pang', name: '팡팡', start: ['button.stage.next','button.btn.primary:has-text(\'시작\')'], glLoss: true },
  { dir: 'ace', name: '에이스', start: ['button.mode.arcade','#goBtn','#coachGo'] },
  { dir: 'block', name: '블록', start: ['#startBtn'] },
  { dir: 'swipe', name: '스와이프', start: ['#startBtn', '#hOk'] },
  { dir: 'fruit', name: '과일', start: ['#startBtn'] },
  { dir: 'nyang', name: '집사', start: ['button.kitten','#adoptGo'] },
  { dir: 'box', name: '상자', start: ['#startBtn','canvas#board'] },
  { dir: 'traffic', name: '트래픽', start: ['#startBtn','canvas#board'] },
  { dir: 'hive', name: '벌집', start: ['#startBtn','canvas#board'] },
  { dir: 'bls', name: '블럭스와이프', start: ['#startBtn','canvas#board'] },
  { dir: 'walk', name: '산책', landscape: true, start: ['#advBtn','button.stage >> nth=0','#goBtn'] },
  { dir: 'bubble', name: '보글', landscape: true, start: ['#solo', '#go'] },
  // 둘이 하기 화면(2P 정보판 · 두 캐릭터): Supabase 가 막혀 있으니 테스트 모드의 봇 친구로
  { dir: 'bubble', name: '보글 둘이(봇)', landscape: true, query: '?local=1&duo=bot', start: ['#duo', '#go'] },
  { dir: 'war', name: '대전', landscape: true, start: ['#soloBtn','#goBtn','#endBtn'] },
  // 혼자 하기 → 직업 고르기 → 1장 시작 (1장 첫 구간까지만, PRD)
  { dir: 'dungeon', name: '던전', landscape: true, start: ['#solo', '#go'] },
  { dir: 'yokai', name: '요괴행', landscape: true, start: ['#advBtn','#storySkip','button.mapcard >> nth=0','#goBtn'] },
  // 혼자하기 → 지도 1-1 → 출전 (요괴 성 공략 판)
  { dir: 'siege', name: '공성전', landscape: true, start: ['#soloBtn', 'button.stage >> nth=0', '#goBtn'] },
  // 친구 방에 테스트용 봇 상대 → 둘 다 준비 → 락스텝 대전
  { dir: 'siege', name: '공성전 대전(봇)', landscape: true, query: '?local=1&bot=1', start: ['#roomReady'], play: 5000 },
  { dir: 'siege', name: '공성전 무한 방어', landscape: true, query: '?local=1&all=1', start: ['#endlessBtn', '#goBtn'], play: 4000 },
  { dir: 'siege', name: '공성전 오늘의 도전', landscape: true, query: '?local=1&all=1', start: ['#dailyBtn', '#goBtn'], play: 4000 },
  { dir: 'siege', name: '공성전 밴(봇)', landscape: true, query: '?local=1&bot=1&ban=1', start: ['#roomReady', '.bancard >> nth=1'], play: 5000 },
  // 첫 임무 → 브리핑 → 출격 (Three.js — CI 는 GPU 없이 그려 느리다: 게임이 알아채고 절반 크기로 그린다)
  { dir: 'ace3d', name: '에이스 3D', landscape: true, start: ['button.mission >> nth=0', '#goBtn'] },
  // 연습 → 팀 짜기 → 경기 시작
  { dir: 'dodge', name: '피구', landscape: true, start: ['#practiceBtn', '#teamGo'] },
  // 땅 가운데를 눌러 짓기 창을 열고 논밭을 짓는다 (테스트 모드는 봇 이웃이 깔린 땅)
  { dir: 'openvillage', name: '빌리지', start: ['canvas#map', 'button.card:has-text(\'논밭\')'] },
  // Godot 브라우저판 (84MB): 처음이라 다운로드 창이 뜬다 → 받고 나서 시작하면 로그인 화면까지.
  // 84MB 를 조각 280여 개로 받아 브라우저 저장소에 넣는 데 GitHub 검사에서는 몇 초지만, 바쁜 윈도우 컴퓨터에서는 10초에 절반쯤 받는다 → 넉넉히
  { dir: 'knights', name: '엘리멘탈 나이츠', landscape: true, start: ['#dlBtn', '#dlGo'], play: 15000, wait: 120_000 },
  // 방탈출 여섯 편 (Godot 브라우저판, 하나에 약 30~45MB): 다운로드 창 → 시작 → 제목 화면까지
  { dir: 'castle', name: '캐슬이스케이프', landscape: true, start: ['#dlBtn', '#dlGo'], play: 12000, wait: 120_000 },
  { dir: 'photo', name: '타임 픽쳐', landscape: true, start: ['#dlBtn', '#dlGo'], play: 12000, wait: 120_000 },
  { dir: 'overtime', name: '워크 오버타임', landscape: true, start: ['#dlBtn', '#dlGo'], play: 12000, wait: 120_000 },
  { dir: 'nighttrain', name: '심야 열차', landscape: true, start: ['#dlBtn', '#dlGo'], play: 12000, wait: 120_000 },
  { dir: 'dollhouse', name: '인형의 집', landscape: true, start: ['#dlBtn', '#dlGo'], play: 12000, wait: 120_000 },
  { dir: 'dreammart', name: '꿈속 편의점', landscape: true, start: ['#dlBtn', '#dlGo'], play: 12000, wait: 120_000 },
  // 미연시: 발렌타인데이는 방탈출과 같은 페이지(Godot), 크리스마스의꿈은 Phaser 라 캔버스만 있다 → 그림을 받을 시간을 두고 아무 데나 한 번 누른다
  { dir: 'valentine', name: '발렌타인데이', landscape: true, start: ['#dlBtn', '#dlGo'], play: 12000, wait: 120_000, own: true },
  { dir: 'christmas', name: '크리스마스의꿈', landscape: true, start: ['#game canvas'], play: 8000 },
  // 첫 화면에서 시작을 누르면 바로 싸운다 (테스트 모드: 이 기기에만 저장) → 탭을 옮겨 본다
  { dir: 'idle', name: '키우기', start: ['#startBtn', '#tabKnight', '#tabGear', '#tabTrain'] },
  { dir: 'hduel', name: '엘리멘탈 듀얼', start: ['#startBtn', '#summonBtn', '#summonBtn', '#readyBtn'] },
  // 테스트 모드 (?local=1) 에서는 처음 온 사람의 튜토리얼 가림막이 뜨지 않는다 (games/hsummon/src/tut.ts 의 tutWanted) → 전처럼 바로 1-1 까지
  { dir: 'hsummon', name: '엘리멘탈 소환사', start: ['#pick_k_fire', '.pop [data-close]', '[data-st="0"]', '#go', '#skip'] },
  // 튜토리얼 (&tut=1): 가림막의 뚫린 곳만 눌린다 — 첫 뽑기 → 편성 (넣을 동료는 그때그때 달라 data-tut 표시로 찾는다) → 1-1 → 전투의 첫 안내까지. 누르는 곳이 11번이라 느린 컴퓨터에서 60초를 넘겨, wait 로 여유를 준다
  { dir: 'hsummon', name: '엘리멘탈 소환사 튜토리얼', query: '?local=1&tut=1', start: ['#pick_k_fire', '#tabGacha', '#free10', '.pop [data-close]', '#tabTeam', '.teamrow .cc.empty', '.clist [data-tut="bench"]', '#tabAdv', '[data-st="0"]', '#go', '#skip'], wait: 60_000 },
  // 거점 → 층 선택 → 1층에서 싸운다 (Three.js — CI 는 GPU 없이 그려 느리다: 게임이 알아채고 작게 그린다)
  // 3D 게임 둘은 CI 의 소프트웨어 그리기로 45~59초가 걸려 60초 제한에 닿곤 했다 → wait 로 여유를 준다
  { dir: 'ebell', name: '멈춘 종', landscape: true, start: ['#start', '#dSkip'], wait: 60_000 },
  { dir: 'edungeon', name: '엘리멘탈 나이츠: 원소의 심연', start: ['#startBtn', '#pick [data-go]', '#goBtn', '[data-f="1"]'], wait: 60_000 },
  // AI 대전 (보통) 시작 → 첫 말 놓기 화면
  { dir: 'wall', name: '벽바둑', start: ['#ai', '#start', '#coachGo', 'svg.board'] },
];
