/**
 * 시아공성전 데이터 — 영웅 13 · 요괴 9 · 보스 12 · 성 · 기운 단지 · 천둥 북 · 36판 · 판 밖 경제(ECON).
 * 수치는 전부 정수. 시간은 틱(20틱 = 1초), 거리는 px(시뮬 안에서는 SUB=16 배 정수 단위), 속도는 px/초.
 * 이 파일의 수치를 바꿔 같은 입력이 다른 결과를 내면 SIEGE_RULES 를 올리고 SQL 의 판본 번호도 같이 올린다.
 */

/** 규칙 판본. 결과가 바뀌는 변경마다 +1 (SQL `_siege_const` 의 rules 와 같이) */
export const SIEGE_RULES = 3;
/**
 * 옛 판본 가운데 '새 설정 칸(skills · bans · endless · daily)이 없는 판은 지금 판본과 같은 결과'인 것.
 * 판본 2 는 기능만 더했다 (필살기 선택 · 밴 · 무한 방어 · 오늘의 도전) — 옛 숫자 · 틱 순서는 그대로라
 * 배포 순간 진행 중이던 판본 1 판도 siege-finish 가 받아 준다 (games/siege/tests/compat.test.ts 가 대조).
 * 옛 숫자를 바꾸는 판본부터는 이 목록을 비운다.
 * 판본 3 은 9~12지역 판 세기(STAGE_POW)를 바꿨다 → 옛 판은 결과가 달라질 수 있어 비웠다.
 */
export const SIEGE_RULES_COMPAT: readonly number[] = [];

// ─── 시간 · 길 ──────────────────────────────────────────────

export const TPS = 20;
/** 1 px = 16 시뮬 단위 */
export const SUB = 16;
/** 길 전체 길이 (px). 화면 비율과 상관없이 같다 */
export const LANE_PX = 2400;
/** 성 앞 (px): 왼쪽 성은 0..200, 오른쪽 성은 2200..2400. 유닛은 이 사이(2000px)를 오간다 */
export const CASTLE_FRONT_PX: readonly [number, number] = [200, 2200];
/** 본 경기 3:00 */
export const MATCH_TICKS = 3600;
/** 연장 1:00 */
export const OVERTIME_TICKS = 1200;
/** 판이 끝나는 가장 늦은 틱 (4:00) — 이 틱 이후의 입력은 거절 */
export const END_TICKS = MATCH_TICKS + OVERTIME_TICKS;
/** ★★★ 조건: 이 틱 안에 승리 (2:00) */
export const STAR3_TICKS = 2400;
/** 보스 성: 보스가 나오는 틱 (1:30) */
export const BOSS_OUT_TICK = 1800;
/** 필드 위 한쪽 유닛 수 한도 (영웅) */
export const FIELD_CAP = 20;
/** 요괴 쪽 한도 (보스 · 보스가 부른 졸개는 한도와 상관없이 나온다) */
export const FOE_CAP = 24;
/** 입력 목록 최대 길이 */
export const MAX_INPUTS = 6000;
/** 유닛이 자기 바로 뒤(겹친 정도)까지는 앞으로 친다 (px) */
export const BACK_PX = 8;

// ─── 기운 · 단지 · 북 · 성 ───────────────────────────────────

/** 기운은 시뮬 안에서 1/1000 단위 정수 (화면 표시 = floor(energy / 1000)) */
export const MILLI = 1000;
export const ENERGY = {
  /** 시작 기운 (밀리) */
  start: 50_000,
  /** 연장전 차오름 배수 */
  overtimeMul: 2,
} as const;

/** 기운 단지 5단계: 틱당 차오름(밀리) · 최대치 · 다음 단계로 올리는 값(기운, 마지막은 0) */
export const JAR: readonly { regen: number; max: number; cost: number }[] = [
  { regen: 200, max: 120_000, cost: 40 }, // 4.0/초
  { regen: 240, max: 160_000, cost: 60 }, // 4.8/초
  { regen: 280, max: 200_000, cost: 80 }, // 5.6/초
  { regen: 320, max: 250_000, cost: 100 }, // 6.4/초
  { regen: 360, max: 300_000, cost: 0 }, // 7.2/초
];

/** 천둥 북: 게이지 틱 · 내 성 앞에서 닿는 거리(px) · 피해 · 밀어내기(px) · 기절 틱 · 보스 피해 비율(%) */
export const DRUM = { ticks: 800, range: 600, dmg: 150, knock: 200, stun: 30, bossPct: 50 } as const;

