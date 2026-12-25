/**
 * volleyball-finish 가 두 기기의 몫으로 결과를 정하는 규칙 (Edge Function 과 테스트 · PGlite 확인이 같이 쓴다).
 *   1) 한쪽이 스스로 나갔다(몫에 left) → 나간 사람 패, 남은 사람 승 (AI와 혼자 하던 중에 나간 것이면 나간 사람 패만)
 *   2) 두 몫이 모였다 → replayMatch 로 방장 계산을 처음부터 다시 돌려 그 점수 · 승자. 어긋나면 무효(void)
 *      한쪽 몫에 take(이어받음)가 적혀 있으면 (보안 점검 12-25):
 *        · 그 몫에 take 틱 '뒤에도' 상대 기기가 살아 있었다는 흔적이 있으면(상대 몫: take 뒤에 받은 스냅샷, 방장 몫: take 뒤에 갈아 끼운
 *          상대 패킷 — liveAfterTake) 이어받은 것이 아니다: take 를 빼고 끝까지 다시 돌려 모두 맞으면 정상 경기.
 *          끝난 경기의 몫에 (마지막 흔적보다 앞선) take 만 적어서는 무효가 되지 않는다. 다만 take 를 마지막 흔적 뒤로 적으면 진짜 이어받기와 가를 수 없어 전처럼 무효다 — 그 무효는 pvp_disputes 에 사람별로 센다 (막지 못한 한계).
 *        · 그런 흔적이 없으면(진짜 이어받은 몫의 모양: 마지막 스냅샷 · 패킷 틱 ≤ take) 전과 똑같이 무효 'takeover' — 다시 돌려 보지 않는다.
 *          이어받은 기기의 take 가 '상대가 끝 무렵 사라졌다'는 하나뿐인 증거라, 그것을 빼고 상대의 기록만으로 승패를 내면
 *          끝 무렵 스냅샷을 끊고 지어낸 기록(스냅샷 표본 간격 90틱 안에서 끝나는)을 올린 쪽이 이긴다
 *   3) 방장 몫만 있고 다시 돌린 결과가 방장의 패배 → 그 결과 (진 쪽은 거짓으로 질 까닭이 없다)
 *   4) 한쪽 몫만 있고 그 기기의 AI 가 상대 자리를 이어받았다(take: 상대가 앱을 끄는 등 사라짐) →
 *      'forfeit_later': 상대 몫이 FORFEIT_SEC(SQL _volleyball_pvp_const 'forfeit_sec') 안에, 그리고 경기 시작 뒤 'forfeit_min_sec'
 *      (한 경기 최대 길이 — 상대가 아직 경기 중일 수 있는 동안에는 기록하지 않는다) 안에 오지 않으면 사라진 사람 패, 남은 사람 승.
 *      점수는 이어받은 때의 것 (방장: 기록을 take 틱까지 다시 돌린 점수, 상대: 마지막으로 받은 스냅샷의 점수 — 스냅샷이 그 전에 끊겼어야 한다).
 *      그 안에 상대 몫이 오면 2)로 (둘 다 이어받았으면 무효)
 *   그 밖에는 null (상대 몫을 기다린다)
 * AI 대전(decideAi, 188): 내가 나갔으면 패배, 아니면 replayAi 로 다시 돌린 승패 + 점수 [나, AI] (끝까지 한 판만 — 하루 미션 통계).
 */
import { STEP_MS } from './constants.ts';
import { VerifyError, replayAi, replayHostUntilTake, replayMatch, type AiPart, type Part } from './verify.ts';

/** 방장 기록의 틱 수는 경기가 시작된 뒤 흐른 시간보다 이만큼(10초)까지만 많을 수 있다 */
export const TICK_SLACK = 600;

export type Decision = { kind: 'normal' | 'forfeit' | 'forfeit_solo' | 'forfeit_later' | 'void'; left: number; right: number; winner: number | null; leaver: number | null; why?: string } | null;

/**
 * take 를 적은 몫에, 그 틱 뒤에도 상대 기기가 살아 있었다는 흔적이 있나 (take 가 없으면 true).
 * 상대 몫: take 뒤에 방장에게서 받은 스냅샷. 방장 몫: take 뒤에 갈아 끼운 상대 패킷.
 * 진짜 이어받은 기기는 상대가 조용해진 뒤에 이어받으므로 그런 것이 없다
 */
function liveAfterTake(p: Part): boolean {
  if (p.take == null) return true;
  const ticks = p.side === 1 ? p.sn : p.sw;
  const step = p.side === 1 ? 5 : 2;
  return ticks.length >= step && ticks[ticks.length - step] > p.take;
}

