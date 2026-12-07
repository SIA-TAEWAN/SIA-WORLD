import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { METER, RUN_SPEED } from '../src/data/balance';
import { leaderRows, stageRows, upgradeRows } from '../src/data/sqlrows';
import { ENDLESS_SEG } from '../src/data/stages';
import { CAT_STAGE, LIMITS } from '../src/game/progress';
import { CHARGE_RULES, REPLAY, TICKS_PER_SEC } from '../src/game/replay';

/**
 * 서버(061_charge.sql)의 표와 기준 값이 게임 데이터와 같은지 확인한다.
 * 다르면 npm run sqlrows 로 줄을 만들어 새 마이그레이션에 넣는다 (이미 올라간 파일은 고치지 않는다).
 */
const mig = (f: string) => readFileSync(new URL(`../../../supabase/migrations/${f}`, import.meta.url), 'utf8');
const sql = mig('061_charge.sql');
/** 함수를 다시 정의한 뒤 마이그레이션 (뒤 파일이 이긴다). 함수를 다시 정의하는 파일을 더하면 여기에 넣는다 */
const LATER = ['075_cat_charge.sql', '085_charge_daily.sql', '088_charge_daily_day.sql', '101_overlap_village_fix.sql', '102_admin_coins.sql', '107_review_1125.sql', '120_review_1127c.sql', '183_charge_verify.sql'].map(mig);
const block = (fn: string) => {
  const src = [...LATER].reverse().find((t) => t.includes(`create or replace function public.${fn}(`)) ?? sql;
  const i = src.indexOf(`create or replace function public.${fn}(`) + 'create or replace '.length;
  return src.slice(i, src.indexOf('$$;', i));
};
const rowsIn = (fn: string) => block(fn).split('\n').map((l) => l.trim().replace(/,$/, '')).filter((l) => l.startsWith("('"));

