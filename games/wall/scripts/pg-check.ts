/**
 * 시아벽바둑 SQL(20261205143037_wall.sql)을 실제 Postgres(PGlite)에서 확인한다: 모든 마이그레이션을 올린 뒤
 * 열림 확인 · 권한 · 낙관적 잠금 · 기록(승패 · 해피코인 · 무승부 · 20초 · 쉬움 · 하루 30판) · 랭킹 뷰.
 * 빠른 대전 · 실력 점수(…_wall_quick.sql): 점수 판만 점수가 바뀐다 · 짧은 판 · 무승부 · 같은 상대 하루 한도 · 0점 바닥 · 점수 랭킹 뷰 · 권한,
 * 그리고 SQL 의 숫자(_rating_const · _rating_gain · _rating_tier)가 supabase/functions/_shared/rating.ts 와 같은지.
 *   npm run pgcheck -- <pg 폴더>   (<pg 폴더> = @electric-sql/pglite ≥ 0.4 를 설치한 폴더)
 */
import { readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { RATED_PAIR_DAY, RATING_K, RATING_START, RATING_TIERS, ratedAfter, ratingGain, tierOf } from '../../../supabase/functions/_shared/rating.ts';
import { SHORT_MS } from '../../../supabase/functions/_shared/wall/server.ts';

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


let fails = 0;
const ok = (cond: boolean, msg: string) => {
  console.log(`${cond ? 'OK  ' : 'FAIL'} ${msg}`);
  if (!cond) fails++;
};
const signUp = async (login: string): Promise<string> =>
  (await db.query('insert into auth.users (email, raw_user_meta_data) values ($1, $2) returning id', [`${login}@sia-world.local`, { nickname: login }])).rows[0].id;
async function as<T = Row>(who: 'service' | 'user', uid: string | null, sql: string, args: unknown[] = []): Promise<T[] | string> {
  await db.exec(`reset role; select set_config('request.jwt.claim.sub', '${who === 'user' ? uid ?? '' : ''}', false);`);
  await db.exec(who === 'service' ? 'set role service_role' : 'set role authenticated');
  try {
    return (await db.query(sql, args)).rows as T[];
  } catch (e) {
    return (e as Error).message;
  } finally {
    await db.exec('reset role');
  }
}
const a = await signUp('wallua');
const b = await signUp('wallub');
const adm = await signUp('wallad');
await db.query('update public.profiles set is_admin = true where id = $1', [adm]);

// 열림 확인: 닫힌 채로 시작 → 보통 사람은 'game closed', 관리자는 통과
const closed = await as('service', null, 'select public.wall_check($1) j', [a]);
ok(closed === 'game closed', `닫혀 있으면 wall_check 거절 (${JSON.stringify(closed).slice(0, 60)})`);
const admOk = await as('service', null, 'select public.wall_check($1) j', [adm]);
ok(Array.isArray(admOk) && admOk[0].j.nickname === 'wallad', '관리자는 닫혀 있어도 통과 + 닉네임');
await db.query(`update public.app_settings set value = 'true'::jsonb where key = 'game_open:wall'`);
const open = await as('service', null, 'select public.wall_check($1) j', [a]);
ok(Array.isArray(open) && typeof open[0].j.now === 'number', '열면 통과 + 서버 시각');

// 기기는 표 · 기록 함수에 직접 못 닿는다
ok(typeof (await as('user', a, 'select * from public.wall_games')) === 'string', '기기는 wall_games 를 못 읽는다');
ok(typeof (await as('user', a, 'select public.wall_record(gen_random_uuid())')) === 'string', '기기는 wall_record 를 못 부른다');
ok(Array.isArray(await as('user', a, 'select * from public.wall_ranking')), '랭킹 뷰는 읽을 수 있다');

// Edge Function 이 하는 것처럼 service role 로 판을 쓰고 기록한다
const result = (winner: number | null, reason = 'normal') => ({ score: [30, 19], winner, reason });
async function finished(kind: string, level: string | null, guest: string | null, res: unknown, secs = 60): Promise<string> {
  const r = await as('service', null, `insert into public.wall_games (kind, level, host, guest, status, state, started_at, done_at)
    values ($1, $2, $3, $4, 'done', $5, now() - make_interval(secs => $6), now()) returning id`, [kind, level, a, guest, { result: res }, secs]);
  if (!Array.isArray(r)) throw new Error(r);
  return r[0].id as string;
}
const rec = async (id: string) => {
  const r = await as('service', null, 'select public.wall_record($1) j', [id]);
  if (!Array.isArray(r)) throw new Error(r);
  return r[0].j as Row;
};
const stats = async (u: string) => (await db.query('select wins, losses from public.wall_rankings where user_id = $1', [u])).rows[0] ?? { wins: 0, losses: 0 };
const coins = async (u: string) => Number((await db.query(`select count(*) n from public.sia_coin_logs where user_id = $1 and game = 'wall'`, [u])).rows[0].n);

// 저장 (낙관적 잠금): version 이 맞을 때만
const g = await as('service', null, `insert into public.wall_games (kind, host, status) values ('pvp', $1, 'waiting') returning id, version`, [a]);
ok(Array.isArray(g), 'service role 로 방 만들기');
if (Array.isArray(g)) {
  const up1 = await as('service', null, `update public.wall_games set guest = $2, version = version + 1 where id = $1 and version = 0 returning id`, [g[0].id, b]);
  const up2 = await as('service', null, `update public.wall_games set guest = null, version = version + 1 where id = $1 and version = 0 returning id`, [g[0].id]);
  ok(Array.isArray(up1) && up1.length === 1 && Array.isArray(up2) && up2.length === 0, 'version 이 바뀐 뒤의 저장은 0줄');
}

const p1 = await finished('pvp', null, b, result(0));
const r1 = await rec(p1);
ok(r1.status === 'done', `1:1 기록 (${JSON.stringify(r1)})`);
ok((await stats(a)).wins === 1 && (await stats(b)).losses === 1, '이긴 사람 승 +1, 진 사람 패 +1');
ok((await coins(a)) === 1, '해피코인 +1 (이긴 사람)');
ok((await rec(p1)).status === 'none', '같은 판은 한 번만');
const p2 = await finished('pvp', null, b, result(1, 'leave'));
await db.query(`delete from public.sia_coin_logs where user_id in ($1, $2)`, [a, b]); // 15초 안 중복 막기를 피해서
await rec(p2);
ok((await stats(b)).wins === 1 && (await stats(a)).losses === 1, '나간 사람(방장) 패, 남은 사람 승');
ok((await coins(a)) === 0 && (await coins(b)) === 1, '나간 사람은 해피코인 없음');
ok((await rec(await finished('pvp', null, b, result(null)))).status === 'draw', '무승부는 기록 없음');
ok((await rec(await finished('pvp', null, b, result(0), 10))).status === 'short', '20초 안에 끝난 판은 기록 없음');
// 경계 = 화면의 SHORT_MS (나가기 안내가 이 숫자로 '기록 없이 끝나요'를 고른다): 1ms 모자라면 기록 없음, 딱 그만큼이면 기록
{
  const w0 = (await stats(a)).wins;
  ok((await rec(await finished('pvp', null, b, result(0), (SHORT_MS - 1) / 1000))).status === 'short' && (await stats(a)).wins === w0,
    `시작 ${SHORT_MS - 1}ms 에 끝난 판은 기록 없음 (SHORT_MS = SQL 의 20초)`);
  ok((await rec(await finished('pvp', null, b, result(0), SHORT_MS / 1000))).status === 'done' && (await stats(a)).wins === w0 + 1,
    `시작 ${SHORT_MS}ms 에 끝난 판은 기록`);
}
ok((await rec(await finished('ai', 'easy', null, result(0)))).status === 'easy', 'AI 쉬움은 기록 없음');
const before = await stats(a);
const ai1 = await rec(await finished('ai', 'hard', null, result(0)));
ok(ai1.status === 'done' && (await stats(a)).wins === before.wins + 1, 'AI 어려움 승리 기록');
const today = await as('service', null, 'select public.wall_ai_today($1) n', [a]);
ok(Array.isArray(today) && today[0].n === 1, '오늘 AI 기록 1');
for (let i = 0; i < 29; i++) await rec(await finished('ai', 'normal', null, result(1)));
ok((await rec(await finished('ai', 'normal', null, result(0)))).status === 'limit', 'AI 는 하루 30판까지');
const rk = await as('user', b, 'select nickname, wins, losses, place from public.wall_ranking order by place');
ok(Array.isArray(rk) && rk.length === 2, `랭킹 두 사람 (${JSON.stringify(rk)})`);

// ---------- 빠른 대전 · 실력 점수 (…_wall_quick.sql) ----------
const c = await signUp('walluc');
const quickDone = async (host: string, guest: string | null, res: unknown, secs = 60): Promise<string> => {
  const r = await as('service', null, `insert into public.wall_games (kind, host, guest, status, state, started_at, done_at, quick_at)
    values ('pvp', $1, $2, 'done', $3, now() - make_interval(secs => $4), now(), now() - make_interval(secs => $4 + 5)) returning id`, [host, guest, { result: res }, secs]);
  if (!Array.isArray(r)) throw new Error(r);
  return r[0].id as string;
};
const rating = async (u: string): Promise<{ rating: number; rated_wins: number; rated_losses: number }> =>
  (await db.query('select rating, rated_wins, rated_losses from public.wall_rankings where user_id = $1', [u])).rows[0] ?? { rating: RATING_START, rated_wins: 0, rated_losses: 0 };
const ratedOf = async (id: string) => (await db.query('select rated from public.wall_games where id = $1', [id])).rows[0].rated as Row | null;
const same = (x: unknown, y: unknown) => JSON.stringify(x) === JSON.stringify(y);

// 숫자 한 벌: SQL = _shared/rating.ts
const rc = (await db.query('select public._rating_const() j')).rows[0].j as Row;
// (jsonb 는 키 순서를 바꾸므로 칸마다 견준다)
const tiersSame = Array.isArray(rc.tiers) && rc.tiers.length === RATING_TIERS.length
  && RATING_TIERS.every((t, i) => rc.tiers[i].id === t.id && rc.tiers[i].name === t.name && rc.tiers[i].min === t.min);
ok(rc.start === RATING_START && rc.k === RATING_K && rc.pairPerDay === RATED_PAIR_DAY && tiersSame, '_rating_const = rating.ts (처음 점수 · K · 같은 상대 한도 · 등급 표)');
let gainDiff = 0;
for (let w = 0; w <= 2400; w += 37) for (let l = 0; l <= 2400; l += 41) {
  const sql = Number((await db.query('select public._rating_gain($1, $2) n', [w, l])).rows[0].n);
  if (sql !== ratingGain(w, l)) gainDiff++;
}
ok(gainDiff === 0, `_rating_gain = ratingGain (0~2400 점 조합, 다른 값 ${gainDiff}개)`);
ok(Number((await db.query('select public._rating_gain(1000, 1000) n')).rows[0].n) === 16 && Number((await db.query('select public._rating_gain(2400, 0) n')).rows[0].n) === 1, '실력이 같으면 16 · 아주 강한 쪽이 이겨도 1 은 얻는다');
let tierDiff = 0;
for (const r of [-5, 0, 899, 900, 999, 1000, 1099, 1100, 1199, 1200, 1299, 1300, 1449, 1450, 3000]) {
  const t = (await db.query('select public._rating_tier($1) j', [r])).rows[0].j as Row;
  if (t.id !== tierOf(r).id || t.name !== tierOf(r).name) tierDiff++;
}
ok(tierDiff === 0, `_rating_tier = tierOf (경계 점수, 다른 값 ${tierDiff}개)`);

// 권한: 기기는 점수 함수를 못 부른다 (등급 이름만 — 랭킹 뷰가 쓴다)
ok(typeof (await as('user', a, 'select public._rating_gain(1000, 1000)')) === 'string', '기기는 _rating_gain 을 못 부른다');
ok(typeof (await as('user', a, 'select public._rating_const()')) === 'string', '기기는 _rating_const 를 못 부른다');
ok(typeof (await as('user', a, `select public._wall_rate(gen_random_uuid(), '${a}', '${b}', 0, now())`)) === 'string', '기기는 _wall_rate 를 못 부른다');
ok(typeof (await as('user', a, `select public._wall_rate_skip(gen_random_uuid(), true, 'x')`)) === 'string', '기기는 _wall_rate_skip 을 못 부른다');
ok(Array.isArray(await as('user', a, 'select public._rating_tier(1000)')), '등급 이름은 읽을 수 있다');

// 방에서 한 판 · AI 판은 점수가 없다 (위에서 기록한 판들)
ok((await rating(a)).rating === RATING_START && (await rating(b)).rating === RATING_START && (await rating(a)).rated_wins === 0, '방 · AI 판만 했으면 점수는 처음 그대로');
ok((await ratedOf(p1)) === null && r1.rated === null, '방에서 한 판에는 점수 결과가 없다');

// 빠른 대전: 이긴 사람 +g, 진 사람 −g
const q1 = await quickDone(a, b, result(0));
const rq1 = await rec(q1);
const [w1, l1] = ratedAfter(RATING_START, RATING_START);
// 점수 결과는 자리 순서 [방장, 상대] 로 적힌다
ok(rq1.status === 'done' && same(rq1.rated?.by, [[RATING_START, w1], [RATING_START, l1]]) && w1 === 1016 && l1 === 984,
  `빠른 대전 승리 → 1016 · 984 (${JSON.stringify(rq1.rated)})`);
ok(same(await ratedOf(q1), rq1.rated), '점수 결과가 판에도 적힌다 (다른 기기가 읽는다)');
ok(!JSON.stringify(await ratedOf(q1)).includes(a) && !JSON.stringify(await ratedOf(q1)).includes(b), '판의 점수 결과에 사람 id 는 없다 (캐릭터를 지워도 남는 것이 없게)');
ok((await rating(a)).rating === 1016 && (await rating(a)).rated_wins === 1 && (await rating(b)).rating === 984 && (await rating(b)).rated_losses === 1, '점수 · 점수 판 승패가 표에');
ok((await rec(q1)).status === 'none' && (await rating(a)).rating === 1016, '같은 판은 점수도 한 번만');
// 상대(손님)가 이긴 판 · 나가서 진 판도 점수에 들어간다
const rq2 = await rec(await quickDone(a, b, result(1)));
const [w2, l2] = ratedAfter(984, 1016);
ok(same(rq2.rated?.by, [[1016, l2], [984, w2]]) && w2 > 984 && l2 < 1016, `손님이 이기면 손님이 오른다 (${JSON.stringify(rq2.rated)})`);
const beforeLeave = [(await rating(a)).rating, (await rating(b)).rating];
const rq3 = await rec(await quickDone(a, b, result(1, 'leave')));
ok(!!rq3.rated?.by && (await rating(a)).rating < beforeLeave[0] && (await rating(b)).rating > beforeLeave[1], '나가서 진 판도 점수가 내려간다');
// 점수가 없는 판: 20초 안 · 무승부 — 까닭이 판에 적힌다
const keep = [(await rating(a)).rating, (await rating(b)).rating];
const qs = await quickDone(a, b, result(0), 10);
const rqs = await rec(qs);
ok(rqs.status === 'short' && same(rqs.rated, { skip: 'short' }) && same(await ratedOf(qs), { skip: 'short' }), '20초 안에 끝난 빠른 대전은 점수 없음 (까닭 short)');
const qd = await quickDone(a, b, result(null));
const rqd = await rec(qd);
ok(rqd.status === 'draw' && same(rqd.rated, { skip: 'draw' }) && same(await ratedOf(qd), { skip: 'draw' }), '무승부는 점수 없음 (까닭 draw)');
ok((await rating(a)).rating === keep[0] && (await rating(b)).rating === keep[1], '점수 없는 판에서는 점수가 그대로');
ok((await rec(await finished('pvp', null, b, result(0), 10))).rated === null, '방에서 한 짧은 판에는 까닭도 적지 않는다');

// 같은 두 사람은 하루 RATED_PAIR_DAY 판까지 (지금까지 점수 판 3)
// 한도는 점수에 들어간 판만 센다: 위의 짧은 판 · 무승부(점수 없는 빠른 대전 2판)가 세어지면 아래 판 가운데 뒤의 둘이 점수 없이 끝난다
let capRated = 0;
for (let i = 3; i < RATED_PAIR_DAY; i++) if ((await rec(await quickDone(i % 2 ? a : b, i % 2 ? b : a, result(0)))).rated?.by) capRated++;
ok(capRated === RATED_PAIR_DAY - 3, `한도 전의 판은 모두 점수에 들어간다 — 점수 없는 판은 한도에 세지 않는다 (${capRated} / ${RATED_PAIR_DAY - 3})`);
const capKeep = [(await rating(a)).rating, (await rating(b)).rating];
const capStats = await stats(a);
const qc = await quickDone(a, b, result(0));
const rqc = await rec(qc);
ok(rqc.status === 'done' && same(rqc.rated, { skip: 'pair' }) && same(await ratedOf(qc), { skip: 'pair' }), `같은 상대 ${RATED_PAIR_DAY}판 뒤에는 점수 없음 (까닭 pair)`);
ok((await rating(a)).rating === capKeep[0] && (await rating(b)).rating === capKeep[1], '한도를 넘긴 판은 점수가 그대로');
ok((await stats(a)).wins === capStats.wins + 1, '한도를 넘겨도 전적(승)은 들어간다');
const rqo = await rec(await quickDone(a, c, result(0)));
ok(!!rqo.rated?.by?.[1] && rqo.rated.by[1][0] === RATING_START, '다른 상대와는 점수가 들어간다 (처음 하는 사람은 1000 에서)');
// 날이 바뀌면 다시 들어간다
await db.query(`update public.wall_games set done_at = done_at - interval '2 days' where quick_at is not null`);
ok(!!(await rec(await quickDone(a, b, result(0)))).rated?.by, '어제까지의 판은 오늘 한도에 세지 않는다');

// 0점 아래로는 안 내려간다 (둘 다 5점이면 16점이 움직인다 → 진 사람은 0점, 이긴 사람은 21점)
const aKeep = (await rating(a)).rating;
await db.query('update public.wall_rankings set rating = 5 where user_id in ($1, $2)', [a, c]);
const rqf = await rec(await quickDone(a, c, result(0)));
ok(same(rqf.rated?.by, [[5, 21], [5, 0]]) && (await rating(c)).rating === 0, `0점 바닥 (${JSON.stringify(rqf.rated?.by)})`);
await db.query('update public.wall_rankings set rating = $2 where user_id = $1', [a, aKeep]);
// 상대의 캐릭터가 지워진 판 (guest 가 null 이 된다)
const rqg = await rec(await quickDone(a, null, result(0)));
ok(same(rqg.rated, { skip: 'gone' }), '상대가 없어진 판은 점수 없음 (까닭 gone)');

// 점수 랭킹 뷰: 점수 판을 한 사람만, 점수 순, 관리자는 빠진다
await rec(await quickDone(adm, a, result(0)));
ok(((await rating(adm)).rated_wins) === 1, '관리자도 빠른 대전 점수는 바뀐다');
// 방에서만 둔 사람: 전적 줄은 있지만 (승수 랭킹에는 나온다) 점수 랭킹에는 없다
const d = await signUp('wallud');
await rec(await finished('pvp', null, d, result(1)));
const dRow = await rating(d);
ok((await stats(d)).wins === 1 && dRow.rating === RATING_START && dRow.rated_wins + dRow.rated_losses === 0, '방에서만 둔 사람은 전적만 있고 점수 판은 0');
const inWins = await as('user', b, 'select 1 from public.wall_ranking where user_id = $1', [d]);
const inRating = await as('user', b, 'select 1 from public.wall_rating_ranking where user_id = $1', [d]);
ok(Array.isArray(inWins) && inWins.length === 1 && Array.isArray(inRating) && inRating.length === 0, '점수 판이 없는 사람은 승수 랭킹에만 나온다');
const rr = await as('user', b, 'select user_id, nickname, rating, tier, tier_id, wins, losses, place, total from public.wall_rating_ranking order by place');
ok(Array.isArray(rr) && rr.length === 3 && rr.every((x) => x.user_id !== adm), `점수 랭킹: 세 사람, 관리자 빠짐 (${Array.isArray(rr) ? rr.map((x) => `${x.nickname} ${x.rating}`).join(' · ') : rr})`);
if (Array.isArray(rr)) {
  ok(rr.every((x, i) => x.place === i + 1 && x.total === 3 && (i === 0 || rr[i - 1].rating >= x.rating)), '점수 높은 순 · 순위 · 전체 수');
  ok(rr.every((x) => x.tier === tierOf(x.rating).name && x.tier_id === tierOf(x.rating).id), '등급 이름 = tierOf');
  const mine = rr.find((x) => x.user_id === a)!;
  const tbl = await rating(a);
  ok(mine.wins === tbl.rated_wins && mine.losses === tbl.rated_losses, '랭킹의 승패는 점수 판만 센다');
}
// 같은 점수면 그 점수가 먼저 된 사람이 위 (두 사람의 때를 바꿔 가며 본다 — id 순서로 우연히 맞는 일이 없게)
const tieOrder = async (first: string, second: string) => {
  await db.query(`update public.wall_rankings set rating = 777, rating_at = now() - interval '2 hours' where user_id = $1`, [first]);
  await db.query(`update public.wall_rankings set rating = 777, rating_at = now() - interval '1 hour' where user_id = $1`, [second]);
  const r = await as('user', a, 'select user_id from public.wall_rating_ranking where rating = 777 order by place');
  return Array.isArray(r) ? r.map((x) => x.user_id) : [];
};
ok(same(await tieOrder(b, c), [b, c]) && same(await tieOrder(c, b), [c, b]), '같은 점수면 먼저 그 점수가 된 사람이 위');
await db.exec(`reset role; select set_config('request.jwt.claim.sub', '', false); set role anon`);
const anonRank = await db.query('select count(*)::int n from public.wall_rating_ranking').then((r: { rows: Row[] }) => r.rows, (e: unknown) => String(e));
await db.exec('reset role');
ok(Array.isArray(anonRank) && anonRank[0].n === 3, `로그인 전에도 점수 랭킹을 읽을 수 있다 (${JSON.stringify(anonRank).slice(0, 80)})`);
ok(typeof (await as('user', a, 'select rating from public.wall_rankings')) === 'string', '기기는 wall_rankings 표를 못 읽는다');

console.log(fails ? `실패 ${fails}개` : '모두 통과');
process.exit(fails ? 1 : 0);
