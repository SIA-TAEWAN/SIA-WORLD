-- 시아카드배틀 규칙 10 (숙련은 2단계까지, 20261209051531_card_rules10.sql) 뒤처리.
-- 새로 얻는 card_heroes.best 는 2 가 끝인데 '5단계' 를 보던 곳이 남아 있었다:
--   _ach_defs()               20261207050049_casino_weekly_league.sql 그대로, card5 의 need 5 → 2 (id 는 그대로 — 받은 기록이 id 로 남아 있다)
--   (시아마을 기념물 mon_card5 는 같이 나가는 20261209055327_village_monument_card2.sql)
--   card_mastery_ranking      20261207073854_card_mastery_best_at.sql 그대로, 단계를 2 로 묶어서 센다
--     — 옛 3 ~ 5단계 기록(card_heroes.best 는 그대로 둔다)이 아무도 못 넘는 1위로 굳지 않게. 2 = _card_const('mastery_open')
--     (뷰 안에서 _card_const 를 부르면 보는 사람에게 그 함수 권한이 있어야 해서 숫자로 적는다. mastery_open 을 바꾸면 여기도 같이)
-- 표는 건드리지 않는다. 여러 번 실행해도 안전하다.

create or replace function public._ach_defs()
returns table (id text, game text, stat text, need int, ord int)
language sql immutable as $$
  values
    -- 사이트 공통
    ('days1', null, 'days', 1, 1), ('days7', null, 'days', 7, 2), ('days30', null, 'days', 30, 3), ('days100', null, 'days', 100, 4),
    ('streak7', null, 'streak', 7, 5),
    ('coins100', null, 'coins', 100, 6), ('coins1000', null, 'coins', 1000, 7),
    ('tried5', null, 'tried', 5, 8), ('tried10', null, 'tried', 10, 9), ('tried20', null, 'tried', 20, 10),
    ('plays100', null, 'plays', 100, 11), ('plays1000', null, 'plays', 1000, 12),
    ('first1', null, 'firsts', 1, 13), ('first3', null, 'firsts', 3, 14), ('first5', null, 'firsts', 5, 15),
    ('shop1', null, 'shop', 1, 16), ('shop5', null, 'shop', 5, 17),
    -- 게임
    ('tank_win1', 'tank', 'tank_wins', 1, 101), ('tank_win50', 'tank', 'tank_wins', 50, 102), ('target1000', 'tank', 'target_best', 1000, 103),
    ('matgo10', 'matgo', 'plays_matgo', 10, 111), ('matgo100', 'matgo', 'plays_matgo', 100, 112),
    ('casino10', 'casino', 'plays_casino', 10, 121), ('casino100', 'casino', 'plays_casino', 100, 122),
    ('league_win1', 'casino', 'league_wins', 1, 123), ('league_top3', 'casino', 'league_top3', 1, 124),
    ('race10', 'race', 'race_plays', 10, 131), ('race50', 'race', 'race_plays', 50, 132),
    ('volley1', 'volleyball', 'volley_wins', 1, 141), ('volley10', 'volleyball', 'volley_wins', 10, 142),
    ('surv1', 'survival', 'survival_maps', 1, 151), ('surv4', 'survival', 'survival_maps', 4, 152),
    ('defense1', 'defense', 'defense_cleared', 1, 161), ('defense20', 'defense', 'defense_cleared', 20, 162),
    ('charge1', 'charge', 'charge_cleared', 1, 171), ('charge10', 'charge', 'charge_cleared', 10, 172),
    ('finger1', 'finger', 'finger_cleared', 1, 181), ('finger12', 'finger', 'finger_cleared', 12, 182),
    ('twelve10', 'twelve', 'twelve_level', 10, 191), ('twelve30', 'twelve', 'twelve_level', 30, 192),
    ('tower10', 'tower', 'tower_floor', 10, 201), ('tower50', 'tower', 'tower_floor', 50, 202), ('tower100', 'tower', 'tower_floor', 100, 203),
    ('card1', 'card', 'card_clears', 1, 211), ('card5', 'card', 'card_mastery', 2, 212),
    ('pang10', 'pang', 'pang_cleared', 10, 221), ('pang100', 'pang', 'pang_cleared', 100, 222), ('pang200', 'pang', 'pang_cleared', 200, 223),
    ('ace10', 'ace', 'plays_ace', 10, 231), ('ace_rush', 'ace', 'ace_rush', 1, 232),
    ('block1000', 'block', 'block_best', 1000, 241), ('block10000', 'block', 'block_best', 10000, 242),
    ('swipe96', 'swipe', 'swipe_tile', 96, 251), ('swipe384', 'swipe', 'swipe_tile', 384, 252),
    ('fruit8', 'fruit', 'fruit_top', 8, 261), ('fruit11', 'fruit', 'fruit_top', 11, 262),
    ('box10', 'box', 'box_cleared', 10, 271), ('box100', 'box', 'box_cleared', 100, 272),
    ('traffic10', 'traffic', 'traffic_cleared', 10, 281), ('traffic100', 'traffic', 'traffic_cleared', 100, 282),
    ('wall1', 'wall', 'wall_wins', 1, 291), ('wall10', 'wall', 'wall_wins', 10, 292),
    ('walk10', 'walk', 'plays_walk', 10, 301), ('walk50', 'walk', 'plays_walk', 50, 302),
    ('bubble8', 'bubble', 'bubble_round', 8, 311), ('bubble48', 'bubble', 'bubble_round', 48, 312),
    ('war1', 'war', 'war_pvp', 1, 321), ('war_hard', 'war', 'war_hard', 1, 322),
    ('dungeon3', 'dungeon', 'dungeon_chapter', 3, 331), ('dungeon8', 'dungeon', 'dungeon_chapter', 8, 332),
    ('village10', 'village', 'village_level', 10, 341), ('village20', 'village', 'village_level', 20, 342),
    ('nyang7', 'nyang', 'nyang_days', 7, 351), ('nyang30', 'nyang', 'nyang_days', 30, 352),
    ('ov10', 'openvillage', 'plays_openvillage', 10, 361)
$$;
revoke all on function public._ach_defs() from public, anon, authenticated;

create or replace view public.card_mastery_ranking as
  with capped as (
    select h.user_id, h.hero, least(h.best, 2) as best, h.clears, h.best_at, h.updated_at
    from public.card_heroes h
    where h.best >= 0
  ), per as (
    select h.user_id,
      max(h.best) as top,
      sum(h.clears)::int as clears,
      max(h.updated_at) as touched
    from capped h
    group by h.user_id
  ), ranked as (
    select per.user_id, per.top, per.clears,
      (select count(*) from capped h2 where h2.user_id = per.user_id and h2.best = per.top)::int as heroes,
      (select h3.hero from capped h3 where h3.user_id = per.user_id and h3.best = per.top
         order by h3.clears desc, h3.hero limit 1) as hero,
      coalesce((select min(h4.best_at) from capped h4 where h4.user_id = per.user_id and h4.best = per.top),
        per.touched) as achieved_at
    from per
  )
  select k.user_id, p.nickname, k.top as best_mastery, k.heroes, k.clears, k.hero, k.achieved_at,
    (row_number() over (order by k.top desc, k.heroes desc, k.clears desc, k.achieved_at asc, k.user_id))::int as place,
    (count(*) over ())::int as total
  from ranked k join public.profiles p on p.id = k.user_id
  where not coalesce(p.is_admin, false);
revoke all on public.card_mastery_ranking from anon, authenticated;
grant select on public.card_mastery_ranking to anon, authenticated;
