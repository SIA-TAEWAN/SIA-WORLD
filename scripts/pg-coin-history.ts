/**
 * 20261225090507_coin_history.sql (my_coin_history — 로비 '📒 코인 내역') 을 실제 Postgres(PGlite)에서 확인한다 (모든 마이그레이션을 올린 뒤):
 *   A. 권한 · 모양: anon 거절, 로그인 없으면 need login, 인자 없는 정의 하나뿐, stable · security definer · search_path
 *   B. 완전성 (가장 중요): 새 계정에 '진짜' 지급 · 차감 함수를 종류마다 돌린 뒤 내역의 합(sum rows.c) = 지갑(wallets.sia_coins)
 *        _grant_sia_coin · claim_attendance · _mission_add · _block_mission_add · _fruit_mission_add · idle_commit · weekend_event ·
 *        community_event_claim · _daily_top_settle · _league_settle · _pleague_settle · admin_send_coins · _invite_settle(invite_status) ·
 *        _spend_sia_coin (buy_cosmetic · knights_pay 포함)
 *      종류마다 부호 · 금액 · 묶음(판은 날짜 · 게임별, 쓴 것은 건별), 날짜 내림차순, 0 코인 줄 없음
 *   C. 남의 줄이 섞이지 않는다 · 다른 사람의 id · 닉네임이 어떤 줄에도 없다 (초대 줄도 금액만)
 *   D. 30일 경계: 첫 날 0시(한국 시간)부터, 그 전 것은 없다 (시각 표 · 날짜 표 모두) · 0 코인 줄 없음 · 초대한 쪽은 날짜별 한 줄
 *   E. 쓴 줄 200건에서 자르기: more · spent 는 전부 센 값
 *   F. 읽기는 아무 표도 바꾸지 않는다 (트랜잭션에 XID 가 생기지 않는다 · 표 내용이 그대로)
 *   G. 끝으로 이 검사에서 만든 모든 계정에 대해 got − spent = balance = 지갑
 * 이 검사 DB 에서만 두 함수를 바꿔 둔다 (운영 정의는 그대로): _reward_lock_from (2020년부터 가입한 계정을 '새 계정'으로),
 * _weekend_of (평일도 지난 토요일에 시작한 주말로 — 주말 이벤트를 요일과 상관없이 돌리려고).
 *
 *   node --experimental-strip-types scripts/pg-coin-history.ts <pg 폴더> [마이그레이션 폴더]
 *   (pg 폴더 = @electric-sql/pglite 를 npm install 해 둔 곳)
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
interface Hist { balance: number; days: number; from: string; to: string; got: number; spent: number; more: boolean; rows: Row[] }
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

/** 이 검사에서 만든 계정 (id → 닉네임) */
const made = new Map<string, string>();
let seq = 0;
/** 가입. old = 보상 잠금 전에 가입한 계정 (잠기지 않는다), 아니면 방금 가입한 새 계정 (잠긴다). 닉네임은 다른 글에 섞여 나오지 않을 모양으로 */
const signUp = async (old = true): Promise<string> => {
  const nick = `zq${String(++seq).padStart(2, '0')}wx`;
  const id = (await db.query('insert into auth.users (email, raw_user_meta_data) values ($1, $2) returning id', [`hist${seq}@sia-world.local`, { nickname: nick }])).rows[0].id as string;
  if (old) await db.query(`update public.profiles set created_at = timestamptz '2019-06-01 00:00:00+00' where id = $1`, [id]);
  made.set(id, nick);
  return id;
};
const coins = async (u: string) => Number(await one('select coalesce((select sia_coins from public.wallets where user_id = $1), 0) r', [u]));
const hist = (u: string): Promise<Hist> => as(u, 'select public.my_coin_history() r');
const sum = (h: Hist) => h.rows.reduce((a, r) => a + Number(r.c), 0);
/** want 의 값이 모두 같은 줄들 */
const rowsOf = (h: Hist, want: Row) => h.rows.filter((r) => Object.entries(want).every(([k, v]) => r[k] === v));
const day = (back: number): Promise<string> => one(`select (public._kst_today() - $1::int)::text r`, [back]);
/** 한국 시간으로 back 일 전의 hh:mm:ss */
const at = (back: number, clock: string) => `(((public._kst_today() - ${back})::text || ' ${clock}')::timestamp at time zone 'Asia/Seoul')`;

await db.exec(`update public.app_settings set value = 'true'::jsonb where key like 'game_open:%'`);
// 이 검사 DB 에서만: 2020년부터 가입한 계정을 '새 계정'으로 본다 (운영 값은 배포 시각 2026-12-17)
await db.exec(`create or replace function public._reward_lock_from() returns timestamptz language sql immutable as $$ select timestamptz '2020-01-01 00:00:00+00' $$`);
// 이 검사 DB 에서만: 주말이 아닌 날도 '가장 가까운 지난 토요일에 시작한 주말'로 본다 — weekend_event() 를 요일과 상관없이 돌리려고
await db.exec(`create or replace function public._weekend_of(p_day date) returns date language sql immutable as $$ select p_day - ((extract(isodow from p_day)::int + 1) % 7) $$`);