describe('SQL 표', () => {
  it('스테이지 60줄이 같다', () => expect(rowsIn('_charge_stages')).toEqual(stageRows()));
  it('강화가 같다', () => expect(rowsIn('_charge_upgrades')).toEqual(upgradeRows()));
  it('대장이 같다', () => expect(rowsIn('_charge_leaders')).toEqual(leaderRows()));

  it('검증 기준 값이 같다', () => {
    const c = (name: string) => Number(block('_charge_const').match(new RegExp(`when '${name}' then ([0-9.]+)`))?.[1]);
    expect(c('max_time')).toBe(LIMITS.maxTime);
    expect(c('endless_max_time')).toBe(LIMITS.endlessMaxTime);
    expect(c('clear_min_time')).toBe(LIMITS.clearMinTime);
    expect(c('time_slack')).toBe(LIMITS.timeSlack);
    expect(c('max_troops')).toBe(LIMITS.maxTroops);
    expect(c('coin_min_time')).toBe(LIMITS.coinMinTime);
    expect(c('run_speed')).toBe(RUN_SPEED);
    expect(c('meter')).toBe(METER);
    expect(c('endless_seg')).toBe(ENDLESS_SEG);
    expect(c('rules')).toBe(CHARGE_RULES);
    expect(REPLAY.stageMaxTicks).toBe(LIMITS.maxTime * TICKS_PER_SEC);
    expect(REPLAY.endlessMaxTicks).toBe(LIMITS.endlessMaxTime * TICKS_PER_SEC);
  });

  it('엽전 식이 growth.ts 와 같다 (최신 charge_finish · _charge_region_open)', () => {
    const fin = block('charge_finish');
    expect(fin).toContain('raw := 15 + 5 * st.region + 5 * n_stars + (case when first then 20 + 10 * st.region else 0 end);');
    expect(fin).toContain('raw := floor((15 + 5 * st.region) * 0.3 * least(1, greatest(0, p_progress)));');
    expect(fin).toContain('raw := floor(p_meters / 20.0) + 5 * p_bosses;');
    expect(fin).toContain('crate := least(p_crate, round(st.crate_coins * 1.2));');
    expect(fin).toContain("coin_mul := 1 + 0.05 * least(5, greatest(0, coalesce((pr.upgrades ->> 'coin')::int, 0)));");
    expect(block('_charge_region_open')).toContain('(p_region - 1) * 9');
  });

  it('판 끝 겹침은 두 판의 최소 판 시간이 실제로 겹칠 때만 (101 — 보관했다 늦게 보낸 판을 거절하지 않는다)', () => {
    const fin = block('charge_finish').replace(/\r\n/g, '\n');
    expect(mig('101_overlap_village_fix.sql')).toContain('create or replace function public.charge_finish(');
    expect(fin).toContain("if elapsed < p_time - public._charge_const('time_slack') then raise exception 'too early'; end if;");
    expect(fin).not.toContain("o.finished_at > rn.started_at + interval '2 seconds'");
    expect(fin).toContain("(o.started_at > rn.started_at\n          and rn.started_at + make_interval(secs => p_time - public._charge_const('time_slack')) > o.started_at)");
    expect(fin).toContain("or (o.started_at <= rn.started_at\n          and o.started_at + make_interval(secs => coalesce(o.time, 0) - public._charge_const('time_slack')) > rn.started_at)");
  });

  it('charge_finish 101 은 088 을 그대로 옮기고 겹침 조건과 그 주석만 다르다 (권한 줄까지 같다)', () => {
    const fnOf = (f: string) => {
      const t = mig(f).replace(/\r\n/g, '\n');
      const i = t.indexOf('create or replace function public.charge_finish(');
      const end = 'grant execute on function public.charge_finish(uuid, int, boolean, int, int, numeric, int, int, int) to authenticated;';
      const fn = t.slice(i, t.indexOf(end, i) + end.length);
      const a = fn.indexOf("  if elapsed > public._charge_const('max_age')");
      const b = fn.indexOf("  ) then raise exception 'overlap'; end if;");
      expect(a).toBeGreaterThan(0);
      expect(b).toBeGreaterThan(a);
      return fn.slice(0, a) + fn.slice(b);
    };
    expect(fnOf('101_overlap_village_fix.sql')).toBe(fnOf('088_charge_daily_day.sql'));
    expect(fnOf('101_overlap_village_fix.sql')).toContain('language plpgsql security definer set search_path = public as $$');
    expect(fnOf('101_overlap_village_fix.sql')).toContain('revoke all on function public.charge_finish(uuid, int, boolean, int, int, numeric, int, int, int) from public, anon;');
  });

  it('charge_finish 107 은 101 을 그대로 옮기고 프로필 잠금만 겹침 검사 앞으로 옮긴다 (운영에 남는 정의)', () => {
    const whole = (f: string) => {
      const t = mig(f).replace(/\r\n/g, '\n');
      const i = t.indexOf('create or replace function public.charge_finish(');
      const end = 'grant execute on function public.charge_finish(uuid, int, boolean, int, int, numeric, int, int, int) to authenticated;';
      return t.slice(i, t.indexOf(end, i) + end.length);
    };
    const now = whole('107_review_1125.sql');
    const lock = '  pr := public._charge_profile_row(me);\n';
    expect(now.split(lock)).toHaveLength(2);
    expect(now.indexOf(lock)).toBeLessThan(now.indexOf("raise exception 'overlap'"));
    expect(now.indexOf(lock)).toBeLessThan(now.indexOf('before_leaders := public._charge_unlocked(me);'));
    const strip = (t: string) => t.replace(/  -- 107: [^\n]*\n/, '').replace(lock, '');
    expect(strip(now)).toBe(strip(whole('101_overlap_village_fix.sql')));
    // 120: 107 그대로에 끝없는 길 0m 는 최고 기록으로 넣지 않는 조건만 더함
    const in107 = now.slice(now.indexOf('function public.charge_finish('), now.indexOf('$$;'));
    expect(block('charge_finish').replace(/\r\n/g, '\n')).toBe(
      in107.replace('    if not exists (select 1 from public.charge_endless e', '    if p_meters > 0 and not exists (select 1 from public.charge_endless e'),
    );
  });

  it('대장 검사는 공용 _check_character 를 쓴다 (075)', () => {
    expect(block('charge_start')).toContain("perform public._check_character(me, p_leader, 'charge');");
  });

  it('고양이 구매 조건(_cat_progress_charge)이 CAT_STAGE 클리어', () => {
    const f = block('_cat_progress_charge');
    expect(f).toContain(`public._charge_cleared(p_user, '${CAT_STAGE}')`);
    expect(f).toContain("'need', 1");
  });

  it('charge_profile 102 는 061 을 그대로 옮기고 관리자 갈래(엽전 · 해피코인 1만)만 더한다 (권한 줄까지 같다)', () => {
    const fnOf = (f: string) => {
      const t = readFileSync(new URL(`../../../supabase/migrations/${f}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
      const i = t.lastIndexOf('create or replace function public.charge_profile()');
      const end = 'grant execute on function public.charge_profile() to authenticated;';
      return t.slice(i, t.indexOf(end, i) + end.length);
    };
    const now = fnOf('102_admin_coins.sql');
    const a = now.indexOf('  -- 관리자 계정(시험용)');
    const b = now.indexOf('  end if;\n', a) + '  end if;\n'.length;
    expect(a).toBeGreaterThan(0);
    const admin = now.slice(a, b);
    expect(now.slice(0, a) + now.slice(b)).toBe(fnOf('061_charge.sql'));
    expect(admin).toContain('if exists (select 1 from public.profiles where id = me and is_admin) then');
    expect(admin).toContain('update public.charge_profiles set coins = 10000 where user_id = me;');
    expect(admin).toContain('perform public._ensure_wallet(me);');
    expect(admin).toContain('update public.wallets set sia_coins = 10000 where user_id = me;');
    // 바꾸는 것은 엽전 열과 해피코인뿐
    expect(admin.match(/update public\.\w+ set \w+ = /g)).toEqual(['update public.charge_profiles set coins = ', 'update public.wallets set sia_coins = ']);
    expect(now).toContain('language plpgsql security definer set search_path = public as $$');
    expect(now).toContain('revoke all on function public.charge_profile() from public, anon;');
  });

  it('게임 오픈 여부는 닫힌 채로 추가', () => expect(sql).toContain("('game_open:charge', 'false'::jsonb)"));
});

describe('183: 서버가 다시 돌려 본 결과만 기록', () => {
  const v183 = mig('183_charge_verify.sql').replace(/\r\n/g, '\n');
  const fnIn = (t: string, head: string) => {
    const i = t.indexOf(head);
    expect(i).toBeGreaterThanOrEqual(0);
    return t.slice(i, t.indexOf('end $$;', i) + 'end $$;'.length);
  };

  it('charge_finish_verified 는 120 의 charge_finish 그대로 + 사용자 · 틱 · 규칙 판본만 다르다', () => {
    const old = fnIn(mig('120_review_1127c.sql').replace(/\r\n/g, '\n'), 'create or replace function public.charge_finish(');
    const now = fnIn(v183, 'create or replace function public.charge_finish_verified(');
    const want = old
      .replace(
        'create or replace function public.charge_finish(\n  p_run uuid, p_time int, p_cleared boolean,',
        'create or replace function public.charge_finish_verified(\n  p_user uuid, p_run uuid, p_rules int, p_ticks int, p_cleared boolean,',
      )
      .replace('  me uuid := auth.uid();\n', '  me uuid := p_user;\n  -- 183: 판 시간은 다시 돌린 틱 수로 (1초 60틱, 내림)\n  p_time int := floor(p_ticks / 60.0);\n')
      .replace(
        "  if rn.finished_at is not null then raise exception 'already finished'; end if;\n",
        "  if rn.finished_at is not null then raise exception 'already finished'; end if;\n" +
          '  -- 183: 판을 시작할 때의 규칙 판본으로 다시 돌린 결과만 (규칙이 바뀌기 전에 시작한 판은 다시 하게)\n' +
          "  if p_rules is null or rn.rules is distinct from p_rules or p_rules <> public._charge_const('rules') then raise exception 'old rules'; end if;\n" +
          "  if p_ticks is null or p_ticks < 0 then raise exception 'bad result'; end if;\n",
      )
      .replace(
        "  coin_mul := 1 + 0.05 * least(5, greatest(0, coalesce((pr.upgrades ->> 'coin')::int, 0)));\n",
        '  -- 183: 엽전 강화도 판을 시작할 때의 값으로 (다시 돌린 강화와 같게. 판 도중 다른 탭에서 산 강화는 이 판에 안 든다)\n' +
          "  coin_mul := 1 + 0.05 * least(5, greatest(0, coalesce((rn.upgrades ->> 'coin')::int, 0)));\n",
      )
      .replace('coins_earned = n_coins where id = rn.id;', 'coins_earned = n_coins, ticks = p_ticks where id = rn.id;');
    expect(now).toBe(want);
    expect(now).not.toContain('auth.uid()');
    // 강화에서 나오는 값은 모두 판에 적힌 강화로 (지금 프로필의 강화를 읽지 않는다)
    expect(now).not.toContain('pr.upgrades');
  });

  it('권한: 검증된 판 끝은 service_role 만, 기기 값을 믿던 charge_finish 는 지운다', () => {
    const sig = '(uuid, uuid, int, int, boolean, int, int, numeric, int, int, int)';
    expect(v183).toContain(`revoke all on function public.charge_finish_verified${sig} from public, anon, authenticated;`);
    expect(v183).toContain(`grant execute on function public.charge_finish_verified${sig} to service_role;`);
    expect(v183).not.toMatch(/grant execute on function public\.charge_finish_verified[^;]*authenticated/);
    expect(v183).toContain('drop function if exists public.charge_finish(uuid, int, boolean, int, int, numeric, int, int, int);');
    expect(v183).not.toContain('create or replace function public.charge_finish(');
  });

  it('charge_start 는 088 그대로 + 판에 강화 · 규칙 판본을 적고 { run, upgrades, rules } 를 돌려준다', () => {
    const now = fnIn(v183, 'create or replace function public.charge_start(');
    expect(now).toContain("p_mode text default 'normal', p_day text default null) returns jsonb");
    expect(now).toContain("perform public._check_character(me, p_leader, 'charge');");
    expect(now).toContain("insert into public.charge_runs (user_id, stage_id, leader, mode, daily_day, upgrades, rules)");
    expect(now).toContain("return jsonb_build_object('run', rid, 'upgrades', coalesce(pr.upgrades, '{}'::jsonb), 'rules', public._charge_const('rules')::int);");
    expect(v183).toContain('drop function if exists public.charge_start(text, text, text, text);');
    expect(v183).toContain('grant execute on function public.charge_start(text, text, text, text) to authenticated;');
  });
});
