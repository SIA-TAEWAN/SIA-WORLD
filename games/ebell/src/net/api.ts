/**
 * 저장 · 판 기록. 서버(Supabase SQL 함수)와 테스트 모드(이 기기에만 저장) 두 가지.
 * 실시간 전투라 서버가 판을 다시 돌려 보지 않는다 — 서버는 구역 순서 · 서버가 잰 시간만 보고 해피코인과 기록을 정한다.
 */
import type { Save } from '../game/state.ts';
import { worldSupabase, type SupabaseClient } from './world.ts';

const loc = typeof location === 'undefined' ? null : location;
export const params = new URLSearchParams(loc?.search ?? '');
/** 테스트 모드(?local=1, 개발 서버 · localhost 전용): 로그인 · 서버 없이 이 기기에만 저장한다 */
export const LOCAL_MODE = !!loc && params.get('local') === '1' && (import.meta.env.DEV || ['localhost', '127.0.0.1'].includes(loc.hostname));
export const opt = (k: string): string | null => (LOCAL_MODE ? params.get(k) : null);

/** 저장 칸: 0 … 2 는 고르는 칸, 3 은 되돌릴 수 없는 선택 직전에 따로 남기는 칸 */
export const SLOTS = 3, AUTO_SLOT = 3;
export interface Info { slots: (unknown | null)[]; times: (string | null)[]; best: Record<string, number>; cleared: string[]; coins: number }
export interface Done { gotCoin: boolean; first: boolean; newBest: boolean; place: number | null; coins: number | null }
export class ApiError extends Error {}
export interface Api {
  info(): Promise<Info>;
  save(slot: number, data: Save): Promise<void>;
  drop(slot: number): Promise<void>;
  /** 싸움 구역에 들어갈 때. 판 번호 (못 받으면 null — 기록 없이 논다) */
  start(zone: string): Promise<string | null>;
  finish(run: string, won: boolean, secs: number, challenge: boolean, diff: number): Promise<Done>;
}

const KEY = 'ebell:local';
function localApi(): Api {
  const read = (): { slots: (unknown | null)[]; times: (string | null)[]; best: Record<string, number>; cleared: string[] } => { try { const v = JSON.parse(localStorage.getItem(KEY) ?? 'null'); if (v && Array.isArray(v.slots)) return v; } catch { /* 처음 */ } return { slots: [null, null, null, null], times: [null, null, null, null], best: {}, cleared: [] }; };
  const write = (v: unknown): void => { try { localStorage.setItem(KEY, JSON.stringify(v)); } catch { /* 저장 못 해도 계속 한다 */ } };
  let n = 0; const runs = new Map<string, string>();
  return {
    info: async () => ({ ...read(), coins: 0 }),
    save: async (slot, data) => { const v = read(); v.slots[slot] = data; v.times[slot] = new Date().toISOString(); write(v); },
    drop: async (slot) => { const v = read(); v.slots[slot] = null; v.times[slot] = null; write(v); },
    start: async (zone) => { const id = 'local-' + ++n; runs.set(id, zone); return id; },
    finish: async (run, won, secs, challenge) => {
      const v = read(), zone = runs.get(run) ?? ''; runs.delete(run); let first = false, newBest = false;
      if (won) { first = !v.cleared.includes(zone); if (first) v.cleared.push(zone); if (challenge && (!v.best[zone] || secs < v.best[zone])) { v.best[zone] = secs; newBest = true; } write(v); }
      return { gotCoin: false, first, newBest, place: null, coins: null };
    },
  };
}
function serverApi(db: SupabaseClient): Api {
  const call = async <T>(name: string, args: Record<string, unknown> = {}): Promise<T> => { const { data, error } = await db.rpc(name, args); if (error) throw new ApiError(error.message ?? 'error'); return data as T; };
  return {
    info: () => call<Info>('ebell_state'),
    save: async (slot, data) => { await call('ebell_save', { p_slot: slot, p_data: data }); },
    drop: async (slot) => { await call('ebell_drop', { p_slot: slot }); },
    start: async (zone) => { try { return await call<string>('ebell_start', { p_zone: zone }); } catch (e) { if (e instanceof ApiError && /game closed|need login/.test(e.message)) throw e; return null; } },
    // 끝내기가 서버에 닿지 않으면 그 구역은 서버에서 '안 깬 구역' 으로 남아 다음 판이 잠긴다 → 연결 문제면 몇 번 다시 보낸다 (서버가 거절한 것은 다시 보내지 않는다)
    finish: async (run, won, secs, challenge, diff) => {
      for (let i = 0; ; i++) {
        try { return await call<Done>('ebell_finish', { p_run: run, p_won: won, p_secs: Math.round(secs), p_challenge: challenge, p_diff: diff }); }
        catch (e) { if (i >= 3 || (e instanceof ApiError && /bad result|too early|too late|no run|already finished|locked zone|need login/.test(e.message))) throw e; await new Promise((r) => setTimeout(r, 1500 * (i + 1))); }
      }
    },
  };
}
export async function getApi(): Promise<Api> { return LOCAL_MODE ? localApi() : serverApi(await worldSupabase()); }
