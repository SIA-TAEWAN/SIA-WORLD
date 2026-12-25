-- 보안 점검 12-25: 시아탱크 온라인 판 — 이긴 팀만 보낸 결과를 판이 아직 진행 중일 때 기록하지 않는다 + 어긋난 판 세기.
--
-- 전에는 (185 · 20261208070324_tank_missions.sql)
--   이긴 팀 사람만 보낸 결과는 claim_at 뒤 pending_min(3분)이 지나면 기록됐다. tank-finish 는 보낸 사람의 기록 하나로 판을 다시
--   돌리는데 그 기록에는 모든 사람의 턴이 들어 있다 → 판이 시작되고 20초 뒤 '내 팀이 이긴' 지어낸 기록을 올리면, 진짜 판이
--   3분 20초보다 길 때 정직한 사람의 결과보다 먼저 기록되고 그 뒤에 온 결과는 버려졌다.
-- 이제
--   1) 이긴 팀만 보낸 결과는 아래 둘 중 하나일 때만 기록한다 (_tank_match_due · 둘 다 claim_at 뒤 pending_min 은 그대로):
--        · 아직 결과를 보내지 않은 사람이 모두 그 판에서 스스로 나갔다: 새 함수 tank_quit (본인만 부를 수 있다 → tank_matches.quit).
--          화면은 [나가기]를 눌러 확인한 때만 tank_quit 을 부른다. 예전 quit_game 은 그대로 두고 quit 에 적지 않는다:
--          화면은 '내 탱크를 AI 가 넘겨받았다'는 방 메시지(sync 의 taken · takeover · snap denied — 보낸 사람을 꾸밀 수 있다)를
--          받아도 quit_game 을 부르므로, 그것을 '스스로 나감'으로 치면 지어낸 사람이 상대를 내보내고 3분 뒤 기록되게 할 수 있다.
--          (다시 들어오지 못한 판 · 오래된 방 정리 · 예전 탭도 quit_game — 모두 quit 에 적히지 않는다.)
--          스스로 나간 사람은 끝까지의 기록이 없어 결과를 보낼 수 없으므로 더 기다릴 것이 없다.
--        · 판을 연 지 settle_min(60분)이 지났다. 규칙에서 나오는 한 판의 가장 긴 길이는 이보다 길어 60분을 줄이지 않았다:
--            턴 수: 서든데스가 30턴(SUDDEN_TURN) 뒤 턴마다 물을 max(4, round(20 / 산 탱크 수))px 올린다 (2명 10 · 3명 7 · 4명 5).
--                   물은 맵 바닥(MAP_H 800)보다 낮게 시작하지 않고 발밑 30px(SUDDEN_DROWN) 잠기면 탈락이므로
--                   2명 판 30 + ⌈830 / 10⌉ = 113턴, 사람이 많아도 30 + ⌈830 / 4⌉ = 238턴 안에 끝난다.
--            한 턴: 턴 시간 30초(TURN_SECONDS) + 기준 기기가 넘기기까지 4초 + 포탄 최대 14초(MAX_FRAMES) ≈ 48초
--                   (기준 기기가 멈췄으면 다음 후보가 10초 더 — BACKUP_OVERDUE).
--            즉 2명 판도 113턴 × 48초 ≈ 90분, 가장 길게는 238턴 × 48초 ≈ 190분까지 '규칙상' 가능해 60분보다 작은 상한은 증명되지 않는다.
--            (실제 판은 물이 가장 낮은 탱크 발밑 24px 에서 시작해 훨씬 일찍 끝난다 — 턴마다 시간을 다 쓰며 한 시간을 끄는 판만 남는다.
--             완전히 닫으려면 settle_min 을 190 으로 올리면 되지만, 탭을 닫고 나간 상대를 둔 이긴 사람이 그만큼 더 기다린다: 운영 결정.)
--          방이 '대기'로 돌아갔는지는 보지 않는다 — end_game 은 방 사람이면 누구나 부를 수 있어 지어낸 사람이 직접 부를 수 있다.
--   2) 다시 돌린 턴 수가 판이 열린 뒤 흐른 시간에 비해 너무 많으면 받지 않는다 ('too fast'): 한 턴에 적어도 turn_ms(1초).
--      (쏘면 날아가는 시간 + 다음 턴까지 0.7초↑, 넘기기 0.9초 — 정직한 빠른 판도 평균 1초보다 훨씬 길다)
--   3) 결과가 어긋나 disputed 가 된 판은 결과를 보낸 사람마다 pvp_disputes 에 한 번 센다 (20261224234417_pvp_disputes.sql).
--      어긋난 판을 '각자 자기 턴만 믿고' 다시 맞추지는 않는다: 턴이 서버를 거치지 않아, 자기 턴을 나중에 고쳐 올린 사람과
--      상대 턴을 지어낸 사람을 두 기록만으로 가릴 수 없다 (자기 턴만 믿으면 진 사람이 자기 수를 고쳐 이긴 판을 만들 수 있다).
--   4) 늦게(cron · 다른 사람의 부름으로) 기록된 판의 해피코인이 사라지지 않게 한다: _tank_match_pay 는 그 사람을 paid 에 적은 뒤
--      _grant_sia_coin 을 부르는데, 그 순간 그 사람이 15초 안에 다른 코인을 받았으면 거절되고 다시 주지 않았다 (본인이 그 자리에
--      없어 다시 보낼 수도 없다). 정산으로 기록한 판에서 코인이 간격 때문에만 거절된 사람은 tank_matches.coin_owed 에 적어 두고
--      다음 cron(1분마다)이 다시 준다 (_tank_match_pay_owed · 판을 연 뒤 하루까지). 두 번 주지 않는다: 코인은 sia_coin_logs (user_id, game, ref) 가
--      유일해 같은 판(ref = 방:판 번호)에 한 번만 들어가고, 하루 한도 · 간격은 다시 줄 때도 _grant_sia_coin 이 그대로 본다.
--      판 수 · 하루 미션은 처음 그대로 한 번 (paid).
-- 기기 쪽: 답 모양은 그대로 (pending 이 길어질 뿐). 'too fast' 는 전부터 있던 거절 말이라 옛 탭도 그대로 다룬다.
--   옛 탭은 quit_game 만 불러 quit 에 적히지 않는다 (그 판의 이긴 쪽 결과가 settle_min 뒤에 기록될 뿐 — 안전한 쪽).
--   start_game(189)의 on conflict 가지는 quit · coin_owed 를 비우지 않는다: 판 번호가 시작마다 올라 그 가지는 돌지 않는다 (다시 정의하지 않음).
--
-- 다시 정의하는 함수와 이전 최신 정의:
--   _tank_const(text)                                  ← 20261207050348_ai_human_rules.sql (+ settle_min · turn_ms)
--   _tank_match_settle_due(int) · _tank_match_settle(uuid) ← 185_tank_verify.sql
--   tank_match_report_verified(…, p_stats)             ← 20261208070324_tank_missions.sql

