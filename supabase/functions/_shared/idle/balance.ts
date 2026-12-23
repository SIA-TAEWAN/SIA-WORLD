/**
 * 엘리멘탈 나이츠 키우기 숫자표 (games/idle/PRD.md '숫자표'). 화면 · 로컬 모드 · Edge Function idle-action 이 이 한 파일을 같이 쓴다.
 * 규칙 코드는 Math.pow · sin 을 쓰지 않는다 (루트 CLAUDE.md): 거듭제곱은 powi 가 곱하기를 되풀이해 만든다.
 */
export type Elem = 'fire' | 'water' | 'wind' | 'earth';
export const ELEMS: readonly Elem[] = ['fire', 'water', 'wind', 'earth'];
export const ELEM_NAME: Record<Elem, string> = { fire: '불', water: '물', wind: '바람', earth: '땅' };
/** 이 원소가 이기는 원소 (불 → 바람 → 땅 → 물 → 불) */
export const STRONG: Record<Elem, Elem> = { fire: 'wind', wind: 'earth', earth: 'water', water: 'fire' };
/** 공격 · 체력 원소 배율 (원작 balance.json elements) */
export const ELEM_ATK: Record<Elem, number> = { fire: 1.3, wind: 1.15, water: 0.85, earth: 0.85 };
export const ELEM_HP: Record<Elem, number> = { fire: 1, wind: 0.9, water: 0.9, earth: 1.35 };

const POW = new Map<number, number[]>();
/** base 의 n 제곱 (n 은 0 이상의 정수). 곱하기만 써서 어느 기기에서나 같은 값 */
export function powi(base: number, n: number): number {
  let a = POW.get(base);
  if (!a) POW.set(base, (a = [1]));
  const k = n < 0 ? 0 : Math.floor(n);
  while (a.length <= k) a.push(a[a.length - 1] * base);
  return a[k];
}

/**
 * 숫자표. 진행 속도는 games/idle/scripts/pace.ts 로 PRD '예상 진행' 표에 맞췄다 (하루 2번 30분: 40스테이지 1일 · 80 11일 · 120 36일).
 * 숫자를 바꾸면 pace.ts 를 다시 돌려 표와 견준다.
 */
export const B = {
  /** 규칙 버전: 같은 상태 · 같은 시각에서 결과가 달라지는 변경을 하면 올린다 */
  rules: 1,
  killsPerStage: 15,
  /** 처음 가진 골드: 켜자마자 첫 훈련을 할 수 있게 (PRD 완료 기준 '첫 훈련까지 30초') */
  startGold: 100,
  /** 한 마리를 잡는 데 드는 기본 초 (걸어가기 · 다음 몬스터) */
  walkSec: 1.25,
  maxRate: 0.8,
  bossSec: 30,
  /** 마지막 접속 확인 뒤 이만큼(ms) 지나면 방치 */
  onlineGapMs: 60_000,
  idleRate: 0.5,
  idleCapSec: 12 * 3600,
  maxStage: 2400,
  maxLevel: 99,
  atkBase: 50, atkPerLevel: 4,
  hpBase: 60, hpPerLevel: 20,
  /** 전직 배율 (기술 포함): 견습 · 1차 · 2차 · 3차 */
  job: [1, 1.6, 2.2, 3],
  jobLevel: [10, 50, 80],
  trainRate: 1.04, trainCost: 80, trainCostRate: 1.1,
  critBase: 0.05, critPer: 0.005, critMaxN: 90, critCost: 300, critCostRate: 1.27, critDmg: 1.2,
  strong: 1.2, weak: 0.8, lead: 1.3,
  mobHp: 80, mobHpRate: 1.15,
  bossHp: 20, regionBossHp: 40,
  mobGold: 6, mobGoldRate: 1.09,
  expBase: 20, expPerStage: 8, expStageCap: 35,
  /** 보스 보상 = 그 스테이지 몬스터의 몇 배 */
  bossReward: 10,
  /** 보스가 기사단에 주는 초당 피해 = bossAtk × 1.15^(s−1), 지역 보스는 regionBossAtk 배 */
  bossAtk: 5, regionBossAtk: 1.6,
  /** 물 기사(회복) · 땅 기사(버티기)가 있으면 받는 피해에 곱한다 */
  waterGuard: 0.8, earthGuard: 0.8,
  dropRate: 0.005,
  gradeRoll: [70, 25, 5],
  gradeMult: [1, 1.06, 1.12, 1.18, 1.24, 1.3],
  /** 칸: 0 무기 · 1 갑옷 · 2 장갑 · 3 투구 · 4 신발 · 5 반지 */
  slotAtk: [0.06, 0, 0.03, 0, 0, 0.06],
  slotHp: [0, 0.06, 0, 0.05, 0.04, 0],
  enhRate: 0.01, enhMax: 9,
  enhCost: [1000, 2000, 4000, 7000, 12000, 20000, 70000, 300000, 600000],
  bagMax: 200,
  /** 넘친 장비를 골드로: 그 단계 첫 스테이지 몬스터 골드 × sellKills × 등급 배율 */
  sellKills: 30,
  petFeed: [20, 60],
  petRate: [0, 0.03, 0.06, 0.1],
  rebirthStage: 60, rebirthGap: 10,
  pickGold: 0.1, pickExp: 0.1, pickGear: 0.1,
  coinDay: 5,
  missionNeed: { claim: 1, train: 10, craft: 1, boss: 1, kills: 300 },
  autoBossGain: 1.05,
  /** 기사가 합류하는 스테이지 (그 스테이지를 깨면) */
  join: [1, 5, 10, 15],
} as const;

