-- 일주일 접속이 없는 게임을 저절로 닫던 것을 끈다 (2026-12-18 주인).
--   20261207085853_game_auto_close.sql 의 pg_cron 'sia-game-auto-close' 를 지우고, 닫는 함수는 아무것도 하지 않게 한다
--   (일정이 남아 있거나 누가 불러도 닫히지 않는다). 게임을 닫는 것은 관리자가 로비에서 손으로만.
--   접속 기록(game_visits) · 연 때(game_open_stamps) · 지난 자동 닫힘 기록(game_auto_close_log) · admin_game_activity() 는 그대로 둔다
--   — 관리자 화면의 '마지막 접속' 은 계속 보인다. 이미 자동으로 닫힌 게임은 그대로 닫혀 있다 (관리자가 다시 연다).
do $$
begin
  perform cron.unschedule('sia-game-auto-close');
exception when others then
  null; -- 일정이 없거나 (검사용 DB) 지울 수 없어도 아래 함수가 막는다
end $$;

create or replace function public._auto_close_idle_games(p_days int default 7) returns int
language sql security definer set search_path = public as $$
  select 0;
$$;
revoke all on function public._auto_close_idle_games(int) from public, anon, authenticated;
