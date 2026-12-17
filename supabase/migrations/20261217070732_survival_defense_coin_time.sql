-- 서바이벌 · 디펜스 해피코인 조이기 (2026-12-17 사용자, PR 416 경제 검토에서 나온 길).
-- 두 게임은 서버가 판을 다시 돌려 보지 않아(기기 보고의 범위만 검사) 화면 없이 요청만으로 코인이 나왔다:
--   판을 15초 간격으로 열어 두고 60초 뒤에 끝내면 15초마다 코인 1개 (하루 한도 100개까지 25분),
--   30초 이하 판은 시작하자마자 끝내도 하루 미션 통계가 들어갔다.
-- 1. 판당 코인: 같은 게임의 앞 코인과 실제 60초 (_coin_min_sec). 정상 판은 한 판이 실제 60초 넘게 걸려야 코인이 나오므로 그대로다.
-- 2. 하루 미션: 실제 경과 시간이 판 시간 / 최고 배속(2) − 3초 이상인 판만 센다.
-- 3. 새 계정 보상 잠금의 '10판'은 서버가 확인하는 게임의 판만 센다 (서바이벌 · 디펜스 · 피구 · 과일 제외).

-- ---------- 1. 판당 코인 간격 (20261217031117_coin_economy_limits.sql + 두 줄) ----------
create or replace function public._coin_min_sec(p_game text) returns int
language sql immutable as $$
  select case p_game
    when 'walk' then 20     -- 한 판이 35초쯤이라 짧게
    when 'dodge' then 20    -- 진 판. 이긴 판 · 1:1 은 _dodge_const 의 minWinSec (한 번 맞으면 탈락이라 13초에 끝나기도 한다)
    when 'charge' then 20 when 'finger' then 20   -- 두 게임이 원래 보던 코인 최소 시간과 같게
    when 'bubble' then 30 when 'war' then 30 when 'ace' then 30
    when 'block' then 30 when 'swipe' then 30 when 'siege' then 30
    -- 서버가 다시 돌려 보지 않는 두 게임: 코인 한 개에 실제 60초 (판을 여러 개 열어 두고 15초마다 받는 것 방지).
    -- 판 번호가 'run:' 꼴이 아니라 _coin_play_ok 는 그대로 통과하고(60초는 각 finish 가 이미 본다) 같은 게임 코인 사이 간격만 60초가 된다
    when 'survival' then 60 when 'defense' then 60
  end
$$;
revoke all on function public._coin_min_sec(text) from public, anon, authenticated;

-- ---------- 2. 하루 미션: survival_finish · defense_finish 는 게임별 파일
--   20261217070733_survival_mission_time.sql · 20261217070734_defense_mission_time.sql

-- ---------- 3. 잠금의 판 수 (20261217065157_new_account_reward_lock.sql + 게임 빼기) ----------
create or replace function public._reward_lock(p_user uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare pr public.profiles; plays int; need_days int := 3; need_plays int := 10;
begin
  select * into pr from public.profiles where id = p_user;
  if not found or pr.is_admin or pr.created_at < public._reward_lock_from() then return null; end if;
  select count(*) into plays from (
    select l.game, l.ref from public.sia_coin_logs l where l.user_id = p_user
    union
    select m.game, m.ref from public.play_marks m where m.user_id = p_user) x
  -- 서버가 판을 다시 돌려 확인하지 않는 게임은 세지 않는다 (기기가 보낸 결과만으로 '끝낸 판'이 되는 게임)
  where x.game not in ('survival', 'defense', 'dodge', 'fruit');
  if plays >= need_plays and now() >= pr.created_at + make_interval(days => need_days) then return null; end if;
  return jsonb_build_object('plays', least(plays, need_plays), 'needPlays', need_plays, 'needDays', need_days,
    'unlockAt', pr.created_at + make_interval(days => need_days));
end $$;
revoke all on function public._reward_lock(uuid) from public, anon, authenticated;
