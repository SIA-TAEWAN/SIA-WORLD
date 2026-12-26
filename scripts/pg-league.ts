/**
 * 20261207050049_casino_weekly_league.sql (+ 20261207074431_league_matgo.sql 맞고) 을 실제 Postgres(PGlite)에서 확인한다 (모든 마이그레이션을 올린 뒤):
 *   - 주 계산 · 종목 순환(기준 주 2026-12-07 = 포커 → 홀덤 → 블랙잭 → 맞고) · 관리자 끄기 / 종목 바꾸기
 *   - 맞고 주: 리그 방(나 + AI 1) · 리그 칩 정산(지갑 냥 그대로) · 나가리도 1판 · 700 미만이면 끝 · game_open:matgo
 *   - league_enter: 리그 방(나 + AI 3, 비밀번호) · 이번 주 종목만 · 같은 방으로 돌아오기 · 남은 못 들어옴
 *   - begin_round / apply_round_result: 리그 칩에만 정산(지갑 · 해피코인 그대로, play_marks 남김), 판 수 +1, 10판 · 칩 100 미만이면 시작 안 함,
 *     같은 판 두 번 정산 안 함, 보통 방은 예전 그대로
 *   - 정산: 순위(칩 → 판 수 적은 순 → 먼저 도달) · 관리자 제외 · 200 · 100 · 50 · 두 번 안 줌 · 정산 뒤 끝난 판은 반영 안 함 · 알림 한 번
 *   - 업적(league_win1 · league_top3) · 받은 해피코인 합계 · 주말 이벤트 '카지노 한 판' 판정
 *
 *   node --experimental-strip-types scripts/pg-league.ts <pg 폴더> [마이그레이션 폴더]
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
await db.exec(`update public.app_settings set value = 'true'::jsonb where key like 'game_open:%'`);

let fails = 0;
let checks = 0;
const ok = (cond: boolean, msg: string) => {
  checks++;
  console.log(`${cond ? 'OK  ' : 'FAIL'} ${msg}`);
  if (!cond) fails++;
};
// 새 계정 보상 잠금(_reward_lock, scripts/pg-reward-lock.ts 가 따로 확인)에 걸리지 않게 잠금이 생기기 전에 가입한 것으로 둔다
// (잠긴 계정은 주말 이벤트 보상을 못 받는다: weekend_event 의 granted 가 false)
const signUp = async (login: string): Promise<string> => {
  const id = (await db.query('insert into auth.users (email, raw_user_meta_data) values ($1, $2) returning id', [`user${login}@sia-world.local`, { nickname: login }])).rows[0].id;
  await db.query(`update public.profiles set created_at = timestamptz '2026-12-01 00:00:00+00' where id = $1`, [id]);
  return id;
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
  try {
    await as(uid, sql, params, role);
    return '';
  } catch (e) {
    return (e as Error).message;
  }
}
const one = async (sql: string, params: unknown[] = []): Promise<any> => ((await db.query(sql, params)).rows as Row[])[0]?.r;
const svc = (sql: string, params: unknown[] = []) => as(null, sql, params, 'service_role');
const today = (d: string) => db.exec(`create or replace function public._kst_today() returns date language sql stable as $$ select date '${d}' $$`);
const entry = (u: string, wk = '2026-12-07') => db.query('select * from public.league_entries where week = $1 and user_id = $2', [wk, u]).then((r) => r.rows[0] as Row | undefined);
const wallet = (u: string) => db.query('select chips, sia_coins from public.wallets where user_id = $1', [u]).then((r) => r.rows[0] as Row);
const enter = (u: string, game: string, av: string) => as(u, 'select public.league_enter($1, $2) r', [game, av]);
/** 한 판: 레디 → begin_round → 정산(deltas) → finish_round. 시작하지 못했으면 null */
async function round(u: string, room: string, deltas: Record<string, number>): Promise<number | null> {
  await as(u, 'select public.set_ready($1, true) r', [room]);
  const n = await svc('select public.begin_round($1) r', [room]);
  if (n == null) return null;
  await svc('select public.apply_round_result($1, $2, $3) r', [room, n, JSON.stringify(deltas)]);
  await svc('select public.finish_round($1) r', [room]);
  return n;
}

