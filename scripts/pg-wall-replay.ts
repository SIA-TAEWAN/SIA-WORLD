/**
 * 20261225053102_wall_replay.sql (시아벽바둑 다시 보기)을 실제 Postgres(PGlite)에서 확인한다:
 *   A. 권한: anon 거절 · 로그인 없으면 'need login' · 도우미 함수와 표(wall_games)는 기기가 못 쓴다 · 함수는 읽기만 (stable)
 *   B. wall_replay_list(): mine = 내 끝난 판 최근 10개 (요약만), top = 고수 대국 최근 10개
 *      (끝난 1:1 판 · 지금 랭킹 10위 안 사람이 한 명 이상 · 6수 이상. AI 판 · 두는 중 · 버려진 판 · 관리자만 둔 판은 없다)
 *   C. wall_replay_get(id): 내 끝난 판 · 지금 고수 대국 목록에 있는 판만. 남의 AI 판 · 목록에 없는 1:1 판 · 끝나지 않은 판 · 없는 판은 모두 'no game'
 *   D. 돌려준 판은 기기의 규칙 코드(games/wall/src/replay.ts buildReplay)가 그대로 다시 둘 수 있다 (jsonb 를 다녀와도)
 *   E. 랭킹이 바뀌면 목록 · 읽기 권한이 따라 바뀐다. 관리자는 랭킹에 없다 (wall_ranking = rank_profiles)
 *   F. 읽기만 한다: 판 · 전적 · 지갑 · 해피코인 기록이 그대로
 *
 *   node --experimental-strip-types scripts/pg-wall-replay.ts <pg 폴더> [마이그레이션 폴더]
 */
import { readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { WALL_RULES, newGame, play, resign, type Options, type Seat, type State } from '../supabase/functions/_shared/wall/rules.ts';
import { aiRng, decide } from '../supabase/functions/_shared/wall/ai.ts';
import { REPLAY_LIST_MAX, REPLAY_TOP_MIN_PLIES, buildReplay, cleanGame, cleanLists, sourceOf } from '../games/wall/src/replay.ts';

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
const LIST = 'select public.wall_replay_list() r';
const GET = 'select public.wall_replay_get($1) r';
const list = (u: string) => as(u, LIST);
const get = (u: string, id: string) => as(u, GET, [id]);
const refused = async (u: string, id: string | null) => /no game/.test(await err(u, GET, [id]));
const keys = (o: Row) => Object.keys(o).sort().join();

// ---------- 준비: 사람 · 랭킹 · 판 ----------
/** 규칙으로 둔 판 (쉬움 봇끼리). plies 수까지만 두면 두는 중인 판 */
function botGame(opts: Options, seed: number, plies = 999): State {
  let s = newGame(opts, seed);
  for (let i = 0; i < plies && s.phase !== 'end'; i++) s = play(s, s.turn, decide(s, s.turn, 'easy', aiRng(s))!);
  return s;
}
let seedNo = 100;
const full = () => botGame({ breaker: seedNo % 2 === 0, first: 'random' }, seedNo++);
let clock = 0;
/** 판 한 줄 (Edge Function 이 쓰는 것처럼). 뒤에 만든 판일수록 나중에 끝난 판 */
async function game(kind: 'pvp' | 'ai', host: string, guest: string | null, status: string, state: unknown, level: string | null = null): Promise<string> {
  clock += 10;
  return (await db.query(`insert into public.wall_games (kind, level, host, guest, status, state, started_at, done_at)
    values ($1, $2, $3, $4, $5, $6, now() - interval '2 hours', case when $5 = 'done' then now() - interval '1 hour' + make_interval(secs => $7) end) returning id`,
    [kind, level, host, guest, status, state, clock])).rows[0].id;
}

const me = await signUp('wrme'), other = await signUp('wrother'), third = await signUp('wrthird');
const adm = await signUp('wradmin');
await db.query('update public.profiles set is_admin = true where id = $1', [adm]);
const tops: string[] = [];
for (let i = 1; i <= 12; i++) tops.push(await signUp(`wrtop${i}`));
const [t1, t2, t3, t4, t5, t6] = tops;
const t11 = tops[10], t12 = tops[11];
// 랭킹: wrtop1(승 120) … wrtop12(승 10). 관리자는 승이 가장 많아도 랭킹에 없다
for (let i = 0; i < 12; i++) await db.query('insert into public.wall_rankings (user_id, wins, losses) values ($1, $2, 3)', [tops[i], 120 - i * 10]);
await db.query('insert into public.wall_rankings (user_id, wins, losses) values ($1, 999, 0)', [adm]);
const top10 = async () => (await db.query('select user_id from public.wall_ranking where place <= 10 order by place')).rows.map((r: Row) => r.user_id as string);
ok(JSON.stringify(await top10()) === JSON.stringify(tops.slice(0, 10)), '준비: 랭킹 10위 안 = wrtop1 … wrtop10 (관리자 · 11위 · 12위는 아님)');
ok((await one(`select value r from public.app_settings where key = 'game_open:wall'`)) === false, '준비: 게임은 닫혀 있다 (읽기 함수는 열림 확인을 하지 않는다)');

const sTopMe = full();
const gTopMe = await game('pvp', t1, me, 'done', sTopMe);                       // 고수 대국 + 내 판 (나는 상대 자리)
const sMine = full();
const gMine = await game('pvp', me, other, 'done', sMine);                       // 내 1:1 판 (고수 없음)
const gOtherAi = await game('ai', other, null, 'done', full(), 'hard');          // 남의 AI 판
const gTopAi = await game('ai', t1, null, 'done', full(), 'hard');               // 고수의 AI 판
const sShort = resign(botGame({ breaker: false, first: 'host' }, 7, REPLAY_TOP_MIN_PLIES - 1), 0);
const gShort = await game('pvp', t2, t11, 'done', sShort);                       // 5수 만에 나간 판
const sSix = resign(botGame({ breaker: false, first: 'host' }, 8, REPLAY_TOP_MIN_PLIES), 1);
const gSix = await game('pvp', t3, t12, 'done', sSix);                           // 꼭 6수 (목록에 든다)
const gPlaying = await game('pvp', t1, t3, 'playing', botGame({ breaker: false, first: 'host' }, 9, 12)); // 두는 중
const gCancelled = await game('pvp', t1, t4, 'cancelled', full());               // 버려진 판
const gWaiting = await game('pvp', t1, null, 'waiting', null);                   // 기다리는 방
const gAdmTop = await game('pvp', adm, t5, 'done', full());                      // 관리자 vs 5위 (5위 덕분에 고수 대국)
const gAdmOnly = await game('pvp', adm, other, 'done', full());                  // 관리자 vs 보통 사람 (고수 없음)
const gLow = await game('pvp', t11, t12, 'done', full());                        // 11위 vs 12위
const gNoGuest = await game('pvp', t6, third, 'done', full());                   // 나중에 상대 계정이 없어지는 판
await db.query('update public.wall_games set guest = null where id = $1', [gNoGuest]);
const gOld = await game('pvp', t4, me, 'done', { ...full(), rules: WALL_RULES - 1 }); // 옛 규칙 버전 판
const gEmpty = await game('pvp', t5, t6, 'done', {});                            // 판 상태가 비어 있는 끝난 판
const gMyAi = await game('ai', me, null, 'done', full(), 'normal');              // 내 AI 판
const gMyPlaying = await game('ai', me, null, 'playing', botGame({ breaker: false, first: 'host' }, 10, 8), 'easy'); // 내가 두는 중인 판
const everyone = [me, other, third, adm, ...tops];

// ---------- A. 권한 ----------
ok(/permission denied/.test(await err(null, LIST, [], 'anon')), 'anon 은 wall_replay_list 를 부를 수 없다');
ok(/permission denied/.test(await err(null, GET, [gTopMe], 'anon')), 'anon 은 wall_replay_get 을 부를 수 없다');
ok(/need login/.test(await err(null, LIST)), '로그인 없이 목록: need login');
ok(/need login/.test(await err(null, GET, [gTopMe])), '로그인 없이 판 읽기: need login');
ok(/permission denied/.test(await err(me, 'select count(*) r from public._wall_replay_top()')), '기기는 _wall_replay_top 을 부를 수 없다');
ok(/permission denied/.test(await err(me, 'select public._wall_replay_min_plies() r')), '기기는 _wall_replay_min_plies 를 부를 수 없다');
ok(/permission denied/.test(await err(me, 'select count(*) r from public.wall_games')), '기기는 여전히 wall_games 를 직접 못 읽는다');
ok(/permission denied/.test(await err(me, 'select count(*) r from public.rank_profiles')), '기기는 rank_profiles 를 직접 못 읽는다');
const procs = (await db.query(`select proname, provolatile, prosecdef, coalesce(array_to_string(proconfig, ','), '') cfg, pronargs
  from pg_proc where proname like '%wall_replay%' order by proname`)).rows as Row[];
const procNames = procs.map((p) => p.proname as string).sort().join();
ok(procNames === '_wall_replay_min_plies,_wall_replay_top,wall_replay_get,wall_replay_list' && procs.every((p) => p.pronargs === (p.proname === 'wall_replay_get' ? 1 : 0)),
  `함수는 넷뿐이고 인자는 판 번호 하나뿐 — 남의 목록을 물을 길이 없다 (${procNames})`);
ok(procs.filter((p) => p.proname !== '_wall_replay_min_plies').every((p) => p.provolatile === 's' && p.prosecdef && p.cfg === 'search_path=public'),
  '읽는 함수 셋: stable (쓰기를 Postgres 가 거절) · security definer · search_path = public');
ok(procs.find((p) => p.proname === '_wall_replay_min_plies')!.provolatile === 'i', '_wall_replay_min_plies: immutable');
ok((await one('select public._wall_replay_min_plies() r')) === REPLAY_TOP_MIN_PLIES, `최소 수: SQL = 기기 상수 = ${REPLAY_TOP_MIN_PLIES}`);
ok((await one(`select count(*)::int r from pg_indexes where indexname = 'wall_games_pvp_done_idx'`)) === 1, '색인 wall_games_pvp_done_idx');
// stable 함수 안에서는 쓸 수 없다 (같은 종류의 함수로 확인)
await db.exec(`create function public._wr_probe() returns int language plpgsql stable security definer set search_path = public as $$
  begin update public.wall_rankings set wins = wins; return 1; end $$`);
ok(/not allowed in a non-volatile function/.test(await err(me, 'select public._wr_probe() r')), '확인: stable 함수 안의 UPDATE 는 Postgres 가 거절한다');
await db.exec('drop function public._wr_probe()');

// 판 · 전적 · 지갑 · 해피코인 기록 · 판 수 표시의 지금 모습 (F 에서 읽기 앞뒤를 견준다)
const snap = () => one(`select md5(coalesce((select string_agg(g::text, '|' order by id) from public.wall_games g), '')) || ':' ||
  md5(coalesce((select string_agg(r::text, '|' order by user_id) from public.wall_rankings r), '')) || ':' ||
  (select count(*) from public.wallets) || ':' || (select coalesce(sum(sia_coins), 0) from public.wallets) || ':' || (select count(*) from public.sia_coin_logs) || ':' ||
  (select count(*) from public.play_marks) r`);

// ---------- B. 목록 ----------
const mine = await list(me);
ok(keys(mine) === 'mine,top', `목록의 열쇠는 mine · top 뿐 (${keys(mine)})`);
ok(mine.mine.map((r: Row) => r.id).join() === [gMyAi, gOld, gMine, gTopMe].join(), '내 대국: 내 끝난 판만, 나중에 끝난 판부터 (두는 중인 판은 없다)');
ok(mine.mine.every((r: Row) => keys(r) === 'at,id,kind,level,opp,plies,rules,seat,winner'), `내 대국 한 줄: at · id · kind · level · opp · plies · rules · seat · winner 뿐`);
const rowTopMe = mine.mine.find((r: Row) => r.id === gTopMe);
ok(rowTopMe.kind === 'pvp' && rowTopMe.level === null && rowTopMe.opp === 'wrtop1' && rowTopMe.seat === 1 && rowTopMe.plies === sTopMe.log.length
  && rowTopMe.winner === sTopMe.result!.winner && rowTopMe.rules === WALL_RULES, '내 대국 1:1 줄: 상대 닉네임 · 내 자리(상대 자리 1) · 수 · 이긴 자리 · 규칙 버전');
const rowMyAi = mine.mine.find((r: Row) => r.id === gMyAi);
ok(rowMyAi.kind === 'ai' && rowMyAi.level === 'normal' && rowMyAi.opp === null && rowMyAi.seat === 0, '내 대국 AI 줄: 난이도 · 상대 닉네임 없음 · 자리 0');
ok(mine.mine.find((r: Row) => r.id === gOld).rules === WALL_RULES - 1, '옛 규칙 버전 판은 rules 로 알린다 (기기가 "이전 버전"으로 막는다)');
ok(typeof rowMyAi.at === 'string' && Date.parse(rowMyAi.at) > 0, `끝난 때는 읽을 수 있는 시각 (${rowMyAi.at})`);

const topIds = mine.top.map((r: Row) => r.id);
ok(topIds.join() === [gOld, gAdmTop, gSix, gTopMe].join(), `고수 대국: 끝난 1:1 · 10위 안 사람이 있는 판 · 6수 이상만, 나중에 끝난 판부터 (${topIds.length}개)`);
ok(mine.top.every((r: Row) => keys(r) === 'at,id,names,plies,rules,winner'), '고수 대국 한 줄: at · id · names · plies · rules · winner 뿐');
ok(JSON.stringify(mine.top.find((r: Row) => r.id === gTopMe).names) === '["wrtop1","wrme"]', '고수 대국의 이름: [방장, 상대] 닉네임');
ok(JSON.stringify(mine.top.find((r: Row) => r.id === gAdmTop).names) === '["wradmin","wrtop5"]', '관리자는 10위 안 사람의 상대로만 나온다');
for (const [id, why] of [[gTopAi, '고수의 AI 판'], [gOtherAi, '남의 AI 판'], [gShort, '6수가 안 되는 판'], [gPlaying, '두는 중인 판'], [gCancelled, '버려진 판'],
  [gWaiting, '기다리는 방'], [gAdmOnly, '관리자와 보통 사람의 판'], [gLow, '11위 · 12위의 판'], [gNoGuest, '상대가 없어진 판'], [gEmpty, '상태가 빈 판'], [gMine, '고수가 없는 판']] as const) {
  ok(!topIds.includes(id), `고수 대국에 없다: ${why}`);
}
const text = JSON.stringify(mine);
ok(!everyone.some((u) => text.includes(u)) && !/"state"|"seed"|"log"|"host"|"guest"/.test(text), '목록에는 사람 id 도 판 상태도 없다 (요약만)');
ok(JSON.stringify((await list(third)).top) === JSON.stringify(mine.top) && (await list(third)).mine.length === 0, '판을 둔 적 없는 사람: 고수 대국은 같고 내 대국은 비어 있다');
const admList = await list(adm);
ok(admList.mine.map((r: Row) => r.id).join() === [gAdmOnly, gAdmTop].join() && JSON.stringify(admList.top) === JSON.stringify(mine.top), '관리자: 자기 판은 보고, 고수 대국은 남들과 같다');
ok((await list(t6)).mine.find((r: Row) => r.id === gNoGuest).opp === null, '상대 계정이 없어진 내 판: 상대 닉네임 null');
const emptyRow = (await list(t5)).mine.find((r: Row) => r.id === gEmpty);
ok(emptyRow.plies === 0 && emptyRow.winner === null && emptyRow.rules === null, '상태가 빈 내 판도 목록은 깨지지 않는다 (수 0)');
const cleaned = cleanLists(mine)!;
ok(cleaned.mine.length === 4 && cleaned.top.length === 4 && cleaned.mine[0].at === Date.parse(rowMyAi.at), '기기의 cleanLists 가 그대로 읽는다');

// ---------- C. 판 하나 ----------
const got = await get(me, gTopMe);
ok(keys(got) === 'id,kind,level,me,names,state', `판 하나의 열쇠: id · kind · level · me · names · state 뿐 (${keys(got)})`);
ok(got.id === gTopMe && got.kind === 'pvp' && got.me === 1 && JSON.stringify(got.names) === '["wrtop1","wrme"]', '내 판: 내 자리(1) · [방장, 상대] 닉네임');
ok((await get(t1, gTopMe)).me === 0 && (await get(third, gTopMe)).me === -1, '방장은 자리 0, 구경하는 사람은 -1');
ok(!everyone.some((u) => JSON.stringify(got).includes(u)), '판 하나에도 사람 id 는 없다');
ok((await get(me, gMine)).me === 0 && (await get(other, gMine)).me === 1, '내 끝난 1:1 판은 두 사람 모두 읽는다');
ok(await refused(third, gMine), '목록에 없는 남의 1:1 판: no game');
ok(await refused(t1, gMine), '10위 안 사람이라도 남의 판은: no game');
ok(await refused(me, gOtherAi) && await refused(me, gTopAi), '남의 AI 판 (고수의 AI 판도): no game');
const myAi = await get(me, gMyAi);
ok(myAi.kind === 'ai' && myAi.level === 'normal' && myAi.me === 0 && JSON.stringify(myAi.names) === '["wrme",null]', '내 AI 판: 난이도 · 상대 이름 없음');
ok((await get(other, gOtherAi)).me === 0, '자기 AI 판은 읽는다');
ok(await refused(me, gShort) && (await get(t2, gShort)).me === 0 && (await get(t11, gShort)).me === 1, '6수가 안 되는 판: 둔 사람만 읽는다');
ok((await get(third, gSix)).me === -1, '꼭 6수인 고수 대국은 누구나 읽는다');
ok(await refused(me, gPlaying) && await refused(t1, gPlaying) && await refused(me, gMyPlaying), '두는 중인 판은 둔 사람도 여기서는: no game');
ok(await refused(me, gCancelled) && await refused(t1, gCancelled) && await refused(t1, gWaiting), '버려진 판 · 기다리는 방: no game');
ok(await refused(me, gAdmOnly) && (await get(adm, gAdmOnly)).me === 0, '관리자와 보통 사람의 판: 둔 사람만');
ok((await get(third, gAdmTop)).me === -1, '관리자가 10위 안 사람과 둔 판은 고수 대국이라 읽는다');
ok(await refused(me, gLow) && await refused(me, gNoGuest) && await refused(me, gEmpty), '11위 · 12위의 판 · 상대가 없어진 판 · 상태가 빈 판: no game');
ok(await refused(me, '00000000-0000-0000-0000-000000000000') && await refused(me, null), '없는 판 · 빈 값: no game');
const msgs = new Set([await err(third, GET, [gMine]), await err(third, GET, [gPlaying]), await err(third, GET, ['00000000-0000-0000-0000-000000000000'])]);
ok(msgs.size === 1, `남의 판 · 끝나지 않은 판 · 없는 판은 똑같은 답 (${[...msgs].join(' / ')})`);

// ---------- D. 돌려준 판을 기기의 규칙 코드로 다시 둔다 ----------
const canon = (v: unknown): unknown => (Array.isArray(v) ? v.map(canon)
  : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).filter(([, x]) => x !== undefined).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, x]) => [k, canon(x)])) : v);
