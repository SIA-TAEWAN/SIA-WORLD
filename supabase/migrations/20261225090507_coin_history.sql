-- coin_history: 내 해피코인 내역 (로비 🌟 해피코인 칸의 '📒 코인 내역', 화면 shared/coin-history.js)
--
-- 해피코인 1개 = 100원 값 (주인 2026-12-17). 언제 · 왜 받고 썼는지를 본인이 날짜별로 볼 수 있게 한다.
-- 이 파일은 읽기만 더한다: 코인을 주거나 쓰는 함수와 표는 한 글자도 바꾸지 않는다 (다시 정의하는 함수 없음. 새 함수 하나 + 인덱스 하나).
--
-- my_coin_history() → { balance, days, from, to, got, spent, more, rows: [{ d, k, c, g?, n?, r?, t? }] }
--   balance 지금 지갑의 해피코인 · days 30 · from ~ to 내역에 넣은 한국 날짜 (오늘 포함 30일)
--   got 그 기간에 받은 합 · spent 그 기간에 쓴 합 (rows 가 잘려도 전부 센 값) · more 쓴 줄이 200건을 넘어 잘랐는지
--   rows: d 한국 날짜 'YYYY-MM-DD' · k 종류 · c 코인 (받으면 +, 쓰면 −, 0 인 줄은 없다). 날짜 내림차순, 같은 날은 아래 표의 순서
--
--     k        어디서 읽나                                              그 밖의 값
--     attend   attendance_logs.sia_bonus (그날 출석으로 준 전부)         n 연속 일수
--     gift     coin_gifts.coins (운영자가 보낸 코인, 받은 날 = sent_at)  t 메모 (있을 때)
--     invite   invites.inviter_coins · invitee_coins (받은 날 = paid_at) r 'inviter' 내가 초대함 (n 그날 몇 명) · 'invitee' 내가 초대받음
--     event    community_event_claims.coins (이벤트 · 날짜별 합)         t 이벤트 이름
--     weekend  weekend_claims.coins                                      g 게임
--     league   league_prizes.coins (카지노 주간리그)                     n 등수
--     pleague  pleague_prizes.coins (퍼즐 주간리그)                      g 게임 · n 등수
--     top      daily_top_rewards.coins (오늘의 도전 1위)                 g 게임 (오늘의 도전 이름: 시아레이스는 'running')
--     mission  game_missions.coins · block_missions.coins · fruit_missions.coins + melon_coins · idle_coin_days.coins (그날 합)
--                                                                        g 게임 ('block' · 'fruit' · 'idle' 은 표 이름에서)
--     play     sia_coin_logs.amount (판을 끝내고 받은 것, 날짜 · 게임별 합) g 게임 (sia_coin_logs.game) · n 판 수
--     spend    sia_coin_spends.amount (쓴 것, 한 건에 한 줄 — 최근 200건)  g 어디서 (sia_coin_spends.game) · r 무엇 (ref)
--
--   · 인자가 없고 auth.uid() 만 본다 → 남의 내역은 읽을 길이 없다. 다른 사람의 id · 닉네임은 어떤 줄에도 넣지 않는다 (초대 줄도 금액만).
--   · stable: 읽기만 한다 (stable 함수 안의 insert · update 는 Postgres 가 거절한다). 지갑이 없어도 만들지 않는다 (_ensure_wallet 을 부르지 않는다).
--   · 30일인 까닭: 미션 기록은 35일 뒤 합계 표(mission_coin_totals)로 옮기고 지운다 (_mission_cleanup). 30일 안의 것은 모두 남아 있다.
--   · 받은 날: 정산으로 받는 것(순위 상금 · 1위 보상 · 초대 · 선물)은 도전한 날이 아니라 코인이 지갑에 들어온 날이다.
--   · 내역에 없는 것: 관리자 계정의 시험용 채우기(게임에 들어올 때 10,000 으로 맞춤) — 받은 것이 아니라 덮어쓴 값이다.
--     175_coin_discount.sql 의 20 % 돌려주기는 sia_coin_spends.amount 를 같이 고쳐서 쓴 줄에 이미 들어 있다.
--   · 새 지급 경로를 만들면 이 함수 · scripts/check-coin-sources.mjs 의 목록 · 화면 글(shared/coin-history.js) 세 곳을 함께 고친다
--     (check-coin-sources.mjs 가 목록에 없는 지급 함수를 막는다. docs/economy.md '코인 내역').

