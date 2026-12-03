/**
 * 시아던전 규칙 엔진 (화면 · 서버 공용, 1인 · 2인 같은 엔진).
 *
 *   const s = createGame({ seed, players: [{ cls: 'knight' }] });
 *   step(s, [input1P, input2P?], commands?);   // 1틱 (1/60초). s 를 그 자리에서 바꾸고 s 를 돌려준다
 *
 * 입력은 사람마다 11비트 (config.ts INPUT). 명령(링 바로 고르기 · 이어하기 · 대사 건너뛰기)은 이 틱의 step 앞에서 적용한다.
 * 모든 계산은 정수. 상태는 숫자 · 짧은 글자 · 배열뿐 (cloneState 로 가볍게 복사 — 둘이 하기 롤백).
 */
import {
  BOSS1, CLASSES, COMBAT, DEPTH, DROPS, DUNGEON_RULES, EDGE, ENEMIES, HERO_BODY, INPUT, ITEMS, JUMP, LIMITS, LIVES, MAX_LV, P, RING_KINDS, ROCK,
  SCORE, SCREEN_W, SPELL, XP_AT, clamp, idiv, isSpell, laneY, levelOf, pct, sign,
  type ClassDef, type ClassId, type EnemyDef, type EnemyKind,
} from './config.ts';
import { randInt, seedState } from './rng.ts';
import { chapterDef } from './chapters/index.ts';
import type { ChapterDef, SectionDef, WaveDef } from './chapters/types.ts';
import type { Command, DropKind, Enemy, GameEvent, GameState, Hero, HeroAct, Prop } from './types.ts';

export interface GameOptions {
  seed: number;
  players: { cls: ClassId }[];
  chapter?: number;
  /** 시작 레벨 (테스트 모드 ?lv=) */
  lv?: number;
  /** 안 죽음 (테스트 모드 ?god=1) */
  god?: boolean;
}

/** 화면 폭 (단위) */
export const VIEW_W = SCREEN_W * P;
const NONE = -2147483647;
/** 메가크래시: ⚔️ 와 ⤴️ 를 누른 틱 차이가 이 안이면 '같이' */
const MEGA_WINDOW = 4;
/** 팁 id → 비트 */
export const TIP_IDS = ['combo', 'dash', 'jump', 'thrower', 'break', 'special', 'ring', 'spell', 'upper', 'mega', 'exit'] as const;

const u10 = (v10: number) => idiv(v10 * P, 10);
const G = u10(JUMP.g10);

// ---------------- 장 · 구간 ----------------

export const chapterOf = (s: GameState): ChapterDef => chapterDef(s.chapter);
/** 구간 i 의 시작 x (단위). i = 구간 수 → 보스방 시작 */
export function sectionStart(ch: ChapterDef, i: number): number {
  let x = 0;
  for (let k = 0; k < i && k < ch.sections.length; k++) x += ch.sections[k].length * P;
  return x;
}
export const bossStart = (ch: ChapterDef) => sectionStart(ch, ch.sections.length);

// ---------------- 만들기 ----------------

const spellCount = (lv: number, learn: number) => (lv < learn ? 0 : Math.min(SPELL.maxCount, 1 + idiv(lv - learn, SPELL.everyLv)));

function newHero(idx: number, cls: ClassId, lv: number, x: number, y: number): Hero {
  const c = CLASSES[cls];
  const maxHp = c.hp + c.hpPerLv * (lv - 1);
  const ring = RING_KINDS.map(() => 0);
  for (const sp of c.spells) ring[RING_KINDS.indexOf(sp.id)] = spellCount(lv, sp.learn);
  const h: Hero = {
    idx, cls, x, y, z: 0, vz: 0, dir: 1, hp: maxHp, maxHp, lv, xp: XP_AT[lv - 1] ?? 0, gold: 0, score: 0, mode: 'play',
    act: 'none', actT: 0, combo: -1, queued: 0, chainT: 999, hitIds: [], comboHits: 0, hits: 0, lastHitT: -999, inv: 0,
    mvx: 0, mvy: 0, guard: 0, jatkUsed: 0, prev: 0, atkEdge: -99, jumpEdge: -99, ring, sel: 0, casting: -1, kills: 0,
  };
  fixSel(h);
  return h;
}

export function createGame(o: GameOptions): GameState {
  const chapter = o.chapter ?? 1;
  const ch = chapterDef(chapter);
  const lv = clamp(o.lv ?? 1, 1, MAX_LV);
  const players = o.players.slice(0, 2).map((pl, i) => newHero(i, pl.cls, lv, (160 + i * 40) * P, laneY(o.players.length === 2 ? 1 + i * 2 : 2)));
  const s: GameState = {
    rules: DUNGEON_RULES, seed: o.seed, rng: seedState(o.seed), tick: 0, phase: 'intro', phaseT: 0, chapter,
    section: 0, wave: 0, lock: 0, go: 0, camX: 0, bossRoom: 0,
    players, enemies: [], shots: [], drops: [], props: [], spawns: [], freeze: null, spellLock: 0, noHit: 0,
    continues: players.length === 2 ? LIVES.continuesDuo : LIVES.continuesSolo, continuesUsed: 0, best: 0, chapterT: 0, tips: 0,
    god: o.god ? 1 : 0, nextId: 1, events: [],
  };
  ch.sections.forEach((sec, i) => {
    const x0 = sectionStart(ch, i);
    for (const pd of sec.props) s.props.push({ id: s.nextId++, kind: pd.t, x: x0 + pd.x * P, y: laneY(pd.y), hp: PROP_HP[pd.t], items: [...pd.items], glint: pd.glint ? 1 : 0, broken: 0, hitT: -1 });
  });
  return s;
}

const PROP_HP: Record<Prop['kind'], number> = { sack: 2, chest: 3, jar: 1, cart: 3 };
/** 소품 몸 칸 반 폭 (px) */
export const PROP_BODY: Record<Prop['kind'], { bw: number; bd: number; h: number }> = {
  sack: { bw: 26, bd: 10, h: 90 }, chest: { bw: 30, bd: 11, h: 70 }, jar: { bw: 24, bd: 10, h: 80 }, cart: { bw: 44, bd: 13, h: 90 },
};

/** 가볍게 복사 (둘이 하기 롤백 · 시험) */
export function cloneState(s: GameState): GameState {
  return {
    ...s,
    players: s.players.map((p) => ({ ...p, ring: p.ring.slice(), hitIds: p.hitIds.slice() })),
    enemies: s.enemies.map((e) => ({ ...e })),
    shots: s.shots.map((o) => ({ ...o })),
    drops: s.drops.map((d) => ({ ...d })),
    props: s.props.map((p) => ({ ...p, items: p.items.slice() })),
    spawns: s.spawns.map((o) => ({ ...o })),
    freeze: s.freeze ? { ...s.freeze } : null,
    events: s.events.slice(),
  };
}

// ---------------- 작은 도움 ----------------

const cdef = (p: Hero): ClassDef => CLASSES[p.cls];
const edef = (e: Enemy): EnemyDef => ENEMIES[e.kind];
const atkOf = (p: Hero, base: number) => Math.max(1, idiv(base * (100 + (p.lv - 1) * cdef(p).atkPerLv), 100));
const alive = (p: Hero) => p.mode === 'play';
const emit = (s: GameState, e: GameEvent) => { s.events.push(e); };
const onScreen = (s: GameState, x: number, margin = 0) => x >= s.camX + margin && x <= s.camX + VIEW_W - margin;
const isBoss = (e: Enemy) => e.kind === 'bigWisp';
function tip(s: GameState, id: (typeof TIP_IDS)[number]) {
  const bit = 1 << TIP_IDS.indexOf(id);
  if (s.tips & bit) return;
  s.tips |= bit;
  emit(s, { t: 'tip', id });
}
function setAct(p: Hero, act: HeroAct) {
  if (act !== 'none') p.queued = 0;
  p.act = act;
  p.actT = 0;
  p.hitIds.length = 0;
}
const airborne = (p: Hero) => p.z > 0 || p.vz > 0;

/** 사람 수 (살아 있는) — 둘이 하기 보정 */
const activeCount = (s: GameState) => s.players.filter(alive).length;

// ---------------- 몸 칸 ----------------

/** 지금 몸 칸이 있는 사람 (누워 있음 · 순간 이동 · 쓰러짐은 지나감) */
const heroSolid = (p: Hero) => p.mode === 'play' && p.act !== 'tele' && p.act !== 'down' && p.act !== 'dead';
const enemySolid = (e: Enemy) => !edef(e).ghost && e.st !== 'down' && e.st !== 'dying' && e.st !== 'air' && e.st !== 'enter' && e.st !== 'bUp' && e.st !== 'bAir';

/**
 * (x, y) 에 몸(bw, bd 반 폭, 높이 z · 키 h) 을 두면 막는 것의 깊이 y (없으면 NONE).
 * selfKind 0 = 사람 (self = idx), 1 = 요괴 (self = id).
 */
