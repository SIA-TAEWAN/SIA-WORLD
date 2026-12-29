/**
 * *_hsummon.sql (엘리멘탈 소환사: 저장 · 해피코인 쓰기 · 탑 랭킹 · 주간 정산) 을 실제 Postgres(PGlite)에서 확인한다 (모든 마이그레이션을 올린 뒤).
 * 규칙은 실제 것(supabase/functions/_shared/hsummon)을 Edge Function hsummon-action 과 같은 순서로 돌린다: hsummon_load → runAction → hsummon_commit.
 *   - 닫힌 게임은 관리자만 · 기기(authenticated)는 두 함수와 표를 못 건드린다 · 버전이 다르면 'conflict'
 *   - 해피코인은 쓰기만: 모자라면 'no coins' 이고 상태도 저장되지 않는다, 산 만큼만 지갑에서 빠진다
 *   - 탑 최고 층 · 이번 주 오른 층이 랭킹에 (관리자 제외), 주간 정산은 한 번만 · 보상은 서버 우편 → 게임 우편으로 한 번만
 *   - 이벤트 (*_hsummon_events.sql): 기간 설정(관리자만) → 규칙, 쿠폰(한 번만 · 기간 · 전체 횟수 · 틀린 입력 제한 · 기기는 못 본다),
 *     늦은 정산(주마다 한 번) · 관리자 제외, 복귀 선물은 한 번만, SQL 에 옮겨 적은 숫자가 규칙(events.ts)과 같은지
 *   - 기간 한정 픽업 (*_hsummon_pickup.sql): 관리자만 켜고 끈다 (로그인하지 않은 호출 · 관리자가 아닌 호출 · service_role 거절), 글자 꼴 · 기간(끝 > 시작 · 끝 > 지금 ·
 *     최대 60일 = EV.pick.maxDays) 검사, 다른 칸(open · pulls)과 서로 건드리지 않는다, 규칙이 그 기간에만 쓴다 (올릴 수 없는 캐릭터는 규칙이 버린다),
 *     화면이 본 픽업과 다르면 뽑히지 않는다
 *   - 아레나 (*_hsummon_arena.sql): 기기는 표 · 함수를 못 건드린다, 상대 후보에는 공개 스냅숏만, 점수는 한 판의 결과로만 바뀐다 (상태를 고쳐도 · 같은 결과를
 *     두 번 보내도 · 범위 밖의 값을 보내도 안 된다), 방어로 잃는 점수의 하루 상한, 순위(관리자 제외), 주간 정산은 한 번만 · 우편으로, 켜기 · 끄기는 관리자만
 *   - 주간 보스 순위 (*_hsummon_wboss_rank.sql): 서버가 저장한 점수만 올라간다, 관리자 제외, 정산은 두 번 돌려도 한 번만, 옛 hsummon_commit_ar 도 그대로 된다
 *   - 도우미 (*_hsummon_helper.sql): 후보에 계정 번호가 없다 · 차단 · 관리자 제외, 하루 3번 (표가 한 번 더 막는다), 빌려준 쪽 우편은 하루 3통
 *   - 방어 전투 다시 보기 (*_hsummon_arena_replay.sql): 방어한 사람 · 공격한 사람만, 남의 것은 거절, 10개 · 14일, 꺼낸 것을 다시 돌리면 같은 결과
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


import { K, KNIGHTS, MOBS, weekOf, dayOf, pickupOf } from '../supabase/functions/_shared/hsummon/data.ts';
import { EV, cleanCfg, featured, pickKey, towerPrize } from '../supabase/functions/_shared/hsummon/events.ts';
import { autoPlay, replay } from '../supabase/functions/_shared/hsummon/battle.ts';
import { cleanState, fightMinMs, fightOf, newState, runAction, type ActionId, type HsState } from '../supabase/functions/_shared/hsummon/rules.ts';
import { AR, type ArReplay, softReset, tierOf, weekReward } from '../supabase/functions/_shared/hsummon/arena.ts';
import { HP } from '../supabase/functions/_shared/hsummon/helper.ts';
import { WB, wbPrize, type WbRank } from '../supabase/functions/_shared/hsummon/daily.ts';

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
  const ar = { ...loaded.ar };
  if (ar.on !== false && action === 'arFind') ar.pool = await svc('select public.hsummon_arena_pool($1) r', [u]);
  if (ar.on !== false && action === 'arRank') ar.rank = await svc('select public.hsummon_arena_rank($1) r', [u]);
  if (ar.on !== false && action === 'arReplay') ar.replay = await svc('select public.hsummon_arena_replay($1, $2) r', [u, args[0]]);
  const soc: Record<string, unknown> = {};
  if (action === 'wbRank') soc.wbRank = await svc('select public.hsummon_wboss_rank($1) r', [u]);
  if (action === 'hpFind') soc.helpers = await svc('select public.hsummon_helper_pool($1) r', [u]);
  const r = runAction(before, action, args, { now, rnd, sia: Number(loaded.sia), inbox: loaded.inbox, ev: loaded.ev ?? null, ar, soc });
  const saved = await svc('select public.hsummon_commit_soc($1, $2, $3, $4, $5, $6, $7) r', [u, loaded.version, JSON.stringify(r.state), r.spend, r.took, r.ar ? JSON.stringify(r.ar) : null, r.soc ? JSON.stringify(r.soc) : null]);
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
  if (play.result.win) {
    // 시작하자마자 낸 승리는 받지 않는다 (화면 없이 start · finish 만 되풀이하지 못하게) — 전투는 남아 있고, 전투에 걸리는 시간이 지나면 받는다.
    // 지금은 기사 하나뿐인 이 팀이 져서 여기를 지나지 않는다 (규칙 자체는 tests/rules.test.ts 가 본다). 숫자가 바뀌어 이기게 되면 아래의 기다림이 없이는 'too fast' 로 멈춘다
    let early = '';
    try { await step(a, 'finish', [play.inputs]); } catch (e) { early = (e as Error).message; }
    const kept = (await step(a, 'ping')).state.run;
    ok(early === 'too fast' && !!kept && kept.seed === run.seed, '바로 낸 승리는 too fast 로 거절되고 전투는 그대로 남는다');
    await new Promise((done) => setTimeout(done, fightMinMs(play.result.acts) + 50));
  }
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

// ---------- 기간 한정 픽업 (*_hsummon_pickup.sql): 관리자만 정하고, 규칙이 그 기간에만 쓴다 ----------
{
  const setPick = 'select public.admin_hsummon_set_pickup($1, $2::timestamptz, $3::timestamptz) r';
  const DAYMS = 86_400_000, maxMs = EV.pick.maxDays * DAYMS;
  const t0 = Number((await svc('select public.hsummon_load($1) r', [a])).now);
  const from = t0 - 3_600_000, to = t0 + 7 * DAYMS;
  const stored = async (): Promise<Row> => one(`select value r from public.app_settings where key = 'hsummon_events'`);
  const pickIs = (v: Row, c: string, x: number, y: number): boolean => !!v?.pick && v.pick.c === c && v.pick.from === x && v.pick.to === y && Object.keys(v.pick).length === 3;
  /** 로그인 정보(sub) 없이 그 역할로 */
  const noSub = async (role: string, sql: string, params: unknown[] = []): Promise<string> => {
    await db.exec(`reset role; select set_config('request.jwt.claim.sub', '', false); set role ${role}`);
    try { await db.query(sql, params); return ''; } catch (e) { return (e as Error).message; } finally { await db.exec('reset role'); }
  };
  // 다른 칸이 살아남는지 보려고 오픈 출석 · 누적 뽑기를 켜 둔다 (앞에서 쓴 것과 같은 시작 시각 = 같은 이벤트)
  await as(boss, `select public.admin_hsummon_set_event('open', $1::timestamptz) r`, [iso(openAt)]);
  await as(boss, `select public.admin_hsummon_set_event('pulls', $1::timestamptz, $2::timestamptz) r`, [iso(pFrom), iso(pTo)]);
  const before = JSON.stringify(await stored());

  // 권한: 로그인하지 않은 호출 · 로그인 정보가 없는 호출 · 관리자가 아닌 호출 · service_role
  const args = ['b_dragon', iso(from), iso(to)];
  ok((await noSub('anon', setPick, args)).includes('permission denied'), '픽업: 로그인하지 않으면(anon) 권한 없음');
  ok((await noSub('authenticated', setPick, args)).includes('need login') && (await noSub('service_role', setPick, args)).includes('need login'), '픽업: 로그인 정보가 없으면 need login (service_role 로 불러도)');
  ok((await err(a, setPick, args)).includes('not admin') && (await err(a, setPick, [null, null, null])).includes('not admin'), '픽업: 관리자가 아니면 켜기 · 끄기 모두 거절');
  ok(JSON.stringify(await stored()) === before, '거절된 호출은 설정을 바꾸지 않는다');

  // 글자 꼴 (^[a-z0-9_]{1,40}$)
  const badChars = ['B_DRAGON', 'b dragon', '', 'b-dragon', "b_dragon'; drop table public.app_settings; --", 'b_' + 'x'.repeat(39), '보스', 'b_dragon\n', '<b>'];
  let badChar = 0;
  for (const c of badChars) if ((await err(boss, setPick, [c, iso(from), iso(to)])).includes('bad char')) badChar++;
  ok(badChar === badChars.length, `픽업: 글자 꼴이 아니면 bad char (${badChar}/${badChars.length})`);
  // 기간
  const badPeriods: [string, number | null, number | null][] = [
    ['끝이 시작보다 앞', to, from], ['끝 = 시작', to, to], ['시작만', from, null], ['끝만', null, to],
    ['이미 끝난 기간', t0 - 3 * DAYMS, t0 - DAYMS], [`${EV.pick.maxDays}일 + 1초`, from, from + maxMs + 1000], ['1년', from, from + 365 * DAYMS],
  ];
  let badPeriod = 0;
  for (const [, x, y] of badPeriods) if ((await err(boss, setPick, ['b_dragon', x == null ? null : iso(x), y == null ? null : iso(y)])).includes('bad period')) badPeriod++;
  ok(badPeriod === badPeriods.length, `픽업: 이상한 기간은 bad period — ${badPeriods.map((x) => x[0]).join(' · ')} (${badPeriod}/${badPeriods.length})`);
  ok(JSON.stringify(await stored()) === before, '거절된 값은 저장되지 않는다');
  ok(pickIs(await as(boss, setPick, ['b_dragon', iso(from), iso(from + maxMs)]), 'b_dragon', from, from + maxMs), `픽업: 딱 ${EV.pick.maxDays}일은 된다 (규칙 EV.pick.maxDays = SQL 의 최대 기간)`);

  // 켜기: ms 로 저장 · 다른 칸은 그대로 · 누가 언제 바꿨는지
  const set = await as(boss, setPick, args);
  ok(pickIs(set, 'b_dragon', from, to) && set.open === openAt && JSON.stringify(set.pulls) === JSON.stringify([pFrom, pTo]), '관리자가 픽업을 켠다 (ms 로 저장) · 오픈 출석 · 누적 뽑기는 그대로');
  const meta = await one(`select jsonb_build_object('by', updated_by, 'fresh', updated_at > now() - interval '1 minute') r from public.app_settings where key = 'hsummon_events'`);
  ok(meta.by === boss && meta.fresh === true, '누가 · 언제 바꿨는지 적힌다 (updated_by · updated_at)');
  ok(pickIs(await as(boss, 'select public.admin_hsummon_events() r'), 'b_dragon', from, to) && pickIs((await svc('select public.hsummon_load($1) r', [a])).ev, 'b_dragon', from, to),
    'admin_hsummon_events · hsummon_load 가 픽업도 돌려준다 (두 함수는 다시 만들지 않았다)');
  r = await step(a, 'ping');
  const f = featured(r.state.evc, t0);
  ok(r.state.evc.pick.c === 'b_dragon' && r.state.evc.pick.from === from && r.state.evc.pick.to === to && f.op && f.c === 'b_dragon' && f.num === EV.pick.op[0] && f.den === EV.pick.op[1],
    '켜지면 다음 동작부터 상태에 적히고 그 보스가 픽업이 된다 (몫 EV.pick.op)');

  // 뽑기: 화면이 본 픽업을 같이 보내야 한다
  await patch(a, (s) => { s.tc = 30; });
  const v0 = (await svc('select public.hsummon_load($1) r', [a])).version;
  let msg = '';
  try { await step(a, 'pull', ['c', 10, true]); } catch (e) { msg = (e as Error).message; }
  ok(msg === 'pickup changed' && (await svc('select public.hsummon_load($1) r', [a])).version === v0, '운영자 픽업 중에 표시 없이 뽑으면 pickup changed (저장도 · 뽑기권도 그대로)');
  r = await step(a, 'pull', ['c', 10, true, pickKey(f)]);
  ok((r.out.pulls as unknown[]).length === 10 && r.state.tc === 20, '화면이 본 픽업을 같이 보내면 뽑힌다');

  // 다른 칸을 바꿔도 픽업은 그대로 (admin_hsummon_set_event 는 자기 칸만 바꾼다)
  const kept = await as(boss, `select public.admin_hsummon_set_event('pulls', null) r`);
  ok(pickIs(kept, 'b_dragon', from, to) && kept.open === openAt && kept.pulls[0] === 0, '누적 뽑기를 꺼도 픽업 · 오픈 출석은 그대로');
  // 진행 중인 픽업을 끄지 않고 바로 바꾼다
  ok(pickIs(await as(boss, setPick, ['b_sky', iso(from), iso(to + DAYMS)]), 'b_sky', from, to + DAYMS), '진행 중인 픽업을 다른 보스 · 다른 기간으로 바로 바꾼다');
  msg = '';
  try { await step(a, 'pull', ['c', 10, true, pickKey(f)]); } catch (e) { msg = (e as Error).message; }
  ok(msg === 'pickup changed', '픽업이 바뀐 뒤에는 옛 화면의 표시로 뽑히지 않는다');

  // 글자 꼴은 맞지만 올릴 수 없는 캐릭터 (SQL 은 명단을 모른다): 규칙이 버린다 = 주간 픽업 그대로
  let dropped = 0;
  const odd = ['b_nobody', KNIGHTS[0], MOBS[0], 'constructor', 'b_' + 'x'.repeat(38)];
  for (const c of odd) {
    const v = await as(boss, setPick, [c, iso(from), iso(to)]);
    r = await step(a, 'ping');
    const g = featured(r.state.evc, t0);
    if (pickIs(v, c, from, to) && r.state.evc.pick.c === '' && !g.op && g.c === pickupOf(weekOf(dayOf(t0)))) dropped++;
  }
  ok(dropped === odd.length, `올릴 수 없는 캐릭터 (모르는 글자 · 기사 · 몬스터) 는 저장돼도 규칙이 버린다: 주간 픽업 그대로 (${dropped}/${odd.length})`);
  r = await step(a, 'pull', ['c', 1, true]);
  ok((r.out.pulls as unknown[]).length === 1 && r.state.tc === 19, '버려진 설정에서는 예전처럼 표시 없이 뽑힌다');

  // 끄기: 캐릭터가 null 이거나 기간이 둘 다 null
  const offs: Row[] = [];
  for (const x of [[null, null, null], ['b_dragon', null, null], [null, iso(from), iso(to)]]) { await as(boss, setPick, args); offs.push(await as(boss, setPick, x)); }
  ok(offs.every((v) => pickIs(v, '', 0, 0) && v.open === openAt), '끄기: 캐릭터가 null 이거나 기간이 둘 다 null — 다른 칸은 그대로');
  r = await step(a, 'ping');
  ok(r.state.evc.pick.c === '' && !featured(r.state.evc, t0).op, '끄면 다음 동작부터 주간 픽업');

  // 설정이 망가져 있거나 없어도
  await db.exec(`update public.app_settings set value = '"broken"'::jsonb where key = 'hsummon_events'`);
  const fixed = await as(boss, setPick, args);
  ok(pickIs(fixed, 'b_dragon', from, to) && fixed.open === 0 && JSON.stringify(fixed.pulls) === '[0,0]', '설정이 객체가 아니게 망가져 있으면 기본값 위에 적는다');
  await db.exec(`delete from public.app_settings where key = 'hsummon_events'`);
  ok(pickIs(await as(boss, setPick, ['b_tower', iso(from), iso(to)]), 'b_tower', from, to), '설정 줄이 없으면 만들어서 적는다');
  // 운영자 페이지(다른 저장소)가 보내는 꼴 (이름 붙인 인자 · 끄기는 셋 다 null)
  const named = 'select public.admin_hsummon_set_pickup(p_char => $1, p_from => $2::timestamptz, p_to => $3::timestamptz) r';
  const viaUi = await as(boss, named, ['b_giant', iso(from), iso(to)]);
  ok(pickIs(viaUi, 'b_giant', from, to) && cleanCfg(viaUi).pick.c === 'b_giant', '운영자 페이지가 보내는 꼴로 켜지고, 규칙이 그대로 읽는다');
  const end = await as(boss, named, [null, null, null]);
  ok(pickIs(end, '', 0, 0) && end.open === 0 && JSON.stringify(end.pulls) === '[0,0]', '끝: 픽업 꺼짐 · 다른 이벤트도 꺼진 채');
}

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
  const gifts = (s: HsState) => s.mail.filter((m) => m.t === '복귀 선물').length;
  ok(gifts(r.state) === 1 && r.state.mail.some((m) => m.r.dia === EV.back.r.dia && m.r.tc === EV.back.r.tc), '8일 쉬다 오면 복귀 선물 한 통');
  r = await step(a, 'ping', [], t + 8 * 86_400_000 + 1000);
  r = await step(a, 'ping', [], t + 17 * 86_400_000);
  ok(gifts(r.state) === 1, '다시 불러도 · 곧 또 쉬다 와도 한 통뿐 (30일 안)');
  r = await step(a, 'ping');
  ok(gifts(r.state) === 1 && r.state.at >= t + 17 * 86_400_000, '시각이 앞으로 돌아가도 더 주지 않는다 (마지막 시각은 뒤로 가지 않는다)');
}

