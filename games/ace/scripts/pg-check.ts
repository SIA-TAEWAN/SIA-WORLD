/**
 * 180_ace_verify.sql 을 실제 Postgres(PGlite)에서 돌려 본다 (시아던전 scripts/pg-check.ts 와 같은 방식): 모든 마이그레이션을 차례로 올린 뒤
 * ace_start(씨앗) → (ace-finish 가 하는 일: 저장한 상태에서 조각 이어 돌리기 → ace_finish_verified) → 기체 해금 · 기록 · 시아코인 · 랭킹 · 권한.
 *
 *   npm run pgcheck -- <pg 폴더> [마이그레이션 폴더]
 *   <pg 폴더> = @electric-sql/pglite ≥ 0.4 를 설치한 폴더 (npm i @electric-sql/pglite@0.4)
 */
import { readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { NO_INPUT } from '../src/game/sim';
import { ACE_RULES, ReplayError, RunReplay, SERVER, type RunInfo, type RunJson } from '../../../supabase/functions/_shared/ace/replay.ts';
import { VERIFY } from '../src/net/api';
import { botPlay } from '../tests/bot';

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
const backdate = (run: string, sec: number) => db.query(`update public.ace_runs set started_at = now() - make_interval(secs => $2) where id = $1`, [run, sec]);
const oldCoins = (u: string) => db.query(`update public.sia_coin_logs set created_at = created_at - interval '1 minute' where user_id = $1`, [u]);

/** Edge Function ace-finish 가 하는 일 (읽기 → 앞 상태에서 이어 돌리기 → 저장) */
async function finish(user: string, runId: string, seq: number, log: string, final: boolean): Promise<{ ok?: any; error?: string }> {
  const run = (await db.query('select * from public.ace_runs where id = $1', [runId])).rows[0] as Row | undefined;
  if (!run || run.user_id !== user) return { error: 'no run' };
  if (run.finished_at) return { error: 'already finished' };
  if (run.rules !== ACE_RULES) return { error: 'old rules' };
  if (run.seq !== seq) return { error: 'stale seq' };
  const info: RunInfo = { mode: run.mode, seed: Number(run.seed), ship: run.ship, difficulty: run.difficulty, firstStage: run.first_stage };
  let r: RunReplay;
  try {
    r = RunReplay.fromJSON(info, (run.state ?? null) as RunJson | null);
    r.feed(log);
  } catch (e) {
    if (e instanceof ReplayError) return { error: 'bad log' };
    throw e;
  }
  return svc('select public.ace_finish_verified($1, $2, $3, $4, $5, $6, $7, $8) r', [user, runId, seq, r.ticks, final ? null : r.toJSON(), log, final, r.result()]);
}
const infoOf = async (run: string): Promise<RunInfo> => {
  const r = (await db.query('select * from public.ace_runs where id = $1', [run])).rows[0] as Row;
  return { mode: r.mode, seed: Number(r.seed), ship: r.ship, difficulty: r.difficulty, firstStage: r.first_stage };
};

const a = await signUp('acea');
const b = await signUp('aceb');

// 상수 = 규칙 코드
const k = (await db.query('select public._ace_verify_const() r, public._ace_rules() v')).rows[0] as Row;
ok(JSON.stringify(k.r) === JSON.stringify(VERIFY) || (k.r.chunkTicks === SERVER.chunkTicks && k.r.timeSlack === SERVER.timeSlack), `_ace_verify_const ${JSON.stringify(k.r)}`);
ok(k.v === ACE_RULES, `_ace_rules = ${k.v}`);

// 예전 함수는 없고, 기록 함수는 서비스 키만
ok(!!(await call(a, `select public.ace_finish('00000000-0000-0000-0000-000000000000', 1, 1, 1, 1, 1, false) r`)).error, 'ace_finish 없음');
ok(!!(await call(a, `select public.ace_clear('00000000-0000-0000-0000-000000000000', 1) r`)).error, 'ace_clear 없음');
const direct = await call(a, `select public.ace_finish_verified($1, gen_random_uuid(), 0, 0, null, '', true, '{}'::jsonb) r`, [a]);
ok(/permission denied/.test(direct.error ?? ''), `ace_finish_verified 사용자 직접 호출 거절 (${direct.error})`);

// 아케이드: 서버 씨앗
const st = await call(a, `select public.ace_start('arcade', 'normal', 'dragon', 1) r`);
ok(typeof st.ok?.run === 'string' && Number.isInteger(Number(st.ok?.seed)) && st.ok?.rules === ACE_RULES, `ace_start ${JSON.stringify(st.ok)}`);
ok((await call(a, `select public.ace_start('arcade', 'normal', 'tiger', 1) r`)).error?.includes('locked ship') ?? false, '잠긴 기체 거절');
ok((await call(a, `select public.ace_start('rush', 'normal', 'dragon', 1) r`)).error?.includes('locked mode') ?? false, '잠긴 모드 거절');
const run = st.ok.run as string;
const info = await infoOf(run);
const bot = botPlay(info, { maxTicks: 60 * 60 * 6, untilStage: 1, every: 8, useContinue: true });
const res = bot.live.result();
ok(res.cleared === 1, `봇이 스테이지 1 을 깸 (${res.ticks}스텝 · ${res.score}점 · 조각 ${bot.chunks.length})`);

const tooFast = await finish(a, run, 0, bot.chunks[0], false);
ok(tooFast.error?.includes('too fast') ?? false, `실제 시간보다 긴 게임 시간 거절 (${tooFast.error})`);
await backdate(run, res.ticks / 60 + 5);
const c1 = await finish(a, run, 0, bot.chunks[0], false);
ok(c1.ok?.seq === 1 && c1.ok?.cleared === 1 && JSON.stringify(c1.ok?.unlocked) === '["tiger"]' && c1.ok?.gotCoin === false, `스테이지 1 조각 → 호랑이호 ${JSON.stringify(c1.ok ?? c1.error)}`);
ok((await finish(a, run, 0, bot.chunks[0], false)).error === 'stale seq', '같은 seq 다시 → stale seq');
const stored = (await db.query('select state, ticks, stage_at from public.ace_runs where id = $1', [run])).rows[0] as Row;
ok(stored.state?.v === ACE_RULES && stored.ticks === res.ticks && stored.stage_at === 2, `상태 저장 (ticks ${stored.ticks}, stage_at ${stored.stage_at})`);
const f1 = await finish(a, run, 1, '', true);
ok(f1.ok?.final === true && f1.ok?.gotCoin === true && f1.ok?.best === res.rankScore, `판 끝 (여기서 끝내기) ${JSON.stringify(f1.ok ?? f1.error)}`);
ok((await finish(a, run, 2, '', true)).error === 'already finished', '끝난 판 거절');
const s1 = (await call(a, 'select public.ace_state() r')).ok;
ok(s1?.cleared === 1 && s1?.best?.normal === res.rankScore, `ace_state ${JSON.stringify(s1)}`);
const rk = await as(a, `select * from public.ace_ranking where mode = 'arcade_normal'`);
ok(rk.length === 1 && rk[0].value === res.rankScore, '랭킹에 오름');

// 지어낸 기록: 이상한 글자 · 싸우는 중에 끝내기(기록 · 코인 없음)
const st2 = (await call(a, `select public.ace_start('arcade', 'hard', 'tiger', 1) r`)).ok;
await backdate(st2.run, 600);
ok((await finish(a, st2.run, 0, 'zzz!', true)).error === 'bad log', '이상한 기록 거절');
await oldCoins(a);
const quit = await finish(a, st2.run, 0, '0*' + (300).toString(36), true);
ok(quit.ok?.final === true && quit.ok?.gotCoin === false && quit.ok?.best === 0, `싸우는 중 끝내기 → 기록 · 시아코인 없음 ${JSON.stringify(quit.ok ?? quit.error)}`);
ok(!(await as(a, `select * from public.ace_records where user_id = $1 and mode = 'arcade_hard'`, [a])).length, '어려움 기록 없음');

// 끝없는 모드: 가만히 있다 맞아 끝날 때까지 (서버가 센 시간이 기록)
await call(b, 'select public.ace_state() r');
await db.query('update public.ace_profiles set cleared = 6 where user_id = $1', [b]);
const st3 = (await call(b, `select public.ace_start('endless', 'normal', 'rat', 1) r`)).ok;
ok(!!st3?.run, '끝없는 모드 시작 (스테이지 6 깸)');
const einfo = await infoOf(st3.run);
const idle = new RunReplay(einfo);
while (idle.canStep && idle.ticks < 60 * 60 * 8) idle.step(NO_INPUT);
const er = idle.result();
await backdate(st3.run, er.ticks / 60 + 1);
const ef = await finish(b, st3.run, 0, '0*' + er.ticks.toString(36), true);
ok(er.over && ef.ok?.final === true && ef.ok?.best === er.seconds, `끝없는 모드 ${er.seconds}초 기록 ${JSON.stringify(ef.ok ?? ef.error)}`);
ok(ef.ok?.gotCoin === (er.ticks >= VERIFY.coinMinSec * 60), `끝없는 모드 시아코인 (${er.ticks}스텝)`);

// 다시 보낸 조각이 클리어 둘을 묶어 옴 → 그 사이 기체 둘 다 알림
const c = await signUp('acec');
const st5 = (await call(c, `select public.ace_start('arcade', 'normal', 'dragon', 1) r`)).ok;
const bot2 = botPlay(await infoOf(st5.run), { maxTicks: 60 * 60 * 12, untilStage: 2, every: 8, useContinue: true });
ok(bot2.live.result().cleared === 2, `봇이 스테이지 2 까지 깸 (조각 ${bot2.chunks.length})`);
await backdate(st5.run, bot2.live.ticks / 60 + 5);
const both = await finish(c, st5.run, 0, bot2.chunks.join(','), false);
ok(both.ok?.cleared === 2 && JSON.stringify(both.ok?.unlocked) === '["tiger","rabbit"]', `두 클리어 한 조각 → 호랑이호 · 토끼호 ${JSON.stringify(both.ok ?? both.error)}`);
const none = await finish(c, st5.run, 1, '', false);
ok(JSON.stringify(none.ok?.unlocked) === '[]', `새로 연 기체 없음 → [] ${JSON.stringify(none.ok?.unlocked ?? none.error)}`);

// 조각 한도
const st4 = (await call(b, `select public.ace_start('endless', 'normal', 'rat', 1) r`)).ok;
await backdate(st4.run, 3600);
ok((await finish(b, st4.run, 0, '0*' + (SERVER.chunkTicks + 1).toString(36), false)).error === 'bad log', '한 조각 한도 넘음 거절');

console.log(`${checks - fails}/${checks} 통과`);
if (fails) process.exit(1);
