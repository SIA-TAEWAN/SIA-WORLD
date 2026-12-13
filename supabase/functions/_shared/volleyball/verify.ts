/**
 * 시아배구 온라인 경기 다시 돌려 보기 (volleyball-finish Edge Function 과 테스트가 쓴다).
 *
 * 방장(왼쪽) 기기만 공·점수를 계산한다. 그 계산에 들어간 것은 두 가지뿐이다:
 *   1) 방장의 조작 (틱마다 3비트)
 *   2) 상대(오른쪽)가 보낸 캐릭터 소식(pos 패킷) 중 그 틱에 쓰던 것 — 받은 위치를 그 틱까지 이어 움직여 쓴다 (net.ts extrapolatePlayer)
 * 그래서 두 기기가 경기 끝에 각자 올린 것으로 서버가 같은 계산을 처음부터 다시 돌려 점수 · 승자를 정한다:
 *   - 방장 몫(HostPart): 내 조작이 바뀐 틱들(inp), 상대 패킷을 갈아 끼운 틱과 그 일련번호(sw), 쓴 패킷 내용(pk)
 *   - 상대 몫(GuestPart): 내가 보낸 패킷 전부(pk)와, 방장에게서 받은 스냅샷 몇 개(sn: 틱 · 공 위치 · 점수)
 * 확인하는 것:
 *   - 방장이 쓴 패킷은 상대가 보낸 것과 하나하나 같아야 한다 (방장이 상대 움직임을 지어낼 수 없다).
 *   - 상대가 받은 스냅샷의 공 · 점수가 다시 돌린 계산과 그 틱에서 같아야 한다 (방장이 자기 조작을 나중에 고쳐 올릴 수 없다).
 *   - 패킷이 사람이 낼 수 있는 높이 움직임이어야 한다 (공중에 떠 있기 · 너무 높이 뜨기 없음), 너무 오래된 패킷을 쓰면 안 된다.
 * 상대 몫이 없으면(상대가 올리지 않음) 방장이 진 결과만 쓸 수 있다 (진 쪽은 거짓으로 질 까닭이 없다) — 판단은 volleyball-finish.
 * 규칙(계산)이 바뀌어 같은 기록이 다른 결과를 내면 VOLLEY_RULES 를 올린다 (SQL 186 의 _volleyball_rules() 도 같이).
 */
import { BALL_R, GROUND_Y, POINT_PAUSE_TICKS } from './constants.ts';
import { NO_INPUT, createState, setPlayer, step, type Input, type Side, type SimState } from './sim.ts';
import { Q, bitsIn, decodePacket, extrapolatePlayer, type PacketRow, type PlayerPacket } from './net.ts';
import { aiInput, makeAi } from './ai.ts';

/**
 * 규칙 판본: SQL public._volleyball_rules() 와 같아야 한다 (마지막 정의는 아래 판본 목록의 맨 끝).
 * 1: 처음 · 2: 사람 같은 AI (ai.ts: 멍하니 늦기 · 헛스윙 · 다시 보며 오차 줄이기 · 빈 곳 노리기 · 점수 · 성격) — AI 대전을 다시 돌리면 AI 가 다른 수를 둔다.
 *    움직임 검사(checkMoves)는 바닥 가까이(REST_H) 머무는 것을 공중 시간으로 세지 않는다 (떨어진 공 위에 올라선 사람)
 * 3: 첫 점 봐주기 (ai.ts mercyReact · mercyError: 상대가 0점이고 AI 가 앞서 있으면 느슨하게)
 * 4: 공 약 12% 느리게 (BALL_PACE 0.88) · 경기장 높이 절반 (840 → 420, 공의 세로 움직임 BALL_VY_SCALE 0.45 · 네트 120 · 점프 약 59) · 이동 4.5 ·
 *    AI 가 비스듬히 내려오는 공을 절반쯤 앞질러 선다 (ai.ts leadOf × leadKeep). 마지막 정의: 20261213011316_volleyball_low_court.sql
 */
