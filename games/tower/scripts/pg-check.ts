/**
 * 181_tower_verify.sql 을 실제 Postgres(PGlite)에서 돌려 본다: 모든 마이그레이션을 차례로 올린 뒤
 * tower_state · tower_set_look · tower_begin (고를 수 있는 층) · (tower-finish 가 하는 일: 판 읽기 → 규칙으로 다시 돌리기 → tower_finish_verified) ·
 * 너무 빠른 기록 · 같은 판 두 번 · 층 안 저장(save) · 처음 깬 층 해피코인 · 예전 진행 이어받기 · 권한 · tower_save 없음.
 *
 *   npm run pgcheck -- <pg 폴더> [마이그레이션 폴더]
 *   <pg 폴더> = @electric-sql/pglite ≥ 0.4 를 설치한 폴더 (npm i @electric-sql/pglite@0.4)
 */
import { readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { normalize, type TowerData } from '../src/game/progress';
import { Recorder, ReplayError, TOWER_RULES, startRun, verifyRun, type RunEnd, type TowerLog } from '../src/game/replay';
import { Bot } from '../tests/bot';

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
const FINISH = 'select public.tower_finish_verified($1, $2, $3, $4, $5, $6) r';
const backdate = (u: string, sec: number) => db.query(`update public.tower_profiles set run_at = now() - make_interval(secs => $2) where user_id = $1`, [u, sec]);
const begin = (u: string, floor: number | null = null) => call(u, 'select public.tower_begin($1) r', [floor]);

/** Edge Function tower-finish 가 하는 일 (판 읽기 → 다시 돌리기 → 저장) */
async function finish(user: string, runNo: number, end: RunEnd, log: TowerLog): Promise<{ ok?: any; error?: string }> {
  const row = (await db.query('select run_no, run_seed, run_data, run_open from public.tower_profiles where user_id = $1', [user])).rows[0] as Row | undefined;
  if (!row || row.run_data == null) return { error: 'no run' };
  if (!row.run_open || Number(row.run_no) !== runNo) return { error: 'stale run' };
  let v;
  try {
    v = verifyRun(row.run_data, Number(row.run_seed), log, end);
  } catch (e) {
    return { error: e instanceof ReplayError ? 'bad log' : (e as Error).message };
  }
  return svc(FINISH, [user, runNo, end, v.ticks, v.data, v.cleared]);
}
/** 기기: 서버가 준 처음 진행 · 씨앗으로 봇이 한 층 (maxTicks 까지) */
function play(data: unknown, seed: number, maxTicks = 900 * 60): { log: TowerLog; over: string | null; data: TowerData } {
  const s = startRun(normalize(data), Number(seed));
  const rec = new Recorder(s);
  const bot = new Bot({});
  bot.act = (_s, k, id) => rec.cmd(k, id);
  while (!s.over && s.tick < maxTicks) {
    rec.step(bot.decide(s));
    s.events.length = 0;
  }
  return { log: rec.log(), over: s.over, data: s.data };
}
/** 칸 차례를 무시한 같음 (jsonb 는 칸 차례를 바꾼다) */
const canon = (v: unknown): string => JSON.stringify(v, (_k, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([p], [q]) => (p < q ? -1 : 1))) : x));
const coinsOf = async (u: string) => (await db.query(`select count(*)::int n from public.sia_coin_logs where user_id = $1 and game = 'tower'`, [u])).rows[0]['n'] as number;

const a = await signUp('towera');
const b = await signUp('towerb');

// ---- 시작 ----
ok(!!(await call(null, 'select public.tower_begin(null) r')).error, '로그인 안 하면 tower_begin 못 부름');
ok((await begin(a)).error?.includes('no look') === true, '외형 없으면 시작 못 함');
ok(!(await call(a, `select public.tower_set_look('{"sex":"m","hair":0,"face":0,"outfit":0}'::jsonb) r`)).error, '외형 정하기');
ok((await begin(a, 5)).error?.includes('bad floor') === true, '처음에는 1층만');
let r = (await begin(a)).ok;
ok(r?.runNo === 1 && Number.isInteger(Number(r.seed)) && Number.isInteger(r.data?.seed) && r.rules === TOWER_RULES, `1층 판 ${JSON.stringify(r)}`);
const seedA = r.data.seed;
ok((await begin(a)).ok?.data?.seed === seedA, '층 배치 씨앗은 한 번 정하면 그대로');
r = (await begin(a)).ok;

// ---- 1층 깨기 ----
const p1 = play(r.data, r.seed);
ok(p1.over === 'clear', `봇이 1층을 깸 (${p1.log.ticks}틱)`);
ok((await finish(a, r.runNo, 'clear', p1.log)).error?.includes('too fast') === true, '실제 시간보다 빠른 기록은 거절');
await backdate(a, 600);
ok((await finish(a, r.runNo, 'dead', p1.log)).error === 'bad log', '끝을 바꾸면 거절');
ok((await finish(a, r.runNo, 'clear', { ...p1.log, inputs: p1.log.inputs.split(',').slice(0, 3).join(',') })).error === 'bad log', '입력을 자르면 거절');
ok((await call(a, FINISH, [a, r.runNo, 'clear', 10, { level: 99, exp: 0, coins: 1e9, floor: 100, checkpoint: 91, best: 100 }, 1])).error?.includes('permission') === true,
  '사용자는 tower_finish_verified 를 못 부름');
