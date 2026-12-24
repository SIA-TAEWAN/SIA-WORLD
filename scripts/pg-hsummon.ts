/**
 * *_hsummon.sql (해피소환사: 저장 · 해피코인 쓰기 · 탑 랭킹 · 주간 정산) 을 실제 Postgres(PGlite)에서 확인한다 (모든 마이그레이션을 올린 뒤).
 * 규칙은 실제 것(supabase/functions/_shared/hsummon)을 Edge Function hsummon-action 과 같은 순서로 돌린다: hsummon_load → runAction → hsummon_commit.
 *   - 닫힌 게임은 관리자만 · 기기(authenticated)는 두 함수와 표를 못 건드린다 · 버전이 다르면 'conflict'
 *   - 해피코인은 쓰기만: 모자라면 'no coins' 이고 상태도 저장되지 않는다, 산 만큼만 지갑에서 빠진다
 *   - 탑 최고 층 · 이번 주 오른 층이 랭킹에 (관리자 제외), 주간 정산은 한 번만 · 보상은 서버 우편 → 게임 우편으로 한 번만
 *
 *   node --experimental-strip-types scripts/pg-hsummon.ts <pg 폴더> [마이그레이션 폴더]
 *   <pg 폴더> = @electric-sql/pglite ≥ 0.4 를 설치한 폴더 (npm i @electric-sql/pglite@0.4)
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
let checks = 0;
const ok = (cond: boolean, msg: string) => {
  checks++;
  console.log(`${cond ? 'OK  ' : 'FAIL'} ${msg}`);
  if (!cond) fails++;
};
const signUp = async (login: string): Promise<string> =>
  (await db.query('insert into auth.users (email, raw_user_meta_data) values ($1, $2) returning id', [`${login}@sia-world.local`, { nickname: login }])).rows[0].id;
/** uid 로 부른 결과 첫 줄의 r */
async function as(uid: string, sql: string, params: unknown[] = []): Promise<any> {
  await db.exec(`reset role; select set_config('request.jwt.claim.sub', '${uid}', false); set role authenticated`);
  try {
    return ((await db.query(sql, params)).rows as Row[])[0]?.r;
  } finally {
    await db.exec('reset role');
  }
}
/** 오류 글자 (오류가 없으면 '') */
async function err(uid: string, sql: string, params: unknown[] = []): Promise<string> {
  try { await as(uid, sql, params); return ''; } catch (e) { return (e as Error).message; }
}
const one = async (sql: string, params: unknown[] = []): Promise<any> => ((await db.query(sql, params)).rows as Row[])[0]?.r;


import { K, weekOf, dayOf } from '../supabase/functions/_shared/hsummon/data.ts';
import { autoPlay } from '../supabase/functions/_shared/hsummon/battle.ts';
import { cleanState, fightOf, newState, runAction, type ActionId, type HsState } from '../supabase/functions/_shared/hsummon/rules.ts';

/** service_role 로 부른다 (Edge Function 처럼) */
async function svc(sql: string, params: unknown[] = []): Promise<any> {
  await db.exec('reset role; set role service_role');
  try {
    return ((await db.query(sql, params)).rows as Row[])[0]?.r;
  } finally {
    await db.exec('reset role');
  }
}
const svcErr = (sql: string, params: unknown[] = []) => svc(sql, params).then(() => '', (e) => (e as Error).message);
const coins = async (u: string) => Number(await one('select sia_coins r from public.wallets where user_id = $1', [u]));
let seed = 12345;
const rnd = (): number => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed; };
/** hsummon-action 과 같은 한 번: 읽기 → 규칙 → 저장 */
async function step(u: string, action: ActionId, args: unknown[] = [], at?: number): Promise<{ state: HsState; out: Record<string, unknown>; sia: number; version: number }> {
  const loaded = await svc('select public.hsummon_load($1) r', [u]);
  const now = at ?? Number(loaded.now);
  const before = loaded.state ? cleanState(loaded.state, now) : newState(now);
  const r = runAction(before, action, args, { now, rnd, sia: Number(loaded.sia), inbox: loaded.inbox });
  const saved = await svc('select public.hsummon_commit($1, $2, $3, $4, $5) r', [u, loaded.version, JSON.stringify(r.state), r.spend, r.took]);
  return { state: r.state, out: r.out, sia: saved.sia, version: saved.version };
}
/** 상태를 손으로 고쳐 저장 (탑을 여는 등 준비용) */
async function patch(u: string, f: (s: HsState) => void): Promise<void> {
  const loaded = await svc('select public.hsummon_load($1) r', [u]);
  const s = cleanState(loaded.state, Number(loaded.now));
  f(s);
  await svc('select public.hsummon_commit($1, $2, $3, $4, $5) r', [u, loaded.version, JSON.stringify(s), 0, []]);
}

