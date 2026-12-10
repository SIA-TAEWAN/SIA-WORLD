/**
 * 139 의 새 길(twelve_load → 규칙 runAction → twelve_commit, Edge Function twelve-action 이 하는 일)을 실제 Postgres(PGlite)에서 돌려
 * 기기 규칙만 돌린 기대값(pg-expect.ts)과 단계마다 같은지 본다. 예전 RPC 와 규칙 표 함수는 149 가 지웠다 (남은 열두길 함수 목록도 본다).
 *
 *   npx vite-node scripts/pg-expect.ts > <pg 폴더>/expect.json
 *   npx vite-node scripts/pg-action-check.ts -- <pg 폴더> [마이그레이션 폴더]
 *
 * 함수(Deno)가 하는 일을 그대로 흉내 낸다: 읽기(판 번호와 함께) → parseServerState → runAction → 저장 (version 이 바뀌었으면 'conflict') → buildReply.
 * 그 밖에: 두 함수는 로그인한 사용자 · anon 이 직접 못 부른다 · 낡은 version 은 'conflict' · 예전 RPC 는 없다 ·
 * 관리자는 들어올 때 엽전 · 강화석 · 해피코인 1만 · 판 끝 검사(거절 글자) · 해피코인 기록 번호와 수 · 답에 판 씨앗이 없다 ·
 * 고양이 조건(_cat_progress_twelve) · 구매 · 고양이로 시작 · 레벨 / 탑 랭킹 뷰.
 *
 * 184 (입력 다시 돌리기): 기기 규칙 단계(pg-expect.ts)와 판 끝 검사는 숫자 보고를 보내므로, 그 판은 184 전에 시작한 판처럼(sim 없음) 만들어 보낸다 (act 가 한다).
 * 맨 끝의 '입력 다시 돌리기' 묶음은 봇이 놀고 적은 입력을 조각(run_chunk) · 끝(finish) · 탑 층으로 보내 서버가 다시 돌린 결과를 본다.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { RuleError, buildReply, loadArgs, runAction } from '../../../supabase/functions/_shared/twelve/action.ts';
import { parseServerState } from '../../../supabase/functions/_shared/twelve/state-json.ts';
import { InputLog, TWELVE_REPLAY, newMapRun, newTowerFloor, reportOf } from '../../../supabase/functions/_shared/twelve/replay.ts';
import { mapOf } from '../../../supabase/functions/_shared/twelve/data/maps.ts';
import { applyReport, emptyProfile } from '../../../supabase/functions/_shared/twelve/progress.ts';
import { autoplay } from '../tests/bot.ts';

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
const sortKeys = (v: unknown): unknown =>
  Array.isArray(v) ? v.map(sortKeys) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().filter((k) => (v as Row)[k] !== undefined).map((k) => [k, sortKeys((v as Row)[k])])) : v;
const same = (a: unknown, b: unknown) => JSON.stringify(sortKeys(a)) === JSON.stringify(sortKeys(b));
const eq = (a: unknown, b: unknown, msg: string) => ok(same(a, b), same(a, b) ? msg : `${msg}\n     서버 ${JSON.stringify(sortKeys(a))}\n     기대 ${JSON.stringify(sortKeys(b))}`);
const su = async (sql: string, params: unknown[] = []): Promise<Row[]> => {
  await db.exec('reset role');
  return (await db.query(sql, params)).rows as Row[];
};
const signUp = async (login: string, nick = login.slice(-4)): Promise<string> =>
  (await su('insert into auth.users (email, raw_user_meta_data) values ($1, $2) returning id', [`${login}@sia-world.local`, { nickname: nick }]))[0].id;
async function as(uid: string | null, sql: string, params: unknown[] = [], role = 'authenticated'): Promise<Row[]> {
  await db.exec(`reset role; select set_config('request.jwt.claim.sub', '${uid ?? ''}', false); set role ${role}`);
  try {
    return (await db.query(sql, params)).rows as Row[];
  } finally {
    await db.exec('reset role');
  }
}
/** service_role(= Edge Function)로 */
async function svc(sql: string, params: unknown[]): Promise<Row[]> {
  return as(null, sql, params, 'service_role');
}
const load = async (user: string, run: string | null = null, tower: string | null = null) => (await svc('select public.twelve_load($1, $2, $3) r', [user, run, tower]))[0].r;
const commit = async (user: string, version: number, t: number, state: unknown, grants: string[], entry: boolean) =>
  (await svc('select public.twelve_commit($1, $2, $3, $4::jsonb, array(select jsonb_array_elements_text($5::jsonb)), $6) r', [user, version, t, JSON.stringify(state), JSON.stringify(grants), entry]))[0].r;

