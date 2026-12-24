/**
 * hduel-finish: 엘리멘탈 듀얼 판 끝 기록 ('끝에 재생', 본보기 block-finish).
 * 입력 { rules, runId, log: 입력[] } (사용자 JWT로 호출). 화면은 판에서 한 입력(소환 · 옮기기 · 고르기 · 준비 · 강화)만 보낸다.
 * hduel_runs 에서 판(주인 · 아직 안 끝남)과 서버가 정한 씨앗 · 내 덱 · 상대 덱을 읽고 → 같은 규칙 코드로 처음부터 다시 돌려
 * (_shared/hduel/match.ts verifyRun) → hduel_finish_verified(service_role 만)로 승패 · 승리 수 · 랭킹 점수 · 해피코인 · 하루 미션을 저장한다.
 * 출력 { winner, counted, gotCoin, delta, profile, missions }
 * 거절은 4xx { error: '<까닭>' } (화면이 다시 보내지 않는다), 서버 문제는 5xx (화면이 몇 번 다시 보낸다).
 */
import { createClient } from 'npm:@supabase/supabase-js@2.118.0';
import { HDUEL_RULES } from '../_shared/hduel/data.ts';
import { RuleError, aiDeck, verifyRun } from '../_shared/hduel/match.ts';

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

/** hduel_finish_verified 가 raise 하는 거절 글자 → 상태 코드 */
const REJECTS: [string, number][] = [
  ['already finished', 409],
  ['too fast', 400],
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
    // 인증 서버가 잠깐 안 될 때(5xx · 통신 실패)는 'need login'(4xx) 대신 503: 화면이 다시 보낸다
    if (!userId) return authErr && !(authErr.status && authErr.status < 500) ? json({ error: 'auth unavailable' }, 503) : json({ error: 'need login' }, 401);

    const body = await req.json().catch(() => null);
    if (body?.rules !== HDUEL_RULES) return json({ error: 'old rules' }, 409);
    const runId = typeof body?.runId === 'string' ? body.runId : '';
    if (!/^[0-9a-f-]{36}$/i.test(runId)) return json({ error: 'bad run' }, 400);

    const { data: run, error: readErr } = await sb
      .from('hduel_runs')
      .select('id, user_id, seed, deck, opp_kind, opp_deck, level, finished_at')
      .eq('id', runId)
      .maybeSingle();
    if (readErr) throw new Error(readErr.message);
    if (!run || run.user_id !== userId) return json({ error: 'no run' }, 404);
    if (run.finished_at) return json({ error: 'already finished' }, 409);

    const seed = Number(run.seed);
    let v;
    try {
      // AI 의 덱은 씨앗에서 나온다 (화면 net/api.ts 와 같은 식), 저장된 덱 대결은 시작할 때 적어 둔 덱
      v = verifyRun(seed, run.deck, run.opp_deck ?? aiDeck(seed, run.opp_kind), run.opp_kind, body?.log, run.level ?? 0);
    } catch (e) {
      if (e instanceof RuleError) return json({ error: 'bad log' }, 400);
      throw e;
    }

    const { data, error } = await sb.rpc('hduel_finish_verified', {
      p_user: userId, p_run: runId, p_result: { winner: v.winner, rounds: v.rounds, stats: v.stats }, p_log: body.log,
    });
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
