/**
 * tank-finish: 시아탱크 판 끝 기록 (185_tank_verify.sql). 화면이 사용자 JWT 로 부른다.
 *
 * 백발백중 혼자 · 한 기기 둘이서: { mode: 'target', rules, runId, log }
 *   tank_target_runs 에서 판(주인 · 씨앗 · 사람 수)을 읽고 → 같은 규칙으로 처음부터 다시 돌려 (_shared/tank/replay.ts replayTarget)
 *   1P 점수를 정한 뒤 → tank_target_finish_verified(service_role 만)로 기록 · 해피코인. 출력 { score, best, plays }
 *
 * 온라인 판: { mode: 'match', rules, room: <방 id>, gameNo, log }
 *   판은 서버가 연 것만 (start_game 이 tank_matches 에 씨앗 · 사람 · 탱크 · 아이템 · 맵 · 모드 · 바람을 남긴다).
 *   보낸 사람이 그 판 사람이어야 하고, 기록을 처음부터 다시 돌려(replayRoom) 이긴 팀(백발백중 방은 보낸 사람의 점수)을 정해
 *   tank_match_report_verified 로 보낸다 (진 팀의 결과 · 모두 같은 결과면 기록, 어긋나면 남기지 않음 + pvp_disputes,
 *   이긴 팀만 보냈으면 나머지가 스스로 나갔거나 판을 연 지 60분이 지나야 기록 — 20261224234418_tank_claim_settle.sql).
 *   출력 { recorded, pending, disputed, winner, gotCoin, turns } (+ 백발백중 방 { score, best })
 *
 * AI 1:1 (보통 · 어려움, 전적 · 해피코인에 반영되는 판 · 187_tank_ai_verify.sql): { mode: 'ai', rules, id, log }
 *   판은 tank_ai_start 가 연 것만 (ai_matches 의 씨앗 · setup: 내 탱크 · 아이템 · AI 탱크 · 맵 · 바람 · 서든데스 · 관리자).
 *   내 턴은 기록대로, AI 턴은 서버가 AI 를 직접 돌려 기록과 똑같은지 본다 (replayAi). 한 번에 AI 턴 AI_TURNS_PER_CALL 개까지:
 *   남으면 확인한 곳을 tank_ai_progress_verified 로 남기고 { more: true, turns } — 화면이 같은 기록으로 다시 부른다.
 *   끝까지 맞으면 ai_match_finish_verified(이기면 true · 지면 false · 무승부 null)로 전적 · 해피코인. 출력은 그 함수의 답.
 *
 * 하루 미션 (_shared/tank/missions.ts): 온라인 판 · AI 판 모두 내 자리의 판 통계를 p_stats 로 넘기고, 답에 missions (안 센 판은 null).
 *
 * 거절은 4xx { error: '<까닭>' } (화면이 다시 보내지 않는다), 서버 문제는 5xx (화면이 몇 번 다시 보낸다).
 */
