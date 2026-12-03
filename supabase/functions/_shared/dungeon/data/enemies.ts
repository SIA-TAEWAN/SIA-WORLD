/**
 * 요괴 표 (PRD 「요괴 (적)」 9종 + 방패 도깨비 대장 · 석상 요괴 · 도깨비불(보스가 부름)) 와 보스 표.
 * 거리 px, 시간 틱. 체력 기준: 졸개 = 기사 콤보 1번 (10+10+14 = 34). 둘이 하기는 엔진이 체력 ×1.5.
 * 장 데이터(chapters/)는 여기 kind 이름으로 요괴를 적는다.
 */
export type EnemyKind =
  | 'goblin' | 'thrower' | 'shield' | 'captain' | 'club' | 'winged' | 'undead' | 'caster' | 'slime' | 'shadow' | 'statueFoe' | 'wisp'
  | 'bigWisp' | 'rockGiant';

/** 요괴가 하는 것 (엔진 foes.ts 의 동작 갈래) */
export type EnemyAi = 'melee' | 'thrower' | 'club' | 'winged' | 'caster' | 'wisp' | 'boss';

export interface EnemyDef {
  kind: EnemyKind;
  name: string;
  ai: EnemyAi;
  hp: number;
  /** 몸 칸 반 폭 (px): 가로 · 깊이 */
  bw: number;
  bd: number;
  /** 키 (px) — 점프로 넘기 · 맞는 높이 */
  h: number;
  /** 걷기 (px/틱 × 10) */
  walk10: number;
  walkY10: number;
  /** 알아보는 범위 (px, 가로) */
  aggro: number;
  /** 공격: 닿는 거리 · 준비 · 거두기 · 피해 · 다음 공격까지 */
  atk: { reach: number; wind: number; recover: number; dmg: number; cd: number };
  /** 맞으면 굳는 틱 (0 = 안 굳음) */
  stun: number;
  xp: number;
  score: number;
  /** 밀리지 않음 (사람이 밀려남) */
  heavy: boolean;
  /** 몸 칸이 없음 (떠다니는 것) */
  ghost: boolean;
  /** 큰 요괴: 승강대 밖으로 밀려 떨어지지 않음 */
  big?: boolean;
  /** 앞에서 오는 평타 · 던지는 것을 막음 (방패 도깨비 · 그림자 무사). 점프 공격 · 내려찍기 · 메가크래시 · 주문 · 뒤에서는 맞음 */
  guardFront?: boolean;
  /** 막은 뒤 반격 (그림자 무사): 준비 틱 */
  counter?: number;
  /** 망령류 (해골 · 유령) — 언데드 없애기 · 성스러운 무기 · 성스러운 메이스 */
  undead?: boolean;
  /** 그림자 요괴 — 성스러운 무기 · 메이스 ×1.5, 언데드 없애기 큰 피해 */
  shadow?: boolean;
  /** 쓰러져도 한 번 일어남 (체력 %) */
  revivePct?: number;
  /** 맞으면 갈라짐 (늪 요괴): 갈라지는 체력 % 지점들, 조각 체력 % */
  split?: { at: readonly number[]; piecePct: number };
  /** 등 뒤에서 치면 피해 ×% (석상 요괴) */
  backPct?: number;
  /** 대장: 쓰러지면 같은 무리 남은 졸개가 도망 (경험치 없음) */
  leader?: boolean;
}

