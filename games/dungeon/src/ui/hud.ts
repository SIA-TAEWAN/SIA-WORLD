/**
 * 판 위쪽 정보판 (PRD 「화면 목록」 4): 사람마다 판 하나 (1P 왼쪽 · 2P 오른쪽) — 얼굴 · 체력 · 레벨/경험치 · 금화 ·
 * 장비(무기 +N / 저주 🩸남은 처치 수 / 성스러운 🌟 · 갑옷 · 장신구 3칸 · 깃털) · 걸린 것(가속 · 축복 · 성스러운 일격 · 마력 방패 · 언데드 없애기 기다림) ·
 * 링 칸. 가운데에 공용 이어하기 · 점수. 바뀐 값만 DOM 에 쓴다 (프레임마다 부름).
 */
import {
  ACCESSORIES, BOSSES, CLASSES, ENEMIES, RING_KINDS, RING_NAMES, XP_AT, isCast, type AccId, type GameState, type Hero,
} from '../rules.ts';
import { faceUrl } from '../assets.ts';
import { ringIconHtml } from './icons.ts';

const PANEL = (i: number) => `
  <div class="card p${i}" id="card${i}">
    <div class="face"><img alt=""></div>
    <div class="stats">
      <div class="r1"><b class="cls"></b><span class="lv"></span><span class="gold"></span></div>
      <div class="bar hp"><i class="hpf"></i><span class="hpt"></span></div>
      <div class="bar xp"><i class="xpf"></i></div>
      <div class="r2"><span class="wpn"></span><span class="arm"></span><span class="acc"></span><span class="buf"></span></div>
    </div>
    <button class="slot" type="button" aria-label="링 칸 (누르면 고르기)"><b class="si"></b><small class="sn"></small></button>
    <span class="downtag">쓰러짐</span>
  </div>`;

export class Hud {
  private cache: Record<string, string> = {};
  private n = 0;
  constructor(private root: HTMLElement, private onSlot: () => void) {}

  /** 판을 시작할 때: 사람 수만큼 판을 만든다 (me = 이 기기 사람 — 둘이 하기 손님은 1) */
  setup(s: GameState, me = 0) {
    this.n = s.players.length;
    this.cache = {};
    this.root.innerHTML = `${PANEL(0)}
      <div class="mid"><div class="cont"></div><div class="score"></div></div>
      ${this.n > 1 ? PANEL(1) : ''}
      <button class="iconbtn pause" id="pauseBtn" type="button" aria-label="멈춤">⏸</button>`;
    this.root.classList.toggle('duo', this.n > 1);
    s.players.forEach((p, i) => {
      const c = this.root.querySelector<HTMLElement>(`#card${i}`)!;
      c.querySelector<HTMLImageElement>('img')!.src = faceUrl(p.cls);
      c.querySelector('.cls')!.textContent = this.n > 1 && i === me ? `${CLASSES[p.cls].name} (나)` : CLASSES[p.cls].name;
      if (i === me) c.querySelector('.slot')!.addEventListener('click', () => this.onSlot());
      else c.querySelector<HTMLButtonElement>('.slot')!.disabled = true;
    });
  }

  private set(key: string, v: string, apply: () => void) { if (this.cache[key] !== v) { this.cache[key] = v; apply(); } }
  private q(i: number, sel: string) { return this.root.querySelector<HTMLElement>(`#card${i} ${sel}`)!; }
  private text(i: number, sel: string, v: string) { this.set(`${i}${sel}`, v, () => { this.q(i, sel).textContent = v; }); }
  private html(i: number, sel: string, v: string) { this.set(`${i}${sel}h`, v, () => { this.q(i, sel).innerHTML = v; }); }
  private width(i: number, sel: string, pct: number) { const v = `${Math.max(0, Math.min(100, Math.round(pct)))}%`; this.set(`${i}${sel}w`, v, () => { this.q(i, sel).style.width = v; }); }

  update(s: GameState) {
    s.players.forEach((p, i) => { if (i < this.n) this.panel(s, p, i); });
    const cont = `이어하기 ×${s.continues}`;
    this.set('cont', cont, () => { this.root.querySelector('.mid .cont')!.textContent = cont; });
    const score = s.players.reduce((a, p) => a + p.score, 0).toLocaleString();
    this.set('score', score, () => { this.root.querySelector('.mid .score')!.textContent = score; });
  }

