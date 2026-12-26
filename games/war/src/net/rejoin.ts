/**
 * 1:1 대전 다시 들어오기: 지금 하는 판(방 코드 · 판 번호 · 씨앗 · 두 사람)을 이 기기 localStorage 에 적어 둔다.
 * 새로고침 · 탭을 닫았다가 상대가 기다려 주는 2분(DUEL_TIME.away) 안에 돌아오면 처음 화면에 '⚔️ 대전으로 돌아가기'가 뜨고
 * (방 링크 ?room= 로 열면 바로) 같은 방 채널에 들어가 상대에게 전체 기록을 받아 이어서 한다 (net/duelSync.ts rejoin).
 * 판 중에는 몇 초마다(TOUCH_MS) 적는다: at = 마지막으로 판을 보고 있던 때 (탭을 숨기면 멈춘다 — 상대의 '자리 비움' 2분도 그때부터),
 * beat = 이 탭이 살아 있다 (숨겨도 계속, 떠날 때 0) · tab = 판을 하는 탭. at 에서 REJOIN_MS 가 지나면 버린다. 판이 끝나거나 방을 나가면 지운다.
 * 같은 계정의 다른 탭은 판을 하는 탭이 살아 있는 동안(beat 가 2 × TOUCH_MS 안) 돌아가기를 보이지 않는다 (canRejoin) —
 * 같은 탭을 새로고침하면 sessionStorage 의 탭 ID 가 그대로라 바로 돌아간다.
 * 사용자마다 따로 (테스트 모드는 탭마다 다른 임시 ID 라 같은 브라우저의 두 탭이 섞이지 않는다).
 */
import { DUEL_TIME } from '../rules.ts';
import { ROOM_VERSION, cleanStart, cleanTitle, validRoomCode, type StartMsg } from './rooms.ts';

export interface SavedMatch {
  code: string;
  start: StartMsg;
  /** 마지막으로 판을 보고 있던 때 (ms) */
  at: number;
  /** 방 이름 (만든 사람이 정한 것, 없으면 '') — 다시 들어갈 때 그대로 */
  title?: string;
  /** 판을 하는 탭 (sessionStorage) */
  tab?: string;
  /** 그 탭이 마지막으로 살아 있던 때 (떠나면 0) */
  beat?: number;
  /** 빠른 대전으로 만난 판 (방 화면이 없고, 끝나면 '다른 상대 찾기'가 뜬다) */
  quick?: boolean;
}

/** 판 중 기록 간격 */
export const TOUCH_MS = 3000;
/** 다른 탭은 판을 하는 탭의 beat 가 이만큼 끊기면 돌아가기를 보인다 */
export const BEAT_STALE_MS = 2 * TOUCH_MS;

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

/**
 * 이어서 할 수 있는 판 (없거나 너무 오래됐으면 null · 오래된 것은 지운다).
 * 규칙 판본(rules)이 다른 판도 버린다 — 새로고침으로 새 판본이 되면 옛 판본 기록을 다시 돌릴 수 없다.
 */
export function loadMatch(me: string, now: number, st: KV | null = kv(), rules: number = ROOM_VERSION): SavedMatch | null {
  let raw: unknown = null;
  try { raw = JSON.parse(st?.getItem(key(me)) ?? 'null'); } catch { raw = null; }
  const m = raw as Partial<SavedMatch> | null;
  const start = m ? cleanStart(m.start) : null;
  const ok = !!m && typeof m.code === 'string' && validRoomCode(m.code) && !!start && start.players.some((p) => p.id === me) && start.rules === rules && Number.isFinite(m.at);
  if (!ok || now - (m!.at as number) > REJOIN_MS || (m!.at as number) > now + 60_000) {
    if (raw !== null) clearMatch(me, undefined, st);
    return null;
  }
  return {
    code: m!.code!, start: start!, at: m!.at!, title: cleanTitle(m!.title),
    ...(typeof m!.tab === 'string' ? { tab: m!.tab } : {}),
    ...(Number.isFinite(m!.beat) ? { beat: m!.beat } : {}),
    ...(m!.quick === true ? { quick: true } : {}),
  };
}

/** 이 탭이 돌아가기를 보여도 되나: 같은 탭(새로고침)이거나, 판을 하던 탭이 떠났거나 한참 조용하다 */
export function canRejoin(m: SavedMatch, tab: string, now: number): boolean {
  return m.tab === undefined || m.tab === tab || !m.beat || now - m.beat > BEAT_STALE_MS;
}

/** 이 탭의 ID (새로고침해도 같다, 다른 탭과는 다르다) */
export function tabId(ss: KV | null = sess()): string {
  try {
    let id = ss?.getItem('siawar:tab') ?? '';
    if (!id) {
      id = Math.random().toString(36).slice(2, 10);
      ss?.setItem('siawar:tab', id);
    }
    return id;
  } catch {
    return 'tab';
  }
}
function sess(): KV | null {
  try {
    return typeof sessionStorage === 'undefined' ? null : sessionStorage;
  } catch {
    return null;
  }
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

/**
 * 판 중 몇 초마다: 이 탭이 살아 있다 (beat · tab). present = 판을 보고 있다 (탭이 보이고 다시 들어오는 중이 아님) → at 도.
 * gone = 이 탭이 떠난다 (pagehide) → beat 0 이라 다른 탭이 바로 돌아갈 수 있다.
 */
export function touchMatch(me: string, no: number, now: number, o: { tab: string; present: boolean; gone?: boolean }, st: KV | null = kv()): void {
  try {
    const m = JSON.parse(st?.getItem(key(me)) ?? 'null') as SavedMatch | null;
    if (m?.start?.no === no) st?.setItem(key(me), JSON.stringify({ ...m, at: o.present ? now : m.at, tab: o.tab, beat: o.gone ? 0 : now }));
  } catch { /* 그대로 */ }
}