function blocker(s: GameState, selfKind: 0 | 1, self: number, x: number, y: number, z: number, bw: number, bd: number, h: number, ox = x, oy = y): number {
  // 이미 겹쳐 있던 것에서 멀어지는 움직임은 막지 않는다 (겹친 채 갇히지 않게)
  const hits = (cx: number, cy: number, w: number, d: number) =>
    Math.abs(cx - x) < bw + w && Math.abs(cy - y) < bd + d &&
    !(Math.abs(cx - ox) < bw + w && Math.abs(cy - oy) < bd + d && Math.abs(cx - x) >= Math.abs(cx - ox) && Math.abs(cy - y) >= Math.abs(cy - oy));
  for (const o of s.players) {
    if ((selfKind === 0 && o.idx === self) || !heroSolid(o)) continue;
    if (z >= HERO_BODY.h * P || o.z >= h) continue;
    if (hits(o.x, o.y, HERO_BODY.bw * P, HERO_BODY.bd * P)) return o.y;
  }
  for (const e of s.enemies) {
    if ((selfKind === 1 && e.id === self) || !enemySolid(e)) continue;
    const d = edef(e);
    if (z >= d.h * P || e.z >= h) continue;
    if (hits(e.x, e.y, d.bw * P, d.bd * P)) return e.y;
  }
  for (const o of s.props) {
    if (o.broken) continue;
    const b = PROP_BODY[o.kind];
    if (z >= b.h * P) continue;
    if (hits(o.x, o.y, b.bw * P, b.bd * P)) return o.y;
  }
  return NONE;
}

interface Mover { x: number; y: number; z: number }
/** 움직이기: 가로 먼저, 막히면 그 방향은 멈추고 (slide 면 막은 것의 반대 깊이 쪽으로 미끄러짐), 다음 깊이. 움직였으면 true */
function tryMove(s: GameState, kind: 0 | 1, self: number, m: Mover, dx: number, dy: number, bw: number, bd: number, h: number, slide: number, solid: boolean): boolean {
  let moved = false;
  if (dx !== 0) {
    const nx = m.x + dx;
    const b = solid ? blocker(s, kind, self, nx, m.y, m.z, bw, bd, h, m.x, m.y) : NONE;
    if (b === NONE) { m.x = nx; moved = true; } else if (dy === 0 && slide > 0) dy = b >= m.y ? -slide : slide;
  }
  if (dy !== 0) {
    const ny = clamp(m.y + dy, bd, DEPTH - bd);
    if (ny !== m.y && (!solid || blocker(s, kind, self, m.x, ny, m.z, bw, bd, h, m.x, m.y) === NONE)) { m.y = ny; moved = true; }
  }
  return moved;
}

/** 어쩔 수 없이 겹친 것 (나옴 · 일어남 · 순간 이동 도착) 을 한 틱에 조금씩 풀어 준다. 순서는 사람 idx → 요괴 id → 소품 */
function separate(s: GameState) {
  interface B { x: number; y: number; bw: number; bd: number; z: number; h: number; heavy: boolean; ref: { x: number; y: number }; hero: boolean }
  const list: B[] = [];
  for (const p of s.players) if (heroSolid(p) && p.z === 0) list.push({ x: p.x, y: p.y, bw: HERO_BODY.bw * P, bd: HERO_BODY.bd * P, z: p.z, h: HERO_BODY.h * P, heavy: false, ref: p, hero: true });
  for (const e of s.enemies) if (enemySolid(e) && e.z === 0) { const d = edef(e); list.push({ x: e.x, y: e.y, bw: d.bw * P, bd: d.bd * P, z: e.z, h: d.h * P, heavy: d.heavy, ref: e, hero: false }); }
  for (const o of s.props) if (!o.broken) { const b = PROP_BODY[o.kind]; list.push({ x: o.x, y: o.y, bw: b.bw * P, bd: b.bd * P, z: 0, h: b.h * P, heavy: true, ref: o, hero: false }); }
  const STEP = 2 * P;
  for (let i = 0; i < list.length; i++) {
    for (let j = i + 1; j < list.length; j++) {
      const a = list[i], b = list[j];
      if (a.heavy && b.heavy) continue;
      const dx = b.ref.x - a.ref.x, dy = b.ref.y - a.ref.y;
      const px = a.bw + b.bw - Math.abs(dx), py = a.bd + b.bd - Math.abs(dy);
      if (px <= 0 || py <= 0) continue;
      // 깊이 쪽이 얕으면 깊이로, 아니면 가로로 (깊이 폭이 좁으니 깊이 쪽에 가중)
      const byY = py * 3 < px;
      const amt = Math.min(byY ? py : px, STEP);
      const dirv = byY ? (dy !== 0 ? sign(dy) : 1) : (dx !== 0 ? sign(dx) : 1);
      const share = a.heavy || b.heavy ? amt : idiv(amt + 1, 2);
      if (!a.heavy) { if (byY) a.ref.y = clamp(a.ref.y - dirv * share, a.bd, DEPTH - a.bd); else a.ref.x -= dirv * share; }
      if (!b.heavy) { if (byY) b.ref.y = clamp(b.ref.y + dirv * share, b.bd, DEPTH - b.bd); else b.ref.x += dirv * share; }
    }
  }
  for (const p of s.players) clampHero(s, p);
}

function clampHero(s: GameState, p: Hero) {
  p.x = clamp(p.x, s.camX + EDGE, s.camX + VIEW_W - EDGE);
  p.y = clamp(p.y, HERO_BODY.bd * P, DEPTH - HERO_BODY.bd * P);
}

// ---------------- 맞히기 ----------------

interface HitOpts { down?: boolean; launch?: boolean; stun?: boolean; kind: string; dir: 1 | -1 }

const enemyHittable = (e: Enemy) =>
  e.st !== 'down' && e.st !== 'getup' && e.st !== 'dying' && e.st !== 'enter' && e.st !== 'bUp' && e.st !== 'bAir' && !(e.st === 'air' && e.juggle >= COMBAT.juggleMax);

/** 요괴에게 피해. 맞았으면 true */
function hitEnemy(s: GameState, pi: number, e: Enemy, dmg: number, o: HitOpts): boolean {
  if (!enemyHittable(e)) return false;
  const d = edef(e);
  e.hp -= dmg;
  e.hitT = s.tick;
  e.alert = 1;
  if (pi >= 0) e.target = pi;
  s.noHit = 0;
  emit(s, { t: 'hit', p: pi, e: e.id, dmg, x: e.x, y: e.y, z: e.z + idiv(d.h * P, 2), down: !!(o.down || o.launch), kind: o.kind });
  if (e.hp <= 0) {
    e.hp = 0;
    killEnemy(s, pi, e, o.dir);
    return true;
  }
  if (isBoss(e)) {
    e.stagAcc += dmg;
    if (e.stagAcc * 100 >= e.maxHp * BOSS1.staggerPct && e.stagCd === 0 && (e.st === 'chase' || e.st === 'bGap' || e.st === 'bSummon' || e.st === 'idle')) {
      e.stagAcc = 0;
      e.st = 'bStag';
      e.t = 0;
      emit(s, { t: 'stagger' });
    }
    return true;
  }
  if (e.st === 'air') {
    e.juggle++;
    e.vz = Math.max(e.vz, u10(30));
    e.vx = o.dir * 2 * P;
    return true;
  }
  if (o.launch) {
    e.st = 'air'; e.t = 0; e.juggle = 0; e.vz = u10(COMBAT.launch10); e.vx = o.dir * P;
  } else if (o.down) {
    e.st = 'air'; e.t = 0; e.juggle = COMBAT.juggleMax; e.vz = u10(40); e.vx = o.dir * idiv(COMBAT.knockback * P, 24);
  } else if (o.stun !== false && d.stun > 0) {
    e.st = 'hurt'; e.t = 0;
    e.x += o.dir * 3 * P;
  }
  return true;
}

function killEnemy(s: GameState, pi: number, e: Enemy, dir: 1 | -1) {
  const d = edef(e);
  e.st = 'dying';
  e.t = 0;
  e.vx = dir * 3 * P;
  if (e.z > 0 && e.vz < 0) e.vz = 0;
  emit(s, { t: 'kill', p: pi, e: e.id, kind: e.kind });
  if (e.noReward) return;
  if (pi >= 0) { s.players[pi].score += d.score; s.players[pi].kills++; }
  gainXp(s, d.xp);
  // 떨어뜨리는 것 (시드 난수)
  if (isBoss(e)) {
    addDrop(s, 'gem', e.x - 30 * P, e.y, DROPS.gem * 3);
    addDrop(s, 'gold', e.x + 30 * P, e.y, DROPS.bigGold);
    addDrop(s, 'gold', e.x, clamp(e.y + 20 * P, 0, DEPTH), DROPS.bigGold);
    return;
  }
  if (randInt(s, 100) < DROPS.goblinGoldPct) addDrop(s, 'gold', e.x, e.y, DROPS.gold);
  if (randInt(s, 100) < DROPS.goblinFoodPct) addDrop(s, 'food', e.x + 16 * P, e.y, DROPS.foodSmall);
}

function addDrop(s: GameState, kind: DropKind, x: number, y: number, value: number) {
  if (s.drops.length >= LIMITS.drops) return;
  const keep = kind === 'potion' || kind === 'dagger';
  s.drops.push({ id: s.nextId++, kind, x, y: clamp(y, 6 * P, DEPTH - 6 * P), z: 30 * P, vz: u10(40), value, life: keep ? 0 : DROPS.life });
}

