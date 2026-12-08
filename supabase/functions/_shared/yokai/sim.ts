/**
 * 시아요괴행 판 시뮬레이션 (1초 60틱 고정, 정수만). 화면과 서버(yokai-finish)가 같은 함수로 돌린다.
 *
 *   const run = createRun(mapId, charId, seed, { god?, lv?, cp? })
 *   const events = step(run, bits)          // bits = IN_* 묶음 (config.ts). 틱마다 한 번.
 *   run.s = 상태 (JSON 으로 저장 가능, 정수 · 정수 배열만), run.world = 맵 세계 (map.ts)
 *   run.s.result: null 진행 중 · 'clear' 깸 · 'fail' 게임 오버 (또는 quit)
 *
 * 규칙 요약 (PRD §3): 한 대 맞으면 그 자리에서 쓰러짐 (넉백 없음). 목숨 3 (복주머니로 최대 5). 쓰러지면 마지막 중간 지점에서
 * 다시 (제한 시간 다시 채움, 무기 1단계, 방울 없음). 시간이 다 되면 목숨 하나. 목숨이 0 이면 'fail'.
 * 방울(방어 구슬): 맞으면 방울만 터지고 1초 무적. 구덩이 · 가시 · 물 · 용암은 방울도 god 도 막지 못한다.
 * 보스를 쓰러뜨리면 열쇠 → 열쇠를 들고 문에 닿으면 'clear'.
 */
import {
  ATTACK_ANIM, BABY, BODY, BOSS, CHEST_RISE, CLOCK_TICKS, COYOTE_TICKS, CRUMBLE, DEAD_TICKS, DESPAWN_MARGIN, DIR_X, DIR_Y, DOOR, DROP_TICKS, FOE_GRAV,
  FOE_MAX_FALL, HAND_Y, HIDDEN_TRIGGER, IN_ATTACK, IN_DOWN, IN_JUMP, IN_LEFT, IN_RIGHT, IN_UP, ITEMS, ITEM_LIFE, JUMP_BUFFER, LADDER_GRAB, LIVES, PHYS,
  POP_INV, RESPAWN_INV, SCORE, SINK, SPAWN_MARGIN, SUB, TICKS_PER_SEC, TIME_WARN, TRANSFORM_TICKS, TS, VIEW_H, VIEW_W, dirTo, sinWave, type ItemCode,
} from './config.ts';
import { CHARS, type Box, type CharId, type MeleeSpec, type ShotSpec } from './chars.ts';
import { BOSSES, BOSS_IDS, FOES, FOE_BY_ID, HAZARDS, MAGE, RUSH_HP_PCT, type BossPattern, type FoeShot } from './enemies.ts';
import { T, buildWorld, platPos, tileAt, windAt, type MapDef, type World } from './map.ts';
import { MAPS } from './maps/index.ts';
import { cameraStart, followCamera } from './camera.ts';
import { rngStep } from './rng.ts';

/** 플레이어 상태 */
export const MODE = { ground: 0, air: 1, ladder: 2, dead: 3 } as const;
/** 공격 방향 */
export const ADIR = { fwd: 0, up: 1, down: 2 } as const;
/** 요괴 상태 (Foe.st) */
export const FST = { act: 0, warn: 1, hidden: 2, rising: 3, wait: 4, fall: 5, leave: 6 } as const;
/** 보스 상태 (BossState.st) */
export const BST = { intro: 0, rest: 1, warn: 2, act: 3, dying: 4 } as const;

export type EndWhy = '' | 'clear' | 'gameover' | 'quit';
export type DeathWhy = 'hit' | 'pit' | 'spike' | 'water' | 'lava' | 'time';

/** 살아 있는 요괴. i = 맵 요괴 번호 (음수 = 보스가 부른 것 · 함정 술사, -10 부터) */
export interface Foe {
  i: number;
  k: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  face: number;
  hp: number;
  st: number;
  tm: number;
  /** 날기 기준 높이 · 나이 (틱) */
  oy: number;
  age: number;
  /** 솟은 뒤 움직임 0 걷기 · 1 뛰기 (riser) */
  beh: number;
  gnd: number;
  stun: number;
  flash: number;
}

/** 플레이어 투사체. si = 그 단계 shots 번호 (-1 근접 충격파, -2 아래 찍기 충격파), tr = 1 자취(불꽃 · 독 웅덩이) */
export interface Shot {
  lv: number;
  si: number;
  tr: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  age: number;
  /** homing: 32방향 번호 · boomerang: 1 = 돌아오는 중 */
  dir: number;
  ret: number;
  bounces: number;
  /** 맞힌 대상 (요괴 i / 보스 -1) */
  hits: number[];
}

/** 요괴 · 보스 투사체 */
export interface Bullet {
  kind: FoeShot['kind'];
  x: number;
  y: number;
  vx: number;
  vy: number;
  hw: number;
  hh: number;
  grav: number;
  age: number;
}

/** 떨어진 아이템 (열쇠는 따로) */
export interface Item { c: ItemCode; x: number; y: number; vy: number; age: number }

/** 보스 예고 표시: kind 0 = 떨어질 자리 (at 틱에 떨어짐), 1 = 기둥 (at ~ at+dur 동안 켜짐), x px 가운데 */
export interface Mark { kind: 0 | 1; x: number; at: number; dur: number; w: number; r: number }

export interface BossState {
  /** 보스 목록 번호 · id */
  n: number;
  id: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  face: number;
  hp: number;
  max: number;
  st: number;
  tm: number;
  /** 다음 공격 번호 · 지금 공격 */
  pi: number;
  pat: number;
  flash: number;
  /** 땅 높이 (SUB, 발) */
  floor: number;
  /** leap: 내려앉을 x (SUB) — 화면이 착지 자리를 미리 그린다 */
  lx: number;
}

export interface MeleeState { t: number; dir: number; rep: number; gap: number; hits: number[] }

export interface YokaiState {
  t: number;
  map: number;
  char: CharId;
  god: number;
  rng: number;
  // ── 플레이어 (SUB)
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** 뛰어오른 순간의 가로 속도 (공중 방향 조절 기준) */
  jvx: number;
  mode: number;
  face: number;
  /** -2 공중 · -1 땅(칸) · 0 이상 발판 번호 */
  support: number;
  prevB: number;
  buf: number;
  coyote: number;
  /** 뛰고 나서 틱 (-1 = 점프 아님) · 일찍 뗐나 */
  jt: number;
  jlow: number;
  drop: number;
  /** 0 보통 · 1 아기 동물 */
  form: number;
  formT: number;
  shield: number;
  inv: number;
  /** 무기 단계 1~3 */
  lv: number;
  lives: number;
  deaths: number;
  cd: number;
  /** 공격 그림 남은 틱 · 방향 */
  atkT: number;
  atkDir: number;
  melee: MeleeState | null;
  /** 고양이 아래 찍기 중 */
  pounce: number;
  pounceHits: number[];
  deadT: number;
  dieWhy: DeathWhy | '';
  timer: number;
  /** 마지막 중간 지점 (-1 = 시작) */
  cpi: number;
  // ── 카메라 (px)
  cx: number;
  cy: number;
  lock: number;
  // ── 세계
  foes: Foe[];
  spawned: number[];
  killed: number[];
  shots: Shot[];
  bullets: Bullet[];
  items: Item[];
  /** 상자: 0 닫힘 · 1 열림 · 2 숨음 */
  box: number[];
  /** 숨은 궤짝이 솟은 틱 */
  rise: number[];
  /** 함정이 켜진 틱 (-1 꺼짐) */
  arm: number[];
  /** 무너지는 칸 (0 그대로, 1~ 밟은 뒤 틱) · 가라앉은 깊이 (SUB) */
  crum: number[];
  sink: number[];
  marks: Mark[];
  boss: BossState | null;
  /** 다음에 나올 보스 번호 (보스 목록) */
  bossIdx: number;
  /** 0 없음 · 1 떨어져 있음 · 2 가짐 */
  key: number;
  keyX: number;
  keyY: number;
  keyVy: number;
  // ── 점수 · 결과
  score: number;
  kills: number;
  treasure: number;
  result: null | 'clear' | 'fail';
  why: EndWhy;
  timeBonus: number;
  noDeathBonus: number;
  warned: number;
  /** 보스가 부른 요괴 · 술사 번호 (음수 i 를 겹치지 않게) */
  uid: number;
  /** 도감: 만난 요괴 (FOES 번호 비트) · 쓰러뜨린 보스 (BOSS_IDS 번호 비트) */
  met: number;
  beat: number;
}

export interface Run {
  world: World;
  s: YokaiState;
}

export type YokaiEvent =
  | { type: 'jump'; low: boolean }
  | { type: 'land' }
  | { type: 'drop' }
  | { type: 'ladder' }
  | { type: 'attack'; dir: number; lv: number }
  | { type: 'hit'; x: number; y: number; foe: string }
  | { type: 'kill'; x: number; y: number; foe: string; score: number }
  | { type: 'block'; x: number; y: number }
  | { type: 'boom'; x: number; y: number; r: number }
  | { type: 'open'; index: number; kind: number; item: ItemCode }
  | { type: 'rise'; index: number }
  | { type: 'trap'; x: number; y: number }
  | { type: 'item'; item: string; x: number; y: number; score: number }
  | { type: 'bubble' }
  | { type: 'bubblePop' }
  | { type: 'lvUp'; lv: number }
  | { type: 'transform' }
  | { type: 'untransform' }
  | { type: 'die'; why: DeathWhy; lives: number; x: number; y: number }
  | { type: 'respawn'; cp: number }
  | { type: 'checkpoint'; index: number }
  | { type: 'crumble'; x: number; y: number }
  | { type: 'foeWarn'; foe: string; x: number; y: number }
  | { type: 'foeShot'; foe: string; x: number; y: number }
  | { type: 'hazard'; id: string; x: number; y: number }
  | { type: 'bossIntro'; id: string; name: string; n: number }
  | { type: 'bossWarn'; kind: BossPattern['kind'] }
  | { type: 'bossHit'; hp: number; max: number }
  | { type: 'bossDie'; id: string; score: number }
  | { type: 'key'; x: number; y: number }
  | { type: 'keyGet' }
  | { type: 'timeWarn' }
  | { type: 'clear'; score: number; timeBonus: number; noDeathBonus: number }
  | { type: 'gameover' };

export interface RunOptions {
  /** 요괴 · 투사체 · 보스에 맞지 않음 (구덩이 · 가시 · 물 · 용암은 그대로 죽음) — 개발용 · 봇 */
  god?: boolean;
  /** 처음 무기 단계 (개발용) */
  lv?: number;
  /** 이 중간 지점(1~)에서 시작 (개발용) */
  cp?: number;
}