const D = (o: EnemyDef) => o;
export const ENEMIES: Record<EnemyKind, EnemyDef> = {
  goblin: D({
    kind: 'goblin', name: '도깨비 졸개', ai: 'melee', hp: 34, bw: 18, bd: 9, h: 110, walk10: 17, walkY10: 12, aggro: 300,
    atk: { reach: 64, wind: 22, recover: 34, dmg: 6, cd: 56 }, stun: 18, xp: 9, score: 100, heavy: false, ghost: false,
  }),
  thrower: D({
    kind: 'thrower', name: '돌던지기 도깨비', ai: 'thrower', hp: 30, bw: 18, bd: 9, h: 116, walk10: 15, walkY10: 12, aggro: 460,
    atk: { reach: 360, wind: 26, recover: 30, dmg: 8, cd: 130 }, stun: 18, xp: 13, score: 150, heavy: false, ghost: false,
  }),
  /** 방패 도깨비 = 기사 콤보 2번. 앞을 막는다 — 점프 공격 · 뒤에서 · 공격하는 틈에 */
  shield: D({
    kind: 'shield', name: '방패 도깨비', ai: 'melee', hp: 68, bw: 20, bd: 10, h: 124, walk10: 13, walkY10: 10, aggro: 320,
    atk: { reach: 72, wind: 28, recover: 40, dmg: 9, cd: 70 }, stun: 16, xp: 20, score: 220, heavy: false, ghost: false, big: true, guardFront: true,
  }),
  /** 방패 도깨비 대장 (체력 ×2, 깃발) — 쓰러뜨리면 같은 무리 남은 졸개는 도망 */
  captain: D({
    kind: 'captain', name: '방패 도깨비 대장', ai: 'melee', hp: 136, bw: 24, bd: 11, h: 150, walk10: 13, walkY10: 10, aggro: 360,
    atk: { reach: 80, wind: 26, recover: 40, dmg: 12, cd: 64 }, stun: 14, xp: 50, score: 600, heavy: false, ghost: false, big: true, guardFront: true, leader: true,
  }),
  /** 방망이 도깨비 = 콤보 5번, 느리고 단단함, 잡아 던지기 (연타로 빠져나옴) */
  club: D({
    kind: 'club', name: '방망이 도깨비', ai: 'club', hp: 170, bw: 26, bd: 12, h: 150, walk10: 11, walkY10: 9, aggro: 340,
    atk: { reach: 84, wind: 34, recover: 46, dmg: 14, cd: 80 }, stun: 10, xp: 45, score: 500, heavy: false, ghost: false,
  }),
  /** 날개 요괴: 하늘에 떠 있다가 내려와 할퀴기 — 떠 있을 때는 점프 공격으로 */
  winged: D({
    kind: 'winged', name: '날개 요괴', ai: 'winged', hp: 40, bw: 18, bd: 9, h: 90, walk10: 22, walkY10: 15, aggro: 420,
    atk: { reach: 40, wind: 20, recover: 50, dmg: 8, cd: 100 }, stun: 18, xp: 16, score: 200, heavy: false, ghost: true,
  }),
  /** 망령: 쓰러져도 한 번 일어남, 언데드 없애기에 약함 */
  undead: D({
    kind: 'undead', name: '망령', ai: 'melee', hp: 40, bw: 18, bd: 9, h: 118, walk10: 15, walkY10: 11, aggro: 300,
    atk: { reach: 70, wind: 24, recover: 36, dmg: 8, cd: 60 }, stun: 18, xp: 16, score: 200, heavy: false, ghost: false, undead: true, revivePct: 50,
  }),
  /** 요술 요괴: 순간 이동, 불 · 얼음 주문 */
  caster: D({
    kind: 'caster', name: '요술 요괴', ai: 'caster', hp: 46, bw: 18, bd: 9, h: 124, walk10: 14, walkY10: 12, aggro: 520,
    atk: { reach: 420, wind: 30, recover: 34, dmg: 11, cd: 150 }, stun: 18, xp: 22, score: 260, heavy: false, ghost: false,
  }),
  /** 늪 요괴: 때리면 갈라짐 (조각은 점수 · 경험치 · 금화 · 저주 처치 수 없음) */
  slime: D({
    kind: 'slime', name: '늪 요괴', ai: 'melee', hp: 70, bw: 22, bd: 10, h: 80, walk10: 11, walkY10: 9, aggro: 300,
    atk: { reach: 56, wind: 26, recover: 36, dmg: 8, cd: 70 }, stun: 14, xp: 20, score: 240, heavy: false, ghost: false, split: { at: [66, 33], piecePct: 20 },
  }),
  /** 그림자 무사: 막기 · 반격, 중간 보스급 */
  shadow: D({
    kind: 'shadow', name: '그림자 무사', ai: 'melee', hp: 150, bw: 22, bd: 10, h: 140, walk10: 16, walkY10: 12, aggro: 380,
    atk: { reach: 84, wind: 22, recover: 34, dmg: 13, cd: 60 }, stun: 12, xp: 50, score: 600, heavy: false, ghost: false, big: true, guardFront: true, counter: 10, shadow: true,
  }),
  /** 깨어나는 석상 요괴: 다가가거나 치면 깨어남, 느리고 단단함, 뒤에서 치면 큰 피해. 쓰러지면 진짜 석상이 남는다 */
  statueFoe: D({
    kind: 'statueFoe', name: '석상 요괴', ai: 'melee', hp: 140, bw: 22, bd: 11, h: 130, walk10: 8, walkY10: 7, aggro: 90,
    atk: { reach: 76, wind: 40, recover: 50, dmg: 14, cd: 90 }, stun: 6, xp: 40, score: 400, heavy: true, ghost: false, big: true, backPct: 200,
  }),
  wisp: D({
    kind: 'wisp', name: '도깨비불', ai: 'wisp', hp: 1, bw: 14, bd: 8, h: 60, walk10: 9, walkY10: 7, aggro: 2000,
    atk: { reach: 30, wind: 0, recover: 40, dmg: 6, cd: 40 }, stun: 0, xp: 0, score: 0, heavy: false, ghost: true,
  }),
  bigWisp: D({
    kind: 'bigWisp', name: '큰 도깨비불', ai: 'boss', hp: 650, bw: 58, bd: 18, h: 260, walk10: 16, walkY10: 12, aggro: 2000,
    atk: { reach: 120, wind: 60, recover: 60, dmg: 18, cd: 40 }, stun: 30, xp: 70, score: 3000, heavy: true, ghost: false, big: true,
  }),
  /** 바위 거인 = 기사 콤보 약 28번 (34 × 28 ≈ 950) */
  rockGiant: D({
    kind: 'rockGiant', name: '바위 거인', ai: 'boss', hp: 950, bw: 64, bd: 20, h: 290, walk10: 13, walkY10: 10, aggro: 2000,
    atk: { reach: 130, wind: 60, recover: 60, dmg: 20, cd: 40 }, stun: 30, xp: 150, score: 5000, heavy: true, ghost: false, big: true,
  }),
};

