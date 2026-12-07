/**
 * traffic-finish: 시아트래픽 판 깨기 기록 (PRD 9 "진행과 검증").
 * 입력 { rules, levels, runId | null, stage, log } (사용자 JWT로 호출). log = '0r,3u,1d' 누르기 기록 (조각 번호 + 방향, 쉼표로 묶음 — _shared/traffic/config.ts).
 * traffic_runs 에서 판(주인 · 아직 안 끝남 · 시험 판인지)을, traffic_profiles 에서 그 사람의 지금 판을 읽고 →
 * 같은 규칙 · 같은 판 데이터로 처음부터 다시 돌려 (_shared/traffic/verify.ts) 하트가 남은 채로 모든 캐릭터가 판 밖으로 나갔는지 확인하고 누른 수 · 부딪힌 수를 센 뒤 →
 * traffic_finish_verified(service_role 만)로 진행 · 주간 기록 · 시아코인을 저장한다.
 * runId 가 null 이면 기기가 앞 판 기록을 못 보낸 채 이어서 깬 판 (서버는 지금 판인지만 본다).
 * 하루 미션: 다시 돌린 판의 통계(_shared/traffic/missions.ts runStats)를 p_stats 로 보내면 SQL 이 그날 줄에 더하고 보상한다 (출력 missions).
 * 출력 { verified, test, stage, cleared, rank, weekRank, gotCoin, siaCoins, taps, bumps, missions }
 * 거절은 4xx { error: '<까닭>' } (화면이 보관하지 않고 버린다), 서버 문제는 5xx (화면이 보관했다 다시 보낸다).
 */
import { createClient } from 'npm:@supabase/supabase-js@2.118.0';
import { TRAFFIC_RULES, VerifyError, verifyRun } from '../_shared/traffic/verify.ts';
import { LEVELS } from '../_shared/traffic/levels.ts';
import { runStats } from '../_shared/traffic/missions.ts';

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

/** traffic_finish_verified 가 raise 하는 거절 글자 → 상태 코드 */
const REJECTS: [string, number][] = [
  ['already finished', 409],
  ['too fast', 400],
  ['too late', 400],
  ['no run', 404],
  ['wrong stage', 409],
  ['no level', 400],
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
    if (body?.rules !== TRAFFIC_RULES) return json({ error: 'old rules' }, 409);
    const runId = body?.runId == null ? null : typeof body.runId === 'string' && /^[0-9a-f-]{36}$/i.test(body.runId) ? (body.runId as string) : '';
    if (runId === '') return json({ error: 'bad run' }, 400);

    // 다시 돌릴 판: 시험 판이면 그 판, 아니면 그 사람의 지금 판
    let serverStage: number;
    let test = false;
    if (runId) {
      const { data: run, error: readErr } = await sb
        .from('traffic_runs')
        .select('id, user_id, stage, test, finished_at')
        .eq('id', runId)
        .maybeSingle();
      if (readErr) throw new Error(readErr.message);
      if (!run || run.user_id !== userId) return json({ error: 'no run' }, 404);
      if (run.finished_at) return json({ error: 'already finished' }, 409);
      test = !!run.test;
      serverStage = Number(run.stage);
    } else {
      serverStage = 0;
    }
    if (!test) {
      const { data: prof, error: profErr } = await sb.from('traffic_profiles').select('stage').eq('user_id', userId).maybeSingle();
      if (profErr) throw new Error(profErr.message);
      const cur = Number(prof?.stage ?? 1);
      if (runId && serverStage !== cur) return json({ error: 'wrong stage' }, 409);
      serverStage = cur;
    }

    let v;
    try {
      v = verifyRun(serverStage, { stage: body?.stage, log: body?.log, rules: body?.rules, levels: body?.levels });
    } catch (e) {
      if (e instanceof VerifyError) return json({ error: e.message }, e.message === 'wrong stage' || e.message === 'new levels' ? 409 : 400);
      throw e;
    }

    const { data, error } = await sb.rpc('traffic_finish_verified', {
      p_user: userId, p_run: runId, p_stage: v.stage, p_taps: v.taps, p_bumps: v.bumps, p_log: body.log,
      // 하루 미션 통계 (시험 판이면 SQL 이 세지 않는다)
      p_stats: runStats(LEVELS[v.stage - 1], v),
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
