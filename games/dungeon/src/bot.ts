/**
 * 자동 플레이 봇 (npm run bot · 테스트 · ?bot=1). 엔진 상태만 보고 입력 비트를 낸다 — 사람처럼 누른 값이 그대로 기록된다.
 * 가까운 요괴 옆 (같은 깊이) 으로 가서 ⚔️ 를 누르고 있고, 날아오는 밤송이는 점프, 보스의 돌진 줄 · 내려찍기 그림자는 피한다.
 * 이어하기 같은 명령은 부르는 쪽(scripts/bot-run.ts)이 낸다.
 */
import { CLASSES, COMBAT, ENEMIES, INPUT, P, RING_KINDS, VIEW_W, type Enemy, type GameState } from './rules.ts';

export interface BotMemo { t: number; last: number; stuck: number; lastX: number }
export const newBotMemo = (): BotMemo => ({ t: 0, last: 0, stuck: 0, lastX: 0 });

const hittable = (e: Enemy) => e.st !== 'dying' && e.st !== 'down' && e.st !== 'getup' && e.st !== 'enter' && e.st !== 'bUp' && e.st !== 'bAir';

export function botInput(s: GameState, pi: number, m: BotMemo): number {
  m.t++;
  const p = s.players[pi];
  if (!p || p.mode !== 'play') return 0;
  if (s.phase === 'intro') return m.t % 2 ? INPUT.ATTACK : 0;
  if (s.phase !== 'play' || s.freeze) return 0;
  let v = 0;
  const tap = (bit: number) => { if (!(m.last & bit)) v |= bit; };

  // 체력이 낮으면 포션
  const potion = RING_KINDS.indexOf('potion');
  if (p.hp * 100 < p.maxHp * 35 && p.ring[potion] > 0 && p.act === 'none') {
    if (p.sel !== potion) tap(INPUT.RING_NEXT); else tap(INPUT.ITEM);
    m.last = v;
    return v;
  }
  // 밤송이가 날아오면 점프
  for (const o of s.shots) {
    if (o.owner >= 0) continue;
    const ahead = (p.x - o.x) * Math.sign(o.vx);
    if (ahead > 0 && ahead < 110 * P && Math.abs(o.y - p.y) < 30 * P && p.z === 0) { tap(INPUT.JUMP); m.last = v; return v; }
  }

  const foes = s.enemies.filter((e) => e.st !== 'dying' && e.x > s.camX - 20 * P && e.x < s.camX + VIEW_W + 20 * P);
  const boss = foes.find((e) => e.kind === 'bigWisp');
  // 보스: 돌진 줄 · 그림자 피하기
  if (boss && (boss.st === 'bWarn' || boss.st === 'bCharge') && Math.abs(boss.y - p.y) < 70 * P) {
    v |= boss.y >= p.y ? INPUT.UP : INPUT.DOWN;
    if (Math.abs(boss.x - p.x) < 150 * P) v |= boss.x >= p.x ? INPUT.LEFT : INPUT.RIGHT;
    if (p.y < 30 * P) v = (v & ~INPUT.UP) | INPUT.DOWN;
    if (p.y > 126 * P) v = (v & ~INPUT.DOWN) | INPUT.UP;
    m.last = v;
    return v;
  }
  if (boss && boss.st === 'bAir' && Math.abs(boss.aimX - p.x) < 170 * P && Math.abs(boss.aimY - p.y) < 70 * P) {
    v |= boss.aimX >= p.x ? INPUT.LEFT : INPUT.RIGHT;
    v |= boss.aimY >= p.y ? INPUT.UP : INPUT.DOWN;
    m.last = v;
    return v;
  }

  // 둘러싸이면 메가크래시
  const near = foes.filter((e) => hittable(e) && Math.abs(e.x - p.x) < 110 * P && Math.abs(e.y - p.y) < 40 * P).length;
  if (near >= 3 && p.hp * 100 > p.maxHp * 40 && (p.act === 'none' || p.act === 'hurt')) {
    if (!(m.last & (INPUT.ATTACK | INPUT.JUMP))) { v = INPUT.ATTACK | INPUT.JUMP; m.last = v; return v; }
  }

  // 가까운 요괴
  let tgt: Enemy | null = null;
  let bd = 0;
  for (const e of foes) {
    if (!hittable(e)) continue;
    const d = Math.abs(e.x - p.x) + Math.abs(e.y - p.y) * 2;
    if (!tgt || d < bd) { tgt = e; bd = d; }
  }
  // 막힌 소품은 부순다
  const prop = s.props.find((o) => !o.broken && Math.abs(o.x - p.x) < 90 * P && Math.abs(o.y - p.y) < 26 * P && (o.x - p.x) * p.dir > 0);
  if (!tgt) {
    if (prop) { v |= INPUT.ATTACK; m.last = v; return v; }
    if (s.lock) { m.last = 0; return 0; }
    v |= INPUT.RIGHT;
    const mid = 78 * P;
    if (p.x === m.lastX) m.stuck++; else m.stuck = 0;
    m.lastX = p.x;
    if (m.stuck > 10) v |= (m.t >> 5) % 2 ? INPUT.UP : INPUT.DOWN;
    else if (Math.abs(p.y - mid) > 30 * P) v |= p.y < mid ? INPUT.DOWN : INPUT.UP;
    m.last = v;
    return v;
  }
  // 마법사: 주문 (요괴가 셋 넘게 보이면) · 멀리서 마법 구슬
  if (p.cls === 'mage') {
    const arrow = RING_KINDS.indexOf('arrow');
    if (p.ring[arrow] > 0 && s.spellLock === 0 && foes.filter(hittable).length >= 3 && p.act === 'none') {
      if (p.sel !== arrow) tap(INPUT.RING_NEXT); else tap(INPUT.ITEM);
      m.last = v;
      return v;
    }
    const adx = Math.abs(tgt.x - p.x);
    if (Math.abs(tgt.y - p.y) <= COMBAT.tol * P && adx > 160 * P && adx < 520 * P && tgt.kind !== 'bigWisp') {
      if ((tgt.x - p.x) * p.dir < 0) v |= tgt.x > p.x ? INPUT.RIGHT : INPUT.LEFT;
      else v |= INPUT.SPECIAL;
      m.last = v;
      return v;
    }
  }
  const d = ENEMIES[tgt.kind];
  const side = p.x >= tgt.x ? 1 : -1;
  const reach = Math.min(70, CLASSES[p.cls].combo[0].reach);
  const wantX = tgt.x + side * (reach + d.bw - 20) * P;
  const dx = wantX - p.x;
  const dy = tgt.y - p.y;
  const aligned = Math.abs(dy) <= (COMBAT.tol - 4) * P;
  const inRange = Math.abs(tgt.x - p.x) <= (reach + d.bw) * P;
  const facing = (tgt.x - p.x) * p.dir > 0;
  if (aligned && inRange) {
    if (!facing) v |= tgt.x > p.x ? INPUT.RIGHT : INPUT.LEFT;
    // 보스는 빈틈에만 붙어 친다
    if (tgt.kind !== 'bigWisp' || tgt.st === 'bGap' || tgt.st === 'bStag' || tgt.st === 'chase' || tgt.st === 'bSummon') v |= INPUT.ATTACK;
    m.last = v;
    return v;
  }
  if (Math.abs(dx) > 6 * P) v |= dx > 0 ? INPUT.RIGHT : INPUT.LEFT;
  if (Math.abs(dy) > 4 * P) v |= dy > 0 ? INPUT.DOWN : INPUT.UP;
  // 멀면 대시로 파고들기
  if (Math.abs(dx) > 260 * P && Math.abs(dy) < 20 * P && p.act === 'none' && tgt.kind !== 'bigWisp') tap(INPUT.DASH);
  m.last = v;
  return v;
}