// ---------- 1. 주 · 종목 순환 ----------
for (const [wk, g] of [['2026-12-07', 'poker'], ['2026-12-14', 'holdem'], ['2026-12-21', 'blackjack'], ['2026-12-28', 'poker'], ['2027-01-04', 'holdem'], ['2026-11-30', 'blackjack'], ['2026-11-23', 'holdem']]) {
  ok((await one('select public._league_auto_game($1::date) r', [wk])) === g, `${wk} 주 자동 종목 ${g}`);
}
ok(String(await one(`select public._league_week('2026-12-13'::date)::text r`)) === '2026-12-07', '일요일 → 그 주 월요일');
ok(String(await one(`select public._league_week('2026-12-14'::date)::text r`)) === '2026-12-14', '월요일 → 그날');
ok((await one(`select count(*)::int r from cron.jobs where name = 'sia-league-weekly' and sched = '15 15 * * 0'`)) === 1, 'cron: 월요일 00:15 KST');

// ---------- 2. 권한 ----------
const u1 = await signUp('lg1');
ok(/permission denied/.test(await err(null, 'select public.league_status() r', [], 'anon')), 'anon 은 league_status 못 부름');
for (const f of ["_league_settle('2026-12-07')", '_league_settle_due()', "_league_apply(gen_random_uuid(), 1, '{}')", "_league_can_play(auth.uid(), '2026-12-07', 'poker')", '_league_now()']) {
  ok(/permission denied/.test(await err(u1, `select public.${f} r`)), `authenticated 는 ${f} 거절`);
}
for (const t of ['league_entries', 'league_prizes', 'league_weeks']) {
  ok(/permission denied/.test(await err(u1, `select count(*) r from public.${t}`)), `${t} 직접 읽기 거절`);
}

// ---------- 3. 참가 · 리그 방 ----------
await today('2026-12-09');
let st = await as(u1, 'select public.league_status() r');
ok(st?.active === true && st?.game === 'poker' && st?.week === '2026-12-07' && st?.me === null && st?.participants === 0, `이번 주 포커 (${JSON.stringify(st)})`);
ok(/league game/.test(await err(u1, `select public.league_enter('holdem', 'tiger') r`)), '이번 주 종목이 아니면 거절');
const room1 = await enter(u1, 'poker', 'tiger');
ok(typeof room1 === 'string', '리그 방 만들기');
const rm = (await db.query('select * from public.game_rooms where id = $1', [room1])).rows[0] as Row;
ok(String(rm.league_week).startsWith('2026-12-07') || rm.league_week?.toISOString?.().startsWith('2026-12-0'), `방의 league_week (${rm.league_week})`);
ok(rm.has_password === true && rm.base_unit === 100 && rm.game === 'poker', '비밀번호 · 기본 100 · 포커');
ok((await one('select count(*)::int r from public.room_seats where room_id = $1 and user_id is null', [room1])) === 3, 'AI 3자리');
ok(Number((await entry(u1))?.chips) === 30000 && (await entry(u1))?.plays === 0, '리그 칩 30,000');
ok((await enter(u1, 'poker', 'tiger')) === room1, '다시 부르면 같은 방');
const u2 = await signUp('lg2');
ok(/wrong password/.test(await err(u2, `select public.join_room($1, '', 'ox') r`, [room1])), '다른 사람은 리그 방에 못 들어옴');
const chips0 = Number((await wallet(u1)).chips);