export const VOLLEY_RULES = 4;
/** 한 경기 최대 길이 (틱: 30분) */
export const MAX_TICKS = 60 * 60 * 30;
/** 방장이 쓰는 상대 패킷은 방장 틱보다 이만큼(5초)까지만 오래될 수 있다 (통신이 2초 끊기면 경기가 멈추므로 넉넉한 값) */
export const STALE_MAX = 300;
/** 상대 패킷의 틱이 방장 틱보다 이만큼(2초)까지만 앞설 수 있다 */
export const AHEAD_MAX = 120;
/** 패킷이 공중에 떠 있는 시간 한도 (틱). 점프 한 번은 약 36틱 */
export const AIR_MAX = 50;
/**
 * 땅에서 이만큼(px, 공 지름) 안의 높이는 공중 시간으로 세지 않는다: 바닥에 떨어진 공 위에 올라서면 득점 뒤 멈춘 동안
 * 그 높이에 가만히 서 있게 된다 (규칙 2부터 — 그 전에는 이런 경기가 'bad move' 로 거절됐다). 떠 있기 속임수는 그보다 높아야 쓸모가 있다.
 */
export const REST_H = 48;
/** 가장 높이 뜰 수 있는 높이 (px, 땅에서). 점프 한 번은 약 59 (규칙 판본 4 부터, 그 전에는 약 130 · 한도 135) */
export const RISE_MAX = 70;
/**
 * 땅에서 공 반지름(px)보다 높이 계속 머무를 수 있는 시간 (틱). 점프 한 번은 그 높이 위에 약 27틱뿐이고, 오래 머무는 것은
 * 득점 뒤 멈춘 동안(POINT_PAUSE_TICKS) 떨어진 공 위에 올라선 때뿐이다. 규칙 판본 4 에서 점프가 낮아져(약 59) REST_H 바로 아래
 * (예: 47px) 떠 있기를 AIR_MAX 로는 못 잡으므로 이것으로 막는다.
 */
export const LOW_H = BALL_R;
export const LOW_MAX = POINT_PAUSE_TICKS + 40;
/** 상대가 받은 마지막 스냅샷은 경기 끝 틱에서 이만큼(1.5초) 안쪽이어야 한다 (끝 무렵을 방장이 고치지 못하게) */
export const END_SAMPLE_GAP = 90;
/** 한 쪽이 올리는 패킷 · 스냅샷 수 한도 */
export const MAX_ROWS = 120_000;

export class VerifyError extends Error {}

/** 두 기기가 같이 싣는 것 */
interface PartBase {
  /** 규칙 판본 (VOLLEY_RULES) */
  v: number;
  /** 내 자리: 0 방장(왼쪽) · 1 상대(오른쪽) */
  side: 0 | 1;
  /** 내 기기가 계산한 틱 수 (기록을 멈춘 때) */
  end: number;
  /** 상대가 나간 것으로 보고 AI가 그 자리를 이어받은 틱 */
  take?: number;
  /** 내가 나간 틱 (내 기기가 스스로 알린다: [나가기] 또는 내 연결이 끊겼던 것을 내 기기가 앎) */
  left?: number;
  /** left 와 함께: 상대를 승리로 기록해도 된다 (AI와 혼자 하던 경기에서 나간 것이면 false — 상대는 이미 없었다) */
  oppWins?: boolean;
  /** 내 기기에 보이던 점수 (나간 경기의 기록용 · 화면용) */
  sc?: [number, number];
}
export interface HostPart extends PartBase {
  side: 0;
  /** 내 조작이 바뀐 틱과 3비트: [틱, 비트, 틱, 비트, …] (틱이 늘어나는 순서) */
  inp: number[];
  /** 상대 패킷을 갈아 끼운 틱과 그 일련번호: [틱, 번호, …] */
  sw: number[];
  /** 쓴 패킷 (일련번호 순) */
  pk: PacketRow[];
}
export interface GuestPart extends PartBase {
  side: 1;
  /** 보낸 패킷 전부 (일련번호 순) */
  pk: PacketRow[];
  /** 받은 스냅샷 몇 개: [틱, 공 x·64, 공 y·64, 왼쪽 점수, 오른쪽 점수, …] (틱이 늘어나는 순서) */
  sn: number[];
}
export type Part = HostPart | GuestPart;

