/**
 * 186_volleyball_verify.sql 을 실제 Postgres(PGlite)에서 돌려 본다: 모든 마이그레이션을 차례로 올린 뒤
 * volleyball_open (방장 정하기 · 너무 잦음 · 잠긴 캐릭터) · volleyball_join · (volleyball-finish 가 하는 일:
 * volleyball_part_verified → decide(다시 돌리기) → volleyball_record_verified) · volleyball_settle · 이탈 · 무효 · 권한.
 * 몫(part)은 tests/play.ts 의 두 기기 가짜 경기에서 만든다.
 *
 *   npm run pgcheck -- <pg 폴더> [마이그레이션 폴더]
 *   <pg 폴더> = @electric-sql/pglite ≥ 0.4 를 설치한 폴더 (npm i @electric-sql/pglite@0.4)
 */
import { readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { play, playAi } from '../tests/play';
import { decide, decideAi } from '../../../supabase/functions/_shared/volleyball/finish.ts';
import { VOLLEY_RULES, checkAiPart, type AiPart, type HostPart, type Part } from '../../../supabase/functions/_shared/volleyball/verify.ts';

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
// ai_match_finish_verified 는 탱크 쪽 187 이 만든다. 이 폴더에 아직 없으면 같은 모양의 대역을 둔다 (ai_match_finish 를 p_user 로)
if (!(await db.query(`select 1 from pg_proc where proname = 'ai_match_finish_verified'`)).rows.length) {
  console.log('ai_match_finish_verified 가 없어 대역을 만든다 (187 이 들어오면 그것을 쓴다)');
  await db.exec(`
    create function public.ai_match_finish_verified(p_user uuid, p_id uuid, p_won boolean) returns jsonb
    language plpgsql security definer set search_path = public as $f$
    declare t timestamptz := clock_timestamp(); m public.ai_matches; age numeric; n int; ok boolean; coin boolean := false; w int := 0; l int := 0;
    begin
      if p_won is null then raise exception 'bad result'; end if;
      select * into m from public.ai_matches where id = p_id;
      if not found or m.user_id <> p_user then raise exception 'no match'; end if;
      perform pg_advisory_xact_lock(hashtext('ai-match:' || p_user::text || ':' || m.game));
      select * into m from public.ai_matches where id = p_id for update;
      if m.finished_at is not null then raise exception 'already finished'; end if;
      age := extract(epoch from (t - m.started_at));
      if age < public._ai_match_const(m.game || '_min_sec') then raise exception 'too early'; end if;
      if age > public._ai_match_const('max_sec') then raise exception 'too late'; end if;
      ok := public._ai_match_close(m, p_won, t);
      n := public._ai_match_today(p_user, m.game);
      if ok then
        coin := public._grant_sia_coin(p_user, m.game, 'ai:' || m.id::text);
        perform public._count_play(p_user, m.game);
      end if;
      select r.wins, r.losses into w, l from public.volleyball_rankings r where r.user_id = p_user;
      return jsonb_build_object('status', 'done', 'counted', ok, 'coin', coin, 'wins', coalesce(w, 0), 'losses', coalesce(l, 0), 'today', n, 'per_day', public._ai_match_const('per_day'));
    end $f$;
    revoke all on function public.ai_match_finish_verified(uuid, uuid, boolean) from public, anon, authenticated;
    grant execute on function public.ai_match_finish_verified(uuid, uuid, boolean) to service_role;
  `);
}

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
const open = (u: string, room: string, opp: string, ch = 'tiger') => call(u, 'select public.volleyball_open($1, $2, $3) r', [room, opp, ch]);
const join2 = (u: string, m: string, ch = 'pig') => call(u, 'select public.volleyball_join($1, $2) r', [m, ch]);
const settle = (u: string, m: string) => call(u, 'select public.volleyball_settle($1) r', [m]);
const rank = async (u: string) => (await db.query('select wins, losses from public.volleyball_rankings where user_id = $1', [u])).rows[0] as Row | undefined ?? { wins: 0, losses: 0 };
/** 진짜 이어받은 방장의 몫 모양: 기록이 이어받은 틱(T)에서 끊긴다 */
const cutAt = (h: HostPart, T: number): HostPart => ({ ...h, take: T, end: T, inp: h.inp.filter((_, i, x) => x[i - (i % 2)] < T), sw: h.sw.filter((_, i, x) => x[i - (i % 2)] < T) });
const disputes = async (u: string) => Number((await db.query(`select n from public.pvp_disputes where user_id = $1 and game = 'volleyball'`, [u])).rows[0]?.n ?? 0);
const matchRow = async (m: string) => (await db.query('select * from public.volleyball_matches where id = $1', [m])).rows[0] as Row;
/** 같은 사람의 판 열기 간격(0.8초)을 넘기도록 그 사람의 판을 과거로 */
const age = (u: string, sec = 30) =>
  db.query(`update public.volleyball_matches set created_at = created_at - make_interval(secs => $2), live_at = live_at - make_interval(secs => $2) where left_user_id = $1 or right_user_id = $1`, [u, sec]);

/** volleyball-finish 가 하는 일 (몫 남기기 → 정하기 → 기록) */
async function finish(user: string, match: string, part: Part): Promise<{ ok?: any; error?: string }> {
  const put = await svc('select public.volleyball_part_verified($1, $2, $3) r', [match, user, part]);
  if (put.error) return put;
  const r = put.ok;
  if (r.status !== 'live') return { ok: r.result };
  const d = decide(Number(r.seed), Number(r.live_ms), r.host_part, r.guest_part, Date.now());
  if (!d) return { ok: { status: 'waiting' } };
  return svc('select public.volleyball_record_verified($1, $2, $3, $4, $5, $6, $7) r', [match, user, d.kind, d.left, d.right, d.winner, d.leaver]);
}
/** 방장 a 가 열고 b 가 들어온 판 → { id, seed } */
async function startMatch(a: string, b: string, room: string): Promise<{ id: string; seed: number }> {
  await age(a);
  await age(b);
  const o = await open(a, room, b);
  if (o.error) throw new Error(`open: ${o.error}`);
  const j = await join2(b, o.ok.match);
  if (j.error) throw new Error(`join: ${j.error}`);
  // 경기 길이만큼 시간이 흐른 것으로 (방장 기록이 흐른 시간보다 길면 무효).
  // 씨앗은 방 이름으로 정해 둔다 (확인이 매번 같은 경기로 돌도록 — 서버가 정한 씨앗을 바꿔 쓰는 것은 이 확인에서만)
  const seed = [...room].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) % 2147483647, 7);
  await db.query(`update public.volleyball_matches set seed = $2, live_at = live_at - interval '10 minutes', created_at = created_at - interval '10 minutes' where id = $1`, [o.ok.match, seed]);
  return { id: o.ok.match, seed };
}

