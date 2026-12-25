/**
 * 다시 보기 (기보)의 계산 부분: 저장된 끝난 판(JSON)을 규칙 코드로 처음부터 다시 둬서 수마다의 판을 만든다.
 * 보기 화면(ui/replay.ts) · 목록(ui/app.ts) · 서버 연결의 답 고르기 · 테스트가 같이 쓴다.
 * 여기는 계산만 한다: 규칙(rules.ts)만 가져오고 서버 · 저장 · 화면은 모른다.
 *
 * 그대로가 아니면 보여 주지 않는다 (buildReplay):
 *  - 규칙 버전이 지금(WALL_RULES)과 다른 판은 거절한다.
 *  - 기록(log)을 규칙으로 다시 둔 마지막 판이 저장된 판과 하나라도 다르면 거절한다 (말 · 벽 · 차례 · 결과 · 기록까지).
 *    나간 판(reason 'leave')은 기록에 없으므로, 다시 둔 판에 같은 기권을 얹어 저장된 판과 맞춰 본다.
 */
import {
  MAX_TIMEOUTS, WALL_RULES, cleanMove, newGame, play, resign, type Move, type Played, type Result, type Seat, type State,
} from '../../../supabase/functions/_shared/wall/rules.ts';

/** 다시 보기 화면에 내내 떠 있는 표시 */
export const REPLAY_LABEL = '다시 보기 — 기록되지 않아요';
/** 다시 볼 수 없는 판 (규칙 버전이 다르거나, 다시 둔 판이 저장된 판과 다르다) */
export const REPLAY_REFUSED = '이 판은 다시 볼 수 없어요';
/** 이보다 긴 기록은 판이 아니다 (놓기 4 + 벽 84 + 부수기 2 + 시간 초과 끝 1 = 91 이 가장 길다) */
export const REPLAY_MAX_PLIES = 100;
/** 목록 한 쪽에 보이는 판 수 (서버도 10개씩 준다) */
export const REPLAY_LIST_MAX = 10;
/** 고수 대국에 넣는 판의 최소 수 — 서버의 _wall_replay_min_plies() 와 같은 값 (scripts/pg-wall-replay.ts 가 둘을 견준다). 테스트 모드의 목록이 쓴다 */
export const REPLAY_TOP_MIN_PLIES = 6;

export type ReplayLevel = 'easy' | 'normal' | 'hard';
const LEVELS: readonly ReplayLevel[] = ['easy', 'normal', 'hard'];
const LEVEL_TEXT: Record<ReplayLevel, string> = { easy: '쉬움', normal: '보통', hard: '어려움' };
/** AI 상대의 이름 (판 화면과 같은 글) */
export const aiName = (level: ReplayLevel | null): string => `AI ${LEVEL_TEXT[level ?? 'normal']}`;

// ---------------- 판 다시 두기 ----------------

/** 판에 실제로 놓인 수 (시간 초과는 대신 둔 수) */
export type BoardMove = Exclude<Move, { k: 'timeout' }>;

export interface Replay {
  /** frames[i] = i 수를 둔 뒤의 판. frames[0] = 빈 판, 길이 = 수 + 1 */
  frames: State[];
  /** 판이 끝난 모습 (닫힘 · 시간 초과 · 나감). 나간 판은 마지막 frames 에 기권을 얹은 것 */
  result: Result;
}

/** 값이 같은가 (열쇠 순서는 보지 않는다 — DB 의 jsonb 는 열쇠 순서를 바꾼다. 값이 undefined 인 열쇠는 없는 것으로 친다) */
export function same(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  const arrA = Array.isArray(a), arrB = Array.isArray(b);
  if (arrA !== arrB) return false;
  if (arrA && arrB) return a.length === b.length && a.every((v, i) => same(v, b[i]));
  const oa = a as Record<string, unknown>, ob = b as Record<string, unknown>;
  const keys = (o: Record<string, unknown>) => Object.keys(o).filter((k) => o[k] !== undefined).sort();
  const ka = keys(oa), kb = keys(ob);
  return ka.length === kb.length && ka.every((k, i) => k === kb[i] && same(oa[k], ob[k]));
}

