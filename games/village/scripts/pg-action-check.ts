/**
 * 138 의 새 길(village_load → 규칙 runAction → village_commit, Edge Function village-action 이 하는 일)과
 * 예전 RPC(village_build … 047 ~ 131, 138 전에 열린 탭이 부르는 것)를 실제 Postgres(PGlite)에서 같은 단계로 돌려
 * 규칙만 돌린 기대값(pg-expect.ts)과 단계마다 같은지 본다.
 *
 *   npx vite-node scripts/pg-expect.ts > <pg 폴더>/village-expect.json
 *   npx vite-node scripts/pg-action-check.ts -- <pg 폴더> [마이그레이션 폴더]
 *
 * <pg 폴더> = @electric-sql/pglite 0.4 이상이 깔린 폴더 (0.3.x 에는 pgcrypto 묶음이 없다).
 * 시각: 마을 마이그레이션의 clock_timestamp() 를 _village_now() 로 바꿔 적용하고, _village_now() 는 설정 값(village.now, ms)을 읽게 한다
 * (예전 RPC 도 단계의 시각으로 돈다). 다른 게임의 기록(_village_game_stats)은 시험용 표에서 읽는다.
 *
 * 새 길은 함수(Deno)가 하는 일을 그대로 흉내 낸다: 읽기 → cleanState → runAction(서버 시각 t, 새 id 는 기대값과 같은 차례) → 저장 ('conflict' 면 다시).
 * 예전 RPC 는 건물 id 를 서버가 만드므로(gen_random_uuid) 기대값의 id 와 짝을 지어(종류 · 자리 · 상태 · 레벨) 비교한다.
 * 그 밖에: 두 함수의 권한 · 낡은 version 은 'conflict' · 예전 RPC 와 칭찬(받는 쪽)도 version 을 올림 · 다른 사람의 건물 id 는 'bad state' ·
 * 시아코인 쓴 기록(ref) = 기대값 · 답의 칸 이름이 예전 RPC 와 같다.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { RuleError, cleanState, cleanStats, type VillageState } from '../src/game/rules';
import { noStats } from '../src/data/monuments';
import { isEntry, runAction } from '../../../supabase/functions/_shared/village/action.ts';
import type { Step } from './pg-expect';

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

/** Edge Function village-action 과 같은 일: 읽기 → 규칙 → 저장 (conflict 면 다시). between: 첫 읽기와 저장 사이에 끼어드는 일 (시험용) */
async function act(user: string, op: string, args: unknown[], ids: string[] = [], between?: () => Promise<void>): Promise<{ ok?: any; out?: Row; error?: string; tries?: number }> {
  for (let i = 0; i < 4; i++) {
    let loaded;
    try {
      loaded = await load(user, op === 'monuments' ? 'always' : op === 'state' ? 'locked' : null);
    } catch (e) {
      return { error: (e as Error).message };
    }
    const t = loaded.state.now as number;
    const q = [...ids];
    let r;
    try {
      r = runAction(cleanState(loaded.state), op, args, t, {
        newId: () => q.shift() ?? `00000000-0000-4000-8000-${Math.floor(Math.random() * 1e12).toString(16).padStart(12, '0')}`,
        stats: loaded.stats ? cleanStats(loaded.stats) : undefined,
      });
    } catch (e) {
      if (e instanceof RuleError) return { error: e.message };
      throw e;
    }
    if (between && i === 0) await between();
    try {
      const saved = (await commit(user, loaded.version, t, r.state, op, r.spend, isEntry(op, args)))[0].r;
      return { ok: { ...saved.state, ...r.out }, out: r.out, tries: i + 1 };
    } catch (e) {
      const m = (e as Error).message;
      if (m === 'conflict') continue;
      return { error: m };
    }
  }
  return { error: 'busy' };
}

