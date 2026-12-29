/**
 * 전투 한 판 (그리기 · 소리와 떨어진 순수 계산). 화면(gfx/)은 여기 값을 그리고 events 를 연출로 바꾼다.
 * scripts/bot.ts 와 tests/ 는 화면 없이 이것만 돌린다. 1/60초씩 step() 한다.
 */
import { BASE, CHESTS, DIFFS, ELITE, GOBLIN, K, KNIGHTS, MOB, REGIONS, SHRINES, WELL, curve, elemMul, mobAtkRamp, mobHpRamp, type BossMove, type Elem, type Role, type Sex, type ShrineId } from '../../../../supabase/functions/_shared/edungeon/data.ts';
import { armAt, type Arm } from '../../../../supabase/functions/_shared/edungeon/gear.ts';
import { RULES, VARY, bossMoves, type Art } from '../../../../supabase/functions/_shared/edungeon/foes.ts';
import { floorOf, mobLife, sexOf, wildOf, skillNow, statsOf, type EdState, type Run, type SkillNow, type Stats } from '../../../../supabase/functions/_shared/edungeon/rules.ts';
import { PET, PETS } from '../../../../supabase/functions/_shared/edungeon/pets.ts';
import { goalOf, type Floor, type Seal, type Spot } from '../../../../supabase/functions/_shared/edungeon/floor.ts';

export const DT = 1 / 60;
export interface Input {
  mx: number; mz: number; attack: boolean;
  /** 이번에 누른 것 (step 이 읽고 지운다) */
  skill: number; potion: boolean; /** 마나 물약 */ mana?: boolean;
  /** PC 마우스가 가리키는 바닥 (없으면 자동 조준) */
  aim: { x: number; z: number } | null;
}
export type Ev =
  | { t: 'swing'; n: number; x: number; z: number; dir: number; r: number; full: boolean; /** 멀리 쏘는 공격 */ far?: boolean }
  | { t: 'hit'; x: number; z: number; dmg: number; crit: boolean; kind: 'good' | 'bad' | 'plain' | 'dot' }
  | { t: 'kill'; x: number; z: number; mob: Mob }
  | { t: 'hurt'; dmg: number } | { t: 'heal'; v: number } | { t: 'shake'; v: number }
  | { t: 'skill'; i: number; x: number; z: number; dir: number; r: number }
  | { t: 'zap'; x: number; z: number; tx: number; tz: number }
  | { t: 'boom'; x: number; z: number; r: number; elem: Elem }
  | { t: 'cut'; x: number; z: number; dir: number } | { t: 'pet'; x: number; z: number } | /** 데리고 다니는 펫이 쳤다 */ { t: 'pal'; x: number; z: number; tx: number; tz: number; elem: Elem; far: boolean } | { t: 'chest'; x: number; z: number; v: number; items: number[] } | { t: 'shrine'; x: number; z: number; id: ShrineId } | { t: 'goblin'; how: 'seen' | 'gone' | 'got'; items?: number[] } | { t: 'block' }
  | { t: 'drop'; loot: Loot } | { t: 'pick'; loot: Loot } | { t: 'potion' } | { t: 'mana' } | { t: 'step' }
  | /** 몬스터의 기술 · 폭발이 터졌다 */ { t: 'burst'; tell: Tell } | /** 몬스터가 때렸다 */ { t: 'claw'; x: number; z: number; dir: number; elem: Elem; r: number } | /** 적의 화살이 부서졌다 */ { t: 'pop'; x: number; z: number; elem: Elem }
  | /** 봉인석을 깼다 · 봉인이 풀렸다 · 봉인된 목표를 쳤다 */ { t: 'seal'; x: number; z: number; got: number; need: number } | { t: 'unseal'; x: number; z: number } | { t: 'sealed'; x: number; z: number }
  | /** 저주받은 상자: 몰려온다 · 풀렸다 */ { t: 'curse'; x: number; z: number; wave: number } | { t: 'uncurse'; x: number; z: number } | /** 차원문을 지났다 */ { t: 'gate'; x: number; z: number; tx: number; tz: number } | /** 떠도는 구슬에 닿았다 */ { t: 'blade'; x: number; z: number }
  | { t: 'boss' } | { t: 'phase' } | { t: 'aggro' } | { t: 'shoot'; x: number; z: number } | { t: 'nomana' } | { t: 'locked' } | /** 보스의 큰 공격이 터졌다 */ { t: 'blast'; tell: Tell } | { t: 'warp'; x: number; z: number; tx: number; tz: number } | { t: 'drain'; x: number; z: number } | { t: 'revive' } | /** 같이 하기: 쓰러졌다 · 동료 곁에서 일어났다 */ { t: 'down' } | { t: 'rise' } | { t: 'end'; won: boolean };

export interface Mob {
  id: number; role: Role; trait: number; x: number; z: number; r: number; dir: number; hp: number; max: number; atk: number; speed: number; scale: number;
  st: 'idle' | 'move' | 'wind' | 'rest' | 'fuse' | 'stun'; t: number; kx: number; kz: number; flash: number; walk: number;
  /** 원소 상태가 남은 시간 · 다음 지속 피해까지 */ stat: number; tick: number; dead: boolean; pulse: number; room: number; summoned: boolean; cd: number; /** 지휘관 곁: 이때까지 빠르고 단단하다 */ led?: number; /** 흡혈한 횟수 */ sips?: number;
  /** 동료의 물 · 땅 원소가 남긴 느림 · 약함 (초) */ slowT?: number; softT?: number;
  /** 손님 기기: 방장이 알려 준 자리 · 내가 민 만큼의 어긋남 (곧 사라진다) */ bx?: number; bz?: number; ox?: number; oz?: number;
  /** 보스: 지금 하는 큰 공격과 그 준비 시간 (몸짓을 고르는 데 쓴다) */ mv?: BossMove | null; mvLen?: number;
  /** 열쇠지기 · 저주받은 상자가 부른 것 (things 번호) */ key?: boolean; cur?: number;
  /** 변종(foes.ts VARY) · 고향 지역 · 작은 떼 */ v: number; kin: number; tiny?: boolean; /** 다음 기술까지 · 지금 준비하는 기술 · 그 자리 */ artT: number; art?: Art | 'big' | null; ax?: number; az?: number; /** 어둠의 손: 남은 수 · 다음까지 */ hands?: number; pulse2?: number;
}
export interface Shot { x: number; z: number; vx: number; vz: number; r: number; life: number; dmg: number; mine: boolean; hit: Set<number> | null;
  /** 기본 공격(마력을 채운다) · 남은 꿰뚫기 · 터지는 넓이 · 적을 쫓아간다 · 화살 모양 */ basic?: boolean; pierce?: number; boom?: number; home?: boolean; arrow?: boolean; /** 기절 초 */ stun?: number; /** 크게 굴러가는 덩어리 */ wave?: boolean; /** 쏜 몬스터의 원소 */ e?: Elem }
export interface Zone { x: number; z: number; r: number; t: number; every: number; next: number; dmg: number; pull: boolean; follow: boolean; kind: 'skill' | 'trail' | 'meteor' | 'spike'; /** 작은 운석 */ small?: boolean; /** 나아가는 회오리 */ vx?: number; vz?: number; stun?: number; /** 솟은 뒤로 흐른 시간 */ up?: number }
/** 함께 싸우는 것: 물 정령(따라다니며 쏜다) · 돌 거인과 그림자 하인(쫓아가 친다) · 번개 탑(제자리에서 쏜다) */
export interface Pet { elem: Elem; x: number; z: number; dir: number; t: number; max: number; next: number; every: number; k: SkillNow; hit: number; walk: number }
/** 데리고 다니는 펫 (보스의 알). i = PETS 번호 */
export interface Pal { i: number; rare: boolean; x: number; z: number; dir: number; next: number; hit: number; walk: number }
/** 상자 · 성소. used: 연 뒤로 흐른 시간 (0 = 아직) */
export interface Thing { i: number; kind: Spot['kind']; v: number; x: number; z: number; room: number; used: number; /** 저주받은 상자 · 몰려오는 차례 (0 아직, 9 풀렸다) */ curse?: boolean; wave?: number }
/** 저주받은 상자: 몇 차례 · 떠도는 구슬: 빠르기 · 닿는 거리 · 함정 피해의 몇 배 */
export const CURSE = { waves: 2, near: 2.6 }, BLADE = { speed: 4.2, r: 0.95, dmg: 1 }, GATE = { hold: 0.7 };
/** 같은 층에 있는 동료 (net/coop.ts 가 매 순간 채운다). hp 는 0 ~ 1 */
export interface Ally { id: string; x: number; z: number; hp: number; dead: boolean; away: boolean }
/** 손님이 방장에게: 한 마리에게 준 것을 모은 것. px · pz 는 끌어당긴 만큼 */
export interface Hit { id: number; d: number; kx: number; kz: number; stun: number; slow: number; soft: number; px: number; pz: number; /** 내 화면에서는 쓰러졌다 */ dead: boolean; /** 준비 동작을 끊는다 */ cut: boolean }
/** 방장이 손님에게: 몬스터가 한 일 */
export type Cue = { t: 'tell'; tell: Tell } | { t: 'shot'; s: Shot } | { t: 'ev'; e: Ev } | { t: 'bomb'; x: number; z: number; dmg: number } | { t: 'hurt'; to: string; m: number; dmg: number } | { t: 'dead'; id: number; how: 'kill' | 'gone' };
/** 바닥의 빨간 예고 */
export interface Tell { shape: 'circle' | 'beam' | 'ring' | 'cone'; x: number; z: number; r: number; dir: number; w: number; t: number; max: number; dmg: number; hurtMobs: boolean; from: number; /** 쓴 몬스터의 원소 (없으면 지역의 것) */ e?: Elem; /** 하늘에서 떨어진다 */ sky?: boolean }
export interface Loot { x: number; z: number; kind: 'gold' | 'item' | 'orb' | 'gem'; mob: number; g: number; v: number; t: number; gone: boolean; want: boolean; /** 세트 조각 */ set?: boolean; /** 손가락으로 골랐다: 멀리서도 끌려온다 */ tap?: boolean }
export interface Hero {
  x: number; z: number; dir: number; hp: number; mp: number; vx: number; vz: number; walk: number; moving: boolean;
  /** 0 쉼 · 1~3 몇 타째 */ combo: number; atkT: number; atkLen: number; struck: boolean; chain: number; queued: boolean;
  cds: number[]; cast: number; castI: number; dash: { t: number; vx: number; vz: number; hit: Set<number>; sk: SkillNow; n: number; /** 구르기: 부딪쳐도 때리지 않는다 */ soft?: boolean; /** 뛰어올라 찍기: 내려설 때 터진다 */ land?: SkillNow; len?: number } | null;
  shield: number; shieldT: number; hurtT: number; rage: number; haste: number; dead: boolean;
  /** 남은 시간: 질풍(공격 속도) · 사냥꾼 세트(공격력) · 가시가 다시 솟을 때까지 */ gust: number; hunt: number; thornCd: number; /** 정전기가 다시 터질 때까지 */ volt: number; /** 불사조로 일어날 수 있다 */ egg: boolean;
  /** 칼에 두른 원소(기본 공격 강화) · 분신 베기 · 사방 쏘기 */ buff: { t: number; k: SkillNow } | null; cuts: { n: number; next: number; every: number; k: SkillNow } | null; bar: { t: number; next: number; a: number; k: SkillNow } | null;
  /** 성소의 축복 */ bless: { id: ShrineId; t: number; next: number } | null;
  /** 고유 효과: 쌓인 처치 · 남은 시간 · 골드 · 다시 일어나기 · 맞지 않은 시간 · 다음 스킬 두 배까지 · 센 기본 공격 수 · 발자국까지 */ feast: number; feastT: number; greed: number; second: boolean; safe: number; beat: number; surge: number; foot: number; oath: number;
  /** 신화 · 시즌의 힘: 문이 다시 열릴 때까지 · 별자리 쌓임과 남은 시간 · 무적 · 다시 살아날 때까지 · 주먹 쌓임과 남은 시간 · 센 치명타 · 고리의 남은 시간 · 붉은 달 쌓임 · 센 처치 · 번개까지 */
  gate: number; stars: number; starsT: number; holy: number; rise: number; fist: number; fistT: number; crits: number; loop: number; moon: number; fell: number; tideT: number; fell2: number;
}

/** 공격 판정이 나는 때 (누른 뒤 0.1초 안) · 한 번 휘두르는 시간 */
export const STRIKE = 0.07;
const SWING = [0.3, 0.3, 0.44];
const COMBO_M = [1, 1.1, 1.6];
const hyp = Math.hypot;
/** 함정: 솟는 간격 · 미리 붉어지는 시간 · 크기 · 돌격형 한 대의 몇 배 */
export const TRAP = { every: 3.6, warn: 1, r: 1.5, dmg: 1.6 };

export const newPal = (i: number, rare: boolean, h: { x: number; z: number }): Pal => ({ i, rare, x: h.x, z: h.z, dir: Math.PI, next: 1, hit: 0, walk: 0 });
/** 펫의 걸음: 적이 있으면 적에게, 없으면 기사 뒤쪽 곁으로 (동료의 펫도 같이 쓴다) */
export function walkPal(p: Pal, h: { x: number; z: number; dir: number }, to: { x: number; z: number } | null, dt: number, go: (dx: number, dz: number) => void): void {
  const gx = to ? to.x : h.x - Math.sin(h.dir - 1.15) * 1.7, gz = to ? to.z : h.z - Math.cos(h.dir - 1.15) * 1.7, d = hyp(gx - p.x, gz - p.z);
  if (hyp(h.x - p.x, h.z - p.z) > 11) { p.x = h.x; p.z = h.z; return; }
  if (d < 0.35) return; const v = Math.min(d, (to ? 6 : Math.min(9, 2.5 + d * 2.4)) * dt), dx = ((gx - p.x) / d) * v, dz = ((gz - p.z) / d) * v; go(dx, dz); p.walk += v;
  const a = Math.atan2(dx, dz) - p.dir; p.dir += Math.atan2(Math.sin(a), Math.cos(a)) * Math.min(1, dt * 10);
}
/** 고블린은 체력 8% 를 잃을 때마다 동전을 흘린다 */
const mineCoin = (m: Mob, dmg: number): boolean => Math.floor((m.hp + dmg) / (m.max * 0.08)) > Math.floor(Math.max(0, m.hp) / (m.max * 0.08));
/** 화면 없이도 쓰는 던전 (마을은 몬스터 없는 층) */
export interface Setup { st: EdState; run: Run | null; town?: Floor; rnd?: () => number; /** 이 등급부터 저절로 줍는다 */ autoPick?: number; /** 남의 판에 들어왔다: 몬스터는 방장 기기가 움직인다 */ guest?: boolean }

export class World {
  readonly floor: Floor; readonly run: Run | null; readonly stats: Stats; readonly skills: SkillNow[]; readonly elem: Elem; readonly sex: Sex; readonly arm: Arm; /** 멀리서 쏘는 직업 */ readonly far: boolean; readonly foe: Elem;
  readonly hero: Hero; mobs: Mob[] = []; shots: Shot[] = []; zones: Zone[] = []; tells: Tell[] = []; loot: Loot[] = []; pets: Pet[] = []; pal: Pal | null = null; private palM = 0; things: Thing[] = []; opened: number[] = [];
  events: Ev[] = [];
  /** 싸운 시간(초). 멈춤은 세지 않는다 */ time = 0; stop = 0; pots: number; potCd = 0; /** 마나 물약: 남은 수 · 다시 마실 때까지 */ manas: number; manaCd = 0; done: 'won' | 'lost' | null = null; endT = 0;
  kills: number[] = []; picks: number[] = []; gold = 0; boss: Mob | null = null; bossSeen = false; phase = 0; moveI = 0; weak = 0; callN = 0;
  // ── 같이 하기 (net/coop.ts) ── 혼자면 allies 가 비어 있고 아래는 쓰이지 않는다
  allies: Ally[] = []; guest: boolean; /** 사람 수에 따른 몬스터 체력 */ mul = 1; hits = new Map<number, Hit>(); cues: Cue[] = []; /** 일으키는 정도 (0 ~ 1): 나 · 동료 */ help = 0; helps = new Map<string, number>();
  private got = new Set<number>(); private foes: { x: number; z: number; id: string }[] = []; private alone = 0;
  private flow: Int16Array; private way: Int16Array | null = null; private wayKey = ''; private flowT = 0; private rnd: () => number; private lv: number; private byCell = new Map<number, Mob[]>(); private autoPick: number; private stepAcc = 0; private drink = 0; private reaped = 0; readonly rule: string; private region: number; private wild: number; private artGap = 0; private bitAt = new Map<number, number>(); private stormT = 4;

