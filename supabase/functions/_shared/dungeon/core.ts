/**
 * 엔진 공용 조각: 몸 칸 · 맞히기 · 맞기 · 떨어진 것 · 경험치 · 장비 · 주문 횟수.
 * hero.ts · foes.ts · magic.ts · stage.ts · flow.ts 가 같이 쓴다 (이 파일은 그쪽을 import 하지 않는다 — 순환 없음).
 */
import {
  ACC, BOSSES, CLASSES, EASE, FOE, COMBAT, HIT_W, DEPTH, DEPTH_PX, DROPS, EDGE, ENEMIES, EQUIP, GIMMICK, HERO_BODY, ITEMS, JUMP, PACE, LIMITS, LIVES, MAGIC_RINGS, MAX_LV,
  P, PERKS, RING_KINDS, SCREEN_W, SCORE, SPELL, SPELLS, clamp, idiv, isMagicRing, isSpell, laneIn, levelOf, pct, ringIndex, ringItemOf, sign,
  type BossDef, type BossPhase, type ClassDef, type EnemyDef, type EnemyKind, type RingKind, type SpellId,
} from './config.ts';
import { randInt } from './rng.ts';
import { chapterById } from './chapters/index.ts';
import type { ChapterDef, SectionDef } from './chapters/types.ts';
import type { DropKind, Enemy, GameEvent, GameState, Hero, HeroAct, Prop } from './types.ts';

/** 화면 폭 (단위) */
export const VIEW_W = SCREEN_W * P;
export const NONE = -2147483647;
export const u10 = (v10: number) => idiv(v10 * P, 10);
export const G = u10(JUMP.g10);
/** 걷는 빠르기 (px/틱 × 10 → 단위, PACE.walkPct 적용) */
export const walk10 = (v10: number) => idiv(u10(v10) * PACE.walkPct, 100);
/** 지금 자리의 중력 (달나라 낮은 중력: 구간 gravityPct · 보스방 bossGravityPct) */
export function gOf(s: GameState): number {
  const ch = chapterById(s.region);
  const g = s.bossRoom ? ch.bossGravityPct : ch.sections[s.section]?.gravityPct;
  return g ? Math.max(1, idiv(G * g, 100)) : G;
}

export const chapterOf = (s: GameState): ChapterDef => chapterById(s.region);
export const cdef = (p: Hero): ClassDef => CLASSES[p.cls];
export const edef = (e: Enemy): EnemyDef => ENEMIES[e.kind];
/** 맞는 반 폭 (px): 그림 몸통에 맞춘 HIT_W (없으면 몸 폭 bw). 갈라진 작은 진흙은 그림이 0.6 배라 폭도 줄인다 */
export function hitW(e: Enemy): number {
  const d = ENEMIES[e.kind];
  const w = HIT_W[e.kind] ?? d.bw;
  return e.kind === 'slime' && e.maxHp * 2 < d.hp ? Math.max(d.bw, idiv(w * 6, 10)) : Math.max(d.bw, w);
}
export const bdef = (e: Enemy): BossDef | undefined => BOSSES[e.kind];
export const isBoss = (e: Enemy) => !!BOSSES[e.kind];
export const emit = (s: GameState, e: GameEvent) => { s.events.push(e); };
export const onScreen = (s: GameState, x: number, margin = 0) => x >= s.camX + margin && x <= s.camX + VIEW_W - margin;
/** 살아 있음 (쓰러지지 않음 · 나가지 않음) */
export const alive = (p: Hero) => p.mode === 'play';
/** 길(main)에서 싸우는 중 — 요괴가 노리고 카메라가 따라가는 사람 */
export const active = (p: Hero) => p.mode === 'play' && p.where === 'main';
export const activeCount = (s: GameState) => { let n = 0; for (const p of s.players) if (active(p)) n++; return n; };
/** 둘이 하기 규칙 (두 사람이 아직 판에 있음 — 한 명이 나가면 혼자 규칙) */
export const duoNow = (s: GameState) => s.players.length === 2 && s.players[0].mode !== 'gone' && s.players[1].mode !== 'gone';
export const airborne = (p: Hero) => p.z > 0 || p.vz > 0;

export function setAct(p: Hero, act: HeroAct) {
  if (act !== 'none') p.queued = 0;
  p.act = act;
  p.actT = 0;
  p.hitIds.length = 0;
}

/** 팁 (장마다 한 번 — 글이 장마다 다르다: 보스 공략 · 석상 · 승강대 …, 규칙 11) — 글은 장 데이터 tips, 없는 id 는 화면이 무시 */
export function tip(s: GameState, id: string) {
  const key = `${s.region}:${id}`;
  if (s.tips.includes(key)) return;
  s.tips.push(key);
  emit(s, { t: 'tip', id });
}

// ---------------- 구간 기하 ----------------

/** 구간 i 의 시작 x (단위). i = 구간 수 → 보스방 시작 */
export function sectionStart(ch: ChapterDef, i: number): number {
  let x = 0;
  for (let k = 0; k < i && k < ch.sections.length; k++) x += ch.sections[k].length * P;
  return x;
}
export const bossStart = (ch: ChapterDef) => sectionStart(ch, ch.sections.length);
/** x 가 있는 구간 번호 (보스방이면 구간 수) */
export function sectionIndexAt(ch: ChapterDef, x: number): number {
  let x0 = 0;
  for (let i = 0; i < ch.sections.length; i++) {
    x0 += ch.sections[i].length * P;
    if (x < x0) return i;
  }
  return ch.sections.length;
}
/** x 에서 걷는 폭 (px) */
export function depthAt(s: GameState, x: number): number {
  const ch = chapterOf(s);
  const i = sectionIndexAt(ch, x);
  return i >= ch.sections.length ? ch.bossDepth ?? DEPTH_PX : ch.sections[i].depth ?? DEPTH_PX;
}
/** x 에서 깊이 최소 (단위, 좁은 구간은 뒤쪽이 막힘) */
export const yMinAt = (s: GameState, x: number) => (DEPTH_PX - Math.min(DEPTH_PX, depthAt(s, x))) * P;
/** 구간 sec 의 줄 번호 → 깊이 */
export function laneOf(ch: ChapterDef, sec: number, lane: number): number {
  const d = sec >= ch.sections.length ? ch.bossDepth ?? DEPTH_PX : ch.sections[sec].depth ?? DEPTH_PX;
  return laneIn(lane, d);
}
export const sectionDef = (s: GameState): SectionDef | undefined => chapterOf(s).sections[s.section];

