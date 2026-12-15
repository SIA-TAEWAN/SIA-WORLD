/**
 * 시아마을 서버 길(Edge Function village-action 이 하는 일: village_load → 규칙 runAction → village_commit, 칭찬은 village_praise_commit — 138 · 148)을
 * 실제 Postgres(PGlite)에서 돌려 규칙만 돌린 기대값(pg-expect.ts)과 단계마다 같은지 본다.
 *
 *   npx vite-node scripts/pg-expect.ts > <pg 폴더>/village-expect.json
 *   npx vite-node scripts/pg-action-check.ts -- <pg 폴더> [마이그레이션 폴더]
 *
 * <pg 폴더> = @electric-sql/pglite 0.4 이상이 깔린 폴더 (0.3.x 에는 pgcrypto 묶음이 없다).
 * 시각: 마을 마이그레이션의 clock_timestamp() 를 _village_now() 로 바꿔 적용하고, _village_now() 는 설정 값(village.now, ms)을 읽게 한다.
 * 다른 게임의 기록(_village_game_stats)은 시험용 표에서 읽는다.
 *
 * 함수(Deno)가 하는 일을 그대로 흉내 낸다: 읽기 → cleanState → runAction(서버 시각 t, 새 id 는 기대값과 같은 차례, me = 사용자 id) → 저장 ('conflict' 면 다시).
 * 그 밖에: 148 이 예전 RPC · SQL 규칙을 모두 지웠고 남은 마을 함수가 정해진 것뿐 · service_role 전용 함수의 권한 · 낡은 version 은 'conflict' ·
 * 칭찬받은 쪽 version · 칭찬 수 · 번영도 · 다른 사람의 건물 id 는 'bad state' · 해피코인 쓴 기록(ref) = 기대값 · 답의 덧붙인 칸.
 * 163 서리: 상대 마을은 village_load_target 으로 읽고 village_seori_commit 으로 함께 저장 (단계의 roll 을 서버가 뽑은 값 대신) —
 * 단계마다 상대 마을도 기대값과 대조, 두 version 중 어느 쪽이 바뀌어도 'conflict' 로 다시, 권한.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { RuleError, accStart, cleanState, cleanStats, type VillageState } from '../src/game/rules';
import { noStats } from '../src/data/monuments';
import { CONST } from '../src/data/balance';
import { festMonth, prevMonth } from '../src/game/fun';
import { isEntry, runAction } from '../../../supabase/functions/_shared/village/action.ts';
import type { Step } from './pg-expect';
import { B, ME, NEIGHBORS, NICK } from './pg-ids';
import { UUID_RE } from '../../../supabase/functions/_shared/village/action.ts';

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
  let sql = readFileSync(join(migDir, f), 'utf8').replace(/create extension if not exists pg_(cron|net)[^;]*;/g, '');
  // 마을의 시각은 _village_now() 로 (138 의 _village_now 자신은 아래에서 다시 정의한다)
  if (/village/.test(f)) sql = sql.replace(/clock_timestamp\(\)/g, 'public._village_now()');
  try {
    await db.exec(sql);
  } catch (e) {
    throw new Error(`${f}: ${(e as Error).message}`);
  }
}
console.log(`마이그레이션 적용 끝 (${migDir})`);
// 189: 닫힌 게임(game_open:<id> = false)은 보통 사람의 시작이 막힌다 — 이 검사는 게임 규칙을 보므로 모두 연다 (닫힘 확인은 scripts/pg-require-open.ts).
// 마이그레이션이 정한 값은 shipped_open (임시 표)에 남겨 둔다
await db.exec(`create temp table shipped_open as select key, value from public.app_settings where key like 'game_open:%'`);
await db.exec(`update public.app_settings set value = 'true'::jsonb where key like 'game_open:%'`);
const ZERO = JSON.stringify(noStats());
await db.exec(`
  create or replace function public._village_now() returns timestamptz language sql volatile as $$ select 'epoch'::timestamptz + current_setting('village.now')::bigint * interval '1 millisecond' $$;
  create table public.test_stats (user_id uuid primary key, stats jsonb not null);
  create or replace function public._village_game_stats(p_user uuid) returns jsonb language sql stable as $$
    select coalesce((select stats from public.test_stats where user_id = p_user), '${ZERO}'::jsonb) $$;
`);

let fails = 0;
let checks = 0;
let shown = 0;
const ok = (cond: boolean, msg: string, detail = '') => {
  checks++;
  if (!cond) {
    fails++;
    if (shown++ < 25) console.log(`FAIL ${msg}${detail}`);
  } else if (process.env.VERBOSE) console.log(`OK   ${msg}`);
};
const sortKeys = (v: unknown): unknown =>
  Array.isArray(v) ? v.map(sortKeys) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sortKeys((v as Row)[k])])) : v;
const same = (a: unknown, b: unknown) => JSON.stringify(sortKeys(a)) === JSON.stringify(sortKeys(b));
const diff = (a: unknown, b: unknown) => `\n     서버 ${JSON.stringify(sortKeys(a))}\n     기대 ${JSON.stringify(sortKeys(b))}`;
const signUp = async (login: string): Promise<string> =>
  (await db.query('insert into auth.users (email, raw_user_meta_data) values ($1, $2) returning id', [`${login}@sia-world.local`, { nickname: login }])).rows[0].id;
const setNow = (t: number) => db.exec(`select set_config('village.now', '${t}', false)`);
async function as(uid: string | null, sql: string, params: unknown[] = []): Promise<Row[]> {
  await db.exec(`reset role; select set_config('request.jwt.claim.sub', '${uid ?? ''}', false);`);
  if (uid) await db.exec('set role authenticated');
  try {
    return (await db.query(sql, params)).rows as Row[];
  } finally {
    await db.exec('reset role');
  }
}
async function call(uid: string | null, sql: string, params: unknown[]): Promise<{ ok?: any; error?: string }> {
  try {
    return { ok: (await as(uid, sql, params))[0]?.r };
  } catch (e) {
    return { error: (e as Error).message };
  }
}
/** service_role(= Edge Function)로 */
async function svc(sql: string, params: unknown[]): Promise<Row[]> {
  await db.exec(`reset role; select set_config('request.jwt.claim.sub', '', false); set role service_role`);
  try {
    return (await db.query(sql, params)).rows as Row[];
  } finally {
    await db.exec('reset role');
  }
}
const load = async (user: string, stats: string | null = null) => (await svc('select public.village_load($1, $2) r', [user, stats]))[0].r;
const commit = (user: string, version: number, t: number, state: VillageState, action: string, spend: { n: number; ref: string } | null, entry: boolean) =>
  svc('select public.village_commit($1, $2, $3, $4::jsonb, $5, $6, $7, $8) r', [user, version, t, JSON.stringify(state), action, spend?.n ?? 0, spend?.ref ?? null, entry]);