// ---------- 운영자 페이지(다른 저장소)가 부르는 꼴 · 관리자가 아닌 호출 ----------
{
  const mine = (await one('select public._hsummon_reward_cap() r')) as Record<string, number>;
  const code = 'OPER-PAGE-0001';
  // 화면이 보내는 그대로 (이름 붙인 인자, 없는 것은 null) 서버가 받는다
  const farIso = new Date(Date.now() + 30 * 86_400_000).toISOString();
  const viaUi = await as(boss, 'select public.admin_hsummon_coupon(p_code => $1, p_title => $2, p_reward => $3::jsonb, p_expires => $4::timestamptz, p_max_uses => $5, p_starts => $6::timestamptz) r',
    [code, '운영자 페이지', JSON.stringify({ dia: mine.dia, pick: mine.pick }), farIso, null, null]);
  ok(viaUi.code === code && (await as(boss, 'select public.admin_hsummon_coupons() r')).some((c: Row) => c.code === code && c.used === 0 && c.maxUses === null), '운영자 페이지가 보내는 꼴로 쿠폰이 만들어진다');
  ok((await err(boss, 'select public.admin_hsummon_set_event(p_key => $1, p_from => $2::timestamptz, p_to => $3::timestamptz) r', ['open', null, null])) === '', '끄기는 (key, null, null) 로');
  // 로그인하지 않은 호출 (anon) · 로그인 정보가 없는 호출 · 관리자가 아닌 호출은 여섯 함수 모두 거절
  const calls = ['admin_hsummon_events()', "admin_hsummon_set_event('open', now())", "admin_hsummon_set_pickup('b_dragon', now(), now() + interval '1 day')", 'admin_hsummon_coupons()',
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
    && (await one("select value->'pick'->>'c' r from public.app_settings where key = 'hsummon_events'")) === ''
    && (await as(boss, 'select public.admin_hsummon_coupons() r')).some((c: Row) => c.code === code && Date.parse(c.expiresAt) > Date.now()), '거절된 호출은 아무것도 바꾸지 않는다');
}

