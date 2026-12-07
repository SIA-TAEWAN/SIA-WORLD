-- 시아상자 300판: 21~30장(201~300판)을 levels.ts 뒤에 덧붙였다 (앞 200판은 그대로, BOX_LEVELS 2).
-- 판 개수만 올린다 (games/box 의 npm run sqlrows 줄). 다 깬 사람(stage 201)은 이제 201판부터 이어서 한다.

-- 시아상자 판 300개 (BOX_LEVELS 2): supabase/functions/_shared/box/levels.ts 와 같다
create or replace function public._box_level_count() returns int language sql immutable as $$ select 300 $$;
revoke all on function public._box_level_count() from public, anon, authenticated;