/** 성 필살기 (출전 전에 하나 고른다, 없으면 천둥 북). 게이지는 모두 DRUM.ticks × charge % */
export type SkillId = 'drum' | 'bell' | 'horn';
export const SKILL_IDS: readonly SkillId[] = ['drum', 'bell', 'horn'];
/** 얼음 종: 내 성 앞 range px 안의 적을 stun 틱 얼리고(보스는 절반) 그 뒤 slow 틱 느리게 (피해 · 밀어내기 없음) */
export const BELL = { range: 1000, stun: 80, slow: 300, charge: 85 } as const;
/** 보급 나팔: 기운 energy 를 바로 채우고(단지 최대까지) haste 틱 동안 재사용 대기가 두 배로 빨리 준다 */
export const HORN = { energy: 35, haste: 200, charge: 110 } as const;
export const SKILLS: Readonly<Record<SkillId, { id: SkillId; name: string; icon: string; desc: string; charge: number }>> = {
  drum: { id: 'drum', name: '천둥 북', icon: '🥁', desc: '내 성 앞 적을 한꺼번에 때리고 멀리 밀어내요', charge: 100 },
  bell: { id: 'bell', name: '얼음 종', icon: '🔔', desc: '내 성 앞 넓은 곳의 적을 잠깐 얼리고 한동안 느리게 해요', charge: BELL.charge },
  horn: { id: 'horn', name: '보급 나팔', icon: '📯', desc: '기운을 바로 채우고 잠깐 영웅을 더 빨리 다시 불러요', charge: HORN.charge },
};
export const isSkill = (v: unknown): v is SkillId => v === 'drum' || v === 'bell' || v === 'horn';

/** 성: 체력 · 화살(틱 간격, 사거리 px, 피해) · 연장전 성 피해 배수(분수) */
export const CASTLE = {
  hp: 2000,
  arrowEvery: 20,
  arrowRange: 380,
  arrowDmg: 14,
  overtimeNum: 3,
  overtimeDen: 2,
} as const;

// ─── 유닛 ────────────────────────────────────────────────────

export type BossAbility =
  | { kind: 'stomp'; every: number; dmg: number; radius: number; knock: number }
  | { kind: 'summon'; every: number; foe: string; n: number }
  | { kind: 'harden'; maxPct: number }
  | { kind: 'blink'; every: number; dist: number }
  | { kind: 'freeze'; every: number; radius: number; stun: number }
  | { kind: 'burn'; every: number; dmg: number; radius: number }
  | { kind: 'shield' };

/** 영웅 · 요괴 · 보스 공통 수치 (1레벨 · 기본 세기) */
export interface UnitSpec {
  id: string;
  name: string;
  desc: string;
  hp: number;
  atk: number;
  /** 공격 간격 (틱) */
  atkCd: number;
  /** 사거리 (px). 100 이상이면 원거리 */
  range: number;
  /** 이동 속도 (px/초) */
  speed: number;
  /** 하늘 유닛 (근접 공격을 받지 않는다) */
  air?: boolean;
  /** 하늘 유닛을 칠 수 있다 (원거리는 기본 true, lob 은 false) */
  hitsAir?: boolean;
  /** 죽였을 때 상대 쪽이 얻는 기운 */
  bounty: number;
  /** 밀려나는 비율 % (기본 100, 무거우면 작다) */
  weight?: number;
  // ── 특수 ──
  /** 한 번에 나오는 수 (쥐 3) */
  count?: number;
  /** 떨어진 곳 주변 반지름 px (토끼), 주변은 60 % 피해, 땅만 */
  splash?: number;
  /** 바로 옆(40px) 다른 적 몇까지 절반 피해 (호랑이) */
  cleave?: number;
  /** 사거리 안 일직선 모두 (용) — 방패 무시, 하늘 포함 */
  beam?: boolean;
  /** 독 (뱀): 0.5초마다 (1 + 최대 체력의 1.2 %) × 겹(맞을 때마다 +1, 최대 2, 보스는 한 겹 10 까지), 4초. 성은 0.5초마다 5 */
  poison?: boolean;
  /** 돌격 속도 px/초 (말): 쥐 · 개 · 원거리 · 보스 말고는 지나친다. 첫 공격 3배 */
  dash?: number;
  /** 치유 (양): 40틱마다 150px 안 아군 회복량 */
  heal?: number;
  /** 공격이 감속을 건다 (양): 40틱 동안 이동 절반 · 공격 3/4 */
  slow?: boolean;
  /** 도약 (원숭이): 앞줄을 뛰어넘어 뒤쪽 원거리에게 (내려앉은 첫 공격 2배). 140px 안 하늘을 뛰어올라 친다. 하늘 · 원거리에 2배 */
  leap?: boolean;
  /** 성에 주는 피해 (돼지) — 성이 사거리에 있으면 성부터 */
  castleAtk?: number;
  /** 밀어내기 px (개) */
  knock?: number;
  /** 내 성 앞 700px 안에서 공격 1.5배 · 받는 피해 80 % (개) */
  home?: boolean;
  /** 이 거리 안에서 체력이 가장 적은 적에게 달려든다 (고양이) */
  hunt?: number;
  /** 하늘만 노리고 땅 유닛 위로 날아 지나간다 (닭) */
  onlyAir?: boolean;
  /** 유닛을 상대하지 않고 지나쳐 성만 친다 (돼지) */
  siege?: boolean;
  /** 돌격을 막는다 (쥐 · 개): 부딪힌 말은 2초 넘어진다 */
  stopsDash?: boolean;
  /** 근접 공격으로 받는 피해 감소 % (소) */
  armor?: number;
  /** 받는 피해 감소 % (수문장 · 보스) — 광선 · 독 · 북 · 보스 능력은 무시 */
  shield?: number;
  /** 쓰러지면 반 체력으로 되살아나는 횟수 (해골) */
  revive?: number;
  /** 무적으로 지나가는 주기 [보이는 틱, 무적 틱] (원혼) */
  ghost?: readonly [number, number];
  /** 땅속 주기 [나온 틱, 숨은 틱] (죽순) */
  burrow?: readonly [number, number];
  /** 10틱마다 체력 회복 (물귀신) */
  regen?: number;
  /** 보스 능력 */
  ability?: BossAbility;
}

