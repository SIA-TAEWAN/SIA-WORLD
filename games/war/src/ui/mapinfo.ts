/**
 * 지도 화면 공용 (혼자 하기 app.ts · 1:1 대전 pvp.ts): 계절 · 다음 적 열차 줄(#mInfo), 모병 버튼(#mBuy) · 모병 창, 소식 줄(feedLine).
 */
import {
  BUY, MAP, REGIONS, SEASON_EMOJI, SEASON_NAME, SIDE_NAME, buySpots, canBuy, isLinked, nextTrain, seasonOf,
  type Army, type BuyKind, type MapEvent, type MapState, type Side,
} from '../rules.ts';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

/** 계절마다 한 줄 안내 */
export const SEASON_HINT = [
  `강 다리가 약해요`,
  '보통 날씨',
  `수확: 보급 💰+${MAP.harvest}`,
  '산 · 철도 이동 불가, 보급 끊긴 부대 병사 −1',
] as const;

export const seasonText = (turn: number): string => {
  const k = seasonOf(turn);
  return `${SEASON_EMOJI[k]} ${SEASON_NAME[k]}: ${SEASON_HINT[k]}`;
};

/** 다음 적 열차 안내 (me = 내 진영) */
export function trainText(s: MapState, me: Side): string {
  // 적 열차가 지금 지나가는 중(습격할지 고르기 · 습격 중): '다음 열차' 대신 지금 열차를 말한다
  const p = s.pending;
  if ((p.k === 'raid' || p.k === 'train') && p.victim !== me) return `🚂 적 열차 지나가는 중 💰${p.amount}`;
  const t = nextTrain(s, (1 - me) as Side);
  if (!t) return '🚂 남은 적 열차 없음';
  return `🚂 다음 적 열차: ${t.turns === 0 ? '이번 턴' : '다음 턴'} 💰${t.amount}${t.route.length > 1 ? ' · 철도 위 · 옆에서 습격' : ''}`;
}

/** 지도 위 안내 줄 · 모병 버튼 */
export function renderMapInfo(s: MapState, me: Side, myOrders: boolean): void {
  const info = $('mInfo');
  if (info) info.textContent = `${seasonText(s.turn)} · ${trainText(s, me)}`;
  const buy = $<HTMLButtonElement>('mBuy');
  if (buy) {
    buy.querySelector('b')!.textContent = `💰${s.money[me]}`;
    buy.disabled = !myOrders;
    const can = myOrders && buySpots(s, me).some((r) => ([0, 1, 2, 3] as BuyKind[]).some((k) => canBuy(s, me, r, k)));
    buy.classList.toggle('can', can);
  }
}

/** 고른 부대 한 줄 덧붙임: 보급 끊김 */
export const cutText = (s: MapState, a: Army): string => (isLinked(s, a) ? '' : ' · ⚠️ 보급 끊김');

export function feedLine(e: MapEvent): [string, number] | null {
  const rn = (r: number) => REGIONS[r].name;
  const sn = (s: Side) => SIDE_NAME[s];
  switch (e.k) {
    case 'ship': return [`⛵ ${sn(e.side)} 배 지원군 보병 ${e.inf} (${rn(e.region)})`, e.side];
    case 'supply': return [`🚂 ${sn(e.side)} 보급 열차 💰+${e.amount}`, e.side];
    case 'raided': return [e.ok ? `💥 ${sn(e.side)}이 열차를 털었어요 💰+${e.amount}` : `🚂 ${sn(e.side)}의 열차 습격 실패`, e.side];
    case 'buy': {
      const b = BUY[e.kind] ?? BUY[3];
      return [`${b.emoji} ${sn(e.side)} 모병: ${b.name} (${rn(e.region)})`, e.side];
    }
    case 'capture': return [`🚩 ${sn(e.side)} ${rn(e.region)} 차지`, e.side];
    case 'battle': return [`⚔️ ${rn(e.region)} 전투 — ${sn(e.side)} 공격 ${e.won ? '성공' : '실패'}`, e.side];
    case 'fort': return [`🏰 ${rn(e.region)} 요새 ${e.ok ? '함락' : '공격 실패'} (${sn(e.side)})`, e.side];
    case 'sail': return [`⛵ ${sn(e.side)} 부대가 배를 탔어요 → ${rn(e.to)}`, e.side];
    case 'land': return [`⚓ ${sn(e.side)} ${rn(e.region)} 상륙`, e.side];
    case 'winter': return [`❄️ ${sn(e.side)} ${rn(e.region)} 보급 끊김 — 병사 ${e.lost}명 잃음`, e.side];
    default: return null;
  }
}

