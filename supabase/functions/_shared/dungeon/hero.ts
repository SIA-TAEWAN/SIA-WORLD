/**
 * 사람 한 틱: 걷기 · 콤보 · 점프 · 대시 · 메가크래시 · 특수 버튼 (막기 · 쏘기 · 언데드 없애기 · 상자 따기) · 링 쓰기 · 붙잡힘,
 * 평타가 닿는 것 (요괴 · 소품 · 석상 · 종), 떨어진 것 줍기.
 */
import {
  COMBAT, DEPTH, DROPS, FOE, GIMMICK, HERO_BODY, INPUT, ITEMS, JUMP, LIMITS, P, PERKS, RING_KINDS, SCORE, SPELL, clamp, idiv, isCast, pct,
  type RingKind,
} from './config.ts';
import {
  NONE, gOf, active, airborne, atkOf, cdef, clampHero, edef, emit, hitW, enemyHittable, fixSel, gainGold, giveItem, hitEnemy, makeHoly, statuePos,
  setAct, tip, tryMove, turnRing, u10, walk10, walkPct, type HitOpts, PROP_BODY,
} from './core.ts';
import { itemEffect, spawnShot, turnUndead } from './magic.ts';
import { breakProp, openChest, pushStatue, ringBell } from './stage.ts';
import type { DropKind, Enemy, GameState, Hero, Prop, ShotKind } from './types.ts';

/** 메가크래시: ⚔️ 와 ⤴️ 를 누른 틱 차이가 이 안이면 '같이' */
const MEGA_WINDOW = 4;

const axisX = (inp: number) => ((inp & INPUT.RIGHT) ? 1 : 0) - ((inp & INPUT.LEFT) ? 1 : 0);
const axisY = (inp: number) => ((inp & INPUT.DOWN) ? 1 : 0) - ((inp & INPUT.UP) ? 1 : 0);

// ---------------- 평타가 닿는 것 ----------------

type SwingOpts = Omit<HitOpts, 'dir' | 'srcX'> & { push?: number; vert?: number };

function swingHit(s: GameState, p: Hero, reach: number, dmg: number, o: SwingOpts, back = 12): number {
  if (p.where !== 'main') return 0;
  let n = 0;
  const tol = COMBAT.tol * P;
  for (const e of s.enemies) {
    if (p.hitIds.includes(e.id)) continue;
    const d = edef(e);
    const fx = (e.x - p.x) * p.dir;
    if (fx < -back * P || fx > reach * P + hitW(e) * P) continue;
    if (Math.abs(e.y - p.y) > tol + idiv(d.bd * P, 2)) continue;
    // 올려치기 뒤 내려찍기 (spike) 는 위에서 아래로 찍으므로 발밑 요괴도 닿는다 (낮은 중력에서 더 높이 떠도 같게)
    if (e.z > p.z + 110 * P || (!o.spike && p.z > e.z + d.h * P)) continue;
    if (hitEnemy(s, p.idx, e, dmg, { ...o, dir: p.dir, srcX: p.x, melee: true })) { p.hitIds.push(e.id); n++; }
  }
  n += touchProps(s, p, o, (pr) => {
    const fx = (pr.x - p.x) * p.dir;
    const b = PROP_BODY[pr.kind];
    return fx >= -back * P && fx <= reach * P + b.bw * P && Math.abs(pr.y - p.y) <= tol + b.bd * P && Math.abs(p.z - pr.alt * P) < 70 * P;
  });
  // 석상 밀기: 한 대 = 한 칸 (대시 공격 두 칸), ↑/↓ 를 누르고 있으면 앞뒤로
  for (const st of s.statues) {
    if (p.hitIds.includes(st.id) || p.z > 40 * P) continue;
    const q = statuePos(s, st);
    const fx = (q.x - p.x) * p.dir;
    if (fx < 0 || fx > reach * P + GIMMICK.statueBw * P || Math.abs(q.y - p.y) > tol + GIMMICK.statueBd * P) continue;
    p.hitIds.push(st.id);
    const v = o.vert ?? 0;
    if (pushStatue(s, st.id, v ? 0 : p.dir, v, o.push ?? 1)) n++;
    tip(s, 'statue');
  }
  return n;
}

