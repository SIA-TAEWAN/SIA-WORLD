/**
 * 주문 · 마법 반지 효과 (화면 멈춤이 풀리는 순간), 아이템 쓰기, 투사체, 언데드 없애기.
 */
import {
  COMBAT, EDGE, FOE, HERO_BODY, ITEMS, LIMITS, MAGIC_RINGS, P, RING_KINDS, ROCK, BOULDER, SPECIAL_SHOT_DMG, SPELL, SPELLS, clamp, idiv, isMagicRing, pct, sign,
  type RingId, type RingKind, type SpellId,
} from './config.ts';
import {
  G, VIEW_W, active, addDrop, atkOf, cdef, edef, emit, enemyHittable, hitEnemy, hurtHero, isBoss, lyingFoe, onScreen, onScreenSpellFoes, propBreakable, setAct,
  spellDmg, spellHittable, PROP_BODY,
  hitW,
} from './core.ts';
import { breakProp, igniteAround } from './stage.ts';
import type { Enemy, GameState, Hero, Prop, Shot, ShotKind, SpellHit } from './types.ts';

// ---------------- 주문 ----------------

/** 멈춤이 풀리는 순간: 주문 효과 → 두 사람 모두 90틱 주문 금지 */
export function resolveSpell(s: GameState) {
  const f = s.freeze!;
  s.freeze = null;
  s.spellLock = SPELL.lockout;
  const p = s.players[f.p];
  const kind = RING_KINDS[f.k];
  p.casting = -1;
  setAct(p, 'castEnd');
  const spell: SpellId = isMagicRing(kind) ? MAGIC_RINGS[kind as RingId].spell : (kind as SpellId);
  // 반지는 쓰는 사람 레벨이 아니라 정해진 세기 (그 주문을 배우는 레벨)
  const lv = isMagicRing(kind) ? SPELLS[spell].learn : p.lv;
  castEffect(s, p, f.k, spell, lv);
}

function hitProps(s: GameState, pi: number, inside: (pr: Prop) => boolean) {
  for (const pr of s.props) {
    if (pr.broken || !propBreakable(pr) || !inside(pr)) continue;
    pr.hp = 0;
    breakProp(s, pr, pi);
  }
}

/** 대폭발 유성 칸: 화면 x 60 + 105 × i px (spellFx.ts 와 같다) */
export const meteorSlotX = (i: number) => 60 + 105 * i;
/** 화면 x (px) → 유성 칸 */
const meteorSlotOf = (sx: number) => clamp(idiv(sx - 60 + 52, 105), 0, SPELL.meteor.n - 1);

/** 함께하는 사람 (같은 화면에서 싸우는 중) — 치유 · 가속 · 축복은 친구에게도 */
const party = (s: GameState, p: Hero) => s.players.filter((q) => q.mode === 'play' && q.where === p.where);

