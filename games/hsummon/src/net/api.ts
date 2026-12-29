import { RuleError, cleanState, newState, runAction, type ActionId, type Grant, type HsState, type SocCtx } from '../../../../supabase/functions/_shared/hsummon/rules.ts';
import { EV, cleanCfg, couponCode, pickOff, type EvCfg } from '../../../../supabase/functions/_shared/hsummon/events.ts';
import { AR, botName, botTeam, tierOf, type ArLog } from '../../../../supabase/functions/_shared/hsummon/arena.ts';
import { wbOf, type WbRank, type WbRankWeek } from '../../../../supabase/functions/_shared/hsummon/daily.ts';
import { autoPlay } from '../../../../supabase/functions/_shared/hsummon/battle.ts';
import { HS_RULES, dayOf, weekOf } from '../../../../supabase/functions/_shared/hsummon/data.ts';
import { BOND_N } from '../../../../supabase/functions/_shared/hsummon/bonds.ts';
import { LOCAL_MODE, params } from './local';
import { worldSupabase } from './world';

/** 서버(규칙)가 거절한 까닭. 통신 문제는 Error('network') */
export class ApiError extends Error {}
export interface Reply {
  state: HsState;
  /** 이번 동작의 결과 (뽑은 것 · 보상 …) */
  out: Record<string, unknown>;
  /** 내 해피코인 (지갑) */
  sia: number;
}
export interface HsApi {
  kind: 'supabase' | 'local';
  now(): number;
  act(action: ActionId, args?: unknown[]): Promise<Reply>;
}

const FN_TIMEOUT_MS = 20_000;
const withTimeout = <T>(p: PromiseLike<T>, ms: number) =>
  Promise.race([Promise.resolve(p), new Promise<T>((_, rej) => setTimeout(() => rej(new Error('timeout')), ms))]);

async function createSupabaseApi(): Promise<HsApi> {
  const sb = await worldSupabase();
  let offset = 0;
  return {
    kind: 'supabase',
    now: () => Date.now() + offset,
    async act(action, args = []) {
      const t0 = Date.now();
      let res;
      try {
        res = await withTimeout(sb.functions.invoke('hsummon-action', { body: { action, args } }), FN_TIMEOUT_MS);
      } catch {
        throw new Error('network');
      }
      if (res.error) {
        const ctx = (res.error as { context?: { status?: number; json?: () => Promise<unknown> } }).context;
        const status = ctx?.status ?? 0;
        if (status === 400 || status === 401) {
          const j = (await ctx?.json?.().catch(() => null)) as { error?: unknown } | null;
          const m = /^[a-z][a-z ]+$/.exec(typeof j?.error === 'string' ? j.error : '');
          if (m) throw new ApiError(m[0]);
          if (status === 401) throw new ApiError('need login');
        }
        throw new Error('network');
      }
      const d = (res.data ?? {}) as { state?: unknown; now?: unknown; out?: unknown; sia?: unknown };
      const now = typeof d.now === 'number' ? d.now : Date.now();
      offset = now - (t0 + Date.now()) / 2;
      return { state: cleanState(d.state, now), out: (d.out && typeof d.out === 'object' ? d.out : {}) as Record<string, unknown>, sia: Number(d.sia) || 0 };
    },
  };
}

