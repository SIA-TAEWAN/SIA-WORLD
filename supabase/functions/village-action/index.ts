/**
 * village-action: 시아마을의 동작 하나를 서버 시각으로 처리한다 (138_village_action.sql).
 * 입력 { action, args } (사용자 JWT 로 호출). action 은 예전 RPC 이름에서 'village_' 를 뺀 것 (build · harvest · sell · request_done …),
 * args 는 그 RPC 인자 순서 그대로 (['paddy', 6, 6] …). 규칙은 _shared/village/rules.ts — 화면 · 테스트 모드와 같은 코드 한 벌.
 *
 *   village_load(user) → 규칙(runAction, 서버 시각 t, 새 건물 id = crypto.randomUUID) → village_commit(user, version, …)
 *   version 이 그사이 바뀌었으면(다른 탭 · 동시에 누름 · 칭찬을 받음) 처음부터 다시 (최대 4번)
 *
 * 출력: 예전 RPC 와 같은 모양 — 마을 상태(_village_json: now · profile · buildings …)에 덧붙인 칸(id · harvest · sold · gift · stats).
 * 규칙이 거절하면 400 { error: '<글자>' } (예전 raise exception 글자 그대로), 로그인 안 됨 401, 서버 문제 5xx.
 * 칭찬(praise, 148): 내 마을은 규칙(praiseGive)으로, 저장은 village_commit 대신 village_praise_commit — 받는 쪽의 칭찬 수 · 번영도 · version 도
 * 같은 거래에서 바꾸고, 답에 visit(받는 쪽 구경 화면)을 더한다 (예전 village_praise 와 같은 모양).
 * 서리(seori, 163): [상대 id, 상대 건물 id]. 상대 마을은 village_load_target 으로 읽고(없으면 null → 'no village'), 성공을 가르는 0 ~ 99 는 여기서
 * crypto 로 한 번 뽑는다 (다시 할 때도 같은 값). 규칙(seori)이 두 마을을 바꾸고 village_seori_commit 이 두 version 을 보고 함께 저장한다 — 어느 한쪽이라도
 * 그사이 바뀌었으면 'conflict' → 둘 다 다시 읽는다. 답 = 내 마을 상태 + seori(결과) + visit(상대 구경 화면).
 * 낚시(fish_cast, 163): 잡힐 물고기(0 ~ 99)와 입질까지의 ms 를 여기서 crypto 로 뽑아 규칙에 넘긴다. 상태에 저장된 찌의 물고기는 답에서 뺀다(hideCast) —
 *   기기는 입질까지의 ms(cast.bite)만 안다 (친목용: 가볍게). 챔질(fish_reel)은 서버 시각으로도 입질 뒤 · 허용 시간 + 0.3초 안인지 본다.
 * 마을 일(2026-12-15): 손님 · 탐험 · 습격의 씨앗(seed)도 여기서 한 번 뽑는다. 축제(fest_*)는 모두가 낸 떡을 village_fest_info 로 읽고,
 *   떡 내기(fest_give)는 village_fest_commit 이 내 마을과 모두의 합계를 한 거래로 저장한다. fest_look 은 읽기만. 답에 fest(합계 · 많이 낸 사람).
 * 서리 보기(seori_look): 같은 읽기 + 규칙 seoriLook, 저장하지 않고 { look } 만.
 * 구경 · 받은 칭찬 · 랭킹 · 고양이 사기는 여기로 오지 않는다 (SQL 그대로).
 */
import { createClient } from 'npm:@supabase/supabase-js@2.118.0';
import { RuleError } from '../_shared/village/rules.ts';
import { cleanState, cleanStats } from '../_shared/village/state-json.ts';
import { CONST } from '../_shared/village/balance.ts';
import { festMonth, prevMonth } from '../_shared/village/fun-data.ts';
import { UUID_RE, hideCast, isAction, isEntry, runAction, unchanged } from '../_shared/village/action.ts';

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

/** 저장할 때 SQL 이 거절하는 글자 중 화면에 그대로 보낼 것 (해피코인이 그사이 모자라짐 · 이미 쓴 기록 등) */
const COMMIT_REJECTS = new Set(['not enough coin', 'already spent', 'need login', 'self', 'no village', 'already praised', 'praise limit']);
/** 마을 축제: 모두의 합계를 읽는 동작 · 씨앗을 쓰는 동작 */
const FEST = new Set(['fest_look', 'fest_give', 'fest_claim']);
const SEEDED = new Set(['guest_pick', 'trip_back', 'siege_fight']);
/** 이번 달 · 지난달에 모두가 낸 떡 { now, old, people, top } */
async function festInfo(t: number) {
  const m = festMonth(t);
  const { data, error } = await sb.rpc('village_fest_info', { p_month: m, p_old: prevMonth(m) });
  if (error) throw new Error(error.message);
  return { ...data, now: Number(data.now) || 0, old: Number(data.old) || 0 };
}
/** 두 마을을 읽는 동작 (163 서리) */
const TWO = new Set(['seori', 'seori_look']);
/** 서리의 성공 · 낚시에 잡힐 물고기를 가르는 0 ~ 99 (서버에서만 뽑는다) */
const roll100 = () => crypto.getRandomValues(new Uint32Array(1))[0] % 100;
/** 낚시의 입질까지 ms (서버에서만 뽑는다) */
const biteMs = () => CONST.fish_bite_min + (crypto.getRandomValues(new Uint32Array(1))[0] % (CONST.fish_bite_max - CONST.fish_bite_min + 1));
/**
 * 기념물 조건(다른 게임의 기록)을 읽을까: [기념물] 화면은 늘, 들어올 때(entry)의 마을 읽기는 아직 안 열린 기념물이 있을 때만 (village_load).
 * 1분마다 하는 다시 읽기에서는 읽지 않는다 (사용자마다 20개 가까운 표를 매분 세던 것 — 12-07 검사)
 */