// ---------- 4. 판 정산 ----------
const r1 = await round(u1, room1, { 0: -500, 1: 300, 2: 200, 3: 0 });
ok(r1 === 1, '첫 판 시작');
let e1 = await entry(u1);
ok(Number(e1?.chips) === 29500 && e1?.plays === 1, `리그 칩 29,500 · 1판 (${e1?.chips}, ${e1?.plays})`);
ok(Number((await wallet(u1)).chips) === chips0, '지갑 칩 그대로');
ok((await one(`select count(*)::int r from public.sia_coin_logs where user_id = $1`, [u1])) === 0, '해피코인 판 보상 없음');
ok((await one(`select count(*)::int r from public.play_marks where user_id = $1 and game = 'poker'`, [u1])) === 1, 'play_marks 에 판 끝냄');
ok((await one(`select count(*)::int r from public.wallet_logs where user_id = $1 and reason = 'game'`, [u1])) === 0, '지갑 기록 없음');
ok((await svc('select public.apply_round_result($1, 1, $2) r', [room1, JSON.stringify({ 0: -9000 })])) === false, '같은 판 두 번 정산 안 함');
ok(Number((await entry(u1))?.chips) === 29500, '두 번째 정산은 반영 안 됨');
for (let i = 2; i <= 10; i++) await round(u1, room1, { 0: i === 5 ? 1000 : 0, 1: 0 });
e1 = await entry(u1);
ok(e1?.plays === 10 && Number(e1?.chips) === 30500, `10판 · 30,500 (${e1?.plays}, ${e1?.chips})`);
ok((await round(u1, room1, { 0: 0 })) === null, '10판이면 더 시작하지 않음');
ok((await one('select ready r from public.room_seats where room_id = $1 and user_id = $2', [room1, u1])) === false, '레디가 풀린다');
st = await as(u1, 'select public.league_status() r');
ok(st?.me?.over === true && st?.me?.plays === 10 && st?.me?.place === 1 && st?.participants === 1, `내 상태 끝 · 1위 (${JSON.stringify(st?.me)})`);
await as(u1, 'select public.leave_room($1) r', [room1]);
ok(/league over/.test(await err(u1, `select public.league_enter('poker', 'tiger') r`)), '10판 한 뒤 다시 참가 못 함');

// 올인: 칩보다 많이 잃어도 0 까지, 그 뒤 시작 안 함
const room2 = await enter(u2, 'poker', 'ox');
// 쉰 판(deltas 에 내 자리 없음 — 블랙잭 쉬기 · 베팅 시간 초과)은 판 수에 넣지 않는다
await round(u2, room2, { 1: 100, 2: -100 });
ok((await entry(u2))?.plays === 0 && Number((await entry(u2))?.chips) === 30000, `쉰 판은 0판 · 칩 그대로 (${(await entry(u2))?.plays})`);
await round(u2, room2, { 0: -50000 });
const e2 = await entry(u2);
ok(Number(e2?.chips) === 0 && e2?.plays === 1, `올인 → 0칩 (${e2?.chips})`);
ok((await round(u2, room2, { 0: 0 })) === null, '0칩이면 시작 안 함 (충전 없음)');

ok((await one(`select public._league_min_chips('holdem') r`)) === 200 && (await one(`select public._league_min_chips('poker') r`)) === 100, '한 판 최소 칩: 홀덤 200 (빅 블라인드) · 포커 100');
// 판 도중 나간 판도 1판
const u3 = await signUp('lg3');
const room3 = await enter(u3, 'poker', 'rat');
await as(u3, 'select public.set_ready($1, true) r', [room3]);
const n3 = await svc('select public.begin_round($1) r', [room3]);
await as(u3, 'select public.leave_room($1) r', [room3]);
await svc('select public.apply_round_result($1, $2, $3) r', [room3, n3, JSON.stringify({ 0: -100 })]);
await svc('select public.finish_round($1) r', [room3]);
ok((await entry(u3))?.plays === 1 && Number((await entry(u3))?.chips) === 29900, '나간 판도 1판으로 · 리그 칩에서');
ok((await one('select count(*)::int r from public.game_rooms where id = $1', [room3])) === 0, '사람이 없으면 방은 사라진다');
// 돌아오면 새 방으로 이어서
const room3b = await enter(u3, 'poker', 'rat');
ok(room3b !== room3 && typeof room3b === 'string', '다시 참가하면 새 리그 방');
await as(u3, 'select public.leave_room($1) r', [room3b]);

