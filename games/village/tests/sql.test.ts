import { readFileSync } from 'node:fs';
import { MONUMENTS, STAT_IDS } from '../src/data/monuments';
import { BUILDING, isMonument, isReward } from '../src/data/buildings';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { CONST, FISH, GRID_MAX, HALL_AT, LAND_SIZES, SPECIALTIES, START_RES, kstDay } from '../src/data/balance';
import { BUILDINGS } from '../src/data/buildings';
import { CAT_LAND_STAGE, CAT_PRICE, RESIDENTS } from '../src/data/residents';

/**
 * 시아마을의 SQL (supabase/migrations/047_village.sql ~ 148). 148 부터 SQL 에는 규칙이 없다 — 저장 · 권한 · 돈 · 읽기만 남는다
 * (규칙은 supabase/functions/_shared/village/ 한 벌, Edge Function village-action). 여기서는
 *   · 남은 함수가 정해진 것뿐이고, 남은 함수가 지운 함수를 부르지 않는지
 *   · SQL 에 남은 목록(주민 순서 · 기념물 목록 · 하루 칭찬 수)과 표의 기본값 · 제약이 게임 데이터와 같은지
 *   · 권한 (security definer · revoke / grant · RLS)
 * 를 본다. 뒤 마이그레이션이 같은 함수를 다시 정의하면 아래 목록에 그 파일을 더한다 (뒤 파일의 정의가 실제 값이다).
 */
export const FILES = ['047_village.sql', '049_village_buildings.sql', '050_village_coin.sql', '051_village_residents.sql', '052_village_ranking.sql', '053_village_monuments.sql', '054_village_tune.sql', '059_village_review.sql', '062_village_admin.sql', '063_village_admin_free.sql', '064_village_admin_visit.sql', '077_cat_village.sql', '081_village_monuments2.sql', '091_village_praise_inbox.sql', '099_village_new_games.sql', '101_overlap_village_fix.sql', '131_village_wall_dir.sql', '138_village_action.sql', '148_village_drop_old_rpcs.sql', '163_village_update.sql', '165_village_review.sql', '20261207032041_village_monuments_more.sql', '20261209055327_village_monument_card2.sql', '20261215093652_village_fun.sql'];
const read = (f: string) => readFileSync(fileURLToPath(new URL(`../../../supabase/migrations/${f}`, import.meta.url)), 'utf8').replace(/\r\n/g, '\n');
/** 101 은 돌격대 · 열두길 함수도 함께 다시 정의한다 — 마을 부분(3.)만 읽는다 */
const MARK_101 = '-- ---------- 3. 시아마을';
const readVillage = (f: string) => (f === '101_overlap_village_fix.sql' ? read(f).slice(read(f).indexOf(MARK_101)) : read(f));
const sql = FILES.map(readVillage).join('\n');
const m148 = read('148_village_drop_old_rpcs.sql');
const m165 = read('165_village_review.sql');

