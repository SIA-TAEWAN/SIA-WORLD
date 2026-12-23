/**
 * 시아공성전 판 시뮬레이션 — 20틱/초 정수 고정 틱, 길 하나(땅 + 하늘 두 층), 양쪽 성.
 * 브라우저(화면 · 락스텝 대전) · Edge Function siege-finish · 밸런스 스크립트가 같은 파일을 쓴다.
 *
 * 결정성 규칙: 정수만(+ − × ÷ 내림), 난수는 Rng(씨앗) 하나뿐(유닛 등장 위치 흔들기 · 요괴 지휘는 따로 foeRng),
 * 같은 틱 안의 입력은 (편, 종류, 칸) 순으로 정렬해서 적용한다 — 입력 목록 순서가 달라도 결과가 같다.
 *
 * 한 틱 순서 (stepSim):
 *   1. 입력 (항복 → 북 → 단지 → 소환, 0편 먼저)
 *   2. 요괴 지휘 (혼자하기 1편) — 정해진 출현 · 성향대로 소환 · 요괴 북
 *   3. 기운 차오름 · 재사용 대기 · 북 게이지 · 보스 출현(1:30)
 *   4. 상태: 독 · 재생 · 원혼/죽순 주기 · 양 치유 · 성 독
 *   5. 전투 결정 (모든 유닛이 틱 처음 상태를 보고 목표 · 공격을 정한다 → 피해 목록) + 성 화살
 *   6. 피해 적용 → 쓰러짐 정리(되살아남 · 현상금 · 처치 수) → 이동 → 보스 능력
 *   7. 시간: 성 0 → 끝, 3600 → 연장, 4800 → 성 남은 비율로 판정
 */
import {
  BACK_PX, BELL, BOSS, BOSS_OUT_TICK, CASTLE, CASTLE_FRONT_PX, DRUM, END_TICKS, ENERGY, FIELD_CAP, FOE, FOE_CAP, HERO, HORN, JAR, LEVEL_PCT,
  MATCH_TICKS, MAX_HERO_LEVEL, MAX_INPUTS, MAX_UPGRADE, MILLI, SKILLS, STAGE, STAR3_TICKS, SUB, TPS, UPGRADE_PCT, isSkill,
  type SkillId, type StageDef, type UnitSpec, type Upgrades,
} from './data.ts';
import { ENDLESS, dailyDef, endlessBoss, endlessCap, endlessPool, endlessPow, endlessRegen, type DailyDef } from './modes.ts';
import { Rng, mixSeed } from './rng.ts';

export type Side = 0 | 1;
export type InputKind = 'summon' | 'jar' | 'drum' | 'quit';
/** [틱, 편, 종류, 칸(summon 만 0..5)] */
export type Input = readonly [tick: number, side: Side, kind: InputKind, arg?: number];

export interface MatchConfig {
  mode: 'solo' | 'pvp';
  /** 서버가 정한 씨앗 (uint32) */
  seed: number;
  /** 혼자하기 판 id ('1-1' … '12-3') */
  stage?: string;
  /** 양쪽 덱 6장 (영웅 id). 혼자하기는 decks[1] 을 쓰지 않는다 ([] 가능) */
  decks: readonly [readonly string[], readonly string[]];
  /** 혼자하기 0편 영웅 레벨 (1..12, 없으면 1). 대전은 무시 */
  levels?: Readonly<Record<string, number>>;
  /** 혼자하기 0편 공통 강화 (0..5). 대전은 무시 */
  upgrades?: Partial<Upgrades>;
  /** 편별 성 필살기 (없으면 천둥 북 = 판본 1 과 같은 결과). 혼자하기는 [0] 만 본다 (요괴 성은 늘 천둥 북) */
  skills?: readonly [SkillId, SkillId?];
  /** 대전만: bans[편] = 그 편 덱에서 이 판에 못 쓰는 칸 0..5 (상대가 고른 밴), -1 = 없음 */
  bans?: readonly [number, number];
  /** 혼자하기: 무한 방어 (stage 없이). modes.ts */
  endless?: boolean;
  /** 혼자하기: 오늘의 도전 (stage 없이, 씨앗에서 판을 만든다 — levels · upgrades 는 무시). modes.ts */
  daily?: boolean;
}

export interface HeroStats {
  /** 유닛에 준 피해 */
  dmgUnits: number;
  /** 성에 준 피해 */
  dmgCastle: number;
  kills: number;
  /** 소환한 횟수 (카드 한 번 = 1, 쥐 3마리도 1) */
  summons: number;
}

export interface Unit {
  id: number;
  side: Side;
  /** 영웅 / 요괴 / 보스 id */
  type: string;
  isBoss: boolean;
  isFoe: boolean;
  /** 하늘 유닛 */
  air: boolean;
  spec: UnitSpec;
  /** 위치 (SUB 단위: px × 16) */
  x: number;
  hp: number;
  maxHp: number;
  atk: number;
  /** 이동 (SUB/틱) */
  speed: number;
  /** 사거리 (SUB) */
  range: number;
  /** 다음 공격까지 남은 틱 */
  timer: number;
  stun: number;
  slow: number;
  poisonT: number;
  poisonPow: number;
  poisonSrc: string;
  dash: boolean;
  /** 다음 공격 2배 (원숭이 도약 뒤) */
  strike: boolean;
  leapT: number;
  leapFrom: number;
  leapTo: number;
  leapUsed: boolean;
  revive: number;
  /** 원혼 · 죽순 주기 카운터 */
  cyc: number;
  /** 지금 맞을 수 없음 (원혼 무적 · 죽순 땅속 · 도약 중) */
  hidden: boolean;
  healT: number;
  abilT: number;
  born: number;
  /** 화면용: 지금 하는 일 */
  act: 'walk' | 'attack' | 'idle' | 'stun' | 'leap' | 'hidden';
  /** 화면용: 마지막 공격 틱 (-1 = 없음) */
  atkAt: number;
  /** 화면용: 목표 유닛 id, -2 = 성, -1 = 없음 */
  tgt: number;
  /** 이번 틱 이동할지 (내부) */
  move: boolean;
  /** 쓰러뜨린 쪽 (내부) */
  killer: Side | -1;
  killerType: string;
}

export type SimEvent =
  | { t: 'spawn'; id: number; side: Side; type: string; x: number; air: boolean; boss: boolean }
  | { t: 'summon'; side: Side; slot: number; type: string; n: number }
  | { t: 'denied'; side: Side; kind: 'summon' | 'jar' | 'drum'; slot?: number; why: 'cooldown' | 'energy' | 'cap' | 'max' | 'notready' | 'ban' }
  | { t: 'hit'; id: number; from: number; side: Side; dmg: number; x: number; kind: HitKind }
  | { t: 'shot'; from: number; side: Side; type: string; x0: number; x1: number }
  | { t: 'death'; id: number; side: Side; type: string; x: number; by: Side | -1 }
  | { t: 'revive'; id: number; x: number }
  | { t: 'heal'; id: number; amount: number; x: number }
  | { t: 'leap'; id: number; x0: number; x1: number }
  | { t: 'castle'; side: Side; dmg: number; hp: number; blocked: boolean }
  | { t: 'jar'; side: Side; level: number }
  | { t: 'drum'; side: Side; hits: number }
  /** 천둥 북이 아닌 성 필살기 (얼음 종 · 보급 나팔). hits = 얼린 적 수 (나팔은 0) */
  | { t: 'skill'; side: Side; kind: 'bell' | 'horn'; hits: number }
  /** 무한 방어: 새 물결 (n = 1 부터) */
  | { t: 'wave'; n: number; pow: number }
  | { t: 'ability'; id: number; kind: string; x: number }
  | { t: 'overtime' }
  | { t: 'boss'; id: number; type: string }
  | { t: 'gate' }
  | { t: 'end'; winner: Side | -1; quitBy?: Side | -1 };

