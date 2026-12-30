-- 방탈출을 게임마다 입구 하나씩으로 나눈다 (주인 2026-12-30): 타임 픽쳐 · 워크 오버타임 · 심야 열차 · 인형의 집 · 꿈속 편의점.
-- 다섯 편은 지금까지 castle 페이지 안에서 했다 → 처음 열림 값은 castle 의 지금 값과 같게 둔다 (castle 이 닫혀 있으면 닫힘). 그 뒤로는 운영자 페이지에서 따로 바꾼다.
insert into public.app_settings (key, value)
select k, coalesce((select value from public.app_settings where key = 'game_open:castle'), 'false'::jsonb)
from unnest(array['game_open:photo', 'game_open:overtime', 'game_open:nighttrain', 'game_open:dollhouse', 'game_open:dreammart']) as k
on conflict (key) do nothing;
