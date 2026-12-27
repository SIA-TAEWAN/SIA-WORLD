/** 스스로 하는 사람 흉내: 난이도 재기(scripts/bot.ts) · 테스트 · &auto=1. 사람처럼 0.25초마다 한 번 생각한다 */
import type { Input, World } from './world.ts';

export class Bot {
  private t = 0; private stuck = 0; private out = 0; private way = 0; private n = 0; private at = { x: 0, z: 0 }; /** 가던 적 (둘 사이를 오가지 않게) */ private aim = -1; private last = { x: 0, z: 0 };
  /** 뒤로 갈수록 못하는 사람 (예고를 피할 확률) */
  private skill: number; private rnd: () => number;
  constructor(skill = 0.75, rnd: () => number = Math.random) { this.skill = skill; this.rnd = rnd; }
  think(w: World, inp: Input): void {
    const h = w.hero;
    if ((this.t -= 1 / 60) > 0) return;
    this.t = 0.12 + this.rnd() * 0.1;
    inp.mx = inp.mz = 0; inp.attack = false; inp.skill = 0; inp.potion = inp.mana = false;
    if (w.done) return;
    const n0 = w.nearest(9), near = n0 && (w.sees(n0) || n0.st !== 'idle') ? n0 : null, close = near ? Math.hypot(near.x - h.x, near.z - h.z) - near.r : 99;
    if (h.hp < w.stats.hp * 0.42) inp.potion = true; if (h.mp < 25 && w.nearest(7)) inp.mana = true;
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
      const can = [1, 2, 3, 4].filter((i) => w.canCast(i) === 'ok'), flee = can.find((i) => w.skills[i].shape === 'roll' || w.skills[i].shape === 'blink');
      if (w.far && close < 2.6 && flee) { inp.skill = flee; inp.mx = (h.x - near.x) / (close + 1); inp.mz = (h.z - near.z) / (close + 1); return; }
      // 스킬은 모양을 보고: 궁극기는 많이 모였을 때, 값싼 것은 둘만 있어도
      for (const i of [3, 4, 2, 1]) {
        const k = w.skills[i]; if (inp.skill || !can.includes(i) || i === flee) continue;
        const cheap = k.cd <= 7, need = k.ult ? 6 : cheap ? 2 : 4;
        if (k.heal && k.shape !== 'summon' && h.hp < w.stats.hp * 0.7) inp.skill = i;
        else if (crowd >= need && (!cheap || h.mp > 30) && (see || k.shape === 'summon' || k.shape === 'buff')) inp.skill = i;
      }
      // 멀리 쏘는 직업: 쏘면서 물러난다
      if (w.far && see && close < w.skills[0].r * 0.85) { inp.attack = true; if (close < 4) { const d = Math.hypot(h.x - near.x, h.z - near.z) || 1, x = (h.x - near.x) / d, z = (h.z - near.z) / d; if (w.open(h.x + x, h.z + z)) { inp.mx = x; inp.mz = z; } else { inp.mx = -z; inp.mz = x; } } return; }
      if (!see || close > w.skills[0].r * 0.8) { const p = this.step(w, near.x, near.z); inp.mx = p[0]; inp.mz = p[1]; }
      else inp.attack = true;
      return;
    }
    // 가까운 상자와 성소는 들렀다 간다
    // 떠도는 구슬은 비켜 선다
    const orb = w.orbs.find((o) => Math.hypot(o.x - h.x, o.z - h.z) < 2.1); if (orb && !near) { const d = Math.hypot(h.x - orb.x, h.z - orb.z) || 1; if (w.open(h.x + (h.x - orb.x) / d, h.z + (h.z - orb.z) / d)) { inp.mx = (h.x - orb.x) / d; inp.mz = (h.z - orb.z) / d; return; } }
    const go = w.things.find((o) => !o.used && o.kind !== 'gate' && !(o.curse && o.wave && o.wave !== 9) && Math.hypot(o.x - h.x, o.z - h.z) < 10 && w.sees(o)); if (go && w.time > w.opened.length * 4 + 4) { const p = this.step(w, go.x, go.z); inp.mx = p[0]; inp.mz = p[1]; return; }
    // 가장 가까운 남은 적에게 (목표는 맨 뒤 방)
    let best = null, bd = 1e9;
    const held = w.seal.open ? -1 : w.floor.mobs.length - 1; // 봉인된 목표는 풀고 나서
    for (const m of w.mobs) { if (m.role === 'goblin' || (m.id === held && !m.summoned)) continue; const d = Math.max(0, m.room) * 40 + Math.hypot(m.x - h.x, m.z - h.z) - (m.id === this.aim ? 6 : 0); if (d < bd) { bd = d; best = m; } }
    let stone = null; if (held >= 0 && w.seal.kind === 'stones') for (const o of w.things) if (o.kind === 'seal' && !o.used) { const d = o.room * 40 + Math.hypot(o.x - h.x, o.z - h.z) - 20; if (d < bd) { bd = d; stone = o; } }
    if (stone) { const p = this.step(w, stone.x, stone.z); inp.mx = p[0]; inp.mz = p[1]; return; }
    if (best) { this.aim = best.id; const p = this.step(w, best.x, best.z); inp.mx = p[0]; inp.mz = p[1]; }
  }
  /** 바닥 칸을 따라 가는 길 */
  private step(w: World, tx: number, tz: number): [number, number] {
    const { w: W, h: H, cells } = w.floor, h = w.hero, goal = (tz | 0) * W + (tx | 0), s = (h.z | 0) * W + (h.x | 0);
    if (Math.hypot(h.x - this.last.x, h.z - this.last.z) < 0.05) this.stuck++; else this.stuck = 0;
    this.last = { x: h.x, z: h.z };
    // 갈림길에서 이쪽저쪽 마음을 바꾸며 제자리걸음을 하면 (12번 생각하는 동안 1칸도 못 가면) 한쪽으로 비켜 선다
    if (++this.n >= 12) { if (Math.hypot(h.x - this.at.x, h.z - this.at.z) < 1) this.stuck = 5; this.at = { x: h.x, z: h.z }; this.n = 0; }
    if (this.stuck > 4) { this.stuck = 0; this.out = 5; this.way = this.rnd() * 6.28; }
    if (this.out > 0) { this.out--; return [Math.sin(this.way), Math.cos(this.way)]; } // 기둥 모서리에 걸리면 잠깐 옆으로 비켜 선다
    const prev = new Int32Array(W * H).fill(-1), q = [goal]; prev[goal] = goal;
    const ok = (c: number) => cells[c] === 1 && cells[c - 1] === 1 && cells[c + 1] === 1 && cells[c - W] === 1 && cells[c + W] === 1;
    for (let i = 0; i < q.length && prev[s] < 0; i++) for (const n of [q[i] - 1, q[i] + 1, q[i] - W, q[i] + W]) if (prev[n] < 0 && (ok(n) || n === s || (cells[n] === 1 && i < 40))) { prev[n] = q[i]; q.push(n); }
    let c = s; for (let i = 0; i < 3 && prev[c] >= 0 && c !== goal; i++) c = prev[c];
    const x = (c % W) + 0.5 - h.x, z = ((c / W) | 0) + 0.5 - h.z, l = Math.hypot(x, z);
    return l < 0.1 ? [tx - h.x, tz - h.z] : [x / l, z / l];
  }
}