/** 둘레(반 폭 radius, 깊이는 그 45%) 를 친다 */
function areaHit(s: GameState, p: Hero, cx: number, cy: number, radius: number, dmg: number, o: SwingOpts): number {
  if (p.where !== 'main') return 0;
  let n = 0;
  const ry = idiv(radius * P * 45, 100);
  for (const e of s.enemies) {
    if (p.hitIds.includes(e.id)) continue;
    const d = edef(e);
    if (Math.abs(e.x - cx) > radius * P + hitW(e) * P || Math.abs(e.y - cy) > ry + d.bd * P) continue;
    if (e.z > 150 * P) continue;
    const dir: 1 | -1 = e.x >= cx ? 1 : -1;
    if (hitEnemy(s, p.idx, e, dmg, { ...o, dir, srcX: cx, melee: true, over: true })) { p.hitIds.push(e.id); n++; }
  }
  n += touchProps(s, p, o, (pr) => Math.abs(pr.x - cx) <= radius * P + PROP_BODY[pr.kind].bw * P && Math.abs(pr.y - cy) <= ry + PROP_BODY[pr.kind].bd * P && pr.alt < 60);
  return n;
}

function touchProps(s: GameState, p: Hero, o: SwingOpts, inside: (pr: Prop) => boolean): number {
  let n = 0;
  for (const pr of s.props) {
    if (pr.broken || p.hitIds.includes(pr.id) || !inside(pr)) continue;
    if (pr.kind === 'bell') { p.hitIds.push(pr.id); ringBell(s, pr.sec); n++; continue; }
    if (pr.hp <= 0) continue;
    p.hitIds.push(pr.id);
    pr.hp--;
    pr.hitT = s.tick;
    n++;
    emit(s, { t: 'hit', p: p.idx, e: pr.id, dmg: 0, x: pr.x, y: pr.y, z: 30 * P + pr.alt * P, down: false, kind: 'prop' });
    if (pr.hp <= 0) breakProp(s, pr, p.idx);
  }
  void o;
  return n;
}

/** 공격 시작: 앞쪽 가까운 요괴 깊이 쪽으로 조금 끌림 (조이스틱으로 깊이를 딱 맞추기 어려워서) */
function pull(s: GameState, p: Hero, reach: number) {
  let best: Enemy | null = null;
  let bd = NONE;
  for (const e of s.enemies) {
    if (!enemyHittable(e) || edef(e).ghost) continue;
    const fx = (e.x - p.x) * p.dir;
    if (fx < 0 || fx > (reach + COMBAT.pullReachExtra + hitW(e)) * P) continue;
    if (Math.abs(e.y - p.y) > COMBAT.tol * 2 * P) continue;
    if (best === null || fx < bd) { best = e; bd = fx; }
  }
  if (!best) return;
  const m = clamp(best.y - p.y, -COMBAT.pullMax * P, COMBAT.pullMax * P);
  tryMove(s, 0, p.idx, p, 0, m, HERO_BODY.bw * P, HERO_BODY.bd * P, HERO_BODY.h * P, 0, true);
}

function startCombo(s: GameState, p: Hero, n: number) {
  const c = cdef(p);
  if (n === 0) p.comboHits = 0;
  setAct(p, 'atk');
  p.combo = n;
  p.queued = 0;
  if (p.where === 'main') pull(s, p, c.combo[n].reach);
  emit(s, { t: 'swing', p: p.idx, n });
}

const canMega = (p: Hero) => p.hp * 100 > p.maxHp * cdef(p).mega.minPct;

