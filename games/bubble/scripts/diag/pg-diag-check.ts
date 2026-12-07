/**
 * 진단 기록 SQL(…_bubble_diag_logs.sql)과 조회 파일(sessions · timeline · before-drop)을 PGlite 에서 돌려 본다.
 * 모든 마이그레이션을 올린 뒤, 기기 쪽 기록기(src/net/diag.ts)로 방장 · 손님 기록을 만들어 bubble_diag_put 으로 올리고 조회 결과를 찍는다.
 *
 *   node scripts/diag/pg-diag-check.ts <pg 폴더>     (<pg 폴더> = @electric-sql/pglite ≥ 0.4 를 설치한 폴더)
 */
import { readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { DiagRecorder, type DiagBatch } from '../../src/net/diag.ts';

const here = dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2).filter((a) => a !== '--');
const pgDir = resolve(argv[0] ?? '.');
const migDir = resolve(join(here, '../../../../supabase/migrations'));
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

let fails = 0;
let checks = 0;
const ok = (cond: boolean, msg: string) => {
  checks++;
  console.log(`${cond ? 'OK  ' : 'FAIL'} ${msg}`);
  if (!cond) fails++;
};
const signUp = async (login: string): Promise<string> =>
  (await db.query('insert into auth.users (email, raw_user_meta_data) values ($1, $2) returning id', [`${login}@sia-world.local`, { nickname: login }])).rows[0].id;
/** 한 연결을 같이 쓰므로 한 번에 하나씩 (기록기 두 대가 동시에 올린다) */
let lock: Promise<unknown> = Promise.resolve();
function as(uid: string | null, sql: string, params: unknown[] = []): Promise<{ rows?: Row[]; error?: string }> {
  const p = lock.then(() => asNow(uid, sql, params));
  lock = p.catch(() => undefined);
  return p;
}
async function asNow(uid: string | null, sql: string, params: unknown[] = []): Promise<{ rows?: Row[]; error?: string }> {
  await db.exec(`reset role; select set_config('request.jwt.claim.sub', '${uid ?? ''}', false);`);
  await db.exec(uid ? 'set role authenticated' : 'set role anon');
  try {
    return { rows: (await db.query(sql, params)).rows as Row[] };
  } catch (e) {
    return { error: (e as Error).message };
  } finally {
    await db.exec('reset role');
  }
}
const PUT = 'select public.bubble_diag_put($1, $2, $3, $4, $5, $6, $7, $8) r';
const put = async (uid: string | null, b: DiagBatch) => (await as(uid, PUT, [b.s, b.room, b.role, b.run, b.ver, b.dev, b.part, b])).rows?.[0]?.r ?? 'ERR';

const host = await signUp('hosta');
const guest = await signUp('guestb');

// 기기 두 대 흉내: 시계는 손님이 120ms 빠르다. 방장이 판 도중 손님을 잃는다.
const T0 = Date.now() - 60_000;
let clock = T0;
const run = '11111111-2222-3333-4444-555555555555';
const mk = (uid: string) => {
  const got: DiagBatch[] = [];
  const r = new DiagRecorder();
  r.configure({ version: 'abc1234', upload: async (b) => { got.push(b); return (await put(uid, b)) === 'ok' ? 'ok' : 'fail'; }, now: () => clock, listen: false, setTimer: () => 0, clearTimer: () => {} });
  return { r, got };
};
const H = mk(host);
const G = mk(guest);
H.r.begin('abcd23');
G.r.begin('abcd23');
H.r.setRole('leader');
G.r.setRole('member');
for (let i = 0; i < 30; i++) {
  clock += 1000;
  if (i === 2) { H.r.setRole('host', run); G.r.setRole('guest', run); H.r.ev('start', { role: 'host' }); G.r.ev('start', { role: 'guest' }); }
  H.r.ev('rtt', { p: 'd', ms: 40 + i, off: 120 });
  G.r.ev('rtt', { p: 'c', ms: 520, off: -120 });
  H.r.count('o.d.in', 50);
  H.r.setProbe('game', () => ({ tick: i * 60 }));
  H.r.summary();
  G.r.summary();
  if (i === 20) { G.r.ev('ch', { c: 'R', s: 'CHANNEL_ERROR', e: 'Client presence rate limit exceeded' }); H.r.ev('judge', { who: 'guest', here: false, quiet: 4100 }); H.r.ev('lost', { why: '친구와 연결이 끊겼어요' }); }
  if (i === 10) await H.r.flush('mid');
}
H.r.end('leave');
G.r.end('leave');
await new Promise((r) => setTimeout(r, 200));
const n = (await db.query('select count(*)::int n, count(distinct session)::int s from public.bubble_diag_logs')).rows[0] as Row;
ok(n.n >= 3 && n.s === 2, `올린 묶음 ${n.n}개 · 세션 ${n.s}개`);
const roles = (await db.query(`select session, role, run from public.bubble_diag_logs order by id`)).rows as Row[];
ok(roles.some((x) => x.role === 'host' && x.run === run), '역할 host · 판 id 저장');

