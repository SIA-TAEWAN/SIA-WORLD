/**
 * 장 사이 화면 (판 위 HTML 창, 엔진 phase 를 그대로 보여 준다 — 틱은 계속 흐른다):
 *  - clear  장 결과: 걸린 시간 · 시간 보너스 · 이어하기 안 씀 · 경험치 · 금화를 세어 올리고, 레벨 업 (lv0 → lv). [계속] = skip
 *  - shop   상점: SHOP 에서 이 장까지 열린 것, 사람마다 금화. 못 사는 것은 흐리게 (금화 · 이미 있음 · 가득 · 깃털 한도). [다 샀어요] = shopDone.
 *           둘이 하기는 60초 (SHOP_RULES.duoTicks) 남은 시간 · 친구 상태
 *  - route  갈림길: 8장 길 지도 (지나온 길 · 지금 고를 곳) + 고를 지역 카드 (없는 장은 '준비 중'), 10초 (GIMMICK.routeTicks)
 * 명령은 queue(p, kind, value) 로 (다음 틱에 적용).
 */
import {
  CHAPTER_COUNT, ENDINGS, GIMMICK, ITEMS, MAGIC_RINGS, REGIONS, ROUTES, SHOP, SHOP_RULES, chapterOf, endingExtra, endingOf, hasChapter, isMagicRing, ringIndex, ringItemOf,
  type CommandKind, type GameState, type Hero, type ShopItem,
} from '../rules.ts';
import { bgUrl, faceUrl, localArt } from '../assets.ts';
import { esc, toast } from './dom.ts';
import { itemIconHtml } from './icons.ts';

export const ZODIAC_EMOJI: Record<string, string> = {
  rat: '🐭', ox: '🐮', tiger: '🐯', rabbit: '🐰', dragon: '🐲', snake: '🐍', horse: '🐴', sheep: '🐑', monkey: '🐵', rooster: '🐔', dog: '🐶', pig: '🐷',
};

/** 갈림길 지도의 양피지 (public/art/bg/map.webp) — CSS 변수에는 전체 주소로 */
const PARCH = () => `--map:url('${localArt('bg/map.webp')}')`;

export interface ScreenCtx {
  queue(p: number, kind: CommandKind, value: number): void;
  sfx(name: string): void;
}

/** 이 사람이 이 물건을 살 수 있나: '' = 됨, 아니면 까닭 */
export function shopBlock(_s: GameState, p: Hero, it: ShopItem): string {
  if (p.mode === 'gone') return '나감';
  if (it.code === 'weapon1' || it.code === 'weapon2') { if (p.named) return '이름 있는 무기'; if (p.wpn >= Number(it.code.slice(6))) return '있음'; }
  if (it.code === 'armor1' || it.code === 'armor2') { if (p.arm >= Number(it.code.slice(5))) return '있음'; }
  if (it.code.startsWith('acc:')) { if (p.acc.includes(it.code.slice(4))) return '있음'; if (p.acc.length >= 3) return '칸 가득'; }
  if (it.code === 'feather') { if (p.feather >= 1) return '있음'; if (p.feathersBought >= SHOP_RULES.featherPerRun) return '이번 판 끝'; }
  const ri = ringItemOf(it.code);
  if (ri) { const max = isMagicRing(ri.k) ? MAGIC_RINGS[ri.k as keyof typeof MAGIC_RINGS].max : ITEMS.maxStack; if (p.ring[ringIndex(ri.k)] >= max) return '가득'; if (max - p.ring[ringIndex(ri.k)] < ri.n) return '칸 부족'; }
  if (p.gold < it.price) return '금화 부족';
  return '';
}

/** shopBlock 의 짧은 까닭 → 눌렀을 때 알려 주는 한 줄 */
const WHY: Record<string, string> = {
  '있음': '이미 가지고 있어요',
  '칸 가득': '장신구는 3개까지예요',
  '가득': '더 가질 수 없어요 — 가득 찼어요',
  '칸 부족': '링에 남은 자리가 모자라요',
  '이번 판 끝': '이번 판에는 더 살 수 없어요',
  '이름 있는 무기': '이름 있는 무기를 들고 있어서 바꿀 수 없어요',
  '다 샀음': '[다 샀어요]를 눌러서 더 살 수 없어요',
};

