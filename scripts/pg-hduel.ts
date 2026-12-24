/**
 * *_hduel.sql (엘리멘탈 듀얼: 덱 · 판 시작과 끝 · 유닛 고르기 · 랭킹 · 해피코인 · 하루 미션) 을 실제 Postgres(PGlite)에서 확인한다 (모든 마이그레이션을 올린 뒤).
 * 규칙은 실제 것(supabase/functions/_shared/hduel)을 Edge Function hduel-finish 와 같은 순서로 돌린다: hduel_start → verifyRun → hduel_finish_verified.
 *
 *   node --experimental-strip-types scripts/pg-hduel.ts <pg 폴더> [마이그레이션 폴더]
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


import { HDUEL_RULES, K, STARTERS, UNIT_IDS, type OppKind } from '../supabase/functions/_shared/hduel/data.ts';
import { aiDeck, botInputs, newMatch, verifyRun, type Input } from '../supabase/functions/_shared/hduel/match.ts';
import { Rng } from '../supabase/functions/_shared/hduel/rng.ts';
import { MISSIONS } from '../supabase/functions/_shared/hduel/missions.ts';

const svc = async (sql: string, params: unknown[] = []): Promise<any> => {
  await db.exec('reset role; set role service_role');
  try { return ((await db.query(sql, params)).rows as Row[])[0]?.r; } finally { await db.exec('reset role'); }
};
/** 한 판을 봇으로 끝까지 두고 서버에 보낸다 (hduel-finish 가 하는 일) */
async function play(uid: string, deck: string[], opp: OppKind, age = '5 minutes', target: string | null = null): Promise<any> {
  const st = await as(uid, 'select public.hduel_start($1, $2, $3, $4) as r', [deck, opp, HDUEL_RULES, target]);
  const level = Number(st.level ?? 0);
  const seed = Number(st.seed);
  const oppDeck: string[] = st.oppDeck ?? aiDeck(seed, opp);
  const m = newMatch(seed, deck, oppDeck, opp, level);
  const rng = new Rng(seed ^ 77);
  const log: Input[] = [];
  for (let i = 0; i < 40 && m.phase !== 'over'; i++) log.push(...botInputs(m, rng));
  const v = verifyRun(seed, deck, oppDeck, opp, log, level);
  await db.query(`update public.hduel_runs set started_at = now() - $2::interval where id = $1`, [st.run, age]);
  const res = await svc('select public.hduel_finish_verified($1, $2, $3, $4) as r', [uid, st.run, { winner: v.winner, rounds: v.rounds, stats: v.stats }, JSON.stringify(log)]);
  return { st, v, res };
}

const a = await signUp('duela');
const b = await signUp('duelb');
const admin = await signUp('duelc');
await db.query('update public.profiles set is_admin = true where id = $1', [admin]);

// 닫힌 게임
ok((await one(`select value as r from public.app_settings where key = 'game_open:hduel'`)) === false, '처음에는 닫혀 있다 (game_open:hduel = false)');
const s0 = await as(a, 'select public.hduel_state() as r');
ok(s0.units.length === 5 && STARTERS.every((u) => s0.units.includes(u)) && s0.wins === 0 && s0.rating === 1000 && s0.nextPick === 1, '처음 상태: 시작 유닛 5 · 0승 · 1000점');
ok((await err(a, 'select public.hduel_start($1, $2, 3) as r', [STARTERS, 'normal'])).includes('game closed'), '닫힌 게임은 시작할 수 없다');
ok((await err(admin, 'select public.hduel_start($1, $2, 3) as r', [STARTERS, 'normal'])) === '', '관리자는 닫혀 있어도 시작한다');
await db.query(`update public.app_settings set value = 'true'::jsonb where key = 'game_open:hduel'`);

