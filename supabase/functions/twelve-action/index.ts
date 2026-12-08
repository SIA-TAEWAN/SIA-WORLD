/**
 * twelve-action: 시아열두길의 동작 하나를 서버 시각으로 처리한다 (139_twelve_action.sql).
 * 입력 { action, args } (사용자 JWT 로 호출). action 은 예전 RPC 이름에서 'twelve_' 를 뺀 것 (state · start · finish · buy · tower_floor …),
 * args 는 그 RPC 인자 순서 그대로 ([map, mode, hero] …). 규칙은 _shared/twelve/ — 화면 · 로컬 모드와 같은 코드 한 벌.
 *
 *   twelve_load(user, 판) → 규칙(runAction, 서버 시각 now) → twelve_commit(user, version, …)
 *   version 이 그사이 바뀌었으면(다른 탭 · 동시에 누름) 처음부터 다시 (최대 4번)
 *
 * 출력: 예전 RPC 와 같은 모양 (새 상태 · { state, result } · { run, seed[, base] }). 판 씨앗은 load 에만 있고 답에는 넣지 않는다
 * (start · tower_start 는 예전처럼 새 판의 씨앗을 준다). 규칙이 거절하면 400 { error: '<글자>' } (예전 raise exception 글자 그대로),
 * 로그인 안 됨 401, 서버 문제 5xx.
 *
 * 184 부터 판 결과(finish · run_chunk · tower_floor · tower_end)는 기기가 보낸 입력 기록을 _shared/twelve/replay.ts 로 다시 돌려 얻는다
 * (한 번에 받는 입력은 3분 · 탑 한 층 10분까지 — CPU 한도). 답은 { run, seed, init } / { ticks } 가 더해졌다.
 * 하루 미션: 그 판 결과에서 센 통계(r.missions)를 twelve_commit 이 같은 저장에서 _mission_add('twelve') 하고, 답의 result.missions 로 준다.
 */
import { createClient } from 'npm:@supabase/supabase-js@2.118.0';
import { RuleError, buildReply, isAction, loadArgs, runAction } from '../_shared/twelve/action.ts';
import { parseServerState } from '../_shared/twelve/state-json.ts';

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

/** 저장(twelve_commit)이 내는 거절 중 화면에 그대로 보낼 것 — 대원이 그사이 잠겼거나(고양이 환불 등) 없는 대원 */
const COMMIT_REJECTS = new Set(['bad hero', 'hero locked', 'bad character', 'locked character']);

/** 'conflict' 로 다시 할 때 잠깐 쉰다 (동시에 들어온 요청끼리 같은 박자로 계속 부딪히지 않게) */
const pause = (attempt: number) => new Promise((ok) => setTimeout(ok, 30 + Math.random() * 60 * (attempt + 1)));

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'method not allowed' }, 405);
  try {
    const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
    const { data: auth, error: authErr } = await sb.auth.getUser(token);
    const userId = auth?.user?.id;
    // 인증 서버가 잠깐 안 될 때(5xx · 통신 실패)는 503 — 화면은 '통신 문제'로 다룬다
    if (!userId) return authErr && !(authErr.status && authErr.status < 500) ? json({ error: 'auth unavailable' }, 503) : json({ error: 'need login' }, 401);

    const body = await req.json().catch(() => null);
    const action = body?.action;
    const args: unknown[] = Array.isArray(body?.args) ? body.args : [];
    if (!isAction(action)) return json({ error: 'bad action' }, 400);
    const ids = loadArgs(action, args);

    for (let attempt = 0; attempt < 4; attempt++) {
      const { data: loaded, error: loadErr } = await sb.rpc('twelve_load', { p_user: userId, p_run: ids.run, p_tower: ids.tower });
      if (loadErr) {
        if (loadErr.message === 'need login') return json({ error: 'need login' }, 401);
        // 189: 닫힌 게임 (관리자가 아니면) — 규칙의 거절처럼 400
        if (loadErr.message === 'game closed') return json({ error: 'game closed' }, 400);
        throw new Error(loadErr.message);
      }
      const t = Number(loaded?.state?.now);
      if (!Number.isSafeInteger(t)) throw new Error('bad load');

      let r;
      try {
        r = runAction(parseServerState(loaded.state), action, args);
      } catch (e) {
        if (e instanceof RuleError) return json({ error: e.message }, 400);
        throw e;
      }

      const { data: saved, error: saveErr } = await sb.rpc('twelve_commit', {
        p_user: userId,
        p_version: loaded.version,
        p_t: t,
        p_state: r.state,
        p_grants: r.grants,
        p_entry: action === 'state',
        // 하루 미션 통계 (판 결과를 서버가 다시 돌려 정한 동작만 — _shared/twelve/missions.ts)
        p_missions: r.missions ?? null,
      });
      if (saveErr) {
        if (saveErr.message === 'conflict') { await pause(attempt); continue; }
        if (saveErr.message === 'need login') return json({ error: 'need login' }, 401);
        // 저장 때 SQL 이 다시 보는 대원 검사(_twelve_check_hero · _check_character)의 거절은 규칙의 거절처럼 400 —
        // 500 이면 화면이 '통신 문제'로 보고 맵 시작이 기록 안 되는 판(run '')으로 빠진다
        if (COMMIT_REJECTS.has(saveErr.message)) return json({ error: saveErr.message }, 400);
        throw new Error(saveErr.message);
      }
      return json(buildReply(r, saved));
    }
    // 같은 사람의 요청이 계속 겹칠 때 (거의 없다)
    return json({ error: 'busy' }, 503);
  } catch (e) {
    console.error('twelve-action', e);
    return json({ error: 'server error' }, 500);
  }
});
