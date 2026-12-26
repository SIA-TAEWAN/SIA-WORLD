/**
 * 185_tank_verify.sql 을 실제 Postgres(PGlite)에서 돌려 본다: 모든 마이그레이션을 차례로 올린 뒤
 * 방 자리 검사(열두빛 · 잠긴 고양이 · 아이템 값) · start_game(서버 씨앗 · tank_matches) · (tank-finish 가 하는 일: 다시 돌리기 →
 * tank_match_report_verified) 진 팀 결과 바로 기록 · 이긴 팀만 보낸 결과 기다리기 · 어긋난 결과 · end_game(승패를 안 올린다) ·
 * 백발백중 tank_target_start → tank_target_finish_verified · 닫힌 submit_target_score · 권한.
 * 187_tank_ai_verify.sql: AI 1:1 tank_ai_start(서버 씨앗 · 판 설정) → (tank-finish: replayAi 를 나눠서 · tank_ai_progress_verified)
 * → ai_match_finish_verified · 무승부 · tank_ai_forfeit · 탱크 판을 받지 않는 ai_match_finish / ai_match_draw · 배구 ai_match_finish 는 그대로.
 * 20261225172149_tank_quick.sql: 빠른 대전 tank_quick(짝 · 시작된 판은 'play') → tank_quick_seat(자리) → start_game(서버 설정 · quick_at)
 * → 보고 → 실력 점수(_tank_rate: 진 사람의 보고 · 기다린 판 · 하루 10판 · 무승부 / 어긋남) · 방 판은 점수 없음 · tank_rating_ranking · 닫힌 게임.
 * 20261226093819_tank_quick_guard.sql: 짝이 된 뒤 사라진 사람과는 start_game 이 판을 열지 않고, 빠른 대전 방의 end_game 은 부른 사람만 나간 것으로 적는다.
 *
 *   npm run pgcheck -- <pg 폴더> [마이그레이션 폴더]
 *   <pg 폴더> = @electric-sql/pglite ≥ 0.4 를 설치한 폴더 (npm i @electric-sql/pglite@0.4)
 */
import { readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { AI_RNG_SALT, TANK_RULES, aiGame, cleanItems, replayAi, type AiGame, type AiProgress, replayRoom, replayTarget, roomMap, roomOptions, roomSetups, targetSetups, type SeatIn, type TurnLog } from '../src/game/replay';
import { botPlay } from '../tests/bot';
import { Rng } from '../src/game/rng';
import { RATED_PAIR_DAY, RATING_START, ratedAfter, tierOf } from '../../../supabase/functions/_shared/rating.ts';

const here = dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2).filter((a) => a !== '--');
const pgDir = resolve(argv[0] ?? '.');
const migDir = resolve(argv[1] ?? join(here, '../../../supabase/migrations'));
const req = createRequire(join(pgDir, 'x.js'));
const pglitePath = req.resolve('@electric-sql/pglite');
const { PGlite } = await import(pathToFileURL(pglitePath).href);
const pgcrypto = { name: 'pgcrypto', setup: async () => ({ bundlePath: pathToFileURL(join(dirname(pglitePath), 'pgcrypto.tar.gz')) }) };

// eslint-disable-next-line @typescript-eslint/no-explicit-any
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
const REPORT = 'select public.tank_match_report_verified($1, $2, $3, $4, $5) r';
const coins = async (u: string) => Number((await db.query('select coalesce(sia_coins, 0) n from public.wallets where user_id = $1', [u])).rows[0]?.n ?? 0);
const points = async (u: string) => ((await db.query('select wins, losses from public.player_points where user_id = $1', [u])).rows[0] ?? { wins: 0, losses: 0 }) as { wins: number; losses: number };
const plays = async (u: string) => Number((await db.query(`select public._play_count($1, 'tank') n`, [u])).rows[0]?.n ?? 0);
const ageCoins = () => db.query(`update public.sia_coin_logs set created_at = created_at - interval '1 minute'`);
const seat = (u: string, tank: string, items: string[] = [], ready = false) => ({ id: u, name: 'x', tank, team: 0, items, ready });

/** tank-finish 가 하는 일 (판 읽기 → 다시 돌리기 → 보고) */
async function finishMatch(user: string, roomId: string, gameNo: number, log: TurnLog[]): Promise<{ ok?: any; error?: string; winner?: number | null }> {
  const m = (await db.query('select * from public.tank_matches where room_id = $1 and game_no = $2', [roomId, gameNo])).rows[0] as Row | undefined;
  if (!m) return { error: 'no game' };
  const players = m.players as SeatIn[];
  const me = players.findIndex((p) => p.id === user);
  if (me < 0) return { error: 'no game' };
  let v;
  try {
    v = replayRoom({ seed: Number(m.seed), map: m.map, mode: m.mode, wind: m.wind, players }, log);
  } catch (e) {
    return { error: (e as Error).message };
  }
  if (v.winner === null) return { error: 'not finished' };
  const r = await svc(REPORT, [m.id, user, m.practice ? null : v.winner, v.turns, m.practice ? v.match.tanks[me].damageDealt : null]);
  return { ...r, winner: v.winner };
}
/** 방 하나를 열고 b 가 들어와 레디 → a 가 시작 → (방 줄, 판 줄) */
async function openGame(a: string, b: string, map = 'valley'): Promise<{ room: Row; match: Row }> {
  const room = (await call(a, 'select (public.create_room($1, $2, $3)).id r', ['main', 'room', seat(a, 'tiger', ['double', 'power', 'repair'])])).ok;
  await call(b, 'select (public.join_room($1, $2)).id r', [room, seat(b, 'random', ['repair'])]);
  const rb = (await db.query('select players from public.rooms where id = $1', [room])).rows[0].players as Row[];
  const bTeam = rb.find((p) => p.id === b)!.team;
  await call(b, 'select public.update_player($1, $2) r', [room, { ...seat(b, 'random', ['repair'], true), team: bTeam }]);
  if (map !== 'random') await call(a, 'select public.set_room_map($1, $2, $3) r', [room, a, map]);
  const s = await call(a, 'select row_to_json(public.start_game($1, $2, $3)) r', [room, a, 424242]);
  if (s.error) throw new Error(`start_game: ${s.error}`);
  const match = (await db.query('select * from public.tank_matches where room_id = $1', [room])).rows.at(-1) as Row;
  return { room: s.ok, match };
}
/** 기기가 둔 것처럼 방 판을 봇으로 끝까지 */
function playRoom(room: Row, botSeed: number) {
  const mapId = roomMap(room.map, Number(room.seed));
  return botPlay(roomSetups(room.players, Number(room.seed), room.map), mapId, Number(room.seed), roomOptions(room.wind, room.mode, mapId), botSeed);
}
/**
 * 승패가 갈린 봇 판이 나올 때까지 판을 연다. 판 씨앗은 서버가 정하므로 봇 판이 가끔 무승부(winner -1)로 끝나는데,
 * 무승부는 기록 · 기다림 어느 쪽도 아니어서 (tank_match_report_verified) 승패를 보는 검사가 그 판에 기대면 가끔 틀린다.
 */
async function openDecided(a: string, b: string, botSeed: number): Promise<{ room: Row; match: Row; play: ReturnType<typeof playRoom> }> {
  for (let i = 0; i < 20; i++) {
    const g = await openGame(a, b);
    const play = playRoom(g.room, botSeed);
    if (play.match.over && (play.match.winner === 0 || play.match.winner === 1)) return { ...g, play };
    // 버리는 판은 흔적 없이 지운다 (열린 판 · 방이 남으면 뒤 검사의 정산이 그 판까지 훑는다)
    await db.query('delete from public.tank_matches where id = $1', [g.match.id]);
    await db.query('delete from public.rooms where id = $1', [g.room.id]);
  }
  throw new Error('승패가 갈린 봇 판이 나오지 않는다');
}
const matchRow = async (id: string) => (await db.query('select * from public.tank_matches where id = $1', [id])).rows[0] as Row;
const stateOf = (m: Row) => m.state as string;
const disputes = async (u: string) => Number((await db.query(`select n from public.pvp_disputes where user_id = $1 and game = 'tank'`, [u])).rows[0]?.n ?? 0);
const backdate = (id: string) => db.query(`update public.tank_matches set created_at = now() - interval '5 minutes' where id = $1`, [id]);

const a = await signUp('tanka');
const b = await signUp('tankb');
const c = await signUp('tankc');

// ---- 방 자리 검사 ----
ok((await call(a, 'select (public.create_room($1, $2, $3)).id r', ['main', 'r', seat(a, 'zodiac')])).error?.includes('locked character') === true, '열두빛은 바로 못 고른다');
ok((await call(a, 'select (public.create_room($1, $2, $3)).id r', ['main', 'r', seat(a, 'cat')])).error?.includes('locked character') === true, '안 연 고양이');
ok((await call(a, 'select (public.create_room($1, $2, $3)).id r', ['main', 'r', seat(a, 'tiger', ['double', 'double', 'power'])])).error?.includes('bad items') === true, '아이템 1,000포인트 넘음');
ok((await call(a, 'select (public.create_room($1, $2, $3)).id r', ['main', 'r', seat(a, 'tiger', ['power', 'power', 'power', 'power'])])).error?.includes('bad items') === true, '아이템 4칸');
ok((await call(a, 'select (public.create_room($1, $2, $3)).id r', ['main', 'r', seat(a, 'tiger', ['nuke'])])).error?.includes('bad item') === true, '모르는 아이템');

