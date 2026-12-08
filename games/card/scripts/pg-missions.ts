/**
 * 시아카드배틀 하루 미션을 실제 Postgres(PGlite)에서 확인한다 (모든 마이그레이션을 올린 뒤, 20261208033041_card_missions.sql):
 *   - 미션 표(_mission_const('card'))가 없으면 세지 않고 missions null · 옛 4인자 이름 호출도 받음 (p_stats null)
 *   - 표가 있으면(없으면 여기서 card 줄을 넣는다): SQL 고르기 = TS, 막마다 올린 누계에서 늘어난 만큼만 더함 (두 번 세지 않음),
 *     지갑에 미션 코인, 나머지 결과 그대로, service_role 만, 이상한 값도 받음
 *
 *   npx vite-node scripts/pg-missions.ts -- <pg 폴더>     (<pg 폴더> = @electric-sql/pglite ≥ 0.4 를 설치한 폴더)
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { missionConst, missionsOf } from '../../../supabase/functions/_shared/missions.ts';
import { MISSIONS, type StatKey } from '../../../supabase/functions/_shared/card/missions.ts';
import { apply, newRun, verifyRun, type RunState } from '../src/game/rules';
import { runInput } from '../tests/bot';

const ROOT = fileURLToPath(new URL('../../../', import.meta.url));
const pgDir = resolve(process.argv.slice(2).filter((a) => a !== '--')[0] ?? '.');
const req = createRequire(join(pgDir, 'x.js'));
const pglitePath = req.resolve('@electric-sql/pglite');
const { PGlite } = await import(pathToFileURL(pglitePath).href);
const pgcrypto = { name: 'pgcrypto', setup: async () => ({ bundlePath: pathToFileURL(join(dirname(pglitePath), 'pgcrypto.tar.gz')) }) };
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
const migDir = join(ROOT, 'supabase/migrations');
for (const f of readdirSync(migDir).filter((f) => f.endsWith('.sql')).sort()) {
  try { await db.exec(readFileSync(join(migDir, f), 'utf8').replace(/create extension if not exists pg_(cron|net)[^;]*;/g, '')); }
  catch (e) { throw new Error(`${f}: ${(e as Error).message}`); }
}
console.log('migrations ok');
let fails = 0;
const ok = (c: boolean, m: string) => { console.log(`${c ? 'OK  ' : 'FAIL'} ${m}`); if (!c) fails++; };
const one = async (sql: string, p: unknown[] = []) => (await db.query(sql, p)).rows[0]?.r;

const uid = (await db.query(`insert into auth.users (email, raw_user_meta_data) values ('a@x', '{"nickname":"a"}') returning id`)).rows[0].id;
await db.query(`insert into public.profiles (id, login_id, nickname) values ($1, 'tester01', 'tester01') on conflict do nothing`, [uid]);
// 판 하나 (봇): 2막 시작까지 + 끝까지
let seed = 0;
let run: RunState | null = null;
for (; seed < 60; seed++) {
  const r = newRun({ seed, hero: 'dog' });
  let n = 0;
  while (r.phase !== 'dead' && r.phase !== 'won' && n++ < 40000) apply(r, runInput(r));
  if (r.actStart.length >= 2) { run = r; break; }
}
if (!run) throw new Error('2막까지 간 판이 없다');
const log = run.log;
const snap = { mode: 'normal' as const, hero: 'dog', mastery: 0, seed, day: null };
const v1 = verifyRun(snap, log.slice(0, run.actStart[1] + 5));
const v2 = verifyRun(snap, log);
const rules = await one(`select public._card_const('rules') r`);
const mk = async () => (await db.query(`insert into public.card_runs (user_id, mode, hero, mastery, seed, rules) values ($1, 'normal', 'dog', 0, $2, $3) returning id`, [uid, seed, rules])).rows[0].id;
const fin = (id: string, v: any, stats: any) => one(`select public.card_finish_verified($1, $2, $3, $4, $5) r`, [uid, id, v.result, JSON.stringify(v.log), stats == null ? null : JSON.stringify(stats)]);
const fin4 = (id: string, v: any) => one(`select public.card_finish_verified(p_user => $1, p_run => $2, p_result => $3, p_log => $4) r`, [uid, id, v.result, JSON.stringify(v.log)]);

let id = await mk();
const hasCard = (await one(`select public._mission_const('card') r`)) != null;
let r = await fin(id, v1, v1.stats);
if (!hasCard) {
  ok(r.result.missions == null, '표가 없으면 missions null');
  ok(await one(`select mission_stats r from card_runs where id = $1`, [id]) == null, '표가 없으면 mission_stats 그대로');
}
// 옛 4인자 이름 호출
r = await fin4(id, v2);
ok(r.result.over === true && r.result.missions == null, '옛 4인자 이름 호출도 받음 (p_stats null → 세지 않음)');

// 1) 표를 넣는다 (공용 마이그레이션 흉내)
// 공용 마이그레이션에 card 줄이 이미 있으면 그대로
const body = (await db.query(`select pg_get_functiondef('public._mission_const(text)'::regprocedure) r`)).rows[0].r as string;
const cardRow = `when 'card' then '${JSON.stringify(missionConst(MISSIONS))}'::jsonb`;
await db.exec(body.replace(/case p_game/, `case p_game\n    ${cardRow}`));
ok(JSON.stringify(await one(`select public._mission_const('card') r`)) !== 'null', '_mission_const card');
// 표가 처음부터 있었으면(공용 마이그레이션) 위의 첫 업로드가 이미 셌다 → 그날 줄을 비우고 아래를 센다
await db.query(`delete from public.game_missions where user_id = $1 and game = 'card'`, [uid]);
const day = await one(`select to_char(public._daily_day(), 'YYYY-MM-DD') r`);
const sqlPick = await one(`select public._missions_of('card', public._daily_day()) r`);
ok(JSON.stringify(sqlPick.map((m: any) => m.id)) === JSON.stringify(missionsOf(MISSIONS, day).map((m: any) => m.id)), 'SQL 고르기 = TS');

id = await mk();
const c0 = Number(await one(`select sia_coins r from wallets where user_id = $1`, [uid]) ?? 0);
const a = await fin(id, v1, v1.stats);
ok(a.result.missions && a.result.missions.day === day, '1막 업로드: missions');
const have1 = Object.fromEntries(a.result.missions.list.map((m: any) => [m.id, m.have]));
const exp1 = Object.fromEntries(missionsOf(MISSIONS, day).map((m: any) => [m.id, Math.max(0, v1.stats[m.stat as StatKey])]));
ok(JSON.stringify(have1) === JSON.stringify(exp1), `1막 have = 누계 ${JSON.stringify(have1)}`);
const b = await fin(id, v2, v2.stats);
const have2 = Object.fromEntries(b.result.missions.list.map((m: any) => [m.id, m.have]));
const exp2 = Object.fromEntries(missionsOf(MISSIONS, day).map((m: any) => [m.id, v2.stats[m.stat as StatKey]]));
ok(JSON.stringify(have2) === JSON.stringify(exp2), `판 끝 have = 전체 누계 (두 번 세지 않음) ${JSON.stringify(have2)} vs ${JSON.stringify(exp2)}`);
const st = await one(`select stats r from game_missions where user_id = $1 and game = 'card'`, [uid]);
ok(MISSIONS.stats.every((k) => st[k] === v2.stats[k]), `game_missions.stats = 판 전체 ${JSON.stringify(st)}`);
const c1 = Number(await one(`select sia_coins r from wallets where user_id = $1`, [uid]));
const gained = a.result.missions.gained + b.result.missions.gained;
ok(c1 - c0 - a.result.newCoins - b.result.newCoins === gained, `지갑 + 미션 코인 ${gained}`);
ok(b.result.over === true && typeof b.result.newCoins === 'number', '나머지 결과 그대로');
// 권한
const g = await one(`select string_agg(grantee::text, ',' order by grantee) r from information_schema.routine_privileges where routine_name = 'card_finish_verified'`);
ok(!/anon|authenticated/.test(g ?? ''), `권한 ${g}`);
// 이상한 p_stats
id = await mk();
const bad = await fin(id, v1, { floors: -5, cards: 'x', damage: 1e12 });
ok(bad.result.missions != null, '이상한 값도 받음 (0 · 상한)');
console.log(fails ? `FAIL ${fails}` : 'ALL OK');
process.exit(fails ? 1 : 0);
