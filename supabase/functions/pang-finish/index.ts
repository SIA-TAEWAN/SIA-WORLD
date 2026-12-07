/**
 * pang-finish: 시아팡팡 판 끝 기록 (179_pang_verify.sql).
 * 입력 { rules, runId, log: [줄, 칸, 줄, 칸][], won, score } (사용자 JWT로 호출). 화면은 성공한 바꾸기 순서와 자기가 본 결과만 보낸다.
 * pang_runs 에서 판(주인 · 아직 안 끝남 · 스테이지)과 서버가 고른 시드를 읽고 → 같은 엔진으로 끝까지 다시 돌려
 * (_shared/pang/verify.ts) → pang_finish_verified(service_role 만)로 별 · 최고 점수 · 목숨 · 시아코인을 저장한다.
 * 기록은 다시 돌린 결과로 한다 (기기 결과와 다르면 match false).
 * 하루 미션: 다시 돌리며 센 값(v.stats, _shared/pang/missions.ts)이 p_result 에 실려 가면 SQL 이 그날 줄에 더하고 보상한다.
 * 출력 { stars, best, gotCoin, siaCoins, lives, nextLife, lifeBack, won, score, match, missions }
 * 거절은 4xx { error: '<까닭>' } (화면은 다시 보내지 않는다), 서버 문제는 5xx (화면이 '다시 보내기'를 보여 준다).
 */
import { createClient } from 'npm:@supabase/supabase-js@2.118.0';
import { PANG_RULES, VerifyError, verifyRun } from '../_shared/pang/verify.ts';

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

/** pang_finish_verified 가 raise 하는 거절 글자 → 상태 코드 */
const REJECTS: [string, number][] = [
  ['bad run', 409],
  ['too fast', 400],
  ['bad score', 400],
];

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'method not allowed' }, 405);
  try {
    const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
    const { data: auth, error: authErr } = await sb.auth.getUser(token);
    const userId = auth?.user?.id;
    // 인증 서버가 잠깐 안 될 때(5xx · 통신 실패)는 503: 화면이 다시 보낸다
    if (!userId) return authErr && !(authErr.status && authErr.status < 500) ? json({ error: 'auth unavailable' }, 503) : json({ error: 'need login' }, 401);

    const body = await req.json().catch(() => null);
    if (body?.rules !== PANG_RULES) return json({ error: 'old rules' }, 409);
    const runId = typeof body?.runId === 'string' ? body.runId : '';
    if (!/^[0-9a-f-]{36}$/i.test(runId)) return json({ error: 'bad run' }, 400);
    const claimed = {
      won: typeof body?.won === 'boolean' ? body.won : null,
      score: Number.isInteger(body?.score) && body.score >= 0 && body.score <= 2147483647 ? (body.score as number) : null,
    };

    const { data: run, error: readErr } = await sb
      .from('pang_runs')
      .select('id, user_id, stage, seed, finished_at')
      .eq('id', runId)
      .maybeSingle();
    if (readErr) throw new Error(readErr.message);
    if (!run || run.user_id !== userId || run.finished_at || run.seed == null) return json({ error: 'bad run' }, 409);

    let v;
    try {
      v = verifyRun(Number(run.stage), Number(run.seed), body?.log);
    } catch (e) {
      if (e instanceof VerifyError) return json({ error: e.message }, 400);
      throw e;
    }

    const { data, error } = await sb.rpc('pang_finish_verified', { p_user: userId, p_run: runId, p_result: v, p_claimed: claimed, p_log: body.log });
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