const praiseCommit = (user: string, version: number, t: number, state: VillageState, target: unknown) =>
  svc('select public.village_praise_commit($1, $2, $3, $4::jsonb, $5, $6) r', [user, version, t, JSON.stringify(state), target, CONST.praise_points]);
const loadTarget = async (user: string) => (await svc('select public.village_load_target($1) r', [user]))[0].r;
const seoriCommit = (user: string, version: number, t: number, state: VillageState, target: string, tv: number, tstate: VillageState) =>
  svc('select public.village_seori_commit($1, $2, $3, $4::jsonb, $5, $6, $7::jsonb) r', [user, version, t, JSON.stringify(state), target, tv, JSON.stringify(tstate)]);

const festInfo = async (t: number) => {
  const m = festMonth(t);
  const d = (await svc('select public.village_fest_info($1, $2) r', [m, prevMonth(m)]))[0].r;
  return { ...d, now: Number(d.now), old: Number(d.old) };
};
const festCommit = (user: string, version: number, t: number, state: VillageState, n: number) =>
  svc('select public.village_fest_commit($1, $2, $3, $4::jsonb, $5, $6) r', [user, version, t, JSON.stringify(state), festMonth(t), n]);

/** Edge Function village-action 과 같은 일: 읽기 → 규칙 → 저장 (conflict 면 다시). between: 첫 읽기와 저장 사이에 끼어드는 일 (시험용) */
async function act(user: string, op: string, args: unknown[], ids: string[] = [], between?: () => Promise<void>, roll?: number, bite?: number, seed?: number): Promise<{ ok?: any; out?: Row; error?: string; tries?: number }> {
  const target = (op === 'seori' || op === 'seori_look') && typeof args[0] === 'string' && UUID_RE.test(args[0]) && args[0] !== user ? args[0] : null;
  for (let i = 0; i < 4; i++) {
    let loaded;
    try {
      loaded = await load(user, op === 'monuments' ? 'always' : op === 'state' && args[0] === true ? 'locked' : null);
    } catch (e) {
      return { error: (e as Error).message };
    }
    const t = loaded.state.now as number;
    const other = target ? await loadTarget(target) : null;
    const fest = op === 'fest_give' || op === 'fest_claim' ? await festInfo(t) : undefined;
    const q = [...ids];
    let r;
    try {
      r = runAction(cleanState(loaded.state), op, args, t, {
        newId: () => q.shift() ?? `00000000-0000-4000-8000-${Math.floor(Math.random() * 1e12).toString(16).padStart(12, '0')}`,
        stats: loaded.stats ? cleanStats(loaded.stats) : undefined,
        me: user,
        other: other ? cleanState(other.state) : null,
        roll,
        bite,
        seed,
        fest,
      });
    } catch (e) {
      if (e instanceof RuleError) return { error: e.message };
      throw e;
    }
    if (op === 'seori_look') return { ok: { look: r.out.look }, out: r.out, tries: i + 1 };
    if (between && i === 0) await between();
    try {
      const saved = (op === 'seori'
        ? await seoriCommit(user, loaded.version, t, r.state, target!, other.version, r.other!)
        : op === 'praise'
        ? await praiseCommit(user, loaded.version, t, r.state, args[0])
        : op === 'fest_give'
        ? await festCommit(user, loaded.version, t, r.state, Number(r.out.gave))
        : await commit(user, loaded.version, t, r.state, op, r.spend, isEntry(op, args)))[0].r;
      return { ok: { ...saved.state, ...r.out, ...(op === 'praise' || op === 'seori' ? { visit: saved.visit } : {}), ...(fest ? { fest: await festInfo(t) } : {}) }, out: r.out, tries: i + 1 };
    } catch (e) {
      const m = (e as Error).message;
      if (m === 'conflict') continue;
      return { error: m };
    }
  }
  return { error: 'busy' };
}
const versionOf = async (u: string) => Number((await db.query('select version from public.village_profiles where user_id = $1', [u])).rows[0].version);