  constructor(o: Setup) {
    this.run = o.run; this.floor = o.town ?? floorOf(o.run!); this.rnd = o.rnd ?? Math.random; this.autoPick = o.autoPick ?? 0; this.guest = !!o.guest;
    this.stats = statsOf(o.st); this.skills = [0, ...o.st.load[o.st.knight]].map((i) => skillNow(o.st, i, this.stats.area)); if (o.st.lv < K.slot4) this.skills[4].open = false; this.elem = o.st.knight; this.sex = sexOf(o.st); this.arm = armAt(this.stats.arm, !!this.stats.armBase); this.far = !!this.arm.n;
    this.rule = RULES[this.floor.rule]?.id ?? ''; if (this.rule === 'frenzy') { this.stats.speed *= 1.15; this.stats.aspd *= 1.15; } this.region = o.run?.region ?? 0; this.wild = o.run ? wildOf(o.run) : 0;
    this.foe = o.run ? REGIONS[o.run.region].elem : 'fire'; this.lv = o.run?.lv ?? 1; this.pots = K.potions + (this.stats.uniq.belt2 ? 1 : 0); this.manas = K.manas + (this.stats.uniq.belt2 ? 1 : 0);
    const f = this.floor;
    this.hero = { x: f.start.x, z: f.start.z, dir: Math.PI, hp: this.stats.hp, mp: K.maxMp * 0.6, vx: 0, vz: 0, walk: 0, moving: false, combo: 0, atkT: 0, atkLen: 0, struck: true, chain: 0, queued: false, cds: [0, 0, 0, 0, 0], cast: 0, castI: 0, dash: null, shield: 0, shieldT: 0, hurtT: 0, rage: 0, haste: 0, dead: false, gust: 0, hunt: 0, thornCd: 0, volt: 0, egg: this.stats.key === 'phoenix', buff: null, cuts: null, bar: null, bless: null, feast: 0, feastT: 0, greed: 0, second: !!this.stats.uniq.armor4, safe: 0, beat: 8, surge: 0, oath: 0, foot: 0, gate: 0, stars: 0, starsT: 0, holy: 0, rise: 0, fist: 0, fistT: 0, crits: 0, loop: 0, moon: 0, fell: 0, tideT: 5, fell2: 0 };
    if (PETS[o.st.pet]) { this.pal = newPal(o.st.pet, !!o.st.petc, this.hero); this.palM = PET.m[Math.max(1, o.st.pets.s[o.st.pet]) - 1]; }
    f.spots.forEach((p, i) => this.things.push({ i, kind: p.kind, v: p.v, x: p.x, z: p.z, room: p.room, used: 0, ...(p.curse ? { curse: true, wave: 0 } : {}) }));
    this.seal = { kind: f.seal?.kind ?? '', need: f.seal?.need ?? 0, got: 0, open: !f.seal?.kind }; this.orbs = (f.blades ?? []).map((b) => ({ x: b.x1, z: b.z1, hit: -9 }));
    this.flow = new Int16Array(f.w * f.h);
    f.mobs.forEach((m, i) => { const o = this.mob(i, m.role, m.trait, m.x, m.z, m.room, false, m); if (m.key) o.key = true; this.mobs.push(o); });
    this.boss = this.mobs.find((m) => m.role === 'boss') ?? null; this.pain = (this.mobs.find((m) => m.role === 'rush' && !m.trait)?.atk ?? 0) * TRAP.dmg;
  }
  /** 함정 한 번의 피해 */ private pain = 0;
  /** 목표의 봉인: 푸는 법 · 채운 수 · 풀렸나 */ seal: { kind: Seal['kind']; need: number; got: number; open: boolean };
  /** 떠도는 구슬의 지금 자리 */ orbs: { x: number; z: number; hit: number }[];
  /** 같이 하기: 내가 쓴 장치 (net/coop.ts 가 동료에게 알린다). 1000 + 번호 = 저주가 풀렸다 */ uses: number[] = []; private sealSaid = -9; private gateHold = false; /** 차원문 위에 선 시간 (0 ~ GATE.hold) */ gateT = 0;
  mob(id: number, role: Role, trait: number, x: number, z: number, room: number, summoned: boolean, o: { v?: number; kin?: number; tiny?: boolean } = {}): Mob {
    const vy = role === 'boss' || role === 'goblin' ? null : VARY[role][o.v ?? 0], tiny = o.tiny ? { hp: 0.35, scale: 0.68 } : { hp: 1, scale: 1 };
    const b = MOB[role], d = this.run?.mode === 'abyss' ? { hp: 1 + (this.run.floor - 1) * 0.012, atk: 1 + (this.run.floor - 1) * 0.008 } : DIFFS[this.run?.diff ?? 0];
    const c = curve(this.lv), scale = (trait ? ELITE.scale * (trait === 8 ? 1.12 : 1) : 1) * (vy?.scale ?? 1) * tiny.scale;
    const hp = mobLife(this.run, { role, trait, v: o.v, tiny: o.tiny }, this.lv) * this.mul;
    return { id, role, trait, x, z, r: b.r * scale, dir: this.rnd() * 6.28, hp, max: hp, atk: BASE.mobAtk * mobAtkRamp(this.lv) * c * b.atk * d.atk * (trait ? ELITE.atk : o.tiny ? 0.5 : 1), speed: b.speed * (vy?.speed ?? 1) * (this.rule === 'frenzy' ? 1.2 : 1) * (trait === 1 ? 1.45 : 1) * (0.92 + this.rnd() * 0.16), scale, st: 'idle', t: 0, kx: 0, kz: 0, flash: 0, walk: this.rnd() * 6, stat: 0, tick: 0, dead: false, pulse: 3, room, summoned, cd: this.rnd() * 1.5, v: o.v ?? 0, kin: o.kin ?? this.region, tiny: o.tiny, artT: 1.5 + this.rnd() * 3 };
  }

  // ── 지형 ──
  /** 화살과 눈길이 지나갈 수 있나 (못은 넘어간다) */
  private air(x: number, z: number): boolean { const f = this.floor, c = f.cells[(z | 0) * f.w + (x | 0)]; return c === 1 || c === 3; }
  open(x: number, z: number): boolean { const f = this.floor; return this.floor.cells[(z | 0) * f.w + (x | 0)] === 1; }
  private free(x: number, z: number, r: number): boolean { return this.open(x - r, z - r) && this.open(x + r, z - r) && this.open(x - r, z + r) && this.open(x + r, z + r); }
  /** 벽에 미끄러지며 움직인다 */
  private slide(o: { x: number; z: number }, dx: number, dz: number, r: number): void {
    r = Math.min(r, 0.6);
    if (this.free(o.x + dx, o.z, r)) o.x += dx;
    if (this.free(o.x, o.z + dz, r)) o.z += dz;
  }
  /** 기사까지의 걸음 수 지도 (모퉁이를 돌아 쫓아오게) */
  private buildFlow(): void {
    const { w, h, cells } = this.floor, q: number[] = [], f = this.flow;
    f.fill(-1);
    for (const p of this.foes.length ? this.foes : [this.hero]) { const s = (p.z | 0) * w + (p.x | 0); if (f[s] < 0) { f[s] = 0; q.push(s); } }
    for (let i = 0; i < q.length; i++) {
      const c = q[i], d = f[c] + 1;
      if (d > 34) break;
      for (const n of [c - 1, c + 1, c - w, c + w]) if (n >= 0 && n < w * h && cells[n] === 1 && f[n] < 0) { f[n] = d; q.push(n); }
    }
  }
  /** 사이에 벽이 없나. walk: 걸어서 곧장 갈 수 있나 (못도 막힌 것으로) */
  sees(m: { x: number; z: number }, walk = false, h: { x: number; z: number } = this.hero): boolean {
    const d = hyp(h.x - m.x, h.z - m.z), n = Math.ceil(d * 5), ok = walk ? this.open : this.air;
    for (let i = 1; i < n; i++) if (!ok.call(this, m.x + ((h.x - m.x) * i) / n, m.z + ((h.z - m.z) * i) / n)) return false;
    return true;
  }
  /** 기사 쪽으로 갈 방향 */
  private toward(m: Mob, h: { x: number; z: number }): [number, number] {
    const d = hyp(h.x - m.x, h.z - m.z) || 1;
    if (d < 1.4 || this.sees(m, true, h)) return [(h.x - m.x) / d, (h.z - m.z) / d];
    const { w } = this.floor, c = (m.z | 0) * w + (m.x | 0);
    let best = c, bd = this.flow[c] < 0 ? 999 : this.flow[c];
    for (const n of [c - 1, c + 1, c - w, c + w, c - w - 1, c - w + 1, c + w - 1, c + w + 1]) if (this.flow[n] >= 0 && this.flow[n] < bd) { bd = this.flow[n]; best = n; }
    const tx = (best % w) + 0.5 - m.x, tz = ((best / w) | 0) + 0.5 - m.z, l = hyp(tx, tz) || 1;
    return [tx / l, tz / l];
  }

  /** 지금 갈 곳들: 봉인이 남아 있으면 그것을 푸는 것(봉인석 · 열쇠지기 · 소탕할 몬스터), 풀리면 목표(수문장 · 보스) */
  aims(): { x: number; z: number }[] {
    const s = this.seal, goal = goalOf(this.floor), g = this.mobs.filter((m) => m.id === goal && !m.summoned && !m.dead);
    if (s.open) return g;
    const l = s.kind === 'stones' ? this.things.filter((o) => o.kind === 'seal' && !o.used) : this.mobs.filter((m) => !m.dead && (s.kind === 'keys' ? m.key : !m.summoned && m.id !== goal && m.role !== 'goblin'));
    return l.length ? l : g;
  }
  /** 길 안내: 지금 갈 곳 가운데 걸어서 가장 가까운 곳으로 갈 방향. 곧장 걸어갈 수 있게 가까우면 null (못 건너편에 보이는 것은 돌아가는 길을 알린다) */
  guide(): number | null {
    if (!this.run) return null; const { w, h, cells } = this.floor, me = this.hero, l = this.aims(); if (!l.length) return null;
    // 갈 곳마다 0에서 번지는 거리: 줄어드는 쪽으로만 가므로 둘 사이에서 화살표가 오락가락하지 않는다. 갈 곳이 바뀌었을 때만 다시 잰다
    const at = l.map((o) => (o.z | 0) * w + (o.x | 0)), key = at.join();
    if (!this.way || key !== this.wayKey) {
      this.wayKey = key; const f = (this.way = new Int16Array(w * h).fill(-1)), q = [...new Set(at)]; for (const c of q) f[c] = 0;
      for (let i = 0; i < q.length; i++) for (const n of [q[i] - 1, q[i] + 1, q[i] - w, q[i] + w]) if (n >= 0 && n < w * h && cells[n] === 1 && f[n] < 0) { f[n] = f[q[i]] + 1; q.push(n); }
    }
    // 몸 너비만큼 비어 있어야 곧장 가리킨다 (기둥 모서리로 부르지 않게)
    const wide = (x: number, z: number): boolean => { const e = hyp(x - me.x, z - me.z) || 1, sx = ((z - me.z) / e) * 0.65, sz = ((me.x - x) / e) * 0.65; return [-1, 0, 1].every((q) => this.sees({ x: x + sx * q, z: z + sz * q }, true, { x: me.x + sx * q, z: me.z + sz * q })); };
    const f = this.way, down = (c: number): number => { let b = c; for (const n of [c - 1, c + 1, c - w, c + w]) if (f[n] >= 0 && f[n] < f[b]) b = n; return b; }, X = (c: number): number => (c % w) + 0.5, Z = (c: number): number => ((c / w) | 0) + 0.5;
    let c = (me.z | 0) * w + (me.x | 0), to = c; if (f[c] < 2) return null;
    if (f[c] < 9) { let e = c; while (f[e] > 0) e = down(e); if (wide(X(e), Z(e))) return null; }
    for (let i = 0; i < 6; i++) { c = down(c); if (i === 0 || wide(X(c), Z(c))) to = c; }
    return Math.atan2(X(to) - me.x, Z(to) - me.z);
  }

  // ── 한 걸음 ──
  step(inp: Input): void {
    // 맞는 순간의 멈춤. 같이 할 때는 내 기사만 멈춘다 (동료의 몬스터까지 서면 버벅여 보인다)
    let held = false; if (this.stop > 0) { this.stop -= DT; if (inp.attack) this.hero.queued = true; if (!this.allies.length) return; held = true; }
    this.foes.length = 0; if (!this.hero.dead) this.foes.push({ x: this.hero.x, z: this.hero.z, id: '' }); for (const a of this.allies) if (!a.dead && !a.away) this.foes.push(a);
    if (this.done) this.endT += DT; else this.time += DT;
    if ((this.flowT -= DT) <= 0) { this.flowT = 0.25; this.buildFlow(); }
    this.byCell.clear();
    for (const m of this.mobs) if (!m.dead) { const k = ((m.z / 2) | 0) * 1000 + ((m.x / 2) | 0), l = this.byCell.get(k); if (l) l.push(m); else this.byCell.set(k, [m]); }
    if (!held) this.stepHero(inp);
    this.stepHelp();
    if (this.guest) this.stepCopies(); else this.stepMobs();
    this.stepShots();
    this.stepZones(); this.stepPets(); this.stepPal(); this.stepThings(); this.stepSeal(); this.stepOrbs();
    this.stepTraps(); this.stepTells();
    this.stepLoot();
    this.mobs = this.mobs.filter((m) => !m.dead);
    if (!held) { inp.skill = 0; inp.potion = inp.mana = false; }
    if (!this.done && this.run?.mode === 'abyss' && this.time >= K.abyssSec) this.finish('lost');
  }
  /** 물약을 마시면 듣는 허리띠 */
  private drunk(): void { const h = this.hero, u = this.stats.uniq; if (u.belt) h.rage = 6; if (u.belt6) this.burst(h.x, h.z, 4.5, 3 * this.stats.atk, { push: 9 }); }
  /** 자동 물약: 체력 · 마력이 그 % 아래면 마신다 (0 = 끔). 마나 물약은 싸우는 동안에만 */
  autoDrink(inp: Input, hp: number, mp: number): void {
    const h = this.hero; if (!this.run || this.done || h.dead) return;
    if (hp && this.pots > 0 && this.potCd <= 0 && h.hp * 100 < this.stats.hp * hp) inp.potion = true;
    if (mp && this.manas > 0 && this.manaCd <= 0 && h.mp < mp && this.mobs.some((m) => m.st !== 'idle' && !m.dead && hyp(m.x - h.x, m.z - h.z) < 9)) inp.mana = true;
  }
  private finish(how: 'won' | 'lost'): void { if (!this.done) { this.done = how; this.events.push({ t: 'end', won: how === 'won' }); } }

