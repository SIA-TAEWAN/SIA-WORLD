// 시아블록 SQL 을 실제 Postgres(PGlite)에서 돌려 본다 — 하루 미션(20261207045257_block_daily_missions.sql) 중심. npm test 에는 들어가지 않는다.
//
//   1) PGlite 가 있는 폴더:  mkdir pg && cd pg && npm init -y && npm i @electric-sql/pglite   (0.4 이상 — pgcrypto 꾸러미)
//   2) cd games/block && npm run pgcheck -- <pg 폴더> [마이그레이션 폴더 = ../../supabase/migrations]
//
// 끝난 판의 결과는 block-finish 와 같은 코드(verifyRun)로 만들어 block_finish_verified 에 넣는다 (service_role 로).
import { readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { botGame } from '../src/bot.ts';
import { kstDay } from '../src/net/api.ts';
import { fnv, MISSION_BONUS, MISSION_REWARD, missionsOf, newGame, verifyRun, type StatKey } from '../src/rules.ts';

const here = dirname(fileURLToPath(import.meta.url));
const pgDir = resolve(process.argv[2] ?? '.');
const migDir = resolve(process.argv[3] ?? join(here, '../../../supabase/migrations'));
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
for (const f of readdirSync(migDir).filter(f => f.endsWith('.sql')).sort()) {
  try {
    await db.exec(readFileSync(join(migDir, f), 'utf8').replace(/create extension if not exists pg_(cron|net)[^;]*;/g, ''));
  } catch (e) {
    throw new Error(`${f}: ${(e as Error).message}`);
  }
}
console.log(`마이그레이션 적용 끝 (${migDir})`);
// 닫힌 게임은 보통 사람의 시작이 막힌다 — 이 검사는 게임 규칙을 보므로 모두 연다
await db.exec(`update public.app_settings set value = 'true'::jsonb where key like 'game_open:%'`);

let fails = 0, checks = 0;
const ok = (cond: unknown, msg: string) => {
  checks++;
  if (!cond || process.env.VERBOSE) console.log(`${cond ? 'OK  ' : 'FAIL'} ${msg}`);
  if (!cond) fails++;
};
type Row = Record<string, unknown>;
const signUp = async (login: string): Promise<string> =>
  ((await db.query('insert into auth.users (email, raw_user_meta_data) values ($1, $2) returning id', [`${login}@sia-world.local`, { nickname: login }])).rows[0] as Row).id as string;
async function as(uid: string | null, role: string, sql: string, params: unknown[] = []): Promise<Row[]> {
  await db.exec(`reset role; select set_config('request.jwt.claim.sub', '${uid ?? ''}', false);`);
  if (role !== 'postgres') await db.exec(`set role ${role}`);
  try {
    return (await db.query(sql, params)).rows as Row[];
  } finally {
    await db.exec('reset role');
  }
}
async function call(uid: string | null, sql: string, params: unknown[] = [], role = uid ? 'authenticated' : 'anon'): Promise<{ ok?: Row; error?: string }> {
  try {
    return { ok: (await as(uid, role, sql, params))[0]?.r as Row };
  } catch (e) {
    return { error: (e as Error).message };
  }
}
const denied = (r: { error?: string }) => /permission denied/.test(r.error ?? '');

// ---------- 권한 ----------
const u1 = await signUp('block1');
const u2 = await signUp('block2');
ok(denied(await call(null, 'select public.block_missions() r')), 'anon 은 block_missions 실행 권한 없음');
for (const f of ["_block_mission_add(auth.uid(), '{}'::jsonb)", '_block_mission_const()', '_block_missions_of(current_date)', "_block_fnv('a')"]) {
  ok(denied(await call(u1, `select public.${f} r`)), `authenticated 는 ${f} 거절`);
}
ok(denied(await call(u1, 'select count(*) r from public.block_missions')), 'block_missions 직접 읽기 거절');
ok(denied(await call(u1, 'delete from public.block_missions returning 1 r')), 'block_missions 직접 쓰기 거절');

// ---------- 고르기: SQL = TS ----------
let same = 0;
for (let i = 0; i < 120; i++) {
  const day = kstDay(Date.parse('2026-12-01T00:00:00Z') + i * 86_400_000);
  const r = (await db.query('select public._block_missions_of($1::date) r', [day])).rows[0] as Row;
  const want = missionsOf(day), got = r.r as Row[];
  if (got.length === 3 && want.every((m, j) => got[j].id === m.id && got[j].tier === m.tier && got[j].stat === m.stat && got[j].need === m.need)) same++;
  else console.log('다름', day, JSON.stringify(r.r), JSON.stringify(missionsOf(day)));
}
ok(same === 120, `120일 동안 SQL 과 TS 가 같은 미션을 고른다 (${same})`);
for (const s of ['', 'a', 'foobar', 'block-mission:2026-12-07:2']) {
  const r = (await db.query('select public._block_fnv($1) r', [s])).rows[0] as Row;
  ok(Number(r.r) === fnv(s), `fnv('${s}') 같음`);
}

// ---------- 판 → 미션 ----------
const today = ((await db.query("select to_char(public._daily_day(), 'YYYY-MM-DD') d")).rows[0] as Row).d as string;
const ms = missionsOf(today);
const m0 = (await call(u1, 'select public.block_missions() r')).ok!;
ok(m0.day === today && JSON.stringify((m0.list as Row[]).map(m => m.id)) === JSON.stringify(ms.map(m => m.id)), `홈: 오늘 미션 ${JSON.stringify(m0)}`);
ok((m0.list as Row[]).every(m => m.have === 0 && m.done === false) && m0.coins === 0, '처음엔 진행 0');

const coins = async (uid: string) => Number(((await db.query('select sia_coins from public.wallets where user_id = $1', [uid])).rows[0] as Row)?.sia_coins ?? 0);
interface Run { run: string; seed: number; log: unknown; score: number }
async function play(uid: string, seed: number, daily = false): Promise<Run> {
  const st = (await call(uid, `select public.${daily ? 'block_daily_start' : 'block_start'}() r`)).ok!;
  const g = botGame(seed, newGame, 1);
  // 시드는 이 검사가 고른 것으로 바꾸고, 한 시간 전에 시작한 판으로 (빨리 끝낸 판 막기를 지나게)
  await db.query(`update public.block_runs set seed = $2, started_at = now() - interval '1 hour' where id = $1`, [st.run, seed]);
  return { run: st.run as string, seed, log: g.moves, score: g.state.score };
}
/** block-finish 가 하는 일 그대로: 다시 돌린 결과 → block_finish_verified. strip = 옛 함수(stats 없음) 흉내 */
const fin = (uid: string, r: Run, claimed = r.score, strip = false) => {
  const v = verifyRun(r.seed, r.log) as unknown as Record<string, unknown>;
  if (strip) delete v.stats;
  return call(null, 'select public.block_finish_verified($1, $2, $3, $4, $5) r', [uid, r.run, JSON.stringify(v), claimed, JSON.stringify(r.log)], 'service_role');
};

const a = await play(u1, 11);
const va = verifyRun(a.seed, a.log);
const fa = (await fin(u1, a)).ok!;
const mis = fa.missions as Row;
ok(fa.verified === true && mis && mis.day === today, `판 결과에 missions ${JSON.stringify(mis)}`);
const have = (k: StatKey) => (mis.list as Row[]).find(m => m.stat === k)?.have;
for (const m of ms) ok(have(m.stat) === va.stats[m.stat], `${m.id} 진행 = 판 통계 ${m.stat} ${va.stats[m.stat]}`);
const done1 = ms.filter(m => va.stats[m.stat] >= m.need).map(m => m.id);
ok(JSON.stringify(mis.newly) === JSON.stringify(done1) && mis.gained === done1.length * MISSION_REWARD + (done1.length === 3 ? MISSION_BONUS : 0), `깬 미션 · 보상 ${JSON.stringify(done1)}`);
ok(fa.siaCoins === (await coins(u1)) && (await coins(u1)) === 1 + (mis.gained as number), `지갑 = 판 1 + 미션 ${mis.gained}`);
const logsN = Number(((await db.query('select count(*) n from public.sia_coin_logs where user_id = $1', [u1])).rows[0] as Row).n);
ok(logsN === 1, `sia_coin_logs 에는 판 1줄만 (${logsN})`);

// 점수가 다른 판은 세지 않는다
const b = await play(u1, 12);
const fb = (await fin(u1, b, b.score + 1)).ok!;
ok(fb.verified === false && fb.missions === null, '확인 못 한 판은 미션 없음');
const mAfterB = (await call(u1, 'select public.block_missions() r')).ok!;
ok(JSON.stringify(mAfterB.list) === JSON.stringify(mis.list), '진행 그대로');

// 목표까지 채워 두고 한 판으로 마저 → 남은 보상 한 번 + 보너스 한 번 (오늘의 도전 판도 센다)
const near: Record<string, number> = {};
for (const m of ms) near[m.stat] = m.need;
await db.query('update public.block_missions set stats = stats || $2::jsonb where user_id = $1', [u1, JSON.stringify(near)]);
const before = await coins(u1);
const c = await play(u1, 13, true);
const fc = (await fin(u1, c)).ok!;
const mc = fc.missions as Row;
const left = ms.filter(m => !done1.includes(m.id)).length;
ok(mc.bonus === true && (mc.list as Row[]).every(m => m.done) && mc.gained === left * MISSION_REWARD + MISSION_BONUS, `나머지 + 보너스 ${JSON.stringify(mc)}`);
ok((await coins(u1)) === before + (fc.gotCoin ? 1 : 0) + (mc.gained as number) && mc.coins === 3 * MISSION_REWARD + MISSION_BONUS, `하루 최대 50 (${mc.coins})`);
ok(fc.daily != null, '오늘의 도전 판');
const d = await play(u1, 14);
const fd = (await fin(u1, d)).ok!;
ok((fd.missions as Row).gained === 0 && (fd.missions as Row).coins === 50, '다 깬 뒤에는 더 주지 않는다');

// 옛 block-finish (stats 없음) → 기본 값으로만
const e = await play(u2, 15);
const fe = (await fin(u2, e, e.score, true)).ok!;
const ve = verifyRun(e.seed, e.log);
ok(fe.missions != null, `stats 없는 결과도 받는다 ${JSON.stringify(fe.missions)}`);
const row2 = (await db.query('select stats from public.block_missions where user_id = $1', [u2])).rows[0] as Row;
ok((row2.stats as Row).lines === ve.lines && (row2.stats as Row).runs === 1 && (row2.stats as Row).cells === 0, `기본 값 ${JSON.stringify(row2.stats)}`);

// 이상한 값은 0 으로 · 너무 큰 값은 자른다
await db.query('delete from public.block_missions where user_id = $1', [u2]);
await db.query(`select public._block_mission_add($1, '{"lines":"9","cells":-5,"score":1e12,"foo":3}'::jsonb)`, [u2]);
const zs = ((await db.query('select stats from public.block_missions where user_id = $1', [u2])).rows[0] as Row).stats as Row;
ok(zs.lines === 0 && zs.cells === 0 && zs.score === 1000000000 && zs.foo === undefined, `값 다듬기 ${JSON.stringify(zs)}`);

// 업적 '받은 시아코인' = 판 코인 + 미션 보상
const ach = (await db.query('select public._ach_stats($1) r', [u1])).rows[0] as Row;
const logSum = Number(((await db.query('select coalesce(sum(amount), 0) n from public.sia_coin_logs where user_id = $1', [u1])).rows[0] as Row).n);
ok(Number((ach.r as Row).coins) === logSum + 50, `업적 coins ${(ach.r as Row).coins} = ${logSum} + 50`);

console.log(`${checks}개 확인, 실패 ${fails}`);
process.exit(fails ? 1 : 0);