/** 도적이 딸 수 있는 가까운 상자 (다락 상자는 점프해서) */
function chestNear(s: GameState, p: Hero): Prop | null {
  if (p.cls !== 'thief' || p.where !== 'main') return null;
  for (const pr of s.props) {
    if (pr.broken || pr.kind !== 'chest' || pr.sealed) continue;
    if (Math.abs(pr.x - p.x) <= PERKS.pickReach * P && Math.abs(pr.y - p.y) <= 30 * P && Math.abs(p.z - pr.alt * P) <= 70 * P) return pr;
  }
  return null;
}

/** 수레 옆에서 뛰면 높이 뜀 (다락 상자) */
function nearCart(s: GameState, p: Hero) {
  return s.props.some((pr) => pr.kind === 'cart' && !pr.broken && Math.abs(pr.x - p.x) <= (GIMMICK.cartJumpDist + PROP_BODY.cart.bw) * P && Math.abs(pr.y - p.y) <= 30 * P);
}

/** 붙잡힘: 아무 버튼이나 새로 누르면 한 번 (연타로 빠져나옴) */
function grabbedStep(s: GameState, p: Hero, edge: number) {
  const presses = edge & (INPUT.ATTACK | INPUT.JUMP | INPUT.SPECIAL | INPUT.DASH | INPUT.ITEM | INPUT.LEFT | INPUT.RIGHT);
  if (!presses) return;
  p.grab--;
  if (p.grab > 0) return;
  const e = s.enemies.find((q) => q.id === p.grabBy);
  p.grabBy = 0;
  setAct(p, 'none');
  p.inv = Math.max(p.inv, 40);
  emit(s, { t: 'escape', p: p.idx });
  if (e && e.st === 'grab') { e.st = 'hurt'; e.t = 0; e.cd = edef(e).atk.cd; }
}

// ---------------- 한 틱 ----------------