-- 운영자 선물을 사람 · 받은 때로 읽는 인덱스 (지금까지는 '아직 안 본 것'만 읽어서 부분 인덱스 coin_gifts_user_idx 뿐이었다).
-- 다른 표는 이미 있다: sia_coin_logs · sia_coin_spends · daily_top_rewards · league_prizes · pleague_prizes (user_id, created_at desc),
-- attendance_logs · weekend_claims · *_missions · idle_coin_days (기본 키가 user_id 로 시작), community_event_claims (user_id),
-- invites (기본 키 invitee · invites_inviter_idx).
create index if not exists coin_gifts_user_sent_idx on public.coin_gifts (user_id, sent_at desc);

create or replace function public.my_coin_history() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  today date := public._kst_today();
  d0 date;                      -- 내역의 첫 날 (한국 날짜)
  t0 timestamptz;               -- 그날 0시 (한국 시간)
  spend_max constant int := 200;
  v_rows jsonb;
  v_got bigint;
  v_spent bigint;
  v_spends bigint;
begin
  if me is null then raise exception 'need login'; end if;
  d0 := today - 29;
  t0 := d0::timestamp at time zone 'Asia/Seoul';

  select count(*), coalesce(sum(s.amount), 0) into v_spends, v_spent
  from public.sia_coin_spends s where s.user_id = me and s.created_at >= t0;

  with x as (
    -- 출석: sia_bonus = 그날 출석으로 지갑에 더한 전부 (매일 10 + 연속 7일째마다 100, 새 계정 잠금 동안은 0)
    select a.day as d, 1 as ord, a.created_at as ts,
           jsonb_build_object('k', 'attend', 'n', a.streak, 'c', a.sia_bonus) as j, a.sia_bonus::bigint as c
    from public.attendance_logs a
    where a.user_id = me and a.day >= d0 and a.sia_bonus > 0
    union all
    -- 운영자가 보낸 코인 (메모는 운영자가 쓴 글 — 화면은 글자로만 넣는다)
    select (g.sent_at at time zone 'Asia/Seoul')::date, 2, g.sent_at,
           jsonb_strip_nulls(jsonb_build_object('k', 'gift', 't', nullif(g.memo, ''), 'c', g.coins)), g.coins::bigint
    from public.coin_gifts g
    where g.user_id = me and g.sent_at >= t0
    union all
    -- 친구 초대: 금액만 (상대가 누구인지는 넣지 않는다). 내가 초대한 쪽은 날짜별로 묶는다
    select (i.paid_at at time zone 'Asia/Seoul')::date, 3, max(i.paid_at),
           jsonb_build_object('k', 'invite', 'r', 'inviter', 'n', count(*), 'c', sum(i.inviter_coins)), sum(i.inviter_coins)::bigint
    from public.invites i
    where i.inviter = me and i.paid_at >= t0 and i.inviter_coins > 0
    group by 1
    union all
    select (i.paid_at at time zone 'Asia/Seoul')::date, 3, i.paid_at,
           jsonb_build_object('k', 'invite', 'r', 'invitee', 'c', i.invitee_coins), i.invitee_coins::bigint
    from public.invites i
    where i.invitee = me and i.paid_at >= t0 and i.invitee_coins > 0
    union all
    -- 함께 이벤트: 단계마다 한 줄씩 받는다 → 이벤트 · 날짜별 합
    select (c.created_at at time zone 'Asia/Seoul')::date, 4, max(c.created_at),
           jsonb_strip_nulls(jsonb_build_object('k', 'event', 't', max(e.name), 'c', sum(c.coins))), sum(c.coins)::bigint
    from public.community_event_claims c
    left join public.community_events e on e.id = c.event_id
    where c.user_id = me and c.created_at >= t0 and c.coins > 0
    group by 1, c.event_id
    union all
    -- 주말 이벤트
    select (w.created_at at time zone 'Asia/Seoul')::date, 5, w.created_at,
           jsonb_build_object('k', 'weekend', 'g', w.game, 'c', w.coins), w.coins::bigint
    from public.weekend_claims w
    where w.user_id = me and w.created_at >= t0 and w.coins > 0
    union all
    -- 카지노 주간리그 상금 (게임 이름은 넣지 않는다: 본 로비에서 숨긴 게임이다)
    select (p.created_at at time zone 'Asia/Seoul')::date, 6, p.created_at,
           jsonb_build_object('k', 'league', 'n', p.place, 'c', p.coins), p.coins::bigint
    from public.league_prizes p
    where p.user_id = me and p.created_at >= t0 and p.coins > 0
    union all
    -- 퍼즐 주간리그 상금
    select (p.created_at at time zone 'Asia/Seoul')::date, 7, p.created_at,
           jsonb_build_object('k', 'pleague', 'g', p.game, 'n', p.place, 'c', p.coins), p.coins::bigint
    from public.pleague_prizes p
    where p.user_id = me and p.created_at >= t0 and p.coins > 0
    union all
    -- 오늘의 도전 1위 보상
    select (r.created_at at time zone 'Asia/Seoul')::date, 8, r.created_at,
           jsonb_build_object('k', 'top', 'g', r.game, 'c', r.coins), r.coins::bigint
    from public.daily_top_rewards r
    where r.user_id = me and r.created_at >= t0 and r.coins > 0
    union all
    -- 오늘의 미션: 표의 coins 는 그날 받은 합이다 (받을 때마다 더해 간다)
    select m.day, 9, m.updated_at, jsonb_build_object('k', 'mission', 'g', m.game, 'c', m.coins), m.coins::bigint
    from public.game_missions m
    where m.user_id = me and m.day >= d0 and m.coins > 0
    union all
    select m.day, 9, m.updated_at, jsonb_build_object('k', 'mission', 'g', 'block', 'c', m.coins), m.coins::bigint
    from public.block_missions m
    where m.user_id = me and m.day >= d0 and m.coins > 0
    union all
    select m.day, 9, m.updated_at, jsonb_build_object('k', 'mission', 'g', 'fruit', 'c', m.coins + m.melon_coins), (m.coins + m.melon_coins)::bigint
    from public.fruit_missions m
    where m.user_id = me and m.day >= d0 and m.coins + m.melon_coins > 0
    union all
    select m.day, 9, null::timestamptz, jsonb_build_object('k', 'mission', 'g', 'idle', 'c', m.coins), m.coins::bigint
    from public.idle_coin_days m
    where m.user_id = me and m.day >= d0 and m.coins > 0
    union all
    -- 판을 끝내고 받은 코인: 날짜 · 게임별로 묶는다 (한 줄 = 1개)
    select (l.created_at at time zone 'Asia/Seoul')::date, 10, max(l.created_at),
           jsonb_build_object('k', 'play', 'g', l.game, 'n', count(*), 'c', sum(l.amount)), sum(l.amount)::bigint
    from public.sia_coin_logs l
    where l.user_id = me and l.created_at >= t0
    group by 1, l.game
    having sum(l.amount) > 0
    union all
    -- 쓴 것: 한 건에 한 줄, 최근 200건까지
    select (s.created_at at time zone 'Asia/Seoul')::date, 11, s.created_at,
           jsonb_build_object('k', 'spend', 'g', s.game, 'r', s.ref, 'c', -s.amount), -s.amount::bigint
    from (
      select s0.created_at, s0.game, s0.ref, s0.amount
      from public.sia_coin_spends s0
      where s0.user_id = me and s0.created_at >= t0
      order by s0.created_at desc, s0.id desc
      limit spend_max
    ) s
  )
  select coalesce(jsonb_agg(jsonb_build_object('d', to_char(x.d, 'YYYY-MM-DD')) || x.j
                            order by x.d desc, x.ord, x.ts desc nulls last, x.j->>'g', x.j->>'r', x.c desc), '[]'::jsonb),
         coalesce(sum(x.c) filter (where x.c > 0), 0)
    into v_rows, v_got
  from x;

  return jsonb_build_object(
    'balance', coalesce((select w.sia_coins from public.wallets w where w.user_id = me), 0),
    'days', 30,
    'from', to_char(d0, 'YYYY-MM-DD'),
    'to', to_char(today, 'YYYY-MM-DD'),
    'got', v_got,
    'spent', v_spent,
    'more', v_spends > spend_max,
    'rows', v_rows);
end $$;
revoke all on function public.my_coin_history() from public, anon;
grant execute on function public.my_coin_history() to authenticated;
