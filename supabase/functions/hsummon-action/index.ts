/**
 * hsummon-action: 엘리멘탈 소환사의 동작 하나를 서버 시각 · 서버 난수로 처리한다 (*_hsummon.sql).
 * 입력 { action, args } (사용자 JWT 로 호출). 규칙은 _shared/hsummon/rules.ts — 화면 · 테스트 모드와 같은 코드 한 벌.
 *
 *   hsummon_load(user) → 규칙(runAction) → hsummon_commit_soc(user, version, state, spend, took, ar, soc)  (= hsummon_commit + 아레나 + 다른 사람과 이어지는 것)
 *   version 이 그사이 바뀌었으면(다른 탭 · 동시에 누름) 처음부터 다시 (최대 4번)
 *
 * 출력 { state, now, out, sia }: now = 서버 시각(ms), out = 이번 동작의 결과(뽑은 것 · 보상), sia = 지갑의 해피코인.
 * 규칙이 거절하면 400 { error: '<글자>' }, 로그인 안 됨 401, 서버 문제 5xx.
 * 기기가 보내는 것은 '무엇을 눌렀나'와 전투 입력 기록뿐이다 — 뽑기 결과 · 재화 · 보상은 모두 여기서 정한다.
 *
 * 이벤트 (*_hsummon_events.sql): hsummon_load 가 주는 기간 설정(ev)을 규칙에 넘기고, 규칙이 상태(evc)에 적는다.
 * 쿠폰('coupon', args[0] = 글자): hsummon_coupon_redeem 이 글자 · 기간 · 한 번만 · 전체 횟수 · 틀린 입력 제한을 확인하고 서버 우편을 넣는다.
 *   그 뒤 여느 동작처럼 읽기 → 규칙 → 저장을 돌면 우편이 게임 우편함에 들어간다 (저장이 실패해도 우편은 남아 다음 읽기에 온다 — 두 번은 없다).
 *
 * 아레나 (*_hsummon_arena.sql, 규칙 _shared/hsummon/arena.ts): hsummon_load 가 주는 ar(켜짐 · 내 점수 · 방어 기록)을 규칙에 넘긴다.
 *   상대 찾기(arFind)는 hsummon_arena_pool 의 후보를, 순위(arRank)는 hsummon_arena_rank 를 더해 넘긴다 — 둘 다 읽기만 한다.
 *   저장은 hsummon_commit_ar: hsummon_commit 과 같은 트랜잭션에서 방어 팀 스냅숏을 옮겨 적고, 규칙이 돌려준 한 판의 결과(r.ar)만큼 점수를 바꾼다.
 *
 * 주간 보스 순위 (*_hsummon_wboss_rank.sql): 저장(hsummon_commit_soc)이 상태의 주간 보스 점수를 순위 표에 옮겨 적고, 'wbRank' 가 hsummon_wboss_rank 를 읽어 넘긴다.
 * 도우미 (*_hsummon_helper.sql, 규칙 _shared/hsummon/helper.ts): 'hpFind' 가 hsummon_helper_pool 의 후보를 넘긴다. 빌리면 규칙이 돌려준 r.soc 를 저장할 때 SQL 이
 *   횟수 · 차단을 한 번 더 보고 빌려준 쪽에 우편을 넣는다.
 * 방어 전투 다시 보기 (*_hsummon_arena_replay.sql): 사람과 싸운 판의 입력을 r.soc.rec 로 돌려주면 SQL 이 상대의 방어 기록에 붙인다. 'arReplay' 가 hsummon_arena_replay (방어한 사람 · 공격한 사람만) 를 읽어 넘긴다.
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

    // 관리자 계정은 접속할 때마다 다이아 · 골드가 가득 찬다. 기기의 말이 아니라 계정을 보고 정한다 (관리자는 랭킹에서 빠져 있다)
    let admin = false;
    if (action === 'ping') {
      const { data: me } = await sb.from('profiles').select('is_admin').eq('id', userId).maybeSingle();
      admin = me?.is_admin === true;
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

      // 아레나: 읽기 전용 자료를 더한다 (꺼져 있으면 규칙이 'arena off' 로 거절하므로 부르지 않는다)
      const ar: Record<string, unknown> = loaded.ar && typeof loaded.ar === 'object' ? { ...loaded.ar } : { on: true, rating: null, log: [] };
      if (ar.on !== false && (action === 'arFind' || action === 'arRank' || action === 'arReplay')) {
        const fn = action === 'arFind' ? 'hsummon_arena_pool' : action === 'arRank' ? 'hsummon_arena_rank' : 'hsummon_arena_replay';
        if (action === 'arReplay' && !(Number.isSafeInteger(args[0]) && args[0] > 0)) return json({ error: 'bad args' }, 400);
        const { data: more, error: moreErr } = await sb.rpc(fn, action === 'arReplay' ? { p_user: userId, p_id: args[0] } : { p_user: userId });
        if (moreErr) {
          if (moreErr.message === 'need login') return json({ error: 'need login' }, 401);
          if (moreErr.message === 'game closed') return json({ error: 'game closed' }, 400);
          if (moreErr.message === 'no replay') return json({ error: 'no replay' }, 400);
          throw new Error(moreErr.message);
        }
        if (action === 'arFind') ar.pool = more; else if (action === 'arRank') ar.rank = more; else ar.replay = more;
      }

      // 다른 사람과 이어지는 것 (읽기만): 주간 보스 순위 · 도우미 후보
      const soc: Record<string, unknown> = {};
      const more1: Record<string, [string, string]> = { wbRank: ['hsummon_wboss_rank', 'wbRank'], hpFind: ['hsummon_helper_pool', 'helpers'] };
      if (Object.hasOwn(more1, action)) {
        const { data: more, error: moreErr } = await sb.rpc(more1[action][0], { p_user: userId });
        if (moreErr) {
          if (moreErr.message === 'need login') return json({ error: 'need login' }, 401);
          if (moreErr.message === 'game closed') return json({ error: 'game closed' }, 400);
          throw new Error(moreErr.message);
        }
        soc[more1[action][1]] = more;
      }

      let r;
      try {
        const before = loaded.state ? cleanState(loaded.state, now) : newState(now);
        r = runAction(before, action, args, { now, rnd, sia, inbox: Array.isArray(loaded.inbox) ? loaded.inbox : [], ev: loaded.ev ?? null, ar, soc, admin });
      } catch (e) {
        if (e instanceof RuleError) return json({ error: e.message }, 400);
        throw e;
      }

      const { data: saved, error: saveErr } = await sb.rpc('hsummon_commit_soc', {
        p_user: userId,
        p_version: loaded.version,
        p_state: r.state,
        p_spend: r.spend,
        p_took: r.took,
        p_ar: r.ar ?? null,
        p_soc: r.soc ?? null,
      });
      if (saveErr) {
        if (saveErr.message === 'conflict') { await pause(attempt); continue; }
        if (saveErr.message === 'need login') return json({ error: 'need login' }, 401);
        // 도우미: 그사이 거뒀거나 차단한 사이 · 오늘 횟수를 다 씀 (저장은 모두 되돌아갔다)
        if (saveErr.message === 'no helper' || saveErr.message === 'no entry') return json({ error: saveErr.message }, 400);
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
