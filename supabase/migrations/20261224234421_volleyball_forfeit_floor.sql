-- 보안 점검 12-25: 시아배구 온라인 — 한쪽 몫만으로 건 '사라진 사람 패'(forfeit_later)를 상대가 아직 경기 중일 때 기록하지 않는다 + 무효 판 세기.
--
-- 전에는 (186) 한쪽 몫에 take(상대 자리를 AI 가 이어받음)만 있으면 forfeit_at = 지금 + 180초를 걸고, 그 안에 상대 몫이 오지 않으면
-- 상대의 패배로 기록했다. 상대(오른쪽) 몫의 스냅샷 · take 는 그 기기가 적은 것이라, 경기 초반에 지어낸 몫을 올려 두면
-- 진짜 경기가 180초보다 길 때 방장이 진 것으로 기록됐다 (방장 몫은 경기가 끝나야 올라온다). 방장 쪽에서도 같은 일을 할 수 있었다.
-- 이제
--   1) forfeit_at 은 경기가 시작된 뒤(live_at) forfeit_min_sec(1800초 = 한 경기 최대 길이 verify.ts MAX_TICKS 30분)보다 이르지 않다.
--      그보다 긴 기록은 받지 않으므로(checkPart), 그때까지는 상대가 정직하게 끝까지 했다면 자기 몫을 올렸다.
--      상대 몫이 오면 두 몫으로 정한다 (finish.ts decide: 끝까지 다시 돌려 맞으면 그 결과, 아니면 무효).
--      진짜로 상대가 사라진 경기는 전처럼 남은 사람 승으로 기록된다 — 다만 경기 시작 30분 뒤에 (정산은 전처럼 두 사람의
--      open · join · 몫 올리기 · settle 과 누구든 판을 열 때).
--   2) 무효(void)가 된 판은 몫을 올린 사람마다 pvp_disputes 에 한 번 센다 (20261224234417_pvp_disputes.sql).
--      두 몫이 어긋날 때 누가 고쳤는지는 가릴 수 없다 (방장이 상대 패킷을 지어냈는지, 상대가 패킷 · 스냅샷을 빼고 올렸는지).
--
-- 다시 정의하는 함수와 이전 최신 정의:
--   _volleyball_pvp_const(text)                      ← 186_volleyball_verify.sql (+ forfeit_min_sec)
--   volleyball_record_verified(uuid, uuid, text, …)  ← 186_volleyball_verify.sql

create or replace function public._volleyball_pvp_const(p_name text) returns int
language sql immutable as $$
  select case p_name
    when 'join_sec' then 90          -- 판을 연 뒤 이 안에 상대가 들어와야 한다 (카운트다운 3초 + 넉넉히)
    when 'host_first_sec' then 20    -- 상대가 이 안에 나를 상대로 연 판이 있으면 그 사람이 방장
    when 'open_gap_ms' then 800      -- 한 사람이 판을 여는 최소 간격
    when 'part_hours' then 3         -- 판을 연 뒤 이 시간이 지나면 몫을 받지 않는다 (줄도 지운다)
    when 'forfeit_sec' then 180      -- 이어받기 경기: 남은 쪽 몫이 온 뒤 이만큼 사라진 쪽 몫을 기다린다
    when 'forfeit_min_sec' then 1800 -- 이어받기 경기: 경기가 시작된 뒤 적어도 이만큼 지나야 '사라진 사람 패'를 기록한다 (한 경기 최대 길이)
  end
$$;
revoke all on function public._volleyball_pvp_const(text) from public, anon, authenticated;

