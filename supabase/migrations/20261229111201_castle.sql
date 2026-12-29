-- 캐슬이스케이프 (방탈출): 게임 열림 값 (처음에는 닫힘 — 관리자가 운영자 페이지에서 연다). 기록 · 랭킹 · 해피코인은 없다
insert into public.app_settings (key, value) values ('game_open:castle', 'false'::jsonb) on conflict (key) do nothing;
