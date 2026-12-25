/**
 * volleyball-finish: 시아배구 온라인 대전 기록 (186_volleyball_verify.sql).
 * 입력 { match: '<경기 id>', part: HostPart | GuestPart } (사용자 JWT로 호출). 두 기기가 경기 끝에(나갈 때도) 각자 자기 몫을 올린다.
 *   - 방장(왼쪽) 몫: 자기 조작이 바뀐 틱들 · 상대 패킷을 갈아 끼운 틱 · 쓴 패킷
 *   - 상대(오른쪽) 몫: 보낸 패킷 전부 · 방장에게서 받은 스냅샷 몇 개
 * volleyball_part_verified 로 몫을 남기고(처음 것만) 판의 두 몫 · 씨앗을 받아, 정할 수 있으면 정해서 volleyball_record_verified 로 기록한다:
 *   1) 한쪽이 스스로 나갔다(몫에 left) → 나간 사람 패, 남은 사람 승 (AI와 혼자 하던 중에 나간 것이면 나간 사람 패만)
 *   2) 두 몫이 모였다 → _shared/volleyball/verify.ts replayMatch 로 방장 계산을 처음부터 다시 돌려 그 점수 · 승자를 기록.
 *      어긋나면(지어낸 패킷 · 고친 조작 · 끝나지 않음 · AI가 이어받았는데 아무도 나갔다고 하지 않음) 무효
 *   3) 방장 몫만 있고 다시 돌린 결과가 방장의 패배 → 기록 (진 쪽은 거짓으로 질 까닭이 없다)
 *      (한쪽 몫에 take 만 적혀 있어도 끝까지 다시 돌려 두 몫이 맞으면 정상 경기로 기록한다 — finish.ts)
 *   4) 한쪽 몫만 있고 그 기기의 AI 가 사라진 상대를 이어받았다 → 'forfeit_later' 를 걸어 둔다
 *      (3분 뒤, 그리고 경기 시작 30분 뒤보다 이르지 않게 SQL 이 사라진 사람 패로 기록 — 20261224234421_volleyball_forfeit_floor.sql)
 *   그 밖에는 { status: 'waiting' } — 화면이 volleyball_settle 로 다시 물어본다.
 * 출력 _volleyball_result 모양 { status: 'waiting' | 'done' | 'void', wins, losses, … }
 * AI 대전은 입력 { ai: '<ai_matches id>', part: AiPart } (188, 아래 finishAi).
 * 거절은 4xx { error: '<까닭>' } (화면이 보관하지 않고 버린다), 서버 문제는 5xx (화면이 보관했다 다시 보낸다).
 */
import { createClient } from 'npm:@supabase/supabase-js@2.118.0';
import { decide, decideAi } from '../_shared/volleyball/finish.ts';
import { matchStats } from '../_shared/volleyball/missions.ts';
import { VOLLEY_RULES, VerifyError, checkAiPart, checkPart, type AiPart, type Part } from '../_shared/volleyball/verify.ts';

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

/** 한 번에 받는 몫의 크기 한도 (30분 경기도 넉넉히 들어간다) */
const MAX_BODY = 6 * 1024 * 1024;

/** SQL 이 raise 하는 거절 글자 → 상태 코드 */
const REJECTS: [string, number][] = [
  ['no match', 404],
  ['not in match', 403],
  ['bad part', 400],
  ['not live', 409],
  ['too late', 400],
  ['bad result', 400],
];

/** ai_match_finish_verified 가 raise 하는 거절 → 상태 코드 (화면 aiRecord.ts 가 같은 글자로 판단한다) */
const AI_REJECTS: [string, number][] = [
  ['no match', 404],
  ['already finished', 409],
  ['too early', 409],
  ['too late', 400],
  ['bad result', 400],
];

/**
 * AI 대전 (188_volleyball_ai_verify.sql): 입력 { ai: '<ai_matches id>', part: AiPart }.
 * 서버가 판을 열 때 정한 씨앗으로 내 조작 기록을 다시 돌려(AI 의 난수도 그 씨앗) 승패를 정하고 ai_match_finish_verified 로 기록한다.
 * 내가 나간 판(part.left)은 패배로만. 맞지 않으면 400 { error: 'bad record' } (기록 없음)
 * 끝까지 한 판은 다시 돌린 점수로 하루 미션 통계(p_stats, _shared/volleyball/missions.ts matchStats)도 보낸다 → 답에 missions.
 */