export type HeroRole = 'front' | 'back' | 'flank';

export interface HeroDef extends UnitSpec {
  /** 기운 비용 */
  cost: number;
  /** 다시 쓰는 대기 (틱) */
  cd: number;
  role: HeroRole;
  roleName: string;
  /** 강한 상대 · 약한 상대 (도감 · AI 상성) */
  strong: readonly string[];
  weak: readonly string[];
  /** 해금: 'start' | 지역 번호(그 지역 보스 클리어) | 'cat'(공용 고양이 구매) */
  unlock: 'start' | number | 'cat';
}

export const HEROES: readonly HeroDef[] = [
  {
    id: 'rat', name: '쥐', role: 'front', roleName: '물량', desc: '싸고 빠르게 3마리씩 나와요. 말의 돌격을 막아요',
    cost: 30, cd: 60, hp: 65, atk: 9, atkCd: 16, range: 30, speed: 112, bounty: 4, count: 3, stopsDash: true,
    strong: ['horse'], weak: ['rabbit'], unlock: 'start',
  },
  {
    id: 'ox', name: '소', role: 'front', roleName: '탱커', desc: '체력이 아주 높고 느려요. 근접 공격 피해를 반으로 줄여 앞줄을 버텨요',
    cost: 55, cd: 160, hp: 660, atk: 20, atkCd: 28, range: 35, speed: 54, bounty: 22, weight: 40, armor: 50,
    strong: ['tiger'], weak: ['snake'], unlock: 'start',
  },
  {
    id: 'tiger', name: '호랑이', role: 'front', roleName: '근접 딜러', desc: '강한 발톱으로 가까운 적을 크게 베고, 바로 옆 적까지 할퀴어요',
    cost: 45, cd: 120, hp: 250, atk: 36, atkCd: 20, range: 35, speed: 90, bounty: 18, cleave: 2,
    strong: ['rat', 'monkey'], weak: ['ox'], unlock: 'start',
  },
  {
    id: 'rabbit', name: '토끼', role: 'back', roleName: '범위 원거리', desc: '달떡을 던져 떨어진 곳 주변에 피해를 줘요 (하늘은 못 맞혀요)',
    cost: 40, cd: 100, hp: 120, atk: 24, atkCd: 32, range: 220, speed: 75, bounty: 16, splash: 70, hitsAir: false,
    strong: ['rat'], weak: ['horse'], unlock: 'start',
  },
  {
    id: 'dragon', name: '용', role: 'back', roleName: '관통 원거리', desc: '일직선의 적을 모두 맞히는 광선. 하늘도 맞혀요',
    cost: 75, cd: 240, hp: 190, atk: 30, atkCd: 40, range: 240, speed: 60, bounty: 28, beam: true,
    strong: ['rooster'], weak: ['monkey'], unlock: 'start',
  },
  {
    id: 'snake', name: '뱀', role: 'back', roleName: '독', desc: '독으로 시간에 걸쳐 피해를 줘요. 단단한 적과 성에 강해요',
    cost: 45, cd: 100, hp: 130, atk: 6, atkCd: 24, range: 170, speed: 75, bounty: 16, poison: true,
    strong: ['ox'], weak: ['rat'], unlock: 'start',
  },
  {
    id: 'horse', name: '말', role: 'flank', roleName: '돌격', desc: '빠르게 달려가 원거리 영웅부터 노려요. 첫 공격이 세 배',
    cost: 50, cd: 120, hp: 260, atk: 34, atkCd: 20, range: 35, speed: 90, dash: 172, bounty: 20,
    strong: ['rabbit', 'dragon'], weak: ['rat', 'dog'], unlock: 1,
  },
  {
    id: 'sheep', name: '양', role: 'back', roleName: '치유·감속', desc: '주변 아군을 치유하고 맞힌 적을 느리게 해요',
    cost: 55, cd: 140, hp: 210, atk: 10, atkCd: 20, range: 140, speed: 68, bounty: 22, heal: 10, slow: true,
    strong: [], weak: ['monkey'], unlock: 2,
  },
  {
    id: 'monkey', name: '원숭이', role: 'flank', roleName: '도약 암살', desc: '앞줄을 뛰어넘어 뒤쪽 원거리를 쳐요. 하늘에 두 배',
    cost: 45, cd: 120, hp: 170, atk: 30, atkCd: 18, range: 50, speed: 98, bounty: 18, leap: true,
    strong: ['rabbit', 'sheep', 'rooster'], weak: ['tiger'], unlock: 3,
  },
  {
    id: 'rooster', name: '닭', role: 'flank', roleName: '하늘 유닛', desc: '날아서 근접 공격을 받지 않고 성을 직접 쪼아요',
    cost: 45, cd: 120, hp: 200, atk: 26, atkCd: 20, range: 35, speed: 90, bounty: 18, castleAtk: 50, air: true, onlyAir: true, hitsAir: true,
    strong: [], weak: ['dragon', 'monkey'], unlock: 4,
  },
  {
    id: 'dog', name: '개', role: 'front', roleName: '수비', desc: '적을 뒤로 밀어내요. 내 성 가까이에서 더 강해요',
    cost: 40, cd: 100, hp: 340, atk: 22, atkCd: 20, range: 35, speed: 82, bounty: 16, knock: 25, home: true, stopsDash: true,
    strong: ['horse'], weak: [], unlock: 5,
  },
  {
    id: 'pig', name: '돼지', role: 'front', roleName: '공성', desc: '영웅과 싸우지 않고 지나쳐 가서 성에 큰 피해를 줘요',
    cost: 60, cd: 160, hp: 600, atk: 6, atkCd: 30, range: 35, speed: 55, bounty: 24, castleAtk: 150, siege: true, weight: 60,
    strong: [], weak: [], unlock: 6,
  },
  {
    id: 'cat', name: '고양이', role: 'flank', roleName: '마무리', desc: '체력이 가장 적은 적에게 달려들어 할퀴어요. 하늘도 공격',
    cost: 40, cd: 120, hp: 190, atk: 28, atkCd: 14, range: 45, speed: 128, bounty: 18, hunt: 260, hitsAir: true,
    strong: [], weak: ['ox'], unlock: 'cat',
  },
];