const a = await signUp('hsuma');
const b = await signUp('hsumb');
const boss = await signUp('hsumboss');
await db.query('update public.profiles set is_admin = true where id = $1', [boss]);

// ---------- 닫힌 게임 ----------
ok((await svcErr('select public.hsummon_load($1) r', [a])).includes('game closed'), '닫힌 게임: 거절');
ok((await svc('select public.hsummon_load($1) r', [boss])).version === 0, '닫혀 있어도 관리자는 된다');
await db.exec(`update public.app_settings set value = 'true'::jsonb where key = 'game_open:hsummon'`);

// ---------- 권한 ----------
for (const q of [`select public.hsummon_load('${a}') r`, `select public.hsummon_commit('${a}', 0, '{}'::jsonb, 0, '{}') r`, 'select count(*) r from public.hsummon_profiles', 'select count(*) r from public.hsummon_grants', 'select public._hsummon_settle_due() r']) {
  ok(/permission denied/.test(await err(a, q)), `기기는 못 부른다: ${q.slice(0, 44)}`);
}

// ---------- 저장 · 버전 ----------
const first = await svc('select public.hsummon_load($1) r', [a]);
ok(first.state === null && first.version === 0 && Number.isSafeInteger(Number(first.now)) && Array.isArray(first.inbox), '처음: 상태 없음 · 버전 0 · 서버 시각 · 빈 우편');
ok(Number(await one('select public._hsummon_week(now()) r')) === weekOf(dayOf(Number(first.now))), 'SQL 의 주 번호 = 규칙의 weekOf(dayOf)');
let r = await step(a, 'starter', ['k_fire']);
ok(r.version === 1 && r.state.starter === 'k_fire' && r.state.chars.length === 1, '첫 저장: 기사 고르기');
const old = await svc('select public.hsummon_load($1) r', [a]);
r = await step(a, 'free10');
ok((r.out.pulls as unknown[]).length === 10 && r.state.chars.length >= 10, '무료 10번 뽑기');
ok((await svcErr('select public.hsummon_commit($1, $2, $3, $4, $5) r', [a, old.version, JSON.stringify(old.state), 0, []])).includes('conflict'), '그사이 저장됐으면 conflict');
ok((await svcErr('select public.hsummon_commit($1, $2, $3, $4, $5) r', [a, r.version, null, 0, []])).includes('bad state'), '빈 상태 거절');

// ---------- 해피코인: 쓰기만 ----------
const c0 = await coins(a);
const noCoin = await svc('select public.hsummon_load($1) r', [a]);
{
  const s = cleanState(noCoin.state, Number(noCoin.now));
  const rr = runAction(s, 'buyDia', [0], { now: Number(noCoin.now), rnd }); // 규칙이 잔액을 모르는 척 통과시켜도
  ok(c0 >= K.diaPacks[0][0] || (await svcErr('select public.hsummon_commit($1, $2, $3, $4, $5) r', [a, noCoin.version, JSON.stringify(rr.state), rr.spend, []])).includes('no coins'), '해피코인이 모자라면 no coins (SQL 이 막는다)');
  ok(c0 >= K.diaPacks[0][0] || Number((await svc('select public.hsummon_load($1) r', [a])).version) === Number(noCoin.version), '모자라면 상태도 저장되지 않는다');
}
await db.query('update public.wallets set sia_coins = 500 where user_id = $1', [a]);
const d0 = r.state.dia;
r = await step(a, 'buyDia', [1]);
ok(r.state.dia === d0 + K.diaPacks[1][1] && (await coins(a)) === 500 - K.diaPacks[1][0] && r.sia === 500 - K.diaPacks[1][0], `다이아 ${K.diaPacks[1][1]} 사기: 해피코인 ${K.diaPacks[1][0]} 빠짐`);
r = await step(a, 'buyPkg');
ok((await coins(a)) === 500 - K.diaPacks[1][0] - K.pkgFirst.coin, '꾸러미: 값만큼 빠짐');
ok(Number(await one(`select count(*)::int r from public.sia_coin_spends where user_id = $1 and game = 'hsummon'`, [a])) === 2, '쓴 기록(sia_coin_spends) 2줄');
ok(Number(await one('select count(*)::int r from public.sia_coin_logs where user_id = $1', [a])) === 0, '판 기록(sia_coin_logs)에는 남지 않는다 (해피코인을 주지 않는다)');
ok((await svcErr('select public.hsummon_commit($1, $2, $3, $4, $5) r', [a, r.version, JSON.stringify(r.state), 5000, []])).includes('bad state'), '터무니없는 값은 거절');

