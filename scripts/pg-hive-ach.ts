/**
 * <시각>_hive_achievements.sql (시아벌집 업적 3개) 을 실제 Postgres(PGlite)에서 확인한다:
 *   A. 정의: _ach_defs 는 앞 정의에 벌집 3줄(hive10 · hive60 · hive120, 통계 hive_cleared)만 더했다 — 앞의 줄은 그대로.
 *      _ach_stats 는 앞 정의에 hive_cleared 한 줄만 더했다 (본문을 글자로 견준다 — 받은 해피코인 합을 비롯한 다른 키가 그대로).
 *      두 함수는 여전히 클라이언트가 못 부른다.
 *   B. 세기: 서버가 확정한 진행(hive_profiles.stage − 1)만 센다 — 판을 깨면 따라가고, 시험 판(관리자가 고른 판)은 세지 않는다.
 *      10 · 60 · 120판에서 업적이 한 번씩만 생긴다 (그 앞에서는 안 생긴다).
 *   C. 돈: 업적 확인 · 칭호 달기로 지갑(해피코인 · 칩 · 냥)과 sia_coin_logs 가 움직이지 않는다 — 업적은 칭호만.
 *      받은 업적만 칭호로 달 수 있다.
 *   D. 보이는 곳: 내 업적 목록(진행) · 프로필 기록 · 친구 소식. shared/achievements.js 에 _ach_defs 의 모든 id 가 있다.
 *
 *   node --experimental-strip-types scripts/pg-hive-ach.ts <pg 폴더> [마이그레이션 폴더]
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

/** 그때의 업적 목록과 _ach_stats 본문 (줄 끝은 LF 로 맞춘다 — 윈도우 체크아웃은 CRLF) */
interface Snap { defs: Row[]; stats: string }
const snap = async (): Promise<Snap> => ({
  defs: ((await db.query(`select coalesce(jsonb_agg(to_jsonb(d) order by d.ord), '[]'::jsonb) r from public._ach_defs() d`)).rows as Row[])[0].r as Row[],
  stats: String(((await db.query(`select prosrc r from pg_proc where proname = '_ach_stats'`)).rows as Row[])[0].r).replace(/\r\n/g, '\n'),
});
const files = readdirSync(migDir).filter((f) => f.endsWith('.sql')).sort();
const target = files.find((f) => f.endsWith('_hive_achievements.sql'));
if (!target) throw new Error('_hive_achievements.sql 이 없다');
let before: Snap | null = null;
let after: Snap | null = null;
for (const f of files) {
  if (f === target) before = await snap();
  try {
    await db.exec(readFileSync(join(migDir, f), 'utf8').replace(/create extension if not exists pg_(cron|net)[^;]*;/g, ''));
  } catch (e) {
    throw new Error(`${f}: ${(e as Error).message}`);
  }
  if (f === target) after = await snap();
}
if (!before || !after) throw new Error('앞뒤 정의를 못 읽었다');
console.log(`마이그레이션 적용 끝 (${migDir}, 대상 ${target})`);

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
/** 가입 (보상 잠금 전에 가입한 계정으로 — 잠기지 않는다) */
const signUp = async (login: string): Promise<string> => {
  const id = (await db.query('insert into auth.users (email, raw_user_meta_data) values ($1, $2) returning id', [`${login}@sia-world.local`, { nickname: login.slice(0, 8) }])).rows[0].id;
  await db.query(`update public.profiles set created_at = timestamptz '2019-06-01 00:00:00+00' where id = $1`, [id]);
  return id;
};
await db.exec(`update public.app_settings set value = 'true'::jsonb where key like 'game_open:%'`);

const HIVE = ['hive10', 'hive60', 'hive120'];
const hiveOf = (ids: unknown): string[] => (Array.isArray(ids) ? ids : []).filter((id) => HIVE.includes(id)).sort();