/** 답에 판 씨앗 · 서버만 아는 것이 있으면 적어 둔다 */
const leaks: string[] = [];
const HIDDEN = ['"startedAt"', '"near"', '"rand"', '"coinPct"', '"newRun"', '"newTower"'];
/** Edge Function twelve-action 과 같은 일: 읽기 → 규칙 → 저장 (conflict 면 다시) → 예전 RPC 모양의 답 */
async function act(user: string, action: string, args: unknown[]): Promise<{ ok?: any; error?: string }> {
  const ids = loadArgs(action, args);
  // 예전 모양(숫자 보고)으로 보내는 단계: 그 판을 184 전에 시작한 판처럼 (sim 없음 — action.ts 의 예전 길)
  const isLog = (v: unknown) => !!v && typeof v === 'object' && 'log' in (v as object);
  if (action === 'finish' && typeof args[0] === 'string' && !isLog(args[1]) && /^[0-9a-f-]{36}$/i.test(args[0])) await su('update public.twelve_runs set sim = null where id = $1', [args[0]]);
  if ((action === 'tower_floor' && !isLog(args[2])) || (action === 'tower_end' && !isLog(args[1])))
    if (typeof args[0] === 'string' && /^[0-9a-f-]{36}$/i.test(args[0])) await su('update public.twelve_tower_runs set sim = null where id = $1', [args[0]]);
  for (let i = 0; i < 4; i++) {
    let loaded;
    try {
      loaded = await load(user, ids.run, ids.tower);
    } catch (e) {
      return { error: (e as Error).message };
    }
    let r;
    try {
      r = runAction(parseServerState(loaded.state), action, args);
    } catch (e) {
      if (e instanceof RuleError) return { error: e.message };
      throw e;
    }
    try {
      const saved = await commit(user, loaded.version, loaded.state.now, r.state, r.grants, action === 'state');
      const reply = buildReply(r, saved) as Row;
      const text = JSON.stringify(reply);
      // 씨앗: start · tower_start 만 예전처럼 새 판의 씨앗을 준다. 그 밖의 답에는 'seed' 가 없어야 한다
      if (action !== 'start' && action !== 'tower_start' && text.includes('"seed"')) leaks.push(`${action}: seed`);
      for (const h of HIDDEN) if (text.includes(h)) leaks.push(`${action}: ${h}`);
      if (loaded.state.run && text.includes(`"seed":${loaded.state.run.seed}`)) leaks.push(`${action}: run seed`);
      return { ok: reply };
    } catch (e) {
      const m = (e as Error).message;
      if (m === 'conflict') continue;
      return { error: m };
    }
  }
  return { error: 'busy' };
}
const actOk = async (user: string, action: string, args: unknown[]) => {
  const r = await act(user, action, args);
  if (r.error) throw new Error(r.error);
  return r.ok;
};
const rejects = async (p: Promise<{ ok?: any; error?: string }>, word: string, msg: string) => {
  const r = await p;
  ok(r.error === word, `${msg}: ${r.error ?? '거절되지 않음'}`);
};

/** 서버 기록 → 장비 id 를 순서 번호로 바꾼 모양 (pg-expect.ts 의 canon 과 같다) */
const canon = (s: Row) => {
  const list = [...s.items].sort((a: Row, b: Row) => Number(a.id) - Number(b.id));
  const at = (id: string | null) => (id === null ? null : list.findIndex((it: Row) => it.id === id));
  const tower = s.tower ? { floor: s.tower.floor, time: s.tower.time, level: s.tower.level, hero: s.tower.hero, cps: s.tower.cps } : null;
  return { ...s, eq: { weapon: at(s.eq.weapon), armor: at(s.eq.armor), acc: at(s.eq.acc) }, items: list.map((it: Row) => ({ base: it.base, plus: it.plus, lock: it.lock, box: it.box })), codex: [...s.codex].sort(), tower };
};
const state = async (u: string) => actOk(u, 'state', []);
const ids = async (u: string) => ((await state(u)).items as Row[]).map((it) => Number(it.id)).sort((a, b) => a - b);
const ago = (run: string, sec: number) => su('update public.twelve_runs set started_at = now() - make_interval(secs => $2) where id = $1', [run, sec]);
const old = (run: string) => su(`update public.twelve_runs set started_at = started_at - interval '1 day', finished_at = finished_at - interval '1 day' where id = $1`, [run]);
const tAgo = (run: string, sec: number) => su('update public.twelve_tower_runs set floor_at = now() - make_interval(secs => $2) where id = $1', [run, sec]);
const expect = JSON.parse(readFileSync(join(pgDir, 'expect.json'), 'utf8').replace(/^﻿/, ''));
const IMP = expect.steps[0].report.kills.imp;
const R = (o: Row = {}) => ({ time: 100, cleared: true, kills: { imp: IMP }, elites: 0, boss: false, chest: true, deaths: 0, potions: null, ...o });

// ---------- 권한 · 잠금 · 관리자 ----------
const u0 = await signUp('twelvezero');
for (const f of ['twelve_load(auth.uid())', "twelve_commit(auth.uid(), 0, 0, '{}'::jsonb, '{}'::text[], false)"]) {
  for (const role of ['authenticated', 'anon']) {
    let err = '';
    try {
      await as(role === 'anon' ? null : u0, `select public.${f}`, [], role);
    } catch (e) {
      err = (e as Error).message;
    }
    ok(/permission denied/.test(err), `${role} 는 ${f.split('(')[0]} 직접 못 부름 (${err || '불렀음'})`);
  }
}
ok((await act('00000000-0000-4000-8000-000000000000', 'state', [])).error === 'need login', '없는 사용자는 need login');
ok((await act(u0, 'nope', [])).error === undefined ? false : true, '없는 동작');
{
  const first = await state(u0);
  eq(canon(first), expect.first, '새 길로 처음 읽기 = 기기의 emptyProfile (처음 장비 · 물약)');
  eq(canon(await state(u0)), expect.first, '다시 읽어도 처음 장비가 또 생기지 않는다');
  const l0 = await load(u0);
  // 149: 예전 RPC 는 없다 (화면 · 함수 모두 twelve-action 만 쓴다)
  for (const f of ['twelve_state()', "twelve_start('1-1', 'normal', 'rat')", "twelve_buy('potion:0:0', 1)", "twelve_set_hero('ox')", 'twelve_tower_start(1, \'rat\')']) {
    let gone = '';
    try {
      await as(u0, `select public.${f}`);
    } catch (e) {
      gone = (e as Error).message;
    }
    ok(/does not exist/.test(gone), `예전 RPC ${f.split('(')[0]} 는 없다 (${gone || '불렀음'})`);
  }
  const fns = (await su(`select proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and proname ~ '^_?twelve_' order by proname`)).map((r) => r.proname);
  eq(fns, ['_twelve_check_hero', '_twelve_profile_init', '_twelve_state_json', 'twelve_commit', 'twelve_load'], '남은 열두길 함수 (+ _cat_progress_twelve)');
  ok((await su(`select count(*)::int as n from pg_proc where proname = '_cat_progress_twelve'`))[0].n === 1, '_cat_progress_twelve 는 남는다');
  await su('update public.twelve_profiles set version = version + 1 where user_id = $1', [u0]); // 그사이 다른 저장이 있었다
  let err = '';
  try {
    await commit(u0, l0.version, l0.state.now, parseServerState(l0.state), [], false);
  } catch (e) {
    err = (e as Error).message;
  }
  ok(err === 'conflict', `낡은 version 으로 저장하면 conflict (${err || '저장됨'})`);
  // 관리자: 들어올 때(state)마다 엽전 · 강화석 · 해피코인 1만 (102 · 103)
  await su('update public.profiles set is_admin = true where id = $1', [u0]);
  const a = await state(u0);
  const w = (await su('select sia_coins from public.wallets where user_id = $1', [u0]))[0].sia_coins;
  ok(a.coins === 10000 && a.stones === 10000 && w === 10000, `관리자 들어올 때 엽전 · 강화석 · 해피코인 1만 (${a.coins}, ${a.stones}, ${w})`);
  const b = await actOk(u0, 'buy', ['potion:0:0', 1]);
  ok(b.coins < 10000, '관리자 · 들어올 때가 아니면 그대로 (사면 줄어든다)');
  await su('update public.profiles set is_admin = false where id = $1', [u0]);
}