/** 석상 칸 → 자리 (단위) */
export function statuePos(s: GameState, st: { sec: number; c: number; r: number }): { x: number; y: number } {
  const ch = chapterOf(s);
  const pz = ch.sections[st.sec]?.puzzle;
  const x0 = sectionStart(ch, st.sec) + ((pz?.x ?? 0) + st.c * GIMMICK.cell + idiv(GIMMICK.cell, 2)) * P;
  return { x: x0, y: laneOf(ch, st.sec, st.r) };
}

// ---------------- 몸 칸 ----------------

/** 지금 몸 칸이 있는 사람 (누워 있음 · 순간 이동 · 구르기 · 쓰러짐은 지나감) */
export const heroSolid = (p: Hero) =>
  active(p) && p.act !== 'tele' && p.act !== 'down' && p.act !== 'dead' && p.act !== 'grabbed' && !(p.act === 'slide' && cdef(p).slide.roll);
export const enemySolid = (e: Enemy) =>
  !edef(e).ghost && e.st !== 'down' && e.st !== 'dying' && e.st !== 'air' && e.st !== 'enter' && e.st !== 'bUp' && e.st !== 'bAir' && e.st !== 'flee' &&
  !(e.st === 'bBlink' && e.aimX === 1);

/** 소품 몸 칸 반 폭 (px). 0 = 몸 칸 없음 */
export const PROP_BODY: Record<Prop['kind'], { bw: number; bd: number; h: number }> = {
  sack: { bw: 26, bd: 10, h: 90 }, chest: { bw: 30, bd: 11, h: 70 }, jar: { bw: 24, bd: 10, h: 80 }, cart: { bw: 44, bd: 13, h: 90 },
  hay: { bw: 34, bd: 12, h: 90 }, barrel: { bw: 22, bd: 10, h: 80 }, well: { bw: 46, bd: 16, h: 110 }, fence: { bw: 60, bd: 6, h: 70 },
  gate: { bw: 30, bd: 40, h: 160 }, bell: { bw: 16, bd: 8, h: 110 }, fireStatue: { bw: 24, bd: 11, h: 130 },
};
/** 맞히면 부서지는 소품 · 치면 반응하는 소품 */
export const propBreakable = (pr: Prop) => pr.hp > 0;

/**
 * (x, y) 에 몸(bw, bd 반 폭, 높이 z · 키 h) 을 두면 막는 것의 깊이 y (없으면 NONE).
 * selfKind 0 = 사람 (self = idx), 1 = 요괴 (self = id). 이미 겹쳐 있던 것에서 멀어지는 움직임은 막지 않는다.
 */
export function blocker(s: GameState, selfKind: 0 | 1, self: number, x: number, y: number, z: number, bw: number, bd: number, h: number, ox = x, oy = y): number {
  // 숨은 방 안의 사람은 길의 것에 안 막힌다 (방에는 막는 것이 없음)
  if (selfKind === 0 && s.players[self] && s.players[self].where !== 'main') return NONE;
  const hits = (cx: number, cy: number, w: number, d: number) =>
    Math.abs(cx - x) < bw + w && Math.abs(cy - y) < bd + d &&
    !(Math.abs(cx - ox) < bw + w && Math.abs(cy - oy) < bd + d && Math.abs(cx - x) >= Math.abs(cx - ox) && Math.abs(cy - y) >= Math.abs(cy - oy));
  for (const o of s.players) {
    if ((selfKind === 0 && o.idx === self) || !heroSolid(o)) continue;
    if (z >= HERO_BODY.h * P || o.z >= h) continue;
    if (hits(o.x, o.y, HERO_BODY.bw * P, HERO_BODY.bd * P)) return o.y;
  }
  for (const e of s.enemies) {
    if ((selfKind === 1 && (e.id === self || e.st === 'sleep')) || !enemySolid(e)) continue;
    const d = edef(e);
    if (z >= d.h * P || e.z >= h) continue;
    if (hits(e.x, e.y, d.bw * P, d.bd * P)) return e.y;
  }
  for (const o of s.props) {
    if (o.broken || o.alt || o.hidden) continue;
    const b = PROP_BODY[o.kind];
    if (o.kind === 'gate') { if (hits(o.x, y, b.bw * P, DEPTH)) return y + 1; continue; }
    if (z >= b.h * P) continue;
    if (hits(o.x, o.y, b.bw * P, b.bd * P)) return o.y;
  }
  if (s.statues.length) {
    for (const st of s.statues) {
      if (z >= GIMMICK.statueH * P) continue;
      const q = statuePos(s, st);
      if (hits(q.x, q.y, GIMMICK.statueBw * P, GIMMICK.statueBd * P)) return q.y;
    }
  }
  return NONE;
}

interface Mover { x: number; y: number; z: number }
/** 움직이기: 가로 먼저, 막히면 그 방향은 멈추고 (slide 면 깊이 쪽으로 미끄러짐), 다음 깊이. 움직였으면 true */
export function tryMove(s: GameState, kind: 0 | 1, self: number, m: Mover, dx: number, dy: number, bw: number, bd: number, h: number, slide: number, solid: boolean): boolean {
  let moved = false;
  if (dx !== 0) {
    const nx = m.x + dx;
    const b = solid ? blocker(s, kind, self, nx, m.y, m.z, bw, bd, h, m.x, m.y) : NONE;
    if (b === NONE) { m.x = nx; moved = true; } else if (dy === 0 && slide > 0) dy = b >= m.y ? -slide : slide;
  }
  if (dy !== 0) {
    const y0 = kind === 0 && s.players[self] && s.players[self].where !== 'main' ? 0 : yMinAt(s, m.x);
    const ny = clamp(m.y + dy, y0 + bd, DEPTH - bd);
    if (ny !== m.y && (!solid || blocker(s, kind, self, m.x, ny, m.z, bw, bd, h, m.x, m.y) === NONE)) { m.y = ny; moved = true; }
  }
  return moved;
}