// 동점: 칩 같으면 판 수 적은 사람 → 먼저 도달한 사람
const u4 = await signUp('lg4');
const u5 = await signUp('lg5');
const u6 = await signUp('lgadmin');
await db.query('update public.profiles set is_admin = true where id = $1', [u6]);
for (const [u, av, rounds] of [[u4, 'dog', 2], [u5, 'pig', 1]] as [string, string, number][]) {
  const r = await enter(u, 'poker', av);
  for (let i = 0; i < rounds; i++) await round(u, r, { 0: 0 });
  await as(u, 'select public.leave_room($1) r', [r]);
}
// u3: 9,900 / 1판, u5: 10,000 / 1판, u4: 10,000 / 2판, u1: 10,500 / 10판, u2: 0 / 1판
const r6 = await enter(u6, 'poker', 'horse');
await round(u6, r6, { 0: 50000 });
await as(u6, 'select public.leave_room($1) r', [r6]);
const board = await as(u1, 'select public.league_board() r');
const order = (board?.rows ?? []).map((r: Row) => r.nickname).join(',');
ok(order === 'lg1,lg5,lg4,lg3,lg2', `이번 주 순위 — 관리자는 빼고 (${order})`);
ok(board?.total === 5 && board?.mine?.place === 1 && board?.game === 'poker', `보드 total · 내 줄 (${JSON.stringify(board?.mine)})`);
const stAdmin = await as(u6, 'select public.league_status() r');
ok(stAdmin?.me?.place == null && stAdmin?.participants === 5, `관리자는 순위 없음 · 참가자 수에서 빠짐 (${JSON.stringify(stAdmin?.me)})`);
ok((await as(u4, 'select public.league_status() r'))?.me?.place === 3, '보통 사람 순위도 관리자 빼고');
ok(/league started/.test(await err(u6, `select public.set_league_game('holdem') r`)), '판이 시작된 주는 종목을 못 바꿈');

// 주말 이벤트: 토요일에 리그 판을 끝내면 카지노 한 판으로 친다
await today('2026-12-12');
await db.exec(`update public.app_settings set value = '"casino"'::jsonb where key = 'weekend_game'`);
const u7 = await signUp('lg7');
const r7 = await enter(u7, 'poker', 'snake');
const w0 = await as(u7, 'select public.weekend_event() r');
ok(w0?.game === 'casino' && w0?.played === false, '주말: 리그 판 전에는 안 함');
await round(u7, r7, { 0: -100 });
// (PGlite 는 진짜 시계라 판 시각이 오늘(12-07)이다: 토요일에 끝낸 판으로 옮긴다)
await db.query(`update public.play_marks set created_at = '2026-12-12 12:00+09' where user_id = $1`, [u7]);
const w1 = await as(u7, 'select public.weekend_event() r');
ok(w1?.played === true && w1?.granted === true, `주말: 리그 판으로 보상 (${JSON.stringify(w1)})`);
// 일요일 밤에 시작해 정산 뒤에 끝난 판
await as(u7, 'select public.set_ready($1, true) r', [r7]);
const late = await svc('select public.begin_round($1) r', [r7]);
ok(late != null, '일요일 밤 판 시작');

// ---------- 5. 정산 ----------
await today('2026-12-14');
const coinsBefore = Object.fromEntries(await Promise.all([u1, u5, u4, u6].map(async (u) => [u, (await wallet(u)).sia_coins])));
const given = await one('select public._league_settle_due() r');
ok(given === 3, `상금 3명 (${given})`);
const prizes = (await db.query('select place, user_id, coins from public.league_prizes order by place')).rows as Row[];
ok(prizes.map((p) => `${p.place}:${p.user_id === u1 ? 'lg1' : p.user_id === u5 ? 'lg5' : p.user_id === u4 ? 'lg4' : '?'}:${p.coins}`).join(',') === '1:lg1:200,2:lg5:100,3:lg4:50',
  `관리자 빼고 1 · 2 · 3등 200 · 100 · 50 (${JSON.stringify(prizes.map((p) => [p.place, p.coins]))})`);
