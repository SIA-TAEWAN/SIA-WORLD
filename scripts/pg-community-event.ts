/**
 * 20261210091828_community_event.sql (함께 이벤트 — 크리스마스 선물 더미) 를 실제 Postgres(PGlite)에서 확인한다 (모든 마이그레이션을 올린 뒤):
 *   - 표 · 안쪽 함수는 사람이 못 읽고 못 부른다, anon 은 RPC 를 못 부른다
 *   - 선물 = 기간(KST, 끝 날 포함) 안에 끝낸 판 (sia_coin_logs + play_marks, _weekend_games 의 게임만 — 키우기 빠짐)
 *   - 기간 밖 판 · 관리자 판 빠짐, 한 사람 하루 30개까지, 밀린 코인(예전 play_marks 와 같은 판)은 다시 세지 않음
 *   - 받기: 닿은 단계만 한 번에, 다시 받으면 0, 선물 5개 미만은 못 받음, 시작 전 · 받기 기한 뒤는 못 받음
 *   - 상태: 끝난 뒤에는 받을 것이 남은 사람에게만 보인다, 상위 5명에 관리자 없음
 *   - _ach_stats coins 에 받은 코인이 더해진다
 *
 *   node --experimental-strip-types scripts/pg-community-event.ts <pg 폴더> [마이그레이션 폴더]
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
// 새 계정 보상 잠금(_reward_lock, scripts/pg-reward-lock.ts 가 따로 확인)에 걸리지 않게 잠금이 생기기 전에 가입한 것으로 둔다
const signUp = async (login: string): Promise<string> => {
  const id = (await db.query('insert into auth.users (email, raw_user_meta_data) values ($1, $2) returning id', [`${login}@sia-world.local`, { nickname: login }])).rows[0].id;
  await db.query(`update public.profiles set created_at = timestamptz '2026-12-01 00:00:00+00' where id = $1`, [id]);
  return id;
};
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
const setToday = (day: string) => db.exec(`create or replace function public._kst_today() returns date language sql stable as $$ select date '${day}' $$`);

let refSeq = 0;
/** 끝낸 판 n 개를 KST 시각 at 부터 1초씩 띄워 넣는다. table: 코인 받은 판(logs) | 못 받은 판(marks) */
async function plays(u: string, game: string, n: number, at: string, table: 'logs' | 'marks' = 'logs') {
  const t = table === 'logs' ? 'sia_coin_logs' : 'play_marks';
  await db.query(`insert into public.${t} (user_id, game, ref, created_at)
    select $1, $2, 'p' || ($3::int + i), ($4::timestamp at time zone 'Asia/Seoul') + (i * interval '1 second')
    from generate_series(0, $5::int - 1) i`, [u, game, refSeq, at, n]);
  refSeq += n;
}
const status = async (u: string) => (await as(u, 'select public.community_event_status() r'))?.events ?? null;
const ev = async (u: string) => ((await status(u)) ?? []).find((e: any) => e.id === 'xmas2026') ?? null;
const claim = (u: string) => as(u, `select public.community_event_claim('xmas2026') r`);
const coins = (u: string) => one('select sia_coins r from public.wallets where user_id = $1', [u]);
const achCoins = async (u: string) => Number(await one(`select (public._ach_stats($1) ->> 'coins')::int r`, [u]));

const a = await signUp('cevta');
const b = await signUp('cevtb');
const c = await signUp('cevtc');
const d = await signUp('cevtd');
const e5 = await signUp('cevte');
const boss = await signUp('ceboss');
await db.query('update public.profiles set is_admin = true where id = $1', [boss]);

// ---------- 권한 ----------
ok((await one(`select count(*)::int r from public.community_events where id = 'xmas2026'`)) === 1, 'xmas2026 줄이 있다');
for (const t of ['community_events', 'community_event_claims']) {
  ok(/permission denied/.test(await err(a, `select count(*) r from public.${t}`)), `${t}: authenticated 는 읽을 수 없다`);
}
for (const f of [`public._community_gifts('xmas2026')`, `public._community_event_info('xmas2026', '${a}')`]) {
  ok(/permission denied/.test(await err(a, `select ${f} r`)), `${f.split('(')[0]}: authenticated 는 부를 수 없다`);
}
for (const f of ['public.community_event_status()', `public.community_event_claim('xmas2026')`]) {
  await db.exec(`set role anon`);
  let denied = false;
  try { await db.query(`select ${f}`); } catch (e) { denied = /permission denied/.test((e as Error).message); }
  await db.exec('reset role');
  ok(denied, `${f.split('(')[0]}: anon 은 부를 수 없다`);
}