/** 사람을 화면 · 걷는 폭 안으로 (숨은 방은 방 화면 안) */
export function clampHero(s: GameState, p: Hero) {
  if (p.where === 'room') {
    p.x = clamp(p.x, EDGE, VIEW_W - EDGE);
    p.y = clamp(p.y, HERO_BODY.bd * P, DEPTH - HERO_BODY.bd * P);
    return;
  }
  p.x = clamp(p.x, s.camX + EDGE, s.camX + VIEW_W - EDGE);
  p.y = clamp(p.y, yMinAt(s, p.x) + HERO_BODY.bd * P, DEPTH - HERO_BODY.bd * P);
}

/** 어쩔 수 없이 겹친 것 (나옴 · 일어남 · 순간 이동 도착) 을 한 틱에 조금씩 풀어 준다. 순서는 사람 idx → 요괴 id → 소품 → 석상 */
export function separate(s: GameState) {
  // foe: 0 요괴 아님 · 1 요괴 · 2 잠든 석상 요괴 (요괴끼리는 잠든 석상을 지나간다)
  interface B { bw: number; bd: number; heavy: boolean; ref: { x: number; y: number }; fixed: boolean; foe?: number }
  const list: B[] = [];
  for (const p of s.players) if (heroSolid(p) && p.z === 0) list.push({ bw: HERO_BODY.bw * P, bd: HERO_BODY.bd * P, heavy: false, ref: p, fixed: false });
  for (const e of s.enemies) if (enemySolid(e) && e.z === 0) { const d = edef(e); list.push({ bw: d.bw * P, bd: d.bd * P, heavy: d.heavy, ref: e, fixed: false, foe: e.st === 'sleep' ? 2 : 1 }); }
  for (const o of s.props) if (!o.broken && !o.alt && !o.hidden && o.kind !== 'gate') { const b = PROP_BODY[o.kind]; list.push({ bw: b.bw * P, bd: b.bd * P, heavy: true, ref: o, fixed: true }); }
  for (const st of s.statues) list.push({ bw: GIMMICK.statueBw * P, bd: GIMMICK.statueBd * P, heavy: true, ref: statuePos(s, st), fixed: true });
  const STEP = 2 * P;
  for (let i = 0; i < list.length; i++) {
    for (let j = i + 1; j < list.length; j++) {
      const a = list[i], b = list[j];
      if (a.heavy && b.heavy) continue;
      if (a.foe && b.foe && a.foe + b.foe >= 3) continue;
      const dx = b.ref.x - a.ref.x, dy = b.ref.y - a.ref.y;
      const px = a.bw + b.bw - Math.abs(dx), py = a.bd + b.bd - Math.abs(dy);
      if (px <= 0 || py <= 0) continue;
      const byY = py * 3 < px;
      const amt = Math.min(byY ? py : px, STEP);
      const dirv = byY ? (dy !== 0 ? sign(dy) : 1) : (dx !== 0 ? sign(dx) : 1);
      const share = a.heavy || b.heavy ? amt : idiv(amt + 1, 2);
      if (!a.heavy && !a.fixed) { if (byY) a.ref.y = clamp(a.ref.y - dirv * share, yMinAt(s, a.ref.x) + a.bd, DEPTH - a.bd); else a.ref.x -= dirv * share; }
      if (!b.heavy && !b.fixed) { if (byY) b.ref.y = clamp(b.ref.y + dirv * share, yMinAt(s, b.ref.x) + b.bd, DEPTH - b.bd); else b.ref.x += dirv * share; }
    }
  }
  for (const p of s.players) if (alive(p)) clampHero(s, p);
}

// ---------------- 공격 세기 · 받는 피해 ----------------

/** 무기 공격 % (마법사의 이름 있는 무기는 평타 대신 주문에) */
export function wpnPct(p: Hero): number {
  if (p.named && p.cls !== 'mage') return EQUIP.wpnPct[p.named === 2 ? 3 : 2];
  return EQUIP.wpnPct[clamp(p.wpn, 0, 3)];
}
/** 평타 · 던지는 것 피해 (레벨 · 무기 · 축복 · 성스러운 일격) */
export function atkOf(p: Hero, base: number, melee = true): number {
  const c = cdef(p);
  let v = idiv(base * (100 + (p.lv - 1) * c.atkPerLv), 100);
  v = idiv(v * (100 + wpnPct(p)), 100);
  if (p.bless > 0) v = idiv(v * (100 + SPELL.bless.atkPct), 100);
  if (melee && p.holy > 0) v = idiv(v * (100 + SPELL.holy.atkPct), 100);
  return Math.max(1, v);
}
/** 주문 피해: 세기 레벨마다 +6%, 마법사의 성스러운 지팡이 +30% · 저주받은 지팡이 +20%, 축복 */
export function spellDmg(p: Hero, base: number, lv: number): number {
  let v = idiv(base * (100 + (lv - 1) * SPELL.perLvPct), 100);
  if (p.cls === 'mage' && p.named === 2) v = idiv(v * (100 + EQUIP.holyMagePct), 100);
  if (p.cls === 'mage' && p.named === 1) v = idiv(v * (100 + EQUIP.curseMagePct), 100);
  if (p.bless > 0) v = idiv(v * (100 + SPELL.bless.atkPct), 100);
  return Math.max(1, v);
}
export function walkPct(p: Hero): number {
  let v = 100;
  if (p.haste > 0) v = idiv(v * SPELL.haste.pct, 100);
  if (p.acc.includes('boots')) v = idiv(v * (100 + ACC.bootsPct), 100);
  return v;
}
export function maxHpOf(p: Hero): number {
  const c = cdef(p);
  const base = c.hp + c.hpPerLv * (p.lv - 1);
  return p.acc.includes('hpRing') ? idiv(base * (100 + ACC.hpPct), 100) : base;
}
export function refreshMaxHp(p: Hero) {
  const m = maxHpOf(p);
  if (m > p.maxHp && alive(p)) p.hp += m - p.maxHp;
  p.maxHp = m;
  p.hp = Math.min(p.hp, m);
}

// ---------------- 주문 횟수 ----------------