// ---------- 시작 · 끝 검사 (예전 RPC 와 같은 거절 글자) ----------
const u2 = await signUp('twelvetwo');
{
  await rejects(act(u2, 'start', ['1-2', 'normal', 'rat']), 'map locked', '잠긴 맵');
  await rejects(act(u2, 'start', ['9-9', 'normal', 'rat']), 'bad map', '없는 맵');
  await rejects(act(u2, 'start', ['final', 'normal', 'rat']), 'map locked', '최종보스맵 잠김');
  await rejects(act(u2, 'start', ['final', 'hard', 'rat']), 'mode locked', '어려움 최종보스맵 잠김');
  await rejects(act(u2, 'start', ['1-1', 'easy', 'rat']), 'bad mode', '없는 모드');
  await rejects(act(u2, 'start', ['1-1', 'normal', 'rabbit']), 'hero locked', '합류 안 한 대원');
  await rejects(act(u2, 'start', ['1-1', 'normal', 'cat']), 'locked character', '안 산 고양이');
  await rejects(act(u2, 'start', ['1-1', 'normal', 'lion']), 'bad hero', '없는 대원');
  await rejects(act(u2, 'set_hero', ['cat']), 'locked character', '대표 대원: 안 산 고양이');
  await rejects(act(u2, 'set_mode', ['hard']), 'mode locked', '모드: 보통 모드를 끝내기 전');
  await rejects(act(u2, 'equip', [1.5]), 'bad input', '정수가 아닌 장비 번호');
  await rejects(act(u2, 'buy', [null, 1]), 'bad item', '살 것이 없음');
  await rejects(act(u2, 'buy', ['bag', null]), 'bad count', '수가 null');
  const a = await actOk(u2, 'start', ['1-1', 'normal', 'rat']);
  ok(typeof a.run === 'string' && Number.isInteger(a.seed) && Object.keys(a).sort().join() === 'init,run,seed', `시작 → { run, seed, init } (${JSON.stringify(a).slice(0, 80)})`);
  ok((await su('select sim is not null as has from public.twelve_runs where id = $1', [a.run]))[0].has, '시작하면 판 줄에 sim(전투를 만드는 데 쓸 것)이 적힌다');
  ok((await su('select seed from public.twelve_runs where id = $1', [a.run]))[0].seed === a.seed, '시작 답의 씨앗 = 표에 적힌 씨앗');
  await rejects(act(u2, 'finish', [a.run, R()]), 'too early', '바로 끝낸 판');
  await rejects(act(u0, 'finish', [a.run, R()]), 'no run', '남의 판');
  await rejects(act(u2, 'finish', ['00000000-0000-0000-0000-000000000000', R()]), 'no run', '없는 판');
  await rejects(act(u2, 'finish', ['not-a-uuid', R()]), 'no run', 'uuid 가 아닌 판 번호');
  await ago(a.run, 200);
  await rejects(act(u2, 'finish', [a.run, R({ kills: { imp: IMP + 1 } })]), 'bad kills', '최대치를 넘는 처치 수');
  await rejects(act(u2, 'finish', [a.run, R({ kills: { club: 1 } })]), 'bad kills', '그 맵에 없는 요괴');
  await rejects(act(u2, 'finish', [a.run, R({ kills: { club: 0 } })]), 'bad kills', '그 맵에 없는 요괴 (0 마리)');
  await rejects(act(u2, 'finish', [a.run, R({ kills: { imp: 1.5 } })]), 'bad kills', '정수가 아닌 처치 수');
  await rejects(act(u2, 'finish', [a.run, R({ kills: [1] })]), 'bad kills', '모양이 다른 처치 수');
  await rejects(act(u2, 'finish', [a.run, R({ elites: 1 })]), 'bad kills', '없는 정예');
  await rejects(act(u2, 'finish', [a.run, R({ boss: true })]), 'bad kills', '보스 없는 맵의 보스');
  await rejects(act(u2, 'finish', [a.run, R({ time: 19 })]), 'too early', '20초 안에 깬 판');
  await rejects(act(u2, 'finish', [a.run, R({ time: 3601 })]), 'bad time', '너무 긴 판');
  await rejects(act(u2, 'finish', [a.run, R({ time: 'x' })]), 'bad result', '숫자가 아닌 시간');
  await rejects(act(u2, 'finish', [a.run, { cleared: true }]), 'bad result', '값이 빠짐');
  await rejects(act(u2, 'finish', [a.run, R({ kills: { imp: Math.floor(IMP / 2) } })]), 'bad result', '요괴 70% 를 안 잡고 클리어');
  await rejects(act(u2, 'finish', [a.run, R({ potions: [[1, 0], [0, 0, 0]] })]), 'bad potions', '모양이 다른 물약');
  await rejects(act(u2, 'finish', [a.run, R({ potions: [[99, 0, 0], [0, 0, 0]] })]), 'bad potions', '너무 많은 물약');
  const j = await actOk(u2, 'finish', [a.run, R()]);
  // 보통 모드 일반 요괴 경험치는 완화 배율(EASY.reward)이 붙는다 — 값은 기기 규칙 대조(아래 618단계)가 보고, 여기서는 줄과 답이 같은지만
  const EXP1 = j.result.exp;
  ok(EXP1 >= IMP * 4 && j.result.first === true && j.result.stars === 7, `1-1 클리어: 경험치 ${j.result.exp} · 별 ${j.result.stars}`);
  ok(Object.keys(j).sort().join() === 'result,state' && Object.keys(j.result).sort().join() === 'coins,exp,first,gift,items,joined,key,level,missions,newStars,potions,siaCoin,sold,starItem,stars,stones,ups',
    `끝 답의 모양 (예전 twelve_finish + missions · sold) (${Object.keys(j.result).sort().join()})`);
  ok(j.result.siaCoin === true, '100초 판 → 해피코인');
  eq((await su('select sia_coins from public.wallets where user_id = $1', [u2]))[0].sia_coins, 1, '지갑 해피코인 +1');
  eq((await su(`select count(*)::int as n from public.sia_coin_logs where game = 'twelve' and ref = $1`, [a.run]))[0].n, 1, "sia_coin_logs ('twelve', 판 번호)");
  const row = (await su('select time, cleared, exp, coins, finished_at is not null as done, report from public.twelve_runs where id = $1', [a.run]))[0];
  ok(row.done && row.time === 100 && row.cleared === true && row.exp === EXP1 && row.report.kills.imp === IMP, `판 줄에 끝 · 시간 · 결과가 적힌다 (${JSON.stringify({ ...row, report: undefined })})`);
  await rejects(act(u2, 'finish', [a.run, R()]), 'already finished', '두 번 끝내기');
  await old(a.run);
  const b = await actOk(u2, 'start', ['1-1', 'normal', 'rat']);
  const c = await actOk(u2, 'start', ['1-1', 'normal', 'rat']);
  await ago(b.run, 300);
  await ago(c.run, 150);
  const jc = await actOk(u2, 'finish', [c.run, R({ time: 30 })]);
  ok(jc.result.siaCoin === false && jc.result.first === false, '30초 판은 해피코인 없음 (60초 미만)');
  await rejects(act(u2, 'finish', [b.run, R({ time: 200 })]), 'overlap', '먼저 끝난 다른 판과 시간이 겹침 (가)');
  const b2 = await actOk(u2, 'start', ['1-1', 'normal', 'rat']);
  await ago(b2.run, 300);
  ok((await actOk(u2, 'finish', [b2.run, R({ time: 100 })])).result.exp > 0, '늦게 보낸 정상 판 → 받음');
  await old(c.run);
  await old(b2.run);
  const f = await actOk(u2, 'start', ['1-1', 'normal', 'rat']);
  const g = await actOk(u2, 'start', ['1-1', 'normal', 'rat']);
  await ago(f.run, 400);
  await ago(g.run, 300);
  ok((await actOk(u2, 'finish', [f.run, R({ time: 200 })])).result.exp > 0, '400초 전 시작 · 200초 판 저장');
  await rejects(act(u2, 'finish', [g.run, R({ time: 30 })]), 'overlap', '먼저 시작해 저장된 판의 시간 안에 시작한 판 (나)');
  await old(f.run);
  await su(`update public.twelve_runs set started_at = now() - interval '3 hours' where id = $1`, [b.run]);
  await rejects(act(u2, 'finish', [b.run, R()]), 'too late', '3시간 지난 판');
  eq((await state(u2)).maps.normal['1-1'].clears, 4, '끝내지 않은 판은 기록되지 않음');
  // 레벨 차이: Lv16 이 권장 Lv1 맵을 깨면 해피코인 없음 · 경험치 25%
  await su('update public.twelve_profiles set level = 16, exp = 0 where user_id = $1', [u2]);
  await su(`update public.sia_coin_logs set created_at = created_at - interval '1 hour' where user_id = $1`, [u2]);
  const d = await actOk(u2, 'start', ['1-1', 'normal', 'rat']);
  await ago(d.run, 200);
  const jd = await actOk(u2, 'finish', [d.run, R()]);
  ok(jd.result.siaCoin === false && jd.result.exp === Math.floor((EXP1 * 25) / 100), `Lv16 → 해피코인 없음 · 경험치 ${jd.result.exp}`);
  const lv = (await su('select level_at > now() - interval \'1 minute\' as fresh, cleared_maps from public.twelve_profiles where user_id = $1', [u2]))[0];
  ok(lv.cleared_maps === 1, `깬 맵 수(cleared_maps) ${lv.cleared_maps}`);
}

