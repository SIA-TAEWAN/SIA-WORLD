/**
 * 시아마을의 수치 (PRD 1장: 수치는 모두 데이터 파일로).
 * 규칙의 수치는 여기 한 벌뿐이다 (148 에서 SQL 의 _village_const · _village_table · _village_prices 를 지웠다 — 고쳐도 마이그레이션은 필요 없다).
 * SQL 에 남은 수는 둘: 새 마을의 자원(village_profiles.resources 의 기본값 = START_RES)과 하루 칭찬 수(_village_praise_per_day = CONST.praise_per_day) — tests/sql.test.ts 가 본다.
 */

/** 기준 화면 (세로 9:16) */
export const VIEW_W = 720;
export const VIEW_H = 1280;

/** 땅: 좌표는 가장 큰 땅(20×20) 기준이고, 지금 단계의 땅은 그 한가운데 정사각형이다 (확장해도 건물 좌표가 바뀌지 않는다) */
export const GRID_MAX = 20;
/** 확장 단계별 한 변의 칸 수 (0단계 = 처음) */
export const LAND_SIZES = [8, 10, 12, 14, 16, 18, 20];

export const RES_IDS = ['rice', 'wood', 'stone', 'cake', 'fruit', 'fish', 'coin', 'special', 'jam', 'charcoal', 'gulbi', 'makgeolli', 'pottery', 'yakgwa'] as const;
export type ResId = (typeof RES_IDS)[number];
export type Resources = Record<ResId, number>;
/** 창고 용량 제한을 받는 자원 (엽전 · 특산품은 제한 없음) */
export const CAPPED: readonly ResId[] = ['rice', 'wood', 'stone', 'cake', 'fruit', 'fish'];
export const RES_NAME: Record<ResId, string> = { rice: '쌀', wood: '나무', stone: '돌', cake: '떡', fruit: '과일', fish: '물고기', coin: '엽전', special: '된장', jam: '과일청', charcoal: '숯', gulbi: '굴비', makgeolli: '막걸리', pottery: '도자기', yakgwa: '약과' };
/**
 * 특산품 일곱 가지 (PRD-fruit-seori 6장): 창고 제한 없음 · 일반 장터 한도. 된장은 예전 '특산품'(special) 그대로 — id 는 바꾸지 않았다 (저장된 마을 · 부탁 · 기록과 이어진다).
 * 이 순서 = 특산품 도감 · 오늘의 인기 특산품 · 잔치 상차림의 순서
 */
export const SPECIALTIES = ['special', 'jam', 'charcoal', 'gulbi', 'makgeolli', 'pottery', 'yakgwa'] as const satisfies readonly ResId[];
export type SpecialtyId = (typeof SPECIALTIES)[number];
export const isSpecialty = (v: unknown): v is SpecialtyId => (SPECIALTIES as readonly unknown[]).includes(v);
/** 그날(kstDay)의 인기 특산품: 장터에서 CONST.popular_pct % 더 비싸다. 날짜로만 정한다 (아직 못 만드는 것도 된다) */
export const popularOf = (day: number): SpecialtyId => SPECIALTIES[((((day * 7919 + 4243) % 1000003) + 1000003) % 1000003) % SPECIALTIES.length];
/** 특산품 도감을 다 채우면 받는 칭호 (장식 '명인의 장터 가판' prize_stall 도) */
export const MASTER_TITLE = '팔도 명인';

/**
 * 장터에서 하루 한도와 따로 '과일·물고기 한도'(그날 장터 한도의 side_market_pct %)를 쓰는 자원 (PRD-fruit-seori 4장 3번).
 * 과일 · 물고기(5장)가 한도 하나를 같이 쓴다 (Profile.marketSideSold)
 */
export const SIDE_MARKET: readonly ResId[] = ['fruit', 'fish'];

/** 새 마을이 가지고 시작하는 자원 */
export const START_RES: Resources = { rice: 50, wood: 50, stone: 0, cake: 0, fruit: 0, fish: 0, coin: 0, special: 0, jam: 0, charcoal: 0, gulbi: 0, makgeolli: 0, pottery: 0, yakgwa: 0 };
/** 새 마을의 마을 회관 자리 (땅 한가운데 2×2) */
export const HALL_AT = { x: 9, y: 9 };

