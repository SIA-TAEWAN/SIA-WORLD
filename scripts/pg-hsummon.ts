/**
 * *_hsummon.sql (엘리멘탈 소환사: 저장 · 해피코인 쓰기 · 탑 랭킹 · 주간 정산) 을 실제 Postgres(PGlite)에서 확인한다 (모든 마이그레이션을 올린 뒤).
 * 규칙은 실제 것(supabase/functions/_shared/hsummon)을 Edge Function hsummon-action 과 같은 순서로 돌린다: hsummon_load → runAction → hsummon_commit.
 *   - 닫힌 게임은 관리자만 · 기기(authenticated)는 두 함수와 표를 못 건드린다 · 버전이 다르면 'conflict'
 *   - 해피코인은 쓰기만: 모자라면 'no coins' 이고 상태도 저장되지 않는다, 산 만큼만 지갑에서 빠진다
 *   - 탑 최고 층 · 이번 주 오른 층이 랭킹에 (관리자 제외), 주간 정산은 한 번만 · 보상은 서버 우편 → 게임 우편으로 한 번만
 *   - 이벤트 (*_hsummon_events.sql): 기간 설정(관리자만) → 규칙, 쿠폰(한 번만 · 기간 · 전체 횟수 · 틀린 입력 제한 · 기기는 못 본다),
 *     늦은 정산(주마다 한 번) · 관리자 제외, 복귀 선물은 한 번만, SQL 에 옮겨 적은 숫자가 규칙(events.ts)과 같은지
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
import { EV, couponCode, openEnd, towerPrize } from '../supabase/functions/_shared/hsummon/events.ts';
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
  const r = runAction(before, action, args, { now, rnd, sia: Number(loaded.sia), inbox: loaded.inbox, ev: loaded.ev ?? null });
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

// ---------- 이벤트: SQL 에 옮겨 적은 숫자 = 규칙 ----------
{
  const cap = (await one('select public._hsummon_reward_cap() r')) as Record<string, number>, want = EV.coupon.cap as Record<string, number>;
  ok(Object.keys(cap).sort().join() === Object.keys(want).sort().join() && Object.keys(want).every((k) => cap[k] === want[k]), '보상 상한: SQL _hsummon_reward_cap = 규칙 EV.coupon.cap');
}
{
  const places = [1, 2, 3, 4, 10, 11];
  const sql = await Promise.all(places.map((p) => one('select public._hsummon_week_prize($1) r', [p])));
  ok(places.every((p, i) => Number(sql[i]) === towerPrize(p)), `탑 순위 다이아: SQL _hsummon_week_prize = 규칙 towerPrize (${sql.join(' · ')})`);
}

// ---------- 이벤트 기간: 관리자만 정하고, 규칙이 상태에 적는다 ----------
const iso = (ms: number) => new Date(ms).toISOString();
const nowMs = Number((await svc('select public.hsummon_load($1) r', [a])).now);
ok(JSON.stringify((await svc('select public.hsummon_load($1) r', [a])).ev) === JSON.stringify({ open: 0, pulls: [0, 0] }), '처음에는 모든 이벤트가 꺼져 있다');
r = await step(a, 'ping');
ok(r.state.evc.open === 0 && (() => { try { runAction(cleanState(r.state, nowMs), 'evOpen', [], { now: nowMs, rnd }); return false; } catch (e) { return (e as Error).message === 'ended'; } })(), '꺼져 있으면 오픈 출석을 받을 수 없다');
ok((await err(a, `select public.admin_hsummon_set_event('open', now()) r`)).includes('not admin'), '이벤트 기간: 관리자가 아니면 거절');
ok((await err(a, 'select public.admin_hsummon_events() r')).includes('not admin'), '이벤트 설정 보기도 관리자만');
ok((await err(boss, `select public.admin_hsummon_set_event('nope', now()) r`)).includes('bad value'), '모르는 이벤트 이름 거절');
ok((await err(boss, `select public.admin_hsummon_set_event('pulls', now(), now() - interval '1 day') r`)).includes('bad value'), '끝이 시작보다 앞이면 거절');
const openAt = nowMs - 3_600_000;
const setOpen = await as(boss, `select public.admin_hsummon_set_event('open', $1::timestamptz) r`, [iso(openAt)]);
ok(setOpen.open === openAt && (await as(boss, 'select public.admin_hsummon_events() r')).open === openAt, '관리자가 오픈 출석을 켠다 (ms 로 저장)');
r = await step(a, 'evOpen');
ok(r.state.evc.open === openAt && r.out.n === 1 && r.state.ev.open.n === 1, '켜지면 다음 동작부터 상태에 적히고 받을 수 있다');
{
  let msg = '';
  try { await step(a, 'evOpen'); } catch (e) { msg = (e as Error).message; }
  ok(msg === 'already' && (await svc('select public.hsummon_load($1) r', [a])).state.ev.open.n === 1, '같은 날 다시 보내면 already (저장도 안 된다)');
}
const pFrom = nowMs - 3_600_000, pTo = nowMs + 7 * 86_400_000;
await as(boss, `select public.admin_hsummon_set_event('pulls', $1::timestamptz, $2::timestamptz) r`, [iso(pFrom), iso(pTo)]);
await patch(a, (s) => { s.tc = 30; });
r = await step(a, 'pull', ['c', 10, true]);
r = await step(a, 'pull', ['c', 10, true]);
r = await step(a, 'pull', ['c', 10, true]);
ok(r.state.ev.pulls.n === 30 && r.state.ev.pulls.id === pFrom, '누적 뽑기: 기간 안의 뽑기를 서버 상태에서 센다');
r = await step(a, 'evPulls', [0]);
ok(r.state.ev.pulls.got.length === 1 && r.state.tc === EV.pulls.steps[0].r.tc, '30번 보상을 받는다');
{
  // 기기가 옛 상태(받기 전)로 다시 저장하려 해도 버전이 달라 conflict
  const stale = await svc('select public.hsummon_load($1) r', [a]);
  await step(a, 'ping');
  ok((await svcErr('select public.hsummon_commit($1, $2, $3, $4, $5) r', [a, stale.version, JSON.stringify(stale.state), 0, []])).includes('conflict'), '옛 버전으로는 저장되지 않는다 (동시에 두 번 받기 없음)');
}
await as(boss, `select public.admin_hsummon_set_event('open', null) r`);
await as(boss, `select public.admin_hsummon_set_event('pulls', null) r`);
ok(JSON.stringify(await as(boss, 'select public.admin_hsummon_events() r')) === JSON.stringify({ open: 0, pulls: [0, 0] }), '끄면 0 으로 돌아간다');

// ---------- 쿠폰 ----------
const far = iso(nowMs + 30 * 86_400_000);
for (const q of [`select public.hsummon_coupon_redeem('${a}', 'HAPPY-TEST') r`, 'select count(*) r from public.hsummon_coupons', 'select count(*) r from public.hsummon_coupon_uses', 'select count(*) r from public.hsummon_coupon_tries']) {
  ok(/permission denied/.test(await err(a, q)), `기기는 못 부른다 · 못 읽는다: ${q.slice(0, 52)}`);
}
ok((await err(a, `select public.admin_hsummon_coupon('HAPPY-TEST', '테스트', '{"dia": 10}'::jsonb, $1::timestamptz) r`, [far])).includes('not admin'), '쿠폰 만들기: 관리자가 아니면 거절');
ok((await err(a, 'select public.admin_hsummon_coupons() r')).includes('not admin'), '쿠폰 목록도 관리자만');
for (const [why, code, reward, exp, want] of [
  ['짧은 글자', 'AB', '{"dia": 10}', far, 'bad code'], ['이상한 글자', 'A B;--', '{"dia": 10}', far, 'bad code'],
  ['모르는 칸', 'HAPPY-X1', '{"sia": 10}', far, 'bad reward'], ['상한 초과', 'HAPPY-X2', `{"dia": ${EV.coupon.cap.dia + 1}}`, far, 'bad reward'],
  ['음수', 'HAPPY-X3', '{"dia": -1}', far, 'bad reward'], ['소수', 'HAPPY-X4', '{"tc": 1.5}', far, 'bad reward'], ['빈 보상', 'HAPPY-X5', '{}', far, 'bad reward'],
  ['캐릭터를 주는 보상', 'HAPPY-X6', '{"chars": ["b_sky"]}', far, 'bad reward'], ['지난 만료', 'HAPPY-X7', '{"dia": 10}', iso(nowMs - 1000), 'bad expiry'],
] as const) {
  ok((await err(boss, 'select public.admin_hsummon_coupon($1, $2, $3::jsonb, $4::timestamptz) r', [code, '테스트', reward, exp])).includes(want), `쿠폰 만들기 거절: ${why} → ${want}`);
}
const made = await as(boss, 'select public.admin_hsummon_coupon($1, $2, $3::jsonb, $4::timestamptz) r', [' happy-test ', '테스트 쿠폰', '{"dia": 100, "tc": 3, "pick": 1}', far]);
ok(made.code === 'HAPPY-TEST', '관리자가 쿠폰을 만든다 (대문자로)');
ok((await err(boss, 'select public.admin_hsummon_coupon($1, $2, $3::jsonb, $4::timestamptz) r', ['HAPPY-TEST', '또', '{"dia": 1}', far])).includes('coupon exists'), '같은 글자로 또 만들 수 없다');
ok((await svcErr(`insert into public.hsummon_coupons (code, title, reward, expires_at) values ('HAND-MADE', '손으로', '{"dia": 999999}'::jsonb, now() + interval '1 day')`)).includes('violates check'), '손으로 넣는 줄도 보상 상한을 넘으면 막힌다 (표의 check)');
ok((await svcErr(`insert into public.hsummon_coupons (code, title, reward, expires_at) values ('lower', '손으로', '{"dia": 1}'::jsonb, now() + interval '1 day')`)).includes('violates check'), '손으로 넣는 줄도 글자 꼴을 지켜야 한다');
const use = (u: string, code: string) => svc('select public.hsummon_coupon_redeem($1, $2) r', [u, code]);
const grants = async (u: string, kind = 'coupon') => Number(await one('select count(*)::int r from public.hsummon_grants where user_id = $1 and kind = $2', [u, kind]));
// 틀린 입력 5번 → 잠깐 막힘 (맞는 글자도)
{
  const tries: string[] = [];
  for (const c of ['NOPE-1', 'NOPE-2', "x' or 1=1 --", '', 'NOPE-5']) tries.push((await use(a, c)).error);
  ok(tries.every((e) => e === 'bad coupon'), '없는 쿠폰 · 이상한 글자: bad coupon');
  ok((await use(a, 'HAPPY-TEST')).error === 'coupon wait' && (await grants(a)) === 0, '5번 틀리면 맞는 글자도 잠시 막힌다 (coupon wait) · 아무것도 주지 않는다');
  ok((await use(b, 'HAPPY-TEST')).ok === true, '다른 사람은 그대로 쓸 수 있다 (계정마다 센다)');
  await db.exec(`update public.hsummon_coupon_tries set at = at - interval '11 minutes'`);
}
const u1 = await use(a, 'happy-test ');
ok(u1.ok === true && u1.title === '테스트 쿠폰', '10분 뒤에는 다시 된다 · 소문자 · 빈칸도 같은 쿠폰');
ok((await use(a, 'HAPPY-TEST')).error === 'coupon used' && (await use(a, 'HAPPY-TEST')).error === 'coupon used' && (await grants(a)) === 1, '같은 계정은 한 번만 (coupon used) · 서버 우편도 한 통');
ok(Number(await one(`select used r from public.hsummon_coupons where code = 'HAPPY-TEST'`)) === 2, '쓴 횟수 2 (두 사람)');
{
  const inbox = (await svc('select public.hsummon_load($1) r', [a])).inbox;
  ok(inbox.length === 1 && inbox[0].reward.dia === 100 && inbox[0].reward.pick === 1, '다음 읽기에 쿠폰 우편이 온다 (보상은 서버의 표에서)');
  r = await step(a, 'coupon', ['HAPPY-TEST']);
  ok(r.state.mail.some((m) => m.t === '테스트 쿠폰' && m.r.dia === 100 && m.r.tc === 3 && m.r.pick === 1), '규칙이 게임 우편에 넣는다');
  ok((await svc('select public.hsummon_load($1) r', [a])).inbox.length === 0, '한 번만 (delivered)');
  const before = r.state;
  r = await step(a, 'mailAll');
  ok(r.state.dia === before.dia + 100 && r.state.tc === before.tc + 3 && r.state.pickC === before.pickC + 1 && r.state.mail.length === 0, '우편을 받으면 다이아 · 뽑기권 · 전설 선택권이 들어온다');
  r = await step(a, 'coupon', ['HAPPY-TEST']);
  ok(r.state.mail.length === 0 && r.state.dia === before.dia + 100, '쿠폰 동작을 다시 보내도 더 오지 않는다');
}
// 전체 횟수 · 시작 전 · 만료 · 끄기
await as(boss, 'select public.admin_hsummon_coupon($1, $2, $3::jsonb, $4::timestamptz, 1) r', ['ONE-ONLY', '선착순', '{"dia": 10}', far]);
ok((await use(a, 'ONE-ONLY')).ok === true && (await use(b, 'ONE-ONLY')).error === 'coupon ended' && (await grants(b)) === 1, '전체 1번짜리: 두 번째 사람은 coupon ended');
await as(boss, 'select public.admin_hsummon_coupon($1, $2, $3::jsonb, $4::timestamptz, null, $5::timestamptz) r', ['NOT-YET', '예약', '{"dia": 10}', far, iso(nowMs + 86_400_000)]);
ok((await use(b, 'NOT-YET')).error === 'bad coupon', '아직 시작 전인 쿠폰은 없는 것과 같다');
await as(boss, 'select public.admin_hsummon_coupon($1, $2, $3::jsonb, $4::timestamptz) r', ['GONE-SOON', '곧 끝', '{"dia": 10}', far]);
await db.exec(`update public.hsummon_coupons set starts_at = now() - interval '2 days', expires_at = now() - interval '1 second' where code = 'GONE-SOON'`);
ok((await use(b, 'GONE-SOON')).error === 'coupon expired', '기간이 지난 쿠폰: coupon expired');
ok((await err(a, `select public.admin_hsummon_coupon_off('HAPPY-TEST') r`)).includes('not admin'), '쿠폰 끄기도 관리자만');
const c3 = await signUp('hsumc');
await svc('select public.hsummon_load($1) r', [c3]);
const offList = await as(boss, `select public.admin_hsummon_coupon_off('HAPPY-TEST') r`);
ok(offList.some((c: Row) => c.code === 'HAPPY-TEST' && c.used === 2) && (await use(c3, 'HAPPY-TEST')).error === 'coupon expired', '관리자가 끄면 바로 만료 (목록에 쓴 횟수가 보인다)');
ok((await db.query(`select 1 from public.hsummon_grants where kind = 'coupon' group by user_id, ref having count(*) > 1`)).rows.length === 0, '쿠폰 우편은 사람 · 쿠폰마다 하나뿐');
ok((await svcErr(`insert into public.hsummon_grants (user_id, kind, ref, title, reward) values ($1, 'coupon', 'HAPPY-TEST', 'x', '{"dia": 1}'::jsonb)`, [a])).includes('duplicate'), '같은 쿠폰 우편을 손으로 또 넣어도 막힌다 (unique)');
await db.exec(`update public.app_settings set value = 'false'::jsonb where key = 'game_open:hsummon'`);
ok((await svcErr('select public.hsummon_coupon_redeem($1, $2) r', [a, 'ONE-ONLY'])).includes('game closed'), '닫힌 게임에서는 쿠폰도 못 쓴다');
await db.exec(`update public.app_settings set value = 'true'::jsonb where key = 'game_open:hsummon'`);

// ---------- 탑 주간 정산: 늦게 돌아도 주마다 한 번, 관리자 제외 ----------
ok(Number(await one(`select count(*)::int r from public.hsummon_grants where user_id = $1`, [boss])) === 0, '관리자는 순위 보상을 받지 않는다 (가장 많이 올랐어도)');
{
  const cur = Number(await one('select public._hsummon_week(now()) r'));
  // 정산이 두 주 밀렸다: a 는 3주 전에, b 는 2주 전에 올랐고 관리자도 올랐다
  await db.query('update public.hsummon_profiles set week = $2, week_gain = 4, week_at = now(), pweek = 0, pweek_gain = 0 where user_id = $1', [a, cur - 3]);
  await db.query('update public.hsummon_profiles set week = $2, week_gain = 2, week_at = now(), pweek = $3, pweek_gain = 6, pweek_at = now() where user_id = $1', [b, cur - 2, cur - 3]);
  await db.query('update public.hsummon_profiles set week = $2, week_gain = 99, week_at = now() where user_id = $1', [boss, cur - 2]);
  ok(Number(await one('select public._hsummon_settle_due() r')) === 3, '밀린 두 주를 한꺼번에 정산 (3통: 3주 전 2명 + 2주 전 1명)');
  const late = (await db.query(`select g.week, g.place, g.dia, p.nickname from public.hsummon_grants g join public.profiles p on p.id = g.user_id where g.kind = 'tower' and g.week in ($1, $2) order by g.week, g.place`, [cur - 3, cur - 2])).rows as Row[];
  ok(late.length === 3 && late[0].nickname === 'hsumb' && late[0].dia === 100 && late[1].nickname === 'hsuma' && late[1].dia === 70 && late[2].nickname === 'hsumb' && late[2].week === cur - 2 && late[2].dia === 100, '주마다 따로 순위를 낸다 (앞에 활동한 주의 기록 pweek 도 본다)');
  ok(Number(await one('select public._hsummon_settle_due() r')) === 0 && Number(await one('select public._hsummon_settle_due() r')) === 0, '다시 돌려도 더 주지 않는다');
  ok(Number(await one(`select count(*)::int r from public.hsummon_grants where user_id = $1`, [boss])) === 0, '늦은 정산에서도 관리자는 뺀다');
  await db.query('update public.hsummon_profiles set week = $2, week_gain = 9 where user_id = $1', [a, cur - 20]);
  ok(Number(await one('select public._hsummon_settle_due() r')) === 0, '너무 오래된 주(8주 넘음)는 정산하지 않는다');
  ok((await db.query('select 1 from public.hsummon_grants where kind = $1 group by user_id, week having count(*) > 1', ['tower'])).rows.length === 0, '순위 우편은 사람 · 주마다 하나뿐');
  r = await step(b, 'ping');
  ok(r.state.mail.filter((m) => /주간 1위/.test(m.t)).length === 2 && (await svc('select public.hsummon_load($1) r', [b])).inbox.length === 0, '밀린 순위 우편 두 통이 게임 우편함에 한 번씩 들어온다');
}

// ---------- 복귀 선물: 서버 시각으로, 한 번만 ----------
{
  const t = Number((await svc('select public.hsummon_load($1) r', [a])).now);
  r = await step(a, 'ping', [], t + 8 * 86_400_000);
  const gifts = (s: HsState) => s.mail.filter((m) => m.t === '돌아온 모험가 선물').length;
  ok(gifts(r.state) === 1 && r.state.mail.some((m) => m.r.dia === EV.back.r.dia && m.r.tc === EV.back.r.tc), '8일 쉬다 오면 복귀 선물 한 통');
  r = await step(a, 'ping', [], t + 8 * 86_400_000 + 1000);
  r = await step(a, 'ping', [], t + 17 * 86_400_000);
  ok(gifts(r.state) === 1, '다시 불러도 · 곧 또 쉬다 와도 한 통뿐 (30일 안)');
  r = await step(a, 'ping');
  ok(gifts(r.state) === 1 && r.state.at >= t + 17 * 86_400_000, '시각이 앞으로 돌아가도 더 주지 않는다 (마지막 시각은 뒤로 가지 않는다)');
}

// ---------- 운영자 화면 (shared/hsummon-admin.js): 옮겨 적은 숫자 · 관리자가 아닌 호출 ----------
{
  const ui = await import('../shared/hsummon-admin.js');
  const cap = (await one('select public._hsummon_reward_cap() r')) as Record<string, number>, mine = ui.HS_ADMIN.cap as Record<string, number>;
  ok(Object.keys(cap).sort().join() === Object.keys(mine).sort().join() && Object.keys(cap).every((k) => cap[k] === mine[k]) && Object.keys(cap).every((k) => typeof ui.REWARD_NAMES[k] === 'string'),
    '운영자 화면의 보상 칸 · 상한 = SQL _hsummon_reward_cap');
  ok(ui.HS_ADMIN.openDays === EV.open.days && ui.HS_ADMIN.graceDays === EV.pulls.graceDays && ui.HS_ADMIN.codeMin === EV.coupon.minLen && ui.HS_ADMIN.codeMax === EV.coupon.maxLen,
    '운영자 화면의 기간 · 쿠폰 글자 길이 = 규칙 EV');
  const starts = [Date.UTC(2027, 0, 3, 20, 0), Date.UTC(2027, 0, 3, 19, 59), Date.UTC(2027, 0, 4, 3, 30), Date.UTC(2027, 5, 30, 14, 59, 59)];
  ok(starts.every((t) => ui.openEndOf(t) === openEnd({ open: t, pulls: [0, 0] })) && ui.openEndOf(0) === 0, '운영자 화면이 보여 주는 오픈 출석 끝 = 규칙 openEnd');
  ok(ui.nextFiveKst(Date.UTC(2027, 0, 3, 19, 59)) === Date.UTC(2027, 0, 3, 20, 0) && ui.nextFiveKst(Date.UTC(2027, 0, 3, 20, 0)) === Date.UTC(2027, 0, 4, 20, 0)
    && ui.kstInput(Date.UTC(2027, 0, 3, 20, 0)) === '2027-01-04T05:00' && ui.kstParse('2027-01-04T05:00') === Date.UTC(2027, 0, 3, 20, 0), '운영자 화면의 시각은 한국 시간 (다음 새벽 5시)');
  const code = ui.randomCode();
  ok(/^[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(code) && couponCode(code) === code && ui.randomCode() !== code, '무작위 쿠폰 글자: 12자 + 줄표, 규칙이 받는 꼴');
  // 화면이 보내는 그대로 (이름 붙인 인자, 없는 것은 null) 서버가 받는다
  const farIso = new Date(Date.now() + 30 * 86_400_000).toISOString();
  const viaUi = await as(boss, 'select public.admin_hsummon_coupon(p_code => $1, p_title => $2, p_reward => $3::jsonb, p_expires => $4::timestamptz, p_max_uses => $5, p_starts => $6::timestamptz) r',
    [code, '운영자 화면', JSON.stringify({ dia: mine.dia, pick: mine.pick }), farIso, null, null]);
  ok(viaUi.code === code && (await as(boss, 'select public.admin_hsummon_coupons() r')).some((c: Row) => c.code === code && c.used === 0 && c.maxUses === null), '운영자 화면이 보내는 꼴로 쿠폰이 만들어진다');
  ok((await err(boss, 'select public.admin_hsummon_set_event(p_key => $1, p_from => $2::timestamptz, p_to => $3::timestamptz) r', ['open', null, null])) === '', '끄기는 (key, null, null) 로');
  // 로그인하지 않은 호출 (anon) · 로그인 정보가 없는 호출 · 관리자가 아닌 호출은 다섯 함수 모두 거절
  const calls = ['admin_hsummon_events()', "admin_hsummon_set_event('open', now())", 'admin_hsummon_coupons()',
    "admin_hsummon_coupon('ANON-TEST-0001', 'x', '{\"dia\": 1}'::jsonb, now() + interval '1 day')", `admin_hsummon_coupon_off('${code}')`];
  const bare = async (role: string, sql: string): Promise<string> => {
    await db.exec(`reset role; select set_config('request.jwt.claim.sub', '', false); set role ${role}`);
    try { await db.query(sql); return ''; } catch (e) { return (e as Error).message; } finally { await db.exec('reset role'); }
  };
  let denied = 0, needLogin = 0, notAdmin = 0;
  for (const c of calls) {
    if ((await bare('anon', `select public.${c} r`)).includes('permission denied')) denied++;
    if ((await bare('authenticated', `select public.${c} r`)).includes('need login')) needLogin++;
    if ((await err(a, `select public.${c} r`)).includes('not admin')) notAdmin++;
  }
  ok(denied === calls.length, `로그인하지 않으면(anon) 운영자 함수 ${calls.length}개 모두 권한 없음 (${denied})`);
  ok(needLogin === calls.length && notAdmin === calls.length, `로그인 정보가 없으면 need login, 관리자가 아니면 not admin (${needLogin} · ${notAdmin})`);
  ok(Number(await one("select count(*)::int r from public.hsummon_coupons where code = 'ANON-TEST-0001'")) === 0
    && (await as(boss, 'select public.admin_hsummon_coupons() r')).some((c: Row) => c.code === code && Date.parse(c.expiresAt) > Date.now()), '거절된 호출은 아무것도 바꾸지 않는다');
}

// ---------- 캐릭터 삭제 ----------
await db.query('delete from public.profiles where id = $1', [b]);
ok(Number(await one('select count(*)::int r from public.hsummon_profiles where user_id = $1', [b])) === 0 && Number(await one('select count(*)::int r from public.hsummon_grants where user_id = $1', [b])) === 0, '프로필을 지우면 같이 지워진다');
ok(Number(await one('select count(*)::int r from public.hsummon_coupon_uses where user_id = $1', [b])) === 0 && Number(await one('select count(*)::int r from public.hsummon_coupon_tries where user_id = $1', [b])) === 0, '쿠폰 기록도 같이 지워진다');

console.log(`\n${checks - fails}/${checks} 통과`);
process.exit(fails ? 1 : 0);