  // ── 같이 하기 ──
  /** 들어와 보니 이미 끝난 층이다: 처치도 전리품도 없이 끝낸다 */
  late(): void { this.finish('won'); }
  /** 사람 수가 바뀌었다: 몬스터 체력을 그 수에 맞춘다 (남은 비율은 그대로) */
  setMul(k: number): void { const q = k / this.mul; if (q === 1) return; this.mul = k; for (const m of this.mobs) { m.max *= q; m.hp *= q; } }
  /** 방장이 나갔다: 지금 보이는 그대로 내가 이어서 움직인다 */
  promote(): void {
    this.guest = false; this.hits.clear();
    for (const m of this.mobs) { m.ox = m.oz = m.bx = m.bz = undefined; if (m.role === 'boss') m.pulse = this.time + 1; else if (m.role === 'goblin') m.pulse = m.st === 'idle' ? 3 : this.time + GOBLIN.sec * 0.6; m.led = 0; if (m.summoned) this.callN = Math.max(this.callN, m.id - 100_000 + 1); if (m.hp <= 0) m.hp = 1; }
    // 이미 쓰러진 불려 나온 몬스터의 번호도 다시 쓰지 않는다 (다른 기기는 죽은 번호로 알고 있다)
    for (const id of this.got) if (id >= 100_000) this.callN = Math.max(this.callN, id - 100_000 + 1);
  }
  /** 다른 사람이 방장이다 */
  demote(): void { this.guest = true; this.cues = []; }
  /** 방장: 손님이 준 피해를 받는다 */
  take(l: Hit[]): void {
    for (const h of l) {
      const m = this.mobs.find((o) => o.id === h.id); if (!m || m.dead || (!this.seal.open && m.id === goalOf(this.floor) && !m.summoned)) continue;
      m.hp -= h.d; if (h.d) m.flash = 0.1; if (m.st === 'idle') this.wake(m);
      m.kx += h.kx; m.kz += h.kz; if (h.cut && m.st === 'wind' && m.role !== 'boss') { m.st = 'rest'; m.t = 0.3; }
      if (h.px || h.pz) this.slide(m, h.px, h.pz, m.r);
      if (h.stun && m.role !== 'boss') { m.st = 'stun'; m.t = h.stun; }
      m.slowT = Math.max(m.slowT ?? 0, h.slow); m.softT = Math.max(m.softT ?? 0, h.soft);
      if (m.hp <= 0 || (h.dead && m.role !== 'boss' && m.hp < m.max * 0.25)) this.die(m, false);
    }
  }
  /** 손님: 방장에게 보낼 것을 적는다 */
  private report(m: Mob): Hit { let h = this.hits.get(m.id); if (!h) this.hits.set(m.id, (h = { id: m.id, d: 0, kx: 0, kz: 0, stun: 0, slow: 0, soft: 0, px: 0, pz: 0, dead: false, cut: false })); return h; }
  private stun(m: Mob, t: number): void { if (this.guest) { const h = this.report(m); h.stun = Math.max(h.stun, t); } m.st = 'stun'; m.t = t; }
  /** 끌어당기기 */
  private tug(m: Mob, dx: number, dz: number): void {
    if (!this.guest) { this.slide(m, dx, dz, m.r); return; }
    const h = this.report(m); h.px += dx; h.pz += dz; if (this.free(m.x + dx, m.z + dz, Math.min(m.r, 0.6))) { m.ox = (m.ox ?? 0) + dx; m.oz = (m.oz ?? 0) + dz; }
  }
  /** 몬스터의 공격이 이 사람에게 닿았다 */
  private land(q: { id: string }, dmg: number, m: Mob): void { if (q.id) this.cues.push({ t: 'hurt', to: q.id, m: m.id, dmg }); else this.hurt(dmg); }
  /** 손님: 방장이 알린 피해. 내 화면에서 그 몬스터가 곁에 있을 때만 맞는다 */
  struck(id: number, dmg: number): void { const m = this.mobs.find((o) => o.id === id), h = this.hero; if (m && !m.dead && hyp(m.x - h.x, m.z - h.z) < m.r + (m.role === 'boss' ? 1.7 : 1.6)) this.hurt(dmg); }
  /** 손님: 몬스터가 쓰러졌다 */
  fell(id: number, how: 'kill' | 'gone', quiet = false): void {
    const m = this.mobs.find((o) => o.id === id); if (!m && id >= 100_000) this.got.add(id); if (!m || m.dead) return; // 내가 오기 전에 불려 나왔다 쓰러진 것의 번호도 적어 둔다 (방장이 되면 다시 쓰지 않게)
    if (quiet) { m.dead = true; this.got.add(id); return; }
    if (how === 'gone') { m.dead = true; if (m.role === 'goblin') this.events.push({ t: 'goblin', how: 'gone' }, { t: 'boom', x: m.x, z: m.z, r: 1.4, elem: this.foe }); return; }
    this.die(m, false, true);
  }
  /** 쓰러진 것들의 번호 · 내 화면에서 쓰러진 때 (손님, 판의 초) */
  dead(): Set<number> { return this.got; }
  downAt = new Map<number, number>();
  /** 방장이 알린 일 */
  cue(c: Cue): void {
    if (c.t === 'tell') { if (!this.done) this.tells.push(c.tell); } else if (c.t === 'shot') this.shots.push(c.s); else if (c.t === 'ev') this.events.push(c.e);
    else if (c.t === 'bomb') { this.events.push({ t: 'burst', tell: { shape: 'circle', x: c.x, z: c.z, r: 2.1, dir: 0, w: 0, t: 0, max: 1, dmg: 0, hurtMobs: false, from: -1 } }); if (hyp(c.x - this.hero.x, c.z - this.hero.z) < 2.4) this.hurt(c.dmg); }
  }
  private addTell(t: Tell): void { this.tells.push(t); if (this.allies.length) this.cues.push({ t: 'tell', tell: { ...t } }); }
  private addShot(s: Shot): void { this.shots.push(s); if (this.allies.length) this.cues.push({ t: 'shot', s: { ...s } }); }
  /** 몬스터가 한 일: 내 화면에도, 동료 화면에도 */
  private tellAll(...l: Ev[]): void { this.events.push(...l); if (this.allies.length) for (const e of l) this.cues.push({ t: 'ev', e }); }
  /** 쓰러진 사람은 동료가 곁에 2.5초 서 있으면 일어난다. 모두 쓰러지면 진다 */
  private stepHelp(): void {
    const h = this.hero; if (!this.allies.length && !h.dead) return;
    const near = (a: { x: number; z: number }, b: { x: number; z: number }) => hyp(a.x - b.x, a.z - b.z) < 1.9;
    for (const a of this.allies) { const q = this.helps.get(a.id) ?? 0, on = a.dead && !this.done && this.foes.some((f) => f !== a && f.id !== a.id && near(f, a)); this.helps.set(a.id, on ? Math.min(1, q + DT / 2.5) : a.dead ? Math.max(0, q - DT) : 0); }
    if (!h.dead || this.done) { this.help = 0; this.alone = 0; return; }
    this.help = this.foes.some((f) => near(f, h)) ? this.help + DT / 2.5 : Math.max(0, this.help - DT);
    if (this.help >= 1) { this.help = 0; h.dead = false; h.hp = this.stats.hp * 0.4; h.shield = this.stats.hp * 0.3; h.shieldT = 4; h.atkT = h.cast = 0; h.dash = null; h.queued = false; this.events.push({ t: 'rise' }); return; }
    if (this.foes.length) this.alone = 0; else if ((this.alone += DT) > 1.2) this.finish('lost');
  }
  /** 손님: 몬스터는 방장이 알려 준 자리(bx · bz)를 따라가고, 내가 건 상태와 내가 민 어긋남만 여기서 흐른다 */
  private stepCopies(): void {
    const f = Math.exp(-DT * 9), g = Math.exp(-DT / 0.22);
    for (const m of this.mobs) {
      if (m.dead) continue;
      m.flash = Math.max(0, m.flash - DT);
      if (m.stat > 0) { m.stat -= DT; if ((m.tick -= DT) <= 0) { m.tick = 0.5; this.strike(m, this.dot(), { dot: true }); if (m.dead) continue; } }
      let ox = m.ox ?? 0, oz = m.oz ?? 0;
      if (m.kx || m.kz) { ox += m.kx * DT; oz += m.kz * DT; m.kx *= f; m.kz *= f; if (Math.abs(m.kx) + Math.abs(m.kz) < 0.05) m.kx = m.kz = 0; }
      ox *= g; oz *= g; if (Math.abs(ox) + Math.abs(oz) < 0.004) ox = oz = 0;
      const bx = m.bx ?? m.x, bz = m.bz ?? m.z, x = bx + ox, z = bz + oz, wx = m.x, wz = m.z;
      if ((ox || oz) && !this.open(x, z)) { ox = oz = 0; m.x = bx; m.z = bz; } else { m.x = x; m.z = z; }
      m.ox = ox; m.oz = oz; m.walk += Math.min(0.5, hyp(m.x - wx, m.z - wz));
    }
  }
  private dot(): number { return this.stats.atk * (this.elem === 'fire' ? 0.18 : 0.06) * (this.stats.sets[0] >= 4 ? 2 : 1); }