create or replace function public._tank_const(p_name text) returns int
language sql immutable as $$
  select case p_name
    when 'rules' then 2          -- supabase/functions/_shared/tank/replay.ts TANK_RULES
    when 'min_sec' then 20       -- 이보다 짧은 온라인 판은 기록하지 않는다 (예전 end_game 과 같게)
    when 'target_min_sec' then 8 -- 백발백중 판은 다섯 발 · 날아가는 시간이 있다
    when 'pending_min' then 3    -- 이긴 쪽만 보낸 결과를 기다리는 분
    when 'settle_min' then 60    -- 이긴 쪽만 보냈고 나머지가 스스로 나가지 않았으면, 판을 연 뒤 이만큼(분) 지나야 기록한다 (맨 위의 계산)
    when 'turn_ms' then 1000     -- 한 턴에 적어도 걸리는 시간 (다시 돌린 턴 수 × 이 값보다 빨리 온 결과는 받지 않는다)
    when 'budget' then 1000      -- 아이템 포인트 (START_POINTS)
    when 'slots' then 3          -- 아이템 칸 (ITEM_SLOTS)
  end
$$;
revoke all on function public._tank_const(text) from public, anon, authenticated;

-- 그 판에서 스스로 나간 사람 (tank_quit). 방이 지워지거나 대기로 돌아가도 남는다
alter table public.tank_matches add column if not exists quit text[] not null default '{}';
-- 정산으로 기록됐을 때 코인이 간격(15초) 때문에만 거절된 사람: 다음 cron 이 다시 준다
alter table public.tank_matches add column if not exists coin_owed uuid[] not null default '{}';
create index if not exists tank_matches_owed_idx on public.tank_matches (created_at) where coin_owed <> '{}';