// 시작 검사
ok((await err(a, 'select public.hduel_start($1, $2, 99) as r', [STARTERS, 'normal'])).includes('old rules'), '규칙 번호가 다르면 old rules');
ok((await err(a, 'select public.hduel_start($1, $2, 3) as r', [['k_fire', 'k_fire', 'k_wind', 'k_earth', 'b_slime'], 'normal'])).includes('bad deck'), '같은 유닛 둘은 bad deck');
ok((await err(a, 'select public.hduel_start($1, $2, 3) as r', [['k_fire', 'k_water', 'k_wind', 'k_earth', 'b_dragon'], 'normal'])).includes('bad deck'), '없는 유닛은 bad deck');
ok((await err(a, 'select public.hduel_start($1, $2, 3) as r', [STARTERS.slice(0, 4), 'normal'])).includes('bad deck'), '4장은 bad deck');
ok((await err(a, `select public.hduel_start('{{k_fire,k_water,k_wind,k_earth,b_slime}}'::text[], $1, 3) as r`, ['normal'])).includes('bad deck'), '2차원 배열 덱은 bad deck');
ok((await err(a, 'select public.hduel_start($1, $2, 3) as r', [STARTERS, 'boss'])).includes('bad deck'), '모르는 상대는 거절');
ok((await err(a, 'select public.hduel_start($1, $2, 3) as r', [STARTERS, 'saved'])).includes('no opponent'), '다른 사람의 덱이 없으면 no opponent');

// 연습 (AI 쉬움): 아무것도 세지 않는다
const e1 = await play(a, STARTERS, 'easy');
ok(e1.res.counted === false && e1.res.gotCoin === false && e1.res.profile.wins === 0 && e1.res.missions === null, 'AI 쉬움은 승리 수 · 코인 · 미션에 세지 않는다');

// AI 보통: 이길 때까지
let wins = 0; let coins = 0; let last: any = null; let lost = false;
for (let i = 0; i < 12 && wins < 1; i++) {
  last = await play(a, STARTERS, 'normal');
  if (last.res.gotCoin) coins++;
  if (last.v.winner === 0) wins++; else lost = true;
}
ok(wins === 1 && last.res.profile.wins === 1, 'AI 보통을 이기면 승리 수 +1');
ok(coins >= 1 && last.res.counted === true, '60초 넘은 판은 해피코인 1개');
ok(last.res.profile.offer?.length === 3 && last.res.profile.offer.every((u: string) => !STARTERS.includes(u) && UNIT_IDS.includes(u)), '1승 → 없는 유닛 3장이 나온다');
ok(last.res.missions && Array.isArray(last.res.missions.list) && last.res.missions.list.length === 3, '하루 미션 3개가 같이 온다');
ok(last.res.delta === 0 && last.res.profile.rating === 1000, 'AI 판은 랭킹 점수가 그대로');
void lost;
// 같은 판을 다시 끝낼 수 없다
ok((await svc('select public.hduel_finish_verified($1, $2, $3, $4) as r', [a, last.st.run, { winner: 0, rounds: 3, stats: {} }, '[]']).then(() => '', (e) => (e as Error).message)).includes('already finished'), '끝난 판은 다시 끝낼 수 없다');
// 기기는 끝내기 함수를 직접 못 부른다
ok((await err(a, 'select public.hduel_finish_verified($1, $2, $3, $4) as r', [a, last.st.run, { winner: 0, rounds: 3, stats: {} }, '[]'])).includes('permission denied'), '기기는 hduel_finish_verified 를 못 부른다');
ok((await err(a, 'select count(*) as r from public.hduel_profiles')).includes('permission denied'), '기기는 hduel_profiles 를 못 읽는다');
ok((await err(a, 'select count(*) as r from public.hduel_runs')).includes('permission denied'), '기기는 hduel_runs 를 못 읽는다');
// 너무 빠른 판 · 짧은 판
const fast = await play(a, STARTERS, 'normal', '2 seconds').then(() => '', (e) => (e as Error).message);
ok(fast.includes('too fast'), '몇 초 만에 끝난 판은 too fast');
const short = await play(a, STARTERS, 'normal', '30 seconds');
ok(short.res.gotCoin === false, '60초가 안 된 판은 코인이 없다');