const today = await day(0), yday = await day(1), day2 = await day(2), first = await day(29), before = await day(30);

// ---------- A. 권한 · 모양 ----------
const admin = await signUp();
await db.query('update public.profiles set is_admin = true where id = $1', [admin]);
const U = await signUp();
ok(/permission denied/.test(await err(null, 'select public.my_coin_history() r', [], 'anon')), 'anon 은 못 부른다 (permission denied)');
ok(/need login/.test(await err(null, 'select public.my_coin_history() r')), '로그인이 없으면 need login');
const procs = (await db.query(`select pronargs::int n, provolatile::text v, prosecdef sd, array_to_string(proconfig, ',') cfg from pg_proc where proname = 'my_coin_history'`)).rows as Row[];
ok(procs.length === 1 && procs[0].n === 0, `인자 없는 정의 하나뿐 (${procs.length}개)`);
ok(procs[0].v === 's' && procs[0].sd === true && procs[0].cfg === 'search_path=public', `stable · security definer · search_path=public (${procs[0].v} · ${procs[0].sd} · ${procs[0].cfg})`);
ok(/does not exist/.test(await err(U, 'select public.my_coin_history($1::uuid) r', [admin])), '사람을 인자로 줄 수 없다 (남의 내역을 볼 길이 없다)');
ok((await one(`select has_function_privilege('anon', 'public.my_coin_history()', 'execute') r`)) === false
  && (await one(`select has_function_privilege('authenticated', 'public.my_coin_history()', 'execute') r`)) === true
  && (await one(`select coalesce((select bool_or(a.grantee = 0) from pg_proc p, aclexplode(p.proacl) a where p.proname = 'my_coin_history'), false) r`)) === false,
  '실행 권한: authenticated 만 (public · anon 없음)');
ok((await one(`select count(*)::int r from pg_indexes where schemaname = 'public' and indexname = 'coin_gifts_user_sent_idx'`)) === 1, '인덱스 coin_gifts_user_sent_idx 가 있다');

// 처음: 아무것도 없는 계정 (읽어도 지갑을 만들지 않는다)
const wallets0 = await one('select count(*)::int r from public.wallets where user_id = $1', [U]);
const h0 = await hist(U);
ok(Object.keys(h0).sort().join() === 'balance,days,from,got,more,rows,spent,to', `돌려주는 칸: ${Object.keys(h0).sort().join()}`);
ok(h0.balance === 0 && h0.days === 30 && h0.got === 0 && h0.spent === 0 && h0.more === false && Array.isArray(h0.rows) && h0.rows.length === 0, '빈 계정: 줄 없음 · 0');
ok(h0.from === first && h0.to === today, `기간: 오늘 포함 30일 (${h0.from} ~ ${h0.to})`);
ok((await one('select count(*)::int r from public.wallets where user_id = $1', [U])) === wallets0, '읽어도 지갑 줄을 만들지 않는다');

// ---------- B. 완전성: 진짜 함수를 종류마다 ----------
// gift — 운영자가 보낸 코인 (메모 있는 것 · 없는 것)
const MEMO = '점검 보상 <b>굵게</b> & 고마워요';
const g1 = await as(admin, 'select public.admin_send_coins($1::uuid, $2::int, $3, gen_random_uuid()) r', [U, 500, MEMO]);
const g2 = await as(admin, 'select public.admin_send_coins($1::uuid, $2::int, $3, gen_random_uuid()) r', [U, 30, '']);
ok(g1.count === 1 && g1.total === 500 && g2.total === 30 && (await coins(U)) === 530, `admin_send_coins 두 번 → 530 (${await coins(U)})`);

// play — 판을 끝내고 받는 코인. 15초 간격이 있어, 받은 줄을 지난 시각으로 옮겨 가며 받는다
const grant = async (game: string, ref: string, back: number | null, clock = '12:00:00') => {
  const got = await one('select public._grant_sia_coin($1, $2, $3) r', [U, game, ref]);
  if (got && back != null) await db.query(`update public.sia_coin_logs set created_at = ${at(back, clock)} where user_id = $1 and game = $2 and ref = $3`, [U, game, ref]);
  return got === true;
};
const plays = [
  await grant('pang', 'h:1', 1, '12:00:00'), await grant('pang', 'h:2', 1, '12:01:00'), await grant('block', 'h:1', 1, '12:02:00'),
  await grant('matgo', 'h:1', 2, '09:00:00'), await grant('poker', 'h:1', 2, '09:05:00'), await grant('blackjack', 'h:1', 2, '09:10:00'),
  await grant('pang', 'h:0', 29, '00:00:00'),            // 첫 날 0시 정각: 들어간다
  await grant('pang', 'h:3', null),                      // 오늘 (지금)
];
ok(plays.every(Boolean) && (await coins(U)) === 538, `_grant_sia_coin 8번 → 538 (${await coins(U)})`);
ok((await one('select public._grant_sia_coin($1, $2, $3) r', [U, 'block', 'h:9'])) === false && (await coins(U)) === 538, '15초 안의 다음 판은 코인이 없다 (내역도 그대로)');