// ---------- 아레나 (*_hsummon_arena.sql) ----------
{
  const p1 = await signUp('arenaone');
  const p2 = await signUp('arenatwo');
  const rating = async (u: string) => Number(await one('select rating r from public.hsummon_arena where user_id = $1', [u]));
  const row = async (u: string): Promise<Row> => ((await db.query('select * from public.hsummon_arena where user_id = $1', [u])).rows as Row[])[0];
  /** 한 판의 결과만 바로 넣는다 (규칙을 거치지 않고 SQL 의 확인을 본다) */
  const op = async (u: string, f: unknown, version?: number) => {
    const loaded = await svc('select public.hsummon_load($1) r', [u]);
    return svc('select public.hsummon_commit_ar($1, $2, $3, 0, $4, $5) r', [u, version ?? loaded.version, JSON.stringify(cleanState(loaded.state, Number(loaded.now))), [], JSON.stringify({ f })]);
  };
  /** 칸의 순서와 상관없이 견준다 (jsonb 는 칸을 다시 늘어놓는다) */
  const J = (v: unknown): string => JSON.stringify(v && typeof v === 'object' ? Object.fromEntries(Object.entries(v as object).sort(([x], [y]) => (x < y ? -1 : 1))) : v);
  const opErr = (u: string, f: unknown, version?: number) => op(u, f, version).then(() => '', (e) => (e as Error).message);
  const ready = async (u: string, lv: number) => {
    if (!(await svc('select public.hsummon_load($1) r', [u])).state?.starter) await step(u, 'starter', ['k_fire']);
    await patch(u, (s) => {
      s.stars = s.stars.map((x, i) => (i < AR.open ? 3 : x));
      s.chars = ['k_fire', 'k_water', 'k_wind', 'k_earth'].map((c, i) => ({ u: 500 + i, c, st: lv > 60 ? 4 : 3, lv, tr: 0, lk: 0, g: [0, 0, 0] }));
      s.nid = 600; s.team = [500, 501, 502, 503];
    });
  };

  // 권한
  for (const q of [`select public.hsummon_arena_pool('${p1}') r`, `select public.hsummon_arena_rank('${p1}') r`, `select public.hsummon_commit_ar('${p1}', 0, '{}'::jsonb, 0, '{}', null) r`,
    'select public._hsummon_arena_settle_due() r', `select public._hsummon_arena_ctx('${p1}') r`, 'select public._hsummon_arena_on() r', 'select count(*) r from public.hsummon_arena', 'select count(*) r from public.hsummon_arena_log',
    'select count(*) r from public.hsummon_arena_weeks_done', `update public.hsummon_arena set rating = 9999 where user_id = '${p1}' returning 1 r`, `insert into public.hsummon_arena (user_id, rating) values ('${p1}', 9999) returning 1 r`]) {
    ok(/permission denied/.test(await err(p1, q)), `아레나: 기기는 못 부른다: ${q.slice(0, 50)}`);
  }
  await db.exec('set role anon');
  const anonView = await db.query('select count(*)::int r from public.hsummon_arena_ranking').then((x: any) => x.rows[0].r, (e: Error) => e.message);
  const anonTable = await db.query('select count(*)::int r from public.hsummon_arena').then(() => '', (e: Error) => e.message);
  await db.exec('reset role');
  ok(anonView === 0 && /permission denied/.test(anonTable), '아레나: 순위 뷰는 누구나 읽고, 표는 못 읽는다');
  ok(((await db.query(`select string_agg(column_name, ',' order by ordinal_position) r from information_schema.columns where table_name = 'hsummon_arena_ranking'`)).rows as Row[])[0].r === 'user_id,nickname,rating,tier,wins,team,achieved_at,place,total', '순위 뷰에 나가는 것: 이름 · 점수 · 티어 · 승리 · 방어 팀의 캐릭터와 단계뿐');

  // 옮겨 적은 숫자
  {
    let same = true;
    for (const x of [0, 999, 1099, 1100, 1299, 1300, 1499, 1500, 1699, 1700, 1899, 1900, 5000, 9999]) {
      if (Number(await one('select public._hsummon_arena_tier($1) r', [x])) !== tierOf(x)) same = false;
      if (Number(await one('select public._hsummon_arena_soft($1) r', [x])) !== softReset(x)) same = false;
    }
    ok(same, 'SQL 의 티어 · 정산 뒤 점수 = 규칙의 tierOf · softReset');
    let rew = true;
    for (let t = 0; t < AR.tiers.length; t++) for (let pl = 0; pl <= 11; pl++) {
      if (J(await one('select public._hsummon_arena_week_reward($1, $2) r', [t, pl])) !== J(weekReward(t, pl))) rew = false;
    }
    ok(rew, 'SQL 의 주간 보상 = 규칙의 weekReward (티어 6 × 순위 0 ~ 11)');
    ok(String(await one('select public._hsummon_arena_tier_name(3) r')) === AR.tiers[3].n && String(await one('select public._hsummon_arena_tier_name(5) r')) === AR.tiers[5].n, 'SQL 의 티어 이름 = 규칙');
    const nowMs = Number((await svc('select public.hsummon_load($1) r', [a])).now);
    ok(Number(await one('select public._hsummon_day(now()) r')) === dayOf(nowMs), 'SQL 의 날 번호 = 규칙의 dayOf');
    ok(Number(await one(`select column_default r from information_schema.columns where table_name = 'hsummon_arena' and column_name = 'rating'`)) === AR.start, '표의 시작 점수 = 규칙의 AR.start');
  }

  // 처음: 줄이 없다 → 들어가면 방어 팀 스냅숏이 올라간다
  await ready(p1, 30);
  await ready(p2, 80);
  const l0 = await svc('select public.hsummon_load($1) r', [p1]);
  ok(l0.ar.on === true && l0.ar.rating === null && Array.isArray(l0.ar.log) && l0.ar.log.length === 0, '읽기에 아레나 사정이 온다: 켜짐 · 점수 없음 · 빈 기록');
  ok(Number(await one('select count(*)::int r from public.hsummon_arena where user_id in ($1, $2)', [p1, p2])) === 0, '아레나에 들어가기 전에는 표에 줄이 없다 (남에게 보이지 않는다)');
  let ar1 = await step(p1, 'arFind');
  const r1 = await row(p1);
  ok(r1.rating === AR.start && r1.def.length === 4 && r1.power === ar1.state.ar.pw && r1.power > 0 && r1.def[0].c === 'k_fire' && r1.def[0].lv === 30, '들어가면 방어 팀 스냅숏 · 전투력이 표에 올라간다 (점수 1000)');
  ok(ar1.state.ar.opp.length === 3 && ar1.state.ar.opp.every((o) => o.bot === 1), '사람이 없으면 상대는 모두 연습 상대');
  // 관리자도 방어 팀을 올려 둔다
  await ready(boss, 50);
  await step(boss, 'arFind');
  const pool2 = await svc('select public.hsummon_arena_pool($1) r', [p2]);
  ok(pool2.length === 1 && pool2[0].id === p1 && Object.keys(pool2[0]).sort().join() === 'id,n,pw,r,team' && pool2[0].n === 'arenaone', '상대 후보: 다른 사람의 이름 · 점수 · 전투력 · 방어 팀만 (나 자신 · 관리자는 없다)');
  ok(Object.keys(pool2[0].team[0]).sort().join() === 'c,dex,gear,lv,st,tr', '방어 팀 스냅숏에는 전투에 필요한 능력치만 있다 (재화 · 보유 목록 없음)');
  ok((await svc('select public.hsummon_arena_pool($1) r', [boss])).length === 1, '관리자에게는 사람이 보인다 (시험용)');
  await db.query('update public.hsummon_arena set rating = 1300 where user_id = $1', [p1]);
  ok((await svc('select public.hsummon_arena_pool($1) r', [p2])).length === 0, '점수가 200 넘게 벌어진 사람은 후보에 없다');
  await db.query('update public.hsummon_arena set rating = 1000 where user_id = $1', [p1]);

  // 한 판: p2 가 p1 을 이긴다
  let ar2 = await step(p2, 'arFind');
  const k = ar2.state.ar.opp.findIndex((o) => o.id === p1);
  ok(k === 1 && ar2.state.ar.opp[k].bot === 0 && (await rating(p2)) === AR.start, '비슷한 점수 자리에 사람이 나온다');
  ar2 = await step(p2, 'start', ['arena', k]);
  ok(ar2.state.run?.k === 'arena' && ar2.state.ar.used === 1, '시작: 입장권을 쓰고 씨앗 · 두 팀을 저장');
  {
    // 같은 저장을 본 두 번의 끝내기 (두 번 누름 · 두 탭): 하나만 들어간다
    const loaded = await svc('select public.hsummon_load($1) r', [p2]);
    const now = Number(loaded.now);
    const run = cleanState(loaded.state, now).run!;
    const inputs = autoPlay(run.my, fightOf(run).waves, run.seed, {}).inputs;
    const go = () => runAction(cleanState(loaded.state, now), 'finish', [inputs], { now, rnd, sia: 0, inbox: [], ev: null, ar: { ...loaded.ar } });
    const x1 = go(), x2 = go();
    ok(x1.ar?.f.win === true && x1.ar.f.def === p1 && x1.ar.f.d === 20 && x1.ar.f.dd === -5, `규칙이 돌려준 한 판의 결과: 승리 +20 · 방어자 −5`);
    const save = (x: typeof x1) => svc('select public.hsummon_commit_ar($1, $2, $3, $4, $5, $6) r', [p2, loaded.version, JSON.stringify(x.state), x.spend, x.took, JSON.stringify(x.ar)]);
    const s1 = await save(x1);
    const e2 = await save(x2).then(() => '', (e) => (e as Error).message);
    ok(s1.rating === 1020 && e2.includes('conflict'), '끝내기를 두 번 보내면 두 번째는 conflict');
    ok((await rating(p2)) === 1020 && (await rating(p1)) === 995, '점수: 공격자 1020 · 방어자 995 (한 번만 반영)');
    let again = '';
    try { await step(p2, 'finish', [inputs]); } catch (e) { again = (e as Error).message; }
    ok(again === 'no run' && (await rating(p2)) === 1020, '끝난 판을 다시 끝낼 수 없다 (no run)');
  }
  const r2 = await row(p2);
  ok(r2.wins === 1 && r2.losses === 0 && r2.week_fights === 1 && r2.week === Number(await one('select public._hsummon_week(now()) r')), '공격자의 승리 · 이번 주 싸운 횟수가 적힌다');
  const l1 = await svc('select public.hsummon_load($1) r', [p1]);
  ok(l1.ar.rating === 995 && l1.ar.log.length === 1 && l1.ar.log[0].n === 'arenatwo' && l1.ar.log[0].win === true && l1.ar.log[0].d === -5 && l1.ar.log[0].r === 1000, '방어자의 읽기에 방어 기록이 온다 (누가 · 결과 · 점수 변화)');
  ar1 = await step(p1, 'ping');
  ok(ar1.state.ar.r === 995 && ar1.state.ar.log.length === 1, '방어자의 상태에 바뀐 점수 · 기록이 적힌다');
  const d1 = await row(p1);
  ok(d1.def_lost === 5 && d1.def_day === Number(await one('select public._hsummon_day(now()) r')) && d1.wins === 0 && d1.losses === 0, '방어자: 오늘 방어로 잃은 점수 5 (승패 수는 그대로)');

  // 상태를 고쳐 보내도 점수는 바뀌지 않는다
  await patch(p2, (s) => { s.ar.r = 9000; s.ar.best = 9000; s.ar.ac = 5; });
  ok((await rating(p2)) === 1020, '상태(JSON) 안의 점수를 고쳐 저장해도 표의 점수는 그대로');
  ar2 = await step(p2, 'ping');
  ok(ar2.state.ar.r === 1020, '다음 동작에서 상태의 점수는 표의 값으로 돌아온다');
  // 방어 팀을 바꾸면 스냅숏이 바뀐다
  ar2 = await step(p2, 'arDef', [[500, 0, 0, 0]]);
  const r2b = await row(p2);
  ok(r2b.def.length === 1 && r2b.def[0].c === 'k_fire' && r2b.power === ar2.state.ar.pw && r2b.rating === 1020, '방어 팀을 바꾸면 스냅숏만 바뀐다');
  await step(p2, 'arDef', [[500, 501, 502, 503]]);

  // 한 판의 결과: 범위 밖이면 거절 (그리고 아무것도 저장되지 않는다)
  {
    const v0 = Number((await svc('select public.hsummon_load($1) r', [p2])).version);
    const bad: [string, unknown][] = [
      ['+41', { def: null, win: true, d: 41, dd: 0 }], ['이겼는데 −', { def: null, win: true, d: -5, dd: 0 }], ['졌는데 +', { def: null, win: false, d: 5, dd: 0 }],
      ['방어자 −11', { def: p1, win: true, d: 20, dd: -11 }], ['방어자 +', { def: p1, win: true, d: 20, dd: 3 }], ['졌는데 방어자 −', { def: p1, win: false, d: -12, dd: -3 }],
      ['자기 자신', { def: p2, win: true, d: 20, dd: -5 }], ['계정 번호가 아님', { def: 'bot:1', win: true, d: 20, dd: 0 }], ['소수', { def: null, win: true, d: 1.5, dd: 0 }],
      ['win 없음', { def: null, d: 5, dd: 0 }], ['글자', { def: null, win: true, d: '20', dd: 0 }],
    ];
    let all = true;
    for (const [, f] of bad) if (!(await opErr(p2, f)).includes('bad state')) all = false;
    ok(all && (await rating(p2)) === 1020 && (await rating(p1)) === 995 && Number((await svc('select public.hsummon_load($1) r', [p2])).version) === v0, `범위 밖의 결과 ${bad.length}가지는 모두 거절되고 점수 · 저장 버전이 그대로다`);
    ok((await opErr(p2, { def: null, win: true, d: 20, dd: 0 }, v0 - 1)).includes('conflict') && (await rating(p2)) === 1020, '옛 버전으로 보낸 결과는 conflict (점수 그대로)');
    ok((await svcErr('select public.hsummon_commit_ar($1, 0, $2, 0, $3, $4) r', ['00000000-0000-4000-8000-000000000001', '{}', [], null])) !== '', '없는 계정으로는 저장할 수 없다');
  }
  // 없는 방어자: 공격자만 반영 · 기록 없음
  {
    const logs = Number(await one('select count(*)::int r from public.hsummon_arena_log'));
    await op(p2, { def: '00000000-0000-4000-8000-000000000002', win: true, d: 20, dd: -5 });
    ok((await rating(p2)) === 1040 && Number(await one('select count(*)::int r from public.hsummon_arena_log')) === logs, '방어자가 표에 없으면 (계정을 지움) 공격자만 반영한다');
  }
  // 방어로 잃는 점수: 하루 15점까지
  {
    await op(p2, { def: p1, win: true, d: 20, dd: -7 });
    ok((await rating(p1)) === 988 && (await row(p1)).def_lost === 12, '두 번째 방어 패배: −7 (오늘 12점)');
    await op(p2, { def: p1, win: true, d: 20, dd: -7 });
    ok((await rating(p1)) === 985 && (await row(p1)).def_lost === 15, '세 번째: 상한까지 3점만 깎인다 (오늘 15점)');
    await op(p2, { def: p1, win: true, d: 20, dd: -7 });
    ok((await rating(p1)) === 985 && (await rating(p2)) === 1100, '상한을 채운 뒤에는 방어자의 점수가 내리지 않는다 (공격자는 오른다)');
    const lg = (await svc('select public.hsummon_load($1) r', [p1])).ar.log;
    ok(lg.length === 4 && lg[0].d === 0 && lg[1].d === -3 && lg[2].d === -7 && lg[3].d === -5, '방어 기록에는 실제로 깎인 점수가 적힌다 (새 것부터)');
    await db.query('update public.hsummon_arena set def_day = def_day - 1 where user_id = $1', [p1]);
    await op(p2, { def: p1, win: true, d: 20, dd: -7 });
    ok((await rating(p1)) === 978 && (await row(p1)).def_lost === 7, '날이 바뀌면 상한이 다시 찬다');
    await db.query('update public.hsummon_arena set rating = 3 where user_id = $1', [p1]);
    await db.query('update public.hsummon_arena set def_day = def_day - 1 where user_id = $1', [p1]);
    await op(p2, { def: p1, win: true, d: 20, dd: -7 });
    ok((await rating(p1)) === 0, '점수는 0 아래로 내려가지 않는다 (방어자)');
    await db.query('update public.hsummon_arena set rating = 5 where user_id = $1', [p2]);
    await op(p2, { def: null, win: false, d: -16, dd: 0 });
    ok((await rating(p2)) === 0 && (await row(p2)).losses === 1, '점수는 0 아래로 내려가지 않는다 (공격자)');
    await db.query('update public.hsummon_arena set rating = 9990 where user_id = $1', [p2]);
    await op(p2, { def: null, win: true, d: 28, dd: 0 });
    ok((await rating(p2)) === 9999, '점수는 9999 를 넘지 않는다');
  }
  // 기록은 한 사람에 30줄까지, 읽기에는 10줄
  {
    for (let i = 0; i < 34; i++) await op(p2, { def: p1, win: false, d: 0, dd: 0 });
    ok(Number(await one('select count(*)::int r from public.hsummon_arena_log where def_user = $1', [p1])) === 30, '방어 기록은 한 사람에 30줄까지만 남는다');
    const lg = (await svc('select public.hsummon_load($1) r', [p1])).ar.log;
    ok(lg.length === AR.log && lg[0].i > lg[9].i && lg[0].win === false, `읽기에는 최근 ${AR.log}줄 (새 것부터)`);
    ar1 = await step(p1, 'arSeen');
    ok(ar1.state.ar.seen === lg[0].i, '기록을 보면 본 곳이 적힌다');
  }

  // 순위: 싸운 사람만 · 관리자 제외
  {
    await db.query('update public.hsummon_arena set rating = 1550 where user_id = $1', [p2]);
    await db.query('update public.hsummon_arena set rating = 1320 where user_id = $1', [p1]);
    let rk = await svc('select public.hsummon_arena_rank($1) r', [p1]);
    ok(rk.total === 1 && rk.rows.length === 1 && rk.rows[0].n === 'arenatwo' && rk.rows[0].me === false && rk.me === null, '순위: 한 판도 공격하지 않은 사람은 없다');
    await op(p1, { def: null, win: true, d: 0, dd: 0 });
    await op(boss, { def: null, win: true, d: 28, dd: 0 });
    await db.query('update public.hsummon_arena set rating = 3000 where user_id = $1', [boss]);
    rk = await svc('select public.hsummon_arena_rank($1) r', [p1]);
    ok(rk.total === 2 && rk.rows.map((x: Row) => x.n).join() === 'arenatwo,arenaone' && rk.rows[1].me === true && rk.me.place === 2 && rk.me.r === 1320, '순위: 점수 순서 · 내 등수 · 관리자는 없다 (가장 높아도)');
    ok(Object.keys(rk.rows[0]).sort().join() === 'me,n,place,r,team,w' && rk.rows[0].team.join() === 'k_fire:4,k_water:4,k_wind:4,k_earth:4', '순위 줄: 이름 · 점수 · 승리 · 방어 팀 (계정 번호는 없다)');
    const viaRules = await step(p1, 'arRank');
    ok((viaRules.out.rank as Row).rows.length === 2 && (viaRules.out.rank as Row).me.place === 2, '규칙이 순위를 그대로 화면에 넘긴다');
  }

  // 주간 정산
  {
    const cur = Number(await one('select public._hsummon_week(now()) r'));
    await db.query('update public.hsummon_arena set week = $2, week_fights = 5 where user_id = $1', [p2, cur - 1]);                         // 1550 플래티넘 1위
    await db.query('update public.hsummon_arena set week = $2, week_fights = 1, pweek = $3, pweek_fights = 6 where user_id = $1', [p1, cur, cur - 1]); // 1320 골드 2위 (이번 주에도 싸웠다)
    await db.query('update public.hsummon_arena set week = $2, week_fights = 50 where user_id = $1', [boss, cur - 1]);                      // 관리자: 티어 보상만
    const c3 = await signUp('arenafew');
    await db.query('insert into public.hsummon_arena (user_id, rating, week, week_fights, wins) values ($1, 1800, $2, 4, 4)', [c3, cur - 1]); // 4판: 대상 아님
    ok(Number(await one('select public._hsummon_arena_settle_due() r')) === 3, '주간 정산: 5판 이상 싸운 3명에게 (4판은 빠진다)');
    const gs = (await db.query(`select p.nickname, g.title, g.reward, g.ref from public.hsummon_grants g join public.profiles p on p.id = g.user_id where g.kind = 'arena' order by p.nickname`)).rows as Row[];
    const g1 = gs.find((x) => x.nickname === 'arenatwo')!, g2 = gs.find((x) => x.nickname === 'arenaone')!, g3 = gs.find((x) => x.nickname === 'hsumboss')!;
    ok(gs.length === 3 && J(g1.reward) === J(weekReward(3, 1)) && g1.title === '아레나 주간 보상 (플래티넘 · 1위)' && g1.ref === String(cur - 1), '1위: 플래티넘 보상 + 순위 보상 200 다이아');
    ok(J(g2.reward) === J(weekReward(2, 2)) && g2.title === '아레나 주간 보상 (골드 · 2위)', '2위: 골드 보상 + 150 다이아 (앞에 활동한 주의 기록 pweek 으로)');
    ok(J(g3.reward) === J(weekReward(5, 0)) && g3.title === '아레나 주간 보상 (마스터)', '관리자: 티어 보상만 (순위 보상 · 순위 없음)');
    ok((await rating(p2)) === softReset(1550) && (await rating(p1)) === softReset(1320) && (await rating(boss)) === softReset(3000) && (await rating(c3)) === softReset(1800), '정산 뒤 점수가 되돌려진다 (1300 을 넘는 만큼 절반) — 모든 사람');
    ok(Number(await one('select public._hsummon_arena_settle_due() r')) === 0 && Number(await one('select public._hsummon_arena_settle_due() r')) === 0 && (await rating(p2)) === softReset(1550), '다시 돌려도 더 주지 않고 점수도 또 깎이지 않는다');
    // 밀린 옛 주가 뒤늦게 나와도: 보상은 주지만 점수는 또 깎지 않는다
    await db.query('update public.hsummon_arena set pweek = $2, pweek_fights = 7 where user_id = $1', [p2, cur - 3]);
    ok(Number(await one('select public._hsummon_arena_settle_due() r')) === 1 && (await rating(p2)) === softReset(1550), '밀린 옛 주: 보상 한 통, 점수는 그대로');
    await db.query('update public.hsummon_arena set pweek = $2, pweek_fights = 7 where user_id = $1', [p2, cur - 20]);
    ok(Number(await one('select public._hsummon_arena_settle_due() r')) === 0, '너무 오래된 주(8주 넘음)는 정산하지 않는다');
    ok((await db.query(`select 1 from public.hsummon_grants where kind = 'arena' group by user_id, ref having count(*) > 1`)).rows.length === 0, '아레나 우편은 사람 · 주마다 하나뿐');
    ok(String(await one(`select sched r from cron.jobs where name = 'sia-hsummon-arena-weekly'`)) === '6 20 * * 0', '정산 예약: 월요일 05:06 KST');
    const got = await step(p2, 'ping');
    const mails = got.state.mail.filter((m) => m.t.startsWith('아레나 주간 보상'));
    ok(mails.length === 2 && J(mails.find((m) => m.t.includes('1위'))!.r) === J(weekReward(3, 1)) && got.state.ar.r === softReset(1550), '정산 우편이 게임 우편함에 들어오고 (다이아 + 뽑기권), 상태의 점수도 되돌려진 값');
    const again = await step(p2, 'ping');
    ok(again.state.mail.filter((m) => m.t.startsWith('아레나 주간 보상')).length === 2 && (await svc('select public.hsummon_load($1) r', [p2])).inbox.length === 0, '우편은 한 번만 들어온다');
  }

  // 켜기 · 끄기: 관리자만
  {
    ok((await err(p1, 'select public.admin_hsummon_arena(false) r')).includes('not admin'), '아레나 끄기: 관리자가 아니면 not admin');
    await db.exec('set role anon');
    const anonOff = await db.query('select public.admin_hsummon_arena(false) r').then(() => '', (e: Error) => e.message);
    await db.exec('reset role');
    ok(/permission denied/.test(anonOff) && (await svc('select public.hsummon_load($1) r', [p1])).ar.on === true, '로그인하지 않으면 권한 없음 · 설정은 그대로');
    const st = await as(boss, 'select public.admin_hsummon_arena() r');
    ok(st.on === true && st.players >= 3 && st.settled === Number(await one('select public._hsummon_week(now()) r')) - 1, '관리자: 상태 보기 (켜짐 · 참가자 수 · 마지막 정산 주)');
    ok((await as(boss, 'select public.admin_hsummon_arena(false) r')).on === false, '관리자가 끈다');
    let off = '';
    try { await step(p1, 'arFind'); } catch (e) { off = (e as Error).message; }
    let other = '';
    try { await step(p1, 'ping'); } catch (e) { other = (e as Error).message; }
    ok(off === 'arena off' && other === '', '꺼져 있으면 아레나 동작만 거절된다 (다른 것은 그대로)');
    ok((await as(boss, 'select public.admin_hsummon_arena(true) r')).on === true && (await step(p1, 'arFind')).state.ar.opp.length === 3, '다시 켜면 된다');
  }

  // 계정을 지우면
  {
    const mine = Number(await one('select count(*)::int r from public.hsummon_arena_log where def_user = $1 and atk_user = $2', [p1, p2]));
    await db.query('delete from public.profiles where id = $1', [p2]);
    ok(mine > 0 && Number(await one('select count(*)::int r from public.hsummon_arena where user_id = $1', [p2])) === 0
      && Number(await one('select count(*)::int r from public.hsummon_arena_log where def_user = $1 and atk_user is null', [p1])) === mine, '공격자가 계정을 지우면 아레나 줄은 사라지고, 방어 기록은 남는다 (이름만)');
    await db.query('delete from public.profiles where id = $1', [p1]);
    ok(Number(await one('select count(*)::int r from public.hsummon_arena_log where def_user = $1', [p1])) === 0, '방어자가 계정을 지우면 그 기록도 사라진다');
  }
}

