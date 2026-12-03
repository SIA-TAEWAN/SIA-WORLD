/**
 * 대화: 이모티콘과 정해진 짧은 문구만 (자유 채팅 없음 — PRD). 시아보글 duo/emote.ts 를 옮김 (문구만 던전용):
 * 통신에는 번호만 보내고 { t: 'emo', from, i }, 받는 쪽은 상대가 보낸 것만 · 간격 제한으로 받는다.
 */
export const EMOTES = ['👍', '😂', '😱', '❤️', '여기!', '고마워', '치유할게', '상자 따 줘', '이 길로 가자', '한 판 더!'] as const;
export const EMOTE_GAP_MS = 1200;
export const EMOTE_SHOW_MS = 2500;
export const EMOTE_RECV_GAP_MS = 800;

export function emoteText(i: unknown): string | null {
  return typeof i === 'number' && Number.isInteger(i) && i >= 0 && i < EMOTES.length ? EMOTES[i] : null;
}

/** 받은 메시지가 from(상대)이 보낸 이모티콘이면 번호, 아니면 -1 */
export function readEmote(m: unknown, from: string | undefined): number {
  const v = m as { t?: unknown; from?: unknown; i?: unknown } | null;
  if (!v || v.t !== 'emo' || !from || v.from !== from) return -1;
  return emoteText(v.i) === null ? -1 : (v.i as number);
}

export class EmoteGate {
  private last = -Infinity;
  constructor(private readonly gapMs = EMOTE_GAP_MS) {}
  pass(now: number): boolean {
    if (this.leftMs(now) > 0) return false;
    this.last = now;
    return true;
  }
  leftMs(now: number) { return now < this.last ? 0 : Math.max(0, this.last + this.gapMs - now); }
}

export const emoteChips = () => EMOTES.map((t, i) => `<button type="button" class="emo-chip" data-emo="${i}" tabindex="-1">${t}</button>`).join('');