// ---------- 전투: 시작 → 입력 기록 → 다시 돌려 확인 ----------
r = await step(a, 'start', ['stage', 0]);
ok(!!r.state.run && r.state.run.k === 'stage', '전투 시작: 씨앗과 팀이 저장된다');
{
  const run = r.state.run!;
  const f = fightOf(run);
  const play = autoPlay(run.my, f.waves, run.seed, { rule: f.rule });
  const bad = await step(b, 'starter', ['k_water']);
  ok(bad.state.starter === 'k_water', '다른 사람도 시작');
  r = await step(a, 'finish', [play.inputs]);
  ok(r.out.win === play.result.win && !r.out.bad && r.state.run === null, `기록을 다시 돌려 같은 결과 (승리 ${play.result.win})`);
  ok(!play.result.win || r.state.stars[0] > 0, '이기면 별이 남는다');
  await step(a, 'start', ['stage', 0]);
  r = await step(a, 'finish', [[[2, -1], [9, 9]]]);
  ok(r.out.bad === true && r.state.run === null, '맞지 않는 기록은 그 판만 버린다');
}

// ---------- 탑 랭킹 · 주간 ----------
const lift = (best: number, base: number) => (s: HsState) => { s.tower.best = best; s.tower.base = base; s.tower.team = ['k_fire:1']; s.tower.tried = 1; };
await patch(a, lift(7, 2));
await patch(b, lift(9, 8));
await step(boss, 'starter', ['k_earth']);
await patch(boss, lift(50, 0));
const rank = (await db.query('select nickname, floor, place, total from public.hsummon_ranking order by place')).rows as Row[];
ok(rank.length === 2 && rank[0].nickname === 'hsumb' && rank[0].floor === 9 && rank[1].floor === 7, '탑 랭킹: 최고 층 순, 관리자 제외');
const wr = (await db.query('select nickname, gain, place from public.hsummon_week_ranking order by place')).rows as Row[];
ok(wr.length === 2 && wr[0].nickname === 'hsuma' && wr[0].gain === 5 && wr[1].gain === 1, '이번 주 순위: 새로 오른 층수 순');
await patch(a, lift(3, 2));
ok(Number(await one('select best_floor r from public.hsummon_profiles where user_id = $1', [a])) === 7, '최고 층은 내려가지 않는다');
ok((await as(a, 'select count(*)::int r from public.hsummon_ranking')) === 2, '랭킹은 기기도 읽는다');

// 지난주로 옮기고 정산
await db.exec('update public.hsummon_profiles set week = week - 1');
ok(Number(await one('select public._hsummon_settle_due() r')) === 2, '주간 정산: 2명');
ok(Number(await one('select public._hsummon_settle_due() r')) === 0, '두 번 정산하지 않는다');
const gr = (await db.query('select place, dia from public.hsummon_grants order by place')).rows as Row[];
ok(gr.length === 2 && gr[0].dia === 100 && gr[1].dia === 70, '1 · 2등 다이아 100 · 70 (관리자 없음)');
const before = await svc('select public.hsummon_load($1) r', [a]);
ok(before.inbox.length === 1 && before.inbox[0].dia === 100, '다음 읽기에 서버 우편이 온다');
r = await step(a, 'ping');
ok(r.state.mail.some((m) => m.r.dia === 100), '규칙이 게임 우편에 넣는다');
ok((await svc('select public.hsummon_load($1) r', [a])).inbox.length === 0, '한 번만 (delivered)');
const dia0 = r.state.dia;
r = await step(a, 'mailAll');
ok(r.state.dia >= dia0 + 100 && r.state.mail.length === 0, '우편을 받으면 다이아가 들어온다');

// ---------- 캐릭터 삭제 ----------
await db.query('delete from public.profiles where id = $1', [b]);
ok(Number(await one('select count(*)::int r from public.hsummon_profiles where user_id = $1', [b])) === 0 && Number(await one('select count(*)::int r from public.hsummon_grants where user_id = $1', [b])) === 0, '프로필을 지우면 같이 지워진다');

console.log(`\n${checks - fails}/${checks} 통과`);
process.exit(fails ? 1 : 0);