// ---------- A. 정의 ----------
const key = (d: Row) => JSON.stringify([d.id, d.game, d.stat, d.need, d.ord]);
const was = new Set(before.defs.map(key));
const added = after.defs.filter((d) => !was.has(key(d)));
ok(after.defs.length === before.defs.length + 3 && before.defs.every((d) => after!.defs.some((x) => key(x) === key(d))),
  `_ach_defs: 앞 정의 ${before.defs.length}줄이 그대로 있고 3줄이 늘었다 (${after.defs.length}줄)`);
ok(JSON.stringify(added.map(key)) === JSON.stringify([['hive10', 'hive', 'hive_cleared', 10, 371], ['hive60', 'hive', 'hive_cleared', 60, 372], ['hive120', 'hive', 'hive_cleared', 120, 373]].map((a) => JSON.stringify(a))),
  `늘어난 줄은 벌집 3개 (${added.map((d) => `${d.id}:${d.stat}>=${d.need}@${d.ord}`).join(' ')})`);
ok(new Set(after.defs.map((d) => d.id)).size === after.defs.length && new Set(after.defs.map((d) => d.ord)).size === after.defs.length, 'id · 순서가 겹치지 않는다');
ok(!before.defs.some((d) => d.game === 'hive' || d.stat === 'hive_cleared'), '앞 정의에는 벌집 업적이 없었다 (PRD: 안 만든 것)');
const LINE = "      ('hive_cleared', 'select greatest(stage - 1, 0) from public.hive_profiles where user_id = $1'),\n";
ok(!before.stats.includes('hive_cleared') && after.stats.includes(LINE) && after.stats.replace(LINE, '') === before.stats,
  `_ach_stats: 앞 정의에 hive_cleared 한 줄만 더했다 (본문 ${before.stats.length} → ${after.stats.length}자, 나머지는 글자까지 같다)`);
ok(after.stats.includes('select sum(coins) from public.block_missions where user_id = $1') && after.stats.includes('select sum(coins) from public.idle_coin_days where user_id = $1'),
  "받은 해피코인 합(coins)의 보상 표들이 그대로 있다");
for (const fn of ['public._ach_defs()', 'public._ach_stats(uuid)']) {
  ok((await one(`select bool_or(has_function_privilege(r, $1, 'execute')) r from unnest(array['anon', 'authenticated']) r`, [fn])) === false, `${fn}: anon · authenticated 는 못 부른다`);
}

// ---------- B. 세기 ----------
const admin = await signUp('hvadm');
await db.query('update public.profiles set is_admin = true where id = $1', [admin]);
const u1 = await signUp('hvone'), u2 = await signUp('hvtwo');
const stat = async (u: string): Promise<Row> => (await one('select public._ach_stats($1) r', [u])) as Row;
const money = async (): Promise<string> => String(await one(`select (select count(*) from public.wallets) || ':' || (select coalesce(sum(sia_coins), 0) from public.wallets)
  || ':' || (select coalesce(sum(chips), 0) from public.wallets) || ':' || (select coalesce(sum(nyang), 0) from public.wallets) || ':' || (select count(*) from public.sia_coin_logs) r`));
let moved = 0;
let looked = 0;
/** 업적 확인. 10분 간격에 걸려 건너뛰지 않게 마지막 확인 시각을 지우고, 확인 앞뒤의 지갑 · 코인 기록을 견준다 */
async function check(u: string): Promise<Row> {
  await db.query('delete from public.ach_checks where user_id = $1', [u]);
  const m0 = await money();
  const r = (await as(u, 'select public.check_achievements() r')) as Row;
  looked++;
  if ((await money()) !== m0) moved++;
  return r;
}
const inList = (r: Row, id: string): Row => (r.list as Row[]).find((a) => a.id === id) ?? {};
/** 판 하나 깨기: hive_start → (Edge Function 이 다시 돌린 뒤 부르는) hive_finish_verified */
async function clear(u: string, stage?: number): Promise<Row> {
  const s = (await as(u, stage ? `select public.hive_start(${stage}) r` : 'select public.hive_start() r')) as Row;
  await db.query(`update public.hive_runs set started_at = now() - interval '2 minutes' where id = $1`, [s.run]);
  return (await as(null, 'select public.hive_finish_verified($1, $2, $3, 4, $4, null) r', [u, s.run, s.stage, '1a,2b,3c,4d'], 'service_role')) as Row;
}
const jump = (u: string, stage: number) => db.query('update public.hive_profiles set stage = $2 where user_id = $1', [u, stage]);