export function castEffect(s: GameState, p: Hero, k: number, spell: SpellId, lv: number) {
  const targets: number[] = [];
  let cx = p.x, cy = p.y;
  const srcX = p.x;
  switch (spell) {
    case 'arrow': {
      const bolts = SPELL.arrow.bolts;
      const cands = s.enemies.filter((e) => enemyHittable(e) && onScreen(s, e.x) && (e.x - p.x) * p.dir >= -60 * P)
        .sort((a, b) => Math.abs(a.x - p.x) + Math.abs(a.y - p.y) - (Math.abs(b.x - p.x) + Math.abs(b.y - p.y)) || a.id - b.id);
      for (let i = 0; i < bolts && cands.length; i++) targets.push(cands[i % cands.length].id);
      emit(s, { t: 'spell', p: p.idx, k, x: cx, y: cy, targets });
      // 화살이 날아가 꽂히는 순간 피해 (규칙 14) — 피해 숫자는 쓰는 순간의 세기 (축복 포함)
      const dmg = spellDmg(p, SPELL.arrow.dmg, lv);
      targets.forEach((id, i) => s.spellHits.push({ t: SPELL.arrow.hitT + i * SPELL.arrow.gapT, p: p.idx, spell: 'arrow', dmg, e: id, x: 0, y: 0, i, srcX }));
      return;
    }
    case 'fireball': {
      const fb = SPELL.fireball;
      cx = clamp(p.x + p.dir * fb.ahead * P, s.camX + 60 * P, s.camX + VIEW_W - 60 * P);
      // 불덩이가 날아가 바닥에 닿는 순간 터진다 (규칙 14) — 여기 targets 는 그림용 (지금 그 자리에 있는 것)
      for (const e of fireballFoes(s, cx, p.y)) targets.push(e.id);
      emit(s, { t: 'spell', p: p.idx, k, x: cx, y: cy, targets });
      s.spellHits.push({ t: fb.flyT, p: p.idx, spell: 'fireball', dmg: spellDmg(p, fb.dmg, lv), e: -1, x: cx, y: p.y, i: 0, srcX });
      return;
    }
    case 'bolt': {
      // 화면 가로를 꿰뚫는 번개 (쓰는 사람 깊이 ± depth 의 줄) — 돌갑옷 무시, 그 줄에 넘어져 있는 요괴도 (규칙 13)
      for (const e of onScreenSpellFoes(s)) if (Math.abs(e.y - p.y) <= SPELL.bolt.depth * P + edef(e).bd * P) targets.push(e.id);
      emit(s, { t: 'spell', p: p.idx, k, x: cx, y: cy, targets });
      for (const id of targets) {
        const e = s.enemies.find((q) => q.id === id)!;
        hitEnemy(s, p.idx, e, spellDmg(p, SPELL.bolt.dmg, lv), { kind: 'bolt', dir: e.x >= p.x ? 1 : -1, srcX, spell: true, lying: true });
      }
      hitProps(s, p.idx, (pr) => onScreen(s, pr.x) && Math.abs(pr.y - p.y) <= SPELL.bolt.depth * P);
      return;
    }
    case 'ice': {
      // 화면에 보이는 요괴 모두 — 넘어져 있으면 누운 채 피해를 받고, 일어나자마자 얼어붙는다 (규칙 13)
      for (const e of onScreenSpellFoes(s)) targets.push(e.id);
      emit(s, { t: 'spell', p: p.idx, k, x: cx, y: cy, targets });
      for (const id of targets) {
        const e = s.enemies.find((q) => q.id === id)!;
        if (hitEnemy(s, p.idx, e, spellDmg(p, SPELL.ice.dmg, lv), { kind: 'ice', dir: e.x >= p.x ? 1 : -1, srcX, spell: true, stun: false, lying: true }) && !isBoss(e)) holdEnemy(e, SPELL.ice.freezeT, true);
      }
      return;
    }
    case 'meteor': {
      // 유성이 화면 왼쪽부터 차례로 떨어진다 (규칙 14): 요괴는 쓸 때 서 있던 칸의 유성이 떨어질 때 맞는다
      const m = SPELL.meteor;
      for (const e of onScreenSpellFoes(s)) targets.push(e.id);
      emit(s, { t: 'spell', p: p.idx, k, x: s.camX + idiv(VIEW_W, 2), y: cy, targets });
      const dmg = spellDmg(p, m.dmg, lv);
      for (let i = 0; i < m.n; i++) s.spellHits.push({ t: m.hitT + i * m.gapT, p: p.idx, spell: 'meteor', dmg, e: -1, x: s.camX + meteorSlotX(i) * P, y: cy, i, srcX });
      for (const id of targets) {
        const e = s.enemies.find((q) => q.id === id)!;
        const i = meteorSlotOf(idiv(e.x - s.camX, P));
        s.spellHits.push({ t: m.hitT + i * m.gapT, p: p.idx, spell: 'meteor', dmg, e: id, x: 0, y: 0, i, srcX });
      }
      return;
    }
    case 'hold': {
      // 화면의 졸개 요괴 잠시 멈춤 (보스 · 큰 요괴 빼고)
      for (const e of onScreenSpellFoes(s)) if (!isBoss(e) && !edef(e).big) targets.push(e.id);
      emit(s, { t: 'spell', p: p.idx, k, x: cx, y: cy, targets });
      for (const id of targets) holdEnemy(s.enemies.find((q) => q.id === id)!, SPELL.hold.len, true);
      return;
    }
    case 'heal': {
      emit(s, { t: 'spell', p: p.idx, k, x: cx, y: cy, targets });
      for (const q of party(s, p)) {
        const hp = Math.max(1, pct(q.maxHp, SPELL.heal.pct + (lv - 1) * 2));
        q.hp = Math.min(q.maxHp, q.hp + hp);
        emit(s, { t: 'heal', p: q.idx, hp });
      }
      return;
    }
    case 'haste':
    case 'bless': {
      emit(s, { t: 'spell', p: p.idx, k, x: cx, y: cy, targets });
      for (const q of party(s, p)) {
        if (spell === 'haste') q.haste = SPELL.haste.len; else q.bless = SPELL.bless.len;
        emit(s, { t: 'buff', p: q.idx, kind: spell });
      }
      return;
    }
    case 'holy': {
      emit(s, { t: 'spell', p: p.idx, k, x: cx, y: cy, targets });
      p.holy = SPELL.holy.len;
      emit(s, { t: 'buff', p: p.idx, kind: 'holy' });
      return;
    }
    default:
      void cy;
  }
}

