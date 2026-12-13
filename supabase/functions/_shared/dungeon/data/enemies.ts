/**
 * 요괴 표 (PRD 「요괴 (적)」 9종 + 방패 도깨비 대장 · 석상 요괴 · 도깨비불(보스가 부름)) 와 보스 표.
 * 거리 px, 시간 틱. 체력 기준: 졸개 = 기사 콤보 1번 (10+10+14 = 34). 둘이 하기는 엔진이 체력 ×1.5.
 * 장 데이터(chapters/)는 여기 kind 이름으로 요괴를 적는다.
 */
export type EnemyKind =
  | 'goblin' | 'thrower' | 'shield' | 'captain' | 'club' | 'winged' | 'undead' | 'caster' | 'slime' | 'shadow' | 'statueFoe' | 'wisp'
  | 'bigWisp' | 'rockGiant'
  // 규칙 19 (2026-12-13, 사용자: 같은 몹만 나온다): 있는 시트를 물들여 쓰는 변종 넷
  | 'rusher' | 'bomber' | 'wraith' | 'brute'
  // 3장부터의 보스 (대나무숲 구미호는 2장 다른 길)
  | 'gumiho' | 'mortar' | 'fireSnake' | 'imugi' | 'windYokai' | 'cloudYokai' | 'monkeyKing' | 'thunderRooster' | 'shadowBoss'
  | 'yokaiKing' | 'shadowDragon';

/** 요괴가 하는 것 (엔진 foes.ts 의 동작 갈래) */
export type EnemyAi = 'melee' | 'thrower' | 'club' | 'winged' | 'caster' | 'wisp' | 'rusher' | 'boss';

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
  /** 던지는 것 (thrower): 탄 종류 · 한 번에 몇 발 · 줄 간격 px (없으면 밤송이 한 발) — 불씨 도깨비 */
  shot?: { kind: 'rock' | 'efire' | 'eice'; n: number; spread: number };
  /** 가끔 사람 등 뒤로 순간 이동해 바로 휘두름 (푸른 망령): 간격 틱 · 등 뒤 거리 px */
  blink?: { every: number; dist: number };
  /** 휘두르기 대신 땅 내려치기 (큰 방망이 도깨비): 둘레 반지름 px 안 땅에 있는 사람은 넘어짐 (점프로 피함) */
  quake?: { radius: number };
}

const D = (o: EnemyDef) => o;
/**
 * 맞는 반 폭 (px, 규칙 7): 칼 · 화살 · 구슬 · 마법 · 함정이 닿는 가로 폭. 그림 몸통 (팔 · 무기 · 꼬리 뺀 서 있는 모습) 반 폭의 약 85 %.
 * 몸이 막히는 폭 (bw) 과 요괴 공격 사거리는 그대로 — 그림보다 좁은 bw 때문에 닿아 보여도 안 맞던 것만 고친다. 없으면 bw.
 */
