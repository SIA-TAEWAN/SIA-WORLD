import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { BAG, POTION } from '../src/data/economy';
import { HEROES } from '../src/data/heroes';
import { LIMITS, STARTER_ITEMS } from '../src/game/progress';

/**
 * 열두길 서버 SQL 중 지금 살아 있는 것만 본다 (149 부터 규칙은 supabase/functions/_shared/twelve/ 한 벌, SQL 은 저장 · 권한 · 돈).
 *   078 의 표(twelve_*) · _twelve_state_json · 139 의 twelve_load · twelve_commit · 132 의 랭킹 뷰 ·
 *   149 가 다시 정의한 _twelve_profile_init · twelve_load · _twelve_check_hero · _cat_progress_twelve (규칙 파일의 값을 그 자리에 적었다)
 * 옛 RPC 와 규칙 표 함수(078 · 094 · 101 · 102 · 103 · 107 · 109)는 149 가 지웠다. SQL 을 실제로 돌려 보는 것은 scripts/pg-action-check.ts.
 */
const read = (name: string) => readFileSync(new URL(`../../../supabase/migrations/${name}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const sql078 = read('078_twelve.sql');
const sql149 = read('149_twelve_drop_old_rpcs.sql');
const of = (t: string, name: string) => {
  const i = t.lastIndexOf(`create or replace function public.${name}(`);
  return i < 0 ? '' : t.slice(i, t.indexOf('$$;', i));
};

describe('149: 옛 RPC · 규칙 표 지우기', () => {
  const OLD_RPCS = [
    'twelve_state()', 'twelve_start(text, text, text)', 'twelve_finish(uuid, jsonb)', 'twelve_set_hero(text)', 'twelve_set_mode(text)',
    'twelve_equip(bigint)', 'twelve_unequip(text)', 'twelve_lock(bigint, boolean)', 'twelve_claim(bigint[])', 'twelve_sell(bigint[])',
    'twelve_scrap(bigint[])', 'twelve_enhance(bigint)', 'twelve_buy(text, int)', 'twelve_tower_start(int, text)',
    'twelve_tower_floor(uuid, int, int, jsonb)', 'twelve_tower_end(uuid, jsonb)',
  ];
  const LIVE = ['_twelve_state_json', '_twelve_profile_init', '_twelve_check_hero', '_cat_progress_twelve', 'twelve_load', 'twelve_commit'];
  const OLD_FILES = ['078_twelve.sql', '094_twelve_full.sql', '101_overlap_village_fix.sql', '102_admin_coins.sql', '103_twelve_admin_stones.sql', '107_review_1125.sql', '109_twelve_short_maps.sql'];

  it('예전에 만든 열두길 함수는 살아 있는 6개 말고 모두 지운다 (인자 모양까지 정확히)', () => {
    const made = new Set<string>();
    for (const f of [...OLD_FILES, '139_twelve_action.sql']) {
      for (const m of read(f).matchAll(/create or replace function public\.(_?twelve_\w+)\(/g)) made.add(m[1]);
    }
    const dropped = [...sql149.matchAll(/drop function if exists public\.(\w+)\(([^)]*)\);/g)];
    const names = dropped.map((m) => m[1]);
    expect(new Set(names).size).toBe(names.length);
    expect([...made].filter((n) => !LIVE.includes(n)).sort()).toEqual([...names].sort());
    for (const n of LIVE) expect(names).not.toContain(n);
    for (const sig of OLD_RPCS) expect(sql149).toContain(`drop function if exists public.${sig};`);
    // 인자 모양은 마지막 정의와 같아야 지워진다 (다르면 if exists 가 조용히 넘어간다)
    const all = OLD_FILES.map(read).join('\n');
    const norm = (t: string) =>
      t.replace(/\binteger\b/g, 'int').replace(/\s+default\s+[^,]+/g, '').split(',').map((a) => a.trim().split(/\s+/).pop()).filter(Boolean).join(', ');
    for (const [, name, args] of dropped) {
      const i = all.lastIndexOf(`create or replace function public.${name}(`);
      expect(i, name).toBeGreaterThanOrEqual(0);
      const head = all.slice(all.indexOf('(', i) + 1, all.indexOf(') returns', i));
      expect(norm(args), name).toBe(norm(head));
    }
    // 표 · 뷰는 지우지 않는다
    expect(sql149).not.toMatch(/drop (table|view)|alter table|create table/);
  });

  it('남는 함수는 지운 함수를 부르지 않는다 · 권한은 그대로', () => {
    const dropped = [...sql149.matchAll(/drop function if exists public\.(\w+)\(/g)].map((m) => m[1]);
    const live = [of(sql078, '_twelve_state_json'), of(sql149, '_twelve_profile_init'), of(sql149, 'twelve_load'), of(sql149, '_twelve_check_hero'),
      of(sql149, '_cat_progress_twelve'), of(read('139_twelve_action.sql'), 'twelve_commit')];
    for (const body of live) {
      expect(body.length).toBeGreaterThan(100);
      for (const d of dropped) expect(body, d).not.toContain(`public.${d}(`);
    }
    expect(sql149).toContain('revoke all on function public.twelve_load(uuid, uuid, uuid) from public, anon, authenticated;\ngrant execute on function public.twelve_load(uuid, uuid, uuid) to service_role;');
    for (const sig of ['_twelve_profile_init(uuid)', '_twelve_check_hero(uuid, text)', '_cat_progress_twelve(uuid)']) {
      expect(sql149).toContain(`revoke all on function public.${sig} from public, anon, authenticated;`);
    }
    expect(sql149).not.toMatch(/grant execute on function public\.\w+\([^)]*\) to (anon|authenticated)/);
    for (const n of ['_twelve_profile_init', 'twelve_load', '_twelve_check_hero', '_cat_progress_twelve']) expect(of(sql149, n), n).toContain('security definer set search_path = public');
  });

  it('twelve_load 는 139 그대로, 판 최대 시간만 값으로', () => {
    const now = of(sql149, 'twelve_load');
    const win = `win int := ${LIMITS.maxTime} + 60;`;
    expect(now).toContain(win);
    expect(now.replace(win, '')).toBe(of(read('139_twelve_action.sql'), 'twelve_load').replace("win int := public._twelve_const('max_time')::int + 60;", ''));
  });

  it('처음 프로필: 가방 · 물약 · 장비가 규칙 파일(emptyProfile)과 같다', () => {
    const body = of(sql149, '_twelve_profile_init');
    expect(body).toContain(`values (p_user, ${BAG.size}, '${JSON.stringify(POTION.start)}'::jsonb)`);
    expect(body).toContain(`foreach b in array array[${STARTER_ITEMS.map((b) => `'${b}'`).join(', ')}]::text[] loop`);
    expect(body).toContain('update public.twelve_profiles set eq_weapon = first_id, eq_armor = last_id where user_id = p_user;');
  });

  it('대원 검사: 대원 · 합류 지형이 HEROES 와 같고, 고양이는 071 의 _check_character', () => {
    const body = of(sql149, '_twelve_check_hero');
    const rows = [...body.matchAll(/\('(\w+)', (-?\d+)\)/g)].map((m) => [m[1], Number(m[2])]);
    expect(rows).toEqual(HEROES.map((h) => [h.id, h.hidden ? -1 : h.join]));
    expect(body).toContain("if not found then raise exception 'bad hero'; end if;");
    expect(body).toContain("perform public._check_character(p_user, p_hero, 'twelve');");
    expect(body).toContain("m.map_id = j::text || '-8' and m.clears > 0");
    expect(body).toContain("raise exception 'hero locked'");
  });

  it("고양이 조건: 보통 모드 최종보스맵 'final' 을 깼는지 (1/1)", () => {
    const body = of(sql149, '_cat_progress_twelve');
    expect(body).toContain("m.mode = 'normal' and m.map_id = 'final' and m.clears > 0");
    expect(body).toContain("'need', 1");
  });
});

describe('078: 표는 RLS 를 켜고 직접 쓰지 못한다', () => {
  it('표 9개', () => {
    const tables = [...new Set(sql078.match(/create table if not exists public\.(twelve_\w+)/g)!.map((s) => s.split('public.')[1]))];
    expect(tables.sort()).toEqual(['twelve_codex', 'twelve_items', 'twelve_keys', 'twelve_maps', 'twelve_pity', 'twelve_profiles', 'twelve_runs', 'twelve_tower', 'twelve_tower_runs']);
    for (const t of tables) {
      expect(sql078).toContain(`alter table public.${t} enable row level security;`);
      expect(sql078).toContain(`revoke all on public.${t} from anon, authenticated;`);
      expect(sql078).not.toMatch(new RegExp(`grant (insert|update|delete|all)[^;]*on public\\.${t} `));
    }
  });
  it('화면에 주는 _twelve_state_json 에는 판 씨앗이 없다', () => expect(of(sql078, '_twelve_state_json')).not.toContain('seed'));
  it('게임 오픈 여부는 닫힌 채로 추가', () => expect(sql078).toContain("('game_open:twelve', 'false'::jsonb)"));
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
    for (const name of ['_twelve_profile_init']) expect(t).toMatch(new RegExp(`revoke all on function public\\.${name}\\(uuid\\) from public, anon, authenticated;`));
    expect(t).not.toMatch(/create table|drop /);
  });
  it('낙관적 잠금: version 열 · 낡으면 conflict · 저장마다 version + 1', () => {
    expect(t).toContain('alter table public.twelve_profiles add column if not exists version bigint not null default 0');
    expect(body('twelve_commit')).toContain("if pr.version <> p_version then raise exception 'conflict'; end if;");
    expect(body('twelve_commit')).toContain('version = version + 1');
  });
  it('저장은 규칙 밖의 일만: 해피코인 · 대원 검사 · 관리자 1만 (예전 SQL 도우미를 그대로 부른다)', () => {
    const c = body('twelve_commit');
    expect(c).toContain("sia := public._grant_sia_coin(p_user, 'twelve', ref) or sia;");
    expect(c).toContain('perform public._twelve_check_hero(p_user, ');
    expect(c).toContain('if p_entry and exists (select 1 from public.profiles where id = p_user and is_admin) then');
    expect(c).toContain('update public.twelve_profiles set coins = 10000, stones = 10000 where user_id = p_user;');
    expect(c).toContain('update public.wallets set sia_coins = 10000 where user_id = p_user;');
    // 판 씨앗은 읽기(load)의 state 안에만 — 화면에 주는 _twelve_state_json 은 그대로
    expect(body('twelve_load')).toContain("'seed', rn.seed");
    expect(of(sql078, '_twelve_state_json')).not.toContain('seed');
  });
  it('deploy.yml 에 twelve-action 배포 단계가 있다', () => {
    const deploy = readFileSync(new URL('../../../.github/workflows/deploy.yml', import.meta.url), 'utf8');
    expect(deploy).toContain('deploy_fn twelve-action --project-ref "$PROJECT_REF" --use-api --yes');
    expect(deploy).toMatch(/# Edge Function 배포 \([^\n]*시아열두길 동작 twelve-action\)/);
  });
});

describe('184: 판을 서버가 다시 돌려 본다 — 판 줄의 sim', () => {
  const t = read('184_twelve_verify.sql');
  const sql139 = read('139_twelve_action.sql');
  it('twelve_load · twelve_commit 의 마지막 정의는 184 (twelve_load 는 189 = 184 그대로 + 맨 앞 닫힌 게임 검사 한 줄; 뒤 파일이 다시 정의하면 이 시험을 옮긴다)', () => {
    const files = readdirSync(new URL('../../../supabase/migrations/', import.meta.url)).filter((f) => f.endsWith('.sql')).sort();
    const want: Record<string, string> = { twelve_load: '189_require_open.sql', twelve_commit: '20261208070358_twelve_missions.sql' };
    for (const name of ['twelve_load', 'twelve_commit']) {
      const last = files.filter((f) => read(f).includes(`create or replace function public.${name}(`)).pop();
      expect(last, name).toBe(want[name]);
    }
    const line = "  if p_run is null and p_tower is null then perform public._require_open('twelve', p_user); end if;\n";
    const n189 = of(read('189_require_open.sql'), 'twelve_load');
    expect(n189).toContain(line);
    expect(n189.replace(line, '')).toBe(of(t, 'twelve_load'));
  });
  it('twelve_commit 의 마지막 정의 (20261207074528) = 184 의 모든 줄 + 끝난 판마다 _mark_play 한 번', () => {
    const now = of(read('20261207074528_twelve_play_mark.sql'), 'twelve_commit');
    const lines = new Set(now.split('\n'));
    for (const l of of(t, 'twelve_commit').split('\n')) expect(lines.has(l), l).toBe(true);
    expect(now).toContain("if run_done is not null then perform public._mark_play(p_user, 'twelve', run_done); end if;");
    expect(now).toContain("if tower_done is not null then perform public._mark_play(p_user, 'twelve', 'tower:' || tower_done); end if;");
    // 해피코인(_grant_sia_coin) 다음에 적어야 코인을 받은 맵 판에 표시가 따로 생기지 않는다
    expect(now.indexOf('_mark_play')).toBeGreaterThan(now.indexOf('_grant_sia_coin'));
    const file = read('20261207074528_twelve_play_mark.sql');
    expect(file).toContain('revoke all on function public.twelve_commit(uuid, bigint, bigint, jsonb, text[], boolean) from public, anon, authenticated;');
    expect(file).toContain('grant execute on function public.twelve_commit(uuid, bigint, bigint, jsonb, text[], boolean) to service_role;');
  });
  it('twelve_commit 의 마지막 정의 (20261208070358) = 20261207074528 의 모든 줄 (머리 · 답 줄 빼고) + 하루 미션 (p_missions → _mission_add)', () => {
    const prev = of(read('20261207074528_twelve_play_mark.sql'), 'twelve_commit');
    const file = read('20261208070358_twelve_missions.sql');
    const now = of(file, 'twelve_commit');
    const lines = new Set(now.split('\n'));
    for (const l of prev.split('\n')) {
      if (l.startsWith('create or replace function') || l.includes("'ids', ids, 'run', run_id")) continue;
      expect(lines.has(l), l).toBe(true);
    }
    expect(now).toContain('p_entry boolean, p_missions jsonb default null) returns jsonb');
    expect(now).toContain("v_mis := public._mission_add('twelve', p_user, p_missions);");
    expect(now).toContain("public._mission_const('twelve') is not null");
    expect(now).toContain("'sia', sia, 'missions', v_mis);");
    // 미션은 해피코인 · 판 끝냄 표시 다음 (잠금 순서: 프로필 줄 → 지갑 줄)
    expect(now.indexOf('_mission_add')).toBeGreaterThan(now.indexOf('_mark_play'));
    expect(file).toContain('drop function if exists public.twelve_commit(uuid, bigint, bigint, jsonb, text[], boolean);');
    expect(file).toContain('revoke all on function public.twelve_commit(uuid, bigint, bigint, jsonb, text[], boolean, jsonb) from public, anon, authenticated;');
    expect(file).toContain('grant execute on function public.twelve_commit(uuid, bigint, bigint, jsonb, text[], boolean, jsonb) to service_role;');
  });
  it("twelve_load 는 149 그대로, 판 줄의 sim · 탑 판 시작 시각 · 앞의 깨지 못한 판 수(fails, '안 쓰러지고' 별)만 더 읽는다", () => {
    const now = of(t, 'twelve_load');
    expect(now).toContain("j_run := j_run || jsonb_build_object('fails', fails);");
    expect(now).toContain('exit when pr.map_id <> rn.map_id or pr.mode <> rn.mode or coalesce(pr.cleared, false)');
    expect(now).toContain("'done', rn.finished_at is not null, 'sim', rn.sim);");
    expect(now).toContain("'startedAt', floor(extract(epoch from tr.started_at) * 1000)::bigint, 'sim', tr.sim);");
    const back = now
      .replace('  pr public.twelve_runs;\n  fails int := 0;\n  chain timestamptz;\n', '')
      .replace(/      -- 이 판 앞에 이어서[\s\S]*?jsonb_build_object\('fails', fails\);\n/, '')
      .replace(", 'sim', rn.sim);", ');')
      .replace(",\n        'startedAt', floor(extract(epoch from tr.started_at) * 1000)::bigint, 'sim', tr.sim);", ');');
    expect(back).toBe(of(sql149, 'twelve_load'));
  });
  it('twelve_commit 은 139 그대로, sim 을 적는 자리만 더했다', () => {
    const now = of(t, 'twelve_commit');
    for (const line of [
      "exp = (x ->> 'exp')::int, coins = (x ->> 'coins')::int, report = x -> 'report', sim = null",
      "elsif jsonb_typeof(x) = 'object' and jsonb_typeof(x -> 'sim') = 'object' then",
      'insert into public.twelve_runs (user_id, map_id, mode, hero, seed, level, coin_pct, started_at, sim)',
      "sim = case when (x ->> 'done')::boolean then null when jsonb_typeof(x -> 'sim') = 'object' then x -> 'sim' else sim end",
      'insert into public.twelve_tower_runs (user_id, hero, seed, coin_pct, start_floor, floor, base_time, played, started_at, floor_at, sim)',
    ]) expect(now).toContain(line);
    // 해피코인 · 잠금은 139 와 같은 줄
    for (const line of ["sia := public._grant_sia_coin(p_user, 'twelve', ref) or sia;", "if pr.version <> p_version then raise exception 'conflict'; end if;", 'version = version + 1']) {
      expect(now).toContain(line);
      expect(of(sql139, 'twelve_commit')).toContain(line);
    }
  });
  it('권한: service_role 만 · 표는 열만 더한다', () => {
    for (const sig of ['twelve_load(uuid, uuid, uuid)', 'twelve_commit(uuid, bigint, bigint, jsonb, text[], boolean)']) {
      expect(t).toContain(`revoke all on function public.${sig} from public, anon, authenticated;\ngrant execute on function public.${sig} to service_role;`);
    }
    expect(t).not.toMatch(/grant execute on function public\.\w+\([^)]*\) to (anon|authenticated)/);
    expect(t).toContain('alter table public.twelve_runs add column if not exists sim jsonb;');
    expect(t).toContain('alter table public.twelve_tower_runs add column if not exists sim jsonb;');
    expect(t).not.toMatch(/create table|drop |grant (select|insert|update|delete|all) on/);
  });
});