// ---------- 148: 남은 마을 함수 ----------
{
  const left = (await db.query(`select p.oid::regprocedure::text s from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname like '%village%' order by 1`)).rows.map((x: Row) => x.s);
  const want = [
    '_cat_progress_village(uuid)', '_village_admin(uuid)', '_village_at(bigint)', '_village_cat_owned(uuid)', '_village_game_stats(uuid)', '_village_json(uuid,timestamp with time zone)',
    '_village_keep(timestamp with time zone,bigint)', '_village_kst_day(timestamp with time zone)', '_village_monument_defs()', '_village_ms(timestamp with time zone)', '_village_now()',
    '_village_praise_per_day()', '_village_residents()', '_village_visit_json(uuid,uuid,timestamp with time zone)',
    'village_commit(uuid,bigint,bigint,jsonb,text,integer,text,boolean)', 'village_load(uuid,text)', 'village_praise_commit(uuid,bigint,bigint,jsonb,uuid,integer)',
    'village_fest_info(integer,integer)', 'village_fest_commit(uuid,bigint,bigint,jsonb,integer,integer)',
    'village_load_target(uuid)', 'village_seori_commit(uuid,bigint,bigint,jsonb,uuid,bigint,jsonb)',
    'village_praise_inbox()', 'village_praise_seen(double precision)', 'village_visit(uuid)',
  ];
  want.sort();
  left.sort();
  ok(same(left, want), `148 · 163 · 165 뒤 남은 마을 함수`, same(left, want) ? '' : diff(left, want));
}