// 유닛 고르기 (위의 짧은 판을 이겼을 수도 있다: 승리 수를 1로 맞추고 본다)
const offer: string[] = last.res.profile.offer;
await db.query('update public.hduel_profiles set wins = 1 where user_id = $1', [a]);
ok((await err(a, 'select public.hduel_pick($1) as r', ['b_slime'])).includes('bad unit'), '내놓지 않은 유닛은 못 고른다');
const p1 = await as(a, 'select public.hduel_pick($1) as r', [offer[0]]);
ok(p1.units.length === 6 && p1.units.includes(offer[0]) && p1.offer === null && p1.nextPick === K.pickWins[1] - p1.wins, '고르면 유닛 6 · 다음 고르기까지 남은 승리 수');
ok((await err(a, 'select public.hduel_pick($1) as r', [offer[1]])).includes('no offer'), '한 번만 고른다');
// 승리 수를 한꺼번에 올려도 차례대로 내놓는다 · 마지막 하나는 바로 준다
await db.query('update public.hduel_profiles set wins = 100 where user_id = $1', [a]);
let st = await as(a, 'select public.hduel_state() as r');
let picks = 0;
while (st.offer) { st = await as(a, 'select public.hduel_pick($1) as r', [st.offer[0]]); picks++; }
ok(st.units.length === 20 && new Set(st.units).size === 20 && st.nextPick === null && picks === 13, `모두 모으면 20 유닛 (고르기 ${picks}번 + 마지막 하나는 바로)`);
await db.query('update public.hduel_profiles set wins = 1 where user_id = $1', [a]);

// 저장된 덱 대결: b 가 a 의 덱과 겨룬다
await as(b, 'select public.hduel_state() as r');
const sv = await play(b, STARTERS, 'saved');
ok(sv.st.oppName === 'duela' && Array.isArray(sv.st.oppDeck) && sv.st.oppDeck.length === 5, '저장된 덱 대결: 상대 이름과 덱이 온다');
const want = sv.v.winner === 0 ? 20 : sv.v.winner === 1 ? -10 : 0;
ok(sv.res.delta === want && sv.res.profile.rating === 1000 + want, `랭킹 점수 ${want} (이기면 +20 · 지면 −10)`);
const sv2 = await play(b, STARTERS, 'saved');
ok(sv2.res.delta === 0 && sv2.res.profile.rating === 1000 + want, '같은 상대는 하루에 한 번만 점수에 반영');
if (want !== 0) {
  const rk = (await db.query('select * from public.hduel_ranking')).rows as Row[];
  ok(rk.length === 1 && rk[0].user_id === b && rk[0].place === 1 && rk[0].nickname === 'duelb', '랭킹: 저장된 덱 대결을 한 사람만');
}
// 끝내지 않고 나간 저장된 덱 대결 = 진 것 (그 상대와 오늘 처음일 때만 −10)
const c = await signUp('dueld');
await as(c, 'select public.hduel_state() as r');
await as(c, 'select public.hduel_start($1, $2, 3) as r', [STARTERS, 'saved']);
await as(c, 'select public.hduel_start($1, $2, 3) as r', [STARTERS, 'normal']);
const cs = await as(c, 'select public.hduel_state() as r');
ok(cs.rating === 990 && cs.rated === 1, '저장된 덱 대결을 버리고 새 판을 시작하면 −10');
await db.query('delete from public.hduel_profiles where user_id = $1', [c]);
// 관리자는 상대 · 랭킹에 없다
await db.query(`update public.hduel_profiles set deck = $2, rated = 3, rating = 2000 where user_id = $1`, [admin, STARTERS]);
ok(((await db.query('select * from public.hduel_ranking where user_id = $1', [admin])).rows as Row[]).length === 0, '관리자는 랭킹에 없다');
await db.query('update public.hduel_profiles set deck = null where user_id = $1', [a]);
ok((await err(b, 'select public.hduel_start($1, $2, 3) as r', [STARTERS, 'saved'])).includes('no opponent'), '관리자의 덱은 상대로 나오지 않는다');