/** 잔치 상차림: 특산품을 종류별로 1개씩 올린 가짓수 → 보너스 %p (가장 큰 것 하나. 물고기 보너스와 따로 더한다) */
export const FEAST_TABLE: readonly { kinds: number; pct: number }[] = [
  { kinds: 7, pct: 15 },
  { kinds: 5, pct: 10 },
  { kinds: 3, pct: 5 },
];
export const tablePct = (kinds: number) => FEAST_TABLE.find((t) => kinds >= t.kinds)?.pct ?? 0;

/** 판마다 쓰는 기준 값 (praise_per_day 만 SQL _village_praise_per_day 에도 있다) */
export const CONST = {
  /** 마을 레벨 상한 */
  max_level: 30,
  /** 건물 레벨 상한 */
  building_max_level: 10,
  /** 생산 건물이 쌓아 두는 최대 시간 (초): 12시간 */
  prod_cap_sec: 43200,
  /** 동시에 짓는(업그레이드 포함) 수 */
  base_slots: 2,
  /** 마을 회관이 이 레벨이 되면 동시에 3개 */
  slots3_hall: 5,
  /** 수확 경험치 = 건물에 쌓여 있던 양 ÷ 이 값 (버림). 163 에서 20 → 22: 과일 · 엽전 조정으로 빨라진 만큼, 예전 최대 개수를 넘는 건물은 extra_exp_pct % 만 (npm run pace: 레벨 30 ≈ 58일, PACE_LAND=1 ≈ 57일) */
  harvest_exp_div: 22,
  /** 한 번에 수확을 요청할 수 있는 건물 수 */
  harvest_max: 64,
  /** 마을 회관의 업그레이드 시간·경험치 배수 */
  hall_sec_mul: 2,
  hall_exp_mul: 3,
  /** 건물 레벨이 이 값 이상이면 업그레이드에 돌이 든다 */
  stone_from: 4,
  /** 건물 레벨이 이 값 이상이면 업그레이드에 엽전도 든다: (짓는 값의 쌀 + 나무) x cost_mul x up_coin_pct / 1000 */
  coin_from: 4,
  up_coin_pct: 35,
  /** 생산 건물을 예전 최대 개수(buildings.ts 의 FREE_N)보다 더 지으면, 넘는 것부터 짓는 값이 앞 것의 grow_pct % 씩 (업그레이드 값도 같이) */
  grow_pct: 130,
  /** 과일·물고기 한도 = 그날 장터 한도(말 보너스 포함)의 이 % (SIDE_MARKET) */
  side_market_pct: 50,
  /** 장터 시세: 기준 값의 price_min_pct % 부터 price_span 가지 (80 ~ 130 %) */
  price_min_pct: 80,
  price_span: 51,
  /** 정자: 둘레 pavilion_range 칸 안의 생산 건물이 pavilion_pct % 더 만든다 (정자 레벨마다 + pavilion_pct_per) */
  pavilion_pct: 10,
  pavilion_pct_per: 2,
  /** 열두 지신 문: 레벨마다 번영도 점수를 이만큼 더 (레벨 1 = 60, 레벨 10 = 60 + 54 = 114. 건물 레벨 1점은 따로) */
  jisin_points_per: 6,
  pavilion_range: 1,
  /** 잔치: 떡 feast_cake 개로 feast_sec 초(하루) 동안 마을 전체 생산 + feast_pct % (잔치 마당 레벨마다 + feast_pct_per). 열면 경험치 feast_exp */
  feast_cake: 60,
  feast_sec: 86400,
  feast_pct: 20,
  feast_pct_per: 2,
  feast_exp: 30,
  /** 잔치에 물고기를 feast_fish 개 더 내면 보너스 + feast_fish_pct %p (PRD-fruit-seori 5장) */
  feast_fish: 20,
  feast_fish_pct: 5,
  /**
   * 낚시 (PRD-fruit-seori 5장): 기력 최대 fish_energy (호수 2개면 fish_energy2), fish_regen_sec 초마다 1 (서버 시각). 던질 때 1 (놓쳐도).
   * 입질은 던진 뒤 fish_bite_min ~ fish_bite_max ms (서버가 뽑는다). 입질 뒤 fish_window ms 안에 누르면 성공 (희귀한 것은 fish_window_rare),
   * 반응은 기기가 잰 dt 로 판정한다 (오가는 시간은 늘 서버 시각에 들어가므로). 서버 시각은 말이 되는지만 본다:
   * late = now − (at + bite) 가 (dt − bite) − fish_early 이상, window + fish_late_max 이하. 용궁 석등을 이미 받았으면 용왕의 비늘은 물고기 fish_scale_again 개
   */
  fish_energy: 10,
  fish_energy2: 15,
  fish_regen_sec: 1800,
  fish_bite_min: 1000,
  fish_bite_max: 5000,
  fish_window: 600,
  fish_window_rare: 400,
  fish_early: 200,
  fish_late_max: 6000,
  fish_scale_again: 5,
  /** 오늘의 인기 특산품 (popularOf): 장터 값 + popular_pct % */
  popular_pct: 30,
  /** 예전 최대 개수(FREE_N)를 넘는 생산 건물의 수확 경험치 % (isExtra, 163) */
  extra_exp_pct: 30,
  /** 숯으로 업그레이드 엽전 내기: 숯 1개 = 엽전 charcoal_coin 닢. 가마터 · 한과방 · 양조장을 레벨 charcoal_from 이상으로 올릴 때 (CHARCOAL_PAY) */
  charcoal_coin: 50,
  charcoal_from: 6,
  /** 보너스(잔치 등)로 더 쌓일 수 있는 여유: 건물에 쌓이는 양의 상한 = 12시간 분량 × (100 + bonus_room_pct) % */
  bonus_room_pct: 40,
  /** 주민 부탁의 경험치 = 부탁한 것의 값어치(엽전) × req_exp_pct % + 5 + 마을 레벨 × 2 */
  req_exp_pct: 30,
  /** 오늘의 할 일 하나의 경험치 = 그 레벨에 필요한 경험치 × daily_exp_pct % + 10 (다 끝낸 추가 보상은 두 배 + 20) */
  daily_exp_pct: 1,
  /** 번영도 = 건물 레벨 합 + 놓인 것의 번영도 점수 + 주민 친밀도 단계 × aff_points + 받은 칭찬 × praise_points */
  aff_points: 3,
  praise_points: 2,
  /** 칭찬: 하루에 줄 수 있는 횟수 · 줄 때마다 받는 엽전 */
  praise_per_day: 5,
  praise_coin: 10,
  /** 마을 이름의 최대 글자 수 */
  name_max: 12,
  /**
   * 서리 (PRD-fruit-seori 2장): 하루 seori_per_day 번 · 같은 마을은 하루 한 번 · 엽전 seori_need_coin 닢 이상 있어야 한다.
   * 당하는 쪽은 하루 seori_victim_per_day 번까지, 마을 레벨 seori_victim_level 미만은 당하지 않는다.
   * 성공 확률 seori_base_pct % (SEORI_GUARDS 장식물이 있으면 낮아지고 seori_min_pct % 밑으로는 안 간다).
   * 성공: 쌓인 것의 seori_take_pct % (적어도 1개, SEORI_CAP 까지) — 쌓인 것이 seori_min_have 개 이상일 때만. 실패: 주인에게 엽전 seori_fine 닢
   */
  seori_per_day: 3,
  seori_victim_per_day: 5,
  seori_victim_level: 5,
  seori_need_coin: 20,
  seori_fine: 20,
  seori_base_pct: 70,
  seori_min_pct: 30,
  seori_take_pct: 10,
  seori_min_have: 2,
  /** 마을 소식은 최근 news_max 개까지 */
  news_max: 30,
} as const;

