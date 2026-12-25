/**
 * 20261225025137_lock_notice_firsts_disputes.sql 을 실제 Postgres(PGlite)에서 확인한다:
 *   A. my_reward_lock(): 내 잠금 상태만 (잠긴 새 계정 = _reward_lock 값, 옛 계정 · 관리자 = null, 로그인 없으면 거절, 인자 없음)
 *      mission_today · fruit_missions: 잠금 동안 코인이 0 인 게임만 locked: true (팡팡은 아님), 보상 셈은 그대로
 *   B. _ach_firsts: 엘리멘탈 나이츠 키우기 · 엘리멘탈 소환사 1위가 한 개씩 는다 (관리자는 0, 닫힌 게임은 세지 않는다, 해피코인은 그대로)
 *   C. admin_pvp_disputes(): 관리자만 (많은 순 · 50줄까지 · 닉네임 / 게임 / 횟수 / 마지막 시각만), 다른 사람은 'not admin'
 *
 *   node --experimental-strip-types scripts/pg-lock-notice.ts <pg 폴더> [마이그레이션 폴더]
 */
import { readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2).filter((a) => a !== '--');
const pgDir = resolve(argv[0] ?? '.');
const migDir = resolve(argv[1] ?? join(here, '../supabase/migrations'));
const req = createRequire(join(pgDir, 'x.js'));
const pglitePath = req.resolve('@electric-sql/pglite');
const { PGlite } = await import(pathToFileURL(pglitePath).href);
const pgcrypto = { name: 'pgcrypto', setup: async () => ({ bundlePath: pathToFileURL(join(dirname(pglitePath), 'pgcrypto.tar.gz')) }) };

type Row = Record<string, any>;
const db = new PGlite({ extensions: { pgcrypto } });
await db.exec(`
  create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
  grant usage on schema public to anon, authenticated, service_role;
  alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
  alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
  alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;
  create schema auth; create schema extensions;
  grant usage on schema auth to anon, authenticated;
  create table auth.users (id uuid primary key default gen_random_uuid(), email text, raw_user_meta_data jsonb, encrypted_password text, updated_at timestamptz);
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  grant execute on function auth.uid() to anon, authenticated;
  create publication supabase_realtime;
  create schema cron; create table cron.jobs (name text primary key, sched text, cmd text);
  create function cron.schedule(n text, s text, c text) returns bigint language sql as $$ insert into cron.jobs values (n, s, c) on conflict (name) do update set sched = excluded.sched, cmd = excluded.cmd returning 1::bigint $$;
  create schema net; create table net.calls (id serial, url text, headers jsonb, body jsonb);
  create function net.http_post(url text, headers jsonb, body jsonb) returns bigint language sql as $$ insert into net.calls (url, headers, body) values (url, headers, body) returning id::bigint $$;
`);
for (const f of readdirSync(migDir).filter((f) => f.endsWith('.sql')).sort()) {
  try {
    await db.exec(readFileSync(join(migDir, f), 'utf8').replace(/create extension if not exists pg_(cron|net)[^;]*;/g, ''));
  } catch (e) {
    throw new Error(`${f}: ${(e as Error).message}`);
  }
}
console.log(`마이그레이션 적용 끝 (${migDir})`);