// ---------- 시작 전 ----------
await setToday('2026-12-09');
ok(JSON.stringify(await status(a)) === '[]', '시작 전: 이벤트 목록 비어 있음');
ok(/event not started/.test(await err(a, `select public.community_event_claim('xmas2026') r`)), '시작 전: 받기 안 됨');

// ---------- 세기 ----------
await setToday('2026-12-15');
await plays(a, 'race', 1, '2026-12-09 23:59:58');  // 기간 전
await plays(a, 'race', 1, '2026-12-10 00:00:00');  // 첫날 0시
await plays(a, 'block', 40, '2026-12-11 10:00:00'); // 하루 40 → 30
await plays(a, 'pang', 1, '2026-12-31 23:59:58');  // 끝 날 마지막
await plays(a, 'pang', 1, '2027-01-01 00:00:00');  // 기간 뒤
await plays(a, 'village', 5, '2026-12-12 10:00:00'); // 키우기: 세지 않음
await plays(a, 'nyang', 5, '2026-12-12 11:00:00');
let e = await ev(a);
ok(e?.mine === 32, `A: 기간 밖 · 키우기 빼고 하루 30 상한 → 32 (${e?.mine})`);
ok(e?.total === 32 && e?.reached === 0, `합계 32, 닿은 단계 없음 (${e?.total}/${e?.reached})`);
ok(e?.active === true && JSON.stringify(e?.goals) === '[400,1000,1800]' && JSON.stringify(e?.rewards) === '[30,50,100]', '진행 중 · 목표 · 보상');
ok(e?.minGifts === 5 && e?.dayCap === 30 && e?.claimUntil === '2027-01-07', 'min_gifts 5 · day_cap 30 · 받기 기한');
let r = await claim(a);
ok(r?.granted === 0 && (await coins(a)) === 0, '닿은 단계 없음: 받기 0');

// 하루 경계는 KST: 12-11 23:59 KST 10판 + 12-12 00:00 KST 10판은 다른 날 (상한 따로)
await plays(c, 'race', 3, '2026-12-14 10:00:00');
await plays(b, 'swipe', 30, '2026-12-12 10:00:00');
await plays(b, 'swipe', 30, '2026-12-13 10:00:00');
await plays(b, 'swipe', 30, '2026-12-14 10:00:00');
await plays(b, 'poker', 20, '2026-12-15 23:59:30');
await plays(b, 'poker', 10, '2026-12-16 00:00:00');
await plays(b, 'tank', 3, '2026-12-17 10:00:00', 'marks'); // 코인 못 받은 판도 센다
// 밀린 코인: 주말 전(기간 전) play_marks 의 판을 기간 안에 코인으로 받음 → 세지 않음
await db.query(`insert into public.play_marks (user_id, game, ref, created_at) values ($1, 'walk', 'owed1', '2026-12-05 10:00'::timestamp at time zone 'Asia/Seoul')`, [b]);
await db.query(`insert into public.sia_coin_logs (user_id, game, ref, created_at) values ($1, 'walk', 'owed1', '2026-12-18 10:00'::timestamp at time zone 'Asia/Seoul')`, [b]);
// 기간 안 play_marks 의 판을 나중에 코인으로 받음 → 한 번만
await db.query(`insert into public.play_marks (user_id, game, ref, created_at) values ($1, 'walk', 'owed2', '2026-12-18 11:00'::timestamp at time zone 'Asia/Seoul')`, [b]);
await db.query(`insert into public.sia_coin_logs (user_id, game, ref, created_at) values ($1, 'walk', 'owed2', '2026-12-19 10:00'::timestamp at time zone 'Asia/Seoul')`, [b]);
await plays(boss, 'block', 50, '2026-12-14 10:00:00'); // 관리자
e = await ev(b);
ok(e?.mine === 30 * 3 + 20 + 10 + 3 + 1, `B: 30×3 + 20 + 10(다음 날) + 못 받은 판 3 + 밀린 판 1 = 124 (${e?.mine})`);
ok(e?.total === 32 + 124 + 3, `합계: 관리자 빼고 159 (${e?.total})`);
ok(e?.reached === 0, '159: 단계 1 (400) 아직');
const eb = await ev(boss);
ok(eb?.mine === 0 && eb?.admin === true && eb?.total === 159, `관리자: 내 선물 0 · admin · 합계 같음 (${eb?.mine})`);
ok(JSON.stringify(eb?.claimable) === '[]', '관리자: 받을 것 없음');
ok(!(e?.top ?? []).some((t: any) => t.nickname === 'ceboss'), '상위에 관리자 없음');
ok(JSON.stringify((e?.top ?? []).map((t: any) => [t.nickname, t.gifts])) === JSON.stringify([['cevtb', 124], ['cevta', 32], ['cevtc', 3]]), `상위 순서 (${JSON.stringify(e?.top)})`);

