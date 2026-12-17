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

-- ---------- 2. 하루 미션 (20261208070813_survival_missions.sql · 20261208070832_defense_missions.sql + 실제 시간 조건) ----------
create or replace function public.survival_finish(
  p_run uuid, p_time int, p_kills int, p_level int, p_coins int, p_cleared boolean, p_boss_kills int, p_cakes int, p_codex jsonb
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid(); t timestamptz := clock_timestamp();
  rn public.survival_runs; pr public.survival_profiles; old public.survival_records; old_e public.survival_endless_records; old_h public.survival_hell_records;
  mul numeric; elapsed numeric; ok boolean := true; coins int; better boolean := false; got_coin boolean := false;
  tot jsonb; new_chars text[] := array[]::text[]; new_maps text[] := array[]::text[]; next_map text; c text;
  n_kills bigint; n_cakes bigint; counted boolean; endless boolean; hell boolean; max_t numeric; boss_cap numeric; fixed_cap int; enough boolean;
  daily boolean; d_day date; d_res jsonb; v_mis jsonb := null;
begin
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  pr := public._survival_profile_row(me);
  select * into rn from public.survival_runs where id = p_run for update;
  if not found or rn.user_id <> me then raise exception 'no run'; end if;
  if rn.created_at is not null then raise exception 'already finished'; end if;
  endless := rn.mode = 'endless';
  -- 헬 모드는 4분 판이다 (가장 긴 판·클리어·보스 수는 4분 모드와 같다). 다른 것은 엽전 상한(2배)과 기록·해금뿐
  hell := rn.mode = 'hell';
  -- 084: 오늘의 도전도 4분 판이다 (검증은 4분 모드와 같다. 엽전 배수는 아래에서 1로). 다른 것은 기록·해금에 넣지 않고 오늘 순위(daily_scores)에 넣는 것
  daily := rn.mode = 'daily';
  max_t := case when endless then public._survival_const('endless_max_time') else public._survival_const('max_time') end;
  if p_time is null or p_kills is null or p_level is null or p_coins is null or p_cleared is null or p_boss_kills is null or p_cakes is null then raise exception 'bad result'; end if;
  if p_time < 0 or p_time > max_t then raise exception 'bad time'; end if;
  if p_kills < 0 or p_level < 1 or p_coins < 0 or p_boss_kills < 0 or p_cakes < 0 then raise exception 'bad result'; end if;
  -- 무한 모드에는 클리어가 없다. 4분 모드·헬 모드의 클리어는 4분을 채운 판에서만
  if endless and p_cleared then raise exception 'bad result'; end if;
  if p_cleared and p_time <> public._survival_const('max_time') then raise exception 'bad time'; end if;
  -- 서버가 잰 경과 시간: 가장 빠른 배속(2배속)으로 한 것보다 짧을 수 없고(여유 time_slack 초), 7일이 넘은 판은 받지 않는다
  elapsed := extract(epoch from (t - rn.started_at));
  if elapsed < p_time / public._survival_const('max_speed') - public._survival_const('time_slack') then raise exception 'too early'; end if;
  if elapsed > public._survival_const('max_age') then raise exception 'too late'; end if;
  -- 한 번에 한 판: 이미 끝낸 다른 판과 플레이 시간이 겹치면 받지 않는다 (판을 여러 개 열어 두고 한꺼번에 보고하는 것 방지).
  -- 판 하나가 쓴 시간은 가장 빠른 배속 기준 (생존 시간 / max_speed − 여유). 모드와 상관없이 본다
  if exists (
    select 1 from public.survival_runs o
    where o.user_id = me and o.id <> p_run and o.created_at is not null
      and o.started_at < rn.started_at + make_interval(secs => greatest(0, p_time / public._survival_const('max_speed') - public._survival_const('time_slack')))
      and o.started_at + make_interval(secs => greatest(0, o.time / public._survival_const('max_speed') - public._survival_const('time_slack'))) > rn.started_at
  ) then raise exception 'overlap'; end if;
  -- 요괴를 너무 적게 잡은 판 (기다리기만 한 것처럼 꾸민 보고): 비정상(valid = false)으로 보지는 않지만 세지 않는다.
  -- 엽전 0, 누적·기록(랭킹)·클리어·해금·도감·시아코인에 넣지 않는다 (너무 짧은 판과 같은 취급)
  enough := p_kills >= greatest(0, p_time - public._survival_const('kills_min_from')) * public._survival_const('kills_min_per_sec');
  counted := p_time >= public._survival_const('count_min_time') and enough;

  select m.coin_mul into mul from public._survival_maps() m where m.map_id = rn.map_id;
  mul := coalesce(mul, 1);
  -- 헬 모드: 엽전이 2배라 상한도 2배
  if hell then mul := mul * public._survival_const('hell_coin_mul'); end if;
  -- 084: 오늘의 도전은 맵 잠금 없이 누구나 하는 판이라 엽전 배수를 맵과 상관없이 1(들판 기준)로 본다 (기기도 1배로 줍는다: game/sim.ts 의 createRun)
  if daily then mul := 1; end if;
  -- 보스 수: 4분까지 셋. 무한 모드는 그 뒤로 endless_boss_every 초마다 하나씩 더 나온다
  boss_cap := public._survival_const('boss_max');
  if endless then
    boss_cap := boss_cap + greatest(0, floor((p_time - public._survival_const('max_time')) / public._survival_const('endless_boss_every')));
  end if;
  -- 상한을 넘는 값이 하나라도 있으면 비정상 기록
  if p_kills > public._survival_const('kills_base') + p_time * public._survival_const('kills_per_sec') then ok := false; end if;
  if p_level > public._survival_const('level_base') + p_time * public._survival_const('level_per_sec') then ok := false; end if;
  if p_cakes > public._survival_const('cakes_base') + p_time * public._survival_const('cakes_per_sec') then ok := false; end if;
  if p_boss_kills > boss_cap then ok := false; end if;
  if p_boss_kills > 0 and p_time < public._survival_const('boss1_time') then ok := false; end if;
  if p_cleared and p_boss_kills < 1 then ok := false; end if;
  coins := floor((public._survival_const('coins_base') + p_time * public._survival_const('coins_per_sec')) * mul);
  if endless then
    -- 무한 모드: 맵별 고정 상한도 넘지 못한다 (표에 없는 맵은 0)
    select x.cap into fixed_cap from public._survival_endless_coin_cap() x where x.map_id = rn.map_id;
    coins := least(coins, coalesce(fixed_cap, 0));
  end if;
  if p_coins > coins then ok := false; else coins := p_coins; end if;
  if not counted then coins := 0; end if;

  update public.survival_runs
    set time = p_time, kills = p_kills, level = p_level, coins_earned = coins, cleared = p_cleared and ok and enough, valid = ok, created_at = t
    where id = p_run;

  pr.coins := pr.coins + coins;

  if ok and counted then
    -- 누적 값 (최고 생존 시간은 4분 모드의 값만. 처치·떡·보스·클리어 수·판 수는 모드와 상관없이 쌓인다)
    tot := pr.totals;
    n_kills := coalesce((tot->>'kills')::bigint, 0) + p_kills;
    n_cakes := coalesce((tot->>'cakes')::bigint, 0) + p_cakes;
    tot := jsonb_build_object(
      'kills', n_kills,
      'cakes', n_cakes,
      'bestTime', greatest(coalesce((tot->>'bestTime')::int, 0), case when endless or hell then 0 else p_time end),
      'bossKills', coalesce((tot->>'bossKills')::bigint, 0) + p_boss_kills,
      'clears', coalesce((tot->>'clears')::bigint, 0) + (case when p_cleared then 1 else 0 end),
      'runs', coalesce((tot->>'runs')::bigint, 0) + 1);
    -- 084: 오늘의 도전은 강화가 맞춰진 판이라 최고 생존 시간(누적)에 넣지 않는다
    if daily then tot := jsonb_set(tot, '{bestTime}', to_jsonb(coalesce((pr.totals->>'bestTime')::int, 0))); end if;
    pr.totals := tot;

    if endless then
      -- 무한 모드의 맵별 최고 기록: 생존 시간 → 처치 수 (같으면 먼저 달성한 기록을 그대로 둔다)
      select * into old_e from public.survival_endless_records where user_id = me and map_id = rn.map_id for update;
      if not found then better := true;
      elsif p_time <> old_e.best_time then better := p_time > old_e.best_time;
      else better := p_kills > old_e.best_kills;
      end if;
      if better then
        insert into public.survival_endless_records as r (user_id, map_id, best_time, best_kills, character, achieved_at)
        values (me, rn.map_id, p_time, p_kills, rn.character, t)
        on conflict (user_id, map_id) do update set
          best_time = excluded.best_time, best_kills = excluded.best_kills,
          character = excluded.character, achieved_at = excluded.achieved_at;
      end if;
    elsif hell then
      -- 헬 모드의 맵별 최고 기록: 4분 모드와 같은 순서 (생존 시간 → 클리어 → 처치 수), 표는 따로다.
      -- 4분 모드 기록(survival_records)을 건드리지 않으므로 헬 클리어가 무한·헬 모드의 잠금이나 다음 맵 해금에 쓰이지 않는다
      select * into old_h from public.survival_hell_records where user_id = me and map_id = rn.map_id for update;
      if not found then better := true;
      elsif p_time <> old_h.best_time then better := p_time > old_h.best_time;
      elsif p_cleared <> old_h.cleared then better := p_cleared;
      else better := p_kills > old_h.best_kills;
      end if;
      if better then
        insert into public.survival_hell_records as r (user_id, map_id, best_time, best_kills, cleared, character, achieved_at)
        values (me, rn.map_id, p_time, p_kills, p_cleared, rn.character, t)
        on conflict (user_id, map_id) do update set
          best_time = excluded.best_time, best_kills = excluded.best_kills, cleared = excluded.cleared,
          character = excluded.character, achieved_at = excluded.achieved_at;
      end if;
    elsif daily then
      -- 084: 오늘의 도전은 맵별 기록(랭킹)에 넣지 않는다. 잠긴 맵에서도 하는 판이라 무한·헬 모드의 잠금이나 다음 맵 해금에도 쓰지 않는다
      better := false;
    else
      -- 맵별 최고 기록: 생존 시간 → 클리어 → 처치 수 (같으면 먼저 달성한 기록을 그대로 둔다)
      select * into old from public.survival_records where user_id = me and map_id = rn.map_id for update;
      if not found then better := true;
      elsif p_time <> old.best_time then better := p_time > old.best_time;
      elsif p_cleared <> old.cleared then better := p_cleared;
      else better := p_kills > old.best_kills;
      end if;
      if better then
        insert into public.survival_records as r (user_id, map_id, best_time, best_kills, cleared, character, achieved_at)
        values (me, rn.map_id, p_time, p_kills, p_cleared, rn.character, t)
        on conflict (user_id, map_id) do update set
          best_time = excluded.best_time, best_kills = excluded.best_kills, cleared = excluded.cleared,
          character = excluded.character, achieved_at = excluded.achieved_at;
      end if;
    end if;

    -- 캐릭터 해금 (조건으로 푸는 것만. 원숭이·닭·개는 survival_unlock_character 로 엽전을 내고 푼다)
    foreach c in array array['rabbit', 'dragon', 'snake', 'horse', 'sheep', 'pig'] loop
      continue when c = any(pr.unlocked_characters);
      -- 시간 조건(토끼·말)과 클리어(돼지)는 4분 모드에서만 (무한 모드·헬 모드는 아니다)
      continue when (endless or hell) and c in ('rabbit', 'horse', 'pig');
      -- 084: 오늘의 도전도 마찬가지 (강화가 맞춰진 판이다)
      continue when daily and c in ('rabbit', 'horse', 'pig');
      if (c = 'rabbit' and p_time >= 120)
         or (c = 'dragon' and p_boss_kills >= 1)
         or (c = 'snake' and n_kills >= 1000)
         or (c = 'horse' and p_time >= 200)
         or (c = 'sheep' and n_cakes >= 15)
         or (c = 'pig' and p_cleared) then
        pr.unlocked_characters := pr.unlocked_characters || c;
        new_chars := new_chars || c;
      end if;
    end loop;

    -- 다음 맵 해금: 이 맵을 4분 모드로 클리어했을 때 (무한 모드에는 클리어가 없고, 헬 모드의 클리어는 해금에 쓰지 않는다)
    if p_cleared and not endless and not hell then
      select m2.map_id into next_map from public._survival_maps() m1 join public._survival_maps() m2 on m2.ord = m1.ord + 1 where m1.map_id = rn.map_id;
      if not daily and next_map is not null and not (next_map = any(pr.unlocked_maps)) then
        pr.unlocked_maps := pr.unlocked_maps || next_map;
        new_maps := new_maps || next_map;
      end if;
    end if;

    -- 도감: 허용된 id만 합친다
    if p_codex is not null and jsonb_typeof(p_codex) = 'object' then
      -- 첫 보스가 나오기 전에 끝난 판은 보스 도감을 받지 않는다
      if p_time < public._survival_const('boss1_time') then p_codex := p_codex - 'bosses'; end if;
      pr.codex := jsonb_build_object(
        'enemies', public._survival_codex_merge(pr.codex, p_codex, 'enemies'),
        'bosses', public._survival_codex_merge(pr.codex, p_codex, 'bosses'),
        'weapons', public._survival_codex_merge(pr.codex, p_codex, 'weapons'),
        'passives', public._survival_codex_merge(pr.codex, p_codex, 'passives'));
    end if;
  end if;

  update public.survival_profiles
    set coins = pr.coins, totals = pr.totals, unlocked_characters = pr.unlocked_characters, unlocked_maps = pr.unlocked_maps,
        codex = pr.codex, updated_at = t
    where user_id = me;

  -- 시아코인: 1분 넘게 버틴 정상 판. 실제로도 1분이 걸렸어야 하고(2배속으로 30초마다 받는 것 방지), 요괴를 너무 적게 잡은 판은 뺀다
  -- (중복·15초·하루 한도는 _grant_sia_coin 안에서)
  if ok and enough and p_time >= public._survival_const('coin_min_time') and elapsed >= public._survival_const('coin_min_time') then
    got_coin := public._grant_sia_coin(me, 'survival', p_run::text);
  end if;

  -- 084: 오늘의 도전 기록. 서버가 받아들인 정상 판(상한 안 · 처치 수 하한 이상)만, 판을 시작한 날(한국 시간)의 순위에 넣는다.
  -- 점수 = 생존 초 × 100000 + 클리어 50000 + 처치 수 (처치 수 상한은 12,100 이라 자리가 겹치지 않는다. 4분을 채우고도 보스를 못 잡은 판보다 클리어가 위)
  -- 나중에 다시 보낸 판이 그제보다 오래됐으면 순위에는 넣지 않는다 (_daily_record 는 어제·오늘만 받는다)
  if daily and ok and enough then
    d_day := (rn.started_at at time zone 'Asia/Seoul')::date;
    if d_day >= public._daily_day() - 1 and d_day <= public._daily_day() then
      d_res := public._daily_record(me, 'survival',
        p_time::bigint * 100000 + (case when p_cleared then 50000 else 0 end) + p_kills,
        jsonb_build_object('time', p_time, 'kills', p_kills, 'cleared', p_cleared, 'level', p_level, 'map', rn.map_id, 'character', rn.character),
        p_run::text, d_day);
    end if;
  end if;

  -- 하루 미션: 서버가 받아들인 판(상한 안 · 처치 수 하한 이상 · count_min_time 이상 = 누적 · 도감에 넣는 판)만. 모든 모드(오늘의 도전도).
  -- 통계는 위에서 검사한 값으로만 (_shared/survival/missions.ts runStats 와 같은 셈). 표(_mission_const 'survival')가 아직 없으면 넘어간다
  -- 실제로도 그만큼 걸린 판만 (가장 빠른 배속 기준, 여유 3초): 시작하자마자 끝낸 것처럼 보고한 판은 미션에 넣지 않는다
  if ok and counted and public._mission_const('survival') is not null
     and elapsed >= p_time / public._survival_const('max_speed') - 3 then
    v_mis := public._mission_add('survival', me, jsonb_build_object(
      'runs', 1, 'clears', case when p_cleared then 1 else 0 end, 'kills', p_kills, 'bosses', p_boss_kills, 'cakes', p_cakes,
      'time', p_time, 'long', p_time));
  end if;

  return jsonb_build_object(
    'daily', d_res,
    'missions', v_mis,
    'profile', public._survival_profile_json(pr),
    'result', jsonb_build_object(
      'coins', coins, 'valid', ok, 'lowKills', not enough, 'newRecord', ok and counted and better, 'mode', rn.mode,
      'unlockedCharacters', to_jsonb(new_chars), 'unlockedMaps', to_jsonb(new_maps), 'siaCoin', got_coin));
end $$;
revoke all on function public.survival_finish(uuid, int, int, int, int, boolean, int, int, jsonb) from public, anon;
grant execute on function public.survival_finish(uuid, int, int, int, int, boolean, int, int, jsonb) to authenticated;

create or replace function public.defense_finish(
  p_run uuid, p_time int, p_cleared boolean, p_lives int, p_stars int, p_kills int, p_placed int, p_cmds int, p_bonus int, p_codex jsonb default null
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid(); t timestamptz := clock_timestamp();
  rn public.defense_runs; pr public.defense_profiles; st record;
  elapsed numeric; ok boolean := true; counted boolean; n_stars int; old int := 0; first_clear boolean := false; new_stars int := 0;
  base int := 0; first int := 0; star_c int := 0; bonus int := 0; coins int := 0; done int; coin_lv int;
  new_chars text[] := array[]::text[]; c text; got_coin boolean := false;
  endless boolean; wave int := 0; old_wave int := 0; new_record boolean := false;
  daily boolean; d_score bigint; d_out jsonb := null; v_mis jsonb := null;
begin
  if me is null or not exists (select 1 from public.profiles where id = me) then raise exception 'need login'; end if;
  pr := public._defense_profile_row(me);
  select * into rn from public.defense_runs where id = p_run for update;
  if not found or rn.user_id <> me then raise exception 'no run'; end if;
  if rn.created_at is not null then raise exception 'already finished'; end if;
  endless := rn.mode = 'endless';
  -- 오늘의 고개 판 (defense_daily_start 가 날짜를 적어 둔 판): 스테이지 진행(별·첫 클리어·해금)에는 반영하지 않는다
  daily := rn.daily is not null;
  if p_time is null or p_cleared is null or p_lives is null or p_kills is null or p_placed is null or p_cmds is null or p_bonus is null then raise exception 'bad result'; end if;
  if p_time < 0 or p_time > (case when endless then public._defense_const('endless_max_time') else public._defense_const('max_time') end) then raise exception 'bad time'; end if;
  if p_lives < 0 or p_lives > rn.start_lives or p_kills < 0 or p_placed < 0 or p_cmds < 0 or p_bonus < 0 then raise exception 'bad result'; end if;
  if p_placed > public._defense_const('placed_max') or p_cmds > public._defense_const('cmds_max') or p_placed > p_cmds then raise exception 'bad result'; end if;
  -- 끝없는 모드에는 클리어가 없다
  if endless and p_cleared then raise exception 'bad result'; end if;
  -- 클리어: 3분을 채웠고, 생명이 남았고, 캐릭터를 하나 이상 놓았다 (시작 명령 + 배치 명령)
  if p_cleared and (p_time < public._defense_const('clear_min_time') or p_lives < 1 or p_placed < 1 or p_cmds < 2) then raise exception 'bad result'; end if;
  -- 별은 남은 생명으로 정해진다: ★ 클리어 · ★★ 생명 10 이상 · ★★★ 생명을 하나도 잃지 않음
  n_stars := case when not p_cleared then 0
                when p_lives >= rn.start_lives then 3
                when p_lives >= public._defense_const('star2_lives') then 2
                else 1 end;
  -- (화면이 보낸 p_stars 와 달라도 거절하지 않는다: 서버 계산 별이 이 판의 별이다)
  -- 서버가 잰 경과 시간: 가장 빠른 배속(2배속)으로 한 것보다 짧을 수 없고(여유 time_slack 초), 7일이 넘은 판은 받지 않는다
  elapsed := extract(epoch from (t - rn.started_at));
  if elapsed < p_time / public._defense_const('max_speed') - public._defense_const('time_slack') then raise exception 'too early'; end if;
  if elapsed > public._defense_const('max_age') then raise exception 'too late'; end if;
  -- 한 번에 한 판: 이미 끝낸 다른 판과 플레이 시간이 겹치면 받지 않는다 (판을 여러 개 열어 두고 한꺼번에 보고하는 것 방지).
  -- 판 하나가 쓴 시간은 가장 빠른 배속 기준 (판 시간 / max_speed − 여유). 모드와 상관없이 본다
  if exists (
    select 1 from public.defense_runs o
    where o.user_id = me and o.id <> p_run and o.created_at is not null
      and o.started_at < rn.started_at + make_interval(secs => greatest(0, p_time / public._defense_const('max_speed') - public._defense_const('time_slack')))
      and o.started_at + make_interval(secs => greatest(0, o.time / public._defense_const('max_speed') - public._defense_const('time_slack'))) > rn.started_at
  ) then raise exception 'overlap'; end if;

  -- 상한을 넘는 처치 수는 비정상 판: 아무것도 주지 않는다. 너무 짧은 판도 아무것도 주지 않는다
  if p_kills > public._defense_const('kills_base') + p_time * public._defense_const('kills_per_sec') then ok := false; end if;
  done := p_time / public._defense_const('wave_sec')::int;
  coin_lv := least(5, greatest(0, coalesce((pr.upgrades->>'coin')::int, 0)));
  -- 3단계 돼지가 벌어 준 엽전: 돼지를 데려간 판에서만, 상한까지
  if 'pig' = any(rn.squad) then bonus := least(public._defense_const('bonus_max')::int, p_bonus); end if;

  if endless then
    -- 도달 웨이브: 넘긴 웨이브 + 1. 요괴를 거의 잡지 않고 버틴 것처럼 꾸민 보고는 비정상 판
    wave := done + 1;
    if p_kills < greatest(0, wave - public._defense_const('endless_kills_from')::int) * public._defense_const('endless_kills_per_wave') then ok := false; end if;
    counted := ok and p_time >= public._defense_const('count_min_time');
    select e.best_wave into old_wave from public.defense_endless e where e.user_id = me for update;
    old_wave := coalesce(old_wave, 0);
    if counted then
      base := least(public._defense_const('endless_coin_cap')::int, done * public._defense_const('endless_coin_per_wave')::int);
      coins := ((base + bonus) * (100 + 5 * coin_lv)) / 100;
      pr.coins := pr.coins + coins;
      -- 최고 기록: 더 높은 웨이브일 때만 (같으면 먼저 달성한 기록을 그대로 둔다)
      if wave > old_wave then
        new_record := true;
        insert into public.defense_endless as e (user_id, best_wave, characters, achieved_at) values (me, wave, rn.squad, t)
        on conflict (user_id) do update set best_wave = excluded.best_wave, characters = excluded.characters, achieved_at = excluded.achieved_at;
      end if;
    end if;
  else
    select * into st from public._defense_stages() s where s.stage_id = rn.stage_id;
    if not found then raise exception 'bad stage'; end if;
    counted := ok and p_time >= public._defense_const('count_min_time');
    if not daily then
      select d.stars into old from public.defense_stages d where d.user_id = me and d.stage_id = rn.stage_id;
    end if;
    old := coalesce(old, 0);
    if daily then
      -- 오늘의 고개: 엽전은 스테이지 판을 다시 했을 때와 같게 (클리어 보상 또는 버틴 만큼 + 돼지). 별·첫 클리어·해금은 없다
      if counted then
        if n_stars > 0 then
          base := st.coins;
        else
          base := (st.coins * least(public._defense_const('waves')::int, done)) / public._defense_const('fail_div')::int;
        end if;
        coins := ((base + bonus) * (100 + 5 * coin_lv)) / 100;
        pr.coins := pr.coins + coins;
      end if;
    elsif counted then
      first_clear := n_stars > 0 and old = 0;
      new_stars := greatest(0, n_stars - old);
      if n_stars > 0 then
        base := st.coins;
      else
        base := (st.coins * least(public._defense_const('waves')::int, done)) / public._defense_const('fail_div')::int;
      end if;
      if first_clear then first := st.first_coins; end if;
      star_c := new_stars * public._defense_const('star_coins')::int;
      coins := ((base + first + star_c + bonus) * (100 + 5 * coin_lv)) / 100;

      if n_stars > old then
        insert into public.defense_stages as d (user_id, stage_id, stars, cleared_at) values (me, rn.stage_id, n_stars, t)
        on conflict (user_id, stage_id) do update set stars = excluded.stars, cleared_at = excluded.cleared_at;
        pr.total_stars := pr.total_stars + new_stars;
        pr.stars_updated_at := t;
        if first_clear then pr.cleared_stages := pr.cleared_stages + 1; end if;
      end if;
      -- 캐릭터 해금: 그 지역의 보스 스테이지(5번째)를 처음 클리어했을 때
      if first_clear and st.no = 5 then
        select g.unlock_char into c from public._defense_regions() g where g.region = st.region;
        if c is not null and c <> '' and not (c = any(pr.unlocked_characters)) then
          pr.unlocked_characters := pr.unlocked_characters || c;
          new_chars := new_chars || c;
        end if;
      end if;
      pr.coins := pr.coins + coins;
    end if;
  end if;

  -- 도감: 정상 판에서 만난 요괴·보스 (허용된 id 만)
  if counted and p_codex is not null and jsonb_typeof(p_codex) = 'object' then
    pr.codex := jsonb_build_object(
      'enemies', public._defense_codex_merge(pr.codex, p_codex, 'enemies'),
      'bosses', public._defense_codex_merge(pr.codex, p_codex, 'bosses'));
  end if;

  update public.defense_runs
    set time = p_time, cleared = p_cleared and counted, lives = p_lives, stars = case when counted then n_stars else 0 end,
        kills = p_kills, coins_earned = coins, valid = ok, created_at = t
    where id = p_run;
  update public.defense_profiles
    set coins = pr.coins, unlocked_characters = pr.unlocked_characters, total_stars = pr.total_stars,
        cleared_stages = pr.cleared_stages, stars_updated_at = pr.stars_updated_at, codex = pr.codex, updated_at = t
    where user_id = me;

  -- 오늘의 고개 기록 (082 _daily_record): 정상 판만. 점수 = 클리어 1000000 + 남은 생명 × 1000 + 처치 수(999 까지)
  --   남은 생명은 클리어한 판에서만 센다 (포기한 판이 생명으로 앞서지 않게). 날짜는 판을 시작한 날.
  --   보류했다가 이틀 넘게 지나서 올린 판은 기록하지 않는다 (_daily_record 가 받지 않는 날짜). 기록에 실패해도 판 저장은 그대로 끝낸다
  if daily and counted and rn.daily >= public._daily_day() - 1 then
    d_score := (case when p_cleared then 1000000 + p_lives::bigint * 1000 else 0 end) + least(p_kills, 999);
    begin
      d_out := public._daily_record(me, 'defense', d_score,
        jsonb_build_object('cleared', p_cleared, 'lives', case when p_cleared then p_lives else 0 end, 'kills', p_kills, 'time', p_time, 'stage', rn.stage_id),
        p_run::text, rn.daily);
      d_out := d_out || jsonb_build_object('score', d_score);
    exception when others then
      d_out := null;
    end;
  end if;

  -- 시아코인: 60초 넘게 진행한 정상 판. 실제로도 60초가 걸렸어야 한다 (2배속으로 30초마다 받는 것 방지)
  -- (중복·15초·하루 한도는 _grant_sia_coin 안에서)
  if ok and p_time >= public._defense_const('coin_min_time') and elapsed >= public._defense_const('coin_min_time') then
    got_coin := public._grant_sia_coin(me, 'defense', p_run::text);
  end if;

  -- 하루 미션: 서버가 받아들인 판(counted = 상한 안 · count_min_time 이상, 엽전 · 도감에 넣는 판과 같다)만. 모든 모드(오늘의 고개 · 끝없는 모드도).
  -- 통계는 위에서 검사 · 계산한 값으로만 (_shared/defense/missions.ts runStats 와 같은 셈: 별은 서버가 남은 생명으로 정한 n_stars).
  -- 표(_mission_const 'defense')가 아직 없으면 넘어간다
  -- 실제로도 그만큼 걸린 판만 (가장 빠른 배속 기준, 여유 3초): 시작하자마자 끝낸 것처럼 보고한 판은 미션에 넣지 않는다
  if counted and public._mission_const('defense') is not null
     and elapsed >= p_time / public._defense_const('max_speed') - 3 then
    v_mis := public._mission_add('defense', me, jsonb_build_object(
      'runs', 1, 'clears', case when p_cleared then 1 else 0 end, 'stars', n_stars, 'star3', case when n_stars = 3 then 1 else 0 end,
      'kills', p_kills, 'time', p_time));
  end if;

  return jsonb_build_object(
    'missions', v_mis,
    'profile', public._defense_profile_json(pr),
    'result', jsonb_build_object(
      'stars', case when counted then n_stars else 0 end, 'bestStars', case when daily then 0 else greatest(old, case when counted then n_stars else 0 end) end,
      'newStars', new_stars, 'firstClear', first_clear,
      'coins', coins, 'baseCoins', base, 'firstCoins', first, 'starCoins', star_c,
      'unlocked', to_jsonb(new_chars), 'valid', ok, 'siaCoin', got_coin,
      'mode', rn.mode, 'wave', case when endless and counted then wave else 0 end,
      'bestWave', greatest(old_wave, case when endless and counted then wave else 0 end), 'newRecord', new_record,
      'daily', d_out));
end $$;
revoke all on function public.defense_finish(uuid, int, boolean, int, int, int, int, int, int, jsonb) from public, anon;
grant execute on function public.defense_finish(uuid, int, boolean, int, int, int, int, int, int, jsonb) to authenticated;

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
