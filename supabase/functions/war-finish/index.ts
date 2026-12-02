/**
 * war-finish: 시아대전 혼자 하기 판 끝 기록 (이김 · 짐 · 무승부 · 항복).
 * 입력 { rules, runId, log } (사용자 JWT 로 호출). log = 한 판의 행동 배열 (_shared/war/run.ts 맨 위 설명, SoloAct[]).
 * war_runs 에서 판(주인 · 아직 안 끝남 · 난이도 · 진영 · 씨앗)을 읽고 → 같은 규칙으로 처음부터 다시 돌려 (_shared/war/run.ts verifySolo)
 * 결과(이긴 진영 · 까닭 · 턴)를 정한 뒤 → war_finish_verified(service_role 만)로 별 · 기록 · 시아코인을 저장한다.
 * 기록이 판이 끝나기 전에 멈추면 항복(짐)으로 본다 — 항복도 이 함수로 보낸다 (시아코인 1개).
 * 출력: war_finish_verified 의 결과 + { regions, played, auto } (154_war.sql 맨 위 설명)
 * 거절은 4xx { error: '<까닭>' } (화면이 보관하지 않고 버린다), 서버 문제는 5xx (화면이 보관했다 다시 보낸다).
 */
import { createClient } from 'npm:@supabase/supabase-js@2.118.0';
import { VerifyError, WAR_RULES, verifySolo } from '../_shared/war/run.ts';
import type { Difficulty, Side } from '../_shared/war/config.ts';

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

/** war_finish_verified 가 raise 하는 거절 글자 → 상태 코드 */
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
    if (body?.rules !== WAR_RULES) return json({ error: 'old rules' }, 409);
    const runId = typeof body?.runId === 'string' && /^[0-9a-f-]{36}$/i.test(body.runId) ? (body.runId as string) : null;
    if (!runId) return json({ error: 'bad run' }, 400);

    const { data: run, error: readErr } = await sb
      .from('war_runs')
      .select('id, user_id, difficulty, side, seed, finished_at')
      .eq('id', runId)
      .maybeSingle();
    if (readErr) throw new Error(readErr.message);
    if (!run || run.user_id !== userId) return json({ error: 'no run' }, 404);
    if (run.finished_at) return json({ error: 'already finished' }, 409);

    let v;
    try {
      v = verifySolo(
        { seed: Number(run.seed), difficulty: run.difficulty as Difficulty, side: Number(run.side) as Side },
        { log: body?.log, rules: body?.rules },
      );
    } catch (e) {
      if (e instanceof VerifyError) return json({ error: e.message }, e.message === 'old rules' ? 409 : 400);
      throw e;
    }

    const result = v.winner === -1 ? 'draw' : v.playerWon ? 'win' : 'lose';
    const { data, error } = await sb.rpc('war_finish_verified', {
      p_user: userId, p_run: runId, p_result: result, p_why: v.why, p_turns: v.turns, p_log: body.log,
    });
    if (error) {
      const hit = REJECTS.find(([w]) => error.message.includes(w));
      if (hit) return json({ error: hit[0] }, hit[1]);
      throw new Error(error.message);
    }
    return json({ ...data, regions: v.regions, played: v.played, auto: v.auto });
  } catch (e) {
    console.error(e);
    return json({ error: 'server error', detail: String((e as Error)?.message ?? e).slice(0, 200) }, 500);
  }
});
