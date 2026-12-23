/**
 * 오픈빌리지 수치 · 목록 (games/openvillage/PRD.md). 규칙(rules.ts)과 화면이 같이 쓴다 — 서버 Edge Function openvillage-action 도 이 파일 그대로.
 * 숫자는 모두 첫 값(임시)이다. 바꾸면 PRD.md 의 표도 같이 고친다.
 */

export const MIN = 60_000;
export const HOUR = 3_600_000;
export const DAY = 86_400_000;

export const CONST = {
  /** 처음 땅: 가운데(0, 0)에서 사방으로 15칸 = 30×30 */
  start_radius: 15,
  /** 땅이 몇 % 차면 바깥으로 한 줄씩 넓히나 */
  expand_pct: 70,
  /** 땅 반지름 최대 (넓히기 끝) */
  max_radius: 60,
  /** 처음 받는 돈 · 매일 첫 접속 돈 · 튜토리얼을 끝까지 하면 받는 돈 */
  start_money: 300,
  start_wood: 20,
  start_stone: 10,
  attend_money: 100,
  tutorial_money: 500,
  /** 동시 공사(짓기 · 강화 · 재건축) 수 */
  build_slots: 2,
  /** 가진 건물(장식 · 바닥 제외)이 이 수를 넘으면 하나마다 건설비 + cost_grow_pct % */
  cost_grow_from: 5,
  cost_grow_pct: 3,
  /** 수입이 쌓이는 최대 시간 (가게 · 생산: 12시간, 밭: 3시간) */
  income_cap_h: 12,
  field_cap_h: 3,
  /** 미접속: 2일 낡음 · 3일 폐가 (철거 가능, 수입 멈춤) */
  old_ms: 2 * DAY,
  ruin_ms: 3 * DAY,
  /** 가입 뒤 서리를 당하지도 하지도 않는 기간 */
  new_guard_ms: 3 * DAY,
  alba_per_day: 5,
  seori_per_day: 3,
  demolish_per_day: 3,
  /** 서리: 쌓인 양의 몇 % · 방어 시설 근처면 줄어든다 (가장 강한 하나만) */
  seori_pct: 50,
  /** 철거: 철거비 = 돈 건설비의 10% · 철거한 사람은 목재 · 돌 50% · 주인은 쓴 비용의 30% 를 돌려받는다 */
  demolish_fee_pct: 10,
  salvage_pct: 50,
  refund_pct: 30,
  /** 돈만 드는 건물을 철거하면 */
  salvage_min_wood: 5,
  salvage_min_stone: 5,
  /** 남이 방치 철거하면 그 건물로 얻은 발전도의 몇 % 를 잃나 (내가 철거하면 100%) */
  ruin_dev_loss_pct: 50,
  /** 가게 수입 보너스 */
  res_range: 3,
  res_pct: 2,
  rare_res_pct: 5,
  res_max_pct: 50,
  road_pct: 5,
  park_range: 2,
  park_pct: 10,
  /** 가게 3칸 안에 주거 건물이 하나도 없으면 수입 50% */
  no_home_pct: 50,
  /** 요일 할인 */
  discount_pct: 20,
  /** 장식물 · 바닥은 내 건물에서 2칸 안에만 */
  deco_range: 2,
  /** 알바 주인 보너스: 그 가게 1시간 수입의 10% */
  alba_owner_pct: 10,
  /** 큰 가게(마트 · 백화점)는 3칸 안에 주차장이 있어야 짓는다 */
  parking_range: 3,
  /** 비 오는 날 밭 · 수직 농장 수입 + 20% · 겨울(12 ~ 2월) 공사 시간 + 10% */
  rain_pct: 20,
  winter_pct: 10,
  /** 건물 꾸미기(색) 해피코인 */
  paint_coin: 10,
  news_max: 30,
  mail_max: 50,
  /** 한 사람이 가질 수 있는 장식 · 바닥 수 */
  deco_max: 120,
  /** 서리는 30초 걸린다 — 그 사이 주인이 잡으면(catch) 가져가려던 것을 돌려받고 벌금(그 값의 50%)을 받는다 */
  heist_ms: 30_000,
  catch_fine_pct: 50,
  /** 목재 · 돌 1개를 돈으로 칠 때 (벌금 · 기부 순위 · 상인 값의 기준) */
  res_money: 10,
  /** 서리당한 뒤 복수 서리를 할 수 있는 시간 (하루 횟수 · 같은 이웃 제한을 건너뛴다, 한 번) */
  revenge_ms: DAY,
  /** 흔적(하트 · 낙서): 하루 5번, 건물마다 3개까지. 하트 하나에 그 건물 수입 +2%, 7일 뒤 사라진다 */
  mark_per_day: 5,
  mark_max: 3,
  heart_pct: 2,
  heart_ms: 7 * DAY,
  /** 함께 짓는 축제탑: 땅이 50% 넘게 차면 시작, 완성하면 기부 비율 × 60 발전도, 다음 탑은 7일 뒤부터 */
  coop_start_pct: 50,
  coop_money: 200_000,
  coop_wood: 1500,
  coop_stone: 1500,
  coop_dev: 60,
  coop_gap_ms: 7 * DAY,
  /** 건물 창에 남기는 기부자 수 */
  coop_donors_max: 30,
  /** 수배된 사람(지난 주 서리왕)의 건물을 서리하면 가져가는 양 × 2 (최대 100%) */
  wanted_mul: 2,
  /** 하루 마을 이벤트: 한국 시간 낮 12시 ~ 자정 */
  event_from_hour: 12,
  /** 떠돌이 상인: 목재 ↔ 돌 1:1 로 50개까지, 또는 돈으로 20% 싸게 100개까지 (하루 한 번) */
  merchant_swap_max: 50,
  merchant_buy_max: 100,
  merchant_discount_pct: 20,
  /** 이웃 순위: 내 건물에서 이 칸 수 안에 건물이 있는 사람 (화면만) */
  neighbor_range: 10,
} as const;
/** 떠돌이 상인의 목재 · 돌 값 (1개, 20% 싸게) */
export const MERCHANT_PRICE = Math.ceil((CONST.res_money * (100 - CONST.merchant_discount_pct)) / 100);
/** 황금 작물을 먼저 잡은 사람이 받는 돈 (내 단계: 농촌 · 도심 · 미래) */
export const GOLD_MONEY = [2000, 6000, 20000] as const;
/** 마을 것(함께 지은 축제탑)의 주인 표시 — 철거 · 서리 · 폐가 대상이 아니다 */
export const VILLAGE_OWNER = '*';