function gainXp(s: GameState, xp: number) {
  if (xp <= 0) return;
  // 둘이 하기: 경험치는 둘이 똑같이 (지켜보는 사람도)
  for (const p of s.players) {
    if (p.lv >= MAX_LV) continue;
    p.xp += xp;
    const nl = Math.min(MAX_LV, levelOf(p.xp));
    while (p.lv < nl) {
      const c = cdef(p);
      const old = p.lv;
      p.lv++;
      p.maxHp += c.hpPerLv;
      if (alive(p)) p.hp = Math.min(p.maxHp, p.hp + c.hpPerLv);
      for (const sp of c.spells) {
        const k = RING_KINDS.indexOf(sp.id);
        p.ring[k] += spellCount(p.lv, sp.learn) - spellCount(old, sp.learn);
      }
      fixSel(p);
      emit(s, { t: 'levelUp', p: p.idx, lv: p.lv });
    }
  }
}

/** 앞쪽 상자(가로 near..reach, 깊이 허용 폭) 안의 요괴 · 소품을 친다. 맞힌 수 */
function swingHit(s: GameState, p: Hero, reach: number, dmg: number, o: Omit<HitOpts, 'dir'>, back = 12): number {
  let n = 0;
  const tol = COMBAT.tol * P;
  for (const e of s.enemies) {
    if (p.hitIds.includes(e.id)) continue;
    const d = edef(e);
    const fx = (e.x - p.x) * p.dir;
    if (fx < -back * P || fx > reach * P + d.bw * P) continue;
    if (Math.abs(e.y - p.y) > tol + idiv(d.bd * P, 2)) continue;
    if (e.z > p.z + 110 * P || p.z > e.z + d.h * P) continue;
    if (hitEnemy(s, p.idx, e, dmg, { ...o, dir: p.dir })) { p.hitIds.push(e.id); n++; }
  }
  n += hitProps(s, p, (pr) => {
    const fx = (pr.x - p.x) * p.dir;
    return fx >= -back * P && fx <= reach * P + PROP_BODY[pr.kind].bw * P && Math.abs(pr.y - p.y) <= tol + PROP_BODY[pr.kind].bd * P && p.z < 60 * P;
  });
  return n;
}

/** 둘레(반 폭 radius, 깊이는 그 45%) 를 친다 */
function areaHit(s: GameState, p: Hero, cx: number, cy: number, radius: number, dmg: number, o: Omit<HitOpts, 'dir'>): number {
  let n = 0;
  const ry = idiv(radius * P * 45, 100);
  for (const e of s.enemies) {
    if (p.hitIds.includes(e.id)) continue;
    const d = edef(e);
    if (Math.abs(e.x - cx) > radius * P + d.bw * P || Math.abs(e.y - cy) > ry + d.bd * P) continue;
    if (e.z > 120 * P) continue;
    const dir: 1 | -1 = e.x >= cx ? 1 : -1;
    if (hitEnemy(s, p.idx, e, dmg, { ...o, dir })) { p.hitIds.push(e.id); n++; }
  }
  n += hitProps(s, p, (pr) => Math.abs(pr.x - cx) <= radius * P + PROP_BODY[pr.kind].bw * P && Math.abs(pr.y - cy) <= ry + PROP_BODY[pr.kind].bd * P);
  return n;
}

function hitProps(s: GameState, p: Hero, inside: (pr: Prop) => boolean): number {
  let n = 0;
  for (const pr of s.props) {
    if (pr.broken || p.hitIds.includes(pr.id) || !inside(pr)) continue;
    p.hitIds.push(pr.id);
    pr.hp--;
    pr.hitT = s.tick;
    n++;
    emit(s, { t: 'hit', p: p.idx, e: pr.id, dmg: 0, x: pr.x, y: pr.y, z: 30 * P, down: false, kind: 'prop' });
    if (pr.hp <= 0) breakProp(s, pr);
  }
  return n;
}

function breakProp(s: GameState, pr: Prop) {
  pr.broken = 1;
  emit(s, { t: 'break', prop: pr.id, kind: pr.kind });
  pr.items.forEach((it, i) => {
    const x = pr.x + (i - idiv(pr.items.length - 1, 2)) * 26 * P;
    if (it === 'gold') addDrop(s, 'gold', x, pr.y, DROPS.gold * 2);
    else if (it === 'gem') addDrop(s, 'gem', x, pr.y, DROPS.gem);
    else if (it === 'food') addDrop(s, 'food', x, pr.y, DROPS.foodSmall);
    else if (it === 'bigFood') addDrop(s, 'food', x, pr.y, DROPS.foodBig);
    else if (it === 'potion') addDrop(s, 'potion', x, pr.y, 1);
    else if (it === 'dagger5') addDrop(s, 'dagger', x, pr.y, 5);
  });
}

/** 공격 시작: 앞쪽 가까운 요괴 깊이 쪽으로 조금 끌림 (조이스틱으로 깊이를 딱 맞추기 어려워서) */
function pull(s: GameState, p: Hero, reach: number) {
  let best: Enemy | null = null;
  let bd = NONE;
  for (const e of s.enemies) {
    if (!enemyHittable(e) || edef(e).ghost) continue;
    const fx = (e.x - p.x) * p.dir;
    if (fx < 0 || fx > (reach + COMBAT.pullReachExtra + edef(e).bw) * P) continue;
    const dy = e.y - p.y;
    if (Math.abs(dy) > COMBAT.tol * 2 * P) continue;
    if (best === null || fx < bd) { best = e; bd = fx; }
  }
  if (!best) return;
  const dy = best.y - p.y;
  const m = clamp(dy, -COMBAT.pullMax * P, COMBAT.pullMax * P);
  tryMove(s, 0, p.idx, p, 0, m, HERO_BODY.bw * P, HERO_BODY.bd * P, HERO_BODY.h * P, 0, true);
}

/** 사람이 맞음. 맞았으면 true (막음 · 무적이면 false) */
function hurtHero(s: GameState, p: Hero, dmg: number, fromX: number, o: { down?: boolean } = {}): boolean {
  if (!alive(p) || p.inv > 0 || s.freeze) return false;
  if (p.act === 'mega' || p.act === 'tele' || p.act === 'down' || p.act === 'getup' || p.act === 'dead') return false;
  const c = cdef(p);
  if (p.act === 'guard' && c.special.kind === 'guard' && p.guard >= c.special.up && sign(fromX - p.x) === p.dir) {
    emit(s, { t: 'block', p: p.idx });
    p.x -= p.dir * 6 * P;
    clampHero(s, p);
    return false;
  }
  if (p.act === 'cast' && p.actT < SPELL.windup) emit(s, { t: 'castCancel', p: p.idx });
  p.hp -= dmg;
  if (s.god && p.hp < 1) p.hp = 1;
  p.hits = s.tick - p.lastHitT <= COMBAT.heroHitChain ? p.hits + 1 : 1;
  p.lastHitT = s.tick;
  p.casting = -1;
  p.z = 0; p.vz = 0;
  const knock = o.down || p.hits >= COMBAT.heroHitsToDown;
  emit(s, { t: 'hurt', p: p.idx, dmg, down: knock || p.hp <= 0 });
  if (p.hp <= 0) {
    p.hp = 0;
    setAct(p, 'dead');
    p.mode = 'dead';
    emit(s, { t: 'die', p: p.idx });
    return true;
  }
  if (knock) {
    setAct(p, 'down');
    p.hits = 0;
    p.mvx = sign(p.x - fromX || 1) * 2 * P;
  } else {
    setAct(p, 'hurt');
    p.x += sign(p.x - fromX || 1) * 4 * P;
  }
  clampHero(s, p);
  return true;
}

// ---------------- 링 ----------------

function fixSel(p: Hero) {
  if (p.ring[p.sel] > 0) return;
  for (let k = 1; k <= RING_KINDS.length; k++) {
    const j = (p.sel + k) % RING_KINDS.length;
    if (p.ring[j] > 0) { p.sel = j; return; }
  }
}
function turnRing(p: Hero, d: 1 | -1) {
  for (let k = 1; k <= RING_KINDS.length; k++) {
    const j = (p.sel + d * k + RING_KINDS.length * 4) % RING_KINDS.length;
    if (p.ring[j] > 0) { p.sel = j; return; }
  }
}

// ---------------- 사람 한 틱 ----------------

function walkSpeed(p: Hero) {
  const c = cdef(p);
  return { vx: u10(c.walk10), vy: u10(c.walkY10) };
}

/** 입력 → 방향 (-1 · 0 · 1) */
const axisX = (inp: number) => ((inp & INPUT.RIGHT) ? 1 : 0) - ((inp & INPUT.LEFT) ? 1 : 0);
const axisY = (inp: number) => ((inp & INPUT.DOWN) ? 1 : 0) - ((inp & INPUT.UP) ? 1 : 0);

function startCombo(s: GameState, p: Hero, n: number) {
  const c = cdef(p);
  if (n === 0) p.comboHits = 0;
  setAct(p, 'atk');
  p.combo = n;
  p.queued = 0;
  pull(s, p, c.combo[n].reach);
  emit(s, { t: 'swing', p: p.idx, n });
}

