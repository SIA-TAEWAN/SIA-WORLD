/**
 * war-finish: 시아대전 혼자 하기 판 끝 기록 (이김 · 짐 · 무승부 · 항복).
 * 입력 { rules, runId, log } (사용자 JWT 로 호출). log = 한 판의 행동 배열 (_shared/war/run.ts 맨 위 설명, SoloAct[]).
 * war_runs 에서 판(주인 · 아직 안 끝남 · 난이도 · 진영 · 씨앗)을 읽고 → 같은 규칙으로 처음부터 다시 돌려 (_shared/war/run.ts verifySolo)
 * 결과(이긴 진영 · 까닭 · 턴)를 정한 뒤 → war_finish_verified(service_role 만)로 별 · 기록 · 해피코인을 저장한다.
 * 기록이 판이 끝나기 전에 멈추면 항복(짐)으로 본다 — 항복도 이 함수로 보낸다 (해피코인 1개).
 * 출력: war_finish_verified 의 결과 + { regions, played, auto } (156_war.sql 맨 위 설명). 결과의 missions = 하루 미션 (_shared/war/missions.ts, 안 센 판은 null)
 * 거절은 4xx { error: '<까닭>' } (화면이 보관하지 않고 버린다), 서버 문제는 5xx (화면이 보관했다 다시 보낸다).
 *
 * 1:1 대전 (mode 'pvp'): { mode: 'pvp', rules, room: '<방 코드>:<판 번호>', log: DuelAct[] } (seed · players 를 보내도 쓰지 않는다)
 *   판은 서버가 연 것만 (178_war_pvp_match.sql: war_pvp_open 이 씨앗 · 두 사람을 정하고 war_pvp_join 으로 손님이 들어온 판).
 *   씨앗 · 두 사람은 war_pvp_matches 에서 읽고, 보낸 사람이 두 사람 중 하나여야 한다. _shared/war/duel.ts checkPvpReport 가
 *   기록을 처음부터 다시 돌려 이긴 진영을 정하고 war_pvp_report_verified(room, user, claim, turns) 로 보낸다
 *   (진 사람의 결과 · 두 사람이 같은 결과면 기록, 어긋나면 남기지 않음, 이긴 사람만 보냈으면 잠깐 기다렸다 기록).
 *   출력: { recorded, pending, disputed, winnerWins, gotCoin(부른 사람이 해피코인을 받았는가), missions(부른 사람의 하루 미션, 판이 기록됐을 때), winner(청 0 · 홍 1 · 무승부 -1), why, turns,
 *           quick(빠른 대전 판인가 — war_quick_open 이 연 판), rated(부른 사람의 실력 점수 {before, after} · 점수가 없는 까닭 {skip: 'pair' | 'gone'} · 아직 기록 전이면 null) }.
 *   실력 점수는 SQL 이 판을 전적에 넣는 그때(_war_pvp_record → _war_rate) 정한다 — 이 함수는 결과를 그대로 실어 보낼 뿐이다.
 *   하루 미션 통계는 두 사람 몫(p_stats [청, 홍])을 보내고, SQL 이 판이 기록될 때(_war_pvp_record) 두 사람 모두에게 더한다.
 */
import { createClient } from 'npm:@supabase/supabase-js@2.118.0';
import { VerifyError, verifySolo } from '../_shared/war/run.ts';
import { WAR_RULES_OK } from '../_shared/war/config.ts';
import { PVP_ROOM, checkPvpReport } from '../_shared/war/duel.ts';
import type { Difficulty, Side } from '../_shared/war/config.ts';
import { missionStats } from '../_shared/war/missions.ts';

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
    if (body?.mode === 'pvp') {
      const room = typeof body.room === 'string' && PVP_ROOM.test(body.room) ? (body.room as string) : null;
      if (!room) return json({ error: 'bad game' }, 400);
      const { data: m, error: mErr } = await sb.from('war_pvp_matches').select('blue, red, seed, rules, joined_at').eq('room_key', room).maybeSingle();
      if (mErr) throw new Error(mErr.message);
      if (!m) return json({ error: 'no game' }, 404);
      // 1:1 은 AI 가 없어 규칙 6 · 7 이 똑같이 다시 돌아간다 (config.ts WAR_RULES_OK)
      if (!WAR_RULES_OK.includes(m.rules)) return json({ error: 'old rules' }, 409);
      if (!m.joined_at) return json({ error: 'not joined' }, 409);
      // 씨앗 · 두 사람은 서버가 정한 것 (기기가 보낸 것은 쓰지 않는다)
      const c = checkPvpReport({ ...body, seed: m.seed, players: [m.blue, m.red] }, userId);
      if (!c.ok) return json({ error: c.error }, c.status);
      const info = { winner: c.result.winner, why: c.result.why, turns: c.turns };
      // 하루 미션: 두 사람(청 · 홍)의 통계. SQL 이 판이 기록될 때만 두 사람에게 더한다
      const stats = [missionStats(c.result, 0, null), missionStats(c.result, 1, null)];
      const { data, error } = await sb.rpc('war_pvp_report_verified', {
        p_room: room, p_user: userId, p_claim: c.result.winner, p_turns: c.turns, p_stats: stats,
      });
      if (error) {
        for (const w of ['bad result', 'no game', 'not joined']) if (error.message.includes(w)) return json({ error: w }, w === 'no game' ? 404 : w === 'not joined' ? 409 : 400);
        throw new Error(error.message);
      }
      const d = (data ?? {}) as Record<string, unknown>;
      return json({
        recorded: d.recorded === true, pending: d.pending === true, disputed: d.disputed === true, winnerWins: d.winnerWins ?? null, gotCoin: d.gotCoin === true, missions: d.missions ?? null,
        // 빠른 대전 판인가 · 내 실력 점수 변화 ({before, after} · 점수가 없는 까닭 {skip} · 아직 기록 전이면 null) — 정하는 것은 SQL 이다
        quick: d.quick === true, rated: d.rated ?? null,
        ...info,
      });
    }
    // 규칙 6 으로 시작한 판(저장해 둔 판 · 배포 때 두던 탭)은 예전 AI 로 다시 돌린다 (run.ts verifySolo).
    // war_runs 에 판본을 따로 적지 않아 기기가 보낸 판본을 믿는다 (친목용: 조작 방지는 가볍게 — 6 을 골라도 예전 AI 와 싸우는 것뿐)
    if (!WAR_RULES_OK.includes(body?.rules)) return json({ error: 'old rules' }, 409);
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
      // 하루 미션: 다시 돌린 판의 통계 (_shared/war/missions.ts)
      p_stats: missionStats(v, v.side, v.difficulty),
    });
    if (error) {
      const hit = REJECTS.find(([w]) => error.message.includes(w));
      if (hit) return json({ error: hit[0] }, hit[1]);
      throw new Error(error.message);
    }
    return json({ ...data, regions: v.regions, played: v.played, auto: v.auto });
  } catch (e) {
    console.error(e);
    return json({ error: 'server error' }, 500);
  }
});