const a = await signUp('volleya');
const b = await signUp('volleyb');
const c = await signUp('volleyc');

// ---- 예전 길은 닫혔다 ----
ok(/permission denied/.test((await call(a, "select public.volleyball_begin('room1', 1, 0, $1, 'tiger') r", [b])).error ?? ''), 'volleyball_begin 못 부름');
ok(/permission denied/.test((await call(a, "select public.volleyball_report(gen_random_uuid(), 3, 0, 'normal') r")).error ?? ''), 'volleyball_report 못 부름');
ok(/permission denied/.test((await call(a, "select public.volleyball_part_verified(gen_random_uuid(), $1, '{}'::jsonb) r", [a])).error ?? ''), '기기는 volleyball_part_verified 못 부름');
ok(/permission denied/.test((await call(a, "select public.volleyball_record_verified(gen_random_uuid(), $1, 'normal', 3, 0, 0, null) r", [a])).error ?? ''), '기기는 volleyball_record_verified 못 부름');
ok(!!(await call(null, "select public.volleyball_open('room1', $1, 'tiger') r", [b])).error, '로그인 안 하면 open 못 부름');

// ---- 판 열기 · 방장 정하기 ----
let o = await open(a, 'room1', b);
ok(!!o.ok?.match && Number.isInteger(o.ok.seed) && o.ok.rules === VOLLEY_RULES && o.ok.no > 0, `a 가 판을 연다 ${JSON.stringify(o)}`);
ok((await open(b, 'room1', a)).error?.includes('opponent hosts') === true, 'a 가 먼저 열었으면 b 는 방장이 아니다 (opponent hosts)');
ok((await open(a, 'room1', b)).error?.includes('too soon') === true, '0.8초 안에 다시 열면 too soon');
ok((await open(a, 'room1', a)).error?.includes('bad opponent') === true, '나 자신과는 못 연다');
ok((await open(a, 'room1', b, 'nope')).error !== undefined, '없는 캐릭터는 거절');
ok((await join2(c, o.ok.match)).error?.includes('no match') === true, '지목받지 않은 사람은 들어갈 수 없다');
ok((await join2(a, o.ok.match)).error?.includes('no match') === true, '방장은 자기 판에 상대로 들어갈 수 없다');
ok((await finish(a, o.ok.match, { v: 1, side: 0, end: 10, inp: [], sw: [], pk: [] } as Part)).error?.includes('not live') === true, '상대가 들어오기 전에는 몫을 받지 않는다');
let j = await join2(b, o.ok.match);
ok(j.ok?.seed === o.ok.seed && j.ok.no === o.ok.no, `b 가 들어간다 (같은 씨앗) ${JSON.stringify(j)}`);
ok(JSON.stringify((await join2(b, o.ok.match)).ok) === JSON.stringify(j.ok), '다시 들어가도 같은 답');
ok((await matchRow(o.ok.match)).status === 'live', '판이 live');
ok((await settle(a, o.ok.match)).ok?.status === 'waiting', 'settle 은 기다리는 중이라고만');
ok((await settle(c, o.ok.match)).error?.includes('not in match') === true, '남의 판 settle 못 부름');
ok((await finish(c, o.ok.match, { v: 1, side: 1, end: 10, pk: [], sn: [] } as Part)).error?.includes('not in match') === true, '남의 판에 몫을 못 올린다');
ok((await finish(b, o.ok.match, { v: 1, side: 0, end: 10, inp: [], sw: [], pk: [] } as Part)).error?.includes('bad part') === true, '상대가 방장 몫을 올리면 bad part');