const has = (m: number[], i: number) => ((m[(i / 31) | 0] ?? 0) & (1 << i % 31)) !== 0;
const mark = (m: number[], i: number) => { const k = (i / 31) | 0; while (m.length <= k) m.push(0); m[k] |= 1 << i % 31; };
const unmark = (m: number[], i: number) => { const k = (i / 31) | 0; if (k < m.length) m[k] &= ~(1 << i % 31); };
const sign = (v: number) => (v > 0 ? 1 : v < 0 ? -1 : 0);
const overlap = (a0: number, a1: number, b0: number, b1: number) => a0 < b1 && b0 < a1;

export function mapDef(mapId: number) {
  const def = MAPS[mapId - 1];
  if (!def || def.id !== mapId) throw new Error(`no map ${mapId}`);
  return def;
}

/** map = 맵 번호 1~12 (또는 시험용 MapDef) */
export function createRun(map: number | MapDef, charId: CharId, seed: number, opts: RunOptions = {}): Run {
  const world = buildWorld(typeof map === 'number' ? mapDef(map) : map);
  const mapId = world.def.id;
  if (!CHARS[charId]) throw new Error(`no char ${charId}`);
  const cpi = opts.cp ? Math.min(world.cps.length, Math.max(1, opts.cp | 0)) - 1 : -1;
  const at = cpi >= 0 ? world.cps[cpi] : world.start;
  const cam = cameraStart(world, at.x, at.y);
  const s: YokaiState = {
    t: 0, map: mapId, char: charId, god: opts.god ? 1 : 0, rng: (seed >>> 0) ^ 0x5eed,
    x: at.x * SUB, y: at.y * SUB, vx: 0, vy: 0, jvx: 0, mode: MODE.ground, face: 1, support: -1, prevB: 0, buf: 0, coyote: 0, jt: -1, jlow: 0, drop: 0,
    form: 0, formT: 0, shield: 0, inv: 0, lv: Math.min(3, Math.max(1, opts.lv ?? 1)), lives: LIVES.start, deaths: 0, cd: 0, atkT: 0, atkDir: 0,
    melee: null, pounce: 0, pounceHits: [], deadT: 0, dieWhy: '', timer: world.limitTicks, cpi, cx: cam.x, cy: cam.y, lock: 0,
    foes: [], spawned: [], killed: [], shots: [], bullets: [], items: [], box: world.boxes.map(b => (b.kind === 2 ? 2 : 0)), rise: world.boxes.map(() => 0),
    arm: world.hazards.map(() => -1), crum: world.crumbles.map(() => 0), sink: world.plats.map(() => 0), marks: [], boss: null, bossIdx: 0,
    key: 0, keyX: 0, keyY: 0, keyVy: 0, score: 0, kills: 0, treasure: 0, result: null, why: '', timeBonus: 0, noDeathBonus: 0, warned: 0, uid: 0, met: 0, beat: 0,
  };
  return { world, s };
}

/** 상태 깊은 복사 (봇 · 되감기용) */
export function cloneState(s: YokaiState): YokaiState {
  return {
    ...s,
    melee: s.melee ? { ...s.melee, hits: s.melee.hits.slice() } : null,
    pounceHits: s.pounceHits.slice(),
    foes: s.foes.map(f => ({ ...f })),
    spawned: s.spawned.slice(), killed: s.killed.slice(),
    shots: s.shots.map(o => ({ ...o, hits: o.hits.slice() })),
    bullets: s.bullets.map(b => ({ ...b })),
    items: s.items.map(i => ({ ...i })),
    box: s.box.slice(), rise: s.rise.slice(), arm: s.arm.slice(), crum: s.crum.slice(), sink: s.sink.slice(),
    marks: s.marks.map(m => ({ ...m })),
    boss: s.boss ? { ...s.boss } : null,
  };
}

/** 그 캐릭터 · 단계의 투사체 수치 */
export function shotSpec(char: CharId, sh: Shot): ShotSpec {
  const L = CHARS[char].lv[sh.lv - 1];
  const base = sh.si === -1 ? L.melee!.wave! : sh.si === -2 ? L.pounce!.wave! : L.shots![sh.si];
  return sh.tr ? { ...base, ...base.trail!, kind: 'fire', vx: 0, vy: 0, pierce: true, boom: 0, trail: undefined } : base;
}

/** 지금 몸 판정 상자 (px) */
export function bodyBox(s: YokaiState): Box {
  const b = s.form ? BABY : BODY;
  const x = Math.floor(s.x / SUB);
  const y = Math.floor(s.y / SUB);
  return [x - b.hw, y - b.h, x + b.hw, y];
}

/** 근접 공격 상자 (px, 세계 좌표) */
export function meleeBox(s: YokaiState, m: MeleeSpec, dir: number): Box {
  const b = dir === ADIR.up ? m.up : dir === ADIR.down ? m.down : m.box;
  const x = Math.floor(s.x / SUB);
  const y = Math.floor(s.y / SUB);
  return s.face > 0 ? [x + b[0], y + b[1], x + b[2], y + b[3]] : [x - b[2], y + b[1], x - b[0], y + b[3]];
}

/** 요괴 상자 (px) */
export function foeBox(f: Foe): Box {
  const d = FOES[f.k];
  const x = Math.floor(f.x / SUB);
  const y = Math.floor(f.y / SUB);
  if (f.st === FST.hidden || (f.st === FST.warn && d.kind === 'riser')) return [x - d.hw, y - 8, x + d.hw, y];
  return [x - d.hw, y - d.h, x + d.hw, y];
}

export function bossBox(b: BossState): Box {
  const d = BOSSES[b.id];
  const x = Math.floor(b.x / SUB);
  const y = Math.floor(b.y / SUB);
  return [x - d.hw, y - d.h, x + d.hw, y];
}

/** 함정 i 의 지금 주기 자리: c = 켜진 뒤 주기 안의 틱 (-1 꺼짐), warn = 예고 중, on = pulse 가 켜짐 */
export function hazardPhase(run: Run, i: number): { c: number; warn: boolean; on: boolean } {
  const a = run.s.arm[i];
  if (a < 0) return { c: -1, warn: false, on: false };
  const d = HAZARDS[run.world.hazards[i].k];
  const c = (run.s.t - a + (d.phase ?? 0)) % d.period;
  return { c, warn: c < d.warn, on: d.kind === 'pulse' && c >= d.warn && c < d.warn + (d.on ?? 0) };
}

/** 무너지는 칸이 지금 있나 */
function crumblePresent(w: World, s: YokaiState, c: number, r: number): boolean {
  const k = w.crumbleOf[r * w.W + c];
  return k < 0 || s.crum[k] <= CRUMBLE.shake;
}

/** 밟히는 칸 (위에서만 포함) */
function solidAt(w: World, s: YokaiState, c: number, r: number): boolean {
  const t = tileAt(w, c, r);
  if (t === T.solid || t === T.ice || t === T.convL || t === T.convR) return true;
  if (t === T.crumble) return crumblePresent(w, s, c, r);
  return false;
}
function onewayAt(w: World, c: number, r: number): boolean {
  const t = tileAt(w, c, r);
  return t === T.oneway || (t === T.ladder && tileAt(w, c, r - 1) !== T.ladder);
}

/** 보스 방 잠금이면 플레이어가 나갈 수 없는 범위 (SUB) */
function roomClamp(w: World, s: YokaiState, x: number, hw: number): number {
  if (!s.lock || !w.room) return x;
  return Math.max(w.room.x0 * SUB + hw * SUB, Math.min(w.room.x1 * SUB - hw * SUB, x));
}

const NOEV: YokaiEvent[] = [];