// ---------- 권한 · 잠금 ----------
const u0 = await signUp('vil0');
await setNow(Date.UTC(2026, 10, 30, 3));
for (const f of ['village_load(auth.uid(), null)', "village_commit(auth.uid(), 0, 0, '{}'::jsonb, 'state', 0, null, false)", "village_praise_commit(auth.uid(), 0, 0, '{}'::jsonb, auth.uid(), 2)",
  'village_fest_info(202612, 202611)', "village_fest_commit(auth.uid(), 0, 0, '{}'::jsonb, 202612, 10)",
  'village_load_target(auth.uid())', "village_seori_commit(auth.uid(), 0, 0, '{}'::jsonb, auth.uid(), 0, '{}'::jsonb)"]) {
  ok(/permission denied/.test((await call(u0, `select public.${f} r`, [])).error ?? ''), `로그인한 사용자는 ${f} 직접 못 부름`);
  let err = '';
  try {
    await db.exec('set role anon');
    await db.query(`select public.${f.replaceAll('auth.uid()', 'gen_random_uuid()')}`);
  } catch (e) {
    err = (e as Error).message;
  } finally {
    await db.exec('reset role');
  }
  ok(/permission denied/.test(err), `anon 은 ${f} 못 부름`);
}
for (const f of ['village_visit(gen_random_uuid())', 'village_praise_inbox()', 'village_praise_seen(null)']) {
  ok(!/permission denied/.test((await call(u0, `select public.${f} r`, [])).error ?? ''), `로그인한 사용자는 ${f} 부를 수 있다`);
}
ok((await act('00000000-0000-4000-8000-000000000000', 'state', [true])).error === 'need login', '없는 사용자는 need login');
{
  // 165: 148 이 남긴 칭찬 껍데기를 지웠다
  const r = await call(u0, 'select public.village_praise(gen_random_uuid()) r', []);
  ok(/does not exist/.test(r.error ?? ''), `예전 village_praise 는 없다 (${r.error ?? '성공'})`);
}
{
  const first = await act(u0, 'state', [true]);
  ok(!!first.ok && first.ok.buildings?.length === 1 && first.ok.buildings[0].type === 'hall', '처음 읽으면 마을과 마을 회관이 생긴다');
  const l0 = await load(u0);
  const st = cleanState(l0.state);
  ok((await act(u0, 'rename', ['다른 탭'])).ok?.profile.name === '다른 탭', '다른 탭에서 이름 바꾸기');
  const l1 = await load(u0);
  ok(l1.version === l0.version + 1, `저장하면 version + 1 (${l0.version} → ${l1.version})`);
  let err = '';
  try {
    await commit(u0, l0.version, l0.state.now, st, 'state', null, false);
  } catch (e) {
    err = (e as Error).message;
  }
  ok(err === 'conflict', `낡은 version 으로 저장하면 conflict (${err || '저장됨'})`);
  // 읽은 뒤 저장 전에 다른 저장이 끼어들면 다시 읽어서 한다 (끼어든 것을 덮어쓰지 않는다)
  await db.query(`update public.village_profiles set resources = resources || '{"rice":500,"wood":500}'::jsonb where user_id = $1`, [u0]);
  const r = await act(u0, 'build', ['paddy', 6, 6], [], async () => {
    await act(u0, 'rename', ['끼어든 이름']);
  });
  ok(r.tries === 2 && r.ok?.profile.name === '끼어든 이름' && r.ok?.buildings.length === 2, `conflict 면 다시 읽어서 (tries ${r.tries}, 이름 ${r.ok?.profile.name})`);
  // 다른 사람의 건물 id 로는 저장하지 않는다
  const other = await signUp('vil00');
  await load(other);
  const hallOther = (await db.query("select id from public.village_buildings where user_id = $1 and type = 'hall'", [other])).rows[0].id;
  const l2 = await load(u0);
  const s2 = cleanState(l2.state);
  s2.buildings.push({ ...s2.buildings[0], id: hallOther });
  err = '';
  try {
    await commit(u0, l2.version, l2.state.now, s2, 'state', null, false);
  } catch (e) {
    err = (e as Error).message;
  }
  ok(err === 'bad state', `다른 사람의 건물 id 는 bad state (${err || '저장됨'})`);
  // 칭찬 (148): 두 사람. 받는 쪽 칭찬 수 · 번영도 · version, 주는 쪽 엽전 · 오늘 칭찬한 마을, 답 = 내 상태 + visit
  const before = (await db.query('select praise_count, prosperity, version from public.village_profiles where user_id = $1', [other])).rows[0];
  const coin0 = (await load(u0)).state.profile.resources.coin;
  const p = await act(u0, 'praise', [other]);
  const after = (await db.query('select praise_count, prosperity, version, prosperity_at from public.village_profiles where user_id = $1', [other])).rows[0];
  ok(!!p.ok && p.ok.profile.resources.coin === coin0 + CONST.praise_coin && same(p.ok.profile.praised, [other]), `칭찬: 주는 쪽 엽전 + ${CONST.praise_coin} · 오늘 칭찬한 마을`);
  ok(after.praise_count === before.praise_count + 1 && after.prosperity === before.prosperity + CONST.praise_points && Number(after.version) === Number(before.version) + 1,
    `칭찬: 받는 쪽 칭찬 수 + 1 · 번영도 + ${CONST.praise_points} · version + 1`, ` ${JSON.stringify(before)} → ${JSON.stringify(after)}`);
  ok(p.ok?.visit?.userId === other && p.ok?.visit?.praised === true && p.ok?.visit?.praiseLeft === CONST.praise_per_day - 1 && p.ok?.visit?.prosperity === after.prosperity,
    `칭찬 답의 visit (${JSON.stringify(p.ok?.visit && { ...p.ok.visit, buildings: undefined, residents: undefined })})`);
  const inbox = await call(other, 'select public.village_praise_inbox() r', []);
  // (fresh 는 보지 않는다: praise_seen_at 의 기본값은 진짜 now() 이고 시험의 시각은 정해 둔 과거다)
  ok(inbox.ok?.rows?.length === 1 && inbox.ok.rows[0].userId === u0, `받은 칭찬 목록에 나온다 ${JSON.stringify(inbox)}`);
  ok((await act(u0, 'praise', [other])).error === 'already praised', '같은 날 두 번은 already praised');
  ok((await act(other, 'praise', [u0])).ok?.visit?.userId === u0, '서로 칭찬 (잠금 순서가 반대인 쪽)');
  // 칭찬받는 쪽이 읽은 뒤 저장 전에 칭찬이 들어오면 다시 읽는다 (칭찬 수를 덮어쓰지 않는다)
  const third = await signUp('vil000');
  await load(third);
  const pc = (await load(other)).state.profile.praiseCount;
  const rr = await act(other, 'rename', ['칭찬 받는 중'], [], async () => {
    ok(!(await act(third, 'praise', [other])).error, '끼어든 칭찬');
  });
  ok(rr.tries === 2 && rr.ok?.profile.praiseCount === pc + 1, `칭찬이 끼어들면 다시 읽어서 (tries ${rr.tries}, 칭찬 수 ${rr.ok?.profile.praiseCount})`);
  // SQL 만 아는 거절은 아무것도 바꾸지 않는다
  const v0 = await versionOf(u0);
  ok((await act(u0, 'praise', ['00000000-0000-4000-8000-00000000dead'])).error === 'no village', '없는 마을은 no village');
  ok((await versionOf(u0)) === v0, 'no village 면 내 마을도 그대로');
  // 관리자: 들어올 때 엽전 · 해피코인 1만, 들어올 때가 아니면 그대로
  await db.query('update public.profiles set is_admin = true where id = $1', [u0]);
  const a = await act(u0, 'state', [true]);
  ok(a.ok?.profile.resources.coin === 10000 && a.ok?.sia === 10000, `관리자 들어올 때 1만 (${a.ok?.profile.resources.coin}, ${a.ok?.sia})`);
  await db.query(`update public.village_profiles set resources = jsonb_set(resources, '{coin}', '7'::jsonb) where user_id = $1`, [u0]);
  const b = await act(u0, 'state', [false]);
  ok(b.ok?.profile.resources.coin === 7, '관리자 · 들어올 때가 아니면 엽전 그대로');
  await db.query('update public.profiles set is_admin = false where id = $1', [u0]);
}

