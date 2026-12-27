/**
 * *_edungeon.sql (엘리멘탈 나이츠: 원소의 심연: 저장 · 판 기록 · 해피코인 · 랭킹) 을 실제 Postgres(PGlite)에서 확인한다 (모든 마이그레이션을 올린 뒤).
 * 규칙은 실제 것(supabase/functions/_shared/edungeon)을 Edge Function edungeon-action 과 같은 순서로 돌린다: edungeon_load → runAction → edungeon_commit.
 *   - 닫힌 게임은 관리자만, 버전이 다르면 'conflict', 기기(authenticated)는 두 함수 · 표를 못 건드린다
 *   - 해피코인: 60초 이상 · 10마리 이상 · 서버 시간 60초 이상인 판에 1개, 같은 판은 한 번만, 새 계정 잠금 동안은 없음
 *   - 랭킹: 심연 깊이 → 짧은 시간 순, 관리자 제외. 다시 정의한 공용 함수에 edungeon 이 있고 다른 게임 값은 그대로
 *
 *   node --experimental-strip-types scripts/pg-edungeon.ts <pg 폴더> [마이그레이션 폴더]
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

import { K } from '../supabase/functions/_shared/edungeon/data.ts';
import { SEASON, seasonEnd, seasonOf } from '../supabase/functions/_shared/edungeon/season.ts';
import { cleanState, floorOf, newState, runAction, type ActionId, type EdState } from '../supabase/functions/_shared/edungeon/rules.ts';

const rnd = () => crypto.getRandomValues(new Uint32Array(1))[0];
/** Edge Function 한 번 (ahead 만큼 시계를 앞으로 돌린다. 시계는 뒤로 가지 않는다) */
let clock = 0;
async function act(uid: string, action: ActionId, args: unknown[] = [], ahead = 0): Promise<{ state: EdState; paid: number; out: Record<string, unknown> }> {
  const l = await svc('select public.edungeon_load($1) r', [uid]), now = Number(l.now) + (clock += ahead);
  const r = runAction(l.state ? cleanState(l.state, now) : newState(now, rnd()), action, args, { now, rnd, uuid: () => crypto.randomUUID() });
  const s = await svc('select public.edungeon_commit($1, $2, $3, $4) r', [uid, l.version, JSON.stringify(r.state), r.run ? JSON.stringify(r.run) : null]);
  return { state: r.state, paid: s.paid, out: r.out };
}
const open = (v: boolean) => db.query(`update public.app_settings set value = $1::jsonb where key = 'game_open:edungeon'`, [String(v)]);
/** 이긴 판의 결과 (모든 몬스터를 잡고 떨어진 것을 다 주움) */
const winOf = (st: EdState, ms: number) => { const f = floorOf(st.run!); return { won: true, ms, kills: f.mobs.map((_, i) => i), picks: Object.keys(st.run!.drops).map(Number), pots: 0 }; };
/** 시작한 지 sec 초가 지난 것으로 */
const age = (uid: string, sec: number) => db.query(`update public.edungeon_runs set started_at = now() - make_interval(secs => $2) where user_id = $1 and finished_at is null`, [uid, sec]);
const quiet = (uid: string) => db.query(`update public.sia_coin_logs set created_at = created_at - interval '5 minutes' where user_id = $1`, [uid]);
const coins = (uid: string) => one('select sia_coins r from public.wallets where user_id = $1', [uid]);

const a = await signUp('edung1'), b = await signUp('edung2'), boss = await signUp('edung3'), fresh = await signUp('edung4');
await db.query(`update public.profiles set created_at = timestamptz '2026-12-01 00:00:00+00' where id = any($1)`, [[a, b, boss]]);
await db.query(`update public.profiles set is_admin = true where id = $1`, [boss]);