/** 단계: 0 농촌 · 1 도심 · 2 미래 · 3 랜드마크 */
export type Stage = 0 | 1 | 2 | 3;
export const STAGE_NAMES = ['농촌', '도심', '미래', '랜드마크'] as const;
/** 단계가 열리는 발전도 */
export const STAGE_DEV = [0, 100, 300] as const;
/** 랜드마크: 발전도 500 → 1개, 800 → 2개, 1200 → 3개 */
export const LANDMARK_DEV = [500, 800, 1200] as const;
/** 랜드마크 n 번째(0부터)의 해피코인 */
export const LANDMARK_COIN = [200, 300, 500] as const;
/** 랜드마크 개수별 하루 유지비 (돈) */
export const LANDMARK_UPKEEP = [0, 1000, 3000, 8000] as const;

export type Kind = 'shop' | 'home' | 'prod' | 'field' | 'public' | 'landmark';
export type Res = 'money' | 'wood' | 'stone';
export type MiniGame = 'order' | 'checkout' | 'stack' | 'timing';
/** 요일 할인 묶음 */
export type SaleCat = 'public' | 'home' | 'shop' | 'prod' | 'future' | 'deco';

export interface BuildingDef {
  id: string;
  name: string;
  stage: Stage;
  kind: Kind;
  /** 차지하는 칸 (size × size) */
  size: 1 | 2 | 3;
  money: number;
  wood: number;
  stone: number;
  /** 짓는 시간 (분) */
  min: number;
  /** 1단계 수입 (시간당). res 가 money 가 아니면 그 자원 */
  income: number;
  res: Res;
  /** 공공 건물 · 랜드마크: 다 지으면 오르는 발전도 */
  dev: number;
  /** 주거: 1단계에 사는 주민 수 */
  homes: number;
  /** 알바 미니게임 (가게 · 생산 · 밭) */
  alba?: MiniGame;
  /** 짓기 조건 */
  needs?: 'parking';
  /** 서리 방어: 이 칸 수 안의 건물에서 가져가는 양 % */
  guard?: { range: number; pct: number };
  /** 시아마을 그림 이름 (games/village/public/art/b-<art>-<단계>.png). 없으면 코드 그림 */
  art?: string;
  /** 그림 색 (코드 그림) */
  color: string;
  icon: string;
  /** 사람이 지을 수 없는 마을 건물 (함께 짓는 축제탑) — 짓기 목록(BUILDINGS)에 없다 */
  special?: true;
}

type Row = Omit<BuildingDef, 'wood' | 'stone' | 'income' | 'res' | 'dev' | 'homes'> & Partial<Pick<BuildingDef, 'wood' | 'stone' | 'income' | 'res' | 'dev' | 'homes'>>;
const def = (r: Row): BuildingDef => ({ wood: 0, stone: 0, income: 0, res: 'money', dev: 0, homes: 0, ...r });

