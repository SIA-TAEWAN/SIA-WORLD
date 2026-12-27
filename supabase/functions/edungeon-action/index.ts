/**
 * edungeon-action: 엘리멘탈 나이츠: 원소의 심연의 동작 하나를 서버 시각으로 처리한다 (*_edungeon.sql).
 * 입력 { action, args } (사용자 JWT 로 호출). 규칙은 _shared/edungeon/rules.ts — 화면 · 로컬 모드와 같은 코드 한 벌.
 *
 *   edungeon_load(user) → 규칙(runAction, 서버 시각 · 서버 난수) → edungeon_commit(user, version, state, run)
 *   'join'(남의 판에 들어가기)은 판 번호만 받고, 어느 층인지는 edungeon_party 로 서버가 읽어 규칙에 넣는다
 *   version 이 그사이 바뀌었으면(다른 탭 · 동시에 누름) 처음부터 다시 (최대 4번)
 *
 * 출력 { state, now, out, paid }: out = 그 동작의 답, now = 서버 시각(ms), paid = 이번에 받은 해피코인.
 * 규칙이 거절하면 400 { error: '<글자>' }, 로그인 안 됨 401, 서버 문제 5xx.
 * 층의 씨앗 · 떨어질 장비는 시작할 때 여기서 정한다. 기기는 끝에 잡은 번호 · 주운 번호 · 시간만 보낸다 (범위는 규칙이 본다).
 */
import { createClient } from 'npm:@supabase/supabase-js@2.118.0';
import { RuleError, cleanState, isAction, newState, runAction } from '../_shared/edungeon/rules.ts';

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
/** 서버 난수 32비트 */
const rnd = () => crypto.getRandomValues(new Uint32Array(1))[0];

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
    let args = Array.isArray(body?.args) ? body.args.slice(0, 4) : [];
    if (!isAction(action)) return json({ error: 'bad action' }, 400);

    if (action === 'join') {
      const run = typeof args[0] === 'string' ? args[0].split(':')[0] : '';
      if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(run)) return json({ error: 'bad input' }, 400);
      const { data: party, error } = await sb.rpc('edungeon_party', { p_user: userId, p_run: run });
      if (error) throw new Error(error.message);
      if (!party) return json({ error: 'no party' }, 400);
      args = [party];
    }

    // 관리자 계정은 배속으로 싸우고 소모품이 넉넉하다. 기기의 말이 아니라 계정을 보고 정한다 (관리자는 랭킹 · 해피코인에서 빠져 있다)
    let admin = false;
    if (action === 'finish' || action === 'ping' || action === 'slot') {
      const { data: me } = await sb.from('profiles').select('is_admin').eq('id', userId).maybeSingle();
      admin = me?.is_admin === true;
    }

    for (let attempt = 0; attempt < 4; attempt++) {
      const { data: loaded, error: loadErr } = await sb.rpc('edungeon_load', { p_user: userId });
      if (loadErr) {
        if (loadErr.message === 'need login') return json({ error: 'need login' }, 401);
        if (loadErr.message === 'game closed') return json({ error: 'game closed' }, 400);
        throw new Error(loadErr.message);
      }
      const now = Number(loaded?.now);
      if (!Number.isSafeInteger(now)) throw new Error('bad load');

      let r;
      try {
        const before = loaded.state ? cleanState(loaded.state, now) : newState(now, rnd());
        r = runAction(before, action, args, { now, rnd, uuid: () => crypto.randomUUID(), admin });
      } catch (e) {
        if (e instanceof RuleError) return json({ error: e.message }, 400);
        throw e;
      }

      const { data: saved, error: saveErr } = await sb.rpc('edungeon_commit', {
        p_user: userId,
        p_version: loaded.version,
        p_state: r.state,
        p_run: r.run,
      });
      if (saveErr) {
        if (saveErr.message === 'conflict') { await pause(attempt); continue; }
        if (saveErr.message === 'need login') return json({ error: 'need login' }, 401);
        throw new Error(saveErr.message);
      }
      // 전리품의 씨앗은 알려 주지 않는다 (미리 계산하지 못하게)
      return json({ state: { ...r.state, luck: { s: 0, at: 0, no: [] } }, now, out: r.out, paid: Number(saved?.paid) || 0 });
    }
    // 같은 사람의 요청이 계속 겹칠 때 (거의 없다)
    return json({ error: 'busy' }, 503);
  } catch (e) {
    console.error('edungeon-action', e);
    return json({ error: 'server error' }, 500);
  }
});