// attend — 출석 (오늘 10)
const att = await as(U, 'select public.claim_attendance() r');
ok(att.siaGot === 10 && (await coins(U)) === 548, `claim_attendance → +10 (${att.siaGot})`);
ok((await as(U, 'select public.claim_attendance() r')).siaGot === 0 && (await coins(U)) === 548, '출석은 하루 한 번');

// mission — 과일(미션 + 수박 팡) · 팡팡(game_missions) · 블록 · 엘리멘탈 나이츠 키우기. 모든 게임을 합친 하루 상한(150) 안에서 받는다
const statsOf = async (fn: string, n: number) => Object.fromEntries(((await one(`select ${fn}->'stats' r`)) as string[]).map((k) => [k, n]));
const mFruit = await one('select public._fruit_mission_add($1, $2, 2) r', [U, await statsOf('public._fruit_mission_const()', 999999)]);
// 값은 그날 뽑힌 미션이 무엇이든 깨지게 넉넉히 준다 (작은 값이면 쉬운 미션이 안 뽑힌 날에는 0 이 된다 — 날짜에 따라 검사가 갈리면 안 된다)
const mPang = await one(`select public._mission_add('pang', $1, $2) r`, [U, await statsOf(`public._mission_const('pang')`, 999999)]);
const mBlock = await one('select public._block_mission_add($1, $2) r', [U, await statsOf('public._block_mission_const()', 999999)]);
const fr = (await db.query('select coins, melon_coins from public.fruit_missions where user_id = $1 and day = public._daily_day()', [U])).rows[0] as Row;
const cFruit = Number(fr.coins) + Number(fr.melon_coins);
const cPang = Number(await one(`select coins r from public.game_missions where user_id = $1 and game = 'pang' and day = public._daily_day()`, [U]));
const cBlock = Number(await one('select coins r from public.block_missions where user_id = $1 and day = public._daily_day()', [U]));
ok(Number(mFruit.gained) === Number(fr.coins) && Number(fr.coins) > 0 && mFruit.melonGained === 2 && Number(fr.melon_coins) === 10, `_fruit_mission_add → 미션 +${fr.coins} · 수박 팡 2번 +${fr.melon_coins}`);
ok(Number(mPang.gained) === cPang && cPang > 0 && Number(mBlock.gained) === cBlock && cBlock > 0, `_mission_add(pang) +${cPang} · _block_mission_add +${cBlock}`);
const il = await as(null, 'select public.idle_load($1) r', [U], 'service_role');
const ic = await as(null, 'select public.idle_commit($1, $2, $3, 3) r', [U, il.version, JSON.stringify({ best: 1 })], 'service_role');
ok(ic.paid === 3, `idle_commit → +3 (${ic.paid})`);
const afterMissions = 548 + cFruit + cPang + cBlock + 3;
ok((await coins(U)) === afterMissions, `미션 뒤 지갑 ${afterMissions} (${await coins(U)})`);

// weekend — 주말 이벤트 (관리자가 고른 게임 팡팡, 오늘 한 판 했다)
await db.query(`insert into public.app_settings (key, value) values ('weekend_game', '"pang"'::jsonb) on conflict (key) do update set value = excluded.value`);
const wk = await as(U, 'select public.weekend_event() r');
ok(wk.granted === true && wk.game === 'pang' && wk.coins === 100 && (await coins(U)) === afterMissions + 100, `weekend_event → +100 (${JSON.stringify({ granted: wk.granted, game: wk.game })})`);
await as(U, 'select public.weekend_event() r');

// event — 함께 이벤트 (두 단계를 한 번에 받는다 → 한 줄로 묶인다)
await db.query(`insert into public.community_events (id, name, from_day, to_day, claim_until, goals, rewards, min_gifts, day_cap)
  values ('histev', '내역 검사 잔치', public._kst_today() - 5, public._kst_today() + 1, public._kst_today() + 3, '[1, 2]', '[30, 50]', 1, 30)`);
const ev = await as(U, `select public.community_event_claim('histev') r`);
ok(ev.granted === 80 && (await coins(U)) === afterMissions + 180, `community_event_claim → +80 (${ev.granted})`);

