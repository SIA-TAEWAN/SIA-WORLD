/**
 * bubble-finish: 시아보글 판 기록 조각 (PRD "기술 구조와 서버 검증").
 * 입력 { rules, runId, seq, log, final } (방장의 사용자 JWT 로 호출).
 *   seq   = 서버가 이미 받은 조각 수 (bubble_start 직후 0, 응답의 seq 를 다음에 그대로)
 *   log   = 이 조각의 입력 기록 (_shared/bubble/replay.ts: "<입력 36진수>:<틱 수 36진수>" 를 ',' 로 이음, 2인은 1P | 2P << 4)
 *   final = 판 끝 (게임오버 · 엔딩 · 나가기). 엔진이 끝났으면 final 이 아니어도 끝으로 본다
 * bubble_runs 에서 판(방장 · 시드 · 시작 지역 · 캐릭터 · 앞 조각까지의 상태)을 읽고 → 같은 엔진으로 이 조각을 이어서 돌려 →
 * bubble_finish_verified(service_role 만)로 상태 · 해금 · (끝이면) 최고 점수 · 해피코인을 저장한다. 2인 판은 방장 한 번으로 두 사람 모두.
 * 하루 미션: 조각을 다시 돌리며 사람마다 센 통계(_shared/bubble/missions.ts MissionTally)를 p_stats(배열, 1P · 2P 순서)로 넘긴다 —
 * 조각마다 그 조각에서 늘어난 만큼, 판 수 · 한 판 점수는 끝 조각에만.
 * 출력 { seq, ticks, final, round, players: [{ user, score, gotCoin, best, rank, siaCoins, missions }], unlockedRegion, duoRank, missions, result }
 * 거절은 4xx { error }, 서버 문제는 5xx (화면이 보관했다 다시 보낸다 — 같은 seq 로).
 */
import { createClient } from 'npm:@supabase/supabase-js@2.118.0';
import { BUBBLE_RULES, LIMITS, ReplayError, createGame, isOver, replayChunk, resultOf, type GameState } from '../_shared/bubble/index.ts';
import { MissionTally } from '../_shared/bubble/missions.ts';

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

/** bubble_finish_verified 가 raise 하는 거절 글자 → 상태 코드 */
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
    if (body?.rules !== BUBBLE_RULES) return json({ error: 'old rules' }, 409);
    const runId = typeof body?.runId === 'string' && /^[0-9a-f-]{36}$/i.test(body.runId) ? (body.runId as string) : '';
    if (!runId) return json({ error: 'bad run' }, 400);
    if (!Number.isInteger(body?.seq) || body.seq < 0) return json({ error: 'bad seq' }, 400);

    const { data: run, error: readErr } = await sb
      .from('bubble_runs')
      .select('id, host, guest, mode, seed, start_region, host_char, guest_char, rules, seq, ticks, state, finished_at')
      .eq('id', runId)
      .maybeSingle();
    if (readErr) throw new Error(readErr.message);
    if (!run) return json({ error: 'no run' }, 404);
    if (run.host !== userId) return json({ error: 'not host' }, 403);
    if (run.finished_at) return json({ error: 'already finished' }, 409);
    if (run.rules !== BUBBLE_RULES) return json({ error: 'old rules' }, 409);
    if (run.seq !== body.seq) return json({ error: 'stale seq', seq: run.seq }, 409);
    if (run.mode === 'duo' && !run.guest) return json({ error: 'no partner' }, 409);

    const chars = run.mode === 'duo' ? [run.host_char, run.guest_char] : [run.host_char];
    const state: GameState = run.state ?? createGame({ seed: run.seed, startRegion: run.start_region, players: chars.map((character: string) => ({ character })) });
    let ticks: number;
    const tally = new MissionTally(chars.length);
    try {
      ticks = replayChunk(state, body?.log, undefined, (s) => tally.add(s));
    } catch (e) {
      if (e instanceof ReplayError) return json({ error: e.message }, 400);
      throw e;
    }
    const total = Number(run.ticks) + ticks;
    if (total > LIMITS.runTicks) return json({ error: 'bad log' }, 400);
    const result = resultOf(state);
    const final = body?.final === true || isOver(state);
    state.events = [];
    if (final) tally.finish(state);

    const { data, error } = await sb.rpc('bubble_finish_verified', {
      p_user: userId, p_run: runId, p_seq: body.seq, p_ticks: total, p_state: final ? null : state, p_log: body.log,
      p_final: final, p_result: result, p_stats: tally.stats,
    });
    if (error) {
      const hit = REJECTS.find(([w]) => error.message.includes(w));
      if (hit?.[0] === 'stale seq') {
        // 같은 seq 를 다시 보낸 요청이 앞 검사를 지나는 사이 첫 요청이 먼저 저장함 → 지금 서버 seq 를 같이 돌려줘야
        // 기기(ChunkSender)가 '서버 seq = 보낸 seq + 1' 로 보고 닿은 것으로 친다 (없으면 dead)
        const { data: now } = await sb.from('bubble_runs').select('seq').eq('id', runId).maybeSingle();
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