// 권한 · 검사 · 한도
const one = H.got[0];
ok((await as(null, PUT, [one.s, one.room, one.role, one.run, one.ver, one.dev, one.part, one])).error?.includes('permission') === true, 'anon 은 부를 수 없다');
ok((await as(host, 'select count(*) r from public.bubble_diag_logs')).error?.includes('permission') === true, '사용자는 표를 못 읽는다');
await db.exec(`grant execute on function public.bubble_diag_put(text, text, text, text, text, text, int, jsonb) to anon`);
ok((await as(null, PUT, [one.s, one.room, one.role, one.run, one.ver, one.dev, one.part, one])).rows?.[0]?.r === 'login', '토큰 없이 불러도 login (함수 안 검사)');
await db.exec(`revoke execute on function public.bubble_diag_put(text, text, text, text, text, text, int, jsonb) from anon`);
ok((await put(host, { ...one, room: 'ABC!' })) === 'bad', '이상한 방 코드는 bad');
ok((await put(host, { ...one, ev: [[0, 'x', 'y'.repeat(70_000)]] })) === 'big', '64 KB 넘으면 big');
let last = '';
for (let i = 0; i < 25; i++) last = await put(guest, { ...one, part: 100 + i });
ok(last === 'limit', `1분에 20번 넘으면 limit (${last})`);
await db.exec(`update public.app_settings set value = 'false'::jsonb where key = 'bubble_diag'`);
ok((await put(host, one)) === 'off', 'app_settings bubble_diag = false 면 off');
await db.exec(`update public.app_settings set value = 'true'::jsonb where key = 'bubble_diag'`);
await db.exec(`delete from public.bubble_diag_logs where part >= 100`);
const cron = (await db.query(`select * from cron.jobs where name = 'sia-bubble-diag-cleanup'`)).rows as Row[];
ok(cron.length === 1, '정리 cron 등록');

// 조회 파일 (운영에서처럼 postgres 로)
for (const f of ['sessions.sql', 'timeline.sql', 'before-drop.sql']) {
  const sql = readFileSync(join(here, f), 'utf8');
  try {
    const rows = (await db.query(sql)).rows as Row[];
    ok(rows.length > 0, `${f}: ${rows.length}줄`);
    console.log(Object.keys(rows[0] ?? {}).join(','));
    for (const r of rows.slice(0, f === 'sessions.sql' ? 5 : 8)) console.log('   ', Object.values(r).map((v) => String(v)).join(' | ').slice(0, 240));
    if (f === 'before-drop.sql') ok(rows.some((r) => r.mark === '>>>' && r.kind === 'judge'), 'before-drop: 끊김 판정이 기준');
    if (f === 'sessions.sql') ok(rows.some((r) => r.role === 'host' && Number(r.ch_bad) === 0) && rows.some((r) => r.role === 'guest' && Number(r.ch_bad) === 1), 'sessions: 손님 채널 오류 1');
  } catch (e) {
    ok(false, `${f}: ${(e as Error).message}`);
  }
}

console.log(`${checks - fails}/${checks} 통과`);
if (fails) process.exit(1);