export const MISSIONS = ['claim', 'train', 'craft', 'boss', 'kills'] as const;
export type MissionId = (typeof MISSIONS)[number];
export const MISSION_NAME: Record<MissionId, string> = { claim: '방치 보상 받기', train: '훈련 10번', craft: '합성 · 강화 1번', boss: '보스 도전 1번', kills: '몬스터 300마리' };

export const SLOT_NAME = ['무기', '갑옷', '장갑', '투구', '신발', '반지'] as const;
export const SLOT_ICON = ['weapon', 'armor', 'gloves', 'helmet', 'shoes', 'ring'] as const;
export const GRADE_NAME = ['일반', '고급', '희귀', '영웅', '전설', '신화'] as const;
export const JOB_NAME = ['견습기사', '1차 기사', '2차 기사', '3차 기사'] as const;

/** 원작 game/data/balance.json 의 exp (레벨 1 → 2 부터) */
export const EXP: readonly number[] = [170,470,900,1470,2170,3000,3970,5070,6300,7670,8850,10100,11600,13100,14800,16700,18800,21000,23500,26100,29000,32200,35600,39400,43500,47900,52700,57900,63600,69700,76400,83600,91400,99900,109000,119000,130000,141000,154000,167000,188000,212000,239000,269000,304000,343000,388000,440000,499000,568000,615000,665000,719000,778000,841000,908000,981000,1060000,1140000,1240000,1330000,1440000,1550000,1670000,1800000,1940000,2090000,2260000,2430000,2620000,2820000,3030000,3260000,3510000,3780000,4070000,4370000,4700000,5060000,5430000,6150000,6980000,7940000,9060000,10400000,11900000,13800000,16100000,18800000,22200000,23900000,25600000,27500000,29500000,31700000,34000000,36400000,39100000];