// ── 닫힘 · 권한 ──
ok((await one(`select value r from public.app_settings where key = 'game_open:edungeon'`)) === false, '처음에는 닫혀 있다');
ok((await svcErr('select public.edungeon_load($1) r', [a])).includes('game closed'), '닫힌 동안 일반 사용자는 못 연다');
ok((await svcErr('select public.edungeon_load($1) r', [boss])) === '', '닫힌 동안에도 관리자는 연다');
await open(true);
for (const q of ['select public.edungeon_load($1) r', "select public.edungeon_commit($1, 0, '{}'::jsonb, null) r"]) ok((await err(a, q, [a])).includes('permission denied'), `기기는 못 부른다: ${q.slice(14, 32)}`);
for (const t of ['edungeon_profiles', 'edungeon_runs']) ok((await err(a, `select 1 r from public.${t}`)).includes('permission denied'), `기기는 ${t} 표를 못 읽는다`);
ok((await svcErr('select public.edungeon_load($1) r', [crypto.randomUUID()])).includes('need login'), '없는 사람은 need login');

// ── 저장 · 낙관적 잠금 ──
let r = await act(a, 'ping');
ok(r.state.lv === 1 && r.paid === 0, '첫 접속: 1레벨 상태를 만든다');
const l0 = await svc('select public.edungeon_load($1) r', [a]);
ok(l0.version === 1 && l0.state?.lv === 1, '저장한 상태를 다시 읽는다');
ok((await svcErr('select public.edungeon_commit($1, 0, $2, null) r', [a, JSON.stringify(r.state)])).includes('conflict'), '버전이 다르면 conflict');
ok((await svcErr("select public.edungeon_commit($1, 1, '[]'::jsonb, null) r", [a])).includes('bad state'), '객체가 아닌 상태는 거절');

// ── 판 · 해피코인 ──
r = await act(a, 'start', ['story', 0, 1, 0]);
ok((await one('select count(*)::int r from public.edungeon_runs where user_id = $1 and finished_at is null', [a])) === 1, '시작하면 열린 판 하나');
const old = r.state.run!.id;
r = await act(a, 'start', ['story', 0, 1, 0]);
ok(r.state.run!.id !== old && (await one('select count(*)::int r from public.edungeon_runs where user_id = $1', [a])) === 1, '다시 시작하면 앞의 열린 판은 버린다');
await age(a, 90);
const id = r.state.run!.id, res = winOf(r.state, 80_000), before = await coins(a);
r = await act(a, 'finish', [id, res], 90_000);
ok(r.state.cleared[0][0] === 1 && r.paid === 1 && (await coins(a)) === before + 1, '이긴 판(80초): 층이 열리고 해피코인 1개');
r = await act(a, 'finish', [id, res], 90_000);
ok(r.paid === 0 && (await coins(a)) === before + 1, '같은 결과를 다시 보내도 코인은 한 번');
await quiet(a);
r = await act(a, 'start', ['story', 0, 2, 0]); await age(a, 50);
r = await act(a, 'finish', [r.state.run!.id, winOf(r.state, 45_000)], 50_000);
ok(r.paid === 0 && r.state.cleared[0][0] === 2, '60초가 안 되는 판: 층은 열리지만 코인 없음');
r = await act(a, 'start', ['story', 0, 3, 0]);
r = await act(a, 'finish', [r.state.run!.id, winOf(r.state, 80_000)], 90_000);
ok(r.paid === 0, '서버가 잰 시간이 60초보다 짧으면 (표의 시작 · 끝) 코인 없음');
r = await act(a, 'start', ['story', 0, 4, 0]); await age(a, 90);
r = await act(a, 'finish', [r.state.run!.id, { won: false, ms: 80_000, kills: Array.from({ length: K.coinKills - 1 }, (_, i) => i), picks: [], pots: 0 }], 90_000);
ok(r.paid === 0, `${K.coinKills}마리보다 적게 잡은 판은 코인 없음`);
await quiet(a);
r = await act(a, 'start', ['story', 0, 4, 0]); await age(a, 90);
r = await act(a, 'finish', [r.state.run!.id, { won: false, ms: 80_000, kills: Array.from({ length: K.coinKills }, (_, i) => i), picks: [], pots: 0 }], 90_000);
ok(r.paid === 1 && r.state.cleared[0][0] === 3, '진 판도 충분히 싸웠으면 코인 1개, 층은 그대로');
await act(fresh, 'ping'); r = await act(fresh, 'start', ['story', 0, 1, 0]); await age(fresh, 90);
r = await act(fresh, 'finish', [r.state.run!.id, winOf(r.state, 80_000)], 90_000);
ok(r.paid === 0 && r.state.cleared[0][0] === 1, '새 계정 잠금 동안: 진행은 되지만 코인 없음');
ok((await one('select (public._reward_lock($1)->>\'plays\')::int r', [fresh])) === 0, '던전 판은 잠금을 푸는 판 수에 안 들어간다');
ok(K.coinMs === 60_000 && K.coinKills === 10 && (await one(`select public._coin_min_sec('edungeon') r`)) === 60, 'SQL 의 60초 · 10마리 = 규칙의 값');
ok((await one(`select public._coin_min_sec('ace3d') r`)) === 60 && (await one(`select public._coin_min_sec('dodge') r`)) === 60 && (await one(`select public._coin_min_sec('walk') r`)) === 20, '다른 게임의 최소 시간은 그대로');
ok((await one(`select 'edungeon' = any (public._coin_unverified_games()) r`)) === true, '다시 돌려 보지 않는 게임 목록에 있다');