  // ── 기사 ──
  nearest(range: number, x = this.hero.x, z = this.hero.z): Mob | null {
    let best: Mob | null = null, bd = range;
    const held = this.seal.open ? -1 : goalOf(this.floor); // 봉인된 목표는 겨누지 않는다
    for (const m of this.mobs) { if (m.dead || (m.id === held && !m.summoned)) continue; const d = hyp(m.x - x, m.z - z) - m.r; if (d < bd) { bd = d; best = m; } }
    return best;
  }
  /** 적이 가장 많이 모인 자리 */
  private crowd(range: number, r: number): { x: number; z: number } {
    const h = this.hero; let best = { x: h.x + Math.sin(h.dir) * 3, z: h.z + Math.cos(h.dir) * 3 }, bn = 0;
    for (const m of this.mobs) {
      if (m.dead || hyp(m.x - h.x, m.z - h.z) > range) continue;
      let n = m.role === 'boss' ? 5 : m.trait ? 3 : 0;
      for (const o of this.mobs) if (!o.dead && hyp(o.x - m.x, o.z - m.z) < r) n++;
      if (n > bn) { bn = n; best = { x: m.x, z: m.z }; }
    }
    return best;
  }
  private face(inp: Input, range: number): void {
    const h = this.hero;
    if (inp.aim) { h.dir = Math.atan2(inp.aim.x - h.x, inp.aim.z - h.z); return; }
    let m = this.nearest(range);
    if (m && this.far && !this.sees(m)) { // 멀리 쏠 때는 벽 뒤가 아니라 보이는 적부터
      let bd = range; for (const o of this.mobs) { const d = hyp(o.x - h.x, o.z - h.z) - o.r; if (!o.dead && d < bd && this.sees(o)) { bd = d; m = o; } }
    }
    if (m) h.dir = Math.atan2(m.x - h.x, m.z - h.z);
    else if (inp.mx || inp.mz) h.dir = Math.atan2(inp.mx, inp.mz);
  }
  private stepHero(inp: Input): void {
    const h = this.hero, s = this.stats;
    if (h.dead) return;
    const fast = h.bless?.id === 'focus' ? 2 : 1; for (let i = 1; i < 5; i++) h.cds[i] = Math.max(0, h.cds[i] - DT * fast);
    if (h.buff && (h.buff.t -= DT) <= 0) h.buff = null;
    if ((h.feastT -= DT) <= 0) h.feast = 0; h.greed = Math.max(0, h.greed - DT); h.beat = Math.max(0, h.beat - DT);
    if (s.uniq.boots4 && (h.safe += DT) > 4 && this.run) { h.safe = 0; h.shield = Math.max(h.shield, s.hp * 0.12); h.shieldT = Math.max(h.shieldT, 6); }
    if (h.bless) { if ((h.bless.t -= DT) <= 0) h.bless = null; else if (h.bless.id === 'storm' && (h.bless.next -= DT) <= 0) { h.bless.next = 0.9; this.zapNear(h.x, h.z, 7, 3, 0.8 * s.atk); } }
    if (h.cuts && !this.done && (h.cuts.next -= DT) <= 0) {
      const c = h.cuts, l = this.mobs.filter((m) => !m.dead && hyp(m.x - h.x, m.z - h.z) < c.k.r + m.r && this.sees(m)); c.next += c.every;
      if (l.length) { const m = l[(this.rnd() * l.length) | 0]; this.events.push({ t: 'cut', x: m.x, z: m.z, dir: this.rnd() * 6.28 }); for (const o of l) if (hyp(o.x - m.x, o.z - m.z) < 1.3 + o.r) this.strike(o, c.k.m * s.atk, { skill: true, push: 1 }); }
      if (--c.n <= 0) h.cuts = null;
    }
    if (h.bar && !this.done) {
      const b = h.bar; b.t -= DT;
      if ((b.next -= DT) <= 0) { b.next += b.k.dur0 / b.k.hits; b.a += 0.47; for (let q = 0; q < 4; q++) { const a = b.a + q * 1.571; this.shots.push({ x: h.x, z: h.z, vx: Math.sin(a) * 17, vz: Math.cos(a) * 17, r: b.k.r * 0.6, life: 0.5, dmg: b.k.m * s.atk, mine: true, hit: new Set(), arrow: true, pierce: 3 }); } }
      if (b.t <= 0) h.bar = null;
    }
    this.potCd = Math.max(0, this.potCd - DT); this.manaCd = Math.max(0, this.manaCd - DT); h.hurtT = Math.max(0, h.hurtT - DT); h.rage = Math.max(0, h.rage - DT); h.haste = Math.max(0, h.haste - DT); h.gust = Math.max(0, h.gust - DT); h.hunt = Math.max(0, h.hunt - DT); h.thornCd = Math.max(0, h.thornCd - DT); h.volt = Math.max(0, h.volt - DT); h.oath = Math.max(0, h.oath - DT);
    h.gate = Math.max(0, h.gate - DT); h.holy = Math.max(0, h.holy - DT); h.rise = Math.max(0, h.rise - DT); h.loop = Math.max(0, h.loop - DT); if ((h.starsT -= DT) <= 0) h.stars = 0; if ((h.fistT -= DT) <= 0) h.fist = 0;
    if (s.myth.belt && this.run && !this.done) h.hp = Math.min(s.hp, h.hp + s.hp * 0.01 * DT);
    if (s.tide === 2 && this.run && !this.done && (h.tideT -= DT) <= 0) { if (this.nearest(8)) { h.tideT = 5; this.zapNear(h.x, h.z, 8, 5, 1.6 * s.atk); } else h.tideT = 0.3; }
    if (s.uniq.armor6 && this.run && !this.done) h.hp = Math.min(s.hp, h.hp + s.hp * 0.008 * DT);
    if (s.key === 'static' && h.volt <= 0 && !this.done && this.nearest(2)) { h.volt = 3; this.burst(h.x, h.z, 2.8, 0.6 * s.atk, { stun: 0.8, push: 5 }); }
    if (h.shieldT > 0 && (h.shieldT -= DT) <= 0) h.shield = 0;
    h.mp = Math.min(K.maxMp, h.mp + 1.5 * DT);
    if (inp.potion && this.pots > 0 && this.potCd <= 0 && h.hp < s.hp && !this.done) {
      this.pots--; this.drink++; this.potCd = 1; this.heal(K.potionHeal * s.hp); if (s.uniq.belt5) h.mp = K.maxMp; this.drunk();
      this.events.push({ t: 'potion' });
    }
    if (inp.mana && this.manas > 0 && this.manaCd <= 0 && h.mp < K.maxMp && !this.done) {
      this.manas--; this.drink++; this.manaCd = 1; h.mp = s.uniq.belt5 ? K.maxMp : Math.min(K.maxMp, h.mp + K.manaHeal); this.drunk();
      this.events.push({ t: 'mana' });
    }
    if (inp.skill && !this.done) this.castSkill(inp.skill, inp);

    let mx = inp.mx, mz = inp.mz; const l = hyp(mx, mz);
    if (l > 1) { mx /= l; mz /= l; }
    if (h.dash) {
      const d = h.dash, ox = h.x, oz = h.z;
      this.slide(h, d.vx * DT, d.vz * DT, 0.35);
      if (!d.soft) for (const m of this.mobs) if (!m.dead && !d.hit.has(m.id) && hyp(m.x - h.x, m.z - h.z) < d.sk.r + m.r) {
        d.hit.add(m.id);
        for (let k = 0; k < d.sk.hits && !m.dead; k++) this.strike(m, d.sk.m * s.atk, { skill: true, push: k ? 0 : 3 });
        if (d.hit.size === 1) this.freeze(0.04);
      }
      if (s.uniq.weapon && (d.n = (d.n + 1) % 5) === 0) this.zones.push({ x: ox, z: oz, r: 1.1, t: 3, every: 0.5, next: 0.2, dmg: 0.35 * s.atk, pull: false, follow: false, kind: 'trail' });
      if ((d.t -= DT) <= 0) { h.dash = null; if (d.land) { this.burst(h.x, h.z, d.land.r, d.land.m * s.atk, { stun: d.land.stun, push: 7 }); this.freeze(0.08); this.events.push({ t: 'shake', v: 0.5 }); } }
      h.moving = false; h.vx = h.vz = 0;
      return;
    }
    // 공격: 누르고 있으면 이어진다. 때리는 중에 누르면 다음 타로 예약
    if (h.atkT > 0) {
      const was = h.atkLen - h.atkT;
      h.atkT -= DT;
      if (inp.attack) h.queued = true;
      if (!h.struck && was + DT >= STRIKE) { h.struck = true; this.swing(); }
      if (h.atkT <= 0) { h.chain = 0.35; if (h.queued && !this.done) this.beginAttack(inp); else h.combo = h.combo === 3 ? 0 : h.combo; }
    } else {
      h.chain -= DT;
      if (h.chain <= 0) h.combo = 0;
      if ((inp.attack || h.queued) && h.cast <= 0 && !this.done) this.beginAttack(inp);
    }
    if (h.cast > 0) h.cast -= DT;
    // 걷기: 휘두르는 동안에도 느리게 움직이고, 방향은 바로 바뀐다
    const slow = h.atkT > 0 ? (this.far ? 0.6 : 0.42) : h.cast > 0 ? 0.3 : 1, sp = s.speed * (h.haste > 0 ? 1.25 : 1) * (h.bless?.id === 'swift' ? 1.25 : 1) * (h.buff && this.elem === 'wind' ? 1.2 : 1) * slow;
    h.moving = l > 0.12 && !this.done;
    // 0 → 최고 속도까지 0.06초: 입력이 늦다는 느낌이 없게
    const k = 1 - Math.exp(-DT / 0.03);
    h.vx += ((h.moving ? mx * sp : 0) - h.vx) * k; h.vz += ((h.moving ? mz * sp : 0) - h.vz) * k;
    const ox = h.x, oz = h.z;
    this.slide(h, h.vx * DT, h.vz * DT, 0.35);
    const went = hyp(h.x - ox, h.z - oz);
    h.walk += went; // 걸음은 시간이 아니라 움직인 거리로 (발이 미끄러지지 않게)
    if (s.myth.boots && this.run && (h.fell2 += went) > 3.2 && this.nearest(8)) { h.fell2 = 0; this.starfall(1, 1.1); }
    if (s.uniq.boots3 && this.run && (h.foot += went) > 1.3) { h.foot = 0; if (this.nearest(7)) this.zones.push({ x: h.x, z: h.z, r: 0.9, t: 2.5, every: 0.5, next: 0.3, dmg: 0.2 * s.atk, pull: false, follow: false, kind: 'trail' }); }
    if ((this.stepAcc += went) > 1.15) { this.stepAcc = 0; this.events.push({ t: 'step' }); }
    if (h.moving && h.atkT <= 0 && h.cast <= 0) {
      const want = Math.atan2(mx, mz); let d = want - h.dir; d = Math.atan2(Math.sin(d), Math.cos(d));
      h.dir += d * (1 - Math.exp(-DT / 0.045));
    } else if (h.moving && h.atkT > 0 && !h.struck && !inp.aim) {
      // 공격하는 동안에는 적을 본다. 멀리 쏘는 직업은 물러나면서도 사거리 안의 적을 계속 겨눈다 (쏘는 순간의 방향으로 나간다)
      if (this.far) this.face(inp, this.skills[0].r * this.arm.r); else if (!this.nearest(3.4)) h.dir = Math.atan2(mx, mz);
    }
  }
  private beginAttack(inp: Input): void {
    const h = this.hero;
    h.queued = false; h.combo = (h.combo % 3) + 1; h.atkLen = h.atkT = SWING[h.combo - 1] / (this.stats.aspd * (h.gust > 0 ? 1.3 : 1) * (1 + 0.04 * h.fist) * (h.buff ? 1.25 : 1) * (h.bless?.id === 'swift' ? 1.25 : 1)); h.struck = false;
    this.face(inp, this.far ? this.skills[0].r * this.arm.r : 3.6);
  }
  private swing(): void {
    const h = this.hero, s = this.stats, sk = this.skills[0], A = this.arm, last = h.combo === 3, full = last && !!s.uniq.off, r = sk.r * A.r * (last ? 1.15 : 1);
    const up = this.boost();
    if (this.far) this.loose(last, full, up); else {
    const arc = Math.cos((A.arc * Math.PI) / 180);
    this.events.push({ t: 'swing', n: h.combo, x: h.x, z: h.z, dir: h.dir, r, full });
    let n = 0;
    for (const m of this.mobs) {
      const dx = m.x - h.x, dz = m.z - h.z, d = hyp(dx, dz);
      if (m.dead || d > r + m.r) continue;
      if (!full && d > 0.7 + m.r && (dx * Math.sin(h.dir) + dz * Math.cos(h.dir)) / d < arc) continue;
      if (!n++) this.touch(m); this.strike(m, sk.m * A.m * COMBO_M[h.combo - 1] * s.atk * up, { basic: true, push: (last ? 7 : 1.6) * (A.push ?? 1) });
    }
    if (n) { h.mp = Math.min(K.maxMp, h.mp + (K.manaPerHit + (s.uniq.ring2 ? 3 : 0)) * (1 + s.mana / 100)); this.freeze(last ? 0.08 : 0.04); if (last) this.events.push({ t: 'shake', v: 0.18 }); }
    }
    if (last && s.sets[3] >= 4) { const big = s.sets[3] >= 6 ? 2 : 1; this.burst(h.x + Math.sin(h.dir) * 2, h.z + Math.cos(h.dir) * 2, 2.6 * Math.sqrt(big), 0.9 * big * s.atk); }
    if (last && (s.key === 'blades' || s.uniq.weapon2)) for (const a of [-0.28, 0, 0.28]) this.shots.push({ x: h.x, z: h.z, vx: Math.sin(h.dir + a) * 15, vz: Math.cos(h.dir + a) * 15, r: 0.5, life: 0.55, dmg: (s.key === 'blades' && s.uniq.weapon2 ? 1.2 : 0.7) * s.atk, mine: true, hit: new Set() });
    if (last && s.myth.weapon) this.shots.push({ x: h.x, z: h.z, vx: Math.sin(h.dir) * 13, vz: Math.cos(h.dir) * 13, r: 1.5, life: 0.95, dmg: 2.4 * s.atk, mine: true, hit: new Set(), wave: true, pierce: 99 });
  }
  /** 이번 기본 공격의 배율 */
  private boost(): number { const h = this.hero; let k = (this.stats.uniq.gloves4 ? 1.3 : 1) * (this.stats.uniq.gloves5 && h.combo === 3 ? 1.7 : 1); if (h.surge > 0) { h.surge--; k *= 1.8; } return k; }
  /** 기본 공격이 처음 닿은 적: 두른 원소와 고유 효과가 터진다 */
  private touch(m: Mob): void {
    const h = this.hero, s = this.stats;
    if (s.myth.gloves) { h.fist = Math.min(15, h.fist + 1); h.fistT = 4; }
    if (h.buff) this.burst(m.x, m.z, h.buff.k.r, h.buff.k.m * s.atk, { push: 1 });
    if (s.uniq.weapon3 && this.rnd() < 0.12) this.zones.push({ x: m.x, z: m.z, r: 1.9, t: 0.53, every: 9, next: 0.5, dmg: 1.6 * s.atk, pull: false, follow: false, kind: 'meteor', small: true });
    if (s.uniq.gloves3 && this.rnd() < 0.15) this.zapNear(m.x, m.z, 4.5, 3, 0.6 * s.atk);
  }
  /** 가까운 적 n 마리에게 번개 */
  private zapNear(x: number, z: number, r: number, n: number, dmg: number): void {
    const l = this.mobs.filter((m) => !m.dead && hyp(m.x - x, m.z - z) < r).sort((a, b) => hyp(a.x - x, a.z - z) - hyp(b.x - x, b.z - z)).slice(0, n);
    for (const m of l) { this.events.push({ t: 'zap', x, z, tx: m.x, tz: m.z }); this.strike(m, dmg, { skill: true, zap: true }); }
  }
  /** 멀리 쏘는 기본 공격. 한 번 쏘는 피해를 화살 · 구슬 수로 나눈다 */
  private loose(last: boolean, full: boolean, up: number): void {
    const h = this.hero, s = this.stats, sk = this.skills[0], A = this.arm, n = (last ? A.n3 : A.n)!, bow = sk.shape === 'bow', v = bow ? 21 : A.home ? 11 : 13;
    const dmg = (sk.m * A.m * COMBO_M[h.combo - 1] * s.atk * up * (n > 1 ? 1.15 : 1)) / n;
    for (let q = 0; q < n; q++) {
      const a = h.dir + (q - (n - 1) / 2) * (A.home ? 0.42 : 0.15);
      this.shots.push({ x: h.x, z: h.z, vx: Math.sin(a) * v, vz: Math.cos(a) * v, r: (bow ? 0.3 : A.home ? 0.26 : 0.4) * (last && n === 1 ? 1.4 : 1), life: (sk.r * A.r) / v, dmg, mine: true, hit: new Set(), basic: true, pierce: A.pierce! + (last && bow && n === 1 ? 3 : 0), boom: A.boom ? A.boom * (last ? 1.5 : 1) : 0, home: A.home, arrow: bow });
    }
    this.events.push({ t: 'swing', n: h.combo, x: h.x, z: h.z, dir: h.dir, r: 1, full, far: true });
    if (full) this.burst(h.x, h.z, 2.8, sk.m * s.atk);
  }
  private freeze(t: number): void { this.stop = Math.max(this.stop, t); }
  private burst(x: number, z: number, r: number, dmg: number, o: { skill?: boolean; stun?: number; push?: number } = {}): number {
    this.events.push({ t: 'boom', x, z, r, elem: this.elem });
    let n = 0;
    for (const m of this.mobs) if (!m.dead && hyp(m.x - x, m.z - z) < r + m.r) { n++; this.strike(m, dmg, { skill: true, push: 4, ...o, fx: x, fz: z }); }
    return n;
  }
  canCast(i: number): 'ok' | 'cd' | 'mp' | 'lock' { return !this.skills[i].open ? 'lock' : this.hero.cds[i] > 0 ? 'cd' : this.hero.mp < this.skills[i].mp ? 'mp' : 'ok'; }
  /** 재사용 시간 (초) */
  cdOf(i: number): number { return this.skills[i].cd * (1 - this.stats.cdr / 100) * (this.skills[i].ult && this.stats.uniq.helm2 ? 0.75 : 1) * (i === 1 && this.stats.uniq.boots5 ? 0.75 : 1); }
  private castSkill(i: number, inp: Input): void {
    const h = this.hero, s = this.stats, twice = !!s.uniq.neck4 && h.beat <= 0, up = (this.skills[i].ult && s.sets[0] >= 6 ? 1.6 : 1) * (twice ? 2 : 1), k = up > 1 ? { ...this.skills[i], m: this.skills[i].m * up } : this.skills[i], can = this.canCast(i);
    if (h.dash || h.cast > 0.12) return;
    if (can !== 'ok') { if (can === 'mp') this.events.push({ t: 'nomana' }); else if (can === 'lock') this.events.push({ t: 'locked' }); return; }
    if (twice) h.beat = 8; if (s.uniq.belt4) h.surge = 3; if (s.sets[6] >= 6) this.burst(h.x, h.z, 3, 0.9 * s.atk, { push: 2 });
    if (s.myth.helm) { h.stars = Math.min(5, h.stars + 1); h.starsT = 10; }
    if (s.myth.neck && this.skills[i].ult) { for (let q = 1; q < 5; q++) if (!this.skills[q].ult) h.cds[q] = 0; this.events.push({ t: 'boom', x: h.x, z: h.z, r: 2.6, elem: this.elem }); }
    if (s.tide === 3) { this.events.push({ t: 'boom', x: h.x, z: h.z, r: 4.5, elem: 'water' }); for (const m of this.mobs) if (!m.dead && m.role !== 'boss' && hyp(m.x - h.x, m.z - h.z) < 4.5 + m.r) this.stun(m, m.trait ? 0.5 : 1); }
    if (s.uniq.off4) for (const m of this.mobs) if (!m.dead && m.role !== 'boss' && hyp(m.x - h.x, m.z - h.z) < 4) this.stun(m, m.trait ? 0.35 : 0.7);
    if (!s.uniq.neck3 || this.rnd() >= 0.3) h.mp -= k.mp;
    h.cds[i] = s.sets[5] >= 4 && this.rnd() < 0.2 ? 0.3 : this.cdOf(i);
    if (s.key === 'gust') h.gust = 4; if (s.uniq.weapon6) h.gust = Math.max(h.gust, 3); if (s.uniq.ring6 && this.skills[i].ult) h.oath = 5;
    if (s.uniq.neck5) { const c = this.crowd(8, 2.4); this.zones.push({ x: c.x, z: c.z, r: 2.2, t: 0.63, every: 9, next: 0.6, dmg: 1.8 * s.atk, pull: false, follow: false, kind: 'meteor', small: true }); }
    if (s.uniq.off2) { h.shield = Math.max(h.shield, s.hp * 0.08); h.shieldT = Math.max(h.shieldT, 5); } h.atkT = 0; h.struck = true; h.queued = false; h.castI = i; h.cast = 0.28;
    const r = k.r * (i === 2 && s.uniq.neck ? 1.4 : 1);
    this.face(inp, 9);
    const aimed = h.dir;
    // 돌진은 이동 방향이 먼저 (빠져나갈 때도 쓴다)
    if (k.shape === 'dash' && !inp.aim && (inp.mx || inp.mz)) h.dir = Math.atan2(inp.mx, inp.mz);
    const fx = Math.sin(h.dir), fz = Math.cos(h.dir);
    let px = h.x, pz = h.z;
    if (k.heal && k.shape !== 'guard' && k.shape !== 'summon') this.heal(k.heal * s.hp);
    switch (k.shape) {
      case 'dash': { const t = 0.2; h.dash = { t, vx: (fx * k.dur) / t, vz: (fz * k.dur) / t, hit: new Set(), sk: k, n: 0 }; break; }
      case 'roll': { // 적을 보며 쏘고, 미는 쪽(없으면 뒤)으로 구른다
        for (let q = 0; q < k.hits; q++) { const a = aimed + (q - (k.hits - 1) / 2) * 0.16; this.shots.push({ x: h.x, z: h.z, vx: Math.sin(a) * 21, vz: Math.cos(a) * 21, r: k.r * 0.6, life: 9 / 21, dmg: k.m * s.atk, mine: true, hit: new Set(), arrow: true }); }
        const go = inp.mx || inp.mz ? Math.atan2(inp.mx, inp.mz) : aimed + Math.PI, t = 0.28;
        h.dash = { t, vx: (Math.sin(go) * k.dur) / t, vz: (Math.cos(go) * k.dur) / t, hit: new Set(), sk: k, n: 0, soft: true };
        break;
      }
      case 'blink': { // 미는 쪽으로. 가만히 있으면 가까운 적 반대쪽, 적이 멀면 앞으로
        const m = this.nearest(4), go = inp.mx || inp.mz ? Math.atan2(inp.mx, inp.mz) : m ? aimed + Math.PI : aimed, ox = h.x, oz = h.z;
        for (let q = 0; q < k.dur; q += 0.2) this.slide(h, Math.sin(go) * 0.2, Math.cos(go) * 0.2, 0.35);
        h.dash = { t: 0.1, vx: 0, vz: 0, hit: new Set(), sk: k, n: 1, soft: true };
        for (const [x, z] of [[ox, oz], [h.x, h.z]]) this.burst(x, z, r, k.m * s.atk);
        if (s.uniq.weapon) this.zones.push({ x: ox, z: oz, r, t: 3, every: 0.5, next: 0.2, dmg: 0.35 * s.atk, pull: false, follow: false, kind: 'trail' });
        px = h.x; pz = h.z;
        break;
      }
      case 'meteor': {
        const p = inp.aim && hyp(inp.aim.x - h.x, inp.aim.z - h.z) < 9 ? inp.aim : this.crowd(9, r); px = p.x; pz = p.z;
        const fall = (x: number, z: number, rr: number, t: number, m: number, small: boolean) => this.zones.push({ x, z, r: rr, t: t + 0.03, every: 9, next: t, dmg: m * s.atk, pull: false, follow: false, kind: 'meteor', small });
        fall(px, pz, r, 0.6, k.m, k.hits > 1);
        for (let q = 1; q < k.hits; q++) { const a = q * 2.4, d = r * (0.5 + 0.25 * (q % 3)); fall(px + Math.sin(a) * d, pz + Math.cos(a) * d, r, 0.6 + q * 0.16, k.m, true); }
        if (s.key === 'echo') for (const a of [0.8, 0.8 + Math.PI]) fall(px + Math.sin(a) * r * 0.8, pz + Math.cos(a) * r * 0.8, r * 0.6, 0.95, k.m * 0.35, true);
        break;
      }
      case 'zone': {
        const p = inp.aim && hyp(inp.aim.x - h.x, inp.aim.z - h.z) < 9 ? inp.aim : this.crowd(9, r);
        px = p.x; pz = p.z;
        this.zones.push({ x: px, z: pz, r, t: k.dur, every: k.dur0 / k.hits, next: 0.05, dmg: k.m * s.atk, pull: !!k.pull, follow: false, kind: 'skill' });
        break;
      }
      case 'storm': this.zones.push({ x: h.x, z: h.z, r, t: k.dur, every: k.dur0 / k.hits, next: 0.02, dmg: k.m * s.atk, pull: true, follow: true, kind: 'skill' }); break;
      case 'nova': case 'guard': {
        if (k.shape === 'guard') { h.shield = k.heal * s.hp; h.shieldT = k.dur; }
        const big = !!k.ult;
        for (const m of this.mobs) if (!m.dead && hyp(m.x - h.x, m.z - h.z) < r + m.r) this.strike(m, k.m * s.atk * (k.id === 'phoenix_descent' && m.stat > 0 ? 2 : 1), { skill: true, push: 5, stun: k.stun });
        this.freeze(big ? 0.08 : 0.04); if (big) this.events.push({ t: 'shake', v: 0.45 });
        break;
      }
      case 'shots': for (let q = 0; q < k.hits; q++) { const a = h.dir + (q - (k.hits - 1) / 2) * 0.2; this.shots.push({ x: h.x, z: h.z, vx: Math.sin(a) * 15, vz: Math.cos(a) * 15, r: k.r * 0.7, life: k.dur / 15, dmg: k.m * s.atk, mine: true, hit: new Set(), stun: k.stun }); } break;
      case 'wave': this.shots.push({ x: h.x, z: h.z, vx: fx * 10, vz: fz * 10, r: k.r, life: k.dur / 10, dmg: k.m * s.atk, mine: true, hit: new Set(), wave: true }); break;
      case 'buff': h.buff = { t: k.dur, k }; break;
      case 'twister': this.zones.push({ x: h.x + fx, z: h.z + fz, r, t: k.dur, every: k.dur0 / k.hits, next: 0.05, dmg: k.m * s.atk, pull: true, follow: false, kind: 'skill', vx: fx * 3.4, vz: fz * 3.4 }); break;
      case 'cuts': h.cuts = { n: k.hits, next: 0, every: k.dur0 / this.baseHits(k), k }; break;
      case 'barrage': h.bar = { t: k.dur, next: 0, a: h.dir, k }; break;
      case 'spikes': for (let q = 0; q < k.hits; q++) { const d = ((q + 0.8) * k.dur) / k.hits, x = h.x + fx * d, z = h.z + fz * d; if (!this.open(x, z)) break; this.zones.push({ x, z, r: r * (0.75 + q * 0.09), t: 1.1 + q * 0.08, every: 99, next: 0.03 + q * 0.08, dmg: k.m * s.atk, pull: false, follow: false, kind: 'spike', stun: k.stun, up: 0 }); } break;
      case 'summon': this.pets = [{ elem: this.elem, x: h.x + fx * 1.4, z: h.z + fz * 1.4, dir: h.dir, t: k.dur, max: k.dur, next: 0.4, every: k.dur0 / k.hits, k, hit: 0, walk: 0 }]; if (!this.open(this.pets[0].x, this.pets[0].z)) { this.pets[0].x = h.x; this.pets[0].z = h.z; } break;
      case 'leap': {
        const p = inp.aim && hyp(inp.aim.x - h.x, inp.aim.z - h.z) < k.dur ? inp.aim : this.crowd(k.dur, k.r), d = Math.min(k.dur, hyp(p.x - h.x, p.z - h.z)), a = d > 0.2 ? Math.atan2(p.x - h.x, p.z - h.z) : h.dir, t = 0.42;
        h.dir = a; h.dash = { t, vx: (Math.sin(a) * d) / t, vz: (Math.cos(a) * d) / t, hit: new Set(), sk: k, n: 1, soft: true, land: k, len: t }; break;
      }
      case 'chain': {
        let x = h.x, z = h.z, m = this.nearest(k.r), dmg = k.m * s.atk; const hit = new Set<number>();
        if (m && !this.sees(m)) m = this.mobs.filter((o) => !o.dead && hyp(o.x - x, o.z - z) < k.r && this.sees(o))[0] ?? null;
        for (let q = 0; q < k.hits && m; q++) {
          hit.add(m.id); this.events.push({ t: 'zap', x, z, tx: m.x, tz: m.z }); x = m.x; z = m.z; this.strike(m, dmg, { skill: true, push: 1 }); dmg *= 0.93;
          let next: Mob | null = null, bd = 5; for (const o of this.mobs) { const d = hyp(o.x - x, o.z - z); if (!o.dead && !hit.has(o.id) && d < bd) { bd = d; next = o; } }
          if (!next && m.role === 'boss' && !m.dead && q % 2 === 0) next = m; // 보스 혼자면 한 번 걸러 다시 맞는다
          m = next;
        }
        break;
      }
      case 'jet':
        for (const m of this.mobs) {
          const dx = m.x - h.x, dz = m.z - h.z, along = dx * fx + dz * fz, off = Math.abs(dx * fz - dz * fx);
          if (!m.dead && along > -0.5 && along < k.dur && off < r + m.r && (!this.far || this.sees(m))) this.strike(m, k.m * s.atk, { skill: true, push: 5, stun: k.stun });
        }
        if (s.uniq.weapon) for (let q = 1; q < 5; q++) this.zones.push({ x: h.x + fx * q * 1.5, z: h.z + fz * q * 1.5, r: 1.1, t: 3, every: 0.5, next: 0.2, dmg: 0.35 * s.atk, pull: false, follow: false, kind: 'trail' });
        this.freeze(0.04);
        break;
      case 'combo': case 'bow': case 'orb': break;
    }
    if (i === 1 && s.uniq.weapon && !['dash', 'roll', 'blink', 'jet', 'zone'].includes(k.shape)) this.zones.push({ x: px, z: pz, r: Math.min(2.6, r), t: 3, every: 0.5, next: 0.2, dmg: 0.35 * s.atk, pull: false, follow: false, kind: 'trail' });
    this.events.push({ t: 'skill', i, x: px, z: pz, dir: h.dir, r: k.shape === 'dash' || k.shape === 'jet' ? k.dur : r });
  }
  private baseHits(k: SkillNow): number { return KNIGHTS[this.elem].skills[k.i].hits ?? 1; }
  private stepPets(): void {
    const h = this.hero, s = this.stats;
    for (const p of this.pets) {
      p.t -= DT; p.next -= DT; p.hit = Math.max(0, p.hit - DT);
      const melee = p.elem === 'earth' || p.elem === 'dark', still = p.elem === 'lightning', near = this.nearest(melee ? 11 : p.k.r, p.x, p.z), d = near ? hyp(near.x - p.x, near.z - p.z) - near.r : 99;
      if (!still) {
        const go = melee && near ? near : h, gd = hyp(go.x - p.x, go.z - p.z), min = melee && near ? near.r + p.k.r * 0.6 : 2, v = (p.elem === 'dark' ? 7.5 : p.elem === 'earth' ? 4.2 : 5.5) * DT;
        if (hyp(h.x - p.x, h.z - p.z) > 15) { p.x = h.x; p.z = h.z; } // 너무 멀어지면 곁으로
        else if (gd > min) { this.slide(p, ((go.x - p.x) / gd) * v, ((go.z - p.z) / gd) * v, 0.3); p.walk += v; }
        if (near || gd > min) p.dir = Math.atan2((near ?? go).x - p.x, (near ?? go).z - p.z);
      } else if (near) p.dir = Math.atan2(near.x - p.x, near.z - p.z);
      if (p.next > 0 || !near || this.done || (melee && d > p.k.r)) continue;
      p.next = p.every; p.hit = 0.3; const dmg = p.k.m * s.atk;
      if (p.elem === 'water') { const a = p.dir; this.shots.push({ x: p.x, z: p.z, vx: Math.sin(a) * 13, vz: Math.cos(a) * 13, r: 0.35, life: 0.65, dmg, mine: true, hit: new Set(), pierce: 2, home: true }); if (p.k.heal) this.heal(p.k.heal * s.hp); }
      else if (still) this.zapNear(p.x, p.z, p.k.r, 2, dmg);
      else if (p.elem === 'earth') { this.burst(p.x + Math.sin(p.dir) * 0.9, p.z + Math.cos(p.dir) * 0.9, p.k.r, dmg, { push: 4, stun: 0.3 }); this.events.push({ t: 'shake', v: 0.12 }); }
      else { this.events.push({ t: 'cut', x: near.x, z: near.z, dir: p.dir }); for (const m of this.mobs) if (!m.dead && hyp(m.x - near.x, m.z - near.z) < p.k.r * 0.7 + m.r) this.strike(m, dmg, { skill: true, push: 1 }); }
      this.events.push({ t: 'pet', x: p.x, z: p.z });
    }
    this.pets = this.pets.filter((p) => p.t > 0);
  }
  /** 펫: 곁을 따라다니다가 싸움이 붙은 적만 친다 (자는 방을 깨우지 않는다). 기사의 효과(흡혈 · 치명타)는 타지 않는다 */
  private stepPal(): void {
    const p = this.pal; if (!p) return; const P = PETS[p.i], reach = P.far ? 6 : 1.1; let to: Mob | null = null, best = 7;
    p.next -= DT; p.hit = Math.max(0, p.hit - DT);
    if (this.run && !this.done && !this.hero.dead) for (const m of this.mobs) { if (m.dead || m.st === 'idle') continue; const d = hyp(m.x - p.x, m.z - p.z) - m.r; if (d < best && hyp(m.x - this.hero.x, m.z - this.hero.z) < 8 && this.sees(m, !P.far, p)) { best = d; to = m; } }
    const near = !!to && best <= reach; walkPal(p, this.hero, near ? null : to, DT, (dx, dz) => this.slide(p, dx, dz, 0.25)); if (to && near) p.dir = Math.atan2(to.x - p.x, to.z - p.z);
    if (!to || !near || p.next > 0) return;
    p.next = PET.every; p.hit = 0.35; this.events.push({ t: 'pal', x: p.x, z: p.z, tx: to.x, tz: to.z, elem: P.elem, far: P.far }); this.strike(to, this.palM * this.stats.atk, { dot: true });
  }
  /** 상자는 다가가면 열리고, 성소는 밟으면 축복을 준다 */
  private stepThings(): void {
    const h = this.hero; if (!this.run) return;
    for (const o of this.things) {
      if (o.used) { o.used += DT; continue; }
      const d = hyp(o.x - h.x, o.z - h.z), on = !h.dead && !this.done;
      if (o.kind === 'gate') { if (on && d < 0.9 && !this.gateHold && (this.gateT += DT) >= GATE.hold) { const to = this.things[o.v]; this.gateT = 0; if (to) { this.events.push({ t: 'gate', x: o.x, z: o.z, tx: to.x, tz: to.z }); h.x = to.x; h.z = to.z; h.dash = null; h.vx = h.vz = 0; this.gateHold = true; } } continue; }
      if (o.kind === 'seal') { if (on && d < 1.5) this.useThing(o.i, false); continue; }
      if (o.kind === 'chest' && o.curse && o.wave !== 9) { this.stepCurse(o, on && d < CURSE.near); continue; }
      if (!on || d > 1.45) continue;
      if (o.kind === 'chest') { if (this.opened.length * 4 + 4.5 > this.time) continue; o.used = DT; this.opened.push(o.i); this.coins(o.x, o.z, CHESTS[o.v].gold, 5 + o.v * 5); this.events.push({ t: 'chest', x: o.x, z: o.z, v: o.v, items: (this.run.box[o.i]?.items ?? []).map((x) => x.g) }); }
      else if (o.v === WELL) { o.used = DT; this.pots++; this.manas++; h.mp = K.maxMp; this.heal(this.stats.hp * 0.6); this.events.push({ t: 'shrine', x: o.x, z: o.z, id: 'well' }); }
      else { const S = SHRINES[o.v]; o.used = DT; h.bless = { id: S.id, t: S.sec, next: 0 }; this.events.push({ t: 'shrine', x: o.x, z: o.z, id: S.id }); }
    }
  }
  /** 장치를 쓴다 (봉인석 · 저주받은 상자). told: 동료가 알려 왔다. 1000 + 번호는 저주가 풀렸다는 소식 */
  useThing(code: number, told: boolean): void {
    const clear = code >= 1000, o = this.things[clear ? code - 1000 : code]; if (!o || !this.run) return;
    if (o.kind === 'seal') { if (o.used || clear) return; o.used = DT; this.seal.got++; this.events.push({ t: 'seal', x: o.x, z: o.z, got: this.seal.got, need: this.seal.need }); if (!told) this.uses.push(o.i); }
    else if (o.kind === 'chest' && o.curse) {
      if (clear) { if (o.wave !== 9) { o.wave = 9; this.events.push({ t: 'uncurse', x: o.x, z: o.z }); } }
      else if (!o.wave) { if (this.guest) { o.wave = 1; if (!told) this.uses.push(o.i); } else this.curseWave(o); }
    }
  }
  /** 저주받은 상자: 다가가면 몬스터가 두 차례 몰려온다. 모두 물리치면 열 수 있다. 몬스터는 방장 기기가 부른다 */
  private stepCurse(o: Thing, near: boolean): void {
    if (!o.wave) { if (near) this.useThing(o.i, false); return; }
    if (this.guest || this.mobs.some((m) => m.cur === o.i && !m.dead)) return;
    if (o.wave! < CURSE.waves) this.curseWave(o); else { o.wave = 9; this.events.push({ t: 'uncurse', x: o.x, z: o.z }); if (this.allies.length) this.uses.push(1000 + o.i); }
  }
  private curseWave(o: Thing): void {
    const w = (o.wave = (o.wave ?? 0) + 1), n = 4 + w * 2, far = this.floor.mobs.some((m) => m.role === 'shoot');
    for (let i = 0; i < n; i++) {
      const a = (i / n) * 6.283 + w, r = 2.6 + (i % 3) * 0.9; let x = o.x + Math.sin(a) * r, z = o.z + Math.cos(a) * r; if (!this.free(x, z, 0.4)) { x = this.hero.x + Math.sin(a) * 2.4; z = this.hero.z + Math.cos(a) * 2.4; if (!this.free(x, z, 0.4)) continue; }
      const m = this.mob(100_000 + this.callN++, far && i % 4 === 3 ? 'shoot' : 'rush', 0, x, z, -1, true); m.st = 'move'; m.cur = o.i; this.mobs.push(m); this.tellAll({ t: 'warp', x: o.x, z: o.z, tx: x, tz: z });
    }
    this.tellAll({ t: 'curse', x: o.x, z: o.z, wave: w });
  }
  /** 봉인: 열쇠지기와 소탕은 남은 몬스터로 센다 (같이 하기에서도 어긋나지 않게) */
  private stepSeal(): void {
    const s = this.seal, h = this.hero; if (!this.things.some((o) => o.kind === 'gate' && hyp(o.x - h.x, o.z - h.z) < (this.gateHold ? 1.7 : 0.9))) { this.gateHold = false; this.gateT = 0; }
    if (s.open || !this.run) return; const goal = goalOf(this.floor);
    if (s.kind === 'keys') s.got = s.need - this.mobs.filter((m) => m.key && !m.dead).length;
    else if (s.kind === 'purge') { let live = 0, all = 0; this.floor.mobs.forEach((m, i) => { if (i !== goal && m.role !== 'goblin') all++; }); for (const m of this.mobs) if (!m.dead && !m.summoned && m.id !== goal && m.role !== 'goblin') live++; s.got = Math.min(s.need, all - live); }
    if (s.got < s.need) return; s.open = true; const g = this.mobs.find((m) => m.id === goal && !m.summoned); this.events.push({ t: 'unseal', x: g?.x ?? h.x, z: g?.z ?? h.z });
  }
  /** 떠도는 구슬: 두 점 사이를 오간다. 닿으면 다친다 */
  private stepOrbs(): void {
    const h = this.hero;
    this.floor.blades?.forEach((b, i) => {
      const o = this.orbs[i], dx = b.x2 - b.x1, dz = b.z2 - b.z1, T = hyp(dx, dz) / BLADE.speed, a = (this.time + b.off * 0.07) % (2 * T), k = a < T ? a / T : 2 - a / T, e = k * k * (3 - 2 * k); o.x = b.x1 + dx * e; o.z = b.z1 + dz * e;
      if (!this.run || this.done || h.dead || this.time - o.hit < 0.9 || hyp(o.x - h.x, o.z - h.z) > BLADE.r) return; o.hit = this.time; this.events.push({ t: 'blade', x: o.x, z: o.z }); this.hurt(this.pain * BLADE.dmg);
    });
  }
  /** 흩어지는 동전 (모두 v 만큼) */
  private coins(x: number, z: number, v: number, n: number): void {
    for (let q = 0; q < n; q++) { const a = this.rnd() * 6.28, d = 0.6 + this.rnd() * 1.3, cx = x + Math.sin(a) * d, cz = z + Math.cos(a) * d, ok = this.free(cx, cz, 0.3); this.loot.push({ x: ok ? cx : x, z: ok ? cz : z, kind: 'gold', mob: q, g: 0, v: v / n, t: -q * 0.03, gone: false, want: true }); }
  }
  heal(v: number): void {
    const h = this.hero, was = h.hp; if (h.dead) return;
    if (this.stats.key === 'spring') { v *= 1.4; const over = h.hp + v - this.stats.hp; if (over > 0) { h.shield = Math.max(h.shield, Math.min(this.stats.hp * 0.25, h.shield + over)); h.shieldT = Math.max(h.shieldT, 6); } }
    h.hp = Math.min(this.stats.hp, h.hp + v); if (h.hp - was > this.stats.hp * 0.01) this.events.push({ t: 'heal', v: h.hp - was });
  }