  private panel(s: GameState, p: Hero, i: number) {
    this.text(i, '.lv', `Lv ${p.lv}`);
    this.text(i, '.gold', `🪙 ${p.gold >= 1_000_000 ? '∞' : p.gold}`);
    this.width(i, '.hpf', (p.hp / Math.max(1, p.maxHp)) * 100);
    this.text(i, '.hpt', `${Math.max(0, p.hp)}/${p.maxHp}`);
    const a = XP_AT[p.lv - 1] ?? 0, b = XP_AT[p.lv] ?? a + 1;
    this.width(i, '.xpf', p.lv >= XP_AT.length ? 100 : ((p.xp - a) / Math.max(1, b - a)) * 100);
    // 장비
    const wpn = p.named === 1 ? `<span class="cursed" title="저주받은 무기 — 남은 처치 수">🩸${p.curse}</span>` : p.named === 2 ? '<span class="holyw" title="성스러운 무기">⚔️🌟</span>' : `⚔️+${p.wpn}`;
    this.html(i, '.wpn', wpn);
    this.text(i, '.arm', `🛡️+${p.arm}`);
    const acc = [0, 1, 2].map((k) => { const id = p.acc[k] as AccId | undefined; return id ? `<i title="${ACCESSORIES[id]?.name ?? ''}">${ACCESSORIES[id]?.icon ?? '💠'}</i>` : '<i class="empty">·</i>'; }).join('');
    this.html(i, '.acc', acc + (p.feather ? '<i title="부활 깃털">🪶</i>' : ''));
    // 걸린 것
    const buf: string[] = [];
    if (p.haste > 0) buf.push('<i class="b-haste" title="가속">💨</i>');
    if (p.bless > 0) buf.push('<i class="b-bless" title="축복">🙏</i>');
    if (p.holy > 0) buf.push('<i class="b-holy" title="성스러운 일격">🌟</i>');
    if (p.cls === 'mage') buf.push(`<i class="${p.manaShield ? '' : 'used'}" title="마력 방패 (장마다 한 번)">🔮</i>`);
    if (p.cls === 'cleric') {
      const sp = CLASSES.cleric.special;
      const cd = sp.kind === 'turn' ? sp.cd : 1;
      buf.push(p.spCd > 0 ? `<i class="cd" style="--cd:${Math.round((p.spCd / cd) * 360)}deg" title="언데드 없애기 기다림">☀️</i>` : '<i title="언데드 없애기 준비됨">☀️</i>');
    }
    this.html(i, '.buf', buf.join(''));
    // 링 칸
    const kind = RING_KINDS[p.sel];
    const has = p.ring[p.sel] > 0;
    const dim = has && isCast(kind) && (s.spellLock > 0 || !!s.freeze);
    this.html(i, '.si', has ? ringIconHtml(kind) : '—');
    this.text(i, '.sn', has ? `${RING_NAMES[kind]} ×${p.ring[p.sel]}` : '비었음');
    this.set(`${i}dim`, String(dim), () => this.q(i, '.slot').classList.toggle('dim', dim));
    const down = p.mode !== 'play';
    this.set(`${i}down`, `${p.mode}`, () => {
      const c = this.root.querySelector<HTMLElement>(`#card${i}`)!;
      c.classList.toggle('down', down);
      c.querySelector('.downtag')!.textContent = p.mode === 'gone' ? '나감' : '쓰러짐';
    });
  }
}

/** 보스 체력 막대: 이름 · 체력 · 패턴이 바뀌는 눈금 (100% 빼고) */
export function updateBossBar(el: HTMLElement, s: GameState, cache: Record<string, string>) {
  const boss = s.enemies.find((e) => !!BOSSES[e.kind] && e.st !== 'dying') ?? s.enemies.find((e) => !!BOSSES[e.kind]);
  const show = !!boss && s.bossRoom === 1;
  if (cache.bossShow !== String(show)) { cache.bossShow = String(show); el.classList.toggle('hidden', !show); }
  if (!boss || !show) return;
  if (cache.bossKind !== boss.kind) {
    cache.bossKind = boss.kind;
    const marks = (BOSSES[boss.kind]?.phases ?? []).filter((ph) => ph.fromPct < 100).map((ph) => `<em style="left:${ph.fromPct}%"></em>`).join('');
    el.innerHTML = `<b>${ENEMIES[boss.kind].name}</b><div class="bar"><i></i>${marks}</div>`;
  }
  const w = `${Math.max(0, Math.round((boss.hp / Math.max(1, boss.maxHp)) * 100))}%`;
  if (cache.bossW !== w) { cache.bossW = w; el.querySelector<HTMLElement>('.bar i')!.style.width = w; }
}