create or replace function public.volleyball_record_verified(p_match uuid, p_user uuid, p_kind text, p_left int, p_right int, p_winner_side int, p_leaver_side int) returns jsonb
language plpgsql security definer set search_path = public as $$
declare m public.volleyball_matches; t timestamptz := clock_timestamp(); lv uuid; lc text;
begin
  select * into m from public.volleyball_matches where id = p_match for update;
  if not found then raise exception 'no match'; end if;
  if p_user is distinct from m.left_user_id and p_user is distinct from m.right_user_id then raise exception 'not in match'; end if;
  if m.status = 'live' then
    if p_kind = 'void' then
      update public.volleyball_matches set status = 'void', done_at = t where id = m.id;
      -- 몫이 맞지 않는다: 누가 고쳤는지는 가릴 수 없어 몫을 올린 사람마다 한 번 센다 (pvp_disputes)
      perform public._pvp_dispute_add('volleyball',
        array[case when m.host_part is not null then m.left_user_id end, case when m.guest_part is not null then m.right_user_id end], m.id::text);
    elsif p_kind = 'normal' then
      if p_winner_side not in (0, 1) or p_left not between 0 and 3 or p_right not between 0 and 3
         or (case p_winner_side when 0 then p_left else p_right end) <> public._volleyball_const('win_score') then
        raise exception 'bad result';
      end if;
      perform public._volleyball_finish(m.id, p_left, p_right, p_winner_side, 'normal', null);
    elsif p_kind = 'forfeit' then
      if p_leaver_side not in (0, 1) then raise exception 'bad result'; end if;
      -- _volleyball_finish 'leave': 남은 사람(이긴 자리)은 승 + 시아코인 + 판 수, 나간 사람은 패
      perform public._volleyball_finish(m.id, least(greatest(coalesce(p_left, 0), 0), 3), least(greatest(coalesce(p_right, 0), 0), 3), 1 - p_leaver_side, 'leave', p_leaver_side);
    elsif p_kind = 'forfeit_later' then
      if p_leaver_side not in (0, 1) or p_left not between 0 and 2 or p_right not between 0 and 2 then raise exception 'bad result'; end if;
      if m.forfeit_at is null and (m.host_part is null or m.guest_part is null) then
        update public.volleyball_matches
          set forfeit_side = p_leaver_side, forfeit_left = p_left, forfeit_right = p_right,
              -- 사라졌다는 쪽이 아직 경기 중일 수 있는 동안에는 기록하지 않는다 (forfeit_min_sec)
              forfeit_at = greatest(t + make_interval(secs => public._volleyball_pvp_const('forfeit_sec')),
                                    coalesce(m.live_at, m.created_at) + make_interval(secs => public._volleyball_pvp_const('forfeit_min_sec')))
          where id = m.id;
      end if;
    elsif p_kind = 'forfeit_solo' then
      if p_leaver_side not in (0, 1) then raise exception 'bad result'; end if;
      lv := case p_leaver_side when 0 then m.left_user_id else m.right_user_id end;
      lc := case p_leaver_side when 0 then m.left_character else m.right_character end;
      update public.volleyball_matches
        set status = 'done', left_score = least(greatest(coalesce(p_left, 0), 0), 3), right_score = least(greatest(coalesce(p_right, 0), 0), 3),
            winner_id = null, ended_reason = 'leave', leaver_id = lv, done_at = t
        where id = m.id;
      if lv is not null then
        insert into public.volleyball_rankings as r (user_id, wins, losses, last_character, reached_at, updated_at)
        values (lv, 0, 1, lc, t, t)
        on conflict (user_id) do update set losses = r.losses + 1, last_character = excluded.last_character, updated_at = excluded.updated_at;
      end if;
    else
      raise exception 'bad result';
    end if;
  end if;
  select * into m from public.volleyball_matches where id = p_match;
  if m.status = 'live' then return jsonb_build_object('status', 'waiting'); end if;
  return public._volleyball_result(m, p_user);
end $$;
revoke all on function public.volleyball_record_verified(uuid, uuid, text, int, int, int, int) from public, anon, authenticated;
grant execute on function public.volleyball_record_verified(uuid, uuid, text, int, int, int, int) to service_role;