export type HitKind = 'melee' | 'shot' | 'splash' | 'beam' | 'poison' | 'arrow' | 'drum' | 'stomp' | 'burn';

interface FoeDirector {
  next: string | null;
  scriptIdx: number;
  releasing: boolean;
  gap: number;
}

export interface Sim {
  cfg: MatchConfig;
  mode: 'solo' | 'pvp';
  stage: StageDef | null;
  tick: number;
  over: boolean;
  winner: Side | -1;
  quitBy: Side | -1 | null;
  /** 끝난 틱 (아직이면 -1) */
  endTick: number;
  overtime: boolean;
  rng: Rng;
  foeRng: Rng;
  units: Unit[];
  nextId: number;
  decks: [string[], string[]];
  /** 기운 (밀리) */
  energy: [number, number];
  /** 단지 단계 0..4 (화면은 +1) */
  jar: [number, number];
  /** 기운 차오름 배율 % (혼자하기 강화) */
  regenPct: [number, number];
  /** 칸별 재사용 대기 남은 틱 */
  cd: [number[], number[]];
  drum: [number, number];
  drumMax: [number, number];
  /** 편별 성 필살기 (입력 'drum' 이 이것을 쓴다) */
  skill: [SkillId, SkillId];
  /** 보급 나팔: 재사용 대기가 두 배로 줄어드는 남은 틱 */
  haste: [number, number];
  /** 편별 금지된 덱 칸 (-1 = 없음) */
  bans: [number, number];
  /** 무한 방어 */
  endless: boolean;
  /** 지금 물결 (0부터, 시작 전 -1). 무한 방어만 */
  wave: number;
  /** 오늘의 도전 판 정의 (아니면 null) */
  daily: DailyDef | null;
  /** 요괴 · 보스 체력 · 공격 배율 % (혼자하기: 판의 pow, 무한 방어: 물결마다 오른다, 대전 100) */
  pow: number;
  /** 요괴 쪽 기운 차오름 (밀리/틱) */
  foeRegen: number;
  /** 판이 끝나는 가장 늦은 틱 */
  endTicks: number;
  castle: [number, number];
  castleMax: [number, number];
  arrowT: [number, number];
  arrowDmg: [number, number];
  castlePoisonT: [number, number];
  castlePoisonSrc: [string, string];
  /** 영웅 레벨 배율 % (편별, 영웅 id) */
  lvPct: [Record<string, number>, Record<string, number>];
  boss: { type: string; id: number; out: boolean; killed: boolean } | null;
  foe: FoeDirector;
  stats: [Record<string, HeroStats>, Record<string, HeroStats>];
  foesSeen: string[];
  events: SimEvent[];
}

// ─── 상수 (SUB 단위) ───────────────────────────────────────────

const FRONT: readonly [number, number] = [CASTLE_FRONT_PX[0] * SUB, CASTLE_FRONT_PX[1] * SUB];
const BACK = BACK_PX * SUB;
const LEAP_TICKS = 12;
/** 원숭이는 이 거리 안의 하늘 유닛을 뛰어올라 친다 */
const MONKEY_AIR_PX = 140;
/** 토끼 달떡 주변 피해 % */
const SPLASH_PCT = 60;
/** 호랑이 베기 옆 거리 */
const CLEAVE_PX = 40;
/** 돌격하던 말이 쥐 · 개에 걸려 넘어지는 틱 */
const TRIP_TICKS = 40;
const LEAP_REACH = 450 * SUB;
const DOG_HOME = 700 * SUB;
const HEAL_EVERY = 40;
const HEAL_RADIUS = 150 * SUB;
const SLOW_TICKS = 40;
const POISON_TICKS = 80;
/** 독: 0.5초마다 (1 + 최대 체력의 1.2 %) × 겹(최대 2, 보스는 한 겹 10 까지) */
const POISON_PERMIL = 12;
const POISON_STACKS = 2;
/** 성 독: 0.5초마다 */
const CASTLE_POISON = 5;
const FOE_ENERGY_MAX = 300_000;
const FOE_DRUM_PCT = 150;
const KIND_ORDER: Record<InputKind, number> = { quit: 0, drum: 1, jar: 2, summon: 3 };
/** 무한 방어의 판 틀 — 세기 · 차오름 · 요괴 종류는 물결마다 sim.pow · sim.foeRegen · endlessPool 로 바뀐다 */
const ENDLESS_STAGE: StageDef = {
  id: 'endless', index: -1, region: 12, sub: 1, name: '무한 방어', bg: ENDLESS.bg, pool: endlessPool(0), style: 'steady',
  regen: endlessRegen(0), start: ENDLESS.start, pow: endlessPow(0), castleHp: CASTLE.hp, arrowDmg: ENDLESS.arrowDmg, drum: true, script: [],
};

/** 이 설정의 판이 끝나는 가장 늦은 틱 · 입력 수 한도 (replay.ts 의 검사) */
export const endTicksOf = (cfg: Pick<MatchConfig, 'endless'>): number => (cfg.endless ? ENDLESS.maxTicks : END_TICKS);
export const maxInputsOf = (cfg: Pick<MatchConfig, 'endless'>): number => (cfg.endless ? ENDLESS.maxInputs : MAX_INPUTS);

export const dirOf = (side: Side): 1 | -1 => (side === 0 ? 1 : -1);
const pxSpeed = (pxPerSec: number) => Math.floor((pxPerSec * SUB) / TPS);

export class ConfigError extends Error {}

/** 설정 확인 — 틀리면 ConfigError */
export function checkConfig(cfg: MatchConfig): void {
  if (cfg.mode !== 'solo' && cfg.mode !== 'pvp') throw new ConfigError('bad mode');
  if (!Number.isInteger(cfg.seed) || cfg.seed < 0 || cfg.seed > 0xffffffff) throw new ConfigError('bad seed');
  if (cfg.endless !== undefined && typeof cfg.endless !== 'boolean') throw new ConfigError('bad mode');
  if (cfg.daily !== undefined && typeof cfg.daily !== 'boolean') throw new ConfigError('bad mode');
  if ((cfg.endless || cfg.daily) && (cfg.mode !== 'solo' || (cfg.endless && cfg.daily))) throw new ConfigError('bad mode');
  if (cfg.mode === 'solo' && !cfg.endless && !cfg.daily && !STAGE[cfg.stage ?? '']) throw new ConfigError('bad stage');
  if (cfg.skills !== undefined) {
    if (!Array.isArray(cfg.skills) || cfg.skills.length < 1 || cfg.skills.length > 2) throw new ConfigError('bad skill');
    for (const k of cfg.skills) if (k !== undefined && !isSkill(k)) throw new ConfigError('bad skill');
  }
  if (cfg.bans !== undefined) {
    if (!Array.isArray(cfg.bans) || cfg.bans.length !== 2) throw new ConfigError('bad ban');
    for (const b of cfg.bans) if (!Number.isInteger(b) || b < -1 || b > 5 || (b >= 0 && cfg.mode !== 'pvp')) throw new ConfigError('bad ban');
  }
  const need = cfg.mode === 'solo' ? [0] : [0, 1];
  for (const s of need) {
    const d = cfg.decks?.[s];
    if (!Array.isArray(d) || d.length !== 6) throw new ConfigError('bad deck');
    if (new Set(d).size !== 6 || d.some((h) => !HERO[h])) throw new ConfigError('bad deck');
  }
  for (const [k, v] of Object.entries(cfg.levels ?? {})) {
    if (!HERO[k] || !Number.isInteger(v) || v < 1 || v > MAX_HERO_LEVEL) throw new ConfigError('bad level');
  }
  for (const [k, v] of Object.entries(cfg.upgrades ?? {})) {
    if (!(k in UPGRADE_PCT) || !Number.isInteger(v) || (v as number) < 0 || (v as number) > MAX_UPGRADE) throw new ConfigError('bad upgrade');
  }
}