/**
 * 테스트 모드: 같은 규칙으로 이 기기(localStorage)에만 저장한다. 해피코인은 시험용 1,000개. 주소 옵션 (주소에 붙어 있는 동안 불러올 때마다 적용 — 한 번 쓰고 지운다):
 *   &reset=1 처음부터 · &skip=1d 그만큼 지난 것처럼 (s · m · h · d) · &dia=3000 · &gold=100000 · &clear=20 스테이지 20개를 별 3개로
 *   &hclear=10 어려움 스테이지 10개를 별 3개로 (어려움은 그 지역의 보통 보스를 깨야 열린다 — &clear=100 과 함께)
 *   &xclear=10 지옥 스테이지 10개를 별 3개로 (지옥은 그 지역의 어려움 보스를 깨야 열린다 — &clear=100&hclear=100 과 함께) · &ess=120 원소 정수
 *   &all=1 캐릭터 53종 모두 · &level=40 가진 캐릭터 모두 그 레벨 · &seed=7 뽑기 · 전투 씨앗 고정
 *   &stone=200 강화석 · &tower=4 탑 최고 층 (다음이 5층 보스, 9 면 10층 특별 규칙) · &dup=1 가진 캐릭터마다 한 명 더 (초월 재료 — &level=80 과 함께, &level=100 까지)
 *   &gear=1 장비 24종 하나씩 · &plus=4 가진 장비 모두 +4 (한 번 더 강화하면 끝) · &badlog=1 전투 결과를 틀린 기록으로 보낸다 ('기록 오류' 창)
 *   이벤트 기간 (서버에서는 관리자 설정): &evopen=-2d 오픈 출석이 이틀 전에 시작 (2d = 이틀 뒤 시작) · &evpulls=-1d 누적 뽑기가 하루 전에 시작해 7일 동안 · off 로 끔
 *   기간 한정 픽업 (서버에서는 관리자 설정): &evpick=b_dragon:-1d 서리 드래곤 픽업이 하루 전에 시작해 7일(EV.pick.days) 동안 (2d = 이틀 뒤 시작, -8d = 이미 끝남,
 *     보스 글자만 적으면 지금부터) · off 로 끔. 전설 보스(b_…)만 된다 — 다른 글자는 규칙이 버려서 주간 픽업 그대로
 *   아레나 (상대는 모두 연습 상대 · 주간 정산은 주가 바뀔 때 기기에서): &arena=1500 들어온 것으로 하고 그 점수로 (2-10 을 깨야 열린다 — &clear=20 과 함께)
 *     &arused=5 오늘 입장을 그만큼 쓴 것으로 · &arcoin=2000 아레나 코인 · &arwin=19 이번 주 승리 수 (싸운 횟수도) · &arlog=1 방어 기록 세 줄 (앞의 둘은 다시 보기, 마지막은 예전 규칙)
 *   주간 보스 순위: 늘 가짜 소환사 열둘 (이번 주 · 지난주), 내 점수가 있으면 그 사이에
 *   도우미: 늘 가짜 소환사 둘과 용병 하나 (1-10 을 깨야 열린다 — &clear=10)
 *   인연 (화면 확인용 · 보상 없이): &bond=1 가진 캐릭터마다 이야기 한 편을 읽은 것으로 (0 … 3 · 0 은 모두 안 읽은 것으로). 이야기는 레벨 10 · 30 · 50 에 열린다 — &level=30 과 함께
 *   쿠폰 (서버에서는 표 hsummon_coupons — 여기 것은 이 테스트 모드에만 있다): LOCAL-TEST 되는 것 · LOCAL-OLD 기간이 지난 것
 */
