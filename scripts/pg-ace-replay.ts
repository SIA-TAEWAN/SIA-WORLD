/**
 * <시각>_ace_replay.sql (시아에이스 다시 보기) 을 실제 Postgres(PGlite)에서 확인한다:
 *   A. 권한 · 모양: ace_replay_list() · ace_replay_get(uuid) 는 로그인한 사람만 (anon 거절, 로그인 없이 부르면 need login),
 *      security definer + search_path, stable (읽기만). 표(ace_runs · ace_run_logs)는 여전히 기기가 못 읽는다.
 *   B. 목록: 끝까지 한 내 판만, 최근에 끝난 것부터 3판. 한 줄의 칸 · 저장된 결과 그대로. 오늘의 도전 판은 daily 에 그날.
 *      끝나지 않은 판 · 싸우는 중에 끝을 보낸 판 · 입력 기록이 지워졌거나 모자란 판 · 남의 판은 없다 (빠진 자리는 그 앞 판이 채운다).
 *      규칙 판본이 다른 판은 rules 값과 함께 그대로 나온다 (기기가 '이전 버전' 으로 막는다).
 *   C. 한 판: 내 끝난 판의 씨앗 + 입력 기록 조각을 seq 순서대로. 남의 판 · 없는 판 · 끝나지 않은 판 = no run, 기록이 모자란 판 = no log.
 *   D. 아무것도 바꾸지 않는다: 부르기 앞뒤로 판 · 기록 · 진행 · 최고 기록 · 지갑 · 코인 기록 · 미션 · 오늘의 도전이 글자까지 같다. 닫힌 게임이어도 볼 수 있다.
 *   E. 보관 기간은 그대로: 14일 지난 판은 다음 ace_start 가 지우고 (기록도 같이), 그 뒤로는 목록에도 없고 읽을 수도 없다.
 * 입력 기록의 내용은 여기서 보지 않는다 (다시 돌리기는 Edge Function ace-finish 와 기기의 일 — games/ace/tests/playback.test.ts).
 * 판은 ace_start / ace_daily_start 로 열고, ace-finish 가 하듯 service_role 로 ace_finish_verified 에 조각과 결과를 넣는다.
 *
 *   node --experimental-strip-types scripts/pg-ace-replay.ts <pg 폴더> [마이그레이션 폴더]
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
  create table auth.users (id uuid primary key default gen_random_uuid(), email text, raw_user_meta_data jsonb, encrypted_password text, updated_at timestamptz);
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  grant execute on function auth.uid() to anon, authenticated;
  create publication supabase_realtime;
  create schema cron; create table cron.jobs (name text primary key, sched text, cmd text);
  create function cron.schedule(n text, s text, c text) returns bigint language sql as $$ insert into cron.jobs values (n, s, c) on conflict (name) do update set sched = excluded.sched, cmd = excluded.cmd returning 1::bigint $$;
  create schema net; create table net.calls (id serial, url text, headers jsonb, body jsonb);
  create function net.http_post(url text, headers jsonb, body jsonb) returns bigint language sql as $$ insert into net.calls (url, headers, body) values (url, headers, body) returning id::bigint $$;
`);

const files = readdirSync(migDir).filter((f) => f.endsWith('.sql')).sort();
const target = files.find((f) => f.endsWith('_ace_replay.sql'));
if (!target) throw new Error('_ace_replay.sql 이 없다');
for (const f of files) {
  try {
    await db.exec(readFileSync(join(migDir, f), 'utf8').replace(/create extension if not exists pg_(cron|net)[^;]*;/g, ''));
  } catch (e) {
    throw new Error(`${f}: ${(e as Error).message}`);
  }
}
console.log(`마이그레이션 적용 끝 (${migDir}, 대상 ${target})`);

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
const signUp = async (login: string): Promise<string> =>
  (await db.query('insert into auth.users (email, raw_user_meta_data) values ($1, $2) returning id', [`${login}@sia-world.local`, { nickname: login.slice(0, 8) }])).rows[0].id;
await db.exec(`update public.app_settings set value = 'true'::jsonb where key like 'game_open:%'`);

const RULES = Number(await one('select public._ace_rules() r'));
const LIST = 'select public.ace_replay_list() r';
const GET = 'select public.ace_replay_get($1) r';
const list = async (u: string): Promise<Row[]> => (await as(u, LIST)) as Row[];
const ids = (rows: Row[]) => rows.map((x) => x.id as string);
/** 같은 값인가 (jsonb 는 키 순서를 바꿔 돌려주니 키를 정렬해 견준다) */
const canon = (v: unknown): unknown => (Array.isArray(v) ? v.map(canon)
  : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v as Row).sort().map((k) => [k, canon((v as Row)[k])])) : v);