/** 돌(밤송이) — 낮게 날아온다: 점프로 넘는다 */
export const ROCK = { speed: 6, z: 34, h: 26, life: 200 } as const;

/** 동작별 숫자 (방망이 잡기 · 날개 급강하 · 요술 순간 이동 · 갈라짐 · 도망) */
export const FOE = {
  /** 방망이 도깨비: 잡기 준비 · 붙잡는 틱 (지나면 던짐) · 빠져나오는 데 누를 횟수 · 던질 때 피해 · 잡을 수 있는 거리 */
  grabWind: 26,
  grabHold: 110,
  grabPresses: 8,
  grabDmg: 16,
  grabReach: 70,
  /** 날개 요괴: 떠 있는 높이 · 급강하 틱 · 다시 오르는 틱 */
  hoverZ: 130,
  swoopT: 34,
  riseT: 40,
  /** 요술 요괴: 순간 이동 간격 · 얼음에 맞으면 굳는 틱 · 불 · 얼음 탄 속도 */
  teleEvery: 260,
  iceStun: 50,
  spellSpeed: 7,
  /** 망령: 다시 일어나기 전 누워 있는 틱 */
  reviveDown: 100,
  /** 도망: 이 속도로 화면 밖으로 */
  fleeSpeed10: 40,
  /** 다락에서 떨어지는 요괴: 높이 · 내릴 때 깔린 사람 피해 */
  dropZ: 320,
  dropDmg: 6,
} as const;

// ---------------- 보스 ----------------