// ---- 판 1: 진 팀이 먼저 보내면 바로 기록 ----
const g1 = await openDecided(a, b, 1);
ok(Number(g1.room.seed) !== 424242 && Number(g1.match.seed) === Number(g1.room.seed), `씨앗은 서버가 (${g1.room.seed})`);
ok(g1.match.state === 'open' && g1.match.players.length === 2 && g1.match.practice === false, '판 줄이 생긴다');
ok((await call(a, 'select count(*) r from public.tank_matches')).error?.includes('permission') === true, 'tank_matches 직접 못 읽음');
const p1 = g1.play;
ok(p1.match.over && (p1.match.winner === 0 || p1.match.winner === 1), `봇 판이 끝남 (이긴 팀 ${p1.match.winner}, ${p1.log.length}턴)`);
ok((await finishMatch(a, g1.room.id, g1.room.game_no, p1.log)).error?.includes('too fast') === true, '20초 안에 끝난 판은 안 받는다');
await backdate(g1.match.id);
ok((await call(a, REPORT, [g1.match.id, a, 0, 10, null])).error?.includes('permission') === true, '사용자는 report 를 못 부름');
ok((await call(a, 'select public.submit_target_score(500) r')).error?.includes('permission') === true, 'submit_target_score 닫힘');
// end_game 은 이긴 팀을 받아도 승패를 올리지 않는다
await call(a, 'select public.end_game($1, $2, $3, $4) r', [g1.room.id, g1.room.game_no, [a, b], 0]);
ok((await points(a)).wins === 0 && (await points(b)).wins === 0 && (await coins(a)) === 0, 'end_game 은 승패 · 해피코인을 안 올린다');
const teamOf = (u: string, room: Row) => (room.players as Row[]).find((p) => p.id === u)!.team as number;
const w1 = p1.match.winner as number;
const loser1 = teamOf(a, g1.room) === w1 ? b : a;
const winner1 = loser1 === a ? b : a;
const fake = await finishMatch(loser1, g1.room.id, g1.room.game_no, p1.log.slice(0, 2));
ok(fake.error === 'not finished', '끝나지 않은 기록은 안 받는다');
const r1 = await finishMatch(loser1, g1.room.id, g1.room.game_no, p1.log);
ok(r1.ok?.recorded === true && r1.ok.winner === w1, `진 팀 결과는 바로 기록 ${JSON.stringify(r1.ok)}`);
ok((await points(winner1)).wins === 1 && (await points(loser1)).losses === 1, '승패가 올라간다');
ok((await coins(loser1)) === 1 && (await coins(winner1)) === 0 && (await plays(loser1)) === 1, '보낸 사람만 해피코인 · 판 수');
await ageCoins();
const r1b = await finishMatch(winner1, g1.room.id, g1.room.game_no, p1.log);
ok(r1b.ok?.recorded === true && (await coins(winner1)) === 1 && (await plays(winner1)) === 1 && (await points(winner1)).wins === 1, '늦게 보낸 이긴 사람도 해피코인 (승은 한 번)');
const r1c = await finishMatch(winner1, g1.room.id, g1.room.game_no, p1.log);
ok(r1c.ok?.recorded === true && (await coins(winner1)) === 1 && (await plays(winner1)) === 1, '두 번 보내도 한 번');
ok((await finishMatch(c, g1.room.id, g1.room.game_no, p1.log)).error === 'no game', '판 사람이 아니면 못 보냄');

// ---- 판 2: 이긴 팀만 보내면 기다렸다 기록 ----
await ageCoins();
const g2 = await openDecided(a, b, 2);
await backdate(g2.match.id);
const p2 = g2.play;
const w2 = p2.match.winner as number;
const winner2 = teamOf(a, g2.room) === w2 ? a : b;
const before2 = await points(winner2);
const r2 = await finishMatch(winner2, g2.room.id, g2.room.game_no, p2.log);
ok(r2.ok?.pending === true && r2.ok.recorded === false && (await points(winner2)).wins === before2.wins, `이긴 팀만 보냄 → 기다림 ${JSON.stringify(r2.ok)}`);
await db.query(`update public.tank_matches set claim_at = now() - interval '10 minutes' where id = $1`, [g2.match.id]);
// 보안 점검 12-25: 상대가 아직 판에 있으면(스스로 나가지 않았고 판을 연 지 settle_min 60분이 안 됐다) pending_min 이 지나도 기록하지 않는다
const loser2 = winner2 === a ? b : a;
await db.query('select public._tank_match_settle_due(20)');
await call(c, 'select public.tank_target_start(1) r');
ok(stateOf(await matchRow(g2.match.id)) === 'open' && (await points(winner2)).wins === before2.wins, '이긴 팀만 보냄 + 상대가 아직 판에 있음 → 3분이 지나도 기록 안 함');
// 지어낸 사람이 end_game 으로 방을 대기로 돌리고 상대를 present 에서 빼도 기록되지 않는다
await call(winner2, 'select public.end_game($1, $2, $3, $4) r', [g2.room.id, g2.room.game_no, [winner2], winner2 === a ? teamOf(a, g2.room) : teamOf(b, g2.room)]);
await db.query('select public._tank_match_settle_due(20)');
ok(stateOf(await matchRow(g2.match.id)) === 'open' && (await points(winner2)).wins === before2.wins, 'end_game 으로 방을 닫아도 (상대가 스스로 나간 것이 아니면) 기록 안 함');
// 그 뒤에 온 상대의 다른 결과 → disputed (먼저 기록돼 버려지지 않는다) + 두 사람 모두 어긋난 판 1
const late2 = await svc(REPORT, [g2.match.id, loser2, teamOf(loser2, g2.room), 30, null]);
ok(late2.ok?.disputed === true && (await points(winner2)).wins === before2.wins, `늦게 온 다른 결과 → disputed ${JSON.stringify(late2.ok)}`);
ok((await disputes(winner2)) === 1 && (await disputes(loser2)) === 1, '어긋난 판: 결과를 보낸 두 사람 모두 pvp_disputes 1');
ok((await call(a, 'select count(*) r from public.pvp_disputes')).error?.includes('permission') === true, 'pvp_disputes 직접 못 읽음');
ok((await call(a, `select public._pvp_dispute_add('tank', array[$1::uuid], 'x') r`, [b])).error?.includes('permission') === true, '사용자는 _pvp_dispute_add 를 못 부름');
// 판을 연 지 settle_min(60분)이 지나면 상대가 나가지 않았어도 기록한다
{
  await ageCoins();
  const g = await openDecided(a, b, 2);
  await backdate(g.match.id);
  const pl = g.play;
  const w = teamOf(a, g.room) === pl.match.winner ? a : b;
  const before = await points(w);
  const r60 = await finishMatch(w, g.room.id, g.room.game_no, pl.log);
  ok(r60.ok?.pending === true, `이긴 팀만 보냄 → 기다림 (60분 판) ${JSON.stringify({ r60, winner: pl.match.winner, turns: pl.log.length })}`);
  await db.query(`update public.tank_matches set claim_at = now() - interval '10 minutes', created_at = now() - interval '59 minutes' where id = $1`, [g.match.id]);
  await db.query('select public._tank_match_settle_due(20)');
  ok(stateOf(await matchRow(g.match.id)) === 'open', '판을 연 지 59분: 아직 기록 안 함');
  await db.query(`update public.tank_matches set created_at = now() - interval '61 minutes' where id = $1`, [g.match.id]);
  await call(w, 'select public.end_game($1, $2, $3, $4) r', [g.room.id, g.room.game_no, [a, b], null]);
  ok(stateOf(await matchRow(g.match.id)) === 'recorded' && (await points(w)).wins === before.wins + 1, '판을 연 지 61분: 기다린 뒤 (다음 부름에서) 기록');
}
// 다시 돌린 턴 수가 흐른 시간보다 많으면 받지 않는다 (한 턴에 적어도 1초)
{
  const g = await openGame(a, b);
  await db.query(`update public.tank_matches set created_at = now() - interval '25 seconds' where id = $1`, [g.match.id]);
  ok((await svc(REPORT, [g.match.id, a, 1 - teamOf(a, g.room), 30, null])).error?.includes('too fast') === true, '25초에 30턴 → too fast');
  ok((await svc(REPORT, [g.match.id, a, 1 - teamOf(a, g.room), 20, null])).ok?.recorded === true, '25초에 20턴 (진 사람의 결과) → 기록');
}

// ---- 이긴 쪽만 보낸 판: 다른 사람의 부름 · cron 으로도 기록된다 ----
ok((await db.query(`select cmd from cron.jobs where name = 'sia-tank-settle'`)).rows[0]?.cmd?.includes('_tank_match_settle_due') === true, '1분마다 cron 이 기다린 판을 기록');
for (const [label, poke] of [
  ['판에 없는 사람의 tank_target_start', async () => void (await call(c, 'select public.tank_target_start(1) r'))],
  ['cron (_tank_match_settle_due)', async () => void (await db.query('select public._tank_match_settle_due(20)'))],
] as const) {
  await ageCoins();
  const g = await openDecided(a, b, 3);
  await backdate(g.match.id);
  const pl = g.play;
  const w = teamOf(a, g.room) === pl.match.winner ? a : b;
  const before = await points(w);
  const r = await finishMatch(w, g.room.id, g.room.game_no, pl.log);
  ok(r.ok?.pending === true, `${label}: 이긴 쪽만 보냄 → 기다림 ${JSON.stringify({ r, winner: pl.match.winner, turns: pl.log.length })}`);
  await db.query(`update public.tank_matches set claim_at = now() - interval '10 minutes' where id = $1`, [g.match.id]);
  // 상대는 판 도중 [나가기]로 스스로 나갔다 (tank_quit — 본인만): 더 기다릴 결과가 없으므로 pending_min 뒤 기록한다
  const l = w === a ? b : a;
  ok((await call(w, 'select public.tank_quit($1, $2) r', [g.room.id, l])).error?.includes('need login') === true, `${label}: 남을 대신 나가게 할 수 없다`);
  ok((await call(w, 'select public.quit_game($1, $2) r', [g.room.id, l])).error?.includes('need login') === true, `${label}: quit_game 도 남을 대신 못 부름`);
  await db.query('select public._tank_match_settle_due(20)');
  ok((await matchRow(g.match.id)).state === 'open', `${label}: 상대가 나가기 전에는 기록 안 함`);
  // 예전 quit_game (내 탱크를 넘겨받았다는 방 메시지로 내보내진 기기 · 예전 탭)은 '스스로 나감'으로 적지 않는다 → 기록 안 함
  ok((await call(l, 'select public.quit_game($1, $2) r', [g.room.id, l])).error === undefined, `${label}: quit_game 은 그대로 된다`);
  ok(JSON.stringify((await matchRow(g.match.id)).quit) === '[]', `${label}: quit_game 은 판 줄에 나갔다고 적지 않는다`);
  await db.query('select public._tank_match_settle_due(20)');
  ok((await matchRow(g.match.id)).state === 'open' && (await points(w)).wins === before.wins, `${label}: 내보내진(quit_game) 상대뿐이면 3분이 지나도 기록 안 함`);
  await call(l, 'select public.tank_quit($1, $2) r', [g.room.id, l]);
  ok(JSON.stringify((await matchRow(g.match.id)).quit) === JSON.stringify([l]), `${label}: [나가기](tank_quit)로 나간 사람이 판 줄에 남는다`);
  // 정산되는 순간 이긴 사람이 15초 안에 다른 코인을 받았으면 코인이 거절된다 → coin_owed 에 남기고 다음 cron 이 준다
  const ref = `${g.room.id}:${g.room.game_no}`;
  const tankCoin = async () => Number((await db.query(`select count(*) n from public.sia_coin_logs where user_id = $1 and game = 'tank' and ref = $2`, [w, ref])).rows[0].n);
  await db.query(`insert into public.sia_coin_logs (user_id, game, ref) values ($1, 'walk', $2)`, [w, `gap:${ref}`]);
  const coins0 = await coins(w);
  await poke();
  const st = (await db.query('select state from public.tank_matches where id = $1', [g.match.id])).rows[0]?.state;
  ok(st === 'recorded' && (await points(w)).wins === before.wins + 1, `${label} 로 기록 (${st})`);
  ok((await tankCoin()) === 0 && (await coins(w)) === coins0 && JSON.stringify((await matchRow(g.match.id)).coin_owed) === JSON.stringify([w]), `${label}: 간격 때문에 못 준 코인은 coin_owed 에 남는다`);
  await db.query('select public._tank_match_settle_due(20)');
  ok((await tankCoin()) === 0 && JSON.stringify((await matchRow(g.match.id)).coin_owed) === JSON.stringify([w]), `${label}: 간격이 안 지났으면 다음 cron 에서도 기다린다`);
  await ageCoins();
  const plays0 = await points(w);
  await db.query('select public._tank_match_settle_due(20)');
  ok((await tankCoin()) === 1 && (await coins(w)) === coins0 + 1 && JSON.stringify((await matchRow(g.match.id)).coin_owed) === '[]', `${label}: 간격이 지난 뒤 cron 이 밀린 코인을 준다`);
  await ageCoins();
  await db.query('select public._tank_match_settle_due(20)');
  await db.query('select public._tank_match_pay($1, $2)', [g.match.id, w]);
  ok((await tankCoin()) === 1 && (await coins(w)) === coins0 + 1 && JSON.stringify(await points(w)) === JSON.stringify(plays0), `${label}: 두 번 주지 않는다 (코인 · 전적 그대로)`);
}