let fails = 0;
let checks = 0;
const ok = (cond: boolean, msg: string) => {
  checks++;
  console.log(`${cond ? 'OK  ' : 'FAIL'} ${msg}`);
  if (!cond) fails++;
};
async function as(uid: string | null, sql: string, params: unknown[] = [], role = 'authenticated'): Promise<any> {
  await db.exec(`reset role; select set_config('request.jwt.claim.sub', '${uid ?? ''}', false); set role ${role}`);
  try {
    return ((await db.query(sql, params)).rows as Row[])[0]?.r;
  } finally {
    await db.exec('reset role');
  }
}
async function err(uid: string | null, sql: string, params: unknown[] = [], role = 'authenticated'): Promise<string> {
  try { await as(uid, sql, params, role); return ''; } catch (e) { return (e as Error).message; }
}
const one = async (sql: string, params: unknown[] = []): Promise<any> => ((await db.query(sql, params)).rows as Row[])[0]?.r;
/** 가입. old = 보상 잠금 전에 가입한 계정 (잠기지 않는다), 아니면 방금 가입한 새 계정 (잠긴다) */
const signUp = async (login: string, old = true): Promise<string> => {
  const id = (await db.query('insert into auth.users (email, raw_user_meta_data) values ($1, $2) returning id', [`${login}@sia-world.local`, { nickname: login.slice(0, 8) }])).rows[0].id;
  if (old) await db.query(`update public.profiles set created_at = timestamptz '2019-06-01 00:00:00+00' where id = $1`, [id]);
  return id;
};
const coins = async (u: string) => Number(await one('select coalesce((select sia_coins from public.wallets where user_id = $1), 0) r', [u]));
const locked = async (u: string) => (await one('select public._reward_lock($1) r', [u])) !== null;
await db.exec(`update public.app_settings set value = 'true'::jsonb where key like 'game_open:%'`);
// 이 검사에서는 2020년부터 가입한 계정을 '새 계정'으로 본다 (운영 값은 배포 시각 2026-12-17)
await db.exec(`create or replace function public._reward_lock_from() returns timestamptz language sql immutable as $$ select timestamptz '2020-01-01 00:00:00+00' $$`);

const admin = await signUp('lnadmin');
await db.query('update public.profiles set is_admin = true where id = $1', [admin]);
const oldA = await signUp('lnolda'), oldB = await signUp('lnoldb');
const newA = await signUp('lnnewa', false), newB = await signUp('lnnewb', false);
ok(!(await locked(oldA)) && (await locked(newA)), '준비: 옛 계정은 안 잠김 · 새 계정은 잠김');

// ---------- A. my_reward_lock ----------
const lk = await as(newA, 'select public.my_reward_lock() r');
const raw = await one('select public._reward_lock($1) r', [newA]);
ok(lk && JSON.stringify(lk) === JSON.stringify(raw), '잠긴 새 계정: _reward_lock 과 같은 값');
ok(Object.keys(lk).sort().join() === 'needDays,needPlays,plays,unlockAt' && lk.plays === 0 && lk.needPlays === 10 && lk.needDays === 3,
  `돌려주는 것은 plays · needPlays · needDays · unlockAt 뿐 (${Object.keys(lk).sort().join()})`);
ok((await as(oldA, 'select public.my_reward_lock() r')) === null, '잠기지 않은 계정: null');
ok((await as(admin, 'select public.my_reward_lock() r')) === null, '관리자: null');
ok(/need login/.test(await err(null, 'select public.my_reward_lock() r')), '로그인 없이: need login');
ok(/permission denied/.test(await err(null, 'select public.my_reward_lock() r', [], 'anon')), 'anon 은 부를 수 없다');
ok((await one(`select count(*)::int r from pg_proc where proname = 'my_reward_lock' and pronargs = 0`)) === 1
  && (await one(`select count(*)::int r from pg_proc where proname = 'my_reward_lock'`)) === 1, '인자가 없다 (남의 것을 물을 길이 없다)');
// 다른 사람의 판은 내 값에 들어오지 않는다
await db.query(`insert into public.play_marks (user_id, game, ref) select $1, 'race', 'b' || i from generate_series(1, 4) i`, [newB]);
ok((await as(newB, 'select public.my_reward_lock() r')).plays === 4 && (await as(newA, 'select public.my_reward_lock() r')).plays === 0, '내 판 수만 센다 (B 4판 · A 0판)');
// 3일 + 10판이 차면 null
await db.query(`insert into public.play_marks (user_id, game, ref) select $1, 'race', 'c' || i from generate_series(1, 6) i`, [newB]);
ok((await as(newB, 'select public.my_reward_lock() r')) !== null, '10판만으로는 안 풀린다 (가입 3일 전)');
await db.query(`update public.profiles set created_at = now() - interval '4 days' where id = $1`, [newB]);
ok((await as(newB, 'select public.my_reward_lock() r')) === null, '3일 + 10판: 풀림 → null');
// 읽기만 한다
const before = await one(`select (select count(*) from public.wallets) || ':' || (select coalesce(sum(sia_coins), 0) from public.wallets) || ':' || (select count(*) from public.sia_coin_logs) r`);
for (const u of [newA, oldA, admin]) await as(u, 'select public.my_reward_lock() r');
ok((await one(`select (select count(*) from public.wallets) || ':' || (select coalesce(sum(sia_coins), 0) from public.wallets) || ':' || (select count(*) from public.sia_coin_logs) r`)) === before, '지갑 · 코인 기록을 건드리지 않는다');