for (const [u, c] of [[u1, 200], [u5, 100], [u4, 50], [u6, 0]] as [string, number][]) {
  ok((await wallet(u)).sia_coins - coinsBefore[u] === c, `해피코인 +${c}`);
}
ok((await one(`select count(*)::int r from public.sia_coin_logs where game in ('league', 'poker')`)) === 0, '상금은 sia_coin_logs 에 안 씀');
ok((await entry(u6))?.final_place === null && (await entry(u1))?.final_place === 1 && (await entry(u2))?.final_place === 6 && (await entry(u7))?.final_place === 5, '최종 순위 정리 (관리자 없음)');
ok((await one('select public._league_settle_due() r')) === 0, '두 번 정산 안 함');
ok((await one(`select public._league_settle('2026-12-14') r`)) === 0, '이번 주는 정산 안 함');
ok((await one(`select count(*)::int r from public.game_rooms where league_week = '2026-12-07' and status = 'waiting'`)) === 0, '지난 주 대기 리그 방 치움');
// 정산 뒤에 끝난 판은 반영 안 함
const before7 = Number((await entry(u7))?.chips);
await svc('select public.apply_round_result($1, $2, $3) r', [r7, late, JSON.stringify({ 0: 5000 })]);
await svc('select public.finish_round($1) r', [r7]);
ok(Number((await entry(u7))?.chips) === before7, '정산 뒤 끝난 판은 리그 칩에 안 들어감');
ok((await round(u7, r7, { 0: 0 })) === null, '지난 주 리그 방은 시작 안 함');
// 알림 한 번
const n1 = await as(u1, 'select public.league_notices() r');
ok(Array.isArray(n1) && n1.length === 1 && n1[0].place === 1 && n1[0].coins === 200 && n1[0].game === 'poker', `알림 (${JSON.stringify(n1)})`);
ok((await as(u1, 'select public.league_notices() r'))?.length === 0, '알림은 한 번만');
// 업적
const ach = await as(u1, 'select public.check_achievements() r');
ok(ach?.fresh?.includes('league_win1') && ach?.fresh?.includes('league_top3'), `업적 우승 · 입상 (${JSON.stringify(ach?.fresh)})`);
ok(Number(ach?.stats?.coins) >= 200 && ach?.stats?.league_wins === 1, `받은 해피코인에 상금 (${ach?.stats?.coins})`);
const ach5 = await as(u5, 'select public.check_achievements() r');
ok(!ach5?.fresh?.includes('league_win1') && ach5?.fresh?.includes('league_top3'), '2등은 입상만');

// ---------- 6. 다음 주 · 지난 주 우승자 ----------
st = await as(u1, 'select public.league_status() r');
ok(st?.game === 'holdem' && st?.week === '2026-12-14' && st?.me === null, `다음 주 홀덤 (${st?.game})`);
const b2 = await as(u1, 'select public.league_board() r');
ok(b2?.last?.week === '2026-12-07' && b2?.last?.game === 'poker' && b2?.last?.top?.length === 3 && b2?.last?.top?.[0]?.nickname === 'lg1', `지난 주 우승자 (${JSON.stringify(b2?.last)})`);
ok(b2?.total === 0, '이번 주는 아직 아무도 없음');

// ---------- 7. 관리자 ----------
ok(/not admin/.test(await err(u1, `select public.set_league_game('blackjack') r`)), '보통 사람은 종목 못 바꿈');
ok(/bad value/.test(await err(u6, `select public.set_league_game('roulette') r`)), '룰렛은 안 됨');
const r12 = await enter(u1, 'holdem', 'tiger');  // 참가만 하고 판은 안 함 → 종목을 바꾸면 따라 옮긴다
await as(u1, 'select public.leave_room($1) r', [r12]);
await as(u6, `select public.set_league_game('blackjack') r`);
ok((await as(u1, 'select public.league_status() r'))?.game === 'blackjack', '관리자가 블랙잭으로');
ok((await entry(u1, '2026-12-14'))?.game === 'blackjack', '판 안 한 참가자는 새 종목으로');
ok((await as(u6, 'select public.league_admin_info() r'))?.setting === 'blackjack', '관리자 정보: 이번 주에 고른 종목');
// 고른 종목은 그 주만: 다음 주는 다시 자동 차례 (12-21 = 블랙잭 차례라 그다음 주 12-28 포커로 본다)
await today('2026-12-28');
ok((await as(u1, 'select public.league_status() r'))?.game === 'poker', '관리자가 고른 종목은 그 주만, 다음 주는 자동 차례');
await today('2026-12-14');
await as(u6, `select public.set_league_game('off') r`);
st = await as(u1, 'select public.league_status() r');
ok(st?.active === false && st?.off === true, '끄기');
ok(/league closed/.test(await err(u1, `select public.league_enter('holdem', 'tiger') r`)), '꺼지면 참가 못 함');
await as(u6, `select public.set_league_game('auto') r`);
ok((await as(u1, 'select public.league_status() r'))?.game === 'holdem', '자동으로 되돌리면 차례 종목(홀덤)');
const info = await as(u6, 'select public.league_admin_info() r');
ok(info?.setting === 'auto' && info?.auto === 'holdem' && info?.next === 'blackjack', `관리자 정보 (${JSON.stringify(info)})`);
// 닫힌 카지노
await db.exec(`update public.app_settings set value = 'false'::jsonb where key = 'game_open:casino'`);
ok(/game closed/.test(await err(u1, `select public.league_enter('holdem', 'tiger') r`)), '카지노가 닫히면 참가 못 함');
await db.exec(`update public.app_settings set value = 'true'::jsonb where key = 'game_open:casino'`);