export const HERO_IDS: readonly string[] = HEROES.map((h) => h.id);
export const HERO: Readonly<Record<string, HeroDef>> = Object.fromEntries(HEROES.map((h) => [h.id, h]));
/** 처음부터 쓸 수 있는 영웅 */
export const START_HEROES: readonly string[] = HEROES.filter((h) => h.unlock === 'start').map((h) => h.id);
/** 지역 r(1..6) 보스를 깨면 열리는 영웅 */
export const REGION_UNLOCK: Readonly<Record<number, string>> = Object.fromEntries(
  HEROES.filter((h) => typeof h.unlock === 'number').map((h) => [h.unlock as number, h.id]),
);

/** 요괴 9종 (그림 games/defense/public/art/e-<id>.png). 기운 비용 cost 는 요괴 지휘가 쓰는 값 */
export interface FoeDef extends UnitSpec {
  cost: number;
  /** 잘 듣는 영웅 (도감) */
  good: readonly string[];
}

export const FOES: readonly FoeDef[] = [
  { id: 'imp', name: '꼬마 도깨비', desc: '기본 요괴. 무리 지어 와요', hp: 95, atk: 10, atkCd: 20, range: 30, speed: 75, cost: 15, bounty: 5, good: ['rabbit', 'dragon'] },
  { id: 'wisp', name: '도깨비불', desc: '빠르고 약해요', hp: 50, atk: 7, atkCd: 12, range: 25, speed: 142, cost: 10, bounty: 4, good: ['rat', 'rabbit'] },
  { id: 'club', name: '방망이 도깨비', desc: '느리고 단단해요', hp: 460, atk: 24, atkCd: 30, range: 35, speed: 45, cost: 40, bounty: 12, weight: 50, good: ['snake', 'tiger'] },
  { id: 'water', name: '물귀신', desc: '물을 뿜어 멀리서 쏘고 체력이 조금씩 회복돼요', hp: 170, atk: 14, atkCd: 26, range: 140, speed: 63, cost: 28, bounty: 8, regen: 2, good: ['horse', 'monkey'] },
  { id: 'fox', name: '여우불', desc: '하늘을 날아와 불을 쏴요. 근접 공격이 닿지 않아요', hp: 75, atk: 12, atkCd: 22, range: 120, speed: 82, cost: 25, bounty: 7, air: true, good: ['dragon', 'monkey'] },
  { id: 'bamboo', name: '죽순 요괴', desc: '땅속으로 숨어 이동하다가 고개를 내밀어요', hp: 140, atk: 16, atkCd: 20, range: 30, speed: 82, cost: 25, bounty: 7, burrow: [48, 40], good: ['dog', 'cat'] },
  { id: 'guard', name: '수문장 요괴', desc: '방패로 받는 피해를 줄여요. 광선과 독은 막지 못해요', hp: 300, atk: 15, atkCd: 20, range: 35, speed: 57, cost: 35, bounty: 10, shield: 40, weight: 60, good: ['dragon', 'snake'] },
  { id: 'skeleton', name: '해골 병사', desc: '쓰러져도 한 번 되살아나요', hp: 120, atk: 14, atkCd: 18, range: 30, speed: 82, cost: 25, bounty: 7, revive: 1, good: ['rabbit', 'tiger'] },
  { id: 'spirit', name: '원혼', desc: '잠깐씩 무적 상태로 지나가요. 붙잡아 두면 좋아요', hp: 125, atk: 13, atkCd: 22, range: 100, speed: 90, cost: 28, bounty: 8, ghost: [32, 48], good: ['ox', 'sheep'] },
];
export const FOE: Readonly<Record<string, FoeDef>> = Object.fromEntries(FOES.map((f) => [f.id, f]));
/** 지역마다 하나씩 새로 나오는 순서 (지역 1 = imp · wisp, 지역 2 = +club …) */
export const FOE_ORDER: readonly string[] = ['imp', 'wisp', 'club', 'water', 'fox', 'bamboo', 'guard', 'skeleton', 'spirit'];