// ---------- 기기 규칙과 맞춰 보기 (u1, pg-expect.ts 의 단계) ----------
const u1 = await signUp('twelveone');
await state(u1);
const itemArgs = async (args: Row): Promise<unknown[]> => {
  const list = await ids(u1);
  const at = (i: number) => list[i];
  const fn = args;
  if ('item' in fn) return 'p_on' in fn ? [at(fn.item), fn.p_on] : [at(fn.item)];
  if ('items' in fn) return [fn.items.map(at)];
  if ('p_what' in fn) return [fn.p_what, fn.p_n];
  if ('p_slot' in fn) return [fn.p_slot];
  if ('p_mode' in fn) return [fn.p_mode];
  if ('p_hero' in fn) return [fn.p_hero];
  throw new Error(`인자 ${JSON.stringify(args)}`);
};
let n = 0;
let diff = 0;
let towerRun: string | null = null;
for (const st of expect.steps) {
  n++;
  const name = `#${n} ${st.op} ${st.map ?? st.fn ?? ''} ${st.fn ? JSON.stringify(st.args) : st.floor !== undefined ? `${st.floor}층` : ''}`;
  if (st.op.startsWith('tower_')) {
    let r: { ok?: any; error?: string };
    if (st.op === 'tower_start') {
      r = await act(u1, 'tower_start', [st.floor, 'rat']);
      if (!r.error) {
        towerRun = r.ok.run;
        ok(Object.keys(r.ok).sort().join() === 'base,init,run,seed', `${name}: 답 { run, seed, base, init }`);
        await su('update public.twelve_tower_runs set seed = $2 where id = $1', [towerRun, st.seed]);
      }
    } else if (st.op === 'tower_floor') {
      await tAgo(towerRun!, st.sec);
      r = await act(u1, 'tower_floor', [towerRun, st.floor, st.time, st.potions]);
    } else {
      r = await act(u1, 'tower_end', [towerRun, st.potions]);
      if (!r.error) r = { ok: { state: r.ok } };
    }
    const why = r.error ?? null;
    if ((why === null) !== (st.why === null) || (st.why && why !== st.why)) {
      diff++;
      ok(false, `${name}: 새 길 ${why ?? '됨'} / 기기 ${st.why ?? '됨'}`);
    }
    if (st.op === 'tower_start' && !why && r.ok.base !== st.base) {
      diff++;
      ok(false, `${name}: 더해지는 시간 새 길 ${r.ok.base} / 기기 ${st.base}`);
    }
    if (st.op === 'tower_floor' && !why) {
      const res = { ...r.ok.result, siaCoin: undefined, missions: undefined, items: r.ok.result.items.map((it: Row) => ({ base: it.base, box: it.box })) };
      if (!same(res, st.result)) {
        diff++;
        eq(res, st.result, `${name} 결과`);
      }
      // 새 장비 번호는 표의 번호 (상태에 있다)
      for (const it of r.ok.result.items) if (!r.ok.state.items.some((x: Row) => x.id === it.id && x.base === it.base)) diff++, ok(false, `${name}: 결과의 장비 번호 ${it.id} 가 상태에 없음`);
    }
    const got = canon(await state(u1));
    if (!same(got, st.state)) {
      diff++;
      eq(got, st.state, `${name} 뒤 기록`);
    }
    continue;
  }
  if (st.op === 'pity') {
    await su(`insert into public.twelve_pity (user_id, mode, region, elite, boss, key) values ($1, 'normal', $2, $3, $4, $5)
      on conflict (user_id, mode, region) do update set elite = excluded.elite, boss = excluded.boss, key = excluded.key`, [u1, st.region, st.elite, st.boss, st.key]);
    continue;
  }
  if (st.op === 'coins') {
    await su('update public.twelve_profiles set coins = coins + $2 where user_id = $1', [u1, st.add]);
    continue;
  }
  let got;
  if (st.op === 'start') {
    const r = await act(u1, 'start', [st.map, st.mode ?? 'normal', 'rat']);
    const why = r.error ?? null;
    if ((why === null) !== (st.why === null) || (st.why && why !== st.why)) {
      diff++;
      ok(false, `${name}: 새 길 ${why ?? '됨'} / 기기 ${st.why ?? '됨'}`);
    }
    continue;
  }
  if (st.op === 'play') {
    const run: string = (await actOk(u1, 'start', [st.map, st.mode ?? 'normal', 'rat'])).run;
    await su('update public.twelve_runs set seed = $2, started_at = now() - make_interval(secs => $3) where id = $1', [run, st.seed, st.report.time + 30]);
    const j = await actOk(u1, 'finish', [run, st.report]);
    await old(run);
    got = canon(j.state);
    const res = { ...j.result, siaCoin: undefined, missions: undefined, items: j.result.items.map((it: Row) => ({ base: it.base, box: it.box })) };
    if (!same(res, st.result)) {
      diff++;
      eq(res, st.result, `${name} 결과`);
    }
    for (const it of j.result.items) if (!j.state.items.some((x: Row) => x.id === it.id && x.base === it.base)) diff++, ok(false, `${name}: 결과의 장비 번호 ${it.id} 가 상태에 없음`);
  } else {
    const args = await itemArgs(st.args);
    const r = await act(u1, st.fn.replace(/^twelve_/, ''), args);
    const why = r.error ?? null;
    got = canon(why ? await state(u1) : r.ok);
    if ((why === null) !== (st.why === null) || (st.why && why !== st.why)) {
      diff++;
      ok(false, `${name}: 새 길 ${why ?? '됨'} / 기기 ${st.why ?? '됨'}`);
    }
  }
  if (!same(got, st.state)) {
    diff++;
    eq(got, st.state, `${name} 뒤 기록`);
  }
}
ok(diff === 0, `새 길이 기기 규칙과 ${expect.steps.length}단계 모두 같다 (드랍·확정 보정·열쇠·별 보상·상점·대장간·가방·끝없는 탑)`);
{
  const s = await state(u1);
  ok(s.keys.normal.length === 12 && s.maps.normal.final?.clears === 2 && s.maps.hard.final?.clears === 2, `끝 기록: Lv ${s.level} · 장비 ${s.items.length}개 · 열쇠 ${s.keys.normal.length}+${s.keys.hard.length}`);
  const logs = (await su(`select count(*)::int as n from public.sia_coin_logs where user_id = $1 and game = 'twelve'`, [u1]))[0].n;
  const towerLogs = (await su(`select count(*)::int as n from public.sia_coin_logs where user_id = $1 and game = 'twelve' and ref like '%:%'`, [u1]))[0].n;
  const w = (await su('select sia_coins from public.wallets where user_id = $1', [u1]))[0]?.sia_coins ?? 0;
  ok(logs > 0 && w === logs, `해피코인 기록 ${logs}개(탑 ${towerLogs}) = 지갑 ${w} (15초 · 하루 한도는 _grant_sia_coin)`);
  ok((await su(`select count(*)::int as n from public.sia_coin_spends where user_id = $1 and game = 'twelve'`, [u1]))[0].n === 0, '열두길은 해피코인을 쓰지 않는다 (spends 0)');
  ok((await su(`select count(*)::int as n from public.twelve_tower_runs where user_id = $1 and finished_at is null`, [u1]))[0].n <= 1, '끝나지 않은 탑 판은 많아야 하나');
}
// ---------- 고양이 (071 의 buy_character · character_progress 가 149 의 _cat_progress_twelve 를 부른다) · 랭킹 뷰 ----------
{
  eq((await su('select public._cat_progress_twelve($1) as j', [u2]))[0].j, { have: 0, need: 1 }, '최종보스를 안 깼으면 고양이 조건 0/1');
  eq((await su('select public._cat_progress_twelve($1) as j', [u1]))[0].j, { have: 1, need: 1 }, '보통 모드 최종보스를 깨면 고양이 조건 1/1');
  eq((await as(u1, `select public.character_progress('twelve') as j`))[0].j, { have: 1, need: 1, owned: [] }, 'character_progress(twelve) 1/1');
  await rejects(act(u1, 'set_hero', ['cat']), 'locked character', '안 산 고양이로 대표 대원');
  await su('update public.wallets set sia_coins = sia_coins + 200 where user_id = $1', [u1]);
  const yes = (await as(u1, `select public.buy_character('twelve', 'cat') as j`))[0].j;
  ok(yes?.ok === true, `고양이 사기 (${JSON.stringify(yes)})`);
  eq((await as(u1, `select public.my_characters('twelve') as j`))[0].j, ['cat'], "my_characters('twelve') = [cat]");
  ok((await actOk(u1, 'set_hero', ['cat'])).hero === 'cat', '산 고양이를 대표 대원으로 (_twelve_check_hero → _check_character)');
  ok(!!(await actOk(u1, 'start', ['final', 'normal', 'cat'])).run, '고양이로 최종보스맵 시작');
  await rejects(act(u2, 'set_hero', ['cat']), 'locked character', '다른 사람은 여전히 못 고른다');
  await rejects(act(u2, 'set_hero', ['pig']), 'hero locked', '합류 안 한 대원 (9지형 보스 전)');
  await rejects(act(u2, 'set_hero', ['nope']), 'bad hero', '없는 대원');
  // 규칙이 먼저 거절하므로 SQL 의 대원 검사(149 가 값으로 적은 대원 표)는 바로 불러 본다
  for (const [u, hero, why] of [[u2, 'pig', 'hero locked'], [u2, 'cat', 'locked character'], [u2, 'nope', 'bad hero'], [u2, 'tiger', ''], [u1, 'pig', ''], [u1, 'cat', '']] as const) {
    let err = '';
    try {
      await su('select public._twelve_check_hero($1, $2)', [u, hero]);
    } catch (e) {
      err = (e as Error).message;
    }
    ok(err === why, `SQL _twelve_check_hero ${hero}: ${err || '통과'}`);
  }
  const rank = (await as(null, 'select level, mode, region, hard_done, hero from public.twelve_level_ranking where user_id = $1', [u1], 'anon'))[0];
  ok(!!rank && rank.hard_done === true && rank.region === 12 && rank.hero === 'cat', `레벨 랭킹 줄 (${JSON.stringify(rank)})`);
  const tower = (await as(null, 'select best_floor, place from public.twelve_tower_ranking where user_id = $1', [u1], 'anon'))[0];
  ok(!!tower && tower.best_floor > 0, `탑 랭킹 줄 (${JSON.stringify(tower)})`);
}
// ---------- 끝없는 탑: 검사 · 10층마다 해피코인 · 체크포인트 (u4) ----------
{
  const u4 = await signUp('twelvefour');
  await rejects(act(u4, 'tower_start', [11, 'rat']), 'floor locked', '체크포인트 없이 11층');
  await rejects(act(u4, 'tower_start', [5, 'rat']), 'bad floor', '시작할 수 없는 층');
  await rejects(act(u4, 'tower_start', [null, 'rat']), 'bad floor', '층이 null');
  await rejects(act(u4, 'tower_start', [1, 'rabbit']), 'hero locked', '합류 안 한 대원으로 탑');
  await rejects(act(u4, 'tower_start', [1, 'cat']), 'locked character', '안 산 고양이로 탑');
  const a = await actOk(u4, 'tower_start', [1, 'rat']);
  ok(typeof a.run === 'string' && Number.isInteger(a.seed) && a.base === 0, `탑 시작 → { run, seed, base 0 }`);
  ok((await su('select seed from public.twelve_tower_runs where id = $1', [a.run]))[0].seed === a.seed, '시작 답의 씨앗 = 표에 적힌 씨앗');
  eq((await state(u4)).tower.floor, 0, '들어가기만 해도 0층 기록');
  await rejects(act(u4, 'tower_floor', [a.run, 1, 20, null]), 'too early', '바로 보고한 층');
  await rejects(act(u2, 'tower_floor', [a.run, 1, 20, null]), 'no run', '남의 탑 판');
  await tAgo(a.run, 20);
  await rejects(act(u4, 'tower_floor', [a.run, 1, 1, null]), 'too early', '층 최소 시간보다 빠름');
  await rejects(act(u4, 'tower_floor', [a.run, 2, 20, null]), 'bad floor', '층 건너뛰기');
  await rejects(act(u4, 'tower_floor', [a.run, 1, null, null]), 'bad time', '시간 없음');
  await rejects(act(u4, 'tower_floor', [a.run, 1, 20, [[99, 0, 0], [0, 0, 0]]]), 'bad potions', '너무 많은 물약');
  let j: Row = {};
  for (let f = 1; f <= 10; f++) {
    await tAgo(a.run, 20);
    j = await actOk(u4, 'tower_floor', [a.run, f, f * 20, null]);
    if (f === 9) ok(j.result.siaCoin === false, '9층: 해피코인 없음');
  }
  ok(j.result.siaCoin === true && j.result.best === true && j.result.time === 200, `10층(보스): 해피코인 +1 · 걸린 시간 ${j.result.time}`);
  ok(Object.keys(j.result).sort().join() === 'best,coins,floor,items,missions,siaCoin,stones,time', `층 답의 모양 (예전 twelve_tower_floor + missions) (${Object.keys(j.result).sort().join()})`);
  eq((await su(`select count(*)::int as n from public.sia_coin_logs where user_id = $1 and game = 'twelve' and ref = $2`, [u4, `${a.run}:10`]))[0].n, 1, "sia_coin_logs ('twelve', 판 번호:층)");
  eq((await su('select sia_coins from public.wallets where user_id = $1', [u4]))[0].sia_coins, 1, '지갑 해피코인 +1');
  const row = (await su('select floor, played, finished_at is null as open from public.twelve_tower_runs where id = $1', [a.run]))[0];
  ok(row.floor === 10 && row.played === 200 && row.open, `탑 판 줄: ${JSON.stringify(row)}`);
  ok(j.state.exp === 0 && j.state.coins > 0, `탑은 경험치가 없다 (엽전 ${j.state.coins})`);
  const e = await actOk(u4, 'tower_end', [a.run, [[1, 0, 0], [0, 0, 0]]]);
  ok(Array.isArray(e.items) && e.potions[0][0] === 4, `탑 끝 → 새 상태 (쓴 물약이 빠짐: ${JSON.stringify(e.potions)})`);
  await rejects(act(u4, 'tower_end', [a.run, null]), 'already finished', '두 번 끝내기');
  await rejects(act(u4, 'tower_floor', [a.run, 11, 220, null]), 'already finished', '끝난 판에 보고');
  const b = await actOk(u4, 'tower_start', [11, 'rat']);
  ok(b.base === 200, `11층에서 시작: 더해지는 시간 ${b.base}`);
  const c = await actOk(u4, 'tower_start', [1, 'rat']);
  ok((await su('select finished_at is not null as done from public.twelve_tower_runs where id = $1', [b.run]))[0].done && !!c.run, '새 탑 판을 시작하면 끝내지 않은 앞 판은 끝난다');
}

