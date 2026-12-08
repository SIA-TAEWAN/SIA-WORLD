/**
 * dungeon-finish: 시아던전 판 기록 조각 (PRD "기술 구조와 서버 검증", 시아보글 bubble-finish 와 같은 방식).
 * 입력 { rules, runId, seq, log, cmds, final } (방장의 사용자 JWT 로 호출).
 *   seq   = 서버가 이미 받은 조각 수 (dungeon_start 직후 0, dungeon_load 뒤에는 그 답의 seq, 그다음은 응답의 seq 를 그대로)
 *   log   = 이 조각의 입력 기록 (_shared/dungeon/replay.ts LogWriter: "<입력 36진수>:<틱 수 36진수>" 를 ',' 로 이음, 2인은 1P | 2P << 11)
 *   cmds  = 이 조각의 명령 ("<틱 36진수>.<사람>.<종류>.<값>" 를 ';' 로 이음, 틱은 판 처음부터 센 절대 틱)
 *   final = 판 끝 (게임오버 · 엔딩 · 끝내기). 엔진이 끝났으면 final 이 아니어도 끝으로 본다
 * dungeon_runs 에서 판(방장 · 시드 · 직업 · 앞 조각까지의 상태)을 읽고 → 같은 엔진으로 이 조각을 이어서 돌려 (_shared/dungeon/server.ts) →
 * dungeon_finish_verified(service_role 만)로 상태 · 저장 지점 · 깬 장 해피코인 · 최고 점수 · (끝이면) 판 수 · 엔딩을 저장한다.
 * 2인 판은 방장 한 번으로 두 사람 모두. 조각이 장 시작 · 상점 · 갈림길 입구에서 끝나면(isSavePoint) 그 상태가 저장 지점.
 * 끝이 아니면 이어하기 상태(resumeState: 저장 지점 + 지금까지 쓴 이어하기)도 같이 저장한다 — dungeon_load 가 그것을 돌려준다.
 * 틱 없는 조각은 끝 조각만 받는다.
 * 하루 미션: 조각을 다시 돌리며 사람마다 센 통계(_shared/dungeon/missions.ts MissionTally)를 p_stats(배열, 1P · 2P 순서)로 넘긴다 —
 * 조각마다 그 조각에서 늘어난 만큼, 판 수는 끝 조각에만 (관리자 모드 판은 SQL 이 세지 않는다).
 * 출력 { seq, final, saved, chapter, cleared, newCleared, players: [{ user, score, coins, best, rank, siaCoins, missions }], duoRank, missions, result }
 * 거절은 4xx { error }, 서버 문제는 5xx (화면이 보관했다 다시 보낸다 — 같은 seq 로).
 */
import { createClient } from 'npm:@supabase/supabase-js@2.118.0';
import { ReplayError, type ClassId, type GameState } from '../_shared/dungeon/index.ts';
import { DUNGEON_RULES, chunkResult, isSavePoint, newRunState, replayChunk, resumeState } from '../_shared/dungeon/server.ts';
import { MissionTally } from '../_shared/dungeon/missions.ts';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
  auth: { persistSession: false, autoRefreshToken: false },
});

