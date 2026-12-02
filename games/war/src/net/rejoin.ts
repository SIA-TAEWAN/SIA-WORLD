/**
 * 1:1 대전 다시 들어오기: 지금 하는 판(방 코드 · 판 번호 · 씨앗 · 두 사람)을 이 기기 localStorage 에 적어 둔다.
 * 새로고침 · 탭을 닫았다가 상대가 기다려 주는 2분(DUEL_TIME.away) 안에 돌아오면 처음 화면에 '⚔️ 대전으로 돌아가기'가 뜨고
 * (방 링크 ?room= 로 열면 바로) 같은 방 채널에 들어가 상대에게 전체 기록을 받아 이어서 한다 (net/duelSync.ts rejoin).
 * 판 중에는 몇 초마다 at 을 새로 적는다 — at 에서 REJOIN_MS 가 지나면 버린다. 판이 끝나거나 방을 나가면 지운다.
 * 사용자마다 따로 (테스트 모드는 탭마다 다른 임시 ID 라 같은 브라우저의 두 탭이 섞이지 않는다).
 */
import { DUEL_TIME } from '../rules.ts';
import { cleanStart, validRoomCode, type StartMsg } from './rooms.ts';

export interface SavedMatch {
  code: string;
  start: StartMsg;
  /** 마지막으로 판에 있던 때 (ms) */
  at: number;
}

/** 상대 기기는 2분이 지나면 이 판을 이긴 것으로 끝낸다 — 시계 차이 · 들어가는 시간을 빼고 조금 일찍 포기 */
export const REJOIN_MS = DUEL_TIME.away - 10_000;

export interface KV {
  getItem(k: string): string | null;
  setItem(k: string, v: string): void;
  removeItem(k: string): void;
}

const key = (me: string) => `siawar:match:${me}`;

function kv(): KV | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

export function saveMatch(me: string, m: SavedMatch, st: KV | null = kv()): void {
  try { st?.setItem(key(me), JSON.stringify(m)); } catch { /* 저장 못 함 */ }
}

/** 이어서 할 수 있는 판 (없거나 너무 오래됐으면 null · 오래된 것은 지운다) */
export function loadMatch(me: string, now: number, st: KV | null = kv()): SavedMatch | null {
  let raw: unknown = null;
  try { raw = JSON.parse(st?.getItem(key(me)) ?? 'null'); } catch { raw = null; }
  const m = raw as Partial<SavedMatch> | null;
  const start = m ? cleanStart(m.start) : null;
  const ok = !!m && typeof m.code === 'string' && validRoomCode(m.code) && !!start && start.players.some((p) => p.id === me) && Number.isFinite(m.at);
  if (!ok || now - (m!.at as number) > REJOIN_MS || (m!.at as number) > now + 60_000) {
    if (raw !== null) clearMatch(me, undefined, st);
    return null;
  }
  return { code: m!.code!, start: start!, at: m!.at! };
}

/** 지운다 (no 를 주면 그 판일 때만) */
export function clearMatch(me: string, no?: number, st: KV | null = kv()): void {
  try {
    if (no !== undefined) {
      const m = JSON.parse(st?.getItem(key(me)) ?? 'null') as Partial<SavedMatch> | null;
      if (m?.start?.no !== no) return;
    }
    st?.removeItem(key(me));
  } catch { /* 그대로 */ }
}

/** 판 중 몇 초마다: 아직 판에 있다 */
export function touchMatch(me: string, no: number, now: number, st: KV | null = kv()): void {
  try {
    const m = JSON.parse(st?.getItem(key(me)) ?? 'null') as SavedMatch | null;
    if (m?.start?.no === no) st?.setItem(key(me), JSON.stringify({ ...m, at: now }));
  } catch { /* 그대로 */ }
}