function canMega(p: Hero) {
  const m = cdef(p).mega;
  return p.hp * 100 > p.maxHp * m.minPct;
}

function heroStep(s: GameState, p: Hero, inp: number) {
  const c = cdef(p);
  const edge = inp & ~p.prev;
  p.prev = inp;
  if (p.inv > 0) p.inv--;
  p.actT++;
  if (p.chainT < 999) p.chainT++;
  const bw = HERO_BODY.bw * P, bd = HERO_BODY.bd * P, hh = HERO_BODY.h * P;
  if (p.mode === 'dead') return;

  // 링 돌리기 (언제든)
  if (edge & INPUT.RING_NEXT) turnRing(p, 1);
  if (edge & INPUT.RING_PREV) turnRing(p, -1);

  const ax = axisX(inp), ay = axisY(inp);
  const sp = walkSpeed(p);
  if (edge & INPUT.ATTACK) p.atkEdge = s.tick;
  if (edge & INPUT.JUMP) p.jumpEdge = s.tick;
  // 메가크래시 = ⚔️ + ⤴️ 를 (거의) 같이 누름. ⚔️ 를 누르고 있다가 ⤴️ 만 누르면 올려치기
  const megaPress = (inp & INPUT.ATTACK) && (inp & INPUT.JUMP) && (edge & (INPUT.ATTACK | INPUT.JUMP)) && Math.abs(p.atkEdge - p.jumpEdge) <= MEGA_WINDOW;
  const grounded = !airborne(p);

  // 메가크래시: 굳어 있어도 나간다 (둘러싸였을 때 빠져나오기)
  if (megaPress && grounded && canMega(p) && (p.act === 'none' || p.act === 'atk' || p.act === 'hurt' || p.act === 'guard' || p.act === 'guardEnd' || p.act === 'land' || p.act === 'orb')) {
    p.hp = Math.max(1, p.hp - Math.max(1, pct(p.maxHp, c.mega.costPct)));
    setAct(p, 'mega');
    emit(s, { t: 'mega', p: p.idx });
    return;
  }

  // 공중 (점프 · 점프 공격 · 내려찍기)
  if (airborne(p) && (p.act === 'none' || p.act === 'jatk' || p.act === 'downAtk')) {
    if (p.act === 'none' && (edge & INPUT.ATTACK)) {
      if ((inp & INPUT.DOWN) && p.z > 30 * P) { setAct(p, 'downAtk'); p.vz = u10(JUMP.downV10); }
      else if (!p.jatkUsed) { setAct(p, 'jatk'); p.jatkUsed = 1; emit(s, { t: 'swing', p: p.idx, n: 3 }); }
    }
    if (p.act !== 'downAtk' && ax !== 0) { p.dir = ax > 0 ? 1 : -1; }
    if (p.act !== 'downAtk') tryMove(s, 0, p.idx, p, ax * sp.vx, ay * idiv(sp.vy, 2), bw, bd, hh, 0, true);
    if (p.act === 'jatk' && p.actT >= c.jumpAtk.from) swingHit(s, p, c.jumpAtk.reach, atkOf(p, c.jumpAtk.dmg), { kind: 'jatk' });
    p.vz -= G;
    p.z += p.vz;
    if (p.z <= 0) {
      p.z = 0; p.vz = 0; p.jatkUsed = 0;
      if (p.act === 'downAtk') {
        areaHit(s, p, p.x, p.y, c.downAtk.radius, atkOf(p, c.downAtk.dmg), { down: true, kind: 'downAtk' });
        setAct(p, 'land');
      } else setAct(p, 'none');
    }
    clampHero(s, p);
    return;
  }

  switch (p.act) {
    case 'atk': {
      const h = c.combo[p.combo];
      if (edge & INPUT.JUMP) { setAct(p, 'upper'); emit(s, { t: 'swing', p: p.idx, n: 4 }); pull(s, p, c.upper.reach); return; }
      if (edge & INPUT.ATTACK) p.queued = 1;
      if (p.actT === h.at) {
        const n = swingHit(s, p, h.reach, atkOf(p, h.dmg), { down: h.down, kind: `atk${p.combo + 1}` });
        if (n > 0) {
          p.comboHits |= 1 << p.combo;
          if (p.combo === 2 && p.comboHits === 7) p.score += SCORE.comboBonus;
        }
        tryMove(s, 0, p.idx, p, p.dir * h.step * P, 0, bw, bd, hh, 0, true);
      }
      if (p.actT >= h.len) {
        const more = p.queued || (inp & INPUT.ATTACK);
        p.chainT = 0;
        if (more && p.combo < 2) startCombo(s, p, p.combo + 1);
        else setAct(p, 'none');
      }
      return;
    }
    case 'upper':
      if (p.actT === c.upper.at) swingHit(s, p, c.upper.reach, atkOf(p, c.upper.dmg), { launch: true, kind: 'upper' });
      if (p.actT >= c.upper.len) { setAct(p, 'none'); p.combo = 2; p.chainT = 0; }
      return;
    case 'land':
      if (p.actT >= c.downAtk.recover) setAct(p, 'none');
      return;
    case 'dash': {
      if (edge & INPUT.ATTACK) { setAct(p, 'dashAtk'); emit(s, { t: 'swing', p: p.idx, n: 5 }); return; }
      if (edge & INPUT.JUMP) { setAct(p, 'slide'); return; }
      tryMove(s, 0, p.idx, p, p.mvx, p.mvy, bw, bd, hh, 0, true);
      clampHero(s, p);
      if (p.actT >= c.dash.len) setAct(p, 'none');
      return;
    }
    case 'tele': {
      if (p.actT === 6) {
        p.x += p.mvx;
        p.y = clamp(p.y + p.mvy, bd, DEPTH - bd);
        clampHero(s, p);
      }
      if (p.actT >= c.dash.len) { setAct(p, 'none'); p.inv = Math.max(p.inv, 6); }
      return;
    }
    case 'dashAtk': {
      const d = c.dashAtk;
      const v = idiv(u10(c.dash.speed10 || 50) * Math.max(0, d.len - p.actT), d.len);
      tryMove(s, 0, p.idx, p, p.dir * v, 0, bw, bd, hh, 0, true);
      if (p.actT >= d.at && p.actT <= d.until) swingHit(s, p, d.reach, atkOf(p, d.dmg), { down: true, kind: 'dashAtk' });
      clampHero(s, p);
      if (p.actT >= d.len) setAct(p, 'none');
      return;
    }
    case 'slide': {
      const d = c.slide;
      if (p.actT <= d.until) tryMove(s, 0, p.idx, p, p.dir * u10(d.speed10), 0, bw, bd, hh, 0, true);
      if (p.actT <= d.until) swingHit(s, p, d.reach, atkOf(p, d.dmg), { down: true, kind: 'slide' });
      clampHero(s, p);
      if (p.actT >= d.len) setAct(p, 'none');
      return;
    }
    case 'mega':
      if (p.actT === c.mega.at) areaHit(s, p, p.x, p.y, c.mega.radius, atkOf(p, c.mega.dmg), { down: true, kind: 'mega' });
      if (p.actT >= c.mega.len) { setAct(p, 'none'); p.inv = Math.max(p.inv, 10); }
      return;
    case 'guard': {
      const g = c.special.kind === 'guard' ? c.special : null;
      if (!g || !(inp & INPUT.SPECIAL)) { setAct(p, 'guardEnd'); return; }
      p.guard++;
      tryMove(s, 0, p.idx, p, idiv(ax * sp.vx * g.walkPct, 100), idiv(ay * sp.vy * g.walkPct, 100), bw, bd, hh, 0, true);
      clampHero(s, p);
      return;
    }
    case 'guardEnd':
      if (p.actT >= (c.special.kind === 'guard' ? c.special.down : 1)) setAct(p, 'none');
      return;
    case 'orb': {
      const o = c.special.kind === 'orb' ? c.special : null;
      if (!o) { setAct(p, 'none'); return; }
      if (p.actT === o.at && s.shots.length < LIMITS.shots) {
        s.shots.push({ id: s.nextId++, kind: 'orb', x: p.x + p.dir * 50 * P, y: p.y, z: 70 * P, vx: p.dir * o.speed * P, owner: p.idx, dmg: Math.max(1, idiv(atkOf(p, c.combo[0].dmg) + 1, 2)), life: 400 });
        emit(s, { t: 'orb', p: p.idx });
      }
      if (p.actT >= o.len) {
        if (inp & INPUT.SPECIAL) setAct(p, 'orb'); else setAct(p, 'none');
      }
      return;
    }
    case 'throw':
      if (p.actT === ITEMS.dagger.at && s.shots.length < LIMITS.shots) {
        s.shots.push({ id: s.nextId++, kind: 'dagger', x: p.x + p.dir * 40 * P, y: p.y, z: 70 * P, vx: p.dir * ITEMS.dagger.speed * P, owner: p.idx, dmg: atkOf(p, ITEMS.dagger.dmg), life: 400 });
        emit(s, { t: 'throw', p: p.idx });
      }
      if (p.actT >= ITEMS.dagger.throwLen) setAct(p, 'none');
      return;
    case 'drink':
      if (p.actT === 15) {
        const hp = Math.max(1, pct(p.maxHp, ITEMS.potion.healPct));
        p.hp = Math.min(p.maxHp, p.hp + hp);
        emit(s, { t: 'heal', p: p.idx, hp });
      }
      if (p.actT >= ITEMS.potion.len) setAct(p, 'none');
      return;
    case 'cast':
      if (p.actT === SPELL.windup) {
        const k = p.casting;
        if (k < 0 || s.freeze || s.spellLock > 0 || p.ring[k] <= 0) {
          // 같은 틱에 1P 가 먼저 멈췄다 등: 취소 (횟수는 그대로)
          emit(s, { t: 'castCancel', p: p.idx });
          p.casting = -1;
          setAct(p, 'none');
          return;
        }
        p.ring[k]--;
        s.freeze = { t: SPELL.freeze, p: p.idx, k };
        emit(s, { t: 'freeze', p: p.idx, k });
      }
      return;
    case 'castEnd':
      if (p.actT >= 14) setAct(p, 'none');
      return;
    case 'hurt':
      if (p.actT >= COMBAT.heroStun) setAct(p, 'none');
      return;
    case 'down':
      if (p.actT < 16) { tryMove(s, 0, p.idx, p, p.mvx, 0, bw, bd, hh, 0, false); clampHero(s, p); }
      if (p.actT >= COMBAT.downLen) setAct(p, 'getup');
      return;
    case 'getup':
      if (p.actT >= COMBAT.getupLen) { setAct(p, 'none'); p.inv = Math.max(p.inv, COMBAT.wakeInv); }
      return;
    case 'win':
      return;
    default:
      break;
  }

  // ---- 서 있음 (none) ----
  if (((edge | inp) & INPUT.ATTACK || p.queued) && !(edge & INPUT.JUMP)) {
    // 3타 뒤 누르고 있으면 잠깐 쉬었다가 1타부터 (연타도 같은 빠르기). 1·2타 뒤 곧 누르면 다음 타
    if (p.combo === 2 && p.chainT < c.comboRest) { if (edge & INPUT.ATTACK) p.queued = 1; }
    else {
      const next = p.combo >= 0 && p.combo < 2 && p.chainT <= 10 ? p.combo + 1 : 0;
      if (ax !== 0) p.dir = ax > 0 ? 1 : -1;
      startCombo(s, p, next);
      return;
    }
  }
  if (edge & INPUT.JUMP) {
    p.vz = u10(JUMP.v10);
    p.z = p.vz;
    p.jatkUsed = 0;
    emit(s, { t: 'jump', p: p.idx });
    tryMove(s, 0, p.idx, p, ax * sp.vx, 0, bw, bd, hh, 0, true);
    return;
  }
  if (edge & INPUT.DASH) {
    let dx = ax, dy = ay;
    if (dx === 0 && dy === 0) dx = p.dir;
    if (dx !== 0) p.dir = dx > 0 ? 1 : -1;
    if (c.dash.teleport) {
      setAct(p, 'tele');
      const dist = c.dash.dist * P;
      p.mvx = dx * dist;
      p.mvy = dy * idiv(dist, 2);
      p.inv = Math.max(p.inv, c.dash.len);
      emit(s, { t: 'dash', p: p.idx, tele: true });
    } else {
      setAct(p, 'dash');
      const v = u10(c.dash.speed10);
      p.mvx = dx * v;
      p.mvy = dy * idiv(v * 6, 10);
      emit(s, { t: 'dash', p: p.idx, tele: false });
    }
    return;
  }
  if (inp & INPUT.SPECIAL) {
    if (c.special.kind === 'guard') { setAct(p, 'guard'); p.guard = 0; return; }
    setAct(p, 'orb');
    return;
  }
  if (edge & INPUT.ITEM) {
    const k = p.sel;
    const kind = RING_KINDS[k];
    if (p.ring[k] > 0) {
      if (kind === 'dagger') { p.ring[k]--; setAct(p, 'throw'); fixSel(p); return; }
      if (kind === 'potion') { p.ring[k]--; setAct(p, 'drink'); fixSel(p); return; }
      if (isSpell(kind) && !s.freeze && s.spellLock === 0) {
        setAct(p, 'cast');
        p.casting = k;
        emit(s, { t: 'cast', p: p.idx, k });
        return;
      }
    }
  }
  // 걷기
  if (ax !== 0) p.dir = ax > 0 ? 1 : -1;
  // 막히면 그 방향은 멈춘다 (비스듬히 밀면 깊이 쪽으로는 움직여 돌아갈 수 있다)
  if (ax !== 0 || ay !== 0) tryMove(s, 0, p.idx, p, ax * sp.vx, ay * sp.vy, bw, bd, hh, 0, true);
  clampHero(s, p);
}