// top · league · pleague — 정산 함수를 그대로 돌린다 (세 명이 겨뤄야 상금이 있다)
const P = [await signUp(), await signUp()];
for (const [who, s] of [[U, 300], [P[0], 200], [P[1], 100]] as const) {
  await db.query(`insert into public.daily_scores (game, day, user_id, score, best_at) values ('running', $1::date, $2, $3, public._daily_top_cutoff($1::date) - interval '1 hour')`, [yday, who, s]);
}
ok(Number(await one('select public._daily_top_settle($1::date) r', [yday])) === 1 && (await coins(U)) === afterMissions + 230, '_daily_top_settle → 1위 +50');
const lastWeek = await one(`select (public._league_week(public._kst_today()) - 7)::text r`);
for (const [who, chips] of [[U, 900], [P[0], 800], [P[1], 700]] as const) {
  await db.query(`insert into public.league_entries (week, user_id, game, chips, plays) values ($1::date, $2, 'poker', $3, 1)`, [lastWeek, who, chips]);
}
ok(Number(await one('select public._league_settle($1::date) r', [lastWeek])) === 3 && (await coins(U)) === afterMissions + 430, '_league_settle → 1등 +200');
for (const [who, s] of [[P[0], 900], [U, 800], [P[1], 700]] as const) {
  await db.query(`insert into public.pleague_entries (week, user_id, game, run_id, score, recorded_at) values ($1::date, $2, 'block', gen_random_uuid(), $3, now())`, [lastWeek, who, s]);
}
ok(Number(await one('select public._pleague_settle($1::date) r', [lastWeek])) === 3 && (await coins(U)) === afterMissions + 530, '_pleague_settle → 2등 +100');

// invite — 친구 초대 (초대받은 새 계정 F 의 잠금이 풀리면 둘 다 받는다)
const F = await signUp(false);
const code = (await as(U, 'select public.invite_status() r')).code;
const acc = await as(F, 'select public.invite_accept($1) r', [code]);
ok(acc.ok === true && (await coins(U)) === afterMissions + 530 && (await coins(F)) === 0, '초대만으로는 코인 없음');
ok((await hist(F)).rows.length === 0, '초대받은 쪽: 받기 전에는 줄 없음 (0 코인 줄을 넣지 않는다)');
await db.query(`update public.profiles set created_at = now() - interval '4 days' where id = $1`, [F]);
for (let i = 0; i < 10; i++) await db.query(`insert into public.play_marks (user_id, game, ref) values ($1, 'race', $2)`, [F, `hist-${i}`]);
await as(F, 'select public.invite_status() r');
ok((await coins(U)) === afterMissions + 580 && (await coins(F)) === 100, `_invite_settle → 초대한 쪽 +50 · 받은 쪽 +100 (${await coins(U)} · ${await coins(F)})`);

// spend — 쓰는 길 (진짜 구매 둘 + 게임들이 쓰는 ref 모양)
const KREF = '0b1f6c1e-5a55-4d0e-9f43-7d5b7a2c9e11';
const shop = await as(U, `select public.buy_cosmetic('emoji-star') r`);
const shopPrice = Number(await one(`select amount r from public.sia_coin_spends where user_id = $1 and game = 'shop' and ref = 'emoji-star'`, [U]));
const kp = await as(U, 'select public.knights_pay($1::uuid, 30) r', [KREF]);
ok(shop.ok === true && shopPrice > 0 && kp.ok === true, `buy_cosmetic(emoji-star) −${shopPrice} · knights_pay −30`);
const SPENDS: [string, string, number][] = [
  ['village', 'land:1', 8], ['village', 'special:pavilion', 16], ['character', 'tank:cat', 80], ['tower', 'look:1', 24], ['pang', 'theme:night', 40],
  ['nyang', 'buy:3', 4], ['openvillage', 'landmark:2', 20], ['openvillage', 'paint:5', 5], ['hsummon', 'v12', 30],
];
for (const [game, ref, n] of SPENDS) await db.query('select public._spend_sia_coin($1, $2, $3, $4)', [U, n, game, ref]);
const spentAll = shopPrice + 30 + SPENDS.reduce((a, s) => a + s[2], 0);
const finalU = afterMissions + 580 - spentAll;
ok((await coins(U)) === finalU, `쓴 뒤 지갑 ${finalU} (${await coins(U)})`);
const again = await db.query('select public._spend_sia_coin($1, 8, $2, $3)', [U, 'village', 'land:1']).then(() => '', (e: Error) => e.message);
ok(/already spent/.test(again) && (await coins(U)) === finalU, '같은 ref 로 두 번 쓰지 못한다 (내역에도 한 줄)');

