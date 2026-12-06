-- 시아카드배틀 숙련 랭킹 (주인 요청 2026-12-06: 카드배틀은 숙련 단계로 랭킹, 전체랭킹의 카드배틀 대표 판).
-- 이야기 모드(보통)에서 깬 가장 높은 숙련 단계(card_heroes.best, 0 ~ mastery_open) 순:
--   깬 최고 단계 → 그 단계를 깬 영웅 수 → 모든 영웅의 깬 횟수 합 → 그 단계를 처음 깬 때가 빠른 사람.
--   '처음 깬 때' = 그 숙련 단계의 보통 판을 3막까지 깨고 끝낸 가장 이른 시각 (card_runs, 128 의 깸 판정 acts ≥ 3 과 같다).
--   그런 판이 남아 있지 않으면 (오래된 판 정리) 그 영웅 줄을 고친 시각.
-- 한 판도 깨지 않은 사람(best = -1)과 관리자는 뺀다 (끝없는 모드 랭킹 117 과 같다). 읽기만 하는 뷰라 규칙 · 기록은 그대로.

create index if not exists card_runs_clear_idx on public.card_runs (user_id, mastery, finished_at)
  where mode = 'normal' and status = 'over' and acts >= 3;

create or replace view public.card_mastery_ranking as
  with per as (
    select h.user_id,
      max(h.best) as top,
      sum(h.clears)::int as clears,
      max(h.updated_at) as touched
    from public.card_heroes h
    where h.best >= 0
    group by h.user_id
  ), ranked as (
    select per.user_id, per.top, per.clears,
      (select count(*) from public.card_heroes h2 where h2.user_id = per.user_id and h2.best = per.top)::int as heroes,
      (select h3.hero from public.card_heroes h3 where h3.user_id = per.user_id and h3.best = per.top
         order by h3.clears desc, h3.hero limit 1) as hero,
      coalesce((select min(r.finished_at) from public.card_runs r
         where r.user_id = per.user_id and r.mode = 'normal' and r.status = 'over' and r.acts >= 3 and r.mastery = per.top),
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
