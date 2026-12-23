/**
 * *_idle.sql (엘리멘탈 나이츠 키우기: 저장 · 해피코인 · 랭킹) 을 실제 Postgres(PGlite)에서 확인한다 (모든 마이그레이션을 올린 뒤).
 * 규칙은 실제 것(supabase/functions/_shared/idle)을 Edge Function idle-action 과 같은 순서로 돌린다: idle_load → runAction → idle_commit.
 *   - 버전이 다르면 'conflict' (두 기기가 동시에 받아도 한 번만), 닫힌 게임은 관리자만
 *   - 해피코인은 하루 5개까지, 규칙 값을 부풀려 보내도 넘지 않는다, sia_coin_logs 에는 남지 않는다
 *   - 12시간 넘게 꺼 둬도 12시간치, 랭킹은 관리자 제외 · 깬 스테이지 순, 기기(authenticated)는 두 함수 · 표를 못 건드린다
 *
 *   node --experimental-strip-types scripts/pg-idle.ts <pg 폴더> [마이그레이션 폴더]
 *   <pg 폴더> = @electric-sql/pglite ≥ 0.4 를 설치한 폴더 (npm i @electric-sql/pglite@0.4)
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
  create table auth.users (id uuid primary key default gen_random_uuid(), email text, raw_user_meta_data jsonb);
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
const signUp = async (login: string): Promise<string> =>
  (await db.query('insert into auth.users (email, raw_user_meta_data) values ($1, $2) returning id', [`${login}@sia-world.local`, { nickname: login }])).rows[0].id;
/** uid 로 부른 결과 첫 줄의 r */
async function as(uid: string, sql: string, params: unknown[] = []): Promise<any> {
  await db.exec(`reset role; select set_config('request.jwt.claim.sub', '${uid}', false); set role authenticated`);
  try {
    return ((await db.query(sql, params)).rows as Row[])[0]?.r;
  } finally {
    await db.exec('reset role');
  }
}
/** 오류 글자 (오류가 없으면 '') */
async function err(uid: string, sql: string, params: unknown[] = []): Promise<string> {
  try { await as(uid, sql, params); return ''; } catch (e) { return (e as Error).message; }
}
const one = async (sql: string, params: unknown[] = []): Promise<any> => ((await db.query(sql, params)).rows as Row[])[0]?.r;


import { B } from '../supabase/functions/_shared/idle/balance.ts';
import { cleanState, newState, runAction, type ActionId, type IdleState } from '../supabase/functions/_shared/idle/rules.ts';

/** service_role 로 부른다 (Edge Function 처럼) */
async function svc(sql: string, params: unknown[] = []): Promise<any> {
  await db.exec('reset role; set role service_role');
  try {
    return ((await db.query(sql, params)).rows as Row[])[0]?.r;
  } finally {
    await db.exec('reset role');
  }
}
const svcErr = (sql: string, params: unknown[] = []) => svc(sql, params).then(() => '', (e) => (e as Error).message);
const coins = async (u: string) => Number(await one('select sia_coins r from public.wallets where user_id = $1', [u]));
/** idle-action 과 같은 한 번: 읽기 → 규칙 → 저장. now 를 주면 그 시각으로 (시간 건너뛰기) */
async function step(u: string, action: ActionId, args: unknown[] = [], at?: number): Promise<{ state: IdleState; paid: number; sia: number; version: number }> {
  const loaded = await svc('select public.idle_load($1) r', [u]);
  const now = at ?? Number(loaded.now);
  const before = loaded.state ? cleanState(loaded.state, now) : newState(now, 7);
  const r = runAction(before, action, args, now);
  const saved = await svc('select public.idle_commit($1, $2, $3, $4) r', [u, loaded.version, JSON.stringify(r.state), r.coins]);
  return { state: r.state, paid: saved.paid, sia: saved.sia, version: saved.version };
}

const a = await signUp('idlea');
const b = await signUp('idleb');
const boss = await signUp('idleboss');
await db.query('update public.profiles set is_admin = true where id = $1', [boss]);

// ---------- 닫힌 게임 ----------
ok((await svcErr('select public.idle_load($1) r', [a])).includes('game closed'), '닫힌 게임: 거절');
ok((await svc('select public.idle_load($1) r', [boss])).version === 0, '닫혀 있어도 관리자는 된다');
await db.exec(`update public.app_settings set value = 'true'::jsonb where key = 'game_open:idle'`);

// ---------- 권한 ----------
for (const q of [`select public.idle_load('${a}') r`, `select public.idle_commit('${a}', 0, '{}'::jsonb, 5) r`, 'select count(*) r from public.idle_profiles', 'select count(*) r from public.idle_coin_days']) {
  ok(/permission denied/.test(await err(a, q)), `기기는 못 부른다: ${q.slice(0, 40)}`);
}