/** 148 이 지운 함수 + 165 가 지운 칭찬 껍데기 */
const DROPPED = [...(m148 + m165).matchAll(/^drop function if exists public\.(\w+)\(/gm)].map((m) => m[1]);
/** 지금 있는 함수 (만든 적이 있고 148 이 지우지 않은 것) */
const LIVE = [...sql.matchAll(/create or replace function public\.(\w+)\(/g)].map((m) => m[1]).filter((f, i, a) => a.indexOf(f) === i && !DROPPED.includes(f));

/** 함수 하나의 (마지막) 본문 — 지운 함수는 없다 */
function body(name: string): string {
  expect(DROPPED, `${name} 은 148 에서 지웠다`).not.toContain(name);
  const at = sql.lastIndexOf(`create or replace function public.${name}(`);
  expect(at, name).toBeGreaterThan(0);
  return sql.slice(at, sql.indexOf('$$;', at));
}
/** 값 하나: 'a' → a, 12 → 12, array[1, 2] → [1, 2] */
const value = (c: string): unknown => {
  const t = c.trim();
  if (t.startsWith('array[')) return t.slice(6, -1).split(',').map((v) => Number(v));
  return t.startsWith("'") ? t.slice(1, -1) : Number(t);
};
/** values 줄: ('a', 1, array[1, 2]) → ['a', 1, [1, 2]] */
const rows = (name: string) =>
  [...body(name).matchAll(/^\s*\((.+)\),?\s*$/gm)].map((m) => (m[1].match(/\s*array\[[^\]]*\]|[^,]+/g) ?? []).map(value));

/** 화면(로그인한 사람)이 부르는 함수 */
const OPEN = ['village_praise_inbox', 'village_praise_seen', 'village_visit'];
/** Edge Function village-action(service_role)만 부르는 함수 */
const SERVICE = ['village_commit', 'village_fest_commit', 'village_fest_info', 'village_load', 'village_load_target', 'village_praise_commit', 'village_seori_commit'];
/** 138 ~ 147 의 화면이 부르던 칭찬 RPC — 148 이 거절만 하는 껍데기로 바꿨고 165 가 지웠다 */
const STUB = ['village_praise'];
/** 안에서만 쓰는 함수 */
const INNER = [
  '_cat_progress_village', '_spend_sia_coin', '_village_admin', '_village_at', '_village_cat_owned', '_village_game_stats', '_village_json', '_village_keep', '_village_kst_day',
  '_village_monument_defs', '_village_ms', '_village_now', '_village_praise_per_day', '_village_residents', '_village_visit_json',
];

describe('148: 예전 RPC · SQL 규칙을 지웠다', () => {
  it('남은 함수는 정해진 것뿐이다 (그 밖에 마을 SQL 이 만든 함수는 모두 148 이 지운다)', () => {
    expect([...LIVE].sort()).toEqual([...OPEN, ...SERVICE, ...INNER].sort());
    // 예전 RPC (화면이 부르던 것)는 모두 지웠다
    for (const f of ['village_state', 'village_build', 'village_move', 'village_harvest', 'village_upgrade', 'village_claim_goal', 'village_craft', 'village_sell', 'village_store', 'village_place',
      'village_turn', 'village_expand', 'village_feast', 'village_assign', 'village_request_done', 'village_request_skip', 'village_daily_claim', 'village_rename', 'village_monuments',
      'village_admin_set_state', '_village_settle', '_village_refresh', '_village_prosperity', '_village_state_json', '_village_profile_row', '_village_const', '_village_types']) {
      expect(DROPPED, f).toContain(f);
    }
    // 표는 지우지 않는다
    expect(m148).not.toMatch(/drop (table|view)/);
  });

  it('남은 함수는 지운 함수를 부르지 않는다', () => {
    for (const f of LIVE) {
      const calls = [...body(f).matchAll(/public\.(_?\w+)\(/g)].map((m) => m[1]).filter((x) => x !== f);
      for (const c of calls) expect(DROPPED, `${f} → ${c}`).not.toContain(c);
    }
    // 148 이 다시 정의한 _village_visit_json 은 _village_const 대신 _village_praise_per_day
    expect(body('_village_visit_json')).toContain('greatest(0, public._village_praise_per_day()');
  });

  it('지우는 줄 뒤에 지운 이름을 다시 만들지 않는다', () => {
    const firstDrop = m148.indexOf('drop function if exists');
    const made = [...m148.slice(firstDrop).matchAll(/create or replace function public\.(\w+)\(/g)].map((m) => m[1]);
    // 148 이 다시 만든 것은 거절만 하는 칭찬 껍데기 하나 (165 가 지웠다). 165 는 지운 뒤 지운 이름을 다시 만들지 않는다
    expect(made).toEqual(STUB);
    const made165 = [...m165.matchAll(/create or replace function public\.(\w+)\(/g)].map((m) => m[1]);
    for (const f of made165) expect(DROPPED).not.toContain(f);
  });

  it('148 이 남긴 칭찬 껍데기 village_praise(uuid) 는 165 가 지웠다 (지금 화면은 부르지 않는다)', () => {
    expect(m165).toContain('drop function if exists public.village_praise(uuid);');
    expect(DROPPED).toContain('village_praise');
    expect(LIVE).not.toContain('village_praise');
    const api = readFileSync(fileURLToPath(new URL('../src/net/api.ts', import.meta.url)), 'utf8');
    expect(api).not.toContain("'village_praise'");
  });
});

describe('SQL 에 남은 목록 · 표가 게임 데이터와 같다', () => {
  it('주민 순서 (_village_residents: _village_json · _village_visit_json 의 주민 차례)', () => {
    expect(rows('_village_residents')).toEqual(RESIDENTS.map((r, i) => [r.id, i + 1, r.level, r.work]));
  });

  it('하루 칭찬 수 (_village_praise_per_day: 구경 화면의 남은 칭찬 · village_praise_commit)', () => {
    expect(Number(/\$\$ select (\d+) $/.exec(body('_village_praise_per_day'))?.[1])).toBe(CONST.praise_per_day);
  });

  it('서버 날짜: 한국 시간 2026-01-01 = 0 (칭찬은 하루에 한 마을 한 번)', () => {
    expect(body('_village_kst_day')).toContain("((p_at at time zone 'Asia/Seoul')::date - date '2026-01-01')::int");
    expect(kstDay(Date.UTC(2025, 11, 31, 15, 0, 0))).toBe(0);
    expect(kstDay(Date.UTC(2025, 11, 31, 14, 59, 59))).toBe(-1);
    expect(kstDay(Date.UTC(2026, 10, 19, 15, 0, 0))).toBe(323);
  });

  it('고양이 (077): 살 수 있는 조건 · 값 · 산 것', () => {
    const cat = RESIDENTS[RESIDENTS.length - 1];
    expect([cat.id, cat.level, cat.work, cat.buy]).toEqual(['cat', 0, '', true]);
    expect(RESIDENTS.filter((r) => r.buy).map((r) => r.id)).toEqual(['cat']);
    // 조건: 땅 3단계 (071 의 _character_progress 가 부른다)
    const pg = body('_cat_progress_village').replace(/\s+/g, ' ');
    expect(pg).toContain(`'need', ${CAT_LAND_STAGE})`);
    expect(pg).toContain('select p.land_stage from public.village_profiles p where p.user_id = p_user');
    expect(LAND_SIZES[CAT_LAND_STAGE]).toBe(14);
    // 값 · 게임 id 는 071 과 같다
    const c71 = read('071_characters.sql');
    expect(read('175_coin_discount.sql')).toContain(`when 'cat' then ${CAT_PRICE}`); // 값은 175 에서 다시 정했다
    expect(/function public\._character_games\(\)[\s\S]*?array\[([^\]]+)\]/.exec(c71)![1]).toContain("'village'");
    expect(body('_village_cat_owned')).toContain("game = 'village' and character_id = 'cat'");
    expect(body('_village_json')).toContain("'catOwned', public._village_cat_owned(p_user),");
    expect(BUILDING.gift_cat.points).toBe(BUILDING.gift_pig.points);
  });

  it('새 마을: 자원 · 마을 회관 자리 · 표의 제약', () => {
    const { special, ...rest } = START_RES;
    expect(special).toBe(0);
    // 마지막으로 정한 기본값 (163 에서 과일을 더했다. 특산품은 _village_json 이 0 으로 채운다)
    const defaults = [...sql.matchAll(/resources (?:jsonb not null|set) default '([^']+)'::jsonb/g)].map((m) => m[1]);
    expect(defaults.at(-1)).toBe(JSON.stringify(rest));
    expect(body('_village_json')).toContain("'resources', jsonb_build_object('special', 0, 'fruit', 0, 'fish', 0, 'jam', 0, 'charcoal', 0, 'gulbi', 0, 'makgeolli', 0, 'pottery', 0, 'yakgwa', 0) || p.resources");
    // 저장은 규칙이 보낸 자원 칸을 모두 (새 자원이 생겨도 village_commit 을 고치지 않는다)
    expect(body('village_commit')).toContain("resources = resources || coalesce((select jsonb_object_agg(e.k, (e.v #>> '{}')::bigint)");
    expect(body('village_load')).toContain(`values (p_user, 'hall', ${HALL_AT.x}, ${HALL_AT.y}, 'done', t, t)`);
    expect(sql).toContain(`x int not null check (x between 0 and ${GRID_MAX - 1})`);
    expect(sql).toContain(`level int not null default 1 check (level between 1 and ${CONST.max_level})`);
    expect(sql).toContain(`level int not null default 1 check (level between 1 and ${CONST.building_max_level})`);
    expect(sql).toContain(`land_stage int not null default 0 check (land_stage between 0 and ${LAND_SIZES.length - 1})`);
  });

  it('기념물 (053 · 081 · 099 · 20261207 더하기): 목록 · 다른 게임의 기록은 읽기만', () => {
    expect(rows('_village_monument_defs')).toEqual(MONUMENTS.map((m, i) => [m.id, i + 1, m.stat, m.need]));
    // 기념물은 지을 수 없는 장식물이고 (열리는 레벨 99), 번영도 점수가 장식물보다 높다
    const best = Math.max(...BUILDINGS.filter((d) => d.kind === 'deco' && !isReward(d.id)).map((d) => d.points));
    for (const m of MONUMENTS) {
      const d = BUILDING[m.id];
      expect([d.kind, d.unlock, d.coin, d.sia], m.id).toEqual(['deco', [99], 0, 0]);
      expect(d.points, m.id).toBeGreaterThan(best);
    }
    expect(MONUMENTS.map((m) => m.id)).toEqual(BUILDINGS.filter((d) => isMonument(d.id)).map((d) => d.id));
    const st = body('_village_game_stats');
    for (const k of STAT_IDS) expect(st, k).toContain(`'${k}'`);
    // 다른 게임의 표는 읽기만 한다. 디펜스 표는 없을 수도 있다
    expect(st).not.toMatch(/\b(insert|update|delete)\b/);
    expect(st).toContain("if to_regclass('public.defense_stages') is not null then");
    // 다른 게임의 표 · 함수가 하나 없어도 나머지는 읽는다 (그 기록만 0)
    for (const t of ['player_points', 'volleyball_rankings', 'race_records', 'survival_profiles', 'wallet_logs', 'roulette_bets', 'charge_profiles', 'charge_endless', 'finger_profiles', 'finger_tower',
      'twelve_keys', 'twelve_maps', 'twelve_tower', 'daily_scores', 'race_weekly',
      // 2026-12-07 village_monuments_more: 나중에 나온 게임 15개
      'tower_profiles', 'card_heroes', 'ace_profiles', 'pang_profiles', 'block_bests', 'swipe_bests', 'fruit_bests', 'box_profiles', 'traffic_profiles',
      'wall_rankings', 'nyang_profiles', 'walk_profiles', 'bubble_profiles', 'war_profiles', 'dungeon_profiles']) {
      const at = st.indexOf(`public.${t}`);
      expect(at, t).toBeGreaterThan(0);
      expect(st.slice(at, st.indexOf('end;', at)), t).toContain('exception when undefined_table');
      expect(st.lastIndexOf('begin', at), t).toBeGreaterThan(st.lastIndexOf('end;', at));
    }
    expect(st).toContain("if to_regprocedure('public._survival_map_cleared(uuid, text, text[])') is not null then");
    for (const f of LIVE) if (f !== '_village_game_stats') expect(body(f), f).not.toMatch(/player_points|volleyball_rankings|race_records|survival_|wallet_logs|roulette_bets|defense_|public\.charge_|public\.finger_|public\.twelve_|daily_scores|race_weekly/);
    // 다른 게임의 기록을 읽는 곳은 village_load 하나 (state · monuments 동작일 때만)
    expect(LIVE.filter((f) => f !== '_village_game_stats' && body(f).includes('public._village_game_stats(')).sort()).toEqual(['village_load']);
    expect(body('_village_json')).toContain("'monuments', coalesce((");
  });

  it('101: 장원 깃발 · 주간 시상대는 아직 바뀔 수 있는 어제 · 지난주를 세지 않는다 (나머지는 099 그대로, 권한도 같다)', () => {
    const st = body('_village_game_stats');
    expect(read('101_overlap_village_fix.sql').indexOf(MARK_101)).toBeGreaterThan(0);
    expect(st).toContain('where d.user_id = p_user and d.day < public._daily_day() - 1');
    expect(st).toContain('where w.week < public._race_week(public._daily_day() - 1)) r');
    const fnOf = (f: string) => {
      const t = read(f);
      const i = t.indexOf('create or replace function public._village_game_stats(');
      const end = 'revoke all on function public._village_game_stats(uuid) from public, anon, authenticated;';
      return t.slice(i, t.indexOf(end, i) + end.length)
        .replace(/\n  -- 099 오늘의 도전[^\n]*(\n  --[^\n]*)*/, '\n  -- (오늘의 도전 주석)')
        .replace(/\n  -- 099 시아레이스 주간[^\n]*(\n  --[^\n]*)*/, '\n  -- (주간 주석)')
        .replace("d.day < public._daily_day() - 1", "d.day < (now() at time zone 'Asia/Seoul')::date")
        .replace('w.week < public._race_week(public._daily_day() - 1)', "w.week < date_trunc('week', ((now() at time zone 'Asia/Seoul')::date)::timestamp)::date");
    };
    expect(fnOf('101_overlap_village_fix.sql')).toBe(fnOf('099_village_new_games.sql'));
    expect(fnOf('101_overlap_village_fix.sql')).toContain('language plpgsql stable security definer set search_path = public as $$');
  });

  it('닫힌 상태로 시작한다', () => {
    expect(sql).toContain("insert into public.app_settings (key, value) values ('game_open:village', 'false'::jsonb) on conflict (key) do nothing;");
  });
});

describe('SQL 의 권한 규칙', () => {
  /** 읽기만 하는 함수 (구경 · 받은 칭찬) */
  const READ_ONLY = ['village_visit', 'village_praise_inbox'];
  /** 내 칸 하나만 고치는 함수 (091: 칭찬을 본 시각) */
  const OWN_FIELD = { village_praise_seen: 'update public.village_profiles set praise_seen_at = greatest(praise_seen_at, want) where user_id = me' } as Record<string, string>;
  const sig = (f: string) => new RegExp(`public\\.${f}\\([^;]*\\)`);

  it('안에서만 쓰는 함수(_로 시작)는 아무에게도 실행 권한을 주지 않는다', () => {
    for (const f of INNER) {
      expect(sql, f).toMatch(new RegExp(`revoke all on function public\\.${f}\\([^;]*\\) from public, anon, authenticated;`));
      expect(sql, f).not.toMatch(new RegExp(`grant execute on function public\\.${f}\\(`));
    }
  });

  it('화면이 부르는 함수는 security definer + search_path 고정, 로그인한 사람에게만, 읽기 · 내 칸 하나만', () => {
    for (const f of OPEN) {
      const b = body(f);
      expect(b, f).toContain('security definer set search_path = public');
      expect(sql, f).toMatch(new RegExp(`revoke all on function ${sig(f).source} from public, anon;`));
      expect(sql, f).toMatch(new RegExp(`grant execute on function ${sig(f).source} to authenticated;`));
      expect(b, f).toContain("raise exception 'need login'");
      if (READ_ONLY.includes(f)) expect(b, f).not.toMatch(/\b(insert|update|delete)\b/);
      else {
        expect(b.replace(/\s+/g, ' '), f).toContain(OWN_FIELD[f]);
        expect(b.match(/\b(insert|update|delete)\b/g), f).toEqual(['update']);
      }
    }
  });

  it('저장 · 읽기 · 칭찬 저장은 service_role(Edge Function)만 부른다', () => {
    for (const f of SERVICE) {
      expect(body(f), f).toContain('security definer set search_path = public');
      expect(sql, f).toMatch(new RegExp(`revoke all on function ${sig(f).source} from public, anon, authenticated;`));
      expect(sql, f).toMatch(new RegExp(`grant execute on function ${sig(f).source} to service_role;`));
      expect(sql, f).not.toMatch(new RegExp(`grant execute on function ${sig(f).source} to (anon|authenticated)`));
    }
  });

  it('표는 RLS를 켜고 직접 쓰는 권한이 없다', () => {
    for (const t of ['village_profiles', 'village_buildings', 'sia_coin_spends', 'village_residents', 'village_requests', 'village_praises', 'village_monuments']) {
      expect(sql).toContain(`alter table public.${t} enable row level security;`);
      expect(sql).toContain(`revoke all on public.${t} from anon, authenticated;`);
      expect(sql).toContain(`grant select on public.${t} to authenticated;`);
      expect(sql).not.toMatch(new RegExp(`grant (insert|update|delete|all)[^;]* on public\\.${t} `));
    }
  });

  it('해피코인: 쓰는 함수는 지갑 줄을 잠그고, 받는 기록 표와 섞지 않는다. 잠금 순서는 마을 → 지갑', () => {
    const sp = body('_spend_sia_coin').replace(/\s+/g, ' ');
    expect(sp).toContain('select sia_coins into bal from public.wallets where user_id = p_user for update;');
    expect(sp).toContain("if bal is null or bal < p_amount then raise exception 'not enough coin'; end if;");
    expect(sp).toContain('insert into public.sia_coin_spends');
    expect(sp).not.toContain('sia_coin_logs');
    const c = body('village_commit');
    expect(c.indexOf('for update')).toBeLessThan(c.indexOf('public._spend_sia_coin('));
    expect(c).toContain("perform public._spend_sia_coin(p_user, p_spend, 'village', p_spend_ref);");
    expect(LIVE.filter((f) => f !== '_spend_sia_coin' && body(f).includes('_spend_sia_coin(')).sort()).toEqual(['village_commit']);
    // 이 게임 안에서는 해피코인을 주지 않는다 (PRD 4장)
    expect(sql).not.toContain('_grant_sia_coin(');
  });

  it('랭킹 뷰 · 구경 (052 · 063 · 064)', () => {
    const at = sql.lastIndexOf('create or replace view public.village_ranking as');
    expect(at).toBeGreaterThan(0);
    const view = sql.slice(at, sql.indexOf(';', at)).replace(/\s+/g, ' ');
    expect(view).toContain('order by v.prosperity desc, v.prosperity_at asc, v.user_id');
    expect(view).toContain('(count(*) over ())::int as total');
    // 랭킹에는 관리자 계정이 나오지 않는다 (순위 번호도 차지하지 않는다)
    expect(view).toContain('where not coalesce(p.is_admin, false)');
    for (const col of ['user_id', 'nickname', 'village_name', 'level', 'prosperity', 'achieved_at', 'place', 'total']) expect(view).toMatch(new RegExp(`[ .]${col}[, ]`));
    expect(sql).toContain('revoke all on public.village_ranking from anon, authenticated;');
    expect(sql).toContain('grant select on public.village_ranking to anon, authenticated;');
    const av = sql.slice(sql.lastIndexOf('create or replace view public.village_admin_villages as'));
    expect(av.slice(0, av.indexOf(';')).replace(/\s+/g, ' ')).toContain('where coalesce(p.is_admin, false)');
    expect(av).toContain('grant select on public.village_admin_villages to authenticated;');
    // 구경: 자원 · 해피코인 · 부탁은 보내지 않는다
    const vj = body('_village_visit_json');
    for (const no of ['resources', 'sia_coins', 'village_requests', 'goal', 'market_', 'exp', 'fish_cast', 'fish_n']) expect(vj, no).not.toContain(no);
    // 도감은 칸 수만 (칭호 강태공)
    expect(vj).toContain("'fishDex', jsonb_array_length(v.fish_dex)");
    // 165: 쌓기 시작한 시각 (구경하는 수박밭이 익었는지 — 규칙 accStart 와 같은 식, 익는 시간은 SQL 에 없다)
    expect(vj).toContain("'accAt', coalesce(public._village_ms(case when b.banked > 0 and b.acc_from is not null then b.acc_from else b.last_collected_at end), 0)");
    expect(sql).toContain('check (from_user_id <> to_user_id)');
  });

  it('관리자인지는 _village_admin(화면에 보내기)과 village_commit(들어올 때 1만)만 본다', () => {
    expect(LIVE.filter((f) => !['_village_admin', 'village_commit'].includes(f) && body(f).includes('is_admin'))).toEqual([]);
    expect(body('_village_admin')).toContain('select coalesce((select p.is_admin from public.profiles p where p.id = p_user), false)');
    const c = body('village_commit').replace(/\s+/g, ' ');
    expect(c).toContain('if coalesce(p_entry, false) and exists (select 1 from public.profiles where id = p_user and is_admin) then');
    expect(c).toContain("resources = jsonb_set(resources, '{coin}', '10000'::jsonb)");
    expect(c).toContain('update public.wallets set sia_coins = 10000 where user_id = p_user;');
  });
});

describe('138 · 148: Edge Function village-action', () => {
  const fnSrc = readFileSync(fileURLToPath(new URL('../../../supabase/functions/village-action/index.ts', import.meta.url)), 'utf8');

  it('deploy.yml 이 함수를 배포한다', () => {
    const deploy = readFileSync(fileURLToPath(new URL('../../../.github/workflows/deploy.yml', import.meta.url)), 'utf8');
    expect(deploy).toContain('deploy_fn village-action');
  });

  it('저장은 낡은 version 을 conflict 로 (잠근 뒤에 본다)', () => {
    const c = body('village_commit');
    expect(c).toContain("if pr.version <> p_version then raise exception 'conflict'; end if;");
    expect(c.indexOf('for update')).toBeLessThan(c.indexOf("raise exception 'conflict'"));
    // 받은 칭찬 수는 칭찬 저장만 바꾼다 (규칙의 상태로 덮어쓰지 않는다)
    expect(c).not.toContain('praise_count');
  });

  it('칭찬 저장 (148): 두 줄을 작은 id 부터 잠그고, 내 version 을 보고, 받는 쪽 기록 · version 을 바꾼 뒤 내 마을을 village_commit 으로', () => {
    const p = body('village_praise_commit').replace(/\s+/g, ' ');
    const i = (s: string) => {
      const at = p.indexOf(s);
      expect(at, s).toBeGreaterThan(0);
      return at;
    };
    const lockTarget = i('if p_target is not null and p_target < p_user then perform 1 from public.village_profiles where user_id = p_target for update; end if;');
    const lockMe = i('select version into v from public.village_profiles where user_id = p_user for update;');
    const conflict = i("if v <> p_version then raise exception 'conflict'; end if;");
    const noVillage = i("if not found then raise exception 'no village'; end if;");
    const already = i("raise exception 'already praised'");
    const limit = i(">= public._village_praise_per_day() then raise exception 'praise limit'");
    const ins = i('insert into public.village_praises (from_user_id, to_user_id, day, created_at) values (p_user, p_target, today, t);');
    const bump = i('update public.village_profiles set praise_count = praise_count + 1, prosperity = prosperity + p_points, prosperity_at = case when p_points > 0 then t else prosperity_at end, updated_at = now(), version = version + 1 where user_id = p_target;');
    const save = i("res := public.village_commit(p_user, p_version, p_t, p_state, 'praise', 0, null, false);");
    expect([lockTarget, lockMe, conflict, noVillage, already, limit, ins, bump, save]).toEqual([lockTarget, lockMe, conflict, noVillage, already, limit, ins, bump, save].sort((a, b) => a - b));
    expect(p).toContain("jsonb_build_object('visit', public._village_visit_json(p_user, p_target, t))");
    // 번영도에 더하는 수는 규칙(CONST.praise_points)이 넘긴다 — SQL 에 규칙의 수를 두지 않는다
    expect(fnSrc).toContain("sb.rpc('village_praise_commit'");
    expect(fnSrc).toContain('p_points: CONST.praise_points');
    for (const why of ['self', 'no village', 'already praised', 'praise limit']) expect(fnSrc).toContain(`'${why}'`);
  });

  it('낚시 (163): 기력 · 도감 · 찌는 상태 칸으로 저장하고, 잡힐 물고기 · 입질은 함수가 crypto 로 뽑아 답에서 물고기를 뺀다', () => {
    const j = body('_village_json').replace(/\s+/g, ' ');
    expect(j).toContain("'fishN', p.fish_n, 'fishAt', p.fish_at, 'fishDex', p.fish_dex, 'fishCast', p.fish_cast");
    const c = body('village_commit').replace(/\s+/g, ' ');
    expect(c).toContain("fish_cast = case when p ? 'fishCast' then nullif(p->'fishCast', 'null'::jsonb) else fish_cast end");
    // 도감 크기 제약은 SQL 숫자 — 물고기 · 특산품을 늘리면 마이그레이션도 (아니면 7번째에서 commit 이 500)
    expect(sql).toContain(`jsonb_array_length(fish_dex) <= ${FISH.length}`);
    expect(sql).toContain(`jsonb_array_length(spec_dex) <= ${SPECIALTIES.length}`);
    expect(fnSrc).toContain("action === 'seori' || action === 'fish_cast' ? roll100()");
    expect(fnSrc).toContain("const bite = action === 'fish_cast' ? biteMs() : undefined;");
    // 답 두 곳(바뀐 것 없음 · 저장한 뒤) 모두 hideCast
    expect(fnSrc.match(/hideCast\((loaded|saved)\.state\)/g)).toHaveLength(2);
  });

  it('서리 저장 (163): 두 줄을 작은 id 부터 잠그고, 두 version 을 다 본 뒤, 상대 마을 · 내 마을을 village_commit 으로', () => {
    const p = body('village_seori_commit').replace(/\s+/g, ' ');
    const i = (x: string) => {
      const at = p.indexOf(x);
      expect(at, x).toBeGreaterThan(0);
      return at;
    };
    const order = [
      i("if p_target = p_user then raise exception 'self'; end if;"),
      i('if p_target < p_user then perform 1 from public.village_profiles where user_id = p_target for update; end if;'),
      i('select version into v from public.village_profiles where user_id = p_user for update;'),
      i('select version into tv from public.village_profiles where user_id = p_target for update;'),
      i("if not found then raise exception 'no village'; end if;"),
      i("if v <> p_version or tv <> p_target_version then raise exception 'conflict'; end if;"),
      i("perform public.village_commit(p_target, p_target_version, p_t, p_target_state, 'seori_victim', 0, null, false);"),
      i("res := public.village_commit(p_user, p_version, p_t, p_state, 'seori', 0, null, false);"),
    ];
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(p).toContain("jsonb_build_object('visit', public._village_visit_json(p_user, p_target, t))");
    // 상대 마을 읽기는 새 마을을 만들지 않는다
    expect(body('village_load_target')).not.toMatch(/insert/);
    // 성공을 가르는 값은 함수가 crypto 로 뽑는다 (기기에서 받지 않는다)
    expect(fnSrc).toContain('crypto.getRandomValues');
    expect(fnSrc).toContain("sb.rpc('village_seori_commit'");
    expect(fnSrc).toContain("sb.rpc('village_load_target'");
    // 저장은 서리 칸을 보낸 것만 (예전 상태는 그대로)
    const c = body('village_commit').replace(/\s+/g, ' ');
    expect(c).toContain("news = case when jsonb_typeof(p->'news') = 'array' then p->'news' else news end");
  });
});