// ---------------- 주문 ----------------

function resolveSpell(s: GameState) {
  const f = s.freeze!;
  s.freeze = null;
  s.spellLock = SPELL.lockout;
  const p = s.players[f.p];
  const kind = RING_KINDS[f.k];
  p.casting = -1;
  setAct(p, 'castEnd');
  if (kind === 'arrow') {
    const bolts = SPELL.arrow.bolts + idiv(p.lv - 1, 3) * SPELL.arrow.boltsPer3Lv;
    // 앞쪽 (화면 안) 가까운 순으로, 모자라면 처음부터 다시 — 반드시 맞는 빛 화살
    const cands = s.enemies.filter((e) => enemyHittable(e) && onScreen(s, e.x) && (e.x - p.x) * p.dir >= -60 * P)
      .sort((a, b) => Math.abs(a.x - p.x) + Math.abs(a.y - p.y) - (Math.abs(b.x - p.x) + Math.abs(b.y - p.y)) || a.id - b.id);
    const targets: number[] = [];
    for (let i = 0; i < bolts && cands.length; i++) {
      const e = cands[i % cands.length];
      targets.push(e.id);
    }
    emit(s, { t: 'spell', p: p.idx, k: f.k, x: p.x, y: p.y, targets });
    for (const id of targets) {
      const e = s.enemies.find((q) => q.id === id);
      if (e && e.st !== 'dying') hitEnemy(s, p.idx, e, atkOf(p, SPELL.arrow.dmg), { kind: 'arrow', dir: e.x >= p.x ? 1 : -1 });
    }
  } else if (kind === 'fireball') {
    const fb = SPELL.fireball;
    const cx = clamp(p.x + p.dir * fb.ahead * P, s.camX + 60 * P, s.camX + VIEW_W - 60 * P);
    const targets: number[] = [];
    for (const e of s.enemies) {
      const d = edef(e);
      if (Math.abs(e.x - cx) <= fb.radius * P + d.bw * P && Math.abs(e.y - p.y) <= fb.depth * P + d.bd * P && enemyHittable(e)) targets.push(e.id);
    }
    emit(s, { t: 'spell', p: p.idx, k: f.k, x: cx, y: p.y, targets });
    for (const id of targets) {
      const e = s.enemies.find((q) => q.id === id)!;
      hitEnemy(s, p.idx, e, atkOf(p, fb.dmg), { down: true, kind: 'fireball', dir: e.x >= cx ? 1 : -1 });
    }
    // 사람이 낸 불은 사람을 다치게 하지 않는다 · 소품은 부서진다
    hitProps(s, p, (pr) => Math.abs(pr.x - cx) <= fb.radius * P && Math.abs(pr.y - p.y) <= fb.depth * P);
  }
}

// ---------------- 요괴 ----------------

function nearestHero(s: GameState, e: Enemy): Hero | null {
  let best: Hero | null = null;
  let bd = 0;
  for (const p of s.players) {
    if (!alive(p)) continue;
    const d = Math.abs(p.x - e.x) + Math.abs(p.y - e.y) * 2;
    if (!best || d < bd) { best = p; bd = d; }
  }
  return best;
}
function targetOf(s: GameState, e: Enemy): Hero | null {
  const t = s.players[e.target];
  if (t && alive(t)) return t;
  const n = nearestHero(s, e);
  if (n) e.target = n.idx;
  return n;
}

function enemyMove(s: GameState, e: Enemy, dx: number, dy: number, solid = true) {
  const d = edef(e);
  tryMove(s, 1, e.id, e, dx, dy, d.bw * P, d.bd * P, d.h * P, idiv(u10(d.walkY10), 2), solid && enemySolid(e));
}

/** 바라볼 방향이 바뀌면 돌아서는 시간 (모든 요괴 약 0.3초) */
function face(e: Enemy, want: number): boolean {
  if (want === 0 || want === e.dir) return true;
  e.st = 'turn';
  e.t = 0;
  return false;
}