// ---- 185 전에 앉은 자리(열두빛 · 잠긴 고양이 · 넘친 아이템)도 시작은 된다: 고쳐서 방과 판에 같이 쓴다 ----
{
  const room = (await call(a, 'select (public.create_room($1, $2, $3)).id r', ['main', 'old', seat(a, 'tiger')])).ok;
  await call(b, 'select (public.join_room($1, $2)).id r', [room, seat(b, 'random')]);
  const pl = (await db.query('select players from public.rooms where id = $1', [room])).rows[0].players as Row[];
  const old = pl.map((p) =>
    p.id === a ? { ...p, tank: 'zodiac', items: ['double', 'double', 'power', 'nuke'] } : { ...p, tank: 'cat', items: ['power', 'power', 'power', 'repair'], ready: true },
  );
  await db.query('update public.rooms set players = $2 where id = $1', [room, JSON.stringify(old)]);
  const s0 = await call(a, 'select row_to_json(public.start_game($1, $2, $3)) r', [room, a, 1]);
  ok(!s0.error, `예전 자리도 시작된다 ${s0.error ?? ''}`);
  const rp = (await db.query('select players from public.rooms where id = $1', [room])).rows[0].players as Row[];
  const mp = (await db.query('select players from public.tank_matches where room_id = $1', [room])).rows[0]?.players as Row[];
  const pa = rp.find((p) => p.id === a)!;
  const pb = rp.find((p) => p.id === b)!;
  // SQL _tank_clean_seat = TS cleanItems (replay.ts)
  ok(pa.tank === 'random' && JSON.stringify(pa.items) === JSON.stringify(cleanItems(['double', 'double', 'power', 'nuke'])), `열두빛 → 랜덤, 아이템 1,000 안으로 ${JSON.stringify(pa)}`);
  ok(pb.tank === 'random' && JSON.stringify(pb.items) === JSON.stringify(cleanItems(['power', 'power', 'power', 'repair'])), `잠긴 고양이 → 랜덤, 3칸 ${JSON.stringify(pb)}`);
  ok(JSON.stringify(mp) === JSON.stringify(rp), '방 자리 = 다시 돌릴 판 자리');
  ok(pb.ready === true && pa.team !== undefined, '다른 칸(레디 · 팀)은 그대로');
}

// ---- 판 3: 결과가 어긋나면 기록하지 않는다 ----
await ageCoins();
const g3 = await openGame(a, b);
await backdate(g3.match.id);
const pa = (await points(a)).wins + (await points(a)).losses;
const dis3 = [await disputes(a), await disputes(b)];
const ok3a = await svc(REPORT, [g3.match.id, a, teamOf(a, g3.room), 30, null]);
const ok3b = await svc(REPORT, [g3.match.id, b, teamOf(b, g3.room), 30, null]);
ok(ok3a.ok?.pending === true && ok3b.ok?.disputed === true, `서로 이겼다고 보냄 → disputed ${JSON.stringify([ok3a.ok, ok3b.ok])}`);
ok((await points(a)).wins + (await points(a)).losses === pa, '어긋난 판은 승패 없음');
ok((await disputes(a)) === dis3[0] + 1 && (await disputes(b)) === dis3[1] + 1, '어긋난 판은 두 사람 모두 한 번 센다');
ok((await svc(REPORT, [g3.match.id, a, 3, 30, null])).error?.includes('bad result') === true, '없는 팀');

// ---- 판 4: 한 사람이 결과를 바꿔 보내면 disputed ----
const g4 = await openGame(a, b);
await backdate(g4.match.id);
const ta = teamOf(a, g4.room);
await svc(REPORT, [g4.match.id, a, ta, 30, null]);
const r4 = await svc(REPORT, [g4.match.id, a, 1 - ta, 30, null]);
ok(r4.ok?.disputed === true, '처음과 다른 결과 → disputed');
ok((await disputes(a)) === dis3[0] + 2 && (await disputes(b)) === dis3[1] + 1, '혼자 말을 바꾼 판은 그 사람만 센다');

// ---- 백발백중 방 (온라인) ----
await ageCoins();
const g5 = await openGame(a, b, 'target');
ok(g5.match.practice === true, '백발백중 방');
await backdate(g5.match.id);
const p5 = playRoom(g5.room, 5);
const ia = (g5.room.players as Row[]).findIndex((p) => p.id === a);
const r5 = await finishMatch(a, g5.room.id, g5.room.game_no, p5.log);
ok(r5.ok?.score === p5.match.tanks[ia].damageDealt && r5.ok.best >= r5.ok.score, `방 백발백중 점수 = 다시 돌린 내 점수 ${JSON.stringify(r5.ok)}`);
const t5 = (await db.query('select best, plays from public.target_scores where user_id = $1', [a])).rows[0] as Row;
const r5b = await finishMatch(a, g5.room.id, g5.room.game_no, p5.log);
const t5b = (await db.query('select best, plays from public.target_scores where user_id = $1', [a])).rows[0] as Row;
ok(r5b.ok?.recorded === true && t5b.plays === t5.plays, '두 번 보내도 한 판');

// ---- 혼자 백발백중 ----
await ageCoins();
ok((await call(null, 'select public.tank_target_start(1) r')).error !== undefined, '로그인 안 하면 못 시작');
ok((await call(c, 'select public.tank_target_start(3) r')).error?.includes('bad players') === true, '사람 수 1 · 2');
const tr = (await call(c, 'select public.tank_target_start(1) r')).ok;
ok(typeof tr?.id === 'string' && Number(tr.seed) > 0, `백발백중 시작 ${JSON.stringify(tr)}`);
const tp = botPlay(targetSetups(1), 'target', Number(tr.seed), {}, 77);
const tv = replayTarget(Number(tr.seed), 1, tp.log);
ok(tv.done && tv.score === tp.match.tanks[0].damageDealt, `다시 돌린 점수 ${tv.score}`);
const TF = 'select public.tank_target_finish_verified($1, $2, $3, $4) r';
ok((await call(c, TF, [c, tr.id, 2500, 5])).error?.includes('permission') === true, '사용자는 finish_verified 를 못 부름');
ok((await svc(TF, [c, tr.id, tv.score, tv.turns])).error?.includes('too fast') === true, '너무 빨리 끝냄');
await db.query(`update public.tank_target_runs set started_at = now() - interval '1 minute' where id = $1`, [tr.id]);
ok((await svc(TF, [a, tr.id, tv.score, tv.turns])).error?.includes('no run') === true, '남의 판');
ok((await svc(TF, [c, tr.id, 9999, tv.turns])).error?.includes('bad result') === true, '점수 상한');
const tf = await svc(TF, [c, tr.id, tv.score, tv.turns]);
ok(tf.ok?.score === tv.score && tf.ok.best === tv.score && tf.ok.plays === 1, `기록 ${JSON.stringify(tf.ok)}`);
// 화면에서 뺀 백발백중(game 'target')은 해피코인을 주지 않는다 (20261217031117_coin_economy_limits.sql, 지금 정의 20261224234105_sec_coin_lock.sql _grant_sia_coin). 고양이 조건의 판 수는 그대로 센다
ok((await coins(c)) === 0 && (await plays(c)) === 1, `백발백중은 해피코인 없음 · 판 수는 센다 ${JSON.stringify([await coins(c), await plays(c)])}`);
ok((await svc(TF, [c, tr.id, tv.score, tv.turns])).error?.includes('already finished') === true, '한 판에 한 번');
ok((await call(c, 'select count(*) r from public.tank_target_runs')).error?.includes('permission') === true, 'tank_target_runs 직접 못 읽음');
const two = (await call(c, 'select public.tank_target_start(2) r')).ok;
const tp2 = botPlay(targetSetups(2), 'target', Number(two.seed), {}, 78);
ok(replayTarget(Number(two.seed), 2, tp2.log).score === tp2.match.tanks[0].damageDealt, '둘이서 백발백중도 같은 점수');

// ---- AI 1:1 (187) ----
await ageCoins();
const d = await signUp('tankd');
const AS = 'select public.tank_ai_start($1, $2, $3, $4, $5, $6, $7) r';
ok((await call(d, AS, ['normal', 'zodiac', [], 'random', 'random', 'normal', true])).error?.includes('locked character') === true, 'AI 판: 열두빛 못 고름');
ok((await call(d, AS, ['normal', 'tiger', ['double', 'double', 'double'], 'random', 'random', 'normal', true])).error?.includes('bad items') === true, 'AI 판: 아이템 값');
ok((await call(d, AS, ['easy', 'tiger', [], 'random', 'random', 'normal', true])).error?.includes('bad difficulty') === true, 'AI 판: 쉬움은 반영 안 함');
ok((await call(d, AS, ['normal', 'tiger', [], 'zodiac', 'random', 'normal', true])).error?.includes('bad tank') === true, 'AI 판: AI 탱크');
ok((await call(d, AS, ['normal', 'tiger', [], 'random', 'target', 'normal', true])).error?.includes('bad map') === true, 'AI 판: 백발백중 맵');
/**
 * AI 판을 열고 봇으로 끝까지 둔다. 씨앗은 서버가 정하므로 가끔 무승부이거나 AI 턴이 두 번 안에 끝나는데,
 * 아래 검사(고친 AI 턴 거절 · 2턴씩 나눠 확인 · 승패 기록)는 승패가 갈리고 AI 가 세 번 넘게 쏜 판이어야 한다 → 그런 판이 나올 때까지 다시 연다
 * (버린 판은 20초 전 tank_ai_forfeit 로 지운다 — 하루 판 수 · 해피코인에 남지 않는다).
 */
