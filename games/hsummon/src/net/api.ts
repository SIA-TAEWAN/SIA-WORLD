import { RuleError, cleanState, newState, runAction, type ActionId, type HsState } from '../../../../supabase/functions/_shared/hsummon/rules.ts';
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
 *   &all=1 캐릭터 41종 모두 · &level=40 가진 캐릭터 모두 그 레벨 · &seed=7 뽑기 · 전투 씨앗 고정
 */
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
  state.dia += n('dia'); state.gold += n('gold');
  for (let i = 0; i < Math.min(70, n('clear')); i++) state.stars[i] = 3;
  const save = () => {
    try {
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
      let r;
      try {
        r = runAction(copy, action, JSON.parse(JSON.stringify(args)), { now: now(), rnd, sia });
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
        const lv = n('level');
        if (lv) for (const c of state.chars) { c.lv = Math.min(80, Math.max(1, lv)); c.st = Math.max(c.st, Math.min(c.c[0] === 'm' ? 3 : 4, Math.ceil(c.lv / 20))); state.dex[c.c] = Math.max(state.dex[c.c] ?? 1, c.st); }
      }
      save();
      return { state: JSON.parse(JSON.stringify(state)), out: r.out, sia };
    },
  };
}

export const getApi = (): Promise<HsApi> => (LOCAL_MODE ? Promise.resolve(createLocalApi()) : createSupabaseApi());