const same = (a: unknown, b: unknown) => JSON.stringify(canon(a)) === JSON.stringify(canon(b));

/** 서버가 다시 돌려 남기는 결과의 모양 (_shared/ace/replay.ts RunResult). 값은 이 검사용으로 지어낸 것 — SQL 은 그대로 저장한다 */
const result = (mode: string, ticks: number, score: number, more: Row = {}): Row => ({
  mode, score, rankScore: score, kills: 7, seconds: Math.floor(ticks / 60), stage: mode === 'arcade' ? 1 : 0, cleared: 0, done: false,
  bossKills: 0, bosses: 0, clears: 0, over: true, playing: false, ticks, ...more,
});
/** ace-finish 가 조각 하나를 받아 하는 저장 (service_role). ticks = 그 판에서 지금까지의 스텝 합 */
const put = (u: string, run: string, seq: number, ticks: number, log: string, final: boolean, res: Row) =>
  as(null, 'select public.ace_finish_verified(p_user => $1, p_run => $2, p_seq => $3, p_ticks => $4, p_state => $5, p_log => $6, p_final => $7, p_result => $8, p_stats => $9) r',
    [u, run, seq, ticks, final ? null : { v: RULES }, log, final, res, null], 'service_role');
let clock = 0;
/**
 * 판 하나: 시작 → 조각들 (마지막이 끝 조각, final = false 면 끝을 보내지 않는다). 끝난 때는 부를 때마다 1분씩 뒤 (목록 순서가 분명하게).
 * 돌려주는 것 = { run, seed, logs, res }
 */
async function play(u: string, logs: string[], o: { final?: boolean; daily?: boolean; score?: number; more?: Row } = {}): Promise<{ run: string; seed: number; logs: string[]; res: Row }> {
  const st = (await as(u, o.daily ? 'select public.ace_daily_start() r' : `select public.ace_start('arcade', 'normal', 'dragon', 1) r`)) as Row;
  const mode = o.daily ? 'endless' : 'arcade';
  // 게임 시간이 실제 시간보다 길면 'too fast' 라, 판을 10분 전에 시작한 것으로
  await db.query(`update public.ace_runs set started_at = now() - interval '10 minutes' where id = $1`, [st.run]);
  let ticks = 0;
  let res: Row = {};
  for (let i = 0; i < logs.length; i++) {
    ticks += 200;
    const last = i === logs.length - 1;
    res = result(mode, ticks, o.score ?? 1000 + clock, last ? o.more : { over: false, playing: true });
    await put(u, st.run, i, ticks, logs[i], last && o.final !== false, res);
  }
  if (o.final !== false) await db.query(`update public.ace_runs set finished_at = timestamptz '2026-12-20 00:00:00+00' + make_interval(mins => $2) where id = $1`, [st.run, ++clock]);
  return { run: st.run as string, seed: Number(st.seed), logs, res };
}

