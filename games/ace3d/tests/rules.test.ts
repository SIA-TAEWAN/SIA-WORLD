import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { MISSION, MUL, rankOf, scoreOf } from '../src/rules.ts';

const dir = join(__dirname, '../../../supabase/migrations');
/** 그 함수를 마지막으로 정의한 마이그레이션의 글 */
const latest = (fn: string) => {
  const f = readdirSync(dir).filter((x) => x.endsWith('.sql')).sort().map((x) => readFileSync(join(dir, x), 'utf8')).filter((t) => t.includes(`function public.${fn}(`)).at(-1)!;
  return f.slice(f.lastIndexOf(`create or replace function public.${fn}(`)).split('$$')[1];
};

describe('점수', () => {
  const r = { won: true, time: 100, kills: 9, base: 4500, hp: 50 };
  it('남은 시간 · 기체 · 난이도', () => {
    expect(scoreOf(0, 1, r)).toBe(4500 + 200 * 15 + 1000);
    expect(scoreOf(0, 0, r)).toBe(5950);
    expect(scoreOf(0, 2, r)).toBe(11900);
  });
  it('진 판은 0', () => expect(scoreOf(0, 1, { ...r, won: false })).toBe(0));
  it('등급은 점수가 높을수록 좋다', () => {
    const order = 'CBAS';
    let last = 0;
    for (let s = 0; s < 12000; s += 100) {
      const k = order.indexOf(rankOf(0, 1, s));
      expect(k).toBeGreaterThanOrEqual(last);
      last = k;
    }
    expect(last).toBe(3);
  });
});

describe('SQL 과 같은 숫자', () => {
  it('_ace3d_missions', () => {
    const rows = [...latest('_ace3d_missions').matchAll(/\(([\d, ]+)\)/g)].map((m) => m[1].split(',').map(Number));
    expect(rows).toEqual(MISSION.map((m, i) => [i, m.limit, m.kills, m.baseMin, m.baseMax, m.winKills, m.top]));
  });
  it('_ace3d_score', () => {
    const q = latest('_ace3d_score');
    expect(q).toContain('(p_lim - p_time) * 15 + p_hp * 20');
    expect(JSON.parse(q.match(/array(\[[\d, ]+\])/)![1])).toEqual(MUL.map((m) => Math.round(m * 10)));
  });
});
