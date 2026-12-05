import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { LAST_STAGE, LIMITS, LIVES } from '../src/net/api';
import { LEVELS } from '../../../supabase/functions/_shared/pang/levels.ts';
import { SQL_FILE, stageBlock } from '../scripts/sqlrows.mjs';
import { PANG_RULES } from '../../../supabase/functions/_shared/pang/verify.ts';

// 윈도우 체크아웃(CRLF)에서도 같게 비교하도록 줄바꿈을 맞춘다
const lf = (s: string) => s.replace(/\r\n/g, '\n');
const latest = lf(readFileSync(SQL_FILE, 'utf8')); // 144_pang_season2.sql — 스테이지 표의 최신 정의
const lives113 = lf(readFileSync(new URL('../../../supabase/migrations/113_pang_lives.sql', import.meta.url), 'utf8')); // 목숨의 최신 정의
const first = lf(readFileSync(new URL('../../../supabase/migrations/111_pang.sql', import.meta.url), 'utf8'));

describe('pang SQL (111 + 113 + 144) 이 클라이언트와 같다', () => {
  it('스테이지 표 (이동 수·별 기준) = _shared/pang/levels.json  (다르면 npm run sqlrows)', () => {
    const block = latest.match(/-- <gen:stages>[\s\S]*?-- <\/gen:stages>/)?.[0];
    expect(block).toBe(stageBlock());
  });
  it('한계 값 = LIMITS', () => {
    const m = first.match(/select '(\{"maxScore"[^']*)'::jsonb/);
    expect(JSON.parse(m![1])).toEqual(LIMITS);
  });
  it('목숨 = LIVES', () => {
    const m = lives113.match(/select '(\{"max"[^']*)'::jsonb/);
    expect(JSON.parse(m![1])).toEqual(LIVES);
  });
});

describe('119: pang_start 재시도 · 랭킹에서 관리자 빼기', () => {
  const t = lf(readFileSync(new URL('../../../supabase/migrations/119_review_fixes.sql', import.meta.url), 'utf8'));
  const at = t.indexOf('create or replace function public.pang_start(p_stage int)');
  const body = t.slice(at, t.indexOf('$$;', at)).replace(/\s+/g, ' ');
  it('2분 안에 시작한 끝나지 않은 같은 스테이지 판은 목숨을 빼기 전에 그대로 돌려준다', () => {
    expect(at).toBeGreaterThan(0);
    const reuse = body.indexOf("pr.stage = p_stage and pr.finished_at is null and pr.started_at > now() - interval '2 minutes'");
    expect(reuse).toBeGreaterThan(body.indexOf('from public._pang_refill(me)'));
    expect(reuse).toBeLessThan(body.indexOf('left_ := left_ - 1;'));
    expect(body).toContain("return jsonb_build_object('run', rid, 'lives', left_, 'nextLife', nxt);");
    expect(body).toContain('security definer set search_path = public');
    expect(t).toContain('grant execute on function public.pang_start(int) to authenticated;');
  });
  it('pang_ranking 에서 관리자 빼기 (열 그대로)', () => {
    // 132 에서 관리자도 다시 넣었다
    const t132 = lf(readFileSync(new URL('../../../supabase/migrations/132_admin_in_ranking.sql', import.meta.url), 'utf8'));
    const at = t132.indexOf('create or replace view public.pang_ranking as');
    expect(at).toBeGreaterThan(0);
    expect(t132.slice(at, t132.indexOf(';', at))).toContain('where r.total_stars > 0');
    expect(t132.slice(at, t132.indexOf(';', at))).not.toContain('is_admin');
    expect(t).toContain('grant select on public.pang_ranking to anon, authenticated;');
  });
});

describe('테마 (130)', () => {
  const t = lf(readFileSync(new URL('../../../supabase/migrations/130_pang_themes.sql', import.meta.url), 'utf8'));
  it('테마 목록 · 값이 theme-data.js 와 같다', async () => {
    const { THEME_IDS, THEME_PRICE } = await import('../src/ui/theme-data.js');
    const ids = t.match(/_pang_theme_ids\(\)[\s\S]*?array\[(.*?)\]/)![1].match(/'(\w+)'/g)!.map(s => s.slice(1, -1));
    expect(ids).toEqual([...THEME_IDS]);
    // 값은 175 에서 다시 정했다 (20 % 싸게)
    const t175 = readFileSync(new URL('../../../supabase/migrations/175_coin_discount.sql', import.meta.url), 'utf8');
    expect(Number(t175.match(/_pang_theme_price\(\)[\s\S]*?select (\d+)/)![1])).toBe(THEME_PRICE);
  });
  it('기기에서 부르는 함수만 열고 표는 막는다', () => {
    for (const f of ['pang_themes()', 'pang_buy_theme(text)', 'pang_set_theme(text)']) expect(t).toContain(`grant execute on function public.${f} to authenticated`);
    for (const tb of ['pang_owned_themes', 'pang_theme_pick']) expect(t).toContain(`revoke all on public.${tb} from anon, authenticated`);
    expect(t).not.toMatch(/grant (select|insert|update|delete)/);
    expect(t).toContain("_spend_sia_coin(me, price, 'pang', 'theme:' || p_theme)");
  });
});

