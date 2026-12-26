/**
 * 시아요괴행 마이그레이션(…_yokai.sql)을 실제 Postgres(PGlite)에서 돌려 본다: 모든 마이그레이션을 차례로 올린 뒤
 * yokai_state · yokai_start (맵 잠금 · 띠 잠금 · 고양이 · 규칙 판) · yokai_finish_verified (yokai-finish 가 다시 돌린 결과를 넣는 곳:
 * 깸 · 실패 · 최단 시간 · 점수 상한 · 띠 열기 · 도감) · 해피코인(15초 판 · 밀린 코인) · 랭킹 · 주말 후보 · 권한.
 * 규칙 엔진은 부르지 않는다 (yokai_finish_verified 에 결과를 바로 넣는다 — 엔진은 games/yokai 의 vitest 가 본다).
 *
 *   node --experimental-strip-types scripts/pg-check.ts <pg 폴더> [마이그레이션 폴더]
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
// 마이그레이션이 정한 값은 shipped_open 에 남기고, 규칙을 보기 위해 모두 연다 (닫힘 확인은 아래에서 따로)
await db.exec(`create temp table shipped_open as select key, value from public.app_settings where key like 'game_open:%'`);

let fails = 0;
let checks = 0;
const ok = (cond: boolean, msg: string) => {
  checks++;
  if (!cond || process.env.VERBOSE) console.log(`${cond ? 'OK  ' : 'FAIL'} ${msg}`);
  if (!cond) fails++;
};
const signUp = async (login: string): Promise<string> =>
  (await db.query('insert into auth.users (email, raw_user_meta_data) values ($1, $2) returning id', [`${login}@sia-world.local`, { nickname: login }])).rows[0].id;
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
async function svc(sql: string, params: unknown[] = []): Promise<{ ok?: any; error?: string }> {
  await db.exec(`reset role; select set_config('request.jwt.claim.sub', '', false); set role service_role`);
  try {
    return { ok: ((await db.query(sql, params)).rows as Row[])[0]?.r };
  } catch (e) {
    return { error: (e as Error).message };
  } finally {
    await db.exec('reset role');
  }
}
const RULES = (await db.query(`select (public._yokai_const()->>'rules')::int r`)).rows[0]['r'] as number;
const MAX1 = (await db.query(`select (public._yokai_const()->'maxScore'->>0)::int r`)).rows[0]['r'] as number;
const backdate = (run: string, sec: number) => db.query(`update public.yokai_runs set started_at = now() - make_interval(secs => $2) where id = $1`, [run, sec]);
const ageCoins = (u: string) => db.query(`update public.sia_coin_logs set created_at = created_at - interval '1 minute' where user_id = $1`, [u]);
const setCleared = (u: string, maps: number[]) => db.query(`update public.yokai_profiles set cleared = $2 where user_id = $1`, [u, maps]);
const start = (u: string, map: number, ch = 'rat', rules: number | null = RULES) => call(u, 'select public.yokai_start($1, $2, $3) r', [map, ch, rules]);
const FINISH = 'select public.yokai_finish_verified($1, $2, $3, $4, $5, $6, $7, $8) r';
const fin = (u: string, run: string, result: string, ticks: number, deaths = 0, score = 0, codex: unknown = {}) =>
  svc(FINISH, [u, run, result, ticks, deaths, score, codex, 'log']);
/** 맵 n 을 깬다 (시작 → 시간 당기기 → 끝). 코인 15초 규칙을 피하려고 코인 기록도 당긴다 */
async function clearMap(u: string, n: number, ticks: number, score: number, ch = 'rat', deaths = 0): Promise<any> {
  const r = await start(u, n, ch);
  if (r.error) return r;
  await backdate(r.ok.run, Math.ceil(ticks / 60) + 5);
  await ageCoins(u);
  const f = await fin(u, r.ok.run, 'clear', ticks, deaths, score);
  return f.ok ?? f;
}

