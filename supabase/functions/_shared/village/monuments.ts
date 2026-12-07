import type { BuildingType } from './buildings.ts';

/**
 * 기념물 (PRD 9장): 다른 게임에서 성과를 내면 열리는 특별 장식물. 열리면 보관함으로 들어온다.
 * 조건은 서버가 각 게임의 기록 표를 읽어서 판정한다 (SQL 의 _village_game_stats · _village_monument_defs 와 같아야 한다 — tests/sql.test.ts).
 * 그림 · 이름 · 번영도 점수는 buildings.ts 의 mon_* 줄.
 */

/** 서버가 읽어 주는 게임 기록의 이름 */
export const STAT_IDS = [
  'tank_wins', 'volley_wins', 'race_plays', 'surv_field', 'surv_bamboo', 'surv_palace', 'surv_underworld',
  'def_3', 'def_6', 'def_9', 'def_12', 'matgo_wins', 'casino_wins',
  // 081: 시아돌격대(모은 별 · 끝없는 길 최고 거리 m) · 시아핑거(모은 별 · 끝없는 탑 최고 층)
  'charge_stars', 'charge_meters', 'finger_stars', 'finger_floor',
  // 099: 시아열두길(보통 모드 열쇠 수 · 보통/어려움 최종보스 클리어 · 끝없는 탑 최고 층) · 오늘의 도전(기록한 날 수 · 그제까지의 1위, 101) · 레이스 주간 랭킹(끝난 주 3위 안, 화요일부터 셈, 101)
  'twelve_keys', 'twelve_final', 'twelve_hard', 'twelve_floor', 'daily_days', 'daily_first', 'race_week_top',
  // 2026-12-07 (village_monuments_more): 나중에 나온 게임 15개 — 탑 최고 층 · 카드배틀 깬 수 / 최고 숙련 · 에이스 깬 스테이지 · 팡팡 깬 스테이지 · 블록 최고 점수 ·
  // 스와이프 최고 타일 · 과일 최고 과일 단계 / 최고 점수 · 상자 · 트래픽 깬 판 · 벽바둑 승수 · 집사 돌본 날 · 산책 깬 스테이지 · 보글 혼자 최고 라운드 · 대전 승수 · 던전 깬 장
  'tower_floor', 'card_clears', 'card_mastery', 'ace_cleared', 'pang_cleared', 'block_best', 'swipe_tile', 'fruit_top', 'fruit_best',
  'box_cleared', 'traffic_cleared', 'wall_wins', 'nyang_days', 'walk_cleared', 'bubble_round', 'war_wins', 'dungeon_chapter',
] as const;
export type StatId = (typeof STAT_IDS)[number];
export type GameStats = Record<StatId, number>;
export const noStats = (): GameStats => Object.fromEntries(STAT_IDS.map((k) => [k, 0])) as GameStats;

export interface MonumentDef {
  id: BuildingType;
  /** 어느 게임 (화면에서 묶어 보여 준다) */
  game: string;
  /** 조건 (화면 글) */
  cond: string;
  stat: StatId;
  need: number;
}

