/**
 * yokai-finish: 시아요괴행 판 끝 기록 (깸 · 게임 오버 · 포기).
 * 입력 { rules, runId, log } (사용자 JWT 로 호출). log = 입력 기록 (_shared/yokai/config.ts 맨 위 설명).
 * yokai_runs 에서 판(주인 · 아직 안 끝남 · 맵 · 캐릭터 · 씨앗)을 읽고 → 같은 규칙 · 같은 맵 데이터로 처음부터 다시 돌려 (_shared/yokai/verify.ts)
 * 결과(깸 · 시간 · 죽은 수 · 점수 · 도감)를 정한 뒤 → yokai_finish_verified(service_role 만)로 진행 · 기록 · 랭킹 · 해피코인을 저장한다.
 * 기록이 판이 끝나기 전에 멈추면 포기(실패)로 본다 — 포기도 이 함수로 보낸다.
 * 하루 미션 통계(_shared/yokai/missions.ts missionStats)도 다시 돌린 결과로 만들어 p_stats 로 넘긴다.
 * 출력: yokai_finish_verified 의 결과(missions 포함) + { why, kills, treasure, timeBonus, noDeathBonus, rawScore } (20261208030521_yokai.sql 맨 위 설명)
 * 거절은 4xx { error: '<까닭>' } (화면이 보관하지 않고 버린다), 서버 문제는 5xx (화면이 보관했다 다시 보낸다).
 */
import { createClient } from 'npm:@supabase/supabase-js@2.118.0';
import { VerifyError, YOKAI_RULES, verifyRun } from '../_shared/yokai/verify.ts';
import { missionStats } from '../_shared/yokai/missions.ts';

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

/** yokai_finish_verified 가 raise 하는 거절 글자 → 상태 코드 */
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
    if (body?.rules !== YOKAI_RULES) return json({ error: 'old rules' }, 409);
    const runId = typeof body?.runId === 'string' && /^[0-9a-f-]{36}$/i.test(body.runId) ? (body.runId as string) : null;
    if (!runId) return json({ error: 'bad run' }, 400);

    const { data: run, error: readErr } = await sb
      .from('yokai_runs')
      .select('id, user_id, map, character, seed, finished_at')
      .eq('id', runId)
      .maybeSingle();
    if (readErr) throw new Error(readErr.message);
    if (!run || run.user_id !== userId) return json({ error: 'no run' }, 404);
    if (run.finished_at) return json({ error: 'already finished' }, 409);

    let v;
    try {
      v = verifyRun({ map: Number(run.map), char: String(run.character), seed: Number(run.seed) }, { log: body?.log, rules: body?.rules });
    } catch (e) {
      if (e instanceof VerifyError) return json({ error: e.message }, e.message === 'old rules' ? 409 : 400);
      throw e;
    }

    const { data, error } = await sb.rpc('yokai_finish_verified', {
      p_user: userId, p_run: runId, p_result: v.result, p_ticks: v.ticks, p_deaths: v.deaths, p_score: v.score,
      p_codex: v.codex, p_log: body.log,
      // 하루 미션: 다시 돌린 결과로 센 판 통계 (SQL 이 _mission_add('yokai'))
      p_stats: missionStats(v),
    });
    if (error) {
      const hit = REJECTS.find(([w]) => error.message.includes(w));
      if (hit) return json({ error: hit[0] }, hit[1]);
      throw new Error(error.message);
    }
    return json({
      ...data, why: v.why, kills: v.kills, treasure: v.treasure, timeBonus: v.timeBonus, noDeathBonus: v.noDeathBonus, rawScore: v.score,
    });
  } catch (e) {
    console.error(e);
    return json({ error: 'server error' }, 500);
  }
});