/** 한 틱. 끝난 판이면 아무것도 안 한다. out = null 이면 사건을 모으지 않는다 (봇 · 서버) */
export function step(run: Run, bits: number, out: YokaiEvent[] | null = []): YokaiEvent[] {
  const ev = out ?? NOEV;
  const s = run.s;
  const w = run.world;
  if (s.result) return ev;
  const emit = (e: YokaiEvent) => { if (out) out.push(e); };
  s.t++;
  const t = s.t;
  const edge = bits & ~s.prevB;
  s.prevB = bits;
  if (edge & IN_JUMP) s.buf = JUMP_BUFFER;
  else if (s.buf > 0) s.buf--;
  if (s.inv > 0) s.inv--;
  if (s.cd > 0) s.cd--;
  if (s.atkT > 0) s.atkT--;
  if (s.drop > 0) s.drop--;
  const px = () => Math.floor(s.x / SUB);
  const py = () => Math.floor(s.y / SUB);
  const rand = (n: number) => { const [ns, v] = rngStep(s.rng); s.rng = ns; return v % n; };

  // ── 죽음 · 다시 시작
  const die = (why: DeathWhy) => {
    if (s.mode === MODE.dead || s.result) return;
    s.mode = MODE.dead;
    s.deadT = DEAD_TICKS;
    s.dieWhy = why;
    s.deaths++;
    s.lives--;
    s.shield = 0;
    s.melee = null;
    s.pounce = 0;
    s.vx = 0;
    s.vy = 0;
    emit({ type: 'die', why, lives: s.lives, x: px(), y: py() });
  };
  const hurt = (spell = false) => {
    if (s.mode === MODE.dead || s.inv > 0 || s.god) return;
    if (s.shield) {
      s.shield = 0;
      s.inv = POP_INV;
      emit({ type: 'bubblePop' });
      return;
    }
    if (spell) {
      if (!s.form) emit({ type: 'transform' });
      s.form = 1;
      s.formT = TRANSFORM_TICKS;
      s.melee = null;
      s.pounce = 0;
      return;
    }
    die('hit');
  };
  const respawn = () => {
    const at = s.cpi >= 0 ? w.cps[s.cpi] : w.start;
    s.x = at.x * SUB; s.y = at.y * SUB; s.vx = 0; s.vy = 0; s.jvx = 0; s.mode = MODE.ground; s.support = -1; s.face = 1; s.jt = -1; s.jlow = 0;
    s.coyote = 0; s.buf = 0; s.drop = 0; s.form = 0; s.formT = 0; s.shield = 0; s.inv = RESPAWN_INV; s.lv = 1; s.cd = 0; s.atkT = 0; s.melee = null; s.pounce = 0;
    s.timer = w.limitTicks; s.warned = 0; s.lock = 0; s.boss = null; s.shots = []; s.bullets = []; s.items = []; s.marks = [];
    s.foes = [];
    for (let i = 0; i < w.foes.length; i++) if (!has(s.killed, i) && w.foes[i].x >= at.x) unmark(s.spawned, i);
    s.arm = s.arm.map(() => -1);
    s.crum = s.crum.map(() => 0);
    s.sink = s.sink.map(() => 0);
    const cam = cameraStart(w, at.x, at.y);
    s.cx = cam.x; s.cy = cam.y;
    emit({ type: 'respawn', cp: s.cpi + 1 });
  };

  // ── 가라앉는 발판 · 무너지는 칸
  for (let k = 0; k < w.plats.length; k++) {
    const p = w.plats[k];
    if (p.plat !== 'sink') continue;
    if (s.support === k && s.mode === MODE.ground) s.sink[k] = Math.min(p.range * SUB, s.sink[k] + SINK.down);
    else s.sink[k] = Math.max(0, s.sink[k] - SINK.up);
  }
  for (let k = 0; k < s.crum.length; k++) {
    if (!s.crum[k]) continue;
    s.crum[k]++;
    if (s.crum[k] > CRUMBLE.shake + CRUMBLE.gone) {
      const ti = w.crumbles[k];
      const c = ti % w.W;
      const r = (ti / w.W) | 0;
      const bb = bodyBox(s);
      if (!(overlap(bb[0], bb[2], c * 32, c * 32 + 32) && overlap(bb[1], bb[3], r * 32, r * 32 + 32))) s.crum[k] = 0;
    }
  }

  if (s.mode === MODE.dead) {
    if (--s.deadT <= 0) {
      if (s.lives <= 0) {
        s.result = 'fail';
        s.why = 'gameover';
        emit({ type: 'gameover' });
        return ev;
      }
      respawn();
    }
  } else {
    if (s.timer > 0) s.timer--;
    if (s.timer === TIME_WARN && !s.warned) { s.warned = 1; emit({ type: 'timeWarn' }); }
    if (s.timer <= 0) die('time');
    if (s.form && --s.formT <= 0) { s.form = 0; emit({ type: 'untransform' }); }
    if (s.mode !== MODE.dead) movePlayer(run, bits, edge, emit);
    if (s.mode !== MODE.dead) {
      const why = terrainKill(w, s);
      if (why) die(why);
    }
    if (s.mode !== MODE.dead) attack(run, bits, emit);
    if (s.mode !== MODE.dead) {
      // 중간 지점
      for (let i = s.cpi + 1; i < w.cps.length; i++) {
        const cp = w.cps[i];
        if (px() >= cp.x - 16 && Math.abs(py() - cp.y) <= 96) { s.cpi = i; emit({ type: 'checkpoint', index: i + 1 }); }
      }
      // 숨은 궤짝
      for (let i = 0; i < w.boxes.length; i++) {
        if (s.box[i] !== 2) continue;
        const b = w.boxes[i];
        if (Math.abs(px() - b.x) <= HIDDEN_TRIGGER && Math.abs(py() - b.y) <= 96) { s.box[i] = 0; s.rise[i] = t; emit({ type: 'rise', index: i }); }
      }
    }
  }

  // ── 카메라 · 보스 방
  if (!s.lock && w.room && s.mode !== MODE.dead && s.bossIdx < w.def.bosses.length && px() >= w.room.x0 + 96 && px() < w.room.x1) {
    s.lock = 1;
    spawnBoss(run, emit);
  }
  {
    const cam = { x: s.cx, y: s.cy };
    followCamera(w, cam, px(), py(), !!s.lock, s.boss ? Math.floor(s.boss.x / SUB) : -1, s.mode === MODE.ground || s.mode === MODE.ladder);
    s.cx = cam.x; s.cy = cam.y;
  }

  // ── 요괴 깨우기 · 함정 켜기
  const vx0 = s.cx - SPAWN_MARGIN, vx1 = s.cx + VIEW_W + SPAWN_MARGIN, vy0 = s.cy - SPAWN_MARGIN, vy1 = s.cy + VIEW_H + SPAWN_MARGIN;
  for (let i = 0; i < w.foes.length; i++) {
    const sp = w.foes[i];
    if (sp.x < vx0 || sp.x > vx1 || sp.y < vy0 || sp.y > vy1 || has(s.spawned, i)) continue;
    mark(s.spawned, i);
    s.foes.push(newFoe(i, sp.k, sp.x, sp.y, px()));
    s.met |= 1 << sp.k;
  }
  for (let i = 0; i < w.hazards.length; i++) {
    if (s.arm[i] >= 0) continue;
    const h = w.hazards[i];
    if (h.x >= s.cx && h.x <= s.cx + VIEW_W && h.y >= s.cy && h.y <= s.cy + VIEW_H + 32) s.arm[i] = t;
  }
  // 함정 발사
  for (let i = 0; i < w.hazards.length; i++) {
    if (s.arm[i] < 0) continue;
    const h = w.hazards[i];
    const d = HAZARDS[h.k];
    const c = (t - s.arm[i] + (d.phase ?? 0)) % d.period;
    if (c !== d.warn || d.kind === 'pulse') continue;
    const r = d.r ?? 10;
    if (d.kind === 'roller') s.bullets.push(bullet('roll', h.x, h.y - r, (d.dir ?? -1) * (d.speed ?? 768), 0, r, r, FOE_GRAV));
    else if (d.kind === 'arrow') s.bullets.push(bullet('bolt', h.x, h.y - 16, (d.dir ?? -1) * (d.speed ?? 1024), 0, 12, 4, 0));
    else s.bullets.push(bullet('drop', h.x, h.y - 32 + r, 0, 256, r, r, FOE_GRAV));
    emit({ type: 'hazard', id: d.id, x: h.x, y: h.y });
  }

  updateFoes(run, emit);
  updateBoss(run, emit, rand);
  updateBullets(run);
  updateShots(run, emit);
  if (s.melee) meleeTick(run, emit);
  updateItems(run, emit);

  // ── 플레이어가 맞음
  if (s.mode !== MODE.dead) {
    const bb = bodyBox(s);
    for (const f of s.foes) {
      const d = FOES[f.k];
      if (d.harmless || f.st === FST.hidden || (f.st === FST.warn && d.kind === 'riser')) continue;
      if (f.st === FST.rising && f.tm > (d.rise ?? 0) / 2) continue;
      const fb = foeBox(f);
      if (overlap(bb[0], bb[2], fb[0] + 2, fb[2] - 2) && overlap(bb[1], bb[3], fb[1] + 2, fb[3])) { hurt(); break; }
    }
    for (let i = s.bullets.length - 1; i >= 0 && s.mode !== MODE.dead; i--) {
      const b = s.bullets[i];
      const x = Math.floor(b.x / SUB), y = Math.floor(b.y / SUB);
      if (overlap(bb[0], bb[2], x - b.hw, x + b.hw) && overlap(bb[1], bb[3], y - b.hh, y + b.hh)) {
        if (s.god || s.inv > 0) continue;
        s.bullets.splice(i, 1);
        hurt(b.kind === 'spell');
      }
    }
    for (let i = 0; i < w.hazards.length && s.mode !== MODE.dead; i++) {
      const d = HAZARDS[w.hazards[i].k];
      if (d.kind !== 'pulse' || !hazardPhase(run, i).on) continue;
      const h = w.hazards[i];
      const hw = (d.w ?? 32) / 2;
      if (overlap(bb[0], bb[2], h.x - hw + 4, h.x + hw - 4) && overlap(bb[1], bb[3], h.y - (d.h ?? 64) + 6, h.y)) hurt();
    }
    for (const m of s.marks) {
      if (m.kind !== 1 || t < m.at || t >= m.at + m.dur || !w.room) continue;
      if (overlap(bb[0], bb[2], m.x - m.w / 2 + 4, m.x + m.w / 2 - 4)) hurt();
    }
    const b = s.boss;
    if (b && b.st !== BST.intro && b.st !== BST.dying) {
      const k = bossBox(b);
      if (overlap(bb[0], bb[2], k[0] + 4, k[2] - 4) && overlap(bb[1], bb[3], k[1] + 6, k[3])) hurt();
    }
  }

  // ── 열쇠 · 문
  if (s.key === 2 && w.door && s.mode !== MODE.dead) {
    const bb = bodyBox(s);
    if (overlap(bb[0], bb[2], w.door.x - DOOR.hw, w.door.x + DOOR.hw) && overlap(bb[1], bb[3], w.door.y - DOOR.h, w.door.y)) {
      s.result = 'clear';
      s.why = 'clear';
      s.timeBonus = Math.floor(s.timer / TICKS_PER_SEC) * SCORE.perSec;
      s.noDeathBonus = s.deaths === 0 ? SCORE.noDeath : 0;
      s.score += s.timeBonus + s.noDeathBonus;
      emit({ type: 'clear', score: s.score, timeBonus: s.timeBonus, noDeathBonus: s.noDeathBonus });
    }
  }
  return ev;
}

/** 도감 (서버에 보내는 모양): 만난 요괴 id · 쓰러뜨린 보스 id */
export function codexOf(s: YokaiState): { foe: string[]; boss: string[] } {
  return {
    foe: FOES.filter((_, i) => s.met & (1 << i)).map(f => f.id),
    boss: BOSS_IDS.filter((_, i) => s.beat & (1 << i)),
  };
}

/** 판이 끝나기 전에 그만둠 (게임 오버로 친다) */
export function quit(run: Run): void {
  if (run.s.result) return;
  run.s.result = 'fail';
  run.s.why = 'quit';
}

function bullet(kind: Bullet['kind'], xpx: number, ypx: number, vx: number, vy: number, hw: number, hh: number, grav: number): Bullet {
  return { kind, x: xpx * SUB, y: ypx * SUB, vx, vy, hw, hh, grav, age: 0 };
}

function newFoe(i: number, k: number, xpx: number, ypx: number, playerX: number): Foe {
  const d = FOES[k];
  const face = playerX < xpx ? -1 : 1;
  const f: Foe = { i, k, x: xpx * SUB, y: ypx * SUB, vx: 0, vy: 0, face, hp: d.hp, st: FST.act, tm: 0, oy: ypx * SUB, age: 0, beh: 0, gnd: 1, stun: 0, flash: 0 };
  if (d.kind === 'riser') f.st = FST.hidden;
  else if (d.kind === 'dropper') f.st = FST.wait;
  else if (d.kind === 'flyer' && d.wake) f.st = FST.wait;
  else if (d.kind === 'mage') { f.st = FST.rising; f.tm = d.rise ?? 30; }
  if (d.kind === 'flyer' || d.air || d.kind === 'dropper') f.gnd = 0;
  return f;
}

// ───────────────────────── 플레이어 움직임