/** 서리로 한 번에 가져가는 최대 개수 (자원마다). 여기 없는 자원(앞으로 생길 특산품)은 SEORI_CAP_OTHER */
export const SEORI_CAP: Partial<Record<ResId, number>> = { rice: 20, wood: 20, stone: 20, fruit: 20, cake: 5, special: 1 };
export const SEORI_CAP_OTHER = 1;
/** 서리로 못 가져가는 자원 (엽전. 물고기가 생기면 여기에) */
export const NO_SEORI: readonly string[] = ['coin', 'fish'];
export const seoriCap = (res: ResId) => SEORI_CAP[res] ?? SEORI_CAP_OTHER;
/** 서리 성공 누적 횟수로 받는 칭호 (번영도 · 랭킹에는 넣지 않는다) */
/**
 * 물고기 (PRD-fruit-seori 5장): 도감 순서 = 이 순서. pct = 확률(%), december = 12월(한국 시간)의 확률 — 빙어가 붕어 몫 20%p 를 가져간다.
 * n = 얻는 물고기(자원). 용왕의 비늘은 처음엔 희귀 장식 '용궁 석등'(prize_lantern), 그 뒤로는 물고기 CONST.fish_scale_again 개. rare = 짧은 입질 창
 */
export const FISH = [
  { id: 'crucian', name: '붕어', pct: 60, december: 40, n: 1, rare: false },
  { id: 'carp', name: '잉어', pct: 25, december: 25, n: 3, rare: false },
  { id: 'catfish', name: '메기', pct: 10, december: 10, n: 5, rare: false },
  { id: 'goldfish', name: '금붕어', pct: 4, december: 4, n: 5, rare: true },
  { id: 'smelt', name: '빙어', pct: 0, december: 20, n: 2, rare: false },
  { id: 'scale', name: '용왕의 비늘', pct: 1, december: 1, n: 0, rare: true },
] as const;
export type FishId = (typeof FISH)[number]['id'];
export const FISH_IDS: readonly FishId[] = FISH.map((f) => f.id);
export const isFishId = (v: unknown): v is FishId => typeof v === 'string' && (FISH_IDS as readonly string[]).includes(v);
/** roll 을 나누는 순서: 빙어는 붕어 바로 뒤 (12월에 붕어 몫을 나눠 가져서, 잉어 · 메기 · 금붕어 · 비늘의 roll 구간은 어느 달이든 같다) */
const ROLL_ORDER: readonly FishId[] = ['crucian', 'smelt', 'carp', 'catfish', 'goldfish', 'scale'];
/** 0 ~ 99 의 roll 로 잡힐 물고기 (month = 한국 시간의 달) */
export function fishOf(roll: number, month: number): FishId {
  let acc = 0;
  for (const id of ROLL_ORDER) {
    const f = FISH.find((x) => x.id === id)!;
    acc += month === 12 ? f.december : f.pct;
    if (roll < acc) return f.id;
  }
  return 'crucian';
}
/** 도감을 다 채우면 받는 칭호 */
export const ANGLER_TITLE = '강태공';