const CALM = () => typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
/** 장 클리어 카드 뒤의 색종이 (한 번 떨어지고 끝) */
function confettiHtml(n = 36): string {
  if (CALM()) return '';
  const colors = ['#ffd34d', '#ff8fa3', '#7fd4ff', '#8fe08a', '#c9a6ff', '#ffffff'];
  let h = '';
  for (let i = 0; i < n; i++) h += `<i style="left:${(Math.random() * 100).toFixed(1)}%;background:${colors[i % colors.length]};--dx:${Math.round((Math.random() - 0.5) * 140)}px;--r:${Math.round((Math.random() - 0.5) * 900)}deg;animation-delay:${(Math.random() * 0.6).toFixed(2)}s;animation-duration:${(1.6 + Math.random()).toFixed(2)}s"></i>`;
  return `<div class="confetti" aria-hidden="true">${h}</div>`;
}

export class PhaseScreens {
  private key = '';
  private shown = '';
  /** 이 기기 사람 (둘이 하기 손님은 1) — 명령은 이 사람 것으로 */
  me = 0;
  constructor(private el: HTMLElement, ctx: ScreenCtx) {
    el.addEventListener('click', (e) => {
      const b = e.target instanceof Element ? e.target.closest<HTMLElement>('[data-act],[data-buy],[data-route]') : null;
      if (!b) {
        // 살 수 없는 물건을 눌렀을 때: 꺼진 단추는 click 이 오지 않아 (CSS 로 손가락을 통과시킨다) 누른 자리로 찾아 까닭을 알려 준다
        const me = e as MouseEvent;
        for (const no of el.querySelectorAll<HTMLElement>('.shop-it[data-why]')) {
          const r = no.getBoundingClientRect();
          if (me.clientX >= r.left && me.clientX <= r.right && me.clientY >= r.top && me.clientY <= r.bottom) { toast(no.dataset.why!, 1600); break; }
        }
        return;
      }
      if ((b as HTMLButtonElement).disabled) return;
      if (b.dataset.buy !== undefined) { ctx.queue(this.me, 'buy', Number(b.dataset.buy)); ctx.sfx('coin'); this.bought = Number(b.dataset.buy); this.boughtAt = performance.now(); return; }
      if (b.dataset.route !== undefined) { ctx.queue(this.me, 'route', Number(b.dataset.route)); ctx.sfx('click'); this.picked = Number(b.dataset.route); this.key = ''; return; }
      const a = b.dataset.act;
      ctx.sfx('click');
      if (a === 'skip') ctx.queue(this.me, 'skip', 0);
      if (a === 'done') ctx.queue(this.me, 'shopDone', 0);
    });
  }
  private picked = -1;
  /** 방금 산 물건 (카드가 통통 튄다) · 금화 숫자가 내려가는 중 · 이 화면을 처음 그렸나 (들어오는 움직임은 처음 한 번만) */
  private bought = -1;
  private boughtAt = 0;
  private gold0 = -1;
  private goldRaf = 0;
  private fresh = true;

  /** 지금 보이는 장 사이 화면 ('' = 없음) */
  get active() { return this.shown; }

  update(s: GameState) {
    const ph = s.phase === 'clear' || s.phase === 'shop' || s.phase === 'route' ? s.phase : '';
    if (ph !== this.shown) {
      this.shown = ph;
      this.key = '';
      this.picked = -1;
      this.gold0 = -1;
      this.fresh = true;
      cancelAnimationFrame(this.goldRaf);
      this.el.classList.toggle('hidden', !ph);
      if (!ph) { this.el.innerHTML = ''; return; }
    }
    if (ph === 'clear') this.clear(s);
    else if (ph === 'shop') this.shop(s);
    else if (ph === 'route') this.route(s);
  }