/** 화염구가 터지는 자리 (cx, y) 의 폭발 그림 (타원) 안 요괴 — 넘어져 있어도 (규칙 13) */
function fireballFoes(s: GameState, cx: number, y: number): Enemy[] {
  const fb = SPELL.fireball;
  return s.enemies.filter((e) => spellHittable(e) && inOval(e.x - cx, e.y - y, fb.radius * P + hitW(e) * P, fb.depth * P + edef(e).bd * P));
}

/** 날아가는 주문을 한 틱 (playTick 첫머리) — 닿은 것은 피해 (규칙 14) */
export function spellHitStep(s: GameState) {
  if (!s.spellHits.length) return;
  const due: SpellHit[] = [];
  for (const h of s.spellHits) if (--h.t <= 0) due.push(h);
  if (!due.length) return;
  s.spellHits = s.spellHits.filter((h) => h.t > 0);
  for (const h of due) spellImpact(s, h);
}

function spellImpact(s: GameState, h: SpellHit) {
  if (h.spell === 'arrow') {
    // 노리던 요괴가 없어졌거나 맞을 수 없는 상태 (넘어짐 · 쓰러지는 중) 면 빗나간다
    const e = s.enemies.find((q) => q.id === h.e);
    if (!e || e.st === 'dying') return;
    emit(s, { t: 'blast', p: h.p, spell: 'arrow', x: e.x, y: e.y, i: h.i, targets: [e.id] });
    hitEnemy(s, h.p, e, h.dmg, { kind: 'arrow', dir: e.x >= h.srcX ? 1 : -1, srcX: h.srcX, spell: true });
    return;
  }
  if (h.spell === 'fireball') {
    const fb = SPELL.fireball;
    const foes = fireballFoes(s, h.x, h.y);
    emit(s, { t: 'blast', p: h.p, spell: 'fireball', x: h.x, y: h.y, i: 0, targets: foes.map((e) => e.id) });
    for (const e of foes) hitEnemy(s, h.p, e, h.dmg, { down: true, kind: 'fireball', dir: e.x >= h.x ? 1 : -1, srcX: h.x, spell: true, lying: true });
    // 사람이 낸 불은 사람을 다치게 하지 않는다 · 소품은 부서지고 건초는 탄다
    hitProps(s, h.p, (pr) => inOval(pr.x - h.x, pr.y - h.y, fb.radius * P, fb.depth * P));
    igniteAround(s, h.x, h.y, fb.radius, h.p);
    return;
  }
  // 대폭발
  if (h.e >= 0) {
    const e = s.enemies.find((q) => q.id === h.e);
    if (e && spellHittable(e)) hitEnemy(s, h.p, e, h.dmg, { down: true, kind: 'meteor', dir: e.x >= h.srcX ? 1 : -1, srcX: h.srcX, spell: true, lying: true });
    return;
  }
  emit(s, { t: 'blast', p: h.p, spell: 'meteor', x: h.x, y: h.y, i: h.i, targets: [] });
  // 소품: 그 칸에 있는 것 (맨 끝 칸은 화면 끝까지) · 가운데 칸에서 화면의 건초에 불
  const half = 53 * P, last = SPELL.meteor.n - 1;
  hitProps(s, h.p, (pr) => onScreen(s, pr.x) && (h.i === 0 || pr.x >= h.x - half) && (h.i === last || pr.x < h.x + half));
  if (h.i === idiv(last, 2)) igniteAround(s, h.x, h.y, 600, h.p);
}

