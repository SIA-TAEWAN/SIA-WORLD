/** 153_bubble.sql (함수마다 마지막 정의) 의 상수 · 목록이 규칙 코드 · 공용 모듈과 같은지 (서버는 읽기만) */
import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { BUBBLE_RULES, CAT_NEED, LIMITS, REGION1_TITLE, REGION_CHAR, REGIONS, START_CHAR } from '../src/rules.ts';

const MIG = new URL('../../../supabase/migrations/', import.meta.url);
const files = readdirSync(MIG).filter((f) => /^\d{3}_.*\.sql$/.test(f)).sort();
const read = (f: string) => readFileSync(new URL(f, MIG), 'utf8').replace(/\r\n/g, '\n');
const root = (f: string) => readFileSync(new URL(`../../../${f}`, import.meta.url), 'utf8');
/** 함수의 마지막 정의 (가장 큰 번호 마이그레이션) */
function lastDef(fn: string): { body: string; from: string } {
  let body = '';
  let from = '';
  for (const f of files) {
    const t = read(f);
    const m = [...t.matchAll(new RegExp(`create (or replace )?function public\\.${fn}\\(`, 'g'))].pop();
    if (m?.index !== undefined) [body, from] = [t.slice(m.index, t.indexOf('$$;', m.index)), f];
  }
  return { body, from };
}
const words = (s: string) => [...s.matchAll(/'(\w+)'/g)].map((m) => m[1]);

describe('153_bubble.sql 과 규칙 코드', () => {
  it('마이그레이션 번호 153 은 하나뿐', () => {
    expect(files.filter((f) => f.startsWith('153_'))).toEqual(['153_bubble.sql']);
  });
  it('_bubble_const = BUBBLE_RULES · LIMITS · CAT_NEED', () => {
    const k = lastDef('_bubble_const');
    // 규칙을 올릴 때마다 새 마이그레이션으로 다시 정의한다 (마지막 정의가 지금 규칙)
    expect(k.from).toMatch(/^\d{3}_bubble_rules\d+\.sql$/);
    expect(k.from).toContain(`_bubble_rules${BUBBLE_RULES}.sql`);
    const m = /select '(\{.*?\})'::jsonb/.exec(k.body);
    expect(JSON.parse(m![1])).toEqual({
      rules: BUBBLE_RULES, regions: REGIONS, catNeed: CAT_NEED, chunkTicks: LIMITS.chunkTicks, runTicks: LIMITS.runTicks, maxHours: LIMITS.maxHours,
    });
  });
  it('지역 띠 = REGION_CHAR, 시작 캐릭터 쥐, 1지역 칭호', () => {
    expect(words(lastDef('_bubble_region_char').body)).toEqual([...REGION_CHAR]);
    expect(read('153_bubble.sql')).toContain(`chars text[] not null default array['${START_CHAR}']::text[]`);
    expect(lastDef('_bubble_unlock').body).toContain(`'${REGION1_TITLE}'`);
  });
  it("_character_games 마지막 정의에 'bubble' (shared/characters.js CHARACTER_GAMES 와 같은 목록)", () => {
    const cg = lastDef('_character_games');
    expect(Number(cg.from.slice(0, 3))).toBeGreaterThanOrEqual(153); // 뒤 게임(156 war …)이 다시 정의해도 bubble 이 남아 있으면 된다
    const sql = words(/array\[([^\]]+)\]/.exec(cg.body)![1]);
    const js = words(/CHARACTER_GAMES = \[([^\]]+)\]/.exec(root('shared/characters.js'))![1]);
    expect(sql).toContain('bubble');
    expect(js).toEqual(sql);
  });
  it('시작 · 손님 들어오기는 캐릭터 검사 (_check_character …, bubble), 고양이 조건은 catNeed', () => {
    expect(lastDef('_bubble_check_char').body).toContain("perform public._check_character(p_user, p_character, 'bubble')");
    for (const fn of ['bubble_start', 'bubble_join']) expect(lastDef(fn).body).toContain('perform public._bubble_check_char(me, p_character)');
    expect(lastDef('_cat_progress_bubble').body).toContain("'need', (public._bubble_const()->>'catNeed')::int");
  });
  it('보안: security definer + search_path, 기록 함수는 service_role 만, 게임은 닫힌 채로', () => {
    for (const fn of ['bubble_state', 'bubble_start', 'bubble_join', 'bubble_finish_verified', '_cat_progress_bubble', '_bubble_unlock', '_bubble_pay_owed']) {
      expect(lastDef(fn).body, fn).toContain('security definer set search_path = public');
    }
    const sql = read('153_bubble.sql');
    expect(sql).toContain('revoke all on function public.bubble_finish_verified(uuid, uuid, int, int, jsonb, text, boolean, jsonb) from public, anon, authenticated;');
    expect(sql).toContain('grant execute on function public.bubble_finish_verified(uuid, uuid, int, int, jsonb, text, boolean, jsonb) to service_role;');
    expect(sql).toContain("('game_open:bubble', 'false'::jsonb)");
  });
  it('bubble-finish 는 배포 단계에 있고, 같은 규칙 판본을 본다', () => {
    expect(root('.github/workflows/deploy.yml')).toMatch(/deploy_fn bubble-finish --project-ref "\$PROJECT_REF" --use-api --yes/);
    const fn = root('supabase/functions/bubble-finish/index.ts');
    expect(fn).toContain("from '../_shared/bubble/index.ts'");
    expect(fn).toContain("sb.rpc('bubble_finish_verified'");
    // SQL 이 낸 'stale seq' 에도 서버 seq 를 다시 읽어 돌려준다 (기기의 '보낸 것으로 치기' 복구용)
    const after = fn.slice(fn.indexOf("sb.rpc('bubble_finish_verified'"));
    expect(after).toMatch(/hit\?\.\[0\] === 'stale seq'[\s\S]*from\('bubble_runs'\)\.select\('seq'\)[\s\S]*error: 'stale seq', seq: now\.seq/);
  });
});