const emptyStats = (): HeroStats => ({ dmgUnits: 0, dmgCastle: 0, kills: 0, summons: 0 });

export function createSim(cfg: MatchConfig): Sim {
  checkConfig(cfg);
  const solo = cfg.mode === 'solo';
  const endless = solo && !!cfg.endless;
  const daily = solo && cfg.daily ? dailyDef(cfg.seed) : null;
  const stage = !solo ? null : endless ? ENDLESS_STAGE : daily ? daily.stage : STAGE[cfg.stage!];
  // 오늘의 도전: 모두 같은 조건 — 공통 강화 없음, 영웅 레벨은 그날 값
  const up = (k: keyof Upgrades) => (solo && !daily ? cfg.upgrades?.[k] ?? 0 : 0);
  const lv0: Record<string, number> = {};
  const lv1: Record<string, number> = {};
  for (const h of Object.keys(HERO)) {
    lv0[h] = solo ? 100 + LEVEL_PCT * ((daily ? daily.level : cfg.levels?.[h] ?? 1) - 1) : 100;
    lv1[h] = 100;
  }
  const skill0: SkillId = cfg.skills?.[0] ?? 'drum';
  const skill1: SkillId = solo ? 'drum' : cfg.skills?.[1] ?? 'drum';
  const charge = (ticks: number, k: SkillId) => (k === 'drum' ? ticks : Math.floor((ticks * SKILLS[k].charge) / 100));
  const castle0 = Math.floor((CASTLE.hp * (100 + UPGRADE_PCT.castle * up('castle'))) / 100);
  const castle1 = stage ? stage.castleHp : CASTLE.hp;
  const start0 = Math.floor((ENERGY.start * (100 + UPGRADE_PCT.energy * up('energy'))) / 100);
  const drum0 = Math.floor((DRUM.ticks * (100 - UPGRADE_PCT.drum * up('drum'))) / 100);
  const sim: Sim = {
    cfg,
    mode: cfg.mode,
    stage,
    tick: 0,
    over: false,
    winner: -1,
    quitBy: null,
    endTick: -1,
    overtime: false,
    rng: new Rng(mixSeed(cfg.seed, 0)),
    foeRng: new Rng(mixSeed(cfg.seed, 1)),
    units: [],
    nextId: 1,
    decks: [[...(daily?.deck ?? cfg.decks[0])], solo ? [] : [...cfg.decks[1]]],
    energy: [start0, stage ? stage.start : ENERGY.start],
    jar: [0, 0],
    regenPct: [daily ? daily.regenPct : 100 + UPGRADE_PCT.regen * up('regen'), 100],
    cd: [[0, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0]],
    drum: [0, 0],
    drumMax: [charge(drum0, skill0), stage ? Math.floor((DRUM.ticks * FOE_DRUM_PCT) / 100) : charge(DRUM.ticks, skill1)],
    skill: [skill0, skill1],
    haste: [0, 0],
    bans: [cfg.mode === 'pvp' ? cfg.bans?.[0] ?? -1 : -1, cfg.mode === 'pvp' ? cfg.bans?.[1] ?? -1 : -1],
    endless,
    wave: -1,
    daily,
    pow: stage ? stage.pow : 100,
    foeRegen: stage ? stage.regen : 0,
    endTicks: endless ? ENDLESS.maxTicks : END_TICKS,
    castle: [castle0, castle1],
    castleMax: [castle0, castle1],
    arrowT: [CASTLE.arrowEvery, CASTLE.arrowEvery],
    arrowDmg: [CASTLE.arrowDmg, stage ? stage.arrowDmg : CASTLE.arrowDmg],
    castlePoisonT: [0, 0],
    castlePoisonSrc: ['', ''],
    lvPct: [lv0, lv1],
    boss: stage?.boss ? { type: stage.boss, id: -1, out: false, killed: false } : null,
    foe: { next: null, scriptIdx: 0, releasing: false, gap: 0 },
    stats: [{}, {}],
    foesSeen: [],
    events: [],
  };
  for (const s of [0, 1] as const) for (const h of sim.decks[s]) sim.stats[s][h] = emptyStats();
  return sim;
}

// ─── 작은 도움 ──────────────────────────────────────────────

/** 화면 표시 기운 (정수) */
export const energyOf = (sim: Sim, side: Side) => Math.floor(sim.energy[side] / MILLI);
/** 지금 단지의 최대 기운 (밀리) */
export const energyMax = (sim: Sim, side: Side) => (sim.mode === 'solo' && side === 1 ? FOE_ENERGY_MAX : JAR[sim.jar[side]].max);
/** 틱당 차오름 (밀리, 연장 포함) */
export function energyRegen(sim: Sim, side: Side): number {
  const base = sim.mode === 'solo' && side === 1 ? sim.foeRegen : JAR[sim.jar[side]].regen;
  return Math.floor((base * sim.regenPct[side] * (sim.overtime ? ENERGY.overtimeMul : 1)) / 100);
}
/** 다음 단지 강화 비용 (기운, 최대면 0) */
export const jarCost = (sim: Sim, side: Side) => JAR[sim.jar[side]].cost;
/** 편의 살아 있는 영웅(유닛) 수 — 소환 한도용 (보스 · 보스 졸개 제외) */
export function fieldCount(sim: Sim, side: Side): number {
  let n = 0;
  for (const u of sim.units) if (u.side === side && !u.isBoss) n++;
  return n;
}
/** 이 칸을 지금 소환할 수 있는지 (화면 버튼용, 시뮬과 같은 판정). null = 가능 */
export function summonBlock(sim: Sim, side: Side, slot: number): 'cooldown' | 'energy' | 'cap' | 'over' | 'ban' | null {
  if (sim.over) return 'over';
  const id = sim.decks[side][slot];
  if (!id) return 'cap';
  if (sim.bans[side] === slot) return 'ban';
  if (sim.cd[side][slot] > 0) return 'cooldown';
  if (sim.energy[side] < HERO[id].cost * MILLI) return 'energy';
  if (fieldCount(sim, side) >= FIELD_CAP) return 'cap';
  return null;
}
export const drumReady = (sim: Sim, side: Side) => sim.drum[side] >= sim.drumMax[side];
/** px → SUB, SUB → px (내림) */
export const toSub = (px: number) => px * SUB;
export const toPx = (x: number) => Math.floor(x / SUB);

const hitsAir = (s: UnitSpec) => s.hitsAir ?? (s.range >= 100 && !s.splash);
const isRanged = (u: Unit) => u.spec.range >= 100;
const ahead = (u: Unit, x: number) => (x - u.x) * dirOf(u.side);
const targetable = (e: Unit) => e.hp > 0 && !e.hidden && e.leapT === 0;
function canHit(u: Unit, e: Unit): boolean {
  if (e.air && !hitsAir(u.spec)) return false;
  if (u.spec.onlyAir && !e.air) return false;
  return true;
}

function stat(sim: Sim, side: Side, type: string): HeroStats {
  return (sim.stats[side][type] ??= emptyStats());
}

function clampX(x: number): number {
  return x < FRONT[0] ? FRONT[0] : x > FRONT[1] ? FRONT[1] : x;
}

// ─── 유닛 만들기 ────────────────────────────────────────────

