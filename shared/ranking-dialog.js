// HAPPY WORLD 랭킹 창 (로비와 시아탱크가 같이 쓴다).
//   탭: 💣 시아탱크(승패) · 🪙 카지노 · 💰 맞고 · 🏁 시아레이스(오늘의 도전 · 주간 · 최고 기록) · 🏐 시아배구(승수) · 👹 시아서바이벌(맵별 생존 시간)
//   🏆 전체랭킹 탭은 언제나 맨 앞: 열린 게임마다 1등인 것의 합 (getOverallRanking). 그 뒤 게임 탭 순서는 내가 많이 한 게임 순 (my_play_counts — 해피코인을 받은 판 수, 115). 로비에서 열면 맨 앞 탭부터
//   탭은 관리자가 로비에서 연 게임만 보인다 (shared/games.js 의 game_open). 닫힌 게임 안에서 연 창은 그 게임 탭만 예외
//   등급: 해 상위 10% · 달 30% · 별 60% · 그 외 구름 (shared/rank.js)
//   시아레이스 탭은 [오늘의 도전(처음) · 주간 · 최고 기록]. 최고 기록은 순위 기준, 한 명씩: 1위 해 · 2위 달 · 3위 별 · 4위부터 구름 (RACE_TIERS, raceTierOfPlace).
//   오늘의 도전 · 주간(096_race_weekly.sql: 한국 시간 월~일, 이번 주 최고 기록 순 + 지난주 🥇🥈🥉)은 다른 게임과 같은 비율
//   시아배구는 승수 순위 기준 (시아탱크와 같은 비율). 1승도 없으면 구름
//   시아서바이벌은 맵마다 따로: 생존 시간 → 클리어 → 처치 수 → 먼저 달성한 순. 등급은 그 맵 안의 순위 기준
//   시아서바이벌 무한 모드는 4분 모드와 따로 (모드 전환 줄): 생존 시간 → 처치 수 → 먼저 달성한 순
//   시아마을은 번영도 순 → 먼저 달성한 순. 줄마다 [구경]으로 그 마을에 가 볼 수 있다
//   시아집사도 줄마다 [구경]으로 그 집에 놀러 가 볼 수 있다 (games/nyang/?visit=, 135_nyang_visit.sql)
//   시아열두길은 레벨 랭킹(레벨 → 경험치 → 먼저 달성한 순)과 끝없는 탑 랭킹(최고 층 → 걸린 시간 → 먼저 달성한 순)이 따로다
//   오늘의 도전(DAILY_TABS: 레이스 · 서바이벌 · 돌격대 · 핑거 · 디펜스 · 카드배틀 · 블록 · 스와이프 · 과일 · 에이스 · 산책): 모드 고르기 줄(에이스 · 산책은 .amodes · .wmodes 끝)의 "오늘의 도전" → 그날 순위 상위 50명 + 내 순위 (shared/daily.js, 082_daily.sql). ◀ ▶ 로 30일 전까지
// 색은 DESIGN.md / shared/theme.css 값을 그대로 적는다 (시아탱크는 --panel 같은 변수 이름을 다른 뜻으로 써서 변수를 빌려 쓸 수 없다).
import { getRanking, formatAmount, RANKINGS } from './wallet.js';
import { withTiers, tierSvg, tierOfPlace } from './rank.js';
import { supabase } from './supabase.js';
import { CARD_SITE, GAMES, isHidden, loadGameOpen, RANK_TABS, TAB_GAME, PLAY_TAB, tabOpen } from './games.js';
import { ALL_CHARACTER_IDS } from './characters.js';
import { DAILY_ON, loadDailyRanking, localDailyDay } from './daily.js';
import { isXmas, CANDY_STRIPE } from './season.js';
import { watchRankRows } from './profile.js';
import { LEAGUE_GAMES, leagueUnit, loadLeagueBoard } from './league.js';
import { PUZZLE_LEAGUE_GAMES, leagueBoardName, leagueRecordText, loadPuzzleLeagueBoard } from './puzzle-league.js';
import { weekendLeftText } from './weekend.js';

const STYLE_ID = 'sia-ranking-style';
// 탭 목록 · 탭 → 게임 · 해피코인 기록 id → 탭은 shared/games.js 의 게임 목록에서 온다 (RANK_TABS · TAB_GAME · PLAY_TAB).
// 새 탭은 이 파일의 세 곳에 한 줄씩: TAB_INFO(이름 · 설명) · BOARDS(전체랭킹에 세는 판) · SHOW(탭을 눌렀을 때 그리는 함수) — 빠지면 scripts/check-games.mjs 가 알려 준다.
/** 탭 → 게임 id. 관리자가 로비에서 연 게임의 탭만 보인다 */
const gameOfTab = (tab) => TAB_GAME[tab] ?? tab;
/**
 * 기본 탭 순서 = 게임 목록 순서 (내 기록을 받기 전, 그리고 판 수가 같을 때). 이 페이지에 보이는 게임의 탭만:
 * 본 로비 쪽은 숨긴 게임(games.js hidden: 맞고 · 카지노)의 탭이 없고 전체랭킹도 세지 않는다. 카드 쪽(cards/ · 맞고 · 카지노 페이지)은 그 두 탭만.
 */
const TAB_ORDER = RANK_TABS.filter((t) => !isHidden(gameOfTab(t)));
/** 게임 탭 앞에 언제나 두는 탭: 전체랭킹 · 퍼즐리그 (카드 쪽에는 없다) */
const HEAD_TABS = CARD_SITE ? [] : ['all', 'pleague'];
/**
 * 내가 많이 한 게임 순 탭 순서 (115_my_play_counts.sql 의 my_play_counts → { 게임 id: 판 수 }).
 * 판 수가 같으면 기본 순서. 마을처럼 기록이 없는 게임은 0판으로 친다
 */
export function sortTabsByPlays(counts) {
  const n = {};
  for (const [game, v] of Object.entries(counts ?? {})) { const t = PLAY_TAB[game] ?? game; n[t] = (n[t] ?? 0) + (Number(v) || 0); }
  return TAB_ORDER.slice().sort((a, b) => (n[b] ?? 0) - (n[a] ?? 0) || TAB_ORDER.indexOf(a) - TAB_ORDER.indexOf(b));
}

/**
 * 시아레이스 등급 기준: 역대 최고 기록 순위(race_ranking 의 place). 등급마다 한 명뿐이다.
 * games/running/src/game/ranking.ts 의 tierOfPlace 와 같이 고친다.
 */
export const RACE_TIERS = { gold: 1, silver: 2, bronze: 3 };
export const RACE_TOP = 100;
const RACE_INFO = { label: '🏁 레이스', note: '146m 최고 기록 순 (같은 기록은 먼저 세운 사람이 위)' };
const VOLLEY_INFO = { label: '🏐 배구', note: '경기 승수 순 · AI 대전 포함 (같으면 승률, 그다음 먼저 달성한 사람이 위)' };
export const VOLLEY_TOP = 100;
const SURVIVAL_INFO = { label: '👹 서바이벌', note: '맵별 생존 시간 순 (같으면 클리어한 기록, 그다음 처치 수, 먼저 달성한 사람이 위)' };
export const SURVIVAL_TOP = 100;
/** 시아서바이벌 모드: 4분 모드 · 헬 모드 · 무한 모드의 랭킹은 따로다 (창에는 4분 / 헬 / 무한 순으로 보인다) */
export const SURVIVAL_MODES = [
  { id: 'normal', name: '4분 모드' },
  { id: 'hell', name: '🔥 헬 모드' },
  { id: 'endless', name: '무한 모드' },
];
const SURVIVAL_ENDLESS_NOTE = '무한 모드 · 맵별 생존 시간 순 (같으면 처치 수, 그다음 먼저 달성한 사람이 위)';
const SURVIVAL_HELL_NOTE = '🔥 헬 모드 · 맵별 생존 시간 순 (같으면 클리어한 기록, 그다음 처치 수, 먼저 달성한 사람이 위)';
/** 시아서바이벌 맵 (games/survival/src/data/maps.ts 와 같은 순서·이름) */
export const SURVIVAL_MAPS = [
  { id: 'field', name: '들판' },
  { id: 'bamboo', name: '대나무 숲' },
  { id: 'palace', name: '달빛 궁궐' },
  { id: 'underworld', name: '황천길' },
];
/** 시아디펜스: 스테이지 랭킹과 끝없는 모드 랭킹은 따로다 (PRD 10장) */
const DEFENSE_INFO = { label: '🏯 디펜스', note: '모은 별 순 (같으면 클리어한 스테이지 수, 그다음 먼저 달성한 사람이 위)' };
const DEFENSE_ENDLESS_NOTE = '끝없는 모드 · 도달 웨이브 순 (같으면 먼저 달성한 사람이 위)';
export const DEFENSE_TOP = 100;
export const DEFENSE_MODES = [
  { id: 'stage', name: '스테이지' },
  { id: 'endless', name: '끝없는 모드' },
];
/** 시아돌격대: 스테이지 랭킹(모은 별)과 끝없는 길 랭킹(달린 거리)은 따로다 (games/charge/PRD.md 11장). 고르기 줄은 디펜스와 같이 쓴다 */
const CHARGE_INFO = { label: '⚔️ 돌격대', note: '모은 별 순 (같으면 클리어한 스테이지 수, 그다음 먼저 달성한 사람이 위)' };
const CHARGE_ENDLESS_NOTE = '끝없는 길 · 달린 거리 순 (같으면 먼저 달성한 사람이 위)';
export const CHARGE_MODES = [
  { id: 'stage', name: '스테이지' },
  { id: 'endless', name: '끝없는 길' },
];
/** 시아핑거: 스테이지 랭킹(모은 별)과 끝없는 탑 랭킹(올라간 층)은 따로다 (games/finger/PRD.md "랭킹 2종"). 고르기 줄은 디펜스·돌격대와 같이 쓴다 */
const FINGER_INFO = { label: '👆 핑거', note: '모은 별 순 (같으면 클리어한 스테이지 수, 그다음 먼저 달성한 사람이 위)' };
const FINGER_TOWER_NOTE = '끝없는 탑 · 올라간 층 순 (같으면 쓴 턴이 적은 사람, 그다음 먼저 달성한 사람이 위)';
export const FINGER_MODES = [
  { id: 'stage', name: '스테이지' },
  { id: 'tower', name: '끝없는 탑' },
];
/**
 * 시아열두길: 레벨 랭킹과 끝없는 탑 랭킹은 따로다 (games/twelve/PRD.md '랭킹과 해피코인'). 고르기 줄은 디펜스·돌격대·핑거와 같이 쓴다.
 * 레벨: 한 맵이라도 깬 사람. 끝없는 탑: 한 번이라도 들어가 본 사람 (1층을 못 깼으면 0층)
 */
const TWELVE_INFO = { label: '🗝️ 열두길', note: '레벨 순 (같으면 경험치, 그다음 먼저 달성한 사람이 위)' };
const TWELVE_TOWER_NOTE = '끝없는 탑 · 최고 층 순 (같으면 그 층까지 걸린 시간이 짧은 사람, 그다음 먼저 달성한 사람이 위)';
export const TWELVE_MODES = [
  { id: 'level', name: '레벨' },
  { id: 'tower', name: '끝없는 탑' },
];
/** 시아열두길 지형 이름 (games/twelve/src/data/regions.ts 의 REGION_TABLE 과 같은 순서) */
export const TWELVE_REGIONS = ['쥐의 들판', '소의 논밭', '호랑이 고개', '토끼의 달동산', '용의 연못', '뱀의 늪', '말의 성문', '양의 뜰', '원숭이의 누각', '닭의 새벽길', '개의 삼도천', '돼지의 염라전'];
/** 시아의탑: 오른 최고 층 → 레벨 → 먼저 달성한 순 (104_tower.sql 의 tower_ranking). 1층이라도 깬 사람만 */
const TOWER_INFO = { label: '🗼 탑', note: '오른 최고 층 순 (같으면 레벨이 높은 사람, 그다음 먼저 달성한 사람이 위)' };
/** 엘리멘탈 나이츠 키우기: 가장 멀리 깬 스테이지 → 먼저 달성한 순 (20261223053558_idle.sql 의 idle_ranking). 한 스테이지라도 깬 사람만 */
const IDLE_INFO = { label: '⚔️ 키우기', note: '가장 멀리 깬 스테이지 순 (같으면 먼저 달성한 사람이 위)' };
/** 해피에이스 3D: 임무 6개의 최고 점수 합 → 먼저 달성한 순 (*_ace3d.sql 의 ace3d_ranking). 임무를 하나라도 완료한 사람만 */
const ACE3D_INFO = { label: '✈️ 에이스 3D', note: '임무마다 가장 높은 점수를 더한 순 (같으면 먼저 달성한 사람이 위)' };
/** 멈춘 종: 기록을 세운 보스 수 → 그 기록의 합이 짧은 순 (*_ebell.sql 의 ebell_ranking). 보스 기록 도전을 한 번이라도 이긴 사람만 */
const EBELL_INFO = { label: '🔔 멈춘 종', note: '보스 기록 도전: 기록을 세운 보스가 많은 순 (같으면 기록의 합이 짧은 사람이 위)' };
/** 엘리멘탈 나이츠: 원소의 심연: 끝없는 심연의 가장 깊은 층 → 깬 시간이 짧은 순 (*_edungeon.sql 의 edungeon_ranking). 1층이라도 깬 사람만 */
const EDUNGEON_INFO = { label: '🔥 심연', note: '끝없는 심연에서 가장 깊이 내려간 순 (같으면 깬 시간이 짧은 사람이 위)' };
/** 엘리멘탈 소환사: 끝없는 탑 최고 층 → 먼저 오른 순 (*_hsummon.sql 의 hsummon_ranking). 1층이라도 깬 사람만 */
const HSUMMON_INFO = { label: '🔮 소환사', note: '끝없는 탑 최고 층 순 (같으면 먼저 오른 사람이 위)' };
/** 엘리멘탈 소환사 캐릭터 이름 (비공개 저장소 elemental-hsummon 의 _shared/hsummon/data.ts CHARS 와 같다 — 그 저장소의 테스트가 비교한다) */
const HSUMMON_NAMES = {"k_fire":"불 기사","k_water":"물 기사","k_wind":"바람 기사","k_earth":"땅 기사","k_lightning":"번개 기사","k_nature":"자연 기사","k_poison":"독 기사","k_gravity":"중력 기사","k_light":"빛 기사","k_dark":"어둠 기사","b_slime":"킹 슬라임","b_treant":"고목 트렌트","b_serpent":"지하 호수의 대뱀","b_sphinx":"태양 스핑크스","b_dragon":"서리 드래곤","b_fallen":"타락한 원소 기사","b_tower":"탑의 주인","b_giant":"결정을 삼킨 거인","b_guardian":"정령성의 수호 거신","b_sky":"천공의 군주","b_kraken":"심해의 크라켄","b_queen":"정원의 여왕","b_shade":"결정의 그림자","m_slime":"슬라임","m_rabbit":"뿔토끼","m_bee":"꽃벌","m_mushroom":"버섯 요정","m_treant":"나무 정령","m_boar":"멧돼지","m_bat":"박쥐","m_spider":"동굴 거미","m_droplet":"물방울 정령","m_scorpion":"전갈","m_sand_lizard":"모래 도마뱀","m_mummy":"미라","m_snow_wolf":"눈 늑대","m_ice_golem":"얼음 골렘","m_yeti":"설인","m_lava_slime":"용암 슬라임","m_fire_lizard":"화염 도마뱀","m_imp":"불꽃 임프","m_armor":"수호 갑옷","m_doll":"마법 인형","m_crow":"그림자 까마귀","m_crab":"거품 소라게","m_jelly":"전기 해파리","m_puffer":"가시 복어","m_fairy":"꽃 요정","m_sylph":"바람 정령","m_deer":"빛 사슴","m_prism":"프리즘 골렘","m_wisp":"중력 위습","m_shadow":"그림자 궁수"};
/** 엘리멘탈 듀얼: 다른 사람의 덱과 겨뤄 얻은 점수 → 먼저 달성한 순 (*_hduel.sql 의 hduel_ranking). 그 대결을 한 번이라도 한 사람만 */
const HDUEL_INFO = { label: '⚔️ 엘리멘탈 듀얼', note: '다른 사람의 덱과 겨룬 점수 순 (이기면 +20 · 지면 −10, 같으면 먼저 달성한 사람이 위)' };
/**
 * 시아카드배틀: 숙련(20261206002023_card_mastery_ranking.sql 의 card_mastery_ranking — 처음 열리고 전체랭킹에 세는 판) ·
 * 끝없는 모드 최고 칸(112_card.sql 의 card_endless_ranking) · 오늘의 도전 점수(daily_ranking 'card') 셋.
 * 고르기 줄은 디펜스·돌격대·핑거와 같이 쓰고, 두 단추(data-dm stage · endless)를 '숙련' · '끝없는 모드'로 바꿔 쓴다
 */
const CARD_INFO = { label: '🃏 카드배틀', note: '숙련 · 이야기 모드에서 깬 가장 높은 숙련 단계 순 (같으면 그 단계를 깬 영웅 수 · 깬 횟수가 많은 사람, 그다음 먼저 달성한 사람이 위)' };
const CARD_ENDLESS_NOTE = '끝없는 모드 · 올라간 최고 칸 순 (같으면 먼저 달성한 사람이 위)';
export const CARD_MODES = [{ id: 'mastery', name: '숙련' }, { id: 'endless', name: '끝없는 모드' }];
/** 시아팡팡: 모은 별 → 깬 스테이지 수 → 먼저 달성한 순 (111_pang.sql 의 pang_ranking). 별을 하나라도 모은 사람만 */
const PANG_INFO = { label: '💖 팡팡', note: '모은 별 순 (같으면 깬 스테이지 수, 그다음 먼저 달성한 사람이 위)' };
/**
 * 시아에이스: 모드마다 따로 (121_ace.sql 의 ace_ranking). 아케이드는 난이도별 점수(이어하기 전 점수만, 쉬움은 2026-12-01 에 없앰 — arcade_easy 기록은 남아 있지만 보이지 않는다),
 * 보스 러시는 12마리를 다 깬 시간이 짧은 순, 끝없는 모드는 버틴 시간이 긴 순. 고르기 줄은 이 탭에만 (.amodes)
 */
/**
 * 시아대전: 1:1 대전 승수 많은 순 · 혼자 하기 어려움 가장 적은 승리 턴 순 (156_war.sql 의 war_ranking, mode 'pvp' | 'hard') ·
 * 빠른 대전 실력 점수 순 (war_rating_ranking, mode 'rating'). 고르기 줄은 이 탭에만 (.warmodes)
 */
const WAR_INFO = { label: '⚔️ 대전', note: '같으면 먼저 달성한 사람이 위' };
export const WAR_MODES = [
  { id: 'pvp', name: '1:1 대전 승수', note: '1:1 대전 · 이긴 판 수 순' },
  { id: 'rating', name: '⚡ 실력 점수', note: '빠른 대전 점수 순 (1000점에서 시작 · 방에서 한 판은 빼고)' },
  { id: 'hard', name: '어려움 최단 턴', note: '혼자 하기 어려움 · 가장 적은 턴으로 이긴 순' },
];
/**
 * 시아피구: 리그(보통 · 어려움 우승, 높은 단계 → 그 도전에서 적은 경기 수 → 먼저) · 1:1 대전 점수(Elo) · 연승전(최고 연승) 세 판
 * (…_dodge.sql 의 dodge_ranking, mode 'league' | 'pvp', 관리자는 빠진다). 고르기 줄은 이 탭에만 (.dodgemodes)
 */
const DODGE_INFO = { label: '🤾 피구', note: '같으면 먼저 달성한 사람이 위' };
export const DODGE_MODES = [
  { id: 'league', name: '리그', note: '리그 · 높은 단계 우승 → 적은 경기 수 순 (보통 · 어려움)' },
  { id: 'pvp', name: '대전', note: '1:1 대전 · 점수 순' },
  { id: 'streak', name: '연승전', note: '연승전 · 최고 연승 순' },
];
/** 리그 단계 번호(1 쉬움 · 2 보통 · 3 어려움) → 이름 */
const DODGE_LEVELS = ['', '쉬움', '보통', '어려움'];
const ACE_INFO = { label: '✈️ 에이스', note: '같으면 먼저 달성한 사람이 위' };
export const ACE_MODES = [
  { id: 'arcade_normal', name: '아케이드 보통', note: '아케이드 보통 · 점수 순 (이어하기 전 점수)' },
  { id: 'arcade_hard', name: '어려움', note: '아케이드 어려움 · 점수 순 (이어하기 전 점수)' },
  { id: 'rush', name: '보스 러시', note: '보스 러시 · 12마리를 모두 깬 시간이 짧은 순' },
  { id: 'endless', name: '끝없는', note: '끝없는 모드 · 버틴 시간이 긴 순' },
];
/** 시아블록: 각자 최고 점수 → 먼저 달성한 순 (122_block.sql 의 block_ranking). 이번 주(월요일 시작) 랭킹은 block_weekly_ranking */
const BLOCK_INFO = { label: '🧩 블록', note: '최고 점수 순 (같으면 먼저 달성한 사람이 위)' };
const BLOCK_WEEKLY_NOTE = '이번 주(월~일) 최고 점수 순 (같으면 먼저 세운 사람이 위)';
export const BLOCK_MODES = [{ id: 'all', name: '전체' }, { id: 'weekly', name: '이번 주' }];
/** 시아상자: 깬 판 수 → 먼저 달성한 순 (145_box.sql 의 box_ranking). 이번 주(월요일 시작)는 box_weekly_ranking. 탭 모양은 시아블록과 같다 */
const BOX_INFO = { label: '📦 상자', note: '깬 판 수 순 (같으면 먼저 달성한 사람이 위)' };
const BOX_WEEKLY_NOTE = '이번 주(월~일)에 깬 판 수 순 (같으면 먼저 달성한 사람이 위)';
/** 시아트래픽: 시아상자와 같은 모양 (146_traffic.sql 의 traffic_ranking · traffic_weekly_ranking). 주간 설명은 BOX_WEEKLY_NOTE */
const TRAFFIC_INFO = { label: '🚦 트래픽', note: '깬 판 수 순 (같으면 먼저 달성한 사람이 위)' };
/** 시아벌집: 시아상자와 같은 모양 (20261208035024_hive.sql 의 hive_ranking · hive_weekly_ranking). 주간 설명은 BOX_WEEKLY_NOTE */
const HIVE_INFO = { label: '🐝 벌집', note: '깬 판 수 순 (같으면 먼저 달성한 사람이 위)' };
/** 시아블럭스와이프: 시아상자와 같은 모양 (20261215051434_bls.sql 의 bls_ranking · bls_weekly_ranking). 주간 설명은 BOX_WEEKLY_NOTE */
const BLS_INFO = { label: '🧶 블럭스와이프', note: '깬 판 수 순 (같으면 먼저 달성한 사람이 위)' };
/**
 * 시아산책: 모험 총점(판마다 최고 점수의 합) · 끝없는 산책 최고 거리(m), 전체 · 이번 주(월요일 시작) 따로
 * (152_walk.sql 의 walk_ranking · walk_weekly_ranking, mode 'adventure' | 'endless'). 고르기 줄은 이 탭에만 (.wmodes)
 */
const WALK_INFO = { label: '🚶 산책', note: '같으면 먼저 달성한 사람이 위' };
export const WALK_MODES = [
  { id: 'adventure', week: false, name: '모험 총점', note: '모험 · 판마다 최고 점수의 합 순' },
  { id: 'adventure', week: true, name: '모험 이번 주', note: '이번 주(월~일) 모험 · 판마다 최고 점수의 합 순' },
  { id: 'endless', week: false, name: '끝없는 산책', note: '끝없는 산책 · 간 거리 순' },
  { id: 'endless', week: true, name: '끝없는 이번 주', note: '이번 주(월~일) 끝없는 산책 · 간 거리 순' },
];
/** 시아스와이프: 각자 최고 점수 → 먼저 달성한 순 (142_swipe.sql 의 swipe_ranking). 이번 주(월요일 시작) 랭킹은 swipe_weekly_ranking. 전체 · 이번 주 단추는 BLOCK_MODES 와 같다 */
const SWIPE_INFO = { label: '🔢 스와이프', note: '최고 점수 순 (같으면 먼저 달성한 사람이 위)' };
/** 시아과일: 시아스와이프와 같은 모양 (201_fruit.sql 의 fruit_ranking · fruit_weekly_ranking · fruit_weekly_last_top). 줄의 덧붙임은 만든 가장 높은 과일 */
const FRUIT_INFO = { label: '🍉 과일', note: '최고 점수 순 (같으면 먼저 달성한 사람이 위)' };
/** 과일 단계 이름 (1 체리 ~ 11 수박, supabase/functions/_shared/fruit/config.ts 와 같다) */
const FRUIT_NAMES = ['체리', '포도', '귤', '딸기', '배', '감', '복숭아', '사과', '멜론', '파인애플', '수박'];
/** 시아집사 집사 랭킹: 고양이들의 친밀도 합 → 돌본 날 수 → 먼저 달성한 순 (123_nyang.sql 의 nyang_ranking). 친밀도는 마지막으로 들른 때까지 */
/**
 * 시아보글: 혼자(bubble_solo_ranking 각자 최고 점수 → 도달 라운드 → 먼저) · 둘이(bubble_duo_ranking 두 사람 팀 최고 합 점수) 두 판 (153_bubble.sql).
 * 고르기 줄은 이 탭에만 (.bmodes)
 */
const BUBBLE_INFO = { label: '🫧 보글', note: '같으면 도달 라운드가 높은 쪽, 그다음 먼저 달성한 쪽이 위' };
export const BUBBLE_MODES = [
  { id: 'solo', name: '혼자', note: '혼자 하기 · 최고 점수 순' },
  { id: 'duo', name: '둘이', note: '둘이 하기 · 두 사람 합 점수 순 (팀마다 최고 기록)' },
];
/**
 * 시아던전: 혼자(dungeon_solo_ranking 각자 한 판 최고 점수 → 도달한 장 → 먼저) · 둘이(dungeon_duo_ranking 두 사람 팀 최고 합 점수) 두 판 (176_dungeon.sql).
 * 시아보글과 같은 혼자 / 둘이 고르기 줄(.bmodes)과 같은 모양 (getBubbleRanking · showBubble 이 game 으로 나눠 쓴다)
 */
const DUNGEON_INFO = { label: '🗡️ 던전', note: '이어하기로 점수가 0이 돼도 그 판에서 가장 높았던 점수 · 같으면 도달한 장이 높은 쪽, 그다음 먼저 달성한 쪽이 위' };
const DUNGEON_CLASS = { knight: '기사', mage: '마법사', elf: '엘프', cleric: '성직자', thief: '도적' };
/**
 * 시아요괴행: 전체 점수(12맵 각각의 최고 점수 합 → 먼저 달성) · 맵별 최단 시간(깬 시간 → 먼저 달성)
 * (…_yokai.sql 의 yokai_score_ranking · yokai_time_ranking). 고르기 줄 .ymodes · 맵 고르기 .ymaps 는 이 탭에만
 */
const YOKAI_INFO = { label: '👹 요괴행', note: '같으면 먼저 달성한 사람이 위' };
export const YOKAI_MODES = [
  { id: 'score', name: '전체 점수', note: '12맵 각각의 최고 점수를 더한 점수 순' },
  { id: 'time', name: '맵별 최단 시간', note: '그 맵을 깬 가장 짧은 시간 순 (죽은 횟수 포함 기록)' },
];
export const YOKAI_MAPS = 12;
/** 깬 시간(60틱 = 1초) → 1:23.45 */
const yokaiTime = (ticks) => {
  const cs = Math.floor((Math.max(0, Number(ticks) || 0) * 100) / 60);
  return `${Math.floor(cs / 6000)}:${String(Math.floor(cs / 100) % 60).padStart(2, '0')}.${String(cs % 100).padStart(2, '0')}`;
};
/**
 * 시아공성전: 공략(siege_stage_ranking 모은 별 → 깬 판 수 → 먼저, 전체랭킹이 세는 판) ·
 * 공성대전(siege_pvp_ranking 빠른 대전 점수 → 먼저, 등급 · 승패 · 자주 쓴 영웅 3) 두 탭 (20261208022333_siege.sql)
 */
const SIEGE_INFO = { label: '🏯 공성', note: '혼자하기 · 모은 별 순 (같으면 깬 판 수가 많은 사람, 그다음 먼저 달성한 사람이 위)' };
const SIEGEPVP_INFO = { label: '⚔️ 공성대전', note: '빠른 대전 점수 순 (1000점에서 시작 · 친구 대전과 AI 연습은 빼고 · 같으면 먼저 달성한 사람이 위)' };
/** 공성대전 줄의 자주 쓴 영웅 그림 (shared/zodiac.js 의 emoji + 고양이) */
const SIEGE_HERO_EMOJI = { rat: '🐭', ox: '🐮', tiger: '🐯', rabbit: '🐰', dragon: '🐲', snake: '🐍', horse: '🐴', sheep: '🐑', monkey: '🐵', rooster: '🐔', dog: '🐶', pig: '🐷', cat: '🐱' };
const NYANG_INFO = { label: '🐱 집사', note: '고양이들의 친밀도 합 순 (같으면 돌본 날이 많은 사람, 그다음 먼저 달성한 사람이 위)' };
/** 오픈빌리지: 발전도 순 → 먼저 달성한 순 (20261205053830_openvillage.sql 의 ov_ranking) */
const WALL_INFO = { label: '🧱 벽바둑', note: '승수 순 · 1:1 대전 + AI 보통 · 어려움 (같으면 승률, 그다음 먼저 달성한 사람이 위)' };
/** 벽바둑 탭 안의 방식: 승수 (wall_ranking) · 실력 점수 (wall_rating_ranking — 빠른 대전만). 고르기 줄은 이 탭에만 (.wallmodes) */
export const WALL_MODES = [
  { id: 'wins', name: '승수', note: WALL_INFO.note },
  { id: 'rating', name: '⚡ 실력 점수', note: '빠른 대전 점수 순 (1000점에서 시작 · 방에서 한 판 · 재대결 · AI 대전은 빼고 · 같으면 먼저 달성한 사람이 위)' },
];
/**
 * 탱크 탭 안의 방식: 승수 (지갑 랭킹 — shared/wallet.js RANKINGS.tank) · 실력 점수 (tank_rating_ranking — 빠른 대전만,
 * 20261225172149_tank_quick.sql). 고르기 줄은 이 탭에만 (.tankmodes)
 */