// ---------- 기대값과 단계마다 대조 (a · m) ----------
const data = JSON.parse(readFileSync(join(pgDir, 'village-expect.json'), 'utf8')) as { hall: Record<'a' | 'm' | 'r', string>; steps: Step[] };
const steps = data.steps;
const ub = await signUp('vilb');
const users = { a: await signUp(NICK.a), m: await signUp(NICK.m), r: await signUp(NICK.r) };
const neighbors = await Promise.all(NEIGHBORS.map((_, i) => signUp(`viln${i}`)));
await setNow(steps[0].t);
for (const u of [ub, ...neighbors]) await load(u);
for (const w of ['a', 'm', 'r'] as const) {
  await load(users[w]);
  await db.query("update public.village_buildings set id = $1 where user_id = $2 and type = 'hall'", [data.hall[w], users[w]]);
}
await db.query('update public.profiles set is_admin = true where id = $1', [users.m]);
/** 기대값의 사용자 id 자리 ↔ 실제 id */
const toSrv = new Map<string, string>([[B, ub], [ME.a, users.a], [ME.m, users.m], [ME.r, users.r], ...NEIGHBORS.map((n, i) => [n, neighbors[i]] as [string, string])]);
const toExp = new Map([...toSrv].map(([e, s]) => [s, e]));

