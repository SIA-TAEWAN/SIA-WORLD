/**
 * 간단한 자동 플레이 (테스트 · npm run bot): 갇힌 거품 · 특수 거품 · 간식을 쫓아 터뜨리고, 아니면 요괴와 같은 높이로 가서 쏜다.
 * 엔진 상태만 읽고 입력 비트만 돌려준다 (엔진 rng 는 건드리지 않는다).
 */
import { BODY, INPUT, TILE, type GameState } from './rules.ts';

const T = TILE;

export interface BotMemo { lastX: number; lastY: number; still: number; wander: number; wanderDir: number; n: number }
export const newBotMemo = (): BotMemo => ({ lastX: 0, lastY: 0, still: 0, wander: 0, wanderDir: 1, n: 0 });

export function botInput(s: GameState, pi: number, m: BotMemo): number {
  const p = s.players[pi];
  if (!p || p.mode !== 'play' || p.carried) return 0;
  m.n++;
  let inp = 0;
  const jumpEdge = !(p.prev & INPUT.JUMP);
  const fireEdge = !(p.prev & INPUT.FIRE);
  // 같은 자리에 오래 있으면 잠깐 아무 쪽으로
  if (Math.abs(p.x - m.lastX) < 64 && Math.abs(p.y - m.lastY) < 64) m.still++; else m.still = 0;
  m.lastX = p.x; m.lastY = p.y;
  if (m.still > 90) { m.wander = 40; m.wanderDir = (m.n >> 3) & 1 ? 1 : -1; m.still = 0; }
  if (m.wander > 0) {
    m.wander--;
    return (m.wanderDir > 0 ? INPUT.RIGHT : INPUT.LEFT) | (p.grounded && jumpEdge && m.wander % 20 === 0 ? INPUT.JUMP : 0);
  }
  const go = (dx: number) => (dx > 96 ? INPUT.RIGHT : dx < -96 ? INPUT.LEFT : 0);
  // 1) 터뜨릴 거품 (갇힌 · 특수 · 글자) 이나 간식 · 아이템
  let tgt: { x: number; y: number } | null = null;
  let bd = Infinity;
  for (const b of s.bubbles) {
    if (b.phase !== 'float' || b.kind === 'empty') continue;
    const d = Math.abs(b.x - p.x) + Math.abs(b.y - p.y);
    if (d < bd) { bd = d; tgt = b; }
  }
  if (!tgt) for (const it of s.items) {
    const d = Math.abs(it.x - p.x) + Math.abs(it.y - p.y);
    if (d < bd && d < 12 * T) { bd = d; tgt = it; }
  }
  const enemies = s.enemies.filter((e) => e.type !== 'reaper');
  const boss = s.boss && !s.boss.dying ? { x: s.boss.x + T, y: s.boss.y + T } : null;
  if (tgt && (enemies.length === 0 || bd < 10 * T)) {
    const dx = tgt.x - p.x;
    inp |= go(dx);
    if (tgt.y < p.y - T && p.grounded && jumpEdge) inp |= INPUT.JUMP;
    else if (tgt.y < p.y - T && !p.grounded && p.vy < 0) inp |= INPUT.JUMP & p.prev;
    if (enemies.length && fireEdge && m.n % 4 === 0) inp |= INPUT.FIRE;
    return inp;
  }
  // 2) 요괴 · 대장
  let e: { x: number; y: number } | null = boss;
  bd = Infinity;
  for (const o of enemies) {
    const d = Math.abs(o.x - p.x) + 2 * Math.abs(o.y - p.y);
    if (d < bd) { bd = d; e = o; }
  }
  if (!e) return go(15 * T - p.x);
  const dx = e.x - p.x;
  const dy = e.y - p.y;
  if (Math.abs(dy) < T + 64 || boss) {
    // 같은 높이: 그쪽을 보고 쏜다, 너무 가까우면 물러선다
    const face = dx >= 0 ? 1 : -1;
    if (Math.abs(dx) < BODY + 160 && !boss) inp |= face > 0 ? INPUT.LEFT : INPUT.RIGHT;
    else if (p.dir !== face) inp |= face > 0 ? INPUT.RIGHT : INPUT.LEFT;
    else if (Math.abs(dx) > 8 * T) inp |= go(dx);
    if (fireEdge && p.dir === face) inp |= INPUT.FIRE;
    if (boss && p.grounded && jumpEdge && m.n % 50 === 0) inp |= INPUT.JUMP;
    return inp;
  }
  inp |= go(dx);
  if (dy < 0 && p.grounded && jumpEdge) inp |= INPUT.JUMP;
  if (fireEdge && m.n % 6 === 0) inp |= INPUT.FIRE;
  return inp;
}