/** 타원 안인가: (dx / rx)² + (dy / ry)² ≤ 1 — 정수 계산 (곱이 2^53 을 넘지 않는 크기) */
const inOval = (dx: number, dy: number, rx: number, ry: number) => dx * dx * ry * ry + dy * dy * rx * rx <= rx * rx * ry * ry;

/**
 * 멈춤 (붙잡기 · 얼음 · 언데드 없애기) — 넘어져 있거나 쓰러지는 중이면 안 걸림.
 * later (넓은 주문: 얼음 폭풍 · 붙잡기, 규칙 13): 넘어져 있는 요괴는 일어나자마자 t 틱 멈춘다 (foes.ts getup 끝)
 */
export function holdEnemy(e: Enemy, t: number, later = false) {
  if (later && lyingFoe(e)) { e.hold = t; return; }
  if (e.st === 'dying' || e.st === 'down' || e.st === 'getup' || e.st === 'air' || e.st === 'flee' || e.st === 'sleep') return;
  if (e.st === 'grab') return;
  // 붙잡힌 채 넘어졌다 일어난 요괴에는 옛 hold 가 남아 있다 — 지금 멈춰 있을 때만 더 긴 쪽 (규칙 11)
  e.hold = e.st === 'held' ? Math.max(e.hold, t) : t;
  e.st = 'held';
  e.t = 0;
}

// ---------------- 언데드 없애기 (성직자 특수 버튼) ----------------

export function turnUndead(s: GameState, p: Hero) {
  const c = cdef(p).special;
  if (c.kind !== 'turn') return;
  const targets: number[] = [];
  const ry = idiv(c.radius * P * 45, 100);
  for (const e of s.enemies) {
    if (isBoss(e) || !enemyHittable(e) || Math.abs(e.x - p.x) > c.radius * P || Math.abs(e.y - p.y) > ry + edef(e).bd * P) continue;
    targets.push(e.id);
    const d = edef(e);
    if (d.undead) {
      hitEnemy(s, p.idx, e, e.hp + 1, { kind: 'turn', dir: e.x >= p.x ? 1 : -1, srcX: p.x, spell: true, final: true });
    } else if (d.shadow) {
      hitEnemy(s, p.idx, e, Math.max(1, pct(e.maxHp, c.shadowPct)), { kind: 'turn', dir: e.x >= p.x ? 1 : -1, srcX: p.x, spell: true, down: true });
    } else {
      // 다른 요괴: 피해 (규칙 6) 뒤 밀려나고 잠깐 굳는다
      hitEnemy(s, p.idx, e, atkOf(p, c.dmg, false), { kind: 'turn', dir: e.x >= p.x ? 1 : -1, srcX: p.x, spell: true });
      if (e.st === 'dying' || e.hp <= 0) continue;
      e.alert = 1;
      e.x += sign(e.x - p.x || 1) * c.push * P;
      holdEnemy(e, c.stun);
    }
  }
  emit(s, { t: 'turn', p: p.idx, x: p.x, y: p.y, targets });
}

// ---------------- 아이템 ----------------