function enemyStep(s: GameState, e: Enemy) {
  const d = edef(e);
  e.t++;
  if (e.cd > 0) e.cd--;
  if (isBoss(e)) { bossStep(s, e); return; }

  // 공중 · 넘어짐 · 쓰러짐
  if (e.st === 'air' || (e.st === 'dying' && e.z > 0)) {
    e.x += e.vx;
    e.vz -= G;
    e.z += e.vz;
    if (e.z <= 0) {
      e.z = 0; e.vz = 0; e.vx = 0;
      if (e.st === 'air') { e.st = 'down'; e.t = 0; }
    }
    return;
  }
  if (e.st === 'dying') {
    if (e.t < 10) e.x += e.vx;
    return;
  }
  if (e.st === 'down') { if (e.t >= COMBAT.enemyDown) { e.st = 'getup'; e.t = 0; } return; }
  if (e.st === 'getup') { if (e.t >= COMBAT.enemyGetup) { e.st = 'chase'; e.t = 0; e.alert = 1; } return; }
  if (e.st === 'hurt') { if (e.t >= d.stun) { e.st = 'chase'; e.t = 0; } return; }
  if (e.st === 'turn') { if (e.t >= COMBAT.turn) { e.dir = e.dir === 1 ? -1 : 1; e.st = 'chase'; e.t = 0; } return; }

  // 도깨비불 (보스가 부름): 천천히 따라와 닿으면 데미지, 시간이 다 되면 꺼짐
  if (e.kind === 'wisp') {
    e.life--;
    if (e.life <= 0) { e.st = 'dying'; e.t = 0; e.noReward = 1; return; }
    const h = targetOf(s, e);
    if (!h) return;
    e.x += sign(h.x - e.x) * u10(d.walk10);
    e.y += sign(h.y - e.y) * u10(d.walkY10);
    e.dir = h.x >= e.x ? 1 : -1;
    if (e.cd === 0 && Math.abs(h.x - e.x) <= d.atk.reach * P && Math.abs(h.y - e.y) <= COMBAT.tol * P && h.z < 60 * P) {
      if (hurtHero(s, h, d.atk.dmg, e.x)) e.cd = d.atk.cd;
    }
    return;
  }

  const speedX = u10(d.walk10), speedY = u10(d.walkY10);
  if (e.st === 'enter') {
    const dx = e.postX - e.x, dy = e.postY - e.y;
    enemyMove(s, e, clamp(dx, -speedX, speedX), clamp(dy, -speedY, speedY), false);
    if (dx !== 0) e.dir = dx > 0 ? 1 : -1;
    if (Math.abs(dx) <= speedX && Math.abs(dy) <= speedY) {
      e.st = e.alert ? 'chase' : 'idle';
      e.t = 0;
      if (e.kind === 'thrower') tip(s, 'thrower');
    }
    return;
  }

  if (e.st === 'wind') {
    if (e.t >= d.atk.wind) {
      e.st = 'recover';
      e.t = 0;
      e.cd = d.atk.cd;
      if (e.kind === 'thrower') {
        if (s.shots.length < LIMITS.shots) {
          s.shots.push({ id: s.nextId++, kind: 'rock', x: e.x + e.dir * 30 * P, y: e.y, z: ROCK.z * P, vx: e.dir * ROCK.speed * P, owner: -1, dmg: d.atk.dmg, life: ROCK.life });
          emit(s, { t: 'rock', e: e.id });
        }
      } else {
        for (const p of s.players) {
          if (!alive(p)) continue;
          const fx = (p.x - e.x) * e.dir;
          if (fx >= -8 * P && fx <= d.atk.reach * P + HERO_BODY.bw * P && Math.abs(p.y - e.y) <= COMBAT.tol * P + HERO_BODY.bd * P && p.z < 56 * P) hurtHero(s, p, d.atk.dmg, e.x);
        }
      }
    }
    return;
  }
  if (e.st === 'recover') { if (e.t >= d.atk.recover) { e.st = 'chase'; e.t = 0; } return; }

  // 알아보기: 범위 안에 사람이 오면 (화면 안에서), 또는 맞으면 (hitEnemy)
  if (!e.alert) {
    for (const p of s.players) if (alive(p) && Math.abs(p.x - e.x) <= d.aggro * P && Math.abs(p.y - e.y) <= 120 * P && onScreen(s, e.x)) e.alert = 1;
  }
  if (!e.alert) {
    // 서성이기: 나온 자리 둘레를 천천히
    const side = idiv(s.tick + e.id * 37, 150) % 2 === 0 ? 1 : -1;
    const wantX = e.postX + side * 30 * P;
    const dx = wantX - e.x;
    if (Math.abs(dx) > speedX) { const want = sign(dx); if (face(e, want)) enemyMove(s, e, want * idiv(speedX, 2), 0); }
    return;
  }

  const h = targetOf(s, e);
  if (!h) return;
  e.st = 'chase';
  const side = e.x >= h.x ? 1 : -1;
  const wantDir = h.x >= e.x ? 1 : -1;
  const ready = onScreen(s, e.x, 20 * P);
  if (e.kind === 'thrower') {
    const dist = Math.abs(h.x - e.x);
    const dy = h.y - e.y;
    let mx = 0;
    if (dist < 150 * P) mx = side * speedX;
    else if (dist > 330 * P) mx = -side * speedX;
    // 화면 밖이면 안으로
    if (e.x < s.camX + 40 * P) mx = speedX; else if (e.x > s.camX + VIEW_W - 40 * P) mx = -speedX;
    const my = Math.abs(dy) > 6 * P ? sign(dy) * speedY : 0;
    if (!face(e, wantDir)) return;
    if (mx !== 0 || my !== 0) enemyMove(s, e, mx, my);
    if (e.cd === 0 && ready && Math.abs(dy) <= COMBAT.tol * P && dist >= 110 * P && dist <= d.atk.reach * P) { e.st = 'wind'; e.t = 0; }
    return;
  }
  // 졸개: 사람 옆 (닿는 거리 조금 안쪽) 으로
  const wantX = h.x + side * (d.atk.reach - 18) * P;
  let dx = wantX - e.x;
  const dy = h.y - e.y;
  if (!onScreen(s, e.x, 10 * P)) dx = e.x < s.camX ? speedX * 4 : -speedX * 4;
  const mx = Math.abs(dx) > 4 * P ? sign(dx) * speedX : 0;
  const my = Math.abs(dy) > 4 * P ? sign(dy) * speedY : 0;
  if (!face(e, wantDir)) return;
  if (mx !== 0 || my !== 0) enemyMove(s, e, mx, my);
  const fx = (h.x - e.x) * e.dir;
  if (e.cd === 0 && ready && fx > 0 && fx <= d.atk.reach * P + HERO_BODY.bw * P && Math.abs(dy) <= COMBAT.tol * P) { e.st = 'wind'; e.t = 0; }
}

// ---------------- 보스 (1장 큰 도깨비불) ----------------

function bossStep(s: GameState, e: Enemy) {
  const d = edef(e);
  if (e.stagCd > 0 && e.st !== 'bStag') e.stagCd--;
  const h = targetOf(s, e);
  const half = e.hp * 2 <= e.maxHp;
  const minX = s.camX + (d.bw + 30) * P, maxX = s.camX + VIEW_W - (d.bw + 30) * P;
  switch (e.st) {
    case 'dying':
      return;
    case 'bStag':
      if (e.t >= BOSS1.staggerLen) { e.st = 'chase'; e.t = 0; e.stagCd = BOSS1.staggerCd; }
      return;
    case 'bWarn':
      if (e.t >= BOSS1.chargeWarn) { e.st = 'bCharge'; e.t = 0; e.aimX = 0; }
      return;
    case 'bCharge': {
      e.x += e.dir * BOSS1.chargeSpeed * P;
      for (const p of s.players) {
        const bit = 1 << p.idx;
        if (e.aimX & bit || !alive(p)) continue;
        if (Math.abs(p.x - e.x) <= (d.bw + HERO_BODY.bw) * P && Math.abs(p.y - e.y) <= (d.bd + HERO_BODY.bd) * P && p.z < 70 * P) {
          if (hurtHero(s, p, BOSS1.chargeDmg, e.x - e.dir * 40 * P, { down: true })) e.aimX |= bit;
        }
      }
      if ((e.dir > 0 && e.x >= maxX) || (e.dir < 0 && e.x <= minX)) {
        e.x = clamp(e.x, minX, maxX);
        if (e.left > 0) { e.left--; e.dir = e.dir > 0 ? -1 : 1; e.st = 'bWarn'; e.t = 30; emit(s, { t: 'bossWarn', kind: 'charge' }); if (h) e.y = clamp(e.y + clamp(h.y - e.y, -20 * P, 20 * P), d.bd * P, DEPTH - d.bd * P); }
        else { e.st = 'bGap'; e.t = 0; e.left = BOSS1.chargeGap; }
      }
      return;
    }
    case 'bUp':
      e.z = e.t * 14 * P;
      if (e.t >= BOSS1.slamUp) { e.st = 'bAir'; e.t = 0; }
      return;
    case 'bAir':
      e.x = e.aimX; e.y = e.aimY;
      e.z = Math.max(0, (BOSS1.slamWarn - e.t) * 5 * P);
      if (e.t >= BOSS1.slamWarn) {
        e.z = 0;
        emit(s, { t: 'bossSlam', x: e.x, y: e.y });
        const r = BOSS1.slamRadius * P, ry = idiv(r * 45, 100);
        for (const p of s.players) {
          if (!alive(p) || p.z > 40 * P) continue;
          if (Math.abs(p.x - e.x) <= r && Math.abs(p.y - e.y) <= ry) hurtHero(s, p, BOSS1.slamDmg, e.x, { down: true });
        }
        e.st = 'bGap'; e.t = 0; e.left = BOSS1.slamGap;
      }
      return;
    case 'bGap':
      if (e.t >= e.left) { e.st = 'chase'; e.t = 0; e.left = 0; }
      return;
    case 'bSummon':
      if (e.t === 24) {
        emit(s, { t: 'summon' });
        for (let i = 0; i < BOSS1.summonN; i++) {
          if (s.enemies.length >= LIMITS.enemies) break;
          const w = newEnemy(s, 'wisp', clamp(e.x + (i - 1) * 90 * P, s.camX + 40 * P, s.camX + VIEW_W - 40 * P), laneY(i * 2), 1);
          w.st = 'chase'; w.life = BOSS1.wispLife; w.noReward = 1; w.z = 40 * P;
          s.enemies.push(w);
        }
      }
      if (e.t >= 50) { e.st = 'chase'; e.t = 0; }
      return;
    default:
      break;
  }
  // 걷기 → 패턴
  if (!h) return;
  e.st = 'chase';
  const dy = h.y - e.y;
  const wantX = h.x + (e.x >= h.x ? 1 : -1) * 200 * P;
  const dx = clamp(wantX, minX, maxX) - e.x;
  e.x += Math.abs(dx) > 4 * P ? sign(dx) * u10(d.walk10) : 0;
  e.y = clamp(e.y + (Math.abs(dy) > 4 * P ? sign(dy) * u10(d.walkY10) : 0), d.bd * P, DEPTH - d.bd * P);
  e.dir = h.x >= e.x ? 1 : -1;
  if (e.t < BOSS1.idle) return;
  e.t = 0;
  e.pat++;
  const wisps = s.enemies.some((q) => q.kind === 'wisp' && q.st !== 'dying');
  if (half && e.summons < BOSS1.summonTimes && !wisps && e.pat % 3 === 0) {
    e.summons++;
    e.st = 'bSummon';
    return;
  }
  if (e.pat % 2 === 1) {
    e.st = 'bWarn';
    e.left = half ? 1 : 0;
    emit(s, { t: 'bossWarn', kind: 'charge' });
  } else {
    e.st = 'bUp';
    e.aimX = clamp(h.x, minX, maxX);
    e.aimY = clamp(h.y, d.bd * P, DEPTH - d.bd * P);
    emit(s, { t: 'bossWarn', kind: 'slam' });
  }
}

