/**
 * *_hduel_replay.sql (엘리멘탈 듀얼 '다시 보기': hduel_runs.rules · hduel_replay_list · hduel_replay_get) 을 실제 Postgres(PGlite)에서 확인한다.
 * 그 파일 바로 앞까지 올린 뒤 옛 hduel_start 로 판을 하나 끝내 두고 (규칙 번호가 없는 옛 줄), 나머지를 올려 앞뒤를 견준다.
 * 판은 실제 규칙(supabase/functions/_shared/hduel)으로 Edge Function hduel-finish 와 같은 순서로 끝낸다: hduel_start → verifyRun → hduel_finish_verified.
 * 받은 판은 화면이 쓰는 코드(games/hduel/src/replay.ts: cleanReplay · canReplay · ReplayFeeder) 로 다시 돌려 적힌 결과와 견준다.
 *
 *   node --experimental-strip-types scripts/pg-hduel-replay.ts <pg 폴더> [마이그레이션 폴더]
 *   <pg 폴더> = @electric-sql/pglite ≥ 0.4 를 설치한 폴더 (npm i @electric-sql/pglite@0.4)
 */
import { readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { HDUEL_RULES, STARTERS, type OppKind } from '../supabase/functions/_shared/hduel/data.ts';
import { aiDeck, botInputs, newMatch, verifyRun, type Input } from '../supabase/functions/_shared/hduel/match.ts';
import { Rng } from '../supabase/functions/_shared/hduel/rng.ts';
import { ReplayFeeder, canReplay, cleanReplay, cleanReplayRow } from '../games/hduel/src/replay.ts';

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

let fails = 0;
let checks = 0;
const ok = (cond: boolean, msg: string) => {
  checks++;
  console.log(`${cond ? 'OK  ' : 'FAIL'} ${msg}`);
  if (!cond) fails++;
};
const signUp = async (login: string): Promise<string> =>
  (await db.query('insert into auth.users (email, raw_user_meta_data) values ($1, $2) returning id', [`${login}@sia-world.local`, { nickname: login }])).rows[0].id;
/** uid 로 부른 결과 첫 줄의 r (uid 가 null 이면 로그인하지 않은 것) */
async function as(uid: string | null, sql: string, params: unknown[] = [], role = 'authenticated'): Promise<any> {
  await db.exec(`reset role; select set_config('request.jwt.claim.sub', '${uid ?? ''}', false); set role ${role}`);
  try {
    return ((await db.query(sql, params)).rows as Row[])[0]?.r;
  } finally {
    await db.exec('reset role');
  }
}
/** 오류 글자 (오류가 없으면 '') */
async function err(uid: string | null, sql: string, params: unknown[] = [], role = 'authenticated'): Promise<string> {
  try { await as(uid, sql, params, role); return ''; } catch (e) { return (e as Error).message; }
}
const one = async (sql: string, params: unknown[] = []): Promise<any> => ((await db.query(sql, params)).rows as Row[])[0]?.r;
const svc = async (sql: string, params: unknown[] = []): Promise<any> => {
  await db.exec('reset role; set role service_role');
  try { return ((await db.query(sql, params)).rows as Row[])[0]?.r; } finally { await db.exec('reset role'); }
};

/** 판을 시작만 한다 (hduel_start) */
const start = (uid: string, deck: string[], opp: OppKind, target: string | null = null): Promise<any> =>
  as(uid, 'select public.hduel_start($1, $2, $3, $4) as r', [deck, opp, HDUEL_RULES, target]);
let clock = 1000;
/** 한 판을 봇으로 끝까지 두고 서버에 보낸다 (hduel-finish 가 하는 일). 끝난 시각은 부를 때마다 1분씩 뒤로 (목록의 순서를 정한다) */
async function play(uid: string, deck: string[], opp: OppKind, target: string | null = null): Promise<{ id: string; seed: number; log: Input[]; winner: number; rounds: number; level: number; oppDeck: string[] | null }> {
  const st = await start(uid, deck, opp, target);
  const level = Number(st.level ?? 0);
  const seed = Number(st.seed);
  const oppDeck: string[] = st.oppDeck ?? aiDeck(seed, opp);
  const m = newMatch(seed, deck, oppDeck, opp, level);
  const rng = new Rng(seed ^ 77);
  const log: Input[] = [];
  for (let i = 0; i < 40 && m.phase !== 'over'; i++) log.push(...botInputs(m, rng));
  const v = verifyRun(seed, deck, oppDeck, opp, log, level);
  await db.query(`update public.hduel_runs set started_at = now() - interval '5 minutes' where id = $1`, [st.run]);
  await svc('select public.hduel_finish_verified($1, $2, $3, $4) as r', [uid, st.run, { winner: v.winner, rounds: v.rounds, stats: v.stats }, JSON.stringify(log)]);
  await db.query(`update public.hduel_runs set finished_at = now() - make_interval(mins => $2::int) where id = $1`, [st.run, --clock]);
  return { id: st.run, seed, log, winner: v.winner, rounds: v.rounds, level, oppDeck: st.oppDeck ?? null };
}
const startDef = async (): Promise<{ src: string; acl: string }> => {
  const r = ((await db.query(`select prosrc, proacl::text acl from pg_proc where proname = 'hduel_start' and pronargs = 4`)).rows as Row[])[0];
  return { src: String(r.prosrc).replace(/\r\n/g, '\n'), acl: String(r.acl) };
};

// ---------- 마이그레이션: 다시 보기 파일 바로 앞에서 옛 판을 하나 만들어 둔다 ----------
const files = readdirSync(migDir).filter((f) => f.endsWith('.sql')).sort();
const target = files.find((f) => /_hduel_replay\.sql$/.test(f));
if (!target) throw new Error('*_hduel_replay.sql 이 없다');
let a = ''; let b = '';
let oldRun: Awaited<ReturnType<typeof play>> | null = null;
let before: { src: string; acl: string } | null = null;
for (const f of files) {
  if (f === target) {
    a = await signUp('replaya');
    b = await signUp('replayb');
    await db.query(`update public.app_settings set value = 'true'::jsonb where key = 'game_open:hduel'`);
    oldRun = await play(a, STARTERS, 'normal');
    before = await startDef();
    const cols = ((await db.query(`select column_name c from information_schema.columns where table_schema = 'public' and table_name = 'hduel_runs'`)).rows as Row[]).map((r) => r.c);
    ok(!cols.includes('rules'), '앞 정의: hduel_runs 에 rules 열이 없다 (옛 판 한 줄을 끝내 두었다)');
  }
  try {
    await db.exec(readFileSync(join(migDir, f), 'utf8').replace(/create extension if not exists pg_(cron|net)[^;]*;/g, ''));
  } catch (e) {
    throw new Error(`${f}: ${(e as Error).message}`);
  }
}
console.log(`마이그레이션 적용 끝 (${migDir}, 다시 보기 = ${target})`);
if (!oldRun || !before) throw new Error('옛 판을 만들지 못했다');
const after = await startDef();

// ---------- hduel_start: 최신 정의 그대로 + 판에 규칙 번호 ----------
const NEW_INSERT = 'opp_name, level, rules) values (me, sd, p_deck, p_opp, od, ou, onm, lv, p_rules) returning id into rid;';
const OLD_INSERT = 'opp_name, level) values (me, sd, p_deck, p_opp, od, ou, onm, lv) returning id into rid;';
ok(before.src.includes(OLD_INSERT) && after.src.includes(NEW_INSERT) && after.src.replace(NEW_INSERT, OLD_INSERT) === before.src,
  `hduel_start: 앞 정의에서 판을 만드는 insert 에 rules 한 칸만 늘었다 (본문 ${before.src.length} → ${after.src.length}자, 나머지는 글자까지 같다)`);
/** 권한 목록의 순서는 다시 정의할 때마다 달라질 수 있어 정렬해서 견준다 */
const acls = (a: string): string => a.replace(/^\{|\}$/g, '').split(',').sort().join();
ok(acls(after.acl) === acls(before.acl) && /authenticated=X/.test(after.acl) && !/anon=X/.test(after.acl) && !/^\{=X|,=X/.test(after.acl), `hduel_start: 권한이 그대로다 (${after.acl})`);
const col = ((await db.query(`select data_type t, is_nullable n, column_default d from information_schema.columns where table_schema = 'public' and table_name = 'hduel_runs' and column_name = 'rules'`)).rows as Row[])[0];
ok(col?.t === 'integer' && col?.n === 'YES' && col?.d === null, 'hduel_runs.rules: int · null 허용 · 기본값 없음');
ok((await one('select rules as r from public.hduel_runs where id = $1', [oldRun.id])) === null, '옛 판 (열이 생기기 전에 시작한 판) 은 rules 가 null 로 남는다');
ok((await one(`select public._hduel_rules() as r`)) === HDUEL_RULES, `_hduel_rules() = ${HDUEL_RULES} 그대로 (규칙 번호를 올리지 않았다)`);

// ---------- 새 판: 시작할 때 규칙 번호가 적힌다 ----------
const n1 = await play(a, STARTERS, 'hard');
ok((await one('select rules as r from public.hduel_runs where id = $1', [n1.id])) === HDUEL_RULES, `새로 끝난 판에는 rules = ${HDUEL_RULES}`);
ok((await err(a, 'select public.hduel_start($1, $2, 99, null) as r', [STARTERS, 'normal'])).includes('old rules'), '다른 규칙 번호로는 여전히 시작할 수 없다 (old rules)');

// ---------- 목록 ----------
const KEYS = ['at', 'id', 'kind', 'level', 'oppName', 'rounds', 'rules', 'winner'];
let list = await as(a, 'select public.hduel_replay_list() as r');
ok(Array.isArray(list) && list.length === 2 && list[0].id === n1.id && list[1].id === oldRun.id, '목록: 내 끝난 판 둘, 새 것부터');
ok(list.every((r: Row) => JSON.stringify(Object.keys(r).sort()) === JSON.stringify(KEYS)), `목록의 한 줄: ${KEYS.join(' · ')} (입력 기록은 싣지 않는다)`);
ok(list[0].rules === HDUEL_RULES && list[1].rules === null, '목록: 새 판은 규칙 번호, 옛 판은 null (화면이 이전 버전으로 보여 준다)');
ok(list[0].kind === 'hard' && list[0].winner === n1.winner && list[0].rounds === n1.rounds && list[0].level === 0 && list[0].oppName === null && !Number.isNaN(Date.parse(list[0].at)),
  '목록: 상대 종류 · 승패 · 라운드 · 끝난 시각이 그 판의 것');
const rows = list.map(cleanReplayRow);
ok(rows.every((r: unknown) => !!r) && rows[0].rules === HDUEL_RULES && rows[1].rules === null && rows[0].oppName === '', '화면의 다듬기(cleanReplayRow)를 지난다');

// 끝내지 않은 판 · 기록이 없는 끝난 판은 나오지 않는다
const open = await start(a, STARTERS, 'normal');
ok((await one('select rules as r from public.hduel_runs where id = $1', [open.run])) === HDUEL_RULES && (await one('select (finished_at is null) as r from public.hduel_runs where id = $1', [open.run])) === true,
  '끝내지 않은 판에도 시작할 때 rules 가 적혀 있다');
list = await as(a, 'select public.hduel_replay_list() as r');
ok(list.length === 2 && !list.some((r: Row) => r.id === open.run), '끝내지 않은 판은 목록에 없다');
ok((await err(a, 'select public.hduel_replay_get($1) as r', [open.run])).includes('no run'), '끝내지 않은 판은 받을 수 없다 (no run)');

// 저장된 덱 대결을 끝내지 않고 나간 판: 다음 hduel_start 가 패배로 닫는다 (기록 없음) → 목록에 없다
await play(b, STARTERS, 'normal'); // b 의 덱이 저장된다
const left = await start(a, STARTERS, 'saved');
ok(left.kind === 'saved' && Array.isArray(left.oppDeck) && left.oppDeck.length === 5, '저장된 덱 대결을 시작했다 (상대 덱이 온다)');
const sv = await play(a, STARTERS, 'saved'); // 이 시작이 위의 판을 패배로 닫는다
const closed = ((await db.query('select (finished_at is not null) fin, winner, rounds, (log is null) nolog from public.hduel_runs where id = $1', [left.run])).rows as Row[])[0];
ok(closed.fin === true && closed.winner === 1 && closed.rounds === 0 && closed.nolog === true, '나간 저장된 덱 대결은 패배로 닫혀 있고 입력 기록이 없다');
list = await as(a, 'select public.hduel_replay_list() as r');
ok(!list.some((r: Row) => r.id === left.run) && list[0].id === sv.id && list.length === 3, '기록이 없는 끝난 판은 목록에 없다 (끝까지 둔 저장된 덱 대결은 있다)');
ok((await err(a, 'select public.hduel_replay_get($1) as r', [left.run])).includes('no run'), '기록이 없는 판은 받을 수 없다 (no run)');
ok(list[0].kind === 'saved' && list[0].oppName === 'replayb', '저장된 덱 대결은 상대 이름이 같이 온다');

// 5판까지만
const more: string[] = [];
for (let i = 0; i < 4; i++) more.push((await play(a, STARTERS, i % 2 ? 'easy' : 'tower')).id);
list = await as(a, 'select public.hduel_replay_list() as r');
const want = ((await db.query(`select id from public.hduel_runs where user_id = $1 and finished_at is not null and log is not null order by finished_at desc limit 5`, [a])).rows as Row[]).map((r) => r.id);
ok((await one('select count(*)::int as r from public.hduel_runs where user_id = $1 and finished_at is not null and log is not null', [a])) === 7, '끝난 판이 7개 있다');
ok(list.length === 5 && JSON.stringify(list.map((r: Row) => r.id)) === JSON.stringify(want) && list[0].id === more[3] && list[4].id === sv.id, '목록은 최근 5판만, 새 것부터');
ok(!list.some((r: Row) => r.id === oldRun!.id || r.id === n1.id), '더 오래된 판은 목록에서 밀려난다');
ok(list.filter((r: Row) => r.kind === 'tower').every((r: Row) => r.level >= 1) && list.some((r: Row) => r.kind === 'tower'), '도전의 탑 판은 단계가 같이 온다');

// ---------- 판 하나 받기 ----------
const GET_KEYS = ['at', 'deck', 'id', 'kind', 'level', 'log', 'oppDeck', 'oppName', 'rounds', 'rules', 'seed', 'winner'];
const g1 = await as(a, 'select public.hduel_replay_get($1) as r', [n1.id]);
ok(JSON.stringify(Object.keys(g1).sort()) === JSON.stringify(GET_KEYS), `판 하나: ${GET_KEYS.join(' · ')}`);
ok(g1.id === n1.id && g1.seed === n1.seed && JSON.stringify(g1.deck) === JSON.stringify(STARTERS) && g1.kind === 'hard' && g1.oppDeck === null && g1.level === 0 && g1.rules === HDUEL_RULES
  && g1.winner === n1.winner && g1.rounds === n1.rounds && JSON.stringify(g1.log) === JSON.stringify(n1.log), '판 하나: 씨앗 · 내 덱 · 상대 · 단계 · 입력 기록 · 규칙 번호 · 적힌 결과가 그 판의 것 (AI 판의 상대 덱은 null)');
/** 화면이 하는 일: 다듬고 → 그대로 다시 돌릴 수 있는지 보고 → ReplayFeeder 로 끝까지 */
const rewatch = (raw: unknown): { can: boolean; winner: number | null; rounds: number; steps: number } => {
  const d = cleanReplay(raw);
  if (!d || !canReplay(d)) return { can: false, winner: null, rounds: 0, steps: 0 };
  const feed = new ReplayFeeder(d);
  let steps = 0;
  for (let st = feed.next(); st.k !== 'end'; st = feed.next()) { steps++; if (st.k === 'battle') feed.commit(); }
  return { can: true, winner: feed.match.winner, rounds: feed.match.round, steps };
};
const w1 = rewatch(g1);
ok(w1.can && w1.winner === g1.winner && w1.rounds === g1.rounds && w1.steps === n1.log.length, `받은 AI 판을 화면 코드로 다시 돌리면 적힌 결과 그대로다 (입력 ${w1.steps}줄 · ${w1.rounds}라운드)`);
const g2 = await as(a, 'select public.hduel_replay_get($1) as r', [sv.id]);
const w2 = rewatch(g2);
ok(Array.isArray(g2.oppDeck) && g2.oppDeck.length === 5 && g2.oppName === 'replayb' && w2.can && w2.winner === sv.winner && w2.rounds === sv.rounds, '저장된 덱 대결: 시작할 때 적어 둔 상대 덱으로 다시 돌려 적힌 결과 그대로다');
const towerId = list.find((r: Row) => r.kind === 'tower').id;
const g3 = await as(a, 'select public.hduel_replay_get($1) as r', [towerId]);
const w3 = rewatch(g3);
ok(g3.level >= 1 && g3.oppDeck === null && w3.can && w3.winner === g3.winner && w3.rounds === g3.rounds, `도전의 탑 판 (${g3.level}단계) 도 적힌 결과 그대로다`);
const g0 = await as(a, 'select public.hduel_replay_get($1) as r', [oldRun.id]);
ok(g0.rules === null && Array.isArray(g0.log) && rewatch(g0).can === false, '옛 판은 받아도 규칙 번호가 없어 화면이 다시 돌리지 않는다 (이전 버전)');
ok(rewatch({ ...g1, winner: g1.winner === 0 ? 1 : 0 }).can === false && rewatch({ ...g1, log: g1.log.slice(0, -1) }).can === false && rewatch({ ...g1, rules: HDUEL_RULES + 1 }).can === false,
  '적힌 결과와 다르거나 · 기록이 모자라거나 · 다른 규칙 번호면 화면이 보여 주지 않는다');

// ---------- 남의 판 · 로그인 · 권한 ----------
ok((await err(b, 'select public.hduel_replay_get($1) as r', [n1.id])).includes('no run'), '남의 판은 받을 수 없다 (no run)');
ok((await err(a, 'select public.hduel_replay_get($1) as r', ['00000000-0000-0000-0000-000000000000'])).includes('no run'), '없는 판은 no run');
ok((await err(a, 'select public.hduel_replay_get(null) as r')).includes('no run'), 'null 은 no run');
const listB = await as(b, 'select public.hduel_replay_list() as r');
const idsA = new Set(((await db.query('select id from public.hduel_runs where user_id = $1', [a])).rows as Row[]).map((r) => r.id));
ok(listB.length === 1 && !listB.some((r: Row) => idsA.has(r.id)), '목록에는 내 판만 나온다 (b 의 목록에 a 의 판이 없다)');
const c = await signUp('replayc');
ok(JSON.stringify(await as(c, 'select public.hduel_replay_list() as r')) === '[]' && (await one('select count(*)::int as r from public.hduel_profiles where user_id = $1', [c])) === 0, '판이 없는 사람의 목록은 [] (아무 줄도 만들지 않는다)');
ok((await err(null, 'select public.hduel_replay_list() as r')).includes('need login'), '로그인하지 않으면 목록은 need login');
ok((await err(null, 'select public.hduel_replay_get($1) as r', [n1.id])).includes('need login'), '로그인하지 않으면 판 하나도 need login');
ok(/permission denied/.test(await err(null, 'select public.hduel_replay_list() as r', [], 'anon')), 'anon 은 목록을 부를 수 없다');
ok(/permission denied/.test(await err(null, 'select public.hduel_replay_get($1) as r', [n1.id], 'anon')), 'anon 은 판 하나를 부를 수 없다');
ok(/permission denied/.test(await err(a, 'select count(*) as r from public.hduel_runs')), '표는 여전히 직접 읽을 수 없다');
const fn = (await db.query(`select proname n, prosecdef def, provolatile vol, array_to_string(proconfig, ',') cfg,
  has_function_privilege('anon', oid, 'execute') anon, has_function_privilege('authenticated', oid, 'execute') auth, coalesce(proacl::text, '') acl
  from pg_proc where proname in ('hduel_replay_list', 'hduel_replay_get') order by proname`)).rows as Row[];
ok(fn.length === 2 && fn.every((f) => f.def === true && f.vol === 's' && f.cfg === 'search_path=public' && f.anon === false && f.auth === true && !/^\{=X|,=X/.test(f.acl)),
  '두 함수: security definer · stable · search_path = public · authenticated 만 (public · anon 은 못 부른다)');

// ---------- 읽기만 한다 · 닫힌 게임에서도 읽는다 ----------
const mark = async (): Promise<string> => String(await one(`select md5(
  coalesce((select string_agg(md5(t::text), ',' order by t.id) from public.hduel_runs t), '') || '|' ||
  coalesce((select string_agg(md5(t::text), ',' order by t.user_id) from public.hduel_profiles t), '') || '|' ||
  coalesce((select string_agg(md5(t::text), ',' order by t.user_id, t.opp_user, t.day) from public.hduel_rated_days t), '') || '|' ||
  (select count(*) from public.sia_coin_logs)::text || '|' ||
  coalesce((select string_agg(md5(t::text), ',' order by t.id) from public.profiles t), '')) as r`));
const m0 = await mark();
for (let i = 0; i < 3; i++) {
  await as(a, 'select public.hduel_replay_list() as r');
  await as(a, 'select public.hduel_replay_get($1) as r', [sv.id]);
  await as(b, 'select public.hduel_replay_list() as r');
  await err(b, 'select public.hduel_replay_get($1) as r', [sv.id]);
}
ok((await mark()) === m0, '두 함수는 읽기만 한다: 판 · 내 정보 · 랭킹 점수 날 · 코인 기록 · 지갑이 한 글자도 바뀌지 않는다');
await db.query(`update public.app_settings set value = 'false'::jsonb where key = 'game_open:hduel'`);
ok((await err(a, 'select public.hduel_start($1, $2, $3, null) as r', [STARTERS, 'normal', HDUEL_RULES])).includes('game closed'), '닫힌 게임은 시작할 수 없다');
const closedList = await as(a, 'select public.hduel_replay_list() as r');
ok(closedList.length === 5 && (await as(a, 'select public.hduel_replay_get($1) as r', [sv.id])).id === sv.id, '닫힌 게임에서도 지난 판은 읽는다 (판을 시작하지 않는다)');

console.log(fails ? `\n실패 ${fails}개 / ${checks}개` : `\n모두 통과 (${checks}개)`);
await db.close();
process.exit(fails ? 1 : 0);
