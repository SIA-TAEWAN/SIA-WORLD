/**
 * 153_bubble.sql 을 실제 Postgres(PGlite)에서 돌려 본다: 모든 마이그레이션을 차례로 올린 뒤
 * bubble_state · bubble_start · bubble_join · (bubble-finish 가 하는 일: 저장한 상태에서 이어 돌리기 → bubble_finish_verified) · 해금 · 고양이 · 랭킹 · 권한.
 *
 *   npm run pgcheck -- <pg 폴더> [마이그레이션 폴더]
 *   <pg 폴더> = @electric-sql/pglite ≥ 0.4 를 설치한 폴더 (npm i @electric-sql/pglite@0.4)
 */
import { readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { botInput, newBotMemo } from '../src/bot.ts';
import { BUBBLE_RULES, LIMITS, LogWriter, createGame, isOver, replayChunk, resultOf, step, type GameState } from '../src/rules.ts';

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
// 189: 닫힌 게임(game_open:<id> = false)은 보통 사람의 시작이 막힌다 — 이 검사는 게임 규칙을 보므로 모두 연다 (닫힘 확인은 scripts/pg-require-open.ts).
// 마이그레이션이 정한 값은 shipped_open (임시 표)에 남겨 둔다
await db.exec(`create temp table shipped_open as select key, value from public.app_settings where key like 'game_open:%'`);
await db.exec(`update public.app_settings set value = 'true'::jsonb where key like 'game_open:%'`);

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
const backdate = (run: string, sec: number) => db.query(`update public.bubble_runs set started_at = now() - make_interval(secs => $2) where id = $1`, [run, sec]);
const oldCoins = (u: string) => db.query(`update public.sia_coin_logs set created_at = created_at - interval '1 minute' where user_id = $1`, [u]);

/** 봇으로 n 틱 놀아 기록 조각 하나 */
function playChunk(s: GameState, ticks: number): string {
  const memos = s.players.map(() => newBotMemo());
  const w = new LogWriter();
  for (let i = 0; i < ticks && !isOver(s); i++) {
    const inp = s.players.map((_, p) => botInput(s, p, memos[p]));
    w.push(inp);
    step(s, inp);
  }
  return w.toString();
}

/** Edge Function bubble-finish 가 하는 일 (읽기 → 앞 상태에서 이어 돌리기 → 저장) */
async function finish(user: string, runId: string, seq: number, log: string, final: boolean, override?: object): Promise<{ ok?: any; error?: string }> {
  const run = (await db.query('select * from public.bubble_runs where id = $1', [runId])).rows[0] as Row | undefined;
  if (!run) return { error: 'no run' };
  if (run.host !== user) return { error: 'not host' };
  if (run.seq !== seq) return { error: 'stale seq' };
  const chars = run.mode === 'duo' ? [run.host_char, run.guest_char] : [run.host_char];
  const state: GameState = run.state ?? createGame({ seed: run.seed, startRegion: run.start_region, players: chars.map((character: string) => ({ character })) });
  let ticks: number;
  try { ticks = replayChunk(state, log); } catch (e) { return { error: (e as Error).message }; }
  const result = { ...resultOf(state), ...override };
  const fin = final || isOver(state);
  state.events = [];
  return svc('select public.bubble_finish_verified($1, $2, $3, $4, $5, $6, $7, $8) r',
    [user, runId, seq, Number(run.ticks) + ticks, fin ? null : state, log, fin, result]);
}

const a = await signUp('bubblea');
const b = await signUp('bubbleb');
const c = await signUp('bubblec');
const coinsOf = async (u: string) => ((await db.query('select sia_coins from public.wallets where user_id = $1', [u])).rows[0] as Row).sia_coins as number;

// 상수 = 규칙 코드
const k = (await db.query('select public._bubble_const() r')).rows[0].r as Row;
ok(k.rules === BUBBLE_RULES && k.chunkTicks === LIMITS.chunkTicks && k.runTicks === LIMITS.runTicks && k.maxHours === LIMITS.maxHours, `_bubble_const ${JSON.stringify(k)}`);

// 처음 상태
let s = (await call(a, 'select public.bubble_state() r')).ok;
ok(s?.unlockedRegion === 1 && s.chars.join() === 'rat' && s.cleared.length === 0 && s.bestSolo === 0 && s.titles.length === 0 && s.rules === BUBBLE_RULES, `처음 상태 ${JSON.stringify(s)}`);
ok(!!(await call(null, 'select public.bubble_state() r')).error, '로그인 안 하면 bubble_state 못 부름');

// 시작 검사
const err = async (u: string, sql: string) => (await call(u, sql)).error ?? 'OK';
ok((await err(a, `select public.bubble_start('ox', 1) r`)).includes('locked character'), '안 연 띠 캐릭터');
ok((await err(a, `select public.bubble_start('cat', 1) r`)).includes('locked character'), '안 산 고양이');
ok((await err(a, `select public.bubble_start('dino', 1) r`)).includes('bad character'), '없는 캐릭터');
ok((await err(a, `select public.bubble_start('rat', 2) r`)).includes('locked region'), '안 연 지역');
ok((await err(a, `select public.bubble_start('rat', 13) r`)).includes('bad region'), '없는 지역');
ok((await err(a, `select public.bubble_start('rat', 1, 'trio') r`)).includes('bad mode'), '없는 방식');

// 혼자 하기: 조각 두 번 (두 번째는 서버에 저장한 상태에서 이어서)
const st = (await call(a, `select public.bubble_start('rat', 1) r`)).ok;
ok(typeof st?.run === 'string' && Number.isInteger(st.seed) && st.startRegion === 1 && st.mode === 'solo' && st.players.length === 1 && st.rules === BUBBLE_RULES, `시작 ${JSON.stringify(st)}`);
const local = createGame({ seed: st.seed, startRegion: 1, players: [{ character: 'rat' }] });
const log1 = playChunk(local, 1500);
await backdate(st.run, -120); // 판을 막 시작한 것처럼 (60초 여유보다 짧게)
const tf = await finish(a, st.run, 0, log1, false);
ok(tf.error?.includes('too fast') === true, '실제 시간보다 빨리 보낸 기록은 too fast');
await backdate(st.run, 600);
let f = (await finish(a, st.run, 0, log1, false)).ok;
ok(f?.seq === 1 && f.final === false && f.players.length === 0, `첫 조각 ${JSON.stringify(f)}`);
ok((await finish(a, st.run, 0, log1, false)).error?.includes('stale seq') === true, '같은 조각 두 번은 stale seq');
ok((await svc('select public.bubble_finish_verified($1, $2, 1, 0, null, \'\', false, $3) r', [a, st.run, resultOf(local)])).error?.includes('bad result') === true, '틱 합이 줄면 bad result');
const log2 = playChunk(local, 60 * 60 * 3);
f = (await finish(a, st.run, 1, log2, true)).ok;
const want = resultOf(local);
ok(f?.seq === 2 && f.final === true && f.players[0].score === want.scores[0] && f.players[0].gotCoin === true && f.players[0].best === want.scores[0] && f.players[0].rank === 1,
  `끝 조각 = 기기 결과 ${want.scores[0]}점 ${JSON.stringify(f)}`);
ok((await finish(a, st.run, 2, '', true)).error !== undefined, '끝난 판은 더 못 보냄');
const runRow = (await db.query('select round, scores, state, finished_at from public.bubble_runs where id = $1', [st.run])).rows[0] as Row;
ok(runRow.round === want.round && runRow.scores[0] === want.scores[0] && runRow.state === null && runRow.finished_at !== null, `판 기록 ${JSON.stringify(runRow)}`);

// 지역 클리어 → 해금 (기록 함수는 받은 결과를 믿는다: bubble-finish 가 다시 돌린 결과만 보낸다)
const st2 = (await call(a, `select public.bubble_start('rat', 1) r`)).ok;
await backdate(st2.run, 3600);
const f2 = await finish(a, st2.run, 0, '0:3c', false, { regionsCleared: [1, 2, 3], round: 25 });
f = f2.ok;
s = (await call(a, 'select public.bubble_state() r')).ok;
ok(f?.unlockedRegion === 4 && s.unlockedRegion === 4 && s.cleared.join() === '1,2,3' && s.chars.join() === 'rat,ox,tiger' && s.titles.join() === 'rat_master',
  `조각만 보내도 깬 지역 해금 (1지역 = 칭호) ${JSON.stringify(s)}`);

// 가 본 가장 높은 라운드(max_round)는 점수와 상관없이 오른다 → 업적 · 마을 기념물이 읽는다 (20261207063222_bubble_max_round.sql)
{
  const before = (await db.query('select best_solo, best_solo_round from public.bubble_profiles where user_id = $1', [a])).rows[0] as Row;
  const st3 = (await call(a, `select public.bubble_start('rat', 1) r`)).ok;
  await backdate(st3.run, 3600);
  const f3 = await finish(a, st3.run, 0, '0:3c', true, { scores: [0], round: 50 });
  const pr = (await db.query('select best_solo, best_solo_round, max_round from public.bubble_profiles where user_id = $1', [a])).rows[0] as Row;
  ok(f3.ok?.final === true && pr.max_round === 50 && pr.best_solo === before.best_solo && pr.best_solo_round === before.best_solo_round,
    `낮은 점수로 더 멀리 간 판: max_round 만 오른다 ${JSON.stringify(pr)}`);
  const ach = (await db.query('select public._ach_stats($1) r', [a])).rows[0] as Row;
  const vil = (await db.query('select public._village_game_stats($1) r', [a])).rows[0] as Row;
  ok(Number(ach.r.bubble_round) === 50 && Number(vil.r.bubble_round) === 50, `업적 · 마을이 max_round 를 읽는다 ${ach.r.bubble_round} ${vil.r.bubble_round}`);
}
ok((await call(a, `select public.bubble_start('ox', 4) r`)).ok?.startRegion === 4, '연 지역 · 연 캐릭터로 시작');
f = (await finish(a, st2.run, 1, '', true, { regionsCleared: [1, 2, 3], round: 25 })).ok;
ok(f?.final === true && f.players[0].gotCoin === false, `15초 안 두 번째 코인은 밀림 ${JSON.stringify(f?.players)}`);

// 고양이: 3지역 클리어 뒤 80코인
let cp = (await call(a, `select public.character_progress('bubble') r`)).ok;
ok(cp?.have === 3 && cp.need === 3, `고양이 조건 ${JSON.stringify(cp)}`);
cp = (await call(b, `select public.character_progress('bubble') r`)).ok;
ok(cp?.have === 0 && cp.need === 3, `다른 사람은 0 ${JSON.stringify(cp)}`);
await db.query('update public.wallets set sia_coins = 150 where user_id = $1', [a]);
const buy = (await call(a, `select public.buy_character('bubble', 'cat') r`)).ok;
ok(buy?.ok === true && buy.siaCoins === 70, `고양이 사기 ${JSON.stringify(buy)}`);
ok(typeof (await call(a, `select public.bubble_start('cat', 1) r`)).ok?.run === 'string', '산 고양이로 시작');

// 밀린 코인: 다음 시작 때 (30초 · 1800틱을 넘긴 판만 — 20261217031117_coin_economy_limits.sql)
await db.query(`update public.bubble_runs set started_at = finished_at - interval '120 seconds', ticks = greatest(ticks, 3600) where host = $1 and finished_at is not null`, [a]);
await oldCoins(a);
const before = await coinsOf(a);
await call(a, `select public.bubble_start('rat', 1) r`);
const after = await coinsOf(a);
ok(after === before + 1, `밀린 판 코인은 다음 시작 때 (${before} → ${after})`);

// 둘이 하기
await oldCoins(a);
const du = (await call(a, `select public.bubble_start('ox', 1, 'duo') r`)).ok;
ok(du?.mode === 'duo' && du.players.length === 1, `방장 시작 ${JSON.stringify(du)}`);
ok((await svc('select public.bubble_finish_verified($1, $2, 0, 1, null, \'0:1\', false, $3) r', [a, du.run, { scores: [0, 0], regionsCleared: [] }])).error?.includes('no partner') === true, '손님 없이는 못 보냄');
ok((await err(b, `select public.bubble_join('${du.run}', 'ox') r`)).includes('same character'), '같은 캐릭터 안 됨');
ok((await err(b, `select public.bubble_join('${du.run}', 'tiger') r`)).includes('locked character'), '손님이 안 연 캐릭터');
ok((await err(a, `select public.bubble_join('${du.run}', 'rat') r`)).includes('own run'), '내 판에 손님으로 못 들어감');
const jn = (await call(b, `select public.bubble_join('${du.run}', 'rat') r`)).ok;
ok(jn?.seed === du.seed && jn.players.map((p: Row) => p.character).join() === 'ox,rat', `손님 들어옴 ${JSON.stringify(jn)}`);
ok((await err(c, `select public.bubble_join('${du.run}', 'rat') r`)).includes('full'), '세 번째 사람은 full');
const s4 = (await call(a, `select public.bubble_start('ox', 4, 'duo') r`)).ok;
ok((await err(b, `select public.bubble_join('${s4.run}', 'rat') r`)).includes('locked region'), '손님이 안 연 지역의 방');
await backdate(du.run, 900);
const duoLocal = createGame({ seed: du.seed, startRegion: 1, players: [{ character: 'ox' }, { character: 'rat' }] });
const dlog = playChunk(duoLocal, 60 * 60 * 3);
ok((await finish(b, du.run, 0, dlog, true)).error?.includes('not host') === true, '손님은 기록을 못 보냄');
f = (await finish(a, du.run, 0, dlog, true)).ok;
const dw = resultOf(duoLocal);
ok(f?.final === true && f.players.length === 2 && f.players[0].score === dw.scores[0] && f.players[1].score === dw.scores[1] && f.players[1].gotCoin === true && f.duoRank === 1,
  `둘이 하기 끝: 두 사람 모두 ${JSON.stringify(f)}`);
const dr = await as(c, 'select nickname_a, nickname_b, score, round, place from public.bubble_duo_ranking');
ok(dr.length === 1 && dr[0].score === dw.total && dr[0].round === dw.round, `둘이 랭킹 (팀 합) ${JSON.stringify(dr)}`);
ok((await err(b, `select public.bubble_join('${du.run}', 'rat') r`)).includes('started'), '끝난 판에는 못 들어감');
const sr = await as(null, 'select nickname, score, round, place from public.bubble_solo_ranking order by place');
ok(sr.length === 1 && sr[0].nickname === 'bubblea', `혼자 랭킹 (로그인 안 해도, 둘이 한 판은 안 들어감) ${JSON.stringify(sr)}`);
const coinLogs = (await db.query(`select count(*)::int n from public.sia_coin_logs where game = 'bubble' and user_id = $1`, [b])).rows[0] as Row;
ok(coinLogs.n === 1, '해피코인 기록 게임 id bubble');

// 권한
ok((await call(a, `select public.bubble_finish_verified('${a}', '${du.run}', 0, 0, null, '', true, '{}'::jsonb) r`)).error?.includes('permission') === true, '사용자는 bubble_finish_verified 못 부름');
for (const t of ['bubble_profiles', 'bubble_runs', 'bubble_run_logs', 'bubble_duo_best']) {
  ok((await call(a, `select count(*) r from public.${t}`)).error?.includes('permission') === true, `${t} 직접 읽기 막힘`);
}
for (const fn of [`_bubble_unlock('${a}', 7)`, `_bubble_pay_owed('${a}')`, `_cat_progress_bubble('${a}')`]) {
  ok((await call(a, `select public.${fn} r`)).error?.includes('permission') === true, `${fn} 직접 못 부름`);
}
const games = (await db.query('select public._character_games() r')).rows[0].r as string[];
ok(games.includes('bubble'), '_character_games 에 bubble');
const open = (await db.query(`select value from shipped_open where key = 'game_open:bubble'`)).rows[0] as Row;
ok(open?.value === false, 'game_open:bubble = 닫힘');

console.log(`${checks - fails}/${checks} 통과`);
if (fails) process.exit(1);
