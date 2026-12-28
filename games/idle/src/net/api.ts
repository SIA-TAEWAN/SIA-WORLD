import { B } from '../../../../supabase/functions/_shared/idle/balance.ts';
import { RuleError, cleanState, newState, runAction, type ActionId, type IdleState } from '../../../../supabase/functions/_shared/idle/rules.ts';
import { LOCAL_MODE, params } from './local';
import { worldSupabase } from './world';

/** 서버(규칙)가 거절한 까닭. 통신 문제는 Error('network') */
export class ApiError extends Error {}
export interface Reply {
  state: IdleState;
  /** 이번에 받은 해피코인 */
  paid: number;
  /** 내 해피코인 (지갑) */
  sia: number;
}
export interface IdleApi {
  kind: 'supabase' | 'local';
  /** 지금의 서버 시각 (ms) */
  now(): number;
  act(action: ActionId, args?: unknown[]): Promise<Reply>;
}

const FN_TIMEOUT_MS = 20_000;
const withTimeout = <T>(p: PromiseLike<T>, ms: number) =>
  Promise.race([Promise.resolve(p), new Promise<T>((_, rej) => setTimeout(() => rej(new Error('timeout')), ms))]);

async function createSupabaseApi(): Promise<IdleApi> {
  const sb = await worldSupabase();
  let offset = 0;
  return {
    kind: 'supabase',
    now: () => Date.now() + offset,
    async act(action, args = []) {
      const t0 = Date.now();
      let res;
      try {
        res = await withTimeout(sb.functions.invoke('idle-action', { body: { action, args } }), FN_TIMEOUT_MS);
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
      const d = (res.data ?? {}) as { state?: unknown; now?: unknown; paid?: unknown; sia?: unknown };
      const now = typeof d.now === 'number' ? d.now : Date.now();
      offset = now - (t0 + Date.now()) / 2;
      return { state: cleanState(d.state, now), paid: Number(d.paid) || 0, sia: Number(d.sia) || 0 };
    },
  };
}

/**
 * 테스트 모드: 같은 규칙으로 이 기기(localStorage)에만 저장한다. 주소 옵션 (모두 한 번만 적용):
 *   &reset=1 처음부터 · &skip=6h 그만큼 지난 것처럼 · &stage=57 그 스테이지로 · &level=50 · &gold=100000 · &knights=4
 *   &boss=1 지금 스테이지의 보스에 진 상태로 · &pets=1 펫 여섯 마리와 먹이 · &gear=30 장비 30개 · &time=10 시간 10배
 *   &shards=50 정령 조각 · &books=20 기술서 · &wisp=1 정령이 바로 나타남 · &dex=1 도감을 조금 채움
 *   &coach=1 첫 안내를 처음 온 기기처럼 · &coach=2 배운 것은 두고 (ui/coach.ts 가 읽는다. 자동으로 모는 브라우저에서도 뜬다)
 */
function createLocalApi(): IdleApi {
  const KEY = 'sia:idle:local';
  const speed = Math.max(1, Number(params.get('time')) || 1);
  const t0 = Date.now();
  let skew = 0;
  const now = () => Math.floor(t0 + (Date.now() - t0) * speed + skew);
  let sia = Number(localStorage.getItem(KEY + ':sia')) || 0;
  const read = (): IdleState => {
    try {
      const raw = params.get('reset') === '1' ? null : JSON.parse(localStorage.getItem(KEY) ?? 'null');
      if (raw) {
        // 시간 배속으로 저장된 시각이 지금보다 앞서 있으면 그만큼 맞춘다
        if (typeof raw.at === 'number' && raw.at > now()) skew += raw.at - now();
        return cleanState(raw, now());
      }
    } catch { /* 처음부터 */ }
    return newState(now(), (Date.now() ^ 0x9e3779b9) >>> 0);
  };
  let state = read();
  if (params.get('reset') === '1') sia = 0;
  const n = (k: string) => (params.has(k) ? Number(params.get(k)) || 0 : null);
  const stage = n('stage');
  if (stage) { state.stage = Math.min(B.maxStage, Math.max(1, stage)); state.best = Math.max(state.best, state.stage); state.kills = 0; state.boss = 0; state.fight = null; }
  const level = n('level');
  if (level) state.level = Math.min(B.maxLevel, Math.max(1, level));
  const gold = n('gold');
  if (gold) state.gold += gold;
  const kn = n('knights');
  if (kn) { state.knights = (['fire', 'wind', 'water', 'earth'] as const).slice(0, Math.min(4, kn)); state.best = Math.max(state.best, 16); }
  if (params.get('boss') === '1') { state.stage = Math.ceil(state.stage / 10) * 10; state.best = Math.max(state.best, state.stage); state.boss = 2; state.fight = null; }
  if (params.get('pets') === '1') { state.pets = [1, 1, 1, 1, 1, 1]; state.food += 100; }
  const shards = n('shards');
  if (shards) state.shards += shards;
  const books = n('books');
  if (books) state.books += books;
  if (params.get('wisp') === '1') state.wisp = 0;
  if (params.get('dex') === '1') state.dex = state.dex.map((_, i) => (i % 5 === 4 ? 0 : i >= 18 ? 6 : 40 * (i + 1)));
  const gear = n('gear');
  if (gear) for (let i = 0; i < gear; i++) state.bag.push([i % 6, i % 7 === 0 ? 2 : i % 3 === 0 ? 1 : 0, Math.floor((state.stage - 1) / 10) + 1]);
  const skip = /^(\d+(?:\.\d+)?)([smh])$/.exec(params.get('skip') ?? '');
  if (skip) skew += Number(skip[1]) * { s: 1000, m: 60_000, h: 3600_000 }[skip[2] as 's' | 'm' | 'h'];
  const save = () => {
    try {
      localStorage.setItem(KEY, JSON.stringify(state));
      localStorage.setItem(KEY + ':sia', String(sia));
    } catch { /* 저장 공간이 없으면 이번 것만 잃는다 */ }
  };
  return {
    kind: 'local',
    now,
    async act(action, args = []) {
      const copy: IdleState = JSON.parse(JSON.stringify(state));
      let r;
      try {
        r = runAction(copy, action, args, now());
      } catch (e) {
        if (e instanceof RuleError) throw new ApiError(e.message);
        throw e;
      }
      state = r.state;
      sia += r.coins;
      save();
      return { state: JSON.parse(JSON.stringify(state)), paid: r.coins, sia };
    },
  };
}

export const getApi = (): Promise<IdleApi> => (LOCAL_MODE ? Promise.resolve(createLocalApi()) : createSupabaseApi());