function spawnUnit(sim: Sim, side: Side, spec: UnitSpec, kind: 'hero' | 'foe' | 'boss', x: number, pct: number): Unit {
  const air = !!spec.air;
  const hp = Math.max(1, Math.floor((spec.hp * pct) / 100));
  const u: Unit = {
    id: sim.nextId++,
    side,
    type: spec.id,
    isBoss: kind === 'boss',
    isFoe: kind !== 'hero',
    spec,
    x: clampX(x),
    hp,
    maxHp: hp,
    atk: Math.max(1, Math.floor((spec.atk * pct) / 100)),
    speed: pxSpeed(spec.speed),
    range: spec.range * SUB,
    timer: Math.floor(spec.atkCd / 3),
    stun: 0,
    slow: 0,
    poisonT: 0,
    poisonPow: 0,
    poisonSrc: '',
    dash: !!spec.dash,
    strike: false,
    leapT: 0,
    leapFrom: 0,
    leapTo: 0,
    leapUsed: false,
    revive: spec.revive ?? 0,
    cyc: 0,
    hidden: false,
    healT: HEAL_EVERY,
    abilT: spec.ability && 'every' in spec.ability ? spec.ability.every : 0,
    born: sim.tick,
    act: 'walk',
    atkAt: -1,
    tgt: -1,
    move: false,
    killer: -1,
    killerType: '',
    air,
  };
  sim.units.push(u);
  sim.events.push({ t: 'spawn', id: u.id, side, type: u.type, x: u.x, air, boss: u.isBoss });
  if (side === 1 && sim.mode === 'solo' && !sim.foesSeen.includes(u.type)) sim.foesSeen.push(u.type);
  return u;
}

function spawnFoe(sim: Sim, foeId: string, x?: number): Unit {
  const spec = FOE[foeId];
  const jitter = sim.rng.int(-6, 6) * SUB;
  return spawnUnit(sim, 1, spec, 'foe', (x ?? FRONT[1] - 20 * SUB) + jitter, sim.pow);
}

/**
 * 시험 · 개발용: 기운 · 대기 · 한도를 거치지 않고 유닛 하나를 x(px) 에 세운다 (영웅 · 요괴 · 보스 id).
 * 영웅은 그 편의 레벨 배율, 요괴 · 보스는 판의 pow(대전은 100). 실제 판(입력)에서는 쓰지 않는다.
 */
export function placeUnit(sim: Sim, side: Side, id: string, xPx: number): Unit {
  const hero = HERO[id];
  if (hero) return spawnUnit(sim, side, hero, 'hero', xPx * SUB, sim.lvPct[side][id]);
  const boss = BOSS[id];
  const spec = boss ?? FOE[id];
  if (!spec) throw new ConfigError(`unknown unit ${id}`);
  return spawnUnit(sim, side, spec, boss ? 'boss' : 'foe', xPx * SUB, sim.pow);
}

// ─── 입력 ───────────────────────────────────────────────────

function sortInputs(list: readonly Input[]): Input[] {
  return [...list].sort((a, b) => a[1] - b[1] || KIND_ORDER[a[2]] - KIND_ORDER[b[2]] || (a[3] ?? 0) - (b[3] ?? 0));
}

function doSummon(sim: Sim, side: Side, slot: number): void {
  const id = sim.decks[side][slot];
  if (!id) return;
  const why = summonBlock(sim, side, slot);
  if (why) {
    sim.events.push({ t: 'denied', side, kind: 'summon', slot, why: why === 'over' ? 'cap' : why });
    return;
  }
  const h = HERO[id];
  const n = Math.min(h.count ?? 1, FIELD_CAP - fieldCount(sim, side));
  sim.energy[side] -= h.cost * MILLI;
  sim.cd[side][slot] = h.cd;
  const d = dirOf(side);
  const base = FRONT[side] + d * 20 * SUB;
  for (let i = 0; i < n; i++) {
    const jitter = sim.rng.int(-4, 4) * SUB;
    spawnUnit(sim, side, h, 'hero', base - d * i * 14 * SUB + jitter, sim.lvPct[side][id]);
  }
  stat(sim, side, id).summons++;
  sim.events.push({ t: 'summon', side, slot, type: id, n });
}

function doJar(sim: Sim, side: Side): void {
  const lv = sim.jar[side];
  if (lv >= JAR.length - 1) {
    sim.events.push({ t: 'denied', side, kind: 'jar', why: 'max' });
    return;
  }
  const cost = JAR[lv].cost * MILLI;
  if (sim.energy[side] < cost) {
    sim.events.push({ t: 'denied', side, kind: 'jar', why: 'energy' });
    return;
  }
  sim.energy[side] -= cost;
  sim.jar[side] = lv + 1;
  sim.events.push({ t: 'jar', side, level: lv + 1 });
}

/** 성 필살기 (입력 'drum'): 천둥 북 · 얼음 종 · 보급 나팔 */
function doDrum(sim: Sim, side: Side): void {
  if (!drumReady(sim, side)) {
    sim.events.push({ t: 'denied', side, kind: 'drum', why: 'notready' });
    return;
  }
  sim.drum[side] = 0;
  const d = dirOf(side);
  const kind = sim.skill[side];
  if (kind === 'bell') {
    const far = BELL.range * SUB;
    let n = 0;
    for (const e of sim.units) {
      if (e.side === side || e.hp <= 0 || e.leapT > 0) continue;
      if ((e.x - FRONT[side]) * d > far) continue;
      n++;
      e.stun = Math.max(e.stun, e.isBoss ? Math.floor(BELL.stun / 2) : BELL.stun);
      e.slow = Math.max(e.slow, BELL.slow);
      e.dash = false;
    }
    sim.events.push({ t: 'skill', side, kind, hits: n });
    return;
  }
  if (kind === 'horn') {
    sim.energy[side] = Math.max(sim.energy[side], Math.min(energyMax(sim, side), sim.energy[side] + HORN.energy * MILLI));
    sim.haste[side] = HORN.haste;
    sim.events.push({ t: 'skill', side, kind, hits: 0 });
    return;
  }
  const reach = DRUM.range * SUB;
  let hits = 0;
  for (const e of sim.units) {
    if (e.side === side || e.hp <= 0 || e.leapT > 0) continue;
    if ((e.x - FRONT[side]) * d > reach) continue;
    hits++;
    const dmg = e.isBoss ? Math.floor((DRUM.dmg * DRUM.bossPct) / 100) : DRUM.dmg;
    hurt(sim, e, dmg, side, '', -1, 'drum', true);
    knockBack(e, DRUM.knock * SUB);
    e.stun = Math.max(e.stun, DRUM.stun);
  }
  sim.events.push({ t: 'drum', side, hits });
  reap(sim);
}

function endMatch(sim: Sim, winner: Side | -1): void {
  sim.over = true;
  sim.winner = winner;
  sim.endTick = sim.tick;
  sim.events.push(sim.quitBy !== null ? { t: 'end', winner, quitBy: sim.quitBy } : { t: 'end', winner });
}

function applyInputs(sim: Sim, inputs: readonly Input[]): void {
  if (!inputs.length) return;
  const list = sortInputs(inputs);
  const quits = list.filter((i) => i[2] === 'quit').map((i) => i[1]);
  if (quits.length) {
    const both = quits.includes(0) && quits.includes(1);
    sim.quitBy = both ? -1 : quits[0];
    endMatch(sim, both ? -1 : ((1 - quits[0]) as Side));
    return;
  }
  for (const [, side, kind, arg] of list) {
    if (sim.mode === 'solo' && side === 1) continue;
    if (kind === 'summon') doSummon(sim, side, arg ?? -1);
    else if (kind === 'jar') doJar(sim, side);
    else if (kind === 'drum') doDrum(sim, side);
  }
}

// ─── 요괴 지휘 (혼자하기 1편) ────────────────────────────────

function foeCount(sim: Sim): number {
  let n = 0;
  for (const u of sim.units) if (u.side === 1 && !u.isBoss) n++;
  return n;
}

function heroesNear(sim: Sim, side: Side, reach: number): number {
  let n = 0;
  const d = dirOf(side);
  for (const u of sim.units) if (u.side !== side && (u.x - FRONT[side]) * d <= reach) n++;
  return n;
}