// 도전의 탑 · 고른 사람의 덱 · 숙련
{
  const t = await signUp('duelt');
  const f = await signUp('duelf');
  await as(t, 'select public.hduel_state() as r');
  await as(f, 'select public.hduel_state() as r');
  ok((await err(t, 'select public.hduel_start($1, $2, $3, $4) as r', [STARTERS, 'friend', HDUEL_RULES, f])).includes('no opponent'), '덱을 저장하지 않은 사람은 고를 수 없다');
  ok((await err(t, 'select public.hduel_start($1, $2, $3, $4) as r', [STARTERS, 'friend', HDUEL_RULES, t])).includes('no opponent'), '나 자신은 고를 수 없다');
  await db.query('update public.hduel_profiles set deck = $2 where user_id = $1', [f, STARTERS]);
  const ppl = await as(t, 'select public.hduel_people() as r');
  ok(Array.isArray(ppl) && ppl.some((p: any) => p.id === f) && !ppl.some((p: any) => p.id === t || p.id === admin), '겨룰 사람 목록: 덱을 저장한 사람만, 나 · 관리자는 없다');
  let towerWin = 0; let wins = 0; let level1 = 0;
  for (let i = 0; i < 6; i++) {
    const r = await play(t, STARTERS, 'tower', `${10 + i} minutes`);
    if (i === 0) level1 = Number(r.st.level);
    if (r.v.winner === 0) { towerWin++; wins++; }
  }
  const fr = await play(t, STARTERS, 'friend', '30 minutes', f);
  if (fr.v.winner === 0) wins++;
  const ts = await as(t, 'select public.hduel_state() as r');
  ok(level1 === 1 && ts.tower === towerWin, `도전의 탑: 1단계부터, 이긴 만큼 오른다 (${towerWin}단계)`);
  ok(fr.st.kind === 'friend' && fr.st.oppName !== null && fr.res.delta === 0 && ts.rating === 1000 && ts.rated === 0, '고른 사람의 덱: 랭킹 점수는 그대로');
  ok(ts.wins === wins && STARTERS.every((u) => (ts.mastery[u] ?? 0) === wins), `숙련: 이긴 판마다 덱의 유닛 +1 (${wins}승)`);
  coins += 0;
}

// 미션 표 · 코인 최소 시간 · 주말 이벤트 · 업적 줄
const mc = await one(`select public._mission_const('hduel') as r`);
ok(JSON.stringify(mc.pool) === JSON.stringify(MISSIONS.pool.map((r) => [r.id, r.tier, r.stat, r.need])) && mc.reward === MISSIONS.reward && mc.bonus === MISSIONS.bonus && JSON.stringify(mc.stats) === JSON.stringify(MISSIONS.stats), '미션 표가 _shared/hduel/missions.ts 와 같다');
ok((await one(`select public._coin_min_sec('hduel') as r`)) === 60, '코인 최소 시간 60초');
ok((await one(`select public._coin_min_sec('block') as r`)) === 30 && (await one(`select public._coin_min_sec('survival') as r`)) === 60, '다른 게임의 최소 시간은 그대로');
ok((await one(`select public._mission_const('bls') is not null as r`)) === true, '다른 게임의 미션 표는 그대로');
ok((await one(`select count(*)::int as r from public._weekend_games() g where g.id = 'hduel'`)) === 1, '주말 이벤트 목록에 hduel');
ok(JSON.stringify(await one('select to_jsonb(public._hduel_units()) as r')) === JSON.stringify(UNIT_IDS) && JSON.stringify(await one('select to_jsonb(public._hduel_pick_wins()) as r')) === JSON.stringify(K.pickWins) && JSON.stringify(await one('select to_jsonb(public._hduel_starters()) as r')) === JSON.stringify(STARTERS), '유닛 목록 · 고르기 승리 수 · 시작 유닛이 규칙 코드와 같다');
ok((await one(`select coalesce(sum(1), 0)::int as r from public.sia_coin_logs where user_id = $1 and game = 'hduel'`, [a])) === coins, `코인 기록 ${coins}줄`);

console.log(fails ? `\n실패 ${fails} / ${checks}` : `\n모두 통과 (${checks})`);
process.exit(fails ? 1 : 0);