async function finishAi(userId: string, id: string, raw: unknown): Promise<Response> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return json({ error: 'no match' }, 404);
  let part: AiPart;
  try {
    part = checkAiPart(raw);
  } catch (e) {
    if (e instanceof VerifyError) return json({ error: e.message === 'old rules' ? 'old rules' : 'bad result' }, e.message === 'old rules' ? 409 : 400);
    throw e;
  }
  const { data: row, error: loadErr } = await sb.rpc('volleyball_ai_load', { p_user: userId, p_id: id });
  if (loadErr) {
    if (loadErr.message.includes('no match')) return json({ error: 'no match' }, 404);
    throw new Error(loadErr.message);
  }
  const r = row as { seed: number | null; started_ms: number; finished: boolean };
  if (r.finished) return json({ error: 'already finished' }, 409);
  if (r.seed == null) return json({ error: 'no match' }, 404);
  const d = decideAi(Number(r.seed), Number(r.started_ms), part, Date.now());
  if ('reject' in d) {
    console.warn(`[volleyball-finish] AI ${id} 거절: ${d.reject}`);
    // 까닭(d.reject)은 위 기록에만 남긴다 — 화면에는 정해진 말만 (보안 점검 12-25)
    return json({ error: 'bad result' }, 400);
  }
  const stats = d.score ? matchStats(d.score[0], d.score[1], d.won) : null;
  const { data, error } = await sb.rpc('ai_match_finish_verified', { p_user: userId, p_id: id, p_won: d.won, p_stats: stats });
  if (error) {
    const hit = AI_REJECTS.find(([w]) => error.message.includes(w));
    if (hit) return json({ error: hit[0] }, hit[1]);
    throw new Error(error.message);
  }
  return json(data);
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'method not allowed' }, 405);
  try {
    const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
    const { data: auth, error: authErr } = await sb.auth.getUser(token);
    const userId = auth?.user?.id;
    // 인증 서버가 잠깐 안 될 때(5xx · 통신 실패)는 503: 화면이 보관했다 다시 보낸다
    if (!userId) return authErr && !(authErr.status && authErr.status < 500) ? json({ error: 'auth unavailable' }, 503) : json({ error: 'need login' }, 401);

    const text = await req.text();
    if (text.length > MAX_BODY) return json({ error: 'too big' }, 413);
    let body: { match?: unknown; part?: unknown } | null = null;
    try {
      body = JSON.parse(text);
    } catch {
      return json({ error: 'bad part' }, 400);
    }
    if (typeof (body as { ai?: unknown } | null)?.ai === 'string') return await finishAi(userId, (body as { ai: string }).ai, body?.part);
    const match = typeof body?.match === 'string' ? body.match : '';
    if (!/^[0-9a-f-]{36}$/i.test(match)) return json({ error: 'no match' }, 404);
    let part: Part;
    try {
      part = checkPart(body?.part);
    } catch (e) {
      if (e instanceof VerifyError) return json({ error: e.message === 'old rules' ? 'old rules' : 'bad part' }, e.message === 'old rules' ? 409 : 400);
      throw e;
    }

    const { data: row, error: putErr } = await sb.rpc('volleyball_part_verified', { p_match: match, p_user: userId, p_part: part });
    if (putErr) {
      const hit = REJECTS.find(([w]) => putErr.message.includes(w));
      if (hit) return json({ error: hit[0] }, hit[1]);
      throw new Error(putErr.message);
    }
    const r = row as { status: string; seed: number | null; rules: number | null; live_ms: number | null; host_part: Part | null; guest_part: Part | null; result: unknown };
    if (r.status !== 'live') return json(r.result ?? { status: r.status });
    if (r.rules !== VOLLEY_RULES || r.seed == null) return json({ error: 'old rules' }, 409);

    const d = decide(Number(r.seed), Number(r.live_ms), r.host_part, r.guest_part, Date.now());
    if (!d) return json({ status: 'waiting' });
    if (d.why) console.warn(`[volleyball-finish] ${match} 무효: ${d.why}`);
    const { data, error } = await sb.rpc('volleyball_record_verified', {
      p_match: match, p_user: userId, p_kind: d.kind, p_left: d.left, p_right: d.right, p_winner_side: d.winner, p_leaver_side: d.leaver,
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