export const HIT_W: Partial<Record<EnemyKind, number>> = {
  goblin: 24, thrower: 28, shield: 30, captain: 40, club: 35, winged: 44, undead: 26, caster: 39, slime: 41, shadow: 29, statueFoe: 26, wisp: 21,
  bigWisp: 72, rockGiant: 155, gumiho: 130, mortar: 66, fireSnake: 116, imugi: 104, windYokai: 83, cloudYokai: 126, monkeyKing: 91,
  thunderRooster: 101, shadowBoss: 102, yokaiKing: 74, shadowDragon: 145,
  rusher: 24, bomber: 28, wraith: 26, brute: 40,
};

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
  /** 돌진 도깨비 (졸개 시트, 붉게): 거리를 두다가 줄을 맞추면 잠깐 몸을 낮췄다 앞으로 들이받음 (넘어짐) — 돌진 뒤 빈틈이 큼. 줄을 바꾸거나 점프로 피함 */
  rusher: D({
    kind: 'rusher', name: '돌진 도깨비', ai: 'rusher', hp: 40, bw: 18, bd: 9, h: 110, walk10: 18, walkY10: 12, aggro: 380,
    atk: { reach: 320, wind: 34, recover: 64, dmg: 8, cd: 130 }, stun: 18, xp: 13, score: 160, heavy: false, ghost: false,
  }),
  /** 불씨 도깨비 (돌던지기 시트, 주황): 불씨 세 개를 부채꼴로 던짐 — 가운데 줄을 피하거나 점프 */
  bomber: D({
    kind: 'bomber', name: '불씨 도깨비', ai: 'thrower', hp: 36, bw: 18, bd: 9, h: 116, walk10: 14, walkY10: 12, aggro: 480,
    atk: { reach: 380, wind: 34, recover: 34, dmg: 7, cd: 170 }, stun: 18, xp: 16, score: 200, heavy: false, ghost: false,
    shot: { kind: 'efire', n: 3, spread: 34 },
  }),
  /** 푸른 망령 (망령 시트, 파랗게): 가끔 등 뒤로 순간 이동해 바로 휘두름, 쓰러져도 한 번 일어남 */
  wraith: D({
    kind: 'wraith', name: '푸른 망령', ai: 'melee', hp: 44, bw: 18, bd: 9, h: 118, walk10: 14, walkY10: 11, aggro: 340,
    atk: { reach: 70, wind: 28, recover: 36, dmg: 8, cd: 70 }, stun: 18, xp: 20, score: 240, heavy: false, ghost: false, undead: true, revivePct: 40,
    blink: { every: 300, dist: 96 },
  }),
  /** 큰 방망이 도깨비 (방망이 시트, 크게 · 검붉게): 땅 내려치기 (둘레가 넘어짐 — 점프) 와 잡기 */
  brute: D({
    kind: 'brute', name: '큰 방망이 도깨비', ai: 'club', hp: 220, bw: 28, bd: 13, h: 176, walk10: 10, walkY10: 8, aggro: 340,
    atk: { reach: 90, wind: 44, recover: 52, dmg: 14, cd: 96 }, stun: 8, xp: 60, score: 650, heavy: false, ghost: false, big: true,
    quake: { radius: 120 },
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
  // ---- 3장부터의 보스: 체력 = 그 장 목표 레벨 · 장비(KIT_AT_CHAPTER) 기사 콤보 × 콤보 수 (PRD 곡선 1장 18 · 2장 28 → 3장 32 · 4장 36 · 5장 36 · 6장 40 · 7장 42 · 8장 26 + 36),
  //      3장부터는 장 시간 3~5분에 맞추려고 그 약 3/4 로 줄임 (봇 보스전 기사 약 60~100초) ----
  /** 2장(대나무숲) 구미호: 사라졌다 등 뒤에서 할퀴기 · 여우불 세 갈래 · 달려들기 */
  gumiho: B('gumiho', '구미호', 850, 62, 18, 250, 18, 150, 5000),
  /** 3장(달나라) 방아 요괴: 방아 찧기 · 떡 굴리기 · 쿵쿵 · 절구 휘두르기 */
  mortar: B('mortar', '방아 요괴', 900, 66, 20, 280, 13, 260, 7000),
  /** 3장(동굴) 불뱀: 줄 불길 · 꼬리 휩쓸기 · 미끄러져 돌진, 30% 아래 불비늘 (앞 피해 절반) */
  fireSnake: B('fireSnake', '불뱀', 850, 70, 18, 250, 15, 260, 7000),
  /** 4장(용궁) 이무기: 중간 보스 장 */
  imugi: B('imugi', '이무기', 950, 72, 20, 300, 14, 420, 9000),
  /** 5장(초원) 바람 요괴: 회오리 바람 · 날리는 돌 · 두 번 돌진 */
  windYokai: B('windYokai', '바람 요괴', 1000, 70, 20, 270, 17, 480, 10000),
  /** 5장(구름 목장) 구름 요괴: 번개 세 줄기 · 우박 · 구름째 내려앉기 */
  cloudYokai: B('cloudYokai', '구름 요괴', 1000, 68, 20, 300, 12, 480, 10000),
  /** 6장(산속 사원) 손오공 요괴: 순간 이동 · 여의봉 내려찍기 · 여의봉 던지기 · 근두운 돌진 · 털 분신 */
  monkeyKing: B('monkeyKing', '손오공 요괴', 1050, 60, 18, 270, 18, 620, 12000),
  /** 6장(장터 지붕) 번개 닭 요괴: 번개 · 두 번 돌진 · 날개 휩쓸기 · 불꽃 깃털 */
  thunderRooster: B('thunderRooster', '번개 닭 요괴', 1050, 64, 18, 280, 17, 620, 12000),
  /** 7장(밤 골목) 그림자 요괴: 그림자 (성스러운 무기 · 메이스 ×1.5) */
  shadowBoss: B('shadowBoss', '그림자 요괴', 1250, 70, 20, 300, 15, 720, 14000, { shadow: true }),
  /** 8장(요괴 궁궐) 요괴 왕 → 쓰러지면 그림자 용 */
  yokaiKing: B('yokaiKing', '요괴 왕', 750, 66, 20, 320, 14, 500, 15000),
  /** 8장 2단계 그림자 용: 그림자 (성스러운 무기 · 메이스 ×1.5), 최종 보스 */
  shadowDragon: B('shadowDragon', '그림자 용', 1050, 80, 22, 330, 14, 900, 30000, { shadow: true }),
};

/** 보스 요괴 칸 (공격 숫자는 BOSSES 표가 씀) */
function B(kind: EnemyKind, name: string, hp: number, bw: number, bd: number, h: number, walk10: number, xp: number, score: number, more: Partial<EnemyDef> = {}): EnemyDef {
  return {
    kind, name, ai: 'boss', hp, bw, bd, h, walk10, walkY10: 11, aggro: 2000,
    atk: { reach: 130, wind: 60, recover: 60, dmg: 20, cd: 40 }, stun: 30, xp, score, heavy: true, ghost: false, big: true, ...more,
  };
}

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
  /** 돌진 도깨비: 들이받는 속도 (px/틱) · 틱 */
  rushSpeed: 9,
  rushT: 32,
  /** 푸른 망령: 사라진 뒤 나타나는 틱 · 나타난 뒤 휘두르기까지 (wind 에서 빼는 틱 — 클수록 빨리 휘두름) */
  blinkAt: 12,
  blinkEnd: 24,
} as const;

