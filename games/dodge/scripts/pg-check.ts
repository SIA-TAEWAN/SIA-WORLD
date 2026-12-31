/**
 * 시아피구 마이그레이션(…_dodge.sql)을 실제 Postgres(PGlite)에서 돌려 본다: 모든 마이그레이션을 차례로 올린 뒤
 * dodge_state · dodge_league_start (단계 · 판 잠금 · 팀 · 띠 잠금 · 고양이) · dodge_league_finish (확인 · 진행 · 우승 · 최고 기록 · 해피코인) ·
 * dodge_forfeit · 1:1 대전 보고 (같은 승자 · 다른 승자 · 항복 · 나감 120초) · 랭킹 뷰 · 권한.
 *
 *   npm run pgcheck -- <pg 폴더> [마이그레이션 폴더]
 *   <pg 폴더> = @electric-sql/pglite ≥ 0.4 를 설치한 폴더 (npm i @electric-sql/pglite@0.4)
 */
import { readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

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
// 마이그레이션이 정한 game_open 값은 shipped_open 에 남기고, 규칙을 보려고 모두 연다 (닫힘은 아래에서 따로 본다)
await db.exec(`create temp table shipped_open as select key, value from public.app_settings where key like 'game_open:%'`);
await db.exec(`update public.app_settings set value = 'true'::jsonb where key like 'game_open:%'`);

let fails = 0;
let checks = 0;
const ok = (cond: boolean, msg: string) => {
  checks++;
  if (!cond || process.env.VERBOSE) console.log(`${cond ? 'OK  ' : 'FAIL'} ${msg}`);
  if (!cond) fails++;
};
const signUp = async (login: string): Promise<string> => {
  const id = (await db.query('insert into auth.users (email, raw_user_meta_data) values ($1, $2) returning id', [`${login}@sia-world.local`, { nickname: login }])).rows[0].id;
  // 새 계정 보상 잠금(_reward_lock)에 걸리지 않게 잠금 전에 가입한 것으로 (서버가 다시 돌려 보지 않는 게임은 잠긴 계정에 판당 코인이 없다)
  await db.query(`update public.profiles set created_at = timestamptz '2026-12-01 00:00:00+00' where id = $1`, [id]);
  return id;
};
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
const err = (r: { error?: string }, text: string) => r.error?.includes(text) === true;
const backdate = (run: string, sec: number) => db.query(`update public.dodge_runs set started_at = now() - make_interval(secs => $2) where id = $1`, [run, sec]);
const ageCoins = (u: string) => db.query(`update public.sia_coin_logs set created_at = created_at - interval '1 minute' where user_id = $1`, [u]);
const setProfile = (u: string, set: string, params: unknown[] = []) => db.query(`update public.dodge_profiles set ${set} where user_id = $1`, [u, ...params]);
const TEAM = ['rat', 'ox', 'tiger', 'rabbit'];
const STATS = { sec: 120, hits: 6, catches: 2, specials: 1, left: 2, oppLeft: 0 };
const LOSS = { sec: 180, hits: 3, catches: 0, specials: 0, left: 0, oppLeft: 2 };
const state = async (u: string | null) => call(u, 'select public.dodge_state() r');
const start = (u: string, level: string, stage: number, team: string[] = TEAM) =>
  call(u, 'select public.dodge_league_start($1, $2, $3) r', [level, stage, team]);
const finish = (u: string, run: string, won: boolean, stats: unknown = won ? STATS : LOSS) =>
  call(u, 'select public.dodge_league_finish($1, $2, $3) r', [run, won, stats]);
/** 판을 시작해서 시간을 당기고 끝낸다 (코인 15초 규칙을 피하려 코인 기록도 당긴다) */
async function play(u: string, level: string, stage: number, won: boolean, team: string[] = TEAM): Promise<any> {
  const r = await start(u, level, stage, team);
  if (r.error) return r;
  await backdate(r.ok.run, 60);
  await ageCoins(u);
  return (await finish(u, r.ok.run, won)).ok ?? { error: 'finish' };
}
const report = (u: string, room: string, match: number, host: string, guest: string, winner: string, reason: string, team: string[] = TEAM) =>
  call(u, 'select public.dodge_pvp_report($1, $2, $3, $4, $5, $6, $7, $8) r', [room, match, host, guest, winner, reason, { me: 3, you: 1 }, team]);
const begin = (u: string, room: string, match: number, host: string, guest: string) =>
  call(u, 'select public.dodge_pvp_begin($1, $2, $3, $4) r', [room, match, host, guest]);
const both = async (room: string, match: number, host: string, guest: string) => { await begin(host, room, match, host, guest); await begin(guest, room, match, host, guest); };
const lv = (s: any, level: string) => JSON.stringify(s?.league?.[level]);

const a = await signUp('dodgea');
const b = await signUp('dodgeb');
const c = await signUp('dodgec');
const adm = await signUp('dodgeadm');
await db.query('update public.profiles set is_admin = true where id = $1', [adm]);

// ---- 상태 ----
let s = (await state(a)).ok;
ok(JSON.stringify(s?.unlocked) === '["rat","ox","tiger","rabbit","dragon","snake"]' && s.ownedCat === false && s.leagueWins === 0
  && s.rating === 1000 && s.pvpWins === 0 && s.pvpLosses === 0 && s.bestLevel === null && s.bestGames === null && s.isAdmin === false
  && s.pvpRank === null && s.leagueRank === null && s.siaCoins === 0
  && lv(s, 'easy') === '{"games":0,"champs":0,"cleared":0}' && lv(s, 'hard') === '{"games":0,"champs":0,"cleared":0}', `처음 상태 ${JSON.stringify(s)}`);
ok(!!(await state(null)).error, '로그인 안 하면 dodge_state 못 부름');

// ---- 시작 확인 ----
ok(err(await start(a, 'insane', 1), 'bad level'), '없는 단계');
ok(err(await start(a, 'easy', 0), 'bad stage') && err(await start(a, 'easy', 9), 'bad stage'), '없는 판');
ok(err(await start(a, 'easy', 2), 'locked stage'), '1판을 안 깨면 2판 잠김');
ok(err(await start(a, 'easy', 1, ['rat', 'ox', 'tiger']), 'bad team'), '3명 팀');
ok(err(await start(a, 'easy', 1, ['rat', 'ox', 'tiger', 'rat']), 'bad team'), '같은 캐릭터 둘');
ok(err(await start(a, 'easy', 1, ['rat', 'ox', 'tiger', 'unicorn']), 'bad character'), '없는 캐릭터');
ok(err(await start(a, 'easy', 1, ['rat', 'ox', 'tiger', 'horse']), 'locked character'), '말은 리그 1승부터');
ok(err(await start(a, 'easy', 1, ['rat', 'ox', 'tiger', 'cat']), 'locked character'), '고양이는 사야');
ok(!(await start(a, 'hard', 1)).error, '어려움도 처음부터 열림');
s = (await state(a)).ok;
ok(s?.league?.hard?.games === 1, `시작한 경기는 수에 든다 ${lv(s, 'hard')}`);

// ---- 끝 확인 ----
let r = (await start(a, 'easy', 1)).ok;
ok(typeof r?.run === 'string' && Number.isInteger(r.seed) && r.seed >= 1 && r.seed <= 2147483647, `1판 시작 ${JSON.stringify(r)}`);
ok(err(await finish(b, r.run, true), 'no run'), '다른 사람 판');
let f = (await finish(a, r.run, true)).ok;
ok(f?.recorded === false && f.reason === 'too fast' && f.won === false && f.cleared === 0 && f.gotCoin === false, `8초 안에 이김 ${JSON.stringify(f)}`);
f = (await finish(a, r.run, true)).ok;
ok(f?.recorded === false && f.reason === 'done', `닫힌 판 ${JSON.stringify(f)}`);
r = (await start(a, 'easy', 1)).ok;
await backdate(r.run, 60);
f = (await finish(a, r.run, true, { ...STATS, left: 4 })).ok;
ok(f?.recorded === false && f.reason === 'bad stats', `범위 밖 ${JSON.stringify(f)}`);
r = (await start(a, 'easy', 1)).ok;
await backdate(r.run, 60);
f = (await finish(a, r.run, true, { ...STATS, sec: 1.5 })).ok;
ok(f?.reason === 'bad stats', '정수가 아님');
r = (await start(a, 'easy', 1)).ok;
await backdate(r.run, 60);
f = (await finish(a, r.run, true, { sec: 1 })).ok;
ok(f?.reason === 'bad stats', '빠진 값');
r = (await start(a, 'easy', 1)).ok;
await backdate(r.run, 7 * 3600);
f = (await finish(a, r.run, false)).ok;
ok(f?.reason === 'too old', `6시간 지남 ${JSON.stringify(f)}`);
// 진 경기는 바로 끝나도 기록. 코인은 60초를 넘긴 판만 (20261224234105_sec_coin_lock.sql — 전에는 20초)
r = (await start(a, 'easy', 1)).ok;
f = (await finish(a, r.run, false)).ok;
ok(f?.recorded === true && f.won === false && f.gotCoin === false && f.siaCoins === 0, `바로 진 판은 기록만, 코인 없음 ${JSON.stringify(f)}`);
r = (await start(a, 'easy', 1)).ok;
await backdate(r.run, 30);
f = (await finish(a, r.run, false)).ok;
ok(f?.recorded === true && f.gotCoin === false && f.siaCoins === 0, `30초에 진 판도 코인 없음 ${JSON.stringify(f)}`);
r = (await start(a, 'easy', 1)).ok;
await backdate(r.run, 90);
f = (await finish(a, r.run, false)).ok;
ok(f?.recorded === true && f.reason === null && f.won === false && f.cleared === 0 && f.gotCoin === true && f.siaCoins === 1 && f.leagueWins === 0,
  `짐 ${JSON.stringify(f)}`);

// ---- 이김 · 띠 열림 ----
f = await play(a, 'easy', 1, true);
ok(f?.recorded === true && f.won === true && f.stage === 1 && f.cleared === 1 && f.champion === false && f.newUnlock === 'horse'
  && f.gotCoin === true && f.leagueWins === 1, `1판 이김 → 말 ${JSON.stringify(f)}`);
f = await play(a, 'easy', 1, true, ['rat', 'ox', 'tiger', 'horse']);
ok(f?.cleared === 1 && f.newUnlock === 'sheep' && f.leagueWins === 2, `깬 판 다시 이김 → 양, cleared 그대로 ${JSON.stringify(f)}`);
s = (await state(a)).ok;
ok(JSON.stringify(s?.unlocked) === '["rat","ox","tiger","rabbit","dragon","snake","horse","sheep"]', `열린 캐릭터 ${JSON.stringify(s?.unlocked)}`);

// ---- 고양이 ----
let cp = (await call(a, `select public.character_progress('dodge') r`)).ok;
ok(cp?.have === 2 && cp.need === 3, `고양이 조건 ${JSON.stringify(cp)}`);
ok((await call(a, `select public.buy_character('dodge', 'cat') r`)).ok?.reason === 'condition', '3승 전에는 고양이 못 삼');
f = await play(a, 'easy', 2, true);
ok(f?.cleared === 2 && f.newUnlock === 'monkey' && f.leagueWins === 3, `2판 이김 ${JSON.stringify(f)}`);
await db.query('update public.wallets set sia_coins = 150 where user_id = $1', [a]);
ok((await call(a, `select public.buy_character('dodge', 'cat') r`)).ok?.ok === true, '3승이면 고양이 삼');
s = (await state(a)).ok;
ok(s?.ownedCat === true && s.unlocked.includes('cat'), `고양이 열림 ${JSON.stringify(s?.unlocked)}`);
ok(!(await start(a, 'easy', 3, ['cat', 'ox', 'tiger', 'monkey'])).error, '고양이로 시작');

// ---- 우승 · 최고 기록 ----
await setProfile(a, `league = jsonb_set(league, '{normal}', '{"cleared": 7, "champs": 0, "games": 9}')`);
f = await play(a, 'normal', 8, true);
ok(f?.champion === true && f.cleared === 8 && f.bestLevel === 2 && f.bestGames === 10 && f.leagueRank === 1, `보통 우승 ${JSON.stringify(f)}`);
s = (await state(a)).ok;
ok(s?.league?.normal?.champs === 1 && s.leagueRank === 1 && s.bestLevel === 2, `우승 수 ${lv(s, 'normal')}`);
f = await play(a, 'normal', 5, true);
ok(f?.champion === false && f.cleared === 8, '우승한 단계의 다른 판');
r = (await start(a, 'normal', 1)).ok;
s = (await state(a)).ok;
ok(s?.league?.normal?.games === 1 && s.league.normal.cleared === 0 && s.league.normal.champs === 1, `우승한 단계 1판부터 = 새 도전 ${lv(s, 'normal')}`);
await call(a, 'select public.dodge_forfeit($1) r', [r.run]);
ok(err(await start(a, 'normal', 8), 'locked stage'), '새 도전에서 바로 결승은 못 함');
await setProfile(a, `league = jsonb_set(league, '{normal}', '{"cleared": 7, "champs": 1, "games": 1}')`);
f = await play(a, 'normal', 8, true);
ok(f?.champion === true && f.bestLevel === 2 && f.bestGames === 2, `더 적은 경기로 우승 → 최고 기록 ${JSON.stringify(f)}`);
s = (await state(a)).ok;
ok(s?.league?.normal?.champs === 2, '우승 2번');
f = await play(a, 'normal', 8, true);
ok(f?.champion === false && f.bestGames === 2, `우승한 뒤 결승만 다시 이김 = 우승 아님 ${JSON.stringify(f)}`);
// 쉬움 우승은 최고 기록이 아니다
await state(b);
await setProfile(b, `league = '{"easy": {"cleared": 7, "champs": 0, "games": 3}}'`);
f = await play(b, 'easy', 8, true);
ok(f?.champion === true && f.bestLevel === null && f.leagueRank === null, `쉬움 우승은 랭킹 밖 ${JSON.stringify(f)}`);
await setProfile(b, `league = league || '{"hard": {"cleared": 7, "champs": 0, "games": 20}}'`);
f = await play(b, 'hard', 8, true);
ok(f?.bestLevel === 3 && f.bestGames === 21 && f.leagueRank === 1, `어려움 우승이 보통보다 위 ${JSON.stringify(f)}`);
const lr = await as(null, `select nickname, place, level, games, total from public.dodge_ranking where mode = 'league' order by place`);
ok(lr.length === 2 && lr[0].nickname === 'dodgeb' && lr[0].level === 3 && lr[1].nickname === 'dodgea' && lr[1].games === 2 && lr[0].total === 2,
  `리그 랭킹 (로그인 안 해도) ${JSON.stringify(lr)}`);

// ---- 나가기 ----
r = (await start(a, 'easy', 3)).ok;
ok((await call(a, 'select public.dodge_forfeit($1) r', [r.run])).ok?.recorded === true, '나가기');
await backdate(r.run, 60);
ok((await finish(a, r.run, true)).ok?.reason === 'done', '나간 판은 끝낼 수 없음');
ok(err(await call(b, 'select public.dodge_forfeit($1) r', [r.run]), 'no run'), '남의 판 나가기');
const run0 = (await db.query(`select won, finished_at from public.dodge_runs where id = $1`, [r.run])).rows[0] as Row;
ok(run0.won === false && !!run0.finished_at, '나간 판 = 진 것');

// ---- 관리자 ----
s = (await state(adm)).ok;
ok(s?.isAdmin === true && s.unlocked.length === 13 && s.unlocked.includes('pig') && s.unlocked.includes('cat'), `관리자 상태 ${JSON.stringify(s?.unlocked)}`);
ok(!(await start(adm, 'hard', 8, ['pig', 'dog', 'cat', 'rooster'])).error, '관리자는 아무 판 · 캐릭터');
await setProfile(adm, `league = '{"hard": {"cleared": 7, "champs": 0, "games": 1}}'`);
f = await play(adm, 'hard', 8, true);
ok(f?.champion === true && f.bestLevel === 3 && f.leagueRank === null, `관리자는 랭킹에서 빠짐 ${JSON.stringify(f)}`);

// ---- 1:1 대전: 같은 승자 ----
await state(b);
await state(c);
await ageCoins(a);
await ageCoins(b);
ok(err(await report(c, 'room1', 1, a, b, a, 'normal'), 'bad match'), '남의 경기 보고');
ok(err(await report(a, 'room1', 1, a, a, a, 'normal'), 'bad match'), '나 혼자 경기');
ok(err(await report(a, 'room1', 1, a, b, c, 'normal'), 'bad winner'), '없는 승자');
ok(err(await report(a, 'room1', 1, a, b, a, 'forfeit'), 'bad winner'), '항복했는데 내가 승자');
ok(err(await report(a, 'room1', 1, a, b, b, 'left'), 'bad winner'), '상대가 나갔는데 상대가 승자');
ok(err(await report(a, 'room1', 1, a, b, a, 'what'), 'bad reason'), '없는 이유');
ok(err(await report(a, 'room1', 1, a, b, a, 'normal', ['rat', 'ox', 'tiger']), 'bad team'), '3명 팀 보고');
let p = (await report(a, 'room1', 1, a, b, a, 'normal')).ok;
ok(p?.status === 'waiting' && p.delta === 0 && p.rating === 1000, `한쪽 보고 = 기다림 ${JSON.stringify(p)}`);
p = (await report(a, 'room1', 1, a, b, b, 'normal')).ok;
ok(p?.status === 'waiting', '두 번째 보고는 지금 상태만 (바꾸지 않음)');
// 코인은 줄이 생긴 지 20초가 넘은 경기만
await db.query(`update public.dodge_pvp set created_at = created_at - interval '60 seconds' where room = 'room1' and match = 1`);
p = (await report(b, 'room1', 1, a, b, a, 'normal', ['pig', 'ox', 'dog', 'cat'])).ok;
ok(p?.status === 'done' && p.delta === -16 && p.rating === 984 && p.wins === 0 && p.losses === 1, `같은 승자 → 끝 ${JSON.stringify(p)}`);
p = (await report(a, 'room1', 1, a, b, a, 'normal')).ok;
ok(p?.status === 'done' && p.delta === 16 && p.rating === 1016 && p.wins === 1, `승자 쪽 ${JSON.stringify(p)}`);
ok((await db.query(`select count(*)::int n from public.sia_coin_logs where game = 'dodge' and ref = 'pvp:room1:1'`)).rows[0]['n'] === 2, '대전 코인 각 1개');

// ---- 다른 승자 → 무효 ----
p = (await report(a, 'room1', 2, a, b, a, 'normal')).ok;
p = (await report(b, 'room1', 2, a, b, b, 'normal')).ok;
ok(p?.status === 'void' && p.delta === 0 && p.rating === 984, `다른 승자 → 무효 ${JSON.stringify(p)}`);
ok((await report(a, 'room1', 2, a, b, a, 'normal')).ok?.status === 'void', '무효는 그대로');

// ---- 항복 (혼자 보고) ----
p = (await report(b, 'room2', 9, b, a, a, 'forfeit')).ok;
ok(p?.status === 'waiting', `시작을 알리지 않은 경기의 혼자 보고는 끝나지 않음 ${JSON.stringify(p)}`);
await both('room2', 1, b, a);
p = (await report(b, 'room2', 1, b, a, a, 'forfeit')).ok;
ok(p?.status === 'done' && p.delta < 0 && p.losses === 2, `항복 → 바로 끝 ${JSON.stringify(p)}`);

// ---- 지어낸 경기 (상대가 시작을 알리지 않음) ----
await begin(c, 'fake1', 1, c, b);
p = (await report(c, 'fake1', 1, c, b, c, 'left')).ok;
await db.query(`update public.dodge_pvp set created_at = now() - interval '121 seconds', report_host = case when report_host is null then null else jsonb_set(report_host, '{at}', to_jsonb(now() - interval '121 seconds')) end, report_guest = case when report_guest is null then null else jsonb_set(report_guest, '{at}', to_jsonb(now() - interval '121 seconds')) end where room = 'fake1'`);
ok((await call(c, 'select public.dodge_pvp_settle() r')).ok?.settled === 0
  && (await db.query(`select status from public.dodge_pvp where room = 'fake1'`)).rows[0]['status'] === 'waiting', '한쪽만 시작한 경기는 혼자 보고로 끝나지 않음');
await db.query(`delete from public.dodge_pvp where room = 'fake1'`);

// ---- 나감 (120초) ----
await both('room3', 1, c, a);
p = (await report(c, 'room3', 1, c, a, c, 'left')).ok;
ok(p?.status === 'waiting', `나감 보고는 120초 기다림 ${JSON.stringify(p)}`);
ok((await call(c, 'select public.dodge_pvp_settle() r')).ok?.settled === 0, '아직 정리할 것 없음');
await db.query(`update public.dodge_pvp set created_at = now() - interval '121 seconds', report_host = case when report_host is null then null else jsonb_set(report_host, '{at}', to_jsonb(now() - interval '121 seconds')) end, report_guest = case when report_guest is null then null else jsonb_set(report_guest, '{at}', to_jsonb(now() - interval '121 seconds')) end where room = 'room3'`);
ok((await call(c, 'select public.dodge_pvp_settle() r')).ok?.settled === 1, '120초 지나면 정리');
s = (await state(c)).ok;
ok(s?.pvpWins === 1 && s.rating > 1000 && s.pvpRank !== null, `나감 → 남은 사람 승 ${JSON.stringify([s?.pvpWins, s?.rating, s?.pvpRank])}`);
// state 에서도 늦게 정리된다
await both('room3', 2, c, a);
p = (await report(c, 'room3', 2, c, a, c, 'left')).ok;
await db.query(`update public.dodge_pvp set created_at = now() - interval '121 seconds', report_host = case when report_host is null then null else jsonb_set(report_host, '{at}', to_jsonb(now() - interval '121 seconds')) end, report_guest = case when report_guest is null then null else jsonb_set(report_guest, '{at}', to_jsonb(now() - interval '121 seconds')) end where room = 'room3' and match = 2`);
s = (await state(a)).ok;
ok((await db.query(`select status from public.dodge_pvp where room = 'room3' and match = 2`)).rows[0]['status'] === 'done', 'dodge_state 에서 정리');
// 나감 보고 뒤 상대가 다른 승자로 보고 → 무효
await both('room3', 3, c, a);
p = (await report(c, 'room3', 3, c, a, c, 'left')).ok;
p = (await report(a, 'room3', 3, c, a, a, 'normal')).ok;
ok(p?.status === 'void', '나감 보고와 다른 결과 → 무효');
// 보통 결과를 한쪽만 보냄 (상대가 보고 전에 나감) → 120초 뒤 정리
await both('room4', 1, a, c);
p = (await report(a, 'room4', 1, a, c, a, 'normal')).ok;
ok(p?.status === 'waiting', '보통 혼자 보고는 기다림');
await db.query(`update public.dodge_pvp set created_at = now() - interval '121 seconds', report_host = case when report_host is null then null else jsonb_set(report_host, '{at}', to_jsonb(now() - interval '121 seconds')) end, report_guest = case when report_guest is null then null else jsonb_set(report_guest, '{at}', to_jsonb(now() - interval '121 seconds')) end where room = 'room4'`);
ok((await call(a, 'select public.dodge_pvp_settle() r')).ok?.settled === 1, '보통 혼자 보고도 120초 뒤 정리');

// ---- 대전 랭킹 ----
const pr = await as(b, `select nickname, place, rating, wins, losses, top_chars from public.dodge_ranking where mode = 'pvp' order by place`);
ok(pr.length === 3 && pr[0].rating >= pr[1].rating && pr.some((x) => x.nickname === 'dodgeb' && JSON.stringify(x.top_chars) === '["ox","cat","dog"]'),
  `대전 랭킹 ${JSON.stringify(pr)}`);
s = (await state(b)).ok;
ok(s?.pvpRank === pr.findIndex((x) => x.nickname === 'dodgeb') + 1 && s.pvpLosses === 2, `내 대전 순위 ${s?.pvpRank}`);

// ---- 닫힘 ----
await db.exec(`update public.app_settings set value = 'false'::jsonb where key = 'game_open:dodge'`);
ok(err(await start(a, 'easy', 1), 'game closed'), '닫히면 시작 못 함');
ok(!(await report(a, 'room9', 1, a, b, a, 'normal')).error, '닫혀도 이미 시작한 경기의 보고는 받음 (begin 만 막음)');
ok(err(await begin(a, 'room9', 1, a, b), 'game closed'), '닫히면 대전 시작 알림도 막힘');
p = (await report(b, 'room9', 1, a, b, a, 'normal')).ok;
ok(p?.status === 'waiting' && (await db.query(`select count(*)::int n from public.sia_coin_logs where game = 'dodge' and ref = 'pvp:room9:1'`)).rows[0]['n'] === 0,
  `닫힌 게임의 대전은 두 보고가 맞아도 정산하지 않음 ${JSON.stringify(p)}`);
ok(!(await start(adm, 'easy', 1)).error, '관리자는 닫혀도');
await db.exec(`update public.app_settings set value = 'true'::jsonb where key = 'game_open:dodge'`);
// 시작 알림이 빠졌어도 (통신 문제) 열린 게임에서는 두 보고가 시작 알림을 겸해 정산된다
await report(a, 'room10', 1, a, b, a, 'normal');
p = (await report(b, 'room10', 1, a, b, a, 'normal')).ok;
ok(p?.status === 'done', `begin 없이 두 보고 → 정산 ${JSON.stringify(p)}`);
ok(err(await call(a, 'select public.dodge_pvp_report($1, $2, $3, $4, $5, $6, $7, $8) r', ['room11', 1, a, b, a, 'normal', { big: 'x'.repeat(3000) }, TEAM]), 'bad score'), '너무 큰 score 거절');

// ---- 3판 2선승 세트제 (…_dodge_fun.sql) ----
const begin2 = (u: string, level: string, stage: number, sets: number, team: string[] = TEAM) =>
  call(u, 'select public.dodge_league_begin($1, $2, $3, $4) r', [level, stage, team, sets]);
ok(err(await begin2(a, 'easy', 1, 3), 'bad sets') && err(await begin2(a, 'easy', 1, 0), 'bad sets'), '세트 수는 1 · 2 만');
r = (await begin2(a, 'easy', 1, 2)).ok;
await backdate(r.run, 12);
f = (await finish(a, r.run, true, { ...STATS, sets: 2, oppSets: 0 })).ok;
ok(f?.recorded === false && f.reason === 'too fast', `3판 2선승을 12초에 이김 = 너무 빠름 ${JSON.stringify(f)}`);
r = (await begin2(a, 'easy', 1, 2)).ok;
await backdate(r.run, 90);
f = (await finish(a, r.run, true)).ok;
ok(f?.reason === 'bad stats', '3판 2선승 이김인데 세트 수가 없음');
r = (await begin2(a, 'easy', 1, 2)).ok;
await backdate(r.run, 90);
f = (await finish(a, r.run, true, { ...STATS, sets: 2, oppSets: 2 })).ok;
ok(f?.reason === 'bad stats', '둘 다 2세트는 없다');
r = (await begin2(a, 'easy', 1, 2)).ok;
await backdate(r.run, 90);
f = (await finish(a, r.run, true, { ...STATS, sets: 3, oppSets: 0 })).ok;
ok(f?.reason === 'bad stats', '세트 3개는 범위 밖');
r = (await begin2(a, 'easy', 1, 2)).ok;
await backdate(r.run, 90);
f = (await finish(a, r.run, true, { ...STATS, sec: 1801, sets: 2, oppSets: 1 })).ok;
ok(f?.reason === 'bad stats', '세 세트 합 1800초 넘음');
r = (await begin2(a, 'easy', 1, 2)).ok;
await backdate(r.run, 90);
await ageCoins(a);
let coins0 = (await state(a)).ok.siaCoins;
f = (await finish(a, r.run, true, { ...STATS, sec: 1500, sets: 2, oppSets: 1 })).ok;
ok(f?.recorded === true && f.won === true && f.gotCoin === true && f.siaCoins === coins0 + 1, `3판 2선승 이김: 기록 + 해피코인은 경기당 1개 ${JSON.stringify(f)}`);
r = (await begin2(a, 'easy', 1, 2)).ok;
await backdate(r.run, 90);
await ageCoins(a);
f = (await finish(a, r.run, false, { ...LOSS, sets: 1, oppSets: 2 })).ok;
ok(f?.recorded === true && f.won === false && f.gotCoin === true && f.siaCoins === coins0 + 2, `3판 2선승 짐 ${JSON.stringify(f)}`);
r = (await start(a, 'easy', 1)).ok;
await backdate(r.run, 12);
await ageCoins(a);
f = (await finish(a, r.run, true)).ok;
ok(f?.recorded === true && (await db.query('select sets from public.dodge_runs where id = $1', [r.run])).rows[0]['sets'] === 1, '옛 이름(dodge_league_start)은 단판 그대로: 12초 이김도 기록');

// ---- 유니폼 ----
const setUni = (u: string, id: string) => call(u, 'select public.dodge_set_uniform($1) r', [id]);
await state(c);
await setProfile(c, 'pvp_wins = 1');
s = (await state(c)).ok;
ok(s?.uniform === 'blue' && JSON.stringify(s.uniforms) === '["blue"]' && s.streakBest === 0 && s.streakRank === null, `처음 유니폼 ${JSON.stringify([s?.uniform, s?.uniforms, s?.streakBest])}`);
ok(err(await setUni(c, 'red'), 'bad uniform') && err(await setUni(c, 'gold'), 'locked uniform'), '모르는 색 · 잠긴 색');
s = (await state(a)).ok;
ok(s?.uniforms.includes('purple') && !s.uniforms.includes('gold') && !s.uniforms.includes('green'), `보통 우승 = 보라 ${JSON.stringify(s?.uniforms)}`);
ok((await setUni(a, 'purple')).ok?.uniform === 'purple' && (await state(a)).ok.uniform === 'purple', '연 색으로 바꿈');
s = (await state(b)).ok;
ok(s?.uniforms.includes('green') && s.uniforms.includes('gold') && !s.uniforms.includes('purple'), `쉬움 · 어려움 우승 = 초록 · 금색 ${JSON.stringify(s?.uniforms)}`);
await setProfile(c, 'pvp_wins = 5');
ok(JSON.stringify((await state(c)).ok.uniforms) === '["blue","orange"]', '대전 5승 = 주황');
await setProfile(c, 'pvp_wins = 20');
ok((await state(c)).ok.uniforms.includes('pink'), '대전 20승 = 분홍');
ok((await state(adm)).ok.uniforms.length === 8, '관리자는 모든 색');
// 조건이 사라진 색(값을 손으로 바꾼 경우)은 파랑으로 보인다
await setProfile(c, `uniform = 'gold'`);
ok((await state(c)).ok.uniform === 'blue', '안 열린 색이 저장돼 있으면 파랑');

// ---- 연승전 ----
const sStart = (u: string, team: string[] = TEAM) => call(u, 'select public.dodge_streak_start($1) r', [team]);
const sFinish = (u: string, run: string, won: boolean, out: string[] = [], stats: unknown = won ? STATS : LOSS) =>
  call(u, 'select public.dodge_streak_finish($1, $2, $3, $4) r', [run, won, stats, out]);
const sWin = async (u: string, run: string, out: string[] = []) => { await backdate(run, 60); await ageCoins(u); return (await sFinish(u, run, true, out)).ok; };
ok(err(await sStart(c, ['rat', 'ox', 'tiger', 'horse']), 'locked character') && err(await sStart(c, ['rat', 'ox']), 'bad team'), '연승전 팀 검사');
let st = (await sStart(c)).ok;
ok(typeof st?.streak === 'string' && st.wins === 0 && st.next?.n === 1 && st.next.level === 'easy' && st.next.stage >= 1 && st.next.stage <= 8
  && Number.isInteger(st.next.seed), `연승전 시작 ${JSON.stringify(st)}`);
ok(err(await finish(c, st.next.run, true), 'no run'), '연승전 판은 리그 끝으로 못 닫음');
ok(err(await sFinish(a, st.next.run, true), 'no run'), '남의 연승전 판');
let sf = (await sFinish(c, st.next.run, true)).ok;
ok(sf?.recorded === false && sf.reason === 'too fast' && sf.ended === true && sf.next === null && sf.gotCoin === false, `바로 이김 = 너무 빠름, 연승전 끝 ${JSON.stringify(sf)}`);
ok((await sFinish(c, st.next.run, true)).ok?.reason === 'done', '끝난 연승전 판');
st = (await sStart(c)).ok;
coins0 = (await state(c)).ok.siaCoins;
sf = await sWin(c, st.next.run, ['rat', 'ox']);
ok(sf?.recorded === true && sf.won === true && sf.ended === false && sf.wins === 1 && sf.best === 1 && sf.newBest === true
  && JSON.stringify(sf.out) === '["ox"]' && sf.next?.n === 2 && sf.next.level === 'easy' && sf.gotCoin === true && sf.siaCoins === coins0 + 1 && sf.streakRank === 1,
  `1승: 탈락 둘 중 앞 한 명이 돌아옴 ${JSON.stringify(sf)}`);
const sf0 = (await sFinish(c, st.next.run, true, ['rat', 'ox'])).ok;
ok(sf0?.recorded === true && sf0.reason === null && sf0.won === true && sf0.ended === false && sf0.wins === 1 && sf0.newBest === true && sf0.gotCoin === true
  && JSON.stringify(sf0.next) === JSON.stringify(sf.next) && JSON.stringify(sf0.out) === '["ox"]' && sf0.siaCoins === coins0 + 1,
  `답만 못 받아 다시 보내면 열어 둔 다음 경기를 그대로, 기록 · 코인은 한 번 ${JSON.stringify(sf0)}`);
ok((await sFinish(c, st.next.run, false)).ok?.reason === 'done', '이긴 판을 진 것으로 다시 보내면 거절');
let sfb = (await (async () => { await backdate(sf.next.run, 60); return sFinish(c, sf.next.run, true, ['rat']); })()).ok;
ok(sfb?.recorded === false && sfb.reason === 'bad stats' && sfb.ended === true, `빠진 채 시작한 선수가 명단에 없음 → 거절 ${JSON.stringify(sfb)}`);
st = (await sStart(c)).ok;
await backdate(st.next.run, 60);
ok((await sFinish(c, st.next.run, true, ['rat', 'horse'])).ok?.reason === 'bad stats', '내 팀이 아닌 선수');
st = (await sStart(c)).ok;
await backdate(st.next.run, 60);
ok((await sFinish(c, st.next.run, true, TEAM)).ok?.reason === 'bad stats', '4명 탈락인데 이김');
st = (await sStart(c)).ok;
await backdate(st.next.run, 60);
ok((await sFinish(c, st.next.run, true, ['rat', 'rat'])).ok?.reason === 'bad stats', '겹친 명단');
// 3연승 → 보통 단계 · 청록 유니폼, 그다음 지면 끝
st = (await sStart(c)).ok;
sf = await sWin(c, st.next.run, []);
const old1 = st.next.run;
sf = await sWin(c, sf.next.run, ['tiger']);
ok((await sFinish(c, old1, true)).ok?.reason === 'done', '두 경기 전 판은 다시 받지 않는다');
ok(sf?.wins === 2 && JSON.stringify(sf.out) === '[]' && sf.next?.n === 3 && sf.next.level === 'normal', `2승 뒤 3번째는 보통 ${JSON.stringify(sf)}`);
sf = await sWin(c, sf.next.run, ['rat', 'ox', 'tiger']);
ok(sf?.wins === 3 && sf.best === 3 && JSON.stringify(sf.out) === '["ox","tiger"]' && sf.uniforms.includes('teal'), `3연승 = 청록, 둘이 빠진 채 다음 경기 ${JSON.stringify(sf)}`);
sf = await sWin(c, sf.next.run, ['ox', 'tiger']);
sf = await sWin(c, sf.next.run, ['tiger']);
ok(sf?.wins === 5 && sf.next?.n === 6 && sf.next.level === 'hard', `6번째부터 어려움 ${JSON.stringify(sf)}`);
await backdate(sf.next.run, 60);
await ageCoins(c);
coins0 = (await state(c)).ok.siaCoins;
const lost = (await sFinish(c, sf.next.run, false, TEAM)).ok;
ok(lost?.recorded === true && lost.won === false && lost.ended === true && lost.wins === 5 && lost.best === 5 && lost.next === null
  && lost.gotCoin === true && lost.siaCoins === coins0 + 1, `지면 끝 (진 경기도 끝낸 경기 1개) ${JSON.stringify(lost)}`);
s = (await state(c)).ok;
ok(s?.streakBest === 5 && s.streakRank === 1 && s.uniforms.includes('teal') && !s.uniforms.includes('white'), `최고 연승 ${JSON.stringify([s?.streakBest, s?.streakRank, s?.uniforms])}`);
// 해피코인: 연승전도 끝낸 경기마다 1개뿐 (run:<id> 한 줄)
const sc = (await db.query(`select count(*)::int n, count(distinct l.ref)::int d from public.sia_coin_logs l join public.dodge_runs u on l.ref = 'run:' || u.id::text
  where l.user_id = $1 and l.game = 'dodge' and u.streak is not null`, [c])).rows[0] as Row;
const sr = (await db.query(`select count(*)::int n from public.dodge_runs where user_id = $1 and streak is not null and finished_at is not null and stats is not null and (won or started_at < finished_at - interval '20 seconds')`, [c])).rows[0] as Row;
ok(sc.n === sc.d && sc.n >= 7 && sc.n <= sr.n, `연승전 코인은 끝낸 경기마다 한 번 ${JSON.stringify([sc, sr])}`);
// 새로 시작하면 열려 있던 연승전은 끝난다 · 나가기도 끝낸다
st = (await sStart(c)).ok;
const st2 = (await sStart(c)).ok;
ok((await db.query('select ended_at is not null e from public.dodge_streaks where id = $1', [st.streak])).rows[0]['e'] === true
  && (await db.query('select finished_at is not null e, won from public.dodge_runs where id = $1', [st.next.run])).rows[0]['e'] === true, '새 연승전을 시작하면 앞의 것은 끝');
await call(c, 'select public.dodge_forfeit($1) r', [st2.next.run]);
ok((await db.query('select ended_at is not null e from public.dodge_streaks where id = $1', [st2.streak])).rows[0]['e'] === true, '나가기 = 연승전 끝');
await backdate(st2.next.run, 60);
ok((await sFinish(c, st2.next.run, true)).ok?.reason === 'done', '나간 연승전 판은 못 끝냄');
// 랭킹: 관리자 제외, 최고 연승 순
st = (await sStart(adm, ['pig', 'dog', 'cat', 'rooster'])).ok;
await sWin(adm, st.next.run, []);
st = (await sStart(a)).ok;
await sWin(a, st.next.run, []);
const kr = await as(null, `select nickname, place, wins, total from public.dodge_ranking where mode = 'streak' order by place`);
ok(kr.length === 2 && kr[0].nickname === 'dodgec' && kr[0].wins === 5 && kr[1].nickname === 'dodgea' && kr[1].wins === 1 && kr[0].total === 2, `연승전 랭킹 (관리자 제외) ${JSON.stringify(kr)}`);
ok((await as(null, `select count(*)::int n from public.dodge_ranking where mode = 'league'`))[0].n === 2, '리그 랭킹은 그대로');
await db.exec(`update public.app_settings set value = 'false'::jsonb where key = 'game_open:dodge'`);
ok(err(await sStart(a), 'game closed') && err(await begin2(a, 'easy', 1, 2), 'game closed'), '닫히면 연승전 · 세트 경기 시작 못 함');
await db.exec(`update public.app_settings set value = 'true'::jsonb where key = 'game_open:dodge'`);

// ---- 주말 이벤트 · 캐릭터 게임 목록 ----
ok((await db.query(`select plays from public._weekend_games() where id = 'dodge'`)).rows[0]?.['plays']?.[0] === 'dodge', '주말 이벤트 후보에 dodge');
ok((await db.query(`select count(*)::int n from public._weekend_games()`)).rows[0]['n'] >= 28, '주말 이벤트 후보 28개 이상 (예전 24 + dodge · siege · yokai · hive, 그 뒤 게임이 더 붙는다)');
ok((await db.query(`select 'dodge' = any(public._character_games()) r`)).rows[0]['r'] === true, '_character_games 에 dodge');

// ---- 권한 ----
for (const t of ['dodge_profiles', 'dodge_runs', 'dodge_pvp', 'dodge_streaks']) {
  ok(err(await call(a, `select count(*) r from public.${t}`), 'permission'), `${t} 직접 읽기 막힘`);
  ok(err(await call(a, `delete from public.${t} returning 1 r`), 'permission'), `${t} 직접 지우기 막힘`);
}
ok(err(await call(a, `insert into public.dodge_profiles (user_id) values ($1) returning 1 r`, [a]), 'permission'), 'dodge_profiles 직접 넣기 막힘');
ok(err(await call(a, `insert into public.dodge_pvp (room, match, host, guest) values ('x', 1, $1, $2) returning 1 r`, [a, b]), 'permission'), 'dodge_pvp 직접 넣기 막힘');
for (const fn of [`_dodge_pvp_try('room1', 1, '${a}', '${b}')`, `_dodge_pvp_sweep('${a}')`, `_cat_progress_dodge('${a}')`, '_dodge_const()', `_dodge_row('${a}')`,
  `_dodge_uniforms('${a}')`, '_dodge_uniform_ids()', '_dodge_streak_next(gen_random_uuid())', '_dodge_streak_level(1)', `_dodge_stats_ok('{}'::jsonb)`]) {
  ok(err(await call(a, `select public.${fn} r`), 'permission'), `${fn} 직접 못 부름`);
}
for (const q of ['select public.dodge_state() r', `select public.dodge_league_start('easy', 1, array['rat','ox','tiger','rabbit']) r`,
  `select public.dodge_pvp_settle() r`, `select public.dodge_forfeit(gen_random_uuid()) r`,
  `select public.dodge_league_begin('easy', 1, array['rat','ox','tiger','rabbit'], 2) r`, `select public.dodge_streak_start(array['rat','ox','tiger','rabbit']) r`,
  `select public.dodge_streak_finish(gen_random_uuid(), true, '{}'::jsonb, '{}'::text[]) r`, `select public.dodge_set_uniform('blue') r`]) {
  ok(err(await call(null, q), 'permission'), `로그인 안 하면 못 부름: ${q}`);
}
ok((await db.query(`select value from shipped_open where key = 'game_open:dodge'`)).rows[0]?.['value'] === false, '닫힌 채로 시작');

console.log(`${checks - fails}/${checks} 통과`);
if (fails) process.exit(1);