// ---- 정상 경기: 두 몫 → 다시 돌려 그 점수 ----
// 실제 경기를 두 기기 가짜 통신으로 만든다 (서버가 정한 씨앗으로)
{
  const { id, seed } = await startMatch(a, b, 'room2');
  const g = play(seed, 80, 40, 0.02);
  const res = g.results[0]!;
  const r0a = await rank(a), r0b = await rank(b);
  const fa = await finish(a, id, g.hostPart);
  const winnerIsHost = res.winner === 0;
  // 방장 몫만: 방장이 이겼으면 기다리고, 졌으면 바로 기록
  ok(winnerIsHost ? fa.ok?.status === 'waiting' : fa.ok?.status === 'done', `방장 몫만 (승자 ${res.winner}) → ${JSON.stringify(fa.ok)}`);
  const fb = await finish(b, id, g.guestPart);
  ok(fb.ok?.status === 'done' && fb.ok.left_score === res.score[0] && fb.ok.right_score === res.score[1], `두 몫 → 기록 ${JSON.stringify(fb.ok)} / 화면 ${res.score}`);
  const m = await matchRow(id);
  ok(m.winner_id === (res.winner === 0 ? a : b) && m.ended_reason === 'normal', '승자 · 끝난 까닭');
  const r1a = await rank(a), r1b = await rank(b);
  ok(r1a.wins + r1a.losses === r0a.wins + r0a.losses + 1 && r1b.wins + r1b.losses === r0b.wins + r0b.losses + 1, '두 사람 전적 한 판씩');
  ok((await settle(a, id)).ok?.status === 'done', 'settle → done');
  const again = await finish(a, id, g.hostPart);
  ok(again.ok?.status === 'done', '끝난 판에 다시 올리면 결과만 알려 준다');
  ok(JSON.stringify(await rank(a)) === JSON.stringify(r1a), '다시 올려도 두 번 세지 않는다');
}

// ---- 방장 몫만 있고 방장이 이긴 경기는 기록하지 않는다 · 상대 몫이 고쳐졌으면 무효 ----
{
  // 방장이 이기는 씨앗을 찾는다
  let gm = null as ReturnType<typeof play> | null;
  let mt = null as { id: string; seed: number } | null;
  for (let i = 0; i < 8 && !gm; i++) {
    const s = await startMatch(a, b, `room3x${i}`);
    const g = play(s.seed, 60, 20, 0);
    if (g.results[0]!.winner === 0) {
      gm = g;
      mt = s;
    } else await db.query(`update public.volleyball_matches set status = 'void' where id = $1`, [s.id]);
  }
  ok(!!gm, '방장이 이긴 경기를 찾았다');
  if (gm && mt) {
    const before = await rank(a);
    ok((await finish(a, mt.id, gm.hostPart)).ok?.status === 'waiting', '방장이 이긴 경기는 방장 몫만으로 기록하지 않는다');
    ok(JSON.stringify(await rank(a)) === JSON.stringify(before), '방장 전적 그대로');
    // 상대 몫의 패킷 하나를 바꿨다 → 방장이 쓴 것과 다름 → 무효
    const gp = JSON.parse(JSON.stringify(gm.guestPart));
    gp.pk[Math.floor(gp.pk.length / 2)][2] += 64 * 30;
    const fv = await finish(b, mt.id, gp);
    ok(fv.ok?.status === 'void', `어긋난 몫 → 무효 ${JSON.stringify(fv.ok)}`);
    ok(JSON.stringify(await rank(a)) === JSON.stringify(before), '무효 판은 전적에 없다');
  }
}