  /** 적에게 피해. o.fx · fz = 밀어내는 가운데 (없으면 기사) */
  private strike(m: Mob, dmg: number, o: { skill?: boolean; /** 기본 공격 */ basic?: boolean; push?: number; stun?: number; dot?: boolean; /** 옆 적에게 튄 번개 (다시 튀지 않는다) */ zap?: boolean; fx?: number; fz?: number } = {}): void {
    if (m.dead) return;
    if (!this.seal.open && m.id === goalOf(this.floor) && !m.summoned) { if (this.time - this.sealSaid > 0.7) { this.sealSaid = this.time; this.events.push({ t: 'sealed', x: m.x, z: m.z }); } return; }
    const s = this.stats, h = this.hero, em = elemMul(this.elem, this.foe);
    dmg *= em * (0.92 + this.rnd() * 0.16);
    if (o.skill) dmg *= 1 + s.skill / 100;
    if (h.rage > 0) dmg *= 1.3;
    if (h.bless?.id === 'rage') dmg *= 1.35;
    if (h.feast) dmg *= 1 + 0.04 * h.feast;
    if (h.greed > 0) dmg *= 1.15; if (h.stars) dmg *= 1 + 0.08 * h.stars; if (h.loop > 0) dmg *= 1.5; if (h.moon) dmg *= 1 + 0.03 * h.moon;
    if (o.skill && s.uniq.belt3) dmg *= 1 + (0.3 * h.mp) / K.maxMp;
    if (s.uniq.helm3 && m.hp > m.max * 0.8) dmg *= 1.4;
    if (s.uniq.helm4 && m.hp < m.max * 0.35) dmg *= 1.35;
    if (s.uniq.armor3 && h.shield > 0) dmg *= 1.25;
    if (s.uniq.helm5) dmg *= 1 + 0.08 * h.cds.filter((x) => x > 0).length;
    if (s.uniq.helm6 && this.time < 60) dmg *= 1.25;
    if (s.uniq.armor5) dmg *= 1 + 0.4 * (1 - h.hp / s.hp);
    if (s.uniq.boots6 && h.moving) dmg *= 1.15;
    if (s.uniq.ring5) dmg *= 1.3;
    if (m.led && m.led > this.time) dmg *= 0.7;
    if (h.hunt > 0) dmg *= 1.4;
    if (m.trait || m.role === 'boss') dmg *= (s.uniq.gloves2 ? 1.2 : 1) * (s.sets[4] >= 2 ? 1.15 : 1);
    if (s.sets[1] >= 6 && h.hp > s.hp * 0.7) dmg *= 1.3;
    if (s.key === 'shatter' && (m.st === 'stun' || (m.role === 'boss' && this.weak > 0))) dmg *= 1.4;
    if (m.stat > 0) { if (s.uniq.helm) dmg *= 1.25; if (s.key === 'freeze') dmg *= 1.25; if (this.elem === 'wind') dmg *= 1.15; if (this.elem === 'dark') dmg *= 1.1; }
    if (m.role === 'boss' && this.weak > 0) dmg *= 1.3;
    const crit = !o.dot && this.rnd() * 100 < s.crit;
    if (crit) { dmg *= (1 + s.cdmg / 100) * (s.uniq.ring4 ? 1.3 : 1); if (s.uniq.ring) for (let i = 1; i < 5; i++) h.cds[i] = Math.max(0, h.cds[i] - 0.2); if (s.myth.ring && h.loop <= 0 && ++h.crits >= 10) { h.crits = 0; h.loop = 5; } }
    // 방패형: 정면(앞 120도)에서 맞으면 절반
    if (m.role === 'shield' && !o.dot && m.st !== 'stun') { const d = Math.atan2(h.x - m.x, h.z - m.z) - m.dir; if (Math.cos(d) > 0.5) dmg *= 0.5; }
    m.hp -= dmg; m.flash = 0.1; const rep = this.guest ? this.report(m) : null; if (rep) rep.d += dmg;
    if (s.uniq.weapon5 && !m.trait && m.role !== 'boss' && m.role !== 'goblin' && m.hp < m.max * 0.15) m.hp = 0;
    if (m.role === 'goblin' && mineCoin(m, dmg)) this.coins(m.x, m.z, 1.5, 2);
    if (m.st === 'idle' && !rep) this.wake(m);
    this.events.push({ t: 'hit', x: m.x, z: m.z, dmg, crit, kind: o.dot ? 'dot' : em > 1 ? 'good' : em < 1 ? 'bad' : 'plain' });
    if (!o.dot) {
      if (o.skill) { m.stat = Math.max(m.stat, KNIGHTS[this.elem].status.sec * (1 + s.status / 100) * (s.uniq.neck6 ? 2 : 1)); if (rep) { if (this.elem === 'water') rep.slow = m.stat; else if (this.elem === 'earth') rep.soft = m.stat; } }
      if (s.sets[1] >= 4) this.heal(s.hp * 0.004); if (s.uniq.neck2) this.heal(s.hp * 0.003);
      const heavy = m.role === 'boss' ? 0 : m.trait ? 0.35 : m.role === 'shield' ? 0.5 : 1;
      if (o.push) { const dx = m.x - (o.fx ?? h.x), dz = m.z - (o.fz ?? h.z), l = hyp(dx, dz) || 1; const kx = (dx / l) * o.push * heavy, kz = (dz / l) * o.push * heavy; m.kx += kx; m.kz += kz; if (rep) { rep.kx += kx; rep.kz += kz; } if (o.push >= 5 && heavy === 1 && m.st === 'wind') { m.st = 'rest'; m.t = 0.3; if (rep) rep.cut = true; } }
      if (o.stun && m.role !== 'boss') this.stun(m, o.stun * (m.trait ? 0.5 : 1));
    }
    if (this.elem === 'lightning' && m.stat > 0 && !o.dot && !o.zap) { // 감전: 옆 적에게 번개가 튄다
      let n = s.key === 'overload' ? 2 : 1;
      for (const x of this.mobs) if (n > 0 && x !== m && !x.dead && hyp(x.x - m.x, x.z - m.z) < 3.2) { n--; this.events.push({ t: 'zap', x: m.x, z: m.z, tx: x.x, tz: x.z }); this.strike(x, dmg * (s.key === 'overload' ? 0.5 : 0.25), { dot: true, zap: true }); }
    }
    if (m.hp > 0) return;
    // 손님: 목표와 보스가 쓰러지는 것은 방장이 정한다. 나머지는 기다리지 않고 바로 쓰러뜨린다
    if (rep && (m.role === 'boss' || m.id === goalOf(this.floor))) { m.hp = 1e-3; return; }
    if (rep) { rep.dead = true; this.downAt.set(m.id, this.time); }
    this.die(m, true);
  }
  /** mine: 내가 잡았다 · told: 방장이 알려 준 죽음 */
  private die(m: Mob, mine: boolean, told = false): void {
    if (m.dead) return;
    m.dead = true; if (!this.guest && this.allies.length) this.cues.push({ t: 'dead', id: m.id, how: 'kill' });
    // 방장과 어긋나 되살아났던 것을 또 잡았다: 보상은 한 번만
    const again = !m.summoned && this.got.has(m.id); this.got.add(m.id);
    this.events.push({ t: 'kill', x: m.x, z: m.z, mob: m });
    if (again) return;
    if (m.role === 'goblin') { this.kills.push(m.id); this.coins(m.x, m.z, GOBLIN.gold, 16); this.freeze(0.08); this.events.push({ t: 'goblin', how: 'got', items: (this.run?.box.g?.items ?? []).map((x) => x.g) }); return; }
    if (mine && (m.trait || m.role === 'boss')) { this.freeze(0.08); }
    const h = this.hero;
    if (mine && this.elem === 'dark' && m.stat > 0) { h.mp = Math.min(K.maxMp, h.mp + 4); if (this.stats.key === 'drain') this.heal(this.stats.hp * 0.02); }
    if (this.stats.uniq.boots) h.haste = 2; if (this.stats.uniq.weapon4) { h.feast = Math.min(10, h.feast + 1); h.feastT = 5; } if (mine && this.stats.sets[6] >= 4) h.mp = Math.min(K.maxMp, h.mp + 4);
    if (m.trait && this.stats.sets[4] >= 4) h.hunt = 10;
    if (!m.summoned) {
      this.kills.push(m.id);
      const drop = (kind: Loot['kind'], g: number, v: number) => {
        // 멀리서 동료가 잡은 것의 내 몫은 내 곁에 떨어진다
        const at = !mine && this.allies.length && hyp(m.x - h.x, m.z - h.z) > 9 ? h : m, a = this.rnd() * 6.28, d = 0.4 + this.rnd() * 0.9; let x = at.x + Math.sin(a) * d, z = at.z + Math.cos(a) * d;
        if (!this.free(x, z, 0.3)) { x = at.x; z = at.z; }
        const l: Loot = { x, z, kind, mob: m.id, g, v, t: 0, gone: false, want: kind !== 'item' || g >= this.autoPick, set: kind === 'item' && v === 1 };
        this.loot.push(l); if (kind !== 'gold') this.events.push({ t: 'drop', loot: l });
      };
      if (this.rnd() < 0.35 || m.trait || m.role === 'boss') drop('gold', 0, MOB[m.role].xp * (m.trait ? ELITE.xp : 1));
      if (m.trait || m.role === 'boss' || this.rnd() < 0.015) drop('orb', 0, 0);
      const it = this.run?.drops[m.id]; if (it) drop('item', it.g, it.k >= 0 ? 1 : 0);
      if (this.run?.gems[m.id]) drop('gem', 0, 0);
    }
    if (mine && this.stats.tide === 1) h.moon = Math.min(20, h.moon + 1);
    if (mine && this.stats.tide === 0 && ++h.fell % 20 === 0) this.starfall(6, 1.8);
    if (mine && this.stats.uniq.gloves6 && ++this.reaped % 10 === 0) this.burst(h.x, h.z, 4, 2.2 * this.stats.atk);
    if (mine && this.stats.uniq.gloves && this.rnd() < 0.2) this.burst(m.x, m.z, 2.2, 0.8 * this.stats.atk);
    if (mine && this.stats.key === 'ash' && m.stat > 0) this.burst(m.x, m.z, 2.2, 0.5 * this.stats.atk);
    if (!this.guest && m.trait === 8 && !this.done && m.id !== goalOf(this.floor)) this.minions(m, 3, 0.9, m.role, m.max * 0.12);
    if (m.trait === 3 && !this.guest) this.addTell({ shape: 'circle', x: m.x, z: m.z, r: 2.6, dir: 0, w: 0, t: 0.8, max: 0.8, dmg: m.atk * 1.6, hurtMobs: false, from: -1 });
    if (m.id === goalOf(this.floor) && !m.summoned && (!this.guest || told)) {
      // 목표를 잡으면 남은 적은 물러난다. 떨어진 것은 모두 끌려온다
      for (const o of this.mobs) if (!o.dead && o.summoned) { o.dead = true; this.events.push({ t: 'kill', x: o.x, z: o.z, mob: o }); }
      this.tells = []; this.shots = this.shots.filter((x) => x.mine);
      this.finish('won');
    }
  }
  /** 가까운 적들 머리 위로 별똥별 n 개 */
  private starfall(n: number, m: number): void {
    const h = this.hero, l = this.mobs.filter((o) => !o.dead && hyp(o.x - h.x, o.z - h.z) < 9);
    for (let q = 0; q < n; q++) { const o = l.length ? l[(this.rnd() * l.length) | 0] : h, t = 0.5 + q * 0.12; this.zones.push({ x: o.x + (this.rnd() - 0.5) * 1.6, z: o.z + (this.rnd() - 0.5) * 1.6, r: 2, t: t + 0.03, every: 9, next: t, dmg: m * this.stats.atk, pull: false, follow: false, kind: 'meteor', small: true }); }
  }
  private hurt(dmg: number): void {
    const h = this.hero, s = this.stats;
    if (h.dead || this.done || h.dash || h.holy > 0) return; // 돌진하는 동안은 맞지 않는다
    dmg *= elemMul(this.foe, this.elem) * (1 - s.dr / 100) * (0.92 + this.rnd() * 0.16);
    if (s.uniq.armor && h.hp < s.hp * 0.3) dmg *= 0.6;
    if (s.uniq.boots2 && h.moving) dmg *= 0.85; if (h.bless?.id === 'ward') dmg *= 0.6; h.safe = 0;
    if (s.uniq.off5 && !h.moving) dmg *= 0.75; if (s.uniq.ring5) dmg *= 1.2; if (h.oath > 0) dmg *= 0.6;
    if (s.myth.off && h.gate <= 0) { h.gate = 10; this.events.push({ t: 'block' }); this.burst(h.x, h.z, 4.5, 3 * s.atk, { push: 7 }); return; }
    if (s.uniq.off3 && this.rnd() < 0.18) { this.events.push({ t: 'block' }); return; }
    const thorn = (s.key === 'thorns' ? 0.9 : 0) + (s.uniq.armor2 ? 0.7 : 0);
    if (thorn && h.thornCd <= 0) { h.thornCd = 0.8; this.burst(h.x, h.z, 2.4, thorn * s.atk, { push: 2 }); }
    if (h.shield > 0) { const a = Math.min(h.shield, dmg); h.shield -= a; dmg -= a; if (h.shield <= 0 && s.uniq.off6) this.burst(h.x, h.z, 3.4, 2 * s.atk, { push: 5 }); }
    if (dmg <= 0) return;
    h.hp -= dmg; h.hurtT = 0.2; this.events.push({ t: 'hurt', dmg });
    if (h.hp <= 0 && s.myth.armor && h.rise <= 0) { h.rise = 60; h.holy = 3; h.hp = s.hp * 0.5; this.events.push({ t: 'revive' }); this.burst(h.x, h.z, 4.5, 2 * s.atk, { push: 8 }); return; }
    if (h.hp <= 0 && h.egg) { h.egg = false; h.hp = s.hp * 0.5; h.shield = s.hp * 0.3; h.shieldT = 4; this.events.push({ t: 'revive' }); this.burst(h.x, h.z, 4.5, 2.5 * s.atk); return; }
    if (h.hp <= 0 && h.second) { h.second = false; h.hp = s.hp * 0.4; this.events.push({ t: 'revive' }); return; }
    if (h.hp <= 0) { h.hp = 0; h.dead = true; if (this.allies.some((a) => !a.dead && !a.away)) { this.help = 0; h.dash = null; h.bar = h.cuts = null; h.buff = null; this.events.push({ t: 'down' }); } else this.finish('lost'); }
  }