// ---------- 저장 · 버전 ----------
const first = await svc('select public.idle_load($1) r', [a]);
ok(first.state === null && first.version === 0 && Number.isSafeInteger(Number(first.now)), '처음: 상태 없음 · 버전 0 · 서버 시각');
const t0 = Number(first.now);
let r = await step(a, 'ping', [], t0);
ok(r.version === 1 && r.state.stage === 1, '첫 저장');
const old = await svc('select public.idle_load($1) r', [a]);
await step(a, 'ping', [], t0 + 30_000);
ok((await svcErr('select public.idle_commit($1, $2, $3, $4) r', [a, old.version, JSON.stringify(old.state), 0])).includes('conflict'), '그사이 저장됐으면 conflict (두 기기가 동시에 받아도 한 번만)');
ok((await svcErr('select public.idle_commit($1, $2, $3, $4) r', [a, 2, null, 0])).includes('bad state'), '빈 상태 거절');

// ---------- 방치 12시간 ----------
r = await step(a, 'ping', [], t0 + 30_000 + 40 * 3600_000);
ok(r.state.pending.sec === B.idleCapSec, `40시간 꺼 둬도 12시간치 (${r.state.pending.sec}초)`);
const g0 = r.state.gold;
r = await step(a, 'claim', [], t0 + 31_000 + 40 * 3600_000);
ok(r.state.gold > g0 && r.state.pending.sec === 0 && r.paid === 1, '보상 받기: 골드가 들어오고 임무 해피코인 1개');
ok((await coins(a)) === r.sia, '돌려준 잔액 = 지갑');

// ---------- 해피코인 하루 5개 ----------
const c0 = await coins(a);
let v = (await svc('select public.idle_load($1) r', [a])) as { version: number; state: unknown };
const give = async (n: number) => { const s = await svc('select public.idle_commit($1, $2, $3, $4) r', [a, v.version, JSON.stringify(v.state), n]); v.version = s.version; return s.paid as number; };
ok((await give(99)) === B.coinDay - 1, '부풀려 보내도 오늘 남은 만큼만 (4개)');
ok((await give(3)) === 0 && (await give(-2)) === 0, '다 받은 날은 0개 · 음수는 0개');
ok((await coins(a)) === c0 + B.coinDay - 1, `오늘 받은 것은 모두 ${B.coinDay}개`);
ok(Number(await one('select coins r from public.idle_coin_days where user_id = $1', [a])) === B.coinDay, '하루 기록 5');
ok(Number(await one('select public._idle_coin_day() r')) === B.coinDay, 'SQL 의 하루 상한 = 규칙의 coinDay');
ok(Number(await one(`select count(*)::int r from public.sia_coin_logs where user_id = $1`, [a])) === 0, '판 기록(sia_coin_logs)에는 남지 않는다');
ok(Number((await one('select public._ach_stats($1) r', [a])).coins) >= B.coinDay, '업적의 받은 코인에 들어간다');
await db.query(`update public.idle_coin_days set day = day - 1 where user_id = $1`, [a]);
ok((await give(1)) === 1, '날이 바뀌면 다시 받는다');

// ---------- 랭킹 ----------
const push = async (u: string, best: number) => {
  const l = await svc('select public.idle_load($1) r', [u]);
  const st = l.state ? cleanState(l.state, Number(l.now)) : newState(Number(l.now), 3);
  st.stage = best; st.best = best;
  await svc('select public.idle_commit($1, $2, $3, $4) r', [u, l.version, JSON.stringify(st), 0]);
};
await push(a, 31);
await push(b, 45);
await push(boss, 99);
const rank = (await db.query('select user_id, cleared, place, total from public.idle_ranking order by place')).rows as Row[];
ok(rank.length === 2 && rank[0].user_id === b && rank[0].cleared === 44 && rank[1].user_id === a && rank[1].cleared === 30 && rank[0].total === 2, '랭킹: 깬 스테이지 순 · 관리자 제외');
await push(b, 20);
ok(Number(await one('select best_stage r from public.idle_profiles where user_id = $1', [b])) === 45, '최고 기록은 내려가지 않는다 (환생해도)');
await db.exec('set role anon');
ok(((await db.query('select count(*)::int n from public.idle_ranking')).rows as Row[])[0].n === 2, '랭킹은 누구나 읽는다');
await db.exec('reset role');
ok((await svcErr('select public.idle_load($1) r', ['00000000-0000-4000-8000-000000000009'])).includes('need login'), '없는 사람');

console.log(`확인 ${checks}개, 실패 ${fails}개`);
process.exit(fails ? 1 : 0);
