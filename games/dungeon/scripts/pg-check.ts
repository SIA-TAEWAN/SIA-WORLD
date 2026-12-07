/**
 * 176_dungeon.sql 을 실제 Postgres(PGlite)에서 돌려 본다 (시아보글 scripts/pg-check.ts 와 같은 방식): 모든 마이그레이션을 차례로 올린 뒤
 * dungeon_state · dungeon_start · (dungeon-finish 가 하는 일: 저장한 상태에서 조각 이어 돌리기 → dungeon_finish_verified) · 장 코인 ·
 * 저장 지점 · dungeon_load(이어하기) · 둘이 하기(join · 두 사람 코인 · 팀 랭킹 · 나간 손님 · 같은 짝의 새 판이 예전 저장을 닫음) · 랭킹 · 권한.
 * 190: 그만뒀다 이어하기가 이어하기를 돌려주지 않음 (resume_state) · 상점 · 갈림길 저장 지점 · 다시 안 들어온 손님 · 빈 조각 · 명령 수 ·
 *      앞 조각 뒤 시간 확인 · 시작한 뒤 손님 직업 바꾸기 · 둘이 판 rank = null.
 *
 *   npm run pgcheck -- <pg 폴더> [마이그레이션 폴더]
 *   <pg 폴더> = @electric-sql/pglite ≥ 0.4 를 설치한 폴더 (npm i @electric-sql/pglite@0.4)
 */
import { readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { botCommands, botInput, newBotMemo } from '../src/bot.ts';
import { DUNGEON_RULES, LIVES, LogWriter, hashState, isOver, step, type ClassId, type Command, type GameEvent, type GameState } from '../src/rules.ts';
import { SERVER, chunkResult, isSavePoint, newRunState, replayChunk, resumeState, viaJson } from '../../../supabase/functions/_shared/dungeon/server.ts';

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
const err = async (u: string | null, sql: string) => (await call(u, sql)).error ?? 'OK';
/** 판 시작을 sec 초 앞으로 (앞 조각을 받은 시각 updated_at 도 같이 — 속도 확인) */
const backdate = (run: string, sec: number) =>
  db.query(`update public.dungeon_runs set started_at = now() - make_interval(secs => $2), updated_at = now() - make_interval(secs => $2), paced_at = now() - make_interval(secs => $2) where id = $1`, [run, sec]);
/** 앞 조각을 받은 뒤 sec 초 지난 것으로 (봇 조각을 곧바로 이어 보내므로) */
const wait = (run: string, sec = 3600) => db.query(`update public.dungeon_runs set updated_at = now() - make_interval(secs => $2), paced_at = now() - make_interval(secs => $2) where id = $1`, [run, sec]);
const oldCoins = (u: string) => db.query(`update public.sia_coin_logs set created_at = created_at - interval '1 minute' where user_id = $1`, [u]);
const coinsOf = async (u: string) => ((await db.query('select sia_coins from public.wallets where user_id = $1', [u])).rows[0] as Row).sia_coins as number;
const dungeonLogs = async (u: string) => ((await db.query(`select count(*)::int n from public.sia_coin_logs where game = 'dungeon' and user_id = $1`, [u])).rows[0] as Row).n as number;

interface Piece { log: string; cmds: string; ticks: number; final: boolean; save: boolean; hash: string }
/** src/game/run.ts pieceAfterTick 과 같다 (run.ts 는 Node 가 바로 못 읽는 매개변수 속성을 써서 여기 옮겨 둠) */
function pieceAfterTick(events: readonly GameEvent[], logTicks: number): 'mid' | 'save' | 'final' | null {
  let kind: 'mid' | 'save' | null = null;
  for (const e of events) {
    if (e.t === 'end' || e.t === 'over') return 'final';
    if (e.t === 'chapter' || e.t === 'shop' || e.t === 'route') kind = 'save';
    // continue: 이어하기를 쓴 것을 서버가 바로 알게 (그만두지 않고 탭을 닫아도 resume_state 가 그 이어하기를 반영)
    else if ((e.t === 'clear' || e.t === 'continue') && kind !== 'save') kind = 'mid';
  }
  return kind ?? (logTicks >= SERVER.cutTicks ? 'mid' : null);
}
/** 화면처럼 봇으로 놀며 조각을 자른다 (Run 과 같은 pieceAfterTick: 장 깸 · 상점 · 갈림길 · 장 시작 · 끝 · cutTicks). stopAfter 조각이 되면 멈춘다 */
function playPieces(s: GameState, stopAfter = 1e9, maxTicks = 200_000): Piece[] {
  const memos = s.players.map(() => newBotMemo());
  let w = new LogWriter();
  const out: Piece[] = [];
  const cut = (kind: 'mid' | 'save' | 'final') => {
    out.push({ log: w.toString(), cmds: w.commandsText(), ticks: w.ticks, final: kind === 'final', save: kind === 'save', hash: hashState(viaJson(s)) });
    w = new LogWriter();
  };
  const t0 = s.tick;
  while (!isOver(s) && s.tick - t0 < maxTicks && out.length < stopAfter) {
    const cmds: Command[] = [];
    s.players.forEach((_, pi) => cmds.push(...botCommands(s, pi, memos[pi]).map((c) => ({ ...c, tick: s.tick }))));
    const inp = s.players.map((_, pi) => botInput(s, pi, memos[pi]));
    w.push(inp, cmds);
    step(s, inp, cmds);
    const kind = pieceAfterTick(s.events, w.ticks);
    if (kind) cut(kind);
  }
  if (w.ticks > 0 && !isOver(s) && out.length < stopAfter) cut('mid');
  return out;
}

/**
 * Edge Function dungeon-finish 가 하는 일 (읽기 → 앞 상태에서 이어 돌리기 → 이어하기 상태 → 저장).
 * keepTime 이 아니면 앞 조각 뒤 한 시간 지난 것으로 둔다 (봇 조각을 곧바로 이어 보내므로 — 속도 확인은 따로 본다)
 */
async function finish(user: string, runId: string, seq: number, p: { log: string; cmds: string; final: boolean }, keepTime = false): Promise<{ ok?: any; error?: string; state?: GameState; resume?: GameState | null }> {
  if (!keepTime) await wait(runId);
  const run = (await db.query('select * from public.dungeon_runs where id = $1', [runId])).rows[0] as Row | undefined;
  if (!run) return { error: 'no run' };
  if (run.host !== user) return { error: 'not host' };
  if (run.finished_at) return { error: 'already finished' };
  if (run.rules !== DUNGEON_RULES) return { error: 'old rules' };
  if (run.seq !== seq) return { error: 'stale seq' };
  const classes = (run.mode === 'duo' ? [run.host_class, run.guest_class] : [run.host_class]) as ClassId[];
  const state: GameState = run.state ?? newRunState(run.seed, classes);
  let ticks: number;
  try { ticks = replayChunk(state, p.log, p.cmds); } catch (e) { return { error: (e as Error).message }; }
  const result = chunkResult(state);
  const fin = p.final || result.over;
  if (ticks === 0 && !fin) return { error: 'bad log' };
  const save = !fin && isSavePoint(state);
  state.events = [];
  const base: GameState | null = fin ? null : save ? state : (run.save_state ?? newRunState(run.seed, classes));
  const resume = base ? resumeState(base, state) : null;
  const res = await svc('select public.dungeon_finish_verified($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) r',
    [user, runId, seq, Number(run.ticks) + ticks, fin ? null : state, save, p.log, p.cmds, fin, result, resume]);
  return { ...res, state, resume };
}

/** 저장 지점(또는 지금) 상태에서 쓰러질 때까지 걷기만 하고 이어하기 1 → 그 조각 (공격 안 함) */
function dieAndContinue(s: GameState): { log: string; cmds: string; final: boolean } {
  const w = new LogWriter();
  for (let i = 0; i < SERVER.cutTicks && !s.players.some((p) => p.mode === 'dead'); i++) {
    const cmds: Command[] = s.phase === 'intro' ? [{ tick: s.tick, p: 0, kind: 'skip', value: 0 }] : s.phase === 'shop' ? [{ tick: s.tick, p: 0, kind: 'shopDone', value: 0 }]
      : s.phase === 'route' ? [{ tick: s.tick, p: 0, kind: 'route', value: 0 }] : [];
    const inp = s.players.map(() => 2);
    w.push(inp, cmds);
    step(s, inp, cmds);
  }
  const who = s.players.findIndex((p) => p.mode === 'dead');
  for (let i = 0; i < 200 && who >= 0 && s.players[who].mode === 'dead'; i++) {
    const cmds: Command[] = [{ tick: s.tick, p: who, kind: 'continue', value: 1 }];
    const inp = s.players.map(() => 0);
    w.push(inp, cmds);
    step(s, inp, cmds);
  }
  return { log: w.toString(), cmds: w.commandsText(), final: false };
}
const runRow = async (run: string) => (await db.query('select * from public.dungeon_runs where id = $1', [run])).rows[0] as Row;

const a = await signUp('dungeona');
const b = await signUp('dungeonb');
const c = await signUp('dungeonc');

// 상수 = 규칙 코드
const k = (await db.query('select public._dungeon_const() r')).rows[0].r as Row;
ok(k.rules === DUNGEON_RULES && k.chunkTicks === SERVER.chunkTicks && k.maxDays === SERVER.maxDays && k.chapters === SERVER.chapters, `_dungeon_const ${JSON.stringify(k)}`);

// 처음 상태
let st = (await call(a, 'select public.dungeon_state() r')).ok;
ok(st?.bestSolo === 0 && st.saved === null && st.savedDuo.length === 0 && st.rules === DUNGEON_RULES && st.staleSave === false, `처음 상태 ${JSON.stringify(st)}`);
ok((await err(null, 'select public.dungeon_state() r')) !== 'OK', '로그인 안 하면 dungeon_state 못 부름');
ok((await err(a, `select public.dungeon_start('dino') r`)).includes('bad class'), '없는 직업');
ok((await err(a, `select public.dungeon_start('knight', 'trio') r`)).includes('bad mode'), '없는 방식');
ok((await err(a, `select public.dungeon_start('knight', 'solo', true) r`)).includes('not admin'), '관리자가 아니면 관리자 모드 거절');

// ---------- 혼자 하기: 조각 (장 깸 → 코인, 장 시작 → 저장 지점) ----------
const s1 = (await call(a, `select public.dungeon_start('knight') r`)).ok;
ok(typeof s1?.run === 'string' && Number.isInteger(s1.seed) && s1.mode === 'solo' && s1.seq === 0 && s1.players[0].cls === 'knight' && s1.state === null, `시작 ${JSON.stringify(s1)}`);
const live = newRunState(s1.seed, ['knight']);
const t0 = performance.now();
const pieces = playPieces(live);
const playMs = performance.now() - t0;
const live1 = chunkResult(live);
ok(pieces.length >= 3, `봇 판 조각 ${pieces.length}개 (깬 장 ${live1.cleared}, ${live.tick}틱, ${(playMs / live.tick * 1000).toFixed(1)}µs/틱)`);
await backdate(s1.run, -120);
ok((await finish(a, s1.run, 0, pieces[0])).error?.includes('too fast') === true, '실제 시간보다 빨리 보낸 기록은 too fast');
await backdate(s1.run, 7200);
let seq = 0;
let firstSave = -1;
let coinTotal = 0;
let lastState: GameState | undefined;
let lastOk: any = null;
const serverMs: number[] = [];
for (const [i, p] of pieces.entries()) {
  if (i > 0) await oldCoins(a);
  const t1 = performance.now();
  const f = await finish(a, s1.run, seq, p);
  serverMs.push(performance.now() - t1);
  if (!f.ok) { ok(false, `조각 ${i} ${f.error}`); break; }
  ok(f.ok.seq === seq + 1, `조각 ${i} seq ${f.ok.seq}`);
  ok(hashState(viaJson(f.state!)) === p.hash, `조각 ${i}: 서버 상태 = 기기 상태`);
  if (p.save) {
    ok(f.ok.saved === true, `조각 ${i} 저장 지점`);
    if (firstSave < 0) firstSave = i;
  }
  coinTotal += f.ok.players[0].coins;
  seq = f.ok.seq;
  lastState = f.state;
  lastOk = f.ok;
}
console.log(`조각 저장 시간 (PGlite 포함) 평균 ${(serverMs.reduce((x, y) => x + y, 0) / serverMs.length).toFixed(0)}ms, 최대 ${Math.max(...serverMs).toFixed(0)}ms`);
ok(coinTotal === live1.cleared && (await dungeonLogs(a)) === live1.cleared, `깬 장마다 시아코인 1개 (${coinTotal} / ${live1.cleared}장)`);
ok(!!lastState && hashState(viaJson(lastState)) === hashState(viaJson(live)), '마지막 서버 상태 = 기기 판');
ok(lastOk?.players[0].best === live1.best && lastOk.players[0].rank === 1, `최고 점수 · 순위 ${JSON.stringify(lastOk?.players)}`);
const r1 = (await db.query('select * from public.dungeon_runs where id = $1', [s1.run])).rows[0] as Row;
const overRun = live1.over;
ok(overRun ? r1.finished_at !== null && r1.state === null && r1.save_state === null : r1.finished_at === null && r1.save_state !== null,
  `판 행 (끝 ${overRun}) finished ${!!r1.finished_at} cleared ${r1.cleared} best ${r1.best}`);
st = (await call(a, 'select public.dungeon_state() r')).ok;
ok(st.bestSolo === live1.best && st.maxChapter === live1.cleared && st.regions.length >= live1.path.length && st.soloRank === 1,
  `프로필 ${JSON.stringify({ best: st.bestSolo, ch: st.bestSoloChapter, max: st.maxChapter, regions: st.regions })}`);
if (!overRun) {
  // 봇이 아직 안 끝남 → 끝내기 조각 (판을 닫는다)
  const fe = await finish(a, s1.run, seq, { log: '', cmds: '', final: true });
  ok(fe.ok?.final === true, `끝내기 조각 ${JSON.stringify(fe.ok ?? fe.error)}`);
  seq = fe.ok?.seq ?? seq;
}
ok((await finish(a, s1.run, seq, { log: '', cmds: '', final: true })).error !== undefined, '끝난 판은 더 못 보냄');
ok((await svc(`select public.dungeon_finish_verified($1, $2, 0, 0, null, false, '', '', false, '{}'::jsonb) r`, [a, s1.run])).error !== undefined, '이미 받은 seq 는 다시 못 씀');

// ---------- 이어하기: 저장 지점에서 다시 ----------
const s2 = (await call(a, `select public.dungeon_start('mage') r`)).ok;
await backdate(s2.run, 7200);
const live2 = newRunState(s2.seed, ['mage']);
// 1장 깸(mid) → 상점 입구(save) → 갈림길 입구(save) → 2장 시작(save)
const p2: Piece[] = [];
while (p2.length < 12 && !(p2.length && p2[p2.length - 1].save && live2.phase === 'intro' && live2.chapter === 2)) p2.push(...playPieces(live2, 1));
const kinds = p2.map((p) => (p.save ? 'save' : p.final ? 'final' : 'mid')).join(',');
ok(p2.length >= 4 && p2[p2.length - 1].save && kinds.endsWith('mid,save,save,save'), `마법사 1장 조각 ${kinds}`);
let q = 0;
const ats: string[] = [];
for (const p of p2) {
  await oldCoins(a);
  const f = await finish(a, s2.run, q, p);
  q = f.ok?.seq ?? q;
  if (p.save) {
    const row = await runRow(s2.run);
    ats.push(`${row.save_state?.phase}/${row.save_chapter}`);
    // 상점 · 갈림길에서 나갔다 오면 그 입구부터 (깬 장 코인은 한 번만)
    if (row.save_state?.phase !== 'intro') {
      st = (await call(a, 'select public.dungeon_state() r')).ok;
      ok(st.saved?.at === row.save_state.phase && st.saved.chapter === 1, `저장 지점 ${row.save_state.phase} → saved.at ${JSON.stringify(st.saved)}`);
    }
  }
}
ok(ats.join(' ') === 'shop/1 route/1 intro/2', `저장 지점: 상점 · 갈림길 입구 · 장 시작 (${ats.join(' ')})`);
const saveRow = await runRow(s2.run);
ok(hashState(viaJson(saveRow.save_state)) === p2[p2.length - 1].hash && hashState(viaJson(saveRow.resume_state)) === p2[p2.length - 1].hash, '장 시작 저장 = 이어하기 상태');
// 2장 도중까지 놀고 조각을 보낸 뒤 나감
const mid = playPieces(live2, 1, 3000);
const fm = await finish(a, s2.run, q, mid[0]);
q = fm.ok?.seq ?? q;
st = (await call(a, 'select public.dungeon_state() r')).ok;
ok(st.saved?.run === s2.run && st.saved.chapter === 2 && st.saved.cls === 'mage' && st.saved.at === 'intro', `저장한 판 ${JSON.stringify(st.saved)}`);
const expectResume = hashState(viaJson(resumeState(viaJson(saveRow.save_state), viaJson(fm.state!))));
const ld = (await call(a, `select public.dungeon_load('${s2.run}') r`)).ok;
ok(ld?.seq === q + 2 && ld.chapter === 2 && ld.state && hashState(viaJson(ld.state)) === expectResume && ld.state.tick === saveRow.save_state.tick
  && ld.state.continues === saveRow.save_state.continues, `이어하기 = 2장 처음 상태 (이어하기를 안 썼으면 그대로, seq ${ld?.seq})`);
ok((await finish(a, s2.run, q, mid[0])).error?.includes('stale seq') === true, '이어하기 전 탭의 조각은 stale seq');
ok(ld.seq !== q + 1, `이어하기는 seq 를 둘 올림 — 예전 탭이 '서버 seq = 내 seq + 1' 을 답만 잃은 묶음으로 알지 않게 (${q} → ${ld.seq})`);
// 저장 지점에서 다시 놀기 (같은 기록이면 같은 상태)
const again = viaJson(ld.state);
const p3 = playPieces(again, 1, 2000);
const f3 = await finish(a, s2.run, ld.seq, p3[0]);
ok(f3.ok?.seq === ld.seq + 1 && hashState(viaJson(f3.state!)) === p3[0].hash, '이어한 판 조각도 서버 = 기기');
ok((await err(b, `select public.dungeon_load('${s2.run}') r`)).includes('not host'), '남의 판은 못 이어함');
// 규칙 버전이 바뀐 판: 지우고 안내
await db.query('update public.dungeon_runs set rules = rules - 1 where id = $1', [s2.run]);
ok((await err(a, `select public.dungeon_load('${s2.run}') r`)).includes('old rules'), '규칙이 바뀐 판은 이어할 수 없음');
st = (await call(a, 'select public.dungeon_state() r')).ok;
ok(st.saved === null && st.staleSave === true, `규칙이 바뀐 저장은 지우고 한 번 안내 ${JSON.stringify({ saved: st.saved, stale: st.staleSave })}`);
st = (await call(a, 'select public.dungeon_state() r')).ok;
ok(st.staleSave === false, '안내는 한 번만');
// 새로 하면 예전 혼자 판은 닫힘
const s5 = (await call(a, `select public.dungeon_start('knight') r`)).ok;
await backdate(s5.run, 7200);
await finish(a, s5.run, 0, { log: '0:a', cmds: '', final: false });
const s6 = (await call(a, `select public.dungeon_start('elf') r`)).ok;
ok((await err(a, `select public.dungeon_load('${s5.run}') r`)).includes('already finished') && typeof s6?.run === 'string', '새 혼자 판을 시작하면 예전 저장은 닫힘');

// 밀린 코인 (15초 제한): 다음 시작 때 하나씩
await db.query(`delete from public.sia_coin_logs where user_id = $1 and game = 'dungeon' and ref = $2`, [a, `run:${s1.run}:1`]);
await db.query(`update public.wallets set sia_coins = sia_coins - 1 where user_id = $1`, [a]);
await oldCoins(a);
const before = await coinsOf(a);
await call(a, `select public.dungeon_start('knight') r`);
ok((await coinsOf(a)) === before + 1, '못 준 장 코인은 다음 시작 때');

// ---------- 둘이 하기 ----------
await oldCoins(a);
const du = (await call(a, `select public.dungeon_start('knight', 'duo') r`)).ok;
ok(du?.mode === 'duo' && du.players.length === 1, `방장 시작 ${JSON.stringify(du)}`);
ok((await svc(`select public.dungeon_finish_verified($1, $2, 0, 1, null, false, '0:1', '', false, $3) r`, [a, du.run, { scores: [0, 0], path: [] }])).error?.includes('no partner') === true, '손님 없이는 못 보냄');
ok((await err(b, `select public.dungeon_join('${du.run}', 'knight') r`)).includes('same class'), '같은 직업 안 됨');
ok((await err(a, `select public.dungeon_join('${du.run}', 'mage') r`)).includes('own run'), '내 판에 손님으로 못 들어감');
const jn = (await call(b, `select public.dungeon_join('${du.run}', 'cleric') r`)).ok;
ok(jn?.seed === du.seed && jn.players.map((p: Row) => p.cls).join() === 'knight,cleric', `손님 들어옴 ${JSON.stringify(jn)}`);
ok((await err(c, `select public.dungeon_join('${du.run}', 'mage') r`)).includes('full'), '세 번째 사람은 full');
await backdate(du.run, 7200);
const dlive = newRunState(du.seed, ['knight', 'cleric']);
const dp = playPieces(dlive, 2);
ok((await finish(b, du.run, 0, dp[0])).error?.includes('not host') === true, '손님은 기록을 못 보냄');
let dq = 0;
let dOk: any = null;
for (const p of dp) { await oldCoins(a); await oldCoins(b); const f = await finish(a, du.run, dq, p); dq = f.ok?.seq ?? dq; dOk = f.ok; }
const dres = chunkResult(dlive);
ok(dOk?.players.length === 2 && dOk.players[1].best === dres.best && dOk.duoRank === 1 && (await dungeonLogs(b)) === dres.cleared,
  `둘이: 두 사람 모두 장 코인 · 팀 최고 ${JSON.stringify(dOk)}`);
const dr = await as(c, 'select nickname_a, nickname_b, score, chapter, class_a, class_b, place from public.dungeon_duo_ranking');
ok(dr.length === 1 && dr[0].score === dres.best, `둘이 랭킹 (팀 합) ${JSON.stringify(dr)}`);
st = (await call(b, 'select public.dungeon_state() r')).ok;
ok(st.savedDuo.length === 1 && st.savedDuo[0].run === du.run && st.savedDuo[0].host === false && st.savedDuo[0].partnerNick === 'dungeona' && st.savedDuo[0].myClass === 'cleric',
  `손님에게도 둘이 저장 ${JSON.stringify(st.savedDuo)}`);
// 둘이 이어하기: 방장 load → 손님 같은 직업으로 다시 join
const dl = (await call(a, `select public.dungeon_load('${du.run}') r`)).ok;
ok(dl?.state && dl.state.players.length === 2, '둘이 이어하기 (방장)');
ok((await err(b, `select public.dungeon_join('${du.run}', 'mage') r`)).includes('same class'), '이어할 때는 그때 직업 그대로');
const rj = (await call(b, `select public.dungeon_join('${du.run}', 'cleric') r`)).ok;
ok(rj?.state && hashState(viaJson(rj.state)) === hashState(viaJson(dl.state)), '손님 다시 들어옴 = 같은 저장 지점');
ok((await err(c, `select public.dungeon_join('${du.run}', 'mage') r`)).includes('full'), '이어하는 판에 다른 사람은 못 들어감');
// 손님이 나감 (alone): 랭킹에 안 올림, 손님은 그 뒤 장 코인 없음
const before2 = await dungeonLogs(b);
const aloneResult = { ...chunkResult(dlive), best: 999_999, cleared: dres.cleared + 1, present: [true, false], alone: true };
const fa = await svc('select public.dungeon_finish_verified($1, $2, $3, $4, null, false, $5, $6, false, $7) r',
  [a, du.run, dl.seq, (await db.query('select ticks from public.dungeon_runs where id = $1', [du.run])).rows[0].ticks + 1, '0:1', '', aloneResult]);
ok(fa.ok?.players[1].coins === 0 && (await dungeonLogs(b)) === before2, `나간 손님은 그 뒤 장 코인 없음 ${JSON.stringify(fa.ok?.players ?? fa.error)}`);
ok(fa.ok?.players.every((x: Row) => x.rank === null) === true, '손님이 나간 둘이 판도 답에 혼자 랭킹 순위가 없음');
const dr2 = await as(c, 'select score from public.dungeon_duo_ranking');
ok(dr2[0]?.score === dres.best, '혼자 계속한 둘이 판은 팀 랭킹에 안 올림');
const duoRuns = async (u: string) => ((await call(u, 'select public.dungeon_state() r')).ok?.savedDuo ?? []).map((x: Row) => x.run) as string[];
// 저장 지점에 손님이 나간(gone) 상태가 있으면 (방장이 혼자 계속하고 다음 장으로) 둘이 이어하기 목록에서 빠지고 손님 join 도 안 됨
const keepSave = (await db.query('select save_state from public.dungeon_runs where id = $1', [du.run])).rows[0].save_state as Row;
await db.query(`update public.dungeon_runs set save_state = jsonb_set(save_state, '{players,1,mode}', '"gone"') where id = $1`, [du.run]);
ok(!(await duoRuns(a)).includes(du.run) && !(await duoRuns(b)).includes(du.run), '손님이 나간 저장 지점은 savedDuo 에 없음 (방장 · 손님 모두)');
ok((await err(b, `select public.dungeon_join('${du.run}', 'cleric') r`)).includes('started'), '손님이 나간 저장 지점의 판에는 손님이 다시 못 들어감');
await db.query('update public.dungeon_runs set save_state = $2 where id = $1', [du.run, keepSave]);

// 같은 두 사람이 새 둘이 판을 시작하면 예전 둘이 저장은 닫힌다 (짝마다 하나 — savedDuo 에 낡은 판이 남지 않게). 다른 짝은 그대로
ok((await duoRuns(a)).includes(du.run) && (await duoRuns(b)).includes(du.run), '새 판 전에는 둘 다 저장이 보임');
const cu = (await call(c, `select public.dungeon_start('knight', 'duo') r`)).ok;
ok(!!(await call(a, `select public.dungeon_join('${cu.run}', 'mage') r`)).ok, '다른 사람(c)의 둘이 판에 손님으로');
ok((await duoRuns(a)).includes(du.run), '다른 짝의 새 판은 a·b 저장을 닫지 않음');
// 자리를 바꿔서 (b 가 방장, a 가 손님) 새 둘이 판
const nu = (await call(b, `select public.dungeon_start('thief', 'duo') r`)).ok;
ok((await duoRuns(a)).includes(du.run), '방장이 시작만 해서는 (손님이 아직) 예전 저장을 닫지 않음');
ok(!!(await call(a, `select public.dungeon_join('${nu.run}', 'elf') r`)).ok, '같은 두 사람이 새 둘이 판 (자리 바꿈)');
const oldRow = (await db.query('select finished_at, save_state, result from public.dungeon_runs where id = $1', [du.run])).rows[0] as Row;
ok(oldRow.finished_at !== null && oldRow.save_state === null && oldRow.result?.closed === 'new run', `예전 둘이 판 닫힘 ${JSON.stringify(oldRow.result)}`);
ok(!(await duoRuns(a)).includes(du.run) && !(await duoRuns(b)).includes(du.run), '두 사람 모두 savedDuo 에 예전 판이 없음');
ok((await err(a, `select public.dungeon_load('${du.run}') r`)).includes('already finished'), '닫힌 예전 판은 이어하기 안 됨');
const cuRow = (await db.query('select finished_at from public.dungeon_runs where id = $1', [cu.run])).rows[0] as Row;
ok(cuRow.finished_at === null, 'a·c 둘이 판은 그대로');
// 나간 손님(a)은 판 끝(엔딩)에서 판 수 · 엔딩을 받지 않는다 — 끝까지 있던 방장(c)만
const prof = async (u: string) => (await db.query('select plays, endings from public.dungeon_profiles where user_id = $1', [u])).rows[0] as Row;
const aBefore = await prof(a);
const endRes = { scores: [100, 50], path: ['rat'], chapter: 8, cleared: 8, best: 150, present: [true, false], alone: true, won: true, ending: 'pgtestend' };
const fe2 = await svc('select public.dungeon_finish_verified($1, $2, 0, 1, null, false, $3, $4, true, $5) r', [c, cu.run, '0:1', '', endRes]);
const aAfter = await prof(a);
const cAfter = await prof(c);
ok(fe2.ok?.final === true && aAfter.plays === aBefore.plays && !aAfter.endings.includes('pgtestend') && cAfter.endings.includes('pgtestend'),
  `나간 손님에게는 엔딩 · 판 수가 안 열림 ${JSON.stringify({ err: fe2.error, a: aAfter, c: cAfter })}`);

// ---------- 190: 그만뒀다 이어하기가 이어하기보다 낫지 않게 ----------
{
  // 저장 지점(1장 처음 — 아직 저장 조각 없음)에서 쓰러져 이어하기를 쓰고 그만둠 → 이어하기: 줄어든 이어하기 · 점수 0
  const r = (await call(a, `select public.dungeon_start('thief') r`)).ok;
  await backdate(r.run, 7200);
  const s = newRunState(r.seed, ['thief']);
  const pc = dieAndContinue(s);
  ok(s.continuesUsed === 1, `도적이 쓰러져 이어하기 1번 (${s.continuesUsed})`);
  const f = await finish(a, r.run, 0, pc);
  ok(!!f.ok && f.ok.saved === false, `이어하기 조각 ${f.error ?? ''}`);
  const ld1 = (await call(a, `select public.dungeon_load('${r.run}') r`)).ok;
  ok(ld1?.state && ld1.state.tick === 0 && ld1.state.continues === LIVES.continuesSolo - 1 && ld1.state.continuesUsed === 1
    && ld1.state.players[0].score === 0 && ld1.state.players[0].conts === 1,
    `저장 지점이 판 처음이어도 쓴 이어하기는 돌아오지 않음 ${JSON.stringify({ t: ld1?.state?.tick, c: ld1?.state?.continues, u: ld1?.state?.continuesUsed })}`);
  // 다시 그만뒀다 이어해도 같음 (두 번 쓰지 않음 · 되돌아가지도 않음)
  const ld2 = (await call(a, `select public.dungeon_load('${r.run}') r`)).ok;
  ok(ld2?.state && hashState(viaJson(ld2.state)) === hashState(viaJson(ld1.state)), '이어하기를 거듭해도 같은 상태');
  // 이어한 상태에서 다시 놀면 서버 = 기기
  const again2 = viaJson(ld2.state);
  const pp = playPieces(again2, 1, 1500);
  const f2 = await finish(a, r.run, ld2.seq, pp[0]);
  ok(!!f2.ok && hashState(viaJson(f2.state!)) === pp[0].hash, `이어하기 상태에서 다시 논 조각: 서버 = 기기 ${f2.error ?? ''}`);

  // 3. 빈 조각 · 명령 수
  const rr = await runRow(r.run);
  ok((await finish(a, r.run, rr.seq, { log: '', cmds: '', final: false })).error === 'bad log', '틱 없는 조각은 (끝이 아니면) Edge Function 이 거절');
  ok((await svc('select public.dungeon_finish_verified($1, $2, $3, $4, $5, false, $6, $7, false, $8) r',
    [a, r.run, rr.seq, rr.ticks, rr.state, '', '', chunkResult(viaJson(rr.state))])).error?.includes('bad result') === true, '틱 없는 조각은 SQL 도 거절');
  const junk = Array.from({ length: SERVER.cmdsBase + 2 }, () => `${rr.state.tick.toString(36)}.0.ring.0`).join(';');
  ok((await finish(a, r.run, rr.seq, { log: '0:1', cmds: junk, final: false })).error === 'bad commands', '틱에 비해 명령이 너무 많은 조각은 거절');

  // 4. 쉰 시간을 모아 한꺼번에: 판은 사흘 전에 시작했지만 앞 조각은 방금 → 10분짜리 조각은 too fast, 기다린 만큼은 됨
  const b4 = (await call(a, `select public.dungeon_start('elf') r`)).ok;
  await backdate(b4.run, 3 * 86400);
  const s4 = newRunState(b4.seed, ['elf']);
  const first = playPieces(s4, 1, 1200);
  const f4 = await finish(a, b4.run, 0, first[0]);
  ok(!!f4.ok, `사흘 전 시작한 판 첫 조각 ${f4.error ?? ''}`);
  const big = playPieces(s4, 1, 3000);
  ok(big[0]?.ticks === 3000, `50초짜리 조각 (${big[0]?.ticks}틱)`);
  // 쉰 시간은 10분까지만 모인다: 사흘 묵힌 판이라도 장부가 지금이면(앞 조각까지 다 놀았음) 바로 50초짜리는 too fast
  await db.query(`update public.dungeon_runs set paced_at = now() where id = $1`, [b4.run]);
  ok((await finish(a, b4.run, f4.ok.seq, big[0], true)).error?.includes('too fast') === true, '앞 조각 바로 뒤 50초짜리 조각은 too fast (판 시작부터 시간은 넉넉해도)');
  await wait(b4.run, 20);
ok(!!(await finish(a, b4.run, f4.ok.seq, big[0], true)).ok, '20초 기다렸으면 50초짜리 조각도 됨 (여유 30초 — 앞 조각을 올리고 다시 돌리던 시간)');
}
// 4b. 끊겼다가 밀린 조각을 잇달아: 장부가 1분 전이면 1분 · 1분 조각 두 개를 바로 이어 보내도 됨, 사흘 묵혀도 10분 넘게는 안 모임
{
  const b = (await call(a, `select public.dungeon_start('elf') r`)).ok;
  await backdate(b.run, 3 * 86400);
  const st = newRunState(b.seed, ['elf']);
  const ps = playPieces(st, 30, 45_000);
  let seq = 0; let okN = 0; let firstFail = '';
  for (const pc of ps) {
    const f = await finish(a, b.run, seq, pc, true);
    if (!f.ok) { firstFail = f.error ?? '?'; break; }
    seq = f.ok.seq; okN++;
  }
  const played = ps.slice(0, okN).reduce((t, p) => t + p.ticks, 0);
  ok(okN >= 2 && played / 60 <= 10 * 60 * 1.05 + 30, `밀린 조각 ${okN}개(${Math.round(played / 60)}초)는 받음`);
  ok(firstFail.includes('too fast') && played / 60 >= 4 * 60, `10분 넘게 모아 둔 놀이 시간은 안 받음 (${firstFail}, ${Math.round(played / 60)}초 뒤)`);
}

// ---------- 190: 둘이 판 — 이어한 뒤 다시 안 들어온 손님 · 시작한 뒤 직업 바꾸기 · rank ----------
{
  await oldCoins(a); await oldCoins(c);
  const d = (await call(a, `select public.dungeon_start('knight', 'duo') r`)).ok;
  ok(!!(await call(c, `select public.dungeon_join('${d.run}', 'cleric') r`)).ok, '손님 들어옴 (c, 성직자)');
  ok(!!(await call(c, `select public.dungeon_join('${d.run}', 'cleric') r`)).ok, '같은 직업으로 다시 join 은 됨 (시작 신호를 다시 받음)');
  ok((await err(c, `select public.dungeon_join('${d.run}', 'mage') r`)).includes('same class'), '이미 들어온 손님은 다른 직업으로 바꿀 수 없음 (seq 0)');
  ok((await runRow(d.run)).guest_class === 'cleric', '손님 직업 그대로');
  await backdate(d.run, 7200);
  const ds = newRunState(d.seed, ['knight', 'cleric']);
  const dp1: Piece[] = [];
  while (dp1.length < 12 && !(dp1.length && dp1[dp1.length - 1].save && ds.phase === 'intro' && ds.chapter === 2)) dp1.push(...playPieces(ds, 1));
  let dq2 = 0;
  for (const p of dp1) { await oldCoins(a); await oldCoins(c); const f = await finish(a, d.run, dq2, p); dq2 = f.ok?.seq ?? dq2; ok(f.ok?.players.every((x: Row) => x.rank === null) === true, `둘이 판 답의 rank 는 null ${JSON.stringify(f.ok?.players.map((x: Row) => x.rank))}`); }
  const cCoins = await dungeonLogs(c);
  const duoBefore = (await db.query('select score from public.dungeon_duo_best where run_id = $1', [d.run])).rows[0] as Row | undefined;
  const cBest = ((await db.query('select best_duo from public.dungeon_profiles where user_id = $1', [c])).rows[0] as Row).best_duo;
  // 방장만 이어하기 (손님은 안 들어옴) → 2장을 깸
  const ld3 = (await call(a, `select public.dungeon_load('${d.run}') r`)).ok;
  const ds2 = viaJson(ld3.state);
  const dp2: Piece[] = [];
  while (dp2.length < 12 && chunkResult(ds2).cleared < 2 && !isOver(ds2)) dp2.push(...playPieces(ds2, 1));
  let dq3 = ld3.seq;
  let last: any = null;
  for (const p of dp2) { await oldCoins(a); await oldCoins(c); const f = await finish(a, d.run, dq3, p); dq3 = f.ok?.seq ?? dq3; last = f.ok ?? f.error; }
  const after = await runRow(d.run);
  ok(after.cleared === 2 && after.guest_cleared === 1, `방장 혼자 2장 깸: cleared ${after.cleared}, 손님 몫 guest_cleared ${after.guest_cleared}`);
  ok((await dungeonLogs(c)) === cCoins && last?.players?.[1]?.coins === 0, `다시 안 들어온 손님은 장 코인 없음 ${JSON.stringify(last?.players)}`);
  const duoAfter = (await db.query('select score from public.dungeon_duo_best where run_id = $1', [d.run])).rows[0] as Row | undefined;
  ok((duoAfter?.score ?? 0) === (duoBefore?.score ?? 0) && last?.duoRank === null, `팀 랭킹 그대로 (${duoBefore?.score} → ${duoAfter?.score})`);
  ok(((await db.query('select best_duo from public.dungeon_profiles where user_id = $1', [c])).rows[0] as Row).best_duo === cBest, '손님 둘이 최고 그대로');
  // 방장이 벌써 조각을 보낸 뒤에야 들어오는 손님은 늦음 (그 사이 깬 장을 받지 않게)
  ok((await err(c, `select public.dungeon_join('${d.run}', 'cleric') r`)).includes('started'), '이어한 뒤 늦게 들어오는 손님은 started');
  // 다시 이어하기 → 손님이 곧바로 들어옴 → 그 뒤 깬 장은 손님 몫
  const ld4 = (await call(a, `select public.dungeon_load('${d.run}') r`)).ok;
  ok(!!(await call(c, `select public.dungeon_join('${d.run}', 'cleric') r`)).ok, '이어한 뒤 곧바로 들어온 손님');
  ok(!!(await call(c, `select public.dungeon_join('${d.run}', 'cleric') r`)).ok, '같은 손님의 다시 join 은 조각 뒤에도 됨');
  const ds3 = viaJson(ld4.state);
  const dp3: Piece[] = [];
  while (dp3.length < 12 && chunkResult(ds3).cleared < 3 && !isOver(ds3)) dp3.push(...playPieces(ds3, 1));
  let dq4 = ld4.seq;
  let got = 0;
  for (const p of dp3) { await oldCoins(a); await oldCoins(c); const f = await finish(a, d.run, dq4, p); dq4 = f.ok?.seq ?? dq4; got += f.ok?.players[1]?.coins ?? 0; last = f.ok ?? f.error; }
  const after2 = await runRow(d.run);
  ok(after2.guest_cleared === after2.cleared && got >= 1 && last?.players?.every((x: Row) => x.rank === null),
    `함께 이어한 손님은 그 뒤 깬 장 코인 (+${got}, guest_cleared ${after2.guest_cleared}/${after2.cleared})`);
}

// 혼자 랭킹 (로그인 안 해도), 게임 id
const sr = await as(null, 'select nickname, score, chapter, cls, place from public.dungeon_solo_ranking order by place');
ok(sr.length >= 1 && sr[0].nickname === 'dungeona' && sr[0].cls, `혼자 랭킹 ${JSON.stringify(sr)}`);
const counts = (await call(a, 'select public.my_play_counts() r')).ok;
ok((counts?.dungeon ?? 0) > 0, `my_play_counts 에 dungeon ${JSON.stringify(counts)}`);

// 관리자 모드 판은 프로필 진행(깬 장 · 지역 · 엔딩)을 올리지 않는다 (20261207052259_dungeon_admin_profile.sql) — 판 수 · 장 코인은 센다
{
  await db.query('update public.profiles set is_admin = true where id = $1', [c]);
  const pBefore = (await db.query('select max_chapter, regions, endings, normal_ending, true_ending, plays from public.dungeon_profiles where user_id = $1', [c])).rows[0] as Row | undefined;
  const ad = (await call(c, `select public.dungeon_start('knight', 'solo', true) r`)).ok;
  ok(typeof ad?.run === 'string', `관리자 모드 시작 ${JSON.stringify(ad)}`);
  await backdate(ad.run, 3600);
  const adRes = { scores: [0], path: ['zz_admin'], chapter: 8, cleared: 8, best: 0, won: true, trueEnd: true, ending: 'admin_end', region: 'zz_admin' };
  const af = await svc('select public.dungeon_finish_verified($1, $2, 0, 60, null, false, $3, $4, true, $5) r', [c, ad.run, '0:1', '', adRes]);
  const pAfter = (await db.query('select max_chapter, regions, endings, normal_ending, true_ending, plays from public.dungeon_profiles where user_id = $1', [c])).rows[0] as Row;
  ok(af.ok?.final === true && pAfter.max_chapter === (pBefore?.max_chapter ?? 0) && !pAfter.regions.includes('zz_admin') && !pAfter.endings.includes('admin_end')
    && pAfter.normal_ending === (pBefore?.normal_ending ?? false) && pAfter.true_ending === (pBefore?.true_ending ?? false) && pAfter.plays === (pBefore?.plays ?? 0) + 1,
    `관리자 모드 판은 진행 · 엔딩을 올리지 않음 ${JSON.stringify({ before: pBefore, after: pAfter, err: af.error })}`);
}

// 권한
ok((await call(a, `select public.dungeon_finish_verified('${a}', '${du.run}', 0, 0, null, false, '', '', true, '{}'::jsonb) r`)).error?.includes('permission') === true, '사용자는 dungeon_finish_verified 못 부름');
for (const t of ['dungeon_profiles', 'dungeon_runs', 'dungeon_run_logs', 'dungeon_duo_best']) {
  ok((await call(a, `select count(*) r from public.${t}`)).error?.includes('permission') === true, `${t} 직접 읽기 막힘`);
}
for (const fn of [`_dungeon_pay_owed('${a}')`, `_dungeon_profile('${a}')`, `_dungeon_drop_stale('${a}')`, '_dungeon_const()']) {
  ok((await call(a, `select public.${fn} r`)).error?.includes('permission') === true, `${fn} 직접 못 부름`);
}
const open = (await db.query(`select value from shipped_open where key = 'game_open:dungeon'`)).rows[0] as Row;
ok(open?.value === false, 'game_open:dungeon = 닫힘');

console.log(`${checks - fails}/${checks} 통과`);
if (fails) process.exit(1);