function movePlayer(run: Run, bits: number, edge: number, emit: (e: YokaiEvent) => void): void {
  const s = run.s;
  const w = run.world;
  const body = s.form ? BABY : BODY;
  const hw = body.hw * SUB;
  const L = bits & IN_LEFT, R = bits & IN_RIGHT, U = bits & IN_UP, D = bits & IN_DOWN, J = bits & IN_JUMP;
  const dir = (R ? 1 : 0) - (L ? 1 : 0);
  const col = Math.floor(s.x / TS);
  const ladderCenter = col * TS + TS / 2;
  const nearLadder = Math.abs(s.x - ladderCenter) <= LADDER_GRAB * SUB;

  // 사다리
  if (s.mode === MODE.ladder) {
    if (edge & IN_JUMP) {
      s.mode = MODE.air; s.vy = 0; s.jt = -1; s.jvx = 0; s.vx = 0; s.support = -2;
      return;
    }
    const vy = U && !D ? -PHYS.climb : D && !U ? PHYS.climb : 0;
    if (dir) s.face = dir;
    if (!vy) return;
    let ny = s.y + vy;
    if (vy > 0) {
      const below = Math.floor(ny / TS);
      if (below * TS > s.y - 1 && solidAt(w, s, col, below)) {
        s.y = below * TS; s.mode = MODE.ground; s.support = -1; emit({ type: 'land' });
        return;
      }
      s.y = ny;
      const onL = tileAt(w, col, Math.floor((s.y - 1) / TS)) === T.ladder || tileAt(w, col, Math.floor((s.y - (body.h * SUB) / 2) / TS)) === T.ladder;
      if (!onL) { s.mode = MODE.air; s.vy = 0; s.jt = -1; s.jvx = 0; s.support = -2; }
      return;
    }
    // 위로: 머리 위 땅
    const headR = Math.floor((ny - body.h * SUB) / TS);
    if (solidAt(w, s, col, headR) && headR < Math.floor((s.y - body.h * SUB) / TS)) return;
    const rAbove = Math.floor((ny - 1) / TS);
    if (tileAt(w, col, rAbove) !== T.ladder) {
      // 사다리 꼭대기를 지남 → 위에 선다
      ny = (rAbove + 1) * TS;
      s.y = ny; s.mode = MODE.ground; s.support = -1; s.vy = 0;
      return;
    }
    s.y = ny;
    return;
  }

  // 사다리 잡기: ↑ (몸이 사다리에 걸침) · 사다리 꼭대기에서 ↓
  if (U && !D && nearLadder) {
    const onL = tileAt(w, col, Math.floor((s.y - 1) / TS)) === T.ladder || tileAt(w, col, Math.floor((s.y - (body.h * SUB) / 2) / TS)) === T.ladder;
    if (onL && !(s.mode === MODE.air && s.vy < 0 && s.jt >= 0 && s.jt < 6)) {
      s.mode = MODE.ladder; s.x = ladderCenter; s.vx = 0; s.vy = 0; s.jt = -1; s.support = -2; s.melee = null; s.pounce = 0;
      emit({ type: 'ladder' });
      return;
    }
  }
  if (D && !U && s.mode === MODE.ground && nearLadder && s.y % TS === 0 && tileAt(w, col, s.y / TS) === T.ladder && !(edge & IN_JUMP)) {
    s.mode = MODE.ladder; s.x = ladderCenter; s.vx = 0; s.vy = 0; s.jt = -1; s.support = -2; s.melee = null;
    s.y += PHYS.climb;
    emit({ type: 'ladder' });
    return;
  }

  // 타는 발판과 같이 움직임
  if (s.mode === MODE.ground && s.support >= 0) {
    const p = w.plats[s.support];
    const a = platPos(p, s.t - 1, s.sink[s.support]);
    const b = platPos(p, s.t, s.sink[s.support]);
    s.x = roomClamp(w, s, moveX(w, s, s.x, b.x - a.x, hw, body.h), body.hw);
    s.y = b.y;
  }

  // 가로
  const groundTile = s.mode === MODE.ground && s.support === -1 ? underFoot(w, s, hw) : T.empty;
  if (s.mode === MODE.ground) {
    if (groundTile === T.ice) {
      const target = dir * PHYS.run;
      if (s.vx < target) s.vx = Math.min(target, s.vx + (dir ? PHYS.iceAccel : PHYS.iceFric));
      else if (s.vx > target) s.vx = Math.max(target, s.vx - (dir ? PHYS.iceAccel : PHYS.iceFric));
    } else s.vx = dir * PHYS.run;
  } else {
    const air = Math.floor((PHYS.run * PHYS.airPct) / 100);
    s.vx = Math.max(-PHYS.run, Math.min(PHYS.run, s.jvx + dir * air));
  }
  if (dir) s.face = dir;
  let push = windAt(w, Math.floor(s.x / SUB), s.t);
  if (groundTile === T.convL) push -= PHYS.conveyor;
  else if (groundTile === T.convR) push += PHYS.conveyor;
  const nx = moveX(w, s, s.x, s.vx + push, hw, body.h);
  if (nx === s.x && s.vx) { if (s.mode !== MODE.air) s.vx = 0; }
  s.x = roomClamp(w, s, nx, body.hw);

  // 점프 · 내려가기
  if ((s.mode === MODE.ground || s.coyote > 0) && s.buf > 0) {
    s.buf = 0;
    if (D && s.mode === MODE.ground && onOneway(w, s, hw)) {
      s.drop = DROP_TICKS; s.mode = MODE.air; s.vy = 0; s.jt = -1; s.jvx = s.vx; s.support = -2; s.coyote = 0;
      emit({ type: 'drop' });
    } else {
      s.mode = MODE.air; s.vy = -PHYS.jumpVy; s.jt = 0; s.jlow = 0; s.jvx = groundTile === T.ice ? s.vx : dir * PHYS.run; s.support = -2; s.coyote = 0;
      emit({ type: 'jump', low: !!s.form });
    }
  }

  if (s.mode === MODE.ground) {
    if (!supported(w, s, hw)) {
      s.mode = MODE.air; s.coyote = COYOTE_TICKS; s.jt = -1; s.jvx = s.vx; s.vy = 0; s.support = -2;
    } else {
      // 무너지는 칸 밟음
      const r = s.y / TS;
      for (let c = Math.floor((s.x - hw) / TS); c <= Math.floor((s.x + hw - 1) / TS); c++) {
        const k = r >= 0 && r < w.H && c >= 0 && c < w.W ? w.crumbleOf[r * w.W + c] : -1;
        if (k >= 0 && s.crum[k] === 0) { s.crum[k] = 1; emit({ type: 'crumble', x: c * 32 + 16, y: r * 32 }); }
      }
      return;
    }
  }
  if (s.coyote > 0) s.coyote--;
  // 세로 (공중)
  if (s.jt >= 0) {
    s.jt++;
    if (s.jt <= PHYS.jumpDecide && !J) s.jlow = 1;
  }
  s.vy = Math.min(PHYS.maxFall, s.vy + PHYS.gravity);
  if (s.jt === PHYS.jumpDecide && (s.jlow || s.form) && s.vy < -PHYS.lowVy) s.vy = -PHYS.lowVy;
  if (s.pounce && s.vy < 512) s.vy = Math.max(s.vy, 512);
  moveY(w, s, hw, body.h, emit);
}

/** 가로 이동 (벽에서 멈춤), 새 x (SUB) */
function moveX(w: World, s: YokaiState, x: number, dx: number, hw: number, h: number): number {
  if (!dx) return x;
  const nx = x + dx;
  const r0 = Math.floor((s.y - h * SUB) / TS);
  const r1 = Math.floor((s.y - 1) / TS);
  if (dx > 0) {
    const c = Math.floor((nx + hw - 1) / TS);
    for (let r = r0; r <= r1; r++) if (solidAt(w, s, c, r)) return Math.max(x, c * TS - hw);
  } else {
    const c = Math.floor((nx - hw) / TS);
    for (let r = r0; r <= r1; r++) if (solidAt(w, s, c, r)) return Math.min(x, (c + 1) * TS + hw);
  }
  return nx;
}

function underFoot(w: World, s: YokaiState, hw: number): number {
  if (s.y % TS !== 0) return T.empty;
  const r = s.y / TS;
  const mid = tileAt(w, Math.floor(s.x / TS), r);
  if (mid !== T.empty) return mid;
  return Math.max(tileAt(w, Math.floor((s.x - hw) / TS), r), tileAt(w, Math.floor((s.x + hw - 1) / TS), r));
}

function onOneway(w: World, s: YokaiState, hw: number): boolean {
  if (s.support >= 0) return true;
  if (s.y % TS !== 0) return false;
  const r = s.y / TS;
  let one = false;
  for (let c = Math.floor((s.x - hw) / TS); c <= Math.floor((s.x + hw - 1) / TS); c++) {
    if (solidAt(w, s, c, r)) return false;
    if (onewayAt(w, c, r)) one = true;
  }
  return one;
}

function supported(w: World, s: YokaiState, hw: number): boolean {
  if (s.support >= 0) {
    const p = w.plats[s.support];
    const at = platPos(p, s.t, s.sink[s.support]);
    if (s.drop === 0 && at.y === s.y && s.x + hw > at.x && s.x - hw < at.x + p.w * TS) return true;
    s.support = -1;
  }
  if (s.y % TS === 0) {
    const r = s.y / TS;
    for (let c = Math.floor((s.x - hw) / TS); c <= Math.floor((s.x + hw - 1) / TS); c++) {
      if (solidAt(w, s, c, r) || (s.drop === 0 && onewayAt(w, c, r))) { s.support = -1; return true; }
    }
  }
  // 다른 발판 위에 내려앉아 있을 수도
  for (let k = 0; k < w.plats.length; k++) {
    const p = w.plats[k];
    const at = platPos(p, s.t, s.sink[k]);
    if (s.drop === 0 && at.y === s.y && s.x + hw > at.x && s.x - hw < at.x + p.w * TS) { s.support = k; return true; }
  }
  return false;
}

/** 세로 이동 · 착지 · 머리 부딪힘 */
function moveY(w: World, s: YokaiState, hw: number, h: number, emit: (e: YokaiEvent) => void): void {
  const ny = s.y + s.vy;
  const c0 = Math.floor((s.x - hw) / TS);
  const c1 = Math.floor((s.x + hw - 1) / TS);
  if (s.vy > 0) {
    let land = Infinity;
    let sup = -1;
    for (let r = Math.ceil(s.y / TS); r * TS <= ny; r++) {
      for (let c = c0; c <= c1; c++) {
        if (solidAt(w, s, c, r) || (s.drop === 0 && onewayAt(w, c, r))) { land = r * TS; break; }
      }
      if (land < Infinity) break;
    }
    if (s.drop === 0) {
      for (let k = 0; k < w.plats.length; k++) {
        const p = w.plats[k];
        const a = platPos(p, s.t - 1, s.sink[k]);
        const b = platPos(p, s.t, s.sink[k]);
        if (!(s.x + hw > b.x && s.x - hw < b.x + p.w * TS)) continue;
        if (s.y <= Math.max(a.y, b.y) && ny >= b.y && b.y < land) { land = b.y; sup = k; }
      }
    }
    if (land < Infinity) {
      s.y = land; s.vy = 0; s.mode = MODE.ground; s.support = sup; s.jt = -1; s.pounce = 0; s.coyote = 0;
      emit({ type: 'land' });
      return;
    }
    s.y = ny;
    return;
  }
  if (s.vy < 0) {
    const head = s.y - h * SUB;
    const nh = head + s.vy;
    for (let r = Math.floor((head - 1) / TS); r >= Math.floor(nh / TS); r--) {
      for (let c = c0; c <= c1; c++) {
        if (solidAt(w, s, c, r)) { s.y = (r + 1) * TS + h * SUB; s.vy = 0; return; }
      }
    }
  }
  s.y = ny;
}

