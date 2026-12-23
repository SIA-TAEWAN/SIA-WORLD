/**
 * idle-action: 엘리멘탈 나이츠 키우기의 동작 하나를 서버 시각으로 처리한다 (20261223053558_idle.sql).
 * 입력 { action, args } (사용자 JWT 로 호출). 규칙은 _shared/idle/rules.ts — 화면 · 로컬 모드와 같은 코드 한 벌.
 *
 *   idle_load(user) → 규칙(runAction, 서버 시각 now) → idle_commit(user, version, state, coins)
 *   version 이 그사이 바뀌었으면(다른 탭 · 동시에 누름) 처음부터 다시 (최대 4번)
 *
 * 출력 { state, now, paid, sia }: now = 서버 시각(ms), paid = 이번에 받은 해피코인, sia = 지갑의 해피코인.
 * 규칙이 거절하면 400 { error: '<글자>' }, 로그인 안 됨 401, 서버 문제 5xx.
 * 기기가 보내는 것은 '무엇을 눌렀나'뿐이다 — 시각 · 골드 · 스테이지 · 임무 수는 모두 여기서 계산한다.
 */
import { createClient } from 'npm:@supabase/supabase-js@2.118.0';
import { RuleError, cleanState, isAction, newState, runAction } from '../_shared/idle/rules.ts';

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

/** 'conflict' 로 다시 할 때 잠깐 쉰다 (동시에 들어온 요청끼리 같은 박자로 계속 부딪히지 않게) */
const pause = (attempt: number) => new Promise((ok) => setTimeout(ok, 30 + Math.random() * 60 * (attempt + 1)));
/** 새 기사단의 씨앗 (장비가 떨어지는 순서) */
const freshSeed = () => crypto.getRandomValues(new Uint32Array(1))[0];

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
    const args = Array.isArray(body?.args) ? body.args.slice(0, 4) : [];
    if (!isAction(action)) return json({ error: 'bad action' }, 400);

    for (let attempt = 0; attempt < 4; attempt++) {
      const { data: loaded, error: loadErr } = await sb.rpc('idle_load', { p_user: userId });
      if (loadErr) {
        if (loadErr.message === 'need login') return json({ error: 'need login' }, 401);
        if (loadErr.message === 'game closed') return json({ error: 'game closed' }, 400);
        throw new Error(loadErr.message);
      }
      const now = Number(loaded?.now);
      if (!Number.isSafeInteger(now)) throw new Error('bad load');

      let r;
      try {
        const before = loaded.state ? cleanState(loaded.state, now) : newState(now, freshSeed());
        r = runAction(before, action, args, now);
      } catch (e) {
        if (e instanceof RuleError) return json({ error: e.message }, 400);
        throw e;
      }

      const { data: saved, error: saveErr } = await sb.rpc('idle_commit', {
        p_user: userId,
        p_version: loaded.version,
        p_state: r.state,
        p_coins: r.coins,
      });
      if (saveErr) {
        if (saveErr.message === 'conflict') { await pause(attempt); continue; }
        if (saveErr.message === 'need login') return json({ error: 'need login' }, 401);
        throw new Error(saveErr.message);
      }
      return json({ state: r.state, now, paid: Number(saved?.paid) || 0, sia: Number(saved?.sia) || 0 });
    }
    // 같은 사람의 요청이 계속 겹칠 때 (거의 없다)
    return json({ error: 'busy' }, 503);
  } catch (e) {
    console.error('idle-action', e);
    return json({ error: 'server error' }, 500);
  }
});
