/**
 * ace-finish: 시아에이스 판 기록 조각 (180_ace_verify.sql, 시아던전 dungeon-finish 와 같은 방식).
 * 입력 { rules, runId, seq, log, final } (사용자 JWT 로 호출).
 *   seq   = 서버가 이미 받은 조각 수 (ace_start 직후 0, 그다음은 응답의 seq 를 그대로)
 *   log   = 이 조각의 입력 기록 (_shared/ace/replay.ts LogWriter: "<입력 36진수>[*<반복>]" 를 ',' 로 이음, 'C' = 이어하기)
 *   final = 판 끝 (게임오버 · 마지막 스테이지 · 여기서 끝내기)
 * ace_runs 에서 판(주인 · 서버가 고른 씨앗 · 모드 · 기체 · 앞 조각까지의 상태)을 읽고 → 같은 시뮬레이션으로 이 조각을 이어서 돌려
 * (_shared/ace/replay.ts) → ace_finish_verified(service_role 만)로 상태 · 깬 스테이지(기체 해금) · (끝이면) 기록 · 해피코인을 저장한다.
 * 기기가 계산한 점수는 받지 않는다.
 * 판 끝이면 하루 미션 통계(_shared/ace/missions.ts missionStats)도 넘긴다 (p_stats). 오늘의 도전 판(ace_daily_start)도 같은 길이다.
 * 출력 { seq, final, cleared, unlocked: 새로 연 기체 배열, gotCoin, siaCoins, best, daily, missions, result }
 * 거절은 4xx { error }, 서버 문제는 5xx (화면이 같은 seq 로 다시 보낸다).
 */
import { createClient } from 'npm:@supabase/supabase-js@2.118.0';
import { ACE_RULES, ReplayError, RunReplay, type RunInfo, type RunJson } from '../_shared/ace/replay.ts';
import { missionStats } from '../_shared/ace/missions.ts';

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

/** ace_finish_verified 가 raise 하는 거절 글자 → 상태 코드 */
const REJECTS: [string, number][] = [
  ['already finished', 409],
  ['stale seq', 409],
  ['old rules', 409],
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
    // 인증 서버가 잠깐 안 될 때(5xx · 통신 실패)는 503: 화면이 같은 조각을 다시 보낸다
    if (!userId) return authErr && !(authErr.status && authErr.status < 500) ? json({ error: 'auth unavailable' }, 503) : json({ error: 'need login' }, 401);

    const body = await req.json().catch(() => null);
    if (body?.rules !== ACE_RULES) return json({ error: 'old rules' }, 409);
    const runId = typeof body?.runId === 'string' && /^[0-9a-f-]{36}$/i.test(body.runId) ? (body.runId as string) : '';
    if (!runId) return json({ error: 'bad run' }, 400);
    if (!Number.isInteger(body?.seq) || body.seq < 0) return json({ error: 'bad seq' }, 400);

    const { data: run, error: readErr } = await sb
      .from('ace_runs')
      .select('id, user_id, mode, difficulty, ship, first_stage, seed, rules, seq, ticks, state, finished_at')
      .eq('id', runId)
      .maybeSingle();
    if (readErr) throw new Error(readErr.message);
    if (!run || run.user_id !== userId) return json({ error: 'no run' }, 404);
    if (run.finished_at) return json({ error: 'already finished' }, 409);
    if (run.rules !== ACE_RULES || run.seed == null) return json({ error: 'old rules' }, 409);
    if (run.seq !== body.seq) return json({ error: 'stale seq', seq: run.seq }, 409);

    const info: RunInfo = { mode: run.mode, seed: Number(run.seed), ship: run.ship, difficulty: run.difficulty, firstStage: run.first_stage };
    let replay: RunReplay;
    try {
      replay = RunReplay.fromJSON(info, (run.state ?? null) as RunJson | null);
      replay.feed(body?.log);
    } catch (e) {
      if (e instanceof ReplayError) return json({ error: e.message === 'old rules' ? 'old rules' : 'bad log' }, e.message === 'old rules' ? 409 : 400);
      throw e;
    }
    const result = replay.result();
    const final = body?.final === true;

    const { data, error } = await sb.rpc('ace_finish_verified', {
      p_user: userId, p_run: runId, p_seq: body.seq, p_ticks: replay.ticks, p_state: final ? null : replay.toJSON(),
      p_log: typeof body.log === 'string' ? body.log : '', p_final: final, p_result: result,
      // 하루 미션: 판 끝에만 판 전체 통계 (SQL 이 싸우는 중에 그만둔 판은 빼고 _mission_add('ace'))
      p_stats: final ? missionStats(result) : null,
    });
    if (error) {
      const hit = REJECTS.find(([w]) => error.message.includes(w));
      if (hit?.[0] === 'stale seq') {
        // 같은 seq 를 다시 보낸 요청이 앞 검사를 지나는 사이 첫 요청이 먼저 저장함 → 지금 서버 seq 를 같이 (화면이 닿은 것으로 친다)
        const { data: now } = await sb.from('ace_runs').select('seq').eq('id', runId).maybeSingle();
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
