/**
 * walk-finish: 시아산책 판 끝 기록 (깸 · 실패 · 포기 · 끝없는 모드).
 * 입력 { rules, runId, log } (사용자 JWT 로 호출). log = 입력 기록 (_shared/walk/config.ts 맨 위 설명).
 * walk_runs 에서 판(주인 · 아직 안 끝남 · 판 번호 · 씨앗)을 읽고 → 같은 규칙 · 같은 판 데이터로 처음부터 다시 돌려 (_shared/walk/verify.ts)
 * 결과(깸 · 점수 · 별 / 실패 · 거리)를 정한 뒤 → walk_finish_verified(service_role 만)로 진행 · 목숨 · 랭킹 · 해피코인을 저장한다.
 * 기록이 판이 끝나기 전에 멈추면 포기(실패)로 본다 — 포기도 이 함수로 보낸다 (해피코인 1개).
 * 다시 돌리며 센 하루 미션 통계(_shared/walk/missions.ts)는 p_stats 로 넘긴다 (서버가 _mission_add('walk')).
 * 오늘의 도전 판(walk_runs.daily, 끝없는 산책 + 그날 씨앗)도 같은 길: walk_finish_verified 가 갈래를 나눈다.
 * 출력: walk_finish_verified 의 결과(+ daily · missions, 20261208*_walk_daily_missions.sql) + { why, ticks, misses, gold, timeLeft } (152_walk.sql 맨 위 설명)
 * 거절은 4xx { error: '<까닭>' } (화면이 보관하지 않고 버린다), 서버 문제는 5xx (화면이 보관했다 다시 보낸다).
 */
import { createClient } from 'npm:@supabase/supabase-js@2.118.0';
import { VerifyError, WALK_RULES, verifyRun } from '../_shared/walk/verify.ts';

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

/** walk_finish_verified 가 raise 하는 거절 글자 → 상태 코드 */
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
    // 인증 서버가 잠깐 안 될 때(5xx · 통신 실패)는 503: 화면이 보관했다 다시 보낸다
    if (!userId) return authErr && !(authErr.status && authErr.status < 500) ? json({ error: 'auth unavailable' }, 503) : json({ error: 'need login' }, 401);

    const body = await req.json().catch(() => null);
    if (body?.rules !== WALK_RULES) return json({ error: 'old rules' }, 409);
    const runId = typeof body?.runId === 'string' && /^[0-9a-f-]{36}$/i.test(body.runId) ? (body.runId as string) : null;
    if (!runId) return json({ error: 'bad run' }, 400);

    const { data: run, error: readErr } = await sb
      .from('walk_runs')
      .select('id, user_id, stage, seed, finished_at')
      .eq('id', runId)
      .maybeSingle();
    if (readErr) throw new Error(readErr.message);
    if (!run || run.user_id !== userId) return json({ error: 'no run' }, 404);
    if (run.finished_at) return json({ error: 'already finished' }, 409);

    let v;
    try {
      v = verifyRun({ stage: run.stage == null ? null : Number(run.stage), seed: Number(run.seed) }, { log: body?.log, rules: body?.rules });
    } catch (e) {
      if (e instanceof VerifyError) return json({ error: e.message }, e.message === 'old rules' ? 409 : 400);
      throw e;
    }

    const { data, error } = await sb.rpc('walk_finish_verified', {
      p_user: userId, p_run: runId, p_result: v.result, p_score: v.score, p_stars: v.stars, p_ticks: v.ticks,
      p_distance: v.distance, p_log: body.log, p_stats: v.stats,
    });
    if (error) {
      const hit = REJECTS.find(([w]) => error.message.includes(w));
      if (hit) return json({ error: hit[0] }, hit[1]);
      throw new Error(error.message);
    }
    return json({ ...data, why: v.why, ticks: v.ticks, misses: v.misses, gold: v.gold, timeLeft: v.timeLeft });
  } catch (e) {
    console.error(e);
    return json({ error: 'server error' }, 500);
  }
});