ok((await stat(u1)).hive_cleared === undefined, '벌집을 한 번도 안 한 사람: hive_cleared 키가 없다 (0 으로 센다)');
let r = await check(u1);
ok(hiveOf(r.fresh).length === 0 && inList(r, 'hive10').have === 0 && inList(r, 'hive10').need === 10 && inList(r, 'hive10').at === null && inList(r, 'hive10').game === 'hive',
  `처음: 벌집 업적 없음 · 목록에는 0 / 10 으로 (${JSON.stringify(inList(r, 'hive10'))})`);

for (let i = 1; i <= 9; i++) await clear(u1);
r = await check(u1);
ok(Number(r.stats.hive_cleared) === 9 && hiveOf(r.fresh).length === 0 && inList(r, 'hive10').have === 9, `9판: hive_cleared 9 · 아직 없음 (${r.stats.hive_cleared})`);
const fin = await clear(u1);
ok(fin.cleared === 10 && fin.stage === 11, `10번째 판을 깸 (서버 진행 ${fin.cleared})`);
r = await check(u1);
ok(Number(r.stats.hive_cleared) === 10 && hiveOf(r.fresh).join() === 'hive10' && inList(r, 'hive10').at !== null && inList(r, 'hive60').have === 10 && inList(r, 'hive60').at === null,
  `10판: hive10 하나가 새로 (${hiveOf(r.fresh).join()})`);
r = await check(u1);
ok(hiveOf(r.fresh).length === 0 && (await one(`select count(*)::int r from public.user_achievements where user_id = $1 and ach_id like 'hive%'`, [u1])) === 1, '다시 확인해도 한 번만 (fresh 없음 · 줄 하나)');

// 시험 판(관리자가 고른 판)은 진행이 아니다 → 세지 않는다
const tr = await clear(admin, 30);
ok(tr.test === true && Number((await stat(admin)).hive_cleared) === 0, `관리자 시험 판은 세지 않는다 (test ${tr.test} · hive_cleared ${(await stat(admin)).hive_cleared})`);
ok(hiveOf((await check(admin)).fresh).length === 0, '시험 판으로는 벌집 업적이 안 생긴다');

// 큰 판 수는 서버의 진행 숫자를 바로 옮겨서 (판을 깨는 길은 위에서 봤다)
ok(Number(await one('select public._hive_level_count() r')) >= 120, '지금 판 수가 120 이상 (hive120 을 깰 수 있다)');
await jump(u1, 60);
r = await check(u1);
ok(Number(r.stats.hive_cleared) === 59 && hiveOf(r.fresh).length === 0, '59판: hive60 아직');
await jump(u1, 61);
r = await check(u1);
ok(hiveOf(r.fresh).join() === 'hive60' && inList(r, 'hive120').have === 60, `60판: hive60 (${hiveOf(r.fresh).join()})`);
await jump(u1, 120);
ok(hiveOf((await check(u1)).fresh).length === 0, '119판: hive120 아직');
await jump(u1, 121);
r = await check(u1);
ok(Number(r.stats.hive_cleared) === 120 && hiveOf(r.fresh).join() === 'hive120' && HIVE.every((id) => inList(r, id).at !== null && inList(r, id).have === inList(r, id).need),
  `120판: hive120 (${hiveOf(r.fresh).join()}) · 셋 다 깸`);
// 한꺼번에 넘어도 셋 다 한 번씩
await db.query('insert into public.hive_profiles (user_id, stage) values ($1, 121)', [u2]);
ok(hiveOf((await check(u2)).fresh).join() === 'hive10,hive120,hive60' && hiveOf((await check(u2)).fresh).length === 0, '한꺼번에 120판이면 셋 다 한 번씩');
await db.query(`delete from public.user_achievements where user_id = $1`, [u2]);
await db.query('delete from public.hive_profiles where user_id = $1', [u2]);