// ---------- 주간 보스 순위 (*_hsummon_wboss_rank.sql) ----------
{
  const u1 = await signUp('wbone'), u2 = await signUp('wbtwo'), u3 = await signUp('wbthree');
  const cur = Number(await one('select public._hsummon_week(now()) r'));
  for (const q of [`select public.hsummon_wboss_rank('${u1}') r`, 'select public._hsummon_wboss_settle_due() r', `select public._hsummon_wboss_put('${u1}', '{}'::jsonb) r`, `select count(*) r from public._hsummon_wboss_places(${cur})`,
    `select public.hsummon_commit_soc('${u1}', 0, '{}'::jsonb, 0, '{}', null, null) r`, 'select count(*) r from public.hsummon_wboss', 'select count(*) r from public.hsummon_wboss_weeks_done',
    `insert into public.hsummon_wboss (user_id, week, pts) values ('${u1}', ${cur}, 999999) returning 1 r`, 'update public.hsummon_wboss set pts = 999999 returning 1 r', `insert into public.hsummon_wboss_weeks_done (week) values (${cur}) returning 1 r`]) {
    ok(/permission denied/.test(await err(u1, q)), `주간 보스: 기기는 못 건드린다: ${q.slice(0, 60)}`);
  }
  let same = true;
  for (let p = 0; p <= 12; p++) if (Number(await one('select public._hsummon_wboss_prize($1) r', [p])) !== wbPrize(p)) same = false;
  const stepDia = WB.rewards.reduce((n, x) => n + (x.dia ?? 0), 0);
  ok(same && wbPrize(1) * 2 <= stepDia, 'SQL 의 순위 보상 = 규칙의 wbPrize · 1위도 단계 보상의 절반 이하');

  const ready = async (u: string) => {
    if (!(await svc('select public.hsummon_load($1) r', [u])).state?.starter) await step(u, 'starter', ['k_fire']);
    await patch(u, (s) => {
      s.stars = s.stars.map((x, i) => (i < WB.open ? 3 : x));
      s.chars = ['k_fire', 'k_water', 'k_wind', 'k_earth'].map((c, i) => ({ u: 500 + i, c, st: 3, lv: 50, tr: 0, lk: 0, g: [0, 0, 0] }));
      s.nid = 600; s.team = [500, 501, 502, 503];
    });
  };
  for (const u of [u1, u2, u3, boss]) await ready(u);
  // 실제 한 판: 규칙이 다시 돌려 확인한 점수가 올라간다
  await step(u1, 'start', ['wboss']);
  const st = (await svc('select public.hsummon_load($1) r', [u1])).state as HsState;
  ok(Number(await one('select count(*)::int r from public.hsummon_wboss')) === 0, '시작만 해서는 순위에 오르지 않는다');
  const f = fightOf(st.run!);
  const fin = await step(u1, 'finish', [autoPlay(st.run!.my, f.waves, st.run!.seed, { rule: f.rule, limit: f.limit }).inputs]);
  const pts1 = Number(fin.out.pts);
  ok(pts1 > 0 && Number(await one('select pts r from public.hsummon_wboss where user_id = $1 and week = $2', [u1, cur])) === pts1, `전투의 점수가 표에 올라간다 (${pts1}점)`);
  const at1 = await one('select at::text r from public.hsummon_wboss where user_id = $1', [u1]);
  await step(u1, 'ping');
  ok((await one('select at::text r from public.hsummon_wboss where user_id = $1', [u1])) === at1, '점수가 그대로면 오른 때도 그대로다');
  const put = (u: string, pts: number, week = cur) => patch(u, (s) => { s.wb = { week, pts, day: s.day, used: 2, got: 0, best: pts }; }).then(() => step(u, 'ping'));
  await put(u2, pts1 + 10); await put(u3, pts1); await put(boss, 9_999_999);
  let rk = (await step(u1, 'wbRank')).out.rank as WbRank;
  ok(rk.now.rows.map((x) => x.n).join() === 'wbtwo,wbone,wbthree' && rk.now.total === 3 && rk.now.me?.place === 2 && rk.now.rows[1].me, '순위: 점수 → 먼저 오른 사람, 관리자는 없다 · 내 등수');
  ok(Object.keys(rk.now.rows[0]).sort().join() === 'me,n,p,place' && rk.last.rows.length === 0, '나가는 것은 등수 · 닉네임 · 점수뿐');
  await patch(u1, (s) => { s.wb!.pts = 1; }); await step(u1, 'ping');
  ok(Number(await one('select pts r from public.hsummon_wboss where user_id = $1 and week = $2', [u1, cur])) === pts1, '점수는 내려가지 않는다');
  // 옛 함수 (배포 사이): 그대로 저장되고 순위만 건드리지 않는다
  const l = await svc('select public.hsummon_load($1) r', [u3]);
  ok(Number((await svc('select public.hsummon_commit_ar($1, $2, $3, 0, $4, null) r', [u3, l.version, JSON.stringify(l.state), []])).version) === Number(l.version) + 1, '옛 hsummon_commit_ar 로도 저장된다');
  ok((await svcErr('select public.hsummon_commit_soc($1, $2, $3, 0, $4, null, null) r', [u3, l.version, JSON.stringify(l.state), []])).includes('conflict'), '버전이 다르면 conflict');
  // 정산
  await db.query('delete from public.hsummon_wboss_weeks_done');
  await db.query('update public.hsummon_wboss set week = $1', [cur - 1]);
  rk = (await step(u1, 'wbRank')).out.rank as WbRank;
  ok(rk.last.rows.length === 3 && rk.last.me?.place === 2, '지난주 순위가 보인다');
  ok(Number(await one('select public._hsummon_wboss_settle_due() r')) === 3 && Number(await one('select public._hsummon_wboss_settle_due() r')) === 0, '정산: 세 명에게 한 통씩, 다시 돌리면 0');
  await db.query('delete from public.hsummon_wboss_weeks_done');
  ok(Number(await one('select public._hsummon_wboss_settle_due() r')) === 0 && Number(await one(`select count(*)::int r from public.hsummon_grants where kind = 'wboss'`)) === 3, '정산 표시가 지워져도 우편은 한 통뿐 (unique)');
  const dia0 = (await svc('select public.hsummon_load($1) r', [u2])).state.dia;
  const got = await step(u2, 'ping');
  const mail = got.state.mail.filter((m) => m.t === '주간 보스 1위 보상');
  ok(mail.length === 1 && mail[0].r.dia === WB.rankDia[0] && (await step(u2, 'ping')).state.mail.filter((m) => m.t === '주간 보스 1위 보상').length === 1, '1위 우편이 한 번만 들어온다');
  ok((await step(u2, 'mail', [mail[0].i])).state.dia === dia0 + WB.rankDia[0], '받으면 다이아 20');
  await put(u3, 5, cur - 1);
  ok(Number(await one('select pts r from public.hsummon_wboss where user_id = $1 and week = $2', [u3, cur - 1])) === pts1, '정산한 주의 점수는 더 받지 않는다');
  ok(String(await one(`select sched r from cron.jobs where name = 'sia-hsummon-wboss-weekly'`)) === '7 20 * * 0', '크론: 월요일 05:07 KST');
  await db.query('delete from public.profiles where id = $1', [u1]);
  ok(Number(await one('select count(*)::int r from public.hsummon_wboss where user_id = $1', [u1])) === 0, '계정을 지우면 순위 줄도 사라진다');
}

