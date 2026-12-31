/**
 * 해피에이스 3D 서버 통신 (supabase/migrations/*_ace3d.sql).
 *   state()              → 임무별 최고 점수 · 해피코인. 못 보낸 결과가 있으면 먼저 보낸다
 *   start(mission, diff) → 판 번호. 거절: 'game closed' · 'locked mission' (앞 임무를 끝내야 열린다) …
 *   finish(run, result)  → 점수는 서버가 매긴다. null = 못 보냄 → 기기에 두었다 다음 state() · start() 때 다시
 * 서버는 판을 다시 돌려 보지 않고 범위와 걸린 시간만 본다 (실시간 3D 물리라 똑같이 되살릴 수 없다).
 * 테스트 모드(?local=1): 기록은 이 기기(localStorage)에만.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { scoreOf, type Result } from '../rules.ts';
import { worldSupabase } from './world.ts';

export interface Info {
  /** 임무 번호(0부터) → 최고 점수 */
  best: Record<number, number>;
  siaCoins: number;
  /** 모든 임무가 열려 있다 (관리자 · 테스트 모드 &all=1) */
  all: boolean;
}
export interface FinishResult {
  score: number;
  newBest: boolean;
  gotCoin: boolean;
  place: number | null;
  info: Info;
}
export interface Api {
  state(): Promise<Info>;
  start(mission: number, diff: number): Promise<string>;
  finish(run: string, r: Result): Promise<FinishResult | null>;
  /** 못 보낸 결과가 기기에 남아 있나 (있으면 state() 가 그것부터 보낸다) */
  hasPending(): boolean;
}

const params = new URLSearchParams(typeof location === 'undefined' ? '' : location.search);
export const LOCAL_MODE = params.get('local') === '1' && (import.meta.env.DEV || ['localhost', '127.0.0.1'].includes(location.hostname));
export const TEST_MODE = LOCAL_MODE && params.get('test') === '1';

const ERRORS: Record<string, string> = {
  'game closed': '지금은 닫혀 있는 게임이에요',
  'need login': '로그인이 필요해요',
  'locked mission': '앞 임무를 먼저 완료해 주세요',
};
export function friendly(e: unknown): string {
  const m = String((e as { message?: string })?.message ?? e ?? '');
  for (const [k, v] of Object.entries(ERRORS)) if (m.includes(k)) return v;
  return '서버와 통신하지 못했어요. 잠시 후 다시 해 주세요';
}
/** 다시 보내도 같은 답인 거절 */
const REJECT = ['no run', 'already finished', 'bad result', 'too early', 'too late', 'need login'];
/** 서버 요청 하나를 기다리는 가장 긴 시간 */
const RPC_TIMEOUT_MS = 10_000;
const rejected = (e: unknown) => REJECT.some((r) => String((e as Error)?.message ?? '').includes(r));

interface RawInfo { best?: Record<string, number>; siaCoins?: number; all?: boolean }
const normInfo = (d: RawInfo | null): Info => ({
  best: Object.fromEntries(Object.entries(d?.best ?? {}).map(([k, v]) => [Number(k), Number(v)])),
  siaCoins: Number(d?.siaCoins ?? 0),
  all: !!d?.all,
});

class ServerApi implements Api {
  private key: string;
  constructor(private sb: SupabaseClient, uid: string) {
    this.key = `sia:ace3d:pending:${uid}`;
  }
  private async rpc<T>(fn: string, args?: Record<string, unknown>): Promise<T> {
    // 답이 오지 않는 요청은 10초에서 끊는다 (통신 실패와 같은 길: 다시 보내기 · 기기에 보관) — 아니면 버튼 · 불러오는 화면이 끝없이 기다린다
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<never>((_, rej) => { timer = setTimeout(() => rej(new Error('timeout')), RPC_TIMEOUT_MS); });
    let res: { data: unknown; error: { message: string } | null };
    try { res = await Promise.race([Promise.resolve(this.sb.rpc(fn, args)), late]); } finally { clearTimeout(timer); }
    const { data, error } = res;
    if (error) throw new Error(error.message);
    return data as T;
  }
  private send(run: string, r: Result) {
    return this.rpc<Omit<FinishResult, 'info'> & { info: RawInfo }>('ace3d_finish', {
      p_run: run, p_won: r.won, p_time: r.time, p_kills: r.kills, p_base: r.base, p_hp: r.hp,
    });
  }
  /** 못 보낸 결과: 하나만 (서버에 열린 판도 한 사람에 하나다) */
  private async flush(): Promise<void> {
    let p: { run: string; r: Result } | null = null;
    try { p = JSON.parse(localStorage.getItem(this.key) ?? 'null'); } catch { /* 없던 것으로 */ }
    if (!p) return;
    try { await this.send(p.run, p.r); } catch (e) { if (!rejected(e)) throw e; }
    localStorage.removeItem(this.key);
  }
  hasPending() {
    try { return localStorage.getItem(this.key) != null; } catch { return false; }
  }
  async state() {
    await this.flush().catch(() => undefined);
    return normInfo(await this.rpc<RawInfo>('ace3d_state'));
  }
  async start(mission: number, diff: number) {
    await this.flush();
    return String(await this.rpc<string>('ace3d_start', { p_mission: mission, p_diff: diff }));
  }
  async finish(run: string, r: Result) {
    // 보내기 전에 기기에 적어 둔다: 답을 기다리는 사이 탭을 닫아도 다음에 들어올 때 다시 보낸다
    try { localStorage.setItem(this.key, JSON.stringify({ run, r })); } catch { /* 저장 못 함 */ }
    const drop = () => { try { localStorage.removeItem(this.key); } catch { /* 없던 것 */ } };
    for (let i = 0; i < 2; i++) {
      try {
        const d = await this.send(run, r);
        drop();
        return { ...d, info: normInfo(d.info) };
      } catch (e) {
        if (rejected(e)) { drop(); return null; }
      }
      if (i === 0) await new Promise((ok) => setTimeout(ok, 1000));
    }
    return null;
  }
}

class LocalApi implements Api {
  private key = 'sia:ace3d:local';
  private open = { mission: 0, diff: 1 };
  hasPending() { return false; }
  async state(): Promise<Info> {
    const all = params.get('all') === '1';
    try { return { best: JSON.parse(localStorage.getItem(this.key) ?? '{}'), siaCoins: 0, all }; } catch { return { best: {}, siaCoins: 0, all }; }
  }
  async start(mission: number, diff: number) {
    this.open = { mission, diff };
    return 'local';
  }
  async finish(_run: string, r: Result) {
    const info = await this.state();
    const score = scoreOf(this.open.mission, this.open.diff, r);
    const newBest = score > (info.best[this.open.mission] ?? 0);
    if (newBest) {
      info.best[this.open.mission] = score;
      try { localStorage.setItem(this.key, JSON.stringify(info.best)); } catch { /* 저장 못 함 */ }
    }
    return { score, newBest, gotCoin: false, place: null, info };
  }
}

export async function getApi(uid: string | null): Promise<Api> {
  return LOCAL_MODE || !uid ? new LocalApi() : new ServerApi(await worldSupabase(), uid);
}