/** 지형에 죽음: 구덩이 · 가시 · 물 · 용암 */
function terrainKill(w: World, s: YokaiState): DeathWhy | '' {
  const bb = bodyBox(s);
  if (bb[1] > w.hpx + 16) return 'pit';
  const c0 = Math.floor(bb[0] / 32), c1 = Math.floor((bb[2] - 1) / 32);
  const r0 = Math.floor(bb[1] / 32), r1 = Math.floor((bb[3] - 1) / 32);
  for (let r = r0; r <= r1; r++) {
    for (let c = c0; c <= c1; c++) {
      const t = tileAt(w, c, r);
      if (t === T.spike && bb[3] > r * 32 + 18 && overlap(bb[0], bb[2], c * 32 + 4, c * 32 + 28)) return 'spike';
      if ((t === T.water || t === T.lava) && bb[3] > r * 32 + 10) return t === T.water ? 'water' : 'lava';
    }
  }
  return '';
}

// ───────────────────────── 공격

function attack(run: Run, bits: number, emit: (e: YokaiEvent) => void): void {
  const s = run.s;
  if (!(bits & IN_ATTACK) || s.cd > 0 || s.form || s.mode === MODE.ladder || s.mode === MODE.dead) return;
  if (s.melee && s.melee.t > 0) return;
  const ch = CHARS[s.char];
  const L = ch.lv[s.lv - 1];
  const air = s.mode === MODE.air;
  let dir: number = bits & IN_UP ? ADIR.up : bits & IN_DOWN && air ? ADIR.down : ADIR.fwd;
  if (dir === ADIR.down && L.pounce) {
    if (s.pounce) return;
    s.pounce = 1;
    s.pounceHits = [];
    s.cd = L.cd;
    s.atkT = ATTACK_ANIM;
    s.atkDir = dir;
    emit({ type: 'attack', dir, lv: s.lv });
    return;
  }
  if (L.melee) {
    const m = L.melee;
    s.melee = { t: m.active, dir, rep: m.again ? 1 : 0, gap: 0, hits: [] };
    if (m.wave && dir === ADIR.fwd && s.mode === MODE.ground) {
      const own = s.shots.filter(o => !o.tr).length;
      if (own < L.max) s.shots.push(newShot(s, -1, m.wave, ADIR.fwd));
    }
  } else if (L.shots) {
    if (!ch.dirs) dir = ADIR.fwd;
    const own = s.shots.filter(o => !o.tr).length;
    if (own + L.shots.length > L.max) return;
    L.shots.forEach((sp, i) => s.shots.push(newShot(s, i, sp, dir)));
  } else return;
  s.cd = L.cd;
  s.atkT = ATTACK_ANIM;
  s.atkDir = dir;
  emit({ type: 'attack', dir, lv: s.lv });
}

function newShot(s: YokaiState, si: number, sp: ShotSpec, dir: number): Shot {
  const ground = sp.kind === 'crawl' || sp.kind === 'roll';
  const x = s.x + s.face * 14 * SUB;
  let y = ground ? s.y - sp.hh * SUB : s.y - HAND_Y * SUB + (sp.dy ?? 0) * SUB;
  let vx = s.face * sp.vx;
  let vy = sp.vy;
  if (dir === ADIR.up && sp.kind !== 'lob' && !ground) { vx = sp.vy; vy = -sp.vx; y = s.y - 44 * SUB; }
  else if (dir === ADIR.down && sp.kind !== 'lob' && !ground) { vx = sp.vy; vy = sp.vx; y = s.y; }
  let hd = 0;
  if (sp.kind === 'homing') hd = dir === ADIR.up ? 24 : dir === ADIR.down ? 8 : s.face > 0 ? 0 : 16;
  return { lv: s.lv, si, tr: 0, x: dir === ADIR.fwd ? x : s.x, y, vx, vy, age: 0, dir: hd, ret: 0, bounces: 0, hits: [] };
}

// ───────────────────────── 맞히기

function damageFoe(run: Run, f: Foe, dmg: number, stun: number, emit: (e: YokaiEvent) => void): void {
  const s = run.s;
  f.hp -= dmg;
  f.flash = 6;
  if (stun) f.stun = stun;
  const d = FOES[f.k];
  const x = Math.floor(f.x / SUB), y = Math.floor(f.y / SUB);
  if (f.hp > 0) { emit({ type: 'hit', x, y, foe: d.id }); return; }
  s.score += d.score;
  s.kills++;
  if (f.i >= 0) mark(s.killed, f.i);
  emit({ type: 'kill', x, y, foe: d.id, score: d.score });
  const k = s.foes.indexOf(f);
  if (k >= 0) s.foes.splice(k, 1);
}

function damageBoss(run: Run, dmg: number, emit: (e: YokaiEvent) => void): void {
  const s = run.s;
  const b = s.boss;
  if (!b || b.st === BST.intro || b.st === BST.dying) return;
  b.hp -= dmg;
  b.flash = BOSS.flash;
  emit({ type: 'bossHit', hp: Math.max(0, b.hp), max: b.max });
  if (b.hp > 0) return;
  const d = BOSSES[b.id];
  b.st = BST.dying;
  b.tm = BOSS.dying;
  s.score += d.score;
  s.beat |= 1 << BOSS_IDS.indexOf(b.id);
  s.bullets = [];
  s.marks = [];
  s.foes = s.foes.filter(f => f.i >= 0);
  emit({ type: 'bossDie', id: b.id, score: d.score });
}

function openBox(run: Run, i: number, emit: (e: YokaiEvent) => void): void {
  const s = run.s;
  const b = run.world.boxes[i];
  s.box[i] = 1;
  emit({ type: 'open', index: i, kind: b.kind, item: b.item });
  if (b.item === 'm') {
    s.foes.push(newFoe(-10 - s.uid++, MAGE, b.x, b.y, Math.floor(s.x / SUB)));
    s.met |= 1 << MAGE;
    emit({ type: 'trap', x: b.x, y: b.y });
    return;
  }
  s.items.push({ c: b.item, x: b.x * SUB, y: (b.y - 8) * SUB, vy: -768, age: 0 });
}

const boxRect = (run: Run, i: number): Box => {
  const b = run.world.boxes[i];
  return b.kind === 0 ? [b.x - 12, b.y - 28, b.x + 12, b.y] : [b.x - 16, b.y - 26, b.x + 16, b.y];
};
const boxHittable = (run: Run, i: number) => run.s.box[i] === 0 && run.s.t - run.s.rise[i] >= CHEST_RISE;

/** 상자 a 에 닿는 대상에 피해. key = 이미 맞힌 목록 (null = 매번). true = 무언가 맞힘 */
function strike(run: Run, a: Box, dmg: number, stun: number, low: boolean, hits: number[] | null, emit: (e: YokaiEvent) => void, onlyOne: boolean): boolean {
  const s = run.s;
  let any = false;
  for (let n = s.foes.length - 1; n >= 0; n--) {
    const f = s.foes[n];
    if (!f) continue;
    const d = FOES[f.k];
    if (f.st === FST.hidden || (f.st === FST.warn && d.kind === 'riser')) { if (!low) continue; }
    if (f.st === FST.leave) continue;
    const id = f.i;
    if (hits && hits.includes(id)) continue;
    const b = foeBox(f);
    if (!(overlap(a[0], a[2], b[0], b[2]) && overlap(a[1], a[3], b[1], b[3]))) continue;
    if (hits) hits.push(id);
    damageFoe(run, f, dmg, stun, emit);
    any = true;
    if (onlyOne) return true;
  }
  const bs = s.boss;
  if (bs && bs.st !== BST.intro && bs.st !== BST.dying && !(hits && hits.includes(-1))) {
    const b = bossBox(bs);
    if (overlap(a[0], a[2], b[0], b[2]) && overlap(a[1], a[3], b[1], b[3])) {
      if (hits) hits.push(-1);
      damageBoss(run, dmg, emit);
      any = true;
      if (onlyOne) return true;
    }
  }
  const boxes = run.world.boxes;
  for (let i = 0; i < boxes.length; i++) {
    if (boxes[i].x < a[0] - 32 || boxes[i].x > a[2] + 32 || !boxHittable(run, i)) continue;
    const b = boxRect(run, i);
    if (overlap(a[0], a[2], b[0], b[2]) && overlap(a[1], a[3], b[1], b[3])) {
      openBox(run, i, emit);
      any = true;
      if (onlyOne) return true;
    }
  }
  return any;
}

function explode(run: Run, xpx: number, ypx: number, r: number, dmg: number, emit: (e: YokaiEvent) => void): void {
  emit({ type: 'boom', x: xpx, y: ypx, r });
  strike(run, [xpx - r, ypx - r, xpx + r, ypx + r], dmg, 0, true, [], emit, false);
}

function meleeTick(run: Run, emit: (e: YokaiEvent) => void): void {
  const s = run.s;
  const m = s.melee!;
  const L = CHARS[s.char].lv[s.lv - 1];
  const spec = L.melee!;
  if (s.mode === MODE.dead || s.mode === MODE.ladder) { s.melee = null; return; }
  if (m.t > 0) {
    const a = meleeBox(s, spec, m.dir);
    strike(run, a, spec.dmg, 0, false, m.hits, emit, false);
    if (spec.blocks) {
      for (let i = s.bullets.length - 1; i >= 0; i--) {
        const b = s.bullets[i];
        if (b.kind === 'roll' || b.kind === 'wave') continue;
        const x = Math.floor(b.x / SUB), y = Math.floor(b.y / SUB);
        if (overlap(a[0], a[2], x - b.hw, x + b.hw) && overlap(a[1], a[3], y - b.hh, y + b.hh)) {
          s.bullets.splice(i, 1);
          emit({ type: 'block', x, y });
        }
      }
    }
    if (--m.t === 0) {
      if (m.rep > 0) { m.rep--; m.gap = spec.again ?? 0; if (!m.gap) { m.t = spec.active; m.hits = []; } }
      else s.melee = null;
    }
  } else if (m.gap > 0) {
    if (--m.gap === 0) {
      m.t = spec.active;
      m.hits = [];
      s.atkT = ATTACK_ANIM;
      emit({ type: 'attack', dir: m.dir, lv: s.lv });
    }
  } else s.melee = null;
}

// ───────────────────────── 투사체 (플레이어)

function shotSolid(run: Run, xs: number, ys: number): boolean {
  return solidAt(run.world, run.s, Math.floor(xs / TS), Math.floor(ys / TS));
}