-- 게임 중 [나가기]를 눌러 스스로 나감 (새 함수: quit_game 과 같은 일 + 진행 중인 판 줄에 나갔다고 남긴다).
-- quit_game(036)은 바꾸지 않는다 — 내보내진 기기 · 예전 탭이 부르는 길이라 quit 에 적지 않는다
create or replace function public.tank_quit(p_id uuid, p_player text) returns void
language plpgsql security definer set search_path = public as $$
declare r public.rooms;
begin
  perform public._tank_me(p_player);
  select * into r from public.rooms where id = p_id for update;
  if found and r.status = 'playing' then
    update public.tank_matches set quit = quit || p_player
      where room_id = p_id and game_no = r.game_no and state = 'open' and not (p_player = any(quit))
        and players @> jsonb_build_array(jsonb_build_object('id', p_player));
  end if;
  perform public._quit_game_unchecked(p_id, p_player);
end $$;
revoke all on function public.tank_quit(uuid, text) from public, anon;
grant execute on function public.tank_quit(uuid, text) to authenticated;

-- 이긴 쪽만 보낸 판을 이제 기록해도 되는가 (맨 위 1)
create or replace function public._tank_match_due(m public.tank_matches) returns boolean
language sql stable security definer set search_path = public as $$
  select m.state = 'open' and not m.practice and m.claim_at is not null
    and m.claim_at < now() - make_interval(mins => public._tank_const('pending_min'))
    and (
      m.created_at < now() - make_interval(mins => public._tank_const('settle_min'))
      or not exists (
        select 1 from jsonb_array_elements(m.players) e
        where (e->>'id') ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
          and not (m.claims ? (e->>'id')) and not ((e->>'id') = any(m.quit)))
    )
$$;
revoke all on function public._tank_match_due(public.tank_matches) from public, anon, authenticated;

