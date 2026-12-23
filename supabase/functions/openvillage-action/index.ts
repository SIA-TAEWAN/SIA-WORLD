/**
 * openvillage-action: 오픈빌리지의 동작 하나를 서버 시각으로 처리한다 (20261205053830_openvillage.sql).
 * 입력 { action, args, device, worldVersion? } (사용자 JWT 로 호출). worldVersion = 기기가 가진 땅의 버전:
 *   이번에 땅을 저장하지 않았고 서버 땅 버전도 그대로면 답의 world 는 null (기기는 가진 땅에 끝난 공사만 마무리해서 쓴다 — api.ts). 규칙은 _shared/openvillage/ — 화면 테스트 모드와 같은 코드 한 벌.
 *
 *   ov_load(user) → 규칙(runAction, 서버 시각 t, 새 id = crypto.randomUUID) → ov_commit(user, version, state, worldVersion, world | null, …)
 *   모두가 같은 땅(ov_world 한 줄)을 쓰므로 그사이 누가 땅을 바꿨으면 'conflict' → 처음부터 다시 (최대 6번)
 *
 * 부계정 막기: 기기 표시(device, 기기에 저장된 무작위 값)와 IP 를 소금을 친 해시로 World.net[나] 에 적어 두고,
 *   상대의 표시와 하나라도 같으면 서리 · 알바 · 폐가 철거를 막는다 (규칙의 sameNet). 기기 표시는 4개까지, IP 는 마지막 것 하나. 원래 값은 저장하지 않는다.
 *
 * 요청마다 한 줄 기록: openvillage-action <동작> world=<땅 JSON 글자 수> tries=<시도 수> saved=<땅 저장> sent=<땅을 보냈나>
 *
 * 출력: { now, me, profile, world(우편함은 내 것만, net 은 비움 · 위 조건이면 null), worldVersion, names, plays, trophy(다른 게임 기록 — 트로피 장식 조건), coins, nickname, admin, coinGot?(알바), ...out }. 규칙이 거절하면 400 { error }, 로그인 안 됨 401, 서버 문제 5xx.
 */
import { createClient } from 'npm:@supabase/supabase-js@2.118.0';
import { RuleError } from '../_shared/openvillage/rules.ts';
import { cleanProfile, cleanWorld } from '../_shared/openvillage/state-json.ts';
import { isAction, runAction } from '../_shared/openvillage/action.ts';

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

const COMMIT_REJECTS = new Set(['not enough coin', 'already spent', 'need login']);
const pause = (attempt: number) => new Promise((ok) => setTimeout(ok, 30 + Math.random() * 80 * (attempt + 1)));