function updateShots(run: Run, emit: (e: YokaiEvent) => void): void {
  const s = run.s;
  const w = run.world;
  const L = CHARS[s.char].lv;
  // 고양이 아래 찍기
  if (s.pounce) {
    const P = L[s.lv - 1].pounce;
    if (!P || s.mode !== MODE.air) s.pounce = 0;
    else {
      const x = Math.floor(s.x / SUB), y = Math.floor(s.y / SUB);
      const a: Box = [x + P.box[0], y + P.box[1], x + P.box[2], y + P.box[3]];
      if (strike(run, a, P.dmg, 0, false, s.pounceHits, emit, true)) {
        s.vy = -PHYS.catBounce;
        s.jt = -1;
        s.pounce = 0;
        s.coyote = 0;
        if (P.wave) {
          const own = s.shots.filter(o => !o.tr).length;
          for (const f of [1, -1]) {
            if (own + 2 > L[s.lv - 1].max) break;
            const sh = newShot(s, -2, P.wave, ADIR.fwd);
            sh.vx = f * P.wave.vx;
            s.shots.push(sh);
          }
        }
      }
    }
  }
  const keep: Shot[] = [];
  const add: Shot[] = [];
  for (const sh of s.shots) {
    const sp = shotSpec(s.char, sh);
    sh.age++;
    let alive = sh.age <= sp.life;
    let boomNow = false;
    switch (sp.kind) {
      case 'line': {
        const nx = sh.x + sh.vx, ny = sh.y + sh.vy;
        if (shotSolid(run, nx, ny)) {
          if (sh.bounces < (sp.bounceWall ?? 0)) { sh.bounces++; if (shotSolid(run, nx, sh.y)) sh.vx = -sh.vx; else sh.vy = -sh.vy; }
          else { alive = false; boomNow = true; }
        } else { sh.x = nx; sh.y = ny; }
        break;
      }
      case 'lob': {
        sh.vy = Math.min(FOE_MAX_FALL, sh.vy + (sp.grav ?? 64));
        sh.x += sh.vx; sh.y += sh.vy;
        if (shotSolid(run, sh.x, sh.y) || (sh.vy > 0 && onewayAt(w, Math.floor(sh.x / TS), Math.floor(sh.y / TS)) && sh.y % TS < 2048)) { alive = false; boomNow = true; }
        break;
      }
      case 'crawl':
      case 'roll': {
        sh.vy = Math.min(FOE_MAX_FALL, sh.vy + (sp.grav ?? FOE_GRAV));
        const nx = sh.x + sh.vx;
        if (shotSolid(run, nx + sign(sh.vx) * sp.hw * SUB, sh.y)) { alive = false; boomNow = true; break; }
        sh.x = nx;
        const foot = sh.y + sp.hh * SUB;
        const nf = foot + sh.vy;
        const r = Math.floor(nf / TS);
        const c = Math.floor(sh.x / TS);
        if (sh.vy > 0 && Math.floor((foot - 1) / TS) < r && (solidAt(w, s, c, r) || onewayAt(w, c, r))) {
          sh.y = r * TS - sp.hh * SUB;
          sh.vy = sp.hop ? -sp.hop : 0;
        } else sh.y += sh.vy;
        if (sh.y > w.hpx * SUB) alive = false;
        break;
      }
      case 'boomerang': {
        if (!sh.ret && sh.age >= (sp.back ?? 24)) { sh.ret = 1; sh.hits = []; }
        if (sh.ret) {
          const d = dirTo(s.x - sh.x, s.y - HAND_Y * SUB - sh.y);
          const sp2 = Math.abs(sp.vx);
          sh.vx = Math.floor((DIR_X[d] * sp2) / 256);
          sh.vy = Math.floor((DIR_Y[d] * sp2) / 256);
          if (Math.abs(s.x - sh.x) < 16 * SUB && Math.abs(s.y - HAND_Y * SUB - sh.y) < 24 * SUB) alive = false;
        } else {
          // 나가며 느려짐
          sh.vx -= Math.floor(sh.vx / 24);
        }
        sh.x += sh.vx; sh.y += sh.vy;
        break;
      }
      case 'homing': {
        if (sh.age % (sp.turn ?? 3) === 0) {
          const tg = nearestTarget(run, sh.x, sh.y);
          if (tg) {
            const want = dirTo(tg[0] - sh.x, tg[1] - sh.y);
            const diff = (want - sh.dir + 32) % 32;
            if (diff) sh.dir = (sh.dir + (diff < 16 ? 1 : 31)) % 32;
          }
        }
        const v = Math.abs(sp.vx);
        sh.vx = Math.floor((DIR_X[sh.dir] * v) / 256);
        sh.vy = Math.floor((DIR_Y[sh.dir] * v) / 256);
        sh.x += sh.vx; sh.y += sh.vy;
        if (shotSolid(run, sh.x, sh.y)) alive = false;
        break;
      }
      case 'fire':
        break;
    }
    const xp = Math.floor(sh.x / SUB), yp = Math.floor(sh.y / SUB);
    if (xp < viewL(run) - 64 || xp > viewR(run) + 64 || yp < s.cy - 160 || yp > s.cy + VIEW_H + 64) alive = false;
    if (alive && sp.trail && !sh.tr && sh.age % sp.trail.every === 0) {
      add.push({ ...sh, tr: 1, age: 0, vx: 0, vy: 0, hits: [], y: sp.kind === 'crawl' ? sh.y + (sp.hh - sp.trail.hh) * SUB : sh.y });
    }
    if (alive) {
      const a: Box = [xp - sp.hw, yp - sp.hh, xp + sp.hw, yp + sp.hh];
      const hit = strike(run, a, sp.dmg, sp.stun ?? 0, !!sp.low, sp.pierce || sh.tr ? sh.hits : null, emit, !sp.pierce && !sh.tr);
      if (hit && !sp.pierce && !sh.tr) { alive = false; boomNow = true; }
    } else if (sh.age > sp.life) boomNow = true;
    if (!alive && boomNow && sp.boom) explode(run, xp, yp, sp.boom, sp.boomDmg ?? sp.dmg, emit);
    if (alive) keep.push(sh);
  }
  s.shots = keep.concat(add);
}

function nearestTarget(run: Run, x: number, y: number): [number, number] | null {
  const s = run.s;
  let best: [number, number] | null = null;
  let bd = Infinity;
  for (const f of s.foes) {
    if (f.st === FST.hidden || f.st === FST.leave || FOES[f.k].kind === 'mage' && f.st === FST.rising) continue;
    const fx = f.x, fy = f.y - (FOES[f.k].h * SUB) / 2;
    const d = Math.abs(fx - x) + Math.abs(fy - y);
    if (d < bd && d < 640 * SUB) { bd = d; best = [fx, fy]; }
  }
  const b = s.boss;
  if (b && b.st !== BST.intro && b.st !== BST.dying) {
    const by = b.y - (BOSSES[b.id].h * SUB) / 2;
    const d = Math.abs(b.x - x) + Math.abs(by - y);
    if (d < bd) best = [b.x, by];
  }
  return best;
}

// ───────────────────────── 요괴

function foeGround(run: Run, x: number, y: number): boolean {
  const c = Math.floor(x / TS);
  const r = Math.floor(y / TS);
  return y % TS === 0 && (solidAt(run.world, run.s, c, r) || onewayAt(run.world, c, r));
}

/** 요괴 세로 이동 (중력, 땅에 내려앉음) */
function foeFall(run: Run, f: Foe): void {
  f.vy = Math.min(FOE_MAX_FALL, f.vy + FOE_GRAV);
  const ny = f.y + f.vy;
  const c = Math.floor(f.x / TS);
  if (f.vy > 0) {
    for (let r = Math.ceil(f.y / TS); r * TS <= ny; r++) {
      if (solidAt(run.world, run.s, c, r) || onewayAt(run.world, c, r)) { f.y = r * TS; f.vy = 0; f.gnd = 1; return; }
    }
  } else if (f.vy < 0) {
    const h = FOES[f.k].h * SUB;
    const r = Math.floor((ny - h) / TS);
    if (solidAt(run.world, run.s, c, r)) { f.vy = 0; return; }
  }
  f.y = ny;
}

function foeWalk(run: Run, f: Foe, speed: number, edge: boolean): void {
  const d = FOES[f.k];
  const front = f.x + f.face * (d.hw * SUB + speed);
  const c = Math.floor(front / TS);
  const r = Math.floor((f.y - 1) / TS);
  const wall = solidAt(run.world, run.s, c, r) || solidAt(run.world, run.s, c, Math.floor((f.y - d.h * SUB) / TS));
  const cliff = edge && f.gnd && !foeGround(run, front, f.y);
  if (wall || cliff) { f.face = -f.face; return; }
  f.x += f.face * speed;
}