const LOCAL_COUPONS: Record<string, { title: string; reward: Record<string, number>; expired?: boolean }> = {
  'LOCAL-TEST': { title: '테스트 쿠폰', reward: { dia: 50, tc: 1 } },
  'LOCAL-OLD': { title: '지난 쿠폰', reward: { dia: 1 }, expired: true },
};
/** 테스트 모드의 주간 보스 순위: 가짜 소환사 열둘 사이에 나를 넣는다 */
function localWbRank(s: HsState, now: number): WbRank {
  const week = weekOf(dayOf(now));
  const mine = wbOf(s.wb, dayOf(now), week).pts;
  const make = (w: number, me: number): WbRankWeek => {
    const all = Array.from({ length: 12 }, (_, i) => ({ n: botName(w * 31 + i), p: 61_000 - i * 4_700 - ((w * 37 + i * 911) % 900), me: false }));
    if (me > 0) all.push({ n: '나', p: me, me: true });
    const rows = all.sort((a, b) => b.p - a.p).map((x, i) => ({ place: i + 1, ...x }));
    const my = rows.find((x) => x.me);
    return { week: w, rows, me: my ? { place: my.place, p: my.p } : null, total: rows.length };
  };
  const last = make(week - 1, 0);
  return { now: make(week, mine), last: { ...last, rows: last.rows.slice(0, 10) } };
}
/** 테스트 모드의 다시 보기: 연습 상대가 내 방어 팀에 도전한 판을 그 자리에서 만든다 (기록의 승패와 맞는 씨앗을 찾는다) */
function localReplay(s: HsState, x: ArLog): Record<string, unknown> {
  let rec: Record<string, unknown> = {};
  for (let k = 0; k < 40; k++) {
    const my = botTeam(x.i * 97 + k, x.win ? x.r + k * 40 : Math.max(700, x.r - k * 40)).map((y) => ({ ...y, atkM: AR.atk }));
    const foe = s.ar.snap.map((y) => ({ ...y, atkM: AR.atk, pas: true }));
    const r = autoPlay(my, [foe], x.i * 7 + k, { duel: true });
    rec = { rules: x.v, my, foe, seed: x.i * 7 + k, inputs: r.inputs, n: x.n, win: r.result.win, mine: true };
    if (r.result.win === x.win) break;
  }
  return rec;
}
function createLocalApi(): HsApi {
  const KEY = 'sia:hsummon:local';
  let skew = Number(localStorage.getItem(KEY + ':skew')) || 0;
  const now = () => Date.now() + skew;
  const reset = params.get('reset') === '1';
  if (reset) skew = 0;
  let sia = reset ? 1000 : Number(localStorage.getItem(KEY + ':sia') ?? 1000);
  let seed = Number(params.get('seed')) || 0;
  const rnd = (): number => {
    if (!seed) return (Math.random() * 0x100000000) >>> 0;
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed;
  };
  let state: HsState;
  try {
    const raw = reset ? null : JSON.parse(localStorage.getItem(KEY) ?? 'null');
    state = raw ? cleanState(raw, now()) : newState(now());
  } catch { state = newState(now()); }
  const n = (k: string) => (params.has(k) ? Number(params.get(k)) || 0 : 0);
  const skip = /^(\d+(?:\.\d+)?)([smhd])$/.exec(params.get('skip') ?? '');
  if (skip) skew += Number(skip[1]) * { s: 1000, m: 60_000, h: 3_600_000, d: 86_400_000 }[skip[2] as 's' | 'm' | 'h' | 'd'];
  state.dia += n('dia'); state.gold += n('gold'); state.stone += n('stone');
  if (params.has('tower')) state.tower.best = Math.max(state.tower.best, Math.min(999, n('tower')));
  for (let i = 0; i < Math.min(state.stars.length, n('clear')); i++) state.stars[i] = 3;
  for (let i = 0; i < Math.min(state.stars.length, n('hclear')); i++) state.hstars[i] = 3;
  for (let i = 0; i < Math.min(state.stars.length, n('xclear')); i++) state.xstars[i] = 3;
  state.ess += n('ess');
  if (params.has('arena')) { state.ar.on = 1; state.ar.r = Math.min(9999, Math.max(0, n('arena'))); state.ar.top = Math.max(state.ar.top, tierOf(state.ar.r)); state.ar.opp = []; }
  if (params.has('arused')) state.ar.used = Math.max(0, n('arused'));
  state.ar.ac += n('arcoin');
  if (params.has('arwin')) { state.ar.ww = Math.max(0, n('arwin')); state.ar.wf = Math.max(state.ar.wf, state.ar.ww); }
  if (params.get('arlog') === '1') state.ar.log = [{ i: 3, n: '새벽의 용병', r: state.ar.r + 30, win: true, d: -5, at: now() - 12 * 60_000, v: HS_RULES }, { i: 2, n: '숲속의 사냥꾼', r: state.ar.r - 20, win: false, d: 0, at: now() - 3 * 3_600_000, v: HS_RULES }, { i: 1, n: '변방의 검사', r: state.ar.r + 90, win: true, d: -7, at: now() - 26 * 3_600_000, v: HS_RULES - 1 }];
  // 이벤트 기간: 주소 옵션이 있으면 그때의 시각 기준으로 정해 저장해 둔다 (다시 불러와도 같은 이벤트)
  let ev: EvCfg = cleanCfg(null);
  try { if (!reset) ev = cleanCfg(JSON.parse(localStorage.getItem(KEY + ':ev') ?? 'null')); } catch { /* 기본값 */ }
  for (const k of ['evopen', 'evpulls'] as const) {
    if (!params.has(k)) continue;
    const m = /^(-?\d+(?:\.\d+)?)([smhd])$/.exec(params.get(k) ?? '');
    const at = m ? Math.floor(now() + Number(m[1]) * { s: 1000, m: 60_000, h: 3_600_000, d: 86_400_000 }[m[2] as 's' | 'm' | 'h' | 'd']) : 0;
    if (k === 'evopen') ev = { ...ev, open: at }; else ev = { ...ev, pulls: at ? [at, at + 7 * 86_400_000] : [0, 0] };
  }
  if (params.has('evpick')) {
    const m = /^([a-z0-9_]{1,40})(?::(-?\d+(?:\.\d+)?)([smhd]))?$/.exec(params.get('evpick') ?? '');
    const at = m ? Math.floor(now() + (m[2] ? Number(m[2]) * { s: 1000, m: 60_000, h: 3_600_000, d: 86_400_000 }[m[3] as 's' | 'm' | 'h' | 'd'] : 0)) : 0;
    // 서버와 같이 규칙의 cleanCfg 를 거친다: 올릴 수 없는 캐릭터 · 'off' 는 꺼짐이 된다
    ev = cleanCfg({ ...ev, pick: m ? { c: m[1], from: at, to: at + EV.pick.days * 86_400_000 } : pickOff() });
  }
  let couponFails = 0;
  const usedCoupons = (): string[] => { try { const v = JSON.parse(localStorage.getItem(KEY + ':coupons') ?? '[]'); return Array.isArray(v) ? v : []; } catch { return []; } };
  if (reset) localStorage.removeItem(KEY + ':coupons');
  const save = () => {
    try {
      localStorage.setItem(KEY + ':ev', JSON.stringify(ev));
      localStorage.setItem(KEY, JSON.stringify(state));
      localStorage.setItem(KEY + ':sia', String(sia));
      localStorage.setItem(KEY + ':skew', String(skew));
    } catch { /* 저장 공간이 없으면 이번 것만 잃는다 */ }
  };
  let boosted = false;
  return {
    kind: 'local',
    now,
    async act(action, args = []) {
      const copy: HsState = JSON.parse(JSON.stringify(state));
      // 쿠폰: 서버의 hsummon_coupon_redeem 을 흉내 낸다 (없는 글자 · 지난 것 · 이미 쓴 것 · 여러 번 틀림) — 보상은 서버 우편(inbox)으로
      const inbox: Grant[] = [];
      if (action === 'finish' && params.get('badlog') === '1') args = [[[9, 9]]];
      if (action === 'coupon') {
        if (couponFails >= 5) throw new ApiError('coupon wait');
        const code = couponCode(args[0]);
        const c = LOCAL_COUPONS[code];
        if (!c) { couponFails++; throw new ApiError('bad coupon'); }
        if (c.expired) throw new ApiError('coupon expired');
        const used = usedCoupons();
        if (used.includes(code)) throw new ApiError('coupon used');
        try { localStorage.setItem(KEY + ':coupons', JSON.stringify([...used, code])); } catch { /* 이번 것만 */ }
        inbox.push({ id: copy.nid, title: c.title, reward: c.reward });
      }
      // 다른 사람과 이어지는 것: 서버 대신 가짜 자료
      const soc: SocCtx = {};
      if (action === 'arReplay') { const x = copy.ar.log.find((y) => y.i === args[0]); args = [args[0], x?.v ? localReplay(copy, x) : null]; }
      if (action === 'hpFind') soc.helpers = [{ i: 1, n: '새벽이', s: { c: 'k_light', st: 4, lv: 90, tr: 1, gear: [['w_r1', 3], ['a_r1', 2]], dex: 60 } }, { i: 2, n: '달빛소환사', s: { c: 'b_dragon', st: 3, lv: 45, tr: 0, gear: [], dex: 30 } }];
      if (action === 'wbRank') soc.wbRank = localWbRank(copy, now());
      let r;
      try {
        r = runAction(copy, action, JSON.parse(JSON.stringify(args)), { now: now(), rnd, sia, inbox, ev, soc });
      } catch (e) {
        if (e instanceof RuleError) throw new ApiError(e.message);
        throw e;
      }
      state = r.state;
      sia -= r.spend;
      // 기사를 고른 뒤에 적용하는 옵션
      if (!boosted && state.starter) {
        boosted = true;
        if (params.get('all') === '1') {
          const { CHARS } = await import('../../../../supabase/functions/_shared/hsummon/data.ts');
          for (const c of CHARS) if (!state.chars.some((x) => x.c === c.id)) { state.chars.push({ u: state.nid++, c: c.id, st: 1, lv: 1, tr: 0, lk: 0, g: [0, 0, 0] }); state.dex[c.id] = 1; }
        }
        // 초월 재료: 가진 캐릭터마다 한 명 더 (레벨 옵션이 뒤에서 같이 올린다)
        for (let k = 0; k < Math.min(3, n('dup')); k++) for (const c of [...new Set(state.chars.map((x) => x.c))]) state.chars.push({ u: state.nid++, c, st: 1, lv: 1, tr: 0, lk: 0, g: [0, 0, 0] });
        if (params.get('gear') === '1') {
          const { GEARS } = await import('../../../../supabase/functions/_shared/hsummon/data.ts');
          for (const g of GEARS) state.gears.push({ u: state.nid++, g: g.id, p: 0, lk: 0 });
        }
        if (params.has('plus')) for (const g of state.gears) g.p = Math.min(5, Math.max(g.p, n('plus')));
        const lv = n('level');
        if (lv) for (const c of state.chars) { c.lv = Math.min(c.c[0] === 'm' ? 80 : 100, Math.max(1, lv)); c.st = Math.max(c.st, Math.min(c.c[0] === 'm' ? 3 : 4, Math.ceil(c.lv / 20))); state.dex[c.c] = Math.max(state.dex[c.c] ?? 1, c.st); }
        // 인연: 가진 캐릭터마다 앞의 몇 편을 읽은 것으로 (보상 없이)
        if (params.has('bond')) { const k = Math.min(BOND_N, Math.max(0, Math.floor(n('bond')))); state.bond = {}; if (k) for (const c of state.chars) state.bond[c.c] = k; }
      }
      save();
      return { state: JSON.parse(JSON.stringify(state)), out: r.out, sia };
    },
  };
}

export const getApi = (): Promise<HsApi> => (LOCAL_MODE ? Promise.resolve(createLocalApi()) : createSupabaseApi());