// ----- 내역 = 지갑 -----
const h = await hist(U);
ok(sum(h) === finalU && h.balance === finalU, `★ 내역의 합 = 지갑: ${sum(h)} = ${finalU} (balance ${h.balance})`);
ok(h.got - h.spent === finalU && h.spent === spentAll && h.more === false, `got − spent = 지갑: ${h.got} − ${h.spent}`);
ok(h.rows.every((r) => Number.isInteger(r.c) && r.c !== 0 && (r.k === 'spend' ? r.c < 0 : r.c > 0)), '부호: 받은 것은 +, 쓴 것은 −, 0 은 없다');
ok(h.rows.every((r) => /^\d{4}-\d{2}-\d{2}$/.test(r.d) && r.d >= h.from && r.d <= h.to), '모든 줄의 날짜가 기간 안');
ok(h.rows.every((r, i) => i === 0 || h.rows[i - 1].d >= r.d), '날짜 내림차순');
ok(h.rows.every((r) => Object.keys(r).every((k) => ['d', 'k', 'c', 'g', 'n', 'r', 't'].includes(k))), '줄의 칸은 d · k · c · g · n · r · t 뿐');
const KINDS = ['attend', 'gift', 'invite', 'event', 'weekend', 'league', 'pleague', 'top', 'mission', 'play', 'spend'];
ok(KINDS.every((k) => rowsOf(h, { k }).length > 0) && h.rows.every((r) => KINDS.includes(r.k)), `종류 11가지가 모두 있다 (${[...new Set(h.rows.map((r) => r.k))].join(' · ')})`);
const ordOf = (r: Row) => KINDS.indexOf(r.k);
ok(h.rows.every((r, i) => i === 0 || h.rows[i - 1].d !== r.d || ordOf(h.rows[i - 1]) <= ordOf(r)), '같은 날 안에서는 종류 순서 (받은 것 먼저, 쓴 것 마지막)');

// 종류마다 금액 · 묶음
const eq = (rows: Row[], want: Row[]) => JSON.stringify(rows.map((r) => Object.fromEntries(Object.entries(r).sort()))) === JSON.stringify(want.map((r) => Object.fromEntries(Object.entries(r).sort())));
ok(eq(rowsOf(h, { k: 'play', d: yday }), [{ d: yday, k: 'play', g: 'block', n: 1, c: 1 }, { d: yday, k: 'play', g: 'pang', n: 2, c: 2 }])
  || eq(rowsOf(h, { k: 'play', d: yday }), [{ d: yday, k: 'play', g: 'pang', n: 2, c: 2 }, { d: yday, k: 'play', g: 'block', n: 1, c: 1 }]),
  `play: 날짜 · 게임별로 묶는다 (어제 팡팡 2판 = 한 줄) ${JSON.stringify(rowsOf(h, { k: 'play', d: yday }))}`);
ok(rowsOf(h, { k: 'play', d: day2 }).length === 3 && ['matgo', 'poker', 'blackjack'].every((g) => rowsOf(h, { k: 'play', d: day2, g, n: 1, c: 1 }).length === 1), 'play: 숨긴 게임의 판도 빠지지 않는다 (맞고 · 포커 · 블랙잭)');
ok(rowsOf(h, { k: 'play', d: today, g: 'pang', n: 1, c: 1 }).length === 1 && rowsOf(h, { k: 'play', d: first, g: 'pang', n: 1, c: 1 }).length === 1, 'play: 오늘 · 첫 날 0시 정각의 판');
ok(rowsOf(h, { k: 'play' }).reduce((a, r) => a + r.n, 0) === 8, 'play: 판 수의 합 = 받은 코인 8');
ok(eq(rowsOf(h, { k: 'attend' }), [{ d: today, k: 'attend', n: 1, c: 10 }]), `attend: 오늘 +10 · 연속 1일 ${JSON.stringify(rowsOf(h, { k: 'attend' }))}`);
const gifts = rowsOf(h, { k: 'gift' });
ok(gifts.length === 2 && rowsOf(h, { k: 'gift', c: 500, t: MEMO, d: today }).length === 1 && gifts.some((r) => r.c === 30 && !('t' in r)), 'gift: 한 건에 한 줄 · 메모는 그대로(t), 빈 메모는 칸이 없다');
ok(eq(rowsOf(h, { k: 'invite' }), [{ d: today, k: 'invite', r: 'inviter', n: 1, c: 50 }]), `invite: 초대한 쪽 +50, 금액만 ${JSON.stringify(rowsOf(h, { k: 'invite' }))}`);
ok(eq(rowsOf(h, { k: 'event' }), [{ d: today, k: 'event', t: '내역 검사 잔치', c: 80 }]), `event: 두 단계가 한 줄 +80 · 이벤트 이름 ${JSON.stringify(rowsOf(h, { k: 'event' }))}`);
ok(eq(rowsOf(h, { k: 'weekend' }), [{ d: today, k: 'weekend', g: 'pang', c: 100 }]), 'weekend: +100 · 게임');
ok(eq(rowsOf(h, { k: 'league' }), [{ d: today, k: 'league', n: 1, c: 200 }]), `league: 1등 +200, 게임 이름은 없다 ${JSON.stringify(rowsOf(h, { k: 'league' }))}`);
ok(eq(rowsOf(h, { k: 'pleague' }), [{ d: today, k: 'pleague', g: 'block', n: 2, c: 100 }]), 'pleague: 2등 +100 · 게임');
ok(eq(rowsOf(h, { k: 'top' }), [{ d: today, k: 'top', g: 'running', c: 50 }]), 'top: +50 · 받은 날(오늘) · 오늘의 도전 이름 running');
const ms = rowsOf(h, { k: 'mission', d: today });
ok(ms.length === 4 && rowsOf(h, { k: 'mission', g: 'pang', c: cPang }).length === 1 && rowsOf(h, { k: 'mission', g: 'block', c: cBlock }).length === 1
  && rowsOf(h, { k: 'mission', g: 'fruit', c: cFruit }).length === 1 && rowsOf(h, { k: 'mission', g: 'idle', c: 3 }).length === 1,
  `mission: 게임마다 그날 합 한 줄 (과일은 미션 + 수박 팡) ${JSON.stringify(ms.map((r) => [r.g, r.c]))}`);
