/**
 * 179_pang_verify.sql 을 실제 Postgres(PGlite)에서 돌려 본다: 모든 마이그레이션을 차례로 올린 뒤
 * pang_state · pang_start(서버 시드) · (pang-finish 가 하는 일: 규칙으로 다시 돌리기 → pang_finish_verified) · 별 · 목숨 · 해피코인 · 랭킹 · 권한.
 *
 *   npm run pgcheck -- <pg 폴더> [마이그레이션 폴더]
 *   <pg 폴더> = @electric-sql/pglite ≥ 0.4 를 설치한 폴더 (npm i @electric-sql/pglite@0.4)
 */
import { readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { LEVELS } from '../../../supabase/functions/_shared/pang/levels.ts';
import { VerifyError, verifyRun } from '../../../supabase/functions/_shared/pang/verify.ts';
import { autoplay } from '../tests/autoplay.ts';

const here = dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2).filter((a) => a !== '--');
const pgDir = resolve(argv[0] ?? '.');
const migDir = resolve(argv[1] ?? join(here, '../../../supabase/migrations'));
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
// 189: 닫힌 게임(game_open:<id> = false)은 보통 사람의 시작이 막힌다 — 이 검사는 게임 규칙을 보므로 모두 연다 (닫힘 확인은 scripts/pg-require-open.ts).
// 마이그레이션이 정한 값은 shipped_open (임시 표)에 남겨 둔다
await db.exec(`create temp table shipped_open as select key, value from public.app_settings where key like 'game_open:%'`);
await db.exec(`update public.app_settings set value = 'true'::jsonb where key like 'game_open:%'`);

let fails = 0;
let checks = 0;
const ok = (cond: boolean, msg: string) => {
  checks++;
  if (!cond || process.env.VERBOSE) console.log(`${cond ? 'OK  ' : 'FAIL'} ${msg}`);
  if (!cond) fails++;
};
const signUp = async (login: string): Promise<string> =>
  (await db.query('insert into auth.users (email, raw_user_meta_data) values ($1, $2) returning id', [`${login}@sia-world.local`, { nickname: login }])).rows[0].id;
async function as(uid: string | null, sql: string, params: unknown[] = []): Promise<Row[]> {
  await db.exec(`reset role; select set_config('request.jwt.claim.sub', '${uid ?? ''}', false);`);
  await db.exec(uid ? 'set role authenticated' : 'set role anon');
  try {
    return (await db.query(sql, params)).rows as Row[];
  } finally {
    await db.exec('reset role');
  }
}
async function call(uid: string | null, sql: string, params: unknown[] = []): Promise<{ ok?: any; error?: string }> {
  try {
    return { ok: (await as(uid, sql, params))[0]?.r };
  } catch (e) {
    return { error: (e as Error).message };
  }
}
async function svc(sql: string, params: unknown[] = []): Promise<{ ok?: any; error?: string }> {
  await db.exec(`reset role; select set_config('request.jwt.claim.sub', '', false); set role service_role`);
  try {
    return { ok: ((await db.query(sql, params)).rows as Row[])[0]?.r };
  } catch (e) {
    return { error: (e as Error).message };
  } finally {
    await db.exec('reset role');
  }
}
const backdate = (run: string, sec: number) => db.query(`update public.pang_runs set started_at = now() - make_interval(secs => $2) where id = $1`, [run, sec]);

/** Edge Function pang-finish 가 하는 일 (읽기 → 다시 돌리기 → 저장) */
async function finish(user: string, runId: string, log: unknown, claimed: { won: boolean | null; score: number | null } = { won: null, score: null }): Promise<{ ok?: any; error?: string }> {
  const run = (await db.query('select * from public.pang_runs where id = $1', [runId])).rows[0] as Row | undefined;
  if (!run || run.user_id !== user || run.finished_at || run.seed == null) return { error: 'bad run' };
  let v;
  try { v = verifyRun(Number(run.stage), Number(run.seed), log); } catch (e) { if (e instanceof VerifyError) return { error: e.message }; throw e; }
  return svc('select public.pang_finish_verified($1, $2, $3, $4, $5) r', [user, runId, v, claimed, JSON.stringify(log)]);
}
/** 그 판 시드로 이기거나 지는 기록 */
function play(stage: number, seed: number, wantWin: boolean) {
  for (let k = 0; k < 80; k++) {
    const p = autoplay(LEVELS[stage - 1], seed, wantWin ? 0.1 * (k % 3) : 1, k + 1);
    if (p.won === wantWin) return p;
  }
  throw new Error('no run');
}

