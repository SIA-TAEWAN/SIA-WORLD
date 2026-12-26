/**
 * wall-action: 시아벽바둑 동작 하나 (20261205143037_wall.sql). 입력 { action, args } (사용자 JWT 로 호출).
 * 규칙 · 동작은 _shared/wall/server.ts (화면 테스트 모드와 같은 코드 한 벌). 여기는 Store 를 wall_games 표로 잇기만 한다.
 * 표는 service role 로만 읽고 쓴다 (기기는 직접 못 읽음). 저장은 version 이 그대로일 때만 (낙관적 잠금, 어긋나면 server.ts 가 다시 한다).
 * 끝난 판의 기록(wall_record)에는 끝까지 남은 사람마다 하루 미션 통계도 넘긴다 (record.missions[사람] = 그 사람의 오늘 미션).
 * 빠른 대전 (동작 quick, …_wall_quick.sql): 찾는 줄 · 점수 · 차단 목록을 읽어 server.ts 가 짝을 고른다. 점수는 wall_record 가 정한다 (rated 칸은 여기서 쓰지 않는다).
 * 출력: server.ts 의 Reply. 규칙 · 동작이 거절하면 400 { error }, 로그인 안 됨 401, 닫힌 게임 400 'game closed', 서버 문제 5xx.
 */
import { createClient } from 'npm:@supabase/supabase-js@2.118.0';
import { ActError, QUICK_CANDS, act, rowFrom, type NewRow, type Row, type Store } from '../_shared/wall/server.ts';
import { RATING_START } from '../_shared/rating.ts';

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

const iso = (ms: number | null) => (ms === null ? null : new Date(ms).toISOString());
function toDb(r: NewRow | Row) {
  return {
    kind: r.kind, level: r.level, host: r.host, guest: r.guest, opts: r.opts, status: r.status, state: r.state,
    deadline: iso(r.deadline), started_at: iso(r.started_at), done_at: iso(r.done_at), touched_at: iso(r.touched_at),
    rematch: r.rematch, next_id: r.next_id, quick_at: iso(r.quick_at), updated_at: new Date().toISOString(),
  };
}
const fail = (where: string, e: { message: string } | null) => {
  if (e) throw new Error(`${where}: ${e.message}`);
};

// 같은 인스턴스가 이어서 받는 요청(판 중 0.5~2초마다)은 로그인 확인 · 닉네임 읽기를 다시 하지 않는다 — 한 수에 서버 왕복 2번을 줄인다.
// 토큰은 getUser 로 한 번 확인한 것만 15초 동안 기억한다 (보안 점검 12-25: 60초 → 15초. 로그아웃 · 다른 기기 로그인으로
// 끊긴 토큰이 그만큼만 더 통한다. 판 중 요청은 0.5~2초마다라 15초여도 왕복은 거의 그대로 줄어든다).
const TOKEN_TTL_MS = 15_000;
const NAME_TTL_MS = 5 * 60_000;
const tokenCache = new Map<string, { user: string; at: number }>();
const nameCache = new Map<string, { name: string; at: number }>();
function trim<T>(m: Map<string, T>) {
  while (m.size > 500) m.delete(m.keys().next().value as string);
}
/** 판 안에서 쓰는 동작 — 게임이 닫혀도 하던 판은 끝까지 둘 수 있고, 열림 확인 왕복도 줄인다 */
const IN_GAME = new Set(['state', 'move', 'timeout', 'leave']);
// 빠른 대전은 찾는 동안 2초마다 quick 을 부른다: 열림 확인(wall_check)은 사람마다 이 시간에 한 번만.
// wall_check 가 거절하는 것은 둘이다 — 닫힌 게임 (닫은 뒤 이만큼은 더 찾고 짝이 될 수 있다: 닫기 직전에 시작한 판과 같다),
// 캐릭터가 없는 사람 (그사이 지워졌어도 줄을 만들거나 남의 줄에 들어가지 못한다: wall_games.host · guest 가 profiles 를 가리킨다).
// 끊긴 토큰은 위 TOKEN_TTL_MS 가 따로 막는다
const OPEN_TTL_MS = 10_000;
const openCache = new Map<string, number>();
const UUID = /^[0-9a-f-]{36}$/;