const sp = rowsOf(h, { k: 'spend' });
ok(sp.length === SPENDS.length + 2 && SPENDS.every(([g, r, n]) => rowsOf(h, { k: 'spend', g, r, c: -n, d: today }).length === 1)
  && rowsOf(h, { k: 'spend', g: 'shop', r: 'emoji-star', c: -shopPrice }).length === 1 && rowsOf(h, { k: 'spend', g: 'knights', r: KREF, c: -30 }).length === 1,
  `spend: 한 건에 한 줄 · 어디서(g) · 무엇(r) · 음수 (${sp.length}줄)`);

// 초대받은 쪽
const hF = await hist(F);
ok(eq(hF.rows, [{ d: today, k: 'invite', r: 'invitee', c: 100 }]) && sum(hF) === 100 && hF.balance === 100, `초대받은 쪽: +100 한 줄 = 지갑 ${JSON.stringify(hF.rows)}`);

// ---------- C. 남의 것 ----------
const W = await signUp();
await as(admin, 'select public.admin_send_coins($1::uuid, $2::int, $3, gen_random_uuid()) r', [W, 777, 'W 에게만 보낸 것']);
await db.query('select public._spend_sia_coin($1, 77, $2, $3)', [W, 'shop', 'name-gold']);
const hW = await hist(W);
ok(sum(hW) === 700 && hW.rows.length === 2, 'W: 자기 줄 둘 (선물 +777 · 쓴 것 −77)');
const h2 = await hist(U);
ok(JSON.stringify(h2.rows) === JSON.stringify(h.rows) && !JSON.stringify(h2).includes('777') && !JSON.stringify(h2).includes('name-gold'), 'U 의 내역은 그대로 — 남의 줄이 섞이지 않는다');
const leak = (hh: Hist, me: string) => [...made].filter(([id, nick]) => id !== me && (JSON.stringify(hh).includes(id) || JSON.stringify(hh).includes(nick))).map(([, nick]) => nick);
ok(leak(h2, U).length === 0 && leak(hF, F).length === 0 && leak(hW, W).length === 0, `다른 사람의 id · 닉네임이 어디에도 없다 (${[...leak(h2, U), ...leak(hF, F)].join(',') || '없음'})`);
ok(JSON.stringify(h2).includes(U) === false, '내 id 도 넣지 않는다');
// 1위 · 리그를 같이 겨룬 사람들도 자기 것만
for (const [i, who] of P.entries()) {
  const hp = await hist(who);
  ok(sum(hp) === (await coins(who)) && hp.rows.every((r) => ['league', 'pleague'].includes(r.k)) && hp.rows.length === 2, `같이 겨룬 사람 ${i + 1}: 자기 상금 두 줄 = 지갑 ${await coins(who)}`);
}