const statsOf = (action: string, args: unknown[]) => (action === 'monuments' ? 'always' : action === 'state' && isEntry(action, args) ? 'locked' : null);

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
    const roll = action === 'seori' || action === 'fish_cast' ? roll100() : undefined;
    const bite = action === 'fish_cast' ? biteMs() : undefined;
    const seed = SEEDED.has(action) ? crypto.getRandomValues(new Uint32Array(1))[0] : undefined;
    const arg0 = typeof args[0] === 'string' ? args[0].toLowerCase() : '';
    const target = TWO.has(action) && UUID_RE.test(arg0) && arg0 !== userId ? arg0 : null;

    for (let attempt = 0; attempt < 4; attempt++) {
      const { data: loaded, error: loadErr } = await sb.rpc('village_load', { p_user: userId, p_stats: statsOf(action, args) });
      if (loadErr) {
        if (loadErr.message === 'need login') return json({ error: 'need login' }, 401);
        // 189: 닫힌 게임 (관리자가 아니면) — 규칙의 거절처럼 400
        if (loadErr.message === 'game closed') return json({ error: 'game closed' }, 400);
        throw new Error(loadErr.message);
      }
      let t = Number(loaded?.state?.now);
      if (!Number.isSafeInteger(t)) throw new Error('bad load');

      // 서리: 상대 마을 (없는 마을이면 null)
      let other: { state: unknown; version: number } | null = null;
      if (target) {
        const { data, error } = await sb.rpc('village_load_target', { p_user: target });
        if (error) throw new Error(error.message);
        other = data ?? null;
        // 상대 마을은 조금 뒤에 읽었다: 두 마을을 그 늦은 시각으로 정리한다 (그 사이 상대가 거둔 것보다 이른 시각으로 되돌리지 않게)
        const tt = Number((other?.state as { now?: unknown } | undefined)?.now);
        if (Number.isSafeInteger(tt) && tt > t) t = tt;
      }

      const fest = FEST.has(action) ? await festInfo(t) : undefined;
      if (action === 'fest_look') return json({ fest });

      let r;
      try {
        r = runAction(cleanState(loaded.state), action, args, t, {
          newId: () => crypto.randomUUID(),
          me: userId,
          stats: loaded.stats ? cleanStats(loaded.stats) : undefined,
          other: other ? cleanState(other.state) : null,
          roll,
          bite,
          seed,
          fest,
        });
      } catch (e) {
        if (e instanceof RuleError) return json({ error: e.message }, 400);
        throw e;
      }

      // 그냥 읽기(1분마다 다시 읽기 · 타이머)에서 규칙이 아무것도 바꾸지 않았으면 저장하지 않는다:
      // 건물 · 주민 줄을 매분 다시 쓰지 않고 (가득한 낚시 기력의 fishAt 만 옮긴 것은 바뀐 것으로 보지 않는다 — unchanged), 그 사이 누른 동작이 'conflict' 로 다시 도는 일도 줄인다
      // (last_seen_at 은 적기만 하고 읽는 곳이 없다. 들어올 때(entry)는 관리자 1만 때문에 늘 저장)
      if (action === 'state' && !isEntry(action, args) && !r.spend && unchanged(r.state, cleanState(loaded.state))) {
        hideCast(loaded.state);
        return json({ ...loaded.state, ...r.out });
      }

      // 서리 보기는 읽기만
      if (action === 'seori_look') return json({ look: r.out.look });

      const { data: saved, error: saveErr } = action === 'seori'
        ? await sb.rpc('village_seori_commit', {
          p_user: userId,
          p_version: loaded.version,
          p_t: t,
          p_state: r.state,
          p_target: target,
          p_target_version: other!.version,
          p_target_state: r.other,
        })
        : action === 'praise'
        ? await sb.rpc('village_praise_commit', {
          p_user: userId,
          p_version: loaded.version,
          p_t: t,
          p_state: r.state,
          p_target: args[0],
          p_points: CONST.praise_points,
        })
        : action === 'fest_give'
        ? await sb.rpc('village_fest_commit', {
          p_user: userId,
          p_version: loaded.version,
          p_t: t,
          p_state: r.state,
          p_month: festMonth(t),
          p_n: r.out.gave,
        })
        : await sb.rpc('village_commit', {
          p_user: userId,
          p_version: loaded.version,
          p_t: t,
          p_state: r.state,
          p_action: action,
          p_spend: r.spend?.n ?? 0,
          p_spend_ref: r.spend?.ref ?? null,
          p_entry: isEntry(action, args),
        });
      if (saveErr) {
        if (saveErr.message === 'conflict') { await pause(attempt); continue; }
        if (COMMIT_REJECTS.has(saveErr.message)) return json({ error: saveErr.message }, saveErr.message === 'need login' ? 401 : 400);
        throw new Error(saveErr.message);
      }
      // 던진 찌의 물고기는 챔질(fish_reel) 전까지 기기에 보내지 않는다
      hideCast(saved.state);
      return json({ ...saved.state, ...r.out, ...(action === 'praise' || action === 'seori' ? { visit: saved.visit } : {}), ...(fest ? { fest: action === 'fest_give' ? await festInfo(t).catch(() => fest) : fest } : {}) });
    }
    // 같은 사람의 요청이 계속 겹칠 때 (거의 없다)
    return json({ error: 'busy' }, 503);
  } catch (e) {
    console.error('village-action', e);
    return json({ error: 'server error' }, 500);
  }
});