function updateFoes(run: Run, emit: (e: YokaiEvent) => void): void {
  const s = run.s;
  const w = run.world;
  const pX = s.x, pY = s.y;
  const playerAlive = s.mode !== MODE.dead;
  for (let n = s.foes.length - 1; n >= 0; n--) {
    const f = s.foes[n];
    const d = FOES[f.k];
    f.age++;
    if (f.flash > 0) f.flash--;
    const xp = Math.floor(f.x / SUB), yp = Math.floor(f.y / SUB);
    // 사라짐
    if (f.i >= 0 && (xp < s.cx - DESPAWN_MARGIN || xp > s.cx + VIEW_W + DESPAWN_MARGIN || yp > s.cy + VIEW_H + DESPAWN_MARGIN || yp < s.cy - DESPAWN_MARGIN || yp > w.hpx + 64)) {
      s.foes.splice(n, 1);
      continue;
    }
    if (yp > w.hpx + 64) { s.foes.splice(n, 1); continue; }
    if (f.stun > 0) { f.stun--; continue; }
    const toward = pX < f.x ? -1 : 1;
    const dist = Math.abs(pX - f.x) / SUB;
    const kind = d.kind === 'riser' && (f.st === FST.act) ? (d.after ?? 'walker') : d.kind;
    switch (kind) {
      case 'walker':
        if (!f.gnd || !foeGround(run, f.x, f.y)) { f.gnd = 0; foeFall(run, f); }
        if (f.gnd) foeWalk(run, f, d.speed ?? 256, !!d.edge);
        break;
      case 'hopper':
        if (f.gnd && !foeGround(run, f.x, f.y)) f.gnd = 0;
        if (f.gnd) {
          f.vx = 0;
          f.tm++;
          const rest = d.rest ?? 60;
          if (f.tm >= rest - (d.warn ?? 14) && f.st !== FST.warn) f.st = FST.warn;
          if (f.tm >= rest) {
            f.face = toward;
            f.vx = f.face * (d.hop?.[0] ?? 512);
            f.vy = d.hop?.[1] ?? -1536;
            f.gnd = 0; f.tm = 0; f.st = FST.act;
          }
        } else {
          const nx = f.x + f.vx;
          const c = Math.floor((nx + sign(f.vx) * d.hw * SUB) / TS);
          if (solidAt(w, s, c, Math.floor((f.y - 1) / TS)) || solidAt(w, s, c, Math.floor((f.y - d.h * SUB) / TS))) f.vx = 0;
          else f.x = nx;
          foeFall(run, f);
          if (f.gnd) f.vx = 0;
        }
        break;
      case 'flyer':
        if (f.st === FST.wait) {
          if (playerAlive && dist < (d.wake ?? 0)) { f.st = FST.warn; f.tm = d.warn ?? 30; emit({ type: 'foeWarn', foe: d.id, x: xp, y: yp }); }
          break;
        }
        if (f.st === FST.warn) {
          f.face = toward;
          if (--f.tm <= 0) { f.st = FST.act; f.age = 0; f.oy = f.y; }
          break;
        }
        f.x += f.face * (d.speed ?? 512);
        f.y = f.oy + sinWave(f.age, d.period ?? 90, (d.amp ?? 24) * SUB);
        break;
      case 'shooter': {
        if (!d.air) { if (!f.gnd || !foeGround(run, f.x, f.y)) { f.gnd = 0; foeFall(run, f); } }
        f.face = toward;
        f.tm++;
        const every = d.every ?? 120;
        if (f.tm === every - (d.warn ?? 36)) { f.st = FST.warn; emit({ type: 'foeWarn', foe: d.id, x: xp, y: yp }); }
        if (f.tm >= every) {
          f.tm = 0;
          f.st = FST.act;
          if (playerAlive) fireFoeShot(run, f, d.shot!, emit);
        }
        break;
      }
      case 'riser':
        if (f.st === FST.hidden) {
          if (playerAlive && dist < (d.wake ?? 200) && Math.abs(pY - f.y) < 96 * SUB) { f.st = FST.warn; f.tm = d.warn ?? 40; emit({ type: 'foeWarn', foe: d.id, x: xp, y: yp }); }
        } else if (f.st === FST.warn) {
          if (--f.tm <= 0) { f.st = FST.rising; f.tm = d.rise ?? 30; f.face = toward; }
        } else if (f.st === FST.rising) {
          if (--f.tm <= 0) { f.st = FST.act; f.tm = 0; f.face = toward; }
        }
        break;
      case 'dropper':
        if (f.st === FST.wait) {
          if (playerAlive && dist < (d.wake ?? 48) && pY > f.y) { f.st = FST.warn; f.tm = d.warn ?? 40; emit({ type: 'foeWarn', foe: d.id, x: xp, y: yp }); }
        } else if (f.st === FST.warn) {
          if (--f.tm <= 0) f.st = FST.fall;
        } else {
          f.vy = Math.min(FOE_MAX_FALL, f.vy + FOE_GRAV);
          const ny = f.y + f.vy;
          const r = Math.floor(ny / TS);
          if (solidAt(w, s, Math.floor(f.x / TS), r) && ny >= r * TS) { s.foes.splice(n, 1); emit({ type: 'boom', x: xp, y: r * 32, r: 12 }); continue; }
          f.y = ny;
        }
        break;
      case 'mage':
        if (f.st === FST.rising) {
          if (--f.tm <= 0) { f.st = FST.warn; f.tm = d.warn ?? 54; emit({ type: 'foeWarn', foe: d.id, x: xp, y: yp }); }
        } else if (f.st === FST.warn) {
          f.face = toward;
          if (--f.tm <= 0) {
            if (playerAlive) fireFoeShot(run, f, d.shot!, emit);
            f.st = FST.leave; f.tm = 60;
          }
        } else if (f.st === FST.leave) {
          if (--f.tm <= 0) { s.foes.splice(n, 1); continue; }
        }
        break;
    }
  }
}

function fireFoeShot(run: Run, f: Foe, sh: FoeShot, emit: (e: YokaiEvent) => void): void {
  const s = run.s;
  const d = FOES[f.k];
  const fx = f.x;
  const fy = f.y - Math.floor((d.h * SUB) / 2);
  const n = sh.n ?? 1;
  const base = sh.aim ? dirTo(s.x - fx, s.y - BODY.h * SUB / 2 - fy) : f.face > 0 ? 0 : 16;
  for (let k = 0; k < n; k++) {
    const dd = (base + k * (sh.spread ?? 0) - Math.floor(((n - 1) * (sh.spread ?? 0)) / 2) + 64) % 32;
    s.bullets.push({ kind: sh.kind, x: fx, y: fy, vx: Math.floor((DIR_X[dd] * sh.speed) / 256), vy: Math.floor((DIR_Y[dd] * sh.speed) / 256), hw: sh.hw, hh: sh.hh, grav: sh.grav ?? 0, age: 0 });
  }
  emit({ type: 'foeShot', foe: d.id, x: Math.floor(fx / SUB), y: Math.floor(fy / SUB) });
}

function updateBullets(run: Run): void {
  const s = run.s;
  const w = run.world;
  const keep: Bullet[] = [];
  for (const b of s.bullets) {
    b.age++;
    let alive = b.age < 600;
    if (b.kind === 'roll' || b.kind === 'wave') {
      b.vy = Math.min(FOE_MAX_FALL, b.vy + (b.grav || FOE_GRAV));
      const nx = b.x + b.vx;
      if (solidAt(w, s, Math.floor((nx + sign(b.vx) * b.hw * SUB) / TS), Math.floor((b.y) / TS))) alive = false;
      b.x = nx;
      const foot = b.y + b.hh * SUB;
      const nf = foot + b.vy;
      const r = Math.floor(nf / TS);
      const c = Math.floor(b.x / TS);
      if (b.vy > 0 && Math.floor((foot - 1) / TS) < r && (solidAt(w, s, c, r) || onewayAt(w, c, r))) { b.y = r * TS - b.hh * SUB; b.vy = 0; }
      else { b.y += b.vy; if (b.kind === 'wave' && b.vy > 2 * FOE_GRAV) alive = false; }
    } else {
      if (b.grav) b.vy = Math.min(FOE_MAX_FALL, b.vy + b.grav);
      b.x += b.vx;
      b.y += b.vy;
      if (solidAt(w, s, Math.floor(b.x / TS), Math.floor(b.y / TS))) alive = false;
    }
    const xp = Math.floor(b.x / SUB), yp = Math.floor(b.y / SUB);
    if (xp < viewL(run) - 96 || xp > viewR(run) + 96 || yp > Math.max(s.cy + VIEW_H + 64, w.hpx + 32) || yp < s.cy - 400) alive = false;
    if (alive) keep.push(b);
  }
  s.bullets = keep;
}

// ───────────────────────── 아이템 · 열쇠

function updateItems(run: Run, emit: (e: YokaiEvent) => void): void {
  const s = run.s;
  const w = run.world;
  const bb = bodyBox(s);
  const alive = s.mode !== MODE.dead;
  const fall = (x: number, y: number, vy: number): [number, number] => {
    vy = Math.min(FOE_MAX_FALL, vy + FOE_GRAV);
    const ny = y + vy;
    const c = Math.floor(x / TS);
    if (vy > 0) {
      for (let r = Math.ceil(y / TS); r * TS <= ny; r++) {
        if (solidAt(w, s, c, r) || onewayAt(w, c, r)) return [r * TS, 0];
      }
    }
    return [ny, vy];
  };
  const keep: Item[] = [];
  for (const it of s.items) {
    it.age++;
    [it.y, it.vy] = fall(it.x, it.y, it.vy);
    if (it.age > ITEM_LIFE || it.y > w.hpx * SUB) continue;
    const x = Math.floor(it.x / SUB), y = Math.floor(it.y / SUB);
    if (alive && it.age > 8 && overlap(bb[0], bb[2], x - 14, x + 14) && overlap(bb[1], bb[3], y - 24, y)) {
      pickup(run, it.c, x, y, emit);
      continue;
    }
    keep.push(it);
  }
  s.items = keep;
  if (s.key === 1) {
    [s.keyY, s.keyVy] = fall(s.keyX, s.keyY, s.keyVy);
    const x = Math.floor(s.keyX / SUB), y = Math.floor(s.keyY / SUB);
    if (alive && overlap(bb[0], bb[2], x - 14, x + 14) && overlap(bb[1], bb[3], y - 28, y)) {
      s.key = 2;
      s.score += SCORE.key;
      emit({ type: 'keyGet' });
    }
  }
}

function pickup(run: Run, c: ItemCode, x: number, y: number, emit: (e: YokaiEvent) => void): void {
  const s = run.s;
  let pts: number = ITEMS[c].score;
  switch (c) {
    case 's':
      if (s.shield) pts = SCORE.extraShield;
      else { s.shield = 1; emit({ type: 'bubble' }); }
      break;
    case 'w':
      if (s.lv >= 3) pts = SCORE.extraWeapon;
      else { s.lv++; emit({ type: 'lvUp', lv: s.lv }); }
      break;
    case 'k':
      s.timer += CLOCK_TICKS;
      pts = SCORE.clock;
      break;
    case 'p':
      if (s.lives >= LIVES.max) pts = SCORE.extraLife;
      else s.lives++;
      break;
    case 'g':
    case 't':
      s.treasure++;
      break;
  }
  s.score += pts;
  emit({ type: 'item', item: ITEMS[c].id, x, y, score: pts });
}

/**
 * 투사체가 사라지는 가로 범위 (px): 보통은 카메라 창, 보스 방에 잠기면 방 전체도 — 방(1280)이 창(896)보다 넓어서
 * 창 밖에 있는 보스가 쏜 탄 · 창 밖 보스를 향한 내 탄이 카메라 때문에 사라지지 않게.
 */
function viewL(run: Run): number {
  const s = run.s, room = run.world.room;
  return s.lock && room ? Math.min(s.cx, room.x0) : s.cx;
}
function viewR(run: Run): number {
  const s = run.s, room = run.world.room;
  return s.lock && room ? Math.max(s.cx + VIEW_W, room.x1) : s.cx + VIEW_W;
}
/** 보스 '비' 가 떨어지기 시작하는 높이 (방 바닥에서 px 위) */
const DROP_FROM = 568;

// ───────────────────────── 보스

function spawnBoss(run: Run, emit: (e: YokaiEvent) => void): void {
  const s = run.s;
  const w = run.world;
  const id = w.def.bosses[s.bossIdx];
  const d = BOSSES[id];
  const last = s.bossIdx === w.def.bosses.length - 1;
  const max = last ? d.hp : Math.max(1, Math.floor((d.hp * RUSH_HP_PCT) / 100));
  const floor = w.room!.floor * SUB;
  const at = w.bossAt!;
  s.boss = {
    n: s.bossIdx, id, x: at.x * SUB, y: d.fly ? floor - d.fly * SUB : floor, vx: 0, vy: 0, face: -1, hp: max, max, st: BST.intro, tm: BOSS.intro,
    pi: 0, pat: -1, flash: 0, floor, lx: 0,
  };
  s.marks = [];
  emit({ type: 'bossIntro', id, name: d.name, n: s.bossIdx });
}