/**
 * 저장된 끝난 판을 수마다의 판으로. 다시 볼 수 없으면 null (규칙 버전이 다름 · 모양이 틀림 · 다시 둔 판이 저장된 판과 다름).
 * raw 는 서버나 메모리에서 온 그대로다 — 아무것도 믿지 않고 규칙으로 다시 둔 것만 쓴다.
 */
export function buildReplay(raw: unknown): Replay | null {
  try {
    if (!raw || typeof raw !== 'object') return null;
    const st = raw as Partial<State>;
    if (st.rules !== WALL_RULES) return null;
    const o = st.opts as unknown as Record<string, unknown> | undefined;
    if (!o || typeof o !== 'object' || typeof o.breaker !== 'boolean') return null;
    if (o.first !== 'random' && o.first !== 'host' && o.first !== 'guest') return null;
    if (typeof st.seed !== 'number' || !Array.isArray(st.log) || st.log.length > REPLAY_MAX_PLIES) return null;
    const res = st.result as Partial<Result> | null | undefined;
    if (!res || typeof res !== 'object') return null;

    let s = newGame({ breaker: o.breaker, first: o.first }, st.seed);
    const frames: State[] = [s];
    for (const e of st.log as Partial<Played>[]) {
      if (!e || typeof e !== 'object' || (e.s !== 0 && e.s !== 1)) return null;
      const m = cleanMove(e.m);
      if (!m) return null;
      s = play(s, e.s, m);
      // 대신 둔 수(auto)는 규칙이 지금 다시 정한 것이 저장된 것과 같아야 한다.
      // AI 수에 서버가 붙여 둔 표시(t 생각한 시간 · x 실수)는 판을 바꾸지 않는다 — 저장된 판과 견주려고 그대로 옮겨 적는다
      const made = s.log[s.log.length - 1];
      if (!same(made.auto, e.auto)) return null;
      s.log[s.log.length - 1] = { ...made, ...(typeof e.t === 'number' ? { t: e.t } : {}), ...(e.x === 'n' || e.x === 'r' ? { x: e.x } : {}) };
      frames.push(s);
    }
    // 끝: 판이 닫혔거나 시간 초과로 졌으면 기록만으로 끝난다. 나간 판은 다시 둔 판에 같은 기권을 얹는다
    let end = s;
    if (res.reason === 'leave') {
      if (s.phase === 'end' || (res.winner !== 0 && res.winner !== 1)) return null;
      end = resign(s, res.winner === 0 ? 1 : 0);
    }
    if (end.phase !== 'end' || !end.result || !same(end, st)) return null;
    return { frames, result: end.result };
  } catch {
    return null; // 규칙이 거절한 수 (RuleError) · 모양이 틀린 값
  }
}

/** i 번째 수(1부터)로 판에 놓인 것. 시간 초과는 대신 둔 수, 시간 초과로 판이 끝난 마지막 수 · 범위 밖은 null */
export function moveAt(rp: Replay, i: number): BoardMove | null {
  const e = i >= 1 && i < rp.frames.length ? rp.frames[i].log[i - 1] : undefined;
  if (!e) return null;
  const m = e.m.k === 'timeout' ? e.auto : e.m;
  return m && m.k !== 'timeout' ? m : null;
}

// ---------------- 보기 조작 (처음 · 한 수 뒤로 · 자동 재생 · 한 수 앞으로 · 끝 · 속도) ----------------

export const SPEEDS = [1, 2, 4] as const;
export type Speed = (typeof SPEEDS)[number];
/** 1× 에서 한 수를 보여 주는 시간 (ms). 2× · 4× 는 이것을 나눈다 */
export const STEP_MS = 1100;
export const stepDelay = (speed: Speed): number => Math.round(STEP_MS / speed);

export interface Cursor {
  /** 지금 보이는 판 = 이만큼 둔 뒤 (0 ~ last) */
  i: number;
  /** 자동 재생 중 */
  playing: boolean;
  speed: Speed;
}
/** tick = 자동 재생의 한 걸음 (화면의 시계가 부른다) */
export type Control = 'first' | 'prev' | 'toggle' | 'next' | 'end' | 'speed' | 'tick';

/** 처음 열었을 때: 빈 판에서 자동 재생 (수가 하나도 없는 판은 멈춘 채) */
export const startCursor = (last: number): Cursor => ({ i: 0, playing: last > 0, speed: 1 });