// ---- 이탈: 나간 사람이 스스로 알린 것만 ----
{
  const { id } = await startMatch(a, b, 'room4');
  const ra = await rank(a), rb = await rank(b);
  // 방장이 '상대가 나갔다'고 지어낸 몫(left 는 자기 몫에만 쓸 수 있다): 방장 몫의 left 는 방장 자신이 나간 것
  const fl = await finish(b, id, { v: 1, side: 1, end: 900, pk: [], sn: [], left: 900, oppWins: true, sc: [2, 1] } as Part);
  ok(fl.ok?.status === 'done' && fl.ok.reason === 'leave' && fl.ok.leaver_id === b, `b 가 스스로 나감 → 이탈 ${JSON.stringify(fl.ok)}`);
  const m = await matchRow(id);
  ok(m.winner_id === a && m.leaver_id === b, '남은 a 승, 나간 b 패');
  const ra2 = await rank(a), rb2 = await rank(b);
  ok(ra2.wins === ra.wins + 1 && rb2.losses === rb.losses + 1, `전적: a 승 +1, b 패 +1`);
}
{
  const { id } = await startMatch(a, b, 'room5');
  const rb = await rank(b);
  const fl = await finish(a, id, { v: 1, side: 0, end: 900, inp: [], sw: [], pk: [], take: 600, left: 900, oppWins: false, sc: [0, 1] } as Part);
  ok(fl.ok?.status === 'done' && (await matchRow(id)).winner_id === null, `AI와 혼자 하다 나감 → 나간 사람 패만 ${JSON.stringify(fl.ok)}`);
  ok(JSON.stringify(await rank(b)) === JSON.stringify(rb), '그때 b 전적은 그대로');
}
{
  // AI 가 이어받았다는 방장 몫(기록이 이어받은 틱에서 끊김) + 아무도 나갔다고 하지 않는 상대 몫 → 무효
  const { id, seed } = await startMatch(a, b, 'room6');
  const g = play(seed, 60, 0, 0);
  const da = await disputes(a), dbb = await disputes(b);
  ok((await finish(a, id, cutAt(g.hostPart, 300))).ok?.status === 'waiting', 'AI 가 이어받은 방장 몫만으로는 기록하지 않는다');
  ok((await finish(b, id, g.guestPart)).ok?.status === 'void', '상대 몫이 와도 누가 나갔는지 모르면 무효');
  ok((await matchRow(id)).forfeit_at !== null, '(그 사이 걸어 둔 사라진 사람 패는 두 몫이 와서 쓰이지 않음)');
  ok((await disputes(a)) === da + 1 && (await disputes(b)) === dbb + 1, '무효 판: 몫을 올린 두 사람 모두 pvp_disputes 1');
  ok((await call(a, 'select count(*) r from public.pvp_disputes')).error?.includes('permission') === true, 'pvp_disputes 직접 못 읽음');
}
{
  // 보안 점검 12-25: 진 쪽이 몫에 take 만 적어 올려도, 끝까지 다시 돌려 두 몫이 맞으면 그 결과로 기록한다 (무효로 만들 수 없다)
  const { id, seed } = await startMatch(a, b, 'room6b');
  const g = play(seed, 60, 0, 0);
  const w = g.results[0]!.winner;
  const ra = await rank(a), rb = await rank(b);
  // 진 사람이 먼저 take 를 적은 몫을 올린다
  const first = w === 0 ? await finish(b, id, { ...g.guestPart, take: 300 }) : await finish(a, id, { ...g.hostPart, take: 300 });
  ok(first.ok?.status === 'waiting', `진 쪽의 take 몫만 → 기다림 ${JSON.stringify(first.ok)}`);
  const second = w === 0 ? await finish(a, id, g.hostPart) : await finish(b, id, g.guestPart);
  const m = await matchRow(id);
  ok(second.ok?.status === 'done' && m.ended_reason === 'normal' && m.winner_id === (w === 0 ? a : b), `이긴 쪽의 끝까지 한 몫이 오면 정상 기록 ${JSON.stringify(second.ok)}`);
  const ra2 = await rank(a), rb2 = await rank(b);
  ok(ra2.wins + rb2.wins === ra.wins + rb.wins + 1 && ra2.losses + rb2.losses === ra.losses + rb.losses + 1, '승 1 · 패 1');
}
{
  // 진짜 이어받은 몫(take 뒤로 받은 스냅샷이 없다): 방장의 기록이 끝까지 맞아도 전처럼 무효 — 끝 무렵 조용해진 방장이 이기지 못한다
  const { id, seed } = await startMatch(a, b, 'room6c');
  const g = play(seed, 60, 0, 0);
  const sn = g.guestPart.sn;
  const ra = await rank(a), rb = await rank(b);
  const first = await finish(b, id, { ...g.guestPart, take: sn[sn.length - 5]! });
  ok(first.ok?.status === 'waiting', `끝 무렵 이어받은 상대 몫만 → 기다림 ${JSON.stringify(first.ok)}`);
  const second = await finish(a, id, g.hostPart);
  const m = await matchRow(id);
  ok(second.ok?.status === 'void' && m.winner_id === null, `방장의 끝까지 맞는 몫이 와도 무효 ${JSON.stringify(second.ok)}`);
  const ra2 = await rank(a), rb2 = await rank(b);
  ok(ra2.wins === ra.wins && rb2.wins === rb.wins && ra2.losses === ra.losses && rb2.losses === rb.losses, '무효: 전적 그대로');
}