// ---------------- 보스 ----------------

/** 보스 기술 (bossStep 의 갈래) */
export type BossMove = 'charge' | 'slam' | 'throw' | 'stomp' | 'volley' | 'blink' | 'bolt' | 'breath' | 'gust' | 'sweep' | 'rain' | 'wall';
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
  /** 규칙 19: 이 단계에 들어서면 맨 먼저 쓰는 기술 (단계가 바뀐 것이 보이게) */
  opener?: BossMove;
  /** 규칙 19: 내려찍기를 이어서 몇 번 (사람을 따라 뛰며, 기본 1) */
  slamTimes?: number;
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
  /**
   * 3장부터의 기술 (쓰는 보스만 적는다):
   *  volley 탄 n발 (kind: efire 불 · eice 얼음 · rock 돌) — 줄은 기술을 시작할 때 사람이 있던 줄 (aimY) 기준.
   *         every 0 이면 한꺼번에 spread px 간격 부채꼴, 아니면 every 틱마다 aimY → +spread → -spread … 차례로. 낮게 날아와 점프로 넘음
   *  blink  out 틱 사라졌다가 노리는 사람 등 뒤 dist px 에 나타나 wind 틱 뒤 앞을 벰 (넘어짐)
   *  bolt   노리는 사람 둘레 n 자리 (boltSpots) 에 그림자 예고 warn 틱 → 번개 (점프로 못 피함 — 자리를 벗어나야)
   *  breath 사람 줄에서 화면 끝까지 줄 불길 (warn 틱 예고 뒤 len 틱, 점프로 넘거나 다른 줄로)
   *  gust   warn 틱 뒤 len 틱 동안 보스 앞 400px · 보스 줄 위아래 46px (foes.ts GUST_DY) 안의 사람을 push px/틱 으로 밀어냄 (막기는 절반) + dmg
   *  sweep  꼬리 · 날개 휩쓸기: 둘레 radius px 안 땅에 있는 사람은 넘어짐 (점프로 피함)
   */
  volley?: { wind: number; n: number; kind: 'efire' | 'eice' | 'rock'; speed: number; dmg: number; every: number; spread: number; gap: number };
  blink?: { out: number; dist: number; wind: number; reach: number; dmg: number; gap: number };
  bolt?: { n: number; warn: number; radius: number; dmg: number; gap: number };
  breath?: { warn: number; len: number; dmg: number; gap: number };
  gust?: { warn: number; len: number; push: number; dmg: number; gap: number };
  sweep?: { warn: number; radius: number; dmg: number; gap: number };
  /**
   * 규칙 19 기술:
   *  rain  화면 곳곳 n 자리 (rainSpots — 첫 자리는 노리는 사람) 에 그림자 예고 warn 틱 → 떨어짐 (점프로 못 피함, 자리를 벗어나야). look 은 화면 그림만 (돌 · 불 · 얼음 · 떡 · 털)
   *  wall  다섯 줄 가운데 한 줄 (시드 난수) 만 비우고 나머지 줄로 탄을 한꺼번에 — 빈 줄로 가거나 점프로 넘음
   */
  rain?: { n: number; warn: number; radius: number; dmg: number; gap: number; look: 'rock' | 'fire' | 'ice' | 'dark' };
  wall?: { wind: number; kind: 'efire' | 'eice' | 'rock'; speed: number; dmg: number; gap: number };
  /** 보스 연전: 쓰러지면 이 보스가 이어서 나온다 (장 클리어는 마지막 보스) */
  next?: EnemyKind;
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
      { fromPct: 50, moves: ['slam', 'charge', 'rain'], doubleCharge: true, summon: { e: 'wisp', n: 3, times: 1 }, opener: 'rain' },
    ],
    charge: { warn: 60, speed: 11, dmg: 16, gap: 60, dizzy: 0 },
    rain: { n: 3, warn: 70, radius: 64, dmg: 12, gap: 70, look: 'fire' },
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
      { fromPct: 50, moves: ['charge', 'slam', 'throw', 'stomp'], summon: { e: 'goblin', n: 2, times: 1 }, opener: 'throw' },
      { fromPct: 30, moves: ['charge', 'slam', 'throw', 'stomp'], armorFront: 50, pacePct: 70, opener: 'rain' },
    ],
    rain: { n: 3, warn: 72, radius: 60, dmg: 10, gap: 60, look: 'rock' },
    charge: { warn: 60, speed: 12, dmg: 20, gap: 40, dizzy: 120 },
    slam: { up: 18, warn: 60, gap: 60, radius: 130, dmg: 22 },
    throw: { wind: 40, speed: 7, dmg: 16, gap: 40 },
    stomp: { warn: 50, dmg: 8, gap: 50 },
    idle: 50, summonLen: 50, staggerPct: 8, staggerLen: 40, staggerCd: 60, summonLife: 0,
  },
};
/** 3장부터 보스 공통 (기술 숫자만 다르게) */
const BASE: Omit<BossDef, 'kind' | 'margin' | 'weakBackPct' | 'phases'> = {
  charge: { warn: 60, speed: 12, dmg: 18, gap: 50, dizzy: 0 },
  slam: { up: 18, warn: 60, gap: 60, radius: 130, dmg: 20 },
  throw: { wind: 40, speed: 7, dmg: 16, gap: 45 },
  stomp: { warn: 50, dmg: 8, gap: 50 },
  idle: 50, summonLen: 50, staggerPct: 8, staggerLen: 40, staggerCd: 60, summonLife: 480,
};
const boss = (o: Partial<BossDef> & Pick<BossDef, 'kind' | 'margin' | 'weakBackPct' | 'phases'>): BossDef => ({ ...BASE, ...o });