/** 조작 하나를 반영한 새 자리. last = 마지막 수 번호 (frames.length - 1) */
export function control(c: Cursor, last: number, a: Control): Cursor {
  const at = (i: number) => Math.min(last, Math.max(0, i));
  switch (a) {
    // 손으로 옮기면 자동 재생은 멈춘다
    case 'first': return { ...c, i: 0, playing: false };
    case 'prev': return { ...c, i: at(c.i - 1), playing: false };
    case 'next': return { ...c, i: at(c.i + 1), playing: false };
    case 'end': return { ...c, i: last, playing: false };
    case 'toggle':
      if (c.playing) return { ...c, playing: false };
      if (last <= 0) return c;
      // 끝에서 누르면 처음부터 다시
      return { ...c, i: c.i >= last ? 0 : c.i, playing: true };
    case 'speed': return { ...c, speed: SPEEDS[(SPEEDS.indexOf(c.speed) + 1) % SPEEDS.length] };
    case 'tick': {
      if (!c.playing) return c;
      const i = at(c.i + 1);
      return { ...c, i, playing: i < last };
    }
  }
}

// ---------------- 글 ----------------

/**
 * 판이 어떻게 끝났나: head = 누가 이겼나, how = 어떻게. 기권 · 시간 초과로 끝난 것은 기록(log)에 없어서 결과(result)에서 읽는다.
 * names = [자리 0, 자리 1] 의 이름, me = 보는 사람의 자리 (구경이면 -1) — 내가 진 판은 결과 창과 같은 말로 ('나가서 졌어요')
 */
export function endText(r: Result, names: readonly [string, string], me: Seat | -1 = -1): { head: string; how: string } {
  if (r.winner === null) return { head: '무승부', how: `땅 ${r.score[0]} : ${r.score[1]}` };
  const w = r.winner, l: Seat = w === 0 ? 1 : 0;
  const head = `${names[w]} 승`;
  if (r.reason === 'leave') return { head, how: me === l ? '나가서 졌어요' : '상대가 나갔어요' };
  if (r.reason === 'timeout') return { head, how: `${me === l ? '' : '상대가 '}시간을 ${MAX_TIMEOUTS}번 넘겼어요` };
  return { head, how: `땅 ${r.score[w]} : ${r.score[l]}` };
}

const two = (n: number) => String(n).padStart(2, '0');
/** 목록의 날짜: '12.25 14:03' (이 기기의 시각) */
export function whenText(ms: number): string {
  const d = new Date(ms);
  if (!ms || Number.isNaN(d.getTime())) return '';
  return `${d.getMonth() + 1}.${d.getDate()} ${two(d.getHours())}:${two(d.getMinutes())}`;
}

// ---------------- 목록 · 판 하나 (서버 답 고르기) ----------------

/** 내 대국 한 줄 */
export interface MyReplayRow {
  id: string;
  /** 끝난 때 (ms) */
  at: number;
  kind: 'ai' | 'pvp';
  level: ReplayLevel | null;
  /** 상대 닉네임 (AI 판 · 떠난 상대는 null) */
  opp: string | null;
  /** 내 자리 */
  seat: Seat;
  /** 이긴 자리, 무승부 null */
  winner: Seat | null;
  /** 둔 수 */
  plies: number;
  /** 그 판의 규칙 버전 (지금과 다르면 '이전 버전' — 볼 수 없다) */
  rules: number;
}
/** 고수 대국 한 줄 */
export interface TopReplayRow {
  id: string;
  at: number;
  /** [방장, 상대] 닉네임 */
  names: [string, string];
  winner: Seat | null;
  plies: number;
  rules: number;
}
export interface ReplayLists {
  mine: MyReplayRow[];
  top: TopReplayRow[];
}
/** 다시 볼 판 하나 (서버 답) */
export interface ReplayGame {
  id: string;
  kind: 'ai' | 'pvp';
  level: ReplayLevel | null;
  /** 내 자리, 구경이면 -1 */
  me: Seat | -1;
  /** [방장, 상대] 닉네임 (AI 판의 상대 · 떠난 사람은 null) */
  names: [string | null, string | null];
  /** 저장된 판 그대로 (buildReplay 가 확인한다) */
  state: unknown;
}
/** 보기 화면에 넘기는 것 */
export interface ReplaySource {
  /** 판 번호 (상대 말의 얼굴을 고르는 데만 쓴다) */
  id: string;
  state: unknown;
  /** 내 자리 (아래쪽 · 파랑). 구경이면 -1 → 방장 자리에서 본다 */
  me: Seat | -1;
  /** [자리 0, 자리 1] 의 이름 */
  names: [string, string];
}

