/** 스스로 하는 사람 흉내: 난이도 재기(scripts/bot.ts) · 테스트 · &auto=1. 사람처럼 0.25초마다 한 번 생각한다 */
import type { Input, World } from './world.ts';

export class Bot {
  private t = 0; private stuck = 0; private last = { x: 0, z: 0 };
  /** 뒤로 갈수록 못하는 사람 (예고를 피할 확률) */
  private skill: number; private rnd: () => number;
  constructor(skill = 0.75, rnd: () => number = Math.random) { this.skill = skill; this.rnd = rnd; }
  think(w: World, inp: Input): void {
    const h = w.hero;
    if ((this.t -= 1 / 60) > 0) return;
    this.t = 0.12 + this.rnd() * 0.1;
    inp.mx = inp.mz = 0; inp.attack = false; inp.skill = 0; inp.potion = false;
    if (w.done) return;
    const near = w.nearest(9), close = near ? Math.hypot(near.x - h.x, near.z - h.z) - near.r : 99;
    if (h.hp < w.stats.hp * 0.42) inp.potion = true;
    // 빨간 범위에서 벗어난다
    const bad = w.tells.find((t) => (t.dmg || t.r < 2.2) && (t.shape === 'circle' ? Math.hypot(h.x - t.x, h.z - t.z) < t.r + 0.4 : t.shape === 'ring' ? Math.hypot(h.x - t.x, h.z - t.z) > t.w - 0.5 : Math.abs(Math.atan2(Math.sin(Math.atan2(h.x - t.x, h.z - t.z) - t.dir), Math.cos(Math.atan2(h.x - t.x, h.z - t.z) - t.dir))) < (t.shape === 'cone' ? t.w + 0.1 : 0.4)));
    if (bad && this.rnd() < this.skill) {
      const dx = h.x - bad.x, dz = h.z - bad.z, d = Math.hypot(dx, dz) || 1;
      if (bad.shape === 'ring') { inp.mx = -dx / d; inp.mz = -dz / d; } else if (bad.shape === 'circle') { inp.mx = dx / d + 0.01; inp.mz = dz / d; } else { const s = Math.sin(Math.atan2(dx, dz) - bad.dir) >= 0 ? 1 : -1; inp.mx = Math.cos(bad.dir) * s; inp.mz = -Math.sin(bad.dir) * s; }
      return;
    }
    if (near && close < 8) {
      const o = w.far ? near : h; let crowd = 0; for (const m of w.mobs) if (Math.hypot(m.x - o.x, m.z - o.z) < (w.far ? 3.5 : 5)) crowd += m.role === 'boss' ? 9 : m.trait ? 4 : 1;
      const see = !w.far || w.sees(near);
      if (w.far && close < 2.6 && w.canCast(1) === 'ok') { inp.skill = 1; inp.mx = (h.x - near.x) / (close + 1); inp.mz = (h.z - near.z) / (close + 1); return; }
      if (crowd >= 6 && w.canCast(3) === 'ok') inp.skill = 3;
      else if (crowd >= 4 && w.canCast(2) === 'ok') inp.skill = 2;
      else if (!w.far && crowd >= 2 && w.canCast(1) === 'ok' && h.mp > 30) inp.skill = 1;
      if (inp.skill === 0 && w.hero.hp < w.stats.hp * 0.7 && w.skills[1].heal && w.canCast(1) === 'ok') inp.skill = 1;
      // 멀리 쏘는 직업: 쏘면서 물러난다
      if (w.far && see && close < w.skills[0].r * 0.85) { inp.attack = true; if (close < 4) { const d = Math.hypot(h.x - near.x, h.z - near.z) || 1, x = (h.x - near.x) / d, z = (h.z - near.z) / d; if (w.open(h.x + x, h.z + z)) { inp.mx = x; inp.mz = z; } else { inp.mx = -z; inp.mz = x; } } return; }
      if (!see || close > w.skills[0].r * 0.8) { const p = this.step(w, near.x, near.z); inp.mx = p[0]; inp.mz = p[1]; }
      else inp.attack = true;
      return;
    }
    // 가장 가까운 남은 적에게 (목표는 맨 뒤 방)
    let best = null, bd = 1e9;
    for (const m of w.mobs) { const d = m.room * 40 + Math.hypot(m.x - h.x, m.z - h.z); if (d < bd) { bd = d; best = m; } }
    if (best) { const p = this.step(w, best.x, best.z); inp.mx = p[0]; inp.mz = p[1]; }
  }
  /** 바닥 칸을 따라 가는 길 */
  private step(w: World, tx: number, tz: number): [number, number] {
    const { w: W, h: H, cells } = w.floor, h = w.hero, goal = (tz | 0) * W + (tx | 0), s = (h.z | 0) * W + (h.x | 0);
    if (Math.hypot(h.x - this.last.x, h.z - this.last.z) < 0.05) this.stuck++; else this.stuck = 0;
    this.last = { x: h.x, z: h.z };
    if (this.stuck > 4) { this.stuck = 0; const a = this.rnd() * 6.28; return [Math.sin(a), Math.cos(a)]; }
    const prev = new Int32Array(W * H).fill(-1), q = [goal]; prev[goal] = goal;
    const ok = (c: number) => cells[c] && cells[c - 1] && cells[c + 1] && cells[c - W] && cells[c + W];
    for (let i = 0; i < q.length && prev[s] < 0; i++) for (const n of [q[i] - 1, q[i] + 1, q[i] - W, q[i] + W]) if (prev[n] < 0 && (ok(n) || n === s || (cells[n] && i < 40))) { prev[n] = q[i]; q.push(n); }
    let c = s; for (let i = 0; i < 3 && prev[c] >= 0 && c !== goal; i++) c = prev[c];
    const x = (c % W) + 0.5 - h.x, z = ((c / W) | 0) + 0.5 - h.z, l = Math.hypot(x, z);
    return l < 0.1 ? [tx - h.x, tz - h.z] : [x / l, z / l];
  }
}
