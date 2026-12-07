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

/** 저장할 때 SQL 이 거절하는 글자 중 화면에 그대로 보낼 것 (해피코인이 그사이 모자라짐 등) */
/** 키 순서와 상관없이 같은 값인지 */
const sorted = (v: unknown): unknown =>
  Array.isArray(v) ? v.map(sorted) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sorted((v as Record<string, unknown>)[k])])) : v;
const same = (a: unknown, b: unknown) => JSON.stringify(sorted(a)) === JSON.stringify(sorted(b));
/**
 * 1분 새로 읽기에서 비교할 값: 서버 시각(now), 고양이마다 계산한 때(calcAt)와 친밀도(love)는 뺀다 — 셋은 부를 때마다 바뀌어
 * (love 는 네 상태가 절반 이상인 1초마다 1점), 넣으면 비교가 늘 '다름'이라 저장 건너뛰기가 타지 않았다.
 * 저장을 건너뛰어도 친밀도는 잃지 않는다: settle 은 저장된 calcAt 부터 다시 세고, 중간에 몇 번 셈하든 결과가 같다.
 * 감기(sickAt · cureAt · wellAt) 같은 다른 값이 바뀌면 그대로 저장한다.
 */
const meaning = (st: unknown) => {
  const { now: _now, cats, ...rest } = st as { now?: unknown; cats?: { calcAt?: unknown; love?: unknown }[] };
  return { ...rest, cats: (cats ?? []).map(({ calcAt: _c, love: _l, ...c }) => c) };
};
/**
 * 친밀도만 오른 새로 읽기도 이만큼(초)마다는 저장한다 — 집사 랭킹(nyang_cats.love · love_at)이 창을 켜 둔 채 가만히 있는 동안
 * 너무 늦지 않게. 저장된 calcAt = 마지막으로 저장한 때.
 */
const LOVE_SAVE_SEC = 600;
const savedRecently = (st: unknown, t: number) =>
  ((st as { cats?: { calcAt?: unknown }[] }).cats ?? []).every((c) => Number(c.calcAt) >= t - LOVE_SAVE_SEC);

const COMMIT_REJECTS = new Set(['not enough coin', 'already spent', 'need login']);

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
    const args = Array.isArray(body?.args) ? body.args : [];
    if (!isAction(action)) return json({ error: 'bad action' }, 400);

    for (let attempt = 0; attempt < 4; attempt++) {
      const { data: loaded, error: loadErr } = await sb.rpc('nyang_load', { p_user: userId });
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
        r = runAction(cleanState(loaded.state), action, args, t);
      } catch (e) {
        if (e instanceof RuleError) return json({ error: e.message }, 400);
        throw e;
      }

      // 1분마다 다시 읽기(state(false))에서 규칙이 아무것도 바꾸지 않았고 줄 해피코인(siaDue — 아직 못 준 개수)도 없으면 저장하지 않는다
      // (고양이 · 화분 · 앨범 줄을 매분 다시 쓰지 않고, 그 사이 누른 동작이 'conflict' 로 다시 도는 일도 줄인다 — 마을과 같다)
      const entry = action === 'state' && args[0] === true;
      if (action === 'state' && !entry && !r.spend && r.state.profile.siaDue === 0) {
        const before = cleanState(loaded.state);
        if (savedRecently(before, t) && same(meaning(r.state), meaning(before))) {
          return json({ ...r.out, state: r.state }); // 저장만 건너뛰고 화면에는 셈한 상태를
        }
      }

      const { data: saved, error: saveErr } = await sb.rpc('nyang_commit', {
        p_user: userId,
        p_version: loaded.version,
        p_t: t,
        p_state: r.state,
        p_spend: r.spend,
        p_entry: entry,
      });
      if (saveErr) {
        if (saveErr.message === 'conflict') { await pause(attempt); continue; }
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
