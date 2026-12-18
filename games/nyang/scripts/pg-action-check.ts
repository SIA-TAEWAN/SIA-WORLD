/**
 * 137 의 새 길(nyang_load → 규칙 runAction → nyang_commit, Edge Function nyang-action 이 하는 일)을 실제 Postgres(PGlite)에서 돌려
 * 기기 규칙만 돌린 기대값(pg-expect.ts)과 단계마다 같은지 본다 (마이그레이션은 모두 — 147 옛 RPC 지우기까지).
 *
 *   npx vite-node scripts/pg-expect.ts > <pg 폴더>/nyang-expect.json
 *   npx vite-node scripts/pg-action-check.ts -- <pg 폴더> [마이그레이션 폴더]
 *
 * 함수(Deno)가 하는 일을 그대로 흉내 낸다: 읽기 → cleanState → runAction(서버 시각 t) → 저장 (version 이 바뀌었으면 'conflict').
 * 그 밖에: 두 함수는 로그인한 사용자가 직접 못 부른다 · 낡은 version 은 'conflict' · 예전 RPC · 규칙 SQL 은 147 에서 지워졌다 ·
 * 관리자는 들어올 때 엽전 · 해피코인 1만 · 해피코인 쓴 기록 = 산 수.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { RuleError } from '../src/game/rules';
import { loveAt as loveAtLv } from '../src/data/balance';
import { runAction } from '../../../supabase/functions/_shared/nyang/action.ts';
import { cleanState } from '../../../supabase/functions/_shared/nyang/state-json.ts';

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
await db.exec(`create or replace function public._nyang_now() returns bigint language sql stable as $$ select current_setting('nyang.now')::bigint $$;`);

let fails = 0;
let checks = 0;
const ok = (cond: boolean, msg: string) => {
  checks++;
  if (!cond || process.env.VERBOSE) console.log(`${cond ? 'OK  ' : 'FAIL'} ${msg}`);
  if (!cond) fails++;
};
const sortKeys = (v: unknown): unknown =>
  Array.isArray(v) ? v.map(sortKeys) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sortKeys((v as Row)[k])])) : v;
const same = (a: unknown, b: unknown) => JSON.stringify(sortKeys(a)) === JSON.stringify(sortKeys(b));
const signUp = async (login: string): Promise<string> =>
  (await db.query('insert into auth.users (email, raw_user_meta_data) values ($1, $2) returning id', [`${login}@sia-world.local`, { nickname: login }])).rows[0].id;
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

/** Edge Function nyang-action 과 같은 일: 읽기 → 규칙 → 저장 (conflict 면 다시) */
async function act(user: string, op: string, args: unknown[]): Promise<{ ok?: any; error?: string }> {
  for (let i = 0; i < 4; i++) {
    let loaded;
    try {
      loaded = (await svc('select public.nyang_load($1) r', [user]))[0].r;
    } catch (e) {
      return { error: (e as Error).message };
    }
    const t = loaded.state.now as number;
    let r;
    try {
      r = runAction(cleanState(loaded.state), op, args, t);
    } catch (e) {
      if (e instanceof RuleError) return { error: e.message };
      throw e;
    }
    try {
      const saved = (await svc('select public.nyang_commit($1, $2, $3, $4::jsonb, $5, $6) r', [user, loaded.version, t, JSON.stringify(r.state), r.spend, op === 'state' && args[0] === true]))[0].r;
      return { ok: { ...r.out, state: saved.state } };
    } catch (e) {
      const m = (e as Error).message;
      if (m === 'conflict') continue;
      return { error: m };
    }
  }
  return { error: 'busy' };
}

