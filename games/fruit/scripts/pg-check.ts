// 201_fruit.sql 을 실제 Postgres(PGlite)에서 돌려 본다 (권한 · 시작 · 기록 · 랭킹 · 해피코인 · 테마
// + 하루 미션 · 수박 팡 보너스 20261207055342_fruit_melon_missions.sql). npm test 에는 들어가지 않는다.
//
//   1) PGlite 가 있는 폴더:  mkdir pg && cd pg && npm init -y && npm i @electric-sql/pglite   (0.4 이상 — pgcrypto 꾸러미)
//   2) cd games/fruit && node --experimental-strip-types scripts/pg-check.ts <pg 폴더> [마이그레이션 폴더 = ../../supabase/migrations]
//
// 끝난 판의 결과는 fruit-finish 와 같은 코드(verifyRun)로 만들어 fruit_finish_verified 에 넣는다 (service_role 로).
import { readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { World } from '../src/game/world.ts';
import { kstDay } from '../src/net/api.ts';
import {
  DROP_GAP, fruitSequence, maxOutcome, MELON_COIN, MISSION_BONUS, MISSION_REWARD, missionsOf, runStats, TICKS, verifyRun, type Drop,
} from '../src/rules.ts';

const here = dirname(fileURLToPath(import.meta.url));
const pgDir = resolve(process.argv[2] ?? '.');
const migDir = resolve(process.argv[3] ?? join(here, '../../../supabase/migrations'));
const req = createRequire(join(pgDir, 'x.js'));
const pglitePath = req.resolve('@electric-sql/pglite');
const { PGlite } = await import(pathToFileURL(pglitePath).href);
const pgcrypto = { name: 'pgcrypto', setup: async () => ({ bundlePath: pathToFileURL(join(dirname(pglitePath), 'pgcrypto.tar.gz')) }) };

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
for (const f of readdirSync(migDir).filter(f => f.endsWith('.sql')).sort()) {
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

let fails = 0, checks = 0;
const ok = (cond: unknown, msg: string) => {
  checks++;
  if (!cond || process.env.VERBOSE) console.log(`${cond ? 'OK  ' : 'FAIL'} ${msg}`);
  if (!cond) fails++;
};
type Row = Record<string, unknown>;
const signUp = async (login: string): Promise<string> => {
  const id = ((await db.query('insert into auth.users (email, raw_user_meta_data) values ($1, $2) returning id', [`${login}@sia-world.local`, { nickname: login }])).rows[0] as Row).id as string;
  // 새 계정 보상 잠금(_reward_lock)에 걸리지 않게 잠금 전에 가입한 것으로 (서버가 다시 돌려 보지 않는 게임은 잠긴 계정에 판당 코인이 없다)
  await db.query(`update public.profiles set created_at = timestamptz '2026-12-01 00:00:00+00' where id = $1`, [id]);
  return id;
};
async function as(uid: string | null, role: string, sql: string, params: unknown[] = []): Promise<Row[]> {
  await db.exec(`reset role; select set_config('request.jwt.claim.sub', '${uid ?? ''}', false);`);
  if (role !== 'postgres') await db.exec(`set role ${role}`);
  try {
    return (await db.query(sql, params)).rows as Row[];
  } finally {
    await db.exec('reset role');
  }
}
async function call(uid: string | null, sql: string, params: unknown[] = [], role = uid ? 'authenticated' : 'anon'): Promise<{ ok?: Row; error?: string }> {
  try {
    return { ok: (await as(uid, role, sql, params))[0]?.r as Row };
  } catch (e) {
    return { error: (e as Error).message };
  }
}
const denied = (r: { error?: string }) => /permission denied/.test(r.error ?? '');

// ---------- 권한 ----------
const u1 = await signUp('fruit1');
const u2 = await signUp('fruit2');
ok(denied(await call(null, 'select public.fruit_state() r')), 'anon 은 fruit_state 실행 권한 없음');
ok((await call(u1, 'select public.fruit_state() r')).ok, '로그인하면 fruit_state');
for (const f of ["fruit_finish_verified(gen_random_uuid(), gen_random_uuid(), '{}'::jsonb, true, '[]'::jsonb)", '_fruit_const()', '_fruit_week()', '_fruit_theme_ids()', '_fruit_theme_json(auth.uid())']) {
  ok(denied(await call(u1, `select public.${f} r`)), `authenticated 는 ${f} 거절`);
}
for (const t of ['fruit_runs', 'fruit_bests', 'fruit_weekly', 'fruit_owned_themes', 'fruit_theme_pick']) {
  ok(denied(await call(u1, `select count(*) r from public.${t}`)), `${t} 직접 읽기 거절`);
  ok(denied(await call(u1, `delete from public.${t} returning 1 r`)), `${t} 직접 쓰기 거절`);
}
ok((await call(null, 'select count(*) r from public.fruit_ranking')).ok !== undefined, '랭킹 뷰는 누구나 읽기');
const open = await db.query("select value from shipped_open where key = 'game_open:fruit'");
ok((open.rows[0] as Row)?.value === false, 'game_open:fruit = false (닫힌 채로 시작)');

// 닫힌 게임: 보통 사람의 시작은 막힌다 (관리자는 된다)
await db.exec(`update public.app_settings set value = 'false'::jsonb where key = 'game_open:fruit'`);
ok(/game closed/.test((await call(u1, 'select public.fruit_start() r')).error ?? ''), '닫혀 있으면 fruit_start 거절');
await db.exec(`update public.app_settings set value = 'true'::jsonb where key = 'game_open:fruit'`);

// ---------- 시작 · 기록 ----------
const s0 = (await call(u1, 'select public.fruit_state() r')).ok!;
ok(s0.best === 0 && s0.topFruit === 0 && s0.weekTop === null, `처음 상태 ${JSON.stringify(s0)}`);

/** drops 번 떨어뜨려 본 판 (ageSec 초 전에 시작한 것으로) */
async function play(uid: string, drops: number, ageSec = 3600) {
  const st = (await call(uid, 'select public.fruit_start() r')).ok!;
  const seed = Number(st.seed);
  const w = new World(seed);
  for (let i = 0; i < drops && !w.over; i++) { w.drop(40 + ((i * 53) % 320)); for (let t = 0; t < 45; t++) w.step(); }
  const claim = { score: w.score, merges: w.merges, maxChain: w.maxChain, topFruit: w.topFruit };
  await db.query(`update public.fruit_runs set started_at = now() - make_interval(secs => $2) where id = $1`, [st.run, ageSec]);
  return { run: st.run as string, seed, log: w.log.slice(), claim, score: w.score, top: w.topFruit };
}
/** fruit-finish 가 하는 일 그대로: 상식 검사 → fruit_finish_verified */
const fin = (uid: string, r: { run: string; seed: number; log: unknown; claim: object }, over: object = {}) => {
  const { ok: pass, ...result } = verifyRun(r.seed, r.log, { ...r.claim, ...over });
  const pops = (r.claim as { pops?: unknown }).pops;
  return call(null, 'select public.fruit_finish_verified($1, $2, $3, $4, $5) r', [uid, r.run, JSON.stringify({ ...result, pops: Array.isArray(pops) ? pops : null }), pass, JSON.stringify(r.log)], 'service_role');
};

const a = await play(u1, 40);
ok(a.score > 0, `해 본 판 점수 ${a.score}`);
const fa = (await fin(u1, a)).ok!;
ok(fa.verified === true && fa.best === a.score && fa.newBest === true && fa.rank === 1 && fa.weekRank === 1 && fa.gotCoin === true && fa.siaCoins === 1, `첫 판 기록 ${JSON.stringify(fa)}`);
ok(fa.topFruit === a.top, '도감 (가장 높은 과일) 기록');
ok(/already finished/.test((await fin(u1, a)).error ?? ''), '같은 판 두 번 거절');
ok(/no run/.test((await fin(u2, a)).error ?? ''), '남의 판 거절');
const saved = await db.query('select jsonb_array_length(log) n, drops, verified from public.fruit_runs where id = $1', [a.run]);
ok((saved.rows[0] as Row).n === a.log.length && (saved.rows[0] as Row).drops === a.log.length, '떨어뜨린 기록 저장');

const b = await play(u1, 40);
const fb = (await fin(u1, b, { score: 999999 })).ok!;
ok(fb.verified === false && fb.best === a.score && fb.gotCoin === false, `낼 수 없는 점수면 기록 · 코인 없음 ${JSON.stringify(fb)}`);
ok(/already finished/.test((await fin(u1, b)).error ?? ''), '검사에 걸린 판도 끝난 것으로 처리');

const c = await play(u1, 40, 5);
const fc = (await fin(u1, c)).ok!;
ok(fc.verified === false && fc.gotCoin === false, `떨어뜨린 횟수 × 0.5초보다 빨리 끝낸 판은 기록 없음 ${JSON.stringify(fc)}`);
const c2 = await play(u1, 40, 24);
ok((await fin(u1, c2)).ok!.verified === false, '판 안의 시계가 진짜 시간을 앞서면 기록 없음');
const d = await play(u1, 10, 26 * 3600);
ok(/too late/.test((await fin(u1, d)).error ?? ''), '24시간 지난 판 거절');
const e = await play(u1, 10);
ok(/bad result/.test((await call(null, 'select public.fruit_finish_verified($1, $2, $3, $4, $5) r', [u1, e.run, JSON.stringify({ score: 1 }), true, '[]'], 'service_role')).error ?? ''), '결과 모양이 이상하면 거절');

const s1 = (await call(u1, 'select public.fruit_state() r')).ok!;
ok(s1.best === a.score && s1.weekBest === a.score && s1.topFruit === a.top && (s1.weekTop as Row)?.name === 'fruit1', `상태 ${JSON.stringify(s1)}`);

// 관리자는 랭킹에서 빠진다 (20261210133708_ranking_no_admin.sql). 닫혀 있어도 관리자는 시작할 수 있다
await db.query('update public.profiles set is_admin = true where id = $1', [u2]);
await db.exec(`update public.app_settings set value = 'false'::jsonb where key = 'game_open:fruit'`);
const big = await play(u2, 70);
await db.exec(`update public.app_settings set value = 'true'::jsonb where key = 'game_open:fruit'`);
const fbig = (await fin(u2, big)).ok!;
ok(fbig.verified === true && fbig.rank == null, `관리자 순위 없음 ${fbig.rank} (점수 ${big.score} vs ${a.score})`);
const rows = await as(u1, 'authenticated', 'select nickname, best, place, total, top_fruit from public.fruit_ranking order by place');
ok(rows.length === 1 && !rows.some(r => r.nickname === 'fruit2'), `랭킹 뷰에 관리자 없음 ${JSON.stringify(rows)}`);
const wrows = await as(u1, 'authenticated', 'select nickname, place from public.fruit_weekly_ranking order by place');
ok(wrows.length === 1, '이번 주 랭킹 1명 (관리자 빠짐)');
// 지난주 1등: 한 줄을 지난주로 옮겨 본다
await db.query('update public.fruit_weekly set week = week - 7 where user_id = $1', [u1]);
const last = (await call(u1, 'select public.fruit_weekly_last_top() r')).ok!;
ok(Array.isArray(last.top) && (last.top as Row[])[0]?.nickname === 'fruit1', `지난주 1등 ${JSON.stringify(last)}`);

// ---------- 테마 ----------
await db.query('update public.wallets set sia_coins = 110 where user_id = $1', [u1]);
const t0 = (await call(u1, 'select public.fruit_themes() r')).ok!;
ok(t0.current === 'basic' && (t0.owned as unknown[]).length === 0 && t0.siaCoins === 110 && t0.price === 40, `처음 테마 ${JSON.stringify(t0)}`);
ok(/not owned/.test((await call(u1, "select public.fruit_set_theme('gem') r")).error ?? ''), '안 산 테마는 못 씀');
const g1 = (await call(u1, "select public.fruit_buy_theme('gem') r")).ok!;
ok(g1.ok === true && g1.current === 'gem' && g1.siaCoins === 70, `테마 사기 ${JSON.stringify(g1)}`);
const g2 = (await call(u1, "select public.fruit_buy_theme('gem') r")).ok!;
ok(g2.ok === false && g2.reason === 'owned' && g2.siaCoins === 70, '이미 산 테마');
ok((await call(u1, "select public.fruit_buy_theme('xmas') r")).ok!.siaCoins === 30, '두 번째 테마');
const g3 = (await call(u1, "select public.fruit_buy_theme('neon') r")).ok!;
ok(g3.ok === false && g3.reason === 'coin', '해피코인이 모자라요');
ok(/bad theme/.test((await call(u1, "select public.fruit_buy_theme('nope') r")).error ?? ''), '없는 테마 거절');
ok((await call(u1, "select public.fruit_set_theme('basic') r")).ok!.current === 'basic', '기본으로 바꾸기');
ok((await call(u1, "select public.fruit_set_theme('gem') r")).ok!.current === 'gem', '산 테마로 바꾸기');
const logs = await db.query("select count(*)::int n from public.sia_coin_logs where game = 'fruit'");
ok((logs.rows[0] as Row).n as number >= 1, '해피코인 기록 (game fruit)');
// 블록 테마와 따로
ok(((await call(u1, 'select public.block_themes() r')).ok!.owned as unknown[]).length === 0, '시아블록 테마는 따로 (산 것 없음)');
// 내가 많이 한 게임 순 (115 my_play_counts): 게임 id 'fruit'
const mine = (await call(u1, 'select public.my_play_counts() r')).ok;
ok(mine && JSON.stringify(mine).includes('fruit'), `my_play_counts 에 fruit ${JSON.stringify(mine)}`);

// ---------- 하루 미션 · 수박 팡 보너스 ----------
const u3 = await signUp('fruit3');
const u4 = await signUp('fruit4');
ok(denied(await call(null, 'select public.fruit_missions() r')), 'anon 은 fruit_missions 실행 권한 없음');
for (const f of ["_fruit_mission_add(auth.uid(), '{}'::jsonb, 1)", '_fruit_mission_const()', '_fruit_missions_of(current_date)',
  "_fruit_mission_view(current_date, '{}'::jsonb, '{}'::text[], false, 0, 0, '{}'::text[], 0, 0)"]) {
  ok(denied(await call(u3, `select public.${f} r`)), `authenticated 는 ${f} 거절`);
}
ok(denied(await call(u3, 'select count(*) r from public.fruit_missions')), 'fruit_missions 직접 읽기 거절');
ok(denied(await call(u3, 'delete from public.fruit_missions returning 1 r')), 'fruit_missions 직접 쓰기 거절');

let same = 0;
for (let i = 0; i < 120; i++) {
  const day = kstDay(Date.parse('2026-12-01T00:00:00Z') + i * 86_400_000);
  const got = ((await db.query('select public._fruit_missions_of($1::date) r', [day])).rows[0] as Row).r as Row[];
  const want = missionsOf(day);
  if (got.length === 3 && want.every((m, j) => got[j].id === m.id && got[j].tier === m.tier && got[j].stat === m.stat && got[j].need === m.need)) same++;
  else console.log('다름', day, JSON.stringify(got), JSON.stringify(want));
}
ok(same === 120, `120일 동안 SQL 과 TS 가 같은 미션을 고른다 (${same})`);

const today = ((await db.query("select to_char(public._daily_day(), 'YYYY-MM-DD') d")).rows[0] as Row).d as string;
const ms = missionsOf(today);
const m0 = (await call(u3, 'select public.fruit_missions() r')).ok!;
ok(m0.day === today && JSON.stringify((m0.list as Row[]).map(m => m.id)) === JSON.stringify(ms.map(m => m.id)), `홈: 오늘 미션 ${JSON.stringify(m0)}`);
ok((m0.list as Row[]).every(m => m.have === 0 && m.done === false) && m0.coins === 0 && m0.melons === 0 && m0.melonMax === 3, '처음엔 진행 0');

const coins = async (uid: string) => Number(((await db.query('select sia_coins from public.wallets where user_id = $1', [uid])).rows[0] as Row)?.sia_coins ?? 0);
const GAP = (DROP_GAP * 1000) / TICKS;
/** 물리 없이 상식 검사를 통과하는 판 (시드 순서 그대로 n 개, 수박 팡 pops 번) */
async function fake(uid: string, pops: number, daily = false, n = 1500) {
  const st = (await call(uid, `select public.${daily ? 'fruit_daily_start' : 'fruit_start'}() r`)).ok!;
  const seed = Number(st.seed);
  const log: Drop[] = fruitSequence(seed, n).map((lv, i) => [200, lv, i * GAP]);
  const at: number[] = [];
  for (let k = 1, i = 1; k <= pops && i <= n; i++) if (maxOutcome(log.slice(0, i).map(d => d[1])).pops >= k) { at.push(log[i - 1][2] + 100); k++; }
  await db.query(`update public.fruit_runs set started_at = now() - interval '1 hour' where id = $1`, [st.run]);
  const claim = { score: 3000 + pops * 2724, merges: 400, maxChain: 6, topFruit: pops ? 11 : 9, pops: at };
  return { run: st.run as string, seed, log, claim };
}

// 보통 판 (팡 2번)
const before3 = await coins(u3);
const p1 = await fake(u3, 2);
const v1 = verifyRun(p1.seed, p1.log, p1.claim);
ok(v1.ok && v1.melons === 2, `상식 검사: 팡 2번 (${v1.melons})`);
const f1 = (await fin(u3, p1)).ok!;
const mis1 = f1.missions as Row;
ok(f1.verified === true && mis1 && mis1.melonGained === 2 && mis1.melons === 2, `판 결과에 수박 보너스 ${JSON.stringify(mis1)}`);
const st1 = runStats(v1, true);
for (const m of ms) ok((mis1.list as Row[]).find(x => x.id === m.id)?.have === st1[m.stat], `${m.id} 진행 = 판 통계 ${m.stat} ${st1[m.stat]}`);
const done1 = ms.filter(m => st1[m.stat] >= m.need).map(m => m.id);
ok(JSON.stringify(mis1.newly) === JSON.stringify(done1) && mis1.gained === done1.length * MISSION_REWARD + (done1.length === 3 ? MISSION_BONUS : 0), `깬 미션 · 보상 ${JSON.stringify(done1)}`);
ok((await coins(u3)) === before3 + 1 + (mis1.gained as number) + 2 * MELON_COIN && f1.siaCoins === (await coins(u3)), `지갑 = 판 1 + 미션 ${mis1.gained} + 수박 20`);
const logs3 = Number(((await db.query('select count(*) n from public.sia_coin_logs where user_id = $1', [u3])).rows[0] as Row).n);
ok(logs3 === 1, `sia_coin_logs 에는 판 1줄만 (${logs3})`);
ok(/already finished/.test((await fin(u3, p1)).error ?? ''), '같은 판 두 번 거절 (보상 두 번 없음)');
const savedPops = ((await db.query('select pops from public.fruit_runs where id = $1', [p1.run])).rows[0] as Row).pops;
ok(JSON.stringify(savedPops) === JSON.stringify(p1.claim.pops), `팡 시각을 판 기록에 남긴다 ${JSON.stringify(savedPops)}`);
ok((await coins(u3)) === f1.siaCoins, '두 번 보내도 지갑 그대로');

// 오늘의 도전 판도 센다 · 하루 3번까지 (2 + 1, 넘는 것은 0)
const p2 = await fake(u3, 2, true);
const f2 = (await fin(u3, p2)).ok!;
ok(f2.daily != null && (f2.missions as Row).melonGained === 1 && (f2.missions as Row).melons === 3, `오늘의 도전 판: 한도까지 1번만 ${JSON.stringify(f2.missions)}`);
const p3 = await fake(u3, 1);
const c3 = await coins(u3);
const f3 = (await fin(u3, p3)).ok!;
const gain3 = (f3.missions as Row).gained as number;
ok((f3.missions as Row).melonGained === 0 && (await coins(u3)) === c3 + (f3.gotCoin ? 1 : 0) + gain3, '하루 한도(3번)를 넘으면 수박 보너스 없음');

// 검사에 걸린 판(점수 한계 넘음)은 세지 않는다
const p4 = await fake(u3, 1);
const f4 = (await fin(u3, p4, { score: 99_999_999 })).ok!;
ok(f4.verified === false && f4.missions === null, '확인 못 한 판은 미션 · 수박 없음');

// 팡 시각이 진짜 시간을 앞서면 0 (그 밖은 그대로 기록)
const p5 = await fake(u4, 1);
await db.query(`update public.fruit_runs set started_at = now() - interval '760 seconds' where id = $1`, [p5.run]);
const v5 = verifyRun(p5.seed, p5.log, p5.claim);
const f5 = (await call(null, 'select public.fruit_finish_verified($1, $2, $3, $4, $5) r',
  [u4, p5.run, JSON.stringify({ ...v5, ok: undefined, lastPopMs: 900_000 }), true, JSON.stringify(p5.log)], 'service_role')).ok!;
ok(f5.verified === true && (f5.missions as Row).melonGained === 0, `팡 시각이 진짜 시간을 앞서면 수박 없음 ${JSON.stringify(f5.missions)}`);
// 옛 fruit-finish (melons 없음) → 수박 0, 미션은 센다
const p6 = await fake(u4, 1);
const v6 = verifyRun(p6.seed, p6.log, p6.claim) as unknown as Record<string, unknown>;
delete v6.melons; delete v6.lastPopMs; delete v6.ok;
const f6 = (await call(null, 'select public.fruit_finish_verified($1, $2, $3, $4, $5) r', [u4, p6.run, JSON.stringify(v6), true, JSON.stringify(p6.log)], 'service_role')).ok!;
ok(f6.verified === true && (f6.missions as Row).melonGained === 0 && ((f6.missions as Row).list as Row[]).length === 3, '옛 결과(melons 없음)도 받는다 · 수박 0');

// 목표까지 채워 두고 한 판으로 마저 → 남은 보상 + 보너스 한 번, 그 뒤로는 0 (하루 최대 50)
const near: Record<string, number> = {};
for (const m of ms) near[m.stat] = m.need;
await db.query('update public.fruit_missions set stats = stats || $2::jsonb where user_id = $1', [u3, JSON.stringify(near)]);
const f7 = (await fin(u3, await fake(u3, 0))).ok!;
const m7 = f7.missions as Row;
ok(m7.bonus === true && (m7.list as Row[]).every(m => m.done) && m7.coins === 3 * MISSION_REWARD + MISSION_BONUS, `하루 미션 최대 25 (${m7.coins})`);
const f8 = (await fin(u3, await fake(u3, 0))).ok!;
ok((f8.missions as Row).gained === 0 && (f8.missions as Row).coins === 3 * MISSION_REWARD + MISSION_BONUS, '다 깬 뒤에는 더 주지 않는다');

// 이상한 값은 0 으로 · 너무 큰 값은 자른다 · 팡 수가 음수여도 0
await db.query(`select public._fruit_mission_add($1, '{"merges":"9","total":-5,"score":1e12,"foo":3}'::jsonb, -4)`, [u4]);
const zs = (await db.query('select stats, melons from public.fruit_missions where user_id = $1', [u4])).rows[0] as Row;
ok((zs.stats as Row).score === 1000000000 && (zs.stats as Row).foo === undefined && zs.melons === 0, `값 다듬기 ${JSON.stringify(zs)}`);

// 업적 '받은 해피코인' = 판 코인 + 미션 + 수박
const ach = (await db.query('select public._ach_stats($1) r', [u3])).rows[0] as Row;
const logSum = Number(((await db.query('select coalesce(sum(amount), 0) n from public.sia_coin_logs where user_id = $1', [u3])).rows[0] as Row).n);
ok(Number((ach.r as Row).coins) === logSum + 3 * MISSION_REWARD + MISSION_BONUS + 3 * MELON_COIN, `업적 coins ${(ach.r as Row).coins} = ${logSum} + 미션 25 + 수박 팡 15`);

console.log(`${checks}개 확인, 실패 ${fails}`);
process.exit(fails ? 1 : 0);