// ---------- 도우미 (*_hsummon_helper.sql) ----------
{
  const ids: string[] = [];
  for (const n of ['lenda', 'lendb', 'lendc', 'lendd', 'lende', 'lendf']) ids.push(await signUp(n));
  const [b1, b2, b3, b4, b5, lender] = ids;
  const today = Number(await one('select public._hsummon_day(now()) r'));
  for (const q of [`select public.hsummon_helper_pool('${b1}') r`, `select public._hsummon_lend_use('${b1}', 1) r`, `select public._hsummon_lend_put('${b1}', '{}'::jsonb) r`, `select public._hsummon_blocked('${b1}', '${b2}') r`,
    'select count(*) r from public.hsummon_lend', 'select count(*) r from public.hsummon_lend_uses', `insert into public.hsummon_lend (user_id, spec) values ('${b1}', '{}') returning 1 r`, 'update public.hsummon_lend set spec = null returning 1 r',
    `insert into public.hsummon_lend_uses (borrower, day, n) values ('${b1}', 1, 1) returning 1 r`, 'delete from public.hsummon_lend_uses returning 1 r']) {
    ok(/permission denied/.test(await err(b1, q)), `도우미: 기기는 못 건드린다: ${q.slice(0, 60)}`);
  }
  const ready = async (u: string, n = 20) => {
    await step(u, 'starter', ['k_fire']);
    await patch(u, (s) => {
      s.stars = s.stars.map((_, i) => (i < n ? 3 : 0));
      s.chars = ['k_water', 'k_wind', 'k_earth', 'k_light'].map((c, i) => ({ u: 500 + i, c, st: 3, lv: 50, tr: 0, lk: 0, g: [0, 0, 0] }));
      s.nid = 600; s.team = [500, 501, 502, 503];
    });
  };
  for (const u of ids) await ready(u);
  const refOf = async (u: string) => Number(await one('select ref r from public.hsummon_lend where user_id = $1', [u]));
  const pool = async (u: string): Promise<Row[]> => svc('select public.hsummon_helper_pool($1) r', [u]);
  await step(b1, 'ping');
  ok(Number(await one('select count(*)::int r from public.hsummon_lend')) === 0 && (await pool(b1)).length === 0, '도우미 창을 열기 전에는 아무것도 나가지 않는다');
  await step(lender, 'hpFind');
  const p1 = await pool(b1);
  ok(p1.length === 1 && p1[0].n === 'lendf' && Object.keys(p1[0]).sort().join() === 'i,n,s' && !JSON.stringify(p1).includes(lender) && (await pool(lender)).length === 0, '후보: 번호 · 닉네임 · 캐릭터뿐 (계정 번호 없음), 나는 없다');
  // 차단: 어느 쪽이 해도
  for (const [x, y] of [[b1, lender], [lender, b1]]) {
    await db.query('insert into public.user_blocks (user_id, blocked) values ($1, $2)', [x, y]);
    ok((await pool(b1)).length === 0 && (await pool(b2)).length === 1, '차단한 사이는 후보에 없다 (다른 사람에게는 보인다)');
    await db.query('delete from public.user_blocks');
  }
  // 진행도가 멀면 없고, 아레나에서 만났으면 있다
  await db.query('update public.hsummon_lend set prog = 90 where user_id = $1', [lender]);
  const far = (await pool(b1)).length;
  await db.query(`insert into public.hsummon_arena_log (def_user, atk_user, atk_name, atk_rating, win, delta) values ($1, $2, 'lendf', 1000, true, 0)`, [b1, lender]);
  ok(far === 0 && (await pool(b1)).length === 1, '진행도가 멀면 후보가 아니다 · 아레나에서 만난 사람은 후보다');
  await db.query('update public.hsummon_lend set prog = 20 where user_id = $1', [lender]);
  await db.query(`update public.hsummon_lend set updated_at = now() - interval '15 days'`);
  ok((await pool(b2)).length === 0, '14일 넘게 접속하지 않은 사람은 후보가 아니다');
  await step(lender, 'ping');
  ok((await pool(b2)).length === 1, '다시 접속하면 후보로 돌아온다');
  await db.query('update public.profiles set is_admin = true where id = $1', [lender]);
  ok((await pool(b2)).length === 0 && (await pool(boss)).length === 1, '관리자는 다른 사람의 후보로 나오지 않는다');
  await db.query('update public.profiles set is_admin = false where id = $1', [lender]);

  // 빌리기
  const ref = await refOf(lender);
  const mails = async () => Number(await one(`select count(*)::int r from public.hsummon_grants where user_id = $1 and kind = 'lend'`, [lender]));
  // (후보는 무작위라, 모두 lender 를 후보로 받은 것으로 맞춘다)
  for (const u of [b1, b2, b3, b4, b5]) { await step(u, 'hpFind'); await patch(u, (s) => { s.hp!.list = [{ i: ref, n: p1[0].n, s: p1[0].s }]; }); }
  const go = await step(b1, 'start', ['stage', 3, 0, ref]);
  ok(go.state.run!.my[go.state.run!.hp!.at]!.c === p1[0].s.c && go.state.run!.u![go.state.run!.hp!.at] === 0, '빌린 캐릭터가 전투에 들어간다');
  ok(Number(await one('select count(*)::int r from public.hsummon_lend_uses where borrower = $1 and lender = $2 and day = $3', [b1, lender, today])) === 1 && (await mails()) === 1, '빌린 기록 한 줄 · 빌려준 쪽 우편 한 통');
  await step(b1, 'start', ['stage', 3, 0, ref]);
  ok((await mails()) === 1, '같은 사람이 또 빌려도 우편은 한 통');
  // 동시 요청: 같은 버전을 읽은 두 저장 가운데 하나만 된다
  const both = await svc('select public.hsummon_load($1) r', [b1]);
  const commit = (u: string, v: number, st: unknown, soc: unknown) => svcErr('select public.hsummon_commit_soc($1, $2, $3, 0, $4, null, $5) r', [u, v, JSON.stringify(st), [], JSON.stringify(soc)]);
  const twice = [await commit(b1, both.version, both.state, { lend: ref }), await commit(b1, both.version, both.state, { lend: ref })];
  ok(twice[0] === '' && twice[1].includes('conflict') && Number(await one('select count(*)::int r from public.hsummon_lend_uses where borrower = $1 and day = $2', [b1, today])) === 3, '같은 때 온 두 요청은 하나만 저장된다 (3번째)');
  // 상태의 횟수를 되돌려도 표가 막고, 저장까지 되돌아간다
  await patch(b1, (s) => { s.hp!.used = 0; });
  const v0 = Number((await svc('select public.hsummon_load($1) r', [b1])).version);
  ok((await step(b1, 'start', ['stage', 3, 0, ref]).then(() => '', (e) => (e as Error).message)).includes('no entry') && Number((await svc('select public.hsummon_load($1) r', [b1])).version) === v0, '하루 4번째는 표가 막는다 (저장도 되돌아간다)');
  ok(/check constraint|violates/.test(await db.query('insert into public.hsummon_lend_uses (borrower, day, n) values ($1, $2, 4)', [b1, today]).then(() => '', (e: Error) => e.message)), '표 자체가 4번째 줄을 받지 않는다');
  for (const u of [b2, b3, b4]) await step(u, 'start', ['stage', 3, 0, ref]);
  ok((await mails()) === HP.pay, '빌려준 쪽 우편은 하루 3통까지 (네 사람이 빌려도)');
  // 후보를 받은 뒤에 차단했거나 거뒀으면
  await db.query('insert into public.user_blocks (user_id, blocked) values ($1, $2)', [lender, b5]);
  ok((await step(b5, 'start', ['stage', 3, 0, ref]).then(() => '', (e) => (e as Error).message)).includes('no helper'), '후보를 받은 뒤에 차단해도 빌릴 수 없다');
  await db.query('delete from public.user_blocks');
  await step(lender, 'hpSet', [-1]);
  ok((await step(b5, 'start', ['stage', 3, 0, ref]).then(() => '', (e) => (e as Error).message)).includes('no helper') && (await pool(b5)).every((x) => x.i !== ref), '거두면 빌릴 수 없고 후보에서도 빠진다');
  const own = await svc('select public.hsummon_load($1) r', [b5]);
  ok((await commit(b5, own.version, own.state, { lend: await refOf(b5) })).includes('no helper'), '나 자신은 빌릴 수 없다');
  const got = (await step(lender, 'ping')).state.mail.filter((m) => m.t === '내 캐릭터를 빌려줬어요');
  ok(got.length === HP.pay && got.every((m) => m.r.gold === HP.reward.gold && Object.keys(m.r).length === 1), '빌려준 보상 = 규칙의 HP.reward');
  const lent = Number(await one('select count(*)::int r from public.hsummon_lend_uses where lender = $1', [lender]));
  await db.query('delete from public.profiles where id = $1', [lender]);
  ok(lent > 0 && Number(await one('select count(*)::int r from public.hsummon_lend where user_id = $1', [lender])) === 0 && Number(await one('select count(*)::int r from public.hsummon_lend_uses where borrower = $1', [b1])) === 3, '빌려준 사람이 계정을 지워도 빌린 횟수는 남는다');
}