const sameJson = (a: unknown, b: unknown) => JSON.stringify(canon(a)) === JSON.stringify(canon(b));
const view = (raw: unknown) => {
  const g = cleanGame(raw)!;
  return { g, src: sourceOf(g), rp: buildReplay(g.state) };
};
const vTop = view(got);
ok(!!vTop.rp && vTop.rp.frames.length === sTopMe.log.length + 1 && sameJson(vTop.rp.frames[vTop.rp.frames.length - 1], sTopMe) && sameJson(vTop.rp.result, sTopMe.result),
  `끝까지 둔 판: DB 를 다녀온 판을 다시 둔 마지막 판 = 원래 판 (${sTopMe.log.length}수)`);
let stepOk = !!vTop.rp;
for (let i = 0, s = newGame(sTopMe.opts, sTopMe.seed); stepOk && i <= sTopMe.log.length; i++) {
  stepOk = sameJson(vTop.rp!.frames[i], s);
  if (i < sTopMe.log.length) s = play(s, sTopMe.log[i].s, sTopMe.log[i].m);
}
ok(stepOk, '수마다의 판도 규칙으로 둔 것과 같다');
ok(JSON.stringify(vTop.src.names) === '["wrtop1","wrme"]' && vTop.src.me === 1 && vTop.src.id === gTopMe, '보기 화면에 넘길 것: 이름 · 내 자리 · 판 번호');
const vSix = view(await get(third, gSix));
ok(!!vSix.rp && vSix.rp.frames.length === REPLAY_TOP_MIN_PLIES + 1 && vSix.rp.result.reason === 'leave' && sameJson(vSix.rp.result, sSix.result), '나간 판: 6수까지 보이고 결과(나감)는 저장된 그대로');
const vShort = view(await get(t2, gShort));
ok(!!vShort.rp && vShort.rp.result.winner === (1 as Seat) && vShort.rp.frames.length === REPLAY_TOP_MIN_PLIES, '둔 사람은 짧은 판도 다시 본다');
ok(JSON.stringify(view(myAi).src.names) === '["wrme","AI 보통"]' && !!view(myAi).rp, 'AI 판: 상대 이름은 난이도');
ok(view(await get(me, gOld)).rp === null, '옛 규칙 버전 판은 기기가 거절한다 (이 판은 다시 볼 수 없어요)');
ok(view(await get(t5, gEmpty)).rp === null, '상태가 빈 판도 기기가 거절한다');
// 저장된 판을 손댄 것 (결과만 바꿈): 서버는 그대로 주고 기기가 거절한다
const gBad = await game('pvp', t1, t2, 'done', { ...sTopMe, result: { ...sTopMe.result!, winner: sTopMe.result!.winner === 0 ? 1 : 0 } });
ok(view(await get(third, gBad)).rp === null, '결과가 기록과 맞지 않는 판은 기기가 거절한다');
await db.query('delete from public.wall_games where id = $1', [gBad]);