// ── 같이 하기 ──
await act(b, 'ping'); r = await act(a, 'start', ['story', 0, 1, 0]);
const rid = r.state.run!.id.split(':')[0], party = (u: string, i = rid) => svc('select public.edungeon_party($1, $2) r', [u, i]), pt = await party(b);
ok(pt?.seed === r.state.run!.seed && pt.floor === 1 && pt.region === 0 && Object.keys(pt).length === 4, '남의 판의 층만 알려 준다 (떨어질 장비는 없다)');
ok((await party(a)) === null && (await party(b, crypto.randomUUID())) === null, '내 판이나 없는 판에는 못 들어간다');
ok((await err(b, 'select public.edungeon_party($1, $2) r', [b, rid])).includes('permission denied'), '기기는 edungeon_party 를 못 부른다');
const g = await act(b, 'join', [pt]); ok(g.state.run!.seed === r.state.run!.seed && g.state.run!.join === true && g.state.run!.id !== r.state.run!.id, '들어가면 같은 층의 내 판이 따로 열린다');
await age(b, 90); const g2 = await act(b, 'finish', [g.state.run!.id, winOf(g.state, 80_000)], 90_000); ok(g2.state.cleared[0][0] === 1, '함께 깬 층은 내 진행으로 남는다');
await db.query('insert into public.user_blocks (user_id, blocked) values ($1, $2)', [a, b]); ok((await party(b)) === null, '차단한 사이면 없는 판으로 답한다'); await db.query('delete from public.user_blocks where user_id = $1', [a]);
await age(a, 4 * 3600); ok((await party(b)) === null, '오래된 판에는 못 들어간다'); await age(a, 90);
await act(a, 'finish', [r.state.run!.id, { won: false, ms: 1000, kills: [], picks: [], pots: 0 }], 90_000); ok((await party(b)) === null, '끝난 판에는 못 들어간다'); await quiet(a); await quiet(b);