export interface Outcome {
  winner: Side;
  score: [number, number];
  ticks: number;
}

const isInt = (v: unknown, min: number, max: number): v is number => typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max;
const INT = 2 ** 31 - 1;

/** 두 기기 공통 칸 검사 (모양이 이상하면 VerifyError) */
export function checkPart(raw: unknown): Part {
  const p = raw as Part | null;
  if (!p || typeof p !== 'object') throw new VerifyError('bad part');
  if (p.v !== VOLLEY_RULES) throw new VerifyError('old rules');
  if (p.side !== 0 && p.side !== 1) throw new VerifyError('bad part');
  if (!isInt(p.end, 0, MAX_TICKS)) throw new VerifyError('bad part');
  for (const k of ['take', 'left'] as const) if (p[k] !== undefined && p[k] !== null && !isInt(p[k], 0, MAX_TICKS)) throw new VerifyError('bad part');
  if (p.oppWins !== undefined && typeof p.oppWins !== 'boolean') throw new VerifyError('bad part');
  if (p.sc !== undefined && !(Array.isArray(p.sc) && p.sc.length === 2 && isInt(p.sc[0], 0, 3) && isInt(p.sc[1], 0, 3))) throw new VerifyError('bad part');
  if (!Array.isArray(p.pk) || p.pk.length > MAX_ROWS) throw new VerifyError('bad packets');
  let seq = 0;
  for (const r of p.pk) {
    if (!Array.isArray(r) || r.length !== 7 || !r.every((v) => isInt(v, -INT, INT))) throw new VerifyError('bad packets');
    if (r[0] <= seq || !isInt(r[1], 0, MAX_TICKS + AHEAD_MAX) || !isInt(r[6], 0, 7)) throw new VerifyError('bad packets');
    seq = r[0];
  }
  const pairs = (a: unknown, n: number) => Array.isArray(a) && a.length % n === 0 && a.length <= MAX_ROWS * n && a.every((v) => isInt(v, 0, INT));
  if (p.side === 0) {
    if (!pairs(p.inp, 2) || !pairs(p.sw, 2)) throw new VerifyError('bad log');
  } else if (!pairs(p.sn, 5)) throw new VerifyError('bad snaps');
  return p;
}

/**
 * 받은 패킷이 사람이 낼 수 있는 높이 움직임인가 (너무 높이 뜨기 · 공중에 떠 있기가 없다).
 * 가로 순간 이동은 다시 돌리면서 본다 (replayMatch: 서브 무렵에는 상대 기기가 제자리로 돌아갔다 되돌아오기도 해서 거기서만 봐준다)
 */
export function checkMoves(rows: readonly PacketRow[]) {
  let prevTick = -1;
  let air = 0;
  let low = 0;
  for (const r of rows) {
    const y = Math.min(GROUND_Y, r[3] / Q);
    if (y < GROUND_Y - RISE_MAX) throw new VerifyError('bad move');
    if (prevTick >= 0) {
      const dt = Math.min(2, Math.max(0, r[1] - prevTick));
      air = y < GROUND_Y - REST_H ? air + dt : 0;
      low = y < GROUND_Y - LOW_H ? low + dt : 0;
      if (air > AIR_MAX || low > LOW_MAX) throw new VerifyError('bad move');
    }
    prevTick = r[1];
  }
}


const sameRow = (a: readonly number[], b: readonly number[]) => a.length === b.length && a.every((v, i) => v === b[i]);

/**
 * 방장 기록으로 경기를 처음부터 다시 돌린다. guest 가 있으면 방장이 쓴 패킷을 상대가 보낸 것과 맞춰 보고,
 * 상대가 받은 스냅샷과 그 틱의 계산이 같은지 본다. 끝까지(3점) 간 경기만 결과가 있다 → 아니면 VerifyError.
 */
export function replayMatch(seed: number, hostRaw: unknown, guestRaw: unknown | null): Outcome {
  const host = checkPart(hostRaw);
  if (host.side !== 0) throw new VerifyError('bad part');
  const guest = guestRaw == null ? null : checkPart(guestRaw);
  if (guest && guest.side !== 1) throw new VerifyError('bad part');
  if (host.take != null || host.left != null) throw new VerifyError('not normal');
  if (guest && (guest.left != null || guest.take != null)) throw new VerifyError('not normal');
  return run(seed, host, guest, false);
}

