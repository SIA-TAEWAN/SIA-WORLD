/**
 * 1:1 보고 확인 (siege-finish 가 쓴다 — 순수 함수, games/siege/tests/pvp.test.ts).
 *
 * 덱 · 필살기는 서버가 판을 열 때 적어 둔 것(siege_matches.decks · skills)만 쓴다 — 기기가 보낸 decks · skills 는 읽지 않는다.
 * 기기는 { kind:'pvp', match, inputs, bans } 를 보낸다 (입력 = 두 기기가 같이 만든 양쪽 입력 목록, 밴 = 기기끼리 정한 금지 칸).
 *   { void: true }  = 이 기기에서 판이 무효 (해시 어긋남 · 시작 못 함)  → SQL 이 'disputed' 로 닫는다
 *   { check: true } = 다시 돌리지 않고 지금 상태만 묻는다 (상대 보고를 기다리는 화면)
 * 두 사람 중 하나가 보낸 보고가 틀리면(입력 목록 · 밴 — 상대 기기가 입력을 쏟아부어 6000개를 넘긴 판도 여기) 그 사람의 무효로 남긴다:
 *   보고가 그냥 버려지면 상대가 혼자 보낸 '내가 이겼다' 가 기다렸다 기록되기 때문이다.
 * 다시 돌린 결과를 SQL siege_pvp_report_verified 가 받아 두 사람 보고를 맞춰 본다 (20261224234203_siege_pvp_two_reports.sql):
 *   진 사람의 보고 · 두 사람이 같은 결과 → 기록, 이긴 사람만 → 기다림, 다르면 → disputed.
 */
import { HERO, SIEGE_RULES, SIEGE_RULES_COMPAT, isSkill, type SkillId } from './data.ts';
import { ConfigError } from './sim.ts';
import { ReplayError, replay, type ReplayOutput } from './replay.ts';
import { missionStats, type MissionStats } from './missions.ts';

/** siege_matches 에서 읽은 판 */
export interface PvpMatchRow {
  host: string;
  guest: string;
  seed: number | string;
  rules: number;
  status: string;
  joined_at: string | null;
  mode: string;
  decks: unknown;
  skills: unknown;
}

/** 기록에 남길 결과 (영웅별 통계는 뺀다) */
export const slimResult = (r: ReplayOutput) => ({
  winner: r.winner, ticks: r.ticks, stars: r.stars, castle: r.castle, mvp: r.mvp, foesSeen: r.foesSeen,
  bossKilled: r.bossKilled, overtime: r.overtime, quitBy: r.quitBy ?? null, hash: r.hash, wave: r.wave ?? null,
});

export type PvpCheck =
  /** void = 두 사람 중 하나가 보낸 보고가 틀렸다 (입력 · 밴) → siege-finish 가 그 사람의 무효로 남긴다 (상대의 '내가 이겼다' 만으로 기록되지 않게) */
  | { ok: false; error: string; status: number; void?: boolean }
  /** 다시 돌리지 않는다: 끝난 판 · 상태만 묻기 */
  | { ok: true; kind: 'status' }
  | { ok: true; kind: 'void' }
  | {
      ok: true; kind: 'report';
      result: ReturnType<typeof slimResult>;
      /** 보낸 사람 쪽에서 본 결과 */
      claim: 'win' | 'lose' | 'draw';
      stats: [MissionStats, MissionStats];
      bans: [number, number];
      /** 다시 보기용 (빠른 대전만) */
      inputs: unknown;
    };

/** 서로 다른 아는 영웅 6명 */
export const isDeck = (d: unknown): d is string[] =>
  Array.isArray(d) && d.length === 6 && d.every((h) => typeof h === 'string' && !!HERO[h]) && new Set(d).size === 6;
/** 밴 칸: -1(없음) 또는 0..5 */
const isBan = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= -1 && v <= 5;

export function checkPvpReport(m: PvpMatchRow | null | undefined, userId: string, body: unknown): PvpCheck {
  const b = (body ?? {}) as Record<string, unknown>;
  if (!m) return { ok: false, error: 'no match', status: 404 };
  const side = userId === m.host ? 0 : userId === m.guest ? 1 : -1;
  if (side < 0) return { ok: false, error: 'not player', status: 403 };
  if (!m.joined_at) return { ok: false, error: 'not joined', status: 409 };
  // 이미 닫힌 판 (기록 · 어긋남): 다시 돌리지 않고 저장된 것을 받는다
  if (m.status !== 'playing' || b.check === true) return { ok: true, kind: 'status' };
  if (b.void === true) return { ok: true, kind: 'void' };
  // 덱 · 필살기는 서버가 적어 둔 것. 없는 판 = 옛 방식으로 연 판 (기기가 덱을 보내던 때) → 기록하지 않는다
  const dk = m.decks, sk = m.skills;
  if (!Array.isArray(dk) || dk.length !== 2 || !isDeck(dk[0]) || !isDeck(dk[1])
    || !Array.isArray(sk) || sk.length !== 2 || !isSkill(sk[0]) || !isSkill(sk[1])) return { ok: false, error: 'old rules', status: 409 };
  const bn = b.bans ?? [-1, -1];
  if (!Array.isArray(bn) || bn.length !== 2 || !isBan(bn[0]) || !isBan(bn[1])) return { ok: false, error: 'bad ban', status: 400, void: true };
  // 밴은 빠른 대전만
  if (m.mode !== 'quick' && (bn[0] >= 0 || bn[1] >= 0)) return { ok: false, error: 'bad ban', status: 400, void: true };
  const plain = sk[0] === 'drum' && sk[1] === 'drum' && bn[0] < 0 && bn[1] < 0;
  if (m.rules !== SIEGE_RULES && !(SIEGE_RULES_COMPAT.includes(m.rules) && plain)) return { ok: false, error: 'old rules', status: 409 };
  let out: ReplayOutput;
  try {
    out = replay({ mode: 'pvp', seed: Number(m.seed), decks: [dk[0], dk[1]], skills: [sk[0] as SkillId, sk[1] as SkillId], bans: [bn[0], bn[1]] }, b.inputs);
  } catch (e) {
    if (e instanceof ReplayError) return { ok: false, error: e.code, status: 400, void: true };
    if (e instanceof ConfigError) return { ok: false, error: e.message, status: 400, void: true };
    throw e;
  }
  return {
    ok: true, kind: 'report', result: slimResult(out),
    claim: out.winner === -1 ? 'draw' : out.winner === side ? 'win' : 'lose',
    // 하루 미션: 양쪽(0편 방장 · 1편 손님) 통계 — SQL 이 판을 기록할 때만 두 사람에게 더한다
    stats: [missionStats(out, 0, 'pvp'), missionStats(out, 1, 'pvp')],
    bans: [bn[0], bn[1]],
    inputs: m.mode === 'quick' ? b.inputs : null,
  };
}
