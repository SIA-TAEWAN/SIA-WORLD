/** 시아보글 tests/channel.test.ts 를 그대로 옮김: Presence 올리기 박자 (Supabase 한도) */
import { describe, expect, it } from 'vitest';
import { TRACK, TrackPacer } from '../src/net/channel.ts';

/** 가짜 시계 + 타이머 */
function rig() {
  let now = 0;
  const sent: { at: number; json: string }[] = [];
  let timers: { at: number; fn: () => void }[] = [];
  const pacer = new TrackPacer(
    (json) => sent.push({ at: now, json }),
    () => now,
    (fn, ms) => { const t = { at: now + ms, fn }; timers.push(t); return t as unknown as ReturnType<typeof setTimeout>; },
  );
  const advance = (ms: number) => {
    const end = now + ms;
    for (;;) {
      const t = timers.filter((x) => x.at <= end).sort((a, b) => a.at - b.at)[0];
      if (!t) break;
      timers = timers.filter((x) => x !== t);
      now = t.at;
      t.fn();
    }
    now = end;
  };
  return { pacer, sent, advance, now: () => now };
}

/** 어느 30초 구간에도 서버 한도(10번째에 닫힘)보다 넉넉히 적게 */
function worst30(sent: { at: number }[]) {
  let worst = 0;
  for (const a of sent) worst = Math.max(worst, sent.filter((b) => b.at >= a.at && b.at < a.at + 30000).length);
  return worst;
}

describe('내 정보 올리기 박자 (TrackPacer)', () => {
  it('마구 바꿔도 서버 한도 안: 한꺼번에는 burst 번, 그 뒤로는 every 마다 한 번', () => {
    const r = rig();
    for (let i = 0; i < 600; i++) { r.pacer.want(`{"i":${i}}`); r.advance(100); }
    r.advance(TRACK.every * 2);
    expect(r.sent.filter((s) => s.at < 1000).length).toBe(TRACK.burst);
    expect(worst30(r.sent)).toBeLessThanOrEqual(6);
    // 마지막 정보는 꼭 올라간다
    expect(r.sent[r.sent.length - 1].json).toBe('{"i":599}');
  });

  it('밀린 것은 가장 새 것 하나만 · 같은 내용은 다시 올리지 않는다', () => {
    const r = rig();
    for (const j of ['a', 'b', 'c', 'd', 'e', 'f']) r.pacer.want(j);
    expect(r.sent.map((s) => s.json)).toEqual(['a', 'b', 'c']);
    r.advance(TRACK.every + 100);
    expect(r.sent.map((s) => s.json)).toEqual(['a', 'b', 'c', 'f']);
    r.pacer.want('f');
    r.advance(TRACK.every * 3);
    expect(r.sent.length).toBe(4);
    // 다시 연결됐을 때는 같은 내용도 다시
    r.pacer.want('f', true);
    expect(r.sent.length).toBe(5);
  });

  it('밀렸다가 원래 내용으로 돌아오면 올리지 않는다 · 쉬면 다시 바로 올린다', () => {
    const r = rig();
    for (const j of ['a', 'b', 'c', 'x', 'c']) r.pacer.want(j);
    r.advance(TRACK.every * 2);
    expect(r.sent.map((s) => s.json)).toEqual(['a', 'b', 'c']);
    r.advance(TRACK.every * 5);
    const t = r.now();
    for (const j of ['p', 'q', 'r']) r.pacer.want(j);
    expect(r.sent.filter((s) => s.at === t).length).toBe(3);
  });
});