/** 무한 방어의 요괴 지휘: 물결마다 세기 · 차오름 · 한도 · 요괴 종류가 오르고, 4물결마다 보스가 나온다 */
function endlessDirector(sim: Sim): void {
  const f = sim.foe;
  const w = Math.floor(sim.tick / ENDLESS.waveTicks);
  if (w !== sim.wave) {
    sim.wave = w;
    sim.pow = endlessPow(w);
    sim.foeRegen = endlessRegen(w);
    f.next = null;
    sim.events.push({ t: 'wave', n: w + 1, pow: sim.pow });
    const boss = endlessBoss(w);
    if (boss) {
      const u = spawnUnit(sim, 1, BOSS[boss], 'boss', FRONT[1] - 30 * SUB, sim.pow);
      sim.events.push({ t: 'boss', id: u.id, type: u.type });
    }
  }
  if (w >= ENDLESS.drumFromWave && drumReady(sim, 1) && heroesNear(sim, 1, DRUM.range * SUB) >= 3) doDrum(sim, 1);
  if (f.gap > 0) {
    f.gap--;
    return;
  }
  if (foeCount(sim) >= endlessCap(w)) return;
  if (f.next === null) f.next = sim.foeRng.weighted(endlessPool(w));
  const cost = FOE[f.next].cost * MILLI;
  if (sim.energy[1] < cost) return;
  sim.energy[1] -= cost;
  spawnFoe(sim, f.next);
  f.next = null;
  f.gap = Math.max(3, 8 - Math.floor(w / 2));
}

function director(sim: Sim): void {
  const st = sim.stage!;
  const f = sim.foe;
  while (f.scriptIdx < st.script.length && st.script[f.scriptIdx][0] <= sim.tick) {
    const [, id, n] = st.script[f.scriptIdx++];
    for (let i = 0; i < n; i++) spawnFoe(sim, id, FRONT[1] - (20 + i * 16) * SUB);
  }
  // 요괴 성 북: 영웅이 성 앞에 셋 이상, 또는 성이 반 아래로 내려왔을 때 하나라도
  if (st.drum && drumReady(sim, 1)) {
    const near = heroesNear(sim, 1, DRUM.range * SUB);
    if (near >= 3 || (near >= 1 && sim.castle[1] * 2 < sim.castleMax[1])) doDrum(sim, 1);
  }
  if (f.gap > 0) {
    f.gap--;
    return;
  }
  if (foeCount(sim) >= FOE_CAP) return;
  if (f.next === null) {
    const pool = st.style === 'rush' ? st.pool.map(([id, w]) => [id, FOE[id].cost <= 15 ? w * 2 : w] as const) : st.pool;
    f.next = sim.foeRng.weighted(pool);
  }
  const cost = FOE[f.next].cost * MILLI;
  let go = false;
  switch (st.style) {
    case 'steady':
    case 'rush':
      go = sim.energy[1] >= cost;
      break;
    case 'burst': {
      const goal = 120_000 + st.region * 8_000;
      if (!f.releasing && sim.energy[1] >= goal) f.releasing = true;
      if (f.releasing && sim.energy[1] < cost) f.releasing = false;
      go = f.releasing;
      break;
    }
    case 'turtle':
      go = sim.energy[1] >= cost && (heroesNear(sim, 1, 1000 * SUB) > 0 || sim.energy[1] >= 200_000 || sim.tick >= MATCH_TICKS);
      break;
  }
  if (!go) return;
  sim.energy[1] -= cost;
  spawnFoe(sim, f.next);
  f.next = null;
  f.gap = st.style === 'rush' ? 4 : 8;
}

// ─── 피해 ───────────────────────────────────────────────────

function hardenPct(sim: Sim, u: Unit): number {
  const a = u.spec.ability;
  if (a?.kind !== 'harden') return 0;
  return Math.min(a.maxPct, Math.floor((sim.tick - u.born) / TPS));
}

function nearOwnCastle(u: Unit): boolean {
  return (u.x - FRONT[u.side]) * dirOf(u.side) <= DOG_HOME;
}

/**
 * 유닛에 피해. pierce = 방패 무시 (광선 · 독 · 북). srcId -1 = 성 · 북.
 * 이미 이번 틱에 쓰러진 유닛은 더 맞지 않는다 (처치는 먼저 때린 쪽).
 */
function hurt(sim: Sim, e: Unit, dmg: number, srcSide: Side, srcType: string, srcId: number, kind: HitKind, pierce: boolean): number {
  if (e.hp <= 0 || e.leapT > 0) return 0;
  if (e.hidden && kind !== 'drum') return 0;
  if (!pierce) {
    const sh = (e.spec.shield ?? 0) + (kind === 'melee' ? e.spec.armor ?? 0 : 0) + hardenPct(sim, e);
    if (sh > 0) dmg = Math.floor((dmg * (100 - sh)) / 100);
  }
  if (e.spec.home && nearOwnCastle(e)) dmg = Math.floor((dmg * 80) / 100);
  if (dmg < 1) dmg = 1;
  const real = Math.min(dmg, e.hp);
  e.hp -= dmg;
  if (srcType) stat(sim, srcSide, srcType).dmgUnits += real;
  if (e.hp <= 0) {
    e.killer = srcSide;
    e.killerType = srcType;
  }
  sim.events.push({ t: 'hit', id: e.id, from: srcId, side: srcSide, dmg: real, x: e.x, kind });
  return real;
}

function knockBack(e: Unit, dist: number): void {
  const w = e.spec.weight ?? 100;
  const k = Math.floor((dist * w) / 100);
  if (k <= 0) return;
  e.x = clampX(e.x - dirOf(e.side) * k);
  e.dash = false;
}

/** 성 피해. owner = 성 주인. 보스 성은 보스가 쓰러질 때까지 막힌다 */
function hitCastle(sim: Sim, owner: Side, dmg: number, srcSide: Side, srcType: string): void {
  if (sim.castle[owner] <= 0) return;
  if (owner === 1 && (sim.endless || (sim.boss && !sim.boss.killed))) {
    sim.events.push({ t: 'castle', side: owner, dmg: 0, hp: sim.castle[owner], blocked: true });
    return;
  }
  if (sim.overtime) dmg = Math.floor((dmg * CASTLE.overtimeNum) / CASTLE.overtimeDen);
  const real = Math.min(dmg, sim.castle[owner]);
  sim.castle[owner] -= real;
  if (srcType) stat(sim, srcSide, srcType).dmgCastle += real;
  sim.events.push({ t: 'castle', side: owner, dmg: real, hp: sim.castle[owner], blocked: false });
}

/** 쓰러진 유닛 정리: 되살아남 · 현상금 · 처치 수 · 보스 → 성문 */
function reap(sim: Sim): void {
  let any = false;
  for (const u of sim.units) if (u.hp <= 0) any = true;
  if (!any) return;
  const keep: Unit[] = [];
  for (const u of sim.units) {
    if (u.hp > 0) {
      keep.push(u);
      continue;
    }
    if (u.revive > 0) {
      u.revive--;
      u.hp = Math.floor(u.maxHp / 2);
      u.poisonT = 0;
      u.poisonPow = 0;
      u.stun = 0;
      sim.events.push({ t: 'revive', id: u.id, x: u.x });
      keep.push(u);
      continue;
    }
    sim.events.push({ t: 'death', id: u.id, side: u.side, type: u.type, x: u.x, by: u.killer });
    if (u.killer !== -1) {
      const k = u.killer;
      sim.energy[k] = Math.min(energyMax(sim, k), sim.energy[k] + u.spec.bounty * MILLI);
      if (u.killerType) stat(sim, k, u.killerType).kills++;
    }
    if (u.isBoss && sim.boss && sim.boss.id === u.id) {
      sim.boss.killed = true;
      sim.events.push({ t: 'gate' });
    }
  }
  sim.units = keep;
}

// ─── 틱 단계 ────────────────────────────────────────────────

