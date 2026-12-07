-- 12-07 검사: 남의 프로필 stats 에 레이스 완주 수(race_plays)가 그대로 보이던 것 (주인 결정: 숨김).
--   _ach_public_stats (20261207023636) 는 'plays%' 로 시작하는 키만 뺐는데 race_plays 는 'race_' 로 시작한다.
--   판 수 성격의 키는 이름 어디에 'plays' 가 있어도 뺀다. 내 프로필(get_profile 에서 me)은 그대로 전부.
create or replace function public._ach_public_stats(p_stats jsonb) returns jsonb
language sql immutable as $$
  select coalesce(jsonb_object_agg(key, value), '{}'::jsonb)
  from jsonb_each(coalesce(p_stats, '{}'::jsonb))
  where key not like 'plays%' and key not like '%\_plays' and key not in ('days', 'streak', 'coins', 'tried', 'shop')
$$;
revoke all on function public._ach_public_stats(jsonb) from public, anon, authenticated;