// ---------- 권한 · 잠금 ----------
const u0 = await signUp('vil0');
await setNow(Date.UTC(2026, 10, 30, 3));
for (const f of ['village_load(auth.uid(), null)', "village_commit(auth.uid(), 0, 0, '{}'::jsonb, 'state', 0, null, false)"]) {
  ok(/permission denied/.test((await call(u0, `select public.${f} r`, [])).error ?? ''), `로그인한 사용자는 ${f} 직접 못 부름`);
  let err = '';
  try {
    await db.exec('set role anon');
    await db.query(`select public.${f.replace('auth.uid()', 'gen_random_uuid()')}`);
  } catch (e) {
    err = (e as Error).message;
  } finally {
    await db.exec('reset role');
  }
  ok(/permission denied/.test(err), `anon 은 ${f} 못 부름`);
}
ok((await act('00000000-0000-4000-8000-000000000000', 'state', [true])).error === 'need login', '없는 사용자는 need login');
{
  const first = await act(u0, 'state', [true]);
  ok(!!first.ok && first.ok.buildings?.length === 1 && first.ok.buildings[0].type === 'hall', '처음 읽으면 마을과 마을 회관이 생긴다');
  const l0 = await load(u0);
  const st = cleanState(l0.state);
  await call(u0, 'select public.village_state(false) r', []); // 예전 RPC → version + 1
  const l1 = await load(u0);
  ok(l1.version === l0.version + 1, `예전 RPC 도 version 을 올림 (${l0.version} → ${l1.version})`);
  let err = '';
  try {
    await commit(u0, l0.version, l0.state.now, st, 'state', null, false);
  } catch (e) {
    err = (e as Error).message;
  }
  ok(err === 'conflict', `낡은 version 으로 저장하면 conflict (${err || '저장됨'})`);
  // 읽은 뒤 저장 전에 예전 RPC 가 끼어들면 함수는 다시 읽어서 한다 (예전 RPC 가 바꾼 것을 덮어쓰지 않는다)
  await db.query(`update public.village_profiles set resources = resources || '{"rice":500,"wood":500}'::jsonb where user_id = $1`, [u0]);
  const r = await act(u0, 'build', ['paddy', 6, 6], [], async () => {
    await call(u0, "select public.village_rename('끼어든 이름') r", []);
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
  // 관리자: 들어올 때 엽전 · 시아코인 1만, 들어올 때가 아니면 그대로
  await db.query('update public.profiles set is_admin = true where id = $1', [u0]);
  const a = await act(u0, 'state', [true]);
  ok(a.ok?.profile.resources.coin === 10000 && a.ok?.sia === 10000, `관리자 들어올 때 1만 (${a.ok?.profile.resources.coin}, ${a.ok?.sia})`);
  await db.query(`update public.village_profiles set resources = jsonb_set(resources, '{coin}', '7'::jsonb) where user_id = $1`, [u0]);
  const b = await act(u0, 'state', [false]);
  ok(b.ok?.profile.resources.coin === 7, '관리자 · 들어올 때가 아니면 엽전 그대로');
  await db.query('update public.profiles set is_admin = false where id = $1', [u0]);
}

// ---------- 기대값과 단계마다 대조: 새 길(a · m) · 예전 RPC(oa · om) ----------
const data = JSON.parse(readFileSync(join(pgDir, 'village-expect.json'), 'utf8')) as { hall: Record<'a' | 'm', string>; steps: Step[] };
const steps = data.steps;
const ub = await signUp('vilb');
const users = { a: { new: await signUp('vila'), old: await signUp('viloa') }, m: { new: await signUp('vilm'), old: await signUp('vilom') } };
await setNow(steps[0].t);
await load(ub);
for (const w of ['a', 'm'] as const) {
  for (const u of [users[w].new, users[w].old]) {
    await load(u);
    await db.query("update public.village_buildings set id = $1 where user_id = $2 and type = 'hall'", [u === users[w].new ? data.hall[w] : data.hall[w].replace(/a(\d)$/, 'b$1'), u]);
  }
}
for (const w of ['m'] as const) for (const u of [users[w].new, users[w].old]) await db.query('update public.profiles set is_admin = true where id = $1', [u]);
// 예전 RPC 쪽 건물 id ↔ 기대값 id (마을 회관은 미리 짝)
const toExp = new Map<string, string>();
const toSrv = new Map<string, string>();
const pair = (srv: string, exp: string) => {
  toExp.set(srv, exp);
  toSrv.set(exp, srv);
};
for (const w of ['a', 'm'] as const) pair(data.hall[w].replace(/a(\d)$/, 'b$1'), data.hall[w]);

const norm = (raw: unknown, mapIds: boolean): VillageState => {
  const s = cleanState(raw);
  const m = (id: string | null) => (id && mapIds ? toExp.get(id) ?? id : id);
  return {
    ...s,
    profile: { ...s.profile, praisedDay: 0, praised: s.profile.praised.map((x) => (x === ub ? 'B' : x)) },
    buildings: s.buildings.map((b) => ({ ...b, id: m(b.id)! })),
    residents: s.residents.map((r) => ({ ...r, building: m(r.building) })),
  };
};
const normExp = (s: VillageState): VillageState => ({ ...s, profile: { ...s.profile, praisedDay: 0 } });
/** 예전 RPC 가 새로 만든 건물을 기대값의 건물과 짝짓는다 (종류 · 자리 · 상태 · 레벨이 같은 것) */
function matchIds(raw: Row, exp: VillageState) {
  const taken = new Set(toExp.values());
  for (const b of cleanState(raw).buildings) {
    if (toExp.has(b.id)) continue;
    const e = exp.buildings.find((x) => !taken.has(x.id) && x.type === b.type && x.x === b.x && x.y === b.y && x.state === b.state && x.level === b.level);
    if (e) {
      pair(b.id, e.id);
      taken.add(e.id);
    }
  }
}
const srvId = (v: unknown) => (typeof v === 'string' ? toSrv.get(v) ?? v : v);
const uuids = (xs: string[]) => `{${xs.map((x) => String(srvId(x))).join(',')}}`;
const OLD: Record<string, (a: any[]) => [string, unknown[]]> = {
  state: (a) => ['select public.village_state($1) r', [a[0] === true]],
  build: (a) => ['select public.village_build($1, $2, $3) r', a],
  move: (a) => ['select public.village_move($1::uuid, $2, $3) r', [srvId(a[0]), a[1], a[2]]],
  harvest: (a) => ['select public.village_harvest($1::uuid[]) r', [uuids(a[0])]],
  upgrade: (a) => ['select public.village_upgrade($1::uuid) r', [srvId(a[0])]],
  claim_goal: () => ['select public.village_claim_goal() r', []],
  craft: (a) => ['select public.village_craft($1::uuid, $2) r', [srvId(a[0]), a[1]]],
  sell: (a) => ['select public.village_sell($1, $2) r', a],
  store: (a) => ['select public.village_store($1::uuid) r', [srvId(a[0])]],
  place: (a) => ['select public.village_place($1::uuid, $2, $3) r', [srvId(a[0]), a[1], a[2]]],
  turn: (a) => ['select public.village_turn($1::uuid, $2) r', [srvId(a[0]), a[1]]],
  expand: () => ['select public.village_expand() r', []],
  feast: () => ['select public.village_feast() r', []],
  assign: (a) => ['select public.village_assign($1, $2::uuid) r', [a[0], srvId(a[1])]],
  request_done: (a) => ['select public.village_request_done($1) r', a],
  request_skip: (a) => ['select public.village_request_skip($1) r', a],
  daily_claim: (a) => ['select public.village_daily_claim($1) r', a],
  rename: (a) => ['select public.village_rename($1) r', a],
  monuments: () => ['select public.village_monuments() r', []],
  admin_set_state: (a) => ['select public.village_admin_set_state($1::jsonb) r', [JSON.stringify(a[0])]],
};
/** 답의 덧붙인 칸을 기대값 id 로 */
const outOf = (r: Row, mapIds: boolean): Row => {
  const m = (v: unknown) => (mapIds && typeof v === 'string' ? toExp.get(v) ?? v : v);
  const o: Row = {};
  if ('id' in r) o.id = m(r.id);
  if ('gift' in r) o.gift = m(r.gift);
  if ('sold' in r) o.sold = r.sold;
  if ('claimed' in r) o.claimed = r.claimed;
  if ('stats' in r) o.stats = cleanStats(r.stats);
  if ('harvest' in r) o.harvest = { ...r.harvest, per: Object.fromEntries(Object.entries(r.harvest.per ?? {}).map(([k, v]) => [m(k), v])) };
  return o;
};
const extraKeys = (r: Row) => Object.keys(r).filter((k) => !['now', 'admin', 'sia', 'catOwned', 'profile', 'buildings', 'residents', 'requests', 'daily', 'monuments'].includes(k)).sort();

let n = 0;
const kinds: Record<string, number> = {};
const expSpends: Record<'a' | 'm', string[]> = { a: [], m: [] };
for (const step of steps) {
  await setNow(step.t);
  const label = () => `${n}. ${step.who}:${step.op}(${step.args.map((a) => (typeof a === 'object' ? JSON.stringify(a)?.slice(0, 60) : a)).join(', ')}) @${step.t}`;
  if (step.who === 'b') {
    // b → a 칭찬: 받는 쪽 version 이 오른다
    const v0 = Number((await db.query('select version from public.village_profiles where user_id = $1', [users.a.new])).rows[0].version);
    for (const u of [users.a.new, users.a.old]) ok(!(await call(ub, 'select public.village_praise($1) r', [u])).error, `b → ${u === users.a.new ? 'a' : 'oa'} 칭찬`);
    const v1 = Number((await db.query('select version from public.village_profiles where user_id = $1', [users.a.new])).rows[0].version);
    ok(v1 === v0 + 1, `칭찬받은 쪽 version + 1 (${v0} → ${v1})`);
    continue;
  }
  const w = step.who;
  const both = [users[w].new, users[w].old];
  if (step.op === 'setres') {
    for (const u of both) await db.query('update public.village_profiles set resources = resources || $1::jsonb where user_id = $2', [JSON.stringify(step.args[0]), u]);
    continue;
  }
  if (step.op === 'setsia') {
    for (const u of both) {
      await db.query('select public._ensure_wallet($1)', [u]);
      await db.query('update public.wallets set sia_coins = $1 where user_id = $2', [step.args[0], u]);
    }
    continue;
  }
  if (step.op === 'setlevel') {
    for (const u of both) await db.query('update public.village_profiles set level = $1, exp = 0 where user_id = $2', [step.args[0], u]);
    continue;
  }
  if (step.op === 'setstats') {
    for (const u of both) await db.query('insert into public.test_stats values ($1, $2::jsonb) on conflict (user_id) do update set stats = excluded.stats', [u, JSON.stringify(step.args[0])]);
    continue;
  }
  if (step.op === 'buycat') {
    for (const u of both) {
      const r = await call(u, "select public.buy_character('village', 'cat') r", []);
      ok(r.ok?.ok === true, `${label()} 고양이 사기 ${JSON.stringify(r.ok ?? r.error)}`);
    }
    continue;
  }
  n++;
  const key = `${step.op}:${step.out && 'error' in step.out ? step.out.error : 'ok'}`;
  kinds[key] = (kinds[key] ?? 0) + 1;
  const exp = step.out!;
  if (step.spend) expSpends[w].push(step.spend.ref);
  for (const path of ['new', 'old'] as const) {
    if (path === 'old' && step.newOnly) continue;
    const u = users[w][path];
    let r: { ok?: any; error?: string };
    if (step.op === 'praise') r = await call(u, 'select public.village_praise($1) r', [ub]);
    else if (path === 'new') r = await act(u, step.op, step.args, step.ids ?? []);
    else {
      const [q, ps] = OLD[step.op](step.args);
      r = await call(u, q, ps);
    }
    const tag = `${label()} [${path === 'new' ? '새 길' : '예전 RPC'}]`;
    if ('error' in exp) {
      ok(r.error === exp.error, `${tag} → '${exp.error}' (서버 ${r.error ?? '성공'})`);
      continue;
    }
    if (r.error) {
      ok(false, `${tag} 서버 거절 '${r.error}'`);
      continue;
    }
    const { state: es, ...erest } = exp as { state: VillageState } & Row;
    if (path === 'old') matchIds(r.ok, es);
    ok(r.ok.now === step.t, `${tag} 서버 시각 ${r.ok.now}`);
    const gs = norm(r.ok, path === 'old');
    let a: unknown = gs;
    let b: unknown = normExp(es);
    if (path === 'old') {
      // 예전 RPC 는 한 번에 여러 개 생긴 건물(기념물 · 전시 마을)의 차례가 uuid 순서라 id 로 줄 세워 비교한다
      const byId = (s: VillageState) => ({ ...s, buildings: [...s.buildings].sort((x, y) => (x.id < y.id ? -1 : 1)) });
      a = byId(gs);
      b = byId(normExp(es));
    }
    const sameState = same(a, b);
    ok(sameState, `${tag} 상태`, sameState ? '' : diff(a, b));
    if (step.op !== 'praise') {
      const go = outOf(r.ok, path === 'old');
      const sameOut = same(go, erest);
      ok(sameOut, `${tag} 결과`, sameOut ? '' : diff(go, erest));
      if (path === 'old') {
        // 답의 칸 이름: 새 길 (_village_json + 덧붙인 칸) = 예전 RPC
        const want = Object.keys(erest).sort();
        ok(same(extraKeys(r.ok), want), `${tag} 답의 덧붙인 칸 ${extraKeys(r.ok)} = ${want}`);
      } else ok(same(extraKeys(r.ok), Object.keys(erest).sort()), `${tag} 답의 덧붙인 칸`);
    }
  }
}
for (const w of ['a', 'm'] as const) {
  for (const path of ['new', 'old'] as const) {
    const refs = (await db.query("select ref from public.sia_coin_spends where user_id = $1 and game = 'village' order by ref", [users[w][path]])).rows.map((x: Row) => x.ref);
    ok(same(refs, [...expSpends[w]].sort()), `${w} ${path}: 시아코인 쓴 기록 ${JSON.stringify(refs)} = 기대 ${JSON.stringify([...expSpends[w]].sort())}`);
  }
}
console.log('단계 종류:', JSON.stringify(kinds));
console.log(`\n${n}단계 × (새 길 · 예전 RPC) 대조 · 확인 ${checks}개 · ${fails ? `실패 ${fails}개` : '모두 통과'}`);
process.exit(fails ? 1 : 0);
