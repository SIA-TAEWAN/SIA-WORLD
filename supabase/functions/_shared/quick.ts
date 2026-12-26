/**
 * 빠른 대전 줄 — 서버가 두 사람을 짝짓는 규칙 (시아대전 · 시아탱크).
 * (시아벽바둑은 판 줄이 곧 찾는 줄이라 _shared/wall/server.ts 가 직접 짝짓는다.)
 *
 * 진짜는 SQL 이다: _quick_const · _quick_fits · _quick_seek · _quick_open (…_war_quick.sql).
 * 이 파일은 같은 규칙을 한 줄씩 옮긴 것으로, 서버가 없는 테스트 모드(?local=1)의 짝짓기와 화면이 쓰는 숫자를 맡는다.
 * 두 쪽이 같은지는 시나리오 한 벌(games/war/tests/quick-scenarios.ts)을 양쪽에 돌려 본다:
 *   vitest (games/war/tests/quick.test.ts) → 이 파일 · games/war/scripts/pg-check.ts → SQL.
 * 규칙을 바꾸면 새 마이그레이션으로 SQL 을 같이 바꾸고 시나리오를 더한다.
 *
 * 한 사람의 줄 하나가 거치는 길:
 *   찾는 중 (peer 없음)  — touched 가 QUICK_STALE_MS 안이면 살아 있다 (남이 고를 수 있다)
 *   짝 (peer · code · seat) — 판은 아직 없다. 두 기기가 code 방에서 만나 한쪽이 quickOpen 을 불러야 열린다
 *   열림 (openedAt)       — 판이 열렸다. 줄은 다음 찾기 때 새로 시작한다
 */
import { pairFits } from './rating.ts';

/** 이 안에 부른 줄만 살아 있다 (남이 고를 수 있다) */
export const QUICK_STALE_MS = 8_000;
/** 죽은 줄로 이 안에 돌아오면 기다린 시간을 잇는다. 넘으면 지금부터 다시 센다 */
export const QUICK_KEEP_MS = 60_000;
/** 짝이 된 뒤 판이 열리기를 서버가 기다려 주는 시간 (기기는 이보다 먼저 포기하고 drop 으로 알린다) */
export const QUICK_HOLD_MS = 20_000;
/** 버려진 줄을 치우는 때 */
export const QUICK_GC_MS = 600_000;
/** 한 번의 찾기에서 이만큼 만나지 못하면 찾기를 끝낸다 */
export const QUICK_MAX_FAILS = 3;

export interface SeekRow {
  user: string;
  /** 기기의 대전 판본 (같은 판본끼리만 짝이 된다) */
  ver: number;
  rating: number;
  /** 찾기 시작한 때 (기다린 시간의 기준) */
  since: number;
  /** 마지막으로 부른 때 */
  touched: number;
  /** 이번 찾기에서 만나지 못한 횟수 · 그 상대들 */
  fails: number;
  avoid: string[];
  peer: string | null;
  code: string | null;
  seat: 0 | 1 | null;
  pairedAt: number | null;
  openedAt: number | null;
}

export type QuickReply =
  /** 찾지 않는다 (why 'meet' = 여러 번 만나지 못해 끝냈다) */
  | { state: 'none'; why?: 'meet' }
  | { state: 'wait'; waited: number }
  | { state: 'pair'; waited: number; code: string; peer: string; seat: 0 | 1; opened: boolean; fresh: boolean };

export interface SeekOpts {
  ver: number;
  rating: number;
  /** 없으면 찾는다 · 'stop' 그만 찾는다 · 'rest' 쉰다 (화면을 가렸다) */
  how?: 'stop' | 'rest' | null;
  /** 만나지 못한 짝의 code */
  drop?: string | null;
  /** 이번에 고르지 않을 사람 */
  skip?: readonly string[];
  /** 두 사람이 서로 차단했나 (어느 쪽이든) */
  blocked?: (a: string, b: string) => boolean;
}
export interface SeekEnv {
  now: number;
  /** 만날 방 코드 (서버는 무작위) */
  code: () => string;
  /** 부른 사람의 자리 (서버는 무작위) */
  seat: () => 0 | 1;
}

const copy = (r: SeekRow): SeekRow => ({ ...r, avoid: [...r.avoid] });
const unpair = (r: SeekRow) => { r.peer = null; r.code = null; r.seat = null; r.pairedAt = null; };