export const SEORI_TITLES = [
  { wins: 10, name: '서리 새내기' },
  { wins: 50, name: '서리꾼' },
  { wins: 200, name: '전설의 서리꾼' },
] as const;
export const seoriTitle = (wins: number): string | null => [...SEORI_TITLES].reverse().find((t) => wins >= t.wins)?.name ?? null;

/** 마을 레벨 n → n+1 에 필요한 경험치 (n = 1 … 29). 레벨이 오르면 경험치는 0부터 다시 센다 */
export const LEVEL_EXP = [
  80, 160, 300, 500, 900, 1400, 2000, 2700, 3600, 4800,
  6400, 9000, 12000, 15500, 19000, 22600, 26300, 30000, 33800, 38000,
  43000, 48000, 53000, 58500, 64000, 69500, 75000, 81000, 87000,
];

/** 업그레이드 값: 건물 레벨 n → n+1 (n = 1 … 9) */
/** 비용 = 짓는 값 × 배수 ÷ 10 */
export const COST_MUL = [20, 40, 70, 110, 170, 250, 360, 500, 700];
/** 걸리는 시간 (초). 마을 회관은 hall_sec_mul 배 */
export const UPGRADE_SEC = [30, 120, 600, 1800, 3600, 7200, 14400, 21600, 28800];
/** 끝났을 때의 경험치. 마을 회관은 hall_exp_mul 배 */
export const UPGRADE_EXP = [20, 40, 80, 140, 220, 320, 450, 600, 800];