async function openAi() {
  for (let i = 0; ; i++) {
    const st = (await call(d, AS, ['normal', 'tiger', ['repair', 'power'], 'random', 'random', 'normal', true])).ok;
    const row = (await db.query('select * from public.ai_matches where id = $1', [st.id])).rows[0] as Row;
    const g6: AiGame = { seed: Number(row.seed), difficulty: 'normal', tank: 'tiger', items: ['repair', 'power'], oppTank: 'random', map: 'random', wind: 'normal', sudden: true, admin: false };
    const ag = aiGame(g6);
    const p6 = botPlay(ag.setups, ag.mapId, g6.seed, ag.options, 6, 400, new Rng(g6.seed ^ AI_RNG_SALT));
    const decided = p6.match.over && (p6.match.winner === 0 || p6.match.winner === 1) && p6.log.filter((r) => r.ai && r.input).length > 2;
    if (decided || i >= 20) return { st, row, g6, p6 };
    await call(d, 'select public.tank_ai_forfeit($1) r', [st.id]);
  }
}
const { st, row, g6, p6 } = await openAi();
ok(typeof st?.id === 'string' && Number.isInteger(Number(st.seed)) && st.min_sec === 20 && st.rules === TANK_RULES, `AI 판 시작 ${JSON.stringify(st)}`);
/** tank-finish mode 'ai' 가 하는 일 (판 읽기 → AI 턴 budget 개씩 다시 돌리기 → 진행 저장 / 마감) */
async function finishAi(user: string, id: string, log: TurnLog[], budget = 3): Promise<{ ok?: any; error?: string; calls: number }> {
  for (let calls = 1; calls < 100; calls++) {
    const m = (await db.query('select * from public.ai_matches where id = $1', [id])).rows[0] as Row | undefined;
    if (!m || m.user_id !== user || m.seed === null) return { error: 'no match', calls };
    if (m.finished_at) return { error: 'already finished', calls };
    const g: AiGame = { seed: Number(m.seed), difficulty: m.setup.difficulty, tank: m.setup.tank, items: m.setup.items, oppTank: m.setup.opp_tank, map: m.setup.map, wind: m.setup.wind, sudden: m.setup.sudden, admin: m.setup.admin };
    let v;
    try {
      v = await replayAi(g, log, (m.progress ?? null) as AiProgress | null, budget);
    } catch (e) {
      return { error: (e as Error).message, calls };
    }
    if (!v.done) {
      const pr = await svc('select public.tank_ai_progress_verified($1, $2, $3, $4) r', [user, id, m.progress?.turns ?? 0, v.progress]);
      if (pr.error || pr.ok !== true) return { error: `progress ${pr.error ?? pr.ok}`, calls };
      continue;
    }
    if (v.winner === null) return { error: 'not finished', calls };
    return { ...(await svc('select public.ai_match_finish_verified($1, $2, $3) r', [user, id, v.winner === -1 ? null : v.winner === 0])), calls };
  }
  return { error: 'too many', calls: 100 };
}
ok(row.setup.admin === false && row.setup.opp_tank === 'random' && row.seed === st.seed, '판 설정이 남는다');
ok(p6.match.over && g6.seed === Number(st.seed), `AI 판 끝 (${p6.log.length}턴, 이긴 팀 ${p6.match.winner})`);
// 187 은 탱크 판을 'use tank-finish' 로 거절하고, 188 은 ai_match_finish 자체를 사용자에게서 거둔다 — 어느 쪽이든 거절
{ const e = (await call(d, 'select public.ai_match_finish($1, true) r', [st.id])).error ?? '';
  ok(e.includes('use tank-finish') || e.includes('permission'), '기기가 보낸 승패는 안 받는다'); }
ok((await call(d, 'select public.ai_match_draw($1) r', [st.id])).error?.includes('permission') === true, 'ai_match_draw 닫힘');
ok((await call(d, 'select public.ai_match_finish_verified($1, $2, true) r', [d, st.id])).error?.includes('permission') === true, '사용자는 finish_verified 를 못 부름');
ok((await call(d, 'select public.tank_ai_progress_verified($1, $2, 0, $3) r', [d, st.id, { turns: 99 }])).error?.includes('permission') === true, '사용자는 progress 를 못 씀');
const cheat = structuredClone(p6.log);
const ai6 = cheat.findIndex((r) => r.ai && r.input);
cheat[ai6].input!.power = Math.max(5, cheat[ai6].input!.power - 30);
ok((await finishAi(d, st.id, cheat)).error === 'bad ai turn', 'AI 가 빗나가게 고친 기록은 거절');
ok((await finishAi(d, st.id, p6.log)).error?.includes('too early') === true, '20초 안에 끝난 판');
await db.query(`update public.ai_matches set started_at = now() - interval '2 minutes', progress = null where id = $1`, [st.id]);
const before6 = await points(d);
const f6 = await finishAi(d, st.id, p6.log, 2);
const won6 = p6.match.winner === 0;
ok(f6.ok?.status === 'done' && f6.ok.counted === true && f6.calls > 1, `나눠서 확인 → 기록 ${JSON.stringify(f6)}`);
const after6 = await points(d);
ok(after6.wins - before6.wins === (won6 ? 1 : 0) && after6.losses - before6.losses === (won6 ? 0 : 1), '다시 돌린 승패');
ok((await coins(d)) === 1 && (await plays(d)) === 1, 'AI 판 해피코인 · 판 수');
ok((await finishAi(d, st.id, p6.log)).error === 'already finished', '한 판에 한 번');
// 무승부: 기록 없이 마감
await ageCoins();
const st7 = (await call(d, AS, ['hard', 'random', [], 'dog', 'ledge', 'fast', false])).ok;
const r7 = await svc('select public.ai_match_finish_verified($1, $2, null) r', [d, st7.id]);
ok(r7.ok?.status === 'draw' && (await points(d)).losses === after6.losses && (await points(d)).wins === after6.wins, '무승부는 기록 없이');
// 나가기: 최소 시간 전이면 지우고, 지났으면 패배 (해피코인 없음)
const st8 = (await call(d, AS, ['normal', 'tiger', [], 'random', 'random', 'normal', true])).ok;
ok((await call(d, 'select public.tank_ai_forfeit($1) r', [st8.id])).ok?.status === 'cancelled', '20초 전 나가기 → 지움');
const st9 = (await call(d, AS, ['normal', 'tiger', [], 'random', 'random', 'normal', true])).ok;
await db.query(`update public.ai_matches set started_at = now() - interval '1 minute' where id = $1`, [st9.id]);
const coins9 = await coins(d);
const f9 = (await call(d, 'select public.tank_ai_forfeit($1) r', [st9.id])).ok;
ok(f9?.status === 'lost' && f9.losses === after6.losses + 1 && (await coins(d)) === coins9, `20초 뒤 나가기 → 패배 ${JSON.stringify(f9)}`);
ok((await call(c, 'select public.tank_ai_forfeit($1) r', [st9.id])).ok?.status === 'none', '남의 판은 못 건드림');
// 배구 ai_match_finish 는 그대로
ok((await call(d, `select public.ai_match_start('volleyball', 'normal', 'tiger') r`)).error?.includes('permission') === true, 'ai_match_start 직접 못 부름 (래퍼만)');
const v1 = (await call(d, `select public.volleyball_ai_start('tiger') r`)).ok;
await db.query(`update public.ai_matches set started_at = now() - interval '1 minute' where id = $1`, [v1.id]);
// 188 부터 배구 AI 판도 volleyball-finish → ai_match_finish_verified 로만 기록된다 (같은 도우미를 같이 씀)
const vf = await svc('select public.ai_match_finish_verified($1, $2, true) r', [d, v1.id]);
ok(vf.ok?.status === 'done', `배구 AI 판도 같은 도우미로 기록 ${JSON.stringify(vf)}`);
ok((await svc('select public.ai_match_finish_verified($1, $2, null) r', [d, v1.id])).error !== undefined, '배구 무승부 없음 / 끝난 판');