function dbStore(clock: () => number): Store {
  return {
    now: clock,
    seed: () => crypto.getRandomValues(new Uint32Array(1))[0],
    async get(id) {
      if (!/^[0-9a-f-]{36}$/.test(id)) return null;
      const { data, error } = await sb.from('wall_games').select('*').eq('id', id).maybeSingle();
      fail('get', error);
      return data ? rowFrom(data) : null;
    },
    async insert(r) {
      const { data, error } = await sb.from('wall_games').insert(toDb(r)).select('*').single();
      fail('insert', error);
      return rowFrom(data);
    },
    async save(r, version) {
      const { data, error } = await sb.from('wall_games').update({ ...toDb(r), version: version + 1 })
        .eq('id', r.id).eq('version', version).select('id');
      fail('save', error);
      return (data ?? []).length === 1;
    },
    async waiting(since) {
      // 빠른 대전을 찾는 줄(quick_at)은 방이 아니다
      const { data, error } = await sb.from('wall_games').select('*').eq('status', 'waiting').eq('kind', 'pvp').is('guest', null).is('quick_at', null)
        .gte('touched_at', new Date(since).toISOString()).order('created_at', { ascending: false }).limit(30);
      fail('waiting', error);
      return (data ?? []).map(rowFrom);
    },
    async quickWaiting(live, user, before) {
      if (!UUID.test(user)) return [];
      // 내 줄은 빼고, 나보다 먼저(같은 때 포함) 찾기 시작한 줄만 읽는다 — 찾는 사람이 많아도 내가 고를 수 있는 줄이 잘려 나가지 않게
      let q = sb.from('wall_games').select('*').eq('status', 'waiting').eq('kind', 'pvp').is('guest', null)
        .not('quick_at', 'is', null).neq('host', user).gte('touched_at', new Date(live).toISOString());
      if (before !== null) q = q.lte('quick_at', new Date(before).toISOString());
      const { data, error } = await q.order('quick_at', { ascending: true }).order('id', { ascending: true }).limit(QUICK_CANDS);
      fail('quick waiting', error);
      return (data ?? []).map(rowFrom);
    },
    async ratings(ids) {
      const list = [...new Set(ids)].filter((x) => UUID.test(x));
      if (!list.length) return {};
      const { data, error } = await sb.from('wall_rankings').select('user_id,rating').in('user_id', list);
      fail('ratings', error);
      return Object.fromEntries(((data ?? []) as { user_id: string; rating: number }[]).map((x) => [String(x.user_id), Number(x.rating)]));
    },
    async blockedWith(user) {
      if (!UUID.test(user)) return [];
      // 내가 차단한 사람 + 나를 차단한 사람 (user_blocks, 20261225090732_support_block.sql)
      const { data, error } = await sb.from('user_blocks').select('user_id,blocked').or(`user_id.eq.${user},blocked.eq.${user}`).limit(1000);
      fail('blocks', error);
      return ((data ?? []) as { user_id: string; blocked: string }[]).map((x) => (String(x.user_id) === user ? String(x.blocked) : String(x.user_id)));
    },
    async mine(user) {
      const { data, error } = await sb.from('wall_games').select('*').in('status', ['waiting', 'playing'])
        .or(`host.eq.${user},guest.eq.${user}`).limit(10);
      fail('mine', error);
      return (data ?? []).map(rowFrom);
    },
    async record(id, stats) {
      // 하루 미션 통계 (_shared/wall/missions.ts recordStats — 서버가 둔 판에서 센다). SQL 이 기록하는 판 · 사람만 더한다
      const { data, error } = await sb.rpc('wall_record', { p_id: id, p_stats: stats ?? null });
      if (error) {
        console.error('wall_record', error.message);
        return null;
      }
      return data as Record<string, unknown>;
    },
    async unrecorded(user, before) {
      // 하루 안에 끝난 판만 (오래된 실패는 다시 하지 않는다)
      const { data, error } = await sb.from('wall_games').select('id').eq('status', 'done').eq('recorded', false)
        .or(`host.eq.${user},guest.eq.${user}`)
        .lte('done_at', new Date(before).toISOString()).gte('done_at', new Date(before - 86_400_000).toISOString())
        .order('done_at', { ascending: false }).limit(5);
      fail('unrecorded', error);
      return ((data ?? []) as { id: string }[]).map((x) => String(x.id));
    },
    async names(ids) {
      const list = [...new Set(ids)].filter((x) => /^[0-9a-f-]{36}$/.test(x));
      const t = Date.now();
      const out: Record<string, string> = {};
      const miss = list.filter((id) => {
        const c = nameCache.get(id);
        if (c && t - c.at < NAME_TTL_MS) out[id] = c.name;
        return !(id in out);
      });
      if (miss.length) {
        const { data, error } = await sb.from('profiles').select('id,nickname').in('id', miss);
        fail('names', error);
        for (const p of (data ?? []) as { id: string; nickname: string }[]) {
          out[p.id] = p.nickname;
          nameCache.set(p.id, { name: p.nickname, at: t });
        }
        trim(nameCache);
      }
      return out;
    },
    async stats(user) {
      const [{ data: r, error: e1 }, { data: n, error: e2 }] = await Promise.all([
        sb.from('wall_rankings').select('wins,losses,rating,rated_wins,rated_losses').eq('user_id', user).maybeSingle(),
        sb.rpc('wall_ai_today', { p_user: user }),
      ]);
      fail('stats', e1);
      fail('ai today', e2);
      return {
        wins: Number(r?.wins) || 0, losses: Number(r?.losses) || 0, aiToday: Number(n) || 0,
        rating: r ? Number(r.rating) : RATING_START, rated: (Number(r?.rated_wins) || 0) + (Number(r?.rated_losses) || 0),
      };
    },
  };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'method not allowed' }, 405);
  try {
    const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
    const bodyP = req.json().catch(() => null);
    const t0 = Date.now();
    let userId = '';
    const cached = tokenCache.get(token);
    if (token && cached && t0 - cached.at < TOKEN_TTL_MS) userId = cached.user;
    else {
      const { data: auth, error: authErr } = await sb.auth.getUser(token);
      userId = auth?.user?.id ?? '';
      if (!userId) return authErr && !(authErr.status && authErr.status < 500) ? json({ error: 'auth unavailable' }, 503) : json({ error: 'need login' }, 401);
      tokenCache.set(token, { user: userId, at: t0 });
      trim(tokenCache);
    }

    const body = await bodyP;
    const action = typeof body?.action === 'string' ? body.action : '';
    const args = body?.args && typeof body.args === 'object' ? (body.args as Record<string, unknown>) : {};

    // 열림 확인 (관리자는 닫혀도): 새 판 · 방에 들어가는 동작만. 판 안의 동작은 내 판인지만 server.ts 가 확인한다.
    // 빠른 대전의 그만 찾기 · 쉬기 (quick { stop | rest }) 도 묻지 않는다: 내 찾는 줄을 닫기만 한다 (게임이 닫힌 뒤에도 줄은 닫을 수 있게)
    const openAt = action === 'quick' ? openCache.get(userId) : undefined;
    const closing = action === 'quick' && (args.stop === true || args.rest === true);
    if (!IN_GAME.has(action) && !closing && !(openAt !== undefined && t0 - openAt < OPEN_TTL_MS)) {
      const { error: chkErr } = await sb.rpc('wall_check', { p_user: userId });
      if (chkErr) {
        openCache.delete(userId);
        if (chkErr.message === 'need login') return json({ error: 'need login' }, 401);
        if (chkErr.message === 'game closed') return json({ error: 'game closed' }, 400);
        throw new Error(chkErr.message);
      }
      openCache.set(userId, t0);
      trim(openCache);
    }
    const out = await act(dbStore(() => Date.now()), userId, action, args);
    return json(out);
  } catch (e) {
    if (e instanceof ActError) return json({ error: e.message }, e.message === 'busy' ? 503 : 400);
    console.error('wall-action', e);
    return json({ error: 'server error' }, 500);
  }
});