// ---------- 권한 · 잠금 ----------
const u1 = await signUp('nyang1');
// 권한 · 잠금 · 관리자 시험은 따로 만든 사람으로 (u0 = 구경 단계의 'a' 는 집이 없어야 한다)
const u0 = await signUp('nyang0');
await db.exec(`select set_config('nyang.now', '1795680000', false)`);
for (const f of ['nyang_load(auth.uid())', "nyang_commit(auth.uid(), 0, 0, '{}'::jsonb, 0, false)"]) {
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
// 화면이 부르는 구경 · 칭찬 함수: anon 은 실행 권한 없음
for (const f of ['nyang_visit(gen_random_uuid())', 'nyang_praise(gen_random_uuid())', 'nyang_praise_inbox()', 'nyang_praise_seen(1)']) {
  let err = '';
  try {
    await db.exec('set role anon');
    await db.query(`select public.${f}`);
  } catch (e) {
    err = (e as Error).message;
  } finally {
    await db.exec('reset role');
  }
  ok(/permission denied/.test(err), `anon 은 ${f} 실행 권한 없음`);
}
// 표는 직접 읽기 · 쓰기 거절 (모두 security definer 함수로만)
for (const t of ['nyang_profiles', 'nyang_cats', 'nyang_pots', 'nyang_album']) {
  ok(/permission denied/.test((await call(u1, `select count(*) r from public.${t}`, [])).error ?? ''), `${t} 직접 읽기 거절`);
  ok(/permission denied/.test((await call(u1, `delete from public.${t} returning 1 r`, [])).error ?? ''), `${t} 직접 쓰기 거절`);
}
// 내부 함수는 로그인한 사용자가 못 부른다
for (const f of ['_nyang_pay(auth.uid())', '_nyang_now()', '_nyang_visit_json(auth.uid(), auth.uid(), 0)', '_nyang_json(auth.uid(), 0)', '_nyang_room_items(auth.uid())']) {
  ok(/permission denied/.test((await call(u1, `select public.${f} r`, [])).error ?? ''), `내부 함수 ${f} 거절`);
}
ok((await db.query("select value from shipped_open where key = 'game_open:nyang'")).rows[0]?.value === false, 'game_open:nyang = false');
{
  // 147: 예전 RPC · 규칙 SQL(수치 · 계산 도우미)은 없다 — 남은 nyang 함수는 저장 · 권한 · 돈 · 구경뿐
  const left = (await db.query(`select p.proname n from pg_proc p join pg_namespace s on s.oid = p.pronamespace
    where s.nspname = 'public' and p.proname ~ '^_?nyang_'`)).rows.map((r: unknown) => (r as Row).n as string).sort();
  const KEEP = ['_nyang_day', '_nyang_json', '_nyang_now', '_nyang_pay', '_nyang_praise_per_day', '_nyang_room_items', '_nyang_visit_json',
    'nyang_commit', 'nyang_load', 'nyang_praise', 'nyang_praise_inbox', 'nyang_praise_seen', 'nyang_visit'];
  ok(same(left, KEEP), `147 뒤 남은 nyang 함수 ${JSON.stringify(left)}`);
  ok(/does not exist/.test((await call(u0, 'select public.nyang_state(false) r', [])).error ?? ''), '예전 RPC nyang_state 는 없다');
  const l0 = (await svc('select public.nyang_load($1) r', [u0]))[0].r;
  const st = cleanState(l0.state);
  ok(!('atticOpen' in l0.state), '상태 JSON 에 atticOpen 이 없다 (규칙이 계산한다)');
  await act(u0, 'state', [true]); // 새 길로 한 번 저장 → version + 1
  const l1 = (await svc('select public.nyang_load($1) r', [u0]))[0].r;
  ok(l1.version === l0.version + 1, `저장하면 version 이 오름 (${l0.version} → ${l1.version})`);
  let err = '';
  try {
    await svc('select public.nyang_commit($1, $2, $3, $4::jsonb, 0, false) r', [u0, l0.version, l0.state.now, JSON.stringify(st)]);
  } catch (e) {
    err = (e as Error).message;
  }
  ok(err === 'conflict', `낡은 version 으로 저장하면 conflict (${err || '저장됨'})`);
  // 관리자: 들어올 때 엽전 · 해피코인 1만
  await db.query('update public.profiles set is_admin = true where id = $1', [u0]);
  const a = await act(u0, 'state', [true]);
  ok(a.ok?.state.profile.coins === 10000 && a.ok?.state.profile.sia === 10000, `관리자 들어올 때 1만 (${a.ok?.state.profile.coins}, ${a.ok?.state.profile.sia})`);
  const b = await act(u0, 'state', [false]);
  ok(b.ok?.state.profile.coins === 10000, '관리자 · 들어올 때가 아니면 그대로');
  await db.query('update public.profiles set is_admin = false where id = $1', [u0]);
}

// ---------- 기기 규칙과 단계마다 대조 ----------
const steps = JSON.parse(readFileSync(join(pgDir, 'nyang-expect.json'), 'utf8')) as { op: string; t: number; args: any[]; out: Row }[];
const u2 = await signUp('nyang2');
const who: Record<string, string> = { a: u1, b: u2, z: '00000000-0000-4000-8000-000000000000' };
for (const [i, k] of ['c', 'd', 'e', 'f', 'g'].entries()) who[k] = await signUp(`nyang${i + 3}`);
const letterOf = Object.fromEntries(Object.entries(who).map(([k, v]) => [v, k]));
const letters = (v: unknown): unknown =>
  Array.isArray(v) ? v.map(letters) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, k === 'userId' ? letterOf[x as string] ?? x : letters(x)])) : v;