/** 농촌: 시아마을 건물 그림 그대로 (1칸) */
const RURAL: BuildingDef[] = [
  def({ id: 'paddy', name: '논밭', stage: 0, kind: 'field', size: 1, money: 60, min: 10, income: 30, alba: 'stack', art: 'paddy', color: '#8cc152', icon: '🌾' }),
  def({ id: 'house', name: '초가집', stage: 0, kind: 'home', size: 1, money: 150, min: 15, income: 10, homes: 1, art: 'house', color: '#e0b46c', icon: '🏠' }),
  def({ id: 'market', name: '장터', stage: 0, kind: 'shop', size: 1, money: 200, min: 20, income: 40, alba: 'checkout', art: 'market', color: '#f6a5c0', icon: '🏪' }),
  def({ id: 'lumber', name: '목재소', stage: 0, kind: 'prod', size: 1, money: 250, min: 20, income: 6, res: 'wood', alba: 'stack', art: 'lumber', color: '#a0703c', icon: '🪵' }),
  def({ id: 'quarry', name: '채석장', stage: 0, kind: 'prod', size: 1, money: 300, min: 25, income: 5, res: 'stone', alba: 'stack', art: 'quarry', color: '#9aa0a6', icon: '🪨' }),
  def({ id: 'jar', name: '장독대', stage: 0, kind: 'shop', size: 1, money: 300, min: 25, income: 50, alba: 'order', art: 'jar', color: '#8d5a3b', icon: '🏺' }),
  def({ id: 'mill', name: '방앗간', stage: 0, kind: 'shop', size: 1, money: 400, wood: 10, min: 30, income: 60, alba: 'stack', art: 'mill', color: '#c9a36b', icon: '🌀' }),
  def({ id: 'brewery', name: '양조장', stage: 0, kind: 'shop', size: 1, money: 600, wood: 15, min: 45, income: 80, alba: 'order', art: 'brewery', color: '#b5835a', icon: '🍶' }),
  def({ id: 'hangwa', name: '한과방', stage: 0, kind: 'shop', size: 1, money: 800, wood: 20, stone: 10, min: 60, income: 100, alba: 'order', art: 'hangwa', color: '#f0c05a', icon: '🍪' }),
  def({ id: 'scarecrow', name: '허수아비', stage: 0, kind: 'public', size: 1, money: 100, min: 10, dev: 1, guard: { range: 2, pct: 35 }, art: 'scarecrow', color: '#d9b26f', icon: '🎎' }),
  def({ id: 'well', name: '우물', stage: 0, kind: 'public', size: 1, money: 150, min: 10, dev: 2, art: 'well', color: '#6fa8dc', icon: '⛲' }),
  def({ id: 'pavilion', name: '정자', stage: 0, kind: 'public', size: 1, money: 400, wood: 20, min: 30, dev: 4, art: 'pavilion', color: '#c0392b', icon: '⛩️' }),
  def({ id: 'feast', name: '잔치 마당', stage: 0, kind: 'public', size: 1, money: 600, wood: 20, min: 45, dev: 5, art: 'feast', color: '#e67e22', icon: '🎉' }),
  def({ id: 'shrine', name: '사당', stage: 0, kind: 'public', size: 1, money: 800, wood: 30, stone: 20, min: 60, dev: 6, art: 'shrine', color: '#a93226', icon: '🏯' }),
];

const h = (n: number) => n * 60;

/** 도심 (2×2) — PRD '도심·미래 건물 수치' 표 */
const URBAN: BuildingDef[] = [
  def({ id: 'apartment', name: '아파트', stage: 1, kind: 'home', size: 2, money: 1500, wood: 20, stone: 10, min: h(2), income: 30, homes: 3, color: '#9fb8d6', icon: '🏢' }),
  def({ id: 'officetel', name: '오피스텔', stage: 1, kind: 'home', size: 2, money: 1800, wood: 20, stone: 15, min: h(2), income: 35, homes: 3, color: '#b0c4de', icon: '🏬' }),
  def({ id: 'cafe', name: '카페', stage: 1, kind: 'shop', size: 2, money: 1800, wood: 20, stone: 10, min: h(3), income: 45, alba: 'order', color: '#c8a27a', icon: '☕' }),
  def({ id: 'bakery', name: '빵집', stage: 1, kind: 'shop', size: 2, money: 1800, wood: 20, stone: 10, min: h(3), income: 45, alba: 'order', color: '#f3c98b', icon: '🥐' }),
  def({ id: 'restaurant', name: '식당', stage: 1, kind: 'shop', size: 2, money: 2000, wood: 25, stone: 10, min: h(3), income: 50, alba: 'order', color: '#e57373', icon: '🍜' }),
  def({ id: 'store', name: '편의점', stage: 1, kind: 'shop', size: 2, money: 2200, wood: 15, stone: 15, min: h(3), income: 55, alba: 'checkout', color: '#81c784', icon: '🏪' }),
  def({ id: 'mart', name: '마트', stage: 1, kind: 'shop', size: 2, money: 3000, wood: 30, stone: 20, min: h(4), income: 70, alba: 'checkout', needs: 'parking', color: '#4fc3f7', icon: '🛒' }),
  def({ id: 'gas', name: '주유소', stage: 1, kind: 'shop', size: 2, money: 3000, wood: 10, stone: 30, min: h(4), income: 70, alba: 'checkout', color: '#ffb74d', icon: '⛽' }),
  def({ id: 'hospital', name: '병원', stage: 1, kind: 'shop', size: 2, money: 4000, wood: 30, stone: 30, min: h(6), income: 90, alba: 'timing', color: '#f8f8ff', icon: '🏥' }),
  def({ id: 'cinema', name: '영화관', stage: 1, kind: 'shop', size: 2, money: 4000, wood: 40, stone: 25, min: h(6), income: 90, alba: 'timing', color: '#7e57c2', icon: '🎬' }),
  def({ id: 'bank', name: '은행', stage: 1, kind: 'shop', size: 2, money: 4500, wood: 20, stone: 40, min: h(6), income: 100, alba: 'checkout', color: '#ffd54f', icon: '🏦' }),
  def({ id: 'department', name: '백화점', stage: 1, kind: 'shop', size: 2, money: 5000, wood: 40, stone: 40, min: h(6), income: 110, alba: 'checkout', needs: 'parking', color: '#f06292', icon: '🛍️' }),
  def({ id: 'busstop', name: '버스 정류장', stage: 1, kind: 'public', size: 2, money: 800, wood: 10, stone: 5, min: h(2), dev: 8, color: '#64b5f6', icon: '🚏' }),
  def({ id: 'cctv', name: 'CCTV', stage: 1, kind: 'public', size: 2, money: 1000, wood: 5, stone: 10, min: h(2), dev: 8, guard: { range: 3, pct: 25 }, color: '#78909c', icon: '📹' }),
  def({ id: 'parking', name: '주차장', stage: 1, kind: 'public', size: 2, money: 1200, wood: 5, stone: 20, min: h(2), dev: 10, color: '#90a4ae', icon: '🅿️' }),
  def({ id: 'park', name: '공원', stage: 1, kind: 'public', size: 2, money: 1500, wood: 30, stone: 10, min: h(3), dev: 12, color: '#66bb6a', icon: '🌳' }),
  def({ id: 'library', name: '도서관', stage: 1, kind: 'public', size: 2, money: 2500, wood: 30, stone: 20, min: h(4), dev: 15, color: '#a1887f', icon: '📚' }),
  def({ id: 'school', name: '학교', stage: 1, kind: 'public', size: 2, money: 3000, wood: 40, stone: 30, min: h(5), dev: 18, color: '#ffcc80', icon: '🏫' }),
  def({ id: 'firestation', name: '소방서', stage: 1, kind: 'public', size: 2, money: 3500, wood: 30, stone: 40, min: h(5), dev: 18, color: '#ef5350', icon: '🚒' }),
  def({ id: 'cityhall', name: '시청', stage: 1, kind: 'public', size: 2, money: 4000, wood: 40, stone: 40, min: h(6), dev: 20, color: '#bdbdbd', icon: '🏛️' }),
];