export interface RecruitCtx {
  openPop(html: string, cls?: string): HTMLElement;
  closePop(): void;
  onBtn(pop: HTMLElement, id: string, fn: () => void): void;
  toast(msg: string, ms?: number): void;
  sfx(name: string): void;
}

/**
 * 모병 창: 모병 자리(수도 · 이어진 철도역) 고르기 + 병종 버튼 (값 · 지금 돈). 누를 때마다 buy(region, kind) 하나.
 * state() 는 늘 지금 상태를 준다 (1:1 은 방장 기기를 거쳐 늦게 바뀌므로 창이 열린 동안 자주 다시 그린다).
 * prefer = 처음 고를 자리 (고른 부대가 모병 자리에 있으면 그곳).
 */
export function openRecruit(ctx: RecruitCtx, state: () => MapState, me: Side, buy: (region: number, kind: BuyKind) => boolean, prefer: number | null = null): void {
  const pop = ctx.openPop(`<h2>🎖️ 모병 <small id="rcMoney"></small></h2>
    <p class="hint">수도 · 수도와 이어진 내 철도역 🚉 에서 돈으로 병사를 사요. 그곳 부대에 더해지고, 부대가 꽉 찼거나 없으면 새 부대가 돼요 (부대 ${MAP.maxArmies}개까지).</p>
    <div class="seg rcspots" id="rcSpots"></div>
    <div class="rcbuys" id="rcBuys"></div>
    <div class="popbtns"><button class="btn primary" id="rcClose">닫기</button></div>`, 'dismiss recruit');
  let spot: number | null = prefer;
  let last = '';
  const draw = () => {
    const s = state();
    const spots = buySpots(s, me);
    if (spot === null || !spots.includes(spot)) spot = spots[0] ?? null;
    const key = `${s.money[me]}:${spots.join(',')}:${spot}:${s.armies.length}:${s.log.length}:${s.pending.k}`;
    if (key === last) return;
    last = key;
    pop.querySelector('#rcMoney')!.textContent = `💰${s.money[me]}`;
    const sp = pop.querySelector('#rcSpots')!;
    sp.innerHTML = spots.length
      ? spots.map((r) => `<button type="button" data-r="${r}" class="${r === spot ? 'sel' : ''}">${REGIONS[r].capital !== undefined ? '👑' : '🚉'} ${REGIONS[r].name}</button>`).join('')
      : '<p class="hint">모병할 곳이 없어요 (수도와 이어진 내 철도역이 없음)</p>';
    sp.querySelectorAll<HTMLButtonElement>('button').forEach((b) => b.addEventListener('click', () => { ctx.sfx('click'); spot = Number(b.dataset.r); draw(); }));
    const my = s.pending.k === 'orders' && s.pending.side === me;
    pop.querySelector('#rcBuys')!.innerHTML = BUY.map((b, k) => {
      const ok = my && spot !== null && canBuy(s, me, spot, k as BuyKind);
      const f = b.force;
      const what = k === 3 ? `보병${f.inf}·기병${f.cav}·포병${f.art}` : `${f.inf || f.cav || f.art}${k === 2 ? '문' : '명'}`;
      return `<button type="button" class="btn rcbuy" data-k="${k}" ${ok ? '' : 'disabled'}><span>${b.emoji} ${b.name}</span><small>${what}</small><b>💰${b.cost}</b></button>`;
    }).join('');
    pop.querySelectorAll<HTMLButtonElement>('.rcbuy').forEach((btn) => btn.addEventListener('click', () => {
      if (spot === null) return;
      const k = Number(btn.dataset.k) as BuyKind;
      if (buy(spot, k)) { ctx.sfx('coin'); last = ''; draw(); }
      else ctx.toast('지금은 살 수 없어요');
    }));
  };
  draw();
  const h = window.setInterval(() => {
    if (!pop.classList.contains('recruit') || !pop.isConnected || pop.closest('.hidden')) { clearInterval(h); return; }
    draw();
  }, 300);
  ctx.onBtn(pop, 'rcClose', () => { clearInterval(h); ctx.closePop(); });
}