const VCALL: Record<string, (a: any[]) => [string, unknown[]]> = {
  v_visit: (a) => ['select public.nyang_visit($1) r', [who[a[1]]]],
  v_praise: (a) => ['select public.nyang_praise($1) r', [who[a[1]]]],
  v_inbox: () => ['select public.nyang_praise_inbox() r', []],
  v_seen: (a) => ['select public.nyang_praise_seen($1) r', [a[1]]],
};
const fixSia = (st: Row) => {
  const p = { ...st.profile, siaGot: st.profile.siaDue + st.profile.siaPaid };
  delete p.siaDue;
  delete p.siaPaid;
  delete p.sia;
  return { profile: p, cats: st.cats, pots: st.pots, album: st.album };
};
let n = 0;
const kinds: Record<string, number> = {};
for (const step of steps) {
  await db.exec(`select set_config('nyang.now', '${step.t}', false)`);
  if (step.op === 'setlove') {
    await db.query('update public.nyang_cats set love = $1 where user_id = $2 and slot = $3', [step.args[1], u2, step.args[0]]);
    continue;
  }
  if (step.op === 'setitem') {
    await db.query('update public.nyang_profiles set items = items || jsonb_build_object($1::text, $2::int) where user_id = $3', [step.args[0], step.args[1], u2]);
    continue;
  }
  if (step.op === 'setcoins') {
    await db.query('update public.nyang_profiles set coins = $1 where user_id = $2', [step.args[0], u2]);
    continue;
  }
  if (step.op === 'setsia') {
    await db.query('update public.wallets set sia_coins = $1 where user_id = $2', [step.args[0], u2]);
    continue;
  }
  if (step.op === 'rank') {
    const e = step.out;
    const row = (await as(u2, 'select love, cats, care_days, extract(epoch from achieved_at)::bigint at, place, total from public.nyang_ranking where user_id = $1', [u2]))[0];
    // at 이 없는 줄(놓아주기 뒤)은 달성 시각을 맞춰 보지 않는다 — 자리를 옮긴 고양이는 제 love_at 을 이어 받는다
    ok(!!row && Number(row.love) === e.love && row.cats === e.cats && row.care_days === e.careDays && (e.at === undefined || Number(row.at) === e.at) && row.place === 1,
      `집사 랭킹 줄 ${JSON.stringify(row)} = 기대 ${JSON.stringify(e)} (love_at 은 nyang_commit 이 적는다)`);
    // 로그인 안 해도 읽기 · 고양이 없는 사람(nyang0 · nyang1)은 없음
    await db.exec('set role anon');
    const anonN = (await db.query('select count(*)::int n from public.nyang_ranking')).rows[0] as Row | undefined;
    await db.exec('reset role');
    ok(anonN?.n === 1, `집사 랭킹: 로그인 안 해도 읽기 · 고양이 없는 사람은 없음 (${anonN?.n}줄)`);
    continue;
  }
  if (step.op === 'v_adopt') {
    const [u, col, per, nm] = step.args;
    const r = await act(who[u], 'adopt', [col, per, nm]);
    ok(!r.error, `구경용 입양 ${u} ${nm} ${r.error ?? ''}`);
    continue;
  }
  if (step.op in VCALL) {
    n++;
    const [q, ps] = VCALL[step.op](step.args);
    const r = await call(who[step.args[0]], q, ps);
    const label = `${n}. ${step.op}(${step.args.join(', ')}) @${step.t}`;
    if ('error' in step.out) ok(r.error === step.out.error, `${label} → '${step.out.error}' (서버 ${r.error ?? '성공'})`);
    else if (r.error) ok(false, `${label} 서버 거절 '${r.error}'`);
    else ok(same(letters(r.ok), step.out), `${label} (새 길로 저장한 집을 구경)${same(letters(r.ok), step.out) ? "" : `
     서버 ${JSON.stringify(sortKeys(letters(r.ok)))}
     기대 ${JSON.stringify(sortKeys(step.out))}`}`);
    continue;
  }
  n++;
  const key = `${step.op}:${'error' in step.out ? step.out.error : 'ok'}`;
  kinds[key] = (kinds[key] ?? 0) + 1;
  const r = await act(u2, step.op, step.args);
  const label = `${n}. ${step.op}(${step.args.map((a) => (typeof a === 'object' ? JSON.stringify(a) : a)).join(', ')}) @${step.t}`;
  if ('error' in step.out) {
    ok(r.error === step.out.error, `${label} → '${step.out.error}' (새 길 ${r.error ?? '성공'})`);
    continue;
  }
  if (r.error) {
    ok(false, `${label} 새 길 거절 '${r.error}'`);
    continue;
  }
  const { state: es, ...erest } = step.out;
  const { state: gs, ...grest } = r.ok;
  ok(gs.now === step.t, `${label} 서버 시각`);
  delete gs.now;
  const st = same(fixSia(gs), fixSia(es));
  ok(st, `${label} 상태${st ? '' : `\n     서버 ${JSON.stringify(sortKeys(fixSia(gs)))}\n     기대 ${JSON.stringify(sortKeys(fixSia(es)))}`}`);
  const rs = same(grest, erest);
  ok(rs, `${label} 결과${rs ? '' : `\n     서버 ${JSON.stringify(grest)}\n     기대 ${JSON.stringify(erest)}`}`);
}
// 칭찬 표: 직접 쓰기 거절 · 내 줄(준 것 · 받은 것)만 읽기
ok(/permission denied/.test((await call(u1, 'insert into public.nyang_praises (from_user_id, to_user_id, day, at) values (auth.uid(), auth.uid(), 0, 0) returning 1 r', [])).error ?? ''), 'nyang_praises 직접 쓰기 거절');
{
  const seenRows = (await as(who.c, 'select count(*)::int r from public.nyang_praises'))[0].r;
  const allRows = ((await db.query('select count(*)::int n from public.nyang_praises where from_user_id = $1 or to_user_id = $1', [who.c])).rows[0] as Row).n;
  const total = ((await db.query('select count(*)::int n from public.nyang_praises')).rows[0] as Row).n;
  ok(seenRows === allRows && allRows > 0 && total > allRows, `nyang_praises 는 내 줄만 읽기 (${seenRows} = ${allRows}, 전체 ${total})`);
}
{
  // 놓아주기 (20261218014025): 자리를 옮긴 고양이는 제 love_at 을 이어 받고, 놓아준 고양이 줄은 없어진다
  const u = await signUp('nyangrel');
  await db.exec(`select set_config('nyang.now', '1795680000', false)`);
  await act(u, 'state', [true]);
  ok(!(await act(u, 'adopt', ['white', 'calm', '하나'])).error, '놓아주기 확인: 첫 입양');
  await db.query('update public.nyang_cats set love = $1 where user_id = $2 and slot = 1', [loveAtLv(4), u]);
  ok(!(await act(u, 'adopt', ['black', 'lazy', '둘'])).error, '놓아주기 확인: 둘째 입양');
  // calc_at = 놓아줄 시각 → 그때 친밀도가 오르지 않는다 (love_at 을 그대로 이어 받는지 본다)
  await db.query('update public.nyang_cats set love = 5000, love_at = 1700000000, calc_at = 1795680100 where user_id = $1 and slot = 2', [u]);
  await db.exec(`select set_config('nyang.now', '1795680100', false)`);
  const r = await act(u, 'release', [1]);
  const rows = (await db.query('select slot, name, love_at from public.nyang_cats where user_id = $1 order by slot', [u])).rows as Row[];
  ok(!r.error && rows.length === 1 && rows[0].slot === 1 && rows[0].name === '둘', `놓아준 고양이 줄은 지우고 둘째가 1번 자리로 (${JSON.stringify(rows)})`);
  ok(Number(rows[0]?.love_at) === 1700000000, `자리를 옮긴 고양이의 love_at 을 이어 받는다 (${rows[0]?.love_at})`);
  const pr = (await db.query('select release_day, released, keep_room, keep_top from public.nyang_profiles where user_id = $1', [u])).rows[0] as Row;
  ok(pr.released === 1 && pr.keep_room === 4 && pr.keep_top === 4 && pr.release_day >= 0, `놓아주기 칸 저장 ${JSON.stringify(pr)}`);
  ok((await act(u, 'release', [1])).error === 'released today', '같은 날 두 번째는 released today');
  ok(((await db.query('select sia_coins from public.wallets where user_id = $1', [u])).rows[0] as Row).sia_coins === 0, '놓아주기로 해피코인이 생기지 않는다');
  // 칸을 모르는 옛 규칙이 보낸 상태(releaseDay 등 없음)도 저장되고 저장된 값은 그대로
  const l = (await svc('select public.nyang_load($1) r', [u]))[0].r;
  const st = JSON.parse(JSON.stringify(l.state));
  for (const k of ['releaseDay', 'released', 'keepRoom', 'keepTop']) delete st.profile[k];
  await svc('select public.nyang_commit($1, $2, $3, $4::jsonb, 0, false) r', [u, l.version, l.state.now, JSON.stringify(st)]);
  const pr2 = (await db.query('select released, keep_room from public.nyang_profiles where user_id = $1', [u])).rows[0] as Row;
  ok(pr2.released === 1 && pr2.keep_room === 4, `옛 규칙의 상태로 저장해도 놓아주기 칸은 그대로 ${JSON.stringify(pr2)}`);
}
const logs = await db.query("select count(*)::int n from public.sia_coin_logs where user_id = $1 and game = 'nyang'", [u2]);
const spends = await db.query("select count(*)::int n from public.sia_coin_spends where user_id = $1 and game = 'nyang'", [u2]);
const pr = (await db.query('select p.sia_paid, p.sia_due, p.buy_seq from public.nyang_profiles p where p.user_id = $1', [u2])).rows[0] as Row;
ok((logs.rows[0] as Row).n === pr.sia_paid && pr.sia_paid > 0, `해피코인 받은 기록 ${(logs.rows[0] as Row).n}개 = 받은 수 ${pr.sia_paid} (못 받은 것 ${pr.sia_due})`);
ok((spends.rows[0] as Row).n === pr.buy_seq && pr.buy_seq > 0, `해피코인 쓴 기록 ${(spends.rows[0] as Row).n}개 = 산 수 ${pr.buy_seq}`);
console.log('단계 종류:', JSON.stringify(kinds));
console.log(`\n새 길 ${n}단계 대조 · 확인 ${checks}개 · ${fails ? `실패 ${fails}개` : '모두 통과'}`);
process.exit(fails ? 1 : 0);