const a = await signUp('yokaia');
const b = await signUp('yokaib');
const c = await signUp('yokaic');
const adm = await signUp('yokaiadm');
await db.query('update public.profiles set is_admin = true where id = $1', [adm]);

// ---- 닫힌 채로 시작 ----
ok((await db.query(`select value from shipped_open where key = 'game_open:yokai'`)).rows[0]?.['value'] === false, 'game_open:yokai = false 로 넣음');
ok((await start(a, 1)).error?.includes('game closed') === true, '닫힌 게임은 보통 사람이 시작 못 함');
ok(!(await start(adm, 1)).error, '관리자는 닫혀 있어도 시작');
await db.exec(`update public.app_settings set value = 'true'::jsonb where key like 'game_open:%'`);

// ---- 상태 ----
let s = (await call(a, 'select public.yokai_state() r')).ok;
ok(s?.maps === 12 && s.rules === RULES && JSON.stringify(s.cleared) === '[]' && JSON.stringify(s.unlocked) === '["rat","ox","tiger","rabbit"]'
  && JSON.stringify(s.best) === '{}' && s.total === 0 && s.isAdmin === false && s.totalRank === null && s.character === 'rat'
  && s.catHave === 0 && s.catNeed === 3, `처음 상태 ${JSON.stringify(s)}`);
ok(!!(await call(null, 'select public.yokai_state() r')).error, '로그인 안 하면 yokai_state 못 부름');

// ---- 시작 거절 ----
ok((await start(a, 2)).error?.includes('locked map') === true, '맵 1 을 안 깨면 맵 2 잠김');
ok((await start(a, 0)).error?.includes('bad map') === true && (await start(a, 13)).error?.includes('bad map') === true, '없는 맵');
ok((await start(a, 1, 'dragon')).error?.includes('locked character') === true, '용은 맵 1 을 깨야');
ok((await start(a, 1, 'cat')).error?.includes('locked character') === true, '고양이는 사야');
ok((await start(a, 1, 'unicorn')).error?.includes('bad character') === true, '없는 캐릭터');
ok((await start(a, 1, 'rat', RULES + 1)).error?.includes('old rules') === true, '다른 규칙 판은 old rules');
ok(!(await start(a, 1, 'rabbit', null)).error, '규칙 판 없이(null) 부르면 검사 안 함 · 토끼는 처음부터');
ok((await call(a, 'select count(*)::int r from public.yokai_runs')).error?.includes('permission') === true, 'yokai_runs 직접 못 읽음');

// ---- 맵 1 ----
const r1 = (await start(a, 1, 'tiger')).ok;
ok(typeof r1?.run === 'string' && r1.map === 1 && r1.character === 'tiger' && r1.rules === RULES && Number.isInteger(Number(r1.seed)), `맵 1 시작 ${JSON.stringify(r1)}`);
ok((await fin(a, r1.run, 'clear', 60 * 120)).error?.includes('too fast') === true, '2분 판을 바로 끝냄 = too fast');
ok((await call(a, FINISH, [a, r1.run, 'clear', 10, 0, 0, {}, 'x'])).error?.includes('permission') === true, '사용자는 yokai_finish_verified 를 못 부름');
ok((await fin(a, r1.run, 'win', 10)).error?.includes('bad result') === true, '없는 결과');
ok((await fin(a, r1.run, 'clear', 0)).error?.includes('bad result') === true, '0틱 깸');
ok((await fin(a, r1.run, 'fail', 10, -1)).error?.includes('bad result') === true, '음수 죽음');
ok((await fin(b, r1.run, 'fail', 10)).error?.includes('no run') === true, '다른 사람 판');
await backdate(r1.run, 125);
await ageCoins(a);
let f = (await fin(a, r1.run, 'clear', 60 * 120, 2, MAX1 + 5000, { foes: ['kappa', 'oni'], bosses: ['gumiho'], junk: 3 })).ok;
ok(f?.verified === true && f.result === 'clear' && f.map === 1 && f.ticks === 7200 && f.deaths === 2 && f.score === MAX1 && f.newBestTime === true
  && f.newBestScore === true && f.bestTicks === 7200 && f.bestScore === MAX1 && f.unlocked === 'dragon' && JSON.stringify(f.cleared) === '[1]'
  // 지갑에는 하루 미션 몫(+10, sia_coin_logs 에는 안 적힘)도 들어가서 판당 해피코인은 미션 몫을 빼고 본다
  && f.newClear === true && f.total === MAX1 && f.coin === true && f.siaCoins - (f.missions?.gained ?? 0) === 1 && f.mapRank === 1 && f.totalRank === 1,
  `맵 1 깸 (점수는 상한으로 자름 · 용 열림) ${JSON.stringify(f)}`);
