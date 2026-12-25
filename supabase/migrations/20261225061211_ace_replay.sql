-- 시아에이스 다시 보기 (games/ace/PRD.md '다시 보기'): 끝까지 한 내 판을 그 판의 입력 기록으로 기기에서 처음부터 다시 돌려 구경한다.
--   판에 필요한 것은 이미 있다: ace_runs (씨앗 · 기체 · 난이도 · 모드 · 규칙 판본 · 서버가 다시 돌려 남긴 결과) + ace_run_logs (입력 기록 조각, 180_ace_verify.sql).
--   새 표 · 새 칸은 없고, 보관 기간도 그대로다 (ace_start 가 14일 지난 판을 지울 때 기록도 같이 지워진다 — 그보다 오래된 판은 다시 볼 수 없다).
--   함수는 둘 다 읽기만 한다 (stable: Postgres 가 stable 함수 안의 insert · update · delete 를 거절한다).
--   기록 · 해피코인 · 미션 · 랭킹 · 진행에 닿지 않고, 판을 시작하는 것도 아니라 _require_open 을 부르지 않는다 (닫힌 게임이어도 지난 판은 볼 수 있다).
--     ace_replay_list()     끝까지 한 내 판 가운데 입력 기록이 모두 남아 있는 최근 3판 (요약만 — 씨앗 · 입력 기록은 없다)
--     ace_replay_get(p_run) 그 가운데 한 판: 요약 + 씨앗 + 입력 기록 조각 (seq 순서대로)
--   내 판만: 둘 다 auth.uid() 의 판만 읽는다. 남의 판 · 없는 판 · 끝나지 않은 판은 모두 'no run' (있는지 없는지도 알려 주지 않는다),
--   끝났지만 기록 조각이 모자란 판은 'no log'. 기기는 여전히 ace_runs · ace_run_logs 를 직접 읽지 못한다 (권한은 그대로).
--   규칙 판본이 지금과 다른 판도 목록에는 나온다 (rules 칸으로 기기가 '이전 버전' 이라고 알린다 — 다시 돌리면 결과가 달라서 보여 주지 않는다).

-- 다시 볼 수 있는 내 판 (최근에 끝난 것부터 3판). 한 줄: id · mode · difficulty · ship · firstStage · daily(오늘의 도전 판이면 그날) · rules · result · finishedAt
--   result = 서버가 그 판을 다시 돌려 남긴 결과 (_shared/ace/replay.ts 의 RunResult: 점수 · 랭킹 점수 · 시간 · 간 스테이지 · 보스 격파 · 스텝 수 …)
--   끝을 보낸 판만 (finished_at) · 싸우는 중에 끝을 보낸 판(result.playing)은 뺀다 · 기록 조각이 받은 수(seq)만큼 다 있어야 한다
create or replace function public.ace_replay_list() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  v_out jsonb;
begin
  if uid is null then raise exception 'need login'; end if;
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', x.id, 'mode', x.mode, 'difficulty', x.difficulty, 'ship', x.ship, 'firstStage', x.first_stage,
      'daily', x.daily, 'rules', x.rules, 'result', x.result, 'finishedAt', x.finished_at)
    order by x.finished_at desc, x.id desc), '[]'::jsonb) into v_out
  from (
    select r.id, r.mode, r.difficulty, r.ship, r.first_stage, r.daily, r.rules, r.result, r.finished_at
    from public.ace_runs r
    where r.user_id = uid and r.finished_at is not null and r.seed is not null and r.seq > 0
      and jsonb_typeof(r.result) = 'object' and (r.result->>'playing') is distinct from 'true'
      and (select count(*) from public.ace_run_logs l where l.run_id = r.id and l.seq < r.seq) = r.seq
    order by r.finished_at desc, r.id desc
    limit 3) x;
  return v_out;
end $$;
revoke all on function public.ace_replay_list() from public, anon, authenticated;
grant execute on function public.ace_replay_list() to authenticated;

-- 내 판 하나를 다시 돌리는 데 드는 것: 목록의 한 줄 + seed(판 씨앗) + chunks(입력 기록 조각, seq 순서대로)
--   남의 판 · 없는 판 · 끝나지 않은 판 → 'no run'. 기록 조각이 지워졌거나 모자란 판 → 'no log'
create or replace function public.ace_replay_get(p_run uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  ru public.ace_runs;
  v_chunks jsonb;
begin
  if uid is null then raise exception 'need login'; end if;
  select * into ru from public.ace_runs r where r.id = p_run and r.user_id = uid;
  if not found or ru.finished_at is null or ru.seed is null then raise exception 'no run'; end if;
  select jsonb_agg(l.log order by l.seq) into v_chunks from public.ace_run_logs l where l.run_id = ru.id and l.seq < ru.seq;
  if ru.seq <= 0 or v_chunks is null or jsonb_array_length(v_chunks) <> ru.seq then raise exception 'no log'; end if;
  return jsonb_build_object(
    'id', ru.id, 'mode', ru.mode, 'difficulty', ru.difficulty, 'ship', ru.ship, 'firstStage', ru.first_stage,
    'daily', ru.daily, 'rules', ru.rules, 'result', ru.result, 'finishedAt', ru.finished_at,
    'seed', ru.seed, 'chunks', v_chunks);
end $$;
revoke all on function public.ace_replay_get(uuid) from public, anon, authenticated;
grant execute on function public.ace_replay_get(uuid) to authenticated;
