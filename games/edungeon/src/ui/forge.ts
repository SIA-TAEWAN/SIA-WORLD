/** 강화 창: 오를 수치 · 드는 재료 · 확률을 크게 보여 주고, 망치질하는 연출 뒤에 결과를 알린다 */
import { K, TIER3, tier3 } from '../../../../supabase/functions/_shared/edungeon/data.ts';
import { baseOf, canUpgrade, canWear, enhanceCost, enhancePct, itemName, upgradeCost, upgradeTo } from '../../../../supabase/functions/_shared/edungeon/rules.ts';
import { calm } from '../settings';
import { sfx } from '../sfx';
import { $, G, act, buzz, cost, find, gain, itemCell, itemColor, isWorn, on, pop, rise, unpop } from './core';

interface Dot { x: number; y: number; vx: number; vy: number; t: number; max: number; s: number; c: string; g: number; smoke?: boolean }
interface Ring { t: number; max: number; r: number; c: string; w: number }
/** 창 위에 덮은 불티 그림판 */
class Sparks {
  private dots: Dot[] = []; private rings: Ring[] = []; private raf = 0; private last = 0; private c: HTMLCanvasElement; private at: () => { x: number; y: number };
  constructor(c: HTMLCanvasElement, at: () => { x: number; y: number }) { this.c = c; this.at = at; }
  private go(): void { if (!this.raf) { this.last = performance.now(); this.raf = requestAnimationFrame(this.step); } }
  hit(col: string, n: number, v: number, o: { up?: number; g?: number; s?: number; smoke?: boolean; life?: number } = {}): void { const { x, y } = this.at(); for (let i = 0; i < n; i++) { const a = Math.random() * 6.283, q = v * (0.35 + Math.random() * 0.75); this.dots.push({ x, y, vx: Math.cos(a) * q, vy: Math.sin(a) * q - (o.up ?? 60), t: 0, max: (o.life ?? 0.6) * (0.6 + Math.random() * 0.7), s: (o.s ?? 3) * (0.6 + Math.random() * 0.8), c: i % 3 ? col : '#fff6d0', g: o.g ?? 520, smoke: o.smoke }); } this.go(); }
  ring(c: string, r: number, max = 0.55, w = 9): void { this.rings.push({ t: 0, max, r, c, w }); this.go(); }
  private step = (now: number): void => {
    const dt = Math.max(0, Math.min(0.05, (now - this.last) / 1000)), g = this.c.getContext('2d'); this.last = now; if (!this.c.isConnected || !g) { this.raf = 0; return; }
    const d = Math.min(2, devicePixelRatio || 1), W = this.c.clientWidth, H = this.c.clientHeight; if (this.c.width !== Math.round(W * d)) { this.c.width = Math.round(W * d); this.c.height = Math.round(H * d); } g.setTransform(d, 0, 0, d, 0, 0); g.clearRect(0, 0, W, H); const at = this.at();
    g.globalCompositeOperation = 'lighter'; this.rings = this.rings.filter((r) => { r.t += dt; const k = r.t / r.max; if (k >= 1) return false; g.globalAlpha = 1 - k; g.strokeStyle = r.c; g.lineWidth = r.w * (1 - k) + 0.5; g.beginPath(); g.arc(at.x, at.y, r.r * (1 - (1 - k) ** 3), 0, 7); g.stroke(); return true; });
    this.dots = this.dots.filter((p) => { p.t += dt; const k = p.t / p.max; if (k >= 1) return false; p.vy += p.g * dt; p.vx *= 1 - 1.6 * dt; p.x += p.vx * dt; p.y += p.vy * dt; g.globalCompositeOperation = p.smoke ? 'source-over' : 'lighter'; g.globalAlpha = (1 - k) * (p.smoke ? 0.35 : 1);
      if (p.smoke) { g.fillStyle = p.c; g.beginPath(); g.arc(p.x, p.y, p.s * (1 + k * 2), 0, 7); g.fill(); } else { g.strokeStyle = p.c; g.lineWidth = p.s * (1 - k * 0.6); g.lineCap = 'round'; g.beginPath(); g.moveTo(p.x, p.y); g.lineTo(p.x - p.vx * 0.035, p.y - p.vy * 0.035); g.stroke(); } return true; });
    g.globalAlpha = 1; this.raf = this.dots.length || this.rings.length ? requestAnimationFrame(this.step) : 0;
  };
}
const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
/** key: 끼고 있는 칸 (가방의 것이면 끼울 칸으로 셈한다) */
export function forge(id: number, back: () => void, key?: string): void {
  if (!find(id)) { unpop(); return; }
  const p = pop('<canvas class="fgc" aria-hidden="true"></canvas><div class="fgb"></div>'), box = $('.box', p), body = $('.fgb', p); box.classList.add('fg'); let busy = false;
  const cv = $<HTMLCanvasElement>('.fgc', p), fx = new Sparks(cv, () => { const a = $('.fgi', p)?.getBoundingClientRect(), b = cv.getBoundingClientRect(); return a ? { x: a.left + a.width / 2 - b.left, y: a.top + a.height / 2 - b.top } : { x: 0, y: 0 }; });
  const show = (how: '' | 'ok' | 'big' | 'no' = ''): void => {
    const it = find(id)!, max = it.e >= K.maxEnh, c = enhanceCost(it), pc = enhancePct(it.e), short = G.st.gold < c.gold || G.st.dust < c.dust, r = max ? null : rise(it, canWear(G.st, it) ? (key ?? gain(it).key) : null), row = ([n, a, b]: [string, string, string]): string => `<span>${n}</span><i>${a}</i><b class="good">${b} ▲</b>`;
    body.innerHTML = `<div class="fgi ${how}" style="--g:${itemColor(it)}"><i class="rays"></i>${itemCell(it, { big: true })}</div><div class="c" style="color:${itemColor(it)};font-size:18px">${itemName(it)}${isWorn(it) ? ' <span class="wornc">착용 중</span>' : ''}</div>
      <div class="fge ${how}" role="status">${how === 'no' ? '<b class="bad">실패</b><small>장비는 그대로예요</small>' : max ? `<b class="goldc">+${it.e}</b><small>끝까지 강화했어요</small>` : how ? `<b class="goldc">+${it.e} 성공!</b>` : `<b>+${it.e}</b><i>▶</i><b class="good">+${it.e + 1}</b>`}</div>
      ${r ? `<div class="vt fgv">${r.own.map(row).join('')}</div>${r.rows.length ? `<div class="vt fgw">${r.rows.map(row).join('')}</div>` : ''}<div class="fgp"><span>성공 확률</span><div class="bar"><i style="transform:scaleX(${pc / 100});background:${pc >= 85 ? 'var(--good)' : pc >= 55 ? 'var(--gold)' : '#ff8a5a'}"></i></div><b>${pc}%</b></div>${cost(c)}` : ''}
      ${canUpgrade(it) ? (() => { const to = upgradeTo(it), uc = upgradeCost(it), low = G.st.lv < to.l, lack = G.st.gold < uc.gold || G.st.dust < uc.dust; return `<div class="card fgu"><div class="c"><small class="dim">${TIER3[tier3(it.l)]} ▶ ${TIER3[tier3(to.l)]} 승급</small><div><b class="goldc">${baseOf(to)}</b></div></div>${cost(uc)}<button class="btn" type="button" style="width:100%;margin-top:8px" data-up ${low || lack ? 'disabled' : ''}>${low ? `Lv ${to.l}부터` : lack ? '재료가 모자라요' : '승급하기'}</button></div>`; })() : ''}
      <div class="row foot"><button class="btn quiet" type="button" data-b>돌아가기</button>${max ? '' : `<button class="btn gold" type="button" data-go ${short ? 'disabled' : ''}>${short ? '재료가 모자라요' : '강화하기'}</button>`}</div>`;
    on(body, '[data-b]', () => { if (!busy) back(); }); on(body, '[data-go]', () => void go());
    on(body, '[data-up]', () => { if (busy) return; busy = true; void act('upgrade', id).then((r) => { busy = false; if (!cv.isConnected) return; show(r ? 'big' : ''); if (r) { sfx('up_ok'); sfx('up_big'); buzz([30, 40, 90]); if (!calm) { fx.hit(itemColor(find(id)!), 40, 300, { up: 120, s: 3.4, life: 1 }); fx.ring('#fff2c8', 180, 0.7, 12); } } }); });
  };
  const go = async (): Promise<void> => {
    if (busy) return; busy = true; const it = find(id)!, col = itemColor(it), tile = $('.fgi', body); body.querySelectorAll('button').forEach((b) => (b.disabled = true)); body.classList.add('busy');
    const asked = act('enhance', id); // 망치질하는 동안 서버가 정한다
    if (!calm) for (let i = 0; i < 3; i++) { tile.classList.remove('knock'); void tile.offsetWidth; tile.classList.add('knock'); sfx('strike', 0.94 + i * 0.07); buzz(12); fx.hit('#ffb24a', 14 + i * 8, 190 + i * 60); fx.ring('#ffd98a', 46 + i * 10, 0.28, 4); await wait(i === 2 ? 330 : 250); }
    const r = await asked; busy = false; body.classList.remove('busy'); if (!cv.isConnected) return; if (!r) { show(); return; }
    const e = find(id)!.e, big = e >= 7; show(r.ok ? (big ? 'big' : 'ok') : 'no');
    if (!r.ok) { sfx('up_fail'); buzz([30, 40, 30]); fx.hit('#8a8590', 22, 70, { g: -60, up: 20, s: 9, smoke: true, life: 0.9 }); fx.hit('#a0603a', 10, 130, { life: 0.4 }); return; }
    sfx('up_ok', 0.94 + e * 0.02); if (big) sfx('up_big'); buzz(big ? [30, 40, 90] : [20, 30, 40]);
    if (calm) return; fx.hit(col, 34 + e * 6, 260 + e * 18, { up: 110, s: 3.4, life: 0.9 }); fx.hit('#ffd45e', 22 + e * 3, 170, { up: 160, g: 260, s: 2.6, life: 1.2 }); fx.ring('#fff2c8', 150, 0.6, 12); window.setTimeout(() => fx.ring(col, 210, 0.75, 9), 90);
    if (big) { for (const [i, c] of ['#ff7aa8', '#7fd8ff', '#b8ff8a', '#ffd45e'].entries()) window.setTimeout(() => { fx.hit(c, 26, 320, { up: 140, g: 300, s: 3.6, life: 1.2 }); fx.ring(c, 230 + i * 20, 0.7, 7); }, 140 + i * 130); }
  };
  show();
}