  // ── 몬스터 ──
  private wake(m: Mob): void {
    const held = this.seal.open ? -1 : goalOf(this.floor); // 봉인된 목표는 풀릴 때까지 깨어나지 않는다
    if (m.st !== 'idle' || (m.id === held && !m.summoned)) return;
    // 한 마리가 알아채면 같은 방 무리가 같이 덤빈다
    for (const o of this.mobs) if (o.room === m.room && o.st === 'idle' && hyp(o.x - m.x, o.z - m.z) < 12 && (o.id !== held || o.summoned)) { o.st = 'move'; o.t = 0; }
    this.events.push({ t: 'aggro' });
    if (m.role === 'boss' && !this.bossSeen) { this.bossSeen = true; m.t = 1.5; this.events.push({ t: 'boss' }); }
  }
  private stepMobs(): void {
    let melee = 0; this.artGap -= DT; this.storm();
    for (const m of this.mobs) if (!m.dead && m.st === 'wind' && m.role !== 'shoot') melee++;
    for (const m of this.mobs) {
      if (m.dead) continue;
      m.flash = Math.max(0, m.flash - DT); m.cd -= DT;
      if (m.stat > 0) {
        m.stat -= DT;
        // 불의 화상만 지속 피해가 크고, 다른 원소는 작게 스민다
        if ((m.tick -= DT) <= 0) { m.tick = 0.5; this.strike(m, this.dot(), { dot: true }); if (m.dead) continue; }
      }
      if (m.slowT) m.slowT = Math.max(0, m.slowT - DT); if (m.softT) m.softT = Math.max(0, m.softT - DT);
      if (m.kx || m.kz) { this.slide(m, m.kx * DT, m.kz * DT, m.r); const f = Math.exp(-DT * 9); m.kx *= f; m.kz *= f; if (Math.abs(m.kx) + Math.abs(m.kz) < 0.05) m.kx = m.kz = 0; }
      // 가장 가까운 사람을 노린다
      let h: { x: number; z: number; id: string } | null = null, d = Infinity; for (const p of this.foes) { const q = hyp(p.x - m.x, p.z - m.z); if (q < d) { d = q; h = p; } }
      if (m.st === 'idle') { if (h && d < (m.role === 'boss' ? 9 : 8.5) && this.sees(m, false, h)) this.wake(m); continue; }
      if (!h || (this.done && m.role !== 'boss')) { m.st = 'move'; continue; }
      const dx = h.x - m.x, dz = h.z - m.z;
      if (m.st === 'stun') { if (m.art) { m.art = null; m.hands = 0; if (m.role !== 'boss') this.tells = this.tells.filter((t) => t.from !== m.id); } if ((m.t -= DT) <= 0) m.st = 'move'; continue; }
      if (m.role === 'boss') { this.stepBoss(m, d, h); continue; }
      if (m.role === 'goblin') { this.stepGoblin(m, d, h); continue; }
      if (m.trait > 3) this.special(m, d, h);
      if (m.trait === 3 && (m.pulse -= DT) <= 0 && d < 6) { m.pulse = 4.5; this.addTell({ shape: 'circle', x: h.x, z: h.z, r: 1.8, dir: 0, w: 0, t: 1, max: 1, dmg: m.atk * 1.2, hurtMobs: false, from: m.id }); }
      const slow = (m.stat > 0 && this.elem === 'water') || m.slowT ? 0.6 : 1, reach = m.r + 0.35 + (m.trait ? 0.5 : 0.35);
      const hitMul = (m.stat > 0 && this.elem === 'earth') || m.softT ? 0.8 : 1;
      if ((m.artT -= DT) <= 0 && m.st === 'move' && this.artOf(m, d, h)) continue;
      if (m.hands && (m.pulse2 = (m.pulse2 ?? 0) - DT) <= 0) { m.hands--; m.pulse2 = 0.42; this.addTell({ ...this.artTell(m), x: h.x, z: h.z, r: 1.35, t: 0.8, max: 0.8, dmg: m.atk * 0.75 }); }
      if (m.st === 'wind') {
        if ((m.t -= DT) <= 0 && m.art) { this.artEnd(m, hitMul); continue; }
        if (m.t <= 0) {
          m.st = 'rest'; m.t = m.role === 'shoot' ? 0.5 : 0.55; m.cd = m.role === 'shoot' ? 2.1 + this.rnd() : 0.9 + this.rnd() * 0.8;
          if (m.role === 'shoot') { const a = Math.atan2(dx, dz), n = m.trait ? 3 : 1; for (let q = 0; q < n; q++) { const b = a + (q - (n - 1) / 2) * 0.3; this.addShot({ x: m.x, z: m.z, vx: Math.sin(b) * 5.2, vz: Math.cos(b) * 5.2, r: 0.3, life: 2.4, dmg: m.atk * hitMul, mine: false, hit: null, e: this.kinE(m) }); } this.tellAll({ t: 'shoot', x: m.x, z: m.z }); }
          else if (d < reach + 0.35) { this.land(h, m.atk * hitMul, m); this.tellAll({ t: 'claw', x: m.x, z: m.z, dir: Math.atan2(dx, dz), elem: this.kinE(m), r: m.role === 'shield' ? 1.7 : m.trait ? 1.9 : 1.2 }); if (m.trait === 5) { if ((m.sips = (m.sips ?? 0) + 1) > 8) continue; m.hp = Math.min(m.max, m.hp + m.max * 0.07); this.tellAll({ t: 'drain', x: m.x, z: m.z }); } }
        }
        continue;
      }
      if (m.st === 'rest') { if ((m.t -= DT) <= 0) m.st = 'move'; continue; }
      if (m.st === 'fuse') {
        // 자폭형: 1초 뒤 터진다. 둘레의 몬스터도 다친다
        m.flash = Math.sin(m.t * 30) > 0 ? 0.05 : 0;
        if ((m.t -= DT) <= 0) {
          this.events.push({ t: 'burst', tell: { ...this.artTell(m), r: 2.1 } }); const vy = m.v ? VARY.bomb[m.v]!.art : null;
          if (vy === 'embers') for (let q = 0; q < 4; q++) { const a = q * 1.571 + 0.6; this.addTell({ ...this.artTell(m), from: -1, x: m.x + Math.sin(a) * 1.9, z: m.z + Math.cos(a) * 1.9, r: 1.1, t: 0.75 + q * 0.12, max: 0.75 + q * 0.12, dmg: m.atk * 0.3 }); }
          else if (vy === 'burst') this.spray(m, 8, 6.283, 0, 4.4, 0.28);
          if (!this.hero.dead && hyp(this.hero.x - m.x, this.hero.z - m.z) < 2.1 + 0.3) this.hurt(m.atk * hitMul);
          if (this.allies.length) this.cues.push({ t: 'bomb', x: m.x, z: m.z, dmg: m.atk * hitMul });
          const bx = m.x, bz = m.z; this.die(m, false);
          for (const o of this.mobs) if (!o.dead && hyp(o.x - bx, o.z - bz) < 2.1 + o.r) this.strike(o, BASE.mobHp * mobHpRamp(this.lv) * curve(this.lv) * 0.9 * (o.role === 'boss' ? 0.5 : 1), { fx: bx, fz: bz, push: 4 });
        }
        continue;
      }
      let [ax, az] = this.toward(m, h);
      m.dir = m.role === 'shield' ? m.dir + Math.atan2(Math.sin(Math.atan2(ax, az) - m.dir), Math.cos(Math.atan2(ax, az) - m.dir)) * Math.min(1, DT * 2.2) : Math.atan2(ax, az);
      if (m.role === 'bomb' && d < 1.3) { m.st = 'fuse'; m.t = 1; this.addTell({ shape: 'circle', x: m.x, z: m.z, r: 2.1, dir: 0, w: 0, t: 1, max: 1, dmg: 0, hurtMobs: false, from: m.id }); continue; }
      if (m.role === 'shoot') {
        if (d < 6.5 && m.cd <= 0 && this.sees(m, false, h)) { m.st = 'wind'; m.t = 0.45; continue; }
        if (d < 3.6) { ax = -ax; az = -az; } else if (d < 6) { ax = az = 0; }
      } else if (m.role !== 'bomb' && d < reach) {
        // 한꺼번에 때리는 수를 여섯으로 묶는다 (서른 마리에 둘러싸여도 한순간에 쓰러지지 않게)
        if (m.cd <= 0 && melee < 6) { m.st = 'wind'; m.t = m.role === 'shield' ? 0.6 : 0.4; melee++; }
        continue;
      }
      // 서로 밀어내기
      let sx = 0, sz = 0; const cx = (m.x / 2) | 0, cz = (m.z / 2) | 0;
      for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) for (const o of this.byCell.get((cz + j) * 1000 + cx + i) ?? []) {
        if (o === m || o.dead) continue;
        const ex = m.x - o.x, ez = m.z - o.z, e = hyp(ex, ez), min = (m.r + o.r) * 1.05;
        if (e < min) { const p = (min - e) / min; sx += (ex / (e || 1)) * p; sz += (ez / (e || 1)) * p; }
      }
      const v = m.speed * slow * (m.led ? 1.25 : 1), vx = ax * v + sx * 6, vz = az * v + sz * 6, ox = m.x, oz = m.z;
      this.slide(m, vx * DT, vz * DT, m.r);
      m.walk += hyp(m.x - ox, m.z - oz);
      if (d < m.r + 0.3 && d > 0) this.slide(m, (-dx / d) * DT * 3, (-dz / d) * DT * 3, m.r);
    }
  }
  // ── 몬스터의 기술 (foes.ts) ── 바닥에 먼저 보이고, 쓰러뜨리거나 기절시키면 사라진다
  private kinE(m: Mob): Elem { return REGIONS[m.kin]?.elem ?? this.foe; }
  private artTell(m: Mob): Tell { return { shape: 'circle', x: m.x, z: m.z, r: 1.5, dir: 0, w: 0, t: 0.8, max: 0.8, dmg: m.atk, hurtMobs: false, from: m.id, e: this.kinE(m) }; }
  /** 화살 n 개를 부채꼴로 (all = 벌어진 각) */
  private spray(m: Mob, n: number, all: number, dir: number, v: number, k: number): void { const e = this.kinE(m); for (let q = 0; q < n; q++) { const a = dir + (all > 6 ? q / n : n > 1 ? q / (n - 1) - 0.5 : 0) * all; this.addShot({ x: m.x, z: m.z, vx: Math.sin(a) * v, vz: Math.cos(a) * v, r: 0.28, life: 2, dmg: m.atk * k, mine: false, hit: null, e }); } this.tellAll({ t: 'shoot', x: m.x, z: m.z }); }
  /** 기술을 쓸 때면 준비한다. 한꺼번에 바닥이 빨개지지 않게 사이를 두고, 여럿이 겹치면 미룬다 */
  private artOf(m: Mob, d: number, h: { x: number; z: number }): boolean {
    if (m.tiny || m.role === 'bomb' || this.artGap > 0 || this.done || (!m.v && !m.trait)) return false;
    const E1 = this.kinE(m), T = this.artTell(m), dir = Math.atan2(h.x - m.x, h.z - m.z); if (this.tells.length > (m.trait ? 9 : 6) || d > 9 || !this.sees(m, false, h)) return false;
    const go = (art: Mob['art'], t: number, cd: number): true => { m.st = 'wind'; m.t = t; m.art = art; m.artT = cd + this.rnd() * 3; m.dir = dir; this.artGap = m.trait ? 0.8 : 0.45; return true; };
    if (m.trait && (this.region || this.wild || this.floor.look || this.run!.floor > 1)) { // 정예: 고향의 원소를 크게 쓴다
      if (d > 7.5) return false; const D = m.atk * 0.8, line = (a: number, r: number, w: number, t: number) => this.addTell({ ...T, shape: 'beam', dir: a, r, w, t, max: t, dmg: D });
      if (E1 === 'fire') for (let q = 0; q < 5; q++) { const t = 0.75 + q * 0.14; this.addTell({ ...T, x: m.x + Math.sin(dir) * (1.5 + q * 1.75), z: m.z + Math.cos(dir) * (1.5 + q * 1.75), r: 1.25, t, max: t, dmg: D }); }
      else if (E1 === 'water') { for (let q = 0; q < 6; q++) { const a = q * 1.047; this.addTell({ ...T, x: h.x + Math.sin(a) * 2.7, z: h.z + Math.cos(a) * 2.7, r: 1.15, t: 0.85, max: 0.85, dmg: D }); } this.addTell({ ...T, x: h.x, z: h.z, r: 1.6, t: 1.6, max: 1.6, dmg: D * 1.2 }); }
      else if (E1 === 'wind') for (const o of [-0.45, 0, 0.45]) line(dir + o, 7.5, 0.5, 0.85);
      else if (E1 === 'earth') { for (let q = 0; q < 4; q++) { line(dir + q * 1.571, 5.5, 0.6, 0.85); line(dir + 0.785 + q * 1.571, 5.5, 0.6, 1.5); } }
      else { m.hands = 4; m.pulse2 = 0; }
      return go('big', E1 === 'dark' ? 0.5 : 0.8, 5.5);
    }
    if (!m.v || m.trait) return false; const art = VARY[m.role as 'rush'][m.v]!.art;
    if (art === 'charge') { if (d < 2.2 || d > 6) return false; this.addTell({ ...T, shape: 'beam', dir, r: d + 1.2, w: 0.55, t: 0.7, max: 0.7, dmg: m.atk * 1.3 }); m.ax = m.x + Math.sin(dir) * (d + 0.6); m.az = m.z + Math.cos(dir) * (d + 0.6); return go(art, 0.62, 5); }
    if (art === 'leap') { if (d < 1.8 || d > 5.5) return false; this.addTell({ ...T, x: h.x, z: h.z, r: 1.45, t: 0.85, max: 0.85, dmg: m.atk * 1.2 }); m.ax = h.x; m.az = h.z; return go(art, 0.6, 5); }
    if (art === 'mortar') { if (d > 8) return false; for (let q = 0; q < 3; q++) { const a = this.rnd() * 6.283, o = q ? 1.9 : 0, t = 1 + q * 0.2; this.addTell({ ...T, x: h.x + Math.sin(a) * o, z: h.z + Math.cos(a) * o, r: 1.3, t, max: t, dmg: m.atk * 1.1, sky: true }); } return go(art, 0.6, 5.5); }
    if (art === 'fan') { if (d > 6.5) return false; return go(art, 0.55, 4.5); }
    if (art === 'quake') { if (d > 3) return false; this.addTell({ ...T, shape: 'cone', dir, r: 3.4, w: 0.7, t: 0.9, max: 0.9, dmg: m.atk * 1.3 }); return go(art, 0.9, 5); }
    if (d > 2.4) return false; this.addTell({ ...T, r: 2.3, t: 0.85, max: 0.85, dmg: m.atk * 1.1 }); return go(art, 0.85, 5);
  }
  private artEnd(m: Mob, mul: number): void {
    const a = m.art; m.art = null; m.st = 'rest'; m.t = 0.6; m.cd = Math.max(m.cd, 0.8);
    if ((a === 'charge' || a === 'leap') && m.ax !== undefined) { m.kx = (m.ax - m.x) * 9; m.kz = (m.az! - m.z) * 9; } // 밀림은 초마다 e⁻⁹ 로 줄어 꼭 그만큼 간다
    else if (a === 'fan') this.spray(m, 5, 1.3, m.dir, 5, 0.6 * mul);
  }
  /** 재앙의 층: 싸우는 동안 하늘에서 원소가 떨어진다 */
  private storm(): void {
    if (this.rule !== 'storm' || this.done || (this.stormT -= DT) > 0) return; this.stormT = 2.4; const mob = this.mobs.find((m) => !m.dead && m.st !== 'idle' && !m.trait && !m.tiny); if (!mob) return;
    for (const p of this.foes) for (let q = 0; q < 3; q++) { const a = this.rnd() * 6.283, o = q ? 1.5 + this.rnd() * 3 : 0, t = 1.1 + q * 0.25; this.addTell({ ...this.artTell(mob), from: -1, e: this.foe, x: p.x + Math.sin(a) * o, z: p.z + Math.cos(a) * o, r: 1.5, t, max: t, dmg: mob.atk * 0.9, sky: true }); }
  }
  /** 정예의 재주: 지휘관 · 소환사 · 순간이동 · 탄막 (흡혈은 때릴 때, 분열은 쓰러질 때) */
  private special(m: Mob, d: number, h: { x: number; z: number }): void {
    if ((m.pulse -= DT) > 0) return;
    if (m.trait === 4) { m.pulse = 0.5; for (const o of this.mobs) if (o !== m && !o.trait && o.role !== 'boss' && hyp(o.x - m.x, o.z - m.z) < 5.5) o.led = this.time + 0.8; }
    else if (m.trait === 6) {
      m.pulse = 7; if (d > 11 || this.mobs.filter((o) => o.summoned).length > 5) return;
      this.minions(m, 3, 1.6, 'rush', 0);
    } else if (m.trait === 7) {
      m.pulse = 4.5; if (d < 2.5 || d > 11) return;
      const a = this.rnd() * 6.283; let x = m.x, z = m.z;
      for (let q = 0; q < 8; q++) { const b = a + q * 0.785, u = h.x + Math.sin(b) * 1.9, v = h.z + Math.cos(b) * 1.9; if (this.free(u, v, 0.6)) { x = u; z = v; break; } }
      this.tellAll({ t: 'warp', x: m.x, z: m.z, tx: x, tz: z }); m.x = x; m.z = z; m.kx = m.kz = 0; m.st = 'rest'; m.t = 0.45;
    } else if (m.trait === 9) {
      m.pulse = 4; if (d > 9 || !this.sees(m, false, h)) return;
      const n = 10, a = this.rnd(); for (let q = 0; q < n; q++) { const b = a + (q / n) * 6.283; this.addShot({ x: m.x, z: m.z, vx: Math.sin(b) * 4.2, vz: Math.cos(b) * 4.2, r: 0.28, life: 2.1, dmg: m.atk * 0.7, mine: false, hit: null, e: this.kinE(m) }); }
      this.tellAll({ t: 'shoot', x: m.x, z: m.z });
    }
  }
  /** 둘레에 부하를 세운다 (잡아도 경험치와 장비는 없다) */
  private minions(m: Mob, n: number, far: number, role: Role, hp: number): void {
    for (let i = 0; i < n; i++) {
      const a = (i / n) * 6.283 + 0.4, x = m.x + Math.sin(a) * far, z = m.z + Math.cos(a) * far; if (!this.free(x, z, 0.4)) continue;
      const o = this.mob(100_000 + this.callN++, role, 0, x, z, -1, true); if (hp) { o.hp = o.max = hp; o.scale = 1.15; } o.st = 'move'; this.mobs.push(o); this.tellAll({ t: 'warp', x: m.x, z: m.z, tx: x, tz: z });
    }
  }
  /** 보물 고블린: 기사에게서 달아나다 가끔 숨을 고르고, 시간이 지나면 사라진다 */
  private stepGoblin(m: Mob, d: number, h: { x: number; z: number }): void {
    if (!m.pulse || m.pulse === 3) { m.pulse = this.time + GOBLIN.sec; m.cd = 2; this.events.push({ t: 'goblin', how: 'seen' }); }
    if (this.time > m.pulse) { m.dead = true; if (this.allies.length) this.cues.push({ t: 'dead', id: m.id, how: 'gone' }); this.events.push({ t: 'goblin', how: 'gone' }, { t: 'boom', x: m.x, z: m.z, r: 1.4, elem: this.foe }); return; }
    if (m.st === 'rest') { if ((m.t -= DT) <= 0) { m.st = 'move'; m.cd = 1.7 + this.rnd(); } return; }
    if (m.cd <= 0) { m.st = 'rest'; m.t = 0.75; return; }
    if (d > 13) return;
    // 걸음 수 지도에서 기사와 더 먼 칸으로. 막다른 곳이면 옆으로 빠져나간다
    if ((m.t -= DT) <= 0) {
      m.t = 0.22; const { w } = this.floor; let best = -1e9, dir = m.dir;
      for (let q = 0; q < 12; q++) { const a = (q / 12) * 6.283, x = m.x + Math.sin(a) * 1.6, z = m.z + Math.cos(a) * 1.6; if (!this.free(x, z, 0.4) || !this.open(m.x + Math.sin(a) * 0.8, m.z + Math.cos(a) * 0.8)) continue; const f = this.flow[(z | 0) * w + (x | 0)], v = (f < 0 ? 40 : f) + hyp(x - h.x, z - h.z) * 0.8 + Math.cos(a - m.dir) * 1.2 + this.rnd(); if (v > best) { best = v; dir = a; } }
      m.dir = dir;
    }
    const v = m.speed * ((m.stat > 0 && this.elem === 'water') || m.slowT ? 0.6 : 1) * DT, ox = m.x, oz = m.z; this.slide(m, Math.sin(m.dir) * v, Math.cos(m.dir) * v, m.r); m.walk += hyp(m.x - ox, m.z - oz);
  }
  private stepBoss(b: Mob, d: number, h: { x: number; z: number; id: string }): void {
    const R = REGIONS[this.run!.region];
    if (!this.phase && b.hp < b.max / 2) { this.phase = 1; this.moveI = 0; b.mv = null; b.st = 'rest'; b.t = 1.1; this.weak = 0; this.tells = []; this.events.push({ t: 'phase' }, { t: 'shake', v: 0.4 }); return; }
    this.weak = Math.max(0, this.weak - DT);
    if (b.t > 0) { b.t -= DT; if (b.t <= 0 && b.st === 'wind') { b.st = 'rest'; b.t = 2; this.weak = 2; } else if (b.t <= 0) { b.st = 'move'; b.cd = this.phase ? 1.1 : 1.8; } return; }
    const [ax, az] = this.toward(b, h); b.dir = Math.atan2(ax, az);
    if (b.cd <= 0) { const l = bossMoves(R.moves[this.phase], this.region, this.wild, this.phase); this.bossMove(b, l[this.moveI++ % l.length]); return; }
    if (d > b.r + 0.9) { const ox = b.x, oz = b.z; this.slide(b, ax * b.speed * DT, az * b.speed * DT, 0.6); b.walk += hyp(b.x - ox, b.z - oz); }
    else if (b.pulse < this.time) { b.pulse = this.time + 1.1; this.land(h, b.atk * 0.6, b); b.flash = 0; this.events.push({ t: 'shake', v: 0.05 }); }
  }
  /** 큰 공격: 바닥에 빨간 범위를 1초 먼저 보여 주고, 끝나면 2초 빈틈 */
  private bossMove(b: Mob, mv: BossMove): void {
    // 여럿이면 큰 공격은 곁의 아무나 노린다
    const by = this.foes.length > 1 ? this.foes.filter((p) => hyp(p.x - b.x, p.z - b.z) < 14) : [], h = by.length ? by[(this.rnd() * by.length) | 0] : this.foes[0] ?? this.hero, dmg = b.atk * 2.1, dir = Math.atan2(h.x - b.x, h.z - b.z);
    const tell = (o: Partial<Tell>) => this.addTell({ shape: 'circle', x: b.x, z: b.z, r: 3, dir, w: 0, t: 1, max: 1, dmg, hurtMobs: false, from: b.id, ...o });
    b.st = 'wind'; b.t = 1; b.dir = dir;
    switch (mv) {
      case 'slam': tell({ x: h.x, z: h.z, r: 3.2 }); if (this.phase) tell({ r: 3.4, t: 1.5, max: 1.5 }); break;
      case 'beam': tell({ shape: 'beam', r: 15, w: 1.5 }); if (this.phase) { tell({ shape: 'beam', r: 15, w: 1.2, dir: dir + 0.6 }); tell({ shape: 'beam', r: 15, w: 1.2, dir: dir - 0.6 }); } break;
      case 'ring': tell({ shape: 'ring', r: 8.5, w: 3.2 }); break;
      case 'cone': tell({ shape: 'cone', r: 7.5, w: 0.65 }); break;
      case 'rain': for (let i = 0; i < 7; i++) { const a = this.rnd() * 6.28, q = i ? 1.5 + this.rnd() * 5 : 0; tell({ x: h.x + Math.sin(a) * q, z: h.z + Math.cos(a) * q, r: 1.9, t: 1 + i * 0.14, max: 1 + i * 0.14, dmg: dmg * 0.75 }); } b.t = 1.9; break;
      case 'cross': for (let i = 0; i < 4; i++) { tell({ shape: 'beam', r: 13, w: 1.1, dir: dir + i * 1.571, dmg: dmg * 0.9 }); tell({ shape: 'beam', r: 13, w: 1.1, dir: dir + 0.785 + i * 1.571, t: 1.7, max: 1.7, dmg: dmg * 0.9 }); } b.t = 1.7; break;
      case 'march': for (const o of this.phase ? [-0.5, 0, 0.5] : [0]) for (let i = 0; i < 6; i++) { const t = 0.85 + i * 0.14; tell({ x: b.x + Math.sin(dir + o) * (2.6 + i * 2.1), z: b.z + Math.cos(dir + o) * (2.6 + i * 2.1), r: 1.75, t, max: t, dmg: dmg * 0.85 }); } b.t = 1.55; break;
      case 'spiral': for (const s of this.phase ? [0, 3.1416] : [0]) for (let i = 0; i < 11; i++) { const a = dir + s + i * 0.72, q = 2.2 + i * 0.5, t = 0.85 + i * 0.12; tell({ x: b.x + Math.sin(a) * q, z: b.z + Math.cos(a) * q, r: 1.55, t, max: t, dmg: dmg * 0.8 }); } b.t = 2.05; break;
      case 'call': for (let i = 0; i < 5; i++) { if (this.mobs.length > 14) break; const a = (i / 5) * 6.28, x = b.x + Math.sin(a) * 3, z = b.z + Math.cos(a) * 3; if (!this.free(x, z, 0.5)) continue; const m = this.mob(100_000 + this.callN++, 'rush', 0, x, z, -1, true); m.st = 'move'; this.mobs.push(m); this.tellAll({ t: 'boom', x, z, r: 0.8, elem: this.foe }, { t: 'warp', x: b.x, z: b.z, tx: x, tz: z }); } b.t = 0.8; break;
    }
    b.mv = mv; b.mvLen = b.t;
  }
  private inTell(t: Tell, x: number, z: number, r: number): boolean {
    const dx = x - t.x, dz = z - t.z, d = hyp(dx, dz), a = Math.atan2(dx, dz) - t.dir;
    if (t.shape === 'circle') return d < t.r + r * 0.5;
    if (t.shape === 'ring') return d > t.w && d < t.r;
    if (t.shape === 'cone') return d < t.r && Math.abs(Math.atan2(Math.sin(a), Math.cos(a))) < t.w;
    const along = d * Math.cos(a); return along > 0 && along < t.r && Math.abs(d * Math.sin(a)) < t.w;
  }
  /** 함정: 저마다 제 박자로 솟는다. 가까이 있을 때만, 기기마다 제 기사만 다친다. from 은 −100 부터 */
  private stepTraps(): void {
    if (!this.run || this.done || this.hero.dead) return; const h = this.hero;
    this.floor.traps.forEach((p, i) => { const a = this.time + p.off * 0.36; if (Math.floor(a / TRAP.every) === Math.floor((a - DT) / TRAP.every) || hyp(p.x - h.x, p.z - h.z) > 11) return; this.tells.push({ shape: 'circle', x: p.x, z: p.z, r: TRAP.r, dir: 0, w: 0, t: TRAP.warn, max: TRAP.warn, dmg: this.pain, hurtMobs: false, from: -100 - i }); });
  }
  private stepTells(): void {
    if (this.tells.some((t) => t.from >= 0 && t.from !== this.boss?.id)) { const gone = new Set<number>(); for (const m of this.mobs) if (m.dead) gone.add(m.id); this.tells = this.tells.filter((t) => t.from < 0 || t.from === this.boss?.id || !gone.has(t.from)); }
    for (const t of this.tells) {
      if ((t.t -= DT) > 0 || !t.dmg) continue;
      if (this.boss && t.from === this.boss.id) this.events.push({ t: 'blast', tell: t }); else this.events.push({ t: 'burst', tell: t });
      if (this.boss && t.from === this.boss.id) this.events.push({ t: 'shake', v: 0.3 });
      // 한 몬스터의 공격이 겹친 자리(광선이 엇갈린 발밑)에서도 한 번만 맞는다
      if (this.inTell(t, this.hero.x, this.hero.z, 0.35) && this.time - (this.bitAt.get(t.from) ?? -9) > 0.3) { this.bitAt.set(t.from, this.time); this.hurt(t.dmg); }
    }
    this.tells = this.tells.filter((t) => t.t > 0);
  }
  private stepShots(): void {
    for (const s of this.shots) {
      s.x += s.vx * DT; s.z += s.vz * DT; s.life -= DT;
      if (!this.air(s.x, s.z)) { s.life = 0; continue; }
      if (s.mine) {
        if (s.home) { // 가장 가까운 적 쪽으로 휜다
          const m = this.nearest(5, s.x, s.z); if (m) { const v = hyp(s.vx, s.vz), want = Math.atan2(m.x - s.x, m.z - s.z), now = Math.atan2(s.vx, s.vz), d = Math.atan2(Math.sin(want - now), Math.cos(want - now)), a = now + Math.max(-0.16, Math.min(0.16, d)); s.vx = Math.sin(a) * v; s.vz = Math.cos(a) * v; }
        }
        for (const m of this.mobs) {
          if (m.dead || s.life <= 0 || s.hit!.has(m.id) || hyp(m.x - s.x, m.z - s.z) >= s.r + m.r) continue;
          if (s.basic && !s.hit!.size) { const h = this.hero; h.mp = Math.min(K.maxMp, h.mp + ((K.manaPerHit + (this.stats.uniq.ring2 ? 3 : 0)) * (1 + this.stats.mana / 100)) / (this.arm.home ? 2.4 : this.arm.n3! > 1 ? 1.2 : 1)); }
          if (s.basic && !s.hit!.size && (this.arm.n === 1 || this.rnd() < 0.34)) this.touch(m);
          s.hit!.add(m.id);
          if (s.boom) { this.events.push({ t: 'boom', x: s.x, z: s.z, r: s.boom, elem: this.elem }); for (const o of this.mobs) if (!o.dead && hyp(o.x - s.x, o.z - s.z) < s.boom + o.r) this.strike(o, s.dmg, { basic: true, push: 2.5, fx: s.x, fz: s.z }); }
          else this.strike(m, s.dmg, { skill: !s.basic, basic: s.basic, push: s.wave ? 5 : 2, stun: s.stun || undefined });
          if (s.pierce && !--s.pierce) s.life = 0;
        }
      }
      else if (!this.hero.dead && hyp(this.hero.x - s.x, this.hero.z - s.z) < s.r + 0.35) { this.hurt(s.dmg); s.life = 0; this.events.push({ t: 'pop', x: s.x, z: s.z, elem: s.e ?? this.foe }); }
      else for (const p of this.foes) if (p.id && hyp(p.x - s.x, p.z - s.z) < s.r + 0.3) s.life = 0;
    }
    this.shots = this.shots.filter((s) => s.life > 0);
  }
  private stepZones(): void {
    for (const o of this.zones) {
      o.t -= DT;
      if (o.follow) { o.x = this.hero.x; o.z = this.hero.z; }
      if (o.vx || o.vz) { const x = o.x, z = o.z; this.slide(o, o.vx! * DT, o.vz! * DT, 0.5); if (o.x === x && Math.abs(o.vx!) > 0.1) o.vx = -o.vx!; if (o.z === z && Math.abs(o.vz!) > 0.1) o.vz = -o.vz!; }
      if (o.up !== undefined && o.next <= 0) o.up += DT;
      if (o.pull) for (const m of this.mobs) { const dx = o.x - m.x, dz = o.z - m.z, d = hyp(dx, dz); if (!m.dead && m.role !== 'boss' && d < o.r + 1 && d > (o.follow ? 1.3 : 0.5)) this.tug(m, (dx / d) * 3.2 * DT, (dz / d) * 3.2 * DT); }
      if ((o.next -= DT) <= 0 && o.kind === 'meteor') { o.next = 99; o.t = 0; this.burst(o.x, o.z, o.r, o.dmg, { push: 7 }); if (!o.small) this.freeze(0.06); /* 쏟아지는 별똥별(작은 것 여섯)은 멈추지 않는다: 0.12초마다 0.06초씩 서면 버벅여 보인다 */ this.events.push({ t: 'shake', v: o.small ? 0.2 : 0.45 }); }
      else if (o.kind === 'spike') { if (o.next <= 0 && !o.up) { o.up = DT; for (const m of this.mobs) if (!m.dead && hyp(m.x - o.x, m.z - o.z) < o.r + m.r) this.strike(m, o.dmg, { skill: true, push: 3, stun: o.stun, fx: o.x, fz: o.z }); } }
      else if (o.next <= 0) { o.next += o.every; for (const m of this.mobs) if (!m.dead && hyp(m.x - o.x, m.z - o.z) < o.r + m.r) this.strike(m, o.dmg, { skill: true }); }
    }
    this.zones = this.zones.filter((o) => o.t > 0);
  }
  private stepLoot(): void {
    const h = this.hero;
    for (const l of this.loot) {
      l.t += DT;
      const d = hyp(h.x - l.x, h.z - l.z);
      if (!l.want && l.kind === 'item' && d < 1.2 && l.t >= 0.35 && !h.dead) l.want = true; // 자동 줍기 등급 아래의 장비: 멀리서 끌려오지는 않지만 곁을 지나가면 줍는다
      if (l.t < 0.35 || h.dead || !l.want) continue;
      if (l.kind === 'orb' && h.hp >= this.stats.hp && !this.done) continue; // 다 찼으면 남겨 둔다
      // 다가가면 끌려온다. 층을 깨면 멀리 있는 것도 모두 온다
      const pull = l.kind === 'orb' ? 1.1 : l.tap ? 9 : 2.6;
      if (this.done === 'won' || d < pull) { const v = (this.done ? 22 : 9) * DT; if (d > v) { l.x += ((h.x - l.x) / d) * v; l.z += ((h.z - l.z) / d) * v; } }
      if (d < 0.6) {
        l.gone = true;
        if (l.kind === 'gold') { this.gold += l.v; if (this.stats.uniq.ring3) this.hero.greed = 5; } else if (l.kind === 'item') this.picks.push(l.mob); else if (l.kind === 'orb') this.heal(K.orbHeal * this.stats.hp);
        this.events.push({ t: 'pick', loot: l });
      }
    }
    this.loot = this.loot.filter((l) => !l.gone);
  }
  /** 서버에 보낼 결과 */
  result(): { won: boolean; ms: number; kills: number[]; picks: number[]; pots: number; open: number[] } {
    return { won: this.done === 'won', ms: Math.round(this.time * 1000), kills: this.kills, picks: this.picks, pots: this.drink, open: this.opened };
  }
}
