// 빠른 대전의 SQL 숫자 = 기기의 숫자. CI 는 PGlite 검사(scripts/pg-check.ts)를 돌리지 않으므로, 마이그레이션 글을 읽어 견준다
// (함수가 하는 일은 pg-check 가 본다 — 여기는 두 벌로 적힌 숫자가 어긋난 채 배포되지 않게 하는 것만)
import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { PVP_VOID_MS, WAR_RULES } from '../src/rules.ts';
import { PVP_PROTO, ROOM_VERSION } from '../src/net/rooms.ts';
import { QUICK_MEET_MS, QUICK_POLL_MS } from '../src/net/quick.ts';
import { QUICK_GC_MS, QUICK_HOLD_MS, QUICK_KEEP_MS, QUICK_MAX_FAILS, QUICK_STALE_MS } from '../../../supabase/functions/_shared/quick.ts';
import { PAIR_WIDEN_MS, PAIR_WINDOW, RATED_PAIR_DAY, RATING_K, RATING_START, RATING_TIERS } from '../../../supabase/functions/_shared/rating.ts';

const MIG = new URL('../../../supabase/migrations/', import.meta.url);
const files = readdirSync(MIG).filter((f) => /^\d+_.*\.sql$/.test(f)).sort();
/** 함수의 마지막 정의 (파일 이름 순서 = 적용 순서) */
function lastDef(fn: string): string {
  let body = '';
  for (const f of files) {
    const t = readFileSync(new URL(f, MIG), 'utf8');
    const m = [...t.matchAll(new RegExp(`create (or replace )?function public\\.${fn}\\(`, 'g'))].pop();
    if (m) body = t.slice(m.index, t.indexOf('$$;', m.index));
  }
  expect(body, `${fn} 의 정의가 없다`).not.toBe('');
  return body;
}
/** 정의 안의 '{…}'::jsonb */
const json = (fn: string) => JSON.parse(/'(\{[\s\S]*\})'::jsonb/.exec(lastDef(fn))![1]);
/** 정의 안의  when '<이름>' then <숫자> */
const num = (fn: string, name: string) => Number(new RegExp(`when '${name}' then (\\d+)`).exec(lastDef(fn))?.[1]);

describe('빠른 대전: SQL 의 숫자 = 기기의 숫자', () => {
  it('판본: 서버가 받는 판본이 이 빌드의 ROOM_VERSION 이다 (어긋나면 모든 사람의 찾기가 old rules 로 끝난다)', () => {
    expect(json('_war_const').rules).toBe(WAR_RULES);
    expect(num('_war_pvp_const', 'proto')).toBe(PVP_PROTO);
    expect(json('_war_const').rules * 100 + num('_war_pvp_const', 'proto')).toBe(ROOM_VERSION);
    expect(lastDef('war_quick')).toMatch(/p_ver is distinct from \(public\._war_const\(\)->>'rules'\)::int \* 100 \+ public\._war_pvp_const\('proto'\) then raise exception 'old rules'/);
  });

  it('판 접기 · 들어오는 시간', () => {
    expect(num('_war_pvp_const', 'void_sec') * 1000).toBe(PVP_VOID_MS);
    // 만나는 시간보다 길고 방 판의 들어오기(join_min)보다 짧다
    expect(num('_war_pvp_const', 'quick_join_sec') * 1000).toBeGreaterThan(QUICK_MEET_MS);
    expect(num('_war_pvp_const', 'quick_join_sec')).toBeLessThan(num('_war_pvp_const', 'join_min') * 60);
  });

  it('줄: 살아 있는 동안 · 잇는 동안 · 붙드는 동안 · 치우는 때 · 못 만난 횟수 · 점수 차', () => {
    expect(json('_quick_const')).toEqual({
      staleMs: QUICK_STALE_MS, keepMs: QUICK_KEEP_MS, meetMs: QUICK_HOLD_MS, gcMin: QUICK_GC_MS / 60_000, maxFails: QUICK_MAX_FAILS,
      window: PAIR_WINDOW.map((w) => (Number.isFinite(w) ? w : null)), widenMs: PAIR_WIDEN_MS,
    });
    expect(QUICK_POLL_MS * 3).toBeLessThan(QUICK_STALE_MS);
    expect(QUICK_MEET_MS + QUICK_POLL_MS * 2).toBeLessThan(QUICK_HOLD_MS);
  });

  it('실력 점수: 처음 점수 · 움직이는 폭 · 하루 판 수 · 등급', () => {
    expect(json('_rating_const')).toEqual({ start: RATING_START, k: RATING_K, pairPerDay: RATED_PAIR_DAY, tiers: RATING_TIERS });
  });
});