/** dungeon_finish_verified 가 raise 하는 거절 글자 → 상태 코드 */
const REJECTS: [string, number][] = [
  ['already finished', 409],
  ['stale seq', 409],
  ['no partner', 409],
  ['not host', 403],
  ['no run', 404],
  ['too fast', 400],
  ['too late', 400],
  ['bad result', 400],
];

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'method not allowed' }, 405);
  try {
    const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
    const { data: auth, error: authErr } = await sb.auth.getUser(token);
    const userId = auth?.user?.id;
    if (!userId) return authErr && !(authErr.status && authErr.status < 500) ? json({ error: 'auth unavailable' }, 503) : json({ error: 'need login' }, 401);

    const body = await req.json().catch(() => null);
    if (body?.rules !== DUNGEON_RULES) return json({ error: 'old rules' }, 409);
    const runId = typeof body?.runId === 'string' && /^[0-9a-f-]{36}$/i.test(body.runId) ? (body.runId as string) : '';
    if (!runId) return json({ error: 'bad run' }, 400);
    if (!Number.isInteger(body?.seq) || body.seq < 0) return json({ error: 'bad seq' }, 400);

    const { data: run, error: readErr } = await sb
      .from('dungeon_runs')
      .select('id, host, guest, mode, seed, host_class, guest_class, rules, seq, ticks, state, save_state, finished_at, admin')
      .eq('id', runId)
      .maybeSingle();
    if (readErr) throw new Error(readErr.message);
    if (!run) return json({ error: 'no run' }, 404);
    if (run.host !== userId) return json({ error: 'not host' }, 403);
    if (run.finished_at) return json({ error: 'already finished' }, 409);
    if (run.rules !== DUNGEON_RULES) return json({ error: 'old rules' }, 409);
    if (run.seq !== body.seq) return json({ error: 'stale seq', seq: run.seq }, 409);
    if (run.mode === 'duo' && !run.guest) return json({ error: 'no partner' }, 409);

    const classes = (run.mode === 'duo' ? [run.host_class, run.guest_class] : [run.host_class]) as ClassId[];
    const admin = run.admin === true;
    const state: GameState = run.state ?? newRunState(run.seed, classes, admin);
    let ticks: number;
    const tally = new MissionTally(classes.length);
    try {
      ticks = replayChunk(state, body?.log, body?.cmds ?? '', (s) => tally.add(s));
    } catch (e) {
      if (e instanceof ReplayError) return json({ error: 'bad log' }, 400);
      throw e;
    }
    const result = chunkResult(state);
    // 관리자 모드 판은 최고 점수 · 랭킹에 남기지 않는다 (SQL 은 best 가 지금 기록보다 클 때만 적는다)
    if (admin) result.best = 0;
    const final = body?.final === true || result.over;
    if (ticks === 0 && !final) return json({ error: 'bad log' }, 400);
    const save = !final && isSavePoint(state);
    if (final) tally.finish(state);
    state.events = [];
    // 나갔다 오면 여기서: 저장 지점 (아직 없으면 판 처음 — 그것도 장 시작) + 지금까지 쓴 이어하기
    const base: GameState | null = final ? null : save ? state : (run.save_state ?? newRunState(run.seed, classes, admin));
    const resume = base ? resumeState(base, state) : null;

    const { data, error } = await sb.rpc('dungeon_finish_verified', {
      p_user: userId, p_run: runId, p_seq: body.seq, p_ticks: Number(run.ticks) + ticks, p_state: final ? null : state, p_save: save,
      p_log: body.log, p_cmds: typeof body.cmds === 'string' ? body.cmds : '', p_final: final, p_result: result, p_resume: resume,
      p_stats: tally.stats,
    });
    if (error) {
      const hit = REJECTS.find(([w]) => error.message.includes(w));
      if (hit?.[0] === 'stale seq') {
        // 같은 seq 를 다시 보낸 요청이 앞 검사를 지나는 사이 첫 요청이 먼저 저장함 → 지금 서버 seq 를 같이 돌려줘야
        // 기기(ChunkSender)가 '서버 seq = 보낸 seq + 1' 로 보고 닿은 것으로 친다
        const { data: now } = await sb.from('dungeon_runs').select('seq').eq('id', runId).maybeSingle();
        return json(typeof now?.seq === 'number' ? { error: 'stale seq', seq: now.seq } : { error: 'stale seq' }, 409);
      }
      if (hit) return json({ error: hit[0] }, hit[1]);
      throw new Error(error.message);
    }
    return json({ ...data, result });
  } catch (e) {
    console.error(e);
    return json({ error: 'server error' }, 500);
  }
});