/** 보스 12종 (그림 games/defense/public/art/b-<id>.png). 지역 r 의 3번째 판에 나온다. 체력 · 공격은 판의 세기(pow)로 다시 곱한다 */
export const BOSSES: readonly UnitSpec[] = [
  { id: 'bigDokkaebi', name: '큰 도깨비', desc: '체력이 많고 주변을 내리쳐 밀어내요', hp: 1500, atk: 45, atkCd: 30, range: 45, speed: 39, bounty: 60, weight: 0, ability: { kind: 'stomp', every: 120, dmg: 40, radius: 120, knock: 60 } },
  { id: 'dueoksini', name: '두억시니', desc: '꼬마 도깨비를 계속 불러내요', hp: 1400, atk: 40, atkCd: 30, range: 45, speed: 40, bounty: 60, weight: 0, ability: { kind: 'summon', every: 160, foe: 'imp', n: 2 } },
  { id: 'bulgasal', name: '불가살', desc: '시간이 갈수록 단단해져요. 빨리 잡아야 해요', hp: 1300, atk: 45, atkCd: 30, range: 45, speed: 42, bounty: 60, weight: 0, ability: { kind: 'harden', maxPct: 50 } },
  { id: 'jangsanbeom', name: '장산범', desc: '잠깐씩 사라졌다가 앞쪽에서 다시 나타나요', hp: 1500, atk: 50, atkCd: 30, range: 45, speed: 45, bounty: 60, weight: 0, ability: { kind: 'blink', every: 200, dist: 160 } },
  { id: 'centipede', name: '왕지네', desc: '몸이 길고 주변을 휩쓸어요', hp: 1700, atk: 45, atkCd: 30, range: 50, speed: 42, bounty: 60, weight: 0, ability: { kind: 'stomp', every: 100, dmg: 35, radius: 140, knock: 40 } },
  { id: 'gumiho', name: '구미호', desc: '여우불을 불러내요', hp: 1500, atk: 48, atkCd: 30, range: 45, speed: 48, bounty: 60, weight: 0, ability: { kind: 'summon', every: 180, foe: 'fox', n: 2 } },
  { id: 'guardCaptain', name: '수문장 대장', desc: '방패로 받는 피해를 크게 줄여요', hp: 1500, atk: 48, atkCd: 30, range: 45, speed: 42, bounty: 60, weight: 0, shield: 35, ability: { kind: 'shield' } },
  { id: 'yagwanggwi', name: '야광귀', desc: '주기적으로 가까운 영웅을 잠깐 얼려요', hp: 1700, atk: 48, atkCd: 30, range: 45, speed: 45, bounty: 60, weight: 0, ability: { kind: 'freeze', every: 120, radius: 260, stun: 40 } },
  { id: 'imugi', name: '이무기', desc: '물기둥으로 주변 영웅을 내리쳐요', hp: 1800, atk: 50, atkCd: 30, range: 50, speed: 44, bounty: 60, weight: 0, ability: { kind: 'stomp', every: 110, dmg: 50, radius: 150, knock: 50 } },
  { id: 'reaper', name: '저승사자', desc: '가까운 영웅을 붙잡아 멈춰요', hp: 1700, atk: 52, atkCd: 30, range: 45, speed: 45, bounty: 60, weight: 0, ability: { kind: 'freeze', every: 100, radius: 300, stun: 50 } },
  { id: 'gangcheori', name: '강철이', desc: '불길로 주변 영웅을 태워요', hp: 1700, atk: 50, atkCd: 30, range: 45, speed: 44, bounty: 60, weight: 0, ability: { kind: 'burn', every: 80, dmg: 45, radius: 180 } },
  { id: 'yeomra', name: '염라대왕', desc: '해골 병사를 불러내고 주변을 내리쳐요', hp: 2200, atk: 55, atkCd: 30, range: 50, speed: 39, bounty: 80, weight: 0, ability: { kind: 'summon', every: 150, foe: 'skeleton', n: 2 } },
];
export const BOSS: Readonly<Record<string, UnitSpec>> = Object.fromEntries(BOSSES.map((b) => [b.id, b]));