export interface Region { id: string; name: string; field: number; mobs: readonly string[]; boss: string; bossName: string; pet: string; petName: string }
/** 지역 6곳 × 20스테이지. field = 원작 사냥터 배경 번호 */
export const REGIONS: readonly Region[] = [
  { id: 'meadow', name: '초원', field: 1, mobs: ['slime', 'rabbit', 'bee'], boss: 'king_slime', bossName: '킹 슬라임', pet: 'angel', petName: '천사' },
  { id: 'forest', name: '숲', field: 2, mobs: ['mushroom', 'treant', 'boar'], boss: 'old_treant', bossName: '고목 트렌트', pet: 'tiger', petName: '백호' },
  { id: 'cave', name: '동굴', field: 3, mobs: ['bat', 'spider', 'droplet'], boss: 'lake_serpent', bossName: '지하 호수의 대뱀', pet: 'tortoise', petName: '현무' },
  { id: 'desert', name: '사막', field: 4, mobs: ['scorpion', 'sand_lizard', 'mummy'], boss: 'sphinx', bossName: '태양 스핑크스', pet: 'vermilion', petName: '주작' },
  { id: 'snow', name: '설산', field: 5, mobs: ['snow_wolf', 'ice_golem', 'yeti'], boss: 'frost_dragon', bossName: '서리 드래곤', pet: 'azure', petName: '청룡' },
  { id: 'volcano', name: '화산', field: 6, mobs: ['lava_slime', 'fire_lizard', 'imp'], boss: 'fallen_knight', bossName: '타락한 원소 기사', pet: 'devil', petName: '악마' },
];
export const MOB_NAME: Record<string, string> = {
  slime: '슬라임', rabbit: '뿔토끼', bee: '꽃벌', mushroom: '버섯 요정', treant: '나무 정령', boar: '멧돼지', bat: '박쥐', spider: '동굴 거미', droplet: '물방울 정령',
  scorpion: '전갈', sand_lizard: '모래 도마뱀', mummy: '미라', snow_wolf: '눈 늑대', ice_golem: '얼음 골렘', yeti: '설인', lava_slime: '용암 슬라임', fire_lizard: '화염 도마뱀', imp: '불꽃 임프',
};
/** 펫 효과 (지역 순서): 방치 보상 · 골드 · 체력 · 치명타 피해 · 공격 · 보스 피해 */
export const PET_EFFECT = ['방치 보상', '골드', '체력', '치명타 피해', '공격', '보스 피해'] as const;
/** 10스테이지마다의 원소 (120스테이지에서 되풀이) */
const BANDS: readonly Elem[] = ['wind', 'wind', 'earth', 'earth', 'water', 'water', 'fire', 'fire', 'wind', 'water', 'fire', 'earth'];
const TIER_NAME = ['', '어려움 ', '악몽 '];

export const stageElem = (s: number): Elem => BANDS[Math.floor(((s - 1) % 120) / 10)];
export const regionIndex = (s: number): number => Math.floor(((s - 1) % 120) / 20);
export const regionOf = (s: number): Region => REGIONS[regionIndex(s)];
/** 0 보통 · 1 어려움 · 2 이상 악몽 */
export const hardOf = (s: number): number => Math.floor((s - 1) / 120);
export const isBoss = (s: number): boolean => s % 10 === 0;
export const isRegionBoss = (s: number): boolean => s % 20 === 0;
/** 화면 이름: '초원 1-17', '어려움 숲 2-3' */
export function stageName(s: number): string {
  const h = hardOf(s);
  return `${TIER_NAME[h > 2 ? 2 : h]}${h > 2 ? `${h - 1} ` : ''}${regionOf(s).name} ${regionIndex(s) + 1}-${((s - 1) % 20) + 1}`;
}
export const mobHp = (s: number): number => B.mobHp * powi(B.mobHpRate, s - 1);
export const bossHp = (s: number): number => mobHp(s) * (isRegionBoss(s) ? B.regionBossHp : B.bossHp);
export const bossDps = (s: number): number => B.bossAtk * powi(B.mobHpRate, s - 1) * (isRegionBoss(s) ? B.regionBossAtk : 1);
export const mobGold = (s: number): number => B.mobGold * powi(B.mobGoldRate, s - 1);
export const mobExp = (s: number): number => B.expBase + B.expPerStage * (s > B.expStageCap ? B.expStageCap : s);
export const jobOf = (level: number): number => (level < B.jobLevel[0] ? 0 : level < B.jobLevel[1] ? 1 : level < B.jobLevel[2] ? 2 : 3);
export const trainCost = (n: number): number => Math.floor(B.trainCost * powi(B.trainCostRate, n));
export const critCost = (n: number): number => Math.floor(B.critCost * powi(B.critCostRate, n));
/** 그 스테이지에서 떨어지는 장비 단계 */
export const tierOf = (s: number): number => Math.floor((s - 1) / 10) + 1;
/** KST 날짜 번호 (ms → 일) */
export const kstDay = (ms: number): number => Math.floor((ms + 9 * 3600_000) / 86_400_000);
