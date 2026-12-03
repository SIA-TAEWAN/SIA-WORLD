-- 188: 시아배구 AI 대전도 서버가 다시 돌려 본 승패만 기록한다 (전체검사 12-03, 186 다음)
--
-- 전에는 (056 · 072) 기기가 ai_match_finish(id, won) 으로 보낸 승패를 그대로 기록했다.
-- 이제:
--   volleyball_ai_start(char)   기기가 부른다. ai_match_start('volleyball', 'normal', char) 를 그대로 부르고(판 열기 · 끝내지 않은 판 마감 ·
--                               잠긴 캐릭터 · 하루 한도 셈은 그쪽), 그 판에 서버가 정한 씨앗(volley_seed)을 붙여 함께 돌려준다.
--                               기기는 카운트다운 동안 이 씨앗을 받아 경기를 시작한다 (첫 서브 · AI 의 난수가 모두 이 씨앗에서 나온다).
--   volleyball-finish (Edge Function, { ai, part })  기기가 내 조작이 바뀐 틱들(part.inp)을 올리면
--                               _shared/volleyball/verify.ts replayAi 로 처음부터 다시 돌려 승패를 정하고
--                               ai_match_finish_verified(user, id, won) (187, service_role) 로 기록한다.
--                               [나가기]로 나간 판(part.left)은 다시 돌려 보지 않고 패배로만.
--   volleyball_ai_load(user, id) service_role 만: 씨앗 · 시작 시각.
--   ai_match_finish(id, won) 는 이제 아무도 부르지 못한다 (탱크도 187 에서 검증 길로 옮겼다).
-- 판 표 · 하루 한도 · 시아코인 · 고양이 판 수(_ai_match_close, _count_play)는 그대로.

-- 탱크 쪽(187)이 다른 칸을 더해도 겹치지 않도록 배구 전용 이름
alter table public.ai_matches add column if not exists volley_seed int;

-- 기기: AI 대전을 연다 → ai_match_start 의 답 + { seed, rules }
create or replace function public.volleyball_ai_start(p_character text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); r jsonb; sd int := floor(random() * 2147483647)::int;
begin
  r := public.ai_match_start('volleyball', 'normal', p_character);
  update public.ai_matches set volley_seed = sd where id = (r->>'id')::uuid and user_id = me;
  if not found then raise exception 'no match'; end if;
  return r || jsonb_build_object('seed', sd, 'rules', public._volleyball_rules());
end $$;
revoke all on function public.volleyball_ai_start(text) from public, anon;
grant execute on function public.volleyball_ai_start(text) to authenticated;

-- volleyball-finish (service_role): 내 배구 AI 판의 씨앗 · 시작 시각 → { seed, started_ms, finished }
create or replace function public.volleyball_ai_load(p_user uuid, p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare m public.ai_matches;
begin
  select * into m from public.ai_matches where id = p_id;
  -- 없는 판 · 남의 판 · 다른 게임은 같은 답
  if not found or m.user_id is distinct from p_user or m.game <> 'volleyball' then raise exception 'no match'; end if;
  return jsonb_build_object('seed', m.volley_seed, 'started_ms', floor(extract(epoch from m.started_at) * 1000), 'finished', m.finished_at is not null);
end $$;
revoke all on function public.volleyball_ai_load(uuid, uuid) from public, anon, authenticated;
grant execute on function public.volleyball_ai_load(uuid, uuid) to service_role;

-- 기기가 보낸 승패를 그대로 기록하던 길은 닫는다 (탱크 · 배구 모두 검증 길: ai_match_finish_verified)
revoke execute on function public.ai_match_finish(uuid, boolean) from public, anon, authenticated;