// ---------- D. 30일 경계 (표에 줄을 넣고 지갑을 같은 만큼 올린다) ----------
const V = await signUp();
await db.query('select public._ensure_wallet($1)', [V]);
const put = async (sql: string, params: unknown[], coinsIn: number) => {
  await db.query(sql, params);
  await db.query('update public.wallets set sia_coins = sia_coins + $2 where user_id = $1', [V, coinsIn]);
};
// 안: 첫 날 0시 정각 · 첫 날 (날짜 표)
await put(`insert into public.sia_coin_logs (user_id, game, ref, created_at) values ($1, 'tank', 'in', ${at(29, '00:00:00')})`, [V], 1);
await put(`insert into public.coin_gifts (user_id, coins, memo, batch, sent_at) values ($1, 11, '안', gen_random_uuid(), ${at(29, '00:00:00')})`, [V], 11);
await put(`insert into public.attendance_logs (user_id, day, streak, sia_bonus, created_at) values ($1, $2::date, 7, 110, ${at(29, '08:00:00')})`, [V, first], 110);
await put(`insert into public.game_missions (user_id, game, day, coins) values ($1, 'race', $2::date, 30)`, [V, first], 30);
await put(`insert into public.idle_coin_days (user_id, day, coins) values ($1, $2::date, 5)`, [V, first], 5);
await put(`insert into public.weekend_claims (user_id, weekend, game, coins, created_at) values ($1, $2::date, 'casino', 100, ${at(29, '23:59:59')})`, [V, first], 100);
await put(`insert into public.daily_top_rewards (game, day, user_id, score, coins, created_at) values ('running', $2::date, $1, 1, 50, ${at(29, '00:10:00')})`, [V, before], 50);
await put(`insert into public.sia_coin_spends (user_id, game, ref, amount, created_at) values ($1, 'fruit', 'theme:in', 40, ${at(29, '00:00:00')})`, [V], -40);
const inSum = 1 + 11 + 110 + 30 + 5 + 100 + 50 - 40;
// 밖: 첫 날 전날 23:59:59 · 전날 (날짜 표) — 지갑은 건드리지 않는다 (예전에 받은 것으로 친다)
await db.query(`insert into public.sia_coin_logs (user_id, game, ref, created_at) values ($1, 'tank', 'out', ${at(30, '23:59:59')})`, [V]);
await db.query(`insert into public.coin_gifts (user_id, coins, memo, batch, sent_at) values ($1, 999, '밖', gen_random_uuid(), ${at(30, '23:59:59')})`, [V]);
await db.query(`insert into public.attendance_logs (user_id, day, streak, sia_bonus, created_at) values ($1, $2::date, 6, 10, ${at(30, '08:00:00')})`, [V, before]);
await db.query(`insert into public.game_missions (user_id, game, day, coins) values ($1, 'race', $2::date, 999)`, [V, before]);
await db.query(`insert into public.block_missions (user_id, day, coins) values ($1, $2::date, 999)`, [V, before]);
await db.query(`insert into public.fruit_missions (user_id, day, coins, melon_coins) values ($1, $2::date, 999, 9)`, [V, before]);
await db.query(`insert into public.idle_coin_days (user_id, day, coins) values ($1, $2::date, 5)`, [V, before]);
await db.query(`insert into public.sia_coin_spends (user_id, game, ref, amount, created_at) values ($1, 'fruit', 'theme:out', 999, ${at(30, '23:59:59')})`, [V]);
await db.query(`insert into public.daily_top_rewards (game, day, user_id, score, coins, created_at) values ('survival', $2::date, $1, 1, 999, ${at(30, '23:59:59')})`, [V, before]);
// 0 코인 줄: 진행 중인 미션 · 잠금 동안의 출석은 내역에 없다
await db.query(`insert into public.game_missions (user_id, game, day, coins) values ($1, 'walk', $2::date, 0)`, [V, yday]);
await db.query(`insert into public.attendance_logs (user_id, day, streak, sia_bonus) values ($1, $2::date, 1, 0)`, [V, yday]);
const hV = await hist(V);
ok(sum(hV) === inSum && hV.balance === inSum && hV.got === inSum + 40 && hV.spent === 40, `30일 경계: 안의 것만 (${sum(hV)} = ${inSum})`);
ok(hV.rows.length === 8 && hV.rows.every((r) => r.d === first) && !JSON.stringify(hV).includes('999'), `첫 날 0시 정각은 들어가고 그 전 1초 · 전날은 없다 (${hV.rows.length}줄)`);
ok(rowsOf(hV, { k: 'attend', n: 7, c: 110 }).length === 1 && rowsOf(hV, { k: 'weekend', g: 'casino', c: 100 }).length === 1 && rowsOf(hV, { k: 'top', g: 'running', c: 50 }).length === 1,
  '출석 7일째 +110 · 주말(숨긴 게임 이름도 g 로 온다 — 화면이 가린다) · 1위 보상은 받은 날 기준');
ok(rowsOf(hV, { c: 0 }).length === 0 && rowsOf(hV, { g: 'walk' }).length === 0, '0 코인 줄은 없다');
// 초대한 쪽: 같은 날 받은 것은 한 줄로 묶는다 (몇 명인지만 — 누구인지는 없다). 아직 받지 못한 초대는 줄이 없다
const I = [await signUp(), await signUp(), await signUp(), await signUp()];
await put(`insert into public.invites (invitee, inviter, paid_at, inviter_coins) values ($2, $1, ${at(0, '00:00:01')}, 50)`, [V, I[0]], 50);
await put(`insert into public.invites (invitee, inviter, paid_at, inviter_coins) values ($2, $1, ${at(0, '00:00:02')}, 50)`, [V, I[1]], 50);
await put(`insert into public.invites (invitee, inviter, paid_at, inviter_coins) values ($2, $1, ${at(1, '12:00:00')}, 50)`, [V, I[2]], 50);
await db.query('insert into public.invites (invitee, inviter) values ($2, $1)', [V, I[3]]);
const hV2 = await hist(V);
ok(eq(rowsOf(hV2, { k: 'invite' }), [{ d: today, k: 'invite', r: 'inviter', n: 2, c: 100 }, { d: yday, k: 'invite', r: 'inviter', n: 1, c: 50 }])
  && sum(hV2) === inSum + 150 && hV2.balance === inSum + 150,
  `invite: 같은 날 두 명 = 한 줄(n 2 · +100), 다른 날은 따로, 못 받은 초대는 없다 ${JSON.stringify(rowsOf(hV2, { k: 'invite' }))}`);
