// 무충돌 배지 · 누적 · 연속 (src/ui/clean.ts, 화면 · 기기에만 쓰는 값)
import { describe, expect, it } from 'vitest';
import { cleanBadgeHtml, cleanHomeText, cleanKey, cleanStats, isClean, loadMarks, markClear, saveMarks } from '../src/ui/clean.ts';
import { runStats } from '../../../supabase/functions/_shared/traffic/missions.ts';
import { LEVELS } from '../src/rules.ts';

const play = (marks: string, runs: [stage: number, bumps: number][]) => runs.reduce((m, [s, b]) => markClear(m, s, b), marks);

describe('시아트래픽 무충돌', () => {
  it('무충돌 판정은 미션의 perfect 와 같다', () => {
    for (const bumps of [0, 1, 2]) expect(isClean(bumps) ? 1 : 0).toBe(runStats(LEVELS[0], { taps: LEVELS[0].pieces + bumps, bumps }).perfect);
  });
  it('판마다 한 글자: 무충돌 1 · 부딪힘 0 · 모름 -', () => {
    expect(markClear('', 1, 0)).toBe('1');
    expect(markClear('1', 2, 2)).toBe('10');
    expect(markClear('', 4, 0)).toBe('---1');
    expect(markClear('10', 0, 0)).toBe('10');
    expect(markClear('10', 1.5, 0)).toBe('10');
  });
  it('누적과 연속: 부딪히고 깬 판에서 연속이 끊긴다', () => {
    const m = play('', [[1, 0], [2, 0], [3, 1], [4, 0], [5, 0], [6, 0]]);
    expect(m).toBe('110111');
    expect(cleanStats(m, 6)).toEqual({ total: 5, streak: 3 });
    expect(cleanStats(m, 3)).toEqual({ total: 2, streak: 0 });
    expect(cleanStats(m, 2)).toEqual({ total: 2, streak: 2 });
    expect(cleanStats('', 0)).toEqual({ total: 0, streak: 0 });
  });
  it('서버 진행 뒤의 글자는 세지 않고, 같은 판을 다시 깨면 덮어쓴다 (두 번 세지 않는다)', () => {
    let m = play('', [[1, 0], [2, 0], [3, 0]]);
    // 서버가 2 · 3판 기록을 받지 않아 2판부터 다시: 깬 판 수 1
    expect(cleanStats(m, 1)).toEqual({ total: 1, streak: 1 });
    m = markClear(m, 2, 1);
    expect(cleanStats(m, 2)).toEqual({ total: 1, streak: 0 });
    m = markClear(m, 3, 0);
    expect(cleanStats(m, 3)).toEqual({ total: 2, streak: 1 });
    // 진행이 지워져 1판부터 다시 (캐릭터 삭제): 0
    expect(cleanStats(m, 0)).toEqual({ total: 0, streak: 0 });
  });
  it('다른 기기에서 깬 판은 모른다: 누적에 없고 연속도 거기서 끊긴다', () => {
    const m = play('', [[11, 0], [12, 0]]);
    expect(cleanStats(m, 12)).toEqual({ total: 2, streak: 2 });
    // 이 기기가 12판까지만 아는데 서버 진행은 20판
    expect(cleanStats(m, 20)).toEqual({ total: 2, streak: 0 });
  });
  it('결과 창 배지: 무충돌일 때만, 2판 넘게 이어지면 연속도', () => {
    expect(cleanBadgeHtml(1, { total: 3, streak: 0 })).toBe('');
    expect(cleanBadgeHtml(0, { total: 1, streak: 1 })).toBe('<div class="clean"><span class="best">🛡️ 무충돌!</span></div>');
    expect(cleanBadgeHtml(0, { total: 1200, streak: 1200 })).toBe('<div class="clean"><span class="best">🛡️ 무충돌!</span><span>🔥 1,200판 연속</span></div>');
    expect(cleanBadgeHtml(0, null)).toBe('<div class="clean"><span class="best">🛡️ 무충돌!</span></div>');
  });
  it('메인 화면 글', () => {
    expect(cleanHomeText({ total: 0, streak: 0 })).toBe('아직 없어요');
    expect(cleanHomeText({ total: 12, streak: 1 })).toBe('12판');
    expect(cleanHomeText({ total: 12, streak: 3 })).toBe('12판 · 🔥 3판 연속');
  });
  it('기기 저장: 로그인 id 별 열쇠, 깨진 값은 버린다', () => {
    const data = new Map<string, string>();
    const store = { get: (k: string) => data.get(k) ?? null, set: (k: string, v: string) => { data.set(k, v); } };
    expect(cleanKey('u1')).toBe('sia:traffic:clean:u1');
    expect(loadMarks(store, 'u1')).toBe('');
    saveMarks(store, 'u1', '1-0');
    expect(loadMarks(store, 'u1')).toBe('1-0');
    expect(loadMarks(store, 'u2')).toBe('');
    data.set(cleanKey('u2'), '{"total":3}');
    expect(loadMarks(store, 'u2')).toBe('');
    data.set(cleanKey('u2'), '1'.repeat(2001));
    expect(loadMarks(store, 'u2')).toBe('');
  });
});