/** 보스 기술 (bossStep 의 갈래) */
export type BossMove = 'charge' | 'slam' | 'throw' | 'stomp';
export interface BossPhase {
  /** 체력이 이 % 이하일 때부터 (첫 단계는 100) */
  fromPct: number;
  /** 기술 순서 (패턴마다 다음 것) */
  moves: readonly BossMove[];
  /** 돌진을 두 번 이어서 */
  doubleCharge?: boolean;
  /** 졸개 부르기: 종류 · 수 · 이 단계에서 몇 번까지 (부른 것은 점수 · 경험치 · 저주 처치 수 없음) */
  summon?: { e: EnemyKind; n: number; times: number };
  /** 앞쪽 피해 % (돌갑옷 50 = 절반, 번개 · 화염구 · 대폭발은 무시) */
  armorFront?: number;
  /** 빠르게: 예고 · 빈틈 틱 × % */
  pacePct?: number;
}
export interface BossDef {
  kind: EnemyKind;
  /** 그림이 화면 가장자리에서 잘리지 않게 몸 가운데가 화면 끝에서 떨어질 거리 (px) */
  margin: number;
  /** 등 뒤에서 치면 피해 ×% (100 = 약점 없음) */
  weakBackPct: number;
  phases: readonly BossPhase[];
  /** 돌진: 예고 · 속도 (px/틱) · 피해 · 끝난 뒤 빈틈 · 벽에 부딪히면 어지러움 (0 = 없음) */
  charge: { warn: number; speed: number; dmg: number; gap: number; dizzy: number };
  /** 내려찍기: 뛰어오름 · 그림자 예고 · 빈틈 · 반지름 · 피해 */
  slam: { up: number; warn: number; gap: number; radius: number; dmg: number };
  /** 바위 던지기: 준비 · 굴러가는 속도 · 피해 · 빈틈 */
  throw: { wind: number; speed: number; dmg: number; gap: number };
  /** 땅 울리기: 예고 · 피해 (점프 중이 아니면 넘어짐) · 빈틈 */
  stomp: { warn: number; dmg: number; gap: number };
  /** 패턴 사이 걷기 · 부르기 동작 */
  idle: number;
  summonLen: number;
  /** 피해가 최대 체력의 이 % 쌓일 때마다 한 번 굳음, 일어난 뒤 이 틱은 다시 굳지 않음 */
  staggerPct: number;
  staggerLen: number;
  staggerCd: number;
  /** 부른 도깨비불이 스스로 꺼지는 틱 */
  summonLife: number;
}

export const BOSSES: Partial<Record<EnemyKind, BossDef>> = {
  /** 1장 큰 도깨비불: 배치기 돌진 · 쿵 내려찍기, 50% 아래 도깨비불 3개 (두 번까지) + 돌진 두 번 */
  bigWisp: {
    kind: 'bigWisp', margin: 150, weakBackPct: 100,
    phases: [
      { fromPct: 100, moves: ['slam', 'charge'] },
      { fromPct: 50, moves: ['slam', 'charge'], doubleCharge: true, summon: { e: 'wisp', n: 3, times: 2 } },
    ],
    charge: { warn: 60, speed: 11, dmg: 16, gap: 60, dizzy: 0 },
    slam: { up: 20, warn: 60, gap: 90, radius: 120, dmg: 20 },
    throw: { wind: 40, speed: 7, dmg: 14, gap: 50 },
    stomp: { warn: 50, dmg: 8, gap: 60 },
    idle: 50, summonLen: 50, staggerPct: 8, staggerLen: 40, staggerCd: 60, summonLife: 480,
  },
  /** 2장 바위 거인: 등 뒤 약점 ×1.5. 주먹 내려찍기 · 바위 던지기 · 땅 울리기 → 50% 돌진(벽에 부딪히면 2초 어지러움) + 졸개 2 한 번 → 30% 돌갑옷 (앞 피해 절반, 빨라짐) */
  rockGiant: {
    kind: 'rockGiant', margin: 160, weakBackPct: 150,
    phases: [
      { fromPct: 100, moves: ['slam', 'throw', 'stomp'] },
      { fromPct: 50, moves: ['charge', 'slam', 'throw', 'stomp'], summon: { e: 'goblin', n: 2, times: 1 } },
      { fromPct: 30, moves: ['charge', 'slam', 'throw', 'stomp'], armorFront: 50, pacePct: 70 },
    ],
    charge: { warn: 60, speed: 12, dmg: 20, gap: 40, dizzy: 120 },
    slam: { up: 18, warn: 60, gap: 60, radius: 130, dmg: 22 },
    throw: { wind: 40, speed: 7, dmg: 16, gap: 40 },
    stomp: { warn: 50, dmg: 8, gap: 50 },
    idle: 50, summonLen: 50, staggerPct: 8, staggerLen: 40, staggerCd: 60, summonLife: 0,
  },
};
/** 굴러오는 바위 (보스) — 높이 */
export const BOULDER = { z: 0, h: 44, life: 400 } as const;
export const isBossKind = (k: EnemyKind) => !!BOSSES[k];
