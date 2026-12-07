/**
 * fruit-finish: 시아과일 판 끝 기록 (games/fruit/PRD.md "기록과 검증").
 * 입력 { rules, runId, log: [x, 과일 단계, 시각 ms][], score, merges, maxChain, topFruit, pops: 수박 팡 시각 ms[] } (사용자 JWT로 호출).
 * 물리는 기기와 서버의 계산이 달라 다시 돌리지 않는다. fruit_runs 에서 판(주인 · 아직 안 끝남)과 서버가 고른 시드를 읽고
 * → 상식 검사 (_shared/fruit/verify.ts: 과일 순서가 시드와 같은가 · 점수가 낼 수 있는 한계 안인가)
 * → fruit_finish_verified(service_role 만)가 시간 검사를 더해 기록 · 랭킹 · 해피코인을 저장한다.
 * 검사에 걸리면 판은 끝내되 랭킹에 넣지 않는다 (verified false).
 * 수박 팡은 checkPops 를 통과한 수(melons · lastPopMs)만 넘긴다 → SQL 이 수박 보너스(하루 3번) · 하루 미션을 센다.
 * 출력 { score, verified, best, weekBest, topFruit, newBest, rank, weekRank, gotCoin, siaCoins, daily, missions }
 * 거절은 4xx { error: '<까닭>' } (화면이 보관하지 않고 버린다), 서버 문제는 5xx (화면이 보관했다 다시 보낸다).
 */
import { createClient } from 'npm:@supabase/supabase-js@2.118.0';
import { FRUIT_RULES, MAX_POPS, VerifyError, verifyRun } from '../_shared/fruit/verify.ts';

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

/** fruit_finish_verified 가 raise 하는 거절 글자 → 상태 코드 */
const REJECTS: [string, number][] = [
  ['already finished', 409],
  ['too late', 400],
  ['no run', 404],
  ['bad result', 400],
];

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'method not allowed' }, 405);
  try {
    const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
    const { data: auth, error: authErr } = await sb.auth.getUser(token);
    const userId = auth?.user?.id;
    // 인증 서버가 잠깐 안 될 때(5xx · 통신 실패)는 'need login'(4xx: 화면이 기록을 버림) 대신 503: 화면이 보관했다 다시 보낸다
    if (!userId) return authErr && !(authErr.status && authErr.status < 500) ? json({ error: 'auth unavailable' }, 503) : json({ error: 'need login' }, 401);

    const body = await req.json().catch(() => null);
    if (body?.rules !== FRUIT_RULES) return json({ error: 'old rules' }, 409);
    const runId = typeof body?.runId === 'string' ? body.runId : '';
    if (!/^[0-9a-f-]{36}$/i.test(runId)) return json({ error: 'bad run' }, 400);
    const { data: run, error: readErr } = await sb
      .from('fruit_runs')
      .select('id, user_id, seed, finished_at')
      .eq('id', runId)
      .maybeSingle();
    if (readErr) throw new Error(readErr.message);
    if (!run || run.user_id !== userId) return json({ error: 'no run' }, 404);
    if (run.finished_at) return json({ error: 'already finished' }, 409);

    let v;
    try {
      v = verifyRun(Number(run.seed), body?.log, body);
    } catch (e) {
      if (e instanceof VerifyError) return json({ error: e.message }, 400);
      throw e;
    }
    const { ok, ...v2 } = v;
    // 수박 팡 시각은 나중에 살펴볼 수 있게 판 기록(fruit_runs.pops)에 같이 남긴다 (보상은 받아들인 수 melons 만)
    const result = { ...v2, pops: Array.isArray(body?.pops) ? body.pops.slice(0, MAX_POPS) : null };

    const { data, error } = await sb.rpc('fruit_finish_verified', { p_user: userId, p_run: runId, p_result: result, p_ok: ok, p_log: body.log });
    if (error) {
      const hit = REJECTS.find(([w]) => error.message.includes(w));
      if (hit) return json({ error: hit[0] }, hit[1]);
      throw new Error(error.message);
    }
    return json(data);
  } catch (e) {
    console.error(e);
    return json({ error: 'server error' }, 500);
  }
});