ok(leak(hV2, V).length === 0 && (await hist(I[0])).rows.length === 0, '초대 줄에 초대받은 사람의 id · 닉네임이 없다 · 받은 것이 없는 상대는 줄이 없다');
// 잠긴 새 계정의 출석: 진짜 함수가 0 을 적는다 → 줄 없음
const L = await signUp(false);
const attL = await as(L, 'select public.claim_attendance() r');
const hL = await hist(L);
ok(attL.siaGot === 0 && (await one('select sia_bonus r from public.attendance_logs where user_id = $1', [L])) === 0 && hL.rows.length === 0 && hL.balance === 0, '잠긴 새 계정의 출석(0개)은 줄이 없다');

// ---------- E. 쓴 줄 200건에서 자르기 ----------
const X = await signUp();
await db.query('select public._ensure_wallet($1)', [X]);
await db.query(`insert into public.coin_gifts (user_id, coins, memo, batch, sent_at) select $1, 1000, '', gen_random_uuid(), now() from generate_series(1, 3)`, [X]);
await db.query(`insert into public.sia_coin_spends (user_id, game, ref, amount, created_at)
  select $1, 'nyang', 'buy:' || i, 4, now() - make_interval(mins => 206 - i) from generate_series(1, 205) i`, [X]);
await db.query('update public.wallets set sia_coins = 3000 - 205 * 4 where user_id = $1', [X]);
const hX = await hist(X);
const spX = rowsOf(hX, { k: 'spend' });
ok(hX.more === true && spX.length === 200 && hX.spent === 820 && hX.got === 3000 && hX.got - hX.spent === hX.balance, `200건에서 자르고 more: true, spent 는 전부(${hX.spent}) · got − spent = 지갑`);
ok(['buy:205', 'buy:6'].every((r) => spX.some((x) => x.r === r)) && !spX.some((x) => ['buy:1', 'buy:5'].includes(x.r)), '남기는 것은 가장 최근 200건 (가장 오래된 5건이 빠진다)');
ok(!(await hist(U)).more, '200건 이하면 more: false');

// ---------- F. 읽기는 아무것도 바꾸지 않는다 ----------
const TABLES = ['wallets', 'wallet_logs', 'sia_coin_logs', 'sia_coin_spends', 'attendance_logs', 'weekend_claims', 'daily_top_rewards', 'game_missions', 'block_missions',
  'fruit_missions', 'idle_coin_days', 'league_prizes', 'pleague_prizes', 'community_event_claims', 'coin_gifts', 'invites', 'invite_codes', 'profiles', 'play_marks'];
const snap = async () => {
  const out: string[] = [];
  for (const t of TABLES) out.push(await one(`select md5(coalesce(string_agg(x::text, '|' order by x::text), '')) r from public.${t} x`));
  return out.join();
};
const s0 = await snap();
await db.exec(`reset role; select set_config('request.jwt.claim.sub', '${U}', false); set role authenticated; begin`);
const inTx = ((await db.query('select public.my_coin_history() r')).rows as Row[])[0].r as Hist;
const xid = ((await db.query('select pg_current_xact_id_if_assigned()::text r')).rows as Row[])[0].r;
await db.exec('commit; reset role');
ok(inTx.rows.length === h.rows.length && xid === null, `읽은 트랜잭션에 XID 가 없다 = 아무 표에도 쓰지 않았다 (${xid})`);
for (const u of [U, F, V, W, X, L]) await hist(u);
ok((await snap()) === s0, `여러 번 읽어도 표 ${TABLES.length}개의 내용이 그대로`);
// stable 함수 안의 쓰기는 Postgres 가 거절한다 (이 성질에 기대고 있다)
await db.exec(`create function public._hist_probe() returns int language plpgsql stable security definer set search_path = public as $$ begin update public.wallets set sia_coins = sia_coins + 1; return 1; end $$`);
ok(/not allowed in a non-volatile function/.test(await err(null, 'select public._hist_probe() r', [], 'service_role')), 'stable 함수 안의 update 는 Postgres 가 거절한다');
await db.exec('drop function public._hist_probe()');

// ---------- G. 이 검사에서 만든 모든 계정: got − spent = balance = 지갑 ----------
let bad = 0;
for (const [id, nick] of made) {
  const hh = await hist(id), w = await coins(id);
  const isAdmin = id === admin;
  if (hh.balance !== w || hh.got - hh.spent !== w || (!hh.more && sum(hh) !== w)) { bad++; console.log(`  어긋남 ${nick}${isAdmin ? ' (관리자)' : ''}: 지갑 ${w} · balance ${hh.balance} · got ${hh.got} · spent ${hh.spent} · 합 ${sum(hh)}`); }
}
ok(bad === 0, `만든 계정 ${made.size}개 모두 got − spent = balance = 지갑`);

console.log(`\n${checks - fails}/${checks} 통과`);
process.exit(fails ? 1 : 0);