/** 소금 친 해시 앞 12자 (기기 · IP 원래 값은 남기지 않는다) */
async function tag(kind: string, v: string): Promise<string> {
  // 소금은 비밀이어야 한다 (공개된 SUPABASE_URL 이면 IP 40억 개를 다 해 보면 풀린다)
  const salt = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${salt}:${kind}:${v}`));
  return kind + ':' + [...new Uint8Array(buf)].slice(0, 6).map((b) => b.toString(16).padStart(2, '0')).join('');
}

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
    const args = Array.isArray(body?.args) ? body.args : [];
    if (!isAction(action)) return json({ error: 'bad action' }, 400);
    const device = typeof body?.device === 'string' ? body.device.slice(0, 64) : '';
    const knownWorld = Number.isSafeInteger(body?.worldVersion) ? (body.worldVersion as number) : null;
    const ip = (req.headers.get('x-forwarded-for') ?? '').split(',')[0].trim();
    const myNet = [...(device ? [await tag('d', device)] : []), ...(ip ? [await tag('i', ip)] : [])];

    for (let attempt = 0; attempt < 6; attempt++) {
      const { data: loaded, error: loadErr } = await sb.rpc('ov_load', { p_user: userId });
      if (loadErr) {
        if (loadErr.message === 'need login') return json({ error: 'need login' }, 401);
        if (loadErr.message === 'game closed') return json({ error: 'game closed' }, 400);
        throw new Error(loadErr.message);
      }
      const t = Number(loaded?.now);
      if (!Number.isSafeInteger(t)) throw new Error('bad load');
      const world = cleanWorld(loaded.world);
      const profile = cleanProfile(loaded.state, t);
      // 기기 표시가 바뀌었을 때만 땅에 적는다 (땅 한 줄을 덜 다시 쓰게)
      // 기기 표시는 최근 4개까지 쌓고, IP 는 지금 것 하나만 (휴대폰 IP 는 자주 바뀌고 통신사 공용 IP 를 여럿이 함께 쓰므로,
      // 지난 IP 를 쌓아 두면 모르는 사람끼리 '같은 인터넷'으로 막힌다)
      const oldNet = world.net[userId] ?? [];
      const myIp = myNet.filter((x) => x.startsWith('i:'));
      const devices = [...new Set([...myNet, ...oldNet].filter((x) => x.startsWith('d:')))].slice(0, 4);
      const net = [...devices, ...(myIp.length ? myIp : oldNet.filter((x) => x.startsWith('i:')).slice(0, 1))];
      const netChanged = net.join() !== oldNet.join();
      if (netChanged) world.net[userId] = net;
      const plays: Record<string, number> = {};
      for (const [k, v] of Object.entries(loaded.plays ?? {})) plays[k] = Number(v) || 0;

      // 다른 게임 기록 (트로피 장식 조건): 옛 ov_load 는 보내지 않는다 → 모두 0
      const tr = (loaded.trophy ?? {}) as Record<string, unknown>;
      const trophy = { dodgeChamps: Number(tr.dodgeChamps) || 0, dodgeHard: Number(tr.dodgeHard) || 0, siegeStars: Number(tr.siegeStars) || 0, siegeRating: Number(tr.siegeRating) || 0 };

      let r;
      try {
        r = runAction({ me: userId, profile, world }, action, args, t, {
          newId: () => crypto.randomUUID(),
          plays,
          trophy,
          sameNet: (owner) => (world.net[owner] ?? []).some((x) => myNet.includes(x)),
        });
      } catch (e) {
        if (e instanceof RuleError) return json({ error: e.message }, 400);
        throw e;
      }
      const worldChanged = r.worldChanged || netChanged;
      const myMail = r.state.world.mail[userId];
      let worldVersionOut = Number(loaded.worldVersion);
      const reply = (coins: number, coinGot?: boolean) => {
        // 땅을 저장하지 않았고 기기가 가진 버전과 같으면 땅은 보내지 않는다 (30초 읽기마다 땅 전체를 보내지 않게)
        const sendWorld = worldChanged || knownWorld !== Number(loaded.worldVersion);
        console.log(`openvillage-action ${action} world=${r.worldSize} tries=${attempt + 1} saved=${worldChanged} sent=${sendWorld}`);
        return json({
          // 기기 · IP 표시(net)는 서버만 본다 — 남에게 보내지 않는다. 우편함도 내 것만
          now: t, me: userId, profile: r.state.profile,
          world: sendWorld ? { ...r.state.world, net: {}, mail: myMail ? { [userId]: myMail } : {} } : null,
          worldVersion: worldVersionOut,
          names: loaded.names ?? {}, plays, trophy, coins, nickname: loaded.nickname, admin: loaded.admin === true, ...r.out,
          // 알바 해피코인: 받기 제한(15초 · 하루 한도)에 걸려 못 받았으면 false
          ...(r.coin ? { coinGot: coinGot === true } : {}),
        });
      };

      // 그냥 읽기에서 아무것도 안 바뀌었으면 저장하지 않는다
      if (action === 'state' && !worldChanged && JSON.stringify(r.state.profile) === JSON.stringify(profile) && JSON.stringify(loaded.state) !== '{}') {
        return reply(Number(loaded.coins) || 0);
      }

      const { data: saved, error: saveErr } = await sb.rpc('ov_commit', {
        p_user: userId,
        p_version: loaded.version,
        p_state: r.state.profile,
        p_world_version: loaded.worldVersion,
        p_world: worldChanged ? r.state.world : null,
        p_spend: r.spend?.n ?? 0,
        p_spend_ref: r.spend?.ref ?? null,
        p_coin_ref: r.coin,
      });
      if (saveErr) {
        if (saveErr.message === 'conflict') {
          await pause(attempt);
          continue;
        }
        if (COMMIT_REJECTS.has(saveErr.message)) return json({ error: saveErr.message }, saveErr.message === 'need login' ? 401 : 400);
        throw new Error(saveErr.message);
      }
      worldVersionOut = Number(saved?.worldVersion ?? loaded.worldVersion);
      return reply(Number(saved?.coins) || 0, saved?.coinGot === true);
    }
    console.log(`openvillage-action ${action} tries=6 busy`);
    return json({ error: 'busy' }, 503);
  } catch (e) {
    console.error('openvillage-action', e);
    return json({ error: 'server error' }, 500);
  }
});