export function heroStep(s: GameState, p: Hero, inp: number) {
  const c = cdef(p);
  const edge = inp & ~p.prev;
  p.prev = inp;
  if (p.mode !== 'play') return;
  if (p.where === 'wait') return;
  if (p.inv > 0) p.inv--;
  if (p.haste > 0) p.haste--;
  if (p.bless > 0) p.bless--;
  if (p.holy > 0) p.holy--;
  if (p.spCd > 0) p.spCd--;
  if (p.itemCd > 0) p.itemCd--;
  p.actT++;
  if (p.chainT < 999) p.chainT++;
  const bw = HERO_BODY.bw * P, bd = HERO_BODY.bd * P, hh = HERO_BODY.h * P;

  if (p.act === 'grabbed') { grabbedStep(s, p, edge); return; }
  if (p.act === 'frozen') { if (p.actT >= FOE.iceStun) setAct(p, 'none'); return; }

  // 링 돌리기 (언제든)
  if (edge & INPUT.RING_NEXT) turnRing(p, 1);
  if (edge & INPUT.RING_PREV) turnRing(p, -1);

  const ax = axisX(inp), ay = axisY(inp);
  const wp = walkPct(p);
  const vx = idiv(walk10(c.walk10) * wp, 100), vy = idiv(walk10(c.walkY10) * wp, 100);
  if (edge & INPUT.ATTACK) p.atkEdge = s.tick;
  if (edge & INPUT.JUMP) p.jumpEdge = s.tick;
  const megaPress = (inp & INPUT.ATTACK) && (inp & INPUT.JUMP) && (edge & (INPUT.ATTACK | INPUT.JUMP)) && Math.abs(p.atkEdge - p.jumpEdge) <= MEGA_WINDOW;
  const grounded = !airborne(p);

  // 메가크래시: 굳어 있어도 나간다
  if (megaPress && grounded && canMega(p) && (p.act === 'none' || p.act === 'atk' || p.act === 'hurt' || p.act === 'guard' || p.act === 'guardEnd' || p.act === 'land' || p.act === 'shoot')) {
    p.hp = Math.max(1, p.hp - Math.max(1, pct(p.maxHp, c.mega.costPct)));
    setAct(p, 'mega');
    emit(s, { t: 'mega', p: p.idx });
    return;
  }

  // 공중
  if (airborne(p) && (p.act === 'none' || p.act === 'jatk' || p.act === 'downAtk')) {
    if (p.act === 'none' && (edge & INPUT.ATTACK)) {
      if ((inp & INPUT.DOWN) && p.z > 30 * P) { setAct(p, 'downAtk'); p.vz = u10(JUMP.downV10); }
      else if (!p.jatkUsed) { setAct(p, 'jatk'); p.jatkUsed = 1; emit(s, { t: 'swing', p: p.idx, n: 3 }); }
    }
    if (p.act !== 'downAtk' && ax !== 0) p.dir = ax > 0 ? 1 : -1;
    if (p.act !== 'downAtk') tryMove(s, 0, p.idx, p, ax * vx, ay * idiv(vy, 2), bw, bd, hh, 0, true);
    if (p.act === 'jatk' && p.actT >= c.jumpAtk.from) swingHit(s, p, c.jumpAtk.reach, atkOf(p, c.jumpAtk.dmg), { kind: 'jatk', over: true });
    p.vz -= gOf(s);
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
      if (edge & INPUT.JUMP) { setAct(p, 'upper'); emit(s, { t: 'swing', p: p.idx, n: 4 }); if (p.where === 'main') pull(s, p, c.upper.reach); return; }
      if (edge & INPUT.ATTACK) p.queued = 1;
      if (p.actT === h.at) {
        const n = swingHit(s, p, h.reach, atkOf(p, h.dmg), { down: h.down, kind: `atk${p.combo + 1}`, vert: ay });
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
      // 규칙 12: 올려치기 = 올려쳐 띄움 → 따라 뛰어오름 → 꼭대기에서 내려찍어 꽂음 → 착지 충격파 (버튼 한 번에 끝까지, 헛쳐도 이어진다)
      if (p.actT === c.upper.at) {
        swingHit(s, p, c.upper.reach, atkOf(p, c.upper.dmg), { launch: true, kind: 'upper' });
        // 띄운 요괴와 같은 빠르기로 뜬다 (직업의 점프 높이와 상관없이 나란히)
        p.vz = u10(COMBAT.launch10);
        p.z = p.vz;
        // 2 = 올려치기로 뜸 (점프 공격 없음 · 승강대 끝에서 '오른쪽으로 뛰기'로 치지 않는다)
        p.jatkUsed = 2;
        emit(s, { t: 'jump', p: p.idx });
      } else if (p.actT > c.upper.at) {
        // 뜬 요괴가 밀리는 만큼 (틱마다 1px) 같이 나아간다
        tryMove(s, 0, p.idx, p, p.dir * P, 0, bw, bd, hh, 0, true);
        p.vz -= gOf(s);
        p.z += p.vz;
        clampHero(s, p);
        if (p.vz <= 0 || p.actT >= c.upper.at + COMBAT.upperRise) {
          setAct(p, 'downAtk');
          p.combo = 2;
          p.vz = u10(JUMP.downV10);
          emit(s, { t: 'swing', p: p.idx, n: 3 });
          // 공중에 뜬 요괴를 바닥으로 꽂는다 (안 뜬 큰 요괴 · 보스는 그냥 맞는다). 땅에 닿으면 아래 '공중' 의 내려찍기 충격파
          swingHit(s, p, c.upper.reach, atkOf(p, c.downAtk.dmg), { down: true, spike: true, over: true, kind: 'downAtk' });
        }
      }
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
      if (p.actT >= d.at && p.actT <= d.until) swingHit(s, p, d.reach, atkOf(p, d.dmg), { down: true, kind: 'dashAtk', push: 2 });
      clampHero(s, p);
      if (p.actT >= d.len) setAct(p, 'none');
      return;
    }
    case 'slide': {
      const d = c.slide;
      // 도적 구르기: 요괴를 통과 (몸 칸 없음), 피해 없음
      if (p.actT <= d.until) tryMove(s, 0, p.idx, p, p.dir * u10(d.speed10), 0, bw, bd, hh, 0, !d.roll);
      if (p.actT <= d.until && !d.roll) swingHit(s, p, d.reach, atkOf(p, d.dmg), { down: true, kind: 'slide' });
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
      tryMove(s, 0, p.idx, p, idiv(ax * vx * g.walkPct, 100), idiv(ay * vy * g.walkPct, 100), bw, bd, hh, 0, true);
      clampHero(s, p);
      return;
    }
    case 'guardEnd':
      if (p.actT >= (c.special.kind === 'guard' ? c.special.down : 1)) setAct(p, 'none');
      return;
    case 'shoot': {
      const o = c.special.kind === 'shot' ? c.special : null;
      if (!o) { setAct(p, 'none'); return; }
      // 쏜 뒤에는 점프 · 대시로 끊을 수 있다
      if (p.actT > o.at && (edge & (INPUT.JUMP | INPUT.DASH))) { setAct(p, 'none'); break; }
      if (p.actT === o.at && p.where === 'main') { spawnShot(s, p, o.shot); emit(s, { t: 'shoot', p: p.idx, kind: o.shot }); }
      if (p.actT >= o.len) { if (inp & INPUT.SPECIAL) setAct(p, 'shoot'); else setAct(p, 'none'); }
      return;
    }
    case 'turn': {
      const o = c.special.kind === 'turn' ? c.special : null;
      if (!o) { setAct(p, 'none'); return; }
      if (p.actT === o.at) turnUndead(s, p);
      if (p.actT >= o.len) setAct(p, 'none');
      return;
    }
    case 'pick': {
      // 상자 따기: 움직이거나 맞으면 끊김 (맞으면 hurtHero 가 동작을 바꿈)
      const pr = chestNear(s, p);
      if (!pr || ax !== 0 || ay !== 0) { setAct(p, 'none'); return; }
      if (p.actT >= PERKS.pickLen) { openChest(s, pr, p); setAct(p, 'none'); }
      return;
    }
    case 'throw': {
      if (p.actT === ITEMS.throwAt) {
        const kind = RING_KINDS[p.casting] as ShotKind;
        p.casting = -1;
        spawnShot(s, p, kind);
        emit(s, { t: 'throw', p: p.idx, kind });
      }
      if (p.actT >= ITEMS.throwLen) setAct(p, 'none');
      return;
    }
    case 'drink':
      if (p.actT === 15) { itemEffect(s, p, RING_KINDS[p.casting]); p.casting = -1; }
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
      if (p.actT >= 14) { setAct(p, 'none'); fixSel(p); }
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

  // ---- 서 있음 ----
  if (((edge | inp) & INPUT.ATTACK || p.queued) && !(edge & INPUT.JUMP)) {
    if (p.combo === 2 && p.chainT < c.comboRest) { if (edge & INPUT.ATTACK) p.queued = 1; }
    else {
      const next = p.combo >= 0 && p.combo < 2 && p.chainT <= 10 ? p.combo + 1 : 0;
      if (ax !== 0) p.dir = ax > 0 ? 1 : -1;
      startCombo(s, p, next);
      return;
    }
  }
  if (edge & INPUT.JUMP) {
    let v = u10(c.jump10);
    if (nearCart(s, p)) v = idiv(v * GIMMICK.cartJumpPct, 100);
    p.vz = v;
    p.z = p.vz;
    p.jatkUsed = 0;
    emit(s, { t: 'jump', p: p.idx });
    tryMove(s, 0, p.idx, p, ax * vx, 0, bw, bd, hh, 0, true);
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
    if (ax !== 0) p.dir = ax > 0 ? 1 : -1;
    const sp = c.special;
    if (sp.kind === 'guard') { setAct(p, 'guard'); p.guard = 0; return; }
    // 도적: 상자 옆이면 따기
    if ((edge & INPUT.SPECIAL) && chestNear(s, p)) { setAct(p, 'pick'); tip(s, 'pick'); return; }
    if (sp.kind === 'turn') {
      if ((edge & INPUT.SPECIAL) && p.spCd === 0) { setAct(p, 'turn'); p.spCd = sp.cd; }
      return;
    }
    if (p.where === 'main') { setAct(p, 'shoot'); return; }
  }
  if (edge & INPUT.ITEM) {
    const k = p.sel;
    const kind = RING_KINDS[k];
    if (p.ring[k] > 0 && useRing(s, p, k, kind)) return;
  }
  // 걷기
  if (ax !== 0) p.dir = ax > 0 ? 1 : -1;
  if (ax !== 0 || ay !== 0) tryMove(s, 0, p.idx, p, ax * vx, ay * vy, bw, bd, hh, 0, true);
  clampHero(s, p);
}

/** 링 칸 쓰기. 썼으면 true */
function useRing(s: GameState, p: Hero, k: number, kind: RingKind): boolean {
  if (isCast(kind)) {
    if (s.freeze || s.spellLock > 0 || p.where !== 'main') return false;
    setAct(p, 'cast');
    p.casting = k;
    emit(s, { t: 'cast', p: p.idx, k });
    tip(s, 'spell');
    return true;
  }
  if (kind === 'potion' || kind === 'bigPotion' || kind === 'cloak') {
    p.ring[k]--;
    setAct(p, 'drink');
    p.casting = k;
    fixSel(p);
    return true;
  }
  if (p.where !== 'main' || s.shots.length >= LIMITS.shots || p.itemCd > 0) return false;
  p.ring[k]--;
  p.itemCd = ITEMS.throwCd;
  setAct(p, 'throw');
  p.casting = k;
  fixSel(p);
  return true;
}

// ---------------- 줍기 ----------------

export function dropStep(s: GameState) {
  for (const d of s.drops) {
    if (d.z > 0 || d.vz > 0) { d.vz -= gOf(s); d.z = Math.max(0, d.z + d.vz); if (d.z === 0) d.vz = 0; }
    if (d.life > 0) { d.life--; if (d.life === 0) d.value = -1; }
    if (d.value < 0) continue;
    // 저주받은 무기는 저절로 줍지 않는다 (화면이 묻고 'curse' 명령)
    if (d.kind === 'cursed') {
      for (const p of s.players) {
        if (p.mode !== 'play' || (p.where === 'room') !== (d.room === 1) || p.where === 'wait') continue;
        if (Math.abs(p.x - d.x) <= DROPS.pickX * P && Math.abs(p.y - d.y) <= DROPS.pickY * P && p.z < 30 * P && s.tick % 30 === 0) emit(s, { t: 'curseAsk', p: p.idx, drop: d.id });
      }
      continue;
    }
    for (const p of s.players) {
      if (p.mode !== 'play' || p.where === 'wait' || (p.where === 'room') !== (d.room === 1)) continue;
      if (p.z > 30 * P || Math.abs(p.x - d.x) > DROPS.pickX * P || Math.abs(p.y - d.y) > DROPS.pickY * P) continue;
      if (d.kind === 'food' && p.hp >= p.maxHp) continue;
      if (!pick(s, p, d.kind, d.value, d.item)) continue;
      d.value = -1;
      break;
    }
  }
  s.drops = s.drops.filter((d) => d.value >= 0);
}

function pick(s: GameState, p: Hero, kind: DropKind, value: number, item: string): boolean {
  if (kind === 'item') {
    if (!giveItem(s, p, item)) return false;
  } else if (kind === 'gold') gainGold(s, p, value);
  else if (kind === 'gem') { gainGold(s, null, value); p.score += SCORE.gem; }
  else if (kind === 'food') p.hp = Math.min(p.maxHp, p.hp + value);
  else if (kind === 'holy') {
    // 성검 자리의 보물: 저주받았으면 바로 풀림, 이미 성스러우면 금화
    if (p.named === 2) gainGold(s, p, 500);
    else makeHoly(s, p, 'shrine');
  }
  emit(s, { t: 'pick', p: p.idx, kind, value, item });
  return true;
}

export { active };
