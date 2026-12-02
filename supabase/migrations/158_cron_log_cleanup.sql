-- pg_cron 실행 기록(cron.job_run_details) 정리.
-- sia-world-tick 이 5초마다 돌아 하루 약 17,000줄(≈2.4 MB)씩 쌓이는데, 게임 코드는 이 기록을 읽지 않는다.
-- 매일 04:00 KST(19:00 UTC)에 3일보다 오래된 기록을 지운다. 최근 3일 치는 실패 원인 확인용으로 남긴다.
-- 같은 이름이면 새 일정으로 바뀐다.
select cron.schedule(
  'sia-world-cron-log-cleanup',
  '0 19 * * *',
  $$delete from cron.job_run_details where end_time < now() - interval '3 days'$$
);
