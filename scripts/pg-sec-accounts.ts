/**
 * 보안 점검 2026-12-25 의 고친 곳을 실제 Postgres(PGlite)에서 확인한다
 * (20261224234103_sec_accounts.sql · 20261224234105_sec_coin_lock.sql · 20261224234106_sec_fruit_league.sql):
 *   1. admin_reset_password: 아이디가 아니라 무작위 임시 비밀번호 (관리자만, 돌려준 값으로만 로그인)
 *   2. knights_pay: 같은 주문 번호 · 다른 값 → ok:false reason 'ref'
 *   3. 다시 돌려 보지 않는 게임의 판당 코인: 새 계정 잠금 동안 없음 · 피구 60초 · dodge_league_begin 이 열린 리그 판을 닫음
 *   4. 순위 상금(오늘의 도전 1위 · 카지노 · 퍼즐 주간리그): 잠금이 풀린 계정만 세고 준다
 *   5. check_legacy · claim_legacy_records: 예전 아이디마다 1시간에 10번
 *   6. 과일은 퍼즐 주간리그 · 도전장 목록에 없다
 *
 *   node --experimental-strip-types scripts/pg-sec-accounts.ts <pg 폴더> [마이그레이션 폴더]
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
// 이 검사에서는 2020년부터 가입한 계정을 '새 계정'으로 본다 (운영 값은 배포 시각 2026-12-17 — 지난 날 · 지난 주의 잠금을 만들어 보려고)
await db.exec(`create or replace function public._reward_lock_from() returns timestamptz language sql immutable as $$ select timestamptz '2020-01-01 00:00:00+00' $$`);

const admin = await signUp('secadmin');
await db.query('update public.profiles set is_admin = true where id = $1', [admin]);
const olds: string[] = [];
for (let i = 0; i < 4; i++) olds.push(await signUp(`secold${i}`));
const news: string[] = [];
for (let i = 0; i < 4; i++) news.push(await signUp(`secnew${i}`, false));
ok(!(await locked(olds[0])) && (await locked(news[0])), '준비: 옛 계정은 안 잠김 · 새 계정은 잠김');

// ---------- 1. 관리자 비밀번호 초기화 ----------
const target = olds[0];
const pw1 = await as(admin, 'select public.admin_reset_password($1) r', [target]);
ok(typeof pw1 === 'string' && /^[a-km-np-z2-9]{10}$/.test(pw1), `임시 비밀번호는 무작위 10자 (${typeof pw1 === 'string' ? pw1.length : pw1}자)`);
ok(pw1 !== 'secold0', '임시 비밀번호는 아이디가 아니다');
ok((await one(`select encrypted_password = extensions.crypt($2, encrypted_password) r from auth.users where id = $1`, [target, pw1])) === true, '돌려준 임시 비밀번호가 저장된 비밀번호와 맞는다');
ok((await one(`select encrypted_password = extensions.crypt('secold0', encrypted_password) r from auth.users where id = $1`, [target])) === false, '아이디로는 로그인할 수 없다');
const pw2 = await as(admin, 'select public.admin_reset_password($1) r', [target]);
ok(pw2 !== pw1 && (await one(`select encrypted_password = extensions.crypt($2, encrypted_password) r from auth.users where id = $1`, [target, pw1])) === false, '다시 초기화하면 다른 값 · 앞의 임시 비밀번호는 못 쓴다');
ok(/not admin/.test(await err(olds[1], 'select public.admin_reset_password($1) r', [target])), '관리자가 아니면 not admin');
ok(/permission denied/.test(await err(null, 'select public.admin_reset_password($1) r', [target], 'anon')), 'anon 은 부를 수 없다');
ok(/user not found/.test(await err(admin, `select public.admin_reset_password(gen_random_uuid()) r`)), '없는 계정은 user not found');

// change_password: 아이디와 같은 비밀번호는 거절 (임시 비밀번호로 들어온 본인이 바꾸는 길)
ok(/password is id/.test(await err(target, 'select public.change_password($1, $2) r', [pw2, 'secold0'])), '비밀번호 바꾸기: 아이디와 같으면 password is id');
ok(/password is id/.test(await err(target, 'select public.change_password($1, $2) r', [pw2, 'SecOld0'])), '비밀번호 바꾸기: 대소문자만 달라도 거절');
ok(/wrong password/.test(await err(target, 'select public.change_password($1, $2) r', ['nope', 'fine-pw-1'])), '비밀번호 바꾸기: 지금 비밀번호가 틀리면 wrong password (그대로)');
ok(/bad password/.test(await err(target, 'select public.change_password($1, $2) r', [pw2, 'abc'])), '비밀번호 바꾸기: 짧으면 bad password (그대로)');
ok((await err(target, 'select public.change_password($1, $2) r', [pw2, 'fine-pw-1'])) === ''
  && (await one(`select encrypted_password = extensions.crypt('fine-pw-1', encrypted_password) r from auth.users where id = $1`, [target])) === true, '비밀번호 바꾸기: 다른 값이면 바뀐다');

// 비밀번호를 바꾸면 다른 기기의 로그인이, 초기화하면 모든 로그인이 끝난다 (20261227090300_room_login_replay.sql)
{
  await db.exec('create table auth.sessions (id uuid primary key default gen_random_uuid(), user_id uuid not null)');
  const add = async (u: string): Promise<string> => (await one('insert into auth.sessions (user_id) values ($1) returning id r', [u])) as string;
  const left = async (u: string) => ((await db.query('select id from auth.sessions where user_id = $1', [u])).rows as Row[]).map((r) => r.id);
  const [mine, other] = [await add(target), await add(target)];
  await add(olds[1]);
  await db.query(`select set_config('request.jwt.claims', $1, false)`, [JSON.stringify({ session_id: mine })]);
  await err(target, 'select public.change_password($1, $2) r', ['nope', 'fine-pw-2']);
  ok((await left(target)).length === 2, '지금 비밀번호가 틀리면 다른 로그인도 그대로');
  ok((await err(target, 'select public.change_password($1, $2) r', ['fine-pw-1', 'fine-pw-2'])) === '' && JSON.stringify(await left(target)) === JSON.stringify([mine]), `바꾸면 이 기기의 로그인만 남는다 (끝난 것 ${other.slice(0, 8)})`);
  await as(admin, 'select public.admin_reset_password($1) r', [target]);
  ok((await left(target)).length === 0 && (await left(olds[1])).length === 1, '초기화하면 그 계정의 로그인만 모두 끝난다');
  ok(/permission denied/.test(await err(target, 'select public._end_sessions($1, null) r', [olds[1]])), '_end_sessions 직접 못 부름');
  await db.exec(`select set_config('request.jwt.claims', '', false); drop table auth.sessions`);
}

// ---------- 2. knights_pay: 같은 주문 번호 · 다른 값 ----------
const buyer = olds[1];
await db.query('select public._ensure_wallet($1)', [buyer]);
await db.query('update public.wallets set sia_coins = 100 where user_id = $1', [buyer]);
const ref = '00000000-0000-4000-8000-000000000001';
let kp = await as(buyer, 'select public.knights_pay($1, 30) r', [ref]);
ok(kp?.ok === true && kp.paid === 30 && (await coins(buyer)) === 70, '첫 결제: 30 빠짐');
kp = await as(buyer, 'select public.knights_pay($1, 30) r', [ref]);
ok(kp?.ok === true && kp.paid === 30 && (await coins(buyer)) === 70, '같은 번호 · 같은 값: ok, 다시 빠지지 않음');
kp = await as(buyer, 'select public.knights_pay($1, 1) r', [ref]);
ok(kp?.ok === false && kp.reason === 'ref' && kp.paid === 30 && (await coins(buyer)) === 70, `같은 번호 · 작은 값: ok:false reason ref (${JSON.stringify(kp)})`);
kp = await as(buyer, 'select public.knights_pay($1, 60) r', [ref]);
ok(kp?.ok === false && kp.reason === 'ref' && (await coins(buyer)) === 70, '같은 번호 · 큰 값: ok:false reason ref, 빠지지 않음');
ok((await one(`select count(*)::int r from public.sia_coin_spends where user_id = $1 and game = 'knights'`, [buyer])) === 1, '쓴 기록은 한 줄');

// ---------- 3. 다시 돌려 보지 않는 게임의 판당 코인 ----------
const grant = (u: string, game: string, r: string) => one('select public._grant_sia_coin($1, $2, $3) r', [u, game, r]);
const fresh = news[0];
let n = 0;
for (const g of ['survival', 'defense', 'openvillage']) {
  ok((await grant(fresh, g, `sec-${g}`)) === false && (await coins(fresh)) === 0, `${g}: 잠긴 새 계정은 코인 없음`);
  ok((await one('select count(*)::int r from public.play_marks where user_id = $1 and game = $2 and ref = $3', [fresh, g, `sec-${g}`])) === 1, `${g}: 판은 끝낸 판으로 남는다`);
  n++;
}
for (const [g, table] of [['fruit', 'fruit_runs'], ['ace3d', 'ace3d_runs'], ['edungeon', 'edungeon_runs']] as [string, string][]) {
  ok((await one('select $1 = any (public._coin_unverified_games()) r', [g])) === true, `${g}: 다시 돌려 보지 않는 게임 목록에 있다 (${table})`);
}
ok((await one(`select public._coin_unverified_games() = array['survival', 'defense', 'dodge', 'fruit', 'openvillage', 'ace3d', 'edungeon', 'ebell'] r`)) === true, '목록 = _reward_lock 이 판 수에서 빼는 게임');
ok((await one(`select count(*)::int r from public.sia_coin_logs where user_id = $1`, [fresh])) === 0 && (await locked(fresh)), `새 계정: 코인 기록 없음 · 여전히 잠김 (${n}판)`);
ok((await grant(fresh, 'race', 'sec-race')) === true && (await coins(fresh)) === 1, '서버가 다시 돌리는 게임(레이스)은 잠긴 계정도 그대로 1코인');
const oldp = olds[2];
ok((await grant(oldp, 'survival', 'sec-old-survival')) === true && (await coins(oldp)) === 1, '잠기지 않은 계정: 서바이벌 1코인 그대로');
// 피구: 진 판은 60초부터
ok((await one(`select public._coin_min_sec('dodge') r`)) === 60, '피구 최소 시간 60초');
const dodgeRun = (u: string, secs: number, won: boolean) => one(`insert into public.dodge_runs (user_id, level, stage, team, seed, started_at, finished_at, won)
  values ($1, 'easy', 1, '{rat}', 1, now() - make_interval(secs => $2), now(), $3) returning 'run:' || id::text r`, [u, secs, won]);
const dp = olds[3];
ok((await grant(dp, 'dodge', await dodgeRun(dp, 45, false))) === false && (await coins(dp)) === 0, '피구: 45초에 진 판은 코인 없음 (전에는 20초부터)');
ok((await grant(dp, 'dodge', await dodgeRun(dp, 90, false))) === true && (await coins(dp)) === 1, '피구: 90초에 진 판은 1코인');
ok((await grant(fresh, 'dodge', await dodgeRun(fresh, 90, false))) === false && (await coins(fresh)) === 1, '피구: 잠긴 새 계정은 90초 판도 코인 없음');
// dodge_league_begin: 열어 둔 다른 리그 경기는 닫는다
const TEAM = ['rat', 'ox', 'tiger', 'rabbit'];
const begin = (u: string) => as(u, 'select public.dodge_league_begin($1, 1, $2, 1) r', ['easy', TEAM]);
const lg = olds[0];
const b1 = await begin(lg);
// 연승전 판(6시간 안)은 닫지 않는다
const sid = await one(`insert into public.dodge_streaks (user_id, team) values ($1, $2) returning id r`, [lg, TEAM]);
const srun = await one(`insert into public.dodge_runs (user_id, level, stage, team, seed, streak) values ($1, 'easy', 1, $2, 1, $3) returning id r`, [lg, TEAM, sid]);
// 방금 시작한 판 · 39분 된 판(결과가 오는 중일 수 있다)은 두고, 41분 넘은 판만 닫는다
await db.query(`update public.dodge_runs set started_at = now() - interval '45 minutes' where id = $1 or id = $2`, [b1.run, srun]);
const bMid = await begin(lg);
await db.query(`update public.dodge_runs set started_at = now() - interval '39 minutes' where id = $1`, [bMid.run]);
const b2 = await begin(lg);
const b3 = await begin(lg);
const r1 = (await db.query('select finished_at, won from public.dodge_runs where id = $1', [b1.run])).rows[0] as Row;
ok(r1.finished_at !== null && r1.won === false, '새 리그 경기를 시작하면 40분 넘게 열려 있던 리그 경기는 진 것으로 닫힌다');
ok((await one('select count(*)::int r from public.dodge_runs where id in ($1, $2, $3) and finished_at is null', [bMid.run, b2.run, b3.run])) === 3, '40분이 안 된 판(39분 · 방금)은 닫지 않는다');
ok((await one('select finished_at is null r from public.dodge_runs where id = $1', [srun])) === true, '연승전 판은 45분이 지나도 닫지 않는다 (6시간 규칙 그대로)');
const late = await as(lg, 'select public.dodge_league_finish($1, true, $2) r', [b1.run, {}]);
ok(late?.recorded === false && late.reason === 'done' && late.gotCoin === false, `닫힌 경기의 결과는 기록되지 않는다 (${JSON.stringify({ recorded: late?.recorded, reason: late?.reason })})`);
// 못 보낸 승리: 새 경기를 시작한 뒤에 와도 40분 안의 판이면 그대로 기록된다
const kept = await as(lg, 'select public.dodge_league_finish($1, true, $2) r', [bMid.run, { sec: 120, hits: 6, catches: 2, specials: 1, left: 2, oppLeft: 0 }]);
ok(kept?.recorded === true && kept.won === true, `다음 경기를 시작한 뒤에 온 승리도 기록된다 (${JSON.stringify({ recorded: kept?.recorded, reason: kept?.reason })})`);

// 하루 미션: 기기가 보낸 값으로 세는 게임은 잠금 동안 코인 0 (미션은 깬 것으로 남는다)
const big = async (game: string) => Object.fromEntries(((await one('select public._mission_const($1) r', [game])).stats as string[]).map((k) => [k, 999999]));
const mNew = news[3], mOld = olds[3];
let c1 = await coins(mNew);
let mv = await one(`select public._mission_add('survival', $1, $2) r`, [mNew, await big('survival')]);
ok(mv.gained === 0 && mv.locked === true && mv.newly.length === 3 && (await coins(mNew)) === c1, `서바이벌 미션: 잠긴 새 계정은 코인 0 · 미션은 깸 (${mv.newly.length}개)`);
c1 = await coins(mOld);
mv = await one(`select public._mission_add('defense', $1, $2) r`, [mOld, await big('defense')]);
ok(mv.gained === 25 && mv.locked === undefined && (await coins(mOld)) === c1 + 25, '디펜스 미션: 잠기지 않은 계정은 그대로 5 × 3 + 10');
c1 = await coins(mNew);
mv = await one(`select public._mission_add('pang', $1, $2) r`, [mNew, await big('pang')]);
ok(mv.gained === 50 && mv.locked === undefined && (await coins(mNew)) === c1 + 50, '팡팡 미션(서버가 다시 돌린 판): 잠긴 계정도 그대로');
const fk = (await one('select public._fruit_mission_const() r')) as Row;
const fstats = Object.fromEntries((fk.stats as string[]).map((k) => [k, 999999]));
c1 = await coins(mNew);
mv = await one('select public._fruit_mission_add($1, $2, 3) r', [mNew, fstats]);
ok(mv.gained === 0 && mv.locked === true && (await coins(mNew)) === c1
  && (await one('select melons + melon_coins + coins r from public.fruit_missions where user_id = $1', [mNew])) === 0, '과일 미션 · 수박 팡: 잠긴 새 계정은 코인 0');
c1 = await coins(olds[2]);
mv = await one('select public._fruit_mission_add($1, $2, 1) r', [olds[2], fstats]);
ok(mv.gained === 25 && mv.locked === undefined && (await coins(olds[2])) === c1 + 30, '과일 미션: 잠기지 않은 계정은 그대로 (미션 25 + 수박 팡 5)');

// ---------- 4. 순위 상금: 잠금이 풀린 계정만 ----------
const yday = await one(`select (public._daily_day() - 1)::text r`);
const d2 = await one(`select (public._daily_day() - 2)::text r`);
const score = (d: string, who: string, s: number) =>
  db.query(`insert into public.daily_scores (game, day, user_id, score, best_at) values ('running', $1::date, $2, $3, public._daily_top_cutoff($1::date) - interval '1 hour')`, [d, who, s]);
// 그제: 옛 계정 2 + 새 계정 2 → 4명이지만 받을 수 있는 사람은 2명
const c0 = await Promise.all([...olds, ...news].map(coins));
for (let i = 0; i < 2; i++) await score(d2, olds[i], 100 - i);
for (let i = 0; i < 2; i++) await score(d2, news[i], 500 - i);
ok(Number(await one('select public._daily_top_settle($1::date) r', [d2])) === 0, '오늘의 도전: 옛 계정 2 + 새 계정 2 → 보상 없음 (새 계정으로 3명을 채울 수 없다)');
// 어제: 옛 계정 3 + 1등인 새 계정 → 잠기지 않은 사람 가운데 1등이 받는다
for (let i = 0; i < 3; i++) await score(yday, olds[i], 100 - i);
await score(yday, news[0], 999);
ok(Number(await one('select public._daily_top_settle($1::date) r', [yday])) === 1, '오늘의 도전: 옛 계정 3명이면 보상 1개');
ok((await coins(olds[0])) === c0[0] + 50 && (await coins(news[0])) === c0[4], '오늘의 도전: 잠긴 1등은 0 · 잠기지 않은 사람 가운데 1등이 50');
ok((await one(`select user_id::text r from public.daily_top_rewards where game = 'running' and day = $1::date`, [yday])) === olds[0], '보상 줄의 주인 = 옛 계정');

// 잠금은 정산하는 때가 아니라 그날 마감 때로 본다: 그날은 잠겨 있던 계정이 뒤늦은 정산(사흘 치를 다시 본다)에서 받지 않는다
for (const u of [...olds, ...news]) ok((await one('select public._reward_lock_at($1, now()) r', [u])) === (await locked(u)), '_reward_lock_at(지금) = _reward_lock');
const d3 = await one(`select (public._daily_day() - 3)::text r`);
const cutoff3 = await one(`select public._daily_top_cutoff($1::date)::text r`, [d3]);
// late: 마감 하루 전에 가입(그날은 3일이 안 됨) → 지금은 가입 3일 넘고 10판을 채워 잠금이 풀림. 판은 모두 마감 뒤에 했다
const lateU = await signUp('seclate', false);
await db.query(`update public.profiles set created_at = $2::timestamptz - interval '1 day' where id = $1`, [lateU, cutoff3]);
await db.query(`insert into public.sia_coin_logs (user_id, game, ref, created_at) select $1, 'race', 'late' || i, now() - interval '1 hour' from generate_series(1, 10) i`, [lateU]);
// plays: 오래전에 가입했지만 그날 마감 때는 판이 모자랐다 (10판은 마감 뒤에)
const playsU = await signUp('secplays', false);
await db.query(`update public.profiles set created_at = $2::timestamptz - interval '10 days' where id = $1`, [playsU, cutoff3]);
await db.query(`insert into public.play_marks (user_id, game, ref, created_at) select $1, 'race', 'pl' || i, now() - interval '1 hour' from generate_series(1, 10) i`, [playsU]);
ok(!(await locked(lateU)) && !(await locked(playsU)), '준비: 두 계정 모두 지금은 잠금이 풀려 있다');
ok((await one('select public._reward_lock_at($1, $2::timestamptz) r', [lateU, cutoff3])) === true
  && (await one('select public._reward_lock_at($1, $2::timestamptz) r', [playsU, cutoff3])) === true, '그날 마감 때는 둘 다 잠겨 있었다 (가입 3일 전 · 판 수 모자람)');
const cl0 = [await coins(lateU), await coins(playsU), await coins(olds[0])];
await score(d3, lateU, 999);
await score(d3, playsU, 998);
for (let i = 0; i < 2; i++) await score(d3, olds[i], 100 - i);
ok(Number(await one('select public._daily_top_settle($1::date) r', [d3])) === 0, '뒤늦은 정산: 그날 잠겨 있던 2명 + 옛 계정 2명 → 3명이 안 돼 보상 없음');
await score(d3, olds[2], 50);
ok(Number(await one('select public._daily_top_settle($1::date) r', [d3])) === 1
  && (await coins(lateU)) === cl0[0] && (await coins(playsU)) === cl0[1] && (await coins(olds[0])) === cl0[2] + 50, '뒤늦은 정산: 그날 잠겨 있던 1 · 2등은 0, 옛 계정 1등이 50');
// 주간리그도 그 주가 끝난 때로 본다
const w3 = await one(`select (public._league_week(public._kst_today()) - 21)::text r`);
const wEnd = await one('select public._league_week_end($1::date)::text r', [w3]);
await db.query(`update public.profiles set created_at = $2::timestamptz - interval '1 day' where id = $1`, [lateU, wEnd]);
ok(!(await locked(lateU)) && (await one('select public._reward_lock_at($1, $2::timestamptz) r', [lateU, wEnd])) === true, '준비: 3주 전 주가 끝날 때는 잠겨 있었고 지금은 풀림');
const cw = [await coins(lateU), await coins(olds[0]), await coins(olds[1])];
await db.query(`insert into public.pleague_entries (week, user_id, game, run_id, score, recorded_at) values ($1::date, $2, 'block', gen_random_uuid(), 9999, now())`, [w3, lateU]);
for (let i = 0; i < 3; i++) await db.query(`insert into public.pleague_entries (week, user_id, game, run_id, score, recorded_at) values ($1::date, $2, 'block', gen_random_uuid(), $3, now())`, [w3, olds[i], 500 - i]);
ok(Number(await one('select public._pleague_settle($1::date) r', [w3])) === 2
  && (await coins(lateU)) === cw[0] && (await coins(olds[0])) === cw[1] + 100 && (await coins(olds[1])) === cw[2] + 50, '뒤늦은 퍼즐 리그 정산: 그 주에 잠겨 있던 1등은 0 · 2등 100 · 3등 50');

const wk = (k: number) => one(`select (public._league_week(public._kst_today()) - $1 * 7)::text r`, [k]);
const [w1, w2] = [await wk(1), await wk(2)];
for (const [name, table, ins, settle] of [
  ['카지노 리그', 'league_entries', `insert into public.league_entries (week, user_id, game, chips, plays) values ($1::date, $2, 'poker', $3, 1)`, '_league_settle'],
  ['퍼즐 리그', 'pleague_entries', `insert into public.pleague_entries (week, user_id, game, run_id, score, recorded_at) values ($1::date, $2, 'block', gen_random_uuid(), $3, now())`, '_pleague_settle'],
] as [string, string, string, string][]) {
  const before = await Promise.all([...olds, ...news].map(coins));
  // 2주 전: 옛 계정 2 + 새 계정 2
  for (let i = 0; i < 2; i++) await db.query(ins, [w2, olds[i], 1000 - i]);
  for (let i = 0; i < 2; i++) await db.query(ins, [w2, news[i], 5000 - i]);
  ok(Number(await one(`select public.${settle}($1::date) r`, [w2])) === 0, `${name}: 옛 계정 2 + 새 계정 2 → 상금 없음`);
  ok(Number(await one(`select final_place r from public.${table} where week = $1::date and user_id = $2`, [w2, news[0]])) === 1, `${name}: 순위는 그대로 적는다 (새 계정 1등)`);
  // 지난 주: 새 계정이 1등, 옛 계정 3명이 2~4등 → 2 · 3등만 받는다 (1등 상금은 아래로 넘기지 않는다)
  await db.query(ins, [w1, news[0], 9000]);
  for (let i = 0; i < 3; i++) await db.query(ins, [w1, olds[i], 1000 - i]);
  ok(Number(await one(`select public.${settle}($1::date) r`, [w1])) === 2, `${name}: 잠긴 1등 + 옛 계정 3명 → 상금 2개`);
  const after = await Promise.all([...olds, ...news].map(coins));
  ok(after[4] === before[4] && after[0] === before[0] + 100 && after[1] === before[1] + 50 && after[2] === before[2],
    `${name}: 잠긴 1등 0 · 2등 100 · 3등 50 · 4등 0 (${after.slice(0, 5).map((v, i) => v - before[i]).join(',')})`);
}

// ---------- 5. 예전 비밀번호 확인 횟수 ----------
await db.exec(`
  insert into public.accounts (name, pw_hash) values ('OldTank', extensions.crypt('tank-pw', extensions.gen_salt('bf', 4)));
  insert into public.player_points (legacy_id, points) values ('OldTank', 1500);
`);
/** 요청 머리말의 주소(ip)에서 온 것처럼 부른다. ip 가 null 이면 머리말 없음 */
async function from<T>(ip: string | null, hdr: 'x-forwarded-for' | 'cf-connecting-ip', fn: () => Promise<T>): Promise<T> {
  await db.query(`select set_config('request.headers', $1, false)`, [ip === null ? '' : JSON.stringify({ [hdr]: ip })]);
  try { return await fn(); } finally { await db.query(`select set_config('request.headers', '', false)`); }
}
const legacy = (login: string, pw: string, ip: string | null = '203.0.113.7', hdr: 'x-forwarded-for' | 'cf-connecting-ip' = 'x-forwarded-for') =>
  from(ip, hdr, () => as(null, 'select public.check_legacy($1, $2) r', [login, pw], 'anon'));