/** 미래 (2×2) */
const FUTURE: BuildingDef[] = [
  def({ id: 'drone', name: '드론 배송센터', stage: 2, kind: 'shop', size: 2, money: 10000, wood: 60, stone: 60, min: h(10), income: 200, alba: 'stack', color: '#4dd0e1', icon: '🚁' }),
  def({ id: 'robocafe', name: '로봇 카페', stage: 2, kind: 'shop', size: 2, money: 10000, wood: 50, stone: 50, min: h(10), income: 200, alba: 'order', color: '#ba68c8', icon: '🤖' }),
  def({ id: 'robofix', name: '로봇 정비소', stage: 2, kind: 'shop', size: 2, money: 11000, wood: 50, stone: 80, min: h(11), income: 220, alba: 'stack', color: '#7986cb', icon: '🔧' }),
  def({ id: 'vrcenter', name: 'VR 게임센터', stage: 2, kind: 'shop', size: 2, money: 12000, wood: 60, stone: 60, min: h(12), income: 230, alba: 'timing', color: '#ab47bc', icon: '🥽' }),
  def({ id: 'vfarm', name: '수직 농장', stage: 2, kind: 'shop', size: 2, money: 12000, wood: 80, stone: 40, min: h(12), income: 230, alba: 'stack', color: '#9ccc65', icon: '🥬' }),
  def({ id: 'spacefood', name: '우주 식당', stage: 2, kind: 'shop', size: 2, money: 13000, wood: 60, stone: 60, min: h(12), income: 250, alba: 'order', color: '#5c6bc0', icon: '🍱' }),
  def({ id: 'robofactory', name: '로봇 공장', stage: 2, kind: 'shop', size: 2, money: 15000, wood: 60, stone: 100, min: h(12), income: 270, alba: 'stack', color: '#607d8b', icon: '🏭' }),
  def({ id: 'holotheater', name: '홀로그램 극장', stage: 2, kind: 'shop', size: 2, money: 16000, wood: 70, stone: 90, min: h(13), income: 290, alba: 'timing', color: '#26c6da', icon: '🎭' }),
  def({ id: 'smarttower', name: '스마트 타워', stage: 2, kind: 'home', size: 2, money: 18000, wood: 80, stone: 100, min: h(14), income: 300, homes: 5, color: '#4fc3f7', icon: '🏙️' }),
  def({ id: 'seahotel', name: '해저 호텔', stage: 2, kind: 'shop', size: 2, money: 22000, wood: 90, stone: 130, min: h(14), income: 350, alba: 'timing', color: '#0288d1', icon: '🐠' }),
  def({ id: 'spacestation', name: '우주 정거장', stage: 2, kind: 'shop', size: 2, money: 25000, wood: 100, stone: 150, min: h(14), income: 380, alba: 'timing', color: '#3949ab', icon: '🛰️' }),
  def({ id: 'autostop', name: '자율주행 정류장', stage: 2, kind: 'public', size: 2, money: 6000, wood: 30, stone: 40, min: h(10), dev: 25, color: '#80deea', icon: '🚘' }),
  def({ id: 'skygarden', name: '공중 정원', stage: 2, kind: 'public', size: 2, money: 8000, wood: 80, stone: 30, min: h(12), dev: 28, color: '#aed581', icon: '🌿' }),
  def({ id: 'solar', name: '태양광 발전소', stage: 2, kind: 'public', size: 2, money: 8000, wood: 40, stone: 60, min: h(12), dev: 30, color: '#fff176', icon: '☀️' }),
  def({ id: 'dronepolice', name: '드론 경찰서', stage: 2, kind: 'public', size: 2, money: 9000, wood: 40, stone: 70, min: h(12), dev: 30, color: '#5e92f3', icon: '🚓' }),
  def({ id: 'holosquare', name: '홀로그램 광장', stage: 2, kind: 'public', size: 2, money: 10000, wood: 50, stone: 60, min: h(12), dev: 32, color: '#84ffff', icon: '✨' }),
  def({ id: 'maglev', name: '자기부상 열차역', stage: 2, kind: 'public', size: 2, money: 11000, wood: 50, stone: 80, min: h(13), dev: 33, color: '#b39ddb', icon: '🚄' }),
  def({ id: 'teleport', name: '텔레포트 게이트', stage: 2, kind: 'public', size: 2, money: 12000, wood: 60, stone: 80, min: h(14), dev: 35, color: '#e040fb', icon: '🌀' }),
  def({ id: 'climatedome', name: '기후 돔', stage: 2, kind: 'public', size: 2, money: 14000, wood: 80, stone: 90, min: h(14), dev: 38, color: '#80cbc4', icon: '🫧' }),
  def({ id: 'ailab', name: 'AI 연구소', stage: 2, kind: 'public', size: 2, money: 15000, wood: 80, stone: 100, min: h(14), dev: 40, color: '#90caf9', icon: '🧠' }),
];

