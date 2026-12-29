-- 엘리멘탈 소환사: 아레나 방어 전투 다시 보기 (games/hsummon/PRD.md '아레나'). 추가만 한다.
--   표   hsummon_arena_replay (방어 기록 한 줄에 하나: 규칙 버전 · 두 팀의 스냅숏 · 씨앗 · 명령)
--   함수 hsummon_arena_replay (한 판 꺼내기) · _hsummon_arena_ctx (방어 기록에 v = 다시 볼 수 있는 규칙 버전) · hsummon_commit_soc (+ 저장)
--   크론 sia-hsummon-replay-prune (날마다 05:12 KST: 14일이 지난 것을 지운다)
-- 저장하는 것은 서버가 다시 돌려 확인한 전투의 입력뿐이다. 볼 수 있는 사람은 방어한 사람과 공격한 사람 본인뿐이고, 남의 번호는 없는 것과 똑같이 답한다.
-- 보관: 방어자마다 최근 10개 (방어 기록 창이 보여 주는 수, AR.log) · 14일. 방어 기록이 지워지면 같이 지워진다.

create table if not exists public.hsummon_arena_replay (
  log_id bigint primary key references public.hsummon_arena_log(id) on delete cascade,
  rules int not null,
  data jsonb not null,
  at timestamptz not null default now()
);
create index if not exists hsummon_arena_replay_at_idx on public.hsummon_arena_replay (at);
alter table public.hsummon_arena_replay enable row level security;
revoke all on public.hsummon_arena_replay from public, anon, authenticated;

-- 방금 저장한 한 판의 입력을 그 방어 기록에 붙인다. 꼴이 이상하거나 너무 크면 붙이지 않을 뿐이다 (전투 결과는 그대로 저장된다)
create or replace function public._hsummon_replay_put(p_user uuid, p_def text, p_rec jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare v_def uuid; v_log bigint; d jsonb;
begin
  if p_def is null or p_def !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then return; end if;
  if jsonb_typeof(p_rec -> 'rules') is distinct from 'number' or jsonb_typeof(p_rec -> 'my') is distinct from 'array' or jsonb_typeof(p_rec -> 'foe') is distinct from 'array'
    or jsonb_typeof(p_rec -> 'seed') is distinct from 'number' or jsonb_typeof(p_rec -> 'inputs') is distinct from 'array' then return; end if;
  d := jsonb_build_object('my', p_rec -> 'my', 'foe', p_rec -> 'foe', 'seed', p_rec -> 'seed', 'inputs', p_rec -> 'inputs');
  if pg_column_size(d) > 40000 then return; end if;
  v_def := p_def::uuid;
  -- hsummon_commit_ar 이 이 트랜잭션에서 넣은 줄 (at = now()). 방어자의 아레나 줄이 잠겨 있어 다른 판과 섞이지 않는다
  select l.id into v_log from public.hsummon_arena_log l where l.def_user = v_def and l.atk_user = p_user and l.at = now() order by l.id desc limit 1;
  if v_log is null then return; end if;
  insert into public.hsummon_arena_replay (log_id, rules, data) values (v_log, (p_rec ->> 'rules')::int, d) on conflict (log_id) do nothing;
  delete from public.hsummon_arena_replay r using public.hsummon_arena_log l
    where l.id = r.log_id and l.def_user = v_def
      and (r.at < now() - interval '14 days' or l.id < (select x.id from public.hsummon_arena_log x where x.def_user = v_def order by x.id desc offset 9 limit 1));
end $$;
revoke all on function public._hsummon_replay_put(uuid, text, jsonb) from public, anon, authenticated;

-- 20261228225835 의 것 + 다시 보기. p_soc = { "lend": <후보의 번호>, "rec": { rules, my, foe, seed, inputs } }
create or replace function public.hsummon_commit_soc(p_user uuid, p_version bigint, p_state jsonb, p_spend int, p_took bigint[], p_ar jsonb, p_soc jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare res jsonb;
begin
  res := public.hsummon_commit_ar(p_user, p_version, p_state, p_spend, p_took, p_ar);
  perform public._hsummon_wboss_put(p_user, p_state);
  if jsonb_typeof(p_soc -> 'rec') = 'object' then perform public._hsummon_replay_put(p_user, p_ar #>> '{f,def}', p_soc -> 'rec'); end if;
  if jsonb_typeof(p_soc -> 'lend') = 'number' then perform public._hsummon_lend_use(p_user, (p_soc ->> 'lend')::bigint); end if;
  perform public._hsummon_lend_put(p_user, p_state);
  return res;
end $$;
revoke all on function public.hsummon_commit_soc(uuid, bigint, jsonb, int, bigint[], jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.hsummon_commit_soc(uuid, bigint, jsonb, int, bigint[], jsonb, jsonb) to service_role;

-- 한 판 꺼내기: 방어한 사람과 공격한 사람만. 없는 번호 · 남의 번호 · 기간이 지난 것은 모두 'no replay'
create or replace function public.hsummon_arena_replay(p_user uuid, p_id bigint) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare r jsonb;
begin
  perform public._require_open('hsummon', p_user);
  select v.data || jsonb_build_object('rules', v.rules, 'n', l.atk_name, 'win', l.win, 'mine', l.def_user = p_user) into r
    from public.hsummon_arena_replay v join public.hsummon_arena_log l on l.id = v.log_id
    where v.log_id = p_id and (l.def_user = p_user or l.atk_user = p_user) and v.at > now() - interval '14 days';
  if r is null then raise exception 'no replay'; end if;
  return r;
end $$;
revoke all on function public.hsummon_arena_replay(uuid, bigint) from public, anon, authenticated;
grant execute on function public.hsummon_arena_replay(uuid, bigint) to service_role;

-- 20261225035017_hsummon_arena.sql 그대로 + 방어 기록의 v (다시 볼 수 있으면 그 전투의 규칙 버전, 없으면 null). 옛 규칙은 모르는 칸을 버린다
create or replace function public._hsummon_arena_ctx(p_user uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'on', public._hsummon_arena_on(),
    'rating', (select rating from public.hsummon_arena where user_id = p_user),
    'log', coalesce((select jsonb_agg(jsonb_build_object('i', l.id, 'n', l.atk_name, 'r', l.atk_rating, 'win', l.win, 'd', l.delta,
        'at', floor(extract(epoch from l.at) * 1000)::bigint,
        'v', (select v.rules from public.hsummon_arena_replay v where v.log_id = l.id and v.at > now() - interval '14 days')) order by l.id desc)
      from (select * from public.hsummon_arena_log where def_user = p_user order by id desc limit 10) l), '[]'::jsonb))
$$;
revoke all on function public._hsummon_arena_ctx(uuid) from public, anon, authenticated;

-- 05:12 KST = 20:12 UTC
select cron.schedule('sia-hsummon-replay-prune', '12 20 * * *', $$delete from public.hsummon_arena_replay where at < now() - interval '14 days'$$);