const failsOf = (key: string) => one('select coalesce((select fails from public.legacy_pw_attempts where key = $1), 0) r', [key]);
ok((await one('select public._legacy_pw_max_client() r')) === 10 && (await one('select public._legacy_pw_max_name() r')) === 100, '한도: 부르는 곳 10 · 아이디 100 (1시간)');
ok((await legacy('oldtank', '')) === 'wrong' && (await legacy('nobody', '')) === 'none', '기록 있는지만 묻기: 그대로 (wrong = 있음 · none = 없음)');
ok((await legacy('nobody', 'x')) === 'none' && (await one('select count(*)::int r from public.legacy_pw_attempts')) === 0, '없는 아이디는 세지 않는다');
ok((await legacy('oldtank', 'tank-pw')) === 'ok' && (await one('select count(*)::int r from public.legacy_pw_attempts')) === 0, '맞는 비밀번호: ok · 맞은 확인은 세지 않는다');
// 한 곳(203.0.113.7, 뒤에 프록시 주소가 붙어 와도 첫 주소)에서 10번 틀리면 그곳만 막힌다
let wrongs = 0;
for (let i = 0; i < 10; i++) if ((await legacy('OldTank', `guess${i}`, i % 2 ? '203.0.113.7, 10.0.0.1' : '203.0.113.7')) === 'wrong') wrongs++;
ok(wrongs === 10 && (await failsOf('name:oldtank')) === 10 && (await one(`select count(*)::int r from public.legacy_pw_attempts where key like 'ip:%' and fails = 10`)) === 1, '틀린 비밀번호 10번까지는 wrong (아이디 10 · 그곳 10)');
ok((await legacy('oldtank', 'guess-more')) === 'limit', '같은 곳의 11번째부터 limit');
ok((await legacy('oldtank', 'tank-pw')) === 'limit', '막힌 곳에서는 맞는 비밀번호도 보지 않는다 (limit)');
ok((await legacy('oldtank', '')) === 'wrong', '막힌 동안에도 기록이 있는지는 알려 준다');
ok((await failsOf('name:oldtank')) === 10, '막힌 동안의 시도는 더 세지 않는다');
// 남이 틀려도 진짜 주인(다른 곳)은 막히지 않는다
ok((await legacy('oldtank', 'tank-pw', '198.51.100.20')) === 'ok', '다른 곳에서 온 진짜 주인은 그대로 ok (남이 10번 틀려도 막히지 않는다)');
ok((await legacy('oldtank', 'tank-pw', '198.51.100.21', 'cf-connecting-ip')) === 'ok' && (await failsOf('name:oldtank')) === 10, 'cf-connecting-ip 로 온 주소도 읽는다 · 맞은 확인은 세지 않는다');
// 주소를 못 읽는 요청은 모두 한 열쇠를 같이 쓴다
ok((await legacy('oldtank', 'no-header', null)) === 'wrong' && (await failsOf('ip:none')) === 1, '머리말이 없으면 ip:none 으로 센다');
ok((await legacy('oldtank', 'bad-addr', 'not-an-ip')) === 'wrong' && (await failsOf('ip:none')) === 2, '읽을 수 없는 주소도 ip:none');
// 주소를 바꿔 가며 대입: 아이디마다 100번에서 막힌다 → 그때는 누구나 limit
await db.exec(`update public.legacy_pw_attempts set fails = 99 where key = 'name:oldtank'`);
ok((await legacy('oldtank', 'rotating', '192.0.2.99')) === 'wrong' && (await failsOf('name:oldtank')) === 100, '아이디 100번째 틀림');
ok((await legacy('oldtank', 'tank-pw', '198.51.100.20')) === 'limit', '아이디 한도(100)를 넘으면 다른 곳에서도 limit');
// 가입한 뒤 claim_legacy_records 로 대 보는 길도 같은 횟수
const heir = await signUp('oldtank');
const claim = (pw: string, ip = '198.51.100.20') => from(ip, 'x-forwarded-for', () => as(heir, 'select public.claim_legacy_records($1) r', [pw]));
ok((await claim('tank-pw')) === 0 && (await one(`select count(*)::int r from public.player_points where user_id = $1`, [heir])) === 0, '아이디가 막힌 동안에는 이어받기도 안 된다');
await db.exec(`update public.legacy_pw_attempts set first_at = now() - interval '61 minutes'`);
ok((await claim('nope')) === 0 && (await failsOf('name:oldtank')) === 1, '1시간이 지나면 다시 셈 · 틀린 이어받기도 센다');
ok((await claim('tank-pw')) === 1 && (await failsOf('name:oldtank')) === 1
  && (await one(`select count(*)::int r from public.player_points where user_id = $1`, [heir])) === 1, '맞는 비밀번호로 이어받기 1건 (세지 않는다)');
ok(/permission denied/.test(await err(heir, 'select count(*) r from public.legacy_pw_attempts')), '횟수 표는 아무도 직접 못 읽는다');
ok(/permission denied/.test(await err(heir, `select public._legacy_pw_fail('x') r`)), '_legacy_pw_fail 은 직접 못 부른다');

// ---------- 6. 과일은 퍼즐 주간리그 · 도전장 목록에 없다 ----------
ok((await one(`select 'fruit' = any (public._pleague_games()) or 'fruit' = any (public._duel_games()) r`)) === false, '과일: 리그 · 도전장 목록에 없음');
ok(/bad game/.test(await err(olds[0], `select public.duel_create('fruit', $1) r`, [olds[1]])), '과일 도전장: bad game');
ok(/bad game/.test(await err(olds[0], `select public.puzzle_league_start('fruit') r`)), '과일 리그 시작: bad game');

console.log(`\n${checks - fails}/${checks} 통과`);
process.exit(fails ? 1 : 0);