/** 랜드마크 (3×3): 종류마다 마을에 하나. 돈 + 해피코인 (LANDMARK_COIN) */
const LANDMARKS: BuildingDef[] = [
  ['clocktower', '거대 시계탑', '#d7ccc8', '🕰️'], ['ferris', '대관람차', '#f48fb1', '🎡'], ['spaceelevator', '우주 엘리베이터', '#9fa8da', '🗼'],
  ['themepark', '놀이공원', '#ffab91', '🎢'], ['stadium', '경기장', '#a5d6a7', '🏟️'], ['airport', '공항', '#b3e5fc', '✈️'],
  ['palace', '궁궐', '#ef9a9a', '🏯'], ['aquarium', '대형 수족관', '#4fc3f7', '🐋'], ['skytower', '전망 타워', '#ce93d8', '🗼'], ['launchpad', '우주 발사 기지', '#b0bec5', '🚀'],
].map(([id, name, color, icon]) =>
  def({ id, name, stage: 3, kind: 'landmark', size: 3, money: 50000, wood: 300, stone: 300, min: h(12), dev: 100, color, icon }),
);

/** 함께 짓는 마을 축제탑 (3×3, 주인 = 마을 '*'): 모두의 기부가 다 모이면 선다. 공공 건물이라 2칸 안 가게 수입 +10% (park_pct) */
export const FESTIVAL: BuildingDef = def({ id: 'festival', name: '마을 축제탑', stage: 1, kind: 'public', size: 3, money: 0, min: 0, color: '#ffb74d', icon: '🎪', special: true });

export const BUILDINGS: readonly BuildingDef[] = [...RURAL, ...URBAN, ...FUTURE, ...LANDMARKS];
export const BUILDING_BY_ID: Record<string, BuildingDef> = Object.fromEntries([...BUILDINGS, FESTIVAL].map((b) => [b.id, b]));
export const isBuildingId = (v: unknown): v is string => typeof v === 'string' && Object.hasOwn(BUILDING_BY_ID, v);

/** 장식물 · 바닥 (1칸, 공사 없이 바로) */
export interface DecoDef {
  id: string;
  name: string;
  stage: 0 | 1 | 2;
  road: boolean;
  money: number;
  /** 놓을 때 오르는 발전도 (바닥은 0) */
  dev: number;
  /** 시아마을 그림 이름 (games/village/public/art/b-<art>-1.png) */
  art?: string;
  color: string;
  icon: string;
  /** 트로피 장식: 다른 게임에서 이 조건을 채운 사람만, 한 사람에 하나씩 놓는다 */
  trophy?: TrophyKey;
}
/** 트로피 장식 조건을 보는 숫자 (서버 ov_load 가 다른 게임의 기록에서 읽어 준다) */
export interface TrophyStats {
  /** 시아피구 리그 우승 수 (모든 단계 합) · 그중 어려움 */
  dodgeChamps: number;
  dodgeHard: number;
  /** 시아공성전 모은 별 · 대전 점수 (대전을 안 했으면 0) */
  siegeStars: number;
  siegeRating: number;
}
export type TrophyKey = 'dodgeChamp' | 'dodgeHard' | 'siegeStars' | 'siegeTier';
export const TROPHY_NEED: Record<TrophyKey, { text: string; ok: (s: TrophyStats) => boolean }> = {
  dodgeChamp: { text: '시아피구 리그 우승 1번', ok: (s) => s.dodgeChamps >= 1 },
  dodgeHard: { text: '시아피구 어려움 리그 우승', ok: (s) => s.dodgeHard >= 1 },
  siegeStars: { text: '시아공성전 별 15개', ok: (s) => s.siegeStars >= 15 },
  siegeTier: { text: '시아공성전 대전 은 등급 (1,100점)', ok: (s) => s.siegeRating >= 1100 },
};
export const NO_TROPHY: TrophyStats = { dodgeChamps: 0, dodgeHard: 0, siegeStars: 0, siegeRating: 0 };
const trophy = (id: string, name: string, money: number, dev: number, color: string, icon: string, need: TrophyKey): DecoDef =>
  ({ id, name, stage: 0, road: false, money, dev, color, icon, trophy: need });
