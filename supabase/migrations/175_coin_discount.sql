-- 175: 시아코인으로 사는 것 모두 20 % 싸게 + 이미 쓴 코인의 20 % 돌려주기
--   값 (예전 → 지금)
--     · 고양이(게임마다 따로)  100 → 80   _character_price (071)
--     · 시아의탑 외형 바꾸기    30 → 24   _tower_look_price (104)
--     · 테마 (블록 · 팡팡 · 스와이프 · 상자 · 트래픽)  50 → 40   _<game>_theme_price (129 · 130 · 142 · 145 · 146)
--     · 시아집사 츄르 5 → 4 · 십이지 인형 선반 60 → 48           규칙은 _shared/nyang/balance.ts (SQL 에 값 없음)
--     · 시아마을 땅 10·20·30·50·70·100 → 8·16·24·40·56·80 · 정자 20 → 16 · 잔치 마당 40 → 32 · 열두 지신 문 50 → 40 · 십이지 사당 60 → 48
--                                                               규칙은 _shared/village (SQL 에 값 없음)
--   돌려주기: sia_coin_spends 의 줄마다 쓴 값의 20 % 를 지갑에 더하고, 줄의 amount 를 새 값(80 %)으로 고친다.
--     지금까지의 값은 모두 5 의 배수라 나머지가 없다 (그래도 반올림 · 최소 1 로 적어 둔다).
--     owned_characters · *_owned_themes 의 price 는 그때 낸 값 그대로 둔다 (읽는 곳 없음).
--     이 파일은 한 번만 돈다 (supabase db push). 받는 쪽 기록(sia_coin_logs)은 건드리지 않는다 — 하루 한도 · 랭킹 탭 순서가 그 표의 줄 수로 센다.

-- ---------- 1. 값 ----------

create or replace function public._character_price(p_id text) returns int
language sql immutable as $$
  select case p_id
    when 'cat' then 80
    else null
  end
$$;
revoke all on function public._character_price(text) from public, anon, authenticated;

create or replace function public._tower_look_price() returns int language sql immutable as $$ select 24 $$;
revoke all on function public._tower_look_price() from public, anon, authenticated;

create or replace function public._block_theme_price() returns int
language sql immutable as $$ select 40 $$;
revoke all on function public._block_theme_price() from public, anon, authenticated;

create or replace function public._pang_theme_price() returns int
language sql immutable as $$ select 40 $$;
revoke all on function public._pang_theme_price() from public, anon, authenticated;

create or replace function public._swipe_theme_price() returns int
language sql immutable as $$ select 40 $$;
revoke all on function public._swipe_theme_price() from public, anon, authenticated;

create or replace function public._box_theme_price() returns int
language sql immutable as $$ select 40 $$;
revoke all on function public._box_theme_price() from public, anon, authenticated;

create or replace function public._traffic_theme_price() returns int
language sql immutable as $$ select 40 $$;
revoke all on function public._traffic_theme_price() from public, anon, authenticated;

-- ---------- 2. 이미 쓴 코인의 20 % 돌려주기 ----------

with cut as (
  select s.id, s.user_id, s.amount - greatest(1, round(s.amount * 0.8)::int) as back
  from public.sia_coin_spends s
), fixed as (
  update public.sia_coin_spends s set amount = s.amount - c.back
  from cut c where c.id = s.id and c.back > 0
  returning s.user_id, c.back
)
update public.wallets w set sia_coins = w.sia_coins + t.back
from (select user_id, sum(back) as back from fixed group by user_id) t
where w.user_id = t.user_id;