// ---------- E. 랭킹이 바뀌면 따라 바뀐다 · 한 쪽에 10개까지 ----------
await db.query('update public.wall_rankings set wins = 0 where user_id = $1', [t1]);
ok(JSON.stringify(await top10()) === JSON.stringify([...tops.slice(1, 10), t11]), '확인: wrtop1 이 10위 밖으로, wrtop11 이 10위 안으로');
const moved = await list(third);
ok(!moved.top.some((r: Row) => r.id === gTopMe) && await refused(third, gTopMe), '10위 밖으로 나간 사람의 판은 목록에서 빠지고 구경도 못 한다');
ok((await get(me, gTopMe)).me === 1, '그래도 둔 사람은 자기 판을 읽는다');
ok(moved.top.some((r: Row) => r.id === gLow) && moved.top.some((r: Row) => r.id === gShort) === false && (await get(third, gLow)).me === -1, '10위 안으로 들어온 사람의 판은 목록에 들어오고 읽을 수 있다');
await db.query('update public.wall_rankings set wins = 120 where user_id = $1', [t1]);
ok(JSON.stringify((await list(third)).top) === JSON.stringify(mine.top), '랭킹이 돌아오면 목록도 돌아온다');
// 관리자 표시를 지우면 그 사람도 랭킹에 든다 (rank_profiles 를 따른다)
await db.query('update public.profiles set is_admin = false where id = $1', [adm]);
ok((await list(third)).top.some((r: Row) => r.id === gAdmOnly), '관리자가 아니게 되면 그 사람의 판도 고수 대국이 된다 (wall_ranking 을 그대로 따른다)');
await db.query('update public.profiles set is_admin = true where id = $1', [adm]);
ok(!(await list(third)).top.some((r: Row) => r.id === gAdmOnly) && await refused(third, gAdmOnly), '다시 관리자: 목록에서 빠진다');