/** 건물 레벨별 값 (레벨 1 … 10) */
/** 생산량 = 기본 생산량 × 배수 ÷ 10 */
export const RATE_MUL = [10, 13, 16, 20, 24, 29, 34, 40, 47, 55];
/** 마을 회관이 주는 창고 용량 */
export const HALL_CAP = [300, 450, 650, 900, 1200, 1600, 2100, 2700, 3400, 4200];
/**
 * 창고 하나가 더해 주는 용량. 2026-12-06 사용자 요청으로 2배 (예전 150 … 3000): 생산 건물은 12시간 쌓이는데
 * 창고는 쌀 3~5시간 분량이면 차서, 하루 한두 번 거두면 절반 넘게 버려졌다
 */
export const STORAGE_CAP = [300, 500, 800, 1200, 1700, 2300, 3000, 3800, 4800, 6000];

/** 마을 회관을 레벨 n+1 로 올리는 데 필요한 마을 레벨 (n = 1 … 9) */
export const HALL_NEED = [2, 4, 6, 9, 12, 15, 19, 23, 27];

/** 건물 모습 3단계: 레벨 1~3 / 4~7 / 8~10 */
export const lookOf = (level: number): 1 | 2 | 3 => (level >= 8 ? 3 : level >= 4 ? 2 : 1);

/** 장터의 하루 판매 한도 (엽전, 장터 레벨 1 … 10). 2026-12-03 에 2배: 업그레이드 엽전이 장터 한도에 막혀 재료만 창고에 쌓였다 (npm run pace: 60일에 15만 닢 남음) */
export const MARKET_LIMIT = [1000, 1500, 2000, 2400, 2800, 3400, 4000, 4600, 5200, 5800];

/** 장터에서 파는 자원: 100개의 기준 값(엽전)과 시세를 가르는 번호 */
export const PRICES: { res: ResId; base: number; idx: number }[] = [
  { res: 'rice', base: 40, idx: 1 },
  { res: 'wood', base: 50, idx: 2 },
  { res: 'stone', base: 90, idx: 3 },
  { res: 'cake', base: 300, idx: 4 },
  { res: 'special', base: 4000, idx: 5 },
  { res: 'fruit', base: 120, idx: 6 },
  { res: 'fish', base: 150, idx: 7 },
  { res: 'jam', base: 5000, idx: 8 },
  { res: 'charcoal', base: 5000, idx: 9 },
  { res: 'gulbi', base: 4000, idx: 10 },
  { res: 'makgeolli', base: 5000, idx: 11 },
  { res: 'pottery', base: 9000, idx: 12 },
  { res: 'yakgwa', base: 6000, idx: 13 },
];

/** 서버 날짜: 한국 시간 2026-01-01 부터 센 날 수 (하루 한 번 바뀌는 것들의 기준) */
export const kstDay = (ms: number) => Math.floor((ms + 9 * 3600_000) / 86400_000) - 20454;
/** 서버 날짜의 달 (한국 시간, 1 … 12). 기간 한정 장식물(귤 상자 = 12월, shared/season.js 의 isXmas 와 같은 기간)을 가른다 */
export const kstMonth = (ms: number) => new Date(ms + 9 * 3600_000).getUTCMonth() + 1;
/** 그날의 시세 (%) */
export const pricePct = (day: number, idx: number) => CONST.price_min_pct + ((((day * 7919 + idx * 104729 + 12345) % CONST.price_span) + CONST.price_span) % CONST.price_span);

/** 땅 확장 (PRD 6장): n단계로 넓히는 값(시아코인)과 필요한 마을 레벨 (n = 1 … 6) */
export const LAND_PRICE = [8, 16, 24, 40, 56, 80];
export const LAND_NEED = [3, 6, 9, 13, 17, 22];

/** 마을 이름에 쓸 수 있는 글자: 한글 · 영문 · 숫자 · 띄어쓰기 (앞뒤 띄어쓰기 · 연속 띄어쓰기 없음). (예전 SQL village_rename 과 같은 식) */
export const NAME_RE = /^[가-힣a-zA-Z0-9]+( [가-힣a-zA-Z0-9]+)*$/;