// ---------- 아레나 방어 전투 다시 보기 (*_hsummon_arena_replay.sql) ----------
{
  const atk = await signUp('rpatk'), def = await signUp('rpdef'), other = await signUp('rpother');
  for (const q of [`select public.hsummon_arena_replay('${def}', 1) r`, `select public._hsummon_replay_put('${def}', null, '{}'::jsonb) r`, 'select count(*) r from public.hsummon_arena_replay', 'delete from public.hsummon_arena_replay returning 1 r',
    `insert into public.hsummon_arena_replay (log_id, rules, data) values (1, 1, '{}') returning 1 r`]) ok(/permission denied/.test(await err(def, q)), `다시 보기: 기기는 못 건드린다: ${q.slice(0, 60)}`);
  for (const u of [atk, def, other]) {
    await step(u, 'starter', ['k_fire']);
    await patch(u, (s) => {
      s.stars = s.stars.map((x, i) => (i < AR.open ? 3 : x));
      s.chars = ['k_fire', 'k_water', 'k_wind', 'k_earth'].map((c, i) => ({ u: 500 + i, c, st: 3, lv: 45, tr: 0, lk: 0, g: [0, 0, 0] }));
      s.nid = 600; s.team = [500, 501, 502, 503];
    });
    await step(u, 'arFind');
  }
  /** atk 가 def 의 방어 팀과 한 판 (상대 목록은 손으로 맞춘다) */
  const duel = async () => {
    const team = (await svc('select public.hsummon_load($1) r', [def])).state.ar.snap;
    await patch(atk, (s) => { s.ar.opp = [{ id: def, bot: 0, n: 'rpdef', r: 1000, pw: 9999, team, done: 0 }]; s.ar.hit = []; s.ar.used = 0; });
    const run = (await step(atk, 'start', ['arena', 0])).state.run!;
    const inputs = autoPlay(run.my, [run.foe!], run.seed, { duel: true }).inputs;
    return { run, inputs, r: await step(atk, 'finish', [inputs]) };
  };
  const d = await duel();
  const log = (await step(def, 'ping')).state.ar.log;
  ok(log.length === 1 && log[0].v === d.run.v && log[0].n === 'rpatk', '방어 기록에 다시 보기의 규칙 버전이 온다');
  const id = log[0].i;
  const seen = (await step(def, 'arReplay', [id])).out.replay as ArReplay;
  const again = replay(seen.my, [seen.foe], seen.seed, { duel: true }, seen.inputs);
  ok(!!again && again.win === d.r.out.win && again.rounds === d.r.out.rounds && seen.win === d.r.out.win && seen.mine && seen.n === 'rpatk', '방어한 사람: 꺼내서 다시 돌리면 그 전투와 같은 결과');
  ok(!((await step(atk, 'arReplay', [id])).out.replay as ArReplay).mine, '공격한 사람도 볼 수 있다');
  ok(!JSON.stringify(await svc('select public.hsummon_arena_replay($1, $2) r', [def, id])).includes(atk), '계정 번호는 나가지 않는다');
  ok((await svcErr('select public.hsummon_arena_replay($1, $2) r', [other, id])).includes('no replay') && (await svcErr('select public.hsummon_arena_replay($1, $2) r', [boss, id])).includes('no replay') && (await svcErr('select public.hsummon_arena_replay($1, 99999999) r', [def])).includes('no replay'), '남의 다시 보기는 없는 번호와 똑같이 거절된다');
  // 옛 함수로 저장하면 (배포 사이) 기록만 남고 다시 보기는 없다
  const l = await svc('select public.hsummon_load($1) r', [atk]);
  await svc('select public.hsummon_commit_ar($1, $2, $3, 0, $4, $5) r', [atk, l.version, JSON.stringify(l.state), [], JSON.stringify({ f: { def, win: true, d: 5, dd: -1 } })]);
  const l2 = (await step(def, 'ping')).state.ar.log;
  ok(l2.length === 2 && l2[0].v === undefined && l2[1].v === d.run.v, '옛 함수로 저장한 판은 다시 보기 없이 기록만 남는다');
  // 이상한 입력은 붙지 않고 전투 결과는 저장된다
  const l3 = await svc('select public.hsummon_load($1) r', [atk]);
  await svc('select public.hsummon_commit_soc($1, $2, $3, 0, $4, $5, $6) r', [atk, l3.version, JSON.stringify(l3.state), [], JSON.stringify({ f: { def, win: true, d: 5, dd: -1 } }), JSON.stringify({ rec: { rules: 7, my: [], foe: [], seed: 1, inputs: 'x'.repeat(50) } })]);
  ok((await step(def, 'ping')).state.ar.log[0].v === undefined && Number(await one('select count(*)::int r from public.hsummon_arena_replay')) === 1, '꼴이 이상한 다시 보기는 붙지 않는다 (결과는 저장된다)');
  // 보관: 최근 10개
  for (let i = 0; i < 11; i++) await duel();
  const kept = Number(await one('select count(*)::int r from public.hsummon_arena_replay v join public.hsummon_arena_log l on l.id = v.log_id where l.def_user = $1', [def]));
  ok(kept === AR.log && (await step(def, 'ping')).state.ar.log.every((x) => x.v === d.run.v), `방어자마다 최근 ${AR.log}개만 남는다`);
  // 기간
  const newest = (await step(def, 'ping')).state.ar.log[0].i;
  await db.query(`update public.hsummon_arena_replay set at = now() - interval '15 days' where log_id = $1`, [newest]);
  ok((await step(def, 'ping')).state.ar.log[0].v === undefined && (await svcErr('select public.hsummon_arena_replay($1, $2) r', [def, newest])).includes('no replay'), '14일이 지나면 볼 수 없다');
  const prune = String(await one(`select cmd r from cron.jobs where name = 'sia-hsummon-replay-prune' and sched = '12 20 * * *'`));
  await db.exec(prune);
  ok(Number(await one('select count(*)::int r from public.hsummon_arena_replay where log_id = $1', [newest])) === 0, '크론이 지난 것을 지운다');
  ok(Number(await one('select max(pg_column_size(data))::int r from public.hsummon_arena_replay')) < 8000, '한 판의 크기는 8KB 아래');
  await db.query('delete from public.profiles where id = $1', [def]);
  ok(Number(await one('select count(*)::int r from public.hsummon_arena_replay')) === 0, '방어한 사람이 계정을 지우면 다시 보기도 사라진다');
}