const deco = (id: string, name: string, stage: 0 | 1 | 2, money: number, color: string, icon: string, art?: string): DecoDef =>
  ({ id, name, stage, road: false, money, dev: [1, 2, 4][stage], art, color, icon });
const road = (id: string, name: string, stage: 0 | 1 | 2, money: number, color: string): DecoDef => ({ id, name, stage, road: true, money, dev: 0, color, icon: '' });

export const DECOS: readonly DecoDef[] = [
  // 농촌: 시아마을 장식물 그림 그대로
  deco('tree', '나무', 0, 60, '#4caf50', '🌳', 'tree'), deco('haystack', '볏가리', 0, 60, '#e6c26e', '🌾', 'haystack'), deco('flower', '꽃밭', 0, 60, '#f48fb1', '🌸', 'flower'),
  deco('bench', '평상', 0, 80, '#a1887f', '🪑', 'bench'), deco('stonewall', '돌담', 0, 80, '#9e9e9e', '🧱', 'stonewall'), deco('lantern', '등불', 0, 80, '#ffb300', '🏮', 'lantern'),
  deco('jangseung', '장승', 0, 100, '#8d6e63', '🗿', 'jangseung'), deco('sotdae', '솟대', 0, 100, '#795548', '🐦', 'sotdae'), deco('pond', '연못', 0, 120, '#4fc3f7', '💧', 'pond'),
  deco('stonetower', '돌탑', 0, 100, '#90a4ae', '🪨', 'stonetower'), deco('persimmon', '감나무', 0, 120, '#ff8a65', '🍊', 'persimmon'), deco('hut', '원두막', 0, 150, '#bcaaa4', '🛖', 'hut'),
  deco('straw', '짚단', 0, 60, '#ddb86a', '🌾', 'straw'), deco('jangdok', '장독', 0, 60, '#6d4c41', '🏺', 'jangdok'), deco('firewood', '장작더미', 0, 60, '#8d6e63', '🪵', 'firewood'),
  deco('laundry', '빨랫줄', 0, 80, '#90caf9', '👘', 'laundry'), deco('coop', '닭장', 0, 120, '#ffcc80', '🐔', 'coop'), deco('fruitbasket', '과일 바구니', 0, 60, '#ef5350', '🧺', 'fruitbasket'),
  // 도심 (코드 그림 — ASSETS.md 의 다시 그릴 목록)
  deco('streetlamp', '가로등', 1, 300, '#fdd835', '💡'), deco('citybench', '벤치', 1, 300, '#8d6e63', '🪑'), deco('fountain', '분수대', 1, 800, '#4fc3f7', '⛲'),
  deco('flowerbed', '화단', 1, 300, '#f06292', '🌷'), deco('streettree', '가로수', 1, 300, '#43a047', '🌳'), deco('vending', '자판기', 1, 400, '#e53935', '🥤'),
  deco('phonebooth', '공중전화 부스', 1, 400, '#d32f2f', '☎️'), deco('mailbox', '우체통', 1, 300, '#c62828', '📮'), deco('bikerack', '자전거 거치대', 1, 300, '#78909c', '🚲'),
  deco('statue', '조각상', 1, 800, '#bdbdbd', '🗽'), deco('busking', '버스킹 무대', 1, 700, '#8e24aa', '🎸'), deco('playground', '놀이터', 1, 800, '#ffb74d', '🛝'),
  // 미래
  deco('hololamp', '홀로그램 가로등', 2, 2000, '#18ffff', '💡'), deco('floatbench', '공중 벤치', 2, 2000, '#b388ff', '🪑'), deco('laserfountain', '레이저 분수', 2, 4000, '#40c4ff', '⛲'),
  deco('glowtree', '빛나는 가로수', 2, 2000, '#69f0ae', '🌳'), deco('antigravpot', '반중력 화분', 2, 2500, '#ea80fc', '🪴'), deco('charger', '충전소', 2, 2500, '#ffee58', '🔋'),
  deco('dronepad', '드론 정류대', 2, 3000, '#80d8ff', '🛸'), deco('roboguard', '로봇 경비원', 2, 3500, '#b0bec5', '🤖'), deco('neonart', '네온 조형물', 2, 3500, '#ff4081', '🌈'),
  deco('teleportbox', '텔레포트 우체통', 2, 3000, '#d500f9', '📮'), deco('cleanbot', '청소 로봇 정거장', 2, 2500, '#cfd8dc', '🧹'), deco('telescope', '우주 망원경', 2, 4000, '#5c6bc0', '🔭'),
  // 다른 게임 트로피 (코드 그림 — ASSETS.md): 조건을 채운 사람만, 한 사람에 하나씩
  trophy('dodgecup', '피구 우승컵', 500, 3, '#ffd34d', '🏆', 'dodgeChamp'), trophy('dodgegold', '피구 황금 우승컵', 2000, 6, '#ffb300', '🥇', 'dodgeHard'),
  trophy('siegeflag', '공성 깃발', 500, 3, '#e53935', '🚩', 'siegeStars'), trophy('siegecrest', '공성 대전 군기', 2000, 6, '#5c6bc0', '🛡️', 'siegeTier'),
  // 바닥 · 도로
  road('dirt', '흙길', 0, 50, '#c8a26b'), road('asphalt', '아스팔트 도로', 1, 100, '#5f6368'), road('sidewalk', '보도블록', 1, 100, '#c9b8a6'),
  road('crosswalk', '횡단보도', 1, 100, '#4a4a4a'), road('glowroad', '빛나는 라인 도로', 2, 500, '#283593'), road('glassfloor', '유리 바닥', 2, 500, '#b2ebf2'),
];
export const DECO_BY_ID: Record<string, DecoDef> = Object.fromEntries(DECOS.map((d) => [d.id, d]));
export const isDecoId = (v: unknown): v is string => typeof v === 'string' && Object.hasOwn(DECO_BY_ID, v);

