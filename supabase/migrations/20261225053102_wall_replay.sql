-- 시아벽바둑 다시 보기 (기보, games/wall/PRD.md '다시 보기'): 끝난 판을 기기가 규칙 코드(_shared/wall/rules.ts)로 처음부터 다시 돌려 본다.
--   판에 필요한 것은 wall_games.state 에 이미 있다 (씨앗 · 옵션 · 둔 수 log · 결과 — Edge Function wall-action 이 수마다 저장). 새 표 · 새 칸은 없다.
--   함수는 모두 읽기만 한다 (stable: Postgres 가 stable 함수 안의 insert · update · delete 를 거절한다). 전적 · 해피코인 · 미션 · 랭킹에 닿지 않는다.
--     wall_replay_list()     요약만 (판 상태는 없다): 내 끝난 판 최근 10개 + 고수 대국 최근 10개
--     wall_replay_get(p_id)  판 하나의 상태: 내 끝난 판이거나, 지금 고수 대국 목록에 있는 판일 때만. 아니면 모두 'no game'
--   고수 대국 = 지금 랭킹(wall_ranking) 10위 안 사람이 한 명이라도 둔, 끝난 1:1 판 (6수 미만으로 끝난 판은 뺀다).
--     시아공성전 다시 보기(20261223112024_siege_fun.sql 의 siege_replay_list · siege_replay_get)보다 더 내보내지 않는다:
--     남의 AI 판 · 끝나지 않은 판 · 버려진 판(cancelled)은 없고, 닉네임 + 결과 + 판을 그릴 상태뿐이다 (사람 id 는 내보내지 않는다).
--   관리자는 wall_ranking 이 하는 대로 (rank_profiles, 20261210133708_ranking_no_admin.sql): 랭킹에 없으니 관리자 혼자서는 고수 대국을 만들지 못한다.
--   기기는 여전히 wall_games 를 직접 읽지 못한다 (권한은 그대로).

-- 고수 대국을 끝난 순서로 훑는 색인: 끝난 1:1 판만 담는다 (두는 중인 판의 저장은 이 색인을 건드리지 않는다)
create index if not exists wall_games_pvp_done_idx on public.wall_games (done_at desc) where kind = 'pvp' and status = 'done';

-- 고수 대국에 넣는 판의 최소 수: 이보다 일찍 끝난 판(시작하자마자 나간 판)은 볼 것이 없다
create or replace function public._wall_replay_min_plies() returns int
language sql immutable as $$ select 6 $$;
revoke all on function public._wall_replay_min_plies() from public, anon, authenticated;

-- 지금의 고수 대국 (최근 10판). 목록(wall_replay_list)과 한 판 읽기(wall_replay_get)가 같은 것을 쓴다 — '목록에 있는 판만 읽을 수 있다'
create or replace function public._wall_replay_top() returns table (id uuid, done_at timestamptz)
language sql stable security definer set search_path = public as $$
  with top as materialized (select k.user_id from public.wall_ranking k where k.place <= 10)
  select g.id, g.done_at
  from public.wall_games g
  where g.kind = 'pvp' and g.status = 'done' and g.done_at is not null and g.guest is not null
    and (g.host in (select t.user_id from top t) or g.guest in (select t.user_id from top t))
    and jsonb_typeof(g.state->'result') = 'object'
    and case when jsonb_typeof(g.state->'log') = 'array'
          then jsonb_array_length(g.state->'log') >= public._wall_replay_min_plies() else false end
  order by g.done_at desc, g.id desc
  limit 10
$$;
revoke all on function public._wall_replay_top() from public, anon, authenticated;

-- 다시 볼 판 목록 (요약만). mine = 내 끝난 판 (AI · 1:1), top = 고수 대국
--   mine 한 줄: id · at(끝난 때) · kind · level · opp(상대 닉네임, AI 판 · 떠난 상대는 null) · seat(내 자리) · winner(이긴 자리, 무승부 null) · plies(수) · rules(규칙 버전)
--   top 한 줄:  id · at · names[방장, 상대] · winner · plies · rules
create or replace function public.wall_replay_list() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare me uuid := auth.uid(); mine jsonb; top jsonb;
begin
  if me is null then raise exception 'need login'; end if;
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', g.id, 'at', g.done_at, 'kind', g.kind, 'level', g.level,
      'opp', (select p.nickname from public.profiles p where p.id = case when g.host = me then g.guest else g.host end),
      'seat', case when g.host = me then 0 else 1 end,
      'winner', g.state->'result'->'winner',
      'plies', case when jsonb_typeof(g.state->'log') = 'array' then jsonb_array_length(g.state->'log') else 0 end,
      'rules', g.state->'rules') order by s.done_at desc, s.id desc), '[]'::jsonb) into mine
  from (
    select w.id, w.done_at from public.wall_games w
    where w.status = 'done' and w.done_at is not null and (w.host = me or w.guest = me)
    order by w.done_at desc, w.id desc limit 10) s
  join public.wall_games g on g.id = s.id;
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', g.id, 'at', g.done_at, 'names', jsonb_build_array(h.nickname, q.nickname),
      'winner', g.state->'result'->'winner',
      'plies', jsonb_array_length(g.state->'log'),
      'rules', g.state->'rules') order by t.done_at desc, t.id desc), '[]'::jsonb) into top
  from public._wall_replay_top() t
  join public.wall_games g on g.id = t.id
  join public.profiles h on h.id = g.host
  join public.profiles q on q.id = g.guest;
  return jsonb_build_object('mine', mine, 'top', top);
end $$;
revoke all on function public.wall_replay_list() from public, anon, authenticated;
grant execute on function public.wall_replay_list() to authenticated;

-- 판 하나 (다시 보기용): 내 끝난 판이거나 지금 고수 대국 목록에 있는 판만. 없는 판 · 끝나지 않은 판 · 남의 판은 모두 같은 답 'no game'
--   돌려주는 것: id · kind · level · me(내 자리 0 · 1, 구경이면 -1) · names[방장, 상대] · state(wall_games.state 그대로)
create or replace function public.wall_replay_get(p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare me uuid := auth.uid(); g public.wall_games; seat int;
begin
  if me is null then raise exception 'need login'; end if;
  select * into g from public.wall_games where id = p_id;
  if not found or g.status <> 'done' or g.state is null then raise exception 'no game'; end if;
  seat := case when g.host = me then 0 when g.guest = me then 1 else -1 end;
  if seat < 0 and not exists (select 1 from public._wall_replay_top() t where t.id = g.id) then
    raise exception 'no game';
  end if;
  return jsonb_build_object('id', g.id, 'kind', g.kind, 'level', g.level, 'me', seat,
    'names', jsonb_build_array(
      (select p.nickname from public.profiles p where p.id = g.host),
      (select p.nickname from public.profiles p where p.id = g.guest)),
    'state', g.state);
end $$;
revoke all on function public.wall_replay_get(uuid) from public, anon, authenticated;
grant execute on function public.wall_replay_get(uuid) to authenticated;