// ---------------- 투사체 · 떨어진 것 ----------------

function shotStep(s: GameState) {
  const tolShot = idiv(COMBAT.tol * COMBAT.tolShotPct, 100) * P;
  for (const o of s.shots) {
    o.x += o.vx;
    o.life--;
    if (o.owner < 0) {
      for (const p of s.players) {
        if (!alive(p)) continue;
        if (Math.abs(p.x - o.x) <= (HERO_BODY.bw + 6) * P && Math.abs(p.y - o.y) <= tolShot && p.z < o.z + ROCK.h * P) {
          if (hurtHero(s, p, o.dmg, o.x - o.vx * 4) || p.act === 'guard') { o.life = 0; break; }
        }
      }
    } else {
      const p = s.players[o.owner];
      for (const e of s.enemies) {
        const d = edef(e);
        if (!enemyHittable(e) || Math.abs(e.x - o.x) > (d.bw + 10) * P || Math.abs(e.y - o.y) > tolShot + idiv(d.bd * P, 2) || e.z > o.z + 20 * P) continue;
        const dir: 1 | -1 = o.vx >= 0 ? 1 : -1;
        if (hitEnemy(s, o.owner, e, o.dmg, { kind: o.kind, stun: o.kind !== 'orb', dir })) { o.life = 0; break; }
      }
      if (o.life > 0 && p) {
        for (const pr of s.props) {
          if (pr.broken || Math.abs(pr.x - o.x) > PROP_BODY[pr.kind].bw * P || Math.abs(pr.y - o.y) > tolShot) continue;
          pr.hp--; pr.hitT = s.tick; o.life = 0;
          if (pr.hp <= 0) breakProp(s, pr);
          break;
        }
      }
    }
    // 화면 끝까지 날아간다
    if (o.x < s.camX - 20 * P || o.x > s.camX + VIEW_W + 20 * P) o.life = 0;
  }
  s.shots = s.shots.filter((o) => o.life > 0);
}

function dropStep(s: GameState) {
  for (const d of s.drops) {
    if (d.z > 0 || d.vz > 0) { d.vz -= G; d.z = Math.max(0, d.z + d.vz); if (d.z === 0) d.vz = 0; }
    if (d.life > 0) { d.life--; if (d.life === 0) d.value = -1; }
    if (d.value < 0) continue;
    for (const p of s.players) {
      if (!alive(p) || p.z > 30 * P || Math.abs(p.x - d.x) > DROPS.pickX * P || Math.abs(p.y - d.y) > DROPS.pickY * P) continue;
      if (d.kind === 'food' && p.hp >= p.maxHp) continue;
      pick(s, p, d.kind, d.value);
      d.value = -1;
      break;
    }
  }
  s.drops = s.drops.filter((d) => d.value >= 0);
}

function pick(s: GameState, p: Hero, kind: DropKind, value: number) {
  emit(s, { t: 'pick', p: p.idx, kind, value });
  if (kind === 'gold' || kind === 'gem') {
    // 금화 · 보석은 둘 다 똑같이
    for (const q of s.players) q.gold += value;
    p.score += kind === 'gem' ? SCORE.gem : value * SCORE.gold;
  } else if (kind === 'food') {
    p.hp = Math.min(p.maxHp, p.hp + value);
  } else {
    const k = RING_KINDS.indexOf(kind);
    const had = p.ring[p.sel] > 0;
    p.ring[k] += value;
    if (!had) p.sel = k;
    tip(s, 'ring');
  }
}

// ---------------- 무리 · 화면 · 구간 ----------------

const LANE_ORDER = [2, 3, 1, 4, 0];

function newEnemy(s: GameState, kind: EnemyKind, x: number, y: number, alert: number): Enemy {
  const d = ENEMIES[kind];
  const hp = activeCount(s) >= 2 ? idiv(d.hp * 3, 2) : d.hp;
  return {
    id: s.nextId++, kind, x, y, z: 0, vz: 0, vx: 0, dir: -1, hp, maxHp: hp, st: 'enter', t: 0, cd: 30, alert, target: 0, postX: x, postY: y,
    juggle: 0, hitT: -1, stagAcc: 0, stagCd: 0, aimX: 0, aimY: 0, pat: 0, left: 0, summons: 0, life: 0, noReward: 0,
  };
}

function spawnWave(s: GameState, w: WaveDef) {
  const duo = activeCount(s) >= 2;
  const L = s.camX, R = s.camX + VIEW_W;
  let k = 0;
  for (const g of w.spawn) {
    const n = duo ? idiv(g.n * 13 + 9, 10) : g.n;
    for (let i = 0; i < n; i++, k++) {
      const lane = LANE_ORDER[k % LANE_ORDER.length];
      let x: number, y: number, postX: number, postY: number, delay = i * 24;
      const right = g.from === 'right' || g.from === 'back' || (g.from === 'sides' && i % 2 === 0);
      if (g.from === 'door') {
        x = R - 300 * P; y = laneY(0); postX = R - (300 + 70 * i) * P; postY = laneY(1 + (i % 4)); delay = i * 36;
      } else if (g.from === 'back') {
        x = R + (60 + i * 70) * P; y = laneY(0); postX = R - (230 + i * 120) * P; postY = laneY(0);
      } else if (right) {
        const j = g.from === 'sides' ? idiv(i, 2) : i;
        x = R + (60 + j * 70) * P; y = laneY(lane); postX = R - (150 + j * 170) * P; postY = laneY(lane);
      } else {
        const j = g.from === 'sides' ? idiv(i, 2) : i;
        x = L - (60 + j * 70) * P; y = laneY(lane); postX = L + (150 + j * 170) * P; postY = laneY(lane);
      }
      s.spawns.push({ kind: g.e, x, y, postX, postY, delay, alert: w.alert ? 1 : 0 });
    }
  }
}

function spawnStep(s: GameState) {
  if (!s.spawns.length) return;
  const keep = [];
  for (const sp of s.spawns) {
    if (sp.delay > 0) { sp.delay--; keep.push(sp); continue; }
    if (s.enemies.length >= LIMITS.enemies) { keep.push(sp); continue; }
    const e = newEnemy(s, sp.kind, sp.x, sp.y, sp.alert);
    e.postX = sp.postX; e.postY = sp.postY;
    e.dir = sp.postX >= sp.x ? 1 : -1;
    s.enemies.push(e);
  }
  s.spawns = keep;
}

function leadX(s: GameState): number {
  let x = NONE;
  for (const p of s.players) if (alive(p) && p.x > x) x = p.x;
  return x;
}