/**
 * 상대가 사라져(앱을 끔 등) 방장 기기의 AI 가 이어받은 경기: 방장 기록을 이어받은 틱(take)까지만 다시 돌려 그때의 점수를 낸다
 * (그 뒤 AI 가 한 것은 세지 않는다). 그 전에 경기가 끝났거나 기록이 맞지 않으면 VerifyError.
 */
export function replayHostUntilTake(seed: number, hostRaw: unknown): Outcome {
  const host = checkPart(hostRaw);
  if (host.side !== 0 || host.take == null || host.left != null) throw new VerifyError('not takeover');
  if (host.take > host.end) throw new VerifyError('bad part');
  const cut: HostPart = {
    ...host,
    end: host.take,
    inp: host.inp.filter((_, i, a) => a[i - (i % 2)] < host.take!),
    sw: host.sw.filter((_, i, a) => a[i - (i % 2)] < host.take!),
  };
  return run(seed, cut, null, true);
}

/** 다시 돌리기 본체. partial: 끝(end)까지 경기가 끝나지 않아도 된다 (그때 점수) */
function run(seed: number, host: HostPart, guest: GuestPart | null, partial: boolean): Outcome {

  // 쓸 패킷: 상대가 올렸으면 상대 것 (방장이 쓴 것과 같아야 한다)
  const pk = new Map<number, PacketRow>();
  for (const r of (guest ?? host).pk) pk.set(r[0], r);
  if (guest) for (const r of host.pk) if (!pk.has(r[0]) || !sameRow(pk.get(r[0])!, r)) throw new VerifyError('packet mismatch');
  checkMoves(guest ? guest.pk : host.pk);

  const { inp, sw, end } = host;
  for (let i = 2; i < inp.length; i += 2) if (inp[i] <= inp[i - 2]) throw new VerifyError('bad log');
  for (let i = 0; i < inp.length; i += 2) if (inp[i] >= end || inp[i + 1] > 7) throw new VerifyError('bad log');
  for (let i = 0; i < sw.length; i += 2) {
    if (sw[i] >= end || !pk.has(sw[i + 1])) throw new VerifyError('bad log');
    if (i > 0 && (sw[i] <= sw[i - 2] || sw[i + 1] <= sw[i - 1])) throw new VerifyError('bad log');
  }
  const sn = guest?.sn ?? [];
  for (let i = 5; i < sn.length; i += 5) if (sn[i] <= sn[i - 5]) throw new VerifyError('bad snaps');
  for (let i = 0; i < sn.length; i += 5) if (sn[i] > end || sn[i + 3] > 3 || sn[i + 4] > 3) throw new VerifyError('bad snaps');

  const s = createState(seed);
  let j = 0;
  const sample = (st: SimState) => {
    for (; j < sn.length && sn[j] === st.tick; j += 5) {
      if (Math.round(st.ball.x * Q) !== sn[j + 1] || Math.round(st.ball.y * Q) !== sn[j + 2] || st.score[0] !== sn[j + 3] || st.score[1] !== sn[j + 4]) {
        throw new VerifyError('snapshot mismatch');
      }
    }
  };
  sample(s);
  let ii = 0;
  let si = 0;
  let hin: Input = NO_INPUT;
  let remote: { k: PlayerPacket } | null = null;
  for (let t = 0; t < end; t++) {
    if (ii < inp.length && inp[ii] === t) {
      hin = bitsIn(inp[ii + 1]);
      ii += 2;
    }
    if (si < sw.length && sw[si] === t) {
      const k = decodePacket(pk.get(sw[si + 1])!);
      remote = { k };
      si += 2;
    }
    let rin: Input = NO_INPUT;
    if (remote) {
      const k = remote.k;
      if (t - k.tick > STALE_MAX || k.tick - t > AHEAD_MAX) throw new VerifyError('stale packet');
      setPlayer(s, 1, extrapolatePlayer(k, 1, t));
      rin = k.in;
    }
    step(s, [hin, rin]);
    sample(s);
    if (s.phase === 'over' && t + 1 !== end) throw new VerifyError('bad end');
  }
  if (partial) {
    if (s.phase === 'over') throw new VerifyError('bad end');
    return { winner: (s.score[0] >= s.score[1] ? 0 : 1) as Side, score: [s.score[0], s.score[1]], ticks: end };
  }
  if (s.phase !== 'over' || s.winner === -1) throw new VerifyError('not over');
  if (j < sn.length) throw new VerifyError('snapshot mismatch');
  if (guest && (sn.length === 0 || sn[sn.length - 5] < end - END_SAMPLE_GAP)) throw new VerifyError('too few snapshots');
  return { winner: s.winner, score: [s.score[0], s.score[1]], ticks: end };
}