/** 던지는 것 하나 내보내기 */
export function spawnShot(s: GameState, p: Hero, kind: ShotKind) {
  if (s.shots.length >= LIMITS.shots) return;
  const c = cdef(p);
  const o: Shot = { id: s.nextId++, kind, x: p.x + p.dir * 44 * P, y: p.y, z: 70 * P, vx: 0, vz: 0, owner: p.idx, dmg: 1, life: 400, ret: 0, dist: 0, hits: [] };
  if (kind === 'orb' || kind === 'arrow' || kind === 'knife') {
    const sp = c.special.kind === 'shot' ? c.special.speed : 10;
    o.vx = p.dir * sp * P;
    // 특수 버튼으로 쏘는 것: SPECIAL_SHOT_DMG (아이템보다 약함), 굳힌다
    o.dmg = atkOf(p, SPECIAL_SHOT_DMG[kind], false);
  } else if (kind === 'dagger') { o.vx = p.dir * ITEMS.dagger.speed * P; o.dmg = atkOf(p, ITEMS.dagger.dmg, false); }
  else if (kind === 'sarrow') { o.vx = p.dir * ITEMS.sarrow.speed * P; o.dmg = atkOf(p, ITEMS.sarrow.dmg, false); }
  else if (kind === 'dart') { o.vx = p.dir * ITEMS.dart.speed * P; o.dmg = atkOf(p, ITEMS.dart.dmg, false); }
  else if (kind === 'hammer') { o.vx = p.dir * ITEMS.hammer.speed * P; o.dmg = atkOf(p, ITEMS.hammer.dmg, false); }
  else if (kind === 'oil') {
    // 포물선: ahead px 앞에 떨어진다
    const T = 36;
    o.vx = p.dir * idiv(ITEMS.oil.ahead * P, T);
    o.vz = idiv(G * T, 2);
    o.z = 60 * P;
    o.dmg = ITEMS.oil.dmg;
  }
  s.shots.push(o);
}

/** 링 칸 쓰기 (주문 · 반지는 hero.ts 가 준비 동작으로) */
export function itemEffect(s: GameState, p: Hero, kind: RingKind) {
  if (kind === 'potion' || kind === 'bigPotion') {
    const hp = Math.max(1, pct(p.maxHp, kind === 'potion' ? ITEMS.potion.healPct : ITEMS.bigPotion.healPct));
    p.hp = Math.min(p.maxHp, p.hp + hp);
    emit(s, { t: 'heal', p: p.idx, hp });
  } else if (kind === 'cloak') {
    p.inv = Math.max(p.inv, ITEMS.cloak.len);
    emit(s, { t: 'buff', p: p.idx, kind: 'cloak' });
  }
}

// ---------------- 투사체 ----------------