-- 정산으로 방금 기록한 판: 코인이 간격 때문에만 거절된 사람을 coin_owed 에 적는다.
-- (_grant_sia_coin 이 탱크 판을 거절하는 까닭은 캐릭터 없음 · 하루 100개 · 간격뿐이다: 앞의 둘이 아니고 코인 기록이 없으면 간격)
create or replace function public._tank_match_owe(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare m public.tank_matches; u uuid; owed uuid[] := '{}';
begin
  select * into m from public.tank_matches where id = p_id;
  if m.id is null or m.state <> 'recorded' or m.practice then return; end if;
  foreach u in array m.paid loop
    continue when u = any(m.coin_owed) or u = any(owed);
    continue when not exists (select 1 from public.profiles pr where pr.id = u);
    continue when exists (select 1 from public.sia_coin_logs l where l.user_id = u and l.game = 'tank' and l.ref = m.room_id || ':' || m.game_no);
    continue when (select count(*) from public.sia_coin_logs l where l.user_id = u
                     and l.created_at >= (public._kst_today()::timestamp at time zone 'Asia/Seoul')) >= 100;
    owed := owed || u;
  end loop;
  if cardinality(owed) > 0 then update public.tank_matches set coin_owed = coin_owed || owed where id = p_id; end if;
end $$;
revoke all on function public._tank_match_owe(uuid) from public, anon, authenticated;

-- 밀린 코인을 다시 준다 (간격이 또 걸리면 다음에). 이미 받았거나 · 캐릭터가 없어졌거나 · 하루 한도를 채웠으면 목록에서 뺀다
create or replace function public._tank_match_pay_owed(p_limit int) returns void
language plpgsql security definer set search_path = public as $$
declare r record; u uuid; v_ref text;
begin
  for r in
    select t.id, t.room_id, t.game_no, t.coin_owed, t.created_at from public.tank_matches t
      where t.coin_owed <> '{}' order by t.created_at limit greatest(coalesce(p_limit, 5), 0)
      for update skip locked
  loop
    -- 하루가 지나도 못 준 것은 그만둔다 (목록이 쌓여 뒤의 판을 막지 않게)
    if r.created_at < now() - interval '1 day' then
      update public.tank_matches set coin_owed = '{}' where id = r.id;
      continue;
    end if;
    v_ref := r.room_id || ':' || r.game_no;
    foreach u in array r.coin_owed loop
      if exists (select 1 from public.sia_coin_logs l where l.user_id = u and l.game = 'tank' and l.ref = v_ref)
         or not exists (select 1 from public.profiles pr where pr.id = u)
         or (select count(*) from public.sia_coin_logs l where l.user_id = u
               and l.created_at >= (public._kst_today()::timestamp at time zone 'Asia/Seoul')) >= 100
         or public._grant_sia_coin(u, 'tank', v_ref) then
        update public.tank_matches set coin_owed = array_remove(coin_owed, u) where id = r.id;
      end if;
    end loop;
  end loop;
end $$;
revoke all on function public._tank_match_pay_owed(int) from public, anon, authenticated;

-- 185 그대로 + _tank_match_due · 밀린 코인
create or replace function public._tank_match_settle_due(p_limit int) returns void
language plpgsql security definer set search_path = public as $$
declare r record;
begin
  perform public._tank_match_pay_owed(p_limit);
  for r in
    select t.id, t.claims from public.tank_matches t
      where t.state = 'open' and not t.practice and t.claim_at is not null
        and t.claim_at < now() - make_interval(mins => public._tank_const('pending_min'))
        and public._tank_match_due(t)
      order by t.claim_at limit greatest(coalesce(p_limit, 5), 0)
      for update skip locked
  loop
    perform public._tank_match_record(r.id, (select min(value::int) from jsonb_each_text(r.claims)));
    perform public._tank_match_owe(r.id);
  end loop;
end $$;
revoke all on function public._tank_match_settle_due(int) from public, anon, authenticated;

create or replace function public._tank_match_settle(p_user uuid) returns void
language plpgsql security definer set search_path = public as $$
declare r record;
begin
  perform public._tank_match_settle_due(5);
  if p_user is null then return; end if;
  for r in
    select t.id, t.claims from public.tank_matches t
      where t.state = 'open' and not t.practice and t.claim_at is not null
        and t.claim_at < now() - make_interval(mins => public._tank_const('pending_min'))
        and t.players @> jsonb_build_array(jsonb_build_object('id', p_user::text))
        and public._tank_match_due(t)
      order by t.claim_at limit 5
      for update skip locked
  loop
    -- 기다리는 동안 다른 결과가 왔으면 report 가 이미 disputed 로 바꿨다: 여기 오는 판은 모두 같은 결과
    perform public._tank_match_record(r.id, (select min(value::int) from jsonb_each_text(r.claims)));
    perform public._tank_match_owe(r.id);
  end loop;
end $$;
revoke all on function public._tank_match_settle(uuid) from public, anon, authenticated;

-- ---------- tank-finish (service_role): 한 사람이 다시 돌려 본 결과 ----------
-- 20261208070324_tank_missions.sql 그대로 + 턴 수 대 시간 확인 · 어긋난 판 세기
create or replace function public.tank_match_report_verified(p_match uuid, p_user uuid, p_claim int, p_turns int, p_score int default null,
  p_stats jsonb default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  m public.tank_matches; me_team int; mine int; others int; humans int; claimed int; c int;
  b int; n int; best int;
  was_paid boolean; gm0 public.game_missions; gm1 public.game_missions; v_mis jsonb := null; d date := public._daily_day();
begin
  select * into m from public.tank_matches where id = p_match for update;
  if m.id is null then raise exception 'no game'; end if;
  select (e->>'team')::int into me_team from jsonb_array_elements(m.players) e where e->>'id' = p_user::text limit 1;
  if me_team is null then raise exception 'no game'; end if;
  if clock_timestamp() < m.created_at + make_interval(secs => public._tank_const('min_sec')) then raise exception 'too fast'; end if;
  if p_turns is null or p_turns < 1 or p_turns > 400 then raise exception 'bad result'; end if;
  -- 판이 열린 뒤 흐른 시간으로는 둘 수 없는 턴 수 (지어낸 긴 기록)
  if clock_timestamp() < m.created_at + make_interval(secs => p_turns * public._tank_const('turn_ms') / 1000.0) then raise exception 'too fast'; end if;

  if m.practice then
    -- 백발백중 방: 보낸 사람의 점수를 한 번만 (점수는 보낸 사람이 쏜 기록으로 정해진다)
    if p_score is null or p_score < 0 or p_score > 2500 then raise exception 'bad result'; end if;
    if p_user = any(m.paid) then
      select ts.best into best from public.target_scores ts where ts.user_id = p_user;
      return jsonb_build_object('recorded', true, 'pending', false, 'disputed', false, 'score', (m.claims->>p_user::text)::int, 'best', coalesce(best, 0));
    end if;
    update public.tank_matches set paid = paid || p_user, claims = claims || jsonb_build_object(p_user::text, p_score), turns = p_turns where id = p_match;
    insert into public.target_scores as ts (user_id, best, plays) values (p_user, p_score, 1)
    on conflict (user_id) do update set best = greatest(ts.best, excluded.best), plays = ts.plays + 1, updated_at = now()
    returning ts.best, ts.plays into b, n;
    perform public._grant_sia_coin(p_user, 'target', n::text);
    perform public._count_play(p_user, 'tank');
    return jsonb_build_object('recorded', true, 'pending', false, 'disputed', false, 'score', p_score, 'best', b);
  end if;

  if p_claim is null or p_claim not in (-1, 0, 1) then raise exception 'bad result'; end if;
  was_paid := p_user = any(m.paid);
  select * into gm0 from public.game_missions where user_id = p_user and game = 'tank' and day = d;
  mine := (m.claims->>p_user::text)::int;
  if mine is null then
    m.claims := m.claims || jsonb_build_object(p_user::text, p_claim);
    update public.tank_matches set claims = m.claims,
      -- 하루 미션: 처음 보낸 결과와 함께 판 통계를 남긴다 (판이 기록되어 _tank_match_pay 가 줄 때 더한다)
      mission_stats = case when jsonb_typeof(p_stats) = 'object' then mission_stats || jsonb_build_object(p_user::text, p_stats) else mission_stats end
      where id = p_match;
  end if;
  if m.state = 'open' then
    select count(*) into others from jsonb_each_text(m.claims) where key <> p_user::text and value::int <> p_claim;
    select count(*) into humans from jsonb_array_elements(m.players) e
      where (e->>'id') ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
    select count(*) into claimed from jsonb_each_text(m.claims);
    if (mine is not null and mine <> p_claim) or others > 0 then
      -- 같은 사람이 다른 결과를 또 보냈거나, 사람마다 결과가 다르다: 이 판은 남기지 않는다
      update public.tank_matches set state = 'disputed' where id = p_match;
      m.state := 'disputed';
      -- 누가 고쳤는지는 가릴 수 없다: 결과를 보낸 사람마다 한 번 센다 (혼자 말을 바꾼 것이면 그 사람만)
      perform public._pvp_dispute_add('tank',
        case when others > 0 then array(select key::uuid from jsonb_each_text(m.claims)) else array[p_user] end, p_match::text);
    elsif p_claim = -1 then
      -- 무승부는 기록하지 않는다 (모두 무승부를 보내면 닫는다)
      if claimed >= humans then
        update public.tank_matches set state = 'draw', turns = p_turns where id = p_match;
        m.state := 'draw';
      end if;
    elsif p_claim <> me_team or claimed >= humans then
      -- 진 팀 사람이 보냈거나, 모두 같은 결과를 보냈다
      update public.tank_matches set turns = p_turns where id = p_match;
      perform public._tank_match_record(p_match, p_claim);
      -- 먼저 결과를 보내고 자리에 없는 사람의 코인이 간격 때문에 빠졌으면 다음 cron 이 준다
      perform public._tank_match_owe(p_match);
      m.state := 'recorded';
    else
      -- 이긴 팀만 보냈다: 다른 사람의 결과를 기다린다 (_tank_match_due)
      update public.tank_matches set turns = p_turns, claim_at = coalesce(claim_at, now()) where id = p_match;
    end if;
  elsif m.state = 'recorded' and p_claim = m.winner and coalesce(mine, p_claim) = p_claim then
    -- 기록된 뒤에 같은 결과를 보낸 사람 (끝까지 남은 사람): 시아코인 · 판 수
    perform public._tank_match_pay(p_match, p_user);
  end if;
  perform public._tank_match_settle(p_user);
  select state, winner into m.state, c from public.tank_matches where id = p_match;
  -- 하루 미션: 이번 호출로 그 사람에게 판이 주어졌으면 (_tank_match_pay 가 더했다) 오늘 미션 + 이번에 받은 코인 · 깬 미션
  if not was_paid and exists (select 1 from public.tank_matches where id = p_match and p_user = any(paid))
     and public._mission_const('tank') is not null then
    select * into gm1 from public.game_missions where user_id = p_user and game = 'tank' and day = d;
    if gm1.user_id is not null then
      v_mis := public._mission_view('tank', d, gm1.stats, gm1.done, gm1.bonus, gm1.coins, gm1.coins - coalesce(gm0.coins, 0),
        array(select x from unnest(gm1.done) x where not (x = any (coalesce(gm0.done, '{}'::text[])))));
    end if;
  end if;
  return jsonb_build_object(
    'recorded', m.state = 'recorded',
    'pending', m.state = 'open' and p_claim in (0, 1),
    'disputed', m.state = 'disputed',
    'winner', c,
    'gotCoin', exists (select 1 from public.sia_coin_logs where user_id = p_user and game = 'tank' and ref = m.room_id || ':' || m.game_no),
    'missions', v_mis);
end $$;
revoke all on function public.tank_match_report_verified(uuid, uuid, int, int, int, jsonb) from public, anon, authenticated;
grant execute on function public.tank_match_report_verified(uuid, uuid, int, int, int, jsonb) to service_role;