ok((await fin(a, r1.run, 'clear', 10)).error?.includes('already finished') === true, '같은 판 두 번');
s = (await call(a, 'select public.yokai_state() r')).ok;
ok(s?.unlocked.includes('dragon') && JSON.stringify(s.codex) === '{"foes":["kappa","oni"],"bosses":["gumiho"]}' && s.best['1']?.ticks === 7200
  && s.best['1'].deaths === 2 && s.best['1'].character === 'tiger' && s.character === 'tiger', `깬 뒤 상태 · 도감 ${JSON.stringify(s)}`);

// ---- 더 느린 깸: 시간 기록은 그대로, 점수만 오를 수 있다 · 도감 실패에도 합침 ----
await setCleared(a, [1]);
f = await clearMap(a, 1, 60 * 150, 100, 'dragon');
ok(f?.newBestTime === false && f.newBestScore === false && f.bestTicks === 7200 && f.unlocked === null && f.newClear === false && f.coin === true,
  `느린 깸은 기록 그대로 ${JSON.stringify(f)}`);
f = await clearMap(a, 1, 60 * 100, 50, 'dragon', 5);
ok(f?.newBestTime === true && f.bestTicks === 6000 && f.bestScore === MAX1, `빠른 깸은 최단 시간 ${JSON.stringify(f)}`);
s = (await call(a, 'select public.yokai_state() r')).ok;
ok(s?.best['1'].character === 'dragon' && s.best['1'].deaths === 5, `최단 기록 캐릭터 · 죽음 ${JSON.stringify(s?.best)}`);

// ---- 실패 · 짧은 판 · 밀린 코인 ----
await ageCoins(a);
const coins0 = (await call(a, 'select public.yokai_state() r')).ok.siaCoins as number;
const coinLogs = async () => (await db.query(`select count(*)::int n from public.sia_coin_logs where user_id = $1 and game = 'yokai'`, [a])).rows[0]['n'] as number;
const logs0 = await coinLogs();   // 지갑 값에는 미션 몫도 섞이니 판당 해피코인은 sia_coin_logs 개수로 센다
const r2 = (await start(a, 2)).ok;
ok(!!r2?.run, `맵 1 을 깨서 맵 2 열림 ${JSON.stringify(r2)}`);
await backdate(r2.run, 20);
f = (await fin(a, r2.run, 'fail', 600, 3, 999, { foes: ['tengu', 'kappa'] })).ok;
ok(f?.result === 'fail' && f.coin === false && f.newBestTime === false && f.bestTicks === null && JSON.stringify(f.cleared) === '[1]' && f.unlocked === null,
  `10초 실패 = 코인 없음 ${JSON.stringify(f)}`);