/** 몬스터 주민: 이미 그림이 있는 요괴만 (PRD 주민 표). 입주 조건은 그 게임을 한 판 수 (plays) — PRD 의 '요괴 30마리 · 보스 처치'를 지금 서버가 셀 수 있는 판 수로 바꿨다 */
export interface MonsterDef {
  id: string;
  name: string;
  rare: boolean;
  /** 입주 조건을 세는 게임 (sia_coin_logs 의 게임 id) */
  game: string;
  /** 그림 (HAPPY WORLD 최상위 기준) */
  img?: string;
}
const DEF_ART = 'games/defense/art/';
const mon = (id: string, name: string, rare: boolean, game: string, img?: string): MonsterDef => ({ id, name, rare, game, img });
export const MONSTERS: readonly MonsterDef[] = [
  mon('imp', '꼬마 도깨비', false, 'defense', `${DEF_ART}e-imp.png`), mon('wisp', '도깨비불', false, 'defense', `${DEF_ART}e-wisp.png`),
  mon('club', '방망이 도깨비', false, 'defense', `${DEF_ART}e-club.png`), mon('water', '물귀신', false, 'defense', `${DEF_ART}e-water.png`),
  mon('fox', '여우불', false, 'survival', `${DEF_ART}e-fox.png`), mon('bamboo', '죽순 요괴', false, 'survival', `${DEF_ART}e-bamboo.png`),
  mon('guard', '수문장 요괴', false, 'survival', `${DEF_ART}e-guard.png`), mon('skeleton', '해골 병사', false, 'survival', `${DEF_ART}e-skeleton.png`),
  mon('spirit', '원혼', false, 'defense', `${DEF_ART}e-spirit.png`),
  mon('acorn', '도토리 요괴', false, 'card', 'games/card/art/e-acorn.png'), mon('lynx', '스라소니', false, 'card', 'games/card/art/e-lynx.png'),
  mon('firecart', '불수레', false, 'card', 'games/card/art/e-firecart.png'), mon('catfish', '메기 장수', false, 'card', 'games/card/art/e-catfish.png'),
  mon('ferryman', '저승 뱃사공', false, 'card', 'games/card/art/e-ferryman.png'), mon('bomber', '불폭탄 귀신', false, 'card', 'games/card/art/e-bomber.png'),
  mon('goblin', '도깨비 졸개', false, 'dungeon'), mon('thrower', '돌던지기 도깨비', false, 'dungeon'), mon('shieldfoe', '방패 도깨비', false, 'dungeon'),
  mon('winged', '날개 요괴', false, 'dungeon'), mon('undead', '망령', false, 'dungeon'), mon('caster', '요술 요괴', false, 'dungeon'),
  mon('mud', '늪 요괴', false, 'dungeon'), mon('shadow', '그림자 무사', false, 'dungeon'), mon('statuefoe', '석상 요괴', false, 'dungeon'),
  mon('bigDokkaebi', '큰 도깨비', true, 'defense', `${DEF_ART}b-bigDokkaebi.png`), mon('dueoksini', '두억시니', true, 'defense', `${DEF_ART}b-dueoksini.png`),
  mon('bulgasal', '불가살', true, 'defense', `${DEF_ART}b-bulgasal.png`), mon('jangsanbeom', '장산범', true, 'defense', `${DEF_ART}b-jangsanbeom.png`),
  mon('centipede', '왕지네', true, 'survival', `${DEF_ART}b-centipede.png`), mon('gumiho', '구미호', true, 'survival', `${DEF_ART}b-gumiho.png`),
  mon('guardCaptain', '수문장 대장', true, 'survival', `${DEF_ART}b-guardCaptain.png`), mon('yagwanggwi', '야광귀', true, 'survival', `${DEF_ART}b-yagwanggwi.png`),
  mon('imugi', '이무기', true, 'defense', `${DEF_ART}b-imugi.png`), mon('reaper', '저승사자', true, 'defense', `${DEF_ART}b-reaper.png`),
  mon('gangcheori', '강철이', true, 'survival', `${DEF_ART}b-gangcheori.png`), mon('yeomra', '염라대왕', true, 'defense', `${DEF_ART}b-yeomra.png`),
  mon('foxElite', '천년 여우', true, 'card', 'games/card/art/e-fox-elite.png'), mon('final', '어둑시니', true, 'card', 'games/card/art/b-final.png'),
  mon('bigWisp', '큰 도깨비불', true, 'dungeon'), mon('rockGiant', '바위 거인', true, 'dungeon'), mon('fireSnake', '불뱀', true, 'dungeon'),
  mon('windYokai', '바람 요괴', true, 'dungeon'), mon('cloudYokai', '구름 요괴', true, 'dungeon'), mon('monkeyKing', '손오공 요괴', true, 'dungeon'),
  mon('thunderRooster', '번개 닭 요괴', true, 'dungeon'), mon('shadowBoss', '그림자 요괴', true, 'dungeon'), mon('yokaiKing', '요괴 왕', true, 'dungeon'),
  mon('shadowDragon', '그림자 용', true, 'dungeon'), mon('rider', '말 탄 요괴', true, 'dungeon'),
];
export const MONSTER_BY_ID: Record<string, MonsterDef> = Object.fromEntries(MONSTERS.map((m) => [m.id, m]));
export const MONSTER_GAMES = ['defense', 'survival', 'card', 'dungeon'] as const;
/** 입주 조건: 그 게임 판 수 · 입주비 */
export const MONSTER_PLAYS = { common: 10, rare: 30 } as const;
export const MONSTER_FEE = { common: { money: 500, wood: 0, stone: 0 }, rare: { money: 3000, wood: 30, stone: 30 } } as const;
/** 기본 주민 (시아마을 주민 그대로 — 집이 차면 저절로 산다) */
export const VILLAGERS = ['rat', 'ox', 'tiger', 'rabbit', 'dragon', 'snake', 'horse', 'sheep', 'monkey', 'rooster', 'dog', 'pig', 'cat'] as const;