export const TANK_MODES = [
  { id: 'wins', name: '승수', note: '' },
  { id: 'rating', name: '⚡ 실력 점수', note: '빠른 대전 점수 순 (1000점에서 시작 · 게임방에서 한 판 · AI 대전은 빼고 · 같으면 먼저 달성한 사람이 위)' },
];
const OPENVILLAGE_INFO = { label: '🏘️ 빌리지', note: '발전도 순 (공공 건물 · 장식 · 랜드마크. 같으면 먼저 달성한 사람이 위)' };
const VILLAGE_INFO = { label: '🏡 마을', note: '번영도 순 (건물 레벨 · 장식물 · 기념물 · 주민 친밀도 · 받은 칭찬. 같으면 먼저 달성한 마을이 위)' };
export const VILLAGE_TOP = 100;
/**
 * 오늘의 도전 (shared/daily.js · 082_daily.sql): 탭 → daily_ranking 의 게임 이름과 순서 설명.
 * 모드 고르기 줄에 '오늘의 도전' 단추가 하나 더 붙는다 (SURVIVAL_MODES 같은 내보낸 목록에는 넣지 않는다 — 게임들이 그대로 쓴다)
 */
const DAILY_MODE = 'daily';
const DAILY_NAME = '오늘의 도전';
const DAILY_TOP = 50;
const DAILY_BACK_DAYS = 30;
const DAILY_TABS = {
  race: { game: 'running', note: '오늘의 트랙 · 빠른 기록 순' },
  survival: { game: 'survival', note: '모두 같은 맵 · 캐릭터 · 생존 시간 순 (같으면 클리어, 처치 수)' },
  charge: { game: 'charge', note: '오늘의 길 · 달린 거리 순' },
  finger: { game: 'finger', note: '오늘의 스테이지 · 깬 판의 턴 수가 적은 순' },
  defense: { game: 'defense', note: '오늘의 고개 · 클리어한 판이 위, 그다음 남은 생명, 처치 수 순' },
  card: { game: 'card', note: '모두 같은 영웅 · 지도 · 점수 = 올라간 칸×10 + 정예×30 + 보스×100 + 남은 체력 (하루 첫 판만)' },
  // 20261207020549_daily_more_games.sql: 그날 모두 같은 시드
  block: { game: 'block', note: '모두 같은 조각 순서 · 점수 순' },
  swipe: { game: 'swipe', note: '모두 같은 첫 판 · 숫자 순서 · 점수 순' },
  fruit: { game: 'fruit', note: '모두 같은 과일 순서 · 점수 순' },
  // 시아에이스 · 시아산책: 고르기 줄 끝(.amodes · .wmodes)의 '오늘의 도전' 단추
  ace: { game: 'ace', note: '모두 같은 기체 · 같은 끝없는 모드 · 점수 순' },
  walk: { game: 'walk', note: '모두 같은 끝없는 길 · 간 거리 순' },
};
/** 그 탭에 '오늘의 도전' 단추를 보일지 (daily.js DAILY_ON 이 꺼져 있으면 레이스만) */
const dailyShown = (tab) => !!DAILY_TABS[tab] && (DAILY_ON || tab === 'race');
/** 레이스 탭의 고르기 줄 첫 단추 (레이스는 원래 모드가 없다) */
const RACE_BEST_NAME = '최고 기록';
/** 레이스 탭의 주간 랭킹 (096_race_weekly.sql: race_weekly_ranking 뷰 · race_weekly_last_top) — 레이스 탭에만 보이는 단추 */
const WEEKLY_MODE = 'weekly';
const WEEKLY_NAME = '주간';
const RACE_WEEKLY_NOTE = '이번 주(월~일) 오늘의 도전 최고 기록 순 (같으면 먼저 세운 사람이 위)';
/** 레이스 탭 고르기 줄의 보이는 순서: 오늘의 도전 · 주간 · 최고 기록 (단추는 DOM 순서 그대로 두고 CSS order 로) */
const RACE_MODE_ORDER = { [DAILY_MODE]: 0, [WEEKLY_MODE]: 1, best: 2 };
const isDay = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);
/** '2026-11-23' → '11월 23일' */
const dayLabel = (day) => (isDay(day) ? `${Number(day.slice(5, 7))}월 ${Number(day.slice(8, 10))}일` : '');
/** 'YYYY-MM-DD' 에서 n일 옮긴 날짜 */
const shiftDay = (day, n) => {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
};
const num = (v) => Math.max(0, Math.floor(Number(v) || 0));
/**
 * 카지노 · 맞고 탭 고르기 줄: 보유 칩 · 냥(지갑 랭킹 — 탭의 대표 판, 전체랭킹이 세는 판) · 주간리그
 * (20261207050049_casino_weekly_league.sql league_board: 이번 주 남은 리그 칩 순 + 지난 주 1~3등. 두 탭이 같은 보드를 본다
 *  — 주마다 종목 하나 (맞고는 20261207074431_league_matgo.sql). 전체랭킹에는 세지 않는다)
 */
const CASINO_MODES = [{ id: 'chips', name: '보유 칩' }, { id: 'league', name: '🏆 카지노 주간리그' }];
/** 리그 고르기 줄이 있는 탭 → 첫 단추 이름 (지갑 랭킹) */
const LEAGUE_TABS = { casino: '보유 칩', matgo: '보유 냥' };
const LEAGUE_NOTE = '남은 리그 칩(맞고 주는 냥) 순 (같으면 판 수 적은 → 먼저 도달한 사람) · 월요일에 1~3등 해피코인 200 · 100 · 50 (관리자 제외)';
/**
 * 🧩 퍼즐리그 탭 (게임 탭이 아니다 — 전체랭킹 바로 뒤에 언제나, 전체랭킹 점수에는 세지 않는다):
 * 20261207094056_puzzle_league.sql puzzle_league_board — 이번 주 퍼즐 게임 하나의 순위 (도전 한 번, 관리자 제외) + 지난 주 1~3등
 */
const PLEAGUE_TAB = 'pleague';
const PLEAGUE_INFO = { label: '🧩 퍼즐리그', note: '주마다 퍼즐 게임 하나 · 한 사람 한 번 도전 · 점수 높은 순(상자 · 트래픽 · 벌집은 깬 시간 짧은 순, 같으면 걸음 · 누름 · 턴 적은 순 → 먼저 기록한 사람) · 월요일에 1~3등 해피코인 200 · 100 · 50 (관리자 제외)' };
/** 탭 → 이름 · 설명 (지갑 랭킹 탭 tank · casino · matgo 는 shared/wallet.js 의 RANKINGS) */
const TAB_INFO = {
  [PLEAGUE_TAB]: PLEAGUE_INFO,
  race: RACE_INFO, volley: VOLLEY_INFO, survival: SURVIVAL_INFO, defense: DEFENSE_INFO, village: VILLAGE_INFO, charge: CHARGE_INFO, finger: FINGER_INFO, twelve: TWELVE_INFO, tower: TOWER_INFO, pang: PANG_INFO, card: CARD_INFO, ace: ACE_INFO, block: BLOCK_INFO, swipe: SWIPE_INFO, fruit: FRUIT_INFO, box: BOX_INFO, traffic: TRAFFIC_INFO, hive: HIVE_INFO, bls: BLS_INFO, walk: WALK_INFO, bubble: BUBBLE_INFO, war: WAR_INFO, dungeon: DUNGEON_INFO, yokai: YOKAI_INFO, dodge: DODGE_INFO, siege: SIEGE_INFO, siegepvp: SIEGEPVP_INFO, nyang: NYANG_INFO, openvillage: OPENVILLAGE_INFO, wall: WALL_INFO, idle: IDLE_INFO, hduel: HDUEL_INFO, hsummon: HSUMMON_INFO, ace3d: ACE3D_INFO, ebell: EBELL_INFO, edungeon: EDUNGEON_INFO,
};
const tabInfo = (g) => (g === 'all' ? OVERALL_INFO : TAB_INFO[g] ?? RANKINGS[g]);

