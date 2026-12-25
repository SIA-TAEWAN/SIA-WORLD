/**
 * tower-finish: 시아의탑 한 층 기록 검증 (181_tower_verify.sql, 시아던전 dungeon-finish 와 같은 틀).
 * 입력 { rules, runNo, end, log } (사용자 JWT 로 호출).
 *   runNo = tower_begin (또는 앞 층 tower-finish 응답의 run) 이 준 판 번호
 *   end   = 'clear' (층을 깼다) · 'dead' (쓰러졌다) · 'save' (층 안 — 메뉴·상점에서 바꾼 것 저장)
 *   log   = { rules, ticks, inputs, cmds } (_shared/tower/replay.ts Recorder)
 * tower_profiles 의 열린 판(처음 진행 run_data · 씨앗 run_seed)에서 같은 규칙으로 다시 돌려 (_shared/tower/replay.ts verifyRun) →
 * tower_finish_verified(service_role 만)로 진행 · 최고 층 · 처음 깬 층 해피코인을 저장하고, 층이 끝났으면 다음 판을 연다.
 * 층이 끝났으면(clear · dead) 하루 미션 통계(_shared/tower/missions.ts floorStats)도 넘긴다 (p_stats).
 * 출력 { bestFloor, gotCoin, siaCoins, data, run: { runNo, seed } | null, savedAt, missions }
 * 거절은 4xx { error }, 서버 문제는 5xx (화면이 보관했다 다시 보낸다).
 */
import { createClient } from 'npm:@supabase/supabase-js@2.118.0';
import { ReplayError, TOWER_RULES, verifyRun, type RunEnd } from '../_shared/tower/replay.ts';
import { floorStats } from '../_shared/tower/missions.ts';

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

/** tower_finish_verified 가 raise 하는 거절 글자 → 상태 코드 */
const REJECTS: [string, number][] = [
  ['stale run', 409],
  ['no run', 404],
  ['too fast', 400],
  ['bad result', 400],
];
const ENDS = new Set<RunEnd>(['clear', 'dead', 'save']);

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'method not allowed' }, 405);
  try {
    const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
    const { data: auth, error: authErr } = await sb.auth.getUser(token);
    const userId = auth?.user?.id;
    if (!userId) return authErr && !(authErr.status && authErr.status < 500) ? json({ error: 'auth unavailable' }, 503) : json({ error: 'need login' }, 401);

    const body = await req.json().catch(() => null);
    if (body?.rules !== TOWER_RULES) return json({ error: 'old rules' }, 409);
    const runNo = Number(body?.runNo);
    if (!Number.isSafeInteger(runNo) || runNo < 1) return json({ error: 'bad run' }, 400);
    const end = body?.end as RunEnd;
    if (!ENDS.has(end)) return json({ error: 'bad end' }, 400);

    const { data: row, error: readErr } = await sb
      .from('tower_profiles')
      .select('run_no, run_seed, run_data, run_open')
      .eq('user_id', userId)
      .maybeSingle();
    if (readErr) throw new Error(readErr.message);
    if (!row || row.run_data == null) return json({ error: 'no run' }, 404);
    if (!row.run_open || Number(row.run_no) !== runNo) return json({ error: 'stale run' }, 409);

    let v;
    try {
      v = verifyRun(row.run_data, Number(row.run_seed), body?.log, end);
    } catch (e) {
      // 어디서 어긋났는지(다시 돌리기의 까닭)는 기록에만 남긴다 — 화면에는 정해진 말만 (보안 점검 12-25)
      if (e instanceof ReplayError) {
        if (e.message !== 'old rules') console.warn(`[tower-finish] ${userId} ${runNo} 거절: ${e.message}`);
        return json({ error: e.message === 'old rules' ? 'old rules' : 'bad log' }, e.message === 'old rules' ? 409 : 400);
      }
      throw e;
    }

    const { data, error } = await sb.rpc('tower_finish_verified', {
      p_user: userId, p_run: runNo, p_end: end, p_ticks: v.ticks, p_data: v.data, p_cleared: v.cleared,
      // 하루 미션: 층이 끝난 기록(clear · dead)만, 다시 돌린 결과로 센 통계 (_shared/tower/missions.ts)
      p_stats: floorStats(v, end),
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