/** 미니게임 이름 */
export const MINIGAME_NAMES: Record<MiniGame, string> = { order: '주문 맞추기', checkout: '계산대', stack: '상자 쌓기', timing: '타이밍 맞추기' };
/** 알바 품삯 기준 (단계별): 점수 0 → 50%, 100 → 100% */
export const ALBA_WAGE = [60, 150, 400, 400] as const;

/** 요일 할인 (KST 요일 0 일 ~ 6 토) */
export const SALE_BY_DAY: readonly SaleCat[] = ['deco', 'public', 'home', 'shop', 'prod', 'public', 'future'];
export const SALE_NAMES: Record<SaleCat, string> = { public: '공공 건물', home: '주거 건물', shop: '가게', prod: '생산 건물(밭 · 목재 · 돌)', future: '미래 건물', deco: '건물 꾸미기 · 장식물' };

/** 건물 꾸미기 색 (0 = 원래 색) */
export const TINTS = ['', '#ff8a80', '#82b1ff', '#b9f6ca', '#ffe57f', '#ea80fc'] as const;

/** 단계별 주민 수: 1단계 homes → 2단계 + 1 → 3단계 + 2 (스마트 타워 5 → 6 → 8) */
export function homesAt(d: BuildingDef, level: number): number {
  if (d.homes <= 0) return 0;
  if (d.homes >= 5) return [d.homes, d.homes + 1, d.homes + 3][level - 1] ?? d.homes;
  return d.homes + (level - 1);
}

/** 강화: 2단계 = 건설비 × 1 · 시간 × 1, 3단계 = × 2 · × 1.5 / 수입 × 1.5 · × 2 / 공공 발전도 + 50% · + 100% */
export const MAX_LEVEL = 3;
export const UP_COST_MUL = [0, 0, 1, 2] as const;
export const UP_TIME_PCT = [0, 0, 100, 150] as const;
export const INCOME_PCT = [0, 100, 150, 200] as const;
export const UP_DEV_PCT = [0, 0, 50, 100] as const;

/** KST 날짜 번호 (1970-01-01 KST = 0) */
export const kstDay = (t: number) => Math.floor((t + 9 * HOUR) / DAY);
/** KST 주 번호 (월요일에 바뀐다. 1970-01-05 월 = 1) */
export const kstWeek = (t: number) => Math.floor((kstDay(t) + 3) / 7);
/** KST 시 (0 ~ 23) */
export const kstHour = (t: number) => Math.floor((((t + 9 * HOUR) % DAY) + DAY) % DAY / HOUR);
/** 날짜 번호 → 그날의 씨앗 (하루 마을 이벤트의 종류 · 위치. 모든 기기 · 서버가 같다 — Math.random 을 쓰지 않는다) */
export function dayHash(d: number): number {
  let h = (d * 2654435761) >>> 0;
  h ^= h >>> 15;
  h = Math.imul(h, 2246822519) >>> 0;
  h ^= h >>> 13;
  return h >>> 0;
}
/** KST 요일 (0 일 ~ 6 토) */
export const kstWeekday = (t: number) => (kstDay(t) + 4) % 7;
/** KST 월 (1 ~ 12) */
export const kstMonth = (t: number) => new Date(t + 9 * HOUR).getUTCMonth() + 1;

/** 오늘 날씨: 날짜로 정해진다 (모든 기기 · 서버가 같다) */
export type Weather = 'sun' | 'cloud' | 'rain' | 'snow';
export const WEATHER_NAMES: Record<Weather, string> = { sun: '☀️ 맑음', cloud: '☁️ 흐림', rain: '🌧️ 비 (밭 수입 +20%)', snow: '❄️ 눈' };
export function weatherOf(t: number): Weather {
  const d = kstDay(t);
  const hsh = ((d * 2654435761) >>> 0) % 10;
  const winter = [12, 1, 2].includes(kstMonth(t));
  if (hsh < 3) return winter ? 'snow' : 'rain';
  if (hsh < 5) return 'cloud';
  return 'sun';
}
export const isWinter = (t: number) => [12, 1, 2].includes(kstMonth(t));