/** 찾기 한 걸음 (SQL _quick_seek). all 은 고치지 않고 새 줄들을 돌려준다 */
export function quickSeek(all: readonly SeekRow[], user: string, o: SeekOpts, env: SeekEnv): { rows: SeekRow[]; reply: QuickReply } {
  const t = env.now;
  // 치우기: 버려진 줄
  let rows = all.filter((r) => Math.max(r.touched, r.pairedAt ?? r.touched, r.openedAt ?? r.touched) >= t - QUICK_GC_MS).map(copy);
  const find = (u: string | null) => rows.find((r) => r.user === u);
  const drop = (u: string) => { rows = rows.filter((r) => r.user !== u); };
  /** 내 짝의 줄 (아직 나와 같은 짝이고 열리지 않았을 때만) */
  const peerRow = (m: SeekRow) => {
    const p = find(m.peer);
    return p && p.peer === user && p.code === m.code && p.openedAt === null ? p : undefined;
  };
  const dead = t - QUICK_STALE_MS - 1;
  let me = find(user);

  if (o.how === 'stop') {
    if (me) {
      if (me.peer !== null && me.openedAt === null) { const p = peerRow(me); if (p) unpair(p); }
      drop(user);
    }
    return { rows, reply: { state: 'none' } };
  }

  if (o.how === 'rest') {
    // 열린 판은 건드리지 않는다 (화면이 정한다)
    if (!me || me.openedAt !== null) return { rows, reply: { state: 'none' } };
    if (me.peer !== null) {
      // 만나는 중에 화면을 가렸다: 짝을 푼다 (상대는 그대로 찾는다)
      const p = peerRow(me);
      if (p) unpair(p);
      unpair(me);
      me.touched = dead;
    } else if (me.touched > t - QUICK_STALE_MS) {
      // 이미 죽은 줄은 다시 쓰지 않는다 (쉬기를 되풀이해도 기다린 시간을 잇는 동안이 늘어나지 않게)
      me.touched = dead;
    }
    return { rows, reply: { state: 'none' } };
  }

  const waited = (m: SeekRow) => Math.floor(t - m.since);
  if (me && me.peer !== null) {
    if (me.openedAt === null && (o.drop === me.code || (me.pairedAt as number) < t - QUICK_HOLD_MS)) {
      // 못 만났다: 두 줄을 푼다 (기다린 시간은 그대로). 상대가 그동안 부르지 않았으면 사라진 것이고,
      // 둘 다 부르고 있었으면 서로 다시 고르지 않고 실패를 하나씩 센다
      const other = find(me.peer);
      const gone = !other || other.touched < t - QUICK_STALE_MS;
      const p = peerRow(me);
      const was = me.peer;
      if (p) { unpair(p); if (!gone) { p.fails++; p.avoid.push(user); } }
      unpair(me);
      if (!gone) { me.fails++; me.avoid.push(was); }
    } else if (me.openedAt !== null && o.drop === me.code) {
      // 판은 열렸는데 시작하지 못했다: 내 줄만 푼다 (상대 줄은 상대가 부를 때 풀린다)
      const was = me.peer;
      unpair(me);
      me.openedAt = null;
      me.fails++;
      me.avoid.push(was);
    } else if (me.openedAt !== null && me.openedAt < t - QUICK_HOLD_MS) {
      // 끝난 판의 줄: 새로 찾는다
      drop(user);
      me = undefined;
    } else {
      // 만나는 중 (또는 방금 열렸다)
      me.touched = t;
      return { rows, reply: { state: 'pair', waited: waited(me), code: me.code as string, peer: me.peer, seat: me.seat as 0 | 1, opened: me.openedAt !== null, fresh: false } };
    }
  }

  // 내 줄: 없으면 새로, 오래 쉬었으면 지금부터 다시 센다
  if (!me) {
    me = { user, ver: o.ver, rating: o.rating, since: t, touched: t, fails: 0, avoid: [], peer: null, code: null, seat: null, pairedAt: null, openedAt: null };
    rows.push(me);
  } else if (me.touched < t - QUICK_KEEP_MS) {
    Object.assign(me, { ver: o.ver, rating: o.rating, since: t, touched: t, fails: 0, avoid: [] });
  } else {
    Object.assign(me, { ver: o.ver, rating: o.rating, touched: t });
  }
  if (me.fails >= QUICK_MAX_FAILS) {
    drop(user);
    return { rows, reply: { state: 'none', why: 'meet' } };
  }

  // 고르기: 점수가 가장 가까운 사람 → 먼저 온 사람
  const mine = me;
  const skip = o.skip ?? [];
  const pick = rows
    .filter((s) => s.user !== user && s.peer === null && s.ver === mine.ver && s.touched > t - QUICK_STALE_MS && s.fails < QUICK_MAX_FAILS
      && !skip.includes(s.user) && !mine.avoid.includes(s.user) && !s.avoid.includes(user) && !o.blocked?.(user, s.user)
      && pairFits(mine.rating, t - mine.since, s.rating, t - s.since))
    .sort((a, b) => Math.abs(a.rating - mine.rating) - Math.abs(b.rating - mine.rating) || a.since - b.since || (a.user < b.user ? -1 : a.user > b.user ? 1 : 0))[0];
  if (pick) {
    const code = env.code();
    const seat = env.seat();
    Object.assign(pick, { peer: user, code, seat: (1 - seat) as 0 | 1, pairedAt: t });
    Object.assign(mine, { peer: pick.user, code, seat, pairedAt: t });
    return { rows, reply: { state: 'pair', waited: waited(mine), code, peer: pick.user, seat, opened: false, fresh: true } };
  }
  return { rows, reply: { state: 'wait', waited: waited(mine) } };
}

/** 짝이 된 두 사람의 판을 연다 (한 번만, SQL _quick_open). 짝이 풀렸거나 이미 열렸으면 null */
export function quickOpen(all: readonly SeekRow[], user: string, code: string, now: number): { rows: SeekRow[]; peer: string; seat: 0 | 1; pairedAt: number } | null {
  const rows = all.map(copy);
  const me = rows.find((r) => r.user === user);
  if (!me || me.peer === null || me.code !== code || me.openedAt !== null) return null;
  const o = rows.find((r) => r.user === me.peer);
  if (!o || o.peer !== user || o.code !== code || o.openedAt !== null) return null;
  me.openedAt = now;
  o.openedAt = now;
  return { rows, peer: me.peer, seat: me.seat as 0 | 1, pairedAt: me.pairedAt as number };
}