const norm = (raw: unknown): VillageState => {
  const s = cleanState(raw);
  const ex = (x: string) => toExp.get(x) ?? x;
  return { ...s, profile: { ...s.profile, praisedDay: 0, praised: s.profile.praised.map(ex), seoriDone: s.profile.seoriDone.map(ex), news: s.profile.news.map((x) => ({ ...x, who: ex(x.who) })), fun: { ...s.profile.fun, grudges: s.profile.fun.grudges.map((x) => ({ ...x, who: ex(x.who) })) } } };
};
// (만난 손님 · 보물 · 이야기는 모음이라 읽을 때 정해진 차례로 놓인다 → 기대값도 같은 차례로)
const normExp = (s: VillageState): VillageState => ({ ...s, profile: { ...s.profile, praisedDay: 0, fun: cleanState(s).profile.fun } });
/** 답의 덧붙인 칸 (visit 은 따로 본다) */
const outOf = (r: Row): Row => {
  const o: Row = {};
  if ('id' in r) o.id = r.id;
  if ('gift' in r) o.gift = r.gift;
  if ('sold' in r) o.sold = r.sold;
  if ('claimed' in r) o.claimed = r.claimed;
  if ('stats' in r) o.stats = cleanStats(r.stats);
  if ('harvest' in r) o.harvest = r.harvest;
  if ('seori' in r) o.seori = r.seori;
  if ('cast' in r) o.cast = r.cast;
  if ('fish' in r) o.fish = r.fish;
  for (const k of ['gain', 'gave', 'fest', 'at', 'until']) if (k in r) o[k] = r[k];
  return o;
};
const extraKeys = (r: Row) => Object.keys(r).filter((k) => !['now', 'admin', 'sia', 'catOwned', 'nickname', 'profile', 'buildings', 'residents', 'requests', 'daily', 'monuments', 'visit'].includes(k)).sort();