// ---- 사라진 사람(앱을 끔): 남은 쪽 몫만 오고 3분 동안 상대 몫이 없으면 사라진 사람 패 ----
const dueNow = (id: string) => db.query(`update public.volleyball_matches set forfeit_at = now() - interval '1 second' where id = $1`, [id]);
/** 상대가 사라진 틱: 경기 중간쯤의 스냅샷 (그때 점수를 안다) */
function vanishAt(g: ReturnType<typeof play>) {
  const sn = g.guestPart.sn;
  let k = Math.floor(sn.length / 10) * 5;
  while (k > 0 && (sn[k + 3] >= 3 || sn[k + 4] >= 3)) k -= 5;
  return { T: sn[k], l: sn[k + 3], r: sn[k + 4], k };
}
{
  // 1) 진 상대가 앱을 껐다 → 방장 몫(take)만. 이긴 방장이 다시 부르지 않아도 누군가의 판 열기에서 기록된다
  const { id, seed } = await startMatch(a, b, 'room9');
  const g = play(seed, 60, 0, 0);
  const v = vanishAt(g);
  const ra = await rank(a), rb = await rank(b);
  ok((await finish(a, id, { ...g.hostPart, take: v.T })).ok?.status === 'waiting', '방장 몫(이어받기)만 → 기다림');
  const m0 = await matchRow(id);
  ok(m0.forfeit_side === 1 && m0.forfeit_left === v.l && m0.forfeit_right === v.r && m0.forfeit_at !== null, `사라진 상대 패를 걸어 둠 (이어받은 때 점수 ${v.l}:${v.r})`);
  ok((await settle(a, id)).ok?.status === 'waiting', '3분 전에는 settle 해도 기다림');
  // 보안 점검 12-25: 경기가 시작된 지 forfeit_min_sec(30분 = 한 경기 최대 길이)이 되기 전에는 '사라진 사람 패'를 기록하지 않는다
  ok(new Date(m0.forfeit_at).getTime() >= new Date(m0.live_at).getTime() + 1800_000 - 1000, `forfeit_at 은 경기 시작 30분 뒤보다 이르지 않다 (${m0.live_at} → ${m0.forfeit_at})`);
  await dueNow(id);
  // 판과 상관없는 사람(c · b2)이 판을 열면 오래된 것 정리에서 기록된다
  const c2 = await signUp('volleye');
  await open(c, 'room10', c2);
  const m1 = await matchRow(id);
  ok(m1.status === 'done' && m1.ended_reason === 'leave' && m1.leaver_id === b && m1.winner_id === a && m1.left_score === v.l && m1.right_score === v.r, '다른 사람의 판 열기에서 사라진 사람 패 기록');
  ok((await rank(a)).wins === ra.wins + 1 && (await rank(b)).losses === rb.losses + 1, '남은 a 승, 사라진 b 패');
  // 사라졌던 상대가 늦게 몫을 올려도 결과는 그대로
  ok((await finish(b, id, g.guestPart)).ok?.status === 'done' && (await matchRow(id)).winner_id === a, '늦게 온 몫은 결과만 받는다');
}
{
  // 2) 이긴 방장이 settle 을 부르면 그 자리에서 기록
  const { id, seed } = await startMatch(a, b, 'room11');
  const g = play(seed, 60, 0, 0);
  const v = vanishAt(g);
  await finish(a, id, { ...g.hostPart, take: v.T });
  await dueNow(id);
  const s2 = await settle(a, id);
  ok(s2.ok?.status === 'done' && s2.ok.reason === 'leave' && s2.ok.leaver_id === b, `settle 에서 기록 ${JSON.stringify(s2.ok)}`);
}
{
  // 3) 그 전에 상대 몫(정상으로 끝까지 했다)이 오면 두 몫으로 정한다 → 이어받은 틱에서 끊긴 방장 기록 + 이어받지 않음 = 무효
  const { id, seed } = await startMatch(a, b, 'room12');
  const g = play(seed, 60, 0, 0);
  const v = vanishAt(g);
  await finish(a, id, cutAt(g.hostPart, v.T));
  ok((await finish(b, id, g.guestPart)).ok?.status === 'void', '상대 몫이 제때 오면 무효 (누가 사라졌는지 모름)');
  await dueNow(id);
  ok((await settle(a, id)).ok?.status === 'void', '무효 판은 나중에 패로 바뀌지 않는다');
}
{
  // 4) 상대 몫이 3분 뒤에 오면: 몫을 받기 전에 먼저 정산 → 상대는 패배 결과만 받는다
  const { id, seed } = await startMatch(a, b, 'room13');
  const g = play(seed, 60, 0, 0);
  const v = vanishAt(g);
  await finish(a, id, { ...g.hostPart, take: v.T });
  await dueNow(id);
  const late = await finish(b, id, g.guestPart);
  ok(late.ok?.status === 'done' && late.ok.leaver_id === b, '3분 지나 온 상대 몫 → 먼저 사라진 사람 패로 기록');
}
{
  // 5) 반대: 방장이 사라졌다 → 상대 몫(이어받기, 스냅샷이 그 전에 끊김)만. 상대의 join 에서 정산
  const { id, seed } = await startMatch(a, b, 'room14');
  const g = play(seed, 60, 0, 0);
  const v = vanishAt(g);
  const gp = { ...g.guestPart, take: v.T + 600, sn: g.guestPart.sn.slice(0, v.k + 5) };
  ok((await finish(b, id, gp)).ok?.status === 'waiting', '상대 몫(이어받기)만 → 기다림');
  const m5 = await matchRow(id);
  ok(m5.forfeit_side === 0, '사라진 방장 패를 걸어 둠');
  ok(new Date(m5.forfeit_at).getTime() >= new Date(m5.live_at).getTime() + 1800_000 - 1000, '상대 몫만으로 건 방장 패도 경기 시작 30분 뒤보다 이르지 않다');
  // 경기가 시작된 지 30분이 넘은 판이면 전처럼 몫이 온 뒤 3분
  {
    const o = await startMatch(a, b, 'room14b');
    const go = play(o.seed, 60, 0, 0);
    const vo = vanishAt(go);
    await db.query(`update public.volleyball_matches set live_at = now() - interval '40 minutes' where id = $1`, [o.id]);
    await finish(b, o.id, { ...go.guestPart, take: vo.T + 600, sn: go.guestPart.sn.slice(0, vo.k + 5) });
    const mo = await matchRow(o.id);
    const wait = new Date(mo.forfeit_at).getTime() - Date.now();
    ok(mo.forfeit_side === 0 && wait > 120_000 && wait < 240_000, `40분 된 판: 몫이 온 뒤 3분 (${Math.round(wait / 1000)}초)`);
    await db.query(`update public.volleyball_matches set status = 'void' where id = $1`, [o.id]);
  }
  await dueNow(id);
  // b 가 다음 판에 들어갈 때(join) 정산
  await age(a);
  await age(b);
  await age(c);
  const o2 = await open(c, 'room15', b);
  await join2(b, o2.ok.match);
  const m = await matchRow(id);
  ok(m.status === 'done' && m.leaver_id === a && m.winner_id === b, 'b 의 join 에서 사라진 방장 패 기록');
  // 스냅샷이 이어받은 뒤에도 왔으면(방장은 있었다) 걸지 않는다
  const r2 = await startMatch(a, b, 'room16');
  const g2 = play(r2.seed, 60, 0, 0);
  ok((await finish(b, r2.id, { ...g2.guestPart, take: 100 })).ok?.status === 'waiting' && (await matchRow(r2.id)).forfeit_at === null, '스냅샷이 계속 온 상대의 이어받기는 걸지 않는다');
}