// ================= 빠른 대전 · 실력 점수 (20261225172149_tank_quick.sql) =================
{
  const QK = 'select public.tank_quick($1, $2, $3) r';
  const SEAT = 'select to_jsonb(public.tank_quick_seat($1, $2)) r';
  const START = 'select to_jsonb(public.start_game($1, $2, $3)) r';
  const MYROOM = 'select public.tank_quick_room() r';
  const STATUS = 'select public.tank_match_status($1, $2) r';
  /** 저마다 그 판이 지금 어떻게 됐다고 듣나 (비웠다 돌아온 기기가 묻는다) */
  const told = async (room: Row, ...us: string[]) => {
    const out: string[] = [];
    for (const u of us) {
      const s = await call(u, STATUS, [room.id, room.game_no]);
      out.push(s.error ?? s.ok);
    }
    return out.join(' ');
  };
  /** 기기의 판본 (net/room.ts CLIENT_VERSION — 서버는 같은 값끼리만 짝짓는다) */
  const VER = 6;
  const qa = await signUp('tqka');
  const qb = await signUp('tqkb');
  const qc = await signUp('tqkc');
  const seek = (u: string | null, how: string | null = null, drop: string | null = null, ver = VER) => call(u, QK, [ver, how, drop]);
  const rate = async (u: string) => (await db.query('select rating, rated_wins, rated_losses, wins, losses from public.player_points where user_id = $1', [u])).rows[0] as Row | undefined;
  const seekRow = async (u: string) => (await db.query(`select * from public.quick_seeks where game = 'tank' and user_id = $1`, [u])).rows[0] as Row | undefined;
  const roomRow = async (id: string) => (await db.query('select * from public.rooms where id = $1', [id])).rows[0] as Row | undefined;
  const clearSeeks = () => db.query(`delete from public.quick_seeks where game = 'tank'`);
  const closeRoom = async (id: string) => { await db.query('delete from public.rooms where id = $1', [id]); };
  const seatOf = (room: Row, u: string) => (room.players as Row[]).find((p) => p.id === u)!;
  const same = (x: unknown, y: unknown) => JSON.stringify(x) === JSON.stringify(y);

  /** 두 사람을 짝짓는다 (점수 차가 커도 만나게: 먼저 온 사람이 1분 기다린 것으로) → 뒤에 온 사람이 받은 답 */
  async function pairUp(u1: string, u2: string): Promise<Row> {
    await clearSeeks();
    await seek(u1);
    await db.query(`update public.quick_seeks set since = since - interval '60 seconds' where game = 'tank' and user_id = $1`, [u1]);
    const p = (await seek(u2)).ok as Row;
    if (p?.state !== 'pair' || p.peer !== u1) throw new Error(`짝이 안 됐다 ${JSON.stringify(p)}`);
    return p;
  }
  /** 짝 → 두 사람이 앉는다 → starter 가 시작한다 → (방 줄, 판 줄 — 5분 지난 것으로) */
  async function quickGame(u1: string, u2: string, starter = u2): Promise<{ room: Row; match: Row; code: string }> {
    const p = await pairUp(u1, u2);
    for (const u of [u1, u2]) {
      const s = await call(u, SEAT, [p.code, 'random']);
      if (s.error) throw new Error(`앉지 못했다 ${s.error}`);
    }
    const roomId = (await db.query('select id from public.rooms where quick_code = $1', [p.code])).rows[0].id as string;
    const s = await call(starter, START, [roomId, starter, 1]);
    if (s.error) throw new Error(`시작하지 못했다 ${s.error}`);
    const match = (await db.query('select * from public.tank_matches where room_id = $1', [roomId])).rows[0] as Row;
    await backdate(match.id);
    return { room: s.ok, match, code: p.code };
  }
  /** 승패가 갈린 봇 판이 나올 때까지 빠른 대전 판을 연다 (버리는 판은 흔적 없이 지운다) */
  async function quickDecided(u1: string, u2: string, botSeed: number) {
    for (let i = 0; i < 20; i++) {
      const g = await quickGame(u1, u2);
      const play = playRoom(g.room, botSeed);
      if (play.match.over && (play.match.winner === 0 || play.match.winner === 1)) return { ...g, play };
      await db.query('delete from public.tank_matches where id = $1', [g.match.id]);
      await closeRoom(g.room.id);
    }
    throw new Error('승패가 갈린 빠른 대전 봇 판이 나오지 않는다');
  }
  /** winner 가 이긴 것으로 두 사람이 보고한다 (진 사람 먼저 → 바로 기록) → [진 사람이 받은 답, 이긴 사람이 받은 답] */
  async function settleQuick(g: { room: Row; match: Row }, winner: string): Promise<[Row, Row]> {
    const wt = seatOf(g.room, winner).team as number;
    const loser = (g.room.players as Row[]).find((p) => p.id !== winner)!.id as string;
    await ageCoins();
    const r1 = await svc(REPORT, [g.match.id, loser, wt, 30, null]);
    await ageCoins();
    const r2 = await svc(REPORT, [g.match.id, winner, wt, 30, null]);
    if (r1.error || r2.error) throw new Error(`보고하지 못했다 ${r1.error ?? r2.error}`);
    return [r1.ok as Row, r2.ok as Row];
  }

  // ---- 권한 · 인자 ----
  ok((await seek(null)).error?.includes('permission') === true, '로그인 없이 tank_quick 못 부름');
  ok((await call(null, SEAT, ['abcd12', 'tiger'])).error?.includes('permission') === true, '로그인 없이 tank_quick_seat 못 부름');
  ok((await call(null, MYROOM)).error?.includes('permission') === true, '로그인 없이 tank_quick_room 못 부름');
  ok((await seek(qa, 'pause')).error?.includes('bad game') === true && (await seek(qa, null, null, 0)).error?.includes('bad game') === true
    && (await seek(qa, null, 'AB')).error?.includes('bad game') === true, 'tank_quick 인자 검사 (모르는 how · 판본 0 · 방 코드 모양)');
  ok((await call(qa, SEAT, ['AB', 'tiger'])).error?.includes('bad game') === true, 'tank_quick_seat 방 코드 모양');
  for (const fn of [`_tank_quick_live('${qa}')`, `_tank_rate('${qa}')`]) {
    ok((await call(qa, `select public.${fn} r`)).error?.includes('permission') === true, `${fn} 직접 못 부름`);
  }
  ok((await call(qa, 'select count(*) r from public.quick_seeks')).error?.includes('permission') === true, 'quick_seeks 직접 못 읽음');
  ok((await call(qa, MYROOM)).ok === null, '하고 있는 판이 없으면 tank_quick_room 은 null');
  ok((await call(null, STATUS, ['00000000-0000-4000-8000-000000000000', 1])).error?.includes('permission') === true
    && (await call(qa, STATUS, ['00000000-0000-4000-8000-000000000000', 1])).ok === 'none', 'tank_match_status: 로그인 없이 못 부름 · 없는 판은 none');
  ok((await db.query(`select public._tank_const('client') n`)).rows[0].n === VER, '_tank_const(client) = 기기의 판본');
  for (const v of [VER - 1, VER + 1]) {
    ok((await seek(qa, null, null, v)).error?.includes('old rules') === true && (await seekRow(qa)) === undefined
      && (await seek(qa, 'stop', null, v)).ok?.state === 'none' && (await seek(qa, 'rest', null, v)).ok?.state === 'none', `다른 판본(${v})은 찾지 못한다 (줄도 없다) · 그만 찾기 · 쉬기는 된다`);
  }

  // ---- 상대가 모르는 점수 판을 만들지 못한다 (짝이 된 뒤 사라진 사람 · 열자마자 닫은 방) ----
  {
    const ga = await signUp('tqga');
    const gb = await signUp('tqgb');
    const p = await pairUp(ga, gb);
    for (const u of [ga, gb]) await call(u, SEAT, [p.code, 'random']);
    const id = (await db.query('select id from public.rooms where quick_code = $1', [p.code])).rows[0].id as string;
    const ago = (u: string, col: 'touched_at' | 'paired_at', sec: number) =>
      db.query(`update public.quick_seeks set ${col} = clock_timestamp() - make_interval(secs => ${sec}) where game = 'tank' and user_id = $1`, [u]);
    const games = async () => (await db.query('select count(*)::int n from public.tank_matches where room_id = $1', [id])).rows[0].n as number;
    /** 시작이 거절되고 방 · 짝 · 판이 그대로인가 */
    const shut = async () => (await call(gb, START, [id, gb, 1])).error?.includes('no pair') === true
      && (await roomRow(id))?.status === 'waiting' && (await seekRow(gb))?.peer === ga && (await seekRow(gb))?.opened_at === null && (await games()) === 0;
    await ago(ga, 'touched_at', 9);
    ok(await shut(), '8초 넘게 부르지 않은 상대와는 열리지 않는다 (방 · 짝은 그대로 · 판 줄 없음)');
    await seek(ga);
    for (const u of [ga, gb]) await ago(u, 'paired_at', 21);
    ok(await shut(), '짝이 된 지 20초가 지났으면 방금 부른 상대와도 열리지 않는다');
    for (const u of [ga, gb]) await ago(u, 'paired_at', 15);
    await ago(ga, 'touched_at', 5);
    const s = await call(gb, START, [id, gb, 1]);
    ok(!s.error && (s.ok as Row).status === 'playing' && (await games()) === 1, `5초 전에 부른 상대와는 열린다 ${s.error ?? ''}`);
    // 연 사람이 바로 방을 닫는다 (남는 사람 없음 · 저 혼자) → 상대는 그래도 판이 있다는 답을 받는다
    const END = 'select public.end_game($1, $2, $3, $4) r';
    const known = async () => (await roomRow(id))?.status === 'playing' && (await roomRow(id))?.players.length === 2
      && (await seek(ga)).ok?.state === 'play' && (await call(ga, MYROOM)).ok?.id === id;
    const ends: (string | undefined)[] = [];
    for (const present of [[], [gb]]) ends.push((await call(gb, END, [id, 1, present, null])).error);
    ok(ends.every((e) => e === undefined) && (await known()) && (await call(gb, MYROOM)).ok === null,
      `판을 연 사람이 바로 방을 닫아도 상대의 찾기 · 새로고침은 play (닫은 사람에게만 더 알리지 않는다) ${JSON.stringify(ends)}`);
    const m = (await db.query('select * from public.tank_matches where room_id = $1', [id])).rows[0] as Row;
    await backdate(m.id);
    const claim = await svc(REPORT, [m.id, gb, seatOf(s.ok as Row, gb).team, 30, null]);
    await call(gb, END, [id, 1, [gb], null]);
    ok(claim.ok?.pending === true && (await known()), '이겼다고 보낸 뒤에 닫아도 상대는 판이 있다는 답을 받는다');
    ok((await call(qa, END, [id, 1, [], null])).error?.includes('not in room') === true && (await known()), '판에 없는 사람은 end_game 을 부를 수 없다');
    // 둘 다 끝냈으면 방이 지워진다: 서버가 결과를 받지 않은 판(너무 짧은 판)도 새로고침이 끝난 판으로 되돌리지 않는다. 판 줄은 남아 결과를 받는다
    await call(ga, END, [id, 1, [ga, gb], null]);
    ok((await roomRow(id)) === undefined && (await call(ga, MYROOM)).ok === null && (await games()) === 1 && stateOf(await matchRow(m.id)) === 'open', '둘 다 끝냈으면 방이 지워진다 (판 줄은 남는다)');
    ok((await call(ga, SEAT, [p.code, 'tiger'])).error?.includes('no pair') === true && (await games()) === 1, '방이 지워진 뒤에도 그 짝으로 다시 앉을 수 없다');
    await db.query('delete from public.tank_matches where room_id = $1', [id]);
    await closeRoom(id);
    await clearSeeks();
  }

  // ---- 짝 → 자리 → 시작 ----
  const w0 = (await seek(qa)).ok as Row;
  ok(w0?.state === 'wait' && w0.mine === RATING_START, `혼자면 기다린다 · 처음 점수 ${JSON.stringify(w0)}`);
  const pb = (await seek(qb)).ok as Row;
  ok(pb?.state === 'pair' && pb.fresh === true && /^q[0-9a-f]{20}$/.test(pb.code) && pb.peer === qa && pb.name === 'tqka' && pb.rating === RATING_START
    && (pb.seat === 0 || pb.seat === 1) && pb.opened === false && pb.mine === RATING_START, `둘이면 짝이 된다 ${JSON.stringify(pb)}`);
  const pa = (await seek(qa)).ok as Row;
  ok(pa?.state === 'pair' && pa.code === pb.code && pa.peer === qb && pa.seat === 1 - pb.seat && pa.name === 'tqkb', `먼저 온 사람도 같은 방 · 다른 자리 ${JSON.stringify(pa)}`);
  ok((await db.query('select count(*)::int n from public.rooms where quick_code is not null')).rows[0].n === 0, '짝이 됐을 뿐 방은 아직 없다');
  ok((await call(qa, SEAT, ['q00000000000000000000', 'tiger'])).error?.includes('no pair') === true, '다른 방 코드에는 못 앉는다');
  ok((await call(qc, SEAT, [pb.code, 'tiger'])).error?.includes('no pair') === true, '짝이 아닌 사람은 못 앉는다');
  const r1 = (await call(qa, SEAT, [pb.code, 'rabbit'])).ok as Row;
  ok(r1?.lobby === '~quick' && r1.quick_code === pb.code && r1.status === 'waiting' && r1.game_no === 0 && r1.players.length === 1 && r1.players[0].id === qa
    && same(r1.players[0].items, []) && r1.players[0].team === pa.seat && r1.players[0].ready === true,
    `첫 사람이 앉으면 방이 생긴다 ${JSON.stringify(r1)}`);
  // 방 줄은 누구나 읽는다 → 고른 탱크는 시작할 때까지 아무도 못 읽는 줄(quick_seeks.pick)에만 있다
  ok(r1?.players[0].tank === 'random' && (await roomRow(r1.id))?.players[0].tank === 'random' && (await seekRow(qa))?.pick === 'rabbit',
    '고른 탱크는 방에 적히지 않는다 (먼저 앉은 사람의 탱크를 보고 고르지 못하게)');
  ok((await call(qb, 'select pick r from public.quick_seeks')).error?.includes('permission') === true
    && !JSON.stringify((await seek(qb)).ok).includes('rabbit'), '상대는 고른 탱크를 읽을 길이 없다 (줄 직접 읽기 · 찾기의 답)');
  ok(((await call(qa, SEAT, [pb.code, 'tiger'])).ok as Row)?.players.length === 1 && (await seekRow(qa))?.pick === 'rabbit', '두 번 앉아도 한 자리 · 고른 탱크도 그대로');
  ok((await call(qa, START, [r1.id, qa, 1])).error?.includes('no pair') === true, '혼자 앉은 방은 시작되지 않는다');
  ok((await call(qc, 'select (public.join_room($1, $2)).id r', [r1.id, seat(qc, 'tiger')])).error?.includes('room not found') === true
    && (await call(qb, 'select (public.join_room($1, $2)).id r', [r1.id, seat(qb, 'tiger')])).error?.includes('room not found') === true
    && (await roomRow(r1.id))?.players.length === 1, '빠른 대전 방은 join_room 으로 못 들어간다 (짝인 사람도 tank_quick_seat 으로만)');
  const r2 = (await call(qb, SEAT, [pb.code, 'zodiac'])).ok as Row;
  ok(r2?.id === r1.id && r2.players.length === 2 && r2.players[1].id === qb && r2.players[1].team === pb.seat && r2.players[1].name === 'tqkb'
    && (r2.players as Row[]).every((p) => p.tank === 'random') && (await seekRow(qb))?.pick === 'random',
    `둘째 사람이 같은 방에 앉는다 (이름은 서버의 닉네임 · 첫 사람의 탱크는 보이지 않는다 · 바로 못 고르는 탱크는 랜덤으로) ${JSON.stringify(r2?.players)}`);
  ok((await call(qc, SEAT, [pb.code, 'tiger'])).error?.includes('no pair') === true, '두 사람이 앉은 방에도 남은 못 앉는다');
  // 자리 · 방 설정을 바꿔 두어도 시작 때 서버 것으로 덮인다
  await call(qb, 'select public.update_player($1, $2) r', [r1.id, { ...seat(qb, 'dog', ['power'], false), team: pa.seat }]);
  ok(same((await roomRow(r1.id))?.players, r2.players), 'update_player 는 빠른 대전 방에서 아무것도 바꾸지 않는다');
  await call(qa, 'select public.set_room_map($1, $2, $3) r', [r1.id, qa, 'valley']);
  await call(qa, 'select public.set_room_mode($1, $2, $3) r', [r1.id, qa, 'easy']);
  await call(qa, 'select public.set_room_options($1, $2, $3, $4) r', [r1.id, qa, 1, 'fast']);
  await db.query(`update public.rooms set players = jsonb_set(players, '{0,items}', '["power"]'::jsonb) where id = $1`, [r1.id]);
  const pre = (await roomRow(r1.id))!;
  ok(pre.map === 'valley' && pre.mode === 'easy' && pre.wind === 'fast' && Number(pre.speed) === 1, '(방장이 방 설정을 바꿔 두었다)');
  ok((await call(null, START, [r1.id, qb, 1])).error !== undefined && (await call(qc, START, [r1.id, qc, 1])).error?.includes('no pair') === true, '로그인 없이 · 방에 없는 사람은 시작하지 못한다');
  // 둘 중 누구든 시작할 수 있다 (먼저 부른 쪽이 연다). 여기서는 방장(먼저 앉은 사람)이 아닌 쪽이 부른다
  const st = await call(qb, START, [r1.id, qb, 777]);
  const rs = st.ok as Row;
  ok(!st.error && rs.status === 'playing' && rs.game_no === 1 && rs.host_id === qb && rs.map === 'random' && rs.mode === 'normal' && rs.wind === 'normal'
    && Number(rs.speed) === 1.5 && Number(rs.seed) !== 777, `시작: 맵 · 모드 · 바람 · 속도 · 씨앗은 서버가 정한다 ${st.error ?? JSON.stringify({ ...rs, players: undefined })}`);
  ok(seatOf(rs, qa).team === pa.seat && seatOf(rs, qb).team === pb.seat && (rs.players as Row[]).every((p) => p.ready === true && same(p.items, [])),
    `팀 = 서버가 정한 자리 · 아이템 없음 ${JSON.stringify(rs.players)}`);
  ok(seatOf(rs, qa).tank === 'rabbit' && seatOf(rs, qb).tank === 'random' && same((await roomRow(r1.id))?.players, rs.players), '시작하면 두 사람이 고른 탱크가 방에 적힌다');
  const m1 = (await db.query('select * from public.tank_matches where room_id = $1', [r1.id])).rows[0] as Row;
  ok(m1?.quick_at != null && m1.state === 'open' && m1.practice === false && same(m1.players, rs.players) && m1.map === 'random' && m1.mode === 'normal' && m1.rated === null,
    `판 줄에 quick_at 이 적힌다 (= 점수가 걸린 판) ${JSON.stringify({ q: m1?.quick_at, s: m1?.state })}`);
  ok((await call(qa, START, [r1.id, qa, 1])).error?.includes('no pair') === true, '판은 한 번만 열린다');
  ok((await seekRow(qa))?.opened_at != null && (await seekRow(qb))?.opened_at != null, '두 줄에 판을 연 때가 적힌다');

  // ---- 시작된 판은 서버가 알려 준다 (state 'play') — 판 중인 사람은 다른 사람과 짝이 되지 않는다 ----
  const play = (await seek(qa)).ok as Row;
  ok(play?.state === 'play' && play.room?.id === r1.id && play.room.status === 'playing' && play.room.quick_code === pb.code && play.mine === RATING_START, `판 중에 찾으면 play + 방 줄 ${JSON.stringify(play?.state)}`);
  ok((await seekRow(qa))?.opened_at != null && (await seekRow(qa))?.peer === qb, '판 중의 찾기는 줄을 건드리지 않는다');
  ok((await seek(qa, 'rest')).ok?.state === 'play' && (await seekRow(qa))?.peer === qb, '쉬기도 play 로 답한다 (열린 판의 줄은 그대로)');
  ok((await seek(qa, 'stop')).ok?.state === 'play' && (await seekRow(qa)) === undefined && (await seekRow(qb))?.opened_at != null, '그만 찾기가 시작 뒤에 닿았다: play 로 답하고 내 줄만 닫는다 (상대 줄은 그대로)');
  ok((await seek(qc)).ok?.state === 'wait' && (await seek(qa)).ok?.state === 'play' && (await seekRow(qa)) === undefined && (await seek(qc)).ok?.state === 'wait',
    '줄이 없는 판 중인 사람이 찾아도 새 줄이 생기지 않는다 (기다리던 다른 사람과 짝이 되지 않는다)');
  await seek(qc, 'stop');
  ok(((await call(qa, MYROOM)).ok as Row)?.id === r1.id && (await call(qc, MYROOM)).ok === null, 'tank_quick_room: 내가 낀 판의 방 · 남에게는 null');
  // 오래된 판인지는 서버 시각으로 정한다 (기기는 방 줄의 시각을 보지 않는다): 신호가 2분 넘게 없으면 아무도 없는 방이다
  const signal = (sec: number) => db.query('update public.rooms set updated_at = now() - make_interval(secs => $2) where id = $1', [r1.id, sec]);
  await signal(110);
  ok(((await call(qa, MYROOM)).ok as Row)?.id === r1.id && (await seek(qa, 'stop')).ok?.state === 'play', '신호가 2분 안에 있었으면 하고 있는 판이다');
  await signal(121);
  ok((await call(qa, MYROOM)).ok === null && (await seek(qa, 'stop')).ok?.state === 'none', '신호가 2분 넘게 끊긴 방은 (아직 지워지지 않았어도) 하고 있는 판이 아니다');
  await signal(0);
  // 나간 사람(quit_game — gone)에게는 더는 하고 있는 판이 아니다
  await call(qb, 'select public.quit_game($1, $2) r', [r1.id, qb]);
  ok((await call(qb, MYROOM)).ok === null && (await seek(qb, 'stop')).ok?.state === 'none' && ((await call(qa, MYROOM)).ok as Row)?.id === r1.id, '판에서 나간 사람은 play 를 받지 않는다 (남은 사람은 그대로)');
  await db.query('delete from public.tank_matches where id = $1', [m1.id]);
  await closeRoom(r1.id);

  // ---- 봇으로 끝까지 둔 판: tank-finish 처럼 다시 돌려 보고 → 기록 + 점수 ----
  const [up, down] = ratedAfter(RATING_START, RATING_START);
  const g = await quickDecided(qa, qb, 11);
  const wTeam = g.play.match.winner as 0 | 1;
  const winner = (g.room.players as Row[]).find((p) => p.team === wTeam)!.id as string;
  const loser = winner === qa ? qb : qa;
  const c0 = [await coins(winner), await coins(loser)];
  ok((await told(g.room, winner, loser, qc)) === 'open open none' && (await call(winner, STATUS, [g.room.id, g.room.game_no + 1])).ok === 'none', 'tank_match_status: 하고 있는 판은 open · 남의 판과 없는 판은 none');
  await ageCoins();
  const fl = await finishMatch(loser, g.room.id, g.room.game_no, g.play.log);
  ok((await told(g.room, winner, loser, qc)) === 'win lose none', '기록된 판: 아직 보내지 않은 이긴 사람도 win, 진 사람은 lose');
  ok(fl.ok?.recorded === true && fl.ok.quick === true && fl.ok.team === 1 - wTeam && same(fl.ok.rated?.by?.[wTeam], [RATING_START, up]) && same(fl.ok.rated?.by?.[1 - wTeam], [RATING_START, down]),
    `진 사람의 보고 → 바로 기록 + 점수 (팀 순서로 [전, 후]) ${JSON.stringify(fl.ok ?? fl.error)}`);
  ok(!JSON.stringify(fl.ok?.rated ?? null).includes(qa) && !JSON.stringify(fl.ok?.rated ?? null).includes(qb), '점수 결과에 사람 id 는 없다');
  {
    const [rw, rl] = [await rate(winner), await rate(loser)];
    ok(rw?.rating === up && rw.rated_wins === 1 && rw.rated_losses === 0 && rw.wins === 1 && rl?.rating === down && rl.rated_wins === 0 && rl.rated_losses === 1 && rl.losses === 1,
      `실력 점수 ±${up - RATING_START} · 점수 승패 · 전적 ${JSON.stringify([rw, rl])}`);
  }
  ok((await coins(loser)) === c0[1] + 1 && (await coins(winner)) === c0[0], '해피코인은 방 판과 같다: 보고한 사람에게 1개 (점수는 코인을 주지 않는다)');
  ok((await call(loser, MYROOM)).ok === null && ((await call(winner, MYROOM)).ok as Row)?.id === g.room.id, '결과를 보낸 사람은 판에서 풀린다 (아직 안 보낸 사람은 방이 playing 인 동안 그대로)');
  await ageCoins();
  const fw = await finishMatch(winner, g.room.id, g.room.game_no, g.play.log);
  ok(fw.ok?.recorded === true && fw.ok.quick === true && fw.ok.team === wTeam && same(fw.ok.rated, fl.ok?.rated) && (await rate(winner))?.rating === up && (await rate(winner))?.rated_wins === 1
    && (await rate(loser))?.rating === down, '이긴 사람이 늦게 보내도 점수는 한 번');
  // 판이 끝난 방은 다시 시작되지 않는다 (한 판 더가 없다 — 고른 상대와 점수 판을 열 수 없다)
  await call(winner, 'select public.end_game($1, $2, $3, $4) r', [g.room.id, g.room.game_no, [qa, qb], wTeam]);
  ok(same((await roomRow(g.room.id))?.gone, [winner]) && (await call(winner, MYROOM)).ok === null, '판을 끝낸 사람은 나간 것으로 적히고, 하고 있는 판이 아니다');
  ok((await call(winner, START, [g.room.id, winner, 1])).error?.includes('no pair') === true && (await call(loser, SEAT, [g.code, 'tiger'])).error?.includes('no pair') === true,
    '끝난 빠른 대전 방은 다시 시작되지 않고, 다시 앉을 수도 없다');
  await closeRoom(g.room.id);

  // ---- 방에서 한 판은 점수가 없다 ----
  {
    const before = [await rate(qa), await rate(qb)];
    const gr = await openDecided(qa, qb, 12);
    await backdate(gr.match.id);
    const l = teamOf(qa, gr.room) === gr.play.match.winner ? qb : qa;
    await ageCoins();
    const r = await finishMatch(l, gr.room.id, gr.room.game_no, gr.play.log);
    ok(r.ok?.recorded === true && r.ok.quick === false && r.ok.rated === null && gr.match.quick_at === null, `방에서 한 판: 전적은 기록, 점수 없음 ${JSON.stringify(r.ok ?? r.error)}`);
    ok((await told(gr.room, l, l === qa ? qb : qa)) === 'lose win', 'tank_match_status 는 방에서 한 판도 답한다');
    const after = [await rate(qa), await rate(qb)];
    ok(after[0]?.rating === before[0]?.rating && after[1]?.rating === before[1]?.rating && after[0]?.rated_wins === before[0]?.rated_wins && after[1]?.rated_losses === before[1]?.rated_losses
      && (after[0]?.wins ?? 0) + (after[0]?.losses ?? 0) === (before[0]?.wins ?? 0) + (before[0]?.losses ?? 0) + 1, '방 판은 실력 점수 · 점수 승패를 건드리지 않는다 (전적만)');
    await closeRoom(gr.room.id);
  }

  // ---- 이긴 사람만 보낸 판: 전적이 기록될 때 점수도 같이 바뀐다 (상대가 스스로 나갔으면 3분 뒤) ----
  {
    const g2 = await quickGame(qa, qb);
    const [w, l] = [(g2.room.players as Row[])[0].id as string, (g2.room.players as Row[])[1].id as string];
    const wt = seatOf(g2.room, w).team as number;
    const before = [(await rate(w))!, (await rate(l))!];
    await ageCoins();
    const pend = (await svc(REPORT, [g2.match.id, w, wt, 30, null])).ok as Row;
    ok(pend?.pending === true && pend.recorded === false && pend.quick === true && pend.rated === null && pend.team === wt && (await rate(w))?.rating === before[0].rating,
      `이긴 사람만 보냄 → 기다림 · 점수는 그대로 ${JSON.stringify(pend)}`);
    await db.exec(`update public.app_settings set value = 'false'::jsonb where key = 'game_open:tank'`);
    ok((await told(g2.room, w, l, qc)) === 'sent claimed none', '보낸 사람은 sent · 상대의 결과만 와 있는 사람은 claimed (읽기만이라 닫힌 게임에서도 답한다)');
    await db.exec(`update public.app_settings set value = 'true'::jsonb where key = 'game_open:tank'`);
    await call(l, 'select public.tank_quit($1, $2) r', [g2.room.id, l]);
    await db.query(`update public.tank_matches set claim_at = now() - interval '10 minutes' where id = $1`, [g2.match.id]);
    await ageCoins();
    await db.query('select public._tank_match_settle_due(20)');
    const mm = await matchRow(g2.match.id);
    const [aw, al] = ratedAfter(before[0].rating, before[1].rating);
    ok(mm.state === 'recorded' && same(mm.rated?.by?.[wt], [before[0].rating, aw]) && (await rate(w))?.rating === aw && (await rate(l))?.rating === al
      && (await rate(w))?.rated_wins === before[0].rated_wins + 1 && (await rate(l))?.rated_losses === before[1].rated_losses + 1,
      `기다린 판이 기록될 때 점수도 바뀐다 (스스로 나간 사람은 진다) ${JSON.stringify([mm.state, mm.rated])}`);
    // 결과 화면이 같은 보고를 다시 보내면 (다시 묻기) 기록된 점수가 실려 온다
    const again = (await svc(REPORT, [g2.match.id, w, wt, 30, null])).ok as Row;
    ok(again?.recorded === true && again.pending === false && same(again.rated, mm.rated) && (await rate(w))?.rating === aw, `같은 보고를 다시 보내면 기록된 점수를 답한다 (두 번 매기지 않는다) ${JSON.stringify(again?.rated)}`);
    await closeRoom(g2.room.id);
  }

  // ---- 어긋난 판 · 무승부는 전적처럼 점수도 없다 ----
  {
    const before = [await rate(qa), await rate(qb)];
    const g3 = await quickGame(qa, qb);
    await svc(REPORT, [g3.match.id, qa, seatOf(g3.room, qa).team, 30, null]);
    const dis = (await svc(REPORT, [g3.match.id, qb, seatOf(g3.room, qb).team, 30, null])).ok as Row;
    ok((await told(g3.room, qa, qb)) === 'disputed disputed', '어긋난 판은 두 사람에게 disputed');
    ok(dis?.disputed === true && dis.quick === true && dis.rated === null && (await matchRow(g3.match.id)).rated === null, `서로 이겼다고 보낸 빠른 대전 판: 기록 · 점수 없음 ${JSON.stringify(dis)}`);
    await closeRoom(g3.room.id);
    const g4 = await quickGame(qa, qb);
    await svc(REPORT, [g4.match.id, qa, -1, 30, null]);
    const dr = (await svc(REPORT, [g4.match.id, qb, -1, 30, null])).ok as Row;
    ok((await told(g4.room, qa, qb)) === 'draw draw', '무승부는 두 사람에게 draw');
    ok((await matchRow(g4.match.id)).state === 'draw' && dr?.rated === null && dr.quick === true, `무승부: 점수 없음 ${JSON.stringify(dr)}`);
    await closeRoom(g4.room.id);
    ok(same([await rate(qa), await rate(qb)], before), '어긋난 판 · 무승부 뒤에도 점수 · 점수 승패 · 전적은 그대로');
  }

  // ---- 같은 두 사람의 빠른 대전은 하루 RATED_PAIR_DAY(10)판까지만 점수에 들어간다 ----
  {
    const qd = await signUp('tqkd');
    const qe = await signUp('tqke');
    const cap = Number((await db.query(`select (public._rating_const()->>'pairPerDay')::int n`)).rows[0].n);
    ok(cap === RATED_PAIR_DAY, `_rating_const().pairPerDay = rating.ts RATED_PAIR_DAY (${cap})`);
    let rated = 0;
    for (let i = 0; i < cap; i++) {
      const gi = await quickGame(qd, qe);
      // 번갈아 이겨 두 점수가 가깝게 남는다
      const [ri] = await settleQuick(gi, i % 2 ? qd : qe);
      if (ri?.rated?.by) rated++;
      await closeRoom(gi.room.id);
    }
    ok(rated === cap, `처음 ${cap}판은 점수에 들어간다 (${rated})`);
    // 열 판이 모두 '오늘' 것이 되게 (자정을 걸쳐 돌아도 같은 결과)
    await db.query(`update public.tank_matches set rated_at = now() where quick_at is not null and rated ? 'by' and players @> $1::jsonb`, [JSON.stringify([{ id: qd }])]);
    const before = [(await rate(qd))!, (await rate(qe))!];
    const g11 = await quickGame(qd, qe);
    const [r11] = await settleQuick(g11, qd);
    const after = [(await rate(qd))!, (await rate(qe))!];
    ok(r11?.recorded === true && r11.rated?.skip === 'pair' && after[0].rating === before[0].rating && after[1].rating === before[1].rating
      && after[0].rated_wins === before[0].rated_wins && after[0].wins === before[0].wins + 1 && after[1].losses === before[1].losses + 1,
      `${cap + 1}번째 판: 전적은 기록, 점수는 그대로 (rated.skip = pair) ${JSON.stringify(r11?.rated)}`);
    await closeRoom(g11.room.id);
    const gx = await quickGame(qd, qa);
    const [rx] = await settleQuick(gx, qa);
    ok(!!rx?.rated?.by, `다른 상대와의 판은 점수에 들어간다 ${JSON.stringify(rx?.rated)}`);
    await closeRoom(gx.room.id);
  }

  // ---- 그만 찾기 · 쉬기가 먼저면 판은 시작되지 않는다 ----
  {
    const p = await pairUp(qa, qb);
    const ra = (await call(qa, SEAT, [p.code, 'tiger'])).ok as Row;
    await call(qb, SEAT, [p.code, 'tiger']);
    ok((await seek(qa, 'stop')).ok?.state === 'none', '만나는 중에 그만 찾기 (판이 아직 없다 → none)');
    ok((await call(qb, START, [ra.id, qb, 1])).error?.includes('no pair') === true && (await roomRow(ra.id))?.status === 'waiting'
      && (await db.query('select count(*)::int n from public.tank_matches where room_id = $1', [ra.id])).rows[0].n === 0, '짝이 풀린 방은 시작되지 않는다 (판 줄도 없다)');
    ok((await seek(qb)).ok?.state === 'wait', '남은 사람은 이어서 찾는다');
    // 자리는 기존 leave_room 으로 뺀다 — 둘 다 빼면 방이 없어진다
    await call(qa, 'select public.leave_room($1, $2) r', [ra.id, qa]);
    await call(qb, 'select public.leave_room($1, $2) r', [ra.id, qb]);
    ok((await roomRow(ra.id)) === undefined, '두 사람이 자리를 빼면 빠른 대전 방이 없어진다');
    const p2 = await pairUp(qa, qb);
    await call(qa, SEAT, [p2.code, 'tiger']);
    const rr = (await call(qb, SEAT, [p2.code, 'tiger'])).ok as Row;
    ok((await seek(qb, 'rest')).ok?.state === 'none' && (await call(qa, START, [rr.id, qa, 1])).error?.includes('no pair') === true, '만나는 중에 화면을 가린(쉬기) 사람과의 판은 시작되지 않는다');
    await closeRoom(rr.id);
    await clearSeeks();
  }

  // ---- 닫힌 게임: 찾기 · 앉기는 막히고, 그만 찾기 · 쉬기는 된다 ----
  {
    await seek(qa);
    await db.exec(`update public.app_settings set value = 'false'::jsonb where key = 'game_open:tank'`);
    ok((await seek(qb)).error?.includes('game closed') === true, '닫힌 게임에서는 찾지 못한다');
    ok((await call(qa, SEAT, ['abcd12', 'tiger'])).error?.includes('game closed') === true, '닫힌 게임에서는 앉지 못한다');
    ok((await seek(qa, 'rest')).ok?.state === 'none' && (await seek(qa, 'stop')).ok?.state === 'none' && (await seekRow(qa)) === undefined, '닫힌 게임에서도 쉬기 · 그만 찾기는 된다 (줄이 닫힌다)');
    await db.exec(`update public.app_settings set value = 'true'::jsonb where key = 'game_open:tank'`);
  }

  // ---- 실력 점수 랭킹 (tank_rating_ranking): 대전 · 벽바둑과 같은 열, 관리자는 빠진다 ----
  {
    const cols = async (v: string) => ((await db.query('select column_name c from information_schema.columns where table_schema = $1 and table_name = $2 order by ordinal_position', ['public', v])).rows as Row[]).map((r) => r.c).join(',');
    ok((await cols('tank_rating_ranking')) === (await cols('war_rating_ranking')) && (await cols('tank_rating_ranking')) === (await cols('wall_rating_ranking')),
      `랭킹 뷰의 열이 대전 · 벽바둑과 같다 (${await cols('tank_rating_ranking')})`);
    const list = async () => await as(null, 'select user_id, nickname, rating, tier, wins, losses, place, total from public.tank_rating_ranking order by place') as Row[];
    const rows = await list();
    const mine = rows.find((r) => r.user_id === qa);
    const pr = (await rate(qa))!;
    ok(rows.length >= 4 && rows.every((r, i) => (i === 0 || rows[i - 1].rating >= r.rating) && r.total === rows.length && r.place >= 1), `로그인 없이도 읽는다 · 점수 순 (${rows.length}명)`);
    ok(!!mine && mine.rating === pr.rating && mine.wins === pr.rated_wins && mine.losses === pr.rated_losses && mine.nickname === 'tqka' && mine.tier === tierOf(pr.rating).name,
      `내 줄: 점수 · 점수 승패 · 등급 ${JSON.stringify(mine)}`);
    ok(!rows.some((r) => r.user_id === qc), '점수 판을 한 적 없는 사람은 목록에 없다');
    await db.query('update public.profiles set is_admin = true where id = $1', [qa]);
    const noAdmin = await list();
    ok(!noAdmin.some((r) => r.user_id === qa) && noAdmin.length === rows.length - 1 && noAdmin.every((r) => r.total === rows.length - 1), '관리자는 랭킹에서 빠진다 (순위 · 인원도 다시 센다)');
    await db.query('update public.profiles set is_admin = false where id = $1', [qa]);
  }
  await clearSeeks();
}

