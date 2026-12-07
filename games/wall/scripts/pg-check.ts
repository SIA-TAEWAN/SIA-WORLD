/**
 * 시아벽바둑 SQL(20261205143037_wall.sql)을 실제 Postgres(PGlite)에서 확인한다: 모든 마이그레이션을 올린 뒤
 * 열림 확인 · 권한 · 낙관적 잠금 · 기록(승패 · 해피코인 · 무승부 · 20초 · 쉬움 · 하루 30판) · 랭킹 뷰.
 *   npm run pgcheck -- <pg 폴더>   (<pg 폴더> = @electric-sql/pglite ≥ 0.4 를 설치한 폴더)
 */
import { readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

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


let fails = 0;
const ok = (cond: boolean, msg: string) => {
  console.log(`${cond ? 'OK  ' : 'FAIL'} ${msg}`);
  if (!cond) fails++;
};
const signUp = async (login: string): Promise<string> =>
  (await db.query('insert into auth.users (email, raw_user_meta_data) values ($1, $2) returning id', [`${login}@sia-world.local`, { nickname: login }])).rows[0].id;
async function as<T = Row>(who: 'service' | 'user', uid: string | null, sql: string, args: unknown[] = []): Promise<T[] | string> {
  await db.exec(`reset role; select set_config('request.jwt.claim.sub', '${who === 'user' ? uid ?? '' : ''}', false);`);
  await db.exec(who === 'service' ? 'set role service_role' : 'set role authenticated');
  try {
    return (await db.query(sql, args)).rows as T[];
  } catch (e) {
    return (e as Error).message;
  } finally {
    await db.exec('reset role');
  }
}
const a = await signUp('wallua');
const b = await signUp('wallub');
const adm = await signUp('wallad');
await db.query('update public.profiles set is_admin = true where id = $1', [adm]);

// 열림 확인: 닫힌 채로 시작 → 보통 사람은 'game closed', 관리자는 통과
const closed = await as('service', null, 'select public.wall_check($1) j', [a]);
ok(closed === 'game closed', `닫혀 있으면 wall_check 거절 (${JSON.stringify(closed).slice(0, 60)})`);
const admOk = await as('service', null, 'select public.wall_check($1) j', [adm]);
ok(Array.isArray(admOk) && admOk[0].j.nickname === 'wallad', '관리자는 닫혀 있어도 통과 + 닉네임');
await db.query(`update public.app_settings set value = 'true'::jsonb where key = 'game_open:wall'`);
const open = await as('service', null, 'select public.wall_check($1) j', [a]);
ok(Array.isArray(open) && typeof open[0].j.now === 'number', '열면 통과 + 서버 시각');

// 기기는 표 · 기록 함수에 직접 못 닿는다
ok(typeof (await as('user', a, 'select * from public.wall_games')) === 'string', '기기는 wall_games 를 못 읽는다');
ok(typeof (await as('user', a, 'select public.wall_record(gen_random_uuid())')) === 'string', '기기는 wall_record 를 못 부른다');
ok(Array.isArray(await as('user', a, 'select * from public.wall_ranking')), '랭킹 뷰는 읽을 수 있다');

// Edge Function 이 하는 것처럼 service role 로 판을 쓰고 기록한다
const result = (winner: number | null, reason = 'normal') => ({ score: [30, 19], winner, reason });
async function finished(kind: string, level: string | null, guest: string | null, res: unknown, secs = 60): Promise<string> {
  const r = await as('service', null, `insert into public.wall_games (kind, level, host, guest, status, state, started_at, done_at)
    values ($1, $2, $3, $4, 'done', $5, now() - make_interval(secs => $6), now()) returning id`, [kind, level, a, guest, { result: res }, secs]);
  if (!Array.isArray(r)) throw new Error(r);
  return r[0].id as string;
}
const rec = async (id: string) => {
  const r = await as('service', null, 'select public.wall_record($1) j', [id]);
  if (!Array.isArray(r)) throw new Error(r);
  return r[0].j as Row;
};
const stats = async (u: string) => (await db.query('select wins, losses from public.wall_rankings where user_id = $1', [u])).rows[0] ?? { wins: 0, losses: 0 };
const coins = async (u: string) => Number((await db.query(`select count(*) n from public.sia_coin_logs where user_id = $1 and game = 'wall'`, [u])).rows[0].n);

// 저장 (낙관적 잠금): version 이 맞을 때만
const g = await as('service', null, `insert into public.wall_games (kind, host, status) values ('pvp', $1, 'waiting') returning id, version`, [a]);
ok(Array.isArray(g), 'service role 로 방 만들기');
if (Array.isArray(g)) {
  const up1 = await as('service', null, `update public.wall_games set guest = $2, version = version + 1 where id = $1 and version = 0 returning id`, [g[0].id, b]);
  const up2 = await as('service', null, `update public.wall_games set guest = null, version = version + 1 where id = $1 and version = 0 returning id`, [g[0].id]);
  ok(Array.isArray(up1) && up1.length === 1 && Array.isArray(up2) && up2.length === 0, 'version 이 바뀐 뒤의 저장은 0줄');
}

const p1 = await finished('pvp', null, b, result(0));
const r1 = await rec(p1);
ok(r1.status === 'done', `1:1 기록 (${JSON.stringify(r1)})`);
ok((await stats(a)).wins === 1 && (await stats(b)).losses === 1, '이긴 사람 승 +1, 진 사람 패 +1');
ok((await coins(a)) === 1, '해피코인 +1 (이긴 사람)');
ok((await rec(p1)).status === 'none', '같은 판은 한 번만');
const p2 = await finished('pvp', null, b, result(1, 'leave'));
await db.query(`delete from public.sia_coin_logs where user_id in ($1, $2)`, [a, b]); // 15초 안 중복 막기를 피해서
await rec(p2);
ok((await stats(b)).wins === 1 && (await stats(a)).losses === 1, '나간 사람(방장) 패, 남은 사람 승');
ok((await coins(a)) === 0 && (await coins(b)) === 1, '나간 사람은 해피코인 없음');
ok((await rec(await finished('pvp', null, b, result(null)))).status === 'draw', '무승부는 기록 없음');
ok((await rec(await finished('pvp', null, b, result(0), 10))).status === 'short', '20초 안에 끝난 판은 기록 없음');
ok((await rec(await finished('ai', 'easy', null, result(0)))).status === 'easy', 'AI 쉬움은 기록 없음');
const before = await stats(a);
const ai1 = await rec(await finished('ai', 'hard', null, result(0)));
ok(ai1.status === 'done' && (await stats(a)).wins === before.wins + 1, 'AI 어려움 승리 기록');
const today = await as('service', null, 'select public.wall_ai_today($1) n', [a]);
ok(Array.isArray(today) && today[0].n === 1, '오늘 AI 기록 1');
for (let i = 0; i < 29; i++) await rec(await finished('ai', 'normal', null, result(1)));
ok((await rec(await finished('ai', 'normal', null, result(0)))).status === 'limit', 'AI 는 하루 30판까지');
const rk = await as('user', b, 'select nickname, wins, losses, place from public.wall_ranking order by place');
ok(Array.isArray(rk) && rk.length === 2, `랭킹 두 사람 (${JSON.stringify(rk)})`);

console.log(fails ? `실패 ${fails}개` : '모두 통과');
process.exit(fails ? 1 : 0);