/** world: SIA WORLD 게임 목록(shared/games.js)의 id — 그 게임이 열려 있는지(game_open) 볼 때 쓴다 */
export const GAMES: { id: string; name: string; icon: string; world: string }[] = [
  { id: 'tank', name: '시아탱크', icon: '💣', world: 'tank' },
  { id: 'volley', name: '시아배구', icon: '🏐', world: 'volleyball' },
  { id: 'race', name: '시아레이스', icon: '🏁', world: 'race' },
  { id: 'survival', name: '시아서바이벌', icon: '⚔️', world: 'survival' },
  { id: 'defense', name: '시아디펜스', icon: '🏯', world: 'defense' },
  { id: 'matgo', name: '시아맞고', icon: '🎴', world: 'matgo' },
  { id: 'casino', name: '시아카지노', icon: '🎰', world: 'casino' },
  { id: 'charge', name: '시아돌격대', icon: '🚩', world: 'charge' },
  { id: 'finger', name: '시아핑거', icon: '👆', world: 'finger' },
  { id: 'twelve', name: '시아열두길', icon: '🗝️', world: 'twelve' },
  // 오늘의 도전: 게임 하나가 아니라 레이스 · 서바이벌 · 돌격대 · 핑거 · 디펜스의 하루 도전 묶음 (world 'daily' 는 게임 목록에 없어 늘 보인다)
  { id: 'daily', name: '오늘의 도전', icon: '📅', world: 'daily' },
  // 2026-12-07
  { id: 'tower', name: '시아의탑', icon: '🗼', world: 'tower' },
  { id: 'card', name: '시아카드배틀', icon: '🃏', world: 'card' },
  { id: 'ace', name: '시아에이스', icon: '✈️', world: 'ace' },
  { id: 'pang', name: '시아팡팡', icon: '💖', world: 'pang' },
  { id: 'block', name: '시아블록', icon: '🧩', world: 'block' },
  { id: 'swipe', name: '시아스와이프', icon: '🔢', world: 'swipe' },
  { id: 'fruit', name: '시아과일', icon: '🍉', world: 'fruit' },
  { id: 'box', name: '시아상자', icon: '📦', world: 'box' },
  { id: 'traffic', name: '시아트래픽', icon: '🚦', world: 'traffic' },
  { id: 'wall', name: '시아벽바둑', icon: '🧱', world: 'wall' },
  { id: 'nyang', name: '시아집사', icon: '🐱', world: 'nyang' },
  { id: 'walk', name: '시아산책', icon: '🚶', world: 'walk' },
  { id: 'bubble', name: '시아보글', icon: '🫧', world: 'bubble' },
  { id: 'war', name: '시아대전', icon: '🎖️', world: 'war' },
  { id: 'dungeon', name: '시아던전', icon: '🗡️', world: 'dungeon' },
];