// ---- 시간 ----
{
  const { id, seed } = await startMatch(a, b, 'room7');
  const g = play(seed, 60, 0, 0);
  // 흐른 시간 = 기록 길이 - 700틱 (한도 600틱을 넘는다)
  await db.query(`update public.volleyball_matches set live_at = now() - make_interval(secs => $2) where id = $1`, [id, Math.max(0, (g.hostPart.end - 700) / 60)]);
  await finish(a, id, g.hostPart);
  ok((await finish(b, id, g.guestPart)).ok?.status === 'void', '흐른 시간보다 긴 경기 기록 → 무효');
}
{
  const o2 = await (async () => {
    await age(a);
    await age(c);
    return open(a, 'room8', c);
  })();
  await db.query(`update public.volleyball_matches set created_at = now() - interval '2 minutes' where id = $1`, [o2.ok.match]);
  ok((await join2(c, o2.ok.match)).error?.includes('too late') === true, '90초 지나 들어가면 too late');
  // 상대 c 가 이 방에서 a 를 상대로 연 판이 20초 넘게 지났으면 a 가 다시 열 수 있다
  await age(a);
  ok(!!(await open(a, 'room8', c)).ok?.match, '오래된 판은 방장 정하기를 막지 않는다');
  ok((await db.query(`select count(*)::int n from public.volleyball_matches where left_user_id = $1 and status = 'pending'`, [a])).rows[0].n === 1, '새로 열면 내 다른 pending 판은 무효');
}


