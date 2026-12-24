-- 주말 이벤트: 자동 차례에서 맞고 · 카지노를 뺀다 (주인 2026-12-24: 두 게임은 본 로비에서 숨기고 따로 있는 카드 페이지 cards/ 에서 한다).
--
-- 주말 이벤트 배너는 본 로비(index.html)에만 있고 숨긴 게임(shared/games.js 의 hidden)의 배너는 그리지 않는다.
-- 자동 차례가 맞고 · 카지노에 걸리면 그 주말에는 본 로비에 이벤트가 없는 것처럼 보이므로 차례에서 뺀다.
--   · _weekend_games() 는 그대로 둔다: 맞고 · 카지노 판도 '함께 이벤트' 선물로 세고, 관리자가 RPC 로 직접 고르면 그 게임으로 판정한다.
--   · 두 게임은 닫지 않는다 (game_open 그대로). 카지노 주간리그도 그대로 돈다 (배너 · 상금 알림은 카드 페이지에).
--
-- 다시 정의하는 함수와 이전 최신 정의: _weekend_auto_pick(date) ← 20261207020548_weekend_event.sql

-- 자동으로 고르는 게임 (열린 후보 가운데 주말 번호 차례, 맞고 · 카지노 제외). 열린 후보가 없으면 null
create or replace function public._weekend_auto_pick(p_weekend date) returns text
language sql stable set search_path = public as $$
  with c as (
    select g.id, row_number() over (order by g.ord) - 1 as i, count(*) over () as n
    from public._weekend_games() g where public._weekend_open(g.id) and g.id not in ('matgo', 'casino')
  )
  select c.id from c where c.i = (((p_weekend - date '2026-01-03') / 7) % c.n + c.n) % c.n
$$;
revoke all on function public._weekend_auto_pick(date) from public, anon, authenticated;

-- 관리자가 주말 게임을 맞고 · 카지노로 정해 두었으면 자동으로 되돌린다
update public.app_settings set value = to_jsonb('auto'::text), updated_at = now()
where key = 'weekend_game' and value #>> '{}' in ('matgo', 'casino');

-- 이번(또는 앞으로의) 주말 줄이 이미 맞고 · 카지노로 잡혀 있고 아직 아무도 보상을 받지 않았으면 지운다 → 다음 호출 때 다시 고른다
delete from public.weekend_events e
where e.game in ('matgo', 'casino')
  and e.weekend >= public._kst_today() - 1
  and not exists (select 1 from public.weekend_claims c where c.weekend = e.weekend);
