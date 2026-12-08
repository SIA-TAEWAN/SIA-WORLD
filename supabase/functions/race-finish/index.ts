/**
 * race-finish: 시아레이스 완주 기록 (오늘의 도전).
 * 입력 { rules, room, round, day, char, ms, presses } (사용자 JWT 로 호출).
 *   presses = 한 판 동안 실제로 들어간 누름 [[걸음 번호(GO 뒤 첫 걸음 = 1), 0 출발 · 1 점프 · 2 슬라이딩], …]
 * 그날 트랙에서 같은 계산으로 처음부터 다시 달려 (_shared/race/verify.ts) 도착 기록을 정하고 → 기기가 본 기록(ms)과 같을 때만
 * race_finish_verified(service_role 만, 182_race_verify.sql)로 역대 기록 · 해피코인 · 고양이 판 수 · 오늘의 도전 · 주간 · 고스트를 남긴다.
 * 다시 달리며 센 하루 미션 통계(_shared/race/missions.ts)는 p_stats 로 넘긴다 (서버가 _mission_add('race')).
 * 출력: race_finish_verified 의 결과 { accepted, time_ms, best_ms, improved, plays, day, daily, ghost_saved, missions }
 * 거절은 4xx { error: '<까닭>' } (화면이 다시 보내지 않는다), 서버 문제는 5xx (화면이 잠깐 뒤 다시 보낸다).
 */
import { createClient } from 'npm:@supabase/supabase-js@2.118.0';
import { RACE_RULES, VerifyError, verifyRun } from '../_shared/race/verify.ts';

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

/** race_finish_verified 가 raise 하는 거절 글자 → 상태 코드 */
const REJECTS: [string, number][] = [
  ['already submitted', 409],
  ['old rules', 409],
  ['locked character', 403],
  ['bad character', 400],
  ['not daily', 400],
  ['not yours', 403],
  ['no round', 404],
  ['bad time', 400],
  ['bad day', 400],
  ['bad log', 400],
  ['need login', 401],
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
    if (body?.rules !== RACE_RULES) return json({ error: 'old rules' }, 409);
    const room = typeof body?.room === 'string' ? (body.room as string) : '';
    const round = Number.isInteger(body?.round) ? (body.round as number) : null;
    const char = typeof body?.char === 'string' ? (body.char as string) : '';
    if (!/^daily[a-z0-9]{4,19}$/.test(room) || round === null || !char) return json({ error: 'bad request' }, 400);

    let v;
    try {
      v = verifyRun({ rules: body.rules, day: body.day, presses: body.presses, ms: body.ms });
    } catch (e) {
      if (e instanceof VerifyError) return json({ error: e.message }, e.message === 'old rules' ? 409 : 400);
      throw e;
    }

    const { data, error } = await sb.rpc('race_finish_verified', {
      p_user: userId, p_room_key: room, p_round: round, p_day: body.day, p_character: char, p_time_ms: v.ms,
      p_presses: v.presses, p_rules: RACE_RULES, p_stats: v.stats,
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