const baseCount = (lv: number, learn: number) => (lv < learn ? 0 : Math.min(SPELL.maxCount, 1 + idiv(lv - learn, SPELL.everyLv)));
/** 그 사람의 주문 최대 횟수 (레벨 · 엘프 절반 올림 · 성직자 혼자 치유 +1 · 목걸이 +1, 대폭발은 1) */
export function spellMax(s: GameState, p: Hero, id: SpellId): number {
  const c = cdef(p);
  if (!c.spells.includes(id)) return 0;
  const sp = SPELLS[id];
  if (p.lv < sp.learn) return 0;
  if (sp.once) return 1;
  let n = baseCount(p.lv, sp.learn);
  if (c.halfSpells) n = idiv(n + 1, 2);
  if (p.cls === 'cleric' && id === 'heal' && !duoNow(s)) n += PERKS.soloHealBonus;
  if (p.acc.includes('amulet')) n += 1;
  return n;
}
/** 장이 바뀔 때 주문 다시 채우기 (대폭발은 안 참) */
export function refillSpells(s: GameState, p: Hero) {
  for (const id of cdef(p).spells) {
    if (SPELLS[id].once) continue;
    const k = ringIndex(id);
    p.ring[k] = Math.max(p.ring[k], spellMax(s, p, id));
  }
  fixSel(p);
}

// ---------------- 링 ----------------

export function fixSel(p: Hero) {
  if (p.ring[p.sel] > 0) return;
  for (let k = 1; k <= RING_KINDS.length; k++) {
    const j = (p.sel + k) % RING_KINDS.length;
    if (p.ring[j] > 0) { p.sel = j; return; }
  }
}
export function turnRing(p: Hero, d: 1 | -1) {
  for (let k = 1; k <= RING_KINDS.length; k++) {
    const j = (p.sel + d * k + RING_KINDS.length * 4) % RING_KINDS.length;
    if (p.ring[j] > 0) { p.sel = j; return; }
  }
}
/** 링 칸 하나에 더 들 수 있는 수 */
export function ringRoom(p: Hero, k: RingKind): number {
  const max = isMagicRing(k) ? MAGIC_RINGS[k as keyof typeof MAGIC_RINGS].max : ITEMS.maxStack;
  return Math.max(0, max - p.ring[ringIndex(k)]);
}

// ---------------- 경험치 ----------------

export function gainXp(s: GameState, xp: number) {
  if (xp <= 0) return;
  for (const p of s.players) {
    if (p.mode === 'gone' || p.lv >= MAX_LV) continue;
    p.xp += xp;
    const nl = Math.min(MAX_LV, levelOf(p.xp));
    while (p.lv < nl) {
      const before = cdef(p).spells.map((id) => spellMax(s, p, id));
      p.lv++;
      refreshMaxHp(p);
      cdef(p).spells.forEach((id, i) => { p.ring[ringIndex(id)] += Math.max(0, spellMax(s, p, id) - before[i]); });
      fixSel(p);
      emit(s, { t: 'levelUp', p: p.idx, lv: p.lv });
    }
  }
}

// ---------------- 떨어진 것 · 물건 ----------------

/** 떨어뜨림 (한도에 걸려 안 떨어뜨렸으면 false) */
export function addDrop(s: GameState, kind: DropKind, x: number, y: number, value: number, item = '', room = 0): boolean {
  // 한도는 금화 · 보석 · 음식만: 상자 물건 · 저주 무기 · 성검은 넘쳐도 떨어뜨린다 (사라지지 않는 것) — 그래도 2배에서는 멈춤
  const keep = kind === 'item' || kind === 'cursed';
  if (s.drops.length >= (keep ? LIMITS.dropsHard : LIMITS.drops)) return false;
  s.drops.push({ id: s.nextId++, kind, x, y: clamp(y, 6 * P, DEPTH - 6 * P), z: 30 * P, vz: u10(47), value, item, life: keep ? 0 : DROPS.life, room });
  return true;
}

/** 물건 글자 하나를 떨어뜨림 (상자 · 소품 · 숨은 방) */
export function dropItem(s: GameState, code: string, x: number, y: number, room = 0): boolean {
  if (code === 'gold') return addDrop(s, 'gold', x, y, DROPS.gold * 2, '', room);
  else if (code === 'bigGold') return addDrop(s, 'gold', x, y, DROPS.bigGold * 2, '', room);
  else if (code === 'pouch') return addDrop(s, 'gold', x, y, DROPS.bigGold * 4, '', room);
  else if (code === 'gem') return addDrop(s, 'gem', x, y, DROPS.gem, '', room);
  else if (code === 'bigGem') return addDrop(s, 'gem', x, y, DROPS.gem * 3, '', room);
  // 사과 · 복숭아 (음식) 는 쓰지 않음 (규칙 10, 사용자 결정): 장 데이터에 남은 'food' · 'bigFood' 는 금화로 (규칙 11 — 빈 항아리가 되지 않게)
  else if (code === 'food') return addDrop(s, 'gold', x, y, DROPS.gold * 2, '', room);
  else if (code === 'bigFood') return addDrop(s, 'gold', x, y, DROPS.bigGold * 2, '', room);
  else if (code === 'cursed') return addDrop(s, 'cursed', x, y, 0, '', room);
  // 성검 자리의 보물은 없앴다 (규칙 19, 사용자: 성검은 저주를 풀어야만) — 옛 데이터에 남아도 아무것도 안 떨어뜨림
  else if (code === 'holy') return false;
  return addDrop(s, 'item', x, y, 1, code, room);
}

