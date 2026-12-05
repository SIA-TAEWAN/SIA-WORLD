/**
 * wall-action: 시아벽바둑 동작 하나 (20261205143037_wall.sql). 입력 { action, args } (사용자 JWT 로 호출).
 * 규칙 · 동작은 _shared/wall/server.ts (화면 테스트 모드와 같은 코드 한 벌). 여기는 Store 를 wall_games 표로 잇기만 한다.
 * 표는 service role 로만 읽고 쓴다 (기기는 직접 못 읽음). 저장은 version 이 그대로일 때만 (낙관적 잠금, 어긋나면 server.ts 가 다시 한다).
 * 출력: server.ts 의 Reply. 규칙 · 동작이 거절하면 400 { error }, 로그인 안 됨 401, 닫힌 게임 400 'game closed', 서버 문제 5xx.
 */
import { createClient } from 'npm:@supabase/supabase-js@2.118.0';
import { ActError, act, rowFrom, type NewRow, type Row, type Store } from '../_shared/wall/server.ts';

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
    rematch: r.rematch, next_id: r.next_id, updated_at: new Date().toISOString(),
  };
}
const fail = (where: string, e: { message: string } | null) => {
  if (e) throw new Error(`${where}: ${e.message}`);
};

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
      const { data, error } = await sb.from('wall_games').select('*').eq('status', 'waiting').eq('kind', 'pvp').is('guest', null)
        .gte('touched_at', new Date(since).toISOString()).order('created_at', { ascending: false }).limit(30);
      fail('waiting', error);
      return (data ?? []).map(rowFrom);
    },
    async mine(user) {
      const { data, error } = await sb.from('wall_games').select('*').in('status', ['waiting', 'playing'])
        .or(`host.eq.${user},guest.eq.${user}`).limit(10);
      fail('mine', error);
      return (data ?? []).map(rowFrom);
    },
    async record(id) {
      const { data, error } = await sb.rpc('wall_record', { p_id: id });
      if (error) {
        console.error('wall_record', error.message);
        return null;
      }
      return data as Record<string, unknown>;
    },
    async names(ids) {
      const list = [...new Set(ids)].filter((x) => /^[0-9a-f-]{36}$/.test(x));
      if (!list.length) return {};
      const { data, error } = await sb.from('profiles').select('id,nickname').in('id', list);
      fail('names', error);
      return Object.fromEntries((data ?? []).map((p: { id: string; nickname: string }) => [p.id, p.nickname]));
    },
    async stats(user) {
      const [{ data: r, error: e1 }, { data: n, error: e2 }] = await Promise.all([
        sb.from('wall_rankings').select('wins,losses').eq('user_id', user).maybeSingle(),
        sb.rpc('wall_ai_today', { p_user: user }),
      ]);
      fail('stats', e1);
      fail('ai today', e2);
      return { wins: Number(r?.wins) || 0, losses: Number(r?.losses) || 0, aiToday: Number(n) || 0 };
    },
  };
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
    const action = typeof body?.action === 'string' ? body.action : '';
    const args = body?.args && typeof body.args === 'object' ? (body.args as Record<string, unknown>) : {};

    // 열림 확인 (관리자는 닫혀도) — 판을 나가는 것 · 보는 것은 닫혀 있어도 된다
    const { data: chk, error: chkErr } = await sb.rpc('wall_check', { p_user: userId });
    if (chkErr && !(chkErr.message === 'game closed' && (action === 'leave' || action === 'state'))) {
      if (chkErr.message === 'need login') return json({ error: 'need login' }, 401);
      if (chkErr.message === 'game closed') return json({ error: 'game closed' }, 400);
      throw new Error(chkErr.message);
    }
    const base = Date.now();
    const serverNow = Number(chk?.now);
    const offset = Number.isFinite(serverNow) ? serverNow - base : 0;
    const out = await act(dbStore(() => Date.now() + offset), userId, action, args);
    return json(out);
  } catch (e) {
    if (e instanceof ActError) return json({ error: e.message }, e.message === 'busy' ? 503 : 400);
    console.error('wall-action', e);
    return json({ error: 'server error' }, 500);
  }
});