  /** 화면을 새로 그린다 (key 가 바뀔 때만 — 버튼 · 고른 것이 바뀔 때). 초 · 세어 올리는 숫자는 live 로 글자만 바꾼다:
   *  버튼을 매초 새로 만들면 천천히 누른 손가락이 새 버튼에서 떼어져 눌리지 않는다 */
  private put(key: string, html: () => string, live: Record<string, string> = {}) {
    if (key !== this.key) {
      this.key = key;
      this.live = {};
      this.el.innerHTML = html();
      // 같은 화면을 다시 그릴 때 (물건을 삼 · 길을 고름) 는 카드가 다시 튀어나오지 않게
      if (!this.fresh) this.el.querySelector('.phase-card')?.classList.add('still');
      this.fresh = false;
    }
    for (const [k, v] of Object.entries(live)) {
      if (this.live[k] === v) continue;
      this.live[k] = v;
      this.el.querySelectorAll(`[data-live="${k}"]`).forEach((e) => { e.textContent = v; });
    }
  }
  private live: Record<string, string> = {};

  // ---------------- 장 결과 ----------------
  private clear(s: GameState) {
    const r = s.result;
    if (!r) return;
    const k = Math.min(1, s.phaseT / 70);
    const left = Math.max(0, Math.ceil((GIMMICK.resultLen - s.phaseT) / 60));
    const n = (v: number) => Math.round(v * k).toLocaleString();
    const live: Record<string, string> = {
      left: String(left), tb: `+${n(r.timeBonus)}`, nc: r.noContinue ? `+${n(r.noContinue)}` : '—', xp: `+${n(r.xp)}`, gold: `🪙 +${n(r.gold)}`,
    };
    s.players.forEach((p, i) => { live[`up${i}`] = p.lv > (r.lv0[i] ?? p.lv) && k >= 1 ? '레벨 업!' : ''; });
    this.put(`c|${s.chapter}|${s.players.length}`, () => {
      const ch = chapterOf(s);
      const lv = s.players.map((p, i) => `<div class="lvrow"><img src="${faceUrl(p.cls)}" alt=""><span>Lv ${r.lv0[i] ?? p.lv} → <b>${p.lv}</b></span><em class="up" data-live="up${i}"></em></div>`).join('');
      return `${confettiHtml()}<div class="panel phase-card clear-card">
        <h3>${s.chapter}장 ${esc(ch.name)} 클리어! 🎉</h3>
        <div class="tally">
          <div class="row"><span>걸린 시간</span><b>${Math.floor(r.sec / 60)}분 ${r.sec % 60}초</b></div>
          <div class="row"><span>시간 보너스</span><b data-live="tb"></b></div>
          <div class="row"><span>이어하기 안 씀</span><b data-live="nc"></b></div>
          <div class="row"><span>얻은 경험치</span><b data-live="xp"></b></div>
          <div class="row"><span>얻은 금화</span><b data-live="gold"></b></div>
        </div>
        <div class="lvs">${lv}</div>
        <button class="btn primary" type="button" data-act="skip">${s.chapter >= CHAPTER_COUNT ? '엔딩으로' : '상점으로'} ▶ <small data-live="left"></small></button>
      </div>`;
    }, live);
  }