/** 이 규칙 버전의 판을 다시 볼 수 있나 (목록의 '이전 버전') */
export const canReplay = (rules: number): boolean => rules === WALL_RULES;

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const idOf = (v: unknown): string | null => (typeof v === 'string' && /^[0-9A-Za-z-]{1,64}$/.test(v) ? v : null);
const nameOf = (v: unknown): string | null => (typeof v === 'string' && v.length > 0 && v.length <= 40 ? v : null);
const seatOf = (v: unknown): Seat | null => (v === 0 || v === 1 ? v : null);
const levelOf = (v: unknown): ReplayLevel | null => (LEVELS.includes(v as ReplayLevel) ? (v as ReplayLevel) : null);
const countOf = (v: unknown): number => (typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 10_000 ? v : 0);
/** 시각: ms 숫자나 ISO 글자 (모르면 0) */
function timeOf(v: unknown): number {
  const ms = typeof v === 'number' ? v : typeof v === 'string' ? Date.parse(v) : NaN;
  return Number.isFinite(ms) && ms > 0 ? ms : 0;
}

/** 목록 답 고르기 (wall_replay_list 의 { mine, top }). 모양이 틀린 줄은 버리고, 답 자체가 틀리면 null */
export function cleanLists(raw: unknown): ReplayLists | null {
  if (!isObj(raw) || !Array.isArray(raw.mine) || !Array.isArray(raw.top)) return null;
  const mine: MyReplayRow[] = [];
  for (const r of raw.mine) {
    if (!isObj(r)) continue;
    const id = idOf(r.id), seat = seatOf(r.seat);
    if (!id || seat === null || (r.kind !== 'ai' && r.kind !== 'pvp')) continue;
    mine.push({
      id, at: timeOf(r.at), kind: r.kind, level: levelOf(r.level), opp: nameOf(r.opp), seat, winner: seatOf(r.winner),
      plies: countOf(r.plies), rules: countOf(r.rules),
    });
  }
  const top: TopReplayRow[] = [];
  for (const r of raw.top) {
    if (!isObj(r)) continue;
    const id = idOf(r.id);
    const names = Array.isArray(r.names) ? [nameOf(r.names[0]), nameOf(r.names[1])] : [null, null];
    if (!id || !names[0] || !names[1]) continue;
    top.push({ id, at: timeOf(r.at), names: [names[0], names[1]], winner: seatOf(r.winner), plies: countOf(r.plies), rules: countOf(r.rules) });
  }
  return { mine: mine.slice(0, REPLAY_LIST_MAX), top: top.slice(0, REPLAY_LIST_MAX) };
}

/** 판 하나의 답 고르기 (wall_replay_get). 모양이 틀리면 null */
export function cleanGame(raw: unknown): ReplayGame | null {
  if (!isObj(raw)) return null;
  const id = idOf(raw.id);
  if (!id || (raw.kind !== 'ai' && raw.kind !== 'pvp') || !isObj(raw.state)) return null;
  const names = Array.isArray(raw.names) ? raw.names : [];
  return {
    id, kind: raw.kind, level: levelOf(raw.level), me: seatOf(raw.me) ?? -1, names: [nameOf(names[0]), nameOf(names[1])], state: raw.state,
  };
}

/** 서버에서 읽은 판 → 보기 화면에 넘길 것 (이름: 방장 · 상대, AI 판의 상대는 'AI 보통' 처럼) */
export function sourceOf(g: ReplayGame): ReplaySource {
  return { id: g.id, state: g.state, me: g.me, names: [g.names[0] ?? '방장', g.kind === 'ai' ? aiName(g.level) : g.names[1] ?? '상대'] };
}