// mission_today · fruit_missions 의 locked
let mv = await as(newA, `select public.mission_today('survival') r`);
ok(mv.locked === true && mv.list.length === 3 && mv.gained === 0, '서바이벌 오늘 미션: 잠긴 계정은 locked');
ok((await as(newA, `select public.mission_today('defense') r`)).locked === true, '디펜스 오늘 미션: 잠긴 계정은 locked');
ok((await as(newA, `select public.mission_today('pang') r`)).locked === undefined, '팡팡(서버가 다시 돌리는 게임): 잠긴 계정도 locked 없음');
ok((await as(oldA, `select public.mission_today('survival') r`)).locked === undefined, '서바이벌: 잠기지 않은 계정은 locked 없음');
ok((await as(newB, `select public.mission_today('survival') r`)).locked === undefined, '서바이벌: 잠금이 풀린 계정은 locked 없음');
ok(/bad game/.test(await err(newA, `select public.mission_today('nope') r`)) && /need login/.test(await err(null, `select public.mission_today('survival') r`)), 'mission_today: bad game · need login 은 그대로');
mv = await as(newA, 'select public.fruit_missions() r');
ok(mv.locked === true && mv.list.length === 3 && typeof mv.melonMax === 'number', '과일 오늘 미션: 잠긴 계정은 locked (다른 값은 그대로)');
ok((await as(oldA, 'select public.fruit_missions() r')).locked === undefined, '과일: 잠기지 않은 계정은 locked 없음');
// 미션 보상 셈은 그대로: 잠기지 않은 계정의 서바이벌 5 × 3 + 10
const big = async (game: string) => Object.fromEntries(((await one('select public._mission_const($1) r', [game])).stats as string[]).map((k) => [k, 999999]));
let c1 = await coins(oldA);
mv = await one(`select public._mission_add('survival', $1, $2) r`, [oldA, await big('survival')]);
ok(mv.gained === 25 && (await coins(oldA)) === c1 + 25, '서바이벌 미션 보상은 그대로 (25)');
mv = await as(oldA, `select public.mission_today('survival') r`);
ok(mv.coins === 25 && mv.bonus === true && mv.list.every((m: Row) => m.done), 'mission_today: 진행 · 받은 코인은 예전 모양 그대로');

// ---------- B. _ach_firsts: idle · hsummon ----------
const firsts = async (u: string) => Number(await one('select public._ach_firsts($1) r', [u]));
const f0 = await firsts(oldA), g0 = await firsts(oldB);
const total = async () => Number(await one('select coalesce(sum(sia_coins), 0)::bigint r from public.wallets'));
const t0 = await total();
await db.query(`insert into public.idle_profiles (user_id, best_stage, best_at) values ($1, 9, now()), ($2, 5, now()), ($3, 99, now())`, [oldA, oldB, admin]);
ok((await firsts(oldA)) === f0 + 1 && (await firsts(oldB)) === g0, '키우기 1위(관리자 빼고)만 1위 수 +1');
await db.query(`insert into public.hsummon_profiles (user_id, best_floor, best_at) values ($1, 3, now()), ($2, 7, now()), ($3, 50, now())`, [oldA, oldB, admin]);
ok((await firsts(oldA)) === f0 + 1 && (await firsts(oldB)) === g0 + 1, '엘리멘탈 소환사 1위(관리자 빼고)만 1위 수 +1');
ok((await firsts(admin)) === 0, '관리자는 0');
await db.exec(`update public.app_settings set value = 'false'::jsonb where key = 'game_open:idle'`);
ok((await firsts(oldA)) === f0, '닫힌 게임(키우기)은 세지 않는다');
await db.exec(`update public.app_settings set value = 'true'::jsonb where key = 'game_open:idle'`);
// 업적 확인까지 돌려도 해피코인은 움직이지 않는다 (칭호만 있는 업적)
const ach = await as(oldA, 'select public.check_achievements() r');
ok(Number(ach.stats.firsts) === f0 + 1 && (ach.fresh as string[]).includes('first1'), `check_achievements: firsts ${ach.stats.firsts} · first1 업적`);
ok((await total()) === t0, '1위 수 · 업적으로 해피코인이 늘지 않는다');