import { createClient } from 'npm:@supabase/supabase-js@2.118.0';
import { AI_TURNS_PER_CALL, TANK_RULES, VerifyError, replayAi, replayRoom, replayTarget, type AiGame, type AiProgress } from '../_shared/tank/replay.ts';
import { missionStats } from '../_shared/tank/missions.ts';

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

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** SQL 이 raise 하는 거절 글자 → 상태 코드 */
const REJECTS: [string, number][] = [
  ['already finished', 409],
  ['too fast', 400],
  ['too late', 400],
  ['no run', 404],
  ['no game', 404],
  ['bad result', 400],
  ['too early', 400],
  ['no match', 404],
];
const rejectOf = (msg: string) => REJECTS.find(([w]) => msg.includes(w));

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
    if (body?.rules !== TANK_RULES) return json({ error: 'old rules' }, 409);

    if (body?.mode === 'target') {
      const runId = typeof body.runId === 'string' && UUID.test(body.runId) ? (body.runId as string) : null;
      if (!runId) return json({ error: 'bad run' }, 400);
      const { data: run, error: readErr } = await sb
        .from('tank_target_runs')
        .select('id, user_id, seed, players, rules, finished_at')
        .eq('id', runId)
        .maybeSingle();
      if (readErr) throw new Error(readErr.message);
      if (!run || run.user_id !== userId) return json({ error: 'no run' }, 404);
      if (run.finished_at) return json({ error: 'already finished' }, 409);
      if (run.rules !== TANK_RULES) return json({ error: 'old rules' }, 409);
      let v;
      try {
        v = replayTarget(Number(run.seed), Number(run.players), body.log);
      } catch (e) {
        if (e instanceof VerifyError) return json({ error: e.message }, 400);
        throw e;
      }
      // 다섯 발을 다 쏘기 전에 멈춘 기록은 받지 않는다 (판이 끝나야 점수가 정해진다)
      if (!v.done) return json({ error: 'not finished' }, 400);
      const { data, error } = await sb.rpc('tank_target_finish_verified', { p_user: userId, p_run: runId, p_score: v.score, p_turns: v.turns });
      if (error) {
        const hit = rejectOf(error.message);
        if (hit) return json({ error: hit[0] }, hit[1]);
        throw new Error(error.message);
      }
      return json(data);
    }

    if (body?.mode === 'match') {
      const room = typeof body.room === 'string' && UUID.test(body.room) ? (body.room as string) : null;
      const gameNo = Number.isInteger(body.gameNo) && body.gameNo > 0 ? (body.gameNo as number) : null;
      if (!room || gameNo === null) return json({ error: 'bad game' }, 400);
      const { data: m, error: mErr } = await sb
        .from('tank_matches')
        .select('id, seed, rules, map, mode, wind, players, practice')
        .eq('room_id', room)
        .eq('game_no', gameNo)
        .maybeSingle();
      if (mErr) throw new Error(mErr.message);
      if (!m) return json({ error: 'no game' }, 404);
      if (m.rules !== TANK_RULES) return json({ error: 'old rules' }, 409);
      const players = (Array.isArray(m.players) ? m.players : []) as { id?: string; tank: string; team: number; items?: unknown }[];
      const me = players.findIndex((p) => p.id === userId);
      if (me < 0) return json({ error: 'no game' }, 404);
      let v;
      try {
        // 씨앗 · 사람 · 탱크 · 아이템은 서버가 정한 것 (기기가 보낸 것은 쓰지 않는다)
        v = replayRoom({ seed: Number(m.seed), map: m.map, mode: m.mode, wind: m.wind, players }, body.log);
      } catch (e) {
        if (e instanceof VerifyError) return json({ error: e.message }, 400);
        throw e;
      }
      if (v.winner === null) return json({ error: 'not finished' }, 400);
      const score = m.practice ? v.match.tanks[me].damageDealt : null;
      const { data, error } = await sb.rpc('tank_match_report_verified', {
        p_match: m.id, p_user: userId, p_claim: m.practice ? null : v.winner, p_turns: v.turns, p_score: score,
        // 하루 미션: 내 자리의 판 통계 (SQL 이 판이 기록되고 같은 결과를 보낸 사람에게만 _mission_add('tank'))
        p_stats: m.practice ? null : missionStats(v.match, me, v.winner),
      });
      if (error) {
        const hit = rejectOf(error.message);
        if (hit) return json({ error: hit[0] }, hit[1]);
        throw new Error(error.message);
      }
      return json({ ...(data as Record<string, unknown>), winner: v.winner, turns: v.turns });
    }

    if (body?.mode === 'ai') {
      const id = typeof body.id === 'string' && UUID.test(body.id) ? (body.id as string) : null;
      if (!id) return json({ error: 'no match' }, 404);
      const { data: m, error: mErr } = await sb
        .from('ai_matches')
        .select('id, user_id, game, seed, setup, progress, finished_at')
        .eq('id', id)
        .maybeSingle();
      if (mErr) throw new Error(mErr.message);
      // 없는 판 · 남의 판 · tank_ai_start 로 열지 않은 판(씨앗 없음)은 같은 답
      if (!m || m.user_id !== userId || m.game !== 'tank' || m.seed === null || !m.setup) return json({ error: 'no match' }, 404);
      if (m.finished_at) return json({ error: 'already finished' }, 409);
      const st = m.setup as Record<string, unknown>;
      if (st.rules !== TANK_RULES) return json({ error: 'old rules' }, 409);
      const game: AiGame = {
        seed: Number(m.seed),
        difficulty: String(st.difficulty),
        tank: String(st.tank),
        items: st.items,
        oppTank: String(st.opp_tank),
        map: String(st.map),
        wind: String(st.wind),
        sudden: st.sudden === true,
        admin: st.admin === true,
      };
      const from = (m.progress ?? null) as AiProgress | null;
      let v;
      try {
        v = await replayAi(game, body.log, from, AI_TURNS_PER_CALL);
      } catch (e) {
        if (e instanceof VerifyError) return json({ error: e.message }, 400);
        throw e;
      }
      if (!v.done) {
        const { error } = await sb.rpc('tank_ai_progress_verified', { p_user: userId, p_id: id, p_from: from?.turns ?? 0, p_progress: v.progress });
        if (error) throw new Error(error.message);
        return json({ more: true, turns: v.progress.turns });
      }
      if (v.winner === null) return json({ error: 'not finished' }, 400);
      const { data, error } = await sb.rpc('ai_match_finish_verified', {
        p_user: userId, p_id: id, p_won: v.winner === -1 ? null : v.winner === 0,
        // 하루 미션: 내 자리(0)의 판 통계 (SQL 이 무승부 · 관리자 판은 빼고 _mission_add('tank'))
        p_stats: missionStats(v.match, 0, v.winner),
      });
      if (error) {
        const hit = rejectOf(error.message);
        if (hit) return json({ error: hit[0] }, hit[1]);
        throw new Error(error.message);
      }
      return json({ ...(data as Record<string, unknown>), winner: v.winner, turns: v.turns });
    }

    return json({ error: 'bad mode' }, 400);
  } catch (e) {
    console.error(e);
    return json({ error: 'server error' }, 500);
  }
});