const a = await signUp('panga');
const b = await signUp('pangb');

let s = (await call(a, 'select public.pang_state() r')).ok;
ok(s?.lives === 5 && Object.keys(s.stars).length === 0, `처음 상태 ${JSON.stringify(s)}`);
ok((await call(a, 'select public.pang_finish($1, true, 3000000, 10) r', ['00000000-0000-0000-0000-000000000000'])).error !== undefined, '옛 pang_finish 는 없다');
ok((await call(a, 'select public.pang_start(2) r')).error?.includes('locked stage') === true, '안 열린 판');

const T1 = '11111111-1111-4111-8111-111111111111';
const r1 = (await call(a, 'select public.pang_start(1, $1) r', [T1])).ok;
ok(typeof r1?.run === 'string' && Number.isInteger(r1.seed) && r1.seed >= 0 && r1.seed <= 4294967295 && r1.lives === 4, `시작 + 서버 시드 ${JSON.stringify(r1)}`);
const again = (await call(a, 'select public.pang_start(1, $1) r', [T1])).ok;
ok(again?.run === r1.run && again.seed === r1.seed && again.lives === 4, `같은 시작 요청(p_try)을 다시 보냄 = 같은 판 · 같은 시드 · 목숨 그대로 ${JSON.stringify(again)}`);
const fresh = (await call(a, 'select public.pang_start(1) r')).ok;
ok(fresh?.run !== r1.run && fresh.lives === 3, `요청 표시 없이(또는 새 요청) 다시 시작 = 새 판 · 목숨 하나 ${JSON.stringify(fresh)}`);
const fresh2 = (await call(a, 'select public.pang_start(1, $1) r', ['22222222-2222-4222-8222-222222222222'])).ok;
ok(fresh2?.run !== r1.run && fresh2.run !== fresh.run && fresh2.lives === 2, '다른 요청 표시 = 새 판 · 목숨 하나');
ok(Number((await db.query('select seed from public.pang_runs where id = $1', [r1.run])).rows[0]['seed']) === r1.seed, '다른 시작이 먼저 시작한 판의 시드를 바꾸지 않는다');
// 아래 확인은 목숨 4개에서 이어 간다
await db.query('update public.pang_profiles set lives = 4 where user_id = $1', [a]);
await db.query('delete from public.pang_runs where id = any($1::uuid[])', [[fresh.run, fresh2.run]]);
const win1 = play(1, r1.seed, true);
ok((await call(a, 'select public.pang_finish_verified($1, $2, $3, null, null) r', [a, r1.run, { stage: 1, won: true, score: 3000000, swaps: 5 }])).error?.includes('permission') === true, '사용자는 pang_finish_verified 를 못 부름');
ok((await finish(a, r1.run, win1.log)).error?.includes('too fast') === true, '너무 빨리 끝냄');
await backdate(r1.run, 600);
ok((await finish(a, r1.run, win1.log.slice(0, -1))).error === 'not over', '끝나지 않은 기록');
ok((await finish(a, r1.run, [[0, 0, 0, 0]])).error === 'bad move', '지어낸 기록');
ok((await finish(b, r1.run, win1.log)).error === 'bad run', '남의 판');
let f = (await finish(a, r1.run, win1.log, { won: true, score: win1.score })).ok;
ok(f?.stars === win1.stars && f.best === win1.score && f.won === true && f.score === win1.score && f.match === true && f.gotCoin === true && f.siaCoins === 1 && f.lifeBack === true && f.lives === 5, `1판 깸 ${JSON.stringify(f)}`);
ok((await finish(a, r1.run, win1.log)).error === 'bad run', '같은 판 두 번');
ok((await svc('select public.pang_finish_verified($1, $2, $3, null, null) r', [a, r1.run, { stage: 1, won: true, score: 1, swaps: 1 }])).error?.includes('bad run') === true, 'SQL 도 두 번은 거절');
const run1 = (await db.query('select won, score, swaps, claim_ok, log from public.pang_runs where id = $1', [r1.run])).rows[0] as Row;
ok(run1.won === true && run1.score === win1.score && run1.swaps === win1.log.length && run1.claim_ok === true && Array.isArray(run1.log), `판 줄 ${JSON.stringify({ ...run1, log: run1.log?.length })}`);