ok((await db.query(`select count(*)::int n from public.play_marks where user_id = $1 and game = 'yokai'`, [a])).rows[0]['n'] === 1, '짧은 판은 play_marks 에 한 판');
s = (await call(a, 'select public.yokai_state() r')).ok;
ok(JSON.stringify(s?.codex.foes) === '["kappa","oni","tengu"]', `실패에도 도감 합침 ${JSON.stringify(s?.codex)}`);
const r3 = (await start(a, 2)).ok;
await backdate(r3.run, 40);
f = (await fin(a, r3.run, 'fail', 60 * 30, 3)).ok;   // 30초 판, 하지만 바로 앞 코인 기록 없음 → 받음
ok(f?.coin === true && f.siaCoins === coins0 + 1, `30초 실패 = 코인 1 ${JSON.stringify(f)}`);
const r4 = (await start(a, 2)).ok;
await backdate(r4.run, 40);
f = (await fin(a, r4.run, 'fail', 60 * 30, 3)).ok;   // 방금 코인을 받아서 15초 규칙에 걸림
ok(f?.coin === false, `15초 규칙으로 못 받음 ${JSON.stringify(f)}`);
await ageCoins(a);
await start(a, 2);
s = (await call(a, 'select public.yokai_state() r')).ok;
ok(s?.siaCoins === coins0 + 2, `못 받은 판 코인은 다음 시작 때 ${s?.siaCoins}`);
ok(await coinLogs() === logs0 + 2, '판마다 한 번');
const r5 = (await start(a, 2)).ok;
await backdate(r5.run, 7 * 3600);
ok((await fin(a, r5.run, 'fail', 600)).error?.includes('too late') === true, '6시간 지난 판');

// ---- 띠 열기 · 맵 순서 · 고양이 ----
for (let m = 2; m <= 3; m++) {
  f = await clearMap(a, m, 60 * 200, 1000 * m);
  ok(f?.unlocked === ['snake', 'horse'][m - 2] && f.newClear === true, `맵 ${m} 깸 → ${f?.unlocked}`);
}
let cp = (await call(a, `select public.character_progress('yokai') r`)).ok;
ok(cp?.have === 3 && cp.need === 3, `고양이 조건 ${JSON.stringify(cp)}`);
ok((await call(b, `select public.buy_character('yokai', 'cat') r`)).ok?.reason === 'condition', '3맵 전에는 고양이 못 삼');
await db.query('update public.wallets set sia_coins = 150 where user_id = $1', [a]);
ok((await call(a, `select public.buy_character('yokai', 'cat') r`)).ok?.ok === true, '3맵 깨면 고양이 삼');
ok(!!(await start(a, 4, 'cat')).ok?.run, '고양이로 맵 4 시작');
ok((await start(a, 5)).error?.includes('locked map') === true, '맵 4 전에는 맵 5 잠김');
s = (await call(a, 'select public.yokai_state() r')).ok;
ok(JSON.stringify(s?.unlocked) === '["rat","ox","tiger","rabbit","dragon","snake","horse","cat"]' && s.total === MAX1 + 2000 + 3000 && s.catHave === 3,
  `캐릭터 · 합 ${JSON.stringify([s?.unlocked, s?.total])}`);
await setCleared(a, [1, 2, 3, 4, 5, 6, 7]);
f = await clearMap(a, 8, 60 * 200, 10);
ok(f?.unlocked === 'pig', `맵 8 깸 → 돼지 ${f?.unlocked}`);
f = await clearMap(a, 9, 60 * 200, 10);
ok(f?.unlocked === null && f.newClear === true, `맵 9 는 새 띠 없음 ${JSON.stringify(f?.unlocked)}`);

// ---- 관리자 ----
s = (await call(adm, 'select public.yokai_state() r')).ok;
ok(s?.isAdmin === true && s.unlocked.length === 12, `관리자 상태 ${JSON.stringify(s?.unlocked)}`);
ok(!!(await start(adm, 12, 'pig')).ok?.run, '관리자는 아무 맵 · 띠');
ok((await start(adm, 12, 'cat')).error?.includes('locked character') === true, '관리자도 고양이는 사야 (산책과 같다)');