// ---------- C. 돈 ----------
ok(moved === 0 && looked >= 10, `업적 확인 ${looked}번 동안 지갑(해피코인 · 칩 · 냥) · sia_coin_logs 가 그대로`);
ok((await one(`select string_agg(column_name, ',' order by ordinal_position) r from information_schema.columns where table_schema = 'public' and table_name = 'user_achievements'`)) === 'user_id,ach_id,achieved_at',
  'user_achievements 에는 받은 시각뿐 (보상 열이 없다)');
ok(/not achieved/.test(await err(u2, `select public.set_title('hive10') r`)), '안 받은 벌집 업적은 칭호로 못 단다');
const m1 = await money();
ok((await as(u1, `select public.set_title('hive120') r`)) === 'hive120' && (await money()) === m1, '받은 업적은 칭호로 단다 · 지갑은 그대로');

// ---------- D. 보이는 곳 ----------
let pf = (await as(u1, 'select public.get_profile($1) r', [u1])) as Row;
ok(pf.title === 'hive120' && Number(pf.stats.hive_cleared) === 120 && hiveOf((pf.earned as Row[]).map((a) => a.id)).length === 3 && HIVE.every((id) => (pf.list as Row[]).some((a) => a.id === id && a.at)),
  '내 프로필: 칭호 · 기록(hive_cleared 120) · 깬 업적 3개 · 목록');
pf = (await as(u2, 'select public.get_profile($1) r', [u1])) as Row;
ok(Number(pf.stats.hive_cleared) === 120 && pf.stats.coins === undefined && pf.list === null && hiveOf((pf.earned as Row[]).map((a) => a.id)).length === 3,
  '남의 프로필: 깬 판 수 · 깬 업적은 보이고 (랭킹에 이미 나오는 값), 받은 해피코인 · 진행 목록은 안 보인다');
const feed = (await as(u2, 'select public.lobby_feed(20) r')) as Row[];
ok(feed.some((e) => e.k === 'ach' && e.u === u1 && e.g === 'hive120'), `친구 소식에 벌집 업적 (${feed.filter((e) => e.u === u1).map((e) => `${e.k}:${e.g}`).join(' ')})`);

// 이름 · 설명 · 칭호는 shared/achievements.js 에 (id 가 같아야 한다)
const js = readFileSync(join(here, '../shared/achievements.js'), 'utf8');
const entry = (id: string) => new RegExp(`^\\s*${id}: \\{ emoji: '[^']+', name: '([^']+)', desc: '([^']+)', title: '([^']+)'(?:, game: '\\w+')? \\},?\\s*$`, 'm').exec(js);
// 뺀 업적(RETIRED_TITLES 에 칭호만 남긴 것)은 '<id>: \'칭호\',' 줄로 있다
const retired = (id: string) => new RegExp(`^\\s*${id}: '[^']+',\\s*$`, 'm').test(js);
const missing = after.defs.map((d) => d.id as string).filter((id) => !entry(id) && !retired(id));
ok(missing.length === 0, `_ach_defs 의 모든 id 가 shared/achievements.js 에 있다 (${after.defs.length}개${missing.length ? ` · 없는 것: ${missing.join()}` : ''})`);
ok(HIVE.every((id) => { const m = entry(id); return !!m && !/시아/.test(m.slice(1).join()) && m[1].length <= 10 && m[3].length <= 8; }), "벌집 업적 이름 · 칭호: '시아' 없음 · 짧게 (이름 10자 · 칭호 8자 이하)");
ok(/^\s*\['hive_cleared', 'hive', '[^']+', \(v\) => n\(v\)\],\s*$/m.test(js), "프로필 '게임별 기록' 에 hive_cleared 줄이 있다");

console.log(`\n${checks - fails}/${checks} 통과`);
process.exit(fails ? 1 : 0);
