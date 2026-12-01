import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { SQL_FILES, blockFile, blockIn, fillBlocks, itemRows, levelRows, mapRows, regionRows, sqlBlocks } from '../src/data/sqlrows';
import { ALL_MAPS } from '../src/data/maps';
import { TIER_LEVELS } from '../src/data/weapons';

/**
 * 서버(078_twelve.sql + 094_twelve_full.sql + 101 · 107 의 twelve_finish + 102 · 103 의 twelve_state + 109 의 _twelve_maps)의 표와 기준 값이 게임 데이터와 같은지 확인한다.
 * 078 · 094 는 운영에 있어 고치지 않는다. 표(gen 블록)는 094 가 create or replace 로 다시 정의하고, 맵 표는 109 가 한 번 더 정의한다 —
 * 블록마다 마지막 정의가 있는 파일(sqlrows.ts 의 blockFile: maps 는 109, 나머지는 094)의 블록을 대조한다 (094 의 maps 블록은 옛 값 그대로).
 * 함수는 파일들을 합친 것에서 마지막 정의(= 운영에 남는 정의)를 본다. 다르면 `npm run sqlgen` 으로 gen 블록을 다시 만든다.
 * 위 파일들만 읽는다 (071~077 의 고양이 함수는 보지 않는다). SQL 을 실제로 돌려 보는 것은 scripts/pg-check.mjs.
 */