// ---------- A. 권한 · 모양 ----------
for (const fn of ['public.ace_replay_list()', 'public.ace_replay_get(uuid)']) {
  const p = (await db.query(`select has_function_privilege('anon', $1, 'execute') anon, has_function_privilege('authenticated', $1, 'execute') auth,
    (select provolatile from pg_proc where oid = $1::regprocedure) vol, (select prosecdef from pg_proc where oid = $1::regprocedure) def,
    (select proconfig::text from pg_proc where oid = $1::regprocedure) cfg,
    (select coalesce(bool_or(a.grantee = 0), false) from pg_proc p, aclexplode(p.proacl) a where p.oid = $1::regprocedure) pub`, [fn])).rows[0] as Row;
  ok(p.anon === false && p.auth === true && p.pub === false, `${fn}: authenticated 만 부를 수 있다 (anon ${p.anon} · public ${p.pub})`);
  ok(p.vol === 's' && p.def === true && /search_path=public/.test(String(p.cfg)), `${fn}: stable (읽기만) · security definer · search_path (${p.vol} · ${p.cfg})`);
}
ok(/permission denied/.test(await err(null, LIST, [], 'anon')), 'anon 이 목록을 부르면 거절');
ok(/permission denied/.test(await err(null, GET, ['00000000-0000-0000-0000-000000000000'], 'anon')), 'anon 이 한 판을 부르면 거절');
ok(/need login/.test(await err(null, LIST)), '로그인 없이 (auth.uid() 없음) 목록 = need login');
ok(/need login/.test(await err(null, GET, ['00000000-0000-0000-0000-000000000000'])), '로그인 없이 한 판 = need login');
for (const t of ['public.ace_runs', 'public.ace_run_logs']) {
  ok((await one(`select bool_or(has_table_privilege(r, $1, 'select')) r from unnest(array['anon', 'authenticated']) r`, [t])) === false, `${t}: 기기는 여전히 직접 못 읽는다`);
}

// ---------- B. 목록 ----------
const a = await signUp('acerpa'), b = await signUp('acerpb'), c = await signUp('acerpc');
ok(same(await list(a), []), '한 판도 안 한 사람: 빈 목록 []');

const r1 = await play(a, ['0*5k', '4*5k,C', '0*5j,1']);
let rows = await list(a);
ok(rows.length === 1 && rows[0].id === r1.run, `끝낸 판 하나: 목록에 그 판 (${rows.length}줄)`);
const row = rows[0] ?? {};
ok(same(Object.keys(row).sort(), ['daily', 'difficulty', 'finishedAt', 'firstStage', 'id', 'mode', 'result', 'rules', 'ship']),
  `한 줄의 칸: ${Object.keys(row).sort().join(' · ')} (씨앗 · 입력 기록은 목록에 없다)`);
ok(row.mode === 'arcade' && row.difficulty === 'normal' && row.ship === 'dragon' && row.firstStage === 1 && row.daily === null && row.rules === RULES,
  `모드 · 난이도 · 기체 · 첫 스테이지 · 규칙 판본 (${row.mode} · ${row.difficulty} · ${row.ship} · ${row.firstStage} · rules ${row.rules})`);
ok(same(row.result, r1.res) && row.result.ticks === 600 && row.result.playing === false, `result = 서버가 남긴 결과 그대로 (ticks ${row.result?.ticks} · score ${row.result?.score})`);
ok(typeof row.finishedAt === 'string' && !Number.isNaN(Date.parse(row.finishedAt)), `finishedAt = 끝난 때 (${row.finishedAt})`);

// 끝나지 않은 판 (조각은 보냈지만 끝을 보내지 않았다 — 멈춤 창에서 그만둔 판)
const open = await play(a, ['0*5k', '0*5k'], { final: false });
ok(same(ids(await list(a)), [r1.run]), '끝을 보내지 않은 판은 목록에 없다');
// 싸우는 중에 끝을 보낸 판 (기록 · 해피코인 없는 판)
const quit = await play(a, ['0*5k'], { more: { over: false, playing: true } });
ok(same(ids(await list(a)), [r1.run]), '싸우는 중에 끝을 보낸 판 (result.playing) 은 목록에 없다');

// 오늘의 도전 판
const d1 = await play(a, ['0*5k', '8*5k'], { daily: true });
rows = await list(a);
ok(same(ids(rows), [d1.run, r1.run]) && rows[0].mode === 'endless' && /^\d{4}-\d{2}-\d{2}$/.test(String(rows[0].daily)) && rows[0].daily === (await one(`select to_char(daily, 'YYYY-MM-DD') r from public.ace_runs where id = $1`, [d1.run])),
  `오늘의 도전 판: 끝없는 모드 · daily = 그날 (${rows[0]?.daily}) · 최근에 끝난 것부터`);

// 3판까지만, 최근에 끝난 것부터
const r2 = await play(a, ['0*5k']), r3 = await play(a, ['1*5k', '2*5k']), r4 = await play(a, ['3*5k']);
ok(same(ids(await list(a)), [r4.run, r3.run, r2.run]), '끝낸 판이 5개여도 최근 3판만 (끝난 순서)');
// 시작은 먼저 했지만 나중에 끝난 판이 앞에 온다 (끝난 때 순서)
await db.query(`update public.ace_runs set finished_at = timestamptz '2026-12-24 00:00:00+00' where id = $1`, [r1.run]);
ok(same(ids(await list(a)), [r1.run, r4.run, r3.run]), '순서는 시작한 때가 아니라 끝난 때');
await db.query(`update public.ace_runs set finished_at = timestamptz '2026-12-20 00:00:00+00' + interval '1 minute' where id = $1`, [r1.run]);

