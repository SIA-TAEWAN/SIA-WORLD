/**
 * siege-finish: 시아공성전 판 끝 기록 (games/siege/CONTRACT.md · 20261208022333_siege.sql).
 * 사용자 JWT 로 POST.
 *
 * 혼자하기: { kind: 'solo', run, inputs } — siege_runs 에서 판(주인 · 안 끝남 · 시드 · 판 · 덱 · 레벨 · 강화 · 판본)을 읽고
 *   같은 규칙(_shared/siege)으로 다시 돌려 → siege_finish_verified(run, result) (service_role 만)
 *   → { ok, winner, stars, newStars, coins, firstClear, unlocked, codexNew, gotCoin, state }
 * 1:1: { kind: 'pvp', match, decks: [덱0, 덱1], inputs } (양쪽 입력) — siege_matches 의 시드로 다시 돌려 →
 *   siege_pvp_verified(match, reporter, result, decks): 처음 확인된 보고 하나만 기록, 다음 보고는 저장된 결과
 *   → { ok, winner, recorded, rating, delta, coins, gotCoin, state, missions }
 * 오늘의 도전 · 무한 방어 (siege_runs.kind = 'daily' | 'endless', 20261223112024_siege_fun.sql): 같은 { kind: 'solo', run, inputs } 로 온다 —
 *   판의 kind 로 설정을 만들고 (modes.ts) siege_special_verified(run, result, score) → { ok, kind, score, best, improved, place, total, coins, state }.
 *   점수 = 오늘의 도전 dailyScore(다시 돌린 결과), 무한 방어 = 버틴 틱. 엽전만 (해피코인 · 미션 없음).
 * 1:1 의 skills (편별 성 필살기) · bans (편별 금지 칸, 빠른 대전만) 는 덱처럼 보고한 기기가 보낸다 — 같은 설정으로 다시 돌린다.
 *   빠른 대전의 입력 목록은 다시 보기용으로 보관한다 (siege_replays).
 * 판본: 판의 rules 가 SIEGE_RULES 와 다르면 'old rules'. 단 SIEGE_RULES_COMPAT 의 판본이고 새 칸을 쓰지 않은 판은 받는다 (결과가 같다).
 * 하루 미션: 다시 돌린 결과로 만든 통계(_shared/siege/missions.ts missionStats)를 p_stats 로 넘긴다 (혼자하기 = 나, 1:1 = [0편, 1편]).
 * 거절은 4xx { error: '<까닭>' } ('old rules' · 'no run' · 'done' · 'bad inputs' · …, 화면은 보관하지 않고 버린다),
 * 서버 문제는 5xx (화면이 보관했다 다시 보낸다).
 */
import { createClient } from 'npm:@supabase/supabase-js@2.118.0';
import {
  ConfigError, HERO, ReplayError, SIEGE_RULES, SIEGE_RULES_COMPAT, dailyScore, isSkill, replay,
  type MatchConfig, type ReplayOutput, type SkillId,
} from '../_shared/siege/index.ts';
import { missionStats } from '../_shared/siege/missions.ts';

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

/** SQL 이 raise 하는 거절 글자 → 상태 코드 */
const REJECTS: [string, number][] = [
  ['done', 409],
  ['too fast', 400],
  ['too late', 400],
  ['no run', 404],
  ['no match', 404],
  ['not player', 403],
  ['not joined', 409],
  ['bad result', 400],
];

const isId = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v > 0;
/** 서로 다른 아는 영웅 6명 */
const isDeck = (d: unknown): d is string[] =>
  Array.isArray(d) && d.length === 6 && d.every((h) => typeof h === 'string' && !!HERO[h]) && new Set(d).size === 6;

/** 기록에 남길 결과 (영웅별 통계는 뺀다) */
const slim = (r: ReplayOutput) => ({
  winner: r.winner, ticks: r.ticks, stars: r.stars, castle: r.castle, mvp: r.mvp, foesSeen: r.foesSeen,
  bossKilled: r.bossKilled, overtime: r.overtime, quitBy: r.quitBy ?? null, hash: r.hash, wave: r.wave ?? null,
});
/** 밴 칸: -1(없음) 또는 0..5 */
const isBan = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= -1 && v <= 5;

/** 다시 돌리기. 입력 · 설정이 틀리면 { error } */
function run(cfg: MatchConfig, inputs: unknown): ReplayOutput | { error: string } {
  try {
    return replay(cfg, inputs);
  } catch (e) {
    if (e instanceof ReplayError) return { error: e.code };
    if (e instanceof ConfigError) return { error: e.message };
    throw e;
  }
}