const many: string[] = [];
for (let i = 0; i < 12; i++) many.push(await game('pvp', t1, t2, 'done', sTopMe));
const big = await list(third);
ok(big.top.length === REPLAY_LIST_MAX && big.top.map((r: Row) => r.id).join() === many.slice(2).reverse().join(), '고수 대국은 가장 최근 10개만, 나중에 끝난 판부터');
ok(await refused(third, many[0]) && await refused(third, many[1]) && await refused(third, gSix), '10개 밖으로 밀린 판은 구경할 수 없다 (목록에 있는 판만)');
ok((await get(third, many[2])).me === -1 && (await get(t2, many[0])).me === 1, '목록의 마지막 판은 읽는다 · 밀린 판도 둔 사람은 읽는다');
const myMany: string[] = [];
for (let i = 0; i < 12; i++) myMany.push(await game('ai', me, null, 'done', sMine, 'easy'));
const bigMine = await list(me);
ok(bigMine.mine.length === REPLAY_LIST_MAX && bigMine.mine.map((r: Row) => r.id).join() === myMany.slice(2).reverse().join(), '내 대국도 가장 최근 10개만');
ok((await get(me, gMine)).me === 0, '내 판은 목록 10개 밖이어도 읽을 수 있다');
// 같은 때 끝난 판들도 순서가 정해져 있다 (done_at 이 같으면 id 로)
await db.query('update public.wall_games set done_at = now() where id = any($1)', [many]);
const tie1 = (await list(third)).top.map((r: Row) => r.id).join();
ok(tie1 === (await list(me)).top.map((r: Row) => r.id).join() && tie1 === [...many].sort().reverse().slice(0, 10).join(), '같은 때 끝난 판은 id 순 — 누가 불러도 같은 10개');

// ---------- F. 읽기만 한다 ----------
const before = await snap();
const allGames = (await db.query('select id from public.wall_games order by id')).rows.map((r: Row) => r.id as string);
let calls = 0, served = 0;
for (const u of everyone) {
  await list(u);
  calls++;
  for (const id of allGames) {
    calls++;
    if (!(await err(u, GET, [id]))) served++;
  }
}
ok((await snap()) === before && served > 0 && served < calls, `읽기 ${calls}번 (모든 사람 × 모든 판, ${served}번은 판을 받음) 뒤에도 판 · 전적 · 지갑 · 해피코인 기록 · 판 수 표시가 그대로`);

console.log(`\n${checks - fails}/${checks} 통과`);
process.exit(fails ? 1 : 0);
