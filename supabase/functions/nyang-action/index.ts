/**
 * nyang-action: 시아집사의 동작 하나를 서버 시각으로 처리한다 (137_nyang_action.sql).
 * 입력 { action, args } (사용자 JWT 로 호출). action 은 예전 RPC 이름에서 'nyang_' 을 뺀 것 (feed · clean · buy · place …),
 * args 는 그 RPC 인자 순서 그대로 ([slot, food] …). 규칙은 _shared/nyang/rules.ts — 화면 · 로컬 모드와 같은 코드 한 벌.
 *
 *   nyang_load(user) → 규칙(runAction, 서버 시각 t) → nyang_commit(user, version, …)
 *   version 이 그사이 바뀌었으면(다른 탭 · 동시에 누름) 처음부터 다시 (최대 4번)
 *
 * 출력: 예전 RPC 와 같은 모양 { state, ...결과 } (bonus · sia · gift · love …).
 * 규칙이 거절하면 400 { error: '<글자>' } (예전 raise exception 글자 그대로), 로그인 안 됨 401, 서버 문제 5xx.
 */
import { createClient } from 'npm:@supabase/supabase-js@2.118.0';
import { RuleError } from '../_shared/nyang/rules.ts';
import { cleanState } from '../_shared/nyang/state-json.ts';
import { isAction, runAction } from '../_shared/nyang/action.ts';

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

/** 저장할 때 SQL 이 거절하는 글자 중 화면에 그대로 보낼 것 (시아코인이 그사이 모자라짐 등) */
const COMMIT_REJECTS = new Set(['not enough coin', 'already spent', 'need login']);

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
    const args = Array.isArray(body?.args) ? body.args : [];
    if (!isAction(action)) return json({ error: 'bad action' }, 400);

    for (let attempt = 0; attempt < 4; attempt++) {
      const { data: loaded, error: loadErr } = await sb.rpc('nyang_load', { p_user: userId });
      if (loadErr) {
        if (loadErr.message === 'need login') return json({ error: 'need login' }, 401);
        throw new Error(loadErr.message);
      }
      const t = Number(loaded?.state?.now);
      if (!Number.isSafeInteger(t)) throw new Error('bad load');

      let r;
      try {
        r = runAction(cleanState(loaded.state), action, args, t);
      } catch (e) {
        if (e instanceof RuleError) return json({ error: e.message }, 400);
        throw e;
      }

      const { data: saved, error: saveErr } = await sb.rpc('nyang_commit', {
        p_user: userId,
        p_version: loaded.version,
        p_t: t,
        p_state: r.state,
        p_spend: r.spend,
        p_entry: action === 'state' && args[0] === true,
      });
      if (saveErr) {
        if (saveErr.message === 'conflict') continue;
        if (COMMIT_REJECTS.has(saveErr.message)) return json({ error: saveErr.message }, saveErr.message === 'need login' ? 401 : 400);
        throw new Error(saveErr.message);
      }
      return json({ ...r.out, state: saved.state });
    }
    // 같은 사람의 요청이 계속 겹칠 때 (거의 없다)
    return json({ error: 'busy' }, 503);
  } catch (e) {
    console.error('nyang-action', e);
    return json({ error: 'server error' }, 500);
  }
});