async function rpc(name: string, args: Record<string, unknown>): Promise<Response> {
  const { data, error } = await sb.rpc(name, args);
  if (error) {
    const hit = REJECTS.find(([w]) => error.message.includes(w));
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

    const body = await req.json().catch(() => null);
    if (body?.kind === 'solo') {
      if (!isId(body.run)) return json({ error: 'no run' }, 404);
      const { data: ru, error: rErr } = await sb
        .from('siege_runs')
        .select('id, user_id, stage, seed, deck, levels, upgrades, rules, done, kind, skill')
        .eq('id', body.run)
        .maybeSingle();
      if (rErr) throw new Error(rErr.message);
      if (!ru || ru.user_id !== userId) return json({ error: 'no run' }, 404);
      if (ru.done) return json({ error: 'done' }, 409);
      const kind: string = ru.kind ?? 'stage';
      const skill: SkillId = isSkill(ru.skill) ? ru.skill : 'drum';
      // 옛 판본의 판은 새 칸을 쓰지 않았을 때만 (결과가 같다)
      const compat = SIEGE_RULES_COMPAT.includes(ru.rules) && kind === 'stage' && skill === 'drum';
      if (ru.rules !== SIEGE_RULES && !compat) return json({ error: 'old rules' }, 409);
      const base = { mode: 'solo' as const, seed: Number(ru.seed), decks: [ru.deck, []] as [string[], string[]], skills: [skill] as [SkillId] };
      if (kind === 'daily' || kind === 'endless') {
        const cfg: MatchConfig = kind === 'daily' ? { ...base, daily: true } : { ...base, endless: true, levels: ru.levels ?? {}, upgrades: ru.upgrades ?? {} };
        const sp = run(cfg, body.inputs);
        if ('error' in sp) return json({ error: sp.error }, 400);
        return await rpc('siege_special_verified', { p_run: ru.id, p_result: slim(sp), p_score: kind === 'daily' ? dailyScore(sp) : sp.ticks });
      }
      const out = run({ ...base, stage: ru.stage, levels: ru.levels ?? {}, upgrades: ru.upgrades ?? {} }, body.inputs);
      if ('error' in out) return json({ error: out.error }, 400);
      // 하루 미션: 다시 돌린 결과로 만든 나(0편)의 통계 (SQL 이 바로 그만둔 판은 빼고 _mission_add('siege'))
      return await rpc('siege_finish_verified', { p_run: ru.id, p_result: slim(out), p_stats: missionStats(out, 0, 'solo') });
    }

    if (body?.kind === 'pvp') {
      if (!isId(body.match)) return json({ error: 'no match' }, 404);
      const { data: m, error: mErr } = await sb
        .from('siege_matches')
        .select('id, host, guest, seed, rules, status, joined_at, mode')
        .eq('id', body.match)
        .maybeSingle();
      if (mErr) throw new Error(mErr.message);
      if (!m) return json({ error: 'no match' }, 404);
      if (userId !== m.host && userId !== m.guest) return json({ error: 'not player' }, 403);
      if (!m.joined_at) return json({ error: 'not joined' }, 409);
      // 이미 기록된 판: 다시 돌리지 않고 저장된 결과를 받는다
      if (m.status === 'done') return await rpc('siege_pvp_verified', { p_match: m.id, p_reporter: userId, p_result: null, p_decks: null });
      // 필살기 · 밴 (없으면 천둥 북 · 밴 없음 = 판본 1 과 같은 판)
      const sk = body.skills ?? ['drum', 'drum'];
      if (!Array.isArray(sk) || sk.length !== 2 || !isSkill(sk[0]) || !isSkill(sk[1])) return json({ error: 'bad skill' }, 400);
      const bn = body.bans ?? [-1, -1];
      if (!Array.isArray(bn) || bn.length !== 2 || !isBan(bn[0]) || !isBan(bn[1])) return json({ error: 'bad ban' }, 400);
      // 밴은 빠른 대전만
      if (m.mode !== 'quick' && (bn[0] >= 0 || bn[1] >= 0)) return json({ error: 'bad ban' }, 400);
      const plain = sk[0] === 'drum' && sk[1] === 'drum' && bn[0] < 0 && bn[1] < 0;
      if (m.rules !== SIEGE_RULES && !(SIEGE_RULES_COMPAT.includes(m.rules) && plain)) return json({ error: 'old rules' }, 409);
      const decks = body.decks;
      if (!Array.isArray(decks) || decks.length !== 2 || !isDeck(decks[0]) || !isDeck(decks[1])) return json({ error: 'bad deck' }, 400);
      const out = run({ mode: 'pvp', seed: Number(m.seed), decks: [decks[0], decks[1]], skills: [sk[0], sk[1]], bans: [bn[0], bn[1]] }, body.inputs);
      if ('error' in out) return json({ error: out.error }, 400);
      // 하루 미션: 양쪽(0편 방장 · 1편 손님) 통계 — SQL 이 처음 기록할 때만 두 사람에게 더한다
      return await rpc('siege_pvp_verified', {
        p_match: m.id, p_reporter: userId, p_result: slim(out), p_decks: [decks[0], decks[1]],
        p_stats: [missionStats(out, 0, 'pvp'), missionStats(out, 1, 'pvp')],
        p_extra: { skills: [sk[0], sk[1]], bans: [bn[0], bn[1]], inputs: m.mode === 'quick' ? body.inputs : null },
      });
    }

    return json({ error: 'bad kind' }, 400);
  } catch (e) {
    console.error(e);
    return json({ error: 'server error' }, 500);
  }
});