// ---------- 7b. 맞고 주 (20261207074431_league_matgo.sql) ----------
// 맞고는 이제 고를 수 없다 (20261227090200_tank_room_league.sql). 이미 맞고로 열린 주는 그대로 돌아가야 하므로 종목을 직접 적어서 본다
ok(/bad value/.test(await err(u6, `select public.set_league_game('matgo') r`)), '맞고는 고를 수 없다');
await db.exec(`update public.league_entries set game = 'matgo' where week = '2026-12-14';
  update public.league_weeks set game = 'matgo', picked_by = 'admin' where week = '2026-12-14'`);
st = await as(u1, 'select public.league_status() r');
ok(st?.game === 'matgo' && st?.open === true, `맞고로 열린 주 (${st?.game})`);
ok((await entry(u1, '2026-12-14'))?.game === 'matgo', '판 안 한 참가자는 맞고로');
ok((await as(u6, 'select public.league_admin_info() r'))?.setting === 'matgo', '관리자 정보: 맞고');
ok((await one(`select public._league_min_chips('matgo') r`)) === 700, '맞고 한 판 최소 리그 칩 700 (7점 × 100)');
ok(/league game/.test(await err(u1, `select public.league_enter('holdem', 'tiger') r`)), '맞고 주에는 홀덤 참가 거절');
const nyang0 = Number((await db.query('select nyang from public.wallets where user_id = $1', [u1])).rows[0].nyang);
const mg = await enter(u1, 'matgo', 'tiger');
const mgRoom = (await db.query('select * from public.game_rooms where id = $1', [mg])).rows[0] as Row;
ok(mgRoom.game === 'matgo' && mgRoom.base_unit === 100 && mgRoom.has_password === true, '맞고 리그 방 · 점당 100 · 비밀번호');
ok((await one('select count(*)::int r from public.room_seats where room_id = $1', [mg])) === 2
  && (await one('select count(*)::int r from public.room_seats where room_id = $1 and user_id is null', [mg])) === 1, '맞고 리그 방 = 나 + AI 1');