/** 물건을 사람에게 (줍기 · 상점). 받을 수 없으면 false (바닥에 그대로) */
export function giveItem(s: GameState, p: Hero, code: string): boolean {
  const ri = ringItemOf(code);
  if (ri) {
    if (ringRoom(p, ri.k) <= 0) return false;
    const k = ringIndex(ri.k);
    const had = p.ring[p.sel] > 0;
    p.ring[k] += Math.min(ri.n, ringRoom(p, ri.k));
    if (!had) p.sel = k;
    tip(s, 'ring');
    return true;
  }
  if (code === 'weapon1' || code === 'weapon2') {
    const lv = code === 'weapon1' ? 1 : 2;
    if (p.named || p.wpn >= lv) return false;
    p.wpn = lv;
    return true;
  }
  if (code === 'armor1' || code === 'armor2') {
    const lv = code === 'armor1' ? 1 : 2;
    if (p.arm >= lv) return false;
    p.arm = lv;
    return true;
  }
  if (code.startsWith('acc:')) {
    const id = code.slice(4);
    if (p.acc.includes(id) || p.acc.length >= EQUIP.accSlots) return false;
    p.acc.push(id);
    refreshMaxHp(p);
    if (id === 'amulet') refillSpells(s, p);
    return true;
  }
  if (code === 'feather') {
    if (p.feather >= 1) return false;
    p.feather = 1;
    return true;
  }
  return false;
}

/** 금화 (둘 다 똑같이, 복 주머니는 그 사람만 더) */
export function gainGold(s: GameState, picker: Hero | null, value: number) {
  for (const q of s.players) {
    if (q.mode === 'gone') continue;
    q.gold += q.acc.includes('charm') ? idiv(value * (100 + ACC.charmPct), 100) : value;
  }
  if (picker) picker.score += value * SCORE.gold;
}

/** 성스러운 무기 — 저주받은 무기의 저주를 풀었을 때만 (규칙 19: 성검 자리의 보물은 없앴다, 사용자 2026-12-13) */
export function makeHoly(s: GameState, p: Hero, from: 'lifted') {
  p.named = 2;
  p.curse = 0;
  emit(s, { t: 'holyWeapon', p: p.idx, from });
}

// ---------------- 맞히기 ----------------

export interface HitOpts {
  down?: boolean;
  launch?: boolean;
  /** false = 굳히지 않음 (규칙 5부터 쓰는 곳 없음 — 특수 버튼 구슬 · 화살 · 단검도 굳힌다) */
  stun?: boolean;
  kind: string;
  dir: 1 | -1;
  /** 때린 쪽 x (앞 · 뒤 판정) */
  srcX: number;
  /** 평타 (성스러운 무기 · 메이스 · 빈틈 공격 · 저주 체력 깎임) */
  melee?: boolean;
  /** 주문 (방패 · 돌갑옷 무시) */
  spell?: boolean;
  /** 방패를 넘는 공격 (점프 공격 · 내려찍기 · 메가크래시 · 장치) */
  over?: boolean;
  /** 올려치기 뒤 내려찍기 (규칙 12): 공중에 뜬 요괴를 바닥으로 꽂는다 (더 띄울 수 없음) */
  spike?: boolean;
  /** 기름병 불 (규칙 8): 넘어져 있는 요괴 (down · getup · 다 띄운 air) 도 맞고 다시 넘어진다 */
  burn?: boolean;
  /** 이 피해로 쓰러지면 다시 일어나지 않음 (언데드 없애기) */
  final?: boolean;
  /**
   * 넓은 주문 (규칙 13: 화염구 · 번개 · 얼음 폭풍 · 대폭발): 넘어져 있는 요괴 (down · getup · 다 띄운 air, 보스 아님) 도 맞는다.
   * down 이 붙은 주문은 다시 날려 보내고, 아니면 누운 채로 피해만 받는다 (일으켜 세우지 않는다)
   */
  lying?: boolean;
}

/** 등장 중 위에서 떨어지는 요괴 (그림자 예고) — 땅에 닿을 때까지는 안 맞는다. 날개 요괴는 떠서 들어올 뿐이라 아님 */
const dropping = (e: Enemy) => e.st === 'enter' && e.z > 0 && edef(e).ai !== 'winged';
/** 규칙 17: 걸어 들어오는 요괴 (enter) 도 맞는다 — 보이는데 안 맞던 것 (사용자 요청). 맞으면 다른 요괴처럼 hurt → chase */
export const enemyHittable = (e: Enemy) =>
  e.st !== 'down' && e.st !== 'getup' && e.st !== 'dying' && !dropping(e) && e.st !== 'bUp' && e.st !== 'bAir' && e.st !== 'flee' &&
  !(e.st === 'air' && e.juggle >= COMBAT.juggleMax) && !(e.st === 'bBlink' && e.aimX === 1);

/** 기름병 불이 넘어져 있는 요괴도 태운다 (쓰러지는 중 · 등장 · 보스 · 도망은 아님) */
const burnable = (e: Enemy) => (e.st === 'down' || e.st === 'getup' || (e.st === 'air' && e.juggle >= COMBAT.juggleMax)) && !isBoss(e);
/** 넘어져 있음 (down · getup · 다 띄운 air, 보스 아님) — 넓은 주문은 이런 요괴도 맞힌다 (규칙 13) */
export const lyingFoe = burnable;
/** 넓은 주문이 맞힐 수 있는 요괴: 서 있거나 넘어져 있거나 (규칙 13) */
export const spellHittable = (e: Enemy) => enemyHittable(e) || lyingFoe(e);

/** 때린 쪽이 요괴 등 뒤에 있음 */
export const behind = (e: Enemy, srcX: number) => srcX !== e.x && sign(srcX - e.x) === -e.dir;
/** 빈틈 (도적 빈틈 공격): 등 뒤 · 휘두르는 중 · 헛친 직후 · 독 · 붙잡기 · 얼음 · 보스 빈틈 */
export function openTo(e: Enemy, srcX: number): boolean {
  if (behind(e, srcX)) return true;
  if (e.weak > 0 || e.st === 'held') return true;
  return e.st === 'wind' || e.st === 'recover' || e.st === 'gwind' || e.st === 'swoop' || e.st === 'bGap' || e.st === 'bDizzy' || e.st === 'bStag' ||
    e.st === 'bVolley' || e.st === 'bBreath' || e.st === 'bGust' || e.st === 'bRain' || e.st === 'bWall';
}

/** 보스의 지금 단계 */
export function bossPhase(e: Enemy, b: BossDef): { ph: BossPhase; i: number } {
  let i = 0;
  for (let k = 0; k < b.phases.length; k++) if (e.hp * 100 <= e.maxHp * b.phases[k].fromPct) i = k;
  return { ph: b.phases[i], i };
}