// ─── 혼자하기 36판 ───────────────────────────────────────────

/** 요괴 지휘 성향: steady 모이는 대로 · rush 싼 요괴를 빨리 · burst 모았다가 한꺼번에 · turtle 버티다 반격 */
export type FoeStyle = 'steady' | 'rush' | 'burst' | 'turtle';

export interface RegionDef {
  no: number;
  zodiac: string;
  name: string;
  /** 배경 shared/images/regions/<bg>.webp */
  bg: string;
  boss: string;
}

export const REGIONS: readonly RegionDef[] = [
  { no: 1, zodiac: 'rat', name: '쥐의 들판', bg: 'r01', boss: 'bigDokkaebi' },
  { no: 2, zodiac: 'ox', name: '소의 논밭', bg: 'r02', boss: 'dueoksini' },
  { no: 3, zodiac: 'tiger', name: '호랑이 고개', bg: 'r03', boss: 'bulgasal' },
  { no: 4, zodiac: 'rabbit', name: '토끼의 달동산', bg: 'r04', boss: 'jangsanbeom' },
  { no: 5, zodiac: 'dragon', name: '용의 연못', bg: 'r05', boss: 'centipede' },
  { no: 6, zodiac: 'snake', name: '뱀의 늪', bg: 'r06', boss: 'gumiho' },
  { no: 7, zodiac: 'horse', name: '말의 성문', bg: 'r07', boss: 'guardCaptain' },
  { no: 8, zodiac: 'sheep', name: '양의 뜰', bg: 'r08', boss: 'yagwanggwi' },
  { no: 9, zodiac: 'monkey', name: '원숭이의 누각', bg: 'r09', boss: 'imugi' },
  { no: 10, zodiac: 'rooster', name: '닭의 새벽길', bg: 'r10', boss: 'reaper' },
  { no: 11, zodiac: 'dog', name: '개의 삼도천', bg: 'r11', boss: 'gangcheori' },
  { no: 12, zodiac: 'pig', name: '돼지의 염라전', bg: 'r12', boss: 'yeomra' },
];