// 남의 판
const other = await play(b, ['5*5k', '6*5k']);
ok(same(ids(await list(b)), [other.run]) && !ids(await list(a)).includes(other.run), '목록은 내 판만 (남의 판이 섞이지 않는다)');
ok(same(await list(c), []), '판이 없는 다른 사람: 빈 목록');

// 규칙 판본이 다른 판: 목록에 그대로 (기기가 이전 버전으로 막는다)
await db.query('update public.ace_runs set rules = rules - 1 where id = $1', [r3.run]);
rows = await list(a);
ok(rows.find((x) => x.id === r3.run)?.rules === RULES - 1 && rows.find((x) => x.id === r4.run)?.rules === RULES, `규칙 판본이 다른 판도 rules 값과 함께 나온다 (${RULES - 1})`);

// ---------- C. 한 판 ----------
let got = (await as(a, GET, [r1.run])) as Row;
ok(same(got.chunks, r1.logs) && got.chunks.length === 3, `입력 기록 조각 3개가 보낸 순서대로 (${JSON.stringify(got.chunks)})`);
ok(got.seed === r1.seed && Number.isInteger(got.seed) && got.id === r1.run, `씨앗 = ace_start 가 준 씨앗 (${got.seed})`);
ok(same(Object.keys(got).sort(), ['chunks', 'daily', 'difficulty', 'finishedAt', 'firstStage', 'id', 'mode', 'result', 'rules', 'seed', 'ship']) && same(got.result, r1.res)
  && got.mode === 'arcade' && got.ship === 'dragon' && got.difficulty === 'normal' && got.firstStage === 1 && got.rules === RULES, '한 판의 칸: 목록의 한 줄 + seed · chunks');
// 표에 들어간 순서와 상관없이 seq 순서: 첫 조각 줄을 지웠다가 다시 넣는다 (표에서는 맨 뒤)
await db.query('delete from public.ace_run_logs where run_id = $1 and seq = 0', [r1.run]);
await db.query('insert into public.ace_run_logs (run_id, seq, log) values ($1, 0, $2)', [r1.run, r1.logs[0]]);
got = (await as(a, GET, [r1.run])) as Row;
ok(same(got.chunks, r1.logs), '조각은 표에 들어간 순서가 아니라 seq 순서');
got = (await as(a, GET, [d1.run])) as Row;
ok(same(got.chunks, d1.logs) && got.seed === d1.seed && got.mode === 'endless' && typeof got.daily === 'string', `오늘의 도전 판도 같다 (daily ${got.daily})`);
got = (await as(a, GET, [r3.run])) as Row;
ok(got.rules === RULES - 1 && same(got.chunks, r3.logs), '규칙 판본이 다른 판: rules 값과 함께 준다 (기기가 막는다)');

ok(/no run/.test(await err(b, GET, [r1.run])), '남의 판 = no run');
ok(/no run/.test(await err(a, GET, [other.run])), '남의 판 (반대쪽) = no run');
ok(/no run/.test(await err(c, GET, [r1.run])), '판이 없는 사람이 남의 판 = no run');
ok(/no run/.test(await err(a, GET, [open.run])), '끝나지 않은 내 판 = no run');
ok(/no run/.test(await err(a, GET, ['00000000-0000-0000-0000-000000000000'])), '없는 판 = no run');
ok(/no run/.test(await err(a, GET, [null])), '판 번호 없이 = no run');
ok(same(((await as(a, GET, [quit.run])) as Row).result.playing, true), '싸우는 중에 끝을 보낸 내 판: 읽을 수는 있다 (목록에는 없고, 기기가 결과의 playing 으로 막는다)');