  // ---------------- 상점 ----------------
  private shop(s: GameState) {
    const me = s.players[this.me] ?? s.players[0];
    const duo = s.players.length === 2;
    const left = duo ? Math.max(0, Math.ceil((SHOP_RULES.duoTicks - s.phaseT) / 60)) : -1;
    const fr = duo ? s.players[1 - this.me] : null;
    const items = SHOP.map((it, i) => ({ it, i })).filter((o) => s.chapter >= o.it.from);
    const blocks = items.map((o) => shopBlock(s, me, o.it));
    const key = ['s', me.gold, me.ring.join(','), me.wpn, me.arm, me.acc.join(','), me.feather, me.feathersBought, me.shopDone, me.named, left >= 0,
      fr ? `${fr.gold}|${fr.shopDone}|${fr.mode}` : ''].join('|');
    this.put(key, () => {
      const cards = items.map((o, j) => {
        const why = blocks[j] || (me.shopDone ? '다 샀음' : '');
        const icon = itemIconHtml(o.it.code, o.it.icon);
        const got = o.i === this.bought && performance.now() - this.boughtAt < 700 ? ' got' : '';
        return `<button class="shop-it ${why ? 'no' : ''}${got}" type="button" data-buy="${o.i}" ${why ? `disabled data-why="${esc(why === '금화 부족' ? `금화가 ${o.it.price - me.gold} 모자라요` : WHY[why] ?? why)}"` : ''}>
          <span class="ic">${icon}</span><b>${esc(o.it.name)}</b>${o.it.note ? `<small>${esc(o.it.note)}</small>` : ''}
          <span class="pr">🪙 ${o.it.price}</span>${blocks[j] && blocks[j] !== '금화 부족' ? `<em>${blocks[j]}</em>` : ''}</button>`;
      }).join('');
      const gear = `⚔️${me.named === 1 ? `🩸${me.curse}` : me.named === 2 ? '🌟' : `+${me.wpn}`} · 🛡️+${me.arm} · 장신구 ${me.acc.length}/3${me.feather ? ' · 🪶' : ''}`;
      const friend = fr ? `<div class="friend"><img src="${faceUrl(fr.cls)}" alt=""> 친구 🪙 ${fr.gold} · ${fr.mode === 'gone' ? '나감' : fr.shopDone ? '다 샀어요 ✓' : '고르는 중…'}</div>` : '';
      const wait = me.shopDone ? '<div class="wait">친구를 기다려요…</div>' : fr && fr.shopDone ? '<div class="wait">친구가 기다려요!</div>' : '';
      return `<div class="panel phase-card shop-card">
        <div class="shop-head"><h3>🏪 상점</h3><span class="mygold">🪙 ${me.gold}</span><span class="gear">${gear}</span>${left >= 0 ? '<span class="timer" data-live="left"></span>' : ''}</div>
        ${friend}
        <div class="shop-grid">${cards}</div>
        <div class="shop-foot"><small>금화 · 장비는 이번 판에서만 써요</small>${wait}<button class="btn primary" type="button" data-act="done" ${me.shopDone ? 'disabled' : ''}>다 샀어요 ▶</button></div>
      </div>`;
    }, { left: `⏱ ${left}` });
    if (this.gold0 >= 0 && me.gold < this.gold0) this.tickGold(this.gold0, me.gold);
    this.gold0 = me.gold;
  }
  /** 금화 숫자가 내려간다 (화면 글자만) */
  private tickGold(from: number, to: number) {
    cancelAnimationFrame(this.goldRaf);
    const el = this.el.querySelector<HTMLElement>('.mygold');
    if (!el || CALM()) return;
    el.classList.add('spend');
    const t0 = performance.now();
    const step = (now: number) => {
      if (!el.isConnected) return;
      const k = Math.min(1, (now - t0) / 420);
      el.textContent = `🪙 ${Math.round(from + (to - from) * k)}`;
      if (k < 1) this.goldRaf = requestAnimationFrame(step);
    };
    step(t0);
  }