function sectionStep(s: GameState) {
  const ch = chapterOf(s);
  if (s.bossRoom) return;
  const sec: SectionDef | undefined = ch.sections[s.section];
  if (!sec) return;
  const x0 = sectionStart(ch, s.section);
  const lx = leadX(s);
  if (lx === NONE) return;
  const last = s.section === ch.sections.length - 1;

  if (s.lock) {
    const live = s.enemies.some((e) => e.st !== 'dying');
    // 20초 동안 아무 요괴도 안 맞으면 남은 요괴가 모두 알아본다
    s.noHit++;
    if (s.noHit >= COMBAT.wakeAll) for (const e of s.enemies) e.alert = 1;
    const w = sec.waves[s.wave];
    if (w?.tip === 'mega' && live) {
      for (const p of s.players) {
        if (!alive(p)) continue;
        let near = 0;
        for (const e of s.enemies) if (e.alert && e.st !== 'dying' && Math.abs(e.x - p.x) <= 170 * P && Math.abs(e.y - p.y) <= 60 * P) near++;
        if (near >= 3) tip(s, 'mega');
      }
    }
    if (!live && s.spawns.length === 0) {
      s.lock = 0;
      s.noHit = 0;
      s.wave++;
      s.go = 1;
      emit(s, { t: 'go' });
      if (w?.after === 'special') tip(s, 'special');
      if (s.wave >= sec.waves.length && !last) {
        s.section++;
        s.wave = 0;
        emit(s, { t: 'section', section: s.section });
      }
    }
    return;
  }
  // 다음 무리
  const w = sec.waves[s.wave];
  if (w && lx >= x0 + w.at * P) {
    s.lock = 1;
    s.go = 0;
    s.noHit = 0;
    spawnWave(s, w);
    emit(s, { t: 'wave', section: s.section, wave: s.wave });
    if (w.tip && w.tip !== 'mega') tip(s, w.tip as (typeof TIP_IDS)[number]);
    return;
  }
  // 부서지는 것 팁
  if (!(s.tips & (1 << TIP_IDS.indexOf('break')))) {
    for (const pr of s.props) if (!pr.broken && pr.x - lx <= 240 * P && pr.x - lx >= -40 * P) { tip(s, 'break'); break; }
  }
  // 출구
  if (last && s.wave >= sec.waves.length) {
    const end = x0 + sec.length * P;
    if (sec.exitTip && lx >= end - 520 * P) tip(s, 'exit');
    if (s.players.every((p) => !alive(p) || p.x >= end - 110 * P)) { s.phase = 'door'; s.phaseT = 0; s.go = 0; }
  }
}

function cameraStep(s: GameState) {
  if (s.lock || s.bossRoom) return;
  const ch = chapterOf(s);
  const heroes = s.players.filter(alive);
  if (!heroes.length) return;
  let want: number;
  if (heroes.length === 1) want = heroes[0].x - idiv(VIEW_W * 42, 100);
  else {
    want = idiv(heroes[0].x + heroes[1].x, 2) - idiv(VIEW_W, 2);
    // 뒤에 있는 사람이 화면 밖으로 밀려나지 않게
    want = Math.min(want, Math.min(heroes[0].x, heroes[1].x) - EDGE);
  }
  const sec = ch.sections[s.section];
  const max = sectionStart(ch, s.section) + (sec ? sec.length * P : 0) - VIEW_W;
  if (want > s.camX) s.camX = Math.min(want, Math.max(s.camX, max));
  if (s.go && s.camX > 0) {
    // 다음 무리 쪽으로 걸어가면 GO 가 꺼진다
    const w = sec?.waves[s.wave];
    if (w && leadX(s) >= sectionStart(ch, s.section) + (w.at - 260) * P) s.go = 0;
  }
}

function enterBoss(s: GameState) {
  const ch = chapterOf(s);
  const x0 = bossStart(ch);
  s.bossRoom = 1;
  s.section = ch.sections.length;
  s.camX = x0;
  s.lock = 1;
  s.go = 0;
  s.enemies = [];
  s.shots = [];
  s.drops = [];
  s.spawns = [];
  s.noHit = 0;
  s.players.forEach((p, i) => {
    p.x = x0 + (150 + i * 60) * P;
    p.y = laneY(s.players.length === 2 ? 1 + i * 2 : 2);
    p.z = 0; p.vz = 0;
    p.dir = 1;
    if (p.mode === 'play') setAct(p, 'none');
  });
  const b = newEnemy(s, ch.boss.e, x0 + 720 * P, laneY(2), 1);
  b.st = 'chase';
  b.t = 0;
  b.dir = -1;
  b.cd = 0;
  s.enemies.push(b);
  emit(s, { t: 'boss' });
}

function clearChapter(s: GameState) {
  const ch = chapterOf(s);
  s.phase = 'clear';
  s.phaseT = 0;
  const left = ch.targetSec - idiv(s.chapterT, 60);
  for (const p of s.players) {
    p.score += SCORE.chapterClear;
    if (left > 0) p.score += left * SCORE.timePerSec;
    if (s.continuesUsed === 0) p.score += SCORE.noContinue;
    if (p.mode === 'play') setAct(p, 'win');
  }
  emit(s, { t: 'clear' });
}

// ---------------- 한 틱 ----------------

/** 명령 하나 적용 (이 틱의 step 앞) */
function applyCommand(s: GameState, c: Command) {
  const p = s.players[c.p];
  if (!p) return;
  if (c.kind === 'ring') {
    if (c.value >= 0 && c.value < RING_KINDS.length && p.ring[c.value] > 0) p.sel = c.value;
  } else if (c.kind === 'skip') {
    if (s.phase === 'intro') { s.phase = 'play'; s.phaseT = 0; }
  } else if (c.kind === 'continue') {
    if (p.mode !== 'dead' || (s.phase !== 'dead' && s.phase !== 'play')) return;
    if (c.value === 1 && s.continues > 0) {
      s.continues--;
      s.continuesUsed++;
      p.mode = 'play';
      p.hp = p.maxHp;
      p.score = 0;
      p.hits = 0;
      setAct(p, 'getup');
      p.inv = LIVES.reviveInv;
      // 화면이 이미 지나갔으면 친구 옆 (둘이 하기)
      clampHero(s, p);
      if (s.phase === 'dead') { s.phase = 'play'; s.phaseT = 0; }
      emit(s, { t: 'continue', p: p.idx });
    } else if (c.value === 0 && s.phase === 'dead') {
      s.phase = 'over';
      s.phaseT = 0;
      emit(s, { t: 'over' });
    }
  }
}

/**
 * 한 틱. inputs = [1P, 2P?] (사람 수만큼), commands = 이 틱에 적용할 명령 (부르는 쪽이 tick 을 맞춰 준다).
 */
export function step(s: GameState, inputs: readonly number[], commands: readonly Command[] = []): GameState {
  s.events = [];
  for (const c of commands) applyCommand(s, c);
  s.phaseT++;

  if (s.phase === 'over' || s.phase === 'clear') { s.tick++; return s; }
  if (s.phase === 'intro') {
    let go = s.phaseT >= 600;
    s.players.forEach((p, i) => {
      const inp = inputs[i] ?? 0;
      if (inp & ~p.prev & (INPUT.ATTACK | INPUT.JUMP)) go = true;
      p.prev = inp;
    });
    if (go) { s.phase = 'play'; s.phaseT = 0; }
    s.tick++;
    return s;
  }
  if (s.phase === 'dead') { s.tick++; return s; }
  if (s.freeze) {
    // 화면 멈춤: 모두 멈춘다 (입력은 기록되지만 쓰지 않음 — 누르고 있던 것은 풀릴 때 그대로)
    s.freeze.t--;
    if (s.freeze.t <= 0) resolveSpell(s);
    s.tick++;
    finishTick(s);
    return s;
  }
  if (s.phase === 'door') {
    if (s.phaseT >= 45) { enterBoss(s); s.phase = 'play'; s.phaseT = 0; }
    s.tick++;
    return s;
  }

  // play
  s.chapterT++;
  if (s.spellLock > 0) s.spellLock--;
  s.players.forEach((p, i) => heroStep(s, p, inputs[i] ?? 0));
  for (const e of s.enemies) enemyStep(s, e);
  // 쓰러진 요괴 치우기 · 보스가 쓰러지면 클리어
  let bossGone = false;
  s.enemies = s.enemies.filter((e) => {
    if (e.st !== 'dying') return true;
    const len = isBoss(e) ? 120 : 40;
    if (e.t < len) return true;
    if (isBoss(e)) bossGone = true;
    return false;
  });
  spawnStep(s);
  shotStep(s);
  separate(s);
  dropStep(s);
  sectionStep(s);
  cameraStep(s);
  for (const p of s.players) if (p.mode === 'play') clampHero(s, p);
  if (bossGone) {
    // 남은 도깨비불도 꺼진다
    for (const e of s.enemies) if (e.st !== 'dying') { e.st = 'dying'; e.t = 0; e.noReward = 1; }
    clearChapter(s);
  }
  // 모두 쓰러짐 → 이어하기를 기다림 (혼자: 게임이 멈춤) · 없으면 게임오버
  if (s.phase === 'play' && s.players.every((p) => p.mode === 'dead' && p.actT >= LIVES.deathFall)) {
    if (s.continues > 0) s.phase = 'dead'; else { s.phase = 'over'; emit(s, { t: 'over' }); }
    s.phaseT = 0;
  }
  s.tick++;
  finishTick(s);
  return s;
}

function finishTick(s: GameState) {
  let total = 0;
  for (const p of s.players) total += p.score;
  if (total > s.best) s.best = total;
}