const read = (name: string) => readFileSync(new URL(`../../../supabase/migrations/${name}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const sql078 = read('078_twelve.sql');
const sql094 = read('094_twelve_full.sql');
/** 101 은 돌격대 · 열두길 · 마을 함수를 함께 다시 정의한다 — 열두길 부분(twelve_finish 의 겹침)만 본다 */
const file101 = read('101_overlap_village_fix.sql');
const sql101 = file101.slice(file101.indexOf('-- ---------- 2. 시아열두길'), file101.indexOf('-- ---------- 3. '));
/** 102 는 돌격대 · 핑거 · 열두길의 들어올 때 함수를 함께 다시 정의한다 — 열두길 부분(twelve_state 의 관리자 갈래)만 본다 */
const file102 = read('102_admin_coins.sql');
const sql102 = file102.slice(file102.indexOf('-- ---------- 3. 시아열두길'));
/** 103 은 열두길 twelve_state 하나만 다시 정의한다 (관리자 갈래에 강화석을 더함) */
const sql103 = read('103_twelve_admin_stones.sql');
/** 107 은 배구 · 시아의탑 · 돌격대 · 열두길 함수를 함께 다시 정의한다 — 열두길 부분(twelve_finish 의 잠금 순서)만 본다 */
const file107 = read('107_review_1125.sql');
const sql107 = file107.slice(file107.indexOf('-- ---------- 4. 시아열두길'));
/** 109 는 맵 표 _twelve_maps 하나만 다시 정의한다 (맵 길이 20% 줄임 — 요괴 수 · 별 시간이 바뀐 맵 표) */
const sql109 = read('109_twelve_short_maps.sql');
const sql = `${sql078}\n${sql094}\n${sql101}\n${sql102}\n${sql103}\n${sql107}\n${sql109}`;
const fn = (name: string) => {
  const i = sql.lastIndexOf(`create or replace function public.${name}(`);
  return i < 0 ? '' : sql.slice(i, sql.indexOf('$$;', i));
};

describe('SQL 표 (npm run sqlgen 이 만든 블록)', () => {
  const blocks = sqlBlocks();
  for (const name of Object.keys(blocks)) {
    it(`${name} 블록이 src/data 와 같다 (${blockFile(name)})`, () => expect(blockIn(read(blockFile(name)), name)).toBe(blocks[name]));
  }
  for (const f of SQL_FILES) it(`${f} 전체가 다시 만들어도 그대로다`, () => expect(fillBlocks(read(f), f)).toBe(read(f)));

  it('109 는 094 의 _twelve_maps 하나만 같은 모양으로 다시 정의한다 (권한 빼기 · 표 바꾸기 없음 · 094 의 maps 블록은 그대로)', () => {
    const fnOf = (t: string) => {
      const i = t.indexOf('create or replace function public._twelve_maps(');
      const end = 'revoke all on function public._twelve_maps() from public, anon, authenticated;';
      const f = t.slice(i, t.indexOf(end, i) + end.length);
      const a = f.indexOf('-- <gen:maps>');
      const b = f.indexOf('-- </gen:maps>');
      expect(a).toBeGreaterThan(0);
      expect(b).toBeGreaterThan(a);
      return f.slice(0, a) + f.slice(b);
    };
    expect(fnOf(sql109)).toBe(fnOf(sql094));
    expect(sql109.match(/create or replace function public\.\w+/g)).toEqual(['create or replace function public._twelve_maps']);
    expect(sql109).not.toMatch(/create table|drop |alter table|grant /);
    // 운영에 남는 맵 표는 109 의 것
    expect(fn('_twelve_maps')).toBe(sql109.slice(sql109.indexOf('create or replace function public._twelve_maps('), sql109.indexOf('$$;')));
    // 094 의 maps 블록은 운영에 나간 옛 값 그대로 (sqlgen 이 쓰지 않는다) — 줄 수(맵 수)는 같다
    expect(blockIn(sql094, 'maps')).not.toBe(blocks.maps);
    expect(blockIn(sql094, 'maps')!.split('\n')).toHaveLength(blocks.maps.split('\n').length);
  });

  it('094 는 078 의 함수를 같은 모양으로 다시 정의한다 (create or replace · 표 함수는 권한 빼기, RPC 는 로그인한 사람만)', () => {
    const head = (s: string, name: string) => {
      const i = s.indexOf(`create or replace function public.${name}(`);
      return i < 0 ? '' : s.slice(i, s.indexOf('$$', i));
    };
    const NEW_IN_094 = ['twelve_set_mode'];
    const names = [...new Set(sql094.match(/create or replace function public\.\w+/g)!.map((s) => s.split('public.')[1]))];
    expect(names.length).toBeGreaterThanOrEqual(Object.keys(blocks).length);
    for (const name of names) {
      // 094 에서 새로 만든 함수(어려움 모드의 twelve_set_mode)는 078 에 없다
      if (head(sql078, name)) expect(head(sql094, name), name).toBe(head(sql078, name));
      else expect(NEW_IN_094, name).toContain(name);
      if (name.startsWith('_')) expect(sql094).toMatch(new RegExp(`revoke all on function public\\.${name}\\([^)]*\\) from public, anon, authenticated;`));
      else {
        expect(sql094).toMatch(new RegExp(`revoke all on function public\\.${name}\\([^)]*\\) from public, anon;`));
        expect(sql094).toMatch(new RegExp(`grant execute on function public\\.${name}\\([^)]*\\) to authenticated;`));
        expect(head(sql094, name)).toContain('security definer set search_path = public');
      }
    }
    expect(sql094).not.toMatch(/create table|drop |alter table/);
  });

  it('줄 수: 맵(지형 맵 96 + 최종보스맵, 보통·어려움) · 레벨 1~98 · 장비 216 · 지형 24', () => {
    expect(mapRows().length).toBe(ALL_MAPS.length * 2);
    expect(mapRows().filter((r) => r.includes("'hard'")).length).toBe(97);
    expect(levelRows().length).toBe(98);
    expect(itemRows().length).toBe(216);
    expect(regionRows().length).toBe(24);
  });
});

describe('SQL 규칙', () => {
  it('착용 레벨 식이 TIER_LEVELS 와 같다', () => {
    expect(fn('_twelve_tier_level')).toContain('select greatest(1, 9 * p_tier)');
    TIER_LEVELS.forEach((lv, t) => expect(Math.max(1, 9 * t)).toBe(lv));
  });

  it('드랍 무작위 계산이 drops.ts 의 roll 과 같은 상수를 쓴다', () => {
    const body = fn('_twelve_roll');
    expect(body).toContain(String(0x9e3779b1));
    expect(body).toContain(String(0x85ebca6b));
    expect(body.split(String(0x45d9f3b)).length - 1).toBe(2);
    expect(body).toContain('& 4294967295');
  });

  it('판정 종류 번호가 drops.ts 의 TAG 와 같다 (1 일반 · 3~7 정예 · 8~12 보스)', () => {
    const body = fn('twelve_finish');
    const drops = readFileSync(new URL('../../../supabase/functions/_shared/twelve/drops.ts', import.meta.url), 'utf8');
    expect(drops).toContain('const TAG = { normal: 1, normalPick: 2, eliteStone: 3, eliteAcc: 4, eliteAccPick: 5, eliteRare: 6, eliteRarePick: 7, bossAcc: 8, bossAccPick: 9, bossRare: 10, bossRarePick: 11, key: 12 }');
    for (const [tag, n, what] of [[1, 'i', 'drop_potion'], [3, 'i', 'drop_elite_stone'], [4, 'i', 'drop_elite_acc'], [6, 'i', 'drop_elite_rare'], [8, '1', 'drop_boss_acc'], [10, '1', 'drop_boss_rare'], [12, '1', 'drop_key']] as const) {
      expect(body).toContain(`public._twelve_roll(seed, ${tag}, ${n}) % 10000`);
      expect(body).toContain(`public._twelve_const('${what}')`);
    }
    for (const [tag, n] of [[2, 'i'], [5, 'i'], [7, 'i'], [9, '1'], [11, '1']] as const) expect(body).toContain(`public._twelve_roll(seed, ${tag}, ${n}) %`);
  });

  it('판 끝 겹침은 두 판의 최소 판 시간이 실제로 겹칠 때만 (101 — 보관했다 늦게 보낸 판을 거절하지 않는다)', () => {
    const body = fn('twelve_finish');
    expect(sql101).toContain('create or replace function public.twelve_finish(');
    expect(body).toContain("if elapsed < v_time - public._twelve_const('time_slack') then raise exception 'too early'; end if;");
    expect(body).not.toContain("o.finished_at > rn.started_at + interval '2 seconds'");
    expect(body).toContain("(o.started_at > rn.started_at\n          and rn.started_at + make_interval(secs => v_time - public._twelve_const('time_slack')) > o.started_at)");
    expect(body).toContain("or (o.started_at <= rn.started_at\n          and o.started_at + make_interval(secs => coalesce(o.time, 0) - public._twelve_const('time_slack')) > rn.started_at)");
  });

  it('twelve_finish 101 은 094 를 그대로 옮기고 겹침 조건과 그 주석만 다르다 (권한 줄까지 같다)', () => {
    const fnOf = (t: string) => {
      const i = t.indexOf('create or replace function public.twelve_finish(');
      const end = 'grant execute on function public.twelve_finish(uuid, jsonb) to authenticated;';
      const f = t.slice(i, t.indexOf(end, i) + end.length);
      const a = f.indexOf("  if elapsed > public._twelve_const('max_age')");
      const b = f.indexOf("  ) then raise exception 'overlap'; end if;");
      expect(a).toBeGreaterThan(0);
      expect(b).toBeGreaterThan(a);
      return f.slice(0, a) + f.slice(b);
    };
    expect(fnOf(sql101)).toBe(fnOf(sql094));
    expect(fnOf(sql101)).toContain('language plpgsql security definer set search_path = public as $$');
    expect(fnOf(sql101)).toContain('revoke all on function public.twelve_finish(uuid, jsonb) from public, anon;');
  });

  it('twelve_finish 107 은 101 을 그대로 옮기고 프로필 잠금만 겹침 검사 앞으로 옮긴다 (운영에 남는 정의)', () => {
    const whole = (t: string) => {
      const i = t.indexOf('create or replace function public.twelve_finish(');
      const end = 'grant execute on function public.twelve_finish(uuid, jsonb) to authenticated;';
      return t.slice(i, t.indexOf(end, i) + end.length);
    };
    const now = whole(sql107);
    const lock = '  pr := public._twelve_profile_row(me);\n';
    expect(now.split(lock)).toHaveLength(2);
    // 잠금은 겹침 검사 앞, 경험치 계산 앞
    expect(now.indexOf(lock)).toBeLessThan(now.indexOf("raise exception 'overlap'"));
    expect(now.indexOf(lock)).toBeLessThan(now.indexOf('select e.pct into pct'));
    const strip = (t: string) => t.replace(/  -- 107: [^\n]*\n/, '').replace(lock, '');
    expect(strip(now)).toBe(strip(whole(sql101)));
    expect(fn('twelve_finish')).toBe(now.slice(0, now.indexOf('$$;')));
  });

  it('경험치·엽전·시아코인 식', () => {
    const body = fn('twelve_finish');
    expect(body).toContain('n_exp := floor(raw_exp * coalesce(pct, 100) / 100.0);');
    expect(body).toContain('n_coins := case when v_cleared then floor(raw_coin * (100 + rn.coin_pct) / 100.0) else 0 end;');
    expect(body).toContain("normals + v_elites < ceil(mp.total * public._twelve_const('exit_pct') / 100.0)");
    expect(body).toContain("if v_time >= public._twelve_const('coin_min_time') and pr.level - mp.level < public._twelve_const('coin_level_gap') then");
    expect(body).toContain("got_coin := public._grant_sia_coin(me, 'twelve', p_run::text);");
  });

  it('판 시작은 대원을 _check_character 로 검사한다 (고양이는 071 의 것을 그대로 쓴다)', () => {
    expect(fn('_twelve_check_hero')).toContain("perform public._check_character(p_user, p_hero, 'twelve');");
    expect(fn('twelve_start')).toContain('perform public._twelve_check_hero(me, p_hero);');
    expect(fn('twelve_set_hero')).toContain('perform public._twelve_check_hero(me, p_hero);');
    expect(sql).not.toMatch(/create table[^;]*owned_characters/);
    expect(sql).not.toContain('function public.buy_character');
    expect(sql).not.toContain('function public._check_character');
  });

  it('고양이 조건 함수: _cat_progress_twelve(uuid) → {have, need}, 안에서만 부른다', () => {
    expect(sql).toContain('create or replace function public._cat_progress_twelve(p_user uuid) returns jsonb');
    expect(fn('_cat_progress_twelve')).toContain('security definer set search_path = public');
    expect(fn('_cat_progress_twelve')).toContain("'need', 1");
    expect(sql).toContain('revoke all on function public._cat_progress_twelve(uuid) from public, anon, authenticated;');
  });

  it('화면이 부르는 함수는 security definer + search_path + 로그인한 사람만', () => {
    const rpcs = [...new Set(sql.match(/create or replace function public\.twelve_\w+/g)!.map((s) => s.split('public.')[1]))];
    expect(rpcs.sort()).toEqual(['twelve_buy', 'twelve_claim', 'twelve_enhance', 'twelve_equip', 'twelve_finish', 'twelve_lock', 'twelve_scrap', 'twelve_sell', 'twelve_set_hero', 'twelve_set_mode', 'twelve_start', 'twelve_state', 'twelve_tower_end', 'twelve_tower_floor', 'twelve_tower_start', 'twelve_unequip']);
    for (const name of rpcs) {
      expect(fn(name)).toContain('security definer set search_path = public');
      expect(fn(name)).toContain("raise exception 'need login'");
      expect(sql).toMatch(new RegExp(`revoke all on function public\\.${name}\\([^)]*\\) from public, anon;\\ngrant execute on function public\\.${name}\\([^)]*\\) to authenticated;`));
    }
    // 안에서만 쓰는 함수는 모두 권한을 뺀다
    const inner = [...new Set(sql.match(/create or replace function public\._\w+/g)!.map((s) => s.split('public.')[1]))];
    for (const name of inner) expect(sql).toMatch(new RegExp(`revoke all on function public\\.${name}\\([^)]*\\) from public, anon, authenticated;`));
  });

  it('표는 RLS 를 켜고 직접 쓰지 못한다', () => {
    const tables = [...new Set(sql.match(/create table if not exists public\.(twelve_\w+)/g)!.map((s) => s.split('public.')[1]))];
    expect(tables.sort()).toEqual(['twelve_codex', 'twelve_items', 'twelve_keys', 'twelve_maps', 'twelve_pity', 'twelve_profiles', 'twelve_runs', 'twelve_tower', 'twelve_tower_runs']);
    for (const t of tables) {
      expect(sql).toContain(`alter table public.${t} enable row level security;`);
      expect(sql).toContain(`revoke all on public.${t} from anon, authenticated;`);
      expect(sql).not.toMatch(new RegExp(`grant (insert|update|delete|all)[^;]*on public\\.${t} `));
    }
  });

  it('twelve_state 103 은 078 을 그대로 옮기고 관리자 갈래(엽전 · 강화석 · 시아코인 1만)만 더한다 (권한 줄까지 같다)', () => {
    const fnOf = (f: string) => {
      const t = readFileSync(new URL(`../../../supabase/migrations/${f}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
      const i = t.lastIndexOf('create or replace function public.twelve_state()');
      const end = 'grant execute on function public.twelve_state() to authenticated;';
      return t.slice(i, t.indexOf(end, i) + end.length);
    };
    const now = fnOf('103_twelve_admin_stones.sql');
    // 운영에 남는 정의는 103 이다
    expect(fn('twelve_state')).toBe(now.slice(0, now.indexOf('$$;')));
    const a = now.indexOf('  -- 관리자 계정(시험용)');
    const b = now.indexOf('  end if;\n', a) + '  end if;\n'.length;
    expect(a).toBeGreaterThan(0);
    const admin = now.slice(a, b);
    expect(now.slice(0, a) + now.slice(b)).toBe(fnOf('078_twelve.sql'));
    expect(admin).toContain('if exists (select 1 from public.profiles where id = me and is_admin) then');
    expect(admin).toContain('update public.twelve_profiles set coins = 10000, stones = 10000 where user_id = me;');
    expect(admin).toContain('perform public._ensure_wallet(me);');
    expect(admin).toContain('update public.wallets set sia_coins = 10000 where user_id = me;');
    // 바꾸는 것은 엽전 · 강화석 열과 시아코인뿐
    expect(admin.match(/update public\.\w+ set [^;]*? where/g)).toEqual(['update public.twelve_profiles set coins = 10000, stones = 10000 where', 'update public.wallets set sia_coins = 10000 where']);
    // 102 와는 관리자 갈래(주석 · 강화석)만 다르다
    const old = fnOf('102_admin_coins.sql');
    const oa = old.indexOf('  -- 관리자 계정(시험용)');
    const ob = old.indexOf('  end if;\n', oa) + '  end if;\n'.length;
    expect(old.slice(0, oa) + old.slice(ob)).toBe(now.slice(0, a) + now.slice(b));
    expect(now).toContain('language plpgsql security definer set search_path = public as $$');
    expect(now).toContain('revoke all on function public.twelve_state() from public, anon;');
  });

  it('게임 오픈 여부는 닫힌 채로 추가', () => expect(sql).toContain("('game_open:twelve', 'false'::jsonb)"));
});