export interface StageDef {
  /** 'r-s' 예: '1-1', '12-3' */
  id: string;
  /** 0..35 */
  index: number;
  region: number;
  sub: 1 | 2 | 3;
  name: string;
  bg: string;
  /** 나오는 요괴와 무게 */
  pool: readonly (readonly [string, number])[];
  style: FoeStyle;
  /** 요괴 쪽 기운 차오름 (밀리/틱) */
  regen: number;
  /** 요괴 쪽 시작 기운 (밀리) */
  start: number;
  /** 요괴 · 보스 체력 · 공격 배율 % */
  pow: number;
  castleHp: number;
  arrowDmg: number;
  /** 보스 성이면 보스 id (1:30 에 나오고 쓰러질 때까지 성문 무적) */
  boss?: string;
  /** 요괴 성도 천둥 북을 쓴다 */
  drum: boolean;
  /** 정해진 출현 [틱, 요괴 id, 수] (기운을 쓰지 않는다) */
  script: readonly (readonly [number, string, number])[];
}

/**
 * 판마다 요괴 · 보스 체력 · 공격 배율 % (36판, '1-1' 부터 차례로).
 * games/siege/scripts/calibrate.ts 로 '봇(어려움 AI, 강화 없음)이 영웅 레벨 = 지역 번호일 때 씨앗 12개 중 9개 이상 이기는 가장 센 값'을
 * 찾고 (`--seeds 12 --target 9`), 거기서 1·2·3판마다 3 · 2 · 0 을 뺀 값. 1지역은 처음 하는 사람(단지 · 북 없이 낼 수 있는 대로 소환)도 깨도록 더 낮췄다 (150 · 150 · 95). 요괴 종류 · 보스가 판마다 달라서 숫자가 고르지 않다.
 * 9~12지역(마지막 줄)은 판본 3 에서 손으로 올렸다: 'npm run balance' 의 '지역을 깨는 가장 낮은 레벨'이 7 · 7 · 10 · 7 로 지역 번호보다 낮고
 * 12지역이 11지역보다 쉬웠다 → 판마다 세기 × 레벨 × 씨앗 12개를 돌려, 과반을 이기는 가장 낮은 레벨이 지역 번호(±1)가 되는 값으로 골랐다.
 */
export const STAGE_POW: readonly number[] = [
  150, 150, 95, 184, 148, 131, 154, 129, 130, 150, 137, 122,
  147, 147, 128, 147, 140, 113, 155, 142, 135, 177, 201, 170,
  186, 216, 152, 204, 190, 198, 198, 186, 150, 216, 210, 150,
];

/** 판 세기 수식 (밸런스 스크립트로 맞춘 값) */
export const STAGE_TUNE = {
  /** 요괴 기운 차오름 (밀리/틱) 기본 · 지역마다 */
  regenBase: 120,
  regenPerRegion: 4,
  regenSub: [0, 8, 4] as readonly number[],
  castleBase: 1900,
  castlePerRegion: 100,
} as const;

const STYLE_CYCLE: readonly FoeStyle[] = ['rush', 'burst', 'turtle', 'steady'];

function buildStages(): StageDef[] {
  const out: StageDef[] = [];
  const T = STAGE_TUNE;
  for (const reg of REGIONS) {
    const r = reg.no;
    const avail = FOE_ORDER.slice(0, Math.min(FOE_ORDER.length, r + 1));
    const newest = avail[avail.length - 1];
    for (const sub of [1, 2, 3] as const) {
      const pool: [string, number][] = avail.map((id) => {
        let w = id === 'imp' ? 6 : id === 'wisp' ? 4 : 3;
        if (id === newest && r > 1) w += sub === 2 ? 4 : 2;
        return [id, w];
      });
      const style: FoeStyle = sub === 1 ? 'steady' : sub === 2 ? STYLE_CYCLE[(r - 1) % 4] : 'steady';
      const script: [number, string, number][] = [[60, 'imp', r >= 4 ? 2 : 1]];
      if (sub >= 2) script.push([400, newest, 1]);
      out.push({
        id: `${r}-${sub}`,
        index: (r - 1) * 3 + (sub - 1),
        region: r,
        sub,
        name: `${reg.name} ${sub}`,
        bg: reg.bg,
        pool,
        style,
        regen: T.regenBase + T.regenPerRegion * (r - 1) + T.regenSub[sub - 1],
        start: 20_000 + 2_000 * (r - 1),
        pow: STAGE_POW[(r - 1) * 3 + (sub - 1)],
        castleHp: T.castleBase + T.castlePerRegion * (r - 1),
        arrowDmg: 18 + 2 * (r - 1),
        boss: sub === 3 ? reg.boss : undefined,
        drum: r >= 4,
        script,
      });
    }
  }
  return out;
}

export const STAGES: readonly StageDef[] = buildStages();
export const STAGE: Readonly<Record<string, StageDef>> = Object.fromEntries(STAGES.map((s) => [s.id, s]));

// ─── 판 밖 성장 (혼자하기만) ─────────────────────────────────