function economy(sim: Sim): void {
  for (const s of [0, 1] as const) {
    const max = energyMax(sim, s);
    if (sim.energy[s] < max) sim.energy[s] = Math.min(max, sim.energy[s] + energyRegen(sim, s));
    const cd = sim.cd[s];
    for (let i = 0; i < 6; i++) if (cd[i] > 0) cd[i]--;
    if (sim.haste[s] > 0) {
      sim.haste[s]--;
      for (let i = 0; i < 6; i++) if (cd[i] > 0) cd[i]--;
    }
    if (sim.drum[s] < sim.drumMax[s]) sim.drum[s]++;
  }
  const b = sim.boss;
  if (b && !b.out && sim.tick >= BOSS_OUT_TICK) {
    b.out = true;
    const u = spawnUnit(sim, 1, BOSS[b.type], 'boss', FRONT[1] - 30 * SUB, sim.pow);
    b.id = u.id;
    sim.events.push({ t: 'boss', id: u.id, type: u.type });
  }
}

function statuses(sim: Sim): void {
  const t = sim.tick;
  for (const u of sim.units) {
    if (u.slow > 0) u.slow--;
    if (u.poisonT > 0) {
      if (u.poisonT % 10 === 0) hurt(sim, u, u.poisonPow, (1 - u.side) as Side, u.poisonSrc, -1, 'poison', true);
      if (--u.poisonT === 0) u.poisonPow = 0;
    }
    const s = u.spec;
    if (s.regen && t % 10 === 0 && u.hp > 0 && u.hp < u.maxHp) u.hp = Math.min(u.maxHp, u.hp + s.regen);
    const cyc = s.ghost ?? s.burrow;
    if (cyc && u.leapT === 0) {
      u.cyc++;
      u.hidden = u.cyc % (cyc[0] + cyc[1]) >= cyc[0];
    }
    if (s.heal && u.hp > 0 && --u.healT <= 0) {
      u.healT = HEAL_EVERY;
      const amount = Math.floor((s.heal * (u.isFoe ? 100 : sim.lvPct[u.side][u.type])) / 100);
      for (const a of sim.units) {
        if (a.side !== u.side || a.hp <= 0 || a.hp >= a.maxHp) continue;
        if (Math.abs(a.x - u.x) > HEAL_RADIUS) continue;
        const add = Math.min(amount, a.maxHp - a.hp);
        a.hp += add;
        sim.events.push({ t: 'heal', id: a.id, amount: add, x: a.x });
      }
    }
  }
  for (const s of [0, 1] as const) {
    if (sim.castlePoisonT[s] > 0) {
      if (sim.castlePoisonT[s] % 10 === 0) hitCastle(sim, s, CASTLE_POISON, (1 - s) as Side, sim.castlePoisonSrc[s]);
      sim.castlePoisonT[s]--;
    }
  }
  reap(sim);
}

/** 피해 예약 (결정 단계에서 모았다가 한꺼번에 적용 — 유닛 순서가 결과를 바꾸지 않게) */
interface Op {
  src: Unit | null;
  srcSide: Side;
  tgt: Unit | null;
  /** tgt 가 null 이면 이 편의 성 */
  castle: Side | -1;
  dmg: number;
  kind: HitKind;
  pierce: boolean;
  knock: number;
  slow: boolean;
  poison: boolean;
}

function op(src: Unit | null, srcSide: Side, tgt: Unit | null, castle: Side | -1, dmg: number, kind: HitKind, extra: Partial<Op> = {}): Op {
  return { src, srcSide, tgt, castle, dmg, kind, pierce: false, knock: 0, slow: false, poison: false, ...extra };
}

function nearestEnemy(u: Unit, foes: readonly Unit[], reach: number, filter?: (e: Unit) => boolean): Unit | null {
  let best: Unit | null = null;
  let bd = 0;
  for (const e of foes) {
    if (!targetable(e) || !canHit(u, e)) continue;
    const a = ahead(u, e.x);
    if (a < -BACK || a > reach) continue;
    if (filter && !filter(e)) continue;
    if (!best || a < bd) {
      best = e;
      bd = a;
    }
  }
  return best;
}

function castleInRange(u: Unit): boolean {
  return ahead(u, FRONT[1 - u.side]) <= u.range;
}

function poisonPowOf(e: Unit): number {
  const p = 1 + Math.floor((e.maxHp * POISON_PERMIL) / 1000);
  return e.isBoss ? Math.min(10, p) : p;
}

/** 한 유닛의 공격 → ops */
function attack(sim: Sim, u: Unit, tgt: Unit | null, foes: readonly Unit[], ops: Op[]): void {
  const s = u.spec;
  let dmg = u.atk;
  if (s.home && nearOwnCastle(u)) dmg = Math.floor((dmg * 3) / 2);
  u.timer = s.atkCd;
  u.atkAt = sim.tick;
  u.act = 'attack';
  const enemyCastle = (1 - u.side) as Side;
  if (s.beam) {
    const end = u.x + dirOf(u.side) * u.range;
    sim.events.push({ t: 'shot', from: u.id, side: u.side, type: u.type, x0: u.x, x1: end });
    for (const e of foes) {
      if (!targetable(e)) continue;
      const a = ahead(u, e.x);
      if (a < -BACK || a > u.range) continue;
      ops.push(op(u, u.side, e, -1, dmg, 'beam', { pierce: true }));
    }
    if (castleInRange(u)) ops.push(op(u, u.side, null, enemyCastle, dmg, 'beam'));
    u.tgt = tgt ? tgt.id : -2;
    return;
  }
  if (!tgt) {
    // 성 공격
    u.tgt = -2;
    if (isRanged(u)) sim.events.push({ t: 'shot', from: u.id, side: u.side, type: u.type, x0: u.x, x1: FRONT[enemyCastle] });
    ops.push(op(u, u.side, null, enemyCastle, s.castleAtk ?? dmg, isRanged(u) ? 'shot' : 'melee', { poison: !!s.poison }));
    if (u.dash) u.dash = false;
    return;
  }
  u.tgt = tgt.id;
  if (s.leap) {
    if (tgt.air) dmg *= 2;
    else if (isRanged(tgt)) dmg *= 2;
  }
  if (u.dash) {
    dmg *= 3;
    u.dash = false;
  }
  if (u.strike) {
    dmg *= 2;
    u.strike = false;
  }
  if (isRanged(u)) sim.events.push({ t: 'shot', from: u.id, side: u.side, type: u.type, x0: u.x, x1: tgt.x });
  if (s.splash) {
    ops.push(op(u, u.side, tgt, -1, dmg, 'splash'));
    const r = s.splash * SUB;
    const side = Math.floor((dmg * SPLASH_PCT) / 100);
    for (const e of foes) {
      if (e === tgt || e.air || !targetable(e)) continue;
      if (Math.abs(e.x - tgt.x) > r) continue;
      ops.push(op(u, u.side, e, -1, side, 'splash'));
    }
    return;
  }
  ops.push(op(u, u.side, tgt, -1, dmg, isRanged(u) ? 'shot' : 'melee', { knock: s.knock ?? 0, slow: !!s.slow, poison: !!s.poison }));
  if (s.cleave) {
    // 호랑이: 바로 옆(40px)의 다른 적 둘까지 절반 피해
    const r = CLEAVE_PX * SUB;
    let n = 0;
    for (const e of foes) {
      if (n >= s.cleave || e === tgt || !targetable(e) || !canHit(u, e)) continue;
      if (Math.abs(e.x - tgt.x) > r) continue;
      ops.push(op(u, u.side, e, -1, Math.floor(dmg / 2), 'melee'));
      n++;
    }
  }
}

