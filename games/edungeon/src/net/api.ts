import { CORE, DIFFS, ELEMS, K, REGIONS, SLOTS, type Elem, type Sex, type SlotId } from '../../../../supabase/functions/_shared/edungeon/data.ts';
import { KINDS, SETS, armOf, setKind } from '../../../../supabase/functions/_shared/edungeon/gear.ts';
import { Rng } from '../../../../supabase/functions/_shared/edungeon/rng.ts';
import { floorOf, canWear, RuleError, cleanState, newState, rollItem, runAction, type ActionId, type EdState } from '../../../../supabase/functions/_shared/edungeon/rules.ts';
import { LOCAL_MODE, opt, params } from './local';
import { worldSupabase } from './world';

/** 서버(규칙)가 거절한 까닭. 통신 문제는 Error('network') */
export class ApiError extends Error {}
export interface Reply { state: EdState; out: Record<string, unknown>; /** 이번에 받은 해피코인 */ paid: number }
export interface Api { now(): number; act(action: ActionId, args?: unknown[]): Promise<Reply> }

const withTimeout = <T>(p: PromiseLike<T>, ms: number) => Promise.race([Promise.resolve(p), new Promise<T>((_, no) => setTimeout(() => no(new Error('timeout')), ms))]);

async function serverApi(): Promise<Api> {
  const sb = await worldSupabase();
  let offset = 0;
  return {
    now: () => Date.now() + offset,
    async act(action, args = []) {
      const t0 = Date.now();
      let res;
      try { res = await withTimeout(sb.functions.invoke('edungeon-action', { body: { action, args } }), 20_000); } catch { throw new Error('network'); }
      if (res.error) {
        const ctx = (res.error as { context?: { status?: number; json?: () => Promise<unknown> } }).context, status = ctx?.status ?? 0;
        if (status === 400 || status === 401) {
          const j = (await ctx?.json?.().catch(() => null)) as { error?: unknown } | null;
          const m = /^[a-z][a-z ]+$/.exec(typeof j?.error === 'string' ? j.error : '');
          if (m) throw new ApiError(m[0]);
          if (status === 401) throw new ApiError('need login');
        }
        throw new Error('network');
      }
      const d = (res.data ?? {}) as { state?: unknown; now?: unknown; out?: unknown; paid?: unknown };
      const now = typeof d.now === 'number' ? d.now : Date.now();
      offset = now - (t0 + Date.now()) / 2;
      return { state: cleanState(d.state, now), out: (d.out ?? {}) as Record<string, unknown>, paid: Number(d.paid) || 0 };
    },
  };
}

/**
 * 테스트 모드: 같은 규칙으로 이 기기(localStorage)에만 저장한다. 주소 옵션:
 *   &reset=1 처음부터 · &lv=30 레벨 · &gold=100000 · &dust=5000 · &clear=5 깬 층 수 (25 면 보통의 다섯 지역 모두)
 *   &shard=200 신화 조각 · &gear=4 그 등급(0 … 5) 장비를 칸마다 하나씩 가방에 · &set=0 그 세트(0 … 5) 조각 모두 · &gems=1 보석 · &knight=water 직업(lightning 궁수 · dark 법사) · &sex=f 여자 · &rule=2 그 특별 규칙의 층(1 … 6, 보스 층 빼고) · &arm=1 둘째 무기 · &load=456 끼운 스킬 · &depth=12 심연 기록 · &seed=7 난수 고정
 *   화면 쪽 옵션은 ui/app.ts: &go=1.5 바로 1지역 5층 · &go=abyss · &auto=1 스스로 싸우기 · &speed=4 빨리 감기 · &admin=1 관리자처럼
 */