export const MONUMENTS: MonumentDef[] = [
  { id: 'mon_tank1', game: 'tank', cond: '첫 승리', stat: 'tank_wins', need: 1 },
  { id: 'mon_tank10', game: 'tank', cond: '10승', stat: 'tank_wins', need: 10 },
  { id: 'mon_volley1', game: 'volley', cond: '첫 승리', stat: 'volley_wins', need: 1 },
  { id: 'mon_volley10', game: 'volley', cond: '10승', stat: 'volley_wins', need: 10 },
  { id: 'mon_race1', game: 'race', cond: '완주하기', stat: 'race_plays', need: 1 },
  { id: 'mon_race2', game: 'race', cond: '다시 달려 기록에 도전하기 (완주 2번)', stat: 'race_plays', need: 2 },
  { id: 'mon_surv_field', game: 'survival', cond: '들판 클리어', stat: 'surv_field', need: 1 },
  { id: 'mon_surv_bamboo', game: 'survival', cond: '대나무 숲 클리어', stat: 'surv_bamboo', need: 1 },
  { id: 'mon_surv_palace', game: 'survival', cond: '달빛 궁궐 클리어', stat: 'surv_palace', need: 1 },
  { id: 'mon_surv_underworld', game: 'survival', cond: '황천길 클리어', stat: 'surv_underworld', need: 1 },
  { id: 'mon_def3', game: 'defense', cond: '3지역 클리어', stat: 'def_3', need: 1 },
  { id: 'mon_def6', game: 'defense', cond: '6지역 클리어', stat: 'def_6', need: 1 },
  { id: 'mon_def9', game: 'defense', cond: '9지역 클리어', stat: 'def_9', need: 1 },
  { id: 'mon_def12', game: 'defense', cond: '12지역 클리어', stat: 'def_12', need: 1 },
  { id: 'mon_matgo', game: 'matgo', cond: '첫 승리 (한 판 따기)', stat: 'matgo_wins', need: 1 },
  { id: 'mon_casino', game: 'casino', cond: '첫 승리 (한 판 따기)', stat: 'casino_wins', need: 1 },
  { id: 'mon_charge30', game: 'charge', cond: '별 30개 모으기', stat: 'charge_stars', need: 30 },
  { id: 'mon_charge100', game: 'charge', cond: '별 100개 모으기', stat: 'charge_stars', need: 100 },
  { id: 'mon_charge_road', game: 'charge', cond: '끝없는 길 1,000m 달리기', stat: 'charge_meters', need: 1000 },
  { id: 'mon_finger30', game: 'finger', cond: '별 30개 모으기', stat: 'finger_stars', need: 30 },
  { id: 'mon_finger100', game: 'finger', cond: '별 100개 모으기', stat: 'finger_stars', need: 100 },
  { id: 'mon_finger_tower', game: 'finger', cond: '끝없는 탑 20층 오르기', stat: 'finger_floor', need: 20 },
  // 099
  { id: 'mon_twelve_keys', game: 'twelve', cond: '보통 모드 열쇠 6개 모으기', stat: 'twelve_keys', need: 6 },
  { id: 'mon_twelve_final', game: 'twelve', cond: '보통 모드 최종보스 물리치기', stat: 'twelve_final', need: 1 },
  { id: 'mon_twelve_hard', game: 'twelve', cond: '어려움 모드 최종보스 물리치기 (진짜 엔딩)', stat: 'twelve_hard', need: 1 },
  { id: 'mon_twelve_tower', game: 'twelve', cond: '끝없는 탑 30층 오르기', stat: 'twelve_floor', need: 30 },
  { id: 'mon_daily7', game: 'daily', cond: '서로 다른 7일 동안 기록 남기기 (어느 게임이든, 최근 60일)', stat: 'daily_days', need: 7 },
  { id: 'mon_daily_first', game: 'daily', cond: '그제까지의 오늘의 도전에서 1위 하기 (어느 게임이든 · 어제 기록은 하루 뒤에 셈)', stat: 'daily_first', need: 1 },
  { id: 'mon_race_week', game: 'race', cond: '주간 랭킹 3위 안에 들기 (끝난 주 · 화요일부터 셈)', stat: 'race_week_top', need: 1 },
  // 2026-12-07 (village_monuments_more)
  { id: 'mon_tower50', game: 'tower', cond: '50층 오르기', stat: 'tower_floor', need: 50 },
  { id: 'mon_tower100', game: 'tower', cond: '100층 오르기 (꼭대기)', stat: 'tower_floor', need: 100 },
  { id: 'mon_card1', game: 'card', cond: '처음으로 끝까지 깨기', stat: 'card_clears', need: 1 },
  { id: 'mon_card5', game: 'card', cond: '숙련 5단계 깨기', stat: 'card_mastery', need: 5 },
  { id: 'mon_ace6', game: 'ace', cond: '아케이드 6스테이지 깨기', stat: 'ace_cleared', need: 6 },
  { id: 'mon_ace12', game: 'ace', cond: '아케이드 12스테이지 모두 깨기', stat: 'ace_cleared', need: 12 },
  { id: 'mon_pang100', game: 'pang', cond: '100스테이지 깨기', stat: 'pang_cleared', need: 100 },
  { id: 'mon_pang200', game: 'pang', cond: '200스테이지 모두 깨기', stat: 'pang_cleared', need: 200 },
  { id: 'mon_block10k', game: 'block', cond: '10,000점', stat: 'block_best', need: 10000 },
  { id: 'mon_block30k', game: 'block', cond: '30,000점', stat: 'block_best', need: 30000 },
  { id: 'mon_swipe192', game: 'swipe', cond: '192 타일 만들기', stat: 'swipe_tile', need: 192 },
  { id: 'mon_swipe768', game: 'swipe', cond: '768 타일 만들기', stat: 'swipe_tile', need: 768 },
  { id: 'mon_fruit_melon', game: 'fruit', cond: '수박 만들기', stat: 'fruit_top', need: 11 },
  { id: 'mon_fruit5k', game: 'fruit', cond: '5,000점', stat: 'fruit_best', need: 5000 },
  { id: 'mon_box100', game: 'box', cond: '100판 깨기', stat: 'box_cleared', need: 100 },
  { id: 'mon_box200', game: 'box', cond: '200판 모두 깨기', stat: 'box_cleared', need: 200 },
  { id: 'mon_traffic100', game: 'traffic', cond: '100판 깨기', stat: 'traffic_cleared', need: 100 },
  { id: 'mon_traffic200', game: 'traffic', cond: '200판 모두 깨기', stat: 'traffic_cleared', need: 200 },
  { id: 'mon_wall1', game: 'wall', cond: '첫 승리 (AI 보통 이상 또는 1:1)', stat: 'wall_wins', need: 1 },
  { id: 'mon_wall10', game: 'wall', cond: '10승', stat: 'wall_wins', need: 10 },
  { id: 'mon_nyang7', game: 'nyang', cond: '7일 돌보기', stat: 'nyang_days', need: 7 },
  { id: 'mon_nyang30', game: 'nyang', cond: '30일 돌보기', stat: 'nyang_days', need: 30 },
  { id: 'mon_walk18', game: 'walk', cond: '18스테이지 깨기 (6지역)', stat: 'walk_cleared', need: 18 },
  { id: 'mon_walk36', game: 'walk', cond: '36스테이지 모두 깨기', stat: 'walk_cleared', need: 36 },
  { id: 'mon_bubble48', game: 'bubble', cond: '혼자하기 48라운드 도달', stat: 'bubble_round', need: 48 },
  { id: 'mon_bubble96', game: 'bubble', cond: '96라운드 (마지막) 도달', stat: 'bubble_round', need: 96 },
  { id: 'mon_war1', game: 'war', cond: '첫 승리 (AI 또는 1:1)', stat: 'war_wins', need: 1 },
  { id: 'mon_war10', game: 'war', cond: '10승', stat: 'war_wins', need: 10 },
  { id: 'mon_dungeon4', game: 'dungeon', cond: '4장 깨기', stat: 'dungeon_chapter', need: 4 },
  { id: 'mon_dungeon8', game: 'dungeon', cond: '8장 모두 깨기', stat: 'dungeon_chapter', need: 8 },
];
export const MONUMENT = Object.fromEntries(MONUMENTS.map((m) => [m.id, m])) as Partial<Record<BuildingType, MonumentDef>>;

/**
 * [기념물] 화면에 보여 줄 기념물: 아직 열지 않은(닫힌) 게임의 기념물은 감춘다 — 할 수 없는 게임의 조건이 보이지 않게.
 *   gameOpen: 게임별 오픈 여부 (shared/games.js loadGameOpen). 못 불러왔으면 null → 모두 보인다
 *   admin: 관리자는 닫힌 게임도 할 수 있으므로 모두 보인다
 *   owned: 이미 열린 기념물 — 게임이 닫혀 있어도 내가 받은 것은 그대로 보인다 (놓기 버튼이 사라지지 않게)
 * 합계(열린 수 / 전체)도 이 목록으로 센다
 */
export function visibleMonuments(gameOpen: Readonly<Record<string, boolean>> | null, admin: boolean, owned: readonly BuildingType[]): MonumentDef[] {
  if (!gameOpen || admin) return MONUMENTS;
  const shut = new Set(GAMES.filter((g) => gameOpen[g.world] === false).map((g) => g.id));
  return MONUMENTS.filter((m) => !shut.has(m.game) || owned.includes(m.id));
}