/** 요괴에게 피해. 'hit' 맞음 · 'block' 막음 · null 안 맞음 */
export function hitEnemy(s: GameState, pi: number, e: Enemy, dmg0: number, o: HitOpts): 'hit' | 'block' | null {
  const wasLying = !enemyHittable(e);
  if (wasLying && !((o.burn || o.lying) && burnable(e))) return null;
  const d = edef(e);
  const p = pi >= 0 ? s.players[pi] : null;
  // 방패: 앞에서 오는 평타 · 던지는 것을 막는다 (공격하는 틈 · 뒤 · 점프 공격 · 주문은 맞음)
  if (d.guardFront && !o.spell && !o.over && !behind(e, o.srcX) && (e.st === 'idle' || e.st === 'chase' || e.st === 'turn' || e.st === 'enter' || e.st === 'sleep')) {
    e.blockT = s.tick;
    e.alert = 1;
    if (pi >= 0) e.target = pi;
    emit(s, { t: 'eblock', e: e.id, x: e.x, y: e.y, z: e.z + idiv(d.h * P, 2) });
    if (d.counter && e.cd < 20) { e.st = 'wind'; e.t = d.atk.wind - d.counter; e.dir = o.srcX >= e.x ? 1 : -1; }
    return 'block';
  }
  let dmg = dmg0;
  let gap = false;
  if (p && o.melee) {
    if (d.undead || d.shadow) {
      let m = cdef(p).holyMacePct;
      if ((p.named === 2 && p.cls !== 'mage') || p.holy > 0) m = Math.max(m, EQUIP.holyPct);
      dmg = idiv(dmg * m, 100);
    }
    if (p.cls === 'thief' && openTo(e, o.srcX)) { dmg = idiv(dmg * (isBoss(e) ? PERKS.gapBossPct : PERKS.gapPct), 100); gap = true; }
  }
  if (e.weak > 0) dmg = idiv(dmg * (100 + ITEMS.dart.weakPct), 100);
  const b = bdef(e);
  if (b) {
    if (b.weakBackPct !== 100 && behind(e, o.srcX)) dmg = idiv(dmg * b.weakBackPct, 100);
    const af = bossPhase(e, b).ph.armorFront;
    if (af && !o.spell && !behind(e, o.srcX)) dmg = idiv(dmg * af, 100);
  } else if (d.backPct && behind(e, o.srcX)) dmg = idiv(dmg * d.backPct, 100);
  dmg = Math.max(1, dmg);
  e.hp -= dmg;
  e.hitT = s.tick;
  e.alert = 1;
  if (e.st === 'sleep') { e.st = 'chase'; e.t = 0; emit(s, { t: 'wake', e: e.id }); }
  if (pi >= 0) e.target = pi;
  s.noHit = 0;
  emit(s, { t: 'hit', p: pi, e: e.id, dmg, x: e.x, y: e.y, z: e.z + idiv(d.h * P, 2), down: !!(o.down || o.launch), kind: o.kind, gap, weak: o.stun === false });
  // 붙잡던 방망이 도깨비가 맞으면 놓친다
  if (e.st === 'grab') releaseGrab(s, e);
  // 저주받은 무기: 칠 때마다 가끔 자기 체력이 조금 깎인다 (체력 1 아래로는 안 감)
  // 살아 있을 때만 (규칙 16): 시전자가 쓰러진 뒤 날아가던 주문이 닿아도 쓰러진 영웅의 체력이 1 이 되지 않게
  if (p && p.mode === 'play' && p.named === 1 && (o.melee || (p.cls === 'mage' && (o.spell || o.kind === 'orb'))) && randInt(s, 100) < EQUIP.curseChance) {
    p.hp = Math.max(1, p.hp - Math.max(1, pct(p.maxHp, EQUIP.curseHpPct)));
  }
  if (e.hp <= 0) {
    e.hp = 0;
    if (d.revivePct && !e.revived && !o.final) {
      // 망령: 쓰러져도 한 번 일어난다
      e.revived = 1;
      if (e.st === 'held') e.hold = 0;
      e.st = 'down';
      e.t = COMBAT.enemyDown - FOE.reviveDown;
      e.z = 0; e.vz = 0;
      return 'hit';
    }
    killEnemy(s, pi, e, o.dir, gap);
    return 'hit';
  }
  // 늪 요괴: 맞으면 갈라짐 (조각은 아무것도 주지 않음, 10마리 한도)
  if (d.split && !e.noReward && e.revived < d.split.at.length && e.hp * 100 <= e.maxHp * d.split.at[e.revived]) {
    e.revived++;
    if (s.enemies.length + s.spawns.length < LIMITS.enemies) {
      const piece = newEnemyBase(s, e.kind, e.x + o.dir * 30 * P, e.y, 1);
      piece.hp = piece.maxHp = Math.max(1, idiv(e.maxHp * d.split.piecePct, 100));
      piece.noReward = 1; piece.revived = d.split.at.length; piece.st = 'air'; piece.vz = u10(59); piece.vx = o.dir * 3 * P; piece.juggle = COMBAT.juggleMax;
      piece.wave = e.wave;
      s.enemies.push(piece);
      emit(s, { t: 'split', e: e.id, piece: piece.id });
    }
  }
  if (b) {
    e.stagAcc += dmg;
    if (e.stagAcc * 100 >= e.maxHp * b.staggerPct && e.stagCd === 0 && (e.st === 'chase' || e.st === 'bGap' || e.st === 'bSummon' || e.st === 'idle')) {
      e.stagAcc = 0;
      e.st = 'bStag';
      e.t = 0;
      emit(s, { t: 'stagger' });
    }
    return 'hit';
  }
  if (e.st === 'held' && !o.down && !o.launch) return 'hit';
  // 넘어져 있던 요괴가 날려 보내지 않는 주문 (번개 · 얼음 폭풍) 을 맞으면 누운 채로 피해만 (규칙 13)
  if (wasLying && o.lying && !o.down) return 'hit';
  // 멈춰 있다가 날아가면 남은 멈춤은 사라진다 (일어난 뒤에 다시 멈추지 않게 — Enemy.hold 는 '넘어진 채 걸린 멈춤' 에도 쓴다, 규칙 13)
  if (e.st === 'held' && (o.down || o.launch)) e.hold = 0;
  if (e.st === 'air') {
    if (o.spike) { e.juggle = COMBAT.juggleMax; e.vz = u10(JUMP.downV10); e.vx = 0; return 'hit'; }
    e.juggle++;
    // 이미 떠 있는 요괴를 올려치면 (둘이 하기) 다시 같은 빠르기로 띄운다 — 따라 올라간 사람의 내려찍기가 닿게
    e.vz = Math.max(e.vz, u10(o.launch ? COMBAT.launch10 : 35));
    e.vx = o.dir * 2 * P;
    return 'hit';
  }
  if (o.launch) {
    e.st = 'air'; e.t = 0; e.juggle = 0; e.vz = u10(COMBAT.launch10); e.vx = o.dir * P;
  } else if (o.down) {
    e.st = 'air'; e.t = 0; e.juggle = COMBAT.juggleMax; e.vz = u10(47); e.vx = o.dir * idiv(COMBAT.knockback * P, 24);
  } else if (o.stun !== false && d.stun > 0) {
    e.st = 'hurt'; e.t = 0;
    e.x += o.dir * 3 * P;
  }
  return 'hit';
}

