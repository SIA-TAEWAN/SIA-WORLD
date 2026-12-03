/**
 * volleyball-finish 가 두 기기의 몫으로 결과를 정하는 규칙 (Edge Function 과 테스트 · PGlite 확인이 같이 쓴다).
 *   1) 한쪽이 스스로 나갔다(몫에 left) → 나간 사람 패, 남은 사람 승 (AI와 혼자 하던 중에 나간 것이면 나간 사람 패만)
 *   2) 두 몫이 모였다 → replayMatch 로 방장 계산을 처음부터 다시 돌려 그 점수 · 승자. 어긋나면 무효(void)
 *   3) 방장 몫만 있고 다시 돌린 결과가 방장의 패배 → 그 결과 (진 쪽은 거짓으로 질 까닭이 없다)
 *   그 밖에는 null (상대 몫을 기다린다)
 * AI 대전(decideAi, 188): 내가 나갔으면 패배, 아니면 replayAi 로 다시 돌린 승패.
 */
import { STEP_MS } from './constants.ts';
import { VerifyError, replayAi, replayMatch, type AiPart, type Part } from './verify.ts';

/** 방장 기록의 틱 수는 경기가 시작된 뒤 흐른 시간보다 이만큼(10초)까지만 많을 수 있다 */
export const TICK_SLACK = 600;

export type Decision = { kind: 'normal' | 'forfeit' | 'forfeit_solo' | 'void'; left: number; right: number; winner: number | null; leaver: number | null; why?: string } | null;

/** 두 몫으로 결과를 정한다 (정할 수 없으면 null: 상대 몫을 기다린다) */
export function decide(seed: number, liveMs: number, host: Part | null, guest: Part | null, nowMs: number): Decision {
  // 1) 스스로 나간 사람 (방장 먼저: 둘 다 나갔다고 하면 먼저 정해진 쪽)
  for (const p of [host, guest]) {
    if (p?.left == null) continue;
    const sc = p.sc ?? [0, 0];
    return { kind: p.oppWins === false ? 'forfeit_solo' : 'forfeit', left: Math.min(sc[0], 3), right: Math.min(sc[1], 3), winner: null, leaver: p.side };
  }
  if (!host) return null;
  // 방장 기록이 경기가 시작된 뒤 흐른 시간보다 길 수는 없다
  if (Number.isFinite(liveMs) && host.end > ((nowMs - liveMs) / STEP_MS) + TICK_SLACK) return { kind: 'void', left: 0, right: 0, winner: null, leaver: null, why: 'too long' };
  if (guest) {
    // AI가 이어받았는데(어느 쪽이든) 아무도 나갔다고 하지 않는다: 누가 나갔는지 모른다
    if (host.take != null || guest.take != null) return { kind: 'void', left: 0, right: 0, winner: null, leaver: null, why: 'takeover' };
    try {
      const o = replayMatch(seed, host, guest);
      return { kind: 'normal', left: o.score[0], right: o.score[1], winner: o.winner, leaver: null };
    } catch (e) {
      if (e instanceof VerifyError) return { kind: 'void', left: 0, right: 0, winner: null, leaver: null, why: e.message };
      throw e;
    }
  }
  if (host.take != null) return null;
  // 3) 방장 몫만: 방장이 진 결과면 기록
  try {
    const o = replayMatch(seed, host, null);
    if (o.winner === 1) return { kind: 'normal', left: o.score[0], right: o.score[1], winner: o.winner, leaver: null };
  } catch (e) {
    if (!(e instanceof VerifyError)) throw e;
  }
  return null;
}

/**
 * AI 대전 (188): 내가 나간 경기(left)는 다시 돌려 보지 않고 패배. 아니면 replayAi 로 다시 돌려 그 승패.
 * 기록이 판을 연 뒤 흐른 시간보다 길거나 다시 돌린 것이 맞지 않으면 { reject } (기록하지 않는다: 판은 열린 채로 남아
 * 다음 판을 시작할 때 서버가 패배로 마감한다 — 아무것도 올리지 않고 떠난 판과 같다)
 */
export function decideAi(seed: number, startedMs: number, part: AiPart, nowMs: number): { won: boolean } | { reject: string } {
  if (part.left != null) return { won: false };
  if (!Number.isFinite(startedMs) || part.end > (nowMs - startedMs) / STEP_MS + TICK_SLACK) return { reject: 'too long' };
  try {
    return { won: replayAi(seed, part).winner === 0 };
  } catch (e) {
    if (e instanceof VerifyError) return { reject: e.message };
    throw e;
  }
}