function updateBoss(run: Run, emit: (e: YokaiEvent) => void, rand: (n: number) => number): void {
  const s = run.s;
  const w = run.world;
  const b = s.boss;
  // 예고 → 떨어지는 것
  if (s.marks.length) {
    s.marks = s.marks.filter(m => {
      // 떨어지는 높이는 카메라와 상관없이 방 바닥에서 568 px 위 (규칙 1 의 1280×720 창 위쪽 끝 + 24 와 같은 높이)
      if (m.kind === 0 && s.t === m.at) s.bullets.push(bullet('drop', m.x, w.room ? w.room.floor - DROP_FROM : s.cy + 24, 0, 384, m.r, m.r, FOE_GRAV));
      return m.kind === 0 ? s.t < m.at : s.t < m.at + m.dur;
    });
  }
  if (!b || !w.room) return;
  const d = BOSSES[b.id];
  if (b.flash > 0) b.flash--;
  const room = w.room;
  const lo = (room.x0 + d.hw + 24) * SUB;
  const hi = (room.x1 - d.hw - 24) * SUB;
  const fast = b.hp * 100 < b.max * BOSS.fastPct;
  const sc = (n: number) => (fast ? Math.floor((n * 3) / 4) : n);
  const toward = s.x < b.x ? -1 : 1;
  const pat = b.pat >= 0 ? d.patterns[b.pat] : null;
  const hoverY = b.floor - (d.fly ?? 0) * SUB;

  const restMove = () => {
    b.face = toward;
    if (d.fly) {
      const ty = hoverY + sinWave(s.t, 120, BOSS.hoverBob * SUB);
      b.y += Math.max(-512, Math.min(512, ty - b.y));
      if (Math.abs(s.x - b.x) > 64 * SUB) b.x += toward * Math.floor(d.speed / 2);
    } else if (Math.abs(s.x - b.x) > 220 * SUB) b.x += toward * d.speed;
    b.x = Math.max(lo, Math.min(hi, b.x));
  };

  switch (b.st) {
    case BST.intro:
      if (--b.tm <= 0) { b.st = BST.rest; b.tm = 40; }
      break;
    case BST.rest:
      restMove();
      if (--b.tm <= 0) {
        // 날지 않는 보스는 sweep 을, 나는 보스는 leap · charge 를 건너뛴다
        let p = b.pi % d.patterns.length;
        for (let k = 0; k < d.patterns.length; k++) {
          const kind = d.patterns[p].kind;
          if (d.fly ? kind !== 'leap' && kind !== 'charge' : kind !== 'sweep') break;
          p = (p + 1) % d.patterns.length;
        }
        b.pi = p + 1;
        b.pat = p;
        const P = d.patterns[p];
        b.st = BST.warn;
        b.tm = sc(P.warn);
        emit({ type: 'bossWarn', kind: P.kind });
        prepareWarn(run, P, b.tm, rand);
      }
      break;
    case BST.warn:
      if (pat!.kind === 'sweep') {
        // 방 끝(플레이어에서 먼 쪽)으로 올라가며 이동
        const side = s.x - room.x0 * SUB < (room.x1 - room.x0) * SUB / 2 ? hi : lo;
        b.x += Math.max(-1536, Math.min(1536, side - b.x));
        const ty = b.floor - BOSS.sweepLow * SUB;
        b.y += Math.max(-512, Math.min(512, hoverY - 32 * SUB - b.y));
        if (b.tm <= 1) b.y = ty;
        b.face = toward;
      } else if (pat!.kind !== 'charge') b.face = toward;
      if (--b.tm <= 0) startAct(run, pat!, emit, lo, hi);
      break;
    case BST.act:
      if (!pat) { b.st = BST.rest; break; }
      if (pat.kind === 'leap') {
        b.vy = Math.min(FOE_MAX_FALL, b.vy + FOE_GRAV);
        b.x = Math.max(lo, Math.min(hi, b.x + b.vx));
        b.y += b.vy;
        if (b.vy > 0 && b.y >= b.floor) {
          b.y = b.floor; b.vy = 0;
          for (const f of [-1, 1]) s.bullets.push(bullet('wave', Math.floor(b.x / SUB) + f * d.hw, Math.floor(b.floor / SUB) - 14, f * 1024, 0, 10, 14, FOE_GRAV));
          emit({ type: 'boom', x: Math.floor(b.x / SUB), y: Math.floor(b.floor / SUB), r: d.hw });
          endAct(b, d.rest, sc, rand);
        }
      } else if (pat.kind === 'charge' || pat.kind === 'sweep') {
        b.x += b.vx;
        if (b.x <= lo || b.x >= hi) { b.x = Math.max(lo, Math.min(hi, b.x)); b.vx = 0; endAct(b, d.rest, sc, rand); }
      } else if (--b.tm <= 0) endAct(b, d.rest, sc, rand);
      break;
    case BST.dying:
      if (--b.tm <= 0) {
        s.boss = null;
        s.bossIdx++;
        if (s.bossIdx < w.def.bosses.length) spawnBoss(run, emit);
        else {
          s.key = 1;
          s.keyX = b.x;
          s.keyY = Math.min(b.y - 24 * SUB, b.floor - 24 * SUB);
          s.keyVy = -1024;
          emit({ type: 'key', x: Math.floor(s.keyX / SUB), y: Math.floor(s.keyY / SUB) });
        }
      }
      break;
  }
}

function endAct(b: BossState, rest: number, sc: (n: number) => number, rand: (n: number) => number): void {
  b.st = BST.rest;
  b.tm = sc(rest) + rand(9);
}

function prepareWarn(run: Run, P: BossPattern, warn: number, rand: (n: number) => number): void {
  const s = run.s;
  const room = run.world.room!;
  const span = room.x1 - room.x0 - 128;
  if (P.kind === 'rain') {
    const n = P.n ?? 6;
    const stepX = Math.floor(span / n);
    const off = (s.boss!.pi * 53 + rand(Math.max(1, Math.floor(stepX / 4)))) % stepX;
    for (let k = 0; k < n; k++) s.marks.push({ kind: 0, x: room.x0 + 64 + off + k * stepX, at: s.t + warn, dur: 0, w: 0, r: P.r ?? 12 });
  } else if (P.kind === 'pillar') {
    const n = P.n ?? 2;
    const gap = P.gap ?? 320;
    const px = Math.floor(s.x / SUB);
    for (let k = 0; k < n; k++) {
      const off = k === 0 ? 0 : (k % 2 ? 1 : -1) * gap * Math.ceil(k / 2);
      let x = px + off;
      if (x < room.x0 + 40) x += 2 * Math.abs(off) || gap;
      if (x > room.x1 - 40) x -= 2 * Math.abs(off) || gap;
      s.marks.push({ kind: 1, x: Math.max(room.x0 + 40, Math.min(room.x1 - 40, x)), at: s.t + warn, dur: P.dur ?? 40, w: 48, r: 0 });
    }
  }
}

function startAct(run: Run, P: BossPattern, emit: (e: YokaiEvent) => void, lo: number, hi: number): void {
  const s = run.s;
  const b = s.boss!;
  const d = BOSSES[b.id];
  b.st = BST.act;
  b.tm = P.dur ?? 30;
  const toward = s.x < b.x ? -1 : 1;
  switch (P.kind) {
    case 'shoot': {
      const n = P.n ?? 3;
      const cy = b.y - Math.floor((d.h * SUB) / 2);
      const base = dirTo(s.x - b.x, s.y - 20 * SUB - cy);
      for (let k = 0; k < n; k++) {
        const dd = (base + k * (P.spread ?? 2) - Math.floor(((n - 1) * (P.spread ?? 2)) / 2) + 64) % 32;
        const v = P.speed ?? 768;
        s.bullets.push({ kind: 'bolt', x: b.x, y: cy, vx: Math.floor((DIR_X[dd] * v) / 256), vy: Math.floor((DIR_Y[dd] * v) / 256), hw: P.r ?? 10, hh: P.r ?? 10, grav: 0, age: 0 });
      }
      break;
    }
    case 'leap': {
      const T = BOSS.leapTicks;
      const tx = Math.max(lo, Math.min(hi, s.x));
      b.vx = Math.floor((tx - b.x) / T);
      b.vy = -Math.floor((FOE_GRAV * T) / 2);
      b.lx = Math.max(lo, Math.min(hi, b.x + b.vx * T));
      b.face = toward;
      break;
    }
    case 'charge':
      b.face = toward;
      b.vx = toward * (P.speed ?? 1280);
      break;
    case 'sweep':
      b.face = b.x < (lo + hi) / 2 ? 1 : -1;
      b.vx = b.face * (P.speed ?? 1280);
      b.y = b.floor - BOSS.sweepLow * SUB;
      break;
    case 'wave':
      for (const f of [-1, 1]) s.bullets.push(bullet('wave', Math.floor(b.x / SUB) + f * d.hw, Math.floor(b.floor / SUB) - 14, f * (P.speed ?? 1024), 0, 10, 14, FOE_GRAV));
      break;
    case 'summon': {
      const room = run.world.room!;
      const k = FOE_BY_ID[P.foe ?? 'imp'];
      const fd = FOES[k];
      if (s.foes.filter(f => f.i < 0).length < 3) {
        for (const x of [room.x0 + 56, room.x1 - 56]) {
          const y = fd.kind === 'flyer' || fd.air ? Math.floor(b.floor / SUB) - 150 : Math.floor(b.floor / SUB);
          const f = newFoe(-10 - s.uid++, k, x, y, Math.floor(s.x / SUB));
          if (f.st === FST.wait) f.st = FST.act;
          s.foes.push(f);
          s.met |= 1 << k;
        }
      }
      break;
    }
    case 'rain':
    case 'pillar':
      b.tm = P.kind === 'pillar' ? (P.dur ?? 40) : 20;
      break;
  }
  emit({ type: 'bossWarn', kind: P.kind });
}

/** 판 점수 상한 (서버 상식 검사): 요괴 · 보스 · 상자 아이템 · 열쇠 · 시간 · 노데스 */
export function maxScore(mapId: number): number {
  const w = buildWorld(mapDef(mapId));
  let sum = SCORE.noDeath + SCORE.key + w.limitTicks * 3 * SCORE.perSec;
  for (const f of w.foes) sum += FOES[f.k].score;
  for (const b of w.def.bosses) sum += BOSSES[b].score;
  sum += w.boxes.length * Math.max(ITEMS.t.score, SCORE.extraLife) + w.boxes.length * FOES[MAGE].score;
  // 보스가 부르는 요괴 (넉넉히)
  sum += 400 * 300;
  return sum;
}