// 입력 기록이 지워진 판 · 모자란 판
await db.query('delete from public.ace_run_logs where run_id = $1', [r4.run]);
ok(/no log/.test(await err(a, GET, [r4.run])), '입력 기록이 모두 지워진 판 = no log');
ok(same(ids(await list(a)), [r3.run, r2.run, d1.run]), '기록이 지워진 판은 목록에서 빠지고 그 앞 판이 자리를 채운다');
await db.query('delete from public.ace_run_logs where run_id = $1 and seq = 0', [r3.run]);
ok(/no log/.test(await err(a, GET, [r3.run])), '조각 하나가 빠진 판 = no log');
ok(same(ids(await list(a)), [r2.run, d1.run, r1.run]), '조각이 모자란 판도 목록에 없다');
await db.query('insert into public.ace_run_logs (run_id, seq, log) values ($1, 7, $2)', [r2.run, 'x']);
ok(same(((await as(a, GET, [r2.run])) as Row).chunks, r2.logs), '받은 조각 수(seq) 밖의 줄은 내보내지 않는다');
await db.query('delete from public.ace_run_logs where run_id = $1 and seq = 7', [r2.run]);

// ---------- D. 아무것도 바꾸지 않는다 ----------
const state = async (): Promise<string> => String(await one(`select md5(
  coalesce((select string_agg(t::text, '|' order by t.id) from public.ace_runs t), '') || '#' ||
  coalesce((select string_agg(t::text, '|' order by t.run_id, t.seq) from public.ace_run_logs t), '') || '#' ||
  coalesce((select string_agg(t::text, '|' order by t.user_id) from public.ace_profiles t), '') || '#' ||
  coalesce((select string_agg(t::text, '|' order by t.user_id, t.mode) from public.ace_records t), '') || '#' ||
  coalesce((select string_agg(t::text, '|' order by t.user_id) from public.wallets t), '') || '#' ||
  (select count(*) from public.sia_coin_logs)::text || '#' ||
  coalesce((select string_agg(t::text, '|' order by t::text) from public.game_missions t), '') || '#' ||
  coalesce((select string_agg(t::text, '|' order by t::text) from public.mission_coin_totals t), '') || '#' ||
  coalesce((select string_agg(t::text, '|' order by t::text) from public.daily_scores t), '')) r`));
const before = await state();
for (const u of [a, b, c]) {
  await list(u);
  for (const id of [r1.run, r2.run, d1.run, other.run, open.run]) await err(u, GET, [id]);
}
ok((await state()) === before, '목록 · 한 판 읽기 앞뒤로 판 · 기록 · 진행 · 최고 기록 · 지갑 · 코인 기록 · 미션 · 오늘의 도전이 글자까지 같다');
// 닫힌 게임이어도 지난 판은 볼 수 있다 (판을 시작하는 것이 아니다 — _require_open 을 부르지 않는다)
await db.exec(`update public.app_settings set value = 'false'::jsonb where key = 'game_open:ace'`);
ok(/game closed/.test(await err(a, `select public.ace_start('arcade', 'normal', 'dragon', 1) r`)), '(닫힌 게임: 새 판 시작은 막힌다)');
ok(same(ids(await list(a)), [r2.run, d1.run, r1.run]) && same(((await as(a, GET, [r1.run])) as Row).chunks, r1.logs), '닫힌 게임이어도 지난 판 목록 · 한 판 읽기는 된다');
await db.exec(`update public.app_settings set value = 'true'::jsonb where key = 'game_open:ace'`);

// ---------- E. 보관 기간은 그대로 (14일) ----------
await db.query(`update public.ace_runs set started_at = now() - interval '15 days' where id = $1`, [r1.run]);
ok(ids(await list(a)).includes(r1.run), '(15일 전에 시작한 판: 지워지기 전까지는 목록에 있다)');
const fresh = await play(a, ['9*5k']);
ok((await one('select count(*)::int r from public.ace_runs where id = $1', [r1.run])) === 0 && (await one('select count(*)::int r from public.ace_run_logs where run_id = $1', [r1.run])) === 0,
  '14일 지난 판은 다음 ace_start 가 지운다 (입력 기록도 같이)');
ok(same(ids(await list(a)), [fresh.run, r2.run, d1.run]) && /no run/.test(await err(a, GET, [r1.run])), '지워진 판은 목록에도 없고 읽을 수도 없다 (no run)');

console.log(`\n${checks - fails}/${checks} 통과`);
await db.close();
process.exit(fails ? 1 : 0);