export function shotStep(s: GameState) {
  const tolShot = idiv(COMBAT.tol * COMBAT.tolShotPct, 100) * P;
  for (const o of s.shots) {
    o.life--;
    if (o.kind === 'oil') {
      o.x += o.vx;
      o.vz -= G;
      o.z += o.vz;
      if (o.z <= 0) {
        o.life = 0;
        s.hazards.push({ id: s.nextId++, kind: 'fire', x: o.x, y: o.y, t: 0, life: ITEMS.oil.life, dir: 0, lane: 0, r: ITEMS.oil.radius, hitP: 0, hitE: [] });
        igniteAround(s, o.x, o.y, ITEMS.oil.radius, o.owner);
      }
      continue;
    }
    if (o.kind === 'hammer') {
      const owner = s.players[o.owner];
      o.x += o.vx;
      o.dist += Math.abs(o.vx);
      if (!o.ret && o.dist >= ITEMS.hammer.out * P) { o.ret = 1; o.hits = []; }
      if (o.ret && owner) {
        o.vx = sign(owner.x - o.x || 1) * ITEMS.hammer.speed * P;
        o.y += clamp(owner.y - o.y, -4 * P, 4 * P);
        if (Math.abs(owner.x - o.x) < 30 * P) o.life = 0;
      }
      for (const e of s.enemies) {
        if (o.hits.includes(e.id) || !shotTouches(s, o, e, tolShot)) continue;
        o.hits.push(e.id);
        hitEnemy(s, o.owner, e, o.dmg, { kind: 'hammer', dir: o.vx >= 0 ? 1 : -1, srcX: o.x - o.vx * 4 });
      }
      if (o.x < s.camX - 60 * P || o.x > s.camX + VIEW_W + 60 * P) o.life = 0;
      continue;
    }
    o.x += o.vx;
    if (o.owner < 0) {
      // 요괴가 쏜 것: 밤송이 · 불 · 얼음 · 굴러오는 바위 (점프로 넘는다)
      const h = o.kind === 'boulder' ? BOULDER.h : ROCK.h;
      const tolY = o.kind === 'boulder' ? 34 * P : tolShot;
      for (const p of s.players) {
        if (!active(p)) continue;
        if (Math.abs(p.x - o.x) <= (HERO_BODY.bw + (o.kind === 'boulder' ? 24 : 6)) * P && Math.abs(p.y - o.y) <= tolY && p.z < o.z + h * P) {
          const hit = hurtHero(s, p, o.dmg, o.x - o.vx * 4, { down: o.kind === 'boulder' });
          if (hit && o.kind === 'eice' && p.mode === 'play' && p.act === 'hurt') { setAct(p, 'frozen'); }
          if (hit || p.act === 'guard') { if (o.kind !== 'boulder') { o.life = 0; break; } }
        }
      }
    } else {
      const p = s.players[o.owner];
      for (const e of s.enemies) {
        if (!shotTouches(s, o, e, tolShot)) continue;
        const r = hitEnemy(s, o.owner, e, o.dmg, { kind: o.kind, dir: o.vx >= 0 ? 1 : -1, srcX: o.x - o.vx * 4 });
        if (r) {
          o.life = 0;
          if (r === 'hit' && o.kind === 'dart') e.weak = Math.max(e.weak, ITEMS.dart.weakT);
          break;
        }
      }
      if (o.life > 0 && p) {
        for (const pr of s.props) {
          if (pr.broken || pr.alt || Math.abs(pr.x - o.x) > PROP_BODY[pr.kind].bw * P || Math.abs(pr.y - o.y) > tolShot + PROP_BODY[pr.kind].bd * P) continue;
          o.life = 0;
          if (propBreakable(pr)) { pr.hp--; pr.hitT = s.tick; if (pr.hp <= 0) breakProp(s, pr, o.owner); }
          break;
        }
      }
    }
    // 화면 끝까지 날아간다
    if (o.x < s.camX - 20 * P || o.x > s.camX + VIEW_W + 20 * P) o.life = 0;
  }
  s.shots = s.shots.filter((o) => o.life > 0);
}

function shotTouches(s: GameState, o: Shot, e: Enemy, tolShot: number): boolean {
  const d = edef(e);
  if (!enemyHittable(e)) return false;
  if (Math.abs(e.x - o.x) > (hitW(e) + 10) * P || Math.abs(e.y - o.y) > tolShot + idiv(d.bd * P, 2)) return false;
  // 높이: 떠 있는 날개 요괴는 낮게 날아가는 것에 안 맞는다
  if (e.z > o.z + 20 * P || o.z > e.z + d.h * P) return false;
  void s;
  return true;
}

/** 요괴가 쏘는 것 */
export function enemyShot(s: GameState, e: Enemy, kind: ShotKind, speed: number, dmg: number, y = e.y) {
  if (s.shots.length >= LIMITS.shots) return;
  const z = kind === 'boulder' ? BOULDER.z : kind === 'rock' ? ROCK.z * P : 40 * P;
  s.shots.push({ id: s.nextId++, kind, x: e.x + e.dir * (edef(e).bw + 10) * P, y, z, vx: e.dir * speed * P, vz: 0, owner: -1, dmg, life: kind === 'boulder' ? BOULDER.life : ROCK.life + 100, ret: 0, dist: 0, hits: [] });
}

export { addDrop, EDGE, FOE };