// ---- 랭킹 ----
f = await clearMap(b, 1, 60 * 90, 500, 'ox');
ok(f?.mapRank === 1 && f.totalRank === 2, `b 맵 1 더 빠름 → 맵 1위, 점수 2위 ${JSON.stringify([f?.mapRank, f?.totalRank])}`);
f = await clearMap(c, 1, 60 * 90, 500, 'rabbit');
ok(f?.mapRank === 2, `c 같은 시간은 늦게 한 사람이 아래 ${f?.mapRank}`);
const tr = await as(null, `select nickname, ticks, deaths, character, place, total from public.yokai_time_ranking where map = 1 order by place`);
ok(tr.length === 3 && tr[0].nickname === 'yokaib' && tr[0].ticks === 5400 && tr[0].character === 'ox' && tr[1].nickname === 'yokaic' && tr[2].nickname === 'yokaia'
  && tr[2].ticks === 6000 && tr[0].total === 3, `맵 1 시간 랭킹 (로그인 안 해도) ${JSON.stringify(tr)}`);
const sr = await as(b, `select nickname, score, maps, place, total from public.yokai_score_ranking order by place`);
ok(sr.length === 3 && sr[0].nickname === 'yokaia' && sr[0].maps === 9 && sr[1].nickname === 'yokaib' && sr[2].nickname === 'yokaic', `점수 랭킹 ${JSON.stringify(sr)}`);
let rk = (await call(c, 'select public.yokai_map_ranking(1, 2) r')).ok;
ok(rk?.map === 1 && rk.rows.length === 2 && rk.rows[0].nickname === 'yokaib' && rk.rows[0].ticks === 5400 && rk.rows[0].character === 'ox'
  && typeof rk.rows[0].userId === 'string' && !!rk.rows[0].achievedAt && rk.mine?.place === 2 && rk.total === 3, `yokai_map_ranking ${JSON.stringify(rk)}`);
rk = (await call(a, 'select public.yokai_map_ranking(1, 1) r')).ok;
ok(rk?.rows.length === 1 && rk.mine?.place === 3 && rk.mine.ticks === 6000, `상위 밖이어도 내 줄 ${JSON.stringify(rk?.mine)}`);
rk = (await call(null, 'select public.yokai_map_ranking(5, 100) r')).ok;
ok(rk?.rows.length === 0 && rk.mine === null && rk.total === 0, `기록 없는 맵 ${JSON.stringify(rk)}`);
rk = (await call(c, 'select public.yokai_total_ranking(100) r')).ok;
ok(rk?.rows.length === 3 && rk.rows[0].nickname === 'yokaia' && rk.rows[0].maps === 9 && rk.mine?.place === 3 && rk.mine.score === 500 && rk.total === 3,
  `yokai_total_ranking ${JSON.stringify(rk)}`);

// ---- 주말 이벤트 · 고양이 게임 목록 ----
ok((await db.query(`select plays from public._weekend_games() where id = 'yokai'`)).rows[0]?.['plays']?.[0] === 'yokai', '주말 이벤트 후보에 yokai');
ok((await db.query(`select count(*)::int n from public._weekend_games()`)).rows[0]['n'] >= 28, '주말 후보 28개 이상 (예전 24 + dodge · siege · yokai · hive, 그 뒤로 더한 게임)');
ok((await db.query(`select 'yokai' = any(public._character_games()) and 'war' = any(public._character_games()) r`)).rows[0]['r'] === true, '_character_games 에 yokai (예전 목록 그대로)');

// ---- 표 · 도우미는 막혀 있다 ----
for (const t of ['yokai_profiles', 'yokai_runs', 'yokai_best']) {
  ok((await call(a, `select count(*) r from public.${t}`)).error?.includes('permission') === true, `${t} 직접 읽기 막힘`);
}
for (const fn of [`_yokai_pay_owed('${a}')`, `_cat_progress_yokai('${a}')`, '_yokai_const()', `_yokai_row('${a}')`]) {
  ok((await call(a, `select public.${fn} r`)).error?.includes('permission') === true, `${fn} 직접 못 부름`);
}

console.log(`${checks - fails}/${checks} 통과`);
if (fails) process.exit(1);