  // ---------------- 갈림길 ----------------
  private route(s: GameState) {
    const left = Math.max(0, Math.ceil((GIMMICK.routeTicks - s.phaseT) / 60));
    const fr = s.players.length === 2 ? s.players[1 - this.me] : null;
    const myPick = (s.players[this.me] ?? s.players[0]).routePick;
    const mine = myPick >= 0 ? myPick : this.picked;
    const key = `r|${s.chapter}|${s.routeOpts.join(',')}|${mine}|${fr ? fr.routePick : ''}`;
    this.put(key, () => {
      const col = s.chapter; // 다음 장 번호 - 1
      const map = ROUTES.map((ids, i) => {
        const nodes = ids.map((id) => {
          const visited = s.path[i] === id;
          const here = i === col;
          const cls = [visited ? 'visited' : '', here ? 'choice' : '', hasChapter(id) ? '' : 'soon', here && mine >= 0 && s.routeOpts[mine] === id ? 'sel' : ''].join(' ');
          return `<span class="node ${cls}" title="${REGIONS[id]?.name ?? id}">${ZODIAC_EMOJI[id] ?? '•'}<small>${REGIONS[id]?.name ?? id}</small></span>`;
        }).join('');
        return `<div class="col ${i < col ? 'past' : i === col ? 'now' : ''}"><b>${i + 1}장</b>${nodes}</div>`;
      }).join('<i class="link"></i>');
      const cards = s.routeOpts.map((id, i) => {
        const ok = hasChapter(id);
        const R = REGIONS[id];
        const sel = mine === i;
        return `<button class="rcard ${ok ? '' : 'soon'} ${sel ? 'sel' : ''}" type="button" data-route="${i}" ${ok ? '' : 'disabled'}>
          <span class="thumb"><img src="${R ? bgUrl(R.bg) : ''}" alt="" loading="lazy"></span>
          <b>${col + 1}장 ${esc(R?.name ?? id)}</b><small>${ZODIAC_EMOJI[id] ?? ''} ${esc(R?.zodiac ?? '')}의 땅</small>${ok ? '' : '<em>준비 중</em>'}</button>`;
      }).join('');
      const friend = fr ? `<div class="friend"><img src="${faceUrl(fr.cls)}" alt=""> 친구: ${fr.routePick >= 0 ? `${esc(REGIONS[s.routeOpts[fr.routePick]]?.name ?? '')} 골랐어요` : '고르는 중…'}</div>` : '';
      return `<div class="panel phase-card route-card">
        <div class="shop-head"><h3>🗺️ 갈림길 — 어디로 갈까요?</h3><span class="timer" data-live="left"></span></div>
        <div class="routemap parch" style="${PARCH()}">${map}</div>
        <div class="choices">${cards}</div>
        ${friend}
        <div class="small">${s.players.length === 2 ? '둘이 다르게 고르면 하늘이 정해요. ' : ''}<span data-live="sec"></span>초 안에 안 고르면 저절로 정해져요</div>
      </div>`;
    }, { left: `⏱ ${left}`, sec: String(left) });
  }
}

// ---------------- 끝 화면 조각 (main.ts showResult 가 끼워 넣는다) ----------------

/** 지나온 길: 8장 지도에 이번 판에 간 지역을 칠한다 (cleared = 깬 장 수 — 그다음 칸은 '여기서 끝남') */
export function pathMapHtml(s: GameState, cleared: number): string {
  const map = ROUTES.map((ids, i) => {
    const nodes = ids.map((id) => {
      const went = s.path.includes(id);
      const cls = went ? (s.path.indexOf(id) < cleared ? 'visited' : 'choice stop') : '';
      return `<span class="node ${cls}" title="${REGIONS[id]?.name ?? id}">${ZODIAC_EMOJI[id] ?? '•'}<small>${REGIONS[id]?.name ?? id}</small></span>`;
    }).join('');
    return `<div class="col"><b>${i + 1}장</b>${nodes}</div>`;
  }).join('<i class="link"></i>');
  return `<div class="routemap pathmap parch" style="${PARCH()}" aria-label="지나온 길">${map}</div>`;
}

/** 엔딩 글 (다 깼을 때만): 지나온 길로 정해진 엔딩 제목 · 글 · 진짜 엔딩 한 줄. 그림은 TitleScene 이 뒤에 그린다 */
export function endingHtml(s: GameState): string {
  const e = s.won === 1 ? ENDINGS[s.ending || endingOf(s.path)] : null;
  if (!e) return '<div></div>';
  const extra = endingExtra(s.path).map((id) => ZODIAC_EMOJI[id] ?? '').join(' ');
  return `<div class="ending">
    <div class="e-kind">${s.trueEnd ? '✨ 진짜 엔딩' : '엔딩'}</div>
    <div class="e-title">${esc(e.title)}</div>
    <div class="e-lines">${e.lines.map((l, i) => `<p style="animation-delay:${0.5 + i * 1.1}s">${esc(l)}</p>`).join('')}
      ${s.trueEnd ? `<p class="true" style="animation-delay:${0.5 + e.lines.length * 1.1}s">✨ ${esc(e.trueLine)}</p>` : ''}</div>
    <div class="e-extra" title="함께 지나온 친구들">${extra}</div>
  </div>`;
}