// ---------- 184: 입력 다시 돌리기 (u5) — 봇이 적은 입력을 조각 · 끝 · 탑 층으로 보낸다 ----------
{
  const u5 = await signUp('twelvefive');
  await state(u5);
  const a = await actOk(u5, 'start', ['1-1', 'normal', 'rat']);
  const s = newMapRun(mapOf('1-1')!, 'normal', a.seed, a.init);
  const rec = new InputLog();
  autoplay(s, 900, { rec });
  ok(s.phase === 'clear', `봇이 1-1 을 ${Math.floor(s.t)}초에 깼다 (${rec.ticks} 간격)`);
  await rejects(act(u5, 'finish', [a.run, { v: TWELVE_REPLAY, from: 0, log: rec.encode(), deaths: 0 }]), 'too early', '판 시간보다 빨리 보낸 입력');
  await ago(a.run, Math.ceil(s.t) + 2);
  const half = Math.floor(rec.ticks / 2);
  const c = await actOk(u5, 'run_chunk', [a.run, 0, rec.encode(0, half)]);
  eq(c, { ticks: half }, '조각 답 = 서버가 돌린 간격 수');
  const row = (await su(`select (sim ->> 'ticks')::int as ticks, length(sim ->> 'snap') as len from public.twelve_runs where id = $1`, [a.run]))[0];
  ok(row.ticks === half && row.len > 100, `조각 뒤 판 줄 sim: ${row.ticks} 간격 · 상태 ${row.len}자`);
  eq(await actOk(u5, 'run_chunk', [a.run, 0, rec.encode(0, half)]), { ticks: half }, '같은 조각을 다시 보내면 그대로');
  await rejects(act(u5, 'run_chunk', [a.run, half + 5, rec.encode(half + 5)]), 'bad tick', '건너뛴 조각');
  const j = await actOk(u5, 'finish', [a.run, { v: TWELVE_REPLAY, from: half, log: rec.encode(half), deaths: 0 }]);
  const want = applyReport(emptyProfile(), reportOf(s, { id: a.run, map: '1-1', mode: 'normal', hero: 'rat' }, 0), a.seed, 0);
  ok(j.result.exp === want.exp && j.result.coins === want.coins && j.result.first === true, `서버가 다시 돌린 결과 = 기기 결과 (경험치 ${j.result.exp} · 엽전 ${j.result.coins})`);
  const done = (await su('select sim is null as gone, cleared, time from public.twelve_runs where id = $1', [a.run]))[0];
  ok(done.gone && done.cleared && done.time === Math.floor(s.t), `끝난 판 줄: sim 지움 · 깸 · ${done.time}초`);
  // 꾸민 판: 입력 없이 끝 → 깬 것도 경험치도 없다
  const b = await actOk(u5, 'start', ['1-1', 'normal', 'rat']);
  const jb = await actOk(u5, 'finish', [b.run, { v: TWELVE_REPLAY, from: 0, log: '', deaths: 0, time: 100, cleared: true, kills: { imp: 99 } }]);
  ok(jb.result.exp === 0 && jb.result.coins === 0, `입력 없는 판: 경험치 ${jb.result.exp} · 엽전 ${jb.result.coins}`);
  await rejects(act(u5, 'run_chunk', [b.run, 0, '']), 'already finished', '끝난 판에 조각');
  // 판 끝냄 표시 (주말 이벤트): 깨지 못한 판도 한 판 — 맵 판은 해피코인과 같은 기록 번호라 코인을 받은 판은 한 줄만
  const marks = async (ref: string) => (await su(`select (select count(*)::int from public.play_marks where user_id = $1 and game = 'twelve' and ref = $2) as m,
    (select count(*)::int from public.sia_coin_logs where user_id = $1 and game = 'twelve' and ref = $2) as c`, [u5, ref]))[0];
  const mb = await marks(b.run);
  ok(mb.m === 1 && mb.c === 0, `깨지 못한 맵 판도 play_marks 한 줄 (${JSON.stringify(mb)})`);
  const ma = await marks(a.run);
  ok(ma.m + ma.c === 1, `깬 맵 판: 해피코인 또는 판 끝냄 표시 한 줄 (${JSON.stringify(ma)})`);
  // '안 쓰러지고' 별: 깨지 못한 판 바로 뒤에 같은 맵을 다시 하면, 기기가 deaths 0 이라 해도 서버가 센 1 (fails)
  ok((j.result.stars & 2) === 2, `처음 판(앞에 깨지 못한 판 없음): 안 쓰러지고 별 (${j.result.stars})`);
  // 시각 맞추기: a(깸)는 2시간 전, b(못 깸)는 5분 전에 시작해 곧 끝남 → 이제 시작하는 판의 바로 앞이 b
  await su(`update public.twelve_runs set started_at = now() - interval '2 hours', finished_at = now() - interval '2 hours' where id = $1`, [a.run]);
  await su(`update public.twelve_runs set started_at = now() - interval '300 seconds', finished_at = now() - interval '290 seconds' where id = $1`, [b.run]);
  const c2 = await actOk(u5, 'start', ['1-1', 'normal', 'rat']);
  eq((await load(u5, c2.run)).state.run.fails, 1, 'twelve_load: 앞에 이어서 깨지 못한 판 1');
  const sc = newMapRun(mapOf('1-1')!, 'normal', c2.seed, c2.init);
  const rc = new InputLog();
  autoplay(sc, 900, { rec: rc });
  await ago(c2.run, Math.ceil(sc.t) + 2);
  const jc = await actOk(u5, 'finish', [c2.run, { v: TWELVE_REPLAY, from: 0, log: rc.encode(), deaths: 0 }]);
  const rep = (await su(`select (report ->> 'deaths')::int as d from public.twelve_runs where id = $1`, [c2.run]))[0];
  ok(sc.phase === 'clear' && (jc.result.stars & 2) === 0 && rep.d === 1, `기기가 deaths 0 을 보내도 별 없음 · 기록 deaths ${rep.d} (별 ${jc.result.stars})`);
  const d2 = await actOk(u5, 'start', ['1-1', 'normal', 'rat']);
  eq((await load(u5, d2.run)).state.run.fails, 0, '깬 판 뒤에는 다시 0');
  // 탑: 층 입력을 다시 돌려 깼을 때만
  await su('update public.twelve_profiles set level = 30 where user_id = $1', [u5]);
  const t = await actOk(u5, 'tower_start', [1, 'rat']);
  ok(!!t.init && (await su('select sim is not null as has from public.twelve_tower_runs where id = $1', [t.run]))[0].has, '탑 시작: init · 판 줄 sim');
  const f1 = newTowerFloor(1, t.seed, t.init, t.init.stock, null);
  const r1 = new InputLog();
  autoplay(f1, 600, { rec: r1 });
  ok(f1.phase === 'clear', `봇이 탑 1층을 ${Math.floor(f1.t)}초에 깼다`);
  await tAgo(t.run, Math.ceil(f1.t) + 2);
  await rejects(act(u5, 'tower_floor', [t.run, 1, { v: TWELVE_REPLAY, log: '' }]), 'not cleared', '깨지 못한 층 입력');
  await rejects(act(u5, 'tower_floor', [t.run, 1, { v: TWELVE_REPLAY + 1, log: r1.encode() }]), 'old version', '다른 규칙 번호');
  const jf = await actOk(u5, 'tower_floor', [t.run, 1, { v: TWELVE_REPLAY, log: r1.encode() }]);
  ok(jf.result.floor === 1 && jf.result.time > 0, `탑 1층 받음 (${jf.result.time}초)`);
  const tr = (await su(`select floor, sim -> 'carry' as carry from public.twelve_tower_runs where id = $1`, [t.run]))[0];
  ok(tr.floor === 1 && tr.carry && typeof tr.carry.hp === 'number', `탑 판 줄: 1층 · 이어 갈 체력 ${JSON.stringify(tr.carry)}`);
  // 층 보고의 답을 못 받았을 때 화면이 읽는 탑 판 (바꾸는 것 없음)
  const seen = await actOk(u5, 'tower_run', [t.run]);
  ok(seen.tower?.floor === 1 && seen.tower?.done === false && !!seen.state, `tower_run: 1층까지 기록됨 ${JSON.stringify(seen.tower)}`);
  await rejects(act(u2, 'tower_run', [t.run]), 'no run', '남의 탑 판은 못 읽음');
  await actOk(u5, 'tower_end', [t.run, { v: TWELVE_REPLAY, log: '' }]);
  ok((await su('select sim is null as gone from public.twelve_tower_runs where id = $1', [t.run]))[0].gone, '탑 끝: sim 지움');
  ok((await marks(`tower:${t.run}`)).m === 1, '탑 판 끝: play_marks 한 줄');
  await rejects(act(u5, 'tower_end', [t.run, { v: TWELVE_REPLAY, log: '' }]), 'already finished', '두 번 끝내기');
  ok((await marks(`tower:${t.run}`)).m === 1, '두 번 끝내도 play_marks 는 한 줄');
}

ok(leaks.length === 0,`답에 판 씨앗 · 서버만 아는 값이 없다${leaks.length ? `: ${[...new Set(leaks)].join(', ')}` : ''}`);
console.log(`\n새 길 ${expect.steps.length}단계 대조 · 확인 ${checks}개 · ${fails ? `실패 ${fails}개` : '모두 통과'}`);
process.exit(fails ? 1 : 0);
