-- 시아트래픽 300판: 21~30장 100판을 덧붙임 (games/traffic npm run levels -- 100 → npm run sqlrows). 1~200판은 그대로.
-- 시아트래픽 판 300개 (TRAFFIC_LEVELS 2): supabase/functions/_shared/traffic/levels.ts 와 같다
create or replace function public._traffic_level_count() returns int language sql immutable as $$ select 300 $$;
revoke all on function public._traffic_level_count() from public, anon, authenticated;