describe('119: 랭킹 뷰에서 관리자 빼기', () => {
  const t = read('119_review_fixes.sql');
  it('레벨 · 끝없는 탑 랭킹 둘 다 (열 · 권한 그대로)', () => {
    for (const v of ['twelve_level_ranking', 'twelve_tower_ranking']) {
      const at = t.indexOf(`create or replace view public.${v} as`);
      expect(at, v).toBeGreaterThan(0);
      // 119 에서 뺐던 관리자를 132 에서 다시 넣었다
      const v132 = read('132_admin_in_ranking.sql');
      const at2 = v132.indexOf(`create or replace view public.${v} as`);
      expect(at2, v).toBeGreaterThan(0);
      expect(v132.slice(at2, v132.indexOf(';', at2)), v).not.toContain('is_admin');
      expect(t).toContain(`grant select on public.${v} to anon, authenticated;`);
    }
    // 레벨 랭킹 지형 열은 097 의 정의 그대로
    expect(t).toContain("m.clears > 0 and m.map_id ~ '^[0-9]+-8$'), 0) + 1) as region");
  });
});

describe('139: 규칙 한 벌 — Edge Function twelve-action', () => {
  const t = read('139_twelve_action.sql');
  const body = (name: string) => {
    const i = t.indexOf(`create or replace function public.${name}(`);
    return i < 0 ? '' : t.slice(i, t.indexOf('$$;', i));
  };
  it('읽기 · 저장 SQL 은 service_role 만 (로그인한 사람 · anon 은 못 부른다)', () => {
    for (const sig of ['twelve_load(uuid, uuid, uuid)', 'twelve_commit(uuid, bigint, bigint, jsonb, text[], boolean)']) {
      expect(t).toContain(`revoke all on function public.${sig} from public, anon, authenticated;\ngrant execute on function public.${sig} to service_role;`);
      expect(t).not.toMatch(new RegExp(`grant execute on function public\\.${sig.split('(')[0]}\\([^)]*\\) to (anon|authenticated)`));
      expect(body(sig.split('(')[0])).toContain('security definer set search_path = public');
    }
    // 안에서만 쓰는 함수는 권한을 뺀다
    for (const name of ['_twelve_profile_init', '_twelve_profile_row']) expect(t).toMatch(new RegExp(`revoke all on function public\\.${name}\\(uuid\\) from public, anon, authenticated;`));
    expect(t).not.toMatch(/create table|drop /);
  });
  it('낙관적 잠금: version 열 · 낡으면 conflict · 예전 RPC 가 모두 거치는 _twelve_profile_row 가 version 을 올린다', () => {
    expect(t).toContain('alter table public.twelve_profiles add column if not exists version bigint not null default 0');
    expect(body('twelve_commit')).toContain("if pr.version <> p_version then raise exception 'conflict'; end if;");
    expect(body('twelve_commit')).toContain('version = version + 1');
    expect(body('_twelve_profile_row')).toContain('update public.twelve_profiles set version = version + 1 where user_id = p_user returning * into r;');
    // 예전 RPC 는 모두 _twelve_profile_row 를 부른다 (그래서 version 이 오른다)
    for (const name of ['twelve_state', 'twelve_start', 'twelve_finish', 'twelve_set_hero', 'twelve_set_mode', 'twelve_equip', 'twelve_unequip', 'twelve_lock', 'twelve_claim', 'twelve_sell', 'twelve_scrap', 'twelve_enhance', 'twelve_buy', 'twelve_tower_start', 'twelve_tower_floor', 'twelve_tower_end']) {
      expect(fn(name), name).toContain('public._twelve_profile_row(me)');
    }
  });
  it('저장은 규칙 밖의 일만: 시아코인 · 대원 검사 · 관리자 1만 (예전 SQL 도우미를 그대로 부른다)', () => {
    const c = body('twelve_commit');
    expect(c).toContain("sia := public._grant_sia_coin(p_user, 'twelve', ref) or sia;");
    expect(c).toContain('perform public._twelve_check_hero(p_user, ');
    expect(c).toContain('if p_entry and exists (select 1 from public.profiles where id = p_user and is_admin) then');
    expect(c).toContain('update public.twelve_profiles set coins = 10000, stones = 10000 where user_id = p_user;');
    expect(c).toContain('update public.wallets set sia_coins = 10000 where user_id = p_user;');
    // 판 씨앗은 읽기(load)의 state 안에만 — 화면에 주는 _twelve_state_json 은 그대로
    expect(body('twelve_load')).toContain("'seed', rn.seed");
    expect(fn('_twelve_state_json')).not.toContain('seed');
  });
  it('deploy.yml 에 twelve-action 배포 단계가 있다', () => {
    const deploy = readFileSync(new URL('../../../.github/workflows/deploy.yml', import.meta.url), 'utf8');
    expect(deploy).toContain('deploy_fn twelve-action --project-ref "$PROJECT_REF" --use-api --yes');
    expect(deploy).toMatch(/# Edge Function 배포 \([^\n]*시아열두길 동작 twelve-action\)/);
  });
});