// ── 랭킹 ──
const deep = async (uid: string, best: number, ms: number) => { const l = await svc('select public.edungeon_load($1) r', [uid]); const st = l.state ?? newState(Number(l.now), 1); st.abyss = { best, ms }; await svc('select public.edungeon_commit($1, $2, $3, null) r', [uid, l.version, JSON.stringify(st)]); };
ok((await one('select count(*)::int r from public.edungeon_ranking')) === 0, '심연을 깬 사람이 없으면 랭킹이 비어 있다');
await deep(a, 5, 200_000); await deep(b, 5, 180_000); await deep(boss, 50, 100_000);
const rank = () => as(a, `select jsonb_agg(jsonb_build_array(user_id, depth, place) order by place) r from public.edungeon_ranking`);
ok(JSON.stringify(await rank()) === JSON.stringify([[b, 5, 1], [a, 5, 2]]), '같은 깊이면 빠른 사람이 위, 관리자는 없다');
await deep(a, 6, 230_000);
ok((await rank())[0][0] === a, '더 깊이 간 사람이 위');
await deep(a, 3, 60_000);
ok((await rank())[0][1] === 6, '기록은 내려가지 않는다');
ok((await one('select public._ach_firsts($1) r', [a])) >= 1, '심연 1위는 전체랭킹 1위 수에 들어간다');
// ── 시즌 ──
for (const t of [0, SEASON.at - 1, SEASON.at, seasonEnd(1) - 1, seasonEnd(1), seasonEnd(6) + 5]) ok((await one('select public._edungeon_season(to_timestamp($1::numeric / 1000)) r', [t])) === seasonOf(t), `시즌 번호가 규칙과 같다: ${new Date(t).toISOString()}`);
const sea = async (uid: string, n: number, best: number, ms: number) => { const l = await svc('select public.edungeon_load($1) r', [uid]), st = cleanState(l.state, Number(l.now)); st.season = { ...st.season, n, best, ms }; await svc('select public.edungeon_commit($1, $2, $3, null) r', [uid, l.version, JSON.stringify(st)]); };
ok((await one(`select pg_get_viewdef('public.edungeon_season_ranking'::regclass) ~ to_char(to_timestamp($1::numeric / 1000), 'YYYY-MM-DD HH24:MI:SS') r`, [SEASON.at])) === true, '시즌 랭킹 보기의 첫날이 규칙과 같다');
const srank = () => as(a, `select jsonb_agg(jsonb_build_array(user_id, depth, place, season) order by place) r from public.edungeon_season_ranking`), cur = seasonOf(Date.now());
ok((await srank()) === null, '시즌 기록이 없으면 비어 있다');
await sea(a, cur, 4, 90_000); await sea(b, cur, 4, 80_000); await sea(boss, cur, 30, 80_000);
ok(JSON.stringify(await srank()) === JSON.stringify([[b, 4, 1, cur], [a, 4, 2, cur]]), '시즌 랭킹: 깊이 → 짧은 시간, 관리자는 없다');
await sea(a, cur, 7, 200_000); await sea(a, cur, 2, 1000);
ok(JSON.stringify((await srank())[0]) === JSON.stringify([a, 7, 1, cur]), '시즌 기록은 내려가지 않는다');
await sea(b, cur + 1, 90, 1000);
ok((await srank()).length === 2 && (await srank())[1][1] === 4, '다른 시즌 번호로 적은 기록은 받지 않는다');
await db.query('update public.edungeon_profiles set season_no = season_no + 5 where user_id = $1', [a]);
ok((await srank()).length === 1, '다른 시즌의 기록은 이번 시즌 랭킹에 없다');
await sea(a, cur, 3, 5000);
ok((await srank())[0][1] === 4 && (await srank())[1][1] === 3, '시즌이 바뀌면 낮은 기록부터 다시 시작한다');
ok((await err(a, 'select public._edungeon_season(now()) r')).includes('permission denied'), '기기는 시즌 함수를 못 부른다');
await open(false);
ok((await one('select public._ach_firsts($1) r', [a])) === 0, '닫히면 세지 않는다');
await db.query('delete from auth.users where id = $1', [b]);
ok((await one('select count(*)::int r from public.edungeon_profiles where user_id = $1', [b])) === 0, '탈퇴하면 기록도 지워진다');

console.log(`\n${checks - fails}/${checks} 통과`);
process.exit(fails ? 1 : 0);