// ---------- C. admin_pvp_disputes ----------
ok(JSON.stringify(await as(admin, 'select public.admin_pvp_disputes() r')) === '[]', '처음에는 빈 목록');
await db.query(`select public._pvp_dispute_add('tank', $1, 'm1')`, [[oldA, oldB]]);
await db.query(`select public._pvp_dispute_add('tank', $1, 'm2')`, [[oldA, newA]]);
await db.query(`select public._pvp_dispute_add('war', $1, 'w1')`, [[oldA, newA]]);
await db.query(`select public._pvp_dispute_add('tank', $1, 'm3')`, [[oldA, oldB]]);
const rows = (await as(admin, 'select public.admin_pvp_disputes() r')) as Row[];
ok(rows.length === 5 && rows[0].nickname === 'lnolda' && rows[0].game === 'tank' && rows[0].n === 3 && rows[1].nickname === 'lnoldb' && rows[1].n === 2,
  `많은 순 (${rows.map((r) => `${r.nickname}/${r.game}/${r.n}`).join(' ')})`);
ok(rows.every((r) => Object.keys(r).sort().join() === 'at,game,n,nickname' && !Number.isNaN(Date.parse(r.at))), '닉네임 · 게임 · 횟수 · 마지막 시각만 (id · 판 번호 없음)');
ok(((await as(admin, 'select public.admin_pvp_disputes(1) r')) as Row[]).length === 1, 'p_limit 1 → 1줄');
await db.query(`insert into auth.users (email, raw_user_meta_data) select 'lnm' || i || '@sia-world.local', jsonb_build_object('nickname', 'lnm' || i) from generate_series(1, 60) i`);
await db.query(`insert into public.pvp_disputes (user_id, game, n) select id, 'siege', 1 from public.profiles where nickname like 'lnm%'`);
ok(((await as(admin, 'select public.admin_pvp_disputes(999) r')) as Row[]).length === 50 && ((await as(admin, 'select public.admin_pvp_disputes() r')) as Row[]).length === 50, '많아야 50줄');
ok(/not admin/.test(await err(oldA, 'select public.admin_pvp_disputes() r')), '관리자가 아니면 not admin');
ok(/not admin/.test(await err(newA, 'select public.admin_pvp_disputes(5) r')), '관리자가 아니면 not admin (인자를 줘도)');
ok(/need login/.test(await err(null, 'select public.admin_pvp_disputes() r')), '로그인 없이: need login');
ok(/permission denied/.test(await err(null, 'select public.admin_pvp_disputes() r', [], 'anon')), 'anon 은 부를 수 없다');
ok(/permission denied/.test(await err(oldA, 'select count(*) r from public.pvp_disputes')), '표는 여전히 직접 읽을 수 없다');
const cnt = await one('select count(*)::int || \':\' || sum(n)::int r from public.pvp_disputes');
await as(admin, 'select public.admin_pvp_disputes() r');
ok((await one('select count(*)::int || \':\' || sum(n)::int r from public.pvp_disputes')) === cnt, '읽기만 한다 (횟수 그대로)');

console.log(`\n${checks - fails}/${checks} 통과`);
process.exit(fails ? 1 : 0);
