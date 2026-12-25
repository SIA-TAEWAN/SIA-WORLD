/**
 * hsummon-action: 엘리멘탈 소환사의 동작 하나를 서버 시각 · 서버 난수로 처리한다 (*_hsummon.sql).
 * 입력 { action, args } (사용자 JWT 로 호출). 규칙은 _shared/hsummon/rules.ts — 화면 · 테스트 모드와 같은 코드 한 벌.
 *
 *   hsummon_load(user) → 규칙(runAction) → hsummon_commit(user, version, state, spend, took)
 *   version 이 그사이 바뀌었으면(다른 탭 · 동시에 누름) 처음부터 다시 (최대 4번)
 *
 * 출력 { state, now, out, sia }: now = 서버 시각(ms), out = 이번 동작의 결과(뽑은 것 · 보상), sia = 지갑의 해피코인.
 * 규칙이 거절하면 400 { error: '<글자>' }, 로그인 안 됨 401, 서버 문제 5xx.
 * 기기가 보내는 것은 '무엇을 눌렀나'와 전투 입력 기록뿐이다 — 뽑기 결과 · 재화 · 보상은 모두 여기서 정한다.
 *
 * 이벤트 (*_hsummon_events.sql): hsummon_load 가 주는 기간 설정(ev)을 규칙에 넘기고, 규칙이 상태(evc)에 적는다.
 * 쿠폰('coupon', args[0] = 글자): hsummon_coupon_redeem 이 글자 · 기간 · 한 번만 · 전체 횟수 · 틀린 입력 제한을 확인하고 서버 우편을 넣는다.
 *   그 뒤 여느 동작처럼 읽기 → 규칙 → 저장을 돌면 우편이 게임 우편함에 들어간다 (저장이 실패해도 우편은 남아 다음 읽기에 온다 — 두 번은 없다).
 */
import { createClient } from 'npm:@supabase/supabase-js@2.118.0';
import { RuleError, cleanState, isAction, newState, runAction } from '../_shared/hsummon/rules.ts';
import { couponCode } from '../_shared/hsummon/events.ts';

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

const pause = (attempt: number) => new Promise((ok) => setTimeout(ok, 30 + Math.random() * 60 * (attempt + 1)));
/** 뽑기 · 드롭 · 전투 씨앗의 난수: 기기가 알 수 없게 서버에서 뽑는다 */
const rnd = () => crypto.getRandomValues(new Uint32Array(1))[0];

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'method not allowed' }, 405);
  try {
    const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
    const { data: auth, error: authErr } = await sb.auth.getUser(token);
    const userId = auth?.user?.id;
    if (!userId) return authErr && !(authErr.status && authErr.status < 500) ? json({ error: 'auth unavailable' }, 503) : json({ error: 'need login' }, 401);

    const body = await req.json().catch(() => null);
    const action = body?.action;
    const args = Array.isArray(body?.args) ? body.args.slice(0, 4) : [];
    if (!isAction(action)) return json({ error: 'bad action' }, 400);

    const extra: Record<string, unknown> = {};
    if (action === 'coupon') {
      const code = couponCode(args[0]);
      const { data: used, error: useErr } = await sb.rpc('hsummon_coupon_redeem', { p_user: userId, p_code: code || String(args[0] ?? '').slice(0, 40) });
      if (useErr) {
        if (useErr.message === 'need login') return json({ error: 'need login' }, 401);
        if (useErr.message === 'game closed') return json({ error: 'game closed' }, 400);
        throw new Error(useErr.message);
      }
      if (!used?.ok) return json({ error: typeof used?.error === 'string' ? used.error : 'bad coupon' }, 400);
      extra.coupon = String(used.title ?? '');
    }

    for (let attempt = 0; attempt < 4; attempt++) {
      const { data: loaded, error: loadErr } = await sb.rpc('hsummon_load', { p_user: userId });
      if (loadErr) {
        if (loadErr.message === 'need login') return json({ error: 'need login' }, 401);
        if (loadErr.message === 'game closed') return json({ error: 'game closed' }, 400);
        throw new Error(loadErr.message);
      }
      const now = Number(loaded?.now);
      if (!Number.isSafeInteger(now)) throw new Error('bad load');
      const sia = Number(loaded?.sia) || 0;

      let r;
      try {
        const before = loaded.state ? cleanState(loaded.state, now) : newState(now);
        r = runAction(before, action, args, { now, rnd, sia, inbox: Array.isArray(loaded.inbox) ? loaded.inbox : [], ev: loaded.ev ?? null });
      } catch (e) {
        if (e instanceof RuleError) return json({ error: e.message }, 400);
        throw e;
      }

      const { data: saved, error: saveErr } = await sb.rpc('hsummon_commit', {
        p_user: userId,
        p_version: loaded.version,
        p_state: r.state,
        p_spend: r.spend,
        p_took: r.took,
      });
      if (saveErr) {
        if (saveErr.message === 'conflict') { await pause(attempt); continue; }
        if (saveErr.message === 'need login') return json({ error: 'need login' }, 401);
        if (saveErr.message === 'no coins') return json({ error: 'no coins' }, 400);
        throw new Error(saveErr.message);
      }
      return json({ state: r.state, now, out: { ...r.out, ...extra }, sia: Number(saved?.sia) || 0 });
    }
    return json({ error: 'busy' }, 503);
  } catch (e) {
    console.error('hsummon-action', e);
    return json({ error: 'server error' }, 500);
  }
});