const logs0 = await one(`select count(*)::int r from public.sia_coin_logs where user_id = $1`, [u1]);
ok((await round(u1, mg, { 0: -1200, 1: 1200 })) != null, '맞고 리그 판 시작');
let em = await entry(u1, '2026-12-14');
ok(Number(em?.chips) === 28800 && em?.plays === 1, `맞고 리그 칩 28,800 · 1판 (${em?.chips}, ${em?.plays})`);
ok(Number((await db.query('select nyang from public.wallets where user_id = $1', [u1])).rows[0].nyang) === nyang0, '지갑 냥 그대로');
ok((await one(`select count(*)::int r from public.sia_coin_logs where user_id = $1`, [u1])) === logs0, '맞고 리그 판: 해피코인 판 보상 없음');
ok((await one(`select count(*)::int r from public.play_marks where user_id = $1 and game = 'matgo'`, [u1])) === 1, "play_marks 에 'matgo' (주말 이벤트 맞고 한 판)");
const reached = String(em?.reached_at);
await round(u1, mg, { 0: 0, 1: 0 });
em = await entry(u1, '2026-12-14');
ok(em?.plays === 2 && Number(em?.chips) === 28800 && String(em?.reached_at) === reached, '나가리도 1판 · 칩 · 도달 시각 그대로');
ok(/league started/.test(await err(u6, `select public.set_league_game('poker') r`)), '맞고 판이 시작된 주는 종목을 못 바꿈');
await db.query(`update public.league_entries set chips = 650 where week = '2026-12-14' and user_id = $1`, [u1]);
ok((await round(u1, mg, { 0: 0, 1: 0 })) === null, '리그 칩 700 미만이면 맞고 판 시작 안 함');
st = await as(u1, 'select public.league_status() r');
ok(st?.me?.over === true, '700 미만 → 이번 주 끝');
await as(u1, 'select public.leave_room($1) r', [mg]);
// 열림은 맞고 기준: 카지노가 닫혀도 맞고 주에는 참가, 맞고가 닫히면 못 함
const u9 = await signUp('lg9');
await db.exec(`update public.app_settings set value = 'false'::jsonb where key = 'game_open:casino'`);
const mg9 = await enter(u9, 'matgo', 'dog');
ok(typeof mg9 === 'string' && (await as(u9, 'select public.league_status() r'))?.open === true, '카지노가 닫혀도 맞고 주에는 참가');
await as(u9, 'select public.leave_room($1) r', [mg9]);
await db.exec(`update public.app_settings set value = 'true'::jsonb where key = 'game_open:casino'`);
await db.exec(`update public.app_settings set value = 'false'::jsonb where key = 'game_open:matgo'`);
ok(/game closed/.test(await err(u9, `select public.league_enter('matgo', 'dog') r`)), '맞고가 닫히면 참가 못 함');
ok((await as(u9, 'select public.league_status() r'))?.open === false, '맞고가 닫히면 open false');
await db.exec(`update public.app_settings set value = 'true'::jsonb where key = 'game_open:matgo'`);
// 보통 맞고 방은 그대로 (지갑 냥)
const u10 = await signUp('lg10');
await db.query('select public._ensure_wallet($1)', [u10]);
const nm = await as(u10, `select public.create_room('matgo', '', '', 100, 'ox') r`);
const ny10 = Number((await db.query('select nyang from public.wallets where user_id = $1', [u10])).rows[0].nyang);
await round(u10, nm, { 0: 900, 1: -900 });
ok(Number((await db.query('select nyang from public.wallets where user_id = $1', [u10])).rows[0].nyang) === ny10 + 900, '보통 맞고 방: 지갑 냥에 정산');
ok((await one(`select count(*)::int r from public.league_entries where user_id = $1`, [u10])) === 0, '보통 맞고 방: 리그와 상관없음');

// ---------- 8. 보통 방은 그대로 ----------
const u8 = await signUp('lg8');
await as(u8, 'select public.ensure_wallet() r').catch(() => undefined);
await db.query('select public._ensure_wallet($1)', [u8]);
const normal = await as(u8, `select public.create_room('poker', '', '', 100, 'tiger') r`);
const w8 = Number((await wallet(u8)).chips);
await round(u8, normal, { 0: 700, 1: -700 });
ok(Number((await wallet(u8)).chips) === w8 + 700, '보통 방: 지갑에 정산');
ok((await one(`select count(*)::int r from public.sia_coin_logs where user_id = $1`, [u8])) === 1, '보통 방: 해피코인 판 보상');
ok((await one(`select count(*)::int r from public.league_entries where user_id = $1`, [u8])) === 0, '보통 방: 리그와 상관없음');

// ---------- 9. 시작 칩 올리기 (league_chips_30000): 이번 주 참가자만 +20,000, 정산 끝난 주는 그대로 ----------
const topUp = readFileSync(join(migDir, readdirSync(migDir).find((f) => f.endsWith('_league_chips_30000.sql'))!), 'utf8');
const sums = async () => (await db.query(`select e.week::text w, count(*)::int n, sum(chips)::bigint c, (max(w.settled_at) is not null) settled
  from public.league_entries e join public.league_weeks w using (week) group by 1 order by 1`)).rows as Row[];
const before9 = await sums();
await db.exec(topUp);
const after9 = await sums();
ok(before9.some((r) => r.settled) && before9.some((r) => !r.settled), '정산한 주와 이번 주가 모두 있다');
ok(before9.every((r, i) => Number(after9[i].c) - Number(r.c) === (r.settled ? 0 : 20000 * r.n)), `이번 주만 한 사람에 20,000 (${JSON.stringify(after9, (_, v) => (typeof v === 'bigint' ? Number(v) : v))})`);

console.log(`
${checks - fails}/${checks} 통과`);
if (fails) process.exit(1);