export function releaseGrab(s: GameState, e: Enemy) {
  for (const p of s.players) if (p.grabBy === e.id) { p.grabBy = 0; p.grab = 0; if (p.act === 'grabbed') { setAct(p, 'none'); p.inv = Math.max(p.inv, 40); emit(s, { t: 'escape', p: p.idx }); } }
  if (e.st === 'grab') { e.st = 'hurt'; e.t = 0; e.cd = edef(e).atk.cd; }
}

export function killEnemy(s: GameState, pi: number, e: Enemy, dir: 1 | -1, gap = false) {
  const d = edef(e);
  if (e.st === 'grab') releaseGrab(s, e);
  e.st = 'dying';
  e.t = 0;
  e.vx = dir * 3 * P;
  if (e.z > 0 && e.vz < 0) e.vz = 0;
  emit(s, { t: 'kill', p: pi, e: e.id, kind: e.kind });
  if (d.leader) {
    // 대장이 쓰러지면 같은 무리 남은 졸개는 도망 (경험치 없음)
    let any = false;
    for (const q of s.enemies) if (q !== e && q.wave === e.wave && q.st !== 'dying' && !isBoss(q)) { if (q.st === 'grab') releaseGrab(s, q); q.st = 'flee'; q.t = 0; q.noReward = 1; any = true; }
    s.spawns = s.spawns.filter((sp) => sp.wave !== e.wave);
    if (any) emit(s, { t: 'flee' });
  }
  if (e.kind === 'statueFoe') leaveStatue(s, e);
  if (e.noReward) return;
  if (pi >= 0) { s.players[pi].score += d.score; s.players[pi].kills++; }
  gainXp(s, d.xp);
  countCurse(s, pi, isBoss(e) ? EQUIP.curseBossKills : 1);
  if (isBoss(e)) {
    addDrop(s, 'gem', e.x - 30 * P, e.y, DROPS.gem * 3);
    addDrop(s, 'gold', e.x + 30 * P, e.y, DROPS.bigGold);
    addDrop(s, 'gold', e.x, clamp(e.y + 20 * P, 0, DEPTH), DROPS.bigGold);
    return;
  }
  if (randInt(s, 100) < DROPS.goblinGoldPct) addDrop(s, 'gold', e.x, e.y, DROPS.gold);
  // 음식 떨어뜨리기는 규칙 10 부터 없음 — 뽑기는 남겨 같은 판의 다른 뽑기 순서를 바꾸지 않는다
  if (randInt(s, 100) < DROPS.goblinFoodPct) { /* 사과 안 씀 */ }
  // 도적 금화 주머니: 빈틈 공격으로 쓰러뜨리면 금화를 조금 더
  if (gap) addDrop(s, 'gold', e.x - 16 * P, e.y, PERKS.gapGold);
}

/** 저주 푸는 처치 수: 혼자 = 내가 쓰러뜨린 것, 둘이 = 친구 것도 (보스 5, 부른 것 · 조각 없음) */
function countCurse(s: GameState, pi: number, n: number) {
  if (pi < 0) return;
  const duo = duoNow(s);
  for (const h of s.players) {
    if (h.named !== 1 || h.mode === 'gone') continue;
    if (!duo && h.idx !== pi) continue;
    h.curse -= n;
    if (h.curse <= 0) makeHoly(s, h, 'lifted');
  }
}

/** 깨어난 석상 요괴가 쓰러지면 진짜 석상 조각이 남는다 (가장 가까운 빈 칸, 발판 퍼즐이 있는 구간만) */
function leaveStatue(s: GameState, e: Enemy) {
  const ch = chapterOf(s);
  const sec = sectionIndexAt(ch, e.x);
  const pz = ch.sections[sec]?.puzzle;
  // 발판이 없는 구간 (요괴 궁궐 복도처럼 싸움만) 에는 조각을 남기지 않는다 — 길을 막지 않게
  if (!pz || !pz.plates.length) return;
  const x0 = sectionStart(ch, sec) + pz.x * P;
  const c = clamp(idiv(e.x - x0, GIMMICK.cell * P), 0, pz.cols - 1);
  let best = -1, br = 0, bc = 0;
  for (let r = 0; r < 5; r++) {
    for (let cc = 0; cc < pz.cols; cc++) {
      if (s.statues.some((q) => q.sec === sec && q.c === cc && q.r === r)) continue;
      const yy = laneOf(ch, sec, r);
      const dist = Math.abs(cc - c) * 4 + idiv(Math.abs(yy - e.y), 10 * P);
      if (best < 0 || dist < best) { best = dist; br = r; bc = cc; }
    }
  }
  if (best >= 0) s.statues.push({ id: s.nextId++, sec, c: bc, r: br, c0: bc, r0: br });
}