let n = 0;
const kinds: Record<string, number> = {};
const expSpends: Record<'a' | 'm' | 'r', string[]> = { a: [], m: [], r: [] };
for (const step of steps) {
  await setNow(step.t);
  const label = () => `${n}. ${step.who}:${step.op}(${step.args.map((a) => (typeof a === 'object' ? JSON.stringify(a)?.slice(0, 60) : a)).join(', ')}) @${step.t}`;
  if (step.who === 'b') {
    // b → a 칭찬 (b 의 praise 동작): a 의 version 이 오른다 (a 의 칭찬 수 · 번영도는 다음 단계의 상태 비교가 본다)
    const v0 = await versionOf(users.a);
    const r = await act(ub, 'praise', [users.a]);
    ok(!r.error, `b → a 칭찬 ${r.error ?? ''}`);
    ok((await versionOf(users.a)) === v0 + 1, `칭찬받은 쪽 version + 1`);
    continue;
  }
  const w = step.who;
  const u = users[w];
  if (step.op === 'setres') {
    await db.query('update public.village_profiles set resources = resources || $1::jsonb where user_id = $2', [JSON.stringify(step.args[0]), u]);
    continue;
  }
  if (step.op === 'setsia') {
    await db.query('select public._ensure_wallet($1)', [u]);
    await db.query('update public.wallets set sia_coins = $1 where user_id = $2', [step.args[0], u]);
    continue;
  }
  if (step.op === 'setlevel') {
    await db.query('update public.village_profiles set level = $1, exp = 0 where user_id = $2', [step.args[0], u]);
    continue;
  }
  if (step.op === 'setseori') {
    const [day, done] = step.args as [number, string[]];
    await db.query('update public.village_profiles set seori_day = $1, seori_done = $2::jsonb where user_id = $3', [day, JSON.stringify(done.map((x) => toSrv.get(x) ?? x)), u]);
    continue;
  }
  if (step.op === 'setraid') {
    await db.query('update public.village_profiles set raid_day = $1, raid_n = $2 where user_id = $3', [step.args[0], step.args[1], u]);
    continue;
  }
  if (step.op === 'setstats') {
    await db.query('insert into public.test_stats values ($1, $2::jsonb) on conflict (user_id) do update set stats = excluded.stats', [u, JSON.stringify(step.args[0])]);
    continue;
  }
  if (step.op === 'buycat') {
    const r = await call(u, "select public.buy_character('village', 'cat') r", []);
    ok(r.ok?.ok === true, `${label()} 고양이 사기 ${JSON.stringify(r.ok ?? r.error)}`);
    continue;
  }
  n++;
  const key = `${step.op}:${step.out && 'error' in step.out ? step.out.error : 'ok'}`;
  kinds[key] = (kinds[key] ?? 0) + 1;
  const exp = step.out!;
  if (step.spend) expSpends[w].push(step.spend.ref);
  const args = ['praise', 'seori', 'seori_look'].includes(step.op) ? step.args.map((x, i) => (i === 0 && typeof x === 'string' ? toSrv.get(x) ?? x : x)) : step.args;
  const r = await act(u, step.op, args, step.ids ?? [], undefined, step.roll, step.bite, step.seed);
  const tag = label();
  if ('error' in exp) {
    ok(r.error === exp.error, `${tag} → '${exp.error}' (서버 ${r.error ?? '성공'})`);
    continue;
  }
  if (r.error) {
    ok(false, `${tag} 서버 거절 '${r.error}'`);
    continue;
  }
  if (step.op === 'seori_look') {
    const look = { ...r.ok.look };
    ok(same(look, exp.look), `${tag} 서리 보기`, same(look, exp.look) ? '' : diff(look, exp.look));
    continue;
  }
  const { state: es, other: eo, ...erest } = exp as { state: VillageState; other?: VillageState } & Row;
  ok(r.ok.now === step.t, `${tag} 서버 시각 ${r.ok.now}`);
  const gs = norm(r.ok);
  const sameState = same(gs, normExp(es));
  ok(sameState, `${tag} 상태`, sameState ? '' : diff(gs, normExp(es)));
  const go = outOf(r.ok);
  const sameOut = same(go, erest);
  ok(sameOut, `${tag} 결과`, sameOut ? '' : diff(go, erest));
  ok(same(extraKeys(r.ok), Object.keys(erest).sort()), `${tag} 답의 덧붙인 칸`);
  if (step.op === 'praise') ok(r.ok.visit?.userId === args[0] && r.ok.visit?.praised === true, `${tag} 칭찬 답의 visit`);
  if (step.op === 'seori') {
    // 서리당한 마을도 기대값과 같다 (같은 거래에 저장됐다)
    ok(r.ok.visit?.userId === args[0] && r.ok.visit?.seoriWins >= 0, `${tag} 서리 답의 visit`);
    const vs = norm((await load(args[0] as string)).state);
    const want = normExp(eo!);
    // 서버가 읽은 시각은 다음 단계의 것이 아니라 지금 (now 는 state 에 없다)
    ok(same(vs, want), `${tag} 서리당한 마을`, same(vs, want) ? '' : diff(vs, want));
  }
}
for (const w of ['a', 'm', 'r'] as const) {
  const refs = (await db.query("select ref from public.sia_coin_spends where user_id = $1 and game = 'village' order by ref", [users[w]])).rows.map((x: Row) => x.ref);
  ok(same(refs, [...expSpends[w]].sort()), `${w}: 해피코인 쓴 기록 ${JSON.stringify(refs)} = 기대 ${JSON.stringify([...expSpends[w]].sort())}`);
}
// ---------- 163: 서리 저장의 두 version ----------
{
  const last = steps[steps.length - 1].t;
  await setNow(last + 3 * 24 * 3600_000);
  await db.query(`update public.village_profiles set resources = resources || '{"coin":500,"rice":0}'::jsonb where user_id = $1`, [users.a]);
  const target = users.r;
  const look = (await act(users.a, 'seori_look', [target])).ok?.look;
  const bid = look?.items?.[0]?.id;
  ok(!!bid && look.block === null, `서리 보기: 할 수 있는 건물 (${JSON.stringify(look)})`);
  // 읽은 뒤 저장 전에 서리당할 마을이 바뀌면 (그 사람이 이름을 바꿈) 둘 다 다시 읽어서 한다
  const vr0 = await versionOf(target);
  const r1 = await act(users.a, 'seori', [target, bid], [], async () => {
    ok((await act(target, 'rename', ['끼어든 마을'])).ok?.profile.name === '끼어든 마을', '끼어든 이름 바꾸기');
  }, 99);
  ok(r1.tries === 2 && r1.ok?.seori?.ok === false, `상대 마을이 바뀌면 conflict → 다시 (tries ${r1.tries}, ${JSON.stringify(r1.ok?.seori ?? r1.error)})`);
  const vr = (await load(target)).state;
  ok(vr.profile.name === '끼어든 마을' && Number(await versionOf(target)) === vr0 + 2 && vr.profile.news[0]?.kind === 'caught' && vr.profile.news[0]?.who === users.a,
    `끼어든 이름은 그대로 · 서리 소식이 남는다 (${vr.profile.name}, ${JSON.stringify(vr.profile.news[0])})`);
  // 내 마을이 바뀌어도
  await setNow(last + 4 * 24 * 3600_000);
  const bid2 = (await act(users.a, 'seori_look', [target])).ok?.look?.items?.[0]?.id;
  const r2 = await act(users.a, 'seori', [target, bid2], [], async () => {
    await act(users.a, 'rename', ['내 이름 바꿈']);
  }, 0);
  ok(r2.tries === 2 && r2.ok?.seori?.ok === true && r2.ok?.profile.name === '내 이름 바꿈', `내 마을이 바뀌면 conflict → 다시 (tries ${r2.tries}, ${JSON.stringify(r2.ok?.seori ?? r2.error)})`);
  // 낡은 상대 version 을 직접 보내면 conflict, 아무것도 바뀌지 않는다
  const la = await load(users.a);
  const lt = await loadTarget(target);
  let err = '';
  try {
    await seoriCommit(users.a, la.version, la.state.now, cleanState(la.state), target, lt.version - 1, cleanState(lt.state));
  } catch (e) {
    err = (e as Error).message;
  }
  ok(err === 'conflict' && (await versionOf(users.a)) === la.version && (await versionOf(target)) === lt.version, `낡은 상대 version 은 conflict (${err || '저장됨'})`);
  err = '';
  try {
    await seoriCommit(users.a, la.version, la.state.now, cleanState(la.state), '00000000-0000-4000-8000-00000000dead', 0, cleanState(lt.state));
  } catch (e) {
    err = (e as Error).message;
  }
  ok(err === 'no village', `없는 마을은 no village (${err || '저장됨'})`);
  ok((await loadTarget('00000000-0000-4000-8000-00000000dead')) === null, 'village_load_target: 없는 마을은 null (만들지 않는다)');
  ok((await db.query("select count(*)::int n from public.village_profiles where user_id = '00000000-0000-4000-8000-00000000dead'")).rows[0].n === 0, '없는 마을을 만들지 않았다');
  // 구경 화면의 서리 성공 누적
  const vis = await call(users.r, 'select public.village_visit($1) r', [users.a]);
  ok(vis.ok?.seoriWins === (await load(users.a)).state.profile.seoriWins, `구경 화면의 seoriWins (${vis.ok?.seoriWins})`);
  // 165: 구경 화면 건물의 accAt = 규칙의 accStart (구경하는 수박밭이 익었는지)
  {
    const own = (await load(users.a)).state as VillageState;
    const bad = (vis.ok?.buildings ?? []).filter((b: Row) => {
      const o = own.buildings.find((x) => x.id === b.id);
      return !o || b.accAt !== accStart(o);
    });
    ok(bad.length === 0 && (vis.ok?.buildings ?? []).length > 0, `구경 화면의 accAt = accStart (${bad.length}개 다름)`);
  }
}
// ---------- 마을 축제: 낡은 version 이면 떡 합계도 그대로 ----------
{
  const l = await load(users.a);
  const before = await festInfo(l.state.now);
  let err = '';
  try {
    await festCommit(users.a, l.version - 1, l.state.now, cleanState(l.state), 10);
  } catch (e) {
    err = (e as Error).message;
  }
  ok(err === 'conflict' && same(await festInfo(l.state.now), before), `낡은 version 의 떡 내기는 conflict · 합계 그대로 (${err || '저장됨'})`);
}
console.log('단계 종류:', JSON.stringify(kinds));
console.log(`\n${n}단계 대조 · 확인 ${checks}개 · ${fails ? `실패 ${fails}개` : '모두 통과'}`);
process.exit(fails ? 1 : 0);