function localApi(): Api {
  const KEY = 'sia:edungeon:local', now = () => Date.now(), n = (k: string) => Number(params.get(k)) || 0;
  let seed = n('seed') || (Math.random() * 2 ** 32) >>> 0;
  const rng = new Rng(seed);
  let st: EdState;
  try { const raw = params.get('reset') === '1' ? null : JSON.parse(localStorage.getItem(KEY) ?? 'null'); st = raw ? cleanState(raw, now()) : newState(now(), rng.next()); } catch { st = newState(now(), rng.next()); }
  st.gold += n('gold'); st.dust += n('dust'); st.shard += n('shard');
  if (n('lv')) { st.lv = Math.min(K.maxLv, n('lv')); st.xp = 0; }
  if (params.has('clear')) { let c = n('clear'); for (let d = 0; d < DIFFS.length; d++) for (let r = 0; r < REGIONS.length; r++) { st.cleared[d][r] = Math.max(0, Math.min(K.floors, c)); c -= K.floors; } }
  if (n('depth')) st.abyss = { best: n('depth'), ms: 150_000 };
  if (params.has('clear') || params.has('knight')) st.first ??= ELEMS.includes(params.get('knight') as Elem) ? (params.get('knight') as Elem) : 'fire';
  if (ELEMS.includes(params.get('knight') as Elem)) { st.knight = params.get('knight') as Elem; if (st.eq.weapon && !canWear(st, st.eq.weapon)) st.eq.weapon.b = armOf(st.knight); }
  if (params.get('sex') === 'f' || params.get('sex') === 'm') st.look[st.knight] = params.get('sex') as Sex;
  if (params.has('arm') && st.eq.weapon) st.eq.weapon.b = armOf(st.knight, n('arm') ? 1 : 0);
  if (/^[1-6]{4}$/.test(params.get('load') ?? '')) st.load[st.knight] = [...params.get('load')!].map(Number);
  if (params.has('gear')) st.bag = SLOTS.map((s) => { const it = rollItem(st, rng, st.lv, { force: Math.max(0, Math.min(5, n('gear'))) }); it.s = s.id; it.k = -1; it.b = s.id === 'weapon' ? armOf(st.knight, rng.int(2)) : rng.int(KINDS[s.id].length); return it; });
  if (params.has('set')) { const k = Math.max(0, Math.min(SETS.length - 1, n('set'))); st.bag.push(...(Object.keys(SETS[k].piece) as SlotId[]).map((s) => ({ ...rollItem(st, rng, st.lv, { set: true, sets: [k] }), s, b: setKind(k, s, st.knight) }))); }
  if (params.get('gems') === '1') for (const e of CORE) st.gems[e + 1] = 6;
  return {
    now,
    async act(action, args = []) {
      // 빨리 감기(&speed)로 싸우면 시계보다 싸운 시간이 길다: 테스트 모드에서는 그만큼 일찍 시작한 것으로 본다
      if (action === 'finish' && st.run) { const ms = Number((args[1] as { ms?: number } | undefined)?.ms) || 0; st.run.at = Math.min(st.run.at, now() - ms); }
      try {
        const go = () => runAction(st, action, JSON.parse(JSON.stringify(args)), { now: now(), rnd: () => rng.next(), uuid: () => (++seed).toString(36) + now().toString(36), admin: params.get('admin') === '1' });
        let r = go(); if (action === 'start' && params.has('rule')) for (let i = 0; i < 300 && r.state.run && floorOf(r.state.run).rule !== n('rule'); i++) r = go();
        st = r.state;
        try { localStorage.setItem(KEY, JSON.stringify(st)); } catch { /* 저장 공간이 없으면 이번 것만 잃는다 */ }
        return { state: structuredClone(st), out: r.out, paid: 0 };
      } catch (e) { if (e instanceof RuleError) throw new ApiError(e.message); throw e; }
    },
  };
}
export const getApi = (): Promise<Api> => (LOCAL_MODE ? Promise.resolve(localApi()) : serverApi());

// ── 못 보낸 결과 ── 층이 끝났는데 통신이 안 되면 기기에 두었다가 다시 보낸다 (서버는 같은 판을 두 번 셈하지 않는다)
const PEND = 'sia:edungeon:pending' + (opt('local') ? ':local' : '');
export interface Pending { id: string; res: unknown }
export const pending = {
  get(): Pending | null { try { return JSON.parse(localStorage.getItem(PEND) ?? 'null') as Pending | null; } catch { return null; } },
  set(p: Pending | null): void { try { if (p) localStorage.setItem(PEND, JSON.stringify(p)); else localStorage.removeItem(PEND); } catch { /* 이번 것만 */ } },
};
const WHY: Record<string, string> = {
  'bad mix': '섞을 수 없는 조합이에요', 'no shard': '신화 조각이 모자라요', 'no gold': '골드가 모자라요', 'no dust': '강화 조각이 모자라요', 'bag full': '가방이 가득 찼어요', 'stash full': '공용 창고가 가득 찼어요', locked: '아직 열리지 않았어요', max: '더 올릴 수 없어요', 'low level': '레벨이 모자라요',
  'no point': '포인트가 없어요', 'need stat': '능력치가 모자라요', 'level low': '레벨이 모자라요', 'need node': '앞의 스킬을 먼저 올려야 해요', 'no gem': '보석이 모자라요', 'socket used': '이미 보석이 있어요', 'not yet': '아직 다 하지 못했어요', claimed: '이미 받았어요', 'bad result': '기록에 문제가 있어 저장하지 못했어요',
  'no run': '이미 끝난 판이에요', 'no party': '방이 사라졌어요', 'need login': '다시 로그인해 주세요', 'game closed': '지금은 닫혀 있는 게임이에요', 'no item': '장비를 찾지 못했어요', chosen: '하나만 고를 수 있어요', 'bad input': '지금은 할 수 없어요',
};
export const friendly = (e: unknown): string => (e instanceof ApiError ? (WHY[e.message] ?? '지금은 할 수 없어요') : '연결이 불안정해요. 잠시 뒤 다시 해 주세요');
