/**
 * 빠른 대전 결과 화면의 실력 점수 줄 — 글만 만든다 (화면에 넣는 것은 ui/quick.ts 의 fillRate).
 * 점수는 서버가 판을 전적에 넣는 그때 정한다 (SQL _tank_rate). 여기서는 받은 값을 보여 줄 뿐이다.
 */
import { RATED_PAIR_DAY, tierOf } from '../game/rating';
import type { MatchFinish, Rated } from '../net/backend';

/** 결과를 받지 못한 까닭: nolog = 앞 기록 없이 이어 온 기기라 보내지 못한다 · failed = 서버에 닿지 않았다 · rejected = 서버가 거절했다 (너무 짧은 판 등) */
export type RateFault = 'nolog' | 'failed' | 'rejected';
const FAULT_TEXT: Record<RateFault, string> = {
  nolog: '이 기기는 결과를 올리지 못해요 — 상대 기기가 올리면 그때 실력 점수가 바뀌어요',
  failed: '결과를 올리지 못했어요 — 상대 기기가 올리면 그때 실력 점수가 바뀌어요',
  rejected: '이 판은 기록되지 않아 실력 점수가 그대로예요',
};
const note = (text: string) => `<p class="rate note">⚡ ${text}</p>`;

/** rated = 서버가 판을 기록하며 정한 내 점수 변화 (아직이면 null) */
export function rateHtml(rated: Rated | null, draw: boolean, pending: boolean): string {
  if (rated && 'after' in rated) {
    const d = rated.after - rated.before;
    return `<p class="rate ${d > 0 ? 'up' : d < 0 ? 'down' : 'same'}">⚡ 실력 점수 ${rated.before} → <b>${rated.after}</b> <em>${d > 0 ? '+' : d < 0 ? '' : '±'}${d}</em> <small>${tierOf(rated.after).name}</small></p>`;
  }
  const why = draw ? '무승부는 실력 점수가 그대로예요'
    : rated && rated.skip === 'pair' ? `같은 상대와는 하루 ${RATED_PAIR_DAY}판까지만 실력 점수에 들어가요`
      : rated ? '이 판은 실력 점수에 들어가지 않았어요'
        : pending ? '실력 점수는 이 판이 기록될 때 바뀌어요' : '';
  return why ? note(why) : '';
}

/** 결과 화면의 점수 줄: res = 서버의 답, 또는 받지 못한 까닭 */
export function rateLine(res: MatchFinish | RateFault, draw: boolean): string {
  if (typeof res === 'string') return note(FAULT_TEXT[res]);
  if (res.disputed) return note('기기마다 결과가 달라 이 판은 실력 점수에 들어가지 않았어요');
  return rateHtml(res.rated ?? null, draw, res.pending);
}