/** 한 유닛의 이번 틱 결정 */
function decide(sim: Sim, u: Unit, foes: readonly Unit[], ops: Op[]): void {
  u.move = false;
  if (u.stun > 0) {
    u.stun--;
    u.act = 'stun';
    return;
  }
  if (u.leapT > 0) {
    u.leapT--;
    u.x = u.leapTo + Math.floor(((u.leapFrom - u.leapTo) * u.leapT) / LEAP_TICKS);
    u.act = 'leap';
    if (u.leapT === 0) u.hidden = false;
    return;
  }
  if (u.hidden) {
    u.act = 'hidden';
    u.move = true;
    return;
  }
  if (u.timer > 0 && !(u.slow > 0 && sim.tick % 4 === 0)) u.timer--;
  const s = u.spec;
  const ready = u.timer === 0;

  // 고양이: 가까운 적 가운데 체력이 가장 적은 적에게
  if (s.hunt) {
    let best: Unit | null = null;
    const reach = s.hunt * SUB;
    for (const e of foes) {
      if (!targetable(e) || !canHit(u, e)) continue;
      const a = ahead(u, e.x);
      if (a < -BACK || a > reach) continue;
      if (!best || e.hp < best.hp || (e.hp === best.hp && a < ahead(u, best.x))) best = e;
    }
    if (best) {
      if (Math.abs(best.x - u.x) <= u.range) {
        if (ready) attack(sim, u, best, foes, ops);
        else u.act = 'idle';
      } else {
        u.move = true;
        u.act = 'walk';
        u.tgt = best.id;
      }
      return;
    }
  }

  // 공성(돼지): 유닛은 상대하지 않고 성까지 걸어간다
  if (s.siege) {
    if (castleInRange(u)) {
      if (ready) attack(sim, u, null, foes, ops);
      else u.act = 'idle';
    } else {
      u.move = true;
      u.act = 'walk';
    }
    return;
  }

  // 말 돌격: 원거리 · 보스에게 첫 공격 3배. 쥐 · 개에 부딪히면 걸려 넘어진다(기절, 돌격 끝)
  if (u.dash) {
    const t = nearestEnemy(u, foes, u.range, (e) => !!e.spec.stopsDash || isRanged(e) || e.isBoss);
    if (t && t.spec.stopsDash) {
      u.dash = false;
      u.stun = TRIP_TICKS;
      u.act = 'stun';
      sim.events.push({ t: 'ability', id: u.id, kind: 'trip', x: u.x });
      return;
    }
    if (t) {
      if (ready) attack(sim, u, t, foes, ops);
      else u.act = 'idle';
      return;
    }
    if (castleInRange(u)) {
      if (ready) attack(sim, u, null, foes, ops);
      else u.act = 'idle';
      return;
    }
    u.move = true;
    u.act = 'walk';
    return;
  }

  // 돼지: 성이 닿으면 성부터
  if (s.castleAtk && castleInRange(u)) {
    if (ready) attack(sim, u, null, foes, ops);
    else u.act = 'idle';
    return;
  }

  let tgt: Unit | null = null;
  if (s.leap) {
    // 원숭이: 머리 위(앞뒤 140px)의 하늘 유닛부터 뛰어올라 친다
    let bd = 0;
    for (const e of foes) {
      if (!e.air || !targetable(e)) continue;
      const d = Math.abs(e.x - u.x);
      if (d <= MONKEY_AIR_PX * SUB && (!tgt || d < bd)) {
        tgt = e;
        bd = d;
      }
    }
  }
  if (!tgt) tgt = nearestEnemy(u, foes, u.range);

  // 원숭이 도약: 앞줄과 맞닿으면 뒤쪽 원거리에게 한 번 뛰어든다
  if (s.leap && !u.leapUsed && tgt && !tgt.air) {
    const back = nearestEnemy(u, foes, LEAP_REACH, (e) => isRanged(e) && !e.air && ahead(u, e.x) > u.range);
    if (back) {
      u.leapUsed = true;
      u.leapFrom = u.x;
      u.leapTo = clampX(back.x - dirOf(u.side) * 30 * SUB);
      u.leapT = LEAP_TICKS;
      u.strike = true;
      u.act = 'leap';
      sim.events.push({ t: 'leap', id: u.id, x0: u.leapFrom, x1: u.leapTo });
      return;
    }
  }

  if (tgt) {
    if (ready) attack(sim, u, tgt, foes, ops);
    else u.act = 'idle';
    return;
  }
  if (castleInRange(u)) {
    if (ready) attack(sim, u, null, foes, ops);
    else u.act = 'idle';
    return;
  }
  u.move = true;
  u.act = 'walk';
  u.tgt = -1;
}

function arrows(sim: Sim, bySide: readonly [Unit[], Unit[]], ops: Op[]): void {
  for (const s of [0, 1] as const) {
    if (--sim.arrowT[s] > 0) continue;
    sim.arrowT[s] = CASTLE.arrowEvery;
    const d = dirOf(s);
    const reach = CASTLE.arrowRange * SUB;
    let best: Unit | null = null;
    let bd = 0;
    for (const e of bySide[1 - s]) {
      if (!targetable(e)) continue;
      const a = (e.x - FRONT[s]) * d;
      if (a > reach) continue;
      if (!best || a < bd) {
        best = e;
        bd = a;
      }
    }
    if (!best) {
      sim.arrowT[s] = 1; // 다음 틱에 다시 본다
      continue;
    }
    sim.events.push({ t: 'shot', from: -1, side: s, type: 'arrow', x0: FRONT[s], x1: best.x });
    ops.push(op(null, s, best, -1, sim.arrowDmg[s], 'arrow'));
  }
}

function applyOps(sim: Sim, ops: readonly Op[]): void {
  for (const o of ops) {
    const srcType = o.src && !o.src.isFoe ? o.src.type : o.src ? o.src.type : '';
    const srcId = o.src ? o.src.id : -1;
    if (!o.tgt) {
      const owner = o.castle as Side;
      hitCastle(sim, owner, o.dmg, o.srcSide, srcType);
      if (o.poison && !(owner === 1 && sim.boss && !sim.boss.killed)) {
        sim.castlePoisonT[owner] = POISON_TICKS;
        sim.castlePoisonSrc[owner] = srcType;
      }
      continue;
    }
    const e = o.tgt;
    const real = hurt(sim, e, o.dmg, o.srcSide, srcType, srcId, o.kind, o.pierce);
    if (real <= 0) continue;
    if (o.knock) knockBack(e, o.knock * SUB);
    if (o.slow) e.slow = SLOW_TICKS;
    if (o.poison) {
      e.poisonT = POISON_TICKS;
      // 독은 2겹까지 쌓인다 (뱀 여럿이면 단단한 적이 빨리 녹는다)
      const p = poisonPowOf(e);
      e.poisonPow = Math.min(p * POISON_STACKS, e.poisonPow + p);
      e.poisonSrc = srcType;
    }
  }
}

function moveUnits(sim: Sim): void {
  for (const u of sim.units) {
    if (!u.move) continue;
    let v = u.dash ? pxSpeed(u.spec.dash!) : u.speed;
    if (u.slow > 0) v = Math.floor(v / 2);
    const x = u.x + dirOf(u.side) * v;
    // 상대 성 앞을 넘지 않는다
    u.x = clampX(x);
  }
}