// 지는 판: 별 · 최고 · 목숨은 그대로, 해피코인은 (15초가 지나면) 1개
await db.query(`update public.sia_coin_logs set created_at = now() - interval '1 minute' where user_id = $1`, [a]);
const r2 = (await call(a, 'select public.pang_start(2) r')).ok;
ok(r2?.lives === 4, '2판 열림');
await backdate(r2.run, 900);
const lose2 = play(2, r2.seed, false);
f = (await finish(a, r2.run, lose2.log, { won: true, score: 2_999_999 })).ok;
ok(f?.stars === 0 && f.won === false && f.match === false && f.lifeBack === false && f.gotCoin === true && f.siaCoins === 2, `진 판 (기기는 이겼다고 함) ${JSON.stringify(f)}`);
s = (await call(a, 'select public.pang_state() r')).ok;
ok(s?.stars['1'] === win1.stars && s.stars['2'] === undefined && s.best['1'] === win1.score, `상태 ${JSON.stringify(s)}`);

// 3시간 지난 판 · 시드 없는 옛 판
const r3 = (await call(a, 'select public.pang_start(2) r')).ok;
await backdate(r3.run, 4 * 3600);
ok((await finish(a, r3.run, play(2, r3.seed, true).log)).error?.includes('bad run') === true, '3시간 지난 판');
const old = (await db.query(`insert into public.pang_runs (user_id, stage) values ($1, 1) returning id`, [a])).rows[0] as Row;
ok((await finish(a, old.id, win1.log)).error === 'bad run', '시드 없는 옛 판');
ok((await svc('select public.pang_finish_verified($1, $2, $3, null, null) r', [a, old.id, { stage: 1, won: true, score: 100, swaps: 1 }])).error?.includes('bad run') === true, 'SQL 도 시드 없는 판 거절');
ok((await call(a, 'select public.pang_start(1) r')).ok?.run !== old.id, '시드 없는 판은 재시도로 돌려주지 않는다');

// 결과 모양
const r4 = (await call(b, 'select public.pang_start(1) r')).ok;
await backdate(r4.run, 900);
ok((await svc('select public.pang_finish_verified($1, $2, $3, null, null) r', [b, r4.run, { stage: 2, won: true, score: 100, swaps: 3 }])).error?.includes('bad score') === true, '다른 스테이지 결과');
ok((await svc('select public.pang_finish_verified($1, $2, $3, null, null) r', [b, r4.run, { stage: 1, won: 'yes', score: 100, swaps: 3 }])).error?.includes('bad score') === true, '모양이 틀린 결과');
f = (await finish(b, r4.run, play(1, r4.seed, true).log)).ok;
ok(f?.stars >= 1 && f.match === false, `기기 결과 없이도 서버 결과로 ${JSON.stringify(f)}`);

const rows = await as(b, 'select nickname, total_stars, place from public.pang_ranking order by place');
ok(rows.length === 2 && rows.every((r) => r.total_stars >= 1), `랭킹 ${JSON.stringify(rows)}`);
ok((await call(a, 'select count(*) r from public.pang_runs')).error?.includes('permission') === true, 'pang_runs 직접 읽기 막힘');
ok((await call(a, 'select public._pang_rules() r')).error?.includes('permission') === true, '_pang_rules 직접 못 부름');

console.log(`${checks - fails}/${checks} 통과`);
if (fails) process.exit(1);