describe('144: 시즌2 (101~200판)', () => {
  const body = (name: string) => { const at = latest.indexOf(name); return latest.slice(at, latest.indexOf('$$;', latest.indexOf('$$', at) + 2)).replace(/\s+/g, ' '); };
  it('마지막 판 = LAST_STAGE = levels.json 판 수', () => {
    expect(Number(latest.match(/_pang_last\(\) returns int language sql immutable as \$\$\s*select (\d+)/)![1])).toBe(LAST_STAGE);
    expect(LEVELS.length).toBe(LAST_STAGE);
  });
  it('표 제약을 200판 · 별 600개로 넓힌다', () => {
    expect(latest).toContain('check (stage between 1 and 200)');
    expect(latest).toContain('check (total_stars between 0 and 600)');
    expect(latest).toContain('check (cleared between 0 and 200)');
  });
  it('pang_start 는 119 그대로 + 100 대신 _pang_last() (재시도 판 돌려주기 유지)', () => {
    const b = body('create or replace function public.pang_start(p_stage int)');
    expect(b).toContain('p_stage > public._pang_last()');
    expect(b).not.toContain('> 100');
    expect(b).toContain("pr.stage = p_stage and pr.finished_at is null and pr.started_at > now() - interval '2 minutes'");
    expect(b).toContain('security definer set search_path = public');
    expect(latest).toContain('grant execute on function public.pang_start(int) to authenticated;');
    expect(body('create or replace function public._pang_open(p_stars jsonb)')).toContain('last_ int := public._pang_last()');
  });
});

describe('179: 서버가 다시 돌린 결과만 기록', () => {
  const t = lf(readFileSync(new URL('../../../supabase/migrations/179_pang_verify.sql', import.meta.url), 'utf8'));
  it('규칙 판본 = PANG_RULES', () => {
    expect(Number(t.match(/_pang_rules\(\) returns int language sql immutable as \$\$\s*select (\d+)/)![1])).toBe(PANG_RULES);
  });
  it('기기가 점수를 정하던 pang_finish 는 지우고, 기록 함수는 service_role 만', () => {
    expect(t).toContain('drop function if exists public.pang_finish(uuid, boolean, int, int);');
    expect(t).toContain('revoke all on function public.pang_finish_verified(uuid, uuid, jsonb, jsonb, jsonb) from public, anon, authenticated;');
    expect(t).toContain('grant execute on function public.pang_finish_verified(uuid, uuid, jsonb, jsonb, jsonb) to service_role;');
    expect(t).not.toMatch(/grant execute on function public\.pang_finish_verified[^;]*authenticated/);
  });
  it('pang_start (최신: 20261205064854_pang_start_retry.sql): 같은 시작 요청(p_try)만 같은 판 · 같은 시드, 아니면 새 판에 목숨 하나', () => {
    const n = lf(readFileSync(new URL('../../../supabase/migrations/20261205064854_pang_start_retry.sql', import.meta.url), 'utf8'));
    const at2 = n.indexOf('create or replace function public.pang_start(p_stage int, p_try uuid default null)');
    expect(at2).toBeGreaterThan(0);
    const b2 = n.slice(at2, n.indexOf('$$;', at2)).replace(/\s+/g, ' ');
    const reuse2 = b2.slice(b2.indexOf('if p_try is not null then'), b2.indexOf('if not adm then'));
    expect(reuse2).toContain('pr.try_id = p_try');
    expect(reuse2).not.toContain('random()');
    expect(reuse2).not.toContain('left_ - 1');
    expect(b2).toContain("perform public._require_open('pang');");
    expect(n).toContain('grant execute on function public.pang_start(int, uuid) to authenticated;');
  });
  it('(옛) 179 pang_start: 서버 시드', () => {
    const at = t.indexOf('create or replace function public.pang_start(p_stage int)');
    const b = t.slice(at, t.indexOf('$$;', at)).replace(/\s+/g, ' ');
    expect(b).toContain('p_stage > public._pang_last()');
    expect(b).toContain("pr.finished_at is null and pr.seed is not null and pr.started_at > now() - interval '2 minutes'");
    const reuse = b.slice(b.indexOf('if rid is not null then'), b.indexOf('end if;', b.indexOf('if rid is not null then')));
    expect(reuse).toContain('sd := floor(random() * 4294967296)::bigint;');
    expect(reuse).toContain('update public.pang_runs set seed = sd where id = rid;');
    expect(reuse).not.toContain('left_ - 1');   // 목숨은 그대로
    expect(b).toContain("return jsonb_build_object('run', rid, 'seed', sd, 'lives', left_, 'nextLife', nxt);");
    expect(b).toContain('security definer set search_path = public');
  });
});