export const MAX_HERO_LEVEL = 12;
/** 레벨 1 위로 한 단계마다 체력 · 공격 +% */
export const LEVEL_PCT = 4;

export interface Upgrades {
  /** 성 체력 +5 %/단계 */
  castle: number;
  /** 시작 기운 +5 %/단계 */
  energy: number;
  /** 기운 차오름 +3 %/단계 */
  regen: number;
  /** 천둥 북 충전 시간 −3 %/단계 */
  drum: number;
  /** 엽전 획득 +5 %/단계 (판 결과가 아닌 보상 계산에만) */
  coin: number;
}
export const UPGRADE_KEYS: readonly (keyof Upgrades)[] = ['castle', 'energy', 'regen', 'drum', 'coin'];
export const UPGRADE_PCT: Readonly<Record<keyof Upgrades, number>> = { castle: 5, energy: 5, regen: 3, drum: 3, coin: 5 };
export const MAX_UPGRADE = 5;

/**
 * 엽전 경제 — SQL 이 같은 수를 쓴다 (siege_finish_verified · 레벨업 · 강화 함수).
 * 모든 값은 정수, 나눗셈은 내림.
 */
export const ECON = {
  /** 혼자하기 승리 기본 엽전: winBase + winPerRegion × (지역 − 1) */
  winBase: 20,
  winPerRegion: 6,
  /** 혼자하기 패배 (무승부 포함) */
  lose: 5,
  /** 처음 깨면 더: firstBase + firstPerRegion × (지역 − 1) */
  firstBase: 40,
  firstPerRegion: 10,
  /** 처음 얻은 별 하나마다 */
  newStar: 15,
  /** 엽전 획득 강화 단계당 % */
  coinUpgradePct: 5,
  /** 대전: 승 · 패 · 무 엽전, 하루 판 수 한도 */
  pvpWin: 30,
  pvpLose: 10,
  pvpDraw: 15,
  pvpDailyCap: 10,
  /** 영웅 레벨 L → L+1 비용: levelA × L + levelB × L² */
  levelA: 20,
  levelB: 5,
  /** 공통 강화 s 단계째(1..5) 비용: upgradeStep × s */
  upgradeStep: 100,
  /** 대전 점수 (Elo) */
  eloStart: 1000,
  eloK: 32,
  /** 무한 방어: 버틴 틱 endlessTicksPerCoin 마다 엽전 1, 하루(한국 날짜) endlessDailyCap 까지. 혼자하기 endlessRegion 지역을 깨면 열린다 */
  endlessTicksPerCoin: 200,
  endlessDailyCap: 150,
  endlessRegion: 3,
  /** 오늘의 도전: 그날 처음 끝낸 판에 dailyCoins 엽전. 혼자하기 dailyRegion 지역을 깨면 열린다 */
  dailyCoins: 50,
  dailyRegion: 1,
} as const;

/** 레벨 L(1..11) 에서 L+1 로 올리는 엽전 */
export const levelCost = (level: number): number => ECON.levelA * level + ECON.levelB * level * level;
/** 공통 강화를 step(1..5) 단계로 올리는 엽전 */
export const upgradeCost = (step: number): number => ECON.upgradeStep * step;

/**
 * 혼자하기 한 판 엽전.
 * win: 이겼는지, region: 지역, firstClear: 처음 깼는지, newStars: 이번에 새로 얻은 별 수 (이전 최고와의 차), coinUpgrade: 엽전 강화 단계
 */
export function soloCoins(win: boolean, region: number, firstClear: boolean, newStars: number, coinUpgrade: number): number {
  let c = win ? ECON.winBase + ECON.winPerRegion * (region - 1) : ECON.lose;
  if (win && firstClear) c += ECON.firstBase + ECON.firstPerRegion * (region - 1);
  if (win) c += ECON.newStar * Math.max(0, newStars);
  return Math.floor((c * (100 + ECON.coinUpgradePct * coinUpgrade)) / 100);
}

/** 대전 등급 (점수 하한) */
export const TIERS: readonly { id: string; name: string; min: number }[] = [
  { id: 'wood', name: '나무', min: -Infinity },
  { id: 'stone', name: '돌', min: 900 },
  { id: 'bronze', name: '청동', min: 1000 },
  { id: 'silver', name: '은', min: 1100 },
  { id: 'gold', name: '금', min: 1200 },
  { id: 'jade', name: '옥', min: 1300 },
  { id: 'dragon', name: '용', min: 1450 },
];
export const tierOf = (rating: number) => {
  let t = TIERS[0];
  for (const x of TIERS) if (rating >= x.min) t = x;
  return t;
};