// ---------- AI 대전 (188_volleyball_ai_verify.sql) ----------

/** AI 대전에서 AI 의 난수 씨앗 (match/game.ts Match 가 같은 것을 쓴다) */
export const aiSeedOf = (seed: number) => (seed ^ 0x9e3779b9) >>> 0;

/**
 * AI 대전 기록: 나는 왼쪽(0), AI 는 오른쪽(1). 서버가 판을 열 때 정한 씨앗과 내 조작이 바뀐 틱들만 있으면
 * 공 · AI · 점수가 모두 다시 나온다 (AI 의 난수도 그 씨앗에서 나온다: aiSeedOf).
 */
export interface AiPart {
  /** 규칙 판본 (VOLLEY_RULES) */
  v: number;
  mode: 'ai';
  /** 내 기기가 계산한 틱 수 */
  end: number;
  /** 내 조작이 바뀐 틱과 3비트: [틱, 비트, …] (틱이 늘어나는 순서) */
  inp: number[];
  /** 내가 [나가기]로 나간 틱 (나간 경기는 다시 돌려 보지 않고 패배로만 기록한다) */
  left?: number;
}

/** AI 대전 기록의 모양 검사 (이상하면 VerifyError) */
export function checkAiPart(raw: unknown): AiPart {
  const p = raw as AiPart | null;
  if (!p || typeof p !== 'object' || p.mode !== 'ai') throw new VerifyError('bad part');
  if (p.v !== VOLLEY_RULES) throw new VerifyError('old rules');
  if (!isInt(p.end, 0, MAX_TICKS)) throw new VerifyError('bad part');
  if (p.left !== undefined && p.left !== null && !isInt(p.left, 0, MAX_TICKS)) throw new VerifyError('bad part');
  const inp = p.inp;
  if (!Array.isArray(inp) || inp.length % 2 !== 0 || inp.length > MAX_ROWS * 2) throw new VerifyError('bad log');
  for (let i = 0; i < inp.length; i += 2) {
    if (!isInt(inp[i], 0, p.end - 1) || !isInt(inp[i + 1], 0, 7)) throw new VerifyError('bad log');
    if (i > 0 && inp[i] <= inp[i - 2]) throw new VerifyError('bad log');
  }
  return p;
}

/** AI 대전을 처음부터 다시 돌린다. 끝(3점)까지, 기록의 끝 틱에서 정확히 끝난 경기만 결과가 있다 → 아니면 VerifyError */
export function replayAi(seed: number, raw: unknown): Outcome {
  const p = checkAiPart(raw);
  if (p.left != null) throw new VerifyError('not normal');
  const s = createState(seed);
  const ai = makeAi(1, aiSeedOf(seed));
  const { inp, end } = p;
  let ii = 0;
  let me: Input = NO_INPUT;
  for (let t = 0; t < end; t++) {
    if (ii < inp.length && inp[ii] === t) {
      me = bitsIn(inp[ii + 1]);
      ii += 2;
    }
    step(s, [me, aiInput(ai, s)]);
    if (s.phase === 'over' && t + 1 !== end) throw new VerifyError('bad end');
  }
  if (s.phase !== 'over' || s.winner === -1) throw new VerifyError('not over');
  return { winner: s.winner, score: [s.score[0], s.score[1]], ticks: end };
}