function abilities(sim: Sim): void {
  const spawned: [string, number][] = [];
  for (const b of sim.units) {
    const a = b.spec.ability;
    if (!a || !('every' in a) || b.hp <= 0) continue;
    if (b.stun > 0) continue;
    if (--b.abilT > 0) continue;
    b.abilT = a.every;
    const enemies = sim.units.filter((e) => e.side !== b.side && targetable(e));
    switch (a.kind) {
      case 'stomp': {
        const r = a.radius * SUB;
        const hit = enemies.filter((e) => !e.air && Math.abs(e.x - b.x) <= r);
        if (!hit.length) {
          b.abilT = 10;
          break;
        }
        sim.events.push({ t: 'ability', id: b.id, kind: a.kind, x: b.x });
        for (const e of hit) {
          hurt(sim, e, Math.floor((a.dmg * sim.pow) / 100), b.side, b.type, b.id, 'stomp', true);
          knockBack(e, a.knock * SUB);
        }
        break;
      }
      case 'burn': {
        const r = a.radius * SUB;
        const hit = enemies.filter((e) => Math.abs(e.x - b.x) <= r);
        if (!hit.length) {
          b.abilT = 10;
          break;
        }
        sim.events.push({ t: 'ability', id: b.id, kind: a.kind, x: b.x });
        for (const e of hit) hurt(sim, e, Math.floor((a.dmg * sim.pow) / 100), b.side, b.type, b.id, 'burn', true);
        break;
      }
      case 'freeze': {
        const r = a.radius * SUB;
        let best: Unit | null = null;
        for (const e of enemies) {
          const d = Math.abs(e.x - b.x);
          if (d <= r && (!best || d < Math.abs(best.x - b.x))) best = e;
        }
        if (!best) {
          b.abilT = 10;
          break;
        }
        best.stun = Math.max(best.stun, a.stun);
        sim.events.push({ t: 'ability', id: b.id, kind: a.kind, x: best.x });
        break;
      }
      case 'blink': {
        const nx = clampX(b.x + dirOf(b.side) * a.dist * SUB);
        b.x = nx;
        sim.events.push({ t: 'ability', id: b.id, kind: a.kind, x: nx });
        break;
      }
      case 'summon':
        sim.events.push({ t: 'ability', id: b.id, kind: a.kind, x: b.x });
        for (let i = 0; i < a.n; i++) spawned.push([a.foe, b.x - dirOf(b.side) * (20 + i * 16) * SUB]);
        break;
    }
  }
  for (const [id, x] of spawned) spawnFoe(sim, id, x);
  reap(sim);
}

function combat(sim: Sim): void {
  const bySide: [Unit[], Unit[]] = [[], []];
  for (const u of sim.units) bySide[u.side].push(u);
  const ops: Op[] = [];
  for (const u of sim.units) decide(sim, u, bySide[1 - u.side], ops);
  arrows(sim, bySide, ops);
  applyOps(sim, ops);
  reap(sim);
  moveUnits(sim);
  abilities(sim);
}

function clock(sim: Sim): void {
  const dead0 = sim.castle[0] <= 0;
  const dead1 = sim.castle[1] <= 0;
  if (dead0 || dead1) {
    endMatch(sim, dead0 && dead1 ? -1 : dead1 ? 0 : 1);
    sim.tick++;
    return;
  }
  sim.tick++;
  if (sim.endless) {
    // 무한 방어: 연장전 없음. 끝까지 버티면 승리
    if (sim.tick >= sim.endTicks) endMatch(sim, 0);
    return;
  }
  if (sim.tick === MATCH_TICKS) {
    sim.overtime = true;
    sim.events.push({ t: 'overtime' });
  }
  if (sim.tick >= END_TICKS) {
    const a = sim.castle[0] * sim.castleMax[1];
    const b = sim.castle[1] * sim.castleMax[0];
    endMatch(sim, a > b ? 0 : b > a ? 1 : -1);
  }
}

/**
 * 한 틱 진행. inputs = 이 틱(sim.tick)에 적용할 입력 (틱 값은 보지 않는다, 순서는 상관없다).
 * 돌려주는 값 = 이번 틱의 사건 목록 (sim.events 와 같은 배열, 다음 stepSim 에서 새로 만든다).
 */
export function stepSim(sim: Sim, inputs: readonly Input[] = []): SimEvent[] {
  sim.events = [];
  if (sim.over) return sim.events;
  applyInputs(sim, inputs);
  if (sim.over) {
    sim.tick++;
    return sim.events;
  }
  if (sim.endless) endlessDirector(sim);
  else if (sim.mode === 'solo') director(sim);
  economy(sim);
  statuses(sim);
  combat(sim);
  clock(sim);
  return sim.events;
}

// ─── 해시 · 결과 ────────────────────────────────────────────

/** 락스텝 어긋남 확인용 상태 해시 (FNV-1a 32 → uint32). 틱 · 기운 · 단지 · 북 · 성 · 대기 · 유닛 · 난수 상태 */
export function hashState(sim: Sim): number {
  let h = 0x811c9dc5;
  const mix = (n: number) => {
    let v = n | 0;
    for (let i = 0; i < 4; i++) {
      h ^= v & 0xff;
      h = Math.imul(h, 0x01000193);
      v >>>= 8;
    }
  };
  mix(sim.tick);
  mix(sim.rng.s);
  mix(sim.foeRng.s);
  mix(sim.nextId);
  for (const s of [0, 1] as const) {
    mix(sim.energy[s]);
    mix(sim.jar[s]);
    mix(sim.drum[s]);
    mix(sim.castle[s]);
    for (const c of sim.cd[s]) mix(c);
    // 판본 1 과 해시가 같도록 나팔 효과가 있을 때만 섞는다
    if (sim.haste[s] > 0) mix(0x10000 + sim.haste[s]);
  }
  for (const u of sim.units) {
    mix(u.id);
    mix(u.x);
    mix(u.hp);
    mix(u.timer);
    mix(u.stun);
    mix(u.poisonT);
    mix((u.hidden ? 1 : 0) | (u.dash ? 2 : 0) | (u.leapUsed ? 4 : 0) | (u.strike ? 8 : 0) | (u.revive << 4));
  }
  return h >>> 0;
}

export interface SiegeResult {
  /** 0 = 왼쪽(혼자하기의 나), 1 = 오른쪽, -1 = 무승부 */
  winner: Side | -1;
  /** 끝난 틱 */
  ticks: number;
  /** [[남은 체력, 최대], [남은 체력, 최대]] */
  castle: [[number, number], [number, number]];
  /** 혼자하기 별 0..3 (승리 1 + 내 성 50 % 이상 1 + 2:00 안 1). 대전은 0 */
  stars: number;
  /** 편별 영웅(요괴)별 활약 */
  heroes: [Record<string, HeroStats>, Record<string, HeroStats>];
  /** 편별 일등공신 (없으면 null) */
  mvp: [string | null, string | null];
  /** 혼자하기에서 나온 요괴 · 보스 id (처음 나온 순) */
  foesSeen: string[];
  bossKilled: boolean;
  overtime: boolean;
  /** 항복 · 끊김으로 끝났으면 그 편 (둘 다 = -1) */
  quitBy?: Side | -1;
  /** 무한 방어: 끝났을 때의 물결 (1부터) */
  wave?: number;
}

/** 일등공신 점수 = 유닛 피해 + 성 피해 × 2 + 처치 × 30 */
export const mvpScore = (s: HeroStats) => s.dmgUnits + s.dmgCastle * 2 + s.kills * 30;

function pickMvp(stats: Record<string, HeroStats>, only?: (id: string) => boolean): string | null {
  let best: string | null = null;
  let bs = -1;
  for (const id of Object.keys(stats).sort()) {
    if (only && !only(id)) continue;
    const v = mvpScore(stats[id]);
    if (v > bs && (stats[id].summons > 0 || v > 0)) {
      best = id;
      bs = v;
    }
  }
  return best;
}

export function resultOf(sim: Sim): SiegeResult {
  const win0 = sim.winner === 0;
  let stars = 0;
  if (sim.mode === 'solo' && win0 && !sim.endless) {
    stars = 1;
    if (sim.castle[0] * 2 >= sim.castleMax[0]) stars++;
    if (sim.endTick <= STAR3_TICKS) stars++;
  }
  const r: SiegeResult = {
    winner: sim.winner,
    ticks: sim.endTick >= 0 ? sim.endTick : sim.tick,
    castle: [
      [Math.max(0, sim.castle[0]), sim.castleMax[0]],
      [Math.max(0, sim.castle[1]), sim.castleMax[1]],
    ],
    stars,
    heroes: [sim.stats[0], sim.stats[1]],
    mvp: [pickMvp(sim.stats[0], (id) => !!HERO[id]), pickMvp(sim.stats[1])],
    foesSeen: [...sim.foesSeen],
    bossKilled: !!sim.boss?.killed,
    overtime: sim.overtime,
  };
  if (sim.quitBy !== null) r.quitBy = sim.quitBy;
  if (sim.endless) r.wave = Math.max(1, sim.wave + 1);
  return r;
}
