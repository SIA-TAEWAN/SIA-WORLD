/**
 * 185_tank_verify.sql 을 실제 Postgres(PGlite)에서 돌려 본다: 모든 마이그레이션을 차례로 올린 뒤
 * 방 자리 검사(열두빛 · 잠긴 고양이 · 아이템 값) · start_game(서버 씨앗 · tank_matches) · (tank-finish 가 하는 일: 다시 돌리기 →
 * tank_match_report_verified) 진 팀 결과 바로 기록 · 이긴 팀만 보낸 결과 기다리기 · 어긋난 결과 · end_game(승패를 안 올린다) ·
 * 백발백중 tank_target_start → tank_target_finish_verified · 닫힌 submit_target_score · 권한.
 * 187_tank_ai_verify.sql: AI 1:1 tank_ai_start(서버 씨앗 · 판 설정) → (tank-finish: replayAi 를 나눠서 · tank_ai_progress_verified)
 * → ai_match_finish_verified · 무승부 · tank_ai_forfeit · 탱크 판을 받지 않는 ai_match_finish / ai_match_draw · 배구 ai_match_finish 는 그대로.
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

for (const fn of [`_tank_match_settle('${a}')`, `_tank_check_player('${a}', 'tiger', '[]')`, `_tank_const('rules')`]) {
  ok((await call(a, `select public.${fn} r`)).error?.includes('permission') === true, `${fn} 직접 못 부름`);
}

console.log(`${checks - fails}/${checks} 통과`);
if (fails) process.exit(1);