Object.assign(BOSSES, {
  /** 대나무숲 구미호: 사라졌다 등 뒤에서 할퀴기 · 여우불 세 갈래 · 달려들기 → 50% 여우불(도깨비불) 부르기 → 25% 빨라지고 두 번 달려듦 */
  gumiho: boss({
    kind: 'gumiho', margin: 150, weakBackPct: 120,
    phases: [
      { fromPct: 100, moves: ['blink', 'volley', 'charge'] },
      { fromPct: 50, moves: ['blink', 'wall', 'charge', 'blink', 'volley'], summon: { e: 'wisp', n: 3, times: 1 }, opener: 'wall' },
      { fromPct: 25, moves: ['blink', 'volley', 'charge'], doubleCharge: true, pacePct: 75, opener: 'rain' },
    ],
    wall: { wind: 44, kind: 'efire', speed: 7, dmg: 12, gap: 50 },
    rain: { n: 4, warn: 66, radius: 60, dmg: 11, gap: 55, look: 'fire' },
    charge: { warn: 50, speed: 13, dmg: 16, gap: 55, dizzy: 0 },
    volley: { wind: 36, n: 3, kind: 'efire', speed: 7, dmg: 12, every: 0, spread: 64, gap: 50 },
    blink: { out: 36, dist: 130, wind: 30, reach: 120, dmg: 16, gap: 60 },
  }),
  /** 달나라 방아 요괴 (보스방도 낮은 중력): 방아 찧기 · 떡 굴리기 · 쿵쿵 → 50% 절구 휘두르기 + 날개 요괴 2 → 30% 빨라짐 */
  mortar: boss({
    kind: 'mortar', margin: 160, weakBackPct: 150,
    phases: [
      { fromPct: 100, moves: ['slam', 'throw', 'rain', 'stomp'] },
      { fromPct: 50, moves: ['slam', 'sweep', 'throw', 'rain'], summon: { e: 'winged', n: 2, times: 1 }, opener: 'sweep' },
      { fromPct: 30, moves: ['slam', 'sweep', 'rain', 'throw', 'stomp'], pacePct: 75, slamTimes: 3 },
    ],
    slam: { up: 20, warn: 60, gap: 70, radius: 140, dmg: 20 },
    rain: { n: 5, warn: 65, radius: 60, dmg: 14, gap: 50, look: 'rock' },
    throw: { wind: 40, speed: 7, dmg: 16, gap: 45 },
    sweep: { warn: 45, radius: 210, dmg: 16, gap: 55 },
  }),
  /** 동굴 불뱀: 줄 불길 · 꼬리 휩쓸기 · 미끄러져 돌진 → 50% 불덩이 세 발 → 30% 불비늘 (앞 피해 절반) · 빨라짐 */
  fireSnake: boss({
    kind: 'fireSnake', margin: 170, weakBackPct: 150,
    phases: [
      { fromPct: 100, moves: ['breath', 'sweep', 'charge'] },
      { fromPct: 50, moves: ['breath', 'wall', 'sweep', 'charge', 'volley'], opener: 'wall' },
      { fromPct: 30, moves: ['breath', 'rain', 'sweep', 'charge', 'wall'], armorFront: 50, pacePct: 75, opener: 'rain' },
    ],
    wall: { wind: 44, kind: 'efire', speed: 7, dmg: 12, gap: 50 },
    rain: { n: 5, warn: 60, radius: 62, dmg: 14, gap: 50, look: 'fire' },
    charge: { warn: 55, speed: 12, dmg: 18, gap: 60, dizzy: 0 },
    breath: { warn: 55, len: 50, dmg: 18, gap: 55 },
    sweep: { warn: 45, radius: 220, dmg: 16, gap: 55 },
    volley: { wind: 30, n: 3, kind: 'efire', speed: 7, dmg: 12, every: 24, spread: 44, gap: 45 },
  }),
  /** 용궁 이무기 (중간 보스): 꼬리 휩쓸기 · 물덩이 굴리기 · 물줄기 → 50% 늪 요괴 2 + 돌진 → 25% 빨라짐 */
  imugi: boss({
    kind: 'imugi', margin: 170, weakBackPct: 130,
    phases: [
      { fromPct: 100, moves: ['sweep', 'throw', 'breath'] },
      { fromPct: 50, moves: ['sweep', 'charge', 'wall', 'throw', 'breath'], summon: { e: 'slime', n: 2, times: 1 }, opener: 'wall' },
      { fromPct: 25, moves: ['sweep', 'rain', 'charge', 'breath', 'wall'], pacePct: 70 },
    ],
    wall: { wind: 46, kind: 'eice', speed: 7, dmg: 12, gap: 50 },
    rain: { n: 5, warn: 62, radius: 62, dmg: 14, gap: 50, look: 'ice' },
    charge: { warn: 55, speed: 12, dmg: 18, gap: 60, dizzy: 90 },
    throw: { wind: 40, speed: 8, dmg: 16, gap: 45 },
    breath: { warn: 55, len: 50, dmg: 18, gap: 55 },
    sweep: { warn: 45, radius: 230, dmg: 16, gap: 55 },
  }),
  /** 초원 바람 요괴: 회오리 바람 · 돌진 · 날리는 돌 → 50% 두 번 돌진 + 날개 요괴 → 30% 꼬리 휩쓸기까지 빨라짐 */
  windYokai: boss({
    kind: 'windYokai', margin: 170, weakBackPct: 140,
    phases: [
      { fromPct: 100, moves: ['gust', 'charge', 'volley'] },
      { fromPct: 50, moves: ['gust', 'charge', 'wall', 'volley'], doubleCharge: true, summon: { e: 'winged', n: 2, times: 1 }, opener: 'gust' },
      { fromPct: 30, moves: ['gust', 'rain', 'charge', 'sweep', 'wall'], doubleCharge: true, pacePct: 75 },
    ],
    wall: { wind: 42, kind: 'rock', speed: 8, dmg: 12, gap: 45 },
    rain: { n: 5, warn: 60, radius: 62, dmg: 14, gap: 50, look: 'rock' },
    charge: { warn: 50, speed: 14, dmg: 18, gap: 50, dizzy: 0 },
    gust: { warn: 45, len: 80, push: 5, dmg: 10, gap: 40 },
    volley: { wind: 30, n: 4, kind: 'rock', speed: 8, dmg: 12, every: 22, spread: 44, gap: 45 },
    sweep: { warn: 45, radius: 220, dmg: 16, gap: 55 },
  }),
  /** 구름 목장 구름 요괴: 번개 세 줄기 · 구름째 내려앉기 · 우박 → 50% 날개 요괴 2 → 30% 빨라짐 */
  cloudYokai: boss({
    kind: 'cloudYokai', margin: 160, weakBackPct: 140,
    phases: [
      { fromPct: 100, moves: ['bolt', 'slam', 'volley'] },
      { fromPct: 50, moves: ['bolt', 'rain', 'slam', 'volley'], summon: { e: 'winged', n: 2, times: 1 }, opener: 'rain' },
      { fromPct: 30, moves: ['bolt', 'wall', 'slam', 'rain', 'bolt'], pacePct: 70, slamTimes: 2 },
    ],
    rain: { n: 6, warn: 62, radius: 58, dmg: 13, gap: 50, look: 'ice' },
    wall: { wind: 44, kind: 'eice', speed: 8, dmg: 11, gap: 45 },
    slam: { up: 18, warn: 60, gap: 60, radius: 140, dmg: 20 },
    bolt: { n: 3, warn: 60, radius: 70, dmg: 18, gap: 50 },
    volley: { wind: 30, n: 5, kind: 'eice', speed: 8, dmg: 10, every: 22, spread: 40, gap: 45 },
  }),
  /** 산속 사원 손오공 요괴: 순간 이동 베기 · 여의봉 내려찍기 · 여의봉 던지기 → 50% 근두운 두 번 돌진 + 털 분신 3 → 30% 돌갑옷 · 빨라짐 */
  monkeyKing: boss({
    kind: 'monkeyKing', margin: 150, weakBackPct: 140,
    phases: [
      { fromPct: 100, moves: ['blink', 'slam', 'throw'] },
      { fromPct: 50, moves: ['blink', 'charge', 'rain', 'slam', 'throw'], doubleCharge: true, summon: { e: 'goblin', n: 3, times: 1 }, opener: 'rain' },
      { fromPct: 30, moves: ['blink', 'slam', 'charge', 'rain', 'throw'], doubleCharge: true, armorFront: 60, pacePct: 70, slamTimes: 3, opener: 'blink' },
    ],
    rain: { n: 5, warn: 60, radius: 60, dmg: 14, gap: 50, look: 'rock' },
    charge: { warn: 50, speed: 14, dmg: 18, gap: 55, dizzy: 0 },
    slam: { up: 18, warn: 55, gap: 60, radius: 130, dmg: 20 },
    throw: { wind: 36, speed: 9, dmg: 16, gap: 45 },
    blink: { out: 30, dist: 130, wind: 26, reach: 130, dmg: 18, gap: 55 },
  }),
  /** 장터 지붕 번개 닭 요괴: 번개 · 돌진 · 날개 휩쓸기 → 50% 두 번 돌진 + 불꽃 깃털 + 날개 요괴 → 30% 빨라짐 */
  thunderRooster: boss({
    kind: 'thunderRooster', margin: 160, weakBackPct: 140,
    phases: [
      { fromPct: 100, moves: ['bolt', 'charge', 'sweep'] },
      { fromPct: 50, moves: ['bolt', 'charge', 'wall', 'sweep', 'volley'], doubleCharge: true, summon: { e: 'winged', n: 2, times: 1 }, opener: 'wall' },
      { fromPct: 30, moves: ['bolt', 'rain', 'charge', 'volley', 'sweep'], doubleCharge: true, pacePct: 70, opener: 'rain' },
    ],
    wall: { wind: 42, kind: 'efire', speed: 8, dmg: 12, gap: 45 },
    rain: { n: 5, warn: 58, radius: 60, dmg: 14, gap: 50, look: 'fire' },
    charge: { warn: 50, speed: 15, dmg: 18, gap: 50, dizzy: 0 },
    bolt: { n: 3, warn: 55, radius: 70, dmg: 18, gap: 50 },
    sweep: { warn: 40, radius: 220, dmg: 16, gap: 50 },
    volley: { wind: 30, n: 3, kind: 'efire', speed: 8, dmg: 12, every: 0, spread: 64, gap: 45 },
  }),
  /** 밤 골목 그림자 요괴: 그림자 넘기 · 어둠 구슬 · 휩쓸기 → 50% 망령 3 + 어둠 기둥 → 25% 그림자 갑옷 · 빨라짐 */
  shadowBoss: boss({
    kind: 'shadowBoss', margin: 160, weakBackPct: 130,
    phases: [
      { fromPct: 100, moves: ['blink', 'volley', 'sweep'] },
      { fromPct: 50, moves: ['blink', 'rain', 'bolt', 'volley', 'sweep'], summon: { e: 'wraith', n: 2, times: 1 }, opener: 'rain' },
      { fromPct: 25, moves: ['blink', 'wall', 'bolt', 'rain', 'sweep'], armorFront: 50, pacePct: 70, opener: 'blink' },
    ],
    rain: { n: 6, warn: 60, radius: 58, dmg: 14, gap: 50, look: 'dark' },
    wall: { wind: 42, kind: 'efire', speed: 8, dmg: 12, gap: 45 },
    volley: { wind: 34, n: 3, kind: 'efire', speed: 7, dmg: 10, every: 0, spread: 64, gap: 50 },
    blink: { out: 30, dist: 130, wind: 26, reach: 130, dmg: 16, gap: 55 },
    bolt: { n: 3, warn: 60, radius: 70, dmg: 18, gap: 50 },
    sweep: { warn: 40, radius: 220, dmg: 16, gap: 50 },
  }),
  /** 요괴 궁궐 요괴 왕: 돌진 · 내려찍기 · 땅 울리기 · 바위 → 50% 그림자 무사 2 + 불길 → 30% 돌갑옷 · 빨라짐 → 쓰러지면 그림자 용 */
  yokaiKing: boss({
    kind: 'yokaiKing', margin: 160, weakBackPct: 140, next: 'shadowDragon',
    phases: [
      { fromPct: 100, moves: ['charge', 'slam', 'stomp', 'throw'] },
      { fromPct: 50, moves: ['charge', 'slam', 'rain', 'breath', 'throw'], summon: { e: 'shadow', n: 2, times: 1 }, opener: 'stomp' },
      { fromPct: 30, moves: ['charge', 'slam', 'wall', 'breath', 'rain', 'stomp'], armorFront: 50, pacePct: 75, slamTimes: 2 },
    ],
    rain: { n: 6, warn: 60, radius: 60, dmg: 14, gap: 50, look: 'rock' },
    wall: { wind: 42, kind: 'rock', speed: 8, dmg: 12, gap: 45 },
    charge: { warn: 55, speed: 13, dmg: 18, gap: 55, dizzy: 100 },
    breath: { warn: 55, len: 50, dmg: 18, gap: 55 },
  }),
  /** 그림자 용 (최종): 불길 · 휩쓸기 · 번개 → 60% 어둠 구슬 · 돌진 + 망령 2 → 30% 두 번 돌진 · 빨라짐 */
  shadowDragon: boss({
    kind: 'shadowDragon', margin: 180, weakBackPct: 130,
    phases: [
      { fromPct: 100, moves: ['breath', 'sweep', 'bolt'] },
      { fromPct: 60, moves: ['breath', 'wall', 'bolt', 'sweep', 'charge', 'volley'], summon: { e: 'wraith', n: 2, times: 1 }, opener: 'wall' },
      { fromPct: 30, moves: ['breath', 'rain', 'bolt', 'wall', 'sweep', 'charge'], doubleCharge: true, pacePct: 65, opener: 'rain' },
    ],
    wall: { wind: 44, kind: 'efire', speed: 8, dmg: 11, gap: 50 },
    rain: { n: 5, warn: 62, radius: 58, dmg: 12, gap: 55, look: 'dark' },
    charge: { warn: 55, speed: 13, dmg: 18, gap: 55, dizzy: 0 },
    breath: { warn: 55, len: 55, dmg: 20, gap: 55 },
    sweep: { warn: 42, radius: 240, dmg: 18, gap: 50 },
    bolt: { n: 4, warn: 60, radius: 70, dmg: 18, gap: 50 },
    volley: { wind: 34, n: 3, kind: 'efire', speed: 7, dmg: 12, every: 0, spread: 64, gap: 50 },
  }),
} satisfies Partial<Record<EnemyKind, BossDef>>);

/** 번개 자리 (가운데 aimX/aimY 에서 px 만큼) — 화면이 예고 그림자를 그릴 때도 foes.ts boltSpots 로 같은 자리 */
export const BOLT_OFF: readonly (readonly [number, number])[] = [[0, 0], [-180, -30], [180, 30], [-90, 45], [90, -45], [-270, 0], [270, 0]];

/** 굴러오는 바위 (보스) — 높이 */
export const BOULDER = { z: 0, h: 44, life: 400 } as const;
export const isBossKind = (k: EnemyKind) => !!BOSSES[k];