// ---- AI 대전 (188): 서버 씨앗 → 내 조작 기록을 다시 돌린 승패만 ----
/** volleyball-finish { ai } 가 하는 일 */
async function finishAi(user: string, id: string, raw: unknown): Promise<{ ok?: any; error?: string }> {
  let part: AiPart;
  try {
    part = checkAiPart(raw);
  } catch (e) {
    return { error: (e as Error).message };
  }
  const load = await svc('select public.volleyball_ai_load($1, $2) r', [user, id]);
  if (load.error) return load;
  if (load.ok.finished) return { error: 'already finished' };
  const d = decideAi(Number(load.ok.seed), Number(load.ok.started_ms), part, Date.now());
  if ('reject' in d) return { error: `bad result ${d.reject}` };
  return svc('select public.ai_match_finish_verified($1, $2, $3) r', [user, id, d.won]);
}
const aiAge = (id: string, sec: number) => db.query(`update public.ai_matches set started_at = started_at - make_interval(secs => $2) where id = $1`, [id, sec]);
{
  const d = await signUp('volleyd');
  ok(/permission denied/.test((await call(d, "select public.ai_match_finish(gen_random_uuid(), true) r")).error ?? ''), '기기는 ai_match_finish 를 못 부른다');
  ok(/permission denied/.test((await call(d, "select public.volleyball_ai_load($1, gen_random_uuid()) r", [d])).error ?? ''), '기기는 volleyball_ai_load 못 부름');
  ok(/permission denied/.test((await call(d, "select public.ai_match_finish_verified($1, gen_random_uuid(), true) r", [d])).error ?? ''), '기기는 ai_match_finish_verified 못 부름');
  ok(!!(await call(null, "select public.volleyball_ai_start('tiger') r")).error, '로그인 안 하면 AI 판을 못 연다');
  ok(!!(await call(d, "select public.volleyball_ai_start('nope') r")).error, '없는 캐릭터는 거절');
  const st = (await call(d, "select public.volleyball_ai_start('tiger') r")).ok;
  ok(typeof st?.id === 'string' && Number.isInteger(st.seed) && st.rules === VOLLEY_RULES && st.min_sec === 15 && st.per_day === 30, `AI 판 열기 → 씨앗 ${JSON.stringify(st)}`);
  ok((await svc('select public.volleyball_ai_load($1, $2) r', [a, st.id])).error?.includes('no match') === true, '남의 AI 판은 읽지 못한다');
  // 서버 씨앗으로 한 판 (카운트다운 중에 받은 것처럼)
  const g = playAi(1, { reseed: st.seed });
  ok(!!g.result && g.part.inp.length > 0, `서버 씨앗으로 경기 (${g.part.end}틱)`);
  ok((await finishAi(d, st.id, g.part)).error?.includes('too long') === true, '방금 연 판에 긴 기록은 거절 (흐른 시간보다 길다)');
  ok((await finishAi(d, st.id, playAi(1, { reseed: st.seed, quitAt: 60 }).part)).error?.includes('too early') === true, '최소 시간(15초) 전에는 받지 않는다');
  // 다른 씨앗으로 한 기록(서버 씨앗을 기다리지 않음) → 맞지 않는다 (다시 돌린 승패가 다르거나 끝이 다름)
  const wrong = playAi(st.seed + 1);
  await aiAge(st.id, 20 * 60);
  const fw = await finishAi(d, st.id, wrong.part);
  ok(!!fw.error || (fw.ok?.status === 'done'), `다른 씨앗의 기록: ${JSON.stringify(fw)}`);
  if (fw.ok) {
    // 우연히 같은 길이로 끝난 경우는 거의 없다: 기록됐다면 승패가 다시 돌린 것과 같아야 한다
    console.log('(다른 씨앗 기록이 우연히 맞았다 — 다시 돌린 승패로 기록됨)');
  } else {
    const before = (await rank(d));
    const f = await finishAi(d, st.id, g.part);
    const r = await rank(d);
    const won = g.result!.winner === 0;
    ok(f.ok?.status === 'done' && f.ok.counted === true && f.ok.coin === true, `진짜 기록 → 기록 ${JSON.stringify(f.ok)}`);
    ok(won ? r.wins === before.wins + 1 : r.losses === before.losses + 1, `다시 돌린 승패대로 (${won ? '승' : '패'})`);
    ok((await finishAi(d, st.id, g.part)).error?.includes('already finished') === true, '두 번 기록하지 않는다');
  }
  // 나간 판: 기록에 left → 패배
  const st2 = (await call(d, "select public.volleyball_ai_start('tiger') r")).ok;
  await aiAge(st2.id, 60);
  const q = playAi(2, { reseed: st2.seed, quitAt: 900 });
  const b2 = await rank(d);
  const fq = await finishAi(d, st2.id, q.part);
  ok(fq.ok?.status === 'done' && (await rank(d)).losses === b2.losses + 1, `나간 판은 패배 ${JSON.stringify(fq.ok)}`);
  // 흐른 시간보다 긴 기록 → 거절 (판은 열린 채)
  const st3 = (await call(d, "select public.volleyball_ai_start('tiger') r")).ok;
  // 이 확인만 씨앗을 정해 둔다 (같은 경기로) · 흐른 시간 = 기록 길이 - 700틱 (한도 600틱을 넘는다)
  await db.query('update public.ai_matches set volley_seed = 31 where id = $1', [st3.id]);
  const g3 = playAi(3, { reseed: 31 });
  await aiAge(st3.id, Math.max(0, (g3.part.end - 700) / 60));
  ok((await finishAi(d, st3.id, g3.part)).error?.includes('too long') === true, '흐른 시간보다 긴 기록은 거절');
  // 씨앗 없이 판을 여는 길(ai_match_start 직접)은 막혔다. 그래도 그런 판이 있으면(옛 판) 다시 돌려 볼 수 없다
  ok((await call(d, "select public.ai_match_start('volleyball', 'normal', 'tiger') r")).error?.includes('permission') === true, 'ai_match_start 직접 못 부름');
  const raw = (await svc("select public.ai_match_start('volleyball', 'normal', 'tiger') r")).ok;
  if (raw?.id) ok((await svc('select public.volleyball_ai_load($1, $2) r', [d, raw.id])).ok?.seed === null, '씨앗 없이 연 판은 씨앗이 없다 (volleyball-finish 가 no match)');
}

console.log(`${checks - fails}/${checks} 통과`);
if (fails) process.exit(1);