ok((await call(a, `select public.tower_save('{}'::jsonb, 1) r`)).error?.includes('does not exist') === true, '예전 tower_save 는 없다');
ok((await svc(FINISH, [a, r.runNo, 'clear', 10, { level: 5, exp: 0, coins: 0, floor: 4, checkpoint: 1, best: 3 }, 3])).error?.includes('bad result') === true, '층 건너뛰기');
let f = (await finish(a, r.runNo, 'clear', p1.log)).ok;
ok(f?.bestFloor === 1 && f.gotCoin === true && f.data?.floor === 2 && f.data.best === 1 && f.run?.runNo === r.runNo + 1, `1층 깸 → 2층 판 ${JSON.stringify({ ...f, data: undefined })}`);
ok(canon(normalize(f.data)) === canon((() => { const d = normalize(p1.data); d.best = 1; d.floor = 2; d.mapped = d.mapped.filter((x) => x > 1); return d; })()),
  '서버 진행 = 기기가 돈 진행 (레벨 · 엽전 · 소지품)');
ok((await finish(a, r.runNo, 'clear', p1.log)).error === 'stale run', '같은 판 두 번');
let st = (await call(a, 'select public.tower_state() r')).ok;
ok(st?.bestFloor === 1 && st.data.floor === 2 && (await coinsOf(a)) === 1, `상태 ${JSON.stringify({ best: st?.bestFloor, floor: st?.data?.floor })}`);
const rank = await as(null, `select nickname, best_floor from public.tower_ranking`);
ok(rank.length === 1 && rank[0].best_floor === 1, `랭킹 ${JSON.stringify(rank)}`);

// ---- 층 안 저장 (save) → 같은 판으로 이어서 ----
const run2 = f.run;
const half = play(f.data, run2.seed, 60 * 8);
await backdate(a, 600);
f = (await finish(a, run2.runNo, 'save', half.log)).ok;
ok(f?.run === null && f.data?.floor === 2 && f.bestFloor === 1, `층 안 저장: 판 그대로 ${JSON.stringify({ ...f, data: undefined })}`);
const full = play(st.data, run2.seed);
f = (await finish(a, run2.runNo, full.over as RunEnd, full.log)).ok;
ok(!!f && f.run?.runNo === run2.runNo + 1 && (full.over !== 'clear' || f.bestFloor === 2), `같은 판의 마지막 기록 (${full.over}) ${JSON.stringify({ ...f, data: undefined })}`);
// 층이 끝난 판마다 판 끝낸 표시 하나 (save 는 아니다 — 주말 이벤트 · 업적 새 활동 확인용, 코인과 따로)
const marks = (await db.query(`select ref from public.play_marks where user_id = $1 and game = 'tower' and ref like 'run:%' order by ref`, [a])).rows.map((x: Record<string, unknown>) => x['ref']);
ok(JSON.stringify(marks) === JSON.stringify([`run:${r.runNo}`, `run:${run2.runNo}`]), `판 끝낸 표시 ${JSON.stringify(marks)}`);

// ---- 다른 기기가 새 판을 열면 앞 판 기록은 받지 않는다 ----
r = (await begin(a)).ok;
const old = r;
r = (await begin(a)).ok;
await backdate(a, 600);
ok((await finish(a, old.runNo, 'save', { rules: TOWER_RULES, ticks: 0, inputs: '', cmds: '' })).error === 'stale run', '앞 판은 거절');
ok(!!(await finish(a, r.runNo, 'save', { rules: TOWER_RULES, ticks: 0, inputs: '', cmds: '' })).ok, '지금 판은 받음');

// ---- 예전 진행 이어받기 (180 까지 tower_save 로 저장한 것) ----
const legacy = { v: 1, seed: 4242, level: 23, exp: 10, coins: 500, floor: 25, checkpoint: 21, best: 24, orbs: { rat: 1, ox: 1, dragon: 1, snake: 1 }, awakened: [], shards: 2, equipped: 'rat',
  items: { potionS: 1, potionL: 2, mana: 0, cleanse: 0, map: 0, revive: 1 }, shopShard: [5, 15], mapped: [], deaths: 3, got: ['1:chest'] };
ok(!(await call(b, `select public.tower_set_look('{"sex":"f","hair":1,"face":1,"outfit":1}'::jsonb) r`)).error, 'b 외형');
await db.query(`update public.tower_profiles set data = $2, level = 23, best_floor = 24 where user_id = $1`, [b, legacy]);
ok((await begin(b, 11)).error?.includes('bad floor') === true, '체크포인트가 아닌 층');
ok((await begin(b, 21)).ok?.data?.floor === 21, '체크포인트로 돌아가기');
ok((await begin(b, 1)).ok?.data?.floor === 1, '1층부터 다시');
r = (await begin(b, 21)).ok;
ok(canon(normalize(r.data)) === canon(normalize({ ...legacy, floor: 21 })), '예전 진행이 그대로 판 처음 상태');
const pl = play(r.data, r.seed);
await backdate(b, 900);
f = (await finish(b, r.runNo, pl.over as RunEnd, pl.log)).ok;
ok(!!f && f.data.level >= 23 && (pl.over === 'clear' ? f.data.floor === 22 : f.data.floor === 21), `예전 진행으로 21층 (${pl.over}) ${JSON.stringify({ lv: f?.data?.level, floor: f?.data?.floor })}`);

// ---- 표 · 도우미는 막혀 있다 ----
ok((await call(a, `update public.tower_profiles set best_floor = 100 where user_id = '${a}' returning 1 r`)).error?.includes('permission') === true, '표 직접 쓰기 막힘');
for (const fn of ['_tower_rules()', `_tower_row('${a}')`]) ok((await call(a, `select public.${fn} r`)).error?.includes('permission') === true, `${fn} 직접 못 부름`);

console.log(`${checks - fails}/${checks} 통과`);
if (fails) process.exit(1);