/** take(이어받음) 칸을 뺀 몫 (끝까지 다시 돌려 볼 때) */
function noTake<T extends Part>(p: T): T {
  const rest = { ...p };
  delete rest.take;
  return rest;
}

/** 두 몫으로 결과를 정한다 (정할 수 없으면 null: 상대 몫을 기다린다) */
export function decide(seed: number, liveMs: number, host: Part | null, guest: Part | null, nowMs: number): Decision {
  // 1) 스스로 나간 사람 (방장 먼저: 둘 다 나갔다고 하면 먼저 정해진 쪽)
  for (const p of [host, guest]) {
    if (p?.left == null) continue;
    const sc = p.sc ?? [0, 0];
    // '상대도 이미 없었다(oppWins false)'는 그 몫이 상대 자리를 이어받았을 때(take)만 믿는다 (전체검사 12-05):
    // 그러지 않으면 지고 있던 쪽이 { left, oppWins: false } 만 보내 상대의 승리를 지울 수 있었다
    const solo = p.oppWins === false && p.take != null;
    return { kind: solo ? 'forfeit_solo' : 'forfeit', left: Math.min(sc[0], 3), right: Math.min(sc[1], 3), winner: null, leaver: p.side };
  }
  if (!host) {
    // 4) 상대 몫만: 방장이 사라져 상대 기기의 AI 가 이어받았다. 받은 스냅샷이 이어받기 전에 끊겼어야 한다
    if (!guest || guest.side !== 1 || guest.take == null) return null;
    if (Number.isFinite(liveMs) && guest.end > ((nowMs - liveMs) / STEP_MS) + TICK_SLACK) return null;
    const sn = guest.sn;
    if (sn.length < 5) return null;
    const last = sn.length - 5;
    if (sn[last] > guest.take || sn[last + 3] >= 3 || sn[last + 4] >= 3) return null;
    return { kind: 'forfeit_later', left: sn[last + 3], right: sn[last + 4], winner: null, leaver: 0 };
  }
  // 방장 기록이 경기가 시작된 뒤 흐른 시간보다 길 수는 없다
  if (Number.isFinite(liveMs) && host.end > ((nowMs - liveMs) / STEP_MS) + TICK_SLACK) return { kind: 'void', left: 0, right: 0, winner: null, leaver: null, why: 'too long' };
  if (guest) {
    const taken = host.take != null || guest.take != null;
    // 진짜 이어받은 몫(take 뒤로 상대의 흔적이 없다): 전과 같이 무효 — 누가 나갔는지 모른다 (맨 위 2)
    if (!liveAfterTake(host) || !liveAfterTake(guest)) return { kind: 'void', left: 0, right: 0, winner: null, leaver: null, why: 'takeover' };
    // take 뒤에도 상대가 살아 있었던 몫: take 를 빼고 끝까지 다시 돌려 모두 맞으면 정상 경기다
    try {
      const o = replayMatch(seed, taken ? noTake(host) : host, taken ? noTake(guest) : guest);
      return { kind: 'normal', left: o.score[0], right: o.score[1], winner: o.winner, leaver: null };
    } catch (e) {
      // take 를 적었는데 끝까지 맞는 기록도 아니다: 누가 나갔는지 모른다
      if (e instanceof VerifyError) return { kind: 'void', left: 0, right: 0, winner: null, leaver: null, why: taken ? 'takeover' : e.message };
      throw e;
    }
  }
  if (host.take != null) {
    // 4) 방장 몫만: 상대가 사라져 방장 기기의 AI 가 이어받았다. 이어받은 때까지 다시 돌린 점수로
    try {
      const o = replayHostUntilTake(seed, host);
      return { kind: 'forfeit_later', left: o.score[0], right: o.score[1], winner: null, leaver: 1 };
    } catch (e) {
      if (!(e instanceof VerifyError)) throw e;
      return null;
    }
  }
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
export function decideAi(seed: number, startedMs: number, part: AiPart, nowMs: number): { won: boolean; score?: [number, number] } | { reject: string } {
  if (part.left != null) return { won: false };
  if (!Number.isFinite(startedMs) || part.end > (nowMs - startedMs) / STEP_MS + TICK_SLACK) return { reject: 'too long' };
  try {
    const r = replayAi(seed, part);
    return { won: r.winner === 0, score: [r.score[0], r.score[1]] };
  } catch (e) {
    if (e instanceof VerifyError) return { reject: e.message };
    throw e;
  }
}
