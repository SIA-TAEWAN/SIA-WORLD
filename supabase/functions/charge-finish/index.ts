/**
 * charge-finish: 시아돌격대 판 끝 기록 (클리어 · 전멸 · 그만두기, 스테이지 · 끝없는 길 · 오늘의 길).
 * 입력 { rules, runId, log } (사용자 JWT 로 호출). log = 입력 기록 (_shared/charge/replay.ts 맨 위 설명).
 * charge_runs 에서 판(주인 · 아직 안 끝남 · 스테이지 · 대장 · 모드 · 오늘의 길 날짜 · 시작할 때의 강화 · 규칙 판본)을 읽고 →
 * 같은 규칙 · 같은 코스로 처음부터 다시 돌려 결과(클리어 · 대원 · 처치 · 진행도 · 거리 · 보스 · 상자 엽전 · 판 시간)를 정한 뒤 →
 * charge_finish_verified(service_role 만)로 별 · 엽전 · 해금 · 끝없는 길 최고 · 오늘의 길 순위 · 해피코인을 저장한다.
 * 기록이 판이 끝나기 전에 멈추면 그만두기(실패)로 본다.
 * 다시 돌린 판에서 만든 하루 미션 통계(_shared/charge/missions.ts)는 p_stats 로 넘긴다 (서버가 _mission_add('charge'), 결과의 result.missions).
 * 출력: charge_finish_verified 의 결과 { profile, result } + { verified: 다시 돌린 결과 }
 * 거절은 4xx { error: '<까닭>' } (화면이 보관하지 않고 버린다), 서버 문제는 5xx (화면이 보관했다 다시 보낸다).
 */
import { createClient } from 'npm:@supabase/supabase-js@2.118.0';
import { CHARGE_RULES, ReplayError, courseOf, verifyWhole, type RunMode } from '../_shared/charge/replay.ts';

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

/** charge_finish_verified 가 raise 하는 거절 글자 → 상태 코드 */
const REJECTS: [string, number][] = [
  ['already finished', 409],
  ['old rules', 409],
  ['overlap', 409],
  ['too early', 400],
  ['too late', 400],
  ['no run', 404],
  ['bad time', 400],
  ['bad result', 400],
  ['bad stage', 400],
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
    if (body?.rules !== CHARGE_RULES) return json({ error: 'old rules' }, 409);
    const runId = typeof body?.runId === 'string' && /^[0-9a-f-]{36}$/i.test(body.runId) ? (body.runId as string) : null;
    if (!runId) return json({ error: 'bad run' }, 400);

    const { data: run, error: readErr } = await sb
      .from('charge_runs')
      .select('id, user_id, stage_id, leader, mode, daily_day, upgrades, rules, finished_at')
      .eq('id', runId)
      .maybeSingle();
    if (readErr) throw new Error(readErr.message);
    if (!run || run.user_id !== userId) return json({ error: 'no run' }, 404);
    if (run.finished_at) return json({ error: 'already finished' }, 409);
    // 183 전에 시작한 판(규칙 판본 없음)이나 규칙이 바뀌기 전에 시작한 판
    if (run.rules !== CHARGE_RULES) return json({ error: 'old rules' }, 409);

    const course = courseOf(String(run.stage_id), run.mode as RunMode, run.daily_day == null ? null : String(run.daily_day).slice(0, 10));
    if (!course) return json({ error: 'bad stage' }, 400);
    const upgrades = run.upgrades && typeof run.upgrades === 'object' ? (run.upgrades as Record<string, number>) : {};

    let v;
    try {
      v = verifyWhole(course, String(run.leader), upgrades, body?.log);
    } catch (e) {
      if (e instanceof ReplayError) return json({ error: e.message }, 400);
      throw e;
    }

    const { data, error } = await sb.rpc('charge_finish_verified', {
      p_user: userId, p_run: runId, p_rules: CHARGE_RULES, p_ticks: v.ticks, p_cleared: v.cleared, p_troops: v.troops, p_kills: v.kills,
      p_progress: v.progress, p_meters: v.meters, p_bosses: v.bosses, p_crate: v.crate, p_stats: v.stats,
    });
    if (error) {
      const hit = REJECTS.find(([w]) => error.message.includes(w));
      if (hit) return json({ error: hit[0] }, hit[1]);
      throw new Error(error.message);
    }
    return json({ ...data, verified: v });
  } catch (e) {
    console.error(e);
    return json({ error: 'server error' }, 500);
  }
});