// ---------- 이모지가 잘리는 자리 · 이 게임의 권한 전체 ----------
{
  const u = await signUp('hsumtext');
  await db.query(`insert into public.hsummon_grants (user_id, kind, ref, title, reward) values ($1, 'coupon', 'EMOJI', $2, '{"gold": 5}')`, [u, 'x'.repeat(39) + '😀']);
  await step(u, 'starter', ['k_fire']);
  const s = (await step(u, 'saveTeam', [0, '가나다라마바사😀'])).state;
  ok(s.teams[0].n === '가나다라마바사' && s.mail.length === 1, '이모지가 잘리는 팀 이름 · 우편 제목도 저장된다');
  const { state, version } = await svc('select public.hsummon_load($1) r', [u]);
  state.teams[0].n = '가나다라마바사😀'.slice(0, 8);
  ok((await svcErr('select public.hsummon_commit($1, $2, $3, 0, $4) r', [u, version, JSON.stringify(state), []])) !== '', '(반쪽 글자가 남으면 DB 는 저장을 거절한다)');
  const fns = (await db.query(`select p.proname n, p.prosecdef d, coalesce(array_to_string(p.proconfig, ','), '') c, p.prorettype = 'trigger'::regtype t,
      has_function_privilege('anon', p.oid, 'execute') an, has_function_privilege('authenticated', p.oid, 'execute') au
    from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname = 'public' and p.proname like '%hsummon%'`)).rows as Row[];
  ok(fns.length > 30 && fns.every((x) => !x.d || /search_path=/.test(x.c)), `security definer 함수는 모두 search_path 가 있다 (${fns.length}개)`);
  const open = fns.filter((x) => x.an || (x.au && !x.n.startsWith('admin_hsummon_'))).map((x) => x.n);
  ok(!open.length, '기기가 부를 수 있는 함수는 관리자 확인을 하는 admin_hsummon_* 뿐이다 ' + open.join(' '));
  const tabs = (await db.query(`select c.relname n, c.relrowsecurity r, has_table_privilege('anon', c.oid, 'select,insert,update,delete') an, has_table_privilege('authenticated', c.oid, 'select,insert,update,delete') au
    from pg_class c join pg_namespace s on s.oid = c.relnamespace where s.nspname = 'public' and c.relkind = 'r' and c.relname like 'hsummon%'`)).rows as Row[];
  const loose = tabs.filter((x) => !x.r || x.an || x.au).map((x) => x.n);
  ok(tabs.length > 10 && !loose.length, `표는 모두 RLS 가 켜져 있고 기기의 권한이 없다 (${tabs.length}개) ` + loose.join(' '));
}

// ---------- 캐릭터 삭제 ----------
await db.query('delete from public.profiles where id = $1', [b]);
ok(Number(await one('select count(*)::int r from public.hsummon_profiles where user_id = $1', [b])) === 0 && Number(await one('select count(*)::int r from public.hsummon_grants where user_id = $1', [b])) === 0, '프로필을 지우면 같이 지워진다');
ok(Number(await one('select count(*)::int r from public.hsummon_coupon_uses where user_id = $1', [b])) === 0 && Number(await one('select count(*)::int r from public.hsummon_coupon_tries where user_id = $1', [b])) === 0, '쿠폰 기록도 같이 지워진다');

console.log(`\n${checks - fails}/${checks} 통과`);
process.exit(fails ? 1 : 0);