// ---------- 방에서 남을 빼기 · 판이 끝난 방 · 랭킹의 예전 이름 (20261227090200_tank_room_league.sql) ----------
{
  const [h, g, s] = [await signUp('roomh'), await signUp('roomg'), await signUp('rooms')];
  const LEAVE = 'select public.leave_room($1, $2) r';
  const END = 'select public.end_game($1, $2, $3, $4) r';
  const TOUCH = 'select public.touch_room($1, $2) r';
  const idsOf = async (id: string) => ((await db.query('select players from public.rooms where id = $1', [id])).rows[0]?.players as Row[] | undefined)?.map((p) => p.id);
  const open = async () => {
    const id = (await call(h, 'select (public.create_room($1, $2, $3)).id r', ['main', 'seen', seat(h, 'tiger')])).ok as string;
    await call(g, 'select (public.join_room($1, $2)).id r', [id, seat(g, 'random')]);
    return id;
  };
  const id = await open();
  await call(g, LEAVE, [id, h]);
  ok((await idsOf(id))?.length === 2, 'leave_room: 막 들어와 아직 신호를 보내지 않은 사람도 빼지 못한다');
  await db.query('delete from public.tank_room_seen where room_id = $1', [id]);
  await call(g, LEAVE, [id, h]);
  ok((await idsOf(id))?.length === 2 && Number((await db.query('select count(*) n from public.tank_room_seen where room_id = $1 and user_id = $2', [id, h])).rows[0].n) === 1, 'leave_room: 신호 기록이 없으면 그때부터 센다');
  for (const u of [h, g]) await call(u, TOUCH, [id, u]);
  ok((await call(g, LEAVE, [id, null])).error?.includes('bad player') === true && (await idsOf(id))?.length === 2, 'leave_room: 빈 이름으로 방이 지워지지 않는다');
  await call(g, LEAVE, [id, h]);
  ok((await idsOf(id))?.length === 2, 'leave_room: 신호가 오는 방장은 빼지 못한다');
  ok((await call(s, LEAVE, [id, h])).error?.includes('not in room') === true, 'leave_room: 방에 없는 사람은 못 부른다');
  await db.query(`update public.tank_room_seen set seen_at = now() - interval '46 seconds' where user_id = $1`, [h]);
  await call(g, LEAVE, [id, h]);
  ok(JSON.stringify(await idsOf(id)) === JSON.stringify([g]), 'leave_room: 신호가 45초 넘게 끊긴 사람은 뺀다');
  await call(h, 'select (public.join_room($1, $2)).id r', [id, seat(h, 'tiger')]);
  await call(g, LEAVE, [id, h]);
  ok((await idsOf(id))?.length === 2, 'leave_room: 다시 들어온 사람은 옛 신호로 빠지지 않는다');
  await call(h, LEAVE, [id, h]);
  await call(g, LEAVE, [id, g]);
  ok((await idsOf(id)) === undefined && Number((await db.query('select count(*) n from public.tank_room_seen where room_id = $1', [id])).rows[0].n) === 0, 'leave_room: 내가 나가는 것은 바로 (빈 방과 신호는 지워진다)');
  // 판이 끝난 방: 방장이 아닌 사람이 부르면 스스로 나간 사람만 빠진다
  for (const [by, want] of [[g, 2], [h, 1]] as const) {
    const r = await open();
    await db.query(`update public.rooms set status = 'playing', game_no = 1 where id = $1`, [r]);
    await call(by, END, [r, 1, [by], null]);
    ok((await idsOf(r))?.length === want, `end_game: ${by === h ? '방장' : '방장이 아닌 사람'}이 혼자 남았다고 하면 ${want}명`);
    await db.query('delete from public.rooms where id = $1', [r]);
  }
  // 한 사람은 대기방 하나
  const r1 = await open();
  const r2 = (await call(h, 'select (public.create_room($1, $2, $3)).id r', ['main', 'one', seat(h, 'tiger')])).ok as string;
  const r3 = (await call(h, 'select (public.create_room($1, $2, $3)).id r', ['main', 'two', seat(h, 'tiger')])).ok as string;
  ok(JSON.stringify(await idsOf(r1)) === JSON.stringify([g]) && (await idsOf(r2)) === undefined && JSON.stringify(await idsOf(r3)) === JSON.stringify([h]), 'create_room: 새 방을 만들면 앉아 있던 대기방에서 나온다 (빈 방은 지워진다)');
  await call(s, TOUCH, [await open(), s]);
  ok(Number((await db.query('select count(*) n from public.tank_room_seen where user_id = $1', [s])).rows[0].n) === 0, 'touch_room: 방에 없는 사람의 신호는 적지 않는다');
  ok((await call(h, 'select count(*) r from public.tank_room_seen')).error?.includes('permission') === true, 'tank_room_seen 직접 못 읽음');
  // 랭킹: 이어받은 기록의 예전 이름은 나가지 않는다
  await db.query(`insert into public.player_points (user_id, legacy_id, points, wins, losses) values ($1, 'oldname1', 1000, 3, 1)
    on conflict (user_id) do update set legacy_id = excluded.legacy_id, wins = 3`, [h]);
  await db.query(`insert into public.player_points (legacy_id, points, wins, losses) values ('oldname2', 1000, 2, 1)`);
  const rank = (await as(null, `select user_id, legacy_id, nickname from public.tank_points_ranking where user_id = '${h}' or legacy_id like 'oldname%'`)) as Row[];
  ok(rank.length === 2 && rank.find((r) => r.user_id === h)?.legacy_id === null && rank.some((r) => r.user_id === null && r.legacy_id === 'oldname2'), `랭킹: 이어받은 사람은 닉네임만 (${JSON.stringify(rank)})`);
  ok((await call(h, 'select legacy_id r from public.player_points limit 1')).error?.includes('permission') === true, 'player_points: 예전 이름 열은 못 읽는다');
  ok((await call(h, 'select legacy_id r from public.target_scores limit 1')).error?.includes('permission') === true, 'target_scores: 예전 이름 열은 못 읽는다');
  ok(Number((await call(h, `select points r from public.player_points where user_id = '${h}'`)).ok) === 1000, 'player_points: 내 점수는 읽는다');
}

for (const fn of [`_tank_match_settle('${a}')`, `_tank_check_player('${a}', 'tiger', '[]')`, `_tank_const('rules')`]) {
  ok((await call(a, `select public.${fn} r`)).error?.includes('permission') === true, `${fn} 직접 못 부름`);
}

console.log(`${checks - fails}/${checks} 통과`);
if (fails) process.exit(1);