/** 새 요괴 (둘이 하기 체력 ×1.5 — 싸우는 사람이 둘일 때) */
export function newEnemyBase(s: GameState, kind: EnemyKind, x: number, y: number, alert: number): Enemy {
  const d = ENEMIES[kind];
  // 장 난이도 (보스 빼고): 뒤 장일수록 체력 % 를 올린다
  const base = BOSSES[kind] ? idiv(d.hp * EASE.bossHpPct, 100) : idiv(d.hp * (chapterById(s.region).foeHpPct ?? 100), 100);
  const hp = activeCount(s) >= 2 ? idiv(base * 3, 2) : base;
  return {
    id: s.nextId++, kind, x, y, z: 0, vz: 0, vx: 0, dir: -1, hp, maxHp: hp, st: 'enter', t: 0, cd: 30, alert, target: 0, postX: x, postY: y,
    juggle: 0, hitT: -1, stagAcc: 0, stagCd: 0, aimX: 0, aimY: 0, pat: 0, left: 0, summons: 0, life: 0, noReward: 0,
    weak: 0, hold: 0, revived: 0, wave: -1, blockT: -99,
  };
}

// ---------------- 맞기 ----------------

export interface HurtOpts {
  down?: boolean;
  /** 덫 · 장치의 체력 1 아래로 안 깎는 피해 */
  noKill?: boolean;
  /** 막기로 못 막음 */
  unblockable?: boolean;
}

/** 사람이 맞음. 맞았으면 true (막음 · 무적이면 false) */
export function hurtHero(s: GameState, p: Hero, dmg0: number, fromX: number, o: HurtOpts = {}): boolean {
  if (!active(p) || p.inv > 0 || s.freeze) return false;
  if (p.act === 'mega' || p.act === 'tele' || p.act === 'down' || p.act === 'getup' || p.act === 'dead' || p.act === 'grabbed') return false;
  if (p.act === 'slide' && cdef(p).slide.roll && p.actT <= cdef(p).slide.until) return false;
  const c = cdef(p);
  if (!o.unblockable && p.act === 'guard' && c.special.kind === 'guard' && p.guard >= c.special.up && sign(fromX - p.x) === p.dir) {
    emit(s, { t: 'block', p: p.idx });
    p.x -= p.dir * 6 * P;
    clampHero(s, p);
    return false;
  }
  if (p.act === 'cast' && p.actT < 16) emit(s, { t: 'castCancel', p: p.idx });
  let red = EQUIP.armPct[clamp(p.arm, 0, 2)];
  if (p.bless > 0) red += SPELL.bless.defPct;
  // 장 난이도: 요괴 · 보스 · 장치 피해 %
  const scaled = idiv(idiv(dmg0 * (chapterById(s.region).foeDmgPct ?? 100), 100) * c.hurtPct, 100);
  const dmg = Math.max(1, idiv(scaled * (100 - Math.min(80, red)), 100));
  p.hp -= dmg;
  if (o.noKill && p.hp < 1) p.hp = 1;
  if (s.god && p.hp < 1) p.hp = 1;
  p.hits = s.tick - p.lastHitT <= COMBAT.heroHitChain ? p.hits + 1 : 1;
  p.lastHitT = s.tick;
  p.casting = -1;
  p.z = 0; p.vz = 0;
  const knock = o.down || p.hits >= COMBAT.heroHitsToDown;
  if (p.hp <= 0) {
    if (p.cls === 'mage' && p.manaShield) {
      // 마력 방패 (장마다 한 번): 쓰러지지 않고 체력 일부로 버티며 둘레 요괴를 밀어낸다
      p.manaShield = 0;
      p.hp = Math.max(1, pct(p.maxHp, PERKS.shieldHpPct));
      p.inv = Math.max(p.inv, 60);
      emit(s, { t: 'manaShield', p: p.idx });
      for (const e of s.enemies) {
        if (isBoss(e) || !enemyHittable(e) || Math.abs(e.x - p.x) > PERKS.shieldPush * P || Math.abs(e.y - p.y) > 70 * P) continue;
        if (e.st === 'held') e.hold = 0;
        e.st = 'air'; e.t = 0; e.juggle = COMBAT.juggleMax; e.vz = u10(47); e.vx = sign(e.x - p.x || 1) * 4 * P;
      }
      setAct(p, 'hurt');
      return true;
    }
    if (p.feather) {
      // 부활 깃털: 이어하기를 쓰지 않고 그 자리에서
      p.feather = 0;
      p.hp = Math.max(1, pct(p.maxHp, ITEMS.featherHpPct));
      p.hits = 0;
      setAct(p, 'getup');
      p.inv = LIVES.reviveInv;
      emit(s, { t: 'feather', p: p.idx });
      return true;
    }
    emit(s, { t: 'hurt', p: p.idx, dmg, down: true });
    p.hp = 0;
    if (p.grabBy) { const g = s.enemies.find((q) => q.id === p.grabBy); if (g) releaseGrab(s, g); }
    setAct(p, 'dead');
    p.mode = 'dead';
    p.giveUp = 0;
    emit(s, { t: 'die', p: p.idx });
    return true;
  }
  emit(s, { t: 'hurt', p: p.idx, dmg, down: knock });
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

/** 쓰러진 사람 일으키기 (이어하기) — 화면이 이미 지나갔으면 친구 옆 */
export function revive(s: GameState, p: Hero) {
  p.mode = 'play';
  p.hp = p.maxHp;
  p.score = 0;
  p.hits = 0;
  p.giveUp = 0;
  p.grab = 0; p.grabBy = 0;
  if (p.where === 'room' || p.where === 'wait') p.where = 'main';
  const friend = s.players.find((q) => q !== p && active(q));
  if (friend && !onScreen(s, p.x, EDGE)) { p.x = friend.x - friend.dir * 60 * P; p.y = friend.y; }
  setAct(p, 'getup');
  p.inv = LIVES.reviveInv;
  clampHero(s, p);
}

/** 스펠 효과에 쓰는 '화면 안 요괴' */
export function onScreenFoes(s: GameState): Enemy[] {
  return s.enemies.filter((e) => enemyHittable(e) && onScreen(s, e.x, -20 * P));
}
/** 화면에 보이는 요괴 — 넘어져 있는 것도 (넓은 주문: 번개 · 얼음 폭풍 · 대폭발 · 붙잡기, 규칙 13) */
export function onScreenSpellFoes(s: GameState): Enemy[] {
  return s.enemies.filter((e) => spellHittable(e) && onScreen(s, e.x, -20 * P));
}

export { isSpell };