/** 역대 최고 기록 순위 → 등급 (1위 해 · 2위 달 · 3위 별 · 4위부터와 순위 없음은 구름) */
export function raceTierOfPlace(place) {
  const p = Number(place);
  if (p === RACE_TIERS.gold) return 'gold';
  if (p === RACE_TIERS.silver) return 'silver';
  if (p === RACE_TIERS.bronze) return 'bronze';
  return 'white';
}
/** 'YYYY-MM-DD' 가 속한 주의 월요일 (한국 날짜를 넣는다. 서버 _race_week 와 같은 계산: 월요일 시작) */
export function raceWeekStart(day) {
  if (!isDay(day)) return null;
  const [y, m, d] = day.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d));
  const dow = (t.getUTCDay() + 6) % 7; // 월 0 … 일 6
  return new Date(Date.UTC(y, m - 1, d - dow)).toISOString().slice(0, 10);
}
/** 이번 주 남은 날 (오늘 포함): 월요일 7 … 일요일 1 */
export function raceWeekDaysLeft(day) {
  const start = raceWeekStart(day);
  if (!start) return null;
  return 7 - Math.round((Date.parse(`${day}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) / 86400000);
}
/** '이번 주 3일 남음' (일요일은 '이번 주 오늘 마감') */
export function raceWeekLeftText(day) {
  const n = raceWeekDaysLeft(day);
  if (n === null) return '';
  return n <= 1 ? '이번 주 오늘 마감' : `이번 주 ${n}일 남음`;
}
/** 기록 표시: 0.01초 단위 (버림) */
export const raceTime = (ms) => {
  const cs = Math.floor(Math.max(0, Number(ms)) / 10);
  return `${Math.floor(cs / 100)}.${String(cs % 100).padStart(2, '0')}초`;
};

/**
 * 시아레이스 랭킹 (race_ranking 뷰: 최고 기록 빠른 순, 동률은 먼저 세운 기록 우선).
 * → { rows: 상위 100명 [{ key, nickname, ms, place }], mine: 내 줄(100위 밖이어도) | null, total }
 */
export async function getRaceRanking(meId = null) {
  const cols = 'user_id,nickname,best_ms,place,total';
  const { data, error } = await supabase.from('race_ranking').select(cols).order('place', { ascending: true }).limit(RACE_TOP);
  if (error) throw new Error('랭킹을 불러오지 못했어요');
  const map = (r) => ({ key: r.user_id, nickname: r.nickname, ms: Number(r.best_ms), place: Number(r.place) });
  const rows = (data ?? []).map(map);
  let mine = meId ? (rows.find((r) => r.key === meId) ?? null) : null;
  let total = Number(data?.[0]?.total ?? 0);
  if (meId && !mine && rows.length >= RACE_TOP) {
    const res = await supabase.from('race_ranking').select(cols).eq('user_id', meId).maybeSingle();
    if (res.data) {
      mine = map(res.data);
      total = Number(res.data.total);
    }
  }
  return { rows, mine, total };
}
/**
 * 시아레이스 주간 랭킹 (race_weekly_ranking 뷰: 이번 주 최고 기록 빠른 순, 동률은 먼저 세운 기록 우선).
 * → { rows: 상위 100명 [{ key, nickname, ms, character, place }], mine: 내 줄(100위 밖이어도) | null, total }
 */
export async function getRaceWeeklyRanking(meId = null) {
  const cols = 'user_id,nickname,best_ms,character,place,total';
  const { data, error } = await supabase.from('race_weekly_ranking').select(cols).order('place', { ascending: true }).limit(RACE_TOP);
  if (error) throw new Error('랭킹을 불러오지 못했어요');
  const map = (r) => ({ key: r.user_id, nickname: r.nickname, ms: Number(r.best_ms), character: r.character, place: Number(r.place) });
  const rows = (data ?? []).map(map);
  let mine = meId ? (rows.find((r) => r.key === meId) ?? null) : null;
  let total = Number(data?.[0]?.total ?? 0);
  if (meId && !mine && rows.length >= RACE_TOP) {
    const res = await supabase.from('race_weekly_ranking').select(cols).eq('user_id', meId).maybeSingle();
    if (res.data) {
      mine = map(res.data);
      total = Number(res.data.total);
    }
  }
  return { rows, mine, total };
}
/** 지난주 1~3등 (race_weekly_last_top) → { today, top: [{ place, nickname, ms, character }] }. 못 읽으면 null */
export async function getRaceWeeklyLastTop() {
  try {
    const { data, error } = await supabase.rpc('race_weekly_last_top');
    if (error || !data || typeof data !== 'object') return null;
    const top = (Array.isArray(data.top) ? data.top : [])
      .map((t) => ({ place: Number(t.place), nickname: t.nickname, ms: Number(t.best_ms), character: t.character }))
      .filter((t) => t.place >= 1 && t.place <= 3);
    return { today: isDay(data.today) ? data.today : null, top };
  } catch {
    return null;
  }
}
/** 승률 표시: 승 ÷ (승 + 패), 소수점 없이 */
export const volleyRate = (wins, losses) => (wins + losses > 0 ? `${Math.round((wins / (wins + losses)) * 100)}%` : '-');
// 십이지 12 + 고양이
const ZODIAC = ALL_CHARACTER_IDS;
/** 캐릭터 얼굴 그림 (shared/images/zodiac/face) */
const faceUrl = (id) => new URL(`images/zodiac/face/${ZODIAC.includes(id) ? id : 'tiger'}.webp`, import.meta.url).href;

/**
 * 시아배구 랭킹 (volleyball_ranking 뷰: 승수 → 승률 → 먼저 달성한 순).
 * → { rows: 상위 100명 [{ key, nickname, wins, losses, character, place }], mine: 내 줄(100위 밖이어도) | null, total }
 */
export async function getVolleyRanking(meId = null) {
  const cols = 'user_id,nickname,wins,losses,last_character,place,total';
  const { data, error } = await supabase.from('volleyball_ranking').select(cols).order('place', { ascending: true }).limit(VOLLEY_TOP);
  if (error) throw new Error('랭킹을 불러오지 못했어요');
  const map = (r) => ({ key: r.user_id, nickname: r.nickname, wins: Number(r.wins), losses: Number(r.losses), character: r.last_character, place: Number(r.place) });
  const rows = (data ?? []).map(map);
  let mine = meId ? (rows.find((r) => r.key === meId) ?? null) : null;
  let total = Number(data?.[0]?.total ?? 0);
  if (meId && !mine && rows.length >= VOLLEY_TOP) {
    const res = await supabase.from('volleyball_ranking').select(cols).eq('user_id', meId).maybeSingle();
    if (res.data) {
      mine = map(res.data);
      total = Number(res.data.total);
    }
  }
  return { rows, mine, total };
}
/**
 * 시아벽바둑 랭킹. mode 'wins' = wall_ranking 뷰 (승수 → 승률 → 먼저 달성한 순, 20261205143037_wall.sql),
 * 'rating' = wall_rating_ranking 뷰 (빠른 대전 실력 점수 → 먼저 달성한 순, 승패는 점수 판만, 20261225121802_wall_quick.sql).
 * → { rows: 상위 100명 [{ key, nickname, wins, losses, place, rating?, tier?, at? }], mine: 내 줄(100위 밖이어도) | null, total }
 */
export async function getWallRanking(meId = null, mode = 'wins') {
  if (mode === 'rating') return getRatingRanking('wall_rating_ranking', meId, VOLLEY_TOP);
  return getDuelRanking('wall_ranking', 'user_id,nickname,wins,losses,place,total', meId, VOLLEY_TOP);
}
/**
 * 빠른 대전 실력 점수 랭킹 — 벽바둑 wall_rating_ranking · 대전 war_rating_ranking (두 뷰의 열이 같다: 점수 → 먼저 달성한 순, 승패는 점수 판만).
 * → { rows: 상위 top명 [{ key, nickname, rating, tier, wins, losses, at, place }], mine: 내 줄(top 밖이어도) | null, total }
 */
export function getRatingRanking(view, meId = null, top = VOLLEY_TOP) {
  return getDuelRanking(view, 'user_id,nickname,rating,tier,wins,losses,reached_at,place,total', meId, top);
}
/** 승패 랭킹 뷰 하나를 읽는다 (열에 rating 이 있으면 점수 · 등급 · 달성한 때도) */
async function getDuelRanking(view, cols, meId, top) {
  const rated = cols.includes('rating');
  const { data, error } = await supabase.from(view).select(cols).order('place', { ascending: true }).limit(top);
  if (error) throw new Error('랭킹을 불러오지 못했어요');
  const map = (r) => ({
    key: r.user_id, nickname: r.nickname, wins: Number(r.wins), losses: Number(r.losses), place: Number(r.place),
    ...(rated ? { rating: Number(r.rating), tier: String(r.tier ?? ''), at: r.reached_at } : {}),
  });
  const rows = (data ?? []).map(map);
  let mine = meId ? (rows.find((r) => r.key === meId) ?? null) : null;
  let total = Number(data?.[0]?.total ?? 0);
  if (meId && !mine && rows.length >= top) {
    const res = await supabase.from(view).select(cols).eq('user_id', meId).maybeSingle();
    if (res.data) {
      mine = map(res.data);
      total = Number(res.data.total);
    }
  }
  return { rows, mine, total };
}
/** 생존 시간 표시: 초 → 0:00 */
export const survivalTime = (sec) => {
  const t = Math.max(0, Math.floor(Number(sec) || 0));
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
};
/** 달성 날짜 표시: 2026.11.18 */
const dateText = (iso) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : `${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, '0')}.${String(d.getDate()).padStart(2, '0')}`;
};

/**
 * 시아서바이벌 랭킹 (survival_ranking 뷰: 맵별로 생존 시간 → 클리어 → 처치 수 → 먼저 달성한 순).
 * mode 가 'endless' 면 무한 모드 랭킹 (survival_endless_ranking 뷰: 생존 시간 → 처치 수 → 먼저 달성한 순. 칸은 같다),
 * 'hell' 이면 헬 모드 랭킹 (survival_hell_ranking 뷰: 4분 모드와 같은 순서. 칸은 같다)
 * → { rows: 상위 100명 [{ key, nickname, time, kills, cleared, character, at, place }], mine: 내 줄(100위 밖이어도) | null, total }
 */
export async function getSurvivalRanking(mapId, meId = null, mode = 'normal') {
  const cols = 'user_id,nickname,best_time,best_kills,cleared,character,achieved_at,place,total';
  const view = () =>
    mode === 'endless' ? supabase.from('survival_endless_ranking') : mode === 'hell' ? supabase.from('survival_hell_ranking') : supabase.from('survival_ranking');
  const { data, error } = await view().select(cols).eq('map_id', mapId).order('place', { ascending: true }).limit(SURVIVAL_TOP);
  if (error) throw new Error('랭킹을 불러오지 못했어요');
  const map = (r) => ({
    key: r.user_id, nickname: r.nickname, time: Number(r.best_time), kills: Number(r.best_kills), cleared: r.cleared === true,
    character: r.character, at: r.achieved_at, place: Number(r.place),
  });
  const rows = (data ?? []).map(map);
  let mine = meId ? (rows.find((r) => r.key === meId) ?? null) : null;
  let total = Number(data?.[0]?.total ?? 0);
  if (meId && !mine && rows.length >= SURVIVAL_TOP) {
    const res = await view().select(cols).eq('map_id', mapId).eq('user_id', meId).maybeSingle();
    if (res.data) {
      mine = map(res.data);
      total = Number(res.data.total);
    }
  }
  return { rows, mine, total };
}
/**
 * 시아디펜스 랭킹. mode 'stage': defense_stage_ranking 뷰 (모은 별 → 클리어 수 → 먼저 달성한 순),
 * 'endless': defense_endless_ranking 뷰 (도달 웨이브 → 먼저 달성한 순).
 * → { rows: 상위 100명 [{ key, nickname, stars, cleared, best, wave, characters, at, place }], mine: 내 줄(100위 밖이어도) | null, total }
 */
export async function getDefenseRanking(mode = 'stage', meId = null) {
  const endless = mode === 'endless';
  const cols = endless ? 'user_id,nickname,best_wave,characters,achieved_at,place,total' : 'user_id,nickname,total_stars,cleared_stages,best_stage,achieved_at,place,total';
  const view = () => supabase.from(endless ? 'defense_endless_ranking' : 'defense_stage_ranking');
  const { data, error } = await view().select(cols).order('place', { ascending: true }).limit(DEFENSE_TOP);
  if (error) throw new Error('랭킹을 불러오지 못했어요');
  const map = (r) => ({
    key: r.user_id, nickname: r.nickname, stars: Number(r.total_stars ?? 0), cleared: Number(r.cleared_stages ?? 0), best: r.best_stage ?? '',
    wave: Number(r.best_wave ?? 0), characters: Array.isArray(r.characters) ? r.characters : [], at: r.achieved_at, place: Number(r.place),
  });
  const rows = (data ?? []).map(map);
  let mine = meId ? (rows.find((r) => r.key === meId) ?? null) : null;
  let total = Number(data?.[0]?.total ?? 0);
  if (meId && !mine && rows.length >= DEFENSE_TOP) {
    const res = await view().select(cols).eq('user_id', meId).maybeSingle();
    if (res.data) {
      mine = map(res.data);
      total = Number(res.data.total);
    }
  }
  return { rows, mine, total };
}
/**
 * 시아돌격대 랭킹. mode 'stage': charge_stage_ranking 뷰 (모은 별 → 클리어 수 → 먼저 달성한 순),
 * 'endless': charge_endless_ranking 뷰 (달린 거리 → 먼저 달성한 순).
 * → { rows: 상위 100명 [{ key, nickname, stars, cleared, best, meters, leader, at, place }], mine: 내 줄(100위 밖이어도) | null, total }
 */
export async function getChargeRanking(mode = 'stage', meId = null) {
  const endless = mode === 'endless';
  const cols = endless ? 'user_id,nickname,best_meters,leader,achieved_at,place,total' : 'user_id,nickname,total_stars,cleared_stages,best_stage,achieved_at,place,total';
  const view = () => supabase.from(endless ? 'charge_endless_ranking' : 'charge_stage_ranking');
  const { data, error } = await view().select(cols).order('place', { ascending: true }).limit(DEFENSE_TOP);
  if (error) throw new Error('랭킹을 불러오지 못했어요');
  const map = (r) => ({
    key: r.user_id, nickname: r.nickname, stars: Number(r.total_stars ?? 0), cleared: Number(r.cleared_stages ?? 0), best: r.best_stage ?? '',
    meters: Number(r.best_meters ?? 0), leader: r.leader ?? '', at: r.achieved_at, place: Number(r.place),
  });
  const rows = (data ?? []).map(map);
  let mine = meId ? (rows.find((r) => r.key === meId) ?? null) : null;
  let total = Number(data?.[0]?.total ?? 0);
  if (meId && !mine && rows.length >= DEFENSE_TOP) {
    const res = await view().select(cols).eq('user_id', meId).maybeSingle();
    if (res.data) {
      mine = map(res.data);
      total = Number(res.data.total);
    }
  }
  return { rows, mine, total };
}
/**
 * 시아핑거 랭킹. mode 'stage': finger_stage_ranking 뷰 (모은 별 → 클리어 수 → 먼저 달성한 순),
 * 'tower': finger_tower_ranking 뷰 (올라간 층 → 쓴 턴 적은 순 → 먼저 달성한 순).
 * → { rows: 상위 100명 [{ key, nickname, stars, cleared, best, floor, turns, party, at, place }], mine: 내 줄(100위 밖이어도) | null, total }
 */
export async function getFingerRanking(mode = 'stage', meId = null) {
  const tower = mode === 'tower';
  const cols = tower ? 'user_id,nickname,best_floor,turns,party,achieved_at,place,total' : 'user_id,nickname,total_stars,cleared_stages,best_stage,achieved_at,place,total';
  const view = () => supabase.from(tower ? 'finger_tower_ranking' : 'finger_stage_ranking');
  const { data, error } = await view().select(cols).order('place', { ascending: true }).limit(DEFENSE_TOP);
  if (error) throw new Error('랭킹을 불러오지 못했어요');
  const map = (r) => ({
    key: r.user_id, nickname: r.nickname, stars: Number(r.total_stars ?? 0), cleared: Number(r.cleared_stages ?? 0), best: r.best_stage ?? '',
    floor: Number(r.best_floor ?? 0), turns: Number(r.turns ?? 0), party: Array.isArray(r.party) ? r.party : [], at: r.achieved_at, place: Number(r.place),
  });
  const rows = (data ?? []).map(map);
  let mine = meId ? (rows.find((r) => r.key === meId) ?? null) : null;
  let total = Number(data?.[0]?.total ?? 0);
  if (meId && !mine && rows.length >= DEFENSE_TOP) {
    const res = await view().select(cols).eq('user_id', meId).maybeSingle();
    if (res.data) {
      mine = map(res.data);
      total = Number(res.data.total);
    }
  }
  return { rows, mine, total };
}
/**
 * 시아열두길 랭킹. mode 'level': twelve_level_ranking 뷰 (레벨 → 경험치 → 먼저 달성한 순. Lv99 는 먼저 도달한 사람이 위),
 * 'tower': twelve_tower_ranking 뷰 (최고 층 → 그 층까지 걸린 시간 → 먼저 달성한 순).
 * → { rows: 상위 100명 [{ key, nickname, level, exp, mode, hero, region, hardDone, floor, time, at, place }], mine: 내 줄(100위 밖이어도) | null, total }
 */
export async function getTwelveRanking(mode = 'level', meId = null) {
  const tower = mode === 'tower';
  const cols = tower ? 'user_id,nickname,best_floor,best_time,level,hero,achieved_at,place,total' : 'user_id,nickname,level,exp,mode,hero,region,hard_done,achieved_at,place,total';
  const view = () => supabase.from(tower ? 'twelve_tower_ranking' : 'twelve_level_ranking');
  const { data, error } = await view().select(cols).order('place', { ascending: true }).limit(DEFENSE_TOP);
  if (error) throw new Error('랭킹을 불러오지 못했어요');
  const map = (r) => ({
    key: r.user_id, nickname: r.nickname, level: Number(r.level ?? 1), exp: Number(r.exp ?? 0), mode: r.mode === 'hard' ? 'hard' : 'normal', hero: r.hero ?? 'rat',
    region: Number(r.region ?? 1), hardDone: !!r.hard_done, floor: Number(r.best_floor ?? 0), time: Number(r.best_time ?? 0), at: r.achieved_at, place: Number(r.place),
  });
  const rows = (data ?? []).map(map);
  let mine = meId ? (rows.find((r) => r.key === meId) ?? null) : null;
  let total = Number(data?.[0]?.total ?? 0);
  if (meId && !mine && rows.length >= DEFENSE_TOP) {
    const res = await view().select(cols).eq('user_id', meId).maybeSingle();
    if (res.data) {
      mine = map(res.data);
      total = Number(res.data.total);
    }
  }
  return { rows, mine, total };
}
/**
 * 시아의탑 랭킹 (tower_ranking 뷰: 최고 층 → 레벨 → 먼저 달성한 순).
 * → { rows: 상위 100명 [{ key, nickname, floor, level, at, place }], mine: 내 줄(100위 밖이어도) | null, total }
 */
export async function getTowerRanking(meId = null) {
  const cols = 'user_id,nickname,best_floor,level,achieved_at,place,total';
  const view = () => supabase.from('tower_ranking');
  const { data, error } = await view().select(cols).order('place', { ascending: true }).limit(DEFENSE_TOP);
  if (error) throw new Error('랭킹을 불러오지 못했어요');
  const map = (r) => ({ key: r.user_id, nickname: r.nickname, floor: Number(r.best_floor ?? 0), level: Number(r.level ?? 1), at: r.achieved_at, place: Number(r.place) });
  const rows = (data ?? []).map(map);
  let mine = meId ? (rows.find((r) => r.key === meId) ?? null) : null;
  let total = Number(data?.[0]?.total ?? 0);
  if (meId && !mine && rows.length >= DEFENSE_TOP) {
    const res = await view().select(cols).eq('user_id', meId).maybeSingle();
    if (res.data) {
      mine = map(res.data);
      total = Number(res.data.total);
    }
  }
  return { rows, mine, total };
}
/**
 * 엘리멘탈 나이츠 키우기 랭킹 (idle_ranking 뷰: 가장 멀리 깬 스테이지 → 먼저 달성한 순).
 * → { rows: 상위 100명 [{ key, nickname, cleared, at, place }], mine: 내 줄(100위 밖이어도) | null, total }
 */
export async function getIdleRanking(meId = null) {
  const cols = 'user_id,nickname,cleared,achieved_at,place,total';
  const view = () => supabase.from('idle_ranking');
  const { data, error } = await view().select(cols).order('place', { ascending: true }).limit(DEFENSE_TOP);
  if (error) throw new Error('랭킹을 불러오지 못했어요');
  const map = (r) => ({ key: r.user_id, nickname: r.nickname, cleared: Number(r.cleared ?? 0), at: r.achieved_at, place: Number(r.place) });
  const rows = (data ?? []).map(map);
  let mine = meId ? (rows.find((r) => r.key === meId) ?? null) : null;
  let total = Number(data?.[0]?.total ?? 0);
  if (meId && !mine && rows.length >= DEFENSE_TOP) {
    const res = await view().select(cols).eq('user_id', meId).maybeSingle();
    if (res.data) {
      mine = map(res.data);
      total = Number(res.data.total);
    }
  }
  return { rows, mine, total };
}
/**
 * 엘리멘탈 소환사 랭킹 (hsummon_ranking 뷰: 끝없는 탑 최고 층 → 먼저 오른 순).
 * → { rows: 상위 100명 [{ key, nickname, floor, team, at, place }], mine: 내 줄(100위 밖이어도) | null, total }
 */
export async function getHsummonRanking(meId = null) {
  const cols = 'user_id,nickname,floor,team,achieved_at,place,total';
  const view = () => supabase.from('hsummon_ranking');
  const { data, error } = await view().select(cols).order('place', { ascending: true }).limit(DEFENSE_TOP);
  if (error) throw new Error('랭킹을 불러오지 못했어요');
  const map = (r) => ({ key: r.user_id, nickname: r.nickname, floor: Number(r.floor ?? 0), team: Array.isArray(r.team) ? r.team : [], at: r.achieved_at, place: Number(r.place) });
  const rows = (data ?? []).map(map);
  let mine = meId ? (rows.find((r) => r.key === meId) ?? null) : null;
  let total = Number(data?.[0]?.total ?? 0);
  if (meId && !mine && rows.length >= DEFENSE_TOP) {
    const res = await view().select(cols).eq('user_id', meId).maybeSingle();
    if (res.data) {
      mine = map(res.data);
      total = Number(res.data.total);
    }
  }
  return { rows, mine, total };
}
/**
 * 엘리멘탈 듀얼 랭킹 (hduel_ranking 뷰: 랭킹 점수 → 먼저 달성한 순).
 * → { rows: 상위 100명 [{ key, nickname, rating, wins, at, place }], mine: 내 줄(100위 밖이어도) | null, total }
 */
export async function getHduelRanking(meId = null) {
  const cols = 'user_id,nickname,rating,wins,achieved_at,place,total';
  const view = () => supabase.from('hduel_ranking');
  const { data, error } = await view().select(cols).order('place', { ascending: true }).limit(DEFENSE_TOP);
  if (error) throw new Error('랭킹을 불러오지 못했어요');
  const map = (r) => ({ key: r.user_id, nickname: r.nickname, rating: Number(r.rating ?? 0), wins: Number(r.wins ?? 0), at: r.achieved_at, place: Number(r.place) });
  const rows = (data ?? []).map(map);
  let mine = meId ? (rows.find((r) => r.key === meId) ?? null) : null;
  let total = Number(data?.[0]?.total ?? 0);
  if (meId && !mine && rows.length >= DEFENSE_TOP) {
    const res = await view().select(cols).eq('user_id', meId).maybeSingle();
    if (res.data) {
      mine = map(res.data);
      total = Number(res.data.total);
    }
  }
  return { rows, mine, total };
}
/**
 * 해피에이스 3D 랭킹 (ace3d_ranking 뷰: 임무별 최고 점수의 합 → 먼저 달성한 순).
 * → { rows: 상위 100명 [{ key, nickname, score, missions, at, place }], mine: 내 줄(100위 밖이어도) | null, total }
 */
export async function getAce3dRanking(meId = null) {
  const cols = 'user_id,nickname,score,missions,achieved_at,place,total';
  const view = () => supabase.from('ace3d_ranking');
  const { data, error } = await view().select(cols).order('place', { ascending: true }).limit(DEFENSE_TOP);
  if (error) throw new Error('랭킹을 불러오지 못했어요');
  const map = (r) => ({ key: r.user_id, nickname: r.nickname, score: Number(r.score ?? 0), missions: Number(r.missions ?? 0), at: r.achieved_at, place: Number(r.place) });
  const rows = (data ?? []).map(map);
  let mine = meId ? (rows.find((r) => r.key === meId) ?? null) : null;
  let total = Number(data?.[0]?.total ?? 0);
  if (meId && !mine && rows.length >= DEFENSE_TOP) {
    const res = await view().select(cols).eq('user_id', meId).maybeSingle();
    if (res.data) {
      mine = map(res.data);
      total = Number(res.data.total);
    }
  }
  return { rows, mine, total };
}
/**
 * 멈춘 종 랭킹 (ebell_ranking 뷰: 기록을 세운 보스 수 → 기록의 합이 짧은 순).
 * → { rows: 상위 100명 [{ key, nickname, bosses, secs, at, place }], mine: 내 줄(100위 밖이어도) | null, total }
 */
export async function getEbellRanking(meId = null) {
  const cols = 'user_id,nickname,bosses,secs,achieved_at,place,total';
  const view = () => supabase.from('ebell_ranking');
  const { data, error } = await view().select(cols).order('place', { ascending: true }).limit(DEFENSE_TOP);
  if (error) throw new Error('랭킹을 불러오지 못했어요');
  const map = (r) => ({ key: r.user_id, nickname: r.nickname, bosses: Number(r.bosses ?? 0), secs: Number(r.secs ?? 0), at: r.achieved_at, place: Number(r.place) });
  const rows = (data ?? []).map(map);
  let mine = meId ? (rows.find((r) => r.key === meId) ?? null) : null;
  let total = Number(data?.[0]?.total ?? 0);
  if (meId && !mine && rows.length >= DEFENSE_TOP) {
    const res = await view().select(cols).eq('user_id', meId).maybeSingle();
    if (res.data) {
      mine = map(res.data);
      total = Number(res.data.total);
    }
  }
  return { rows, mine, total };
}
/**
 * 엘리멘탈 나이츠: 원소의 심연 랭킹 (edungeon_ranking 뷰: 끝없는 심연의 가장 깊은 층 → 깬 시간이 짧은 순). season: 이번 시즌 (edungeon_season_ranking, *_edungeon_season.sql)
 * → { rows: 상위 100명 [{ key, nickname, depth, ms, at, place }], mine: 내 줄(100위 밖이어도) | null, total }
 */
export async function getEdungeonRanking(meId = null, season = false) {
  const cols = 'user_id,nickname,depth,ms,achieved_at,place,total';
  const view = () => supabase.from(season ? 'edungeon_season_ranking' : 'edungeon_ranking');
  const { data, error } = await view().select(cols).order('place', { ascending: true }).limit(DEFENSE_TOP);
  if (error) throw new Error('랭킹을 불러오지 못했어요');
  const map = (r) => ({ key: r.user_id, nickname: r.nickname, depth: Number(r.depth ?? 0), ms: Number(r.ms ?? 0), at: r.achieved_at, place: Number(r.place) });
  const rows = (data ?? []).map(map);
  let mine = meId ? (rows.find((r) => r.key === meId) ?? null) : null;
  let total = Number(data?.[0]?.total ?? 0);
  if (meId && !mine && rows.length >= DEFENSE_TOP) {
    const res = await view().select(cols).eq('user_id', meId).maybeSingle();
    if (res.data) {
      mine = map(res.data);
      total = Number(res.data.total);
    }
  }
  return { rows, mine, total };
}
/**
 * 시아카드배틀 숙련 랭킹 (card_mastery_ranking 뷰: 깬 최고 숙련 단계 → 그 단계를 깬 영웅 수 → 깬 횟수 → 먼저 달성한 순).
 * → { rows: 상위 100명 [{ key, nickname, best, heroes, clears, hero, at, place }], mine: 내 줄(100위 밖이어도) | null, total }
 */
export async function getCardMasteryRanking(meId = null) {
  const cols = 'user_id,nickname,best_mastery,heroes,clears,hero,achieved_at,place,total';
  const view = () => supabase.from('card_mastery_ranking');
  const { data, error } = await view().select(cols).order('place', { ascending: true }).limit(DEFENSE_TOP);
  if (error) throw new Error('랭킹을 불러오지 못했어요');
  const map = (r) => ({ key: r.user_id, nickname: r.nickname, best: Number(r.best_mastery ?? 0), heroes: Number(r.heroes ?? 0), clears: Number(r.clears ?? 0), hero: r.hero ?? 'tiger', at: r.achieved_at, place: Number(r.place) });
  const rows = (data ?? []).map(map);
  let mine = meId ? (rows.find((r) => r.key === meId) ?? null) : null;
  let total = Number(data?.[0]?.total ?? 0);
  if (meId && !mine && rows.length >= DEFENSE_TOP) {
    const res = await view().select(cols).eq('user_id', meId).maybeSingle();
    if (res.data) {
      mine = map(res.data);
      total = Number(res.data.total);
    }
  }
  return { rows, mine, total };
}
/**
 * 시아카드배틀 끝없는 모드 랭킹 (card_endless_ranking 뷰: 최고 칸 → 먼저 달성한 순).
 * → { rows: 상위 100명 [{ key, nickname, floors, acts, hero, at, place }], mine: 내 줄(100위 밖이어도) | null, total }
 */
export async function getCardEndlessRanking(meId = null) {
  const cols = 'user_id,nickname,best_floors,acts,hero,achieved_at,place,total';
  const view = () => supabase.from('card_endless_ranking');
  const { data, error } = await view().select(cols).order('place', { ascending: true }).limit(DEFENSE_TOP);
  if (error) throw new Error('랭킹을 불러오지 못했어요');
  const map = (r) => ({ key: r.user_id, nickname: r.nickname, floors: Number(r.best_floors ?? 0), acts: Number(r.acts ?? 0), hero: r.hero ?? 'tiger', at: r.achieved_at, place: Number(r.place) });
  const rows = (data ?? []).map(map);
  let mine = meId ? (rows.find((r) => r.key === meId) ?? null) : null;
  let total = Number(data?.[0]?.total ?? 0);
  if (meId && !mine && rows.length >= DEFENSE_TOP) {
    const res = await view().select(cols).eq('user_id', meId).maybeSingle();
    if (res.data) {
      mine = map(res.data);
      total = Number(res.data.total);
    }
  }
  return { rows, mine, total };
}
/**
 * 시아팡팡 랭킹 (pang_ranking 뷰: 모은 별 → 깬 스테이지 수 → 먼저 달성한 순).
 * → { rows: 상위 100명 [{ key, nickname, stars, cleared, at, place }], mine: 내 줄(100위 밖이어도) | null, total }
 */
export async function getPangRanking(meId = null) {
  const cols = 'user_id,nickname,total_stars,cleared,achieved_at,place,total';
  const view = () => supabase.from('pang_ranking');
  const { data, error } = await view().select(cols).order('place', { ascending: true }).limit(DEFENSE_TOP);
  if (error) throw new Error('랭킹을 불러오지 못했어요');
  const map = (r) => ({ key: r.user_id, nickname: r.nickname, stars: Number(r.total_stars ?? 0), cleared: Number(r.cleared ?? 0), at: r.achieved_at, place: Number(r.place) });
  const rows = (data ?? []).map(map);
  let mine = meId ? (rows.find((r) => r.key === meId) ?? null) : null;
  let total = Number(data?.[0]?.total ?? 0);
  if (meId && !mine && rows.length >= DEFENSE_TOP) {
    const res = await view().select(cols).eq('user_id', meId).maybeSingle();
    if (res.data) {
      mine = map(res.data);
      total = Number(res.data.total);
    }
  }
  return { rows, mine, total };
}
/**
 * 시아공성전 랭킹. kind 'stage' = siege_stage_ranking (모은 별 → 깬 판 수 → 먼저), 'pvp' = siege_pvp_ranking (빠른 대전 점수 → 먼저),
 * 'endless' = siege_endless_ranking (무한 방어 버틴 틱 → 먼저, 20261223112024_siege_fun.sql).
 * → { rows: 상위 100명 [{ key, nickname, stars, cleared, rating, tier, wins, losses, draws, heroes, ticks, at, place }], mine: 내 줄(100위 밖이어도) | null, total }
 */
export async function getSiegeRanking(kind = 'stage', meId = null) {
  const pvp = kind === 'pvp';
  const endless = kind === 'endless';
  const cols = pvp ? 'user_id,nickname,rating,tier,wins,losses,draws,top_heroes,reached_at,place,total'
    : endless ? 'user_id,nickname,ticks,reached_at,place,total' : 'user_id,nickname,total_stars,cleared,reached_at,place,total';
  const view = () => supabase.from(pvp ? 'siege_pvp_ranking' : endless ? 'siege_endless_ranking' : 'siege_stage_ranking');
  const { data, error } = await view().select(cols).order('place', { ascending: true }).limit(DEFENSE_TOP);
  if (error) throw new Error('랭킹을 불러오지 못했어요');
  const map = (r) => ({
    key: r.user_id, nickname: r.nickname, stars: Number(r.total_stars ?? 0), cleared: Number(r.cleared ?? 0),
    rating: Number(r.rating ?? 0), tier: r.tier ?? '', wins: Number(r.wins ?? 0), losses: Number(r.losses ?? 0), draws: Number(r.draws ?? 0),
    heroes: Array.isArray(r.top_heroes) ? r.top_heroes : [], ticks: Number(r.ticks ?? 0), at: r.reached_at, place: Number(r.place),
  });
  const rows = (data ?? []).map(map);
  let mine = meId ? (rows.find((r) => r.key === meId) ?? null) : null;
  let total = Number(data?.[0]?.total ?? 0);
  if (meId && !mine && rows.length >= DEFENSE_TOP) {
    const res = await view().select(cols).eq('user_id', meId).maybeSingle();
    if (res.data) {
      mine = map(res.data);
      total = Number(res.data.total);
    }
  }
  return { rows, mine, total };
}
/**
 * 시아집사 집사 랭킹 (nyang_ranking 뷰: 친밀도 합 → 돌본 날 수 → 먼저 달성한 순).
 * → { rows: 상위 100명 [{ key, nickname, love, cats, days, at, place }], mine: 내 줄(100위 밖이어도) | null, total }
 */
export async function getNyangRanking(meId = null) {
  const cols = 'user_id,nickname,love,cats,care_days,achieved_at,place,total';
  const view = () => supabase.from('nyang_ranking');
  const { data, error } = await view().select(cols).order('place', { ascending: true }).limit(DEFENSE_TOP);
  if (error) throw new Error('랭킹을 불러오지 못했어요');
  const map = (r) => ({ key: r.user_id, nickname: r.nickname, love: Number(r.love ?? 0), cats: Number(r.cats ?? 0), days: Number(r.care_days ?? 0), at: r.achieved_at, place: Number(r.place) });
  const rows = (data ?? []).map(map);
  let mine = meId ? (rows.find((r) => r.key === meId) ?? null) : null;
  let total = Number(data?.[0]?.total ?? 0);
  if (meId && !mine && rows.length >= DEFENSE_TOP) {
    const res = await view().select(cols).eq('user_id', meId).maybeSingle();
    if (res.data) {
      mine = map(res.data);
      total = Number(res.data.total);
    }
  }
  return { rows, mine, total };
}
/**
 * 오픈빌리지 랭킹 (ov_ranking 뷰: 발전도 높은 순 → 먼저 달성한 순).
 * → { rows: 상위 100명 [{ key, nickname, dev, at, place }], mine: 내 줄(100위 밖이어도) | null, total }
 */
export async function getOpenVillageRanking(meId = null) {
  const cols = 'user_id,nickname,dev,achieved_at,place,total';
  const view = () => supabase.from('ov_ranking');
  const { data, error } = await view().select(cols).order('place', { ascending: true }).limit(DEFENSE_TOP);
  if (error) throw new Error('랭킹을 불러오지 못했어요');
  const map = (r) => ({ key: r.user_id, nickname: r.nickname, dev: Number(r.dev ?? 0), at: r.achieved_at, place: Number(r.place) });
  const rows = (data ?? []).map(map);
  let mine = meId ? (rows.find((r) => r.key === meId) ?? null) : null;
  let total = Number(data?.[0]?.total ?? 0);
  if (meId && !mine && rows.length >= DEFENSE_TOP) {
    const res = await view().select(cols).eq('user_id', meId).maybeSingle();
    if (res.data) {
      mine = map(res.data);
      total = Number(res.data.total);
    }
  }
  return { rows, mine, total };
}
/** 오픈빌리지 이번 주 판 (ov_week_seori · ov_week_caught 뷰 — 월요일 0시(KST)에 비워진다) */
export const OV_WEEK_MODES = [
  { id: 'dev', name: '⭐ 발전도' },
  { id: 'seori', name: '🥷 이번 주 서리왕', view: 'ov_week_seori', unit: '번 서리', none: '이번 주에는 아직 서리한 사람이 없어요' },
  { id: 'caught', name: '🚨 이번 주 잡기왕', view: 'ov_week_caught', unit: '번 잡음', none: '이번 주에는 아직 도둑을 잡은 사람이 없어요' },
];
/** → { rows: 상위 100명 [{ key, nickname, n, place }], mine | null, total } */
export async function getOpenVillageWeek(kind, meId = null) {
  const m = OV_WEEK_MODES.find((v) => v.id === kind && v.view);
  if (!m) throw new Error('랭킹을 불러오지 못했어요');
  const cols = 'user_id,nickname,n,place,total';
  const { data, error } = await supabase.from(m.view).select(cols).order('place', { ascending: true }).limit(DEFENSE_TOP);
  if (error) throw new Error('랭킹을 불러오지 못했어요');
  const map = (r) => ({ key: r.user_id, nickname: r.nickname, n: Number(r.n ?? 0), place: Number(r.place) });
  const rows = (data ?? []).map(map);
  let mine = meId ? (rows.find((r) => r.key === meId) ?? null) : null;
  let total = Number(data?.[0]?.total ?? 0);
  if (meId && !mine && rows.length >= DEFENSE_TOP) {
    const res = await supabase.from(m.view).select(cols).eq('user_id', meId).maybeSingle();
    if (res.data) {
      mine = map(res.data);
      total = Number(res.data.total);
    }
  }
  return { rows, mine, total };
}
/**
 * 시아에이스 랭킹 (ace_ranking 뷰, mode 하나: 아케이드 점수 · 보스 러시 시간(짧을수록) · 끝없는 모드 시간).
 * → { rows: 상위 100명 [{ key, nickname, value, ship, stage, at, place }], mine: 내 줄(100위 밖이어도) | null, total }
 */
export async function getAceRanking(mode, meId = null) {
  const cols = 'user_id,nickname,value,ship,stage,achieved_at,place,total';
  const view = () => supabase.from('ace_ranking').select(cols).eq('mode', mode);
  const { data, error } = await view().order('place', { ascending: true }).limit(DEFENSE_TOP);
  if (error) throw new Error('랭킹을 불러오지 못했어요');
  const map = (r) => ({ key: r.user_id, nickname: r.nickname, value: Number(r.value ?? 0), ship: r.ship ?? 'dragon', stage: Number(r.stage ?? 0), at: r.achieved_at, place: Number(r.place) });
  const rows = (data ?? []).map(map);
  let mine = meId ? (rows.find((r) => r.key === meId) ?? null) : null;
  let total = Number(data?.[0]?.total ?? 0);
  if (meId && !mine && rows.length >= DEFENSE_TOP) {
    const res = await view().eq('user_id', meId).maybeSingle();
    if (res.data) {
      mine = map(res.data);
      total = Number(res.data.total);
    }
  }
  return { rows, mine, total };
}
/**
 * 시아보글 랭킹 (game 'dungeon' 이면 시아던전 — 라운드 대신 도달한 장 · 직업).
 * mode 'solo': <game>_solo_ranking → rows [{ key, users: [id], nickname, score, round, cls, at, place }]
 * mode 'duo': <game>_duo_ranking (두 사람 팀) → rows [{ key: 'a:b', users: [a, b], nickname: 'A · B', score, round, cls, at, place }]
 * mine: 내 줄 (둘이는 내가 든 팀 중 가장 높은 것, 100위 밖이어도) | null, total
 */
export async function getBubbleRanking(mode, meId = null, game = 'bubble') {
  const dungeon = game === 'dungeon';
  const depth = dungeon ? 'chapter' : 'round';
  const clsName = (c) => (dungeon && c ? DUNGEON_CLASS[c] ?? '' : '');
  if (mode === 'duo') {
    const cols = `user_a,nickname_a,user_b,nickname_b,score,${depth},${dungeon ? 'class_a,class_b,' : ''}achieved_at,place,total`;
    const view = () => supabase.from(dungeon ? 'dungeon_duo_ranking' : 'bubble_duo_ranking').select(cols);
    const { data, error } = await view().order('place', { ascending: true }).limit(DEFENSE_TOP);
    if (error) throw new Error('랭킹을 불러오지 못했어요');
    const map = (r) => ({ key: `${r.user_a}:${r.user_b}`, users: [r.user_a, r.user_b], nickname: `${r.nickname_a ?? '?'} · ${r.nickname_b ?? '?'}`,
      score: Number(r.score ?? 0), round: Number(r[depth] ?? 0), cls: [clsName(r.class_a), clsName(r.class_b)].filter(Boolean).join(' · '), at: r.achieved_at, place: Number(r.place) });
    const rows = (data ?? []).map(map);
    let mine = meId ? (rows.find((r) => r.users.includes(meId)) ?? null) : null;
    let total = Number(data?.[0]?.total ?? 0);
    if (meId && !mine && rows.length >= DEFENSE_TOP) {
      const res = await view().or(`user_a.eq.${meId},user_b.eq.${meId}`).order('place', { ascending: true }).limit(1);
      if (res.data?.[0]) {
        mine = map(res.data[0]);
        total = Number(res.data[0].total);
      }
    }
    return { rows, mine, total };
  }
  const cols = `user_id,nickname,score,${depth},${dungeon ? 'cls,' : ''}achieved_at,place,total`;
  const view = () => supabase.from(dungeon ? 'dungeon_solo_ranking' : 'bubble_solo_ranking').select(cols);
  const { data, error } = await view().order('place', { ascending: true }).limit(DEFENSE_TOP);
  if (error) throw new Error('랭킹을 불러오지 못했어요');
  const map = (r) => ({ key: r.user_id, users: [r.user_id], nickname: r.nickname, score: Number(r.score ?? 0), round: Number(r[depth] ?? 0), cls: clsName(r.cls), at: r.achieved_at, place: Number(r.place) });
  const rows = (data ?? []).map(map);
  let mine = meId ? (rows.find((r) => r.key === meId) ?? null) : null;
  let total = Number(data?.[0]?.total ?? 0);
  if (meId && !mine && rows.length >= DEFENSE_TOP) {
    const res = await view().eq('user_id', meId).maybeSingle();
    if (res.data) {
      mine = map(res.data);
      total = Number(res.data.total);
    }
  }
  return { rows, mine, total };
}
/**
 * 시아산책 랭킹 (weekly false: walk_ranking · true: walk_weekly_ranking, mode 'adventure' 총점 | 'endless' 거리 m).
 * → { rows: 상위 100명 [{ key, nickname, value, at, place }], mine: 내 줄(100위 밖이어도) | null, total }
 */
export async function getWalkRanking(mode, weekly = false, meId = null) {
  const cols = 'user_id,nickname,value,achieved_at,place,total';
  const view = () => supabase.from(weekly ? 'walk_weekly_ranking' : 'walk_ranking').select(cols).eq('mode', mode);
  const { data, error } = await view().order('place', { ascending: true }).limit(DEFENSE_TOP);
  if (error) throw new Error('랭킹을 불러오지 못했어요');
  const map = (r) => ({ key: r.user_id, nickname: r.nickname, value: Number(r.value ?? 0), at: r.achieved_at, place: Number(r.place) });
  const rows = (data ?? []).map(map);
  let mine = meId ? (rows.find((r) => r.key === meId) ?? null) : null;
  let total = Number(data?.[0]?.total ?? 0);
  if (meId && !mine && rows.length >= DEFENSE_TOP) {
    const res = await view().eq('user_id', meId).maybeSingle();
    if (res.data) {
      mine = map(res.data);
      total = Number(res.data.total);
    }
  }
  return { rows, mine, total };
}
/**
 * 시아요괴행 랭킹 (mode 'score': yokai_score_ranking 전체 점수 · 'time': yokai_time_ranking 의 map 맵 최단 시간).
 * → { rows: 상위 100명 [{ key, nickname, score, maps, ticks, deaths, character, at, place }], mine: 내 줄(100위 밖이어도) | null, total }
 */
export async function getYokaiRanking(mode = 'score', map = 1, meId = null) {
  const time = mode === 'time';
  const cols = time ? 'user_id,nickname,ticks,deaths,character,achieved_at,place,total' : 'user_id,nickname,score,maps,achieved_at,place,total';
  const view = () => (time ? supabase.from('yokai_time_ranking').select(cols).eq('map', map) : supabase.from('yokai_score_ranking').select(cols));
  const { data, error } = await view().order('place', { ascending: true }).limit(DEFENSE_TOP);
  if (error) throw new Error('랭킹을 불러오지 못했어요');
  const conv = (r) => ({
    key: r.user_id, nickname: r.nickname, score: Number(r.score ?? 0), maps: Number(r.maps ?? 0), ticks: Number(r.ticks ?? 0),
    deaths: Number(r.deaths ?? 0), character: r.character ?? null, at: r.achieved_at, place: Number(r.place),
  });
  const rows = (data ?? []).map(conv);
  let mine = meId ? (rows.find((r) => r.key === meId) ?? null) : null;
  let total = Number(data?.[0]?.total ?? 0);
  if (meId && !mine && rows.length >= DEFENSE_TOP) {
    const res = await view().eq('user_id', meId).maybeSingle();
    if (res.data) {
      mine = conv(res.data);
      total = Number(res.data.total);
    }
  }
  return { rows, mine, total };
}
/**
 * 시아블록 랭킹 (weekly false: block_ranking 각자 최고 점수 · true: block_weekly_ranking 이번 주).
 * → { rows: 상위 100명 [{ key, nickname, best, at, place }], mine: 내 줄(100위 밖이어도) | null, total }
 */
export async function getBlockRanking(meId = null, weekly = false) {
  return weekBoardRanking('block', 'best', meId, weekly);
}
/**
 * 시아상자 랭킹 (weekly false: box_ranking 깬 판 수 · true: box_weekly_ranking 이번 주).
 * → { rows: 상위 100명 [{ key, nickname, best: 깬 판 수, at, place }], mine, total }
 */
export async function getBoxRanking(meId = null, weekly = false) {
  return weekBoardRanking('box', 'cleared', meId, weekly);
}
/**
 * 시아대전 랭킹 (war_ranking, mode 'pvp' 승수 | 'hard' 최단 턴).
 * → { rows: 상위 100명 [{ key, nickname, value, at, place }], mine: 내 줄(100위 밖이어도) | null, total }
 * mode 'rating' 은 빠른 대전 실력 점수 (war_rating_ranking) — 줄 모양은 getRatingRanking 의 것 (value 대신 rating · tier · wins · losses).
 */
export async function getWarRanking(mode, meId = null) {
  if (mode === 'rating') return getRatingRanking('war_rating_ranking', meId, DEFENSE_TOP);
  const cols = 'user_id,nickname,value,achieved_at,place,total';
  const view = () => supabase.from('war_ranking').select(cols).eq('mode', mode);
  const { data, error } = await view().order('place', { ascending: true }).limit(DEFENSE_TOP);
  if (error) throw new Error('랭킹을 불러오지 못했어요');
  const map = (r) => ({ key: r.user_id, nickname: r.nickname, value: Number(r.value ?? 0), at: r.achieved_at, place: Number(r.place) });
  const rows = (data ?? []).map(map);
  let mine = meId ? (rows.find((r) => r.key === meId) ?? null) : null;
  let total = Number(data?.[0]?.total ?? 0);
  if (meId && !mine && rows.length >= DEFENSE_TOP) {
    const res = await view().eq('user_id', meId).maybeSingle();
    if (res.data) {
      mine = map(res.data);
      total = Number(res.data.total);
    }
  }
  return { rows, mine, total };
}
/**
 * 시아피구 랭킹 (dodge_ranking, mode 'league' 우승 단계 · 경기 수 | 'pvp' 점수 · 승 · 패).
 * → { rows: 상위 100명 [{ key, nickname, level, games, rating, wins, losses, at, place }], mine: 내 줄(100위 밖이어도) | null, total }
 */
export async function getDodgeRanking(mode, meId = null) {
  const cols = 'user_id,nickname,level,games,rating,wins,losses,achieved_at,place,total';
  const view = () => supabase.from('dodge_ranking').select(cols).eq('mode', mode);
  const { data, error } = await view().order('place', { ascending: true }).limit(DEFENSE_TOP);
  if (error) throw new Error('랭킹을 불러오지 못했어요');
  const map = (r) => ({
    key: r.user_id, nickname: r.nickname, level: Number(r.level ?? 0), games: Number(r.games ?? 0), rating: Number(r.rating ?? 0),
    wins: Number(r.wins ?? 0), losses: Number(r.losses ?? 0), at: r.achieved_at, place: Number(r.place),
  });
  const rows = (data ?? []).map(map);
  let mine = meId ? (rows.find((r) => r.key === meId) ?? null) : null;
  let total = Number(data?.[0]?.total ?? 0);
  if (meId && !mine && rows.length >= DEFENSE_TOP) {
    const res = await view().eq('user_id', meId).maybeSingle();
    if (res.data) {
      mine = map(res.data);
      total = Number(res.data.total);
    }
  }
  return { rows, mine, total };
}
/** 시아트래픽 랭킹 (시아상자와 같은 모양: traffic_ranking · traffic_weekly_ranking) */
export async function getTrafficRanking(meId = null, weekly = false) {
  return weekBoardRanking('traffic', 'cleared', meId, weekly);
}
/** 시아벌집 랭킹 (시아상자와 같은 모양: hive_ranking · hive_weekly_ranking) */
export async function getHiveRanking(meId = null, weekly = false) {
  return weekBoardRanking('hive', 'cleared', meId, weekly);
}

/** 시아블럭스와이프 랭킹 (시아상자와 같은 모양: bls_ranking · bls_weekly_ranking) */
export async function getBlsRanking(meId = null, weekly = false) {
  return weekBoardRanking('bls', 'cleared', meId, weekly);
}
/** <game>_ranking · <game>_weekly_ranking 의 col 열을 best 로 읽는다 (시아블록 · 시아상자 · 시아트래픽) */
async function weekBoardRanking(game, col, meId, weekly) {
  const cols = `user_id,nickname,${col},achieved_at,place,total`;
  const view = () => supabase.from(weekly ? `${game}_weekly_ranking` : `${game}_ranking`);
  const { data, error } = await view().select(cols).order('place', { ascending: true }).limit(DEFENSE_TOP);
  if (error) throw new Error('랭킹을 불러오지 못했어요');
  const map = (r) => ({ key: r.user_id, nickname: r.nickname, best: Number(r[col] ?? 0), at: r.achieved_at, place: Number(r.place) });
  const rows = (data ?? []).map(map);
  let mine = meId ? (rows.find((r) => r.key === meId) ?? null) : null;
  let total = Number(data?.[0]?.total ?? 0);
  if (meId && !mine && rows.length >= DEFENSE_TOP) {
    const res = await view().select(cols).eq('user_id', meId).maybeSingle();
    if (res.data) {
      mine = map(res.data);
      total = Number(res.data.total);
    }
  }
  return { rows, mine, total };
}
/**
 * 시아스와이프 랭킹 (weekly false: swipe_ranking 각자 최고 점수 · true: swipe_weekly_ranking 이번 주).
 * game 'fruit' 이면 시아과일 (fruit_ranking · fruit_weekly_ranking, tile = 만든 가장 높은 과일 단계 — 이번 주 뷰에는 없어 0).
 * → { rows: 상위 100명 [{ key, nickname, best, tile, at, place }], mine: 내 줄(100위 밖이어도) | null, total }
 */
export async function getSwipeRanking(meId = null, weekly = false, game = 'swipe') {
  const g = game === 'fruit' ? 'fruit' : 'swipe';
  const cols = `user_id,nickname,best,${g === 'fruit' ? (weekly ? '' : 'top_fruit,') : 'max_tile,'}achieved_at,place,total`;
  const view = () => supabase.from(weekly ? `${g}_weekly_ranking` : `${g}_ranking`);
  const { data, error } = await view().select(cols).order('place', { ascending: true }).limit(DEFENSE_TOP);
  if (error) throw new Error('랭킹을 불러오지 못했어요');
  const map = (r) => ({ key: r.user_id, nickname: r.nickname, best: Number(r.best ?? 0), tile: Number(r.max_tile ?? r.top_fruit ?? 0), at: r.achieved_at, place: Number(r.place) });
  const rows = (data ?? []).map(map);
  let mine = meId ? (rows.find((r) => r.key === meId) ?? null) : null;
  let total = Number(data?.[0]?.total ?? 0);
  if (meId && !mine && rows.length >= DEFENSE_TOP) {
    const res = await view().select(cols).eq('user_id', meId).maybeSingle();
    if (res.data) {
      mine = map(res.data);
      total = Number(res.data.total);
    }
  }
  return { rows, mine, total };
}
/** 시아스와이프 (game 'fruit' 이면 시아과일) 지난주 1~3등 (swipe_weekly_last_top) → { today, top: [{ place, nickname, best }] }. 못 읽으면 null */
export async function getSwipeWeeklyLastTop(game = 'swipe') {
  try {
    const { data, error } = await supabase.rpc(game === 'fruit' ? 'fruit_weekly_last_top' : 'swipe_weekly_last_top');
    if (error || !data || typeof data !== 'object') return null;
    const top = (Array.isArray(data.top) ? data.top : [])
      .map((t) => ({ place: Number(t.place), nickname: t.nickname, best: Number(t.best) }))
      .filter((t) => t.place >= 1 && t.place <= 3);
    return { today: isDay(data.today) ? data.today : null, top };
  } catch {
    return null;
  }
}
/** 시아블록 지난주 1~3등 (block_weekly_last_top) → { today, top: [{ place, nickname, best }] }. 못 읽으면 null */
export async function getBlockWeeklyLastTop() {
  return weekLastTop('block', 'best');
}
/** 시아상자 지난주 1~3등 (box_weekly_last_top) → { today, top: [{ place, nickname, best: 깬 판 수 }] }. 못 읽으면 null */
export async function getBoxWeeklyLastTop() {
  return weekLastTop('box', 'cleared');
}
/** 시아트래픽 지난주 1~3등 (traffic_weekly_last_top) → getBoxWeeklyLastTop 과 같은 모양 */
export async function getTrafficWeeklyLastTop() {
  return weekLastTop('traffic', 'cleared');
}
/** 시아벌집 지난주 1~3등 (hive_weekly_last_top) → getBoxWeeklyLastTop 과 같은 모양 */
export async function getHiveWeeklyLastTop() {
  return weekLastTop('hive', 'cleared');
}

/** 시아블럭스와이프 지난주 1~3등 (bls_weekly_last_top) → getBoxWeeklyLastTop 과 같은 모양 */
export async function getBlsWeeklyLastTop() {
  return weekLastTop('bls', 'cleared');
}
async function weekLastTop(game, col) {
  try {
    const { data, error } = await supabase.rpc(`${game}_weekly_last_top`);
    if (error || !data || typeof data !== 'object') return null;
    const top = (Array.isArray(data.top) ? data.top : [])
      .map((t) => ({ place: Number(t.place), nickname: t.nickname, best: Number(t[col]) }))
      .filter((t) => t.place >= 1 && t.place <= 3);
    return { today: isDay(data.today) ? data.today : null, top };
  } catch {
    return null;
  }
}
/** 걸린 시간 표시 (초 → 3:05 · 1:02:03) */
export const twelveTime = (sec) => {
  const s = Math.max(0, Math.floor(Number(sec) || 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return `${h ? `${h}:${String(m).padStart(2, '0')}` : m}:${String(s % 60).padStart(2, '0')}`;
};
/** 시아마을 주소 (구경: ?visit=<사용자 id>) */
const villageUrl = (userId) => `${new URL('../games/village/', import.meta.url).href}?visit=${encodeURIComponent(userId)}`;
/** 시아집사 주소 (이웃집 구경: ?visit=<사용자 id>, 135) */
const nyangUrl = (userId) => `${new URL('../games/nyang/', import.meta.url).href}?visit=${encodeURIComponent(userId)}`;

/**
 * 시아마을 랭킹 (village_ranking 뷰: 번영도 높은 순 → 먼저 달성한 순).
 * → { rows: 상위 100곳 [{ key, nickname, name, level, prosperity, place }], mine: 내 줄(100위 밖이어도) | null, total }
 */
export async function getVillageRanking(meId = null) {
  const cols = 'user_id,nickname,village_name,level,prosperity,place,total';
  const { data, error } = await supabase.from('village_ranking').select(cols).order('place', { ascending: true }).limit(VILLAGE_TOP);
  if (error) throw new Error('랭킹을 불러오지 못했어요');
  const map = (r) => ({ key: r.user_id, nickname: r.nickname, name: r.village_name || `${r.nickname}네 마을`, level: Number(r.level), prosperity: Number(r.prosperity), place: Number(r.place) });
  const rows = (data ?? []).map(map);
  let mine = meId ? (rows.find((r) => r.key === meId) ?? null) : null;
  let total = Number(data?.[0]?.total ?? 0);
  if (meId && !mine && rows.length >= VILLAGE_TOP) {
    const res = await supabase.from('village_ranking').select(cols).eq('user_id', meId).maybeSingle();
    if (res.data) {
      mine = map(res.data);
      total = Number(res.data.total);
    }
  }
  return { rows, mine, total };
}

/**
 * 전체 랭킹: 게임마다 1등인 것의 합.
 * 게임(탭)마다 대표 랭킹 하나만 센다 (주인 요청 2026-12-06): 그 판에서 1등이면 1점. 대표 = 그 탭을 열면 처음 보이는 판
 * (서바이벌 4분 모드 들판 · 디펜스/돌격대/핑거 스테이지 · 열두길 레벨 · 에이스 아케이드 보통 · 산책 모험 · 보글/던전 혼자 · 대전 1:1 승수 · 요괴행 전체 점수 · 피구 리그).
 * 카드배틀은 숙련 랭킹. 무한 · 끝없는 모드와 오늘의 도전 · 주간처럼 바뀌는 판은 세지 않는다.
 * 같은 점수면 닉네임 순. 랭킹 뷰의 place 는 row_number 라 판마다 1등은 한 명(먼저 달성한 사람)이고,
 * 지갑 판(탱크·카지노·맞고)만 withTiers 로 같은 기록을 함께 1등으로 친다.
 * tabs: 셀 탭 (열린 게임만) → { rows: [{ key, nickname, games, boards, labels, place }] }
 */
export async function getOverallRanking(tabs) {
  const first = (view, filter = (q) => q) => async () => {
    const { data, error } = await filter(supabase.from(view).select('user_id,nickname,place')).eq('place', 1).limit(20);
    if (error) throw error;
    return (data ?? []).map((r) => ({ key: r.user_id, nickname: r.nickname }));
  };
  const fromWallet = (game) => async () => withTiers(await getRanking(game, game === 'tank' ? 1000 : 50), RANKINGS[game].base)
    .filter((r) => r.place === 1 && r.amount > RANKINGS[game].base)
    .map((r) => ({ key: r.key, nickname: r.nickname }));
  /** 탭 → 그 게임의 대표 랭킹 하나 (1등 줄을 읽는 함수). 무한 · 끝없는 모드 · 둘이 하기 · 맵별 다른 판은 넣지 않는다 */
  const BOARDS = {
    tank: [fromWallet('tank')], casino: [fromWallet('casino')], matgo: [fromWallet('matgo')],
    race: [first('race_ranking')], volley: [first('volleyball_ranking')],
    survival: [first('survival_ranking', (q) => q.eq('map_id', SURVIVAL_MAPS[0].id))],
    defense: [first('defense_stage_ranking')],
    charge: [first('charge_stage_ranking')],
    finger: [first('finger_stage_ranking')],
    twelve: [first('twelve_level_ranking')],
    village: [first('village_ranking')], tower: [first('tower_ranking')], idle: [first('idle_ranking')], hduel: [first('hduel_ranking')], hsummon: [first('hsummon_ranking')], ace3d: [first('ace3d_ranking')], edungeon: [first('edungeon_ranking')], ebell: [first('ebell_ranking')],
    card: [first('card_mastery_ranking')],
    pang: [first('pang_ranking')], nyang: [first('nyang_ranking')], openvillage: [first('ov_ranking')], wall: [first('wall_ranking')], block: [first('block_ranking')], box: [first('box_ranking')], traffic: [first('traffic_ranking')], hive: [first('hive_ranking')], bls: [first('bls_ranking')], swipe: [first('swipe_ranking')], fruit: [first('fruit_ranking')],
    ace: [first('ace_ranking', (q) => q.eq('mode', ACE_MODES[0].id))],
    walk: [first('walk_ranking', (q) => q.eq('mode', 'adventure'))],
    bubble: [first('bubble_solo_ranking')],
    war: [first('war_ranking', (q) => q.eq('mode', WAR_MODES[0].id))],
    dungeon: [first('dungeon_solo_ranking')],
    yokai: [first('yokai_score_ranking')],
    dodge: [first('dodge_ranking', (q) => q.eq('mode', DODGE_MODES[0].id))],
    // 공성전은 공략(별) 판이 대표. 공성대전 탭은 세지 않는다
    siege: [first('siege_stage_ranking')], siegepvp: [],
  };
  const jobs = tabs.flatMap((tab) => (BOARDS[tab] ?? []).map((load) => ({ tab, load })));
  const results = await Promise.allSettled(jobs.map((j) => j.load()));
  if (jobs.length && results.every((r) => r.status === 'rejected')) throw new Error('랭킹을 불러오지 못했어요');
  const people = new Map();
  results.forEach((res, i) => {
    if (res.status !== 'fulfilled') return;
    const seen = new Set();
    for (const r of res.value) {
      if (!r.key || seen.has(r.key)) continue;
      seen.add(r.key);
      const p = people.get(r.key) ?? { key: r.key, nickname: r.nickname ?? '?', boards: 0, per: new Map() };
      p.boards += 1;
      p.per.set(jobs[i].tab, (p.per.get(jobs[i].tab) ?? 0) + 1);
      people.set(r.key, p);
    }
  });
  const rows = [...people.values()]
    .map((p) => ({
      key: p.key, nickname: p.nickname, games: p.per.size, boards: p.boards,
      labels: tabs.filter((t) => p.per.has(t)).map((t) => `${tabInfo(t).label}${p.per.get(t) > 1 ? ` ×${p.per.get(t)}` : ''}`),
    }))
    .sort((a, b) => b.games - a.games || b.boards - a.boards || String(a.nickname).localeCompare(String(b.nickname), 'ko'));
  let prev = null;
  for (const [i, r] of rows.entries()) {
    r.place = prev && prev.games === r.games && prev.boards === r.boards ? prev.place : i + 1;
    prev = r;
  }
  return { rows };
}
const OVERALL_INFO = { label: '🏆 전체랭킹', note: '게임마다 1등인 것의 합 · 게임마다 대표 랭킹 하나(그 탭을 열면 처음 보이는 랭킹)만 셉니다 · 무한 · 끝없는 모드 · 둘이 하기 · 오늘의 도전 · 주간은 빼고 셉니다' };
const CSS = `
.sia-rank-dim { position: fixed; inset: 0; z-index: 1000; display: grid; place-items: center; padding: 16px; overscroll-behavior: contain;
  grid-template: minmax(0, 1fr) / minmax(0, 1fr); box-sizing: border-box;
  background: rgba(42, 26, 16, 0.55); font-family: 'Jua', 'Apple SD Gothic Neo', 'Malgun Gothic', system-ui, sans-serif; }
/* 높이는 vh 대신 덮개(화면에 꼭 맞는 fixed 판)의 칸 높이로: 안드로이드 설치 앱은 vh 를 실제보다 크게 잡아 창이 잘렸다 */
.sia-rank { box-sizing: border-box; width: min(460px, 100%); max-height: 100%; display: flex; flex-direction: column;
  background: #fff8e8; color: #2a1a10; border: 4px solid #2a1a10; border-radius: 28px;
  box-shadow: 0 8px 0 #2a1a10; padding: 16px; }
.sia-rank * { box-sizing: border-box; }
.sia-rank .rh { display: flex; justify-content: space-between; align-items: center; margin-bottom: 10px; }
.sia-rank .rh h3 { margin: 0; font-size: 22px; font-weight: normal; }
.sia-rank .rh button { font: inherit; font-size: 15px; cursor: pointer; color: #2a1a10; background: #fff;
  border: 3px solid #2a1a10; border-radius: 12px; padding: 4px 12px; box-shadow: 0 3px 0 #2a1a10; }
/* 탭이 많아도(게임 30개 남짓) 순위 칸을 밀어내지 않게: 세 줄까지만 보이고 그 안에서 넘긴다 */
.sia-rank .tabs { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 8px; flex: 0 0 auto; max-height: 122px; overflow-y: auto;
  overscroll-behavior: contain; padding-bottom: 3px; scrollbar-width: thin; }
.sia-rank .tabs button { flex: 1 0 auto; min-width: 72px; white-space: nowrap; font: inherit; font-size: 14px; color: #2a1a10; cursor: pointer;
  border: 2px solid #2a1a10; background: #fff; border-radius: 12px; padding: 7px 4px; }
.sia-rank .tabs button[hidden] { display: none; }
.sia-rank .tabs button.sel { background: #ffd34d; box-shadow: 0 3px 0 #2a1a10; }
.sia-rank .subs { display: none; gap: 5px; margin-bottom: 6px; }
.sia-rank .subs.on { display: flex; }
.sia-rank .subs button { flex: 1; white-space: nowrap; font: inherit; font-size: 13px; color: #2a1a10; cursor: pointer;
  border: 2px solid #e2d3b5; background: #fff; border-radius: 999px; padding: 4px 2px; }
.sia-rank .subs button.sel { border-color: #2a1a10; background: #fff4c2; }
.sia-rank .modes { display: none; gap: 6px; margin-bottom: 6px; }
.sia-rank .modes.on { display: flex; flex-wrap: wrap; }
.sia-rank .modes button { flex: 1 0 auto; white-space: nowrap; font: inherit; font-size: 14px; color: #2a1a10; cursor: pointer;
  border: 2px solid #2a1a10; background: #fff; border-radius: 12px; padding: 5px 4px; }
.sia-rank .modes button.sel { background: #ffd34d; box-shadow: 0 3px 0 #2a1a10; }
.sia-rank .modes button[data-sm="hell"].sel { background: #ff4d6d; color: #ffffff; }
.sia-rank td.am i.hell { background: #ff4d6d; }
.sia-rank .dmodes { display: none; gap: 6px; margin-bottom: 6px; }
.sia-rank .dmodes.on { display: flex; flex-wrap: wrap; }
.sia-rank .dmodes button { flex: 1 0 auto; white-space: nowrap; font: inherit; font-size: 14px; color: #2a1a10; cursor: pointer;
  background: #fff; border: 2px solid #2a1a10; border-radius: 12px; padding: 4px 6px; }
.sia-rank .dmodes button.sel { background: #ffd34d; box-shadow: 0 3px 0 #2a1a10; }
.sia-rank .dmodes button[hidden] { display: none; }
.sia-rank .amodes, .sia-rank .wmodes, .sia-rank .emodes { display: none; gap: 6px; margin-bottom: 6px; }
.sia-rank .amodes.on, .sia-rank .wmodes.on, .sia-rank .emodes.on { display: flex; flex-wrap: wrap; }
.sia-rank .amodes button, .sia-rank .wmodes button, .sia-rank .emodes button { flex: 1 0 auto; white-space: nowrap; font: inherit; font-size: 14px; color: #2a1a10; cursor: pointer;
  background: #ffffff; border: 2px solid #2a1a10; border-radius: 12px; padding: 3px 8px; }
.sia-rank .amodes button.sel, .sia-rank .wmodes button.sel, .sia-rank .emodes button.sel { background: #ffd34d; box-shadow: 0 3px 0 #2a1a10; }
.sia-rank .amodes, .sia-rank .bmodes { display: none; gap: 6px; margin-bottom: 6px; }
.sia-rank .amodes.on, .sia-rank .bmodes.on { display: flex; flex-wrap: wrap; }
.sia-rank .amodes button, .sia-rank .bmodes button { flex: 1 0 auto; white-space: nowrap; font: inherit; font-size: 14px; color: #2a1a10; cursor: pointer;
  background: #ffffff; border: 2px solid #2a1a10; border-radius: 12px; padding: 3px 8px; }
.sia-rank .amodes button.sel, .sia-rank .bmodes button.sel { background: #ffd34d; box-shadow: 0 3px 0 #2a1a10; }
.sia-rank .cmodes { display: none; gap: 6px; margin-bottom: 6px; }
.sia-rank .cmodes.on { display: flex; flex-wrap: wrap; }
.sia-rank .cmodes button { flex: 1 0 auto; white-space: nowrap; font: inherit; font-size: 14px; color: #2a1a10; cursor: pointer;
  background: #ffffff; border: 2px solid #2a1a10; border-radius: 12px; padding: 3px 8px; }
.sia-rank .cmodes button.sel { background: #ffd34d; box-shadow: 0 3px 0 #2a1a10; }
.sia-rank .warmodes, .sia-rank .wallmodes, .sia-rank .tankmodes { display: none; gap: 6px; margin-bottom: 6px; }
.sia-rank .warmodes.on, .sia-rank .wallmodes.on, .sia-rank .tankmodes.on { display: flex; flex-wrap: wrap; }
.sia-rank .warmodes button, .sia-rank .wallmodes button, .sia-rank .tankmodes button { flex: 1 0 auto; white-space: nowrap; font: inherit; font-size: 14px; color: #2a1a10; cursor: pointer;
  background: #ffffff; border: 2px solid #2a1a10; border-radius: 12px; padding: 3px 8px; }
.sia-rank .warmodes button.sel, .sia-rank .wallmodes button.sel, .sia-rank .tankmodes button.sel { background: #ffd34d; box-shadow: 0 3px 0 #2a1a10; }
.sia-rank .ymodes, .sia-rank .ymaps { display: none; gap: 6px; margin-bottom: 6px; }
.sia-rank .ymodes.on, .sia-rank .ymaps.on { display: flex; flex-wrap: wrap; }
.sia-rank .ymodes button { flex: 1 0 auto; white-space: nowrap; font: inherit; font-size: 14px; color: #2a1a10; cursor: pointer;
  background: #ffffff; border: 2px solid #2a1a10; border-radius: 12px; padding: 3px 8px; }
.sia-rank .ymodes button.sel { background: #ffd34d; box-shadow: 0 3px 0 #2a1a10; }
.sia-rank .ymaps { gap: 4px; }
.sia-rank .ymaps button { flex: 1 0 calc(100% / 6 - 4px); font: inherit; font-size: 13px; color: #2a1a10; cursor: pointer;
  border: 2px solid #e2d3b5; background: #fff; border-radius: 999px; padding: 3px 0; }
.sia-rank .ymaps button.sel { border-color: #2a1a10; background: #fff4c2; }
.sia-rank .dodgemodes { display: none; gap: 6px; margin-bottom: 6px; }
.sia-rank .dodgemodes.on { display: flex; flex-wrap: wrap; }
.sia-rank .dodgemodes button { flex: 1 0 auto; white-space: nowrap; font: inherit; font-size: 14px; color: #2a1a10; cursor: pointer;
  background: #ffffff; border: 2px solid #2a1a10; border-radius: 12px; padding: 3px 8px; }
.sia-rank .dodgemodes button.sel { background: #ffd34d; box-shadow: 0 3px 0 #2a1a10; }
.sia-rank .dday { display: none; align-items: center; gap: 6px; margin-bottom: 2px; }
.sia-rank .dday.on { display: flex; }
.sia-rank .dday span { flex: 1; min-width: 0; text-align: center; font-size: 14px; color: #2a1a10; }
.sia-rank .dday button { flex: 0 0 auto; min-width: 40px; font: inherit; font-size: 14px; color: #2a1a10; cursor: pointer;
  background: #fff; border: 2px solid #2a1a10; border-radius: 12px; padding: 4px 10px; }
.sia-rank .dday button:disabled { cursor: default; color: #e2d3b5; border-color: #e2d3b5; }
.sia-rank td.sq { line-height: 0; white-space: nowrap; }
.sia-rank td.sq img { width: 22px; height: 22px; border-radius: 50%; border: 2px solid #2a1a10; background: #fff; object-fit: cover; margin-right: -5px; }
.sia-rank td.am i { font-style: normal; display: inline-block; background: #4cb86a; color: #fff; border-radius: 999px; padding: 0 6px; font-size: 11px; margin-right: 4px; vertical-align: 1px; }
.sia-rank .wk { display: none; text-align: center; font-size: 14px; color: #2a1a10; margin: 0 0 2px; line-height: 1.5; }
.sia-rank .wk.on { display: block; }
.sia-rank .wk .left { display: inline-block; background: #fff4c2; border: 2px solid #2a1a10; border-radius: 999px; padding: 0 10px; }
.sia-rank .wk .last { display: block; font-size: 13px; color: #8a6a4a; word-break: keep-all; }
.sia-rank .wk .last b { font-weight: normal; color: #2a1a10; }
.sia-rank .wk .last i { font-style: normal; white-space: nowrap; }
.sia-rank .me-line { text-align: center; font-size: 15px; margin: 6px 0; }
.sia-rank .me-line b { font-weight: normal; color: #f0a500; }
.sia-rank .list { flex: 1; min-height: 0; overflow-y: auto; overscroll-behavior: contain; border-top: 2px dashed #e2d3b5; }
.sia-rank table { width: 100%; border-collapse: collapse; }
.sia-rank td { padding: 6px; border-bottom: 2px dashed #e2d3b5; font-size: 16px; vertical-align: middle; }
.sia-rank td.pl { width: 36px; text-align: center; }
.sia-rank td.tr { width: 34px; line-height: 0; }
.sia-rank td.ch { width: 36px; line-height: 0; }
.sia-rank td.ch img { width: 30px; height: 30px; border-radius: 50%; border: 2px solid #2a1a10; background: #fff; object-fit: cover; }
.sia-rank td.am small { display: block; font-size: 12px; color: #8a6a4a; }
.sia-rank td.nm { width: 100%; word-break: break-all; }
.sia-rank td.nm small.ov { display: block; font-size: 12px; color: #8a6a4a; word-break: keep-all; }
.sia-rank td.am { white-space: nowrap; text-align: right; color: #f0a500; }
/* 줄바꿈해도 되는 오른쪽 칸 (집사): .nw 덩어리 사이에서만 줄을 바꾼다 */
.sia-rank td.am.wrap { white-space: normal; }
.sia-rank td.am .nw { white-space: nowrap; }
.sia-rank tr.me { background: #fff4c2; color: #2a1a10; }
.sia-rank tr.me td.nm { color: #1f6fd1; }
.sia-rank .note { font-size: 12px; color: #8a6a4a; text-align: center; margin: 8px 0 0; }
.sia-rank td.go a { display: inline-block; font-size: 13px; color: #2a1a10; text-decoration: none; white-space: nowrap; background: #fff;
  border: 2px solid #2a1a10; border-radius: 12px; padding: 3px 9px; box-shadow: 0 2px 0 #2a1a10; }
/* 휴대폰 가로처럼 낮은 화면: 탭은 한 줄 가로 스크롤, 설명 줄은 숨기고 여백을 줄여 순위 칸을 남긴다.
   그래도 모자라면 순위 칸은 160px 를 지키고 창 전체가 스크롤된다 */
@media (max-height: 500px) {
  .sia-rank-dim { padding: 8px; }
  .sia-rank { height: 100%; overflow-y: auto; padding: 10px 12px; border-radius: 22px; }
  .sia-rank .rh { margin-bottom: 6px; }
  .sia-rank .rh h3 { font-size: 19px; }
  .sia-rank .tabs { flex-wrap: nowrap; max-height: none; overflow-x: auto; padding-bottom: 4px; margin-bottom: 6px; scrollbar-width: thin; }
  .sia-rank .tabs button { flex: 0 0 auto; padding: 5px 8px; }
  .sia-rank .modes.on { flex-wrap: nowrap; }
  .sia-rank .modes button { flex: 1 1 auto; }
  .sia-rank .modes button, .sia-rank .dmodes button, .sia-rank .dday button { padding: 3px 4px; }
  .sia-rank .me-line { margin: 4px 0; }
  .sia-rank .list { flex: 1 0 auto; min-height: 160px; height: 0; }
  .sia-rank .note { display: none; }
}
`;

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => ESC[c]);

/**
 * 랭킹 창 열기.
 * 탭은 내가 많이 한 게임 순서 (기록을 받기 전에는 기본 순서). first 를 주지 않으면(로비) 맨 앞 탭을 보여 준다.
 * meId: 내 사용자 ID (내 줄 강조), first: 처음 보여 줄 탭 ('tank' | 'casino' | 'matgo' | 'race' | 'volley' | 'survival' | 'defense' | 'village' | 'charge' | 'finger' | 'twelve' | 'tower' | 'pang' | 'card' | 'ace' | 'block' | 'swipe' | 'fruit' | 'box' | 'traffic' | 'hive' | 'bls' | 'walk' | 'bubble' | 'war' | 'dungeon' | 'yokai' | 'dodge' | 'siege' | 'siegepvp' | 'nyang' | 'openvillage' | 'wall' | 'pleague' (퍼즐 주간리그))
 */
export function openRanking({ meId = null, first = null } = {}) {
  // 이미 열린 창이 있으면 하나 더 띄우지 않는다 (버튼을 빠르게 두 번 눌렀을 때). 돌려주는 닫기는 그 창을 닫는다
  const opened = document.querySelector('.sia-rank-dim');
  if (opened) return () => opened.querySelector('[data-close]')?.click();
  // 닫힌 게임 안에서 연 창(관리자가 미리 해 보는 중)은 그 게임 탭만 보이게 둔다. 로비에서는 열린 게임만
  const here = GAMES.find((g) => location.pathname.includes('/' + g.path));
  const inside = here && (here.tabs ?? [here.id]).includes(first) ? first : null;
  if (!document.getElementById(STYLE_ID)) {
    const st = document.createElement('style');
    st.id = STYLE_ID;
    // 12월 꾸미기: 창 위쪽에 사탕 지팡이 띠
    st.textContent = CSS + (isXmas() ? `.sia-rank { background: ${CANDY_STRIPE} top / 100% 10px no-repeat, #fff8e8; padding-top: 24px; }` : '');
    document.head.append(st);
  }
  // 전체 랭킹 탭('all')은 판 수와 상관없이 언제나 맨 앞
  let order = [...HEAD_TABS, ...TAB_ORDER];
  let picked = false; // 사람이 탭을 직접 고르면 순서가 바뀌어도 그 탭에 머문다
  const dim = document.createElement('div');
  dim.className = 'sia-rank-dim';
  dim.innerHTML = `<div class="sia-rank" role="dialog" aria-modal="true" aria-label="랭킹">
    <div class="rh"><h3>🏆 랭킹</h3><button type="button" data-close>닫기</button></div>
    <div class="tabs">${order.filter((g) => tabInfo(g) && (defaultOpen(g) || g === inside))
      .map((g) => `<button type="button" data-g="${g}">${tabInfo(g).label}</button>`)
      .join('')}</div>
    <div class="modes">${SURVIVAL_MODES.map((m) => `<button type="button" data-sm="${m.id}">${m.name}</button>`).join('')}${DAILY_ON ? `<button type="button" data-sm="${DAILY_MODE}">${DAILY_NAME}</button>` : ''}</div>
    <div class="subs">${SURVIVAL_MAPS.map((m) => `<button type="button" data-m="${m.id}">${m.name}</button>`).join('')}</div>
    <div class="dmodes">${DEFENSE_MODES.map((m) => `<button type="button" data-dm="${m.id}">${m.name}</button>`).join('')}<button type="button" data-dm="${DAILY_MODE}">${DAILY_NAME}</button><button type="button" data-dm="${WEEKLY_MODE}" hidden>${WEEKLY_NAME}</button></div>
    <div class="amodes">${ACE_MODES.map((m) => `<button type="button" data-am="${m.id}">${m.name}</button>`).join('')}${DAILY_ON ? `<button type="button" data-am="${DAILY_MODE}">${DAILY_NAME}</button>` : ''}</div>
    <div class="emodes"><button type="button" data-em="0">전체</button><button type="button" data-em="1">이번 시즌</button></div>
    <div class="wmodes">${WALK_MODES.map((m, i) => `<button type="button" data-wm="${i}">${m.name}</button>`).join('')}${DAILY_ON ? `<button type="button" data-wm="${DAILY_MODE}">${DAILY_NAME}</button>` : ''}</div>
    <div class="bmodes">${BUBBLE_MODES.map((m) => `<button type="button" data-bm="${m.id}">${m.name}</button>`).join('')}</div>
    <div class="warmodes">${WAR_MODES.map((m) => `<button type="button" data-xm="${m.id}">${m.name}</button>`).join('')}</div>
    <div class="wallmodes">${WALL_MODES.map((m) => `<button type="button" data-wallm="${m.id}">${m.name}</button>`).join('')}</div>
    <div class="tankmodes">${TANK_MODES.map((m) => `<button type="button" data-tkm="${m.id}">${m.name}</button>`).join('')}</div>
    <div class="ymodes">${YOKAI_MODES.map((m) => `<button type="button" data-ym="${m.id}">${m.name}</button>`).join('')}</div>
    <div class="ymaps">${Array.from({ length: YOKAI_MAPS }, (_, i) => `<button type="button" data-yp="${i + 1}" aria-label="맵 ${i + 1}">${i + 1}</button>`).join('')}</div>
    <div class="dodgemodes">${DODGE_MODES.map((m) => `<button type="button" data-pm="${m.id}">${m.name}</button>`).join('')}</div>
    <div class="cmodes">${CASINO_MODES.map((m) => `<button type="button" data-cm="${m.id}">${m.name}</button>`).join('')}</div>
    <div class="dday"><button type="button" data-dd="-1" aria-label="하루 전" disabled>◀</button><span></span><button type="button" data-dd="1" aria-label="하루 뒤" disabled>▶</button></div>
    <p class="wk"></p>
    <p class="me-line"></p>
    <div class="list"><table></table></div>
    <p class="note"></p>
  </div>`;
  document.body.append(dim);
  // 줄마다 칭호 · 꾸미기를 붙이고 이름을 누르면 그 사람 프로필 (shared/profile.js — 랭킹 RPC 는 그대로, 줄의 data-uid 로)
  const stopRows = watchRankRows(dim.querySelector('table'), meId);
  const $ = (s) => dim.querySelector(s);
  const close = () => {
    stopRows();
    dim.remove();
    document.removeEventListener('keydown', onKey);
  };
  const onKey = (e) => e.key === 'Escape' && close();
  document.addEventListener('keydown', onKey);
  dim.addEventListener('click', (e) => {
    if (e.target === dim || e.target.closest('[data-close]')) close();
    const tab = e.target.closest('[data-g]');
    if (tab) { picked = true; void show(tab.dataset.g); }
    const sub = e.target.closest('[data-m]');
    if (sub) void showSurvival(sub.dataset.m);
    const sm = e.target.closest('[data-sm]');
    if (sm) void showSurvival(survivalMap, sm.dataset.sm);
    const dm = e.target.closest('[data-dm]');
    if (dm && (shown === 'block' || shown === 'box' || shown === 'traffic' || shown === 'hive' || shown === 'bls')) void showBlock(dm.dataset.dm === WEEKLY_MODE || dm.dataset.dm === DAILY_MODE ? dm.dataset.dm : 'all');
    else if (dm && (shown === 'swipe' || shown === 'fruit')) void showSwipe(dm.dataset.dm === WEEKLY_MODE || dm.dataset.dm === DAILY_MODE ? dm.dataset.dm : 'all');
    else if (dm && shown === 'race') void showRace(dm.dataset.dm === DAILY_MODE || dm.dataset.dm === WEEKLY_MODE ? dm.dataset.dm : 'best');
    else if (dm) void (shown === 'charge' ? showCharge(dm.dataset.dm) : shown === 'finger' ? showFinger(dm.dataset.dm) : shown === 'twelve' ? showTwelve(dm.dataset.dm) : shown === 'card' ? showCard(dm.dataset.dm) : showDefense(dm.dataset.dm));
    const dd = e.target.closest('[data-dd]');
    if (dd && !dd.disabled) moveDaily(Number(dd.dataset.dd));
    const am = e.target.closest('[data-am]');
    if (am) void showAce(am.dataset.am);
    const wm = /** @type {HTMLElement | null} */ (/** @type {Element} */ (e.target).closest('[data-wm]'));
    const em = /** @type {HTMLElement | null} */ (/** @type {HTMLElement} */ (e.target).closest('[data-em]'));
    if (em) void showEdungeon(Number(em.dataset.em));
    if (wm) void showWalk(wm.dataset.wm === DAILY_MODE ? DAILY_MODE : Number(wm.dataset.wm));
    const bm = /** @type {HTMLElement | null} */ (/** @type {Element} */ (e.target).closest('[data-bm]'));
    if (bm) void showBubble(bm.dataset.bm);
    const xm = /** @type {HTMLElement | null} */ (/** @type {Element} */ (e.target).closest('[data-xm]'));
    if (xm) void showWar(xm.dataset.xm);
    const wallm = /** @type {HTMLElement | null} */ (/** @type {Element} */ (e.target).closest('[data-wallm]'));
    if (wallm) void showWall(wallm.dataset.wallm);
    const tkm = /** @type {HTMLElement | null} */ (/** @type {Element} */ (e.target).closest('[data-tkm]'));
    if (tkm) void showTank(tkm.dataset.tkm);
    const ym = /** @type {HTMLElement | null} */ (/** @type {Element} */ (e.target).closest('[data-ym]'));
    if (ym) void showYokai(ym.dataset.ym);
    const yp = /** @type {HTMLElement | null} */ (/** @type {Element} */ (e.target).closest('[data-yp]'));
    if (yp) void showYokai('time', Number(yp.dataset.yp));
    const pm = /** @type {HTMLElement | null} */ (/** @type {Element} */ (e.target).closest('[data-pm]'));
    if (pm) void showDodge(pm.dataset.pm);
    const cm = /** @type {HTMLElement | null} */ (/** @type {Element} */ (e.target).closest('[data-cm]'));
    if (cm) void showCasino(cm.dataset.cm);
  });

  let shown = '';
  /** 낮은 화면에서 탭 줄이 가로 스크롤일 때 고른 탭이 보이게 */
  function scrollSel() {
    const tabs = $('.tabs');
    const selTab = tabs.querySelector('.sel');
    if (selTab && tabs.scrollWidth > tabs.clientWidth) tabs.scrollLeft = selTab.offsetLeft - tabs.offsetLeft - (tabs.clientWidth - selTab.offsetWidth) / 2;
    // 세로 화면: 탭이 세 줄을 넘으면 그 안에서 넘기므로 고른 탭이 있는 줄을 보이게
    if (selTab && tabs.scrollHeight > tabs.clientHeight) tabs.scrollTop = selTab.offsetTop - tabs.offsetTop - (tabs.clientHeight - selTab.offsetHeight) / 2;
  }
  async function show(game) {
    shown = game;
    dim.querySelectorAll('.tabs button').forEach((b) => b.classList.toggle('sel', b.dataset.g === game));
    scrollSel();
    // 모드·맵 고르기 줄은 시아서바이벌 탭에서만 보인다
    $('.subs').classList.toggle('on', game === 'survival');
    $('.modes').classList.toggle('on', game === 'survival');
    // 스테이지 / 끝없는 모드 고르기 줄은 시아디펜스·돌격대·핑거·열두길 탭에서만 보인다 (버튼 글자는 탭마다 바꾼다)
    $('.dmodes').classList.toggle('on', game === 'defense' || game === 'charge' || game === 'finger' || game === 'twelve' || game === 'race' || game === 'card' || game === 'block' || game === 'swipe' || game === 'fruit' || game === 'box' || game === 'traffic' || game === 'hive' || game === 'bls');
    // 시아에이스 모드 고르기 줄 (아케이드 난이도 3 · 보스 러시 · 끝없는)
    $('.amodes').classList.toggle('on', game === 'ace');
    // 시아산책 고르기 줄 (모험 총점 · 끝없는 산책 × 전체 · 이번 주)
    $('.wmodes').classList.toggle('on', game === 'walk');
    $('.emodes').classList.toggle('on', game === 'edungeon');
    // 시아보글 · 시아던전 혼자 / 둘이 고르기 줄
    $('.bmodes').classList.toggle('on', game === 'bubble' || game === 'dungeon');
    // 시아대전 고르기 줄 (1:1 대전 승수 · 어려움 최단 턴)
    $('.warmodes').classList.toggle('on', game === 'war');
    // 시아벽바둑 고르기 줄 (승수 · 실력 점수)
    $('.wallmodes').classList.toggle('on', game === 'wall');
    // 시아탱크 고르기 줄 (승수 · 실력 점수)
    $('.tankmodes').classList.toggle('on', game === 'tank');
    // 시아요괴행 고르기 줄 (전체 점수 · 맵별 최단 시간). 맵 고르기 줄은 showYokai 가 맵별일 때만 켠다
    $('.ymodes').classList.toggle('on', game === 'yokai');
    $('.ymaps').classList.remove('on');
    // 시아피구 고르기 줄 (리그 · 대전)
    $('.dodgemodes').classList.toggle('on', game === 'dodge');
    // 카지노 · 맞고 고르기 줄 (보유 칩 · 냥 · 주간리그)
    $('.cmodes').classList.toggle('on', game in LEAGUE_TABS);
    if (game in LEAGUE_TABS) /** @type {HTMLElement} */ (dim.querySelector('.cmodes [data-cm="chips"]')).textContent = LEAGUE_TABS[game];
    // 레이스는 [오늘의 도전 · 주간 · 최고 기록] 셋 (보이는 순서는 CSS order), 주간 단추는 레이스에만. 열두길은 오늘의 도전이 없다
    dim.querySelectorAll('.dmodes button').forEach((b, i) => {
      const dm = b.dataset.dm;
      // 카드배틀은 [숙련 · 끝없는 모드 · 오늘의 도전] 셋 (디펜스 두 단추를 바꿔 씀)
      b.toggleAttribute('hidden', dm === DAILY_MODE ? !dailyShown(game) : dm === WEEKLY_MODE ? game !== 'race' && game !== 'block' && game !== 'swipe' && game !== 'fruit' && game !== 'box' && game !== 'traffic' && game !== 'hive' && game !== 'bls' : (game === 'race' || game === 'block' || game === 'swipe' || game === 'fruit' || game === 'box' || game === 'traffic' || game === 'hive' || game === 'bls') && i > 0);
      // 주간 단추 글자: 시아블록 · 시아스와이프 · 시아상자는 '이번 주'
      if (dm === WEEKLY_MODE) b.textContent = game === 'block' || game === 'swipe' || game === 'fruit' || game === 'box' || game === 'traffic' || game === 'hive' || game === 'bls' ? BLOCK_MODES[1].name : WEEKLY_NAME;
      b.style.order = game === 'race' ? String(RACE_MODE_ORDER[dm === DAILY_MODE || dm === WEEKLY_MODE ? dm : 'best']) : '';
    });
    // 주간 줄(남은 날 · 지난주 1~3등)은 레이스 주간에서만 (showRace 가 켠다)
    $('.wk').classList.remove('on');
    // 날짜 줄은 오늘의 도전을 볼 때만 (showDaily 가 켠다). 탭을 옮기면 오늘로 돌아간다
    $('.dday').classList.remove('on');
    dailyDay = null;
    /** 탭 → 그리는 함수 (여기 없는 탭은 아래의 지갑 랭킹) */
    const SHOW = {
      all: () => showOverall(), survival: () => showSurvival(survivalMap), defense: () => showDefense(defenseMode), charge: () => showCharge(chargeMode),
      finger: () => showFinger(fingerMode), twelve: () => showTwelve(twelveMode), race: () => showRace(), volley: () => showVolley(),
      village: () => showVillage(), tower: () => showTower(), idle: () => showIdle(), hduel: () => showHduel(), hsummon: () => showHsummon(), ace3d: () => showAce3d(), edungeon: () => showEdungeon(), ebell: () => showEbell(), card: () => showCard(cardMode), pang: () => showPang(),
      nyang: () => showNyang(), block: () => showBlock(blockMode), box: () => showBlock(blockMode), traffic: () => showBlock(blockMode), hive: () => showBlock(blockMode), bls: () => showBlock(blockMode),
      swipe: () => showSwipe(swipeMode), fruit: () => showSwipe(swipeMode), ace: () => showAce(aceMode), walk: () => showWalk(walkMode), bubble: () => showBubble(bubbleMode),
      dungeon: () => showBubble(bubbleMode), war: () => showWar(warMode), yokai: () => showYokai(yokaiMode), dodge: () => showDodge(dodgeMode), siege: () => showSiege('stage'), siegepvp: () => showSiege('pvp'), openvillage: () => showOpenVillage(), wall: () => showWall(),
      casino: () => showCasino(casinoMode), matgo: () => showCasino(casinoMode), [PLEAGUE_TAB]: () => showPuzzleLeague(),
      tank: () => showTank(tankMode),
    };
    if (SHOW[game]) return SHOW[game]();
    return showWallet(game);
  }
  /** 지갑 랭킹 탭 (탱크 · 카지노 보유 칩 · 맞고): 보유 금액 순, 등급은 비율 */
  async function showWallet(game) {
    const info = RANKINGS[game];
    $('.note').textContent = `${info.note} · 해 상위 10% · 달 30% · 별 60% · 그 외 구름 (${info.cloud ?? `${formatAmount(info.base)}${info.unit} 이하는 구름`})`;
    const amountText = (r) => r.text ?? `${formatAmount(r.amount)}${info.unit}`;
    $('.me-line').textContent = '불러오는 중…';
    $('table').innerHTML = '';
    try {
      const rows = withTiers(await getRanking(game), info.base);
      // 카지노 · 맞고 탭에서 그 사이 주간리그로, 탱크 탭에서 실력 점수로 바꿨으면 그리지 않는다
      if (!walletShown(game)) return;
      const mine = meId ? rows.find((r) => r.key === meId) : null;
      $('.me-line').innerHTML = mine
        ? `내 순위 <b>${mine.place}위</b> / ${rows.length}명 · ${tierSvg(mine.tier, 20)} · ${amountText(mine)}`
        : '아직 순위가 없어요';
      $('table').innerHTML =
        rows
          .slice(0, 100)
          .map(
            (r) =>
              `<tr class="${r.key === meId ? 'me' : ''}" data-uid="${esc(r.key ?? '')}"><td class="pl">${r.place}</td><td class="tr">${tierSvg(r.tier, 26)}</td>` +
              `<td class="nm" data-nobrand>${esc(r.nickname)}</td><td class="am">${esc(amountText(r))}</td></tr>`,
          )
          .join('') || '<tr><td>아직 랭킹이 없어요</td></tr>';
    } catch {
      if (walletShown(game)) $('.me-line').textContent = '랭킹을 불러오지 못했어요';
    }
  }
  /** 지금 그 지갑 랭킹을 보고 있나 (늦게 온 답이 다른 보기 위에 그려지지 않게) */
  const walletShown = (game) => shown === game && !(game in LEAGUE_TABS && casinoMode !== 'chips') && !(game === 'tank' && tankMode !== 'wins');
  /** 탱크 탭 안의 방식: 'wins' 승수 (지갑 랭킹) · 'rating' 빠른 대전 실력 점수 (TANK_MODES) */
  let tankMode = TANK_MODES[0].id;
  /**
   * 시아탱크: 승수 순 (지갑 랭킹 그대로) / 빠른 대전 실력 점수 순 상위 100명 + 내 순위.
   * 실력 점수 줄은 벽바둑 · 대전 것과 같은 모양 (점수 · 등급 이름, 작은 글에 점수 판의 승패 · 달성한 날)
   */
  async function showTank(mode = tankMode) {
    const m = TANK_MODES.find((v) => v.id === mode) ?? TANK_MODES[0];
    tankMode = m.id;
    dim.querySelectorAll('.tankmodes button').forEach((b) => b.classList.toggle('sel', /** @type {HTMLElement} */ (b).dataset.tkm === m.id));
    if (m.id !== 'rating') return showWallet('tank');
    const still = () => shown === 'tank' && tankMode === m.id;
    $('.note').textContent = `${m.note} · 상위 ${VOLLEY_TOP}명 · 해 상위 10% · 달 30% · 별 60% · 그 외 구름`;
    $('.me-line').textContent = '불러오는 중…';
    $('table').innerHTML = '';
    try {
      const { rows, mine, total } = await getRatingRanking('tank_rating_ranking', meId, VOLLEY_TOP);
      if (!still()) return;
      const tier = (r) => tierOfPlace(r.place, total);
      const rec = (r) => `${r.wins}승 ${r.losses}패`;
      const main = (r) => `${r.rating}점 · ${esc(r.tier)}`;
      $('.me-line').innerHTML = mine
        ? `내 순위 <b>${mine.place}위</b> / ${total}명 · ${tierSvg(tier(mine), 20)} · ${main(mine)} · ${rec(mine)}`
        : '아직 빠른 대전 기록이 없어요';
      $('table').innerHTML =
        rows
          .map(
            (r) =>
              `<tr class="${r.key === meId ? 'me' : ''}" data-uid="${esc(r.key ?? '')}"><td class="pl">${r.place}</td><td class="tr">${tierSvg(tier(r), 26)}</td>` +
              `<td class="nm" data-nobrand>${esc(r.nickname)}</td><td class="am">${main(r)}<small>${rec(r)} · ${esc(dateText(r.at))}</small></td></tr>`,
          )
          .join('') || '<tr><td>아직 랭킹이 없어요</td></tr>';
    } catch {
      if (still()) $('.me-line').textContent = '랭킹을 불러오지 못했어요';
    }
  }
  /** 카지노 · 맞고: 보유 칩 · 냥(지갑 랭킹) · 주간리그 (지금 보이는 탭 shown) */
  let casinoMode = CASINO_MODES[0].id;
  let leagueSeq = 0;
  async function showCasino(mode = casinoMode) {
    const tab = shown;
    if (!(tab in LEAGUE_TABS)) return;
    casinoMode = CASINO_MODES.some((m) => m.id === mode) ? mode : CASINO_MODES[0].id;
    /** @type {NodeListOf<HTMLElement>} */ (dim.querySelectorAll('.cmodes button')).forEach((b) => b.classList.toggle('sel', b.dataset.cm === casinoMode));
    $('.wk').classList.toggle('on', casinoMode === 'league');
    if (casinoMode !== 'league') return showWallet(tab);
    const seq = ++leagueSeq;
    const current = () => seq === leagueSeq && shown === tab && casinoMode === 'league';
    $('.note').textContent = `${LEAGUE_NOTE} · 해 상위 10% · 달 30% · 별 60% · 그 외 구름`;
    $('.me-line').textContent = '불러오는 중…';
    $('.wk').innerHTML = '';
    $('table').innerHTML = '';
    const medals = ['🥇', '🥈', '🥉'];
    try {
      const b = await loadLeagueBoard();
      if (!current()) return;
      // 리그 칩 단위는 그 주 종목 (맞고 주는 냥)
      const amount = (r, game) => `${formatAmount(Number(r.chips) || 0)}${leagueUnit(game)}`;
      const chips = (r) => amount(r, b.game);
      const g = b.game ? LEAGUE_GAMES[b.game] : null;
      const left = `${g ? `${g.emoji} ${g.name}` : '이번 주'}${b.endsAt ? ` · ${weekendLeftText(b.endsAt)}` : ''}`;
      const last = b.last && b.last.top.length
        ? `<span class="last">지난 주${LEAGUE_GAMES[b.last.game] ? ` ${LEAGUE_GAMES[b.last.game].name}` : ''} ${b.last.top.map((t) => `<i>${medals[t.place - 1] ?? ''} <b data-nobrand>${esc(t.nickname)}</b> ${amount(t, b.last.game)}</i>`).join(' · ')}</span>`
        : '<span class="last">지난 주 우승자는 아직 없어요</span>';
      $('.wk').innerHTML = `<span class="left">📅 ${esc(left)}</span>${last}`;
      const tier = (place) => tierOfPlace(place, b.total);
      $('.me-line').innerHTML = b.mine
        ? `이번 주 내 순위 <b>${Number(b.mine.place)}위</b> / ${b.total}명 · ${tierSvg(tier(Number(b.mine.place)), 20)} · ${chips(b.mine)} · ${Number(b.mine.plays)}판`
        : '아직 이번 주 리그에 참가하지 않았어요';
      $('table').innerHTML =
        b.rows
          .map(
            (r) =>
              `<tr class="${r.user_id === meId ? 'me' : ''}" data-uid="${esc(r.user_id ?? '')}"><td class="pl">${Number(r.place)}</td><td class="tr">${tierSvg(tier(Number(r.place)), 26)}</td>` +
              `<td class="nm" data-nobrand>${esc(r.nickname)}</td><td class="am">${chips(r)}<small>${Number(r.plays)}판</small></td></tr>`,
          )
          .join('') || '<tr><td>이번 주에는 아직 아무도 리그 판을 하지 않았어요</td></tr>';
    } catch {
      if (current()) $('.me-line').textContent = '랭킹을 불러오지 못했어요';
    }
  }
  /** 🧩 퍼즐리그: 이번 주 게임 하나의 순위 (기록 있는 사람) + 내 줄 + 지난 주 1~3등 */
  async function showPuzzleLeague() {
    const tab = shown;
    $('.wk').classList.add('on');
    $('.note').textContent = `${PLEAGUE_INFO.note} · 해 상위 10% · 달 30% · 별 60% · 그 외 구름`;
    $('.me-line').textContent = '불러오는 중…';
    $('.wk').innerHTML = '';
    $('table').innerHTML = '';
    const medals = ['🥇', '🥈', '🥉'];
    try {
      const b = await loadPuzzleLeagueBoard();
      if (shown !== tab) return;
      const g = b.game ? PUZZLE_LEAGUE_GAMES[b.game] : null;
      const left = `${g ? `${g.emoji} ${leagueBoardName(b.game, b.stage)}` : '이번 주'}${b.endsAt ? ` · ${weekendLeftText(b.endsAt)}` : ''}`;
      const last = b.last && b.last.top.length
        ? `<span class="last">지난 주 ${esc(leagueBoardName(b.last.game, b.last.stage))} ${b.last.top.map((t) => `<i>${medals[t.place - 1] ?? ''} <b data-nobrand>${esc(t.nickname)}</b> ${esc(leagueRecordText(b.last.game, t))}</i>`).join(' · ')}</span>`
        : '<span class="last">지난 주 우승자는 아직 없어요</span>';
      $('.wk').innerHTML = `<span class="left">📅 ${esc(left)}</span>${last}`;
      const tier = (place) => tierOfPlace(place, b.total);
      const rec = (r) => esc(leagueRecordText(b.game, r));
      $('.me-line').innerHTML = b.mine
        ? `이번 주 내 순위 <b>${Number(b.mine.place)}위</b> / ${b.total}명 · ${tierSvg(tier(Number(b.mine.place)), 20)} · ${rec(b.mine)}`
        : '아직 이번 주 기록이 없어요';
      $('table').innerHTML =
        b.rows
          .map(
            (r) =>
              `<tr class="${r.user_id === meId ? 'me' : ''}" data-uid="${esc(r.user_id ?? '')}"><td class="pl">${Number(r.place)}</td><td class="tr">${tierSvg(tier(Number(r.place)), 26)}</td>` +
              `<td class="nm" data-nobrand>${esc(r.nickname)}</td><td class="am">${rec(r)}</td></tr>`,
          )
          .join('') || '<tr><td>이번 주에는 아직 아무도 기록이 없어요</td></tr>';
    } catch {
      if (shown === tab) $('.me-line').textContent = '랭킹을 불러오지 못했어요';
    }
  }
  /** 시아레이스: 최고 기록 빠른 순 상위 100명 + 내 순위, 등급은 순위 기준 (1·2·3위 해·달·별, 나머지 구름) */
  // 처음 열리는 모드는 오늘의 도전 (2026-11-23: 오늘의 도전이 시아레이스의 메인)
  let raceMode = DAILY_MODE;
  async function showRace(mode = raceMode) {
    raceMode = mode === DAILY_MODE || mode === WEEKLY_MODE ? mode : 'best';
    dim.querySelectorAll('.dmodes button').forEach((b, i) => {
      const dm = b.dataset.dm;
      b.classList.toggle('sel', dm === DAILY_MODE || dm === WEEKLY_MODE ? raceMode === dm : i === 0 && raceMode === 'best');
      if (i === 0) b.textContent = RACE_BEST_NAME;
    });
    $('.dday').classList.toggle('on', raceMode === DAILY_MODE);
    $('.wk').classList.toggle('on', raceMode === WEEKLY_MODE);
    if (raceMode === DAILY_MODE) return showDaily('race');
    if (raceMode === WEEKLY_MODE) return showRaceWeekly();
    $('.note').textContent = `${RACE_INFO.note} · 상위 ${RACE_TOP}명 · ${RACE_TIERS.gold}위 해 · ${RACE_TIERS.silver}위 달 · ${RACE_TIERS.bronze}위 별 · 그 외 구름`;
    $('.me-line').textContent = '불러오는 중…';
    $('table').innerHTML = '';
    try {
      const { rows, mine, total } = await getRaceRanking(meId);
      if (shown !== 'race' || raceMode !== 'best') return;
      $('.me-line').innerHTML = mine
        ? `내 순위 <b>${mine.place}위</b> / ${total}명 · ${tierSvg(raceTierOfPlace(mine.place), 20)} · ${raceTime(mine.ms)}`
        : '아직 완주 기록이 없어요';
      $('table').innerHTML =
        rows
          .map(
            (r) =>
              `<tr class="${r.key === meId ? 'me' : ''}" data-uid="${esc(r.key ?? '')}"><td class="pl">${r.place}</td><td class="tr">${tierSvg(raceTierOfPlace(r.place), 26)}</td>` +
              `<td class="nm" data-nobrand>${esc(r.nickname)}</td><td class="am">${raceTime(r.ms)}</td></tr>`,
          )
          .join('') || '<tr><td>아직 랭킹이 없어요</td></tr>';
    } catch {
      if (shown === 'race' && raceMode === 'best') $('.me-line').textContent = '랭킹을 불러오지 못했어요';
    }
  }
  /**
   * 시아레이스 주간: 이번 주 최고 기록 순 상위 100명 + 내 순위. 등급은 순위 비율 (오늘의 도전 탭과 같은 기준: 해 10% · 달 30% · 별 60%).
   * 위 줄에 '이번 주 3일 남음'(한국 날짜) 과 지난주 🥇🥈🥉. 줄마다 순위 · 등급 · 캐릭터 얼굴 · 닉네임 · 기록
   */
  let weeklySeq = 0;
  async function showRaceWeekly() {
    const seq = ++weeklySeq;
    const current = () => seq === weeklySeq && shown === 'race' && raceMode === WEEKLY_MODE;
    $('.note').textContent = `${RACE_WEEKLY_NOTE} · 상위 ${RACE_TOP}명 · 해 상위 10% · 달 30% · 별 60% · 그 외 구름`;
    $('.me-line').textContent = '불러오는 중…';
    $('table').innerHTML = '';
    const medals = ['🥇', '🥈', '🥉'];
    const paintWeek = (today, last) => {
      const lastHtml =
        last && last.top.length
          ? `<span class="last">지난주 ${last.top.map((t) => `<i>${medals[t.place - 1]} <b data-nobrand>${esc(t.nickname)}</b> ${raceTime(t.ms)}</i>`).join(' · ')}</span>`
          : '';
      $('.wk').innerHTML = `<span class="left">📅 ${esc(raceWeekLeftText(today))}</span>${lastHtml}`;
    };
    paintWeek(dailyToday ?? localDailyDay(), null);
    const lastP = getRaceWeeklyLastTop();
    try {
      const { rows, mine, total } = await getRaceWeeklyRanking(meId);
      if (!current()) return;
      const tier = (place) => tierOfPlace(place, total);
      $('.me-line').innerHTML = mine
        ? `이번 주 내 순위 <b>${mine.place}위</b> / ${total}명 · ${tierSvg(tier(mine.place), 20)} · ${raceTime(mine.ms)}`
        : '아직 이번 주 기록이 없어요';
      $('table').innerHTML =
        rows
          .map(
            (r) =>
              `<tr class="${r.key === meId ? 'me' : ''}" data-uid="${esc(r.key ?? '')}"><td class="pl">${r.place}</td><td class="tr">${tierSvg(tier(r.place), 26)}</td>` +
              `<td class="ch"><img src="${faceUrl(r.character)}" alt="" /></td><td class="nm" data-nobrand>${esc(r.nickname)}</td><td class="am">${raceTime(r.ms)}</td></tr>`,
          )
          .join('') || '<tr><td>이번 주에는 아직 아무도 완주하지 않았어요</td></tr>';
    } catch {
      if (current()) $('.me-line').textContent = '랭킹을 불러오지 못했어요';
    }
    const last = await lastP;
    if (!current()) return;
    // 서버가 알려 준 한국 날짜로 남은 날을 다시 센다 (기기 시계가 틀려도)
    paintWeek(last?.today ?? dailyToday ?? localDailyDay(), last);
  }
  /** 시아배구: 승수 순 상위 100명 + 내 순위. 줄마다 순위 · 등급 · 최근 캐릭터 얼굴 · 닉네임 · 승 패 · 승률 */
  async function showVolley() {
    $('.note').textContent = `${VOLLEY_INFO.note} · 상위 ${VOLLEY_TOP}명 · 해 상위 10% · 달 30% · 별 60% · 그 외 구름 (1승도 없으면 구름)`;
    $('.me-line').textContent = '불러오는 중…';
    $('table').innerHTML = '';
    try {
      const { rows, mine, total } = await getVolleyRanking(meId);
      if (shown !== 'volley') return;
      const tier = (r) => tierOfPlace(r.place, total, r.wins > 0);
      $('.me-line').innerHTML = mine
        ? `내 순위 <b>${mine.place}위</b> / ${total}명 · ${tierSvg(tier(mine), 20)} · ${mine.wins}승 ${mine.losses}패 (승률 ${volleyRate(mine.wins, mine.losses)})`
        : '아직 전적이 없어요';
      $('table').innerHTML =
        rows
          .map(
            (r) =>
              `<tr class="${r.key === meId ? 'me' : ''}" data-uid="${esc(r.key ?? '')}"><td class="pl">${r.place}</td><td class="tr">${tierSvg(tier(r), 26)}</td>` +
              `<td class="ch"><img src="${faceUrl(r.character)}" alt="" /></td><td class="nm" data-nobrand>${esc(r.nickname)}</td>` +
              `<td class="am">${r.wins}승 ${r.losses}패<small>승률 ${volleyRate(r.wins, r.losses)}</small></td></tr>`,
          )
          .join('') || '<tr><td>아직 랭킹이 없어요</td></tr>';
    } catch {
      if (shown === 'volley') $('.me-line').textContent = '랭킹을 불러오지 못했어요';
    }
  }
  /**
   * 시아서바이벌: 모드(4분 모드 / 무한 모드)와 맵을 골라 본다. 생존 시간 순 상위 100명 + 내 순위.
   * 줄마다 순위 · 등급 · 캐릭터 얼굴 · 닉네임 · 생존 시간(클리어) · 처치 수 · 달성 날짜
   */
  let survivalMap = SURVIVAL_MAPS[0].id;
  let survivalMode = SURVIVAL_MODES[0].id;
  async function showSurvival(mapId, mode = survivalMode) {
    if (!SURVIVAL_MAPS.some((m) => m.id === mapId)) mapId = SURVIVAL_MAPS[0].id;
    // 오늘의 도전은 그날 맵 하나뿐이라 맵 고르기 줄을 숨긴다
    $('.subs').classList.toggle('on', mode !== DAILY_MODE);
    $('.dday').classList.toggle('on', mode === DAILY_MODE);
    if (mode === DAILY_MODE) {
      survivalMap = mapId;
      survivalMode = mode;
      dim.querySelectorAll('.modes button').forEach((b) => b.classList.toggle('sel', b.dataset.sm === mode));
      return showDaily('survival');
    }
    if (!SURVIVAL_MODES.some((m) => m.id === mode)) mode = SURVIVAL_MODES[0].id;
    survivalMap = mapId;
    survivalMode = mode;
    dim.querySelectorAll('.subs button').forEach((b) => b.classList.toggle('sel', b.dataset.m === mapId));
    dim.querySelectorAll('.modes button').forEach((b) => b.classList.toggle('sel', b.dataset.sm === mode));
    $('.note').textContent = `${mode === 'endless' ? SURVIVAL_ENDLESS_NOTE : mode === 'hell' ? SURVIVAL_HELL_NOTE : SURVIVAL_INFO.note} · 상위 ${SURVIVAL_TOP}명 · 해 상위 10% · 달 30% · 별 60% · 그 외 구름`;
    $('.me-line').textContent = '불러오는 중…';
    $('table').innerHTML = '';
    // 헬 모드 랭킹의 클리어 표시는 헬 색(분홍)으로
    const timeText = (r) => `${r.cleared ? (mode === 'hell' ? '<i class="hell">🔥 클리어</i>' : '<i>클리어</i>') : ''}${survivalTime(r.time)}`;
    try {
      const { rows, mine, total } = await getSurvivalRanking(mapId, meId, mode);
      if (shown !== 'survival' || survivalMap !== mapId || survivalMode !== mode) return;
      const tier = (r) => tierOfPlace(r.place, total);
      $('.me-line').innerHTML = mine
        ? `내 순위 <b>${mine.place}위</b> / ${total}명 · ${tierSvg(tier(mine), 20)} · ${survivalTime(mine.time)}${mine.cleared ? ' 클리어' : ''} · 처치 ${mine.kills.toLocaleString()}`
        : mode === 'endless'
          ? '아직 이 맵의 무한 모드 기록이 없어요'
          : mode === 'hell'
            ? '아직 이 맵의 헬 모드 기록이 없어요'
            : '아직 이 맵의 기록이 없어요';
      $('table').innerHTML =
        rows
          .map(
            (r) =>
              `<tr class="${r.key === meId ? 'me' : ''}" data-uid="${esc(r.key ?? '')}"><td class="pl">${r.place}</td><td class="tr">${tierSvg(tier(r), 26)}</td>` +
              `<td class="ch"><img src="${faceUrl(r.character)}" alt="" /></td><td class="nm" data-nobrand>${esc(r.nickname)}</td>` +
              `<td class="am">${timeText(r)}<small>처치 ${r.kills.toLocaleString()} · ${esc(dateText(r.at))}</small></td></tr>`,
          )
          .join('') || '<tr><td>아직 랭킹이 없어요</td></tr>';
    } catch {
      if (shown === 'survival' && survivalMap === mapId && survivalMode === mode) $('.me-line').textContent = '랭킹을 불러오지 못했어요';
    }
  }
  /**
   * 시아디펜스: 스테이지 랭킹(별 · 클리어한 스테이지) / 끝없는 모드 랭킹(도달 웨이브 · 데려간 캐릭터 5종 · 달성 날짜). 상위 100명 + 내 순위
   */
  let defenseMode = DEFENSE_MODES[0].id;
  async function showDefense(mode = defenseMode) {
    $('.dday').classList.toggle('on', mode === DAILY_MODE);
    if (mode === DAILY_MODE) {
      defenseMode = mode;
      dim.querySelectorAll('.dmodes button').forEach((b, i) => {
        b.classList.toggle('sel', b.dataset.dm === DAILY_MODE);
        if (DEFENSE_MODES[i]) b.textContent = DEFENSE_MODES[i].name;
      });
      return showDaily('defense');
    }
    if (!DEFENSE_MODES.some((m) => m.id === mode)) mode = DEFENSE_MODES[0].id;
    defenseMode = mode;
    const endless = mode === 'endless';
    dim.querySelectorAll('.dmodes button').forEach((b) => {
      b.classList.toggle('sel', b.dataset.dm === mode);
      b.textContent = DEFENSE_MODES.find((m) => m.id === b.dataset.dm)?.name ?? b.textContent;
    });
    $('.note').textContent = `${endless ? DEFENSE_ENDLESS_NOTE : DEFENSE_INFO.note} · 상위 ${DEFENSE_TOP}명 · 해 상위 10% · 달 30% · 별 60% · 그 외 구름`;
    $('.me-line').textContent = '불러오는 중…';
    $('table').innerHTML = '';
    try {
      const { rows, mine, total } = await getDefenseRanking(mode, meId);
      if (shown !== 'defense' || defenseMode !== mode) return;
      const tier = (r) => tierOfPlace(r.place, total);
      const amount = (r) => (endless ? `웨이브 ${r.wave}<small>${esc(dateText(r.at))}</small>` : `⭐ ${r.stars}<small>클리어 ${esc(r.best)} (${r.cleared}곳)</small>`);
      $('.me-line').innerHTML = mine
        ? `내 순위 <b>${mine.place}위</b> / ${total}명 · ${tierSvg(tier(mine), 20)} · ${endless ? `웨이브 ${mine.wave}` : `⭐ ${mine.stars} · 클리어 ${esc(mine.best)}`}`
        : endless
          ? '아직 끝없는 모드 기록이 없어요'
          : '아직 클리어한 스테이지가 없어요';
      $('table').innerHTML =
        rows
          .map(
            (r) =>
              `<tr class="${r.key === meId ? 'me' : ''}" data-uid="${esc(r.key ?? '')}"><td class="pl">${r.place}</td><td class="tr">${tierSvg(tier(r), 26)}</td>` +
              `<td class="nm" data-nobrand>${esc(r.nickname)}</td>` +
              (endless ? `<td class="sq">${r.characters.slice(0, 5).map((c) => `<img src="${faceUrl(c)}" alt="" />`).join('')}</td>` : '') +
              `<td class="am">${amount(r)}</td></tr>`,
          )
          .join('') || '<tr><td>아직 랭킹이 없어요</td></tr>';
    } catch {
      if (shown === 'defense' && defenseMode === mode) $('.me-line').textContent = '랭킹을 불러오지 못했어요';
    }
  }
  /**
   * 시아돌격대: 스테이지 랭킹(별 · 클리어한 스테이지) / 끝없는 길 랭킹(달린 거리 · 대장 · 달성 날짜). 상위 100명 + 내 순위
   */
  let chargeMode = CHARGE_MODES[0].id;
  async function showCharge(mode = chargeMode) {
    $('.dday').classList.toggle('on', mode === DAILY_MODE);
    if (mode === DAILY_MODE) {
      chargeMode = mode;
      dim.querySelectorAll('.dmodes button').forEach((b, i) => {
        b.classList.toggle('sel', b.dataset.dm === DAILY_MODE);
        if (CHARGE_MODES[i]) b.textContent = CHARGE_MODES[i].name;
      });
      return showDaily('charge');
    }
    if (!CHARGE_MODES.some((m) => m.id === mode)) mode = CHARGE_MODES[0].id;
    chargeMode = mode;
    const endless = mode === 'endless';
    dim.querySelectorAll('.dmodes button').forEach((b) => {
      b.classList.toggle('sel', b.dataset.dm === mode);
      b.textContent = CHARGE_MODES.find((m) => m.id === b.dataset.dm)?.name ?? b.textContent;
    });
    $('.note').textContent = `${endless ? CHARGE_ENDLESS_NOTE : CHARGE_INFO.note} · 상위 ${DEFENSE_TOP}명 · 해 상위 10% · 달 30% · 별 60% · 그 외 구름`;
    $('.me-line').textContent = '불러오는 중…';
    $('table').innerHTML = '';
    try {
      const { rows, mine, total } = await getChargeRanking(mode, meId);
      if (shown !== 'charge' || chargeMode !== mode) return;
      const tier = (r) => tierOfPlace(r.place, total);
      const m = (n) => `${Number(n).toLocaleString()}m`;
      const amount = (r) => (endless ? `${m(r.meters)}<small>${esc(dateText(r.at))}</small>` : `⭐ ${r.stars}<small>클리어 ${esc(r.best)} (${r.cleared}곳)</small>`);
      $('.me-line').innerHTML = mine
        ? `내 순위 <b>${mine.place}위</b> / ${total}명 · ${tierSvg(tier(mine), 20)} · ${endless ? m(mine.meters) : `⭐ ${mine.stars} · 클리어 ${esc(mine.best)}`}`
        : endless
          ? '아직 끝없는 길 기록이 없어요'
          : '아직 클리어한 스테이지가 없어요';
      $('table').innerHTML =
        rows
          .map(
            (r) =>
              `<tr class="${r.key === meId ? 'me' : ''}" data-uid="${esc(r.key ?? '')}"><td class="pl">${r.place}</td><td class="tr">${tierSvg(tier(r), 26)}</td>` +
              `<td class="nm" data-nobrand>${esc(r.nickname)}</td>` +
              (endless && r.leader ? `<td class="sq"><img src="${faceUrl(r.leader)}" alt="" /></td>` : endless ? '<td class="sq"></td>' : '') +
              `<td class="am">${amount(r)}</td></tr>`,
          )
          .join('') || '<tr><td>아직 랭킹이 없어요</td></tr>';
    } catch {
      if (shown === 'charge' && chargeMode === mode) $('.me-line').textContent = '랭킹을 불러오지 못했어요';
    }
  }
  /**
   * 시아핑거: 스테이지 랭킹(별 · 클리어한 스테이지) / 끝없는 탑 랭킹(층 · 쓴 턴 · 데려간 대원 4명 얼굴 · 달성 날짜). 상위 100명 + 내 순위
   */
  let fingerMode = FINGER_MODES[0].id;
  async function showFinger(mode = fingerMode) {
    $('.dday').classList.toggle('on', mode === DAILY_MODE);
    if (mode === DAILY_MODE) {
      fingerMode = mode;
      dim.querySelectorAll('.dmodes button').forEach((b, i) => {
        b.classList.toggle('sel', b.dataset.dm === DAILY_MODE);
        if (FINGER_MODES[i]) b.textContent = FINGER_MODES[i].name;
      });
      return showDaily('finger');
    }
    // 고르기 줄 버튼의 data-dm 은 디펜스 모드 id (stage / endless) → 같은 자리의 핑거 모드로
    const at = DEFENSE_MODES.findIndex((d) => d.id === mode);
    if (at >= 0 && FINGER_MODES[at]) mode = FINGER_MODES[at].id;
    if (!FINGER_MODES.some((m) => m.id === mode)) mode = FINGER_MODES[0].id;
    fingerMode = mode;
    const tower = mode === 'tower';
    dim.querySelectorAll('.dmodes button').forEach((b) => {
      // 고르기 줄 버튼은 디펜스 모드 id(stage / endless)로 만들어져 있다 → 두 번째 버튼이 끝없는 탑
      const m = FINGER_MODES[DEFENSE_MODES.findIndex((d) => d.id === b.dataset.dm)];
      b.classList.toggle('sel', m?.id === mode);
      if (m) b.textContent = m.name;
    });
    $('.note').textContent = `${tower ? FINGER_TOWER_NOTE : FINGER_INFO.note} · 상위 ${DEFENSE_TOP}명 · 해 상위 10% · 달 30% · 별 60% · 그 외 구름`;
    $('.me-line').textContent = '불러오는 중…';
    $('table').innerHTML = '';
    try {
      const { rows, mine, total } = await getFingerRanking(mode, meId);
      if (shown !== 'finger' || fingerMode !== mode) return;
      const tier = (r) => tierOfPlace(r.place, total);
      const amount = (r) => (tower ? `${r.floor}층<small>${r.turns}턴 · ${esc(dateText(r.at))}</small>` : `⭐ ${r.stars}<small>클리어 ${esc(r.best)} (${r.cleared}곳)</small>`);
      $('.me-line').innerHTML = mine
        ? `내 순위 <b>${mine.place}위</b> / ${total}명 · ${tierSvg(tier(mine), 20)} · ${tower ? `${mine.floor}층 · ${mine.turns}턴` : `⭐ ${mine.stars} · 클리어 ${esc(mine.best)}`}`
        : tower
          ? '아직 끝없는 탑 기록이 없어요'
          : '아직 클리어한 스테이지가 없어요';
      $('table').innerHTML =
        rows
          .map(
            (r) =>
              `<tr class="${r.key === meId ? 'me' : ''}" data-uid="${esc(r.key ?? '')}"><td class="pl">${r.place}</td><td class="tr">${tierSvg(tier(r), 26)}</td>` +
              `<td class="nm" data-nobrand>${esc(r.nickname)}</td>` +
              (tower ? `<td class="sq">${r.party.slice(0, 4).map((c) => `<img src="${faceUrl(c)}" alt="" />`).join('')}</td>` : '') +
              `<td class="am">${amount(r)}</td></tr>`,
          )
          .join('') || '<tr><td>아직 랭킹이 없어요</td></tr>';
    } catch {
      if (shown === 'finger' && fingerMode === mode) $('.me-line').textContent = '랭킹을 불러오지 못했어요';
    }
  }
  /**
   * 시아열두길: 레벨 랭킹(대표 대원 얼굴 · 레벨 · 모드 · 지금 지형 · 어려움 최종보스 처치 👑) /
   * 끝없는 탑 랭킹(그때 대원 얼굴 · 층 · 걸린 시간 · 그때 레벨 · 달성 날짜). 상위 100명 + 내 순위
   */
  let twelveMode = TWELVE_MODES[0].id;
  async function showTwelve(mode = twelveMode) {
    // 고르기 줄 버튼의 data-dm 은 디펜스 모드 id (stage / endless) → 같은 자리의 열두길 모드로
    const at = DEFENSE_MODES.findIndex((d) => d.id === mode);
    if (at >= 0 && TWELVE_MODES[at]) mode = TWELVE_MODES[at].id;
    if (!TWELVE_MODES.some((m) => m.id === mode)) mode = TWELVE_MODES[0].id;
    twelveMode = mode;
    const tower = mode === 'tower';
    dim.querySelectorAll('.dmodes button').forEach((b) => {
      const m = TWELVE_MODES[DEFENSE_MODES.findIndex((d) => d.id === b.dataset.dm)];
      b.classList.toggle('sel', m?.id === mode);
      if (m) b.textContent = m.name;
    });
    $('.note').textContent = `${tower ? TWELVE_TOWER_NOTE : TWELVE_INFO.note} · 상위 ${DEFENSE_TOP}명 · 해 상위 10% · 달 30% · 별 60% · 그 외 구름`;
    $('.me-line').textContent = '불러오는 중…';
    $('table').innerHTML = '';
    try {
      const { rows, mine, total } = await getTwelveRanking(mode, meId);
      if (shown !== 'twelve' || twelveMode !== mode) return;
      const tier = (r) => tierOfPlace(r.place, total);
      const where = (r) => `${r.mode === 'hard' ? '어려움' : '보통'} · ${r.region}지형 ${TWELVE_REGIONS[r.region - 1] ?? ''}`;
      const amount = (r) =>
        tower
          ? `${r.floor}층<small>${twelveTime(r.time)} · Lv ${r.level} · ${esc(dateText(r.at))}</small>`
          : `Lv ${r.level}${r.hardDone ? ' 👑' : ''}<small>${esc(where(r))}</small>`;
      $('.me-line').innerHTML = mine
        ? `내 순위 <b>${mine.place}위</b> / ${total}명 · ${tierSvg(tier(mine), 20)} · ${tower ? `${mine.floor}층 · ${twelveTime(mine.time)}` : `Lv ${mine.level} · ${mine.mode === 'hard' ? '어려움' : '보통'} ${mine.region}지형`}`
        : tower
          ? '아직 끝없는 탑 기록이 없어요'
          : '아직 깬 맵이 없어요';
      $('table').innerHTML =
        rows
          .map(
            (r) =>
              `<tr class="${r.key === meId ? 'me' : ''}" data-uid="${esc(r.key ?? '')}"><td class="pl">${r.place}</td><td class="tr">${tierSvg(tier(r), 26)}</td>` +
              `<td class="nm" data-nobrand>${esc(r.nickname)}</td><td class="sq"><img src="${faceUrl(r.hero)}" alt="" /></td>` +
              `<td class="am">${amount(r)}</td></tr>`,
          )
          .join('') || '<tr><td>아직 랭킹이 없어요</td></tr>';
    } catch {
      if (shown === 'twelve' && twelveMode === mode) $('.me-line').textContent = '랭킹을 불러오지 못했어요';
    }
  }
  /** 시아의탑: 최고 층 · 그때 레벨 · 달성 날짜. 상위 100명 + 내 순위 */
  async function showTower() {
    $('.note').textContent = `${TOWER_INFO.note} · 상위 ${DEFENSE_TOP}명 · 해 상위 10% · 달 30% · 별 60% · 그 외 구름`;
    $('.me-line').textContent = '불러오는 중…';
    $('table').innerHTML = '';
    try {
      const { rows, mine, total } = await getTowerRanking(meId);
      if (shown !== 'tower') return;
      const tier = (r) => tierOfPlace(r.place, total);
      $('.me-line').innerHTML = mine
        ? `내 순위 <b>${mine.place}위</b> / ${total}명 · ${tierSvg(tier(mine), 20)} · ${mine.floor}층 · Lv ${mine.level}`
        : '아직 깬 층이 없어요';
      $('table').innerHTML =
        rows
          .map(
            (r) =>
              `<tr class="${r.key === meId ? 'me' : ''}" data-uid="${esc(r.key ?? '')}"><td class="pl">${r.place}</td><td class="tr">${tierSvg(tier(r), 26)}</td>` +
              `<td class="nm" data-nobrand>${esc(r.nickname)}</td><td class="am">${r.floor}층<small>Lv ${r.level} · ${esc(dateText(r.at))}</small></td></tr>`,
          )
          .join('') || '<tr><td>아직 랭킹이 없어요</td></tr>';
    } catch {
      if (shown === 'tower') $('.me-line').textContent = '랭킹을 불러오지 못했어요';
    }
  }
  /** 엘리멘탈 나이츠 키우기: 가장 멀리 깬 스테이지 · 달성 날짜. 상위 100명 + 내 순위 */
  async function showIdle() {
    $('.note').textContent = `${IDLE_INFO.note} · 상위 ${DEFENSE_TOP}명 · 해 상위 10% · 달 30% · 별 60% · 그 외 구름`;
    $('.me-line').textContent = '불러오는 중…';
    $('table').innerHTML = '';
    try {
      const { rows, mine, total } = await getIdleRanking(meId);
      if (shown !== 'idle') return;
      const tier = (r) => tierOfPlace(r.place, total);
      $('.me-line').innerHTML = mine
        ? `내 순위 <b>${mine.place}위</b> / ${total}명 · ${tierSvg(tier(mine), 20)} · ${mine.cleared}스테이지`
        : '아직 깬 스테이지가 없어요';
      $('table').innerHTML =
        rows
          .map(
            (r) =>
              `<tr class="${r.key === meId ? 'me' : ''}" data-uid="${esc(r.key ?? '')}"><td class="pl">${r.place}</td><td class="tr">${tierSvg(tier(r), 26)}</td>` +
              `<td class="nm" data-nobrand>${esc(r.nickname)}</td><td class="am">${r.cleared}스테이지<small>${esc(dateText(r.at))}</small></td></tr>`,
          )
          .join('') || '<tr><td>아직 랭킹이 없어요</td></tr>';
    } catch {
      if (shown === 'idle') $('.me-line').textContent = '랭킹을 불러오지 못했어요';
    }
  }
  /** 엘리멘탈 소환사: 탑 최고 층 · 그 층을 깬 팀 · 달성 날짜. 상위 100명 + 내 순위 */
  async function showHsummon() {
    $('.note').textContent = `${HSUMMON_INFO.note} · 상위 ${DEFENSE_TOP}명 · 해 상위 10% · 달 30% · 별 60% · 그 외 구름`;
    $('.me-line').textContent = '불러오는 중…';
    $('table').innerHTML = '';
    // 팀: 'k_fire:3' (캐릭터 : 단계) → '불 기사★3'
    const teamText = (t) => t.map((x) => { const [id, st] = String(x).split(':'); return HSUMMON_NAMES[id] ? `${HSUMMON_NAMES[id]}★${Number(st) || 1}` : ''; }).filter(Boolean).join(' · ');
    try {
      const { rows, mine, total } = await getHsummonRanking(meId);
      if (shown !== 'hsummon') return;
      const tier = (r) => tierOfPlace(r.place, total);
      $('.me-line').innerHTML = mine
        ? `내 순위 <b>${mine.place}위</b> / ${total}명 · ${tierSvg(tier(mine), 20)} · ${mine.floor}층`
        : '아직 오른 층이 없어요';
      $('table').innerHTML =
        rows
          .map(
            (r) =>
              `<tr class="${r.key === meId ? 'me' : ''}" data-uid="${esc(r.key ?? '')}"><td class="pl">${r.place}</td><td class="tr">${tierSvg(tier(r), 26)}</td>` +
              `<td class="nm"><span data-nobrand>${esc(r.nickname)}</span><small class="ov">${esc(teamText(r.team))}</small></td><td class="am">${r.floor}층<small>${esc(dateText(r.at))}</small></td></tr>`,
          )
          .join('') || '<tr><td>아직 랭킹이 없어요</td></tr>';
    } catch {
      if (shown === 'hsummon') $('.me-line').textContent = '랭킹을 불러오지 못했어요';
    }
  }
  /** 엘리멘탈 듀얼: 랭킹 점수 · 승리 수 · 달성 날짜. 상위 100명 + 내 순위 */
  async function showHduel() {
    $('.note').textContent = `${HDUEL_INFO.note} · 상위 ${DEFENSE_TOP}명 · 해 상위 10% · 달 30% · 별 60% · 그 외 구름`;
    $('.me-line').textContent = '불러오는 중…';
    $('table').innerHTML = '';
    try {
      const { rows, mine, total } = await getHduelRanking(meId);
      if (shown !== 'hduel') return;
      const tier = (r) => tierOfPlace(r.place, total);
      $('.me-line').innerHTML = mine
        ? `내 순위 <b>${mine.place}위</b> / ${total}명 · ${tierSvg(tier(mine), 20)} · ${mine.rating.toLocaleString('ko-KR')}점`
        : '아직 다른 사람의 덱과 겨룬 적이 없어요';
      $('table').innerHTML =
        rows
          .map(
            (r) =>
              `<tr class="${r.key === meId ? 'me' : ''}" data-uid="${esc(r.key ?? '')}"><td class="pl">${r.place}</td><td class="tr">${tierSvg(tier(r), 26)}</td>` +
              `<td class="nm" data-nobrand>${esc(r.nickname)}</td><td class="am">${r.rating.toLocaleString('ko-KR')}점<small>${r.wins}승 · ${esc(dateText(r.at))}</small></td></tr>`,
          )
          .join('') || '<tr><td>아직 랭킹이 없어요</td></tr>';
    } catch {
      if (shown === 'hduel') $('.me-line').textContent = '랭킹을 불러오지 못했어요';
    }
  }
  /** 해피에이스 3D: 점수 합 · 완료한 임무 수 · 달성 날짜. 상위 100명 + 내 순위 */
  /** 멈춘 종: 보스 기록 도전 랭킹 */
  async function showEbell() {
    const time = (n) => `${Math.floor(n / 60)}분 ${n % 60}초`;
    $('.note').textContent = `${EBELL_INFO.note} · 상위 ${DEFENSE_TOP}명 · 해 상위 10% · 달 30% · 별 60% · 그 외 구름`;
    $('.me-line').textContent = '불러오는 중…';
    $('table').innerHTML = '';
    try {
      const { rows, mine, total } = await getEbellRanking(meId);
      if (shown !== 'ebell') return;
      const tier = (r) => tierOfPlace(r.place, total);
      $('.me-line').innerHTML = mine
        ? `내 순위 <b>${mine.place}위</b> / ${total}명 · ${tierSvg(tier(mine), 20)} · 보스 ${mine.bosses} · ${time(mine.secs)}`
        : '아직 보스 기록이 없어요';
      $('table').innerHTML =
        rows
          .map(
            (r) =>
              `<tr class="${r.key === meId ? 'me' : ''}" data-uid="${esc(r.key ?? '')}"><td class="pl">${r.place}</td><td class="tr">${tierSvg(tier(r), 26)}</td>` +
              `<td class="nm" data-nobrand>${esc(r.nickname)}</td><td class="am">보스 ${r.bosses}<small>${time(r.secs)} · ${esc(dateText(r.at))}</small></td></tr>`,
          )
          .join('') || '<tr><td>아직 랭킹이 없어요</td></tr>';
    } catch {
      if (shown === 'ebell') $('.me-line').textContent = '랭킹을 불러오지 못했어요';
    }
  }
  async function showAce3d() {
    $('.note').textContent = `${ACE3D_INFO.note} · 상위 ${DEFENSE_TOP}명 · 해 상위 10% · 달 30% · 별 60% · 그 외 구름`;
    $('.me-line').textContent = '불러오는 중…';
    $('table').innerHTML = '';
    try {
      const { rows, mine, total } = await getAce3dRanking(meId);
      if (shown !== 'ace3d') return;
      const tier = (r) => tierOfPlace(r.place, total);
      $('.me-line').innerHTML = mine
        ? `내 순위 <b>${mine.place}위</b> / ${total}명 · ${tierSvg(tier(mine), 20)} · ${mine.score.toLocaleString('ko-KR')}점`
        : '아직 완료한 임무가 없어요';
      $('table').innerHTML =
        rows
          .map(
            (r) =>
              `<tr class="${r.key === meId ? 'me' : ''}" data-uid="${esc(r.key ?? '')}"><td class="pl">${r.place}</td><td class="tr">${tierSvg(tier(r), 26)}</td>` +
              `<td class="nm" data-nobrand>${esc(r.nickname)}</td><td class="am">${r.score.toLocaleString('ko-KR')}점<small>임무 ${r.missions}개 · ${esc(dateText(r.at))}</small></td></tr>`,
          )
          .join('') || '<tr><td>아직 랭킹이 없어요</td></tr>';
    } catch {
      if (shown === 'ace3d') $('.me-line').textContent = '랭킹을 불러오지 못했어요';
    }
  }
  /** 엘리멘탈 나이츠: 원소의 심연: 심연의 깊이 · 깬 시간 · 달성 날짜. 상위 100명 + 내 순위 */
  let edMode = 0;
  async function showEdungeon(mode = edMode) {
    edMode = mode;
    dim.querySelectorAll('.emodes button').forEach((b) => b.classList.toggle('sel', Number(/** @type {HTMLElement} */ (b).dataset.em) === mode));
    $('.note').textContent = `${mode ? '이번 시즌 · ' : ''}${EDUNGEON_INFO.note} · 상위 ${DEFENSE_TOP}명 · 해 상위 10% · 달 30% · 별 60% · 그 외 구름`;
    $('.me-line').textContent = '불러오는 중…';
    $('table').innerHTML = '';
    try {
      const { rows, mine, total } = await getEdungeonRanking(meId, !!mode);
      if (shown !== 'edungeon' || edMode !== mode) return;
      const tier = (r) => tierOfPlace(r.place, total);
      $('.me-line').innerHTML = mine
        ? `내 순위 <b>${mine.place}위</b> / ${total}명 · ${tierSvg(tier(mine), 20)} · 심연 ${mine.depth}층`
        : mode ? '이번 시즌 기록이 없어요' : '아직 심연을 깬 기록이 없어요';
      $('table').innerHTML =
        rows
          .map(
            (r) =>
              `<tr class="${r.key === meId ? 'me' : ''}" data-uid="${esc(r.key ?? '')}"><td class="pl">${r.place}</td><td class="tr">${tierSvg(tier(r), 26)}</td>` +
              `<td class="nm" data-nobrand>${esc(r.nickname)}</td><td class="am">${r.depth}층<small>${Math.floor(r.ms / 60000)}:${String(Math.floor(r.ms / 1000) % 60).padStart(2, '0')} · ${esc(dateText(r.at))}</small></td></tr>`,
          )
          .join('') || '<tr><td>아직 랭킹이 없어요</td></tr>';
    } catch {
      if (shown === 'edungeon' && edMode === mode) $('.me-line').textContent = '랭킹을 불러오지 못했어요';
    }
  }
  /** 시아팡팡: 모은 별 · 깬 스테이지 수 · 달성 날짜. 상위 100명 + 내 순위 */
  async function showPang() {
    $('.note').textContent = `${PANG_INFO.note} · 상위 ${DEFENSE_TOP}명 · 해 상위 10% · 달 30% · 별 60% · 그 외 구름`;
    $('.me-line').textContent = '불러오는 중…';
    $('table').innerHTML = '';
    try {
      const { rows, mine, total } = await getPangRanking(meId);
      if (shown !== 'pang') return;
      const tier = (r) => tierOfPlace(r.place, total);
      $('.me-line').innerHTML = mine
        ? `내 순위 <b>${mine.place}위</b> / ${total}명 · ${tierSvg(tier(mine), 20)} · ⭐ ${mine.stars} · ${mine.cleared}스테이지`
        : '아직 모은 별이 없어요';
      $('table').innerHTML =
        rows
          .map(
            (r) =>
              `<tr class="${r.key === meId ? 'me' : ''}" data-uid="${esc(r.key ?? '')}"><td class="pl">${r.place}</td><td class="tr">${tierSvg(tier(r), 26)}</td>` +
              `<td class="nm" data-nobrand>${esc(r.nickname)}</td><td class="am">⭐ ${r.stars}<small>${r.cleared}스테이지 · ${esc(dateText(r.at))}</small></td></tr>`,
          )
          .join('') || '<tr><td>아직 랭킹이 없어요</td></tr>';
    } catch {
      if (shown === 'pang') $('.me-line').textContent = '랭킹을 불러오지 못했어요';
    }
  }
  /** 공성 탭 안의 방식: 'stage' 공략 · 'endless' 무한 방어 (고르기 단추는 이 탭의 안내 줄 앞에 그린다) */
  let siegeMode = 'stage';
  /** 시아공성전: 공략(별 · 깬 판 수) · 무한 방어(버틴 시간) · 공성대전(점수 · 등급 · 승패 · 자주 쓴 영웅). 상위 100명 + 내 순위 */
  async function showSiege(kind0) {
    const tab = kind0 === 'pvp' ? 'siegepvp' : 'siege';
    const kind = kind0 === 'pvp' ? 'pvp' : siegeMode;
    const endless = kind === 'endless';
    const noteText = `${endless ? '무한 방어 · 버틴 시간 순 (같으면 먼저 달성한 사람이 위)' : (kind === 'pvp' ? SIEGEPVP_INFO : SIEGE_INFO).note} · 상위 ${DEFENSE_TOP}명 · 해 상위 10% · 달 30% · 별 60% · 그 외 구름`;
    if (kind === 'pvp') $('.note').textContent = noteText;
    else {
      const sb = (id, name) => `<button type="button" data-sm="${id}" style="font:inherit;font-size:14px;color:#2a1a10;cursor:pointer;border:2px solid #2a1a10;border-radius:12px;padding:4px 12px;margin:0 3px 4px;background:${siegeMode === id ? '#ffd34d' : '#fff'};box-shadow:0 ${siegeMode === id ? 3 : 0}px 0 #2a1a10">${name}</button>`;
      $('.note').innerHTML = `${sb('stage', '공략')}${sb('endless', '무한 방어')}<br>${esc(noteText)}`;
      $('.note').querySelectorAll('button[data-sm]').forEach((b) => b.addEventListener('click', () => {
        siegeMode = /** @type {HTMLElement} */ (b).dataset.sm === 'endless' ? 'endless' : 'stage';
        if (shown === 'siege') showSiege('stage');
      }));
    }
    const mmss = (t) => `${Math.floor(t / 1200)}:${String(Math.floor((t % 1200) / 20)).padStart(2, '0')}`;
    $('.me-line').textContent = '불러오는 중…';
    $('table').innerHTML = '';
    try {
      const { rows, mine, total } = await getSiegeRanking(kind, meId);
      if (shown !== tab || (kind !== 'pvp' && kind !== siegeMode)) return;
      const tier = (r) => tierOfPlace(r.place, total);
      const heroes = (r) => r.heroes.map((h) => SIEGE_HERO_EMOJI[h] ?? '').join('');
      const rec = (r) => `${r.wins}승 ${r.losses}패${r.draws ? ` ${r.draws}무` : ''}`;
      const main = (r) => (kind === 'pvp' ? `${r.rating}점 · ${esc(r.tier)}` : endless ? `⏱ ${mmss(r.ticks)}` : `⭐ ${r.stars}`);
      const sub = (r) => (kind === 'pvp' ? `${rec(r)}${r.heroes.length ? ` · ${heroes(r)}` : ''} · ` : endless ? '' : `${r.cleared}판 · `) + esc(dateText(r.at));
      $('.me-line').innerHTML = mine
        ? `내 순위 <b>${mine.place}위</b> / ${total}명 · ${tierSvg(tier(mine), 20)} · ${main(mine)}${kind === 'pvp' ? ` · ${rec(mine)}` : endless ? '' : ` · ${mine.cleared}판`}`
        : kind === 'pvp' ? '아직 빠른 대전 기록이 없어요' : endless ? '아직 무한 방어 기록이 없어요' : '아직 모은 별이 없어요';
      $('table').innerHTML =
        rows
          .map(
            (r) =>
              `<tr class="${r.key === meId ? 'me' : ''}" data-uid="${esc(r.key ?? '')}"><td class="pl">${r.place}</td><td class="tr">${tierSvg(tier(r), 26)}</td>` +
              `<td class="nm" data-nobrand>${esc(r.nickname)}</td><td class="am">${main(r)}<small>${sub(r)}</small></td></tr>`,
          )
          .join('') || '<tr><td>아직 랭킹이 없어요</td></tr>';
    } catch {
      if (shown === tab) $('.me-line').textContent = '랭킹을 불러오지 못했어요';
    }
  }
  /** 시아집사: 친밀도 합 · 돌본 날 · 고양이 수 · 달성 날짜. 상위 100명 + 내 순위 */
  async function showNyang() {
    $('.note').textContent = `${NYANG_INFO.note} · 상위 ${DEFENSE_TOP}명 · 해 상위 10% · 달 30% · 별 60% · 그 외 구름`;
    $('.me-line').textContent = '불러오는 중…';
    $('table').innerHTML = '';
    try {
      const { rows, mine, total } = await getNyangRanking(meId);
      if (shown !== 'nyang') return;
      const tier = (r) => tierOfPlace(r.place, total);
      $('.me-line').innerHTML = mine
        ? `내 순위 <b>${mine.place}위</b> / ${total}명 · ${tierSvg(tier(mine), 20)} · 💗 ${mine.love.toLocaleString()} · 돌본 날 ${mine.days}일`
        : '아직 고양이와 친해진 기록이 없어요';
      $('table').innerHTML =
        rows
          .map(
            (r) =>
              `<tr class="${r.key === meId ? 'me' : ''}" data-uid="${esc(r.key ?? '')}"><td class="pl">${r.place}</td><td class="tr">${tierSvg(tier(r), 26)}</td>` +
              // 오른쪽 글은 ' · ' 사이에서만 줄바꿈 (한 줄로 두면 칸이 넓어져 좁은 휴대폰에서 이름이 한 글자씩 세로로 쪼개진다)
              `<td class="nm" data-nobrand>${esc(r.nickname)}</td><td class="am wrap"><span class="nw">💗 ${r.love.toLocaleString()}</span>` +
              `<small><span class="nw">${r.cats}마리</span> · <span class="nw">돌본 날 ${r.days}일</span></small>${r.at ? `<small class="nw">${esc(dateText(r.at))}</small>` : ''}</td>` +
              `<td class="go">${r.key === meId ? '' : `<a href="${esc(nyangUrl(r.key))}">구경</a>`}</td></tr>`,
          )
          .join('') || '<tr><td>아직 랭킹이 없어요</td></tr>';
    } catch {
      if (shown === 'nyang') $('.me-line').textContent = '랭킹을 불러오지 못했어요';
    }
  }
  /** 오픈빌리지: 발전도 · 달성 날짜 / 이번 주 서리왕 · 잡기왕. 상위 100명 + 내 순위. 고르기 줄은 표의 머리(caption)에 그린다 — 다른 탭이 표를 다시 그리면 같이 사라진다 */
  let ovMode = OV_WEEK_MODES[0].id;
  async function showOpenVillage(mode = ovMode) {
    const m = OV_WEEK_MODES.find((v) => v.id === mode) ?? OV_WEEK_MODES[0];
    ovMode = m.id;
    const pick = `<caption style="caption-side:top;padding:0 0 6px"><div style="display:flex;flex-wrap:wrap;gap:6px">${OV_WEEK_MODES.map((v) =>
      `<button type="button" data-ov="${v.id}" style="flex:1 0 auto;white-space:nowrap;font:inherit;font-size:14px;color:#2a1a10;cursor:pointer;border:2px solid #2a1a10;border-radius:10px;padding:4px 8px;background:${v.id === m.id ? '#ffd34d' : '#fff'};box-shadow:0 ${v.id === m.id ? 3 : 2}px 0 #2a1a10">${v.name}</button>`).join('')}</div></caption>`;
    const draw = (rowsHtml) => {
      $('table').innerHTML = pick + rowsHtml;
      /** @type {NodeListOf<HTMLElement>} */ ($('table').querySelectorAll('[data-ov]')).forEach((b) => b.addEventListener('click', () => showOpenVillage(b.dataset.ov)));
    };
    const still = () => shown === 'openvillage' && ovMode === m.id;
    $('.note').textContent = m.view
      ? `${m.name} · 월요일 0시에 새로 시작 · 서리왕은 다음 주 수배판에 올라요 · 상위 ${DEFENSE_TOP}명`
      : `${OPENVILLAGE_INFO.note} · 상위 ${DEFENSE_TOP}명 · 해 상위 10% · 달 30% · 별 60% · 그 외 구름`;
    $('.me-line').textContent = '불러오는 중…';
    draw('');
    try {
      if (m.view) {
        const { rows, mine, total } = await getOpenVillageWeek(m.id, meId);
        if (!still()) return;
        $('.me-line').innerHTML = mine ? `내 순위 <b>${mine.place}위</b> / ${total}명 · ${mine.n.toLocaleString()}${m.unit}` : m.none;
        draw(rows.map((r) =>
          `<tr class="${r.key === meId ? 'me' : ''}" data-uid="${esc(r.key ?? '')}"><td class="pl">${r.place}</td>` +
          `<td class="nm" data-nobrand>${esc(r.nickname)}</td><td class="am">${r.n.toLocaleString()}${m.unit}</td><td class="go"></td></tr>`).join('') || `<tr><td>${m.none}</td></tr>`);
        return;
      }
      const { rows, mine, total } = await getOpenVillageRanking(meId);
      if (!still()) return;
      const tier = (r) => tierOfPlace(r.place, total);
      $('.me-line').innerHTML = mine ? `내 순위 <b>${mine.place}위</b> / ${total}명 · ${tierSvg(tier(mine), 20)} · ⭐ 발전도 ${mine.dev.toLocaleString()}` : '아직 발전도가 없어요';
      draw(
        rows
          .map(
            (r) =>
              `<tr class="${r.key === meId ? 'me' : ''}" data-uid="${esc(r.key ?? '')}"><td class="pl">${r.place}</td><td class="tr">${tierSvg(tier(r), 26)}</td>` +
              `<td class="nm" data-nobrand>${esc(r.nickname)}</td><td class="am">⭐ ${r.dev.toLocaleString()}${r.at ? `<small>${esc(dateText(r.at))}</small>` : ''}</td><td class="go"></td></tr>`,
          )
          .join('') || '<tr><td>아직 랭킹이 없어요</td></tr>');
    } catch {
      if (still()) $('.me-line').textContent = '랭킹을 불러오지 못했어요';
    }
  }
  /** 벽바둑 탭 안의 방식: 'wins' 승수 · 'rating' 실력 점수 (WALL_MODES) */
  let wallMode = WALL_MODES[0].id;
  /**
   * 시아벽바둑: 승수 순 / 빠른 대전 실력 점수 순 상위 100명 + 내 순위.
   * 줄마다 순위 · 등급 · 닉네임 · 승 패 · 승률 (실력 점수는 점수 · 등급 이름 · 점수 판의 승패)
   */
  async function showWall(mode = wallMode) {
    const m = WALL_MODES.find((v) => v.id === mode) ?? WALL_MODES[0];
    wallMode = m.id;
    const rated = m.id === 'rating';
    dim.querySelectorAll('.wallmodes button').forEach((b) => b.classList.toggle('sel', /** @type {HTMLElement} */ (b).dataset.wallm === m.id));
    $('.note').textContent = `${m.note} · 상위 ${VOLLEY_TOP}명 · 해 상위 10% · 달 30% · 별 60% · 그 외 구름${rated ? '' : ' (1승도 없으면 구름)'}`;
    $('.me-line').textContent = '불러오는 중…';
    $('table').innerHTML = '';
    try {
      const { rows, mine, total } = await getWallRanking(meId, m.id);
      if (shown !== 'wall' || wallMode !== m.id) return;
      const tier = (r) => tierOfPlace(r.place, total, rated || r.wins > 0);
      const rec = (r) => `${r.wins}승 ${r.losses}패`;
      const main = (r) => (rated ? `${r.rating}점 · ${esc(r.tier)}` : rec(r));
      const sub = (r) => (rated ? `${rec(r)} · ${esc(dateText(r.at))}` : `승률 ${volleyRate(r.wins, r.losses)}`);
      $('.me-line').innerHTML = mine
        ? `내 순위 <b>${mine.place}위</b> / ${total}명 · ${tierSvg(tier(mine), 20)} · ${rated ? `${main(mine)} · ${rec(mine)}` : `${rec(mine)} (승률 ${volleyRate(mine.wins, mine.losses)})`}`
        : rated ? '아직 빠른 대전 기록이 없어요' : '아직 전적이 없어요';
      $('table').innerHTML =
        rows
          .map(
            (r) =>
              `<tr class="${r.key === meId ? 'me' : ''}" data-uid="${esc(r.key ?? '')}"><td class="pl">${r.place}</td><td class="tr">${tierSvg(tier(r), 26)}</td>` +
              `<td class="nm" data-nobrand>${esc(r.nickname)}</td><td class="am">${main(r)}<small>${sub(r)}</small></td><td class="go"></td></tr>`,
          )
          .join('') || '<tr><td>아직 랭킹이 없어요</td></tr>';
    } catch {
      if (shown === 'wall' && wallMode === m.id) $('.me-line').textContent = '랭킹을 불러오지 못했어요';
    }
  }
  /**
   * 시아대전: 1:1 대전 승수 / 빠른 대전 실력 점수 / 어려움 최단 턴.
   * 줄마다 순위 · 등급 · 닉네임 · 승수나 턴 (실력 점수는 점수 · 등급 이름 · 점수 판의 승패) · 달성 날짜
   */
  let warMode = WAR_MODES[0].id;
  async function showWar(mode = warMode) {
    const m = WAR_MODES.find((v) => v.id === mode) ?? WAR_MODES[0];
    warMode = m.id;
    const rated = m.id === 'rating';
    dim.querySelectorAll('.warmodes button').forEach((b) => b.classList.toggle('sel', /** @type {HTMLElement} */ (b).dataset.xm === m.id));
    const rec = (r) => `${r.wins}승 ${r.losses}패`;
    const val = (r) => (rated ? `${r.rating}점 · ${esc(r.tier)}` : m.id === 'pvp' ? `${r.value.toLocaleString('ko-KR')}승` : `${r.value}턴`);
    const sub = (r) => (rated ? `${rec(r)} · ${esc(dateText(r.at))}` : esc(dateText(r.at)));
    $('.note').textContent = `${m.note} · ${WAR_INFO.note} · 상위 ${DEFENSE_TOP}명 · 해 상위 10% · 달 30% · 별 60% · 그 외 구름`;
    $('.me-line').textContent = '불러오는 중…';
    $('table').innerHTML = '';
    try {
      const { rows, mine, total } = await getWarRanking(m.id, meId);
      if (shown !== 'war' || warMode !== m.id) return;
      const tier = (r) => tierOfPlace(r.place, total);
      $('.me-line').innerHTML = mine
        ? `내 순위 <b>${mine.place}위</b> / ${total}명 · ${tierSvg(tier(mine), 20)} · ${val(mine)}${rated ? ` · ${rec(mine)}` : ''}`
        : rated ? '아직 빠른 대전 기록이 없어요' : '아직 이 랭킹 기록이 없어요';
      $('table').innerHTML =
        rows
          .map(
            (r) =>
              `<tr class="${r.key === meId ? 'me' : ''}" data-uid="${esc(r.key ?? '')}"><td class="pl">${r.place}</td><td class="tr">${tierSvg(tier(r), 26)}</td>` +
              `<td class="nm" data-nobrand>${esc(r.nickname)}</td><td class="am">${val(r)}<small>${sub(r)}</small></td></tr>`,
          )
          .join('') || '<tr><td>아직 랭킹이 없어요</td></tr>';
    } catch {
      if (shown === 'war' && warMode === m.id) $('.me-line').textContent = '랭킹을 불러오지 못했어요';
    }
  }
  /** 시아피구: 리그(우승 단계 · 경기 수) / 대전(점수 · 승 · 패). 줄마다 순위 · 등급 · 닉네임 · 기록 · 달성 날짜 */
  let dodgeMode = DODGE_MODES[0].id;
  async function showDodge(mode = dodgeMode) {
    const m = DODGE_MODES.find((v) => v.id === mode) ?? DODGE_MODES[0];
    dodgeMode = m.id;
    dim.querySelectorAll('.dodgemodes button').forEach((b) => b.classList.toggle('sel', /** @type {HTMLElement} */ (b).dataset.pm === m.id));
    const val = (r) => (m.id === 'league'
      ? `${DODGE_LEVELS[r.level] ?? ''} 우승 · ${r.games.toLocaleString('ko-KR')}경기`
      : m.id === 'streak'
      ? `${r.wins.toLocaleString('ko-KR')}연승`
      : `${r.rating.toLocaleString('ko-KR')}점 · ${r.wins.toLocaleString('ko-KR')}승 ${r.losses.toLocaleString('ko-KR')}패`);
    $('.note').textContent = `${m.note} · ${DODGE_INFO.note} · 상위 ${DEFENSE_TOP}명 · 해 상위 10% · 달 30% · 별 60% · 그 외 구름`;
    $('.me-line').textContent = '불러오는 중…';
    $('table').innerHTML = '';
    try {
      const { rows, mine, total } = await getDodgeRanking(m.id, meId);
      if (shown !== 'dodge' || dodgeMode !== m.id) return;
      const tier = (r) => tierOfPlace(r.place, total);
      $('.me-line').innerHTML = mine
        ? `내 순위 <b>${mine.place}위</b> / ${total}명 · ${tierSvg(tier(mine), 20)} · ${val(mine)}`
        : '아직 이 랭킹 기록이 없어요';
      $('table').innerHTML =
        rows
          .map(
            (r) =>
              `<tr class="${r.key === meId ? 'me' : ''}" data-uid="${esc(r.key ?? '')}"><td class="pl">${r.place}</td><td class="tr">${tierSvg(tier(r), 26)}</td>` +
              `<td class="nm" data-nobrand>${esc(r.nickname)}</td><td class="am">${val(r)}<small>${esc(dateText(r.at))}</small></td></tr>`,
          )
          .join('') || '<tr><td>아직 랭킹이 없어요</td></tr>';
    } catch {
      if (shown === 'dodge' && dodgeMode === m.id) $('.me-line').textContent = '랭킹을 불러오지 못했어요';
    }
  }
  /** 시아에이스: 모드마다 상위 100명 + 내 순위 (탄 기체 얼굴 · 점수나 시간 · 달성 날짜) */
  let aceMode = ACE_MODES[0].id;
  async function showAce(mode = aceMode) {
    if (mode === DAILY_MODE) {
      aceMode = DAILY_MODE;
      dim.querySelectorAll('.amodes button').forEach((b) => b.classList.toggle('sel', /** @type {HTMLElement} */ (b).dataset.am === DAILY_MODE));
      return showDaily('ace');
    }
    const m = ACE_MODES.find((v) => v.id === mode) ?? ACE_MODES[0];
    aceMode = m.id;
    $('.dday').classList.remove('on');
    dim.querySelectorAll('.amodes button').forEach((b) => b.classList.toggle('sel', b.dataset.am === m.id));
    const time = m.id === 'rush' || m.id === 'endless';
    const val = (r) => (time ? twelveTime(r.value) : r.value.toLocaleString('ko-KR') + '점');
    const sub = (r) => (m.id.startsWith('arcade') ? `${r.stage}스테이지 · ` : '') + esc(dateText(r.at));
    $('.note').textContent = `${m.note} · ${ACE_INFO.note} · 상위 ${DEFENSE_TOP}명 · 해 상위 10% · 달 30% · 별 60% · 그 외 구름`;
    $('.me-line').textContent = '불러오는 중…';
    $('table').innerHTML = '';
    try {
      const { rows, mine, total } = await getAceRanking(m.id, meId);
      if (shown !== 'ace' || aceMode !== m.id) return;
      const tier = (r) => tierOfPlace(r.place, total);
      $('.me-line').innerHTML = mine
        ? `내 순위 <b>${mine.place}위</b> / ${total}명 · ${tierSvg(tier(mine), 20)} · ${val(mine)}`
        : '아직 이 모드 기록이 없어요';
      $('table').innerHTML =
        rows
          .map(
            (r) =>
              `<tr class="${r.key === meId ? 'me' : ''}" data-uid="${esc(r.key ?? '')}"><td class="pl">${r.place}</td><td class="tr">${tierSvg(tier(r), 26)}</td>` +
              `<td class="ch"><img src="${faceUrl(r.ship)}" alt="" /></td><td class="nm" data-nobrand>${esc(r.nickname)}</td>` +
              `<td class="am">${val(r)}<small>${sub(r)}</small></td></tr>`,
          )
          .join('') || '<tr><td>아직 랭킹이 없어요</td></tr>';
    } catch {
      if (shown === 'ace' && aceMode === m.id) $('.me-line').textContent = '랭킹을 불러오지 못했어요';
    }
  }
  /** 시아산책: 모험 총점 / 끝없는 산책 거리, 전체 · 이번 주 (+ 오늘의 도전). 줄마다 순위 · 등급 · 닉네임 · 점수(m) · 달성 날짜 */
  /** @type {number | string} WALK_MODES 의 자리, 오늘의 도전이면 DAILY_MODE */
  let walkMode = 0;
  async function showWalk(i = walkMode) {
    if (i === DAILY_MODE) {
      walkMode = DAILY_MODE;
      dim.querySelectorAll('.wmodes button').forEach((b) => b.classList.toggle('sel', /** @type {HTMLElement} */ (b).dataset.wm === DAILY_MODE));
      return showDaily('walk');
    }
    const m = WALK_MODES[Number(i)] ?? WALK_MODES[0];
    $('.dday').classList.remove('on');
    walkMode = WALK_MODES.indexOf(m);
    dim.querySelectorAll('.wmodes button').forEach((b) => b.classList.toggle('sel', Number(/** @type {HTMLElement} */ (b).dataset.wm) === walkMode));
    const val = (r) => r.value.toLocaleString('ko-KR') + (m.id === 'endless' ? 'm' : '점');
    $('.note').textContent = `${m.note} · ${WALK_INFO.note} · 상위 ${DEFENSE_TOP}명 · 해 상위 10% · 달 30% · 별 60% · 그 외 구름`;
    $('.me-line').textContent = '불러오는 중…';
    $('table').innerHTML = '';
    const want = walkMode;
    try {
      const { rows, mine, total } = await getWalkRanking(m.id, m.week, meId);
      if (shown !== 'walk' || walkMode !== want) return;
      const tier = (r) => tierOfPlace(r.place, total);
      $('.me-line').innerHTML = mine
        ? `내 순위 <b>${mine.place}위</b> / ${total}명 · ${tierSvg(tier(mine), 20)} · ${val(mine)}`
        : '아직 이 랭킹 기록이 없어요';
      $('table').innerHTML =
        rows
          .map(
            (r) =>
              `<tr class="${r.key === meId ? 'me' : ''}" data-uid="${esc(r.key ?? '')}"><td class="pl">${r.place}</td><td class="tr">${tierSvg(tier(r), 26)}</td>` +
              `<td class="nm" data-nobrand>${esc(r.nickname)}</td><td class="am">${val(r)}<small>${esc(dateText(r.at))}</small></td></tr>`,
          )
          .join('') || '<tr><td>아직 랭킹이 없어요</td></tr>';
    } catch {
      if (shown === 'walk' && walkMode === want) $('.me-line').textContent = '랭킹을 불러오지 못했어요';
    }
  }
  /** 시아요괴행: 전체 점수(점수 · 깬 맵 수) / 맵별 최단 시간(시간 · 죽은 횟수 · 캐릭터 얼굴). 줄마다 달성 날짜 */
  let yokaiMode = YOKAI_MODES[0].id;
  let yokaiMap = 1;
  async function showYokai(mode = yokaiMode, map = yokaiMap) {
    const m = YOKAI_MODES.find((v) => v.id === mode) ?? YOKAI_MODES[0];
    yokaiMode = m.id;
    yokaiMap = Math.min(YOKAI_MAPS, Math.max(1, Math.floor(Number(map)) || 1));
    const time = m.id === 'time';
    const want = `${yokaiMode}:${yokaiMap}`;
    const current = () => shown === 'yokai' && `${yokaiMode}:${yokaiMap}` === want;
    /** @type {NodeListOf<HTMLElement>} */ (dim.querySelectorAll('.ymodes button')).forEach((b) => b.classList.toggle('sel', b.dataset.ym === yokaiMode));
    /** @type {NodeListOf<HTMLElement>} */ (dim.querySelectorAll('.ymaps button')).forEach((b) => b.classList.toggle('sel', Number(b.dataset.yp) === yokaiMap));
    $('.ymaps').classList.toggle('on', time);
    $('.note').textContent = `${time ? `맵 ${yokaiMap} · ` : ''}${m.note} · ${YOKAI_INFO.note} · 상위 ${DEFENSE_TOP}명 · 해 상위 10% · 달 30% · 별 60% · 그 외 구름`;
    $('.me-line').textContent = '불러오는 중…';
    $('table').innerHTML = '';
    const val = (r) => (time ? yokaiTime(r.ticks) : `${r.score.toLocaleString('ko-KR')}점`);
    const sub = (r) => (time ? `죽음 ${r.deaths} · ${dateText(r.at)}` : `${r.maps}맵 깸 · ${dateText(r.at)}`);
    try {
      const { rows, mine, total } = await getYokaiRanking(yokaiMode, yokaiMap, meId);
      if (!current()) return;
      const tier = (r) => tierOfPlace(r.place, total);
      $('.me-line').innerHTML = mine
        ? `내 순위 <b>${mine.place}위</b> / ${total}명 · ${tierSvg(tier(mine), 20)} · ${val(mine)}${time ? ` · 죽음 ${mine.deaths}` : ''}`
        : time ? `아직 맵 ${yokaiMap} 기록이 없어요` : '아직 이 랭킹 기록이 없어요';
      $('table').innerHTML =
        rows
          .map(
            (r) =>
              `<tr class="${r.key === meId ? 'me' : ''}" data-uid="${esc(r.key ?? '')}"><td class="pl">${r.place}</td><td class="tr">${tierSvg(tier(r), 26)}</td>` +
              (time ? `<td class="ch"><img src="${faceUrl(r.character)}" alt="" /></td>` : '') +
              `<td class="nm" data-nobrand>${esc(r.nickname)}</td><td class="am">${val(r)}<small>${esc(sub(r))}</small></td></tr>`,
          )
          .join('') || '<tr><td>아직 랭킹이 없어요</td></tr>';
    } catch {
      if (current()) $('.me-line').textContent = '랭킹을 불러오지 못했어요';
    }
  }
  /** 시아보글 · 시아던전: 혼자 / 둘이 상위 100줄 + 내 순위 (점수 · 도달 라운드(던전은 장 · 직업) · 달성 날짜). 둘이는 팀 두 사람 이름 */
  let bubbleMode = BUBBLE_MODES[0].id;
  async function showBubble(mode = bubbleMode) {
    const m = BUBBLE_MODES.find((v) => v.id === mode) ?? BUBBLE_MODES[0];
    bubbleMode = m.id;
    const duo = m.id === 'duo';
    const game = shown === 'dungeon' ? 'dungeon' : 'bubble';
    /** @type {NodeListOf<HTMLElement>} */ (dim.querySelectorAll('.bmodes button')).forEach((b) => b.classList.toggle('sel', b.dataset.bm === m.id));
    $('.note').textContent = `${m.note} · ${(game === 'dungeon' ? DUNGEON_INFO : BUBBLE_INFO).note} · 상위 ${DEFENSE_TOP}${duo ? '팀' : '명'} · 해 상위 10% · 달 30% · 별 60% · 그 외 구름`;
    $('.me-line').textContent = '불러오는 중…';
    $('table').innerHTML = '';
    try {
      const { rows, mine, total } = await getBubbleRanking(m.id, meId, game);
      if (shown !== game || bubbleMode !== m.id) return;
      const tier = (r) => tierOfPlace(r.place, total);
      const val = (r) => `${r.score.toLocaleString('ko-KR')}점`;
      $('.me-line').innerHTML = mine
        ? `${duo ? '우리 팀' : '내'} 순위 <b>${mine.place}위</b> / ${total}${duo ? '팀' : '명'} · ${tierSvg(tier(mine), 20)} · ${val(mine)}`
        : duo ? '아직 둘이 하기 기록이 없어요' : '아직 기록이 없어요';
      $('table').innerHTML =
        rows
          .map(
            (r) =>
              `<tr class="${meId && r.users.includes(meId) ? 'me' : ''}"><td class="pl">${r.place}</td><td class="tr">${tierSvg(tier(r), 26)}</td>` +
              `<td class="nm" data-nobrand>${esc(r.nickname)}</td>` +
              `<td class="am">${val(r)}<small>${game === 'dungeon' ? `${r.round}장${r.cls ? ` · ${esc(r.cls)}` : ''}` : `${r.round}라운드`} · ${esc(dateText(r.at))}</small></td></tr>`,
          )
          .join('') || '<tr><td>아직 랭킹이 없어요</td></tr>';
    } catch {
      if (shown === game && bubbleMode === m.id) $('.me-line').textContent = '랭킹을 불러오지 못했어요';
    }
  }
  /**
   * 시아블록: 전체(각자 최고 점수) / 이번 주(월요일 시작, 위 줄에 남은 날 · 지난주 🥇🥈🥉). 줄마다 순위 · 등급 · 닉네임 · 점수 · 달성 날짜
   * 시아상자도 같은 모양 (점수 대신 깬 판 수). 전체 / 이번 주 고르기는 두 탭이 같이 기억한다
   */
  let blockMode = 'all';
  let blockSeq = 0;
  async function showBlock(mode = blockMode) {
    const game = shown === 'box' || shown === 'traffic' || shown === 'hive' || shown === 'bls' ? shown : 'block';
    // 오늘의 도전은 시아블록만 (상자 · 트래픽 탭에서는 전체로)
    if (mode === DAILY_MODE && !DAILY_TABS[game]) mode = 'all';
    blockMode = mode === WEEKLY_MODE || mode === DAILY_MODE ? mode : 'all';
    const weekly = blockMode === WEEKLY_MODE;
    const seq = ++blockSeq;
    if (blockMode === DAILY_MODE) {
      /** @type {NodeListOf<HTMLElement>} */ (dim.querySelectorAll('.dmodes button')).forEach((b, i) => {
        b.classList.toggle('sel', b.dataset.dm === DAILY_MODE);
        if (i === 0) b.textContent = BLOCK_MODES[0].name;
      });
      $('.wk').classList.remove('on');
      return showDaily(game);
    }
    $('.dday').classList.remove('on');
    // 시아상자 · 시아트래픽 · 시아벌집: 깬 판 수 (같은 모양)
    const box = game !== 'block';
    const unit = (n) => (box ? `${n.toLocaleString()}판` : `${n.toLocaleString()}점`);
    const current = () => seq === blockSeq && shown === game && blockMode === mode;
    dim.querySelectorAll('.dmodes button').forEach((b, i) => {
      b.classList.toggle('sel', b.dataset.dm === WEEKLY_MODE ? weekly : i === 0 && !weekly);
      if (i === 0) b.textContent = BLOCK_MODES[0].name;
    });
    $('.wk').classList.toggle('on', weekly);
    $('.note').textContent = `${weekly ? (box ? BOX_WEEKLY_NOTE : BLOCK_WEEKLY_NOTE) : (game === 'traffic' ? TRAFFIC_INFO : game === 'hive' ? HIVE_INFO : game === 'bls' ? BLS_INFO : box ? BOX_INFO : BLOCK_INFO).note} · 상위 ${DEFENSE_TOP}명 · 해 상위 10% · 달 30% · 별 60% · 그 외 구름`;
    $('.me-line').textContent = '불러오는 중…';
    $('table').innerHTML = '';
    const medals = ['🥇', '🥈', '🥉'];
    const paintWeek = (today, last) => {
      const lastHtml =
        last && last.top.length
          ? `<span class="last">지난주 ${last.top.map((t) => `<i>${medals[t.place - 1]} <b data-nobrand>${esc(t.nickname)}</b> ${unit(t.best)}</i>`).join(' · ')}</span>`
          : '';
      $('.wk').innerHTML = `<span class="left">📅 ${esc(raceWeekLeftText(today))}</span>${lastHtml}`;
    };
    const lastP = weekly ? (game === 'traffic' ? getTrafficWeeklyLastTop() : game === 'hive' ? getHiveWeeklyLastTop() : game === 'bls' ? getBlsWeeklyLastTop() : box ? getBoxWeeklyLastTop() : getBlockWeeklyLastTop()) : null;
    if (weekly) paintWeek(dailyToday ?? localDailyDay(), null);
    try {
      const { rows, mine, total } = await (game === 'traffic' ? getTrafficRanking : game === 'hive' ? getHiveRanking : game === 'bls' ? getBlsRanking : box ? getBoxRanking : getBlockRanking)(meId, weekly);
      if (!current()) return;
      const tier = (r) => tierOfPlace(r.place, total);
      $('.me-line').innerHTML = mine
        ? `${weekly ? '이번 주 ' : ''}내 순위 <b>${mine.place}위</b> / ${total}명 · ${tierSvg(tier(mine), 20)} · ${unit(mine.best)}`
        : weekly ? '아직 이번 주 기록이 없어요' : '아직 기록이 없어요';
      $('table').innerHTML =
        rows
          .map(
            (r) =>
              `<tr class="${r.key === meId ? 'me' : ''}" data-uid="${esc(r.key ?? '')}"><td class="pl">${r.place}</td><td class="tr">${tierSvg(tier(r), 26)}</td>` +
              `<td class="nm" data-nobrand>${esc(r.nickname)}</td><td class="am">${unit(r.best)}<small>${esc(dateText(r.at))}</small></td></tr>`,
          )
          .join('') || `<tr><td>${weekly ? '이번 주에는 아직 기록이 없어요' : '아직 랭킹이 없어요'}</td></tr>`;
    } catch {
      if (current()) $('.me-line').textContent = '랭킹을 불러오지 못했어요';
    }
    if (lastP) {
      const last = await lastP;
      if (current()) paintWeek(last?.today ?? dailyToday ?? localDailyDay(), last);
    }
  }
  /**
   * 시아스와이프 · 시아과일: 시아블록과 같은 모양 (전체 / 이번 주 + 남은 날 · 지난주 🥇🥈🥉). 줄마다 순위 · 등급 · 닉네임 · 점수 · 가장 큰 타일 · 달성 날짜
   */
  let swipeMode = 'all';
  let swipeSeq = 0;
  async function showSwipe(mode = swipeMode) {
    swipeMode = mode === WEEKLY_MODE || mode === DAILY_MODE ? mode : 'all';
    const weekly = swipeMode === WEEKLY_MODE;
    const seq = ++swipeSeq;
    // 시아과일 탭도 이 함수가 그린다 (덧붙임만 다르다: 가장 큰 타일 ↔ 만든 가장 높은 과일)
    const game = shown === 'fruit' ? 'fruit' : 'swipe';
    if (swipeMode === DAILY_MODE) {
      /** @type {NodeListOf<HTMLElement>} */ (dim.querySelectorAll('.dmodes button')).forEach((b, i) => {
        b.classList.toggle('sel', b.dataset.dm === DAILY_MODE);
        if (i === 0) b.textContent = BLOCK_MODES[0].name;
      });
      $('.wk').classList.remove('on');
      return showDaily(game);
    }
    $('.dday').classList.remove('on');
    const current = () => seq === swipeSeq && shown === game && swipeMode === mode;
    const extra = (r) => (game === 'fruit' ? (FRUIT_NAMES[r.tile - 1] ? `${FRUIT_NAMES[r.tile - 1]}까지 · ` : '') : r.tile ? `최대 ${r.tile.toLocaleString()} · ` : '');
    /** @type {NodeListOf<HTMLElement>} */ (dim.querySelectorAll('.dmodes button')).forEach((b, i) => {
      b.classList.toggle('sel', b.dataset.dm === WEEKLY_MODE ? weekly : i === 0 && !weekly);
      if (i === 0) b.textContent = BLOCK_MODES[0].name;
    });
    $('.wk').classList.toggle('on', weekly);
    $('.note').textContent = `${weekly ? BLOCK_WEEKLY_NOTE : tabInfo(game).note} · 상위 ${DEFENSE_TOP}명 · 해 상위 10% · 달 30% · 별 60% · 그 외 구름`;
    $('.me-line').textContent = '불러오는 중…';
    $('table').innerHTML = '';
    const medals = ['🥇', '🥈', '🥉'];
    const paintWeek = (today, last) => {
      const lastHtml =
        last && last.top.length
          ? `<span class="last">지난주 ${last.top.map((t) => `<i>${medals[t.place - 1]} <b data-nobrand>${esc(t.nickname)}</b> ${t.best.toLocaleString()}점</i>`).join(' · ')}</span>`
          : '';
      $('.wk').innerHTML = `<span class="left">📅 ${esc(raceWeekLeftText(today))}</span>${lastHtml}`;
    };
    const lastP = weekly ? getSwipeWeeklyLastTop(game) : null;
    if (weekly) paintWeek(dailyToday ?? localDailyDay(), null);
    try {
      const { rows, mine, total } = await getSwipeRanking(meId, weekly, game);
      if (!current()) return;
      const tier = (r) => tierOfPlace(r.place, total);
      $('.me-line').innerHTML = mine
        ? `${weekly ? '이번 주 ' : ''}내 순위 <b>${mine.place}위</b> / ${total}명 · ${tierSvg(tier(mine), 20)} · ${mine.best.toLocaleString()}점`
        : weekly ? '아직 이번 주 기록이 없어요' : '아직 기록이 없어요';
      $('table').innerHTML =
        rows
          .map(
            (r) =>
              `<tr class="${r.key === meId ? 'me' : ''}" data-uid="${esc(r.key ?? '')}"><td class="pl">${r.place}</td><td class="tr">${tierSvg(tier(r), 26)}</td>` +
              `<td class="nm" data-nobrand>${esc(r.nickname)}</td><td class="am">${r.best.toLocaleString()}점<small>${extra(r)}${esc(dateText(r.at))}</small></td></tr>`,
          )
          .join('') || `<tr><td>${weekly ? '이번 주에는 아직 기록이 없어요' : '아직 랭킹이 없어요'}</td></tr>`;
    } catch {
      if (current()) $('.me-line').textContent = '랭킹을 불러오지 못했어요';
    }
    if (lastP) {
      const last = await lastP;
      if (current()) paintWeek(last?.today ?? dailyToday ?? localDailyDay(), last);
    }
  }
  /**
   * 시아카드배틀: 오늘의 도전(처음) / 끝없는 모드 최고 칸(그때 영웅 얼굴 · 칸 · 깬 막 · 달성 날짜). 상위 100명 + 내 순위
   */
  let cardMode = CARD_MODES[0].id;
  async function showCard(mode = cardMode) {
    // 고르기 줄 두 단추(data-dm = 디펜스의 stage · endless)를 숙련 · 끝없는 모드로 쓴다
    mode = mode === DAILY_MODE ? DAILY_MODE : mode === 'endless' ? 'endless' : 'mastery';
    cardMode = mode;
    $('.dday').classList.toggle('on', mode === DAILY_MODE);
    dim.querySelectorAll('.dmodes button').forEach((b, i) => {
      b.classList.toggle('sel', b.dataset.dm === DAILY_MODE ? mode === DAILY_MODE : CARD_MODES[i]?.id === mode);
      if (CARD_MODES[i]) b.textContent = CARD_MODES[i].name;
    });
    if (mode === DAILY_MODE) return showDaily('card');
    const endless = mode === 'endless';
    $('.note').textContent = `${endless ? CARD_ENDLESS_NOTE : CARD_INFO.note} · 상위 ${DEFENSE_TOP}명 · 해 상위 10% · 달 30% · 별 60% · 그 외 구름`;
    $('.me-line').textContent = '불러오는 중…';
    $('table').innerHTML = '';
    try {
      const tierOf = (place, total) => tierOfPlace(place, total);
      if (endless) {
        const { rows, mine, total } = await getCardEndlessRanking(meId);
        if (shown !== 'card' || cardMode !== 'endless') return;
        $('.me-line').innerHTML = mine
          ? `내 순위 <b>${mine.place}위</b> / ${total}명 · ${tierSvg(tierOf(mine.place, total), 20)} · ${mine.floors}칸 · ${mine.acts}막 돌파`
          : '아직 끝없는 모드 기록이 없어요';
        $('table').innerHTML =
          rows
            .map(
              (r) =>
                `<tr class="${r.key === meId ? 'me' : ''}" data-uid="${esc(r.key ?? '')}"><td class="pl">${r.place}</td><td class="tr">${tierSvg(tierOf(r.place, total), 26)}</td>` +
                `<td class="ch"><img src="${faceUrl(r.hero)}" alt="" /></td><td class="nm" data-nobrand>${esc(r.nickname)}</td>` +
                `<td class="am">${r.floors}칸<small>${r.acts}막 돌파 · ${esc(dateText(r.at))}</small></td></tr>`,
            )
            .join('') || '<tr><td>아직 랭킹이 없어요</td></tr>';
        return;
      }
      const { rows, mine, total } = await getCardMasteryRanking(meId);
      if (shown !== 'card' || cardMode !== 'mastery') return;
      $('.me-line').innerHTML = mine
        ? `내 순위 <b>${mine.place}위</b> / ${total}명 · ${tierSvg(tierOf(mine.place, total), 20)} · 숙련 ${mine.best}단계 · 영웅 ${mine.heroes} · 깬 횟수 ${mine.clears}`
        : '아직 이야기 모드를 깬 기록이 없어요';
      $('table').innerHTML =
        rows
          .map(
            (r) =>
              `<tr class="${r.key === meId ? 'me' : ''}" data-uid="${esc(r.key ?? '')}"><td class="pl">${r.place}</td><td class="tr">${tierSvg(tierOf(r.place, total), 26)}</td>` +
              `<td class="ch"><img src="${faceUrl(r.hero)}" alt="" /></td><td class="nm" data-nobrand>${esc(r.nickname)}</td>` +
              `<td class="am">숙련 ${r.best}단계<small>영웅 ${r.heroes} · 깬 횟수 ${r.clears} · ${esc(dateText(r.at))}</small></td></tr>`,
          )
          .join('') || '<tr><td>아직 랭킹이 없어요</td></tr>';
    } catch {
      if (shown === 'card' && cardMode === mode) $('.me-line').textContent = '랭킹을 불러오지 못했어요';
    }
  }
  /**
   * 오늘의 도전: 그날 순위 상위 50명 + 내 순위 (daily_ranking). 표 모양은 그 탭의 다른 랭킹과 같다.
   * 점수는 게임마다 detail 로 읽는다 — 레이스 { ms } · 서바이벌 { time, kills, cleared, level, map, character } ·
   * 돌격대 { meters, kills, bosses, leader } · 핑거 { turns, fallen, stage } · 디펜스 { cleared, lives, kills, time, stage }
   */
  let dailyDay = null; // 보고 있는 날짜 (null = 오늘)
  let dailyToday = null; // 서버가 알려 준 오늘
  let dailySeq = 0;
  const modeOfTab = (tab) => (tab === 'race' ? raceMode : tab === 'survival' ? survivalMode : tab === 'defense' ? defenseMode : tab === 'charge' ? chargeMode : tab === 'finger' ? fingerMode : tab === 'card' ? cardMode : tab === 'block' ? blockMode : tab === 'swipe' || tab === 'fruit' ? swipeMode : tab === 'ace' ? aceMode : tab === 'walk' ? walkMode : '');
  const DAILY_VIEW = {
    race: (d, score) => {
      const ms = Number(d.ms) > 0 ? Number(d.ms) : Math.abs(Number(score) || 0);
      return { main: raceTime(ms), line: raceTime(ms) };
    },
    survival: (d) => ({
      face: `<td class="ch"><img src="${faceUrl(d.character)}" alt="" /></td>`,
      main: `${d.cleared === true ? '<i>클리어</i>' : ''}${survivalTime(d.time)}`,
      sub: `처치 ${num(d.kills).toLocaleString()} · Lv ${num(d.level)}`,
      line: `${survivalTime(d.time)}${d.cleared === true ? ' 클리어' : ''} · 처치 ${num(d.kills).toLocaleString()}`,
    }),
    charge: (d, score) => {
      const m = `${(num(d.meters) || num(score)).toLocaleString()}m`;
      return {
        squad: `<td class="sq">${d.leader ? `<img src="${faceUrl(d.leader)}" alt="" />` : ''}</td>`,
        main: m,
        sub: `처치 ${num(d.kills).toLocaleString()} · 보스 ${num(d.bosses)}`,
        line: `${m} · 처치 ${num(d.kills).toLocaleString()}`,
      };
    },
    finger: (d, score) => {
      const turns = num(d.turns) || Math.abs(Number(score) || 0);
      const fallen = num(d.fallen);
      return { main: `${turns}턴`, sub: fallen > 0 ? `쓰러짐 ${fallen}` : '모두 무사', line: `${turns}턴${fallen > 0 ? ` · 쓰러짐 ${fallen}` : ''}` };
    },
    card: (d, score) => ({
      face: `<td class="ch"><img src="${faceUrl(d.hero)}" alt="" /></td>`,
      main: `${num(score).toLocaleString()}점`,
      sub: `${num(d.floors)}칸 · 정예 ${num(d.elites)} · 보스 ${num(d.bosses)}${d.ending === 'true' ? ' · 진짜 엔딩' : d.ending === 'normal' ? ' · 클리어' : ''}`,
      line: `${num(score).toLocaleString()}점 · ${num(d.floors)}칸`,
    }),
    block: (d, score) => ({
      main: `${num(score).toLocaleString()}점`,
      sub: `지운 줄 ${num(d.lines).toLocaleString()} · 최대 콤보 ${num(d.combo)}`,
      line: `${num(score).toLocaleString()}점`,
    }),
    swipe: (d, score) => ({
      main: `${num(score).toLocaleString()}점`,
      sub: num(d.tile) ? `최대 ${num(d.tile).toLocaleString()}` : '',
      line: `${num(score).toLocaleString()}점`,
    }),
    // 시아에이스 detail { sec, kills } (기체는 그날 모두 같다) · 시아산책 detail { m, sec }
    ace: (d, score) => ({
      main: `${num(score).toLocaleString()}점`,
      sub: [num(d.sec) ? twelveTime(num(d.sec)) : '', num(d.kills) ? `처치 ${num(d.kills).toLocaleString()}` : ''].filter(Boolean).join(' · '),
      line: `${num(score).toLocaleString()}점`,
    }),
    walk: (d, score) => ({
      main: `${num(score).toLocaleString()}m`,
      sub: num(d.sec) ? twelveTime(num(d.sec)) : '',
      line: `${num(score).toLocaleString()}m`,
    }),
    fruit: (d, score) => ({
      main: `${num(score).toLocaleString()}점`,
      sub: FRUIT_NAMES[num(d.fruit) - 1] ? `${FRUIT_NAMES[num(d.fruit) - 1]}까지` : '',
      line: `${num(score).toLocaleString()}점`,
    }),
    defense: (d) => {
      const cleared = d.cleared === true;
      return {
        main: cleared ? `<i>클리어</i>생명 ${num(d.lives)}` : `처치 ${num(d.kills).toLocaleString()}`,
        sub: cleared ? `처치 ${num(d.kills).toLocaleString()} · ${survivalTime(d.time)}` : `${survivalTime(d.time)} 버팀`,
        line: cleared ? `클리어 · 생명 ${num(d.lives)} · 처치 ${num(d.kills).toLocaleString()}` : `처치 ${num(d.kills).toLocaleString()} · ${survivalTime(d.time)} 버팀`,
      };
    },
  };
  /** 그날 모두가 같이 한 곳 (맵 · 스테이지). 순위에 있는 아무 기록에서 읽는다 */
  const dailyWhere = (tab, d) => {
    if (tab === 'survival') return SURVIVAL_MAPS.find((m) => m.id === d.map)?.name ?? '';
    if (tab === 'finger' || tab === 'defense') return typeof d.stage === 'string' && d.stage ? `스테이지 ${d.stage}` : '';
    return '';
  };
  /** 날짜 줄: "11월 23일 오늘의 도전 · N명" 과 ◀ ▶ (30일 전 ~ 오늘) */
  function paintDailyDay(day, total = null, where = '') {
    const today = dailyToday ?? localDailyDay();
    const isToday = day === today;
    $('.dday span').textContent = `${dayLabel(day)}${isToday ? ' 오늘의 도전' : '의 도전'}${where ? ` · ${where}` : ''}${total === null ? '' : ` · ${total}명`}`;
    $('.dday [data-dd="-1"]').disabled = day <= shiftDay(today, -DAILY_BACK_DAYS);
    $('.dday [data-dd="1"]').disabled = day >= today;
  }
  function moveDaily(step) {
    if (!DAILY_TABS[shown] || modeOfTab(shown) !== DAILY_MODE) return;
    const today = dailyToday ?? localDailyDay();
    const next = shiftDay(dailyDay ?? today, step);
    if (next > today || next < shiftDay(today, -DAILY_BACK_DAYS)) return;
    dailyDay = next === today ? null : next;
    void showDaily(shown);
  }
  async function showDaily(tab) {
    const info = DAILY_TABS[tab];
    const view = DAILY_VIEW[tab];
    const seq = ++dailySeq;
    const asked = dailyDay;
    const current = () => seq === dailySeq && shown === tab && modeOfTab(tab) === DAILY_MODE;
    $('.dday').classList.add('on');
    $('.note').textContent = `${info.note} · 상위 ${DAILY_TOP}명${tab === 'card' ? '' : ' · 그날 가장 좋은 기록 하나'}`;
    $('.me-line').textContent = '불러오는 중…';
    $('table').innerHTML = '';
    paintDailyDay(asked ?? dailyToday ?? localDailyDay());
    const res = await loadDailyRanking(info.game, asked);
    if (!current()) return;
    if (!res || !Array.isArray(res.top)) {
      $('.me-line').textContent = '랭킹을 불러오지 못했어요';
      return;
    }
    if (isDay(res.today)) dailyToday = res.today;
    const day = isDay(res.day) ? res.day : (asked ?? dailyToday ?? localDailyDay());
    const total = num(res.total);
    const obj = (v) => (v && typeof v === 'object' ? v : {});
    const where = dailyWhere(tab, obj(res.top[0]?.detail ?? res.mine?.detail));
    paintDailyDay(day, total, where);
    const tier = (place) => tierOfPlace(place, total);
    const mine = res.mine && typeof res.mine === 'object' ? res.mine : null;
    $('.me-line').innerHTML = mine
      ? `내 순위 <b>${num(mine.place)}위</b> / ${total}명 · ${tierSvg(tier(num(mine.place)), 20)} · ${esc(view(obj(mine.detail), mine.score).line)}`
      : day === (dailyToday ?? day)
        ? '아직 오늘 기록이 없어요'
        : '이날 기록이 없어요';
    $('table').innerHTML =
      res.top
        .map((r) => {
          const v = view(obj(r.detail), r.score);
          const place = num(r.place);
          return (
            `<tr class="${r.me === true ? 'me' : ''}"><td class="pl">${place}</td><td class="tr">${tierSvg(tier(place), 26)}</td>` +
            `${v.face ?? ''}<td class="nm" data-nobrand>${esc(r.nickname)}</td>${v.squad ?? ''}` +
            `<td class="am">${v.main}${v.sub ? `<small>${esc(v.sub)}</small>` : ''}</td></tr>`
          );
        })
        .join('') || `<tr><td>${day === (dailyToday ?? day) ? '아직 아무도 도전하지 않았어요' : '이날은 아무도 도전하지 않았어요'}</td></tr>`;
  }
  /** 전체 랭킹: 열린 게임마다 1등인 것의 합 (getOverallRanking). 1등이 하나도 없는 사람은 나오지 않는다 */
  let overallSeq = 0;
  let overallOpen = null; // 전체 랭킹을 센 오픈 여부 (서버 값이 오면 다시 센다)
  async function showOverall() {
    const seq = ++overallSeq;
    overallOpen = lastOpen;
    $('.note').textContent = OVERALL_INFO.note;
    $('.me-line').textContent = '불러오는 중…';
    $('table').innerHTML = '';
    const open = lastOpen ?? Object.fromEntries(GAMES.map((g) => [g.id, g.open]));
    const tabs = TAB_ORDER.filter((g) => tabInfo(g) && tabOpen(g, open));
    try {
      const { rows } = await getOverallRanking(tabs);
      if (shown !== 'all' || seq !== overallSeq) return;
      const mine = meId ? rows.find((r) => r.key === meId) : null;
      $('.me-line').innerHTML = mine
        ? `내 순위 <b>${mine.place}위</b> / ${rows.length}명 · 🥇 ${mine.games}개 게임 1등`
        : '아직 1등인 게임이 없어요';
      $('table').innerHTML =
        rows
          .map(
            (r) =>
              `<tr class="${r.key === meId ? 'me' : ''}" data-uid="${esc(r.key ?? '')}"><td class="pl">${r.place}</td>` +
              `<td class="nm" data-nobrand>${esc(r.nickname)}<small class="ov">${esc(r.labels.join(' · '))}</small></td>` +
              `<td class="am">🥇 ${r.games}<small>${r.boards}개 랭킹 1등</small></td></tr>`,
          )
          .join('') || '<tr><td>아직 1등이 없어요</td></tr>';
    } catch {
      if (shown === 'all' && seq === overallSeq) $('.me-line').textContent = '랭킹을 불러오지 못했어요';
    }
  }
  /** 시아마을: 번영도 순 상위 100곳 + 내 순위. 줄마다 순위 · 등급 · 닉네임(마을 이름 · 마을 레벨) · 번영도 · [구경] */
  async function showVillage() {
    $('.note').textContent = `${VILLAGE_INFO.note} · 상위 ${VILLAGE_TOP}곳 · 해 상위 10% · 달 30% · 별 60% · 그 외 구름`;
    $('.me-line').textContent = '불러오는 중…';
    $('table').innerHTML = '';
    try {
      const { rows, mine, total } = await getVillageRanking(meId);
      if (shown !== 'village') return;
      const tier = (r) => tierOfPlace(r.place, total);
      $('.me-line').innerHTML = mine ? `내 순위 <b>${mine.place}위</b> / ${total}곳 · ${tierSvg(tier(mine), 20)} · 번영도 ${mine.prosperity.toLocaleString()}` : '아직 마을이 없어요';
      $('table').innerHTML =
        rows
          .map(
            (r) =>
              `<tr class="${r.key === meId ? 'me' : ''}" data-uid="${esc(r.key ?? '')}"><td class="pl">${r.place}</td><td class="tr">${tierSvg(tier(r), 26)}</td>` +
              `<td class="nm" data-nobrand>${esc(r.nickname)}</td><td class="am">번영도 ${r.prosperity.toLocaleString()}<small>${esc(r.name)} · 레벨 ${r.level}</small></td>` +
              `<td class="go">${r.key === meId ? '' : `<a href="${esc(villageUrl(r.key))}">구경</a>`}</td></tr>`,
          )
          .join('') || '<tr><td>아직 랭킹이 없어요</td></tr>';
    } catch {
      if (shown === 'village') $('.me-line').textContent = '랭킹을 불러오지 못했어요';
    }
  }
  // 열린 게임만 탭으로 남긴다 (inside 는 예외)
  const visible = (open) => order.filter((g) => tabInfo(g) && (g === 'all' || g === PLEAGUE_TAB || tabOpen(g, open) || g === inside));
  // 오픈 여부(loadGameOpen)와 내 판 수(my_play_counts)는 어느 쪽이 먼저 올지 모른다: 둘 중 늦게 온 쪽에서 맨 앞 탭을 다시 고른다
  let counted = false;
  let lastOpen = null;
  const start = (open) => {
    lastOpen = open;
    const tabs = visible(open);
    dim.querySelectorAll('.tabs button').forEach((b) => b.toggleAttribute('hidden', !tabs.includes(b.dataset.g)));
    for (const g of tabs) {
      if (dim.querySelector(`.tabs [data-g="${g}"]`)) continue;
      const b = document.createElement('button');
      b.type = 'button';
      b.dataset.g = g;
      b.textContent = tabInfo(g).label;
      const after = [...dim.querySelectorAll('.tabs button')].find((x) => order.indexOf(x.dataset.g) > order.indexOf(g));
      $('.tabs').insertBefore(b, after ?? null);
    }
    const pick = tabs.includes(first) ? first : tabs[0];
    if (!pick) {
      $('.me-line').textContent = '열린 게임이 없어요';
      return;
    }
    // 로비에서 연 창(first 없음)은 내 판 수를 받은 뒤 맨 앞 탭으로 (사람이 직접 고른 뒤에는 그대로)
    if (!tabs.includes(shown) || (!first && !picked && counted && pick !== shown)) void show(pick);
    else {
      scrollSel();
      if (shown === 'all' && overallOpen !== open) void showOverall();
    }
  };
  // 서버의 오픈 여부를 받기 전에는 목록의 기본값으로 먼저 보여 준다
  const fallback = Object.fromEntries(GAMES.map((g) => [g.id, g.open]));
  start(fallback);
  loadGameOpen()
    .then((open) => {
      if (dim.isConnected) start(open);
    })
    .catch(() => null);
  // 내가 많이 한 게임 순으로 탭을 다시 줄 세운다 (로그인 안 했거나 못 받으면 기본 순서 그대로)
  if (meId)
    Promise.resolve(supabase.rpc('my_play_counts'))
      .then(({ data, error }) => {
        if (error || !data || !dim.isConnected) return;
        order = [...HEAD_TABS, ...sortTabsByPlays(data)];
        const box = $('.tabs');
        for (const g of order) {
          const b = box.querySelector(`[data-g="${g}"]`);
          if (b) box.append(b);
        }
        counted = true;
        if (lastOpen) start(lastOpen);
      })
      .catch(() => null);
  return close;
}

/** shared/games.js 의 기본 오픈 여부 (서버 값을 받기 전) */
function defaultOpen(tab) {
  if (tab === 'all' || tab === PLEAGUE_TAB) return true;
  return !!GAMES.find((g) => g.id === gameOfTab(tab))?.open;
}