// ---------- 받기 ----------
// 단계 1 (400): D 가 241 개
for (let i = 0; i < 8; i++) await plays(d, 'fruit', 30, `2026-12-${String(19 + i).padStart(2, '0')} 12:00:00`);
await plays(d, 'fruit', 1, '2026-12-27 12:00:00');
e = await ev(a);
ok(e?.total === 400 && e?.reached === 1, `합계 400 → 단계 1 (${e?.total}/${e?.reached})`);
const ec = await ev(c);
ok(ec?.mine === 3 && JSON.stringify(ec?.claimable) === '[]' && ec?.claimableCoins === 0, 'C(3개): 받을 것 없음으로 보임');
ok(/not enough gifts/.test(await err(c, `select public.community_event_claim('xmas2026') r`)), 'C(3개): 받기 안 됨 (5개 미만)');
ok(JSON.stringify((await ev(a))?.claimable) === '[1]' && (await ev(a))?.claimableCoins === 30, 'A: 단계 1 받을 수 있음 (30)');
const ach0 = await achCoins(a);
r = await claim(a);
ok(r?.granted === 30 && JSON.stringify(r?.tiers) === '[1]' && r?.siaCoins === 30, `A 받기: +30 (${JSON.stringify(r && { g: r.granted, t: r.tiers, s: r.siaCoins })})`);
ok((await coins(a)) === 30, '지갑 30');
r = await claim(a);
ok(r?.granted === 0 && (await coins(a)) === 30, '다시 받기: 0, 지갑 그대로');
ok(JSON.stringify(r?.event?.claimed) === '[1]', '받은 단계 [1]');
ok(/duplicate key/.test(await (async () => { try { await db.query(`insert into public.community_event_claims values ('xmas2026', $1, 1, 30)`, [a]); return ''; } catch (x) { return (x as Error).message; } })()), '같은 (이벤트, 사람, 단계) 줄은 둘 수 없다');

// 단계 2 (1000): E 가 20일 × 30 = 600 개
for (let i = 0; i < 20; i++) await plays(e5, 'ace', 30, `2026-12-${String(10 + i).padStart(2, '0')} 09:00:00`);
e = await ev(a);
ok(e?.total === 999 + 1 && e?.reached === 2, `합계 1000 → 단계 2 (${e?.total}/${e?.reached})`);
ok(JSON.stringify(e?.claimable) === '[2]' && e?.claimableCoins === 50, 'A: 단계 2 만 남음 (50)');
r = await claim(a);
ok(r?.granted === 50 && JSON.stringify(r?.tiers) === '[2]' && (await coins(a)) === 80, 'A 받기: +50 (합 80)');
ok((await achCoins(a)) - ach0 === 80, `_ach_stats coins 에 80 더해짐 (${ach0} → ${await achCoins(a)})`);
ok(((await ev(a))?.top ?? []).length === 5 && (await ev(a))?.top?.[0]?.nickname === 'cevte', '상위: E 가 첫째, 5명');

// ---------- 끝난 뒤 · 받기 기한 ----------
await setToday('2027-01-05');
ok((await ev(a)) === null, '끝난 뒤: 다 받은 A 에게는 안 보임');
ok((await ev(c)) === null, '끝난 뒤: 받을 것 없는 C 에게는 안 보임');
e = await ev(b);
ok(e?.active === false && e?.claimableCoins === 80, `끝난 뒤: 안 받은 B 에게 보임 (80, active ${e?.active})`);
await plays(b, 'race', 5, '2027-01-02 10:00:00');
ok((await ev(b))?.mine === 124, '기간 뒤 판은 세지 않음');
r = await claim(b);
ok(r?.granted === 80 && JSON.stringify(r?.tiers) === '[1,2]' && (await coins(b)) === 80, 'B: 두 단계 한 번에 +80');
await setToday('2027-01-07');
ok((await ev(d))?.claimableCoins === 80, '받기 마지막 날: D 아직 받을 수 있음으로 보임');
await setToday('2027-01-08');
ok((await ev(d)) === null, '받기 기한 뒤: 안 보임');
ok(/claim closed/.test(await err(d, `select public.community_event_claim('xmas2026') r`)), '받기 기한 뒤: 받기 안 됨');
ok((await coins(d)) == null || (await coins(d)) === 0, 'D 지갑 그대로');
ok(/no event/.test(await err(a, `select public.community_event_claim('nope') r`)), '없는 이벤트: no event');

console.log(`\n${checks - fails}/${checks} 통과`);
if (fails) process.exit(1);
